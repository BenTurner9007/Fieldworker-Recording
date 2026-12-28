// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Modelled surfaces of a borehole survey: the top, base and thickness of each unit (and the ground
// surface), estimated between boreholes by a TIN (straight lines between neighbouring boreholes),
// only inside the area the boreholes cover, faded with distance from the nearest borehole.
// Shown as a shaded contour map; a section can be drawn anywhere on it; and it all exports as a
// GeoTIFF, contours as GeoJSON, and the 3D model (fence diagram + surfaces) as a GLB file.
// No library: Delaunay triangulation, marching squares and the file writers are below.

import { extentOf } from './fence3d.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const m2 = (v) => (v == null || Number.isNaN(v) ? '' : Number(v).toFixed(2));
const f1 = (v) => v.toFixed(1);
const niceStep = (range, target) => {
  const raw = range / target, p = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) || 10 * p;
};

// ---- Triangulation -----------------------------------------------------------------------------

/** Delaunay triangles of points [[x, y], …] (Bowyer–Watson): [[i, j, k], …]. Empty if they are all in a line. */
export function delaunay(pts) {
  const n = pts.length;
  if (n < 3) return [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const d = Math.max(x1 - x0, y1 - y0) || 1, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const P = pts.map((p) => [p[0] - mx, p[1] - my]).concat([[-100 * d, -100 * d], [0, 100 * d], [100 * d, -100 * d]]);
  const mk = (a, b, c) => {
    const [ax, ay] = P[a], [bx, by] = P[b], [cx, cy] = P[c];
    const D = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(D) < 1e-12) return null;
    const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / D;
    const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / D;
    return { a, b, c, ux, uy, r2: (ax - ux) ** 2 + (ay - uy) ** 2 };
  };
  let tris = [mk(n, n + 1, n + 2)];
  for (let i = 0; i < n; i++) {
    const [px, py] = P[i];
    const bad = [], keep = [];
    for (const t of tris) ((px - t.ux) ** 2 + (py - t.uy) ** 2 <= t.r2 * (1 + 1e-12) ? bad : keep).push(t);
    const edges = new Map();
    for (const t of bad) for (const [a, b] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) {
      const k = a < b ? `${a},${b}` : `${b},${a}`;
      edges.set(k, edges.has(k) ? null : [a, b]);
    }
    tris = keep;
    for (const e of edges.values()) if (e) { const t = mk(e[0], e[1], i); if (t) tris.push(t); }
  }
  return tris.filter((t) => t.a < n && t.b < n && t.c < n).map((t) => [t.a, t.b, t.c]);
}

/** A TIN: points [{e, n, v}] → { pts, tris, at(e, n) → value or NaN outside }. null if it can't be made. */
export function makeTin(points) {
  // one point per place (boreholes within 1 cm averaged)
  const byPlace = new Map();
  for (const p of points) {
    if (p.v == null || Number.isNaN(p.v)) continue;
    const k = `${Math.round(p.e * 100)},${Math.round(p.n * 100)}`;
    const q = byPlace.get(k);
    if (q) { q.sum += p.v; q.k += 1; q.labels.push(p.label); } else byPlace.set(k, { e: p.e, n: p.n, sum: p.v, k: 1, labels: [p.label] });
  }
  const pts = [...byPlace.values()].map((q) => ({ e: q.e, n: q.n, v: q.sum / q.k, label: q.labels.join(', ') }));
  const tris = delaunay(pts.map((p) => [p.e, p.n]));
  if (!tris.length) return null;
  const bary = (t, e, n) => {
    const [A, B, C] = t.map((i) => pts[i]);
    const det = (B.n - C.n) * (A.e - C.e) + (C.e - B.e) * (A.n - C.n);
    const l1 = ((B.n - C.n) * (e - C.e) + (C.e - B.e) * (n - C.n)) / det;
    const l2 = ((C.n - A.n) * (e - C.e) + (A.e - C.e) * (n - C.n)) / det;
    return [l1, l2, 1 - l1 - l2];
  };
  const at = (e, n) => {
    for (const t of tris) {
      const l = bary(t, e, n);
      if (l[0] >= -1e-9 && l[1] >= -1e-9 && l[2] >= -1e-9) return l[0] * pts[t[0]].v + l[1] * pts[t[1]].v + l[2] * pts[t[2]].v;
    }
    return NaN;
  };
  return { pts, tris, at, bary };
}

// ---- Horizons: what can be modelled ------------------------------------------------------------

/** A borehole's units keyed for joining: the same name (or lithology), the nth of its kind each time. */
function keyUnits(units, joinBy) {
  const seen = new Map();
  return units.map((u) => {
    const name = String(joinBy === 'lith' ? u.lith : u.unit || '').trim();
    if (!name) return { ...u, key: null };
    const k = name.toLowerCase(), n = (seen.get(k) || 0) + 1; seen.set(k, n);
    return { ...u, key: `${k}#${n}`, name: n > 1 ? `${name} (${n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`})` : name };
  });
}

/**
 * The units that can be modelled across the boreholes [{id, label, e, n, gl, units}], top to bottom:
 * [{key, name, lith, at: Map(borehole id → unit), zeroAt: Set(borehole ids where it is absent but a
 * unit that lies below it was reached, so its thickness there is 0)}].
 */
export function unitsAcross(boreholes, joinBy = 'unit') {
  const info = new Map();
  const keyed = boreholes.map((b) => ({ b, us: keyUnits(b.units, joinBy) }));
  for (const { b, us } of keyed) for (const u of us) {
    if (!u.key) continue;
    if (!info.has(u.key)) info.set(u.key, { key: u.key, name: u.name, liths: new Map(), at: new Map(), zeroAt: new Set() });
    const h = info.get(u.key);
    if (!h.at.has(b.id)) h.at.set(b.id, u);
    h.liths.set(u.lith || 'Other', (h.liths.get(u.lith || 'Other') || 0) + 1);
  }
  const list = [...info.values()];
  // Which lies below which: in the boreholes that have both, the one that starts deeper
  const below = (A, B) => {
    let ab = 0, ba = 0;
    for (const [id, ua] of A.at) { const ub = B.at.get(id); if (ub) { if (ua.top > ub.top) ab++; else if (ub.top > ua.top) ba++; } }
    return ab > ba;
  };
  for (const X of list) {
    X.lith = [...X.liths].sort((a, b) => b[1] - a[1])[0][0];
    X.meanTop = [...X.at.values()].reduce((s, u) => s + u.top, 0) / X.at.size;
    const deeper = list.filter((Y) => Y !== X && below(Y, X));
    for (const { b } of keyed) if (!X.at.has(b.id) && deeper.some((Y) => Y.at.has(b.id))) X.zeroAt.add(b.id);
  }
  return list.sort((a, b) => a.meanTop - b.meanTop);
}

/** The surfaces on offer: [{id, label, kind ('level' m OD, 'thickness' m, 'depth' m below ground), unit, points}] */
export function surfacesOf(boreholes, joinBy = 'unit') {
  const pt = (b, v) => ({ e: b.e, n: b.n, v, label: b.label, id: b.id });
  const out = [{ id: 'ground', label: 'Ground surface (m OD)', kind: 'level', points: boreholes.map((b) => pt(b, b.gl)) }];
  for (const U of unitsAcross(boreholes, joinBy)) {
    const has = boreholes.filter((b) => U.at.has(b.id));
    out.push(
      { id: `top:${U.key}`, label: `Top of ${U.name} (m OD)`, kind: 'level', unit: U, points: has.map((b) => pt(b, b.gl - U.at.get(b.id).top)) },
      { id: `base:${U.key}`, label: `Base of ${U.name} (m OD)`, kind: 'level', unit: U, points: has.map((b) => pt(b, b.gl - U.at.get(b.id).base)) },
      { id: `thick:${U.key}`, label: `Thickness of ${U.name} (m)`, kind: 'thickness', unit: U,
        points: [...has.map((b) => pt(b, U.at.get(b.id).base - U.at.get(b.id).top)), ...boreholes.filter((b) => U.zeroAt.has(b.id)).map((b) => pt(b, 0))] },
      { id: `depth:${U.key}`, label: `Depth to ${U.name} (m below ground)`, kind: 'depth', unit: U, points: has.map((b) => pt(b, U.at.get(b.id).top)) },
    );
  }
  return out;
}

// ---- Gridding and contours ---------------------------------------------------------------------

/** The grid every surface is drawn on: the boreholes' extent, padded, in square cells. */
export function gridFrame(boreholes) {
  const es = boreholes.map((b) => b.e), ns = boreholes.map((b) => b.n);
  let e0 = Math.min(...es), e1 = Math.max(...es), n0 = Math.min(...ns), n1 = Math.max(...ns);
  const span = Math.max(e1 - e0, n1 - n0, 10), pad = span * 0.06;
  e0 -= pad; e1 += pad; n0 -= pad; n1 += pad;
  const cell = niceStep(Math.max(e1 - e0, n1 - n0), 160);
  e0 = Math.floor(e0 / cell) * cell; n0 = Math.floor(n0 / cell) * cell;
  const nx = Math.ceil((e1 - e0) / cell), ny = Math.ceil((n1 - n0) / cell);
  return { e0, n0, e1: e0 + nx * cell, n1: n0 + ny * cell, cell, nx, ny };
}

/** The TIN on the grid: Float32Array (row 0 = north), NaN outside the boreholes' area. */
export function gridOf(tin, fr) {
  const g = new Float32Array(fr.nx * fr.ny).fill(NaN);
  if (!tin) return g;
  for (const t of tin.tris) {
    const [A, B, C] = t.map((i) => tin.pts[i]);
    const i0 = Math.max(0, Math.floor((Math.min(A.e, B.e, C.e) - fr.e0) / fr.cell)), i1 = Math.min(fr.nx - 1, Math.ceil((Math.max(A.e, B.e, C.e) - fr.e0) / fr.cell));
    const j0 = Math.max(0, Math.floor((fr.n1 - Math.max(A.n, B.n, C.n)) / fr.cell)), j1 = Math.min(fr.ny - 1, Math.ceil((fr.n1 - Math.min(A.n, B.n, C.n)) / fr.cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const e = fr.e0 + (i + 0.5) * fr.cell, n = fr.n1 - (j + 0.5) * fr.cell;
      const l = tin.bary(t, e, n);
      if (l[0] >= -1e-9 && l[1] >= -1e-9 && l[2] >= -1e-9) g[j * fr.nx + i] = l[0] * A.v + l[1] * B.v + l[2] * C.v;
    }
  }
  return g;
}

/** Contour lines of a grid at the given levels: [{level, lines: [[[e, n], …], …]}] (marching squares). */
export function contoursOf(g, fr, levels) {
  const X = (i) => fr.e0 + (i + 0.5) * fr.cell, Y = (j) => fr.n1 - (j + 0.5) * fr.cell;
  return levels.map((L) => {
    const segs = [];
    for (let j = 0; j < fr.ny - 1; j++) for (let i = 0; i < fr.nx - 1; i++) {
      const a = g[j * fr.nx + i], b = g[j * fr.nx + i + 1], c = g[(j + 1) * fr.nx + i + 1], d = g[(j + 1) * fr.nx + i];
      if ([a, b, c, d].some(Number.isNaN)) continue;
      const code = (a >= L ? 8 : 0) | (b >= L ? 4 : 0) | (c >= L ? 2 : 0) | (d >= L ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const lerp = (v1, v2) => (L - v1) / (v2 - v1);
      const top = [X(i) + lerp(a, b) * fr.cell, Y(j)], right = [X(i + 1), Y(j) - lerp(b, c) * fr.cell];
      const bottom = [X(i) + lerp(d, c) * fr.cell, Y(j + 1)], left = [X(i), Y(j) - lerp(a, d) * fr.cell];
      const centre = (a + b + c + d) / 4 >= L;
      const cases = {
        1: [[left, bottom]], 2: [[bottom, right]], 3: [[left, right]], 4: [[top, right]],
        5: centre ? [[left, top], [bottom, right]] : [[left, bottom], [top, right]], 6: [[top, bottom]], 7: [[left, top]],
        8: [[left, top]], 9: [[top, bottom]], 10: centre ? [[top, right], [left, bottom]] : [[left, top], [bottom, right]],
        11: [[top, right]], 12: [[left, right]], 13: [[bottom, right]], 14: [[left, bottom]],
      };
      segs.push(...cases[code]);
    }
    return { level: L, lines: joinSegments(segs) };
  });
}

function joinSegments(segs) {
  const key = (p) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
  const ends = new Map();
  const add = (k, i) => { if (!ends.has(k)) ends.set(k, []); ends.get(k).push(i); };
  segs.forEach((s, i) => { add(key(s[0]), i); add(key(s[1]), i); });
  const used = new Uint8Array(segs.length), lines = [];
  const next = (p) => (ends.get(key(p)) || []).find((i) => !used[i]);
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const line = [segs[i][0], segs[i][1]];
    for (let dir = 0; dir < 2; dir++) {
      for (;;) {
        const p = dir ? line[0] : line[line.length - 1], k = next(p);
        if (k == null) break;
        used[k] = 1;
        const q = key(segs[k][0]) === key(p) ? segs[k][1] : segs[k][0];
        if (dir) line.unshift(q); else line.push(q);
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Contour levels for a range: a round interval (or the one given), strictly inside it. */
export function levelsFor(min, max, interval = 0) {
  const step = interval || niceStep(max - min || 1, 8);
  const out = [];
  for (let v = Math.ceil((min + 1e-9) / step) * step; v < max - 1e-9; v += step) out.push(+v.toFixed(6));
  return { step, levels: out };
}

// ---- Colours ------------------------------------------------------------------------------------

const RAMPS = {
  level: ['#1d4e89', '#3a8fb7', '#9fd5b5', '#f2e8a0', '#d9a066', '#8c5a32'],
  thickness: ['#fff7bc', '#fee391', '#fec44f', '#fe9929', '#d95f0e', '#8c2d04'],
  depth: ['#f7fcb9', '#addd8e', '#41ab5d', '#238443', '#005a32', '#00331c'],
};
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export function ramp(kind, t) {
  const st = RAMPS[kind] || RAMPS.level, x = Math.max(0, Math.min(1, t)) * (st.length - 1), i = Math.min(st.length - 2, Math.floor(x)), f = x - i;
  const a = hex(st[i]), b = hex(st[i + 1]);
  return a.map((v, k) => Math.round(v + (b[k] - v) * f));
}

// ---- One surface, ready to draw ----------------------------------------------------------------

/** Everything needed to draw a surface: its TIN, grid, range, contours and how sure each cell is. */
export function modelSurface(surface, fr, { interval = 0 } = {}) {
  const tin = makeTin(surface.points);
  if (!tin) return { surface, tin: null, why: surface.points.length < 3 ? `only ${surface.points.length} borehole${surface.points.length === 1 ? ' has' : 's have'} it: at least 3 are needed` : 'the boreholes with it are all in a line: a surface needs boreholes spread across the site, not only along one transect' };
  const g = gridOf(tin, fr);
  let min = Infinity, max = -Infinity;
  for (const v of g) if (!Number.isNaN(v)) { min = Math.min(min, v); max = Math.max(max, v); }
  // Spacing between boreholes: the median distance to the nearest other one
  const nn = tin.pts.map((p) => Math.min(...tin.pts.filter((q) => q !== p).map((q) => Math.hypot(p.e - q.e, p.n - q.n))));
  const spacing = nn.sort((a, b) => a - b)[Math.floor(nn.length / 2)] || fr.cell * 10;
  const near = new Float32Array(fr.nx * fr.ny);
  for (let j = 0; j < fr.ny; j++) for (let i = 0; i < fr.nx; i++) {
    const e = fr.e0 + (i + 0.5) * fr.cell, n = fr.n1 - (j + 0.5) * fr.cell;
    let d = Infinity;
    for (const p of tin.pts) d = Math.min(d, Math.hypot(p.e - e, p.n - n));
    near[j * fr.nx + i] = d;
  }
  const { step, levels } = levelsFor(min, max, interval);
  return { surface, tin, g, min, max, spacing, near, step, contours: contoursOf(g, fr, levels) };
}

/** How sure a cell is (0–1) from its distance to the nearest borehole. */
const sureness = (d, spacing) => Math.max(0.2, Math.min(1, 1 - (d - spacing * 0.5) / (spacing * 1.5)));

/** The shaded surface as a PNG data URL (browser only), faded where it is far from a borehole. */
function shadeImage(m, fr) {
  if (typeof document === 'undefined') return '';
  const cv = document.createElement('canvas');
  cv.width = fr.nx; cv.height = fr.ny;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(fr.nx, fr.ny);
  const span = m.max - m.min || 1;
  for (let k = 0; k < m.g.length; k++) {
    const v = m.g[k];
    if (Number.isNaN(v)) continue;
    const [r, g, b] = ramp(m.surface.kind, (v - m.min) / span);
    img.data.set([r, g, b, Math.round(255 * sureness(m.near[k], m.spacing))], k * 4);
  }
  ctx.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}

// ---- The map -----------------------------------------------------------------------------------

/**
 * The surface as a map (SVG string) and the transform used, so clicks can be turned into grid
 * coordinates. boreholes: all drawn as points; transects: lines; section: a drawn line [[e, n], …].
 */
export function surfaceMap(m, fr, { boreholes, transects = [], section = [], width = 900, title = '' }) {
  const narrow = width < 640;
  const top = narrow ? 66 : 52, left = 12, right = 12, legendH = narrow ? 104 : 74;
  const plotW = width - left - right;
  const s = plotW / (fr.e1 - fr.e0);
  const plotH = Math.min((fr.n1 - fr.n0) * s, 640);
  const k = Math.min(s, plotH / (fr.n1 - fr.n0));
  const offX = left + (plotW - (fr.e1 - fr.e0) * k) / 2;
  const X = (e) => offX + (e - fr.e0) * k, Y = (n) => top + (fr.n1 - n) * k;
  const height = top + (fr.n1 - fr.n0) * k + legendH;
  const unitsOf = m.surface.kind === 'level' ? 'm OD' : 'm';
  const pl = (pts) => pts.map((p) => `${f1(X(p[0]))} ${f1(Y(p[1]))}`).join('L');

  let body = `<rect x="${f1(X(fr.e0))}" y="${f1(Y(fr.n1))}" width="${f1((fr.e1 - fr.e0) * k)}" height="${f1((fr.n1 - fr.n0) * k)}" fill="#f6f7f4" stroke="#c9cec3"/>`;
  // grid lines every round number of metres, labelled with the National Grid
  const gs = niceStep(fr.e1 - fr.e0, 6);
  for (let e = Math.ceil(fr.e0 / gs) * gs; e < fr.e1; e += gs) body += `<path d="M${f1(X(e))} ${f1(Y(fr.n1))}V${f1(Y(fr.n0))}" stroke="#e3e6df" stroke-width=".6"/><text x="${f1(X(e) + 2)}" y="${f1(Y(fr.n0) - 3)}" font-size="9" fill="#8a8f86">${e}</text>`;
  for (let n = Math.ceil(fr.n0 / gs) * gs; n < fr.n1; n += gs) body += `<path d="M${f1(X(fr.e0))} ${f1(Y(n))}H${f1(X(fr.e1))}" stroke="#e3e6df" stroke-width=".6"/><text x="${f1(X(fr.e0) + 2)}" y="${f1(Y(n) - 2)}" font-size="9" fill="#8a8f86">${n}</text>`;
  if (m.tin) {
    const url = shadeImage(m, fr);
    if (url) body += `<image href="${url}" x="${f1(X(fr.e0))}" y="${f1(Y(fr.n1))}" width="${f1((fr.e1 - fr.e0) * k)}" height="${f1((fr.n1 - fr.n0) * k)}" preserveAspectRatio="none"/>`;
    // the TIN's edges, faint, so it is clear where the surface comes from
    const edges = new Set();
    for (const t of m.tin.tris) for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) edges.add(a < b ? `${a},${b}` : `${b},${a}`);
    body += `<path d="${[...edges].map((e) => { const [a, b] = e.split(',').map(Number), A = m.tin.pts[a], B = m.tin.pts[b]; return `M${f1(X(A.e))} ${f1(Y(A.n))}L${f1(X(B.e))} ${f1(Y(B.n))}`; }).join('')}" stroke="rgba(0,0,0,.18)" stroke-width=".6" fill="none"/>`;
    // contours, every fifth heavier, labelled
    const labelled = Math.max(1, Math.round(m.contours.length / 5));
    m.contours.forEach((c, ci) => {
      const heavy = ci % labelled === 0;
      for (const ln of c.lines) {
        if (ln.length < 2) continue;
        body += `<path d="M${pl(ln)}" fill="none" stroke="rgba(30,30,30,${heavy ? 0.75 : 0.45})" stroke-width="${heavy ? 1.1 : 0.6}"><title>${esc(`${m2(c.level)} ${unitsOf}`)}</title></path>`;
        if (heavy && ln.length > 6) {
          const p = ln[Math.floor(ln.length / 2)];
          body += `<text x="${f1(X(p[0]))}" y="${f1(Y(p[1]) + 3)}" text-anchor="middle" font-size="9" paint-order="stroke" stroke="#fff" stroke-width="2.5" fill="#222">${+c.level.toFixed(2)}</text>`;
        }
      }
    });
  }
  for (const t of transects) body += `<path d="M${pl(t.coords)}" fill="none" stroke="#4b5563" stroke-width="1.2" stroke-dasharray="5 3"/><text x="${f1(X(t.coords[t.coords.length - 1][0]) + 4)}" y="${f1(Y(t.coords[t.coords.length - 1][1]) + 4)}" font-weight="700" fill="#4b5563">${esc(t.label)}</text>`;
  const used = new Map((m.surface.points || []).map((p) => [p.id, p.v]));
  for (const b of boreholes) {
    const v = used.get(b.id), has = v != null;
    body += `<g class="bh-col" data-id="${esc(b.id)}" tabindex="0" role="link" aria-label="${esc(b.label)}"><circle cx="${f1(X(b.e))}" cy="${f1(Y(b.n))}" r="${has ? 4.5 : 3.5}" fill="${has ? '#111' : '#fff'}" stroke="#111" stroke-width="1.2"><title>${esc(`${b.label}${has ? `: ${m2(v)} ${unitsOf}` : ': not in this surface'}`)}</title></circle>
      <text x="${f1(X(b.e) + 6)}" y="${f1(Y(b.n) - 5)}" font-size="10" font-weight="700" paint-order="stroke" stroke="#fff" stroke-width="3">${esc(b.label)}${has ? ` <tspan font-weight="400">${m2(v)}</tspan>` : ''}</text></g>`;
  }
  if (section.length) {
    body += `<path d="M${pl(section)}" fill="none" stroke="#c81e1e" stroke-width="2.2"/>`;
    body += section.map((p, i) => `<circle cx="${f1(X(p[0]))}" cy="${f1(Y(p[1]))}" r="3.5" fill="#c81e1e"/>${i === 0 || i === section.length - 1 ? `<text x="${f1(X(p[0]) + 6)}" y="${f1(Y(p[1]) + 12)}" font-weight="700" fill="#c81e1e">${i === 0 ? 'A' : 'B'}</text>` : ''}`).join('');
  }
  // north arrow and scale bar
  const ax = X(fr.e1) - 18, ay = Y(fr.n1) + 14;
  body += `<path d="M${f1(ax)} ${f1(ay + 22)}V${f1(ay)}" stroke="#111" stroke-width="2"/><path d="M${f1(ax)} ${f1(ay - 6)}l-5 9h10z" fill="#111"/><text x="${f1(ax)}" y="${f1(ay + 34)}" text-anchor="middle" font-weight="700">N</text>`;
  const sb = niceStep((fr.e1 - fr.e0) / 4, 1), sx = X(fr.e0) + 10, sy = Y(fr.n0) - 14;
  body += `<path d="M${f1(sx)} ${f1(sy)}h${f1(sb * k)}" stroke="#111" stroke-width="3"/><text x="${f1(sx + (sb * k) / 2)}" y="${f1(sy - 5)}" text-anchor="middle" font-size="10">${sb} m</text>`;

  // legend: the colour ramp with its range
  const ly = height - legendH + 16, lw = Math.min(320, plotW * 0.5);
  let legend = '';
  if (m.tin) {
    const stops = Array.from({ length: 11 }, (_, i) => { const [r, g, b] = ramp(m.surface.kind, i / 10); return `<stop offset="${i * 10}%" stop-color="rgb(${r},${g},${b})"/>`; }).join('');
    legend = `<defs><linearGradient id="sf-ramp">${stops}</linearGradient></defs>
      <rect x="${left}" y="${ly}" width="${f1(lw)}" height="12" fill="url(#sf-ramp)" stroke="#555" stroke-width=".5"/>
      <text x="${left}" y="${ly + 26}" font-size="10">${m2(m.min)} ${unitsOf}</text><text x="${f1(left + lw)}" y="${ly + 26}" font-size="10" text-anchor="end">${m2(m.max)} ${unitsOf}</text>
      <text x="${narrow ? left : f1(left + lw + 14)}" y="${narrow ? ly + 44 : ly + 10}" font-size="10" fill="#444">Contours every ${+m.step.toFixed(3)} ${unitsOf}. Paler = further from a borehole, so less sure.</text>
      <text x="${narrow ? left : f1(left + lw + 14)}" y="${narrow ? ly + 58 : ly + 24}" font-size="10" fill="#444">● borehole used · ○ borehole without this unit${narrow ? '' : ' · faint lines: the TIN between boreholes'}</text>`;
  }
  const svg = `<svg class="surface-map" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${f1(height)}" width="${width}" height="${f1(height)}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="11" fill="#222" role="img" aria-label="${esc(m.surface.label)}">
  <rect width="${width}" height="${f1(height)}" fill="#fff"/>
  <text x="${left}" y="20" font-size="15" font-weight="700">${esc(title ? `${title}: ` : '')}${esc(m.surface.label)}</text>
  ${m.tin ? (narrow
    ? `<text x="${left}" y="36" fill="#555" font-size="10">Modelled from ${m.tin.pts.length} boreholes: straight lines between</text><text x="${left}" y="50" fill="#555" font-size="10">neighbours (TIN), only inside the area they cover.</text>`
    : `<text x="${left}" y="38" fill="#555">Modelled from ${m.tin.pts.length} boreholes by straight lines between neighbours (TIN), only inside the area they cover. British National Grid (EPSG:27700).</text>`)
    : `<text x="${left}" y="38" fill="#555" font-size="${narrow ? 10 : 11}">${esc(`Can't model this surface: ${m.why}.`)}</text>`}
  ${body}${legend}
</svg>`;
  return { svg, toGrid: (sx2, sy2) => [fr.e0 + (sx2 - offX) / k, fr.n1 - (sy2 - top) / k], width, height };
}

// ---- A section along any line ------------------------------------------------------------------

/** Points every `step` metres along a line, with their chainage: [{e, n, ch}] */
function sampleLine(line, n = 240) {
  const lens = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1]));
  const L = lens.reduce((a, b) => a + b, 0);
  const out = [];
  for (let s = 0; s <= n; s++) {
    let d = (L * s) / n, i = 0;
    while (i < lens.length - 1 && d > lens[i]) { d -= lens[i]; i++; }
    const t = lens[i] ? Math.min(1, d / lens[i]) : 0;
    out.push({ e: line[i][0] + (line[i + 1][0] - line[i][0]) * t, n: line[i][1] + (line[i + 1][1] - line[i][1]) * t, ch: (L * s) / n });
  }
  return { L, pts: out };
}

/** Chainage and offset of a point from a line */
function along(line, e, n) {
  let best = { ch: 0, off: Infinity }, run = 0;
  for (let i = 1; i < line.length; i++) {
    const [x1, y1] = line[i - 1], [x2, y2] = line[i], dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
    if (!len) continue;
    const t = Math.max(0, Math.min(1, ((e - x1) * dx + (n - y1) * dy) / (len * len)));
    const off = Math.hypot(e - (x1 + t * dx), n - (y1 + t * dy));
    if (off < best.off) best = { ch: run + t * len, off };
    run += len;
  }
  return best;
}

/**
 * A section through the modelled units along a drawn line (SVG string): each unit is a band from its
 * modelled top down by its modelled thickness, where both can be modelled; boreholes within
 * `buffer` metres of the line stand as columns at their place along it.
 */
export function drawnSectionSVG(line, boreholes, { joinBy = 'unit', colour = () => '#ccc', buffer = 25, width = 900, title = '', water = null } = {}) {
  const { L, pts } = sampleLine(line);
  if (L < 1) return '';
  const ground = makeTin(boreholes.map((b) => ({ e: b.e, n: b.n, v: b.gl, label: b.label })));
  const bands = [];
  for (const U of unitsAcross(boreholes, joinBy)) {
    const has = boreholes.filter((b) => U.at.has(b.id));
    const topT = makeTin(has.map((b) => ({ e: b.e, n: b.n, v: b.gl - U.at.get(b.id).top, label: b.label })));
    const thT = makeTin([...has.map((b) => ({ e: b.e, n: b.n, v: U.at.get(b.id).base - U.at.get(b.id).top, label: b.label })),
      ...boreholes.filter((b) => U.zeroAt.has(b.id)).map((b) => ({ e: b.e, n: b.n, v: 0, label: b.label }))]);
    if (!topT || !thT) continue;
    const vals = pts.map((p) => { const t = topT.at(p.e, p.n), th = thT.at(p.e, p.n); return Number.isNaN(t) || Number.isNaN(th) || th < 0.01 ? null : [t, t - th]; });
    bands.push({ U, vals });
  }
  const gl = ground ? pts.map((p) => ground.at(p.e, p.n)) : pts.map(() => NaN);
  const near = boreholes.map((b) => ({ b, ...along(line, b.e, b.n) })).filter((x) => x.off <= buffer).sort((a, b) => a.ch - b.ch);
  const zs = [...gl.filter((v) => !Number.isNaN(v)), ...bands.flatMap((B) => B.vals.filter(Boolean).flat()),
    ...near.flatMap(({ b }) => [b.gl, b.gl - b.end])];
  if (!zs.length) return '';
  if (water != null && Number.isFinite(water)) zs.push(water);
  const zTop = Math.max(...zs), zBot = Math.min(...zs), zPad = Math.max(0.3, (zTop - zBot) * 0.08);
  const left = 64, right = 24, top = 58, plotW = width - left - right;
  const natural = plotW * (zTop - zBot + 2 * zPad) / L;
  const ve = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500].reduce((best, v) => (Math.abs(natural * v - 300) < Math.abs(natural * best - 300) ? v : best), 1);
  const plotH = Math.max(160, Math.min(460, natural * ve));
  const yMax = zTop + zPad, yMin = zBot - zPad;
  const X = (ch) => left + (ch / L) * plotW, Y = (z) => top + ((yMax - z) / (yMax - yMin)) * plotH;
  let body = '';
  const yStep = niceStep(yMax - yMin, 7), xStep = niceStep(L, 10);
  for (let z = Math.ceil(yMin / yStep) * yStep; z <= yMax; z += yStep) body += `<path d="M${left} ${f1(Y(z))}h${plotW}" stroke="#e5e5e5"/><text x="${left - 6}" y="${f1(Y(z) + 4)}" text-anchor="end">${+z.toFixed(2)}</text>`;
  for (let c = 0; c <= L + 1e-9; c += xStep) body += `<path d="M${f1(X(c))} ${f1(top + plotH)}v5" stroke="#666"/><text x="${f1(X(c))}" y="${f1(top + plotH + 17)}" text-anchor="middle">${+c.toFixed(1)}</text>`;
  // the bands: one polygon per stretch where the unit can be modelled
  for (const { U, vals } of bands) {
    let run = [];
    const flush = () => {
      if (run.length > 1) {
        const d = `M${run.map((r) => `${f1(X(r.ch))} ${f1(Y(r.v[0]))}`).join('L')}L${[...run].reverse().map((r) => `${f1(X(r.ch))} ${f1(Y(r.v[1]))}`).join('L')}Z`;
        body += `<path d="${d}" fill="${colour(U.lith)}" fill-opacity=".85" stroke="rgba(0,0,0,.5)" stroke-width=".6"><title>${esc(`${U.name} (modelled)`)}</title></path>`;
        // label at the band's thickest point, away from the borehole columns
        const clear = run.filter((r) => near.every((x) => Math.abs(X(r.ch) - X(x.ch)) > 40));
        const pool = clear.length ? clear : run;
        const mid = pool.reduce((a, r) => (r.v[0] - r.v[1] > a.v[0] - a.v[1] ? r : a), pool[0]);
        if (Y(mid.v[1]) - Y(mid.v[0]) > 11) body += `<text x="${f1(X(mid.ch))}" y="${f1((Y(mid.v[0]) + Y(mid.v[1])) / 2 + 4)}" text-anchor="middle" font-size="10" paint-order="stroke" stroke="rgba(255,255,255,.8)" stroke-width="2.5">${esc(U.name)}</text>`;
      }
      run = [];
    };
    vals.forEach((v, i) => { if (v) run.push({ ch: pts[i].ch, v }); else flush(); });
    flush();
  }
  // the ground surface
  let gpath = '', pen = false;
  gl.forEach((v, i) => { if (Number.isNaN(v)) { pen = false; return; } gpath += `${pen ? 'L' : 'M'}${f1(X(pts[i].ch))} ${f1(Y(v))}`; pen = true; });
  if (gpath) body += `<path d="${gpath}" fill="none" stroke="#3f6212" stroke-width="1.8"/>`;
  // boreholes near the line: their actual logs
  for (const { b, ch, off } of near) {
    const x = X(ch) - 5;
    body += `<g class="bh-col" data-id="${esc(b.id)}" tabindex="0" role="link" aria-label="${esc(b.label)}">${b.units.map((u) => `<rect x="${f1(x)}" y="${f1(Y(b.gl - u.top))}" width="10" height="${f1(Math.max(0.6, Y(b.gl - u.base) - Y(b.gl - u.top)))}" fill="${colour(u.lith)}" stroke="#111" stroke-width=".6"><title>${esc(`${b.label} (${Math.round(off)} m off the line) · ${m2(u.top)}–${m2(u.base)} m · ${[u.lith, u.unit].filter(Boolean).join(' · ')}`)}</title></rect>`).join('')}
      <text x="${f1(X(ch))}" y="${f1(Y(b.gl) - 6)}" text-anchor="middle" font-weight="700" font-size="10">${esc(b.label)}</text></g>`;
  }
  const runs = []; let cur = [];
  gl.forEach((v, i) => { if (Number.isNaN(v)) { if (cur.length) runs.push(cur); cur = []; } else cur.push([X(pts[i].ch), v]); });
  if (cur.length) runs.push(cur);
  body += waterSVG(water, { x0: left, x1: left + plotW, Y, ground: runs });
  const used = [...new Map(bands.map((B) => [B.U.lith, 1])).keys()];
  const per = Math.max(1, Math.floor(plotW / 150)), ky = top + plotH + 40;
  const key = used.map((l, i) => `<rect x="${left + (i % per) * 150}" y="${ky + Math.floor(i / per) * 18}" width="18" height="12" fill="${colour(l)}" stroke="#222" stroke-width=".5"/><text x="${left + (i % per) * 150 + 24}" y="${ky + Math.floor(i / per) * 18 + 10}">${esc(l)}</text>`).join('');
  const height = ky + Math.ceil(used.length / per) * 18 + 30;
  return `<svg class="drawn-section" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="11" fill="#222" role="img" aria-label="Section along the drawn line">
  <rect width="${width}" height="${height}" fill="#fff"/>
  <text x="${left}" y="20" font-size="15" font-weight="700">${esc(title ? `${title}: ` : '')}section A–B (modelled)</text>
  <text x="${left}" y="38" fill="#555" font-size="${width < 640 ? 10 : 11}">${Math.round(L)} m long · vertical exaggeration ×${ve}${width < 640 ? '' : ` · bands: modelled between boreholes (TIN); columns: boreholes within ${buffer} m of the line, as logged`}</text>
  <text x="${left}" y="${top - 6}" font-weight="700" fill="#c81e1e">A</text><text x="${left + plotW}" y="${top - 6}" text-anchor="end" font-weight="700" fill="#c81e1e">B</text>
  ${body}
  <rect x="${left}" y="${top}" width="${plotW}" height="${f1(plotH)}" fill="none" stroke="#999"/>
  <text transform="translate(16 ${f1(top + plotH / 2)}) rotate(-90)" text-anchor="middle" font-weight="700">m OD</text>
  <text x="${left + plotW / 2}" y="${f1(top + plotH + 32)}" text-anchor="middle" font-weight="700">Distance from A (m)</text>
  ${key}
  <text x="${left}" y="${height - 10}" fill="#555" font-size="10">${bands.length ? (width < 640 ? 'Bands: modelled. Columns: boreholes as logged.' : 'Gaps in a band: the unit is missing there, or it is outside the area its boreholes cover.') : (width < 640 ? 'Nothing to model here: cross the boreholes.' : 'No unit can be modelled along this line: draw it across the area the boreholes cover.')}</text>
</svg>`;
}

// ---- Exports -----------------------------------------------------------------------------------

/** The surface's grid as a single-band Float32 GeoTIFF in EPSG:27700 (no data: -9999). */
export function geoTiff(m, fr) {
  const W = fr.nx, H = fr.ny, dataBytes = W * H * 4;
  const tags = [];
  const T = (tag, type, count, value) => tags.push({ tag, type, count, value });
  // types: 3 SHORT, 4 LONG, 12 DOUBLE, 2 ASCII
  const nodata = '-9999\0';
  T(256, 3, 1, [W]); T(257, 3, 1, [H]); T(258, 3, 1, [32]); T(259, 3, 1, [1]); T(262, 3, 1, [1]);
  T(273, 4, 1, [0]); // strip offset: filled in below
  T(277, 3, 1, [1]); T(278, 3, 1, [H]); T(279, 4, 1, [dataBytes]); T(284, 3, 1, [1]); T(339, 3, 1, [3]);
  T(33550, 12, 3, [fr.cell, fr.cell, 0]);
  T(33922, 12, 6, [0, 0, 0, fr.e0, fr.n1, 0]);
  T(34735, 3, 16, [1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 27700]);
  T(42113, 2, nodata.length, nodata);
  const size = (t) => ({ 2: 1, 3: 2, 4: 4, 12: 8 })[t.type] * t.count;
  const ifdOff = 8, ifdLen = 2 + tags.length * 12 + 4;
  let extra = ifdOff + ifdLen;
  for (const t of tags) if (size(t) > 4) { t.at = extra; extra += size(t) + (size(t) % 2); }
  const dataOff = extra + ((4 - (extra % 4)) % 4);
  tags.find((t) => t.tag === 273).value = [dataOff];
  const buf = new ArrayBuffer(dataOff + dataBytes), dv = new DataView(buf);
  dv.setUint16(0, 0x4949); dv.setUint16(2, 42, true); dv.setUint32(4, ifdOff, true);
  dv.setUint16(ifdOff, tags.length, true);
  const write = (t, at) => {
    if (t.type === 2) for (let i = 0; i < t.count; i++) dv.setUint8(at + i, t.value.charCodeAt(i));
    else t.value.forEach((v, i) => { if (t.type === 3) dv.setUint16(at + i * 2, v, true); else if (t.type === 4) dv.setUint32(at + i * 4, v, true); else dv.setFloat64(at + i * 8, v, true); });
  };
  tags.forEach((t, i) => {
    const p = ifdOff + 2 + i * 12;
    dv.setUint16(p, t.tag, true); dv.setUint16(p + 2, t.type, true); dv.setUint32(p + 4, t.count, true);
    if (size(t) > 4) { dv.setUint32(p + 8, t.at, true); write(t, t.at); } else write(t, p + 8);
  });
  dv.setUint32(ifdOff + 2 + tags.length * 12, 0, true);
  for (let k = 0; k < W * H; k++) dv.setFloat32(dataOff + k * 4, Number.isNaN(m.g[k]) ? -9999 : m.g[k], true);
  return new Blob([buf], { type: 'image/tiff' });
}

/** The contours as GeoJSON lines in EPSG:27700. */
export function contoursGeoJSON(m, site = '') {
  return JSON.stringify({
    type: 'FeatureCollection', name: `${site} ${m.surface.label}`.trim(),
    crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::27700' } },
    features: m.contours.flatMap((c) => c.lines.filter((l) => l.length > 1).map((l) => ({
      type: 'Feature', properties: { site_code: site, surface: m.surface.label, level: +c.level.toFixed(3), units: m.surface.kind === 'level' ? 'm OD' : 'm' },
      geometry: { type: 'LineString', coordinates: l.map((p) => [+p[0].toFixed(2), +p[1].toFixed(2)]) },
    }))),
  });
}

/**
 * The 3D model as a GLB file (glTF 2.0, for Sketchfab, Blender, ArcGIS Pro, Windows 3D Viewer…): each
 * borehole as a column of its units, the transect panels of the fence diagram, and the modelled top of
 * each unit and the ground as surfaces (meshes named so they can be hidden in a viewer).
 * Local metres from the site's centre, Y up, heights × ve (the origin and ve are in the file's extras).
 */
export function fenceGLB(scene, boreholes, { colour = () => '#cccccc', joinBy = 'unit', ve = 0, site = '' } = {}) {
  const x = extentOf(scene), V = ve || x.autoVe;
  const P = (e, n, z) => [e - x.ce, (z - x.cz) * V, -(n - x.cn)];
  const meshes = []; // {name, colour, alpha, pos: [], idx: []}
  const mesh = (name, col, alpha = 1) => { const mm = { name, colour: col, alpha, pos: [], idx: [] }; meshes.push(mm); return mm; };
  const quad = (mm, a, b, c, d) => { const o = mm.pos.length / 3; mm.pos.push(...a, ...b, ...c, ...d); mm.idx.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  const w = Math.max(0.5, x.span / 150);
  // columns: a box per unit
  for (const col of scene.columns) for (const u of col.units) {
    const mm = mesh(`${col.label} ${m2(u.top)}-${m2(u.base)} m ${u.lith || ''}`.trim(), colour(u.lith));
    const zt = col.gl - u.top, zb = col.gl - u.base, h = w / 2;
    const c = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([de, dn]) => [P(col.e + de, col.n + dn, zt), P(col.e + de, col.n + dn, zb)]);
    quad(mm, c[0][0], c[1][0], c[2][0], c[3][0]); quad(mm, c[3][1], c[2][1], c[1][1], c[0][1]);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(mm, c[i][0], c[i][1], c[j][1], c[j][0]); }
  }
  // fence panels
  for (const p of scene.panels) quad(mesh(`Transect ${p.transect}: ${p.label} ${p.aLabel}-${p.bLabel}`, colour(p.lith), 0.9),
    P(p.a.e, p.a.n, p.a.zt), P(p.b.e, p.b.n, p.b.zt), P(p.b.e, p.b.n, p.b.zb), P(p.a.e, p.a.n, p.a.zb));
  // modelled surfaces: the ground and the top of each unit
  const surf = (name, tin, col, alpha) => {
    if (!tin) return;
    const mm = mesh(name, col, alpha);
    for (const p of tin.pts) mm.pos.push(...P(p.e, p.n, p.v));
    for (const t of tin.tris) mm.idx.push(...t);
  };
  surf('Modelled: ground surface', makeTin(boreholes.map((b) => ({ e: b.e, n: b.n, v: b.gl, label: b.label }))), '#7aa35c', 0.35);
  for (const U of unitsAcross(boreholes, joinBy)) {
    const has = boreholes.filter((b) => U.at.has(b.id));
    surf(`Modelled: top of ${U.name}`, makeTin(has.map((b) => ({ e: b.e, n: b.n, v: b.gl - U.at.get(b.id).top, label: b.label }))), colour(U.lith), 0.55);
  }
  return packGLB(meshes, { name: `${site} borehole model`, extras: { site, crs: 'EPSG:27700', origin_easting: x.ce, origin_northing: x.cn, origin_m_od: x.cz, vertical_exaggeration: V, note: GLB_NOTE } });
}

export const GLB_NOTE = 'x = east, y = up (height × vertical exaggeration), -z = north; metres from the origin';
/** Meshes [{name, colour (#hex), alpha, pos: [x, y, z…], idx: [triangle corners…]}] as a GLB file. extras: notes kept in the file. */
export function packGLB(meshes, { name = 'model', extras = {} } = {}) {
  const lin = (h) => hex(h).map((c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  // pack: positions (float32) then indices (uint32) for each mesh
  const parts = [], views = [], accessors = [], gMeshes = [], materials = [], nodes = [];
  let off = 0;
  const push = (arr, target) => { const bytes = new Uint8Array(arr.buffer); parts.push(bytes); views.push({ buffer: 0, byteOffset: off, byteLength: bytes.length, target }); off += bytes.length; return views.length - 1; };
  const matIdx = new Map();
  for (const mm of meshes) {
    if (!mm.idx.length) continue;
    const pos = new Float32Array(mm.pos), idx = new Uint32Array(mm.idx);
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pos[i + k]); mx[k] = Math.max(mx[k], pos[i + k]); }
    const pa = accessors.push({ bufferView: push(pos, 34962), componentType: 5126, count: pos.length / 3, type: 'VEC3', min: mn, max: mx }) - 1;
    const ia = accessors.push({ bufferView: push(idx, 34963), componentType: 5125, count: idx.length, type: 'SCALAR' }) - 1;
    const mk = `${mm.colour}|${mm.alpha}`;
    if (!matIdx.has(mk)) {
      matIdx.set(mk, materials.length);
      materials.push({ name: mk, doubleSided: true, alphaMode: mm.alpha < 1 ? 'BLEND' : 'OPAQUE', pbrMetallicRoughness: { baseColorFactor: [...lin(mm.colour), mm.alpha], metallicFactor: 0, roughnessFactor: 1 } });
    }
    gMeshes.push({ name: mm.name, primitives: [{ attributes: { POSITION: pa }, indices: ia, material: matIdx.get(mk) }] });
    nodes.push({ name: mm.name, mesh: gMeshes.length - 1 });
  }
  const json = {
    asset: { version: '2.0', generator: 'OpenTrowel', extras },
    scene: 0, scenes: [{ name, nodes: nodes.map((_, i) => i) }], nodes, meshes: gMeshes, materials, accessors, bufferViews: views, buffers: [{ byteLength: off }],
  };
  let js = new TextEncoder().encode(JSON.stringify(json));
  const jsPad = (4 - (js.length % 4)) % 4;
  const jsonChunk = new Uint8Array(js.length + jsPad).fill(0x20); jsonChunk.set(js);
  const binPad = (4 - (off % 4)) % 4, binLen = off + binPad;
  const total = 12 + 8 + jsonChunk.length + 8 + binLen;
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jsonChunk.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(jsonChunk, 20);
  let p = 20 + jsonChunk.length;
  dv.setUint32(p, binLen, true); dv.setUint32(p + 4, 0x004e4942, true); p += 8;
  for (const b of parts) { out.set(b, p); p += b.length; }
  js = null;
  return new Blob([out], { type: 'model/gltf-binary' });
}

// ---- The panel ----------------------------------------------------------------------------------

/**
 * A water level on a 2D section, as SVG: a dashed blue line across the plot, and a pale blue fill where the
 * ground lies below it (what would be under water). level: m OD. x0, x1: the plot's left and right (px).
 * Y(z): m OD to px. ground: runs of [x px, z m OD] along the ground surface (a gap starts a new run).
 */
export function waterSVG(level, { x0, x1, Y, ground = [] }) {
  if (level == null || !Number.isFinite(level)) return '';
  const yl = Y(level);
  let flood = '';
  for (const seg of ground) {
    let run = [];
    const close = () => {
      if (run.length > 1) flood += `<path d="M${run.map(([x, z]) => `${f1(x)} ${f1(Y(z))}`).join('L')}L${f1(run[run.length - 1][0])} ${f1(yl)}L${f1(run[0][0])} ${f1(yl)}Z" fill="#2f7fd0" fill-opacity=".28"/>`;
      run = [];
    };
    seg.forEach(([x, z], i) => {
      if (i) {
        const [px, pz] = seg[i - 1];
        if ((pz < level) !== (z < level)) { run.push([px + ((level - pz) / (z - pz)) * (x - px), level]); if (z >= level) close(); }
      }
      if (z < level) run.push([x, z]);
    });
    close();
  }
  return `<g class="water-level">${flood}<path d="M${f1(x0)} ${f1(yl)}H${f1(x1)}" stroke="#1d70b8" stroke-width="1.5" stroke-dasharray="7 4"/>
    <text x="${f1(x1 - 4)}" y="${f1(yl - 5)}" text-anchor="end" font-size="10" font-weight="700" fill="#1d5fa0" paint-order="stroke" stroke="rgba(255,255,255,.85)" stroke-width="3">▽ Water level ${(+level).toFixed(2)} m OD</text><title>Water level ${(+level).toFixed(2)} m OD</title></g>`;
}

/**
 * The surface map in $box, with a picker of surfaces, contour interval, drawing a section, and the
 * downloads. boreholes(): the usable boreholes [{id, label, e, n, gl, units, end}]; transects: lines.
 * joinBy(): 'unit' or 'lith'. water(): a water level (m OD) for the drawn section, or null.
 * Returns {draw, section} (section redraws just the drawn section, e.g. when the water level moves).
 */
export function surfacePanel($box, { boreholes, transects = [], joinBy = () => 'unit', colour, open, download, name = 'site', buffer = () => 25, water = () => null }) {
  $box.innerHTML = `
    <div class="row wrap dm-controls sf-controls">
      <label>Surface <select data-sf="surface"></select></label>
      <label>Contours every <select data-sf="interval"><option value="0">Auto</option>${[0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5].map((v) => `<option value="${v}">${v} m</option>`).join('')}</select></label>
      <button type="button" class="btn" data-sf-draw aria-pressed="false">✎ Draw a section</button>
      <button type="button" class="btn" data-sf-clear hidden>Clear section</button>
    </div>
    <div class="row wrap dm-controls">
      <button type="button" class="btn" data-sf-svg>⬇ Map (SVG)</button>
      <button type="button" class="btn" data-sf-tif>⬇ GeoTIFF</button>
      <button type="button" class="btn" data-sf-geojson>⬇ Contours (GeoJSON)</button>
      <button type="button" class="btn" data-sf-section-svg hidden>⬇ Section (SVG)</button>
    </div>
    <p class="muted small sf-draw-help" hidden>Tap the map to add points along your line (A to B); tap <strong>Finish</strong> when done.</p>
    <div class="sf-map"></div>
    <div class="sf-section"></div>`;
  const $sel = $box.querySelector('[data-sf="surface"]'), $map = $box.querySelector('.sf-map'), $sec = $box.querySelector('.sf-section');
  const $draw = $box.querySelector('[data-sf-draw]'), $help = $box.querySelector('.sf-draw-help');
  const st = { id: null, interval: 0, drawing: false, line: [], sectionSVG: '' };
  let bhs = [], list = [], fr = null, model = null, mapOut = null;
  const safe = String(name).replace(/[^\w-]+/g, '_');
  const slug = (s) => s.replace(/\(.*?\)/g, '').trim().replace(/[^\w-]+/g, '_').replace(/_+$/, '');

  const fillPicker = () => {
    $sel.innerHTML = list.map((s) => `<option value="${esc(s.id)}"${s.id === st.id ? ' selected' : ''}>${esc(s.label)}</option>`).join('');
    if (!list.some((s) => s.id === st.id)) {
      // start with the top of the first unit that isn't topsoil, else the ground
      const first = list.find((s) => s.id.startsWith('top:') && !/topsoil|made ground/i.test(s.label)) || list[0];
      st.id = first?.id; if (first) $sel.value = first.id;
    }
  };
  const render = () => {
    if (!fr || !model) return;
    mapOut = surfaceMap(model, fr, { boreholes: bhs, transects, section: st.line, width: Math.max(320, Math.round($box.clientWidth || 900)), title: name });
    $map.innerHTML = mapOut.svg;
    for (const k of ['tif', 'geojson']) $box.querySelector(`[data-sf-${k}]`).disabled = !model.tin;
  };
  const renderSection = () => {
    st.sectionSVG = st.line.length > 1 ? drawnSectionSVG(st.line, bhs, { joinBy: joinBy(), colour, buffer: buffer(), width: Math.max(320, Math.round($box.clientWidth || 900)), title: name, water: water() }) : '';
    $sec.innerHTML = st.sectionSVG;
    $box.querySelector('[data-sf-section-svg]').hidden = !st.sectionSVG;
    $box.querySelector('[data-sf-clear]').hidden = !st.line.length;
  };
  const draw = () => {
    bhs = boreholes();
    if (bhs.length < 3) { $map.innerHTML = '<p class="muted" style="padding:.75rem">At least 3 boreholes with a position, a ground level and logged units are needed to model a surface.</p>'; $sec.innerHTML = ''; return; }
    list = surfacesOf(bhs, joinBy());
    fillPicker();
    fr = gridFrame(bhs);
    model = modelSurface(list.find((s) => s.id === st.id) || list[0], fr, { interval: st.interval });
    render(); renderSection();
  };
  $box.addEventListener('change', (e) => {
    const k = e.target.dataset.sf;
    if (k === 'surface') st.id = e.target.value;
    else if (k === 'interval') st.interval = Number(e.target.value) || 0;
    else return;
    e.stopPropagation();
    model = modelSurface(list.find((s) => s.id === st.id) || list[0], fr, { interval: st.interval });
    render();
  });
  const finish = () => { st.drawing = false; $draw.textContent = '✎ Draw a section'; $draw.setAttribute('aria-pressed', 'false'); $help.hidden = true; $map.classList.remove('sf-drawing'); renderSection(); };
  $draw.onclick = () => {
    if (st.drawing) { finish(); return; }
    st.drawing = true; st.line = []; $draw.textContent = '✓ Finish'; $draw.setAttribute('aria-pressed', 'true'); $help.hidden = false; $map.classList.add('sf-drawing');
    render(); renderSection();
  };
  $box.querySelector('[data-sf-clear]').onclick = () => { st.line = []; if (st.drawing) finish(); render(); renderSection(); };
  $map.addEventListener('click', (e) => {
    const svg = $map.querySelector('svg');
    if (!svg || !mapOut) return;
    if (!st.drawing) { const g = e.target.closest('.bh-col'); if (g) open(g.dataset.id); return; }
    const r = svg.getBoundingClientRect(), sx = (e.clientX - r.left) * (mapOut.width / r.width), sy = (e.clientY - r.top) * (mapOut.height / r.height);
    st.line.push(mapOut.toGrid(sx, sy));
    render();
    if (st.line.length > 1) renderSection();
  });
  $sec.addEventListener('click', (e) => { const g = e.target.closest('.bh-col'); if (g) open(g.dataset.id); });
  $box.querySelector('[data-sf-svg]').onclick = () => mapOut && download(`${safe}_${slug(model.surface.label)}_map.svg`, new Blob([mapOut.svg], { type: 'image/svg+xml' }));
  $box.querySelector('[data-sf-tif]').onclick = () => model?.tin && download(`${safe}_${slug(model.surface.label)}.tif`, geoTiff(model, fr));
  $box.querySelector('[data-sf-geojson]').onclick = () => model?.tin && download(`${safe}_${slug(model.surface.label)}_contours.geojson`, new Blob([contoursGeoJSON(model, name)], { type: 'application/geo+json' }));
  $box.querySelector('[data-sf-section-svg]').onclick = () => st.sectionSVG && download(`${safe}_drawn_section.svg`, new Blob([st.sectionSVG], { type: 'image/svg+xml' }));
  let w0 = 0;
  new ResizeObserver(() => { const w = Math.round($box.clientWidth); if (w && Math.abs(w - w0) > 20 && model) { w0 = w; render(); renderSection(); } }).observe($box);
  return { draw, section: () => bhs.length && renderSection() };
}
