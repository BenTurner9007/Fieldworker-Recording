// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Slots in 3D (web map): every context in an excavated slot as a solid block, at its recorded thickness and in
// its place in the stack. The base and top heights come from the database (supabase/slot-heights.sql), the
// outline from the excavated_slots layer.
//
// Sides are vertical unless the slot has both a Top of Slope and a Base of Slope line (break_of_slope). Then the
// cut's side runs straight down from one to the other, and each fill stops where it meets it. Nothing else is
// guessed: what is assumed (vertical sides, no levels, a depth worked out) is said under the picture.
// three.js draws it (js/stage3d.js); the shapes are worked out here without it, so they can be tested.

import { delaunay, packGLB, GLB_NOTE } from './surfaces.js';
import { stage3d, STAGE_HTML, clear } from './stage3d.js';
import { munsellHex } from './munsell.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const m2 = (v) => Number(v).toFixed(2);
const bare = (v) => String(v ?? '').trim().replace(/^[[(]\s*|\s*[\])]$/g, '').replace(/^[A-Za-z]+\s*/, '').toLowerCase(); // as gis.fw_bare
const byNo = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
const EPS = 0.002;

// ---- Lines and distances (metres, [e, n]) ---------------------------------------------------------

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const onSeg = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return [a[0] + t * dx, a[1] + t * dy];
};
/** The nearest place to p on any of the lines: {q, d}. */
const nearest = (p, lines) => {
  let best = { q: null, d: Infinity };
  for (const l of lines) for (let i = 1; i < l.length; i++) { const q = onSeg(p, l[i - 1], l[i]), d = dist(p, q); if (d < best.d) best = { q, d }; }
  return best;
};
const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const crosses = (a, b, lines) => lines.some((l) => { // properly: touching at an end doesn't count
  for (let i = 1; i < l.length; i++) { const c = l[i - 1], d = l[i]; if (side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) < 0) return true; }
  return false;
});
const inRing = (p, r) => {
  let on = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) on = !on;
  return on;
};
const inPoly = (p, rings) => inRing(p, rings[0]) && !rings.slice(1).some((r) => inRing(p, r));
const turnOf = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[0][0]) * (r[i][1] - r[0][1]) - (r[i][0] - r[0][0]) * (r[j][1] - r[0][1]); return a / 2; };
const areaOf = (r) => Math.abs(turnOf(r));
/** A line's points no further apart than step. */
const densify = (l, step) => l.flatMap((a, i) => {
  const b = l[i + 1]; if (!b) return [a];
  const k = Math.max(1, Math.ceil(dist(a, b) / step));
  return Array.from({ length: k }, (_, j) => [a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
});
const polysOf = (g) => (g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [])
  .map((rings) => rings.map((r) => r.map(([e, n]) => [e, n]).filter((p, i, all) => !i || dist(p, all[i - 1]) > 1e-6)).map((r) => (r.length > 1 && dist(r[0], r[r.length - 1]) < 1e-6 ? r.slice(0, -1) : r)).filter((r) => r.length > 2))
  .filter((rings) => rings.length && areaOf(rings[0]) > 1e-4)
  .map((rings) => rings.map((r, i) => ((turnOf(r) > 0) === !i ? r : [...r].reverse()))); // outline anticlockwise, holes clockwise: walls face out
const linesOf = (g) => (g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : [])
  .map((l) => l.map(([e, n]) => [e, n]).filter((p, i, all) => !i || dist(p, all[i - 1]) > 1e-6)).filter((l) => l.length > 1);

/** A slope line that ends in the slot or at its edge, carried on the way it was going (a bend goes on bending half a step).
 *  others: the slot's other lines of its kind; an end that meets one of them stays as it is. */
function carryOn(line, rings, far, others) {
  const out = [...line], edge = rings.map((r) => [...r, r[0]]);
  if (dist(line[0], line[line.length - 1]) < 0.02) return out; // it closes
  for (const end of [0, 1]) {
    const l = end ? [...line].reverse() : line, p = l[0];
    if ((!inPoly(p, rings) && nearest(p, edge).d > 0.3) || nearest(p, others).d < 0.1) continue;
    const ang = (a, b) => Math.atan2(a[1] - b[1], a[0] - b[0]);
    let a = ang(l[0], l[1]);
    if (l[2]) { const was = ang(l[1], l[2]), turn = Math.atan2(Math.sin(a - was), Math.cos(a - was)); if (Math.abs(turn) < Math.PI / 4) a += turn / 2; }
    const q = [p[0] + Math.cos(a) * far, p[1] + Math.sin(a) * far];
    if (end) out.push(q); else out.unshift(q);
  }
  return out;
}

/**
 * The slope lines of a slot: {tops, bases}, or null without both. slopes: the break_of_slope features.
 * A base has to run through the slot; its top is the one with the same slope_no, else any along the slot (within 30 cm).
 */
export function slopeLines(rings, slopes) {
  const edge = rings.map((r) => [...r, r[0]]), size = Math.max(...rings[0].map((p) => dist(p, rings[0][0])));
  const type = (f) => String(f.props?.slope_type || '').toLowerCase();
  const touches = (l, d) => densify(l, 0.1).some((p) => inPoly(p, rings) || nearest(p, edge).d < d) || edge.some((r) => densify(r, 0.1).some((p) => nearest(p, [l]).d < d));
  const near = slopes.filter((f) => linesOf(f.geom).some((l) => touches(l, 0.3)));
  const inside = (f) => linesOf(f.geom).some((l) => densify(l, 0.05).some((p) => inPoly(p, rings) && nearest(p, edge).d > 0.02));
  const bases = near.filter((f) => type(f).startsWith('base') && inside(f));
  const nos = new Set(bases.map((f) => f.props?.slope_no).filter(Boolean));
  let tops = near.filter((f) => type(f).startsWith('top'));
  if (nos.size && tops.some((f) => nos.has(f.props?.slope_no))) tops = tops.filter((f) => !f.props?.slope_no || nos.has(f.props.slope_no));
  if (!bases.length || !tops.length) return null;
  const go = (fs) => fs.flatMap((f) => linesOf(f.geom)).map((l, i, all) => carryOn(l, rings, size * 3, all.filter((x) => x !== l)));
  return { tops: go(tops), bases: go(bases) };
}

/** How far up the cut's side the ground is at p: 0 on the floor, 1 at or beyond the top of the slope. */
export function sideAt(p, { tops, bases }) {
  const t = nearest(p, tops), b = nearest(p, bases);
  if (b.d < 1e-6) return 0;
  if (t.d < 1e-6) return 1;
  if (crosses(p, t.q, bases)) return 0;
  if (crosses(p, b.q, tops)) return 1;
  return b.d / (t.d + b.d);
}

/** A slot's outline as triangles: {pts [[e, n]], tris [[i, j, k]], rims [[i…] round each ring], s [0–1 for each point, see sideAt]}. */
export function slotMesh(rings, lines = null) {
  const es = rings[0].map((p) => p[0]), ns = rings[0].map((p) => p[1]);
  const e0 = Math.min(...es), n0 = Math.min(...ns), W = Math.max(...es) - e0, H = Math.max(...ns) - n0, size = Math.max(W, H);
  const want = areaOf(rings[0]) - rings.slice(1).reduce((a, r) => a + areaOf(r), 0);
  let step = size / (lines ? 30 : 10), out = null;
  for (let go = 0; go < 4; go++, step /= 2) {
    const pts = [], rims = [], key = new Set();
    const add = (p) => { const k = `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)}`; if (key.has(k)) return -1; key.add(k); pts.push([p[0] - e0, p[1] - n0]); return pts.length - 1; };
    for (const r of rings) rims.push(densify([...r, r[0]], step).slice(0, -1).map(add).filter((i) => i >= 0));
    if (lines) {
      const edge = rings.map((r) => [...r, r[0]]), clearOf = (p, d) => inPoly(p, rings) && nearest(p, edge).d > d;
      for (const l of [...lines.tops, ...lines.bases]) for (const p of densify(l, step)) if (clearOf(p, step * 0.2)) add(p);
      const all = [...lines.tops, ...lines.bases];
      for (let i = 1; i * step < W; i++) for (let j = 1; j * step < H; j++) {
        const p = [e0 + (i + 0.05 * Math.sin(i * 7 + j * 3)) * step, n0 + (j + (i % 2) / 2 + 0.05 * Math.cos(i * 5 + j)) * step]; // offset rows: well-shaped triangles
        if (clearOf(p, step * 0.5) && nearest(p, all).d > step * 0.5) add(p);
      }
    }
    const loc = rings.map((r) => r.map(([e, n]) => [e - e0, n - n0]));
    const tris = delaunay(pts).filter(([a, b, c]) => Math.abs(side(pts[a], pts[b], pts[c])) > 1e-9 && inPoly([(pts[a][0] + pts[b][0] + pts[c][0]) / 3, (pts[a][1] + pts[b][1] + pts[c][1]) / 3], loc))
      .map(([a, b, c]) => (side(pts[a], pts[b], pts[c]) > 0 ? [a, b, c] : [a, c, b]));
    const got = tris.reduce((a, [i, j, k]) => a + Math.abs(side(pts[i], pts[j], pts[k])) / 2, 0);
    const world = pts.map(([x, y]) => [x + e0, y + n0]);
    out = { pts: world, tris, rims, s: world.map((p) => (lines ? sideAt(p, lines) : 0)) };
    if (Math.abs(got - want) <= want * 0.01) break; // the triangles follow the outline
  }
  return out;
}

/**
 * One context as a solid: triangles [[e, n, z] × 3, …] and its outline [[a, b], …]. zb, zt: its base and top.
 * cut: {base, top} of the sloping cut it lies in, or null: it is cut off where the cut's side rises through it.
 * hollow: a cut, drawn as an empty shape (its floor and sides).
 */
export function solid(mesh, zb, zt, cut = null, hollow = false) {
  const { pts, tris, rims, s } = mesh;
  // a corner is [e, n, height of the cut's side there]; the side is flat across a triangle, so cutting the
  // triangles where it passes the base and the top of the context gives clean edges
  const at = (i) => [pts[i][0], pts[i][1], cut ? cut.base + s[i] * (cut.top - cut.base) : -Infinity];
  const levels = cut ? [...new Set(hollow ? [zb] : [zb, zt])] : [];
  const mid = (a, b, z) => { const t = (z - a[2]) / (b[2] - a[2]); return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), z]; };
  const split = (poly, z) => { // a convex shape (or a line of two corners) into the parts below and above z
    if (!poly.some((a) => a[2] < z) || !poly.some((a) => a[2] > z)) return [poly];
    const parts = [[], []], n = poly.length;
    poly.forEach((a, i) => {
      const b = poly[(i + 1) % n];
      if (a[2] <= z) parts[0].push(a);
      if (a[2] >= z) parts[1].push(a);
      if ((n > 2 || i === 0) && (a[2] - z) * (b[2] - z) < 0) { const m = mid(a, b, z); parts[0].push(m); parts[1].push(m); }
    });
    return parts;
  };
  const cutUp = (poly) => levels.reduce((ps, z) => ps.flatMap((q) => split(q, z)), [poly]);
  const hi = (v) => (hollow ? zt : Math.max(zt, v[2])), lo = (v) => Math.max(zb, v[2]), V = (v, z) => [v[0], v[1], z], thick = (v) => hi(v) - lo(v) > EPS;
  const faces = [], edges = [];
  for (const t of tris) for (const q of cutUp(t.map(at))) {
    if (!hollow && !q.some(thick)) continue;
    for (let i = 2; i < q.length; i++) {
      const [a, b, c] = [q[0], q[i - 1], q[i]];
      faces.push([V(a, lo(a)), V(c, lo(c)), V(b, lo(b))]);
      if (!hollow) faces.push([V(a, hi(a)), V(b, hi(b)), V(c, hi(c))]);
    }
  }
  for (const r of rims) for (let i = 0; i < r.length; i++) for (const [a, b] of cutUp([at(r[i]), at(r[(i + 1) % r.length])]).map((q) => q.slice(0, 2))) {
    if (!thick(a) && !thick(b)) continue;
    faces.push([V(a, lo(a)), V(b, lo(b)), V(b, hi(b))], [V(a, lo(a)), V(b, hi(b)), V(a, hi(a))]);
    edges.push([V(a, lo(a)), V(b, lo(b))], [V(a, hi(a)), V(b, hi(b))]);
  }
  return { faces, edges };
}

// ---- The slots of a project ------------------------------------------------------------------------

/**
 * The slots that can be drawn: [{key, ivn, name, polys, contexts, assumed, sloped, notes}], in number order.
 * layers: the project's map layers; records: its records; heights: rows of fw_slot_heights().
 * A context: {no, rec, type, cut, base, top, thick, from, check}; base is null if it can't be drawn.
 * assumed: the slot has no level, so its top is put at that of the nearest slot that has (or at 0: relative).
 */
export function slotsOf({ layers = {}, records = [], heights = [] }) {
  const ctx = new Map(records.filter((r) => r.type === 'context' && !r.deleted).map((r) => [bare(r.number), r]));
  const rows = new Map();
  for (const h of heights) { if (!rows.has(h.ivn)) rows.set(h.ivn, []); rows.get(h.ivn).push(h); }
  const slots = [];
  (layers.excavated_slots || []).forEach((f, i) => {
    const ivn = bare(f.props?.intervention_no), own = bare(f.props?.context_no), mine = rows.get(ivn || `~${own}`), polys = polysOf(f.geom);
    if (!mine || !polys.length) return;
    const c = polys[0][0].reduce((a, p) => [a[0] + p[0] / polys[0][0].length, a[1] + p[1] / polys[0][0].length], [0, 0]);
    slots.push({ key: String(f.props?.fid ?? `i${i}`), ivn, name: ivn ? `Intervention ${f.props.intervention_no}` : `Context ${f.props.context_no}`, short: ivn ? `Int ${f.props.intervention_no}` : String(f.props.context_no), polys, c, rows: mine });
  });
  const same = new Map();
  for (const s of slots) same.set(s.name, (same.get(s.name) || 0) + 1);
  const nth = new Map();
  for (const s of slots) if (same.get(s.name) > 1) { nth.set(s.name, (nth.get(s.name) || 0) + 1); s.title = `${s.name}, shape ${nth.get(s.name)}`; } else s.title = s.name;
  const topOf = (s) => { const v = s.rows.map((r) => (r.z_top == null || r.rel_top == null ? null : r.z_top - r.rel_top)).filter((x) => x != null); return v.length ? Math.max(...v) : null; };
  const levelled = slots.map((s) => ({ s, top: topOf(s) })).filter((x) => x.top != null);
  for (const s of slots) {
    const nearestSlot = topOf(s) == null && levelled.length ? levelled.reduce((a, b) => (dist(b.s.c, s.c) < dist(a.s.c, s.c) ? b : a)) : null;
    s.assumed = topOf(s) == null;
    s.assumedFrom = nearestSlot?.s.title || '';
    const lift = nearestSlot?.top ?? 0;
    s.contexts = s.rows.map((h) => {
      const rec = ctx.get(h.ctx), z = h.z_base != null && h.z_top != null;
      const base = z ? Number(h.z_base) : h.rel_base != null ? Number(h.rel_base) + lift : null, top = z ? Number(h.z_top) : h.rel_top != null ? Number(h.rel_top) + lift : null;
      return { no: String(rec?.number ?? h.ctx), rec, type: rec?.contextType || '', cut: rec?.contextType === 'Cut', base: base == null || top == null || top - base < EPS ? null : base, top, thick: h.z_thickness, from: h.z_from, check: h.z_check || '' };
    }).sort((a, b) => byNo(a.no, b.no));
    const cuts = s.contexts.filter((c) => c.cut);
    const lines = cuts.length === 1 && cuts[0].base != null ? s.polys.map((p) => slopeLines(p, layers.break_of_slope || [])) : s.polys.map(() => null);
    s.sloped = lines.some(Boolean);
    s.sloping = s.sloped ? { base: cuts[0].base, top: cuts[0].top } : null;
    s.lines = lines;
    s.manyCuts = cuts.length > 1;
    s.drawn = s.contexts.filter((c) => c.base != null);
    delete s.rows;
  }
  return slots.sort((a, b) => byNo(a.title, b.title));
}

/** What to say about a slot: [{text, no (a context to open), warn}]. */
export function notesOf(s, relative) {
  const out = [], seen = new Set();
  if (s.assumed) out.push({ text: relative || !s.assumedFrom ? 'No levels: heights are metres from the top of the slot.' : `No levels: its top is put level with ${s.assumedFrom}, the nearest slot that has them.` });
  out.push({ text: s.sloped ? 'Sloping sides, straight from the top of slope line to the base of slope line.' : s.manyCuts ? 'Vertical sides: slope lines are only used where the slot has one cut.' : 'Vertical sides: no top and base of slope lines cross this slot.' });
  for (const c of s.contexts) if (c.check && !seen.has(c.check)) { // one note for each thing, with every context it is said of
    seen.add(c.check);
    const who = s.contexts.filter((x) => x.check === c.check);
    out.push({ text: `${c.check}${c.base == null ? ' (not drawn)' : ''}.`, nos: who, warn: true });
  }
  return out;
}

const TYPE_COLOUR = { Cut: '#a65f3a', Fill: '#c79a5b', Deposit: '#b98a8a', Layer: '#8fa46a', Masonry: '#7d8794', Skeleton: '#f3ead2' };
const NO_COLOUR = '#c4c9c6';
const shade = (hex, k) => '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, '0')).join('');

// ---- The viewer -------------------------------------------------------------------------------------

const VES = [1, 2, 3, 5, 10];
/**
 * The viewer in $box. slots: from slotsOf(). show: the key of the slot to start with ('' for all).
 * openContext(record), download(name, blob), name: the site code. Returns {draw, dispose}.
 */
export function slots3d($box, { slots, show = '', openContext = () => {}, download = () => {}, name = 'site' }) {
  const all = slots.filter((s) => s.drawn.length);
  const relative = !all.some((s) => !s.assumed);
  const hasMunsell = all.some((s) => s.contexts.some((c) => munsellHex(c.rec?.munsell)));
  const state = { slot: all.some((s) => s.key === show) ? show : all.length === 1 ? all[0].key : '', by: hasMunsell ? 'munsell' : 'type', ve: 1, fade: 0, hidden: new Set(), pick: null };
  const opt = (v, t, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(t)}</option>`;
  $box.innerHTML = `
    <div class="row wrap dm-controls v3-controls">
      <label>Show <select data-s3="slot">${all.length > 1 ? opt('', `All ${all.length} slots`, !state.slot) : ''}${all.map((s) => opt(s.key, s.title, s.key === state.slot)).join('')}</select></label>
      <label>Colour by <select data-s3="by">${opt('munsell', 'Munsell colour', state.by === 'munsell')}${opt('type', 'Context type', state.by === 'type')}${opt('check', 'Things to check')}</select></label>
      <label>Height <select data-s3="ve">${VES.map((v) => opt(v, v === 1 ? 'True scale' : `×${v}`)).join('')}</select></label>
      <label class="s3-fade">See-through<input type="range" data-s3="fade" min="0" max="0.9" step="0.05" value="0"></label>
      <button type="button" class="btn" data-s3-reset>Reset view</button>
      <button type="button" class="btn" data-s3-plan>Plan view</button>
    </div>
    <div class="v3-toggles">${[['deposits', 'Fills and layers'], ['cuts', 'Cuts'], ['labels', 'Labels'], ['floor', 'Grid']].map(([id, t]) => `<label class="v3-toggle"><input type="checkbox" data-layer="${id}" checked>${t}</label>`).join('')}</div>
    ${STAGE_HTML}
    <div class="s3-key"></div>
    <div class="s3-info" aria-live="polite"></div>
    <div class="s3-notes"></div>
    <p class="row wrap"><button type="button" class="btn" data-s3-png>⬇ Image (PNG)</button> <button type="button" class="btn" data-s3-glb>⬇ 3D model (GLB)</button></p>`;
  const q = (s) => $box.querySelector(s);
  let T = null, model = null;
  const stage = stage3d($box, { onTap: (ray) => {
    if (!model) return;
    const hit = ray.intersectObjects(model.solids.filter((m) => m.parent.visible), false)[0];
    state.pick = hit ? hit.object.userData : null;
    apply(); info();
  } });

  const showing = () => (state.slot ? all.filter((s) => s.key === state.slot) : all);
  const colourOf = (c, i) => {
    if (state.by === 'check') return c.check ? '#d9822b' : '#8fb8a0';
    if (state.by === 'munsell' && !c.cut && c.type !== 'Skeleton') return munsellHex(c.rec?.munsell) || NO_COLOUR;
    return shade(TYPE_COLOUR[c.type] || NO_COLOUR, c.type === 'Fill' || c.type === 'Deposit' || c.type === 'Layer' ? [1, 0.82, 1.16][i % 3] : 1); // neighbours told apart
  };

  /** Everything drawn: [{slot, ctx, colour, faces, edges}], worked out once for each slot. */
  const cache = new Map();
  function parts(s) {
    if (!cache.has(s.key)) {
      const mesh = s.polys.map((p, i) => slotMesh(p, s.lines[i]));
      cache.set(s.key, s.drawn.map((c) => {
        const bits = mesh.map((m, i) => solid(m, c.base, c.top, s.lines[i] ? s.sloping : null, c.cut));
        return { slot: s, ctx: c, faces: bits.flatMap((b) => b.faces), edges: bits.flatMap((b) => b.edges) };
      }));
    }
    let i = 0;
    return cache.get(s.key).map((p) => ({ ...p, colour: colourOf(p.ctx, p.ctx.cut ? 0 : i++) }));
  }
  function frame(list) {
    const es = list.flatMap((s) => s.polys.flatMap((p) => p[0].map((x) => x[0]))), ns = list.flatMap((s) => s.polys.flatMap((p) => p[0].map((x) => x[1])));
    const zs = list.flatMap((s) => s.drawn.flatMap((c) => [c.base, c.top]));
    const x = { e0: Math.min(...es), e1: Math.max(...es), n0: Math.min(...ns), n1: Math.max(...ns), z0: Math.min(...zs), z1: Math.max(...zs) };
    return { ...x, ce: (x.e0 + x.e1) / 2, cn: (x.n0 + x.n1) / 2, cz: (x.z0 + x.z1) / 2, span: Math.max(x.e1 - x.e0, x.n1 - x.n0, x.z1 - x.z0) };
  }

  function build() {
    const { world, label } = stage;
    if (model) for (const g of [model.root, model.labels]) { world.remove(g); clear(g); }
    const list = showing(), x = frame(list), one = list.length === 1;
    const P = ([e, n, z]) => [e - x.ce, z - x.cz, -(n - x.cn)];
    const root = new T.Group(), labels = new T.Group(), g = { deposits: new T.Group(), cuts: new T.Group(), floor: new T.Group() };
    root.add(...Object.values(g));
    const solids = [], labelled = [];
    const lineSet = (segs, colour, opacity = 1) => {
      const b = new T.BufferGeometry(); b.setAttribute('position', new T.Float32BufferAttribute(segs.flatMap(([a, c]) => [...P(a), ...P(c)]), 3));
      return new T.LineSegments(b, new T.LineBasicMaterial({ color: colour, transparent: opacity < 1, opacity }));
    };
    for (const s of list) {
      parts(s).forEach((p, i) => {
        const b = new T.BufferGeometry(); b.setAttribute('position', new T.Float32BufferAttribute(p.faces.flat().flatMap(P), 3)); b.computeVertexNormals();
        // blocks in one slot share its outline: a skeleton is drawn in front of its fill, a later number in front of an earlier, a cut behind them all
        const back = p.ctx.cut ? 40 : p.ctx.type === 'Skeleton' ? 1 : Math.max(2, 30 - i * 2);
        const mesh = new T.Mesh(b, new T.MeshLambertMaterial({ color: p.colour, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1 + back / 20, polygonOffsetUnits: back * 4 }));
        mesh.userData = { slot: s, ctx: p.ctx };
        const into = p.ctx.cut ? g.cuts : g.deposits;
        into.add(mesh, lineSet(p.edges, p.ctx.cut ? 0x7c3d1c : 0x222222, p.ctx.cut ? 1 : 0.55)); solids.push(mesh);
      });
      const ring = s.polys[0][0], top = Math.max(...s.drawn.map((c) => c.top));
      if (!one) labelled.push({ s: label(`${s.short}${s.assumed && !relative ? '*' : ''}`), at: [s.c[0], s.c[1], top], lift: 0.7 });
      else {
        const rightOf = (c) => parts(s).find((p) => p.ctx === c).faces.flat().reduce((a, p) => (p[0] - p[1] > a[0] - a[1] + 1e-6 ? p : a)), left = ring.reduce((a, p) => (p[0] + p[1] < a[0] + a[1] ? p : a));
        const mids = s.drawn.filter((c) => !c.cut).map((c) => ({ c, z: (c.base + c.top) / 2 })).sort((a, b) => a.z - b.z);
        for (const { c, z } of mids) labelled.push({ s: label(c.no), at: [...rightOf(c).slice(0, 2), z], lift: 0, right: true });
        const lo = Math.min(...s.drawn.map((c) => c.base));
        for (const z of [lo, top]) labelled.push({ s: label(`${m2(z - zeroOf(s))}${s.assumed ? ' m' : ' m OD'}`, '#1d4ed8'), at: [left[0], left[1], z], lift: 0, left: true });
      }
    }
    // the grid under it: squares of a round size
    const pad = Math.max(0.3, x.span * 0.15), raw = (x.span + 2 * pad) / 8, p10 = 10 ** Math.floor(Math.log10(raw)), gs = [1, 2, 5, 10].map((k) => k * p10).find((v) => v >= raw);
    const z = x.z0 - Math.max(0.02, (x.z1 - x.z0) * 0.04), E0 = Math.floor((x.e0 - pad) / gs) * gs, E1 = Math.ceil((x.e1 + pad) / gs) * gs, N0 = Math.floor((x.n0 - pad) / gs) * gs, N1 = Math.ceil((x.n1 + pad) / gs) * gs, grid = [];
    for (let i = 0; E0 + i * gs <= E1 + gs / 9; i++) grid.push([[E0 + i * gs, N0, z], [E0 + i * gs, N1, z]]);
    for (let i = 0; N0 + i * gs <= N1 + gs / 9; i++) grid.push([[E0, N0 + i * gs, z], [E1, N0 + i * gs, z]]);
    g.floor.add(lineSet(grid, 0xb9bfb4));
    for (const L of labelled) labels.add(L.s);
    world.add(root); world.add(labels);
    model = { root, labels, g, solids, labelled, x, P, gs };
    q('.s3-key').innerHTML = keyHTML(list);
    notes(list); apply(); info();
  }

  function keyHTML(list) {
    const items = state.by === 'check' ? [['#d9822b', 'Something to check'], ['#8fb8a0', 'All agrees']]
      : [...(state.by === 'munsell' && list.some((s) => s.drawn.some((c) => !c.cut && c.type !== 'Skeleton' && !munsellHex(c.rec?.munsell))) ? [[NO_COLOUR, 'No Munsell colour recorded']] : []),
        ...[...new Set(list.flatMap((s) => s.drawn.map((c) => c.type)))].filter((t) => TYPE_COLOUR[t] && (state.by === 'type' || t === 'Cut' || t === 'Skeleton')).map((t) => [TYPE_COLOUR[t], t])];
    return `<p class="muted small">${items.map(([c, t]) => `<span class="v3-toggle"><i style="background:${c}"></i>${esc(t)}</span>`).join(' ')} <span>Grid squares ${model.gs} m.</span> <span>Tap a block for its details.</span></p>`;
  }

  function apply() {
    if (!model) return;
    const ve = state.ve, h = model.x.span / (state.slot ? 16 : 30);
    model.root.scale.y = ve;
    for (const [id, g] of Object.entries(model.g)) g.visible = !state.hidden.has(id);
    model.labels.visible = !state.hidden.has('labels');
    for (const m of model.solids) {
      const see = m.userData.ctx.type === 'Skeleton' ? 0 : state.fade, on = state.pick?.ctx === m.userData.ctx && state.pick?.slot === m.userData.slot;
      m.material.transparent = see > 0; m.material.opacity = 1 - see; m.material.depthWrite = see === 0; m.material.needsUpdate = true;
      m.material.emissive.set(on ? '#5a4a00' : '#000000');
    }
    for (const L of model.labelled) {
      const [px, py, pz] = model.P(L.at), w = h * L.s.userData.aspect * 0.55;
      L.s.center.set(L.right ? -0.12 : L.left ? 1.08 : 0.5, 0.5);
      L.s.position.set(px, py * ve + h * L.lift, pz); L.s.scale.set(w, h * 0.55, 1);
    }
    stage.render();
  }

  function view(yaw = -30, pitch = 24) {
    if (!model) return;
    const { x } = model;
    stage.look(0, Math.max(0.3, Math.hypot((x.e1 - x.e0) / 2, (x.n1 - x.n0) / 2, ((x.z1 - x.z0) / 2) * state.ve)) * (state.slot ? 1.25 : 1), yaw, pitch);
  }

  /** What a slot's heights are counted from: 0 m OD, or without levels the top of its cut (else of its highest context). */
  const zeroOf = (s) => { if (!s.assumed) return 0; const cuts = s.drawn.filter((c) => c.cut); return Math.max(...(cuts.length ? cuts : s.drawn).map((c) => c.top)); };
  const unit = (s) => (s.assumed ? 'm from the top of the slot' : 'm OD');
  function info() {
    const p = state.pick && showing().includes(state.pick.slot) ? state.pick : null;
    if (!p) { q('.s3-info').innerHTML = ''; return; }
    const { slot: s, ctx: c } = p, drop = zeroOf(s);
    q('.s3-info').innerHTML = `<h3>${esc(c.type || 'Context')} ${esc(c.no)} <span class="muted small">${esc(s.title)}</span></h3>
      <dl class="facts"><dt>Thickness</dt><dd>${m2(c.thick)} m</dd><dt>Base to top</dt><dd>${m2(c.base - drop)} to ${m2(c.top - drop)} ${unit(s)}</dd>
        ${c.rec?.munsell ? `<dt>Munsell</dt><dd>${esc(c.rec.munsell)}</dd>` : ''}${c.rec?.interpretation ? `<dt>Interpretation</dt><dd>${esc(c.rec.interpretation)}</dd>` : ''}
        ${s.assumed ? '' : `<dt>Heights from</dt><dd>${esc(c.from)}</dd>`}${c.check ? `<dt>To check</dt><dd>${esc(c.check)}</dd>` : ''}</dl>
      <p class="row wrap">${c.rec ? '<button type="button" class="btn small" data-s3-open>Open the context</button>' : ''} ${state.slot ? '' : '<button type="button" class="btn small" data-s3-only>Show only this slot</button>'}</p>`;
    if (q('[data-s3-open]')) q('[data-s3-open]').onclick = () => openContext(c.rec);
    if (q('[data-s3-only]')) q('[data-s3-only]').onclick = () => { q('[data-s3="slot"]').value = state.slot = s.key; build(); view(); };
  }

  function notes(list) {
    const link = (c) => (c.rec ? `<button type="button" class="link" data-no="${esc(c.rec.id)}">${esc(c.no)}</button>` : esc(c.no));
    const line = (n) => `<li>${n.nos ? `${n.nos.map(link).join(', ')}: ` : ''}${esc(n.text)}</li>`;
    const $n = q('.s3-notes');
    if (list.length === 1) {
      const all1 = notesOf(list[0], relative), warn = all1.filter((n) => n.warn);
      $n.innerHTML = `${warn.length ? `<h3>To check</h3><ul>${warn.map(line).join('')}</ul>` : ''}<h3>How it is drawn</h3><ul>${all1.filter((n) => !n.warn).map(line).join('')}</ul>`;
    } else {
      const bad = list.map((s) => [s, notesOf(s, relative).filter((n) => n.warn)]).filter(([, w]) => w.length);
      const sloped = list.filter((s) => s.sloped).length, assumed = list.filter((s) => s.assumed).length;
      $n.innerHTML = `${bad.length ? `<details><summary>To check: ${bad.length} slot${bad.length === 1 ? '' : 's'}</summary>${bad.map(([s, w]) => `<h4>${esc(s.title)}</h4><ul>${w.map(line).join('')}</ul>`).join('')}</details>` : ''}
        <p class="muted small">${sloped ? `${sloped} drawn with sloping sides from the slope lines, the rest with vertical sides.` : 'Vertical sides: no slot has both a top and a base of slope line.'}
        ${relative ? 'There are no levels, so heights are metres from the top of each slot.' : assumed ? `* ${assumed} ha${assumed === 1 ? 's' : 've'} no levels: put level with the nearest slot that has.` : ''}</p>`;
    }
    $n.querySelectorAll('[data-no]').forEach((b) => (b.onclick = () => { const c = list.flatMap((s) => s.contexts).find((k) => k.rec?.id === b.dataset.no); if (c) openContext(c.rec); }));
  }

  function glb() {
    const list = showing(), x = frame(list), P = ([e, n, z]) => [e - x.ce, (z - x.cz) * state.ve, -(n - x.cn)];
    const meshes = list.flatMap((s) => parts(s).filter((p) => !state.hidden.has(p.ctx.cut ? 'cuts' : 'deposits')).map((p) => {
      const pos = p.faces.flat().flatMap(P);
      return { name: `${s.title}: ${p.ctx.type || 'Context'} ${p.ctx.no}`, colour: p.colour, alpha: 1, pos, idx: Array.from({ length: pos.length / 3 }, (_, i) => i) };
    }));
    return packGLB(meshes, { name: `${name} slots`, extras: { site: name, crs: 'EPSG:27700', origin_easting: x.ce, origin_northing: x.cn, [relative ? 'origin_m_from_top_of_slot' : 'origin_m_od']: x.cz, vertical_exaggeration: state.ve, note: GLB_NOTE } });
  }

  $box.addEventListener('change', (e) => {
    const k = e.target.dataset.s3, id = e.target.dataset.layer;
    if (!k && !id) return;
    e.stopPropagation();
    if (id) { if (e.target.checked) state.hidden.delete(id); else state.hidden.add(id); apply(); return; }
    if (k === 'slot') { state.slot = e.target.value; state.pick = null; build(); view(); }
    if (k === 'by') { state.by = e.target.value; build(); }
    if (k === 've') { state.ve = Number(e.target.value) || 1; apply(); view(); }
  });
  q('[data-s3="fade"]').addEventListener('input', (e) => { state.fade = Number(e.target.value); apply(); });
  q('[data-s3-reset]').onclick = () => view();
  q('[data-s3-plan]').onclick = () => view(0, 89.5);
  const file = () => `${name}_${state.slot ? showing()[0].title : 'slots'}_3d`.replace(/[^\w-]+/g, '_');
  q('[data-s3-png]').onclick = () => stage.png((b) => download(`${file()}.png`, b));
  q('[data-s3-glb]').onclick = () => download(`${file()}.glb`, glb());

  return {
    async draw() {
      if (!all.length) { stage.message('No slot can be drawn yet. A slot needs a shape on the map with its intervention number, and its contexts need depths.'); return; }
      if (!(await stage.ready())) return;
      T = stage.T;
      build(); view();
    },
    dispose: stage.dispose,
  };
}
