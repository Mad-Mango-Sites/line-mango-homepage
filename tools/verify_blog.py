#!/usr/bin/env python3
"""Verify the migrated static blog against the live post inventory."""

from __future__ import annotations

import json
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parents[1]
INVENTORY = ROOT / "tools" / "blog-inventory.json"
LIVE_ORIGIN = "https://www.madmangomarketing.com"


def fetch(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "LineMangoBlogVerify/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read().decode("utf-8", "replace")


DOFOLLOW_RE = re.compile(r"do[\s-]?follow[\s-]?club", re.I)


def is_dofollow_club(value: str) -> bool:
    value = value or ""
    return bool(DOFOLLOW_RE.search(value) or "the-dofollow-club" in value.lower())


def live_dofollow_posts() -> list[str]:
    sitemap = fetch(f"{LIVE_ORIGIN}/sitemap.xml")
    posts = []
    for loc in re.findall(r"<loc>(.*?)</loc>", sitemap):
        path = urllib.parse.urlparse(loc).path.rstrip("/")
        if path.startswith("/the-dofollow-club/") and path != "/the-dofollow-club":
            posts.append(path.split("/")[-1])
    return posts


def live_slugs() -> set[str]:
    sitemap = fetch(f"{LIVE_ORIGIN}/sitemap.xml")
    slugs = set()
    for loc in re.findall(r"<loc>(.*?)</loc>", sitemap):
        path = urllib.parse.urlparse(loc).path.rstrip("/")
        if path.startswith("/blog/") and path != "/blog":
            slug = path.split("/")[-1]
            if not is_dofollow_club(slug):
                slugs.add(slug)
    listing = fetch(f"{LIVE_ORIGIN}/blog")
    soup = BeautifulSoup(listing, "lxml")
    for card in soup.select("a.blog-card-new"):
        href = card.get("href") or ""
        slug = href.rstrip("/").split("/")[-1]
        title = card.get_text(" ", strip=True)
        if slug and not is_dofollow_club(slug + " " + title):
            slugs.add(slug)
    return slugs


def main() -> int:
    errors = []
    inventory = json.loads(INVENTORY.read_text(encoding="utf-8"))
    expected = live_slugs()
    local_dirs = {
        p.name
        for p in (ROOT / "blog").iterdir()
        if p.is_dir() and (p / "index.html").exists()
    }

    missing = sorted(expected - local_dirs)
    extra = sorted(local_dirs - expected)
    if missing:
        errors.append(f"Missing local posts: {missing}")
    if extra:
        errors.append(f"Unexpected local post dirs: {extra}")

    dofollow_live = live_dofollow_posts()
    repo_hits = []
    for path in ROOT.rglob("*"):
        if any(part in {".git", ".blog-cache", "__pycache__"} for part in path.parts):
            continue
        rel = str(path.relative_to(ROOT)).lower()
        if is_dofollow_club(rel):
            repo_hits.append(str(path.relative_to(ROOT)))
    if repo_hits:
        errors.append(f"Do Follow Club paths remain in repo: {repo_hits}")
    index_text = (ROOT / "blog" / "index.html").read_text(encoding="utf-8")
    sitemap_text = (ROOT / "sitemap.xml").read_text(encoding="utf-8") if (ROOT / "sitemap.xml").exists() else ""
    if is_dofollow_club(index_text):
        errors.append("Do Follow Club content remains in blog/index.html")
    if is_dofollow_club(sitemap_text):
        errors.append("Do Follow Club content remains in sitemap.xml")
    for slug in dofollow_live:
        if (ROOT / "blog" / slug).exists() or (ROOT / "the-dofollow-club" / slug).exists():
            errors.append(f"Do Follow Club post still present: {slug}")

    index_html = (ROOT / "blog" / "index.html").read_text(encoding="utf-8")
    index = BeautifulSoup(index_html, "lxml")
    if len(index.find_all("h1")) != 1:
        errors.append("Blog index must have a single h1")
    for slug in sorted(expected):
        if f'href="{slug}/"' not in index_html:
            errors.append(f"Blog index missing link to {slug}/")

    hotlink_re = re.compile(r"wp-content|cdn\.prod\.website-files\.com|uploads/", re.I)
    checked_images = 0

    for slug in sorted(expected):
        path = ROOT / "blog" / slug / "index.html"
        markup = path.read_text(encoding="utf-8")
        soup = BeautifulSoup(markup, "lxml")
        if hotlink_re.search(markup):
            errors.append(f"{slug}: remaining remote image/hotlink")
        if "vine" in markup.lower() or 'id="leaves"' in markup:
            errors.append(f"{slug}: vine leaves found")
        if len(soup.find_all("h1")) != 1:
            errors.append(f"{slug}: expected one h1, found {len(soup.find_all('h1'))}")
        preserved = slug == "case-study-manifest-law-dr-26-to-dr-62"
        if not soup.find("title") or not soup.find("title").get_text(strip=True):
            errors.append(f"{slug}: missing title")
        desc = soup.find("meta", attrs={"name": "description"})
        if not desc or not desc.get("content"):
            errors.append(f"{slug}: missing meta description")
        if not preserved:
            canon = soup.find("link", attrs={"rel": "canonical"})
            if not canon or not canon.get("href"):
                errors.append(f"{slug}: missing canonical")
            for prop in ("og:title", "og:description", "og:type", "og:url", "og:image"):
                tag = soup.find("meta", attrs={"property": prop})
                if not tag or not tag.get("content"):
                    errors.append(f"{slug}: missing {prop}")
        ld = soup.find("script", attrs={"type": "application/ld+json"})
        if not preserved:
            if not ld:
                errors.append(f"{slug}: missing JSON-LD")
            else:
                try:
                    data = json.loads(ld.string)
                except Exception as err:  # noqa: BLE001
                    errors.append(f"{slug}: invalid JSON-LD ({err})")
                    data = {}
                for key in (
                    "headline",
                    "description",
                    "datePublished",
                    "dateModified",
                    "author",
                    "publisher",
                    "image",
                    "mainEntityOfPage",
                ):
                    if key not in data:
                        errors.append(f"{slug}: JSON-LD missing {key}")
                if data.get("@type") != "BlogPosting":
                    errors.append(f"{slug}: JSON-LD type is not BlogPosting")

        page_dir = path.parent
        for img in soup.find_all("img"):
            src = img.get("src") or ""
            if src.startswith("http"):
                errors.append(f"{slug}: external image {src}")
                continue
            target = (page_dir / src).resolve()
            checked_images += 1
            if not target.exists():
                errors.append(f"{slug}: broken image {src}")
            if not (img.get("alt") or "").strip() and "favicon" not in src:
                errors.append(f"{slug}: image missing alt ({src})")

        # Heading skips
        levels = [int(h.name[1]) for h in soup.find_all(re.compile(r"^h[1-6]$"))]
        for prev, cur in zip(levels, levels[1:]):
            if cur > prev + 1:
                errors.append(f"{slug}: skipped heading h{prev} -> h{cur}")
                break

    # Index images
    for img in index.find_all("img"):
        src = img.get("src") or ""
        target = (ROOT / "blog" / src).resolve()
        checked_images += 1
        if not target.exists():
            errors.append(f"blog index broken image {src}")

    sitemap_path = ROOT / "sitemap.xml"
    if not sitemap_path.exists():
        errors.append("sitemap.xml missing")
    else:
        tree = ET.parse(sitemap_path)
        ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        locs = [el.text for el in tree.findall("sm:url/sm:loc", ns)]
        if f"https://madmangomarketing.com/blog/" not in locs:
            errors.append("sitemap missing /blog/")
        for slug in expected:
            loc = f"https://madmangomarketing.com/blog/{slug}/"
            if loc not in locs:
                errors.append(f"sitemap missing {loc}")

    print(f"Live blog posts to migrate: {len(expected)}")
    print(f"Do Follow Club posts excluded: {len(dofollow_live)}")
    print(f"Local posts: {len(local_dirs)}")
    print(f"Images checked: {checked_images}")
    print(f"Inventory migrated_count: {inventory.get('migrated_count')}")
    print(f"Inventory Do Follow Club excluded: {inventory.get('dofollow_club_excluded_count')}")
    if errors:
        print(f"FAILED ({len(errors)})")
        for err in errors:
            print(" -", err)
        return 1
    print("PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
