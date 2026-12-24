// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Hachures: the gis.hachures line layer, drawn from its hachure_type dropdown. The QGIS style does the
// same with geometry generators: tools/make-hachures.py holds the same table of types and the same
// geometry, so change both together.
//
//   Single: the line IS one hachure, drawn from the top of the slope down it (it can bend).
//   Row:    the line is the top of the slope; hachures are added along it, pointing downslope to the
//           right of the direction it was drawn in. The triangles' top edges follow the line.
// flip turns either round. length_m sets how long a row's hachures are (metres on the ground).

export const HACHURE_LAYER = 'hachures';
// gis.slope_hachures: worked out by the database from the top and base of slope lines (supabase/slope-hachures.sql),
// one shape per slope with a line for each hachure: along the outline for its top edge, then the triangle's
// tip, then (if it has a tail) the tail's end. Read only.
export const SLOPE_LAYER = 'slope_hachures';
export const isHachures = (layer) => layer === HACHURE_LAYER || layer === SLOPE_LAYER;

// head: length of the triangle, wide: its half width (both as a share of the hachure's length);
// len: a row's hachure length in metres; gap: spacing as a share of len; alt: every other one is shorter
export const HACHURES = {
  'Single hachure': { head: 0.3, wide: 0.1 },
  'Single hachure (steep)': { head: 1, wide: 0.12 },
  'Single hachure (uncertain)': { head: 0.3, wide: 0.1, open: true },
  'Row: steep slope': { row: true, head: 1, wide: 0.16, len: 0.25, gap: 0.45 },
  'Row: moderate slope': { row: true, head: 0.3, wide: 0.1, len: 0.4, gap: 0.45 },
  'Row: gentle slope': { row: true, head: 0.22, wide: 0.07, len: 0.7, gap: 0.4, alt: 0.6 },
  'Row: uncertain slope': { row: true, head: 0.3, wide: 0.1, len: 0.4, gap: 0.6, open: true },
  // the slope_hachures layer's types
  'Steep slope': { made: true, tail: 0 },
  'Moderate slope': { made: true, tail: 1 },
  'Gentle slope': { made: true, tail: 1 },
  'Slope (no heights)': { made: true, tail: 1, open: true },
};
const MAX_ROW = 1000; // hachures on one line, so a very long line can't freeze a phone

const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const lengthOf = (line) => line.slice(1).reduce((s, p, i) => s + dist(line[i], p), 0);
/** The point d metres along a line, the direction there (radians clockwise from north) and the segment it is on. */
function along(line, d) {
  let i = 0, left = d;
  while (i < line.length - 2 && left > dist(line[i], line[i + 1])) { left -= dist(line[i], line[i + 1]); i++; }
  const [a, b] = [line[i], line[i + 1]], l = dist(a, b) || 1;
  return { p: [a[0] + ((b[0] - a[0]) * left) / l, a[1] + ((b[1] - a[1]) * left) / l], dir: Math.atan2(b[0] - a[0], b[1] - a[1]), i };
}
/** The piece of a line from a to b metres along it, with the corners between. */
function piece(line, a, b) {
  const s = along(line, a), e = along(line, b);
  return [s.p, ...line.slice(s.i + 1, e.i + 1), e.p].filter((p, i, all) => !i || dist(all[i - 1], p) > 1e-9);
}
const go = ([x, y], d, a) => [x + d * Math.sin(a), y + d * Math.cos(a)];
const triangle = (p, a, wide, head) => [go(p, wide, a - Math.PI / 2), go(p, wide, a + Math.PI / 2), go(p, head, a), go(p, wide, a - Math.PI / 2)];

/**
 * What to draw for one line (BNG metres):
 * { edge: the line itself for a row (else null), heads: [closed rings], tails: [lines], open: outline and dashes }
 * or null when no (known) type is picked: draw a plain line.
 */
export function hachureParts(line, props = {}) {
  const t = Object.hasOwn(HACHURES, props.hachure_type || '') ? HACHURES[props.hachure_type] : null;
  let pts = (line || []).map(([x, y]) => [x, y]).filter((p, i, all) => !i || dist(all[i - 1], p) > 0);
  const total = pts.length > 1 ? lengthOf(pts) : 0;
  if (!t || !total) return null;
  const heads = [], tails = [];
  if (t.made) {
    if (pts.length < 3 + t.tail) return null;
    const head = t.tail ? pts.slice(0, -1) : pts;
    return { edge: null, heads: [[...head, head[0]]], tails: t.tail ? [pts.slice(-2)] : [], open: !!t.open };
  }
  if (!t.row) {
    if (props.flip === true) pts = pts.reverse();
    const neck = along(pts, total * t.head);
    // the head runs straight from the start to where the tail begins, so it follows a bend
    heads.push(triangle(pts[0], Math.atan2(neck.p[0] - pts[0][0], neck.p[1] - pts[0][1]), total * t.wide, dist(pts[0], neck.p)));
    if (t.head < 1) tails.push([neck.p, ...pts.slice(neck.i + 1)]);
    return { edge: null, heads, tails, open: !!t.open };
  }
  const len = Number(props.length_m) > 0 ? Number(props.length_m) : t.len;
  const n = Math.min(MAX_ROW, Math.max(1, Math.floor(total / (len * t.gap) + 0.5)));
  const turn = (props.flip === true ? -1 : 1) * Math.PI / 2;
  for (let k = 0; k < n; k++) {
    const d = (total * (k + 0.5)) / n, { p, dir } = along(pts, d), a = dir + turn;
    const top = piece(pts, Math.max(0, d - len * t.wide), Math.min(total, d + len * t.wide));
    heads.push([...top, go(p, len * t.head, a), top[0]]);
    if (t.head < 1) tails.push([go(p, len * t.head, a), go(p, len * (t.alt && k % 2 ? t.alt : 1), a)]);
  }
  return { edge: line, heads, tails, open: !!t.open };
}

/** A line with its hachures as SVG, for the Site plan. toScreen(x, y) → [sx, sy]; k = pixels per metre. */
export function drawHachures(f, toScreen, k, colour) {
  const path = (r) => 'M' + r.map(([x, y]) => toScreen(x, y).map((v) => v.toFixed(1)).join(',')).join('L');
  const w = k > 25 ? 1.2 : k > 8 ? 0.8 : 0.5; // thin when zoomed out, so they don't close up into a blob
  let out = '';
  for (const line of f.lines) {
    const h = hachureParts(line, f.props);
    const st = (fill, dash = '') => `fill="${fill}" stroke="${colour}" stroke-width="${w}" stroke-linejoin="round"${dash}`;
    if (!h) { out += `<path d="${path(line)}" ${st('none')}/>`; continue; }
    const dash = h.open ? ' stroke-dasharray="4 3"' : '';
    if (h.edge) out += `<path d="${path(h.edge)}" ${st('none', dash)}/>`;
    if (h.tails.length) out += `<path d="${h.tails.map(path).join('')}" ${st('none', dash)}/>`;
    out += `<path d="${h.heads.map((r) => path(r) + 'Z').join('')}" ${st(h.open ? 'none' : colour)}/>`;
  }
  return out;
}
