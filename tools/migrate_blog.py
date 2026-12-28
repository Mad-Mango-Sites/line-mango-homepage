#!/usr/bin/env python3
"""Migrate live madmangomarketing.com blog posts into the static Line Mango site.

The live site is Webflow, not WordPress. This script:
- inventories posts from /sitemap.xml and /blog
- extracts full post HTML, dates, SEO tags, and images
- writes /blog/index.html and /blog/<slug>/index.html
- downloads and converts images into assets/blog/<slug>/
- writes sitemap.xml at the repo root
"""

from __future__ import annotations

import hashlib
import html
import json
import re
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

from bs4 import BeautifulSoup, NavigableString, Tag
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
BLOG_DIR = ROOT / "blog"
ASSET_DIR = ROOT / "assets" / "blog"
CACHE_DIR = ROOT / "tools" / ".blog-cache"
INVENTORY_PATH = ROOT / "tools" / "blog-inventory.json"
TEMPLATE_INDEX = ROOT / "tools" / "templates" / "blog_index.html"
TEMPLATE_POST = ROOT / "tools" / "templates" / "blog_post.html"

LIVE_ORIGIN = "https://www.madmangomarketing.com"
CANONICAL_ORIGIN = "https://madmangomarketing.com"
USER_AGENT = "Mozilla/5.0 LineMangoBlogMigration/1.0"
PRESERVE_SLUGS = {"case-study-manifest-law-dr-26-to-dr-62"}
DOFOLLOW_RE = re.compile(r"do[\s-]?follow[\s-]?club", re.I)

PAGE_MAP = {
    "/": "",
    "/blog": "blog/",
    "/about-us": "about-us/",
    "/contact-us": "contact/",
    "/contact": "contact/",
    "/seo": "seo/",
    "/seo-content-creation": "services/content-creation/",
    "/seo-backlink-building": "services/backlink-building/",
    "/ai-seo-agents": "services/ai-seo-agents/",
    "/seo-service/charlotte": "locations/charlotte/",
    "/seo-service/clearwater": "locations/clearwater/",
    "/seo-service/clemson": "locations/clemson/",
    "/seo-service/greenville": "locations/greenville/",
    "/seo-service/spartanburg": "locations/spartanburg/",
    "/seo-service/st-petersburg": "locations/st-petersburg/",
    "/seo-service/tampa": "locations/tampa/",
}

EXISTING_SITE_PATHS = [
    "",
    "about-us/",
    "contact/",
    "seo/",
    "services/content-creation/",
    "services/backlink-building/",
    "services/ai-seo-agents/",
    "locations/charlotte/",
    "locations/clearwater/",
    "locations/clemson/",
    "locations/greenville/",
    "locations/spartanburg/",
    "locations/st-petersburg/",
    "locations/tampa/",
    "blog/",
]

CTX = ssl.create_default_context()


def fetch(url: str, binary: bool = False, retries: int = 4):
    last_err = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, context=CTX, timeout=60) as resp:
                data = resp.read()
                return data if binary else data.decode("utf-8", "replace")
        except Exception as err:  # noqa: BLE001
            last_err = err
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Failed to fetch {url}: {last_err}")


def soupify(markup: str) -> BeautifulSoup:
    return BeautifulSoup(markup, "lxml")


def text_of(node) -> str:
    if node is None:
        return ""
    return re.sub(r"\s+", " ", node.get_text(" ", strip=True)).strip()


def attr_escape(value: str) -> str:
    return html.escape(value or "", quote=True)


def slug_from_url(url: str) -> str:
    path = urllib.parse.urlparse(url).path.rstrip("/")
    return path.split("/")[-1]


def parse_display_date(value: str) -> datetime | None:
    value = (value or "").strip()
    for fmt in ("%B %d, %Y", "%b %d, %Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(value, fmt)
        except ValueError:
            continue
    return None


def iso_date(dt: datetime | None) -> str:
    if not dt:
        return ""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.date().isoformat()


def last_published(markup: str) -> datetime | None:
    match = re.search(r"Last Published:\s*([^<]+)", markup)
    if not match:
        return None
    raw = match.group(1).replace("(Coordinated Universal Time)", "").strip()
    try:
        return parsedate_to_datetime(raw)
    except (TypeError, ValueError, IndexError):
        return None


def meta_content(soup: BeautifulSoup, **attrs) -> str:
    tag = soup.find("meta", attrs=attrs)
    if tag and tag.get("content"):
        return tag["content"].strip()
    return ""


def is_dofollow_club(*parts: str) -> bool:
    blob = " ".join(p or "" for p in parts)
    return bool(DOFOLLOW_RE.search(blob) or "the-dofollow-club" in blob.lower())


def collect_dofollow_club_posts() -> list[dict]:
    sitemap = fetch(f"{LIVE_ORIGIN}/sitemap.xml")
    found = []
    seen = set()
    for loc in re.findall(r"<loc>(.*?)</loc>", sitemap):
        path = urllib.parse.urlparse(loc).path.rstrip("/")
        if path.startswith("/the-dofollow-club/") and path != "/the-dofollow-club":
            slug = path.split("/")[-1]
            if slug not in seen:
                seen.add(slug)
                found.append({"slug": slug, "url": loc, "title": slug})
    try:
        hub = soupify(fetch(f"{LIVE_ORIGIN}/the-dofollow-club"))
        for a in hub.select("a[href]"):
            href = a.get("href") or ""
            path = urllib.parse.urlparse(urllib.parse.urljoin(LIVE_ORIGIN, href)).path.rstrip("/")
            if path.startswith("/the-dofollow-club/") and path != "/the-dofollow-club":
                slug = path.split("/")[-1]
                if slug not in seen:
                    seen.add(slug)
                    found.append(
                        {
                            "slug": slug,
                            "url": urllib.parse.urljoin(LIVE_ORIGIN, path),
                            "title": text_of(a) or slug,
                        }
                    )
    except Exception:
        pass
    return found


def collect_live_posts() -> tuple[list[str], dict]:
    sitemap = fetch(f"{LIVE_ORIGIN}/sitemap.xml")
    sitemap_posts = []
    sitemap_dofollow = []
    for loc in re.findall(r"<loc>(.*?)</loc>", sitemap):
        path = urllib.parse.urlparse(loc).path.rstrip("/")
        if path.startswith("/blog/") and path != "/blog":
            sitemap_posts.append(path.split("/")[-1])
        if is_dofollow_club(path, loc):
            sitemap_dofollow.append(loc)

    listing_html = fetch(f"{LIVE_ORIGIN}/blog")
    listing = soupify(listing_html)
    listing_cards = []
    listing_slugs = []
    for card in listing.select("a.blog-card-new"):
        href = card.get("href") or ""
        slug = slug_from_url(href)
        if not slug:
            continue
        listing_slugs.append(slug)
        img = card.select_one("img")
        texts = [text_of(node) for node in card.select(".text-block-25")]
        date_display = next((t for t in reversed(texts) if parse_display_date(t)), "")
        category = texts[0] if texts and texts[0] not in {"•", date_display} else ""
        title = text_of(card.select_one("h2"))
        listing_cards.append(
            {
                "slug": slug,
                "title": title,
                "excerpt": text_of(card.select_one("p")),
                "date_display": date_display,
                "category": category,
                "image": img.get("src") if img else "",
                "image_alt": (img.get("alt") or "").strip() if img else "",
            }
        )

    # Cross-check category archives for extra /blog/ links. Skip the Do Follow Club archive.
    extra = set()
    for cat in (
        "backlinks",
        "content",
        "technical-seo",
        "unsolicited-excellence-in-seo-award",
        "why-choose-mad-mango",
    ):
        try:
            cat_html = fetch(f"{LIVE_ORIGIN}/category/{cat}")
        except Exception:
            continue
        for href in re.findall(r'href="(/blog/[^"]+)"', cat_html):
            extra.add(slug_from_url(href))

    listing_by_slug = {card["slug"]: card for card in listing_cards}
    excluded = []
    all_slugs = []
    seen = set()
    for slug in listing_slugs + sitemap_posts + sorted(extra):
        if not slug or slug in seen:
            continue
        seen.add(slug)
        card = listing_by_slug.get(slug, {})
        if is_dofollow_club(slug, card.get("title", ""), card.get("category", "")):
            excluded.append(
                {
                    "slug": slug,
                    "title": card.get("title") or slug,
                    "reason": "Do Follow Club blog post",
                }
            )
            continue
        all_slugs.append(slug)

    dofollow_posts = collect_dofollow_club_posts()
    for post in dofollow_posts:
        excluded.append(
            {
                "slug": post["slug"],
                "title": post.get("title") or post["slug"],
                "url": post.get("url"),
                "reason": "Do Follow Club series post",
            }
        )

    report = {
        "source": "webflow",
        "wordpress_rest": "https://madmangomarketing.com/wp-json/wp/v2/posts returned 404",
        "sitemap_index": "https://madmangomarketing.com/sitemap_index.xml returned 404",
        "sitemap": f"{LIVE_ORIGIN}/sitemap.xml",
        "listing_count": len(listing_slugs),
        "sitemap_count": len(sitemap_posts),
        "category_extra": sorted(extra - set(listing_slugs) - set(sitemap_posts)),
        "dofollow_club_excluded": excluded,
        "dofollow_club_excluded_count": len(excluded),
        "sitemap_dofollow_urls": sitemap_dofollow,
        "slugs": all_slugs,
        "listing_cards": listing_cards,
    }
    return all_slugs, report


def original_image_url(url: str) -> str:
    if not url:
        return ""
    url = urllib.parse.urljoin(LIVE_ORIGIN, url)
    # Prefer the original asset over Webflow responsive variants.
    url = re.sub(r"-p-\d+(?=\.(?:png|jpe?g|gif|webp|svg))", "", url, flags=re.I)
    return url


def local_image_name(url: str, prefix: str) -> str:
    parsed = urllib.parse.urlparse(url)
    raw = urllib.parse.unquote(Path(parsed.path).name)
    raw = re.sub(r"[^A-Za-z0-9._-]+", "-", raw).strip("-._") or "image"
    stem = Path(raw).stem[:60]
    digest = hashlib.sha1(url.encode("utf-8")).hexdigest()[:8]
    return f"{prefix}-{stem}-{digest}"


def download_and_optimize(url: str, dest_dir: Path, prefix: str) -> str:
    dest_dir.mkdir(parents=True, exist_ok=True)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    url = original_image_url(url)
    parsed = urllib.parse.urlparse(url)
    ext = Path(parsed.path).suffix.lower() or ".bin"
    cache_name = hashlib.sha1(url.encode("utf-8")).hexdigest() + ext
    cache_path = CACHE_DIR / cache_name
    if not cache_path.exists():
        cache_path.write_bytes(fetch(url, binary=True))

    base = local_image_name(url, prefix)
    if ext == ".svg":
        out = dest_dir / f"{base}.svg"
        out.write_bytes(cache_path.read_bytes())
        return out.name

    webp_path = dest_dir / f"{base}.webp"
    try:
        with Image.open(cache_path) as im:
            if im.mode in ("P", "LA"):
                im = im.convert("RGBA")
            elif im.mode not in ("RGB", "RGBA"):
                im = im.convert("RGB")
            if max(im.size) > 1600:
                im.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
            save_kwargs = {"quality": 82, "method": 6}
            if im.mode == "RGBA":
                save_kwargs["exact"] = True
            im.save(webp_path, "WEBP", **save_kwargs)
        return webp_path.name
    except Exception:
        # Fall back to cwebp, then to the original bytes.
        try:
            subprocess.run(
                ["cwebp", "-q", "82", str(cache_path), "-o", str(webp_path)],
                check=True,
                capture_output=True,
            )
            return webp_path.name
        except Exception:
            fallback = dest_dir / f"{base}{ext if ext != '.bin' else '.img'}"
            fallback.write_bytes(cache_path.read_bytes())
            return fallback.name


def relative_from(page_dir: Path, target: Path) -> str:
    return Path(os_relpath(target, page_dir)).as_posix()


def os_relpath(target: Path, start: Path) -> str:
    return str(Path(target).resolve().relative_to(ROOT) if False else Path(
        __import__("os").path.relpath(target, start)
    ))


def rewrite_href(href: str, page_dir: Path, post_slugs: set[str]) -> str:
    if not href:
        return href
    href = href.strip()
    if href.startswith(("#", "mailto:", "tel:", "javascript:")):
        return href

    parsed = urllib.parse.urlparse(href)
    host = (parsed.netloc or "").lower()
    path = parsed.path or ""
    is_internal = (not host) or host.endswith("madmangomarketing.com")
    if not is_internal:
        return href

    clean = path.rstrip("/") or "/"
    fragment = f"#{parsed.fragment}" if parsed.fragment else ""
    query = f"?{parsed.query}" if parsed.query else ""

    if clean.startswith("/blog/") and clean != "/blog":
        slug = clean.split("/")[-1]
        if slug in post_slugs:
            target = BLOG_DIR / slug
            rel = relative_from(page_dir, target)
            if not rel.endswith("/"):
                rel += "/"
            return rel + fragment

    mapped = PAGE_MAP.get(clean)
    if mapped is not None:
        if mapped == "":
            rel = relative_from(page_dir, ROOT / "index.html").replace("index.html", "")
            return rel + fragment
        target = ROOT / mapped
        rel = relative_from(page_dir, target)
        if not rel.endswith("/"):
            rel += "/"
        return rel + fragment

    if host.endswith("madmangomarketing.com") or href.startswith("/"):
        # Keep unmigrated live paths absolute so they still resolve on the current domain.
        abs_url = urllib.parse.urljoin(CANONICAL_ORIGIN + "/", clean.lstrip("/"))
        if clean == "/":
            abs_url = CANONICAL_ORIGIN + "/"
        return abs_url + query + fragment
    return href


def clean_alt(alt: str, fallback: str) -> str:
    alt = re.sub(r"\s+", " ", (alt or "").replace("\xa0", " ")).strip()
    alt = re.sub(r"\s+img$", "", alt, flags=re.I).strip()
    if not alt:
        alt = fallback
    return alt


def unwrap_useless(node: Tag) -> None:
    for embed in list(node.select(".w-embed")):
        if not text_of(embed) and not embed.find(["img", "iframe", "video", "table"]):
            embed.decompose()
            continue
        embed.unwrap()
    for div in list(node.find_all("div")):
        if div.find(["img", "iframe", "video", "table", "ul", "ol", "p", "h1", "h2", "h3", "h4", "blockquote"]):
            # Keep structural wrappers that only hold a figure image.
            if div.parent and div.parent.name == "figure" and div.find("img") and not text_of(div):
                continue
            if set(div.get("class") or []) <= {"w-richtext", "rich-text-block"}:
                div.unwrap()
            continue
        if not text_of(div):
            div.decompose()


def normalize_headings(container: Tag) -> None:
    last_level = 1  # page h1 already exists
    for heading in container.find_all(re.compile(r"^h[1-6]$")):
        level = int(heading.name[1])
        if level == 1:
            level = 2
        if level > last_level + 1:
            level = last_level + 1
        heading.name = f"h{level}"
        last_level = level
        # Drop presentational underline wrappers but keep the text.
        for u in heading.find_all("u"):
            u.unwrap()


def serialize_inner(container: Tag) -> str:
    parts = []
    for child in container.children:
        if isinstance(child, NavigableString):
            text = str(child)
            if text.strip():
                parts.append(html.escape(text))
            continue
        parts.append(str(child))
    return "\n".join(parts)


def process_body(
    wrapper: Tag,
    slug: str,
    title: str,
    page_dir: Path,
    post_slugs: set[str],
    featured_url: str,
) -> tuple[str, str, list[str]]:
    dest_dir = ASSET_DIR / slug
    local_images = []
    featured_local = ""

    featured = wrapper.select_one("img.image-17")
    if featured and featured.get("src"):
        featured_url = featured.get("src")
    if featured_url:
        name = download_and_optimize(featured_url, dest_dir, "featured")
        featured_local = f"../../assets/blog/{slug}/{name}"
        local_images.append(str((dest_dir / name).relative_to(ROOT)))
        if featured:
            featured.decompose()

    rich = wrapper.select_one(".w-richtext") or wrapper
    # Related-post cards embedded in the article become a simple local link.
    for card in list(rich.select("a.blog-card-new, .blog-preview")):
        href = card.get("href") or ""
        if not href:
            link = card.select_one("a[href]")
            href = link.get("href") if link else ""
        heading = text_of(card.select_one("h2, h3, h4")) or text_of(card) or "Related post"
        replacement = soupify(
            f'<p class="related-post"><a href="{html.escape(href, quote=True)}">Related: {html.escape(heading)}</a></p>'
        ).p
        target = card
        if card.parent and card.parent.name in {"div", "figure"} and card.parent.select_one("a.blog-card-new, .blog-preview") is card:
            target = card.parent
        target.replace_with(replacement)
    unwrap_useless(rich)

    img_index = 1
    for img in list(rich.find_all("img")):
        src = img.get("src") or ""
        if not src:
            img.decompose()
            continue
        name = download_and_optimize(src, dest_dir, f"img{img_index:02d}")
        img_index += 1
        local_images.append(str((dest_dir / name).relative_to(ROOT)))
        img["src"] = f"../../assets/blog/{slug}/{name}"
        img["alt"] = clean_alt(img.get("alt") or "", title)
        for attr in ("srcset", "sizes", "width", "height", "class", "loading"):
            if attr in img.attrs:
                del img.attrs[attr]
        img["loading"] = "lazy"

    for iframe in rich.find_all("iframe"):
        src = iframe.get("src") or ""
        iframe["src"] = src
        iframe["loading"] = "lazy"
        iframe["title"] = iframe.get("title") or f"{title} embed"
        for attr in ("class", "width", "height", "frameborder", "allowfullscreen"):
            if attr in iframe.attrs and attr != "allowfullscreen":
                del iframe.attrs[attr]
        wrap = soupify("<div class='embed'></div>").div
        iframe.replace_with(wrap)
        wrap.append(iframe)

    for tag in rich.find_all(True):
        if tag.name == "a" and tag.get("href"):
            tag["href"] = rewrite_href(tag["href"], page_dir, post_slugs)
            href = tag["href"]
            if href.startswith("http") and "madmangomarketing.com" not in href:
                tag["rel"] = "noopener"
                tag["target"] = "_blank"
        # Drop Webflow presentation attributes.
        for attr in list(tag.attrs):
            if attr in {"style", "role"}:
                del tag.attrs[attr]
                continue
            if attr in {"class", "id"} and tag.name not in {"a"}:
                if tag.name == "div" and "embed" in (tag.get("class") or []):
                    continue
                if tag.name == "img":
                    continue
                del tag.attrs[attr]
            elif attr.startswith("data-"):
                del tag.attrs[attr]

    normalize_headings(rich)

    # Convert leftover empty paragraphs, including Webflow zero-width spacers.
    for p in list(rich.find_all("p")):
        visible = text_of(p).replace("\u200d", "").replace("\xa0", "").strip()
        if not visible and not p.find(["img", "iframe"]):
            p.decompose()

    body_html = serialize_inner(rich)
    # Indent body for readability.
    body_html = "\n".join("    " + line if line.strip() else line for line in body_html.splitlines())
    return featured_local, body_html, local_images


def extract_post(slug: str, listing_meta: dict, post_slugs: set[str]) -> dict:
    url = f"{LIVE_ORIGIN}/blog/{slug}"
    markup = fetch(url)
    soup = soupify(markup)
    wrapper = soup.select_one(".blog-wrapper")
    if wrapper is None:
        raise RuntimeError(f"No blog wrapper found for {slug}")

    title = text_of(soup.find("h1")) or listing_meta.get("title") or slug
    seo_title = text_of(soup.find("title")) or title
    description = meta_content(soup, name="description") or listing_meta.get("excerpt") or title
    date_display = ""
    hero = soup.select_one(".blog-temp-hero .text-block-23")
    if hero:
        date_display = text_of(hero)
    if not date_display:
        date_display = listing_meta.get("date_display") or ""
    published = parse_display_date(date_display)
    modified = last_published(markup) or published

    categories = [text_of(a) for a in soup.select("a.link-6") if text_of(a)]
    # The category list on the template includes every site category; prefer listing category.
    category = listing_meta.get("category") or ""

    og_title = meta_content(soup, property="og:title") or seo_title
    og_description = meta_content(soup, property="og:description") or description
    og_image_live = meta_content(soup, property="og:image")

    featured_img = wrapper.select_one("img.image-17")
    featured_url = ""
    featured_alt = title
    if featured_img:
        featured_url = featured_img.get("src") or ""
        featured_alt = clean_alt(featured_img.get("alt") or "", title)
    elif listing_meta.get("image"):
        featured_url = listing_meta["image"]
        featured_alt = clean_alt(listing_meta.get("image_alt") or "", title)
    elif og_image_live:
        featured_url = og_image_live

    page_dir = BLOG_DIR / slug
    featured_local, body_html, local_images = process_body(
        wrapper, slug, title, page_dir, post_slugs, featured_url
    )

    excerpt = listing_meta.get("excerpt") or description
    return {
        "slug": slug,
        "url": url,
        "title": title,
        "seo_title": seo_title,
        "description": description,
        "og_title": og_title,
        "og_description": og_description,
        "date_display": date_display,
        "date_published": iso_date(published),
        "date_modified": iso_date(modified) or iso_date(published),
        "author": "Mad Mango Marketing",
        "category": category,
        "categories": categories,
        "excerpt": excerpt,
        "featured_alt": featured_alt,
        "featured_local": featured_local,
        "body_html": body_html,
        "local_images": local_images,
        "canonical": f"{CANONICAL_ORIGIN}/blog/{slug}/",
    }


def render(template: str, mapping: dict) -> str:
    out = template
    for key, value in mapping.items():
        out = out.replace("{{" + key + "}}", value)
    return out


def write_post(post: dict) -> None:
    page_dir = BLOG_DIR / post["slug"]
    page_dir.mkdir(parents=True, exist_ok=True)
    hero = ""
    og_image = f"{CANONICAL_ORIGIN}/assets/brand/mad-mango-seo-lens.svg"
    if post["featured_local"]:
        hero = (
            f'    <img class="hero-img" src="{post["featured_local"]}" '
            f'alt="{attr_escape(post["featured_alt"])}">\n'
        )
        og_image = f"{CANONICAL_ORIGIN}/assets/blog/{post['slug']}/{Path(post['featured_local']).name}"

    jsonld = {
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        "headline": post["title"],
        "description": post["description"],
        "datePublished": post["date_published"],
        "dateModified": post["date_modified"] or post["date_published"],
        "author": {"@type": "Organization", "name": post["author"]},
        "publisher": {
            "@type": "Organization",
            "name": "Mad Mango Marketing",
            "logo": {
                "@type": "ImageObject",
                "url": f"{CANONICAL_ORIGIN}/assets/logo.png",
            },
        },
        "image": og_image,
        "mainEntityOfPage": {"@type": "WebPage", "@id": post["canonical"]},
    }
    html_out = render(
        TEMPLATE_POST.read_text(encoding="utf-8"),
        {
            "title": attr_escape(post["seo_title"]),
            "description": attr_escape(post["description"]),
            "canonical": attr_escape(post["canonical"]),
            "og_title": attr_escape(post["og_title"]),
            "og_description": attr_escape(post["og_description"]),
            "og_image": attr_escape(og_image),
            "jsonld": json.dumps(jsonld, indent=2, ensure_ascii=False),
            "date_display": html.escape(post["date_display"]),
            "heading": html.escape(post["title"]),
            "hero": hero,
            "body": post["body_html"],
        },
    )
    (page_dir / "index.html").write_text(html_out, encoding="utf-8")


def write_index(posts: list[dict]) -> None:
    cards = []
    for post in posts:
        img_html = ""
        if post.get("index_image"):
            img_html = (
                f'    <img src="{post["index_image"]}" alt="{attr_escape(post.get("index_alt") or post["title"])}">\n'
            )
        cards.append(
            "\n".join(
                [
                    f'  <a class="card" href="{post["slug"]}/">',
                    img_html.rstrip("\n"),
                    "    <div>",
                    f'      <p class="date">{html.escape(post["date_display"])}</p>',
                    f'      <h2>{html.escape(post["title"])}</h2>',
                    f'      <p>{html.escape(post["excerpt"])}</p>',
                    "    </div>",
                    "  </a>",
                ]
            )
        )
    first_image = next((p.get("og_image_abs") for p in posts if p.get("og_image_abs")), f"{CANONICAL_ORIGIN}/assets/logo.png")
    html_out = render(
        TEMPLATE_INDEX.read_text(encoding="utf-8"),
        {
            "title": "Blog | Mad Mango Marketing",
            "description": attr_escape(
                "SEO notes, case studies, and practical guides from Mad Mango Marketing."
            ),
            "canonical": f"{CANONICAL_ORIGIN}/blog/",
            "og_title": "Blog | Mad Mango Marketing",
            "og_description": attr_escape(
                "SEO notes, case studies, and practical guides from Mad Mango Marketing."
            ),
            "og_image": first_image,
            "cards": "\n".join(cards),
        },
    )
    (BLOG_DIR / "index.html").write_text(html_out, encoding="utf-8")


def write_sitemap(posts: list[dict]) -> None:
    urls = [f"{CANONICAL_ORIGIN}/{path}" for path in EXISTING_SITE_PATHS]
    for post in posts:
        urls.append(post["canonical"])
    # Preserve uniqueness while keeping homepage first.
    seen = set()
    ordered = []
    for url in urls:
        if url not in seen:
            seen.add(url)
            ordered.append(url)
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for url in ordered:
        lines.append("  <url>")
        lines.append(f"    <loc>{html.escape(url)}</loc>")
        lines.append("  </url>")
    lines.append("</urlset>")
    (ROOT / "sitemap.xml").write_text("\n".join(lines) + "\n", encoding="utf-8")


def preserved_manifest_post() -> dict:
    return {
        "slug": "case-study-manifest-law-dr-26-to-dr-62",
        "title": "CASE STUDY - Manifest Law: DR 26 to DR 62 in 16 Months",
        "excerpt": "See how Mad Mango Marketing built off-site authority for Manifest Law: DR 26 to DR 62 in 16 months, six data studies and 112 placements, Jun 2025–Sep 2026.",
        "date_display": "November 6, 2026",
        "date_published": "2026-11-06",
        "canonical": f"{CANONICAL_ORIGIN}/blog/case-study-manifest-law-dr-26-to-dr-62/",
        "index_image": "../assets/blog/manifest-law-cover.png",
        "index_alt": "Manifest Law case study: DR 26 to DR 62 in 16 months, Jun 2025 to Sep 2026.",
        "og_image_abs": f"{CANONICAL_ORIGIN}/assets/blog/manifest-law-cover.png",
        "preserved": True,
    }


def main() -> int:
    slugs, report = collect_live_posts()
    print(f"Found {len(slugs)} live blog posts")
    listing_by_slug = {card["slug"]: card for card in report["listing_cards"]}
    post_slugs = set(slugs)
    migrated = []

    for i, slug in enumerate(slugs, 1):
        print(f"[{i}/{len(slugs)}] {slug}")
        if slug in PRESERVE_SLUGS:
            post = preserved_manifest_post()
            listing = listing_by_slug.get(slug, {})
            if listing.get("excerpt"):
                post["excerpt"] = listing["excerpt"]
            if listing.get("date_display"):
                post["date_display"] = listing["date_display"]
            if listing.get("title"):
                post["title"] = listing["title"]
            migrated.append(post)
            continue
        listing = listing_by_slug.get(slug, {})
        if is_dofollow_club(slug, listing.get("title", ""), listing.get("category", "")):
            print(f"  skip Do Follow Club post: {slug}")
            continue
        post = extract_post(slug, listing, post_slugs)
        if is_dofollow_club(post.get("slug", ""), post.get("title", ""), post.get("category", "")):
            print(f"  skip Do Follow Club post after extract: {slug}")
            continue
        write_post(post)
        post["index_image"] = (
            f"../assets/blog/{slug}/{Path(post['featured_local']).name}"
            if post["featured_local"]
            else ""
        )
        post["index_alt"] = post["featured_alt"]
        post["og_image_abs"] = (
            f"{CANONICAL_ORIGIN}/assets/blog/{slug}/{Path(post['featured_local']).name}"
            if post["featured_local"]
            else ""
        )
        # Drop bulky body from inventory.
        inventory_post = {k: v for k, v in post.items() if k != "body_html"}
        migrated.append(inventory_post)

    def sort_key(post: dict):
        dt = parse_display_date(post.get("date_display") or "") or datetime.min
        return dt

    migrated_sorted = sorted(migrated, key=sort_key, reverse=True)
    write_index(migrated_sorted)
    write_sitemap(migrated_sorted)

    inventory = {
        **report,
        "migrated_count": len(migrated_sorted),
        "preserved_slugs": sorted(PRESERVE_SLUGS),
        "dofollow_club_excluded_count": report.get("dofollow_club_excluded_count", 0),
        "posts": migrated_sorted,
    }
    INVENTORY_PATH.write_text(json.dumps(inventory, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {len(migrated_sorted)} posts, blog index, and sitemap.xml")
    return 0


if __name__ == "__main__":
    sys.exit(main())
