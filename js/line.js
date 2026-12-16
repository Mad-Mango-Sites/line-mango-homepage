(() => {
  // Reverse-scroll line mango, v3. The main path is built top-down (mango -> vine -> sprout in
  // frame 4) and revealed from its END: the seed story plays at the bottom on load, the vine grows
  // as the visitor scrolls up, and the mango completes at the top above the lead form.
  const NS = 'http://www.w3.org/2000/svg';
  const root = document.documentElement;
  const svg = document.getElementById('art');
  const line = document.getElementById('line');
  const head = document.getElementById('head');
  const leavesG = document.getElementById('leaves');
  const summit = document.getElementById('summit-copy');
  const panels = Array.from(document.querySelectorAll('.panel'));
  const forceEnd = /[?&]end=1/.test(location.search);
  if (forceEnd) root.classList.add('end'); else root.classList.add('pre');
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  const introKind = document.body.dataset.intro || '';
  const SPROUT_AT = introKind === 'write' ? 1750 : (introKind ? 1500 : 7300);
  const SPROUT_MS = introKind === 'write' ? 650 : (introKind ? 800 : 1600);
  const SCENE_END = SPROUT_AT + SPROUT_MS;
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stage = document.getElementById('stage');
  const nudge = document.getElementById('nudge');
  const SAMPLES = 1600;

  let total = 0, L0 = 0, Lstem = 0, ys = [], nodes = [], docH = 0, exitY = 0, stemTopY = 0;
  let D = 0, t0 = null, last = 0, ready = false, userMoved = false, firstBuild = true;
  let lastScrollY = null, lockedVh = window.innerHeight;
  let sequence = [], revealCursor = 0, revealStartedAt = 0;
  const REVEAL_MS = 1100;
  const ease = p => p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  const f = n => Math.round(n * 10) / 10;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const cr = (pts) => {
    const n = pts.length, out = [];
    const g = i => pts[Math.max(0, Math.min(n - 1, i))];
    for (let i = 0; i < n - 1; i++) {
      const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
      out.push([p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]]);
    }
    return out;
  };

  // frame strip drawings (static single-line art from tools/panels.py)
  panels.forEach((fig, i) => {
    const s = fig.querySelector('svg');
    (window.PANELS['p' + (i + 1)] || []).forEach(d => {
      const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('pathLength', 1); s.appendChild(p);
    });
  });
  // ---- single-stage landing scene (stage viewBox 0 0 1200 400), art from tools/scene.py
  const SC = window.SCENE, G = SC.G, CX = SC.CX;
  const $ = id => document.getElementById(id);
  const mk = (g, d) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); g.appendChild(p); return p; };
  const hand1 = $('sc-hand1'), handL = $('sc-handL'), handR = $('sc-handR'), seedG = $('sc-seed'), canG = $('sc-can'), dropsG = $('sc-drops');
  SC.hand1.forEach(d => mk(hand1, d)); SC.handL.forEach(d => mk(handL, d)); SC.handR.forEach(d => mk(handR, d));
  SC.can.forEach(d => mk(canG, d));
  const seedP = mk(seedG, SC.seed);
  const SEED0 = [CX + 1, 283], SEED1 = [CX, G + 1];
  const drops = [];
  for (let i = 0; i < 7; i++) drops.push(mk(dropsG, SC.drop));
  dropsG.style.opacity = 1;
  const ground = $('sc-ground'), pile = $('sc-pile');
  pile.style.display = 'none';
  const smooth = p => p * p * (3 - 2 * p);
  const eo = p => 1 - Math.pow(1 - p, 3), ei = p => p * p * p;
  const seg = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
  const moundH = (x, m) => { const t = (x - (CX - 76)) / 152; return t <= 0 || t >= 1 ? 0 : 26 * m * Math.pow(Math.sin(Math.PI * t), 0.9); };
  function groundD(m) {
    let d = '';
    for (let x = 20; x <= 1180; x += 6) {
      const hole = 9 * Math.exp(-Math.pow((x - CX) / 16, 2)) * (1 - m);
      d += (x === 20 ? 'M' : ' L') + x + ',' + f(G + hole - moundH(x, m));
    }
    return d;
  }
  const CAN_S = 1.25, CAN_T = [455, -8], TILT = -28;
  const roseAt = a => {
    const r = a * Math.PI / 180, vx = SC.rose[0] - SC.canPivot[0], vy = SC.rose[1] - SC.canPivot[1];
    return [CAN_T[0] + CAN_S * (SC.canPivot[0] + vx * Math.cos(r) - vy * Math.sin(r)), CAN_T[1] + CAN_S * (SC.canPivot[1] + vx * Math.sin(r) + vy * Math.cos(r))];
  };
  const tr = (g, x, y, o, extra) => { g.setAttribute('transform', 'translate(' + f(x) + ',' + f(y) + ')' + (extra || '')); g.style.opacity = o; };
  // in/out move: p goes 0 (off) -> 1 (on)
  // Tip of each service intro, in stage viewBox units. The first point is where
  // the page line takes over; the stroke draws toward that tip, then scroll
  // carries it up the page.
  const INTRO_TIP = {
    write: [[620, 114], [650, 188], [678, 258]],
    links: [[660, 70], [660, 158]],
    agents: [[600, 78], [600, 168]]
  };
  let introBuilt = false;
  function serviceScene(el) {
    const svgS = stage.querySelector('svg');
    if (!introBuilt) {
      const g = document.createElementNS(NS, 'g');
      g.id = 'svc-intro';
      g.setAttribute('style', 'opacity:1');
      const add = (d) => {
        const p = document.createElementNS(NS, 'path');
        p.setAttribute('d', d);
        p.setAttribute('pathLength', '1');
        p.style.strokeDasharray = '1';
        p.style.strokeDashoffset = '1';
        g.appendChild(p);
        return p;
      };
      const parts = [];
      if (introKind === 'write') {
        parts.push(add('M400 136 H700 Q726 136 726 162 V296 Q726 322 700 322 H400 Q374 322 374 296 V162 Q374 136 400 136'));
        // Cursive, drawn while the hand moves. Not ruled lines.
        parts.push(add('M430 178 C458 158 486 198 514 174 C542 150 568 196 600 170'));
        parts.push(add('M428 222 C462 198 488 246 524 218 C558 192 590 242 628 214'));
        parts.push(add('M432 266 C458 248 478 286 508 262 C534 242 552 278 578 258'));
        const hand = document.createElementNS(NS, 'g');
        hand.id = 'svc-hand';
        hand.setAttribute('style', 'opacity:1');
        ['M732 222 C786 214 842 242 882 280 C908 306 914 328 898 342',
         'M732 220 C708 202 678 190 654 200',
         'M804 302 C762 282 710 252 670 222 C658 210 650 206 656 204',
         'M750 218 C746 188 734 166 724 174 C732 158 750 170 754 192',
         'M774 222 C772 194 762 174 754 182',
         'M796 230 C796 206 788 192 780 198',
         'M872 312 C906 296 930 314 922 336'].forEach(d => {
          const p = add(d);
          hand.appendChild(p);
          parts.push(p);
        });
        g.appendChild(hand);
        g._hand = hand;
      } else if (introKind === 'links') {
        parts.push(add('M500 230 C500 168 640 168 640 230 C640 292 500 292 500 230'));
        parts.push(add('M590 196 C590 134 730 134 730 196 C730 258 590 258 590 196'));
      } else {
        parts.push(add('M520 168 H680 Q704 168 704 192 V286 Q704 310 680 310 H520 Q496 310 496 286 V192 Q496 168 520 168'));
        parts.push(add('M566 230 m-8 0 a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0'));
        parts.push(add('M634 230 m-8 0 a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0'));
        parts.push(add('M572 268 H628'));
      }
      svgS.appendChild(g);
      g._parts = parts;
      introBuilt = true;
    }
    const g = svgS.querySelector('#svc-intro');
    const show = (p, a, b) => {
      const t = reduce ? 1 : ease(clamp((el - a) / (b - a), 0, 1));
      p.style.strokeDashoffset = String(1 - t);
    };
    const parts = g._parts;
    if (introKind === 'write') {
      show(parts[0], 0, 480);
      show(parts[1], 520, 980);
      show(parts[2], 980, 1420);
      show(parts[3], 1420, 1780);
      for (let i = 4; i < parts.length; i++) show(parts[i], 280, 900);
      const hand = g._hand;
      // Pinch sits on the pencil at rest. While writing it tracks each stroke, then lifts clear.
      const keys = reduce
        ? [[0, 0, 0]]
        : [[0, 90, 16], [500, -210, -28], [980, -40, -36], [1420, -200, 8], [1780, -50, 12], [2300, 0, 0], [3000, 86, -96]];
      let x = keys[0][1], y = keys[0][2];
      for (let i = 1; i < keys.length; i++) {
        if (el <= keys[i][0]) {
          const p = clamp((el - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]), 0, 1);
          const e = ease(p);
          x = keys[i - 1][1] + (keys[i][1] - keys[i - 1][1]) * e;
          y = keys[i - 1][2] + (keys[i][2] - keys[i - 1][2]) * e;
          break;
        }
        x = keys[i][1]; y = keys[i][2];
      }
      hand.setAttribute('transform', 'translate(' + f(x) + ',' + f(y) + ')');
    } else if (introKind === 'links') {
      show(parts[0], 0, 700);
      show(parts[1], 450, 1200);
    } else {
      show(parts[0], 0, 700);
      show(parts[1], 550, 900);
      show(parts[2], 700, 1050);
      show(parts[3], 850, 1150);
    }
    return reduce || el >= SPROUT_AT + SPROUT_MS;
  }

  function scene(el) {
    if (introKind) return serviceScene(el);
    if (forceEnd || reduce || el >= SCENE_END) el = 1e9;
    ground.style.strokeDasharray = 1; ground.style.strokeDashoffset = 1 - eo(seg(el, 0, 800));
    // 1 drop the seed
    const h1in = eo(seg(el, 300, 1300)), h1out = ei(seg(el, 1800, 2500)), h1 = h1in * (1 - h1out);
    tr(hand1, -190 * (1 - h1in) - 170 * h1out, -200 * (1 - h1in) - 170 * h1out, h1);
    const fall = ei(seg(el, 1550, 1950));
    const m = smooth(seg(el, 3150, 3950));
    const sx = SEED0[0] + (SEED1[0] - SEED0[0]) * fall, syy = SEED0[1] + (SEED1[1] - SEED0[1]) * fall;
    tr(seedG, sx, syy, Math.min(seg(el, 900, 1300), 1 - seg(m, .35, .6)));
    // 2 cover it
    const hin = eo(seg(el, 2400, 3150)), hout = ei(seg(el, 3950, 4600)), push = smooth(seg(el, 3150, 3900)), hh = hin * (1 - hout);
    tr(handL, -170 * (1 - hin) - 150 * hout + 22 * push, -150 * (1 - hin) - 150 * hout + 4 * push, hh);
    tr(handR, 170 * (1 - hin) + 150 * hout - 22 * push, -150 * (1 - hin) - 150 * hout + 4 * push, hh);
    ground.setAttribute('d', groundD(m));
    // 3 water it
    const cin = eo(seg(el, 4500, 5200)), cout = ei(seg(el, 7100, 7800)), cc = cin * (1 - cout);
    const tilt = TILT * (smooth(seg(el, 5200, 5700)) - smooth(seg(el, 6750, 7250)));
    tr(canG, CAN_T[0] + 280 * (1 - cin) + 240 * cout, CAN_T[1] - 70 * (1 - cin) - 120 * cout, cc,
      ' scale(' + CAN_S + ') rotate(' + f(tilt) + ',' + SC.canPivot[0] + ',' + SC.canPivot[1] + ')');
    const rose = roseAt(TILT);
    drops.forEach((p, i) => {
      const t0 = 5600 + i * 150, q = seg(el, t0, t0 + 420);
      const x0 = rose[0] + (i - 3) * 3, y0 = rose[1] + 6 + (i % 2) * 3;
      const x1 = CX, y1 = G - moundH(CX, 1) - 6;
      const qq = q * q;
      p.setAttribute('transform', 'translate(' + f(x0 + (x1 - x0) * q) + ',' + f(y0 + (y1 - y0) * qq) + ') scale(' + (1 - .4 * seg(q, .85, 1)) + ',' + (1 - .5 * seg(q, .85, 1)) + ')');
      p.style.opacity = q > 0 && q < 1 ? 1 - seg(q, .85, 1) : 0;
    });
    return el >= SCENE_END;
  }
  let lastNudge = 0;
  function poke() {
    if (forceEnd) return;
    const max = Math.max(0, root.scrollHeight - window.innerHeight);
    if (window.scrollY < max - 4) return;
    const now = performance.now();
    if (now - lastNudge < 250) return;
    lastNudge = now;
    nudge.classList.remove('show'); void nudge.offsetWidth; nudge.classList.add('show');
  }
  window.addEventListener('wheel', e => { if (e.deltaY > 0) poke(); }, { passive: true });
  window.addEventListener('keydown', e => { if (['ArrowDown', 'PageDown', ' ', 'Spacebar', 'End'].includes(e.key)) poke(); });
  let ty0 = null;
  window.addEventListener('touchstart', e => { ty0 = e.touches[0].clientY; }, { passive: true });
  window.addEventListener('touchmove', e => { if (ty0 !== null && ty0 - e.touches[0].clientY > 12) { poke(); ty0 = null; } }, { passive: true });
  nudge.addEventListener('animationend', () => nudge.classList.remove('show'));

  // sprout: stage coords for the live scene, panel-4 coords (300x300) for the printed end state
  const SPROUT_STAGE = [[600,168],[600,212],[600,236],[600,250],[588,241],[570,234],[550,236],[562,250],[584,255],[600,250],
    [612,241],[630,234],[650,236],[638,250],[616,255],[600,252],[600,282],[600,314]];
  // sprout in frame 4 (panel coords 300x300); part of the main line
  const SPROUT = [[150,20],[150,90],[150,150],[150,168],[136,160],[118,156],[104,162],[114,173],[134,175],[150,168],
    [166,161],[184,156],[198,162],[188,173],[166,175],[150,170],[150,192],[150,216]];

  function build() {
    const W = root.clientWidth;
    const mobile = W < 900;
    const s = mobile ? 1 : Math.min(1.3, Math.max(0.62, W / 1440));
    root.style.setProperty('--s', s);
    root.style.setProperty('--k', Math.min(1, (W - 84) / 390));
    svg.setAttribute('width', 0); svg.setAttribute('height', 0);
    docH = Math.max(root.scrollHeight, document.body.scrollHeight);
    svg.setAttribute('width', W); svg.setAttribute('height', docH);
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + docH);
    const sy0 = window.scrollY;

    // Same drawing as assets/mango.svg: outline and leaf only. After the outline
    // closes, the stroke follows the right edge back to the bottom so the vine
    // leaves the fruit on the outline, with no line through the middle.
    const MANGO = 'M1264 183C1284 121 1356 101 1402 129C1372 177 1304 201 1264 183C1260 197 1245.8 208.8 1241.8 220.8C1247.5 239.5 1272.7 304 1276.1 332.9C1279.5 361.8 1268.3 375.8 1262.2 394.2C1256.2 412.7 1248.3 428.4 1239.8 443.5C1231.4 458.5 1221.8 472 1211.7 484.5C1201.5 497.1 1190.4 508.4 1178.7 518.9C1167.1 529.4 1154.7 538.8 1141.7 547.4C1128.7 556 1115 563.6 1100.8 570.5C1086.6 577.4 1071.8 583.4 1056.5 588.7C1041.2 594 1025.3 598.5 1008.9 602.4C992.6 606.2 975.7 609.3 958.3 611.6C940.9 614 923.1 615.7 904.6 616.6C886.2 617.5 867.4 617.9 847.7 617C828 616.1 813.6 618.8 786.5 611.3C759.5 603.9 702.2 588.4 685.4 572.2C668.5 556.1 682.2 533 685.5 514.5C688.8 496.1 697.8 478 705.1 461.4C712.5 444.8 720.9 429.8 729.5 415C738.1 400.2 747.3 386.2 756.7 372.6C766.2 359 776.1 345.9 786.3 333.4C796.5 320.9 807.1 308.9 818 297.4C829 286 840.4 275.1 852.2 264.8C863.9 254.5 876.1 244.7 888.8 235.6C901.4 226.6 914.5 218.1 928.1 210.4C941.8 202.7 955.8 195.6 970.5 189.4C985.2 183.2 1000.4 177.7 1016.3 173.3C1032.2 168.9 1048.6 165.1 1066.1 162.8C1083.6 160.6 1091.9 150.2 1121.2 159.9C1150.5 169.6 1221.7 210.6 1241.8 220.8C1247.5 239.5 1272.7 304 1276.1 332.9C1279.5 361.8 1268.3 375.8 1262.2 394.2C1256.2 412.7 1248.3 428.4 1239.8 443.5C1231.4 458.5 1221.8 472 1211.7 484.5C1201.5 497.1 1190.4 508.4 1178.7 518.9C1167.1 529.4 1154.7 538.8 1141.7 547.4C1128.7 556 1115 563.6 1100.8 570.5C1086.6 577.4 1071.8 583.4 1056.5 588.7C1041.2 594 1025.3 598.5 1008.9 602.4C992.6 606.2 975.7 609.3 958.3 611.6C940.9 614 923.1 615.7 904.6 616.6C886.2 617.5 867.4 617.9 847.7 617';
    const slot = document.getElementById('slot').getBoundingClientRect();
    const sc = slot.width / 680, ox = slot.left, oy = slot.top + sy0;
    const P = (x, y) => f(ox + (x - 700) * sc) + ',' + f(oy + (y - 127) * sc);
    const tokens = MANGO.match(/[MC]|-?\d*\.?\d+/g);
    let d = '', ti = 0;
    while (ti < tokens.length) {
      if (tokens[ti] === 'M' || tokens[ti] === 'C') { d += tokens[ti]; ti++; continue; }
      d += P(+tokens[ti], +tokens[ti + 1]);
      ti += 2;
      if (ti < tokens.length && tokens[ti] !== 'M' && tokens[ti] !== 'C') d += ' ';
    }
    const dMango = d;
    const exit = P(847.7, 617).split(',').map(Number);
    exitY = exit[1];

    // --- down the margin beside the wide form, then into the section column
    const cx = mobile ? 8 : W / 2;
    const fr = document.getElementById('contact-form').getBoundingClientRect();
    const h1r = summit.querySelector('h1').getBoundingClientRect();
    const fTop = h1r.top + sy0, fBot = fr.bottom + sy0;
    const lm = mobile ? cx : Math.max(36, fr.left - 60);
    nodes = Array.from(document.querySelectorAll('.node')).map(el => {
      const c = el.querySelector('.copy');
      const h2 = c.querySelector('h2').getBoundingClientRect();
      return { el, copy: c, y: f(h2.top + sy0 + Math.min(30, h2.height / 2)), side: mobile ? 'right' : el.dataset.side, len: 0, g: null };
    });
    if (!mobile) {
      // Even stagger: each heading is the same distance below the one before it,
      // tight enough to sit near the previous paragraph, and far enough that
      // text on the same side never overlaps.
      nodes.forEach(n => { n.el.style.marginTop = '0px'; });
      const docTop = el => {
        const r = el.getBoundingClientRect();
        let dy = 0;
        const trn = getComputedStyle(el).transform;
        if (trn && trn !== 'none') dy = new DOMMatrix(trn).m42;
        return r.top - dy + window.scrollY;
      };
      const docBot = el => {
        const r = el.getBoundingClientRect();
        let dy = 0;
        const trn = getComputedStyle(el).transform;
        if (trn && trn !== 'none') dy = new DOMMatrix(trn).m42;
        return r.bottom - dy + window.scrollY;
      };
      const baseTop = nodes.map(n => docTop(n.copy.querySelector('h2')));
      const baseBot = nodes.map(n => docBot(n.copy));
      let pitch = 96;
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 2; j < nodes.length; j += 2) {
          const need = Math.ceil((baseBot[i] - baseTop[i] + 40) / (j - i));
          if (need > pitch) pitch = need;
        }
      }
      for (let i = 1; i < nodes.length; i++) {
        const naturalGap = baseTop[i] - baseTop[i - 1];
        nodes[i].el.style.marginTop = (pitch - naturalGap) + 'px';
      }
      nodes.forEach(n => {
        const h2 = n.copy.querySelector('h2').getBoundingClientRect();
        n.y = f(docTop(n.copy.querySelector('h2')) + Math.min(30, h2.height / 2));
      });
    } else {
      nodes.forEach(n => { n.el.style.marginTop = ''; });
    }
    const y0 = nodes[0].y;
    let joinY = y0 - 80;
    if (mobile) {
      // One bend off the bottom of the fruit: leave along the outline, then
      // turn down into the gutter. Matched tangents, no square step.
      const yEnd = Math.max(exit[1] + 42, Math.min(fTop - 4, exit[1] + 78));
      d += 'C' + f(exit[0] - 34) + ',' + f(exit[1] + 3) + ' ' + f(lm) + ',' + f(yEnd - 26) + ' ' + f(lm) + ',' + f(yEnd);
      const yDown = Math.max(yEnd + 36, fBot + 36);
      d += 'C' + f(lm) + ',' + f(yEnd + (yDown - yEnd) * 0.35) + ' ' + f(lm) + ',' + f(yEnd + (yDown - yEnd) * 0.72) + ' ' + f(lm) + ',' + f(yDown);
      d += 'L' + f(cx) + ',' + f(Math.max(yDown + 8, y0 - 40));
    } else {
      // Leave along the outline, stay above the headline, then turn down the margin.
      const under = Math.min(exit[1] + 18, fTop - 14);
      d += 'C' + f(exit[0] - 48) + ',' + f(exit[1] + 3) + ' ' + f(lm) + ',' + f(under - 22) + ' ' + f(lm) + ',' + f(under);
      const yRailTop = under;
      const yRailBot = Math.max(yRailTop + 24, fBot + 30);
      d += 'L' + f(lm) + ',' + f(yRailBot);
      // The bend into the center used to aim at a control point above its
      // start, which hooked the stroke upward. Every control stays between
      // the two ends, so this segment only moves down.
      joinY = Math.max(yRailBot + 64, y0 - 80);
      const drop = joinY - yRailBot;
      d += 'C' + f(lm) + ',' + f(yRailBot + drop * 0.55) + ' ' + f(cx) + ',' + f(yRailBot + drop * 0.8) + ' ' + f(cx) + ',' + f(joinY);
    }

    const sway = mobile ? 14 : 64;
    let sprout;
    if (introKind) {
      const st = stage.querySelector('svg').getBoundingClientRect();
      const k = st.width / 1200;
      const pts = INTRO_TIP[introKind];
      sprout = pts.map(([x, y]) => [st.left + x * k, st.top + sy0 + y * k]);
      nudge.style.top = f(Math.max(4, (pts[0][1] - (mobile ? 108 : 72)) * k)) + 'px';
    } else if (forceEnd) {
      const p4 = panels[3].querySelector('svg').getBoundingClientRect();
      const pk = p4.width / 300;
      sprout = SPROUT.map(([x, y]) => [p4.left + x * pk, p4.top + sy0 + y * pk]);
    } else {
      const st = stage.querySelector('svg').getBoundingClientRect();
      const k = st.width / 1200;
      sprout = SPROUT_STAGE.map(([x, y]) => [st.left + x * k, st.top + sy0 + y * k]);
      nudge.style.top = f(Math.max(4, (SPROUT_STAGE[0][1] - (mobile ? 108 : 72)) * k)) + 'px';
    }
    stemTopY = sprout[0][1];
    const restBox = el => {
      const r = el.getBoundingClientRect();
      let dy = 0;
      const trn = getComputedStyle(el).transform;
      if (trn && trn !== 'none') dy = new DOMMatrix(trn).m42;
      return { top: r.top - dy + sy0, bottom: r.bottom - dy + sy0, left: r.left, right: r.right };
    };
    if (mobile) {
      // Straight left gutter. Horizontal runs only in the gap under a paragraph.
      let yCur = nodes.length ? nodes[0].y - 80 : 0;
      nodes.forEach(n => {
        const box = restBox(n.copy);
        const above = Math.max(yCur, box.top - 18);
        const below = Math.max(above + 8, box.bottom + 28);
        d += 'L' + f(cx) + ',' + f(above);
        d += 'L' + f(cx) + ',' + f(below);
        yCur = below;
        n.leafY = box.top + 10;
      });
      const plant = restBox(document.querySelector('.plant-copy'));
      const gapY = Math.max(nodes[nodes.length - 1] && restBox(nodes[nodes.length - 1].copy).bottom + 28, plant.top - 36);
      const passX = Math.min(W - 10, Math.max(plant.right, 0) + 32);
      d += 'L' + f(cx) + ',' + f(gapY);
      d += 'L' + f(passX) + ',' + f(gapY);
      d += 'L' + f(passX) + ',' + f(plant.bottom + 28);
      const sx = sprout[0][0];
      const yPast = plant.bottom + 28;
      d += 'C' + f(passX) + ',' + f(yPast + 36) + ' ' + f(sx) + ',' + f(Math.max(yPast + 24, stemTopY - 28)) + ' ' + f(sx) + ',' + f(stemTopY);
    }
    let sign = 1;
    if (!mobile) {
      // One downward curve per section. Control points stay between the
      // endpoints so the stroke cannot reverse into a diagonal or a triangle.
      let yCur = joinY;
      const bulge = (y0, y1, side) => {
        const gap = Math.max(48, y1 - y0);
        const yEnd = y0 + gap;
        const mid = y0 + gap / 2;
        const bx = cx + sway * side;
        d += 'C' + f(cx) + ',' + f(y0 + gap * .34) + ' ' + f(bx) + ',' + f(mid - gap * .08) + ' ' + f(bx) + ',' + f(mid);
        d += 'C' + f(bx) + ',' + f(mid + gap * .08) + ' ' + f(cx) + ',' + f(yEnd - gap * .3) + ' ' + f(cx) + ',' + f(yEnd);
        return yEnd;
      };
      nodes.forEach(n => {
        const box = restBox(n.copy);
        const floor = Math.max(yCur + 48, box.bottom + 28);
        yCur = bulge(yCur, floor, sign);
        sign = -sign;
      });
      const plant = restBox(document.querySelector('.plant-copy'));
      const yPast = Math.max(yCur + 36, plant.top - 28);
      if (yPast > yCur + 8) yCur = bulge(yCur, yPast, sign);
      const sx = sprout[0][0];
      const yStem = Math.max(stemTopY, yCur + 24);
      d += 'C' + f(cx) + ',' + f(yCur + 36) + ' ' + f(sx) + ',' + f(Math.max(yCur + 16, yStem - 36)) + ' ' + f(sx) + ',' + f(yStem);
    }
    const dToStem = d;
    cr(sprout).forEach(a => { d += 'C' + f(a[0]) + ',' + f(a[1]) + ' ' + f(a[2]) + ',' + f(a[3]) + ' ' + f(a[4]) + ',' + f(a[5]); });
    line.setAttribute('d', d);
    total = line.getTotalLength();
    const tmp = document.createElementNS(NS, 'path'); svg.appendChild(tmp);
    tmp.setAttribute('d', dMango); L0 = tmp.getTotalLength();
    tmp.setAttribute('d', dToStem); Lstem = tmp.getTotalLength();
    svg.removeChild(tmp);
    line.style.strokeWidth = mobile ? 3.6 : 5;
    line.style.strokeDasharray = total + ' ' + total;

    // y lookup for the vine part (monotone downward between the mango exit and the sprout)
    ys = [];
    for (let i = 0; i <= SAMPLES; i++) ys.push(line.getPointAtLength(L0 + (Lstem - L0) * i / SAMPLES).y);
    for (let i = 1; i < ys.length; i++) if (ys[i] < ys[i - 1]) ys[i] = ys[i - 1];
    nodes.forEach(n => { n.len = lenAtY(n.y); });

    while (leavesG.firstChild) leavesG.removeChild(leavesG.firstChild);
    const ls = mobile ? .26 : 1;
    nodes.forEach((n, i) => {
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', 'leaf');
      let flip = n.side === 'left' ? -1 : 1;
      let rot = i % 2 ? -22 : -10;
      let lsc = ls;
      let ax = cx, ay = n.y;
      if (n.passX) {
        ax = n.passX;
        ay = n.lineY != null ? n.lineY : n.copy.getBoundingClientRect().top + sy0 + 6;
        flip = 1;
        rot = -78;
        lsc = 0.62;
      } else if (n.leafY != null) {
        ay = n.leafY;
      }
      g.setAttribute('transform', 'translate(' + f(ax) + ',' + f(ay) + ') scale(' + (flip * lsc) + ',' + lsc + ') rotate(' + rot + ')');
      const o = document.createElementNS(NS, 'path');
      o.setAttribute('d', 'M0,0 C26,-46 96,-58 156,-8 C100,38 30,44 0,0 Z'); o.setAttribute('pathLength', 1);
      const v = document.createElementNS(NS, 'path');
      v.setAttribute('d', 'M6,0 C50,-4 96,-6 132,-8'); v.setAttribute('pathLength', 1); v.setAttribute('class', 'vein');
      if (mobile) { o.style.strokeWidth = v.style.strokeWidth = 5.5; }
      g.appendChild(o); g.appendChild(v); leavesG.appendChild(g); n.g = g;
      n.ax = ax;
      n.ay = ay;
      n.anchorLen = 0;
      n.leafTop = g.getBoundingClientRect().top + sy0;
    });
    nodes.forEach(n => {
      n.anchorLen = lenNear(n.ax, n.ay);
      n.leafLen = n.anchorLen;
      n.len = n.leafLen;
    });
    // The opening section starts when the vine reaches the heading, not after
    // the tip has climbed past the leaf.
    if (nodes.length) {
      const roots = nodes[nodes.length - 1];
      const rb = roots.copy.getBoundingClientRect();
      let rdy = 0;
      const rtr = getComputedStyle(roots.copy).transform;
      if (rtr && rtr !== 'none') rdy = new DOMMatrix(rtr).m42;
      roots.len = lenNear(roots.ax, rb.bottom - rdy + sy0);
    }
    const summitLen = lenNear(lm, summit.querySelector('h1').getBoundingClientRect().top + sy0);
    sequence = nodes.slice().reverse().concat([{ copy: summit, g: null, len: summitLen }]);
    revealCursor = 0;
    revealStartedAt = 0;
    sequence.forEach(item => {
      item.copy.classList.remove('in');
      if (item.g) item.g.classList.remove('in');
    });
    ready = true;
    const hashEl = location.hash && document.querySelector(location.hash);
    if (hashEl) {
      userMoved = true;
      hashEl.scrollIntoView();
    } else if (!forceEnd && (firstBuild || !userMoved)) window.scrollTo(0, root.scrollHeight);
    root.classList.remove('pre');
    firstBuild = false;
  }

  function lenNear(x, y) {
    let best = 0, bestD = Infinity;
    const steps = 900;
    for (let i = 0; i <= steps; i++) {
      const len = total * i / steps;
      const p = line.getPointAtLength(len);
      const dx = p.x - x, dy = p.y - y, dd = dx * dx + dy * dy;
      if (dd < bestD) { bestD = dd; best = len; }
    }
    return best;
  }

  // Walk from the leaf's anchor up the vine (toward length 0) until the tip
  // would clear the top of the leaf. Stay on the local stretch of the path.
  function lenAbove(ax, ay, yTop) {
    const anchor = lenNear(ax, ay);
    let best = anchor;
    for (let i = 1; i <= 80; i++) {
      const len = anchor - i * 4;
      if (len <= 0) break;
      const p = line.getPointAtLength(len);
      if (Math.abs(p.x - ax) > 160 && Math.abs(p.y - ay) > 180) break;
      best = len;
      if (p.y <= yTop + 2) break;
    }
    return best;
  }

  function lenAtY(y) {
    if (y <= ys[0]) return L0;
    if (y >= ys[ys.length - 1]) return Lstem;
    let lo = 0, hi = ys.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (ys[m] < y) lo = m + 1; else hi = m; }
    return L0 + (Lstem - L0) * lo / SAMPLES;
  }

  function frame(t) {
    requestAnimationFrame(frame);
    if (!ready) return;
    if (t0 === null) t0 = performance.now();
    const el = performance.now() - t0;
    const dt = Math.min(100, t - (last || t)); last = t;
    const Lsprout = total - Lstem;
    const sy = window.scrollY;
    const mobileNow = root.clientWidth < 900;
    const syMoved = lastScrollY !== null && Math.abs(sy - lastScrollY) > 0.5;
    if (lastScrollY === null) lastScrollY = sy;
    else if (syMoved) {
      lastScrollY = sy;
      if (mobileNow) lockedVh = window.innerHeight;
    }
    const vh = mobileNow ? lockedVh : window.innerHeight;
    const max = Math.max(1, docH - vh);
    const scrolled = max - sy > 30;
    panels.forEach(p => p.classList.toggle('in', forceEnd));
    const done = scene(el);
    const intro = Lsprout * ((reduce || done) ? 1 : ease(clamp((el - SPROUT_AT) / SPROUT_MS, 0, 1)));
    // Desktop tip stays at the top of the viewport. On a phone it sits a
    // little above the middle (was 50% of the screen, now 42%).
    const headY = mobileNow ? sy + vh * 0.42 : sy - 12;
    let target = 0;
    if (headY < stemTopY) {
      if (headY > exitY) target = total - lenAtY(headY);
      else target = total - L0 + L0 * clamp((exitY - headY) / (vh * 0.45), 0, 1);
    }
    // The phone tip stays below the mango, so draw the fruit in as the top of
    // the page comes onto the screen. Desktop already reaches it on its own.
    if (mobileNow && scrolled && sy < vh * 0.45) {
      const p = clamp((vh * 0.45 - sy) / (vh * 0.45), 0, 1);
      target = Math.max(target, total - L0 + L0 * p);
    }
    if (scrolled) target = Math.max(target, Lsprout);
    target = Math.max(target, intro);
    if (forceEnd) D = total;
    else if (!scrolled) {
      // Parked at the bottom: only the sprout plays. The vine must not climb
      // until the user scrolls, on desktop or on a phone.
      if (!done) D = Math.max(D, intro);
      else if (!syMoved) D = intro;
      else {
        D += (intro - D) * (1 - Math.exp(-dt / 40));
        if (Math.abs(D - intro) < 1) D = intro;
      }
    } else if (!syMoved) {
      D = target;
    } else {
      // Desktop travel is 15% slower (45 -> 45/0.85). Mobile stays at 45.
      const travel = mobileNow ? 45 : 45 / 0.85;
      D += (target - D) * (1 - Math.exp(-dt / travel));
      if (Math.abs(target - D) < .6) D = target;
    }
    line.style.opacity = D < 1 ? 0 : 1;
    line.style.strokeDashoffset = -(total - D);
    if (D > 1 && D < total - 1) {
      const pt = line.getPointAtLength(total - D);
      head.setAttribute('cx', pt.x); head.setAttribute('cy', pt.y); head.style.opacity = 1;
      head.setAttribute('r', root.clientWidth < 900 ? 5 : 7);
    } else head.style.opacity = 0;
    const noteShown = formNote && !formNote.hidden;
    if (noteShown) summit.classList.add('in');
    // Heading and paragraph are one block. Keep them shown for as long as any
    // part is inside the viewport, and hide only after they have fully left
    // either edge. Coming back in from the top or the bottom replays the fade.
    const textBox = el => {
      const r = el.getBoundingClientRect();
      let dy = 0;
      const trn = getComputedStyle(el).transform;
      if (trn && trn !== 'none') dy = new DOMMatrix(trn).m42;
      const top = r.top - dy;
      return { top: top, bottom: top + r.height };
    };
    const headLen = total - D;
    sequence.forEach(item => {
      const box = textBox(item.copy);
      const fullyOff = box.bottom <= 0 || box.top >= vh;
      // Scroll-up used to fade a block in the instant any pixel entered from
      // the top. Desktop now waits until the heading is 10% down the screen,
      // mobile until it is 7% down. Coming back from the bottom waits until
      // the heading has risen to 82% (desktop) or 88% (mobile). The 350ms
      // fade still finishes in the upper half.
      const enterTop = vh * (mobileNow ? 0.07 : 0.10);
      const enterBot = vh * (mobileNow ? 0.88 : 0.82);
      const armed = box.bottom > 0 && box.top >= enterTop && box.top < enterBot;
      let show = forceEnd || reduce;
      if (!show) show = item.wasIn ? !fullyOff : (armed && !fullyOff);
      if (show && !item.wasIn) {
        item.copy.classList.remove('in');
        void item.copy.offsetWidth;
        item.copy.classList.add('in');
      } else if (!show) item.copy.classList.remove('in');
      item.wasIn = show;
      if (!item.g || item.anchorLen == null) return;
      const vinePast = forceEnd || reduce || headLen <= item.anchorLen + 8;
      item.g.classList.toggle('in', (forceEnd || reduce || vinePast) && show);
    });
  }

  const form = document.getElementById('contact-form');
  const formNote = document.getElementById('form-note');
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!form.checkValidity()) { form.reportValidity(); return; }
    formNote.innerHTML = 'Thanks — this preview keeps your note here and does not send it. Write us at <a href="mailto:contact@madmangomarketing.com">contact@madmangomarketing.com</a>.';
    formNote.hidden = false;
    form.reset();
    summit.classList.add('in');
  });
  ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(ev => window.addEventListener(ev, () => { userMoved = true; }, { passive: true }));
  window.__lineMango = { rebuild: build, info: () => ({ D, Lsprout: total - Lstem, L0, Lstem, total, exitY, stemTopY, docH, nodes: nodes.map(n => [n.y, Math.round(n.len)]) }) };
  const start = () => { build(); requestAnimationFrame(frame); };
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(start); else window.addEventListener('load', start);
  let rt, lastInnerW = root.clientWidth;
  window.addEventListener('resize', () => {
    const w = root.clientWidth;
    // Phone URL-bar show/hide changes height only. Rebuilding would move the line.
    if (w < 900 && Math.abs(w - lastInnerW) < 2) return;
    lastInnerW = w;
    clearTimeout(rt);
    rt = setTimeout(build, 120);
  });
  window.addEventListener('load', () => setTimeout(build, 200));
})();
