// Belay's mark, the rope B: one source for every file that draws it.
// node make-mark.cjs -> out/icon.svg, out/*.xml (Android), out/*.png (Home Screens), mark.js (sheets)
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });

const COL = {
  tile: '#1f6f5c', // --bl-accent
  tnut: '#1a6151', // a shade darker: the wall's t-nuts
  edge: '#f7f1e6', // cream, --bl-bg
  rope: '#f05a28', // --bl-rope
  twist: '#ffc93c', // --bl-sun
  tapeLine: '#c98a0e',
};
const W = 5.6; // the rope
const WE = 9.4; // the rope with its edges
const E = 1.9; // its cream edge
const TILT = -6;
const SKIP_CUSP = process.env.SKIP_CUSP === "1";

// Centre lines (64-unit tile, before the tilt). S1: up the stem, round both bowls. S2: along the
// bottom, over the stem's end, out as the tail.
const X = 27.5;
const S1 = `M${X} 52V15.5a5 5 0 0 1 5-5h2.5a9 9 0 0 1 0 18c-5 0-5 3.5 0 3.5a10 10 0 0 1 0 20`;
const S2 = 'M35 52H21.5c-2.5 0-4.5 0.3-6 1.3';
const CUT_EDGE = `M${X + 4.9} 52H${X - 4.9}`;
const CUT_CORE = `M${X + 6.5} 52H${X - 5.5}`;

const r1 = (n) => Math.round(n * 10) / 10;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

  // Geometry the browser measures for us: lengths, the twist marks, the tape, the extent.
  const geo = await page.evaluate(
    ({ S1, S2, W, E, TILT, SKIP_CUSP }) => {
      const svg = document.querySelector('svg');
      const mk = (d) => {
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        p.setAttribute('d', d);
        svg.appendChild(p);
        return p;
      };
      const whole = mk(S1 + S2.replace(/^M[\d.]+ [\d.]+/, ''));
      const p1 = mk(S1);
      const p2 = mk(S2);
      const L1 = p1.getTotalLength();
      const L = whole.getTotalLength();
      // Where the cusp (the tight bend in the middle) starts and ends along S1.
      const upToCusp = mk(S1.split('c')[0]).getTotalLength();
      const cuspLen = mk('M0 0c-5 0-5 3.5 0 3.5').getTotalLength();
      const tape = 3.6;
      const step = 3.6, len = 3.1, slant = (40 * Math.PI) / 180;
      const under = [], over = [];
      const r = (n) => Math.round(n * 10) / 10;
      for (let s = 9; s <= L - tape - 1.6; s += step) {
        if (SKIP_CUSP && s > upToCusp - 1.2 && s < upToCusp + cuspLen + 1.2) continue;
        const a = whole.getPointAtLength(s - 0.4), b = whole.getPointAtLength(s + 0.4), c = whole.getPointAtLength(s);
        let tx = b.x - a.x, ty = b.y - a.y;
        const n = Math.hypot(tx, ty);
        tx /= n; ty /= n;
        const nx = -ty * Math.cos(slant) + tx * Math.sin(slant);
        const ny = tx * Math.cos(slant) + ty * Math.sin(slant);
        const seg = `M${r(c.x - (nx * len) / 2)} ${r(c.y - (ny * len) / 2)}L${r(c.x + (nx * len) / 2)} ${r(c.y + (ny * len) / 2)}`;
        (s < L1 - 0.5 ? under : over).push(seg);
      }
      // The tape: the last stretch of the tail, and the line where it starts.
      const t0 = whole.getPointAtLength(L - tape), tEnd = whole.getPointAtLength(L);
      const ta = whole.getPointAtLength(L - tape - 0.4), tb = whole.getPointAtLength(L - tape + 0.4);
      let ux = tb.x - ta.x, uy = tb.y - ta.y;
      const un = Math.hypot(ux, uy);
      ux /= un; uy /= un;
      const tapeD = `M${r(t0.x)} ${r(t0.y)}L${r(tEnd.x)} ${r(tEnd.y)}`;
      const h = W / 2 - 0.2;
      const tapeLine = `M${r(t0.x + uy * h)} ${r(t0.y - ux * h)}L${r(t0.x - uy * h)} ${r(t0.y + ux * h)}`;
      // The extent of the drawing (edge included), tilted, sampled along both strands.
      const rad = (TILT * Math.PI) / 180;
      const pts = [];
      const reach = W / 2 + E;
      for (let s = 0; s <= L; s += 0.25) {
        const c = whole.getPointAtLength(s);
        for (let k = 0; k < 16; k++) {
          const q = { x: c.x + reach * Math.cos((k * Math.PI) / 8), y: c.y + reach * Math.sin((k * Math.PI) / 8) };
          const dx = q.x - 32, dy = q.y - 31;
          pts.push({ x: 32 + dx * Math.cos(rad) - dy * Math.sin(rad), y: 31 + dx * Math.sin(rad) + dy * Math.cos(rad) });
        }
      }
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
      // The smallest circle's centre, roughly: search near the box's centre.
      let best = null;
      for (let cx = box.x0; cx <= box.x1; cx += 0.25)
        for (let cy = box.y0; cy <= box.y1; cy += 0.25) {
          let m = 0;
          for (const p of pts) m = Math.max(m, Math.hypot(p.x - cx, p.y - cy));
          if (!best || m < best.r) best = { cx, cy, r: m };
        }
      return { L1, L, under: under.join(''), over: over.join(''), tapeD, tapeLine, box, circle: best };
    },
    { S1, S2, W, E, TILT, SKIP_CUSP },
  );
  console.log('box', geo.box, 'circle', geo.circle);


  const f2 = (n) => +n.toFixed(2);
  const bx = (geo.box.x0 + geo.box.x1) / 2, by = (geo.box.y0 + geo.box.y1) / 2;

  // ── The layers, in the order they're drawn: cream edges, rope, twist; the crossing (the bottom
  // strand over the stem's end); the rest of the twist; the taped end. One list for every format.
  const LAYERS = [
    { d: `${S1}${S2}`, colour: COL.edge, width: WE },
    { d: `${S1}${S2}`, colour: COL.rope, width: W },
    { d: geo.under, colour: COL.twist, width: 1.25 },
    { d: CUT_EDGE, colour: COL.edge, width: WE, cap: 'butt' },
    { d: CUT_CORE, colour: COL.rope, width: W, cap: 'butt' },
    { d: geo.over, colour: COL.twist, width: 1.25 },
    { d: geo.tapeD, colour: COL.twist, width: W },
    { d: geo.tapeLine, colour: COL.tapeLine, width: 1.1, cap: 'butt' },
  ];
  // One colour: the rope's shape alone; the stem stops short of the bottom strand it runs under.
  const S1mono = S1.replace(`M${X} 52`, `M${X} 46.4`);
  const MONO = [
    { d: S1mono, width: 7.4, cap: 'butt' },
    { d: S2, width: 7.4 },
  ];
  // The wall's t-nuts on the tile: every 10 units from 7.
  const TNUTS = [];
  for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) TNUTS.push([7 + 10 * i, 7 + 10 * j]);
  const TNUT_R = 1.2;

  // Where the drawing goes: scaled by k about the point (cx, cy) of the tilted drawing, which lands on (px, py).
  const place = (k, cx, cy, px, py) => `translate(${f2(px - k * cx)} ${f2(py - k * cy)}) scale(${k}) rotate(${TILT} 32 31)`;

  // ── Web: the tile (favicon, the web app's icon, the Mark on every page). ──
  const K_TILE = 0.9;
  const svgLayers = (layers) =>
    layers.map((l) => `<path d="${l.d}" stroke="${l.colour}" stroke-width="${l.width}"${l.cap === 'butt' ? ' stroke-linecap="butt"' : ''}/>`).join('');
  const tnutsD = TNUTS.map(([x, y]) => `M${x} ${y}h0`).join('');
  const tileInner = (rx) =>
    `<rect width="64" height="64" rx="${rx}" fill="${COL.tile}"/>` +
    `<g fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="${tnutsD}" stroke="${COL.tnut}" stroke-width="${2 * TNUT_R}"/>` +
    `<g transform="${place(K_TILE, bx, by, 32, 32)}">${svgLayers(LAYERS)}</g></g>`;
  const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${tileInner(16)}</svg>\n`;
  fs.writeFileSync(path.join(OUT, 'icon.svg'), iconSvg);

  // ── Android (108 dp layers; the logo inside the 66 dp safe circle, centred on its own smallest
  // enclosing circle, 1 dp to spare). ──
  const K_FG = f2(30 / geo.circle.r);
  const hex = (c, a = 'FF') => `#${a}${c.slice(1).toUpperCase()}`;
  const vec = (w, h, vw, vh, body, comment) =>
    `<?xml version="1.0" encoding="utf-8"?>\n<!-- ${comment} -->\n` +
    `<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="${w}dp"\n    android:height="${h}dp"\n    android:viewportWidth="${vw}"\n    android:viewportHeight="${vh}">\n${body}</vector>\n`;
  // VectorDrawable groups: translate, then scale, then rotate about a pivot, like the SVG transform.
  const groupOpen = (k, cx, cy, px, py, ind = '    ') =>
    `${ind}<group\n${ind}    android:translateX="${f2(px - k * cx)}"\n${ind}    android:translateY="${f2(py - k * cy)}"\n${ind}    android:scaleX="${k}"\n${ind}    android:scaleY="${k}">\n` +
    `${ind}    <group\n${ind}        android:pivotX="32"\n${ind}        android:pivotY="31"\n${ind}        android:rotation="${TILT}">\n`;
  const groupClose = (ind = '    ') => `${ind}    </group>\n${ind}</group>\n`;
  const vPath = (l, colour, ind) =>
    `${ind}<path\n${ind}    android:pathData="${l.d}"\n${ind}    android:strokeColor="${colour}"\n${ind}    android:strokeWidth="${l.width}"\n` +
    `${ind}    android:strokeLineCap="${l.cap || 'round'}"\n${ind}    android:strokeLineJoin="round" />\n`;
  const ind = '            ';
  const fg = vec(108, 108, 108, 108,
    groupOpen(K_FG, geo.circle.cx, geo.circle.cy, 54, 54) + LAYERS.map((l) => vPath(l, hex(l.colour), ind)).join('') + groupClose(),
    'Belay\'s mark, the rope B, drawn as in server/src/static/icon.svg: one rope tied into a B, its\n     bottom strand over the stem\'s end and out as a tail of slack, the end taped. Inside the\n     66 dp safe zone of the 108 dp layer (a circle about 60 dp across).');
  const mono = vec(108, 108, 108, 108,
    groupOpen(K_FG, geo.circle.cx, geo.circle.cy, 54, 54) + MONO.map((l) => vPath(l, '#FFFFFFFF', ind)).join('') + groupClose(),
    'The rope B in one colour, for themed icons (Android 13 and later tint it).');
  // The background: the tile's teal and its t-nuts, over the whole 108 dp (the tile's 64 units
  // fill the 72 dp viewport, so a t-nut every 11.25 dp, lined up with the tile's).
  const step = 10 * 1.125, r = f2(TNUT_R * 1.125);
  const first = 18 + 7 * 1.125 - 2 * step;
  const rows = [];
  for (let y = first; y < 108; y += step) {
    // A dot: a stroke a tenth of a dp long, round at both ends; the next one a step along.
    let row = `M${f2(first - 0.05)},${f2(y)}h0.1`;
    for (let x = first + step; x < 108; x += step) row += `m${f2(step - 0.1)},0h0.1`;
    rows.push(row);
  }
  // Two paths of five rows: lint calls a path over 800 characters slow to draw.
  const nutPath = (d) => `    <path\n        android:pathData="${d}"\n        android:strokeColor="@color/icon_tnut"\n        android:strokeWidth="${f2(2 * r)}"\n        android:strokeLineCap="round" />\n`;
  const bg = vec(108, 108, 108, 108,
    `    <path\n        android:fillColor="@color/icon_background"\n        android:pathData="M0,0h108v108h-108z" />\n` +
    nutPath(rows.slice(0, 5).join('')) + nutPath(rows.slice(5).join('')),
    'The tile behind the rope B: Belay\'s teal, with a climbing wall\'s t-nuts (a dot every 11.25 dp,\n     the tile\'s 10 units, lined up with icon.svg\'s).');
  // The status bar icon: one colour on transparent, 24 dp, the drawing in the middle 20.
  const K_N = f2(20 / (geo.box.y1 - geo.box.y0));
  const notif = vec(24, 24, 24, 24,
    groupOpen(K_N, bx, by, 12, 12) + MONO.map((l) => vPath(l, '#FFFFFFFF', ind)).join('') + groupClose(),
    'Belay\'s mark, the rope B, in one colour for the status bar.');
  fs.writeFileSync(path.join(OUT, 'ic_launcher_foreground.xml'), fg);
  fs.writeFileSync(path.join(OUT, 'ic_launcher_monochrome.xml'), mono);
  fs.writeFileSync(path.join(OUT, 'ic_launcher_background.xml'), bg);
  fs.writeFileSync(path.join(OUT, 'ic_notification.xml'), notif);

  // ── Home Screen PNGs: full bleed, no transparency. iOS rounds the corners itself (the tile's
  // layout); a maskable icon keeps the logo inside the middle 80% circle. ──
  const K_MASK = f2((25.6 - 0.8) / geo.circle.r);
  const square = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${COL.tile}"/>` +
    `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${tnutsD}" stroke="${COL.tnut}" stroke-width="${2 * TNUT_R}"/>${inner}</g></svg>`;
  const touchSvg = square(`<g transform="${place(K_TILE, bx, by, 32, 32)}">${svgLayers(LAYERS)}</g>`);
  const maskSvg = square(`<g transform="${place(K_MASK, geo.circle.cx, geo.circle.cy, 32, 32)}">${svgLayers(LAYERS)}</g>`);
  for (const [name, svg, size] of [['touch-icon.png', touchSvg, 180], ['maskable-icon.png', maskSvg, 512]]) {
    const p = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await p.setContent(`<body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body>`);
    await p.screenshot({ path: path.join(OUT, name.replace('.png', '.raw.png')), omitBackground: false });
    await p.close();
    fs.writeFileSync(path.join(OUT, name.replace('.png', '.svg')), svg);
  }

  // For the sheets: the tile's inner drawing and the one-colour version, as placed in the tile.
  const monoInner = `<g transform="${place(K_TILE, bx, by, 32, 32)}">` +
    MONO.map((l) => `<path d="${l.d}" fill="none" stroke="currentColor" stroke-width="${l.width}" stroke-linecap="${l.cap || 'round'}" stroke-linejoin="round"/>`).join('') + '</g>';
  const glyphOnly = tileInner(16).replace(/^<rect[^>]*>/, '');
  fs.writeFileSync(path.join(__dirname, 'mark.js'), `module.exports = ${JSON.stringify({ COL, glyph: glyphOnly, mono: monoInner, iconSvg, K_FG, K_MASK, K_N, circle: geo.circle, box: geo.box }, null, 1)};\n`);
  console.log({ K_FG, K_MASK, K_N, bytes: iconSvg.length });
  await browser.close();
})();
