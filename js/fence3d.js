// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// The 3D fence diagram of a borehole survey: every borehole as a column in its surveyed place and
// at its height (m OD), and the deposit model of each transect as a panel standing between them,
// drawn as SVG from a turnable view. No library: a small orthographic projection with the panels
// drawn back to front. Only what was recorded is drawn: units are joined between neighbouring
// boreholes on a transect (as in the 2D deposit model); nothing is guessed between transects.
// The scene comes from fenceScene() in js/boreholes.js.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const m2 = (v) => (v == null ? '' : Number(v).toFixed(2));
const f1 = (v) => v.toFixed(1);
const DEG = Math.PI / 180;
export const VES = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
export const DEFAULT_VIEW = { yaw: -35, pitch: 28, zoom: 1 };

const niceStep = (range, target) => {
  const raw = range / target, p = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) || 10 * p;
};

/** The extent of a scene: centre, ranges, and a vertical exaggeration that makes it readable. */
export function extentOf(scene) {
  const es = scene.columns.map((c) => c.e), ns = scene.columns.map((c) => c.n);
  for (const l of scene.lines) for (const [e, n] of l.coords) { es.push(e); ns.push(n); }
  const zs = scene.columns.flatMap((c) => [c.gl, c.gl - c.end]);
  const e0 = Math.min(...es), e1 = Math.max(...es), n0 = Math.min(...ns), n1 = Math.max(...ns);
  const z0 = Math.min(...zs), z1 = Math.max(...zs);
  const span = Math.max(e1 - e0, n1 - n0, 10), pad = span * 0.06;
  const autoVe = VES.reduce((best, v) => (Math.abs((z1 - z0) * v - span * 0.45) < Math.abs((z1 - z0) * best - span * 0.45) ? v : best), 1);
  return { e0: e0 - pad, e1: e1 + pad, n0: n0 - pad, n1: n1 + pad, z0, z1, ce: (e0 + e1) / 2, cn: (n0 + n1) / 2, cz: (z0 + z1) / 2, span, autoVe };
}

/**
 * The fence diagram as an SVG string. scene: fenceScene(). view: {yaw, pitch (degrees), ve, zoom}.
 * colour(lith): its fill. title: the heading. width / height: the drawing size in pixels.
 */
export function fenceSVG(scene, view, { colour = () => '#ccc', title = '', width = 1000, height = 620, legend = true } = {}) {
  const x = extentOf(scene), ve = view.ve || x.autoVe;
  const floorZ = x.z0 - Math.max(0.3, (x.z1 - x.z0) * 0.08);
  const yaw = view.yaw * DEG, pitch = Math.max(0, Math.min(90, view.pitch)) * DEG;
  const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const hx = (x.e1 - x.e0) / 2, hy = (x.n1 - x.n0) / 2, hz = ((x.z1 - floorZ) / 2) * ve;
  const R = Math.hypot(hx, hy, hz) || 1;
  const top = title ? 44 : 10, keyH = legend ? 58 : 0;
  const plotH = height - top - keyH;
  const k = (view.zoom || 1) * (Math.min(width, plotH * 1.3) * 0.5) / R;
  const cz = (x.z1 + floorZ) / 2;
  const P = (e, n, z) => {
    const px = e - x.ce, py = n - x.cn, pz = (z - cz) * ve;
    const x1 = px * c - py * s, y1 = px * s + py * c;
    return [width / 2 + x1 * k, top + plotH / 2 - (pz * cp + y1 * sp) * k, y1 * cp - pz * sp];
  };
  const pts = (list) => list.map((p) => `${f1(p[0])} ${f1(p[1])}`).join('L');
  const items = []; // [depth, svg]

  // The floor: a grid at the level of the deepest borehole, with the transect lines on it
  let floor = '';
  const corners = [[x.e0, x.n0], [x.e1, x.n0], [x.e1, x.n1], [x.e0, x.n1]].map(([e, n]) => P(e, n, floorZ));
  floor += `<path d="M${pts(corners)}Z" fill="#f4f6f2" stroke="#b8beb2"/>`;
  const g = niceStep(Math.max(x.e1 - x.e0, x.n1 - x.n0), 8);
  for (let e = Math.ceil(x.e0 / g) * g; e <= x.e1; e += g) floor += `<path d="M${pts([P(e, x.n0, floorZ), P(e, x.n1, floorZ)])}" stroke="#dfe3da" stroke-width=".7"/>`;
  for (let n = Math.ceil(x.n0 / g) * g; n <= x.n1; n += g) floor += `<path d="M${pts([P(x.e0, n, floorZ), P(x.e1, n, floorZ)])}" stroke="#dfe3da" stroke-width=".7"/>`;
  for (const l of scene.lines) {
    const lp = l.coords.map(([e, n]) => P(e, n, floorZ));
    floor += `<path d="M${pts(lp)}" fill="none" stroke="#6b7280" stroke-width="1.2" stroke-dasharray="5 3"><title>${esc(`Transect ${l.label}`)}</title></path>`;
    const end = lp[lp.length - 1];
    floor += `<text x="${f1(end[0] + 4)}" y="${f1(end[1] + 4)}" fill="#4b5563" font-weight="700">${esc(l.label)}</text>`;
  }

  // Panels: the units joined between neighbouring boreholes on a transect
  for (const p of scene.panels) {
    const q = [P(p.a.e, p.a.n, p.a.zt), P(p.b.e, p.b.n, p.b.zt), P(p.b.e, p.b.n, p.b.zb), P(p.a.e, p.a.n, p.a.zb)];
    const d = q.reduce((t, v) => t + v[2], 0) / 4;
    items.push([d, `<path d="M${pts(q)}Z" fill="${colour(p.lith)}" fill-opacity=".9" stroke="rgba(0,0,0,.45)" stroke-width=".6" stroke-linejoin="round"><title>${esc(`${p.label} (transect ${p.transect}): ${p.aLabel} to ${p.bLabel}`)}</title></path>`]);
  }
  // The ground surface along each transect
  for (const gr of scene.grounds) {
    for (let i = 1; i < gr.length; i++) {
      const a = P(gr[i - 1].e, gr[i - 1].n, gr[i - 1].z), b = P(gr[i].e, gr[i].n, gr[i].z);
      items.push([(a[2] + b[2]) / 2 - 0.001, `<path d="M${pts([a, b])}" stroke="#3f6212" stroke-width="2" stroke-linecap="round"/>`]);
    }
  }
  // Columns: each borehole, its units stacked, standing on a line dropped to the floor
  const colW = Math.max(5, Math.min(16, 7 * Math.sqrt(view.zoom || 1)));
  const labels = [];
  for (const col of scene.columns) {
    const t = P(col.e, col.n, col.gl), b = P(col.e, col.n, col.gl - col.end), f = P(col.e, col.n, floorZ);
    const left = t[0] - colW / 2;
    let svg = `<path d="M${pts([b, f])}" stroke="#9ca3af" stroke-width=".8" stroke-dasharray="2 2"/>`;
    svg += `<g class="bh-col" data-id="${esc(col.id)}" tabindex="0" role="link" aria-label="${esc(scene.depthOnly ? col.label : `${col.label}, ground level ${m2(col.gl)} m OD`)}">`;
    for (const u of col.units) {
      const y0 = P(col.e, col.n, col.gl - u.top)[1], y1 = P(col.e, col.n, col.gl - u.base)[1];
      svg += `<rect x="${f1(left)}" y="${f1(y0)}" width="${f1(colW)}" height="${f1(Math.max(0.6, y1 - y0))}" fill="${colour(u.lith)}" stroke="#222" stroke-width=".5"><title>${esc(`${col.label} · ${m2(u.top)}–${m2(u.base)} m${scene.depthOnly ? ' below ground' : ` (${m2(col.gl - u.top)} to ${m2(col.gl - u.base)} m OD)`} · ${[u.lith, u.unit].filter(Boolean).join(' · ')}${u.desc ? `\n${u.desc}` : ''}`)}</title></rect>`;
    }
    svg += `<rect x="${f1(left)}" y="${f1(t[1])}" width="${f1(colW)}" height="${f1(Math.max(1, b[1] - t[1]))}" fill="none" stroke="#111" stroke-width="1"/>`;
    for (const sm of col.samples || []) {
      const y0 = P(col.e, col.n, col.gl - sm.top)[1], y1 = P(col.e, col.n, col.gl - (sm.base ?? sm.top))[1];
      svg += `<rect x="${f1(left - 4)}" y="${f1(y0)}" width="3" height="${f1(Math.max(2, y1 - y0))}" fill="#b91c1c"><title>${esc(`${col.label} S${String(sm.no ?? '').replace(/^s/i, '')}${sm.type ? ` (${sm.type.toLowerCase()})` : ''}: ${m2(sm.top)} m, ${m2(col.gl - sm.top)} m OD`)}</title></rect>`;
    }
    if (col.waterStrike != null) {
      const wy = P(col.e, col.n, col.gl - col.waterStrike)[1];
      svg += `<path d="M${f1(left + colW + 2)} ${f1(wy - 6)}h9l-4.5 6z" fill="#1d70b8"><title>${esc(`${col.label}: groundwater struck at ${m2(col.waterStrike)} m (${m2(col.gl - col.waterStrike)} m OD)`)}</title></path>`;
    }
    svg += '</g>';
    items.push([t[2] - 0.002, svg]);
    labels.push(`<text x="${f1(t[0])}" y="${f1(t[1] - 6)}" text-anchor="middle" font-weight="700" paint-order="stroke" stroke="#fff" stroke-width="3">${esc(col.label)}${col.glFrom === 'app' ? '*' : ''}</text>`);
  }
  items.sort((a, b) => b[0] - a[0]); // far first

  // North arrow (turns with the view) and the scale of the floor grid
  const N0 = P(x.ce, x.cn, floorZ), N1 = P(x.ce, x.cn + 1, floorZ);
  let nx = N1[0] - N0[0], ny = N1[1] - N0[1]; const nl = Math.hypot(nx, ny);
  const ax = width - 34, ay = top + 30;
  const arrow = nl > 1e-6 ? (nx /= nl, ny /= nl, `<g><path d="M${f1(ax - nx * 16)} ${f1(ay - ny * 16)}L${f1(ax + nx * 16)} ${f1(ay + ny * 16)}" stroke="#111" stroke-width="2"/>
    <path d="M${f1(ax + nx * 20)} ${f1(ay + ny * 20)}L${f1(ax + nx * 10 - ny * 5)} ${f1(ay + ny * 10 + nx * 5)}L${f1(ax + nx * 10 + ny * 5)} ${f1(ay + ny * 10 - nx * 5)}Z" fill="#111"/>
    <text x="${f1(ax + nx * 30)}" y="${f1(ay + ny * 30 + 4)}" text-anchor="middle" font-weight="700">N</text></g>`) : '';

  const key = legend ? (() => {
    const per = Math.max(1, Math.floor((width - 20) / 150));
    return scene.liths.map((name, i) => {
      const kx = 12 + (i % per) * 150, ky = height - keyH + 8 + Math.floor(i / per) * 18;
      return `<rect x="${kx}" y="${ky}" width="18" height="12" fill="${colour(name)}" stroke="#222" stroke-width=".5"/><text x="${kx + 24}" y="${ky + 10}">${esc(name)}</text>`;
    }).join('');
  })() : '';

  return `<svg class="fence-3d" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="11" fill="#222" role="img" aria-label="${esc(title || '3D fence diagram')}">
  <rect width="${width}" height="${height}" fill="#fff"/>
  ${title ? `<text x="12" y="20" font-size="15" font-weight="700">${esc(title)}</text>
  <text x="12" y="36" fill="#555">${scene.columns.length} ${scene.columns.length === 1 ? scene.noun?.one || 'borehole' : scene.noun?.many || 'boreholes'} · ${scene.lines.length} transect${scene.lines.length === 1 ? '' : 's'} · vertical exaggeration ×${ve} · floor grid ${+g.toFixed(2)} m · ${scene.depthOnly ? `floor at ${m2(-floorZ)} m below ground (no ground levels: ground drawn flat)` : `floor at ${m2(floorZ)} m OD`}</text>` : ''}
  ${floor}${items.map((i) => i[1]).join('')}${labels.join('')}${arrow}${key}
</svg>`;
}

/**
 * Show a turnable fence diagram in $box. scene(): the current scene. colour(lith): fills.
 * open(id): open a borehole. Returns {draw, svg(): the drawing as it is now, for download}.
 */
export function fenceView($box, { scene, colour, open, title = '' } = {}) {
  const view = { ...DEFAULT_VIEW, ve: 0 };
  let current = scene();
  let raf = 0, last = '';
  const size = () => {
    const w = Math.max(320, Math.round($box.clientWidth || 900));
    return { width: w, height: Math.round(Math.max(380, Math.min(680, w * 0.6))) };
  };
  const render = () => {
    raf = 0;
    if (!current.columns.length) { $box.innerHTML = current.noun && current.noun.one !== 'borehole' ? `<p class="muted" style="padding:.75rem">No ${current.noun.one} can be drawn yet: each needs a position and logged ${current.noun.units}.</p>` : '<p class="muted" style="padding:.75rem">No borehole can be drawn yet: each needs a survey point (or a phone position), a ground level and logged units.</p>'; last = ''; return; }
    last = fenceSVG(current, view, { colour, title, ...size() });
    $box.innerHTML = last;
  };
  const draw = (fresh = true) => { if (fresh) current = scene(); if (!raf) raf = requestAnimationFrame(render); };

  // Turn by dragging, zoom with the wheel or two fingers; a tap on a borehole opens it
  const ptrs = new Map();
  let moved = 0, pinch = 0;
  $box.style.touchAction = 'none';
  $box.addEventListener('pointerdown', (e) => {
    ptrs.set(e.pointerId, [e.clientX, e.clientY]); moved = 0;
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
    $box.setPointerCapture?.(e.pointerId);
  });
  $box.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p[0], dy = e.clientY - p[1];
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    moved += Math.abs(dx) + Math.abs(dy);
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) view.zoom = Math.max(0.3, Math.min(8, view.zoom * d / pinch));
      pinch = d;
    } else {
      view.yaw += dx * 0.4;
      view.pitch = Math.max(0, Math.min(90, view.pitch + dy * 0.3));
    }
    draw(false);
  });
  const up = (e) => {
    const tapped = ptrs.size === 1 && moved < 6;
    ptrs.delete(e.pointerId); pinch = 0;
    if (tapped && e.type === 'pointerup') {
      const g = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.bh-col');
      if (g && $box.contains(g)) open(g.dataset.id);
    }
  };
  $box.addEventListener('pointerup', up);
  $box.addEventListener('pointercancel', up);
  $box.addEventListener('wheel', (e) => { e.preventDefault(); view.zoom = Math.max(0.3, Math.min(8, view.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12))); draw(false); }, { passive: false });
  $box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const g = e.target.closest?.('.bh-col'); if (g) open(g.dataset.id); return; }
    const step = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key];
    if (!step || e.target.closest?.('.bh-col')) return;
    e.preventDefault(); view.yaw += step[0]; view.pitch = Math.max(0, Math.min(90, view.pitch + step[1])); draw(false);
  });
  if (!$box.hasAttribute('tabindex')) $box.tabIndex = 0;
  new ResizeObserver(() => draw(false)).observe($box);

  return {
    draw,
    reset: () => { Object.assign(view, DEFAULT_VIEW); draw(false); },
    plan: () => { view.pitch = 90; view.yaw = 0; draw(false); },
    setVe: (v) => { view.ve = Number(v) || 0; draw(false); },
    autoVe: () => (current.columns.length ? extentOf(current).autoVe : 1),
    svg: () => (current.columns.length ? fenceSVG(current, view, { colour, title, width: 1400, height: 920 }) : ''),
  };
}
