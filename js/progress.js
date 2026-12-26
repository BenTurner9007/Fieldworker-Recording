// Project progress for the project manager: excavation targets, the day-by-day record count,
// person-days against the budget, the recording backlog, finds and samples after site, and how
// ready the archive is. Worked out in the browser from the records and site plan layers the web
// map has loaded; the Progress dialog in webgis.js draws it (it is kept off the phone app).
import { TYPES, checkList, recName, staffTotals, niceDate } from './schema.js';
import { surveyCheck } from './shape-fields.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const plural = (n, w, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;
const pct = (x) => (x == null ? '—' : `${x >= 10 || x === 0 ? Math.round(x) : x.toFixed(1)}%`);
const live = (records) => records.filter((r) => !r.deleted);
const bareNo = (v) => String(v ?? '').trim().replace(/^[^0-9]*/, '').replace(/\.0+$/, '').toLowerCase();
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// ---- Excavation targets ---------------------------------------------------------------------

export const CLASSES = { linear: 'Linear', discrete: 'Discrete', none: 'Not counted' };
// What a feature is, from its monument type: excluded first (natural, modern), then linear, then discrete
const NONE_RE = /\b(tree[\s-]?throw|natural|root|burrow|bioturbation|modern|land[\s-]?drain|field[\s-]?drain|plough|service|geolog)/i;
const LINEAR_RE = /\b(ditch|gull(y|ies)|drain|boundary|enclosure|ring[\s-]?ditch|palisade|beam[\s-]?slot|foundation trench|wall trench|furrow|track(way)?|road|hollow[\s-]?way|linear|channel|leat|hedge|fence[\s-]?line|curvilinear|penannular|slot)\b/i;
const DISCRETE_RE = /\b(pit|post[\s-]?hole|stake[\s-]?hole|grave|burial|inhumation|cremation|hearth|oven|kiln|well|scoop|corn[\s-]?dryer|cist|quarry|sunken|grubenhaus|cess|latrine|depression|posthole|pithouse|tank|cistern|sump)s?\b/i;
export function classOf(type) {
  const t = String(type || '');
  if (!t.trim()) return null;
  if (NONE_RE.test(t)) return 'none';
  if (LINEAR_RE.test(t)) return 'linear';
  if (DISCRETE_RE.test(t)) return 'discrete';
  return null;
}

/** The polygons of a GeoJSON geometry: [[ring, ring…], …] with rings of [x, y]. */
function polygons(geom) {
  if (!geom) return [];
  const ring = (r) => r.map((p) => [p[0], p[1]]);
  switch (geom.type) {
    case 'Polygon': return [geom.coordinates.map(ring)];
    case 'MultiPolygon': return geom.coordinates.map((p) => p.map(ring));
    case 'GeometryCollection': return (geom.geometries || []).flatMap(polygons);
    default: return [];
  }
}
const ringArea = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); };
const ringLen = (r) => r.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - r[i][0], p[1] - r[i][1]), 0);
const polyArea = (p) => Math.max(0, ringArea(p[0]) - p.slice(1).reduce((s, h) => s + ringArea(h), 0));
function bboxOf(polys) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of polys) for (const [x, y] of p[0]) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
}
function inRing(x, y, r) {
  let on = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) on = !on;
  }
  return on;
}
const inPoly = (x, y, p) => inRing(x, y, p[0]) && !p.slice(1).some((h) => inRing(x, y, h));
const inAny = (x, y, list) => list.some((q) => x >= q.b[0] && x <= q.b[2] && y >= q.b[1] && y <= q.b[3] && inPoly(x, y, q.p));

// Exact areas where the slots are convex (rectangles, half-sections, quadrants: nearly always):
// clip the feature by each slot (Sutherland–Hodgman), less where two slots overlap.
const open = (r) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r);
const signed = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return a / 2; };
function convexCCW(ring) {
  let r = open(ring);
  if (r.length < 3) return null;
  if (signed(r) < 0) r = [...r].reverse();
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], c = r[(i + 2) % r.length];
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) < -1e-9) return null;
  }
  return r;
}
function clip(subject, convex) {
  let out = open(subject);
  for (let i = 0; i < convex.length && out.length; i++) {
    const a = convex[i], b = convex[(i + 1) % convex.length];
    const side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const cut = (p, q) => { const sp = side(p), sq = side(q), t = sp / (sp - sq); return [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]; };
    const inp = out;
    out = [];
    for (let k = 0; k < inp.length; k++) {
      const p = inp[k], q = inp[(k + 1) % inp.length], ip = side(p) >= 0, iq = side(q) >= 0;
      if (ip) { out.push(p); if (!iq) out.push(cut(p, q)); } else if (iq) out.push(cut(p, q));
    }
  }
  return out;
}
const clipArea = (poly, convexes) => {
  const by = (ring) => { let r = ring; for (const c of convexes) { r = clip(r, c); if (r.length < 3) return 0; } return ringArea(r); };
  return Math.max(0, by(poly[0]) - poly.slice(1).reduce((s, h) => s + by(h), 0));
};
/** The area of a feature (one polygon) inside the slots, exactly, or null if a slot isn't convex. */
function exactDug(poly, slots) {
  const cs = slots.map((s) => (s.p.length === 1 ? convexCCW(s.p[0]) : null));
  if (cs.some((c) => !c)) return null;
  let a = 0;
  const parts = cs.map((c) => clipArea(poly, [c]));
  for (let i = 0; i < cs.length; i++) a += parts[i];
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
    if (!parts[i] || !parts[j]) continue;
    a -= clipArea(poly, [cs[i], cs[j]]);
    for (let k = j + 1; k < cs.length; k++) a += clipArea(poly, [cs[i], cs[j], cs[k]]); // three slots overlapping: rare
  }
  return Math.max(0, a);
}

/**
 * How much of each feature on the site plan has been dug: the area of the feature covered by
 * excavated slots (any slot that crosses it), as a share of the feature's area. Worked out by
 * sampling a fine grid over the feature (about 4,000 points, so to within about 1%), which copes
 * with slots that overlap each other or cross several features. For a linear feature of even
 * width, the share of its area is the share of its length.
 * classes: {feature no.: 'linear' | 'discrete' | 'none'} chosen by hand, which win over the rest.
 */
export function excavationTargets(cache, records, project, { classes = {} } = {}) {
  const plan = cache?.layers?.site_plan || [], slotsRaw = cache?.layers?.excavated_slots || [];
  if (!plan.length) return null;
  const targets = { linear: Number(project.targetLinear) || 10, discrete: Number(project.targetDiscrete) || 50 };
  // Only profile slots count: a slot counts towards the feature its intervention was dug on (any
  // feature it crosses if the intervention names none), and relationship slots don't count at all
  const ivnRec = new Map(live(records).filter((r) => r.type === 'intervention').map((r) => [bareNo(r.number), r]));
  const slots = slotsRaw.flatMap((f) => {
    const r = ivnRec.get(bareNo(f.props?.intervention_no));
    // "Profile and relationship slot" has a profile in it, so it counts
    const relOnly = (t) => /relationship/i.test(t || '') && !/profile/i.test(t);
    const rel = relOnly(r?.interventionType) || relOnly(f.props?.slot_type || f.props?.purpose);
    return polygons(f.geom).map((p) => ({ p, b: bboxOf([p]), no: f.props?.intervention_no, feature: r?.feature ? bareNo(r.feature) : null, rel }));
  });
  const relSlots = new Set(slots.filter((s) => s.rel).map((s) => String(s.no)));
  // monument types from the records: the intervention or context that names the feature
  const typeFromRecords = new Map();
  for (const r of live(records)) {
    if (!['intervention', 'context'].includes(r.type) || !r.feature) continue;
    // an intervention can have several feature types ("Ditch; Pit"): the first is the main one
    const t = String(r.monumentType || '').split(';')[0].trim() || (r.type === 'context' ? r.interpretation : '');
    const k = bareNo(r.feature);
    if (t && (!typeFromRecords.has(k) || r.type === 'intervention')) typeFromRecords.set(k, t);
  }
  const byNo = new Map();
  for (const f of plan) {
    const k = bareNo(f.props?.feature_no);
    const ps = polygons(f.geom);
    if (!k || !ps.length) continue;
    if (!byNo.has(k)) byNo.set(k, { no: String(f.props.feature_no).trim(), polys: [], planType: '', ivns: new Set() });
    const e = byNo.get(k);
    e.polys.push(...ps);
    if (!e.planType && f.props?.plan_type) e.planType = String(f.props.plan_type);
  }
  const features = [];
  for (const [k, e] of byNo) {
    const area = e.polys.reduce((s, p) => s + polyArea(p), 0);
    if (area <= 0) continue;
    const b = bboxOf(e.polys);
    const near = slots.filter((s) => !s.rel && (!s.feature || s.feature === k) && s.b[2] >= b[0] && s.b[0] <= b[2] && s.b[3] >= b[1] && s.b[1] <= b[3]);
    let dug = 0, approx = false;
    const ivns = new Set();
    // Exact when the feature's parts don't overlap each other and the slots are convex
    const boxes = e.polys.map((p) => bboxOf([p]));
    const apart = boxes.every((p, i) => boxes.every((q, j) => j <= i || p[2] < q[0] || q[2] < p[0] || p[3] < q[1] || q[3] < p[1]));
    const exact = near.length && apart ? e.polys.map((p, i) => {
      const bb = boxes[i];
      const here = near.filter((s) => s.b[2] >= bb[0] && s.b[0] <= bb[2] && s.b[3] >= bb[1] && s.b[1] <= bb[3]);
      const d = exactDug(p, here);
      if (d != null) for (const s of here) if (s.no != null && s.no !== '' && clipArea(p, [convexCCW(s.p[0])]) > 1e-6) ivns.add(String(s.no));
      return d;
    }) : null;
    if (exact && exact.every((d) => d != null)) dug = Math.min(1, exact.reduce((s, d) => s + d, 0) / area);
    else if (near.length) {
      approx = true;
      ivns.clear();
      // grid fine enough for ~20,000 points on the feature (but no more than 400,000 tests in the box)
      const boxA = (b[2] - b[0]) * (b[3] - b[1]);
      let step = Math.sqrt(area / 20000);
      step = Math.max(step, Math.sqrt(boxA / 400000), 0.003);
      let inside = 0, hit = 0;
      const polys = e.polys.map((p) => ({ p, b: bboxOf([p]) }));
      for (let x = b[0] + step / 2; x < b[2]; x += step) {
        for (let y = b[1] + step / 2; y < b[3]; y += step) {
          if (!inAny(x, y, polys)) continue;
          inside++;
          const s = near.find((q) => x >= q.b[0] && x <= q.b[2] && y >= q.b[1] && y <= q.b[3] && inPoly(x, y, q.p));
          if (s) { hit++; if (s.no != null && s.no !== '') ivns.add(String(s.no)); }
        }
      }
      dug = inside ? hit / inside : 0;
    }
    // what kind of feature: chosen by hand, else its type on the site plan or in the records, else its shape
    const recType = typeFromRecords.get(k) || '';
    const type = e.planType || recType;
    let cls = classes[e.no] || classes[k] || null, why = cls ? 'chosen' : '';
    if (!cls) { cls = classOf(e.planType) || classOf(recType); if (cls) why = 'type'; }
    if (!cls) {
      const P = e.polys.reduce((s, p) => s + ringLen(p[0]), 0) / 2, disc = P * P - 4 * area;
      const L = disc > 0 ? (P + Math.sqrt(disc)) / 2 : Math.sqrt(area);
      cls = L / (area / L) >= 4 ? 'linear' : 'discrete';
      why = 'shape';
    }
    const target = targets[cls] ?? null;
    // measured by sampling (odd-shaped slots, overlapping parts): allow its small error
    features.push({ no: e.no, key: k, type, cls, why, area, dugArea: dug * area, pct: dug * 100, approx, target, met: target != null && dug * 100 >= target - (approx ? 0.75 : 0.05), ivns: [...ivns].sort((a, c) => a.localeCompare(c, undefined, { numeric: true })), centre: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] });
  }
  features.sort((a, b) => String(a.no).localeCompare(String(b.no), undefined, { numeric: true }));
  const sum = (cls) => {
    const fs = features.filter((f) => f.cls === cls);
    const area = fs.reduce((s, f) => s + f.area, 0), dugArea = fs.reduce((s, f) => s + f.dugArea, 0);
    return { cls, count: fs.length, met: fs.filter((f) => f.met).length, started: fs.filter((f) => f.pct > 0.5).length, area, dugArea, pct: area ? (dugArea / area) * 100 : null, target: targets[cls] };
  };
  return { features, linear: sum('linear'), discrete: sum('discrete'), none: features.filter((f) => f.cls === 'none').length, targets, slots: slotsRaw.length, relSlots: [...relSlots] };
}

const bar = (value, target, label) => {
  const v = Math.max(0, Math.min(100, value || 0));
  return `<div class="pg-bar" role="img" aria-label="${esc(label)}"><span class="pg-fill${target != null && value >= target - 0.05 ? ' met' : ''}" style="width:${v}%"></span>${target != null ? `<span class="pg-target" style="left:${Math.min(100, target)}%" title="Target ${target}%"></span>` : ''}</div>`;
};

/** The targets panel. canEdit: show the Linear / Discrete / Not counted choice on each feature. */
export function targetsHTML(t, { planHref = null, canEdit = false } = {}) {
  if (!t) return `<p class="muted">No site plan features yet. The targets are worked out from the <strong>site_plan</strong> layer (features, with a feature_no) and the <strong>excavated_slots</strong> layer, drawn in QGIS or QField.</p>`;
  const cat = (s) => !s.count ? '' : `<div class="pg-cat">
      <div class="pg-cat-head"><strong>${CLASSES[s.cls]} features</strong> <span class="muted">target ${s.target}% of each</span></div>
      ${bar((s.met / s.count) * 100, null, `${s.met} of ${s.count} at target`)}
      <p><strong>${s.met} of ${plural(s.count, 'feature')}</strong> at ${s.target}% or more; ${s.started} started. Overall ${pct(s.pct)} of their area dug (${s.dugArea.toFixed(1)} of ${s.area.toFixed(1)} m²).</p></div>`;
  const short = t.features.filter((f) => f.cls !== 'none' && !f.met);
  const row = (f) => `<tr class="${f.met ? 'met' : f.cls === 'none' ? 'none' : 'short'}">
      <th scope="row">${esc(f.no)}<small class="pg-sub">${esc(f.type || '(no type)')}${f.ivns.length ? ` · slot${f.ivns.length === 1 ? '' : 's'} ${esc(f.ivns.join(', '))}` : ''}</small></th>
      <td>${canEdit ? `<select data-cls="${esc(f.no)}" aria-label="Feature ${esc(f.no)}: counts as">${Object.entries(CLASSES).map(([k, l]) => `<option value="${k}"${k === f.cls ? ' selected' : ''}>${l}</option>`).join('')}</select>` : esc(CLASSES[f.cls])}${f.why === 'shape' ? '<small class="pg-sub" title="No type on the site plan or the records: guessed from its shape">by its shape</small>' : ''}</td>
      <td class="num">${pct(f.pct)}${f.cls === 'none' ? '' : `${bar(f.pct, f.target, `${pct(f.pct)} of target ${f.target}%`)}<small class="pg-sub">${f.met ? `✓ target ${f.target}%` : `${pct(Math.max(0, f.target - f.pct))} to go`}</small>`}</td></tr>`;
  return `${cat(t.linear)}${cat(t.discrete)}
    ${!t.linear.count && !t.discrete.count ? '<p class="muted">No linear or discrete features on the site plan yet.</p>' : ''}
    ${t.slots ? '' : '<p class="notice">No excavated slots on the site plan yet, so nothing counts as dug.</p>'}
    ${t.relSlots.length ? `<p class="muted small">Not counted: ${plural(t.relSlots.length, 'relationship slot')} (intervention${t.relSlots.length === 1 ? '' : 's'} ${esc(t.relSlots.join(', '))}).</p>` : ''}
    <details class="pg-more"${short.length && short.length <= 12 ? ' open' : ''}><summary>${short.length ? `${plural(short.length, 'feature')} short of target` : 'Every feature at target'} · all ${t.features.length} features</summary>
      <div class="table-wrap"><table class="check-table pg-table">
        <thead><tr><th scope="col">Feature</th><th scope="col">Counts as</th><th scope="col">Dug</th></tr></thead>
        <tbody>${[...short, ...t.features.filter((f) => !short.includes(f))].map(row).join('')}</tbody></table></div>
      <p class="muted small">Dug = the area of the feature inside its profile slots, over the feature's area; for a linear feature that is also the share of its length. Only profile slots count: a slot counts for the feature its intervention names (or any feature it crosses, if it names none), and an intervention of type <em>Relationship slot</em> doesn't count (a <em>Profile and relationship slot</em> does). A feature's kind comes from its plan type or monument type (ditches and gullies are linear; pits, postholes and graves discrete; tree throws, natural and modern features aren't counted), else from its shape.${canEdit ? ' Change it in the list if it is wrong.' : ''} Targets are set under Targets &amp; budget.${planHref ? ` <a href="${planHref}">Open the Site plan ›</a>` : ''}</p>
    </details>`;
}

// ---- Day by day ---------------------------------------------------------------------------

const ACTIVITY = [['Contexts', ['context']], ['Interventions', ['intervention']], ['Finds', ['find', 'bulk']], ['Samples', ['sample']], ['Photos', ['photo']], ['Drawings', ['drawing']], ['Boreholes', ['borehole']], ['Fieldwalking finds', ['fieldwalk']], ['Detector finds', ['detect']]];
// "3 contexts", "1 context", "1 fieldwalking find"
const count = (n, label) => `${n} ${n === 1 ? label.toLowerCase().replace(/s$/, '') : label.toLowerCase()}`;
const dayOf = (r) => (/^\d{4}-\d{2}-\d{2}/.test(r.date || '') ? r.date.slice(0, 10) : String(r.updated || '').slice(0, 10));

/** Records made each day (by their date), the last `days` days that had any, and the week on week. */
export function activity(records, { days = 14 } = {}) {
  const groups = ACTIVITY.map(([label, types]) => ({ label, types, n: 0 }));
  const by = new Map();
  for (const r of live(records)) {
    const g = groups.findIndex((x) => x.types.includes(r.type));
    if (g < 0) continue;
    groups[g].n++;
    const d = dayOf(r);
    if (!d) continue;
    if (!by.has(d)) by.set(d, groups.map(() => 0));
    by.get(d)[g]++;
  }
  const dates = [...by.keys()].sort().slice(-days);
  const t = new Date(today());
  const inWeek = (d, back) => { const x = (t - new Date(d)) / 864e5; return x >= back * 7 && x < (back + 1) * 7; };
  const week = (back) => [...by].filter(([d]) => inWeek(d, back)).reduce((s, [, v]) => s + v.reduce((a, b) => a + b, 0), 0);
  return { groups: groups.filter((g) => g.n), days: dates.map((d) => ({ date: d, counts: by.get(d) })), thisWeek: week(0), lastWeek: week(1), labels: groups.map((g) => g.label) };
}
const COLOURS = ['#1f56c4', '#b45309', '#0f766e', '#7c3aed', '#be185d', '#4d7c0f', '#111827', '#0e7490', '#9a3412'];
export function activityHTML(a, toFinish, unsurveyed) {
  const max = Math.max(1, ...a.days.map((d) => d.counts.reduce((s, x) => s + x, 0)));
  const used = a.labels.map((l, i) => i).filter((i) => a.days.some((d) => d.counts[i]));
  const W = Math.max(280, a.days.length * 34), H = 150;
  const bw = Math.min(26, (W - 20) / Math.max(1, a.days.length) - 6);
  const svg = a.days.length ? `<svg class="pg-chart" viewBox="0 0 ${W} ${H + 28}" role="img" aria-label="Records made each day">
      ${a.days.map((d, i) => {
        let y = H;
        const x = 10 + i * ((W - 20) / a.days.length);
        const total = d.counts.reduce((s, n) => s + n, 0);
        return `<g><title>${esc(niceDate(d.date))}: ${used.filter((g) => d.counts[g]).map((g) => count(d.counts[g], a.labels[g])).join(', ')}</title>${used.map((g) => {
          const h = (d.counts[g] / max) * (H - 16);
          y -= h;
          return h ? `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="${COLOURS[g]}"/>` : '';
        }).join('')}<text x="${(x + bw / 2).toFixed(1)}" y="${(y - 3).toFixed(1)}" text-anchor="middle" font-size="10">${total}</text>
          <text x="${(x + bw / 2).toFixed(1)}" y="${H + 14}" text-anchor="middle" font-size="9">${esc(d.date.slice(8, 10) + '/' + d.date.slice(5, 7))}</text></g>`;
      }).join('')}
      <line x1="6" x2="${W - 6}" y1="${H}" y2="${H}" stroke="#888"/></svg>
    <p class="pg-key">${used.map((g) => `<span><i style="background:${COLOURS[g]}"></i>${esc(a.labels[g])}</span>`).join('')}</p>` : '<p class="muted">Nothing recorded yet.</p>';
  return `<div class="pg-stats">
      <div><strong>${a.thisWeek}</strong><span>records in the last 7 days</span></div>
      <div><strong>${a.lastWeek}</strong><span>the 7 days before</span></div>
      <div><strong>${toFinish.total}</strong><span>${toFinish.total === 1 ? 'record' : 'records'} still to finish</span></div>
      ${unsurveyed != null ? `<div><strong>${unsurveyed}</strong><span>not on the survey yet</span></div>` : ''}
    </div>
    ${svg}
    <p class="muted small">Records by the date on them, for the last ${a.days.length || 14} days with any. ${a.groups.map((g) => count(g.n, g.label)).join(' · ')} in all.</p>`;
}

/** Records with To finish prompts, by register. */
export function toFinish(records, canSee = () => true) {
  const by = new Map();
  for (const r of live(records)) {
    if (!TYPES[r.type] || !canSee(r.type)) continue;
    if (checkList(r.type, r).length) by.set(r.type, (by.get(r.type) || 0) + 1);
  }
  return { by, total: [...by.values()].reduce((s, n) => s + n, 0) };
}

// ---- Person-days against the budget -------------------------------------------------------------

const addWorkingDays = (from, n) => {
  const d = new Date(from);
  while (n > 0) { d.setDate(d.getDate() + 1); if (d.getDay() % 6) n--; }
  return d.toISOString().slice(0, 10);
};
const workingDaysBetween = (a, b) => {
  let n = 0;
  const d = new Date(a), e = new Date(b);
  while (d < e) { d.setDate(d.getDate() + 1); if (d.getDay() % 6) n++; }
  return n;
};

// Working days from a to b, counting both ends (Mondays to Fridays).
const workingDaysIncl = (a, b) => {
  if (!a || !b || b < a) return 0;
  const d = new Date(a), e = new Date(b);
  let n = 0;
  while (d <= e) { if (d.getDay() % 6) n++; d.setDate(d.getDate() + 1); }
  return n;
};

/**
 * The staff log against the person-days allowance: a person on site for a day is one person-day.
 * With a start and finish date the allowance is spread evenly over the programme's working days,
 * so the used person-days can be checked against what the plan expects by today.
 */
export function budget(records, project) {
  const logs = live(records).filter((r) => r.type === 'staff' && /^\d{4}-\d{2}-\d{2}/.test(r.date || '')).sort((a, b) => a.date.localeCompare(b.date));
  const days = logs.map((r) => ({ id: r.id, date: r.date.slice(0, 10), ...staffTotals(r) }));
  let run = 0;
  for (const d of days) { run += d.people; d.cum = run; }
  const used = run, hours = days.reduce((s, d) => s + d.hours, 0);
  const quoted = Number(project.budgetDays) || null;
  for (const d of days) d.left = quoted != null ? quoted - d.cum : null;
  const recent = days.slice(-5), rate = recent.length ? recent.reduce((s, d) => s + d.people, 0) / recent.length : 0;
  const last = days.length ? days[days.length - 1].date : null;
  const left = quoted != null ? quoted - used : null;
  const siteDaysLeft = left != null && rate > 0 ? Math.max(0, Math.ceil(left / rate)) : null;
  const finish = siteDaysLeft != null && last ? (siteDaysLeft ? addWorkingDays(last, siteDaysLeft) : last) : null;
  const end = isoDay(project.endDate);
  const setStart = isoDay(project.startDate);
  const start = setStart || (days[0]?.date || null);
  const late = finish && end ? (finish > end ? workingDaysBetween(end, finish) : -workingDaysBetween(finish, end)) : null;
  const timeGone = start && end && end > start ? Math.min(100, Math.max(0, (workingDaysBetween(start, today()) / Math.max(1, workingDaysBetween(start, end))) * 100)) : null;
  // The plan: the allowance spread evenly over the programme's working days
  const progDays = start && end ? workingDaysIncl(start, end) : 0;
  const crew = quoted && progDays ? quoted / progDays : null;
  const planned = (date) => (crew ? Math.min(quoted, crew * workingDaysIncl(start, date < end ? date : end)) : null);
  const plannedToDate = crew ? planned(today()) : null;
  const ahead = plannedToDate != null ? used - plannedToDate : null; // + means more used than planned
  const outside = days.filter((d) => (setStart && d.date < setStart) || (end && d.date > end));
  return { days, used, hours, quoted, left, rate, siteDaysLeft, finish, start, setStart, end, late, timeGone,
    spent: quoted ? (used / quoted) * 100 : null, progDays, crew, plannedToDate, ahead, outside, planned };
}

/** Person-days used (from the staff log) against the plan, cumulative, as an SVG line chart. */
function burnChart(b) {
  if (!b.days.length && !b.crew) return '';
  const first = [b.start, b.days[0]?.date].filter(Boolean).sort()[0];
  const lastDay = [b.end, b.days[b.days.length - 1]?.date, b.finish].filter(Boolean).sort().pop();
  if (!first || !lastDay || lastDay <= first) return '';
  const span = Math.max(1, (new Date(lastDay) - new Date(first)) / 864e5);
  const top = Math.max(1, b.quoted || 0, b.used) * 1.08;
  const W = 640, H = 170, L = 40, R = 14, T = 10;
  const x = (iso) => L + ((new Date(iso) - new Date(first)) / 864e5 / span) * (W - L - R);
  const y = (v) => T + H - (v / top) * H;
  const f1 = (n) => n.toFixed(1);
  const ticks = [0, top / 1.08 / 2, top / 1.08].filter((v, i, a) => a.indexOf(v) === i);
  const BLUE = '#1f56c4', GREY = '#6b7280';
  const actual = b.days.length ? `<polyline fill="none" stroke="${BLUE}" stroke-width="2" stroke-linejoin="round" points="${
    [[b.start && b.start < b.days[0].date ? b.start : b.days[0].date, 0], ...b.days.map((d) => [d.date, d.cum])].map(([d, v]) => `${f1(x(d))},${f1(y(v))}`).join(' ')}"/>
    ${b.days.map((d) => `<g><title>${esc(niceDate(d.date))}: ${plural(d.people, 'person', 'people')} · ${Math.round(d.cum * 10) / 10} person-days used${b.planned(d.date) != null ? `, ${Math.round(b.planned(d.date) * 10) / 10} planned` : ''}</title>
      <circle cx="${f1(x(d.date))}" cy="${f1(y(d.cum))}" r="9" fill="transparent"/><circle cx="${f1(x(d.date))}" cy="${f1(y(d.cum))}" r="3.5" fill="${BLUE}" stroke="var(--card, #fff)" stroke-width="2"/></g>`).join('')}` : '';
  const plan = b.crew ? `<line x1="${f1(x(b.start))}" y1="${f1(y(0))}" x2="${f1(x(b.end))}" y2="${f1(y(b.quoted))}" stroke="${GREY}" stroke-width="2" stroke-dasharray="5 4"/>` : '';
  const quota = b.quoted ? `<line x1="${L}" x2="${W - R}" y1="${f1(y(b.quoted))}" y2="${f1(y(b.quoted))}" stroke="#b91c1c" stroke-width="1" stroke-dasharray="2 3"/>
    <text x="${W - R}" y="${f1(y(b.quoted) - 4)}" text-anchor="end" font-size="10">Allowance ${b.quoted}</text>` : '';
  const t = today();
  const now = t >= first && t <= lastDay ? `<line x1="${f1(x(t))}" x2="${f1(x(t))}" y1="${T}" y2="${T + H}" stroke="#bbb"/><text x="${f1(x(t) + 3)}" y="${T + 9}" font-size="9" fill="#666">Today</text>` : '';
  const dl = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  return `<svg class="pg-chart" viewBox="0 0 ${W} ${H + T + 24}" role="img" aria-label="Person-days used against the plan">
      ${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${f1(y(v))}" y2="${f1(y(v))}" stroke="#e5e1da"/><text x="${L - 5}" y="${f1(y(v) + 3)}" text-anchor="end" font-size="9">${Math.round(v)}</text>`).join('')}
      ${now}${quota}${plan}${actual}
      <text x="${L}" y="${T + H + 16}" font-size="9">${dl(first)}</text><text x="${W - R}" y="${T + H + 16}" text-anchor="end" font-size="9">${dl(lastDay)}</text>
    </svg>
    <p class="pg-key"><span><i style="background:${BLUE}"></i>Person-days used (staff log)</span>${b.crew ? `<span><i style="background:${GREY}"></i>Planned (allowance spread over the programme)</span>` : ''}</p>`;
}

export function budgetHTML(b, editHref, href = null) {
  const r1 = (x) => (Math.round(x * 10) / 10).toString();
  const setUp = !b.quoted || !b.setStart || !b.end
    ? `<p class="muted">Set the <strong>start date</strong>, <strong>planned finish date</strong> and <strong>person-days allowance</strong> under <a href="${editHref}">Targets &amp; budget</a> to track the staff log against the plan.</p>` : '';
  const prog = b.crew ? `<p>Programme: <strong>${esc(niceDate(b.start))}</strong> to <strong>${esc(niceDate(b.end))}</strong>, ${plural(b.progDays, 'working day')} — an allowance of ${b.quoted} person-days is about <strong>${r1(b.crew)} ${b.crew === 1 ? 'person' : 'people'} a day</strong>.</p>` : '';
  if (!b.days.length) return `${prog}<p class="muted">No staff log yet. Each day's staff log counts one person-day for each person on site.</p>${setUp}`;
  const ahead = b.ahead != null && today() >= b.start
    ? `<div class="${b.ahead > 0.05 ? 'bad' : 'ok'}"><strong>${r1(Math.abs(b.ahead))}</strong><span>person-days ${b.ahead > 0.05 ? 'over the plan to date' : b.ahead < -0.05 ? 'under the plan to date' : 'on plan'} (${r1(b.plannedToDate)} planned by today)</span></div>` : '';
  const rows = b.days.slice().reverse().map((d) => `<tr${b.outside.includes(d) ? ' class="none"' : ''}><td>${href ? `<a href="${href(d)}">${esc(niceDate(d.date))}</a>` : esc(niceDate(d.date))}</td>
      <td class="num">${d.people}</td><td class="num">${r1(d.hours)}</td><td class="num">${r1(d.cum)}</td>
      ${b.crew ? `<td class="num">${r1(b.planned(d.date))}</td>` : ''}${b.quoted ? `<td class="num">${r1(d.left)}</td>` : ''}</tr>`).join('');
  return `${prog}<div class="pg-stats">
      <div><strong>${r1(b.used)}${b.quoted ? ` / ${b.quoted}` : ''}</strong><span>person-days used${b.quoted ? ' of the allowance' : ''}</span></div>
      ${b.left != null ? `<div class="${b.left < 0 ? 'bad' : ''}"><strong>${r1(Math.abs(b.left))}</strong><span>person-days ${b.left < 0 ? 'over the allowance' : 'left'}</span></div>` : ''}
      ${ahead}
      <div><strong>${r1(b.rate)}</strong><span>people a day (last ${Math.min(5, b.days.length)} logs)</span></div>
      <div><strong>${r1(b.hours)}</strong><span>person-hours on ${plural(b.days.length, 'site day')}</span></div>
    </div>
    ${b.quoted ? `${bar(b.spent, null, `${pct(b.spent)} of the allowance used`)}
      <p>${pct(b.spent)} of the allowance used${b.timeGone != null ? `, ${pct(b.timeGone)} of the programme gone` : ''}.${b.timeGone != null && b.spent != null && b.spent > b.timeGone + 10 ? ' <strong class="bh-warn">Spending faster than the programme.</strong>' : ''}</p>` : ''}
    ${b.finish ? `<p>At ${r1(b.rate)} people a day, the allowance runs out after <strong>${plural(b.siteDaysLeft, 'more site day')}</strong>, on <strong>${esc(niceDate(b.finish))}</strong> (working days).${b.end ? ` Planned finish: ${esc(niceDate(b.end))}${b.late < 0 ? ` — <strong class="bh-warn">it runs out ${plural(-b.late, 'working day')} before then</strong>` : b.late > 0 ? ` (it lasts ${plural(b.late, 'working day')} beyond that)` : ''}.` : ''}</p>` : ''}
    ${b.crew && b.left != null && b.left > 0 && b.end >= today() ? `<p>To finish on ${esc(niceDate(b.end))} within the allowance: at most <strong>${r1(b.left / Math.max(1, workingDaysIncl(b.days[b.days.length - 1].date >= today() ? addWorkingDays(today(), 1) : today(), b.end)))} people a day</strong> from here.</p>` : ''}
    ${b.outside.length ? `<p class="bh-warn small">${plural(b.outside.length, 'staff log')} dated outside the programme (greyed below): still counted against the allowance.</p>` : ''}
    ${setUp}
    ${burnChart(b)}
    <details class="pg-more"><summary>Staff log day by day (${plural(b.days.length, 'day')})</summary>
      <div class="table-wrap"><table class="check-table pg-table"><thead><tr><th>Date</th><th class="num">People</th><th class="num">Hours</th><th class="num">Used to date</th>${b.crew ? '<th class="num">Planned to date</th>' : ''}${b.quoted ? '<th class="num">Left</th>' : ''}</tr></thead>
      <tbody>${rows}</tbody></table></div></details>
    <p class="muted small">From the staff log: one person on site for a day is one person-day, whatever their hours. The plan spreads the allowance evenly over the working days (Monday to Friday) from the start date to the planned finish.</p>`;
}

// ---- Forecast finish ---------------------------------------------------------------------------

const DONE_TRENCH = /^(recorded|backfilled)/i;
const isoDay = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10) : null);

/**
 * When the job will finish, two ways, against the planned finish:
 *   budget: when the person-days run out at the recent number of people a day (see budget());
 *   work:   how much is left at the recent rate of work, over the last 10 site days —
 *           trenches signed off (Recorded / Backfilled, by their status date) on evaluations,
 *           else features still short of target, at the recent number of interventions a day.
 * targets: excavationTargets(…) (or null); layers: the site plan layers.
 */
export function forecast(records, project, { targets = null, layers = {} } = {}) {
  const recs = live(records);
  const b = budget(records, project);
  const end = b.end, now = today();
  // Site days: days with a staff log, else days with records made on them
  let siteDays = [...new Set(recs.filter((r) => r.type === 'staff').map((r) => isoDay(r.date)).filter(Boolean))].sort();
  if (!siteDays.length) siteDays = [...new Set(recs.map(dayOf).filter(Boolean))].sort();
  const recent = siteDays.filter((d) => d <= now).slice(-10);
  const from = recent[0] || null;
  const work = [];
  const projectOut = (left, perDay, unit) => {
    if (!left) return { left: 0, date: now, days: 0 };
    if (!(perDay > 0)) return { left, date: null, days: null, perDay: 0, unit };
    const days = Math.ceil(left / perDay);
    return { left, perDay, days, date: addWorkingDays(now, days), unit };
  };
  // Trenches (evaluations): signed off over the recent site days
  const trenches = (layers.trench_location || []).filter((f) => f.props && f.props.status != null && String(f.props.status).trim());
  if (trenches.length) {
    const done = trenches.filter((f) => DONE_TRENCH.test(String(f.props.status)));
    const lately = from ? done.filter((f) => (isoDay(f.props.status_date) || '') >= from).length : 0;
    work.push({ what: 'trenches', total: trenches.length, done: done.length, ...projectOut(trenches.length - done.length, recent.length ? lately / recent.length : 0, 'trench') });
  }
  // Features short of target, one more intervention each at least
  if (targets && (targets.linear.count || targets.discrete.count)) {
    const short = targets.features.filter((f) => f.cls !== 'none' && !f.met).length;
    const counted = targets.linear.count + targets.discrete.count;
    const ivns = from ? recs.filter((r) => r.type === 'intervention' && (dayOf(r) || '') >= from && (dayOf(r) || '') <= now).length : 0;
    work.push({ what: 'features', total: counted, done: counted - short, ...projectOut(short, recent.length ? ivns / recent.length : 0, 'intervention') });
  }
  const dates = [b.finish, ...work.map((w) => w.date)].filter(Boolean).sort();
  const latest = dates[dates.length - 1] || null;
  const late = latest && end ? (latest > end ? workingDaysBetween(end, latest) : -workingDaysBetween(latest, end)) : null;
  return { end, now, budget: b, work, siteDays: recent.length, latest, late, daysLeft: end ? (end >= now ? workingDaysBetween(now, end) : -workingDaysBetween(end, now)) : null };
}

export function forecastHTML(f, editHref) {
  const r1 = (x) => (Math.round(x * 10) / 10).toString();
  const verdict = f.late == null ? '' : f.late > 0
    ? `<p class="pg-verdict bad"><strong>Forecast: ${plural(f.late, 'working day')} late.</strong> Finishing about ${esc(niceDate(f.latest))}, planned ${esc(niceDate(f.end))}.</p>`
    : `<p class="pg-verdict ok"><strong>Forecast: on time</strong>${f.late < 0 ? `, with ${plural(-f.late, 'working day')} to spare` : ''}. Finishing about ${esc(niceDate(f.latest))}, planned ${esc(niceDate(f.end))}.</p>`;
  const line = (w) => {
    const name = w.what === 'trenches' ? 'Trenches signed off (recorded or backfilled)' : 'Features at their excavation target';
    const unitWord = (n) => (w.unit === 'trench' ? (n === 1 ? 'trench' : 'trenches') : (n === 1 ? 'intervention' : 'interventions'));
    const rate = w.perDay > 0 ? `at ${r1(w.perDay)} ${unitWord(w.perDay)} a site day lately` : '';
    return `<li><strong>${name}: ${w.done} of ${w.total}.</strong> ${!w.left ? 'All done.'
      : w.date ? `${plural(w.left, w.what === 'trenches' ? 'trench' : 'feature', w.what === 'trenches' ? 'trenches' : 'features')} to go ${rate}: about <strong>${plural(w.days, 'site day')}</strong>, so <strong>${esc(niceDate(w.date))}</strong>.`
      : `${plural(w.left, w.what === 'trenches' ? 'trench' : 'feature', w.what === 'trenches' ? 'trenches' : 'features')} to go, but no progress in the last ${plural(f.siteDays, 'site day')} to forecast from.`}</li>`;
  };
  const b = f.budget;
  return `${verdict}
    ${!f.end ? `<p class="muted">Add the <strong>planned finish date</strong> to the <a href="${editHref}">Targets &amp; budget</a> to see whether the job is on time.</p>`
      : `<p>${f.daysLeft >= 0 ? `<strong>${plural(f.daysLeft, 'working day')}</strong> to the planned finish (${esc(niceDate(f.end))}).` : `The planned finish (${esc(niceDate(f.end))}) was ${plural(-f.daysLeft, 'working day')} ago.`}</p>`}
    <ul class="pg-forecast">
      ${f.work.map(line).join('')}
      ${b.finish ? `<li><strong>Budget:</strong> at ${r1(b.rate)} ${b.rate === 1 ? 'person' : 'people'} a day, the person-days run out on <strong>${esc(niceDate(b.finish))}</strong>.</li>`
        : b.quoted ? '' : `<li class="muted">Budget: add the person-days budgeted to forecast when they run out.</li>`}
    </ul>
    ${!f.work.length ? '<p class="muted">No trench statuses or excavation targets to forecast the work from yet: set each trench\'s <strong>status</strong> (and status date) in QGIS or QField, or draw the site plan and slots.</p>' : ''}
    <p class="muted small">A rough guide: the recent rate carried forward over working days (Mon–Fri). Each feature short of target is taken to need one more intervention.</p>`;
}

// ---- Coverage: how much of the site is trenched or dug --------------------------------------------

/** The site boundary's area, and the trenches' (or excavation areas') inside it, against the brief's target. */
export function coverage(layers, project) {
  const sum = (name) => (layers[name] || []).reduce((s, f) => s + polygons(f.geom).reduce((t, p) => t + polyArea(p), 0), 0);
  const site = sum('site_boundary');
  const target = Number(project.targetCoverage) || null;
  const tr = layers.trench_location || [], loe = layers.limit_of_excavation || [];
  const use = tr.length ? 'trench_location' : loe.length ? 'limit_of_excavation' : null;
  if (!use) return { site, target, use: null };
  const feats = layers[use];
  const areaOf = (fs) => fs.reduce((s, f) => s + polygons(f.geom).reduce((t, p) => t + polyArea(p), 0), 0);
  const opened = feats.filter((f) => !/^planned/i.test(String(f.props?.status ?? '')));
  const all = areaOf(feats), open = areaOf(opened);
  return { site, target, use, count: feats.length, opened: opened.length, all, open,
    pctAll: site ? (all / site) * 100 : null, pctOpen: site ? (open / site) * 100 : null,
    need: site && target ? Math.max(0, (target / 100) * site - all) : null };
}

export function coverageHTML(c, editHref) {
  const m2 = (a) => (a >= 10000 ? `${(a / 10000).toFixed(2)} ha` : `${Math.round(a).toLocaleString('en-GB')} m²`);
  if (!c.site) return '<p class="muted">No site boundary yet: draw it in the <strong>site_boundary</strong> layer (QGIS, QField or ✎ on the web map) to measure the coverage.</p>';
  if (!c.use) return `<p>Site: <strong>${m2(c.site)}</strong>. No trenches or excavation areas drawn yet.</p>`;
  const what = c.use === 'trench_location' ? 'trench' : 'excavation area', whats = c.use === 'trench_location' ? 'trenches' : 'excavation areas';
  const met = c.target != null && c.pctAll >= c.target - 0.005;
  return `<div class="pg-stats">
      <div><strong>${m2(c.site)}</strong><span>inside the site boundary</span></div>
      <div><strong>${pct(c.pctAll)}</strong><span>${plural(c.count, what, whats)}: ${m2(c.all)}</span></div>
      ${c.opened !== c.count ? `<div><strong>${pct(c.pctOpen)}</strong><span>opened so far (${c.opened} of ${c.count})</span></div>` : ''}
      ${c.target != null ? `<div class="${met ? '' : 'bad'}"><strong>${c.target}%</strong><span>target from the brief</span></div>` : ''}
    </div>
    ${c.target != null ? `${bar(c.pctAll, c.target, `${pct(c.pctAll)} against a target of ${c.target}%`)}
      <p>${met ? `<strong>Target met</strong>: ${pct(c.pctAll)} of the site against ${c.target}%.` : `<strong>${m2(c.need)} more</strong> needed to reach ${c.target}% (${pct(c.pctAll)} so far, all ${plural(c.count, what, whats)} counted).`}</p>`
      : `<p class="muted">Add the <strong>target % of the site</strong> from the brief to the <a href="${editHref}">Targets &amp; budget</a> to check against it.</p>`}
    <p class="muted small">Areas from the ${c.use === 'trench_location' ? 'trench_location' : 'limit_of_excavation'} and site_boundary layers. "Opened" leaves out ${whats} with the status Planned.</p>`;
}

// ---- Recording backlog ------------------------------------------------------------------------

/** Numbers named in a "contexts shown" box: "1001, 1002", "1001;1003", "1001–1004". */
export function numbersIn(text) {
  const out = new Set();
  for (const m of String(text || '').matchAll(/(\d+)\s*(?:[-–—]|to)\s*(\d+)|(\d+)/g)) {
    if (m[3]) out.add(m[3]);
    else { const a = +m[1], b = +m[2]; if (b >= a && b - a <= 200) for (let i = a; i <= b; i++) out.add(String(i)); else { out.add(m[1]); out.add(m[2]); } }
  }
  return out;
}

const BACKLOG = [
  ['photo', 'No photo'], ['drawing', 'Not on a drawing'], ['rels', 'No relationships'], ['finish', 'To finish'],
];
/**
 * Contexts still missing something, by who recorded them: no photo (not in any photo's contexts),
 * not on any drawing, no stratigraphic relationships (topsoil, subsoil and natural left out), or
 * To finish prompts. Also small and bulk finds not yet bagged.
 */
export function backlog(records, project) {
  const recs = live(records);
  const photoed = new Set(), drawn = new Set();
  for (const r of recs) {
    if (r.type === 'photo') for (const n of numbersIn(r.contexts)) photoed.add(n);
    if (r.type === 'drawing') for (const n of numbersIn(r.contexts)) drawn.add(n);
  }
  const skipRels = new Set([project.topsoilContext, project.subsoilContext, ...String(project.naturalContext || '').split(/[,;\s]+/)].map((x) => String(x || '').trim()).filter(Boolean));
  const people = new Map();
  const person = (r) => {
    const k = String(r.recorder || '').trim() || '(no recorder)';
    if (!people.has(k)) people.set(k, { who: k, items: { photo: [], drawing: [], rels: [], finish: [], bag: [] } });
    return people.get(k);
  };
  let contexts = 0;
  for (const r of recs) {
    if (r.type === 'context') {
      contexts++;
      const n = String(r.number).trim(), p = person(r);
      if (!photoed.has(n)) p.items.photo.push(r);
      if (!drawn.has(n)) p.items.drawing.push(r);
      if (!(r.relationships || []).length && !skipRels.has(n)) p.items.rels.push(r);
      if (checkList('context', r).length) p.items.finish.push(r);
    } else if ((r.type === 'find' || r.type === 'bulk') && !r.bagged) person(r).items.bag.push(r);
  }
  const list = [...people.values()].filter((p) => Object.values(p.items).some((x) => x.length))
    .sort((a, b) => Object.values(b.items).flat().length - Object.values(a.items).flat().length);
  const total = (k) => list.reduce((s, p) => s + p.items[k].length, 0);
  return { contexts, people: list, totals: Object.fromEntries([...BACKLOG.map(([k]) => k), 'bag'].map((k) => [k, total(k)])) };
}
export function backlogHTML(b, href) {
  if (!b.contexts && !b.totals.bag) return '<p class="muted">No contexts or finds yet.</p>';
  const cols = [...BACKLOG, ['bag', 'Finds not bagged']];
  const links = (rs) => rs.slice(0, 60).map((r) => `<a href="${href(r)}">${esc(recName(r.type, r))}</a>`).join(', ') + (rs.length > 60 ? ` and ${rs.length - 60} more` : '');
  return `<div class="pg-stats">${cols.map(([k, l]) => `<div class="${b.totals[k] ? '' : 'ok'}"><strong>${b.totals[k]}</strong><span>${esc(l.toLowerCase())}</span></div>`).join('')}</div>
    ${b.people.length ? `<div class="table-wrap"><table class="check-table pg-table">
      <thead><tr><th scope="col">Recorder</th>${cols.map(([, l]) => `<th scope="col">${esc(l)}</th>`).join('')}</tr></thead>
      <tbody>${b.people.map((p) => `<tr><th scope="row">${esc(p.who)}</th>${cols.map(([k]) => `<td class="num">${p.items[k].length || ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${b.people.map((p) => `<details class="pg-more"><summary><strong>${esc(p.who)}</strong>: ${plural(Object.values(p.items).flat().length, 'item')}</summary>
      ${cols.filter(([k]) => p.items[k].length).map(([k, l]) => `<p><strong>${esc(l)}:</strong> ${links(p.items[k])}</p>`).join('')}</details>`).join('')}` : '<p>Nothing outstanding. ✓</p>'}
    <p class="muted small">Of ${plural(b.contexts, 'context')}. A context has a photo or drawing when its number is in a photo's or drawing's <em>Contexts shown</em>. The topsoil, subsoil and natural contexts set in the project details don't need relationships.</p>`;
}

// ---- Finds and samples after site -------------------------------------------------------------

export const STAGES = ['On site', 'Processed', 'With specialist', 'Results back', 'Ready for archive'];
const DONE = new Set(['Results back', 'Ready for archive']);
const CHASE_DAYS = 56; // with a specialist this long with no date due: worth a chase
/** Where each find and sample is, after it leaves the ground, and what is overdue. */
export function pipeline(records) {
  const kinds = [['Small finds', 'find'], ['Bulk finds', 'bulk'], ['Samples', 'sample']];
  const t = today();
  const rows = kinds.map(([label, type]) => {
    const rs = live(records).filter((r) => r.type === type);
    return { label, type, total: rs.length, stages: STAGES.map((s) => rs.filter((r) => (r.stage || 'On site') === s).length) };
  }).filter((x) => x.total);
  const out = live(records).filter((r) => ['find', 'bulk', 'sample'].includes(r.type) && r.stage === 'With specialist');
  const overdue = out.filter((r) => r.dueDate && r.dueDate < t);
  const chase = out.filter((r) => !r.dueDate && r.sentDate && (new Date(t) - new Date(r.sentDate)) / 864e5 > CHASE_DAYS);
  const bySpecialist = new Map();
  for (const r of out) { const k = String(r.specialist || '').trim() || '(specialist not named)'; bySpecialist.set(k, [...(bySpecialist.get(k) || []), r]); }
  return { rows, overdue, chase, bySpecialist, outCount: out.length, done: live(records).filter((r) => ['find', 'bulk', 'sample'].includes(r.type) && DONE.has(r.stage)).length };
}
export function pipelineHTML(p, href) {
  if (!p.rows.length) return '<p class="muted">No finds or samples yet.</p>';
  const links = (rs) => rs.map((r) => `<a href="${href(r)}">${esc(recName(r.type, r))}</a>${r.specialist ? ` <span class="muted">(${esc(r.specialist)}${r.dueDate ? `, due ${esc(niceDate(r.dueDate))}` : r.sentDate ? `, sent ${esc(niceDate(r.sentDate))}` : ''})</span>` : ''}`).join(', ');
  return `<div class="table-wrap"><table class="check-table pg-table">
      <thead><tr><th scope="col"></th>${STAGES.map((s) => `<th scope="col">${esc(s)}</th>`).join('')}<th scope="col">All</th></tr></thead>
      <tbody>${p.rows.map((r) => `<tr><th scope="row"><a href="${href({ type: r.type })}">${esc(r.label)}</a></th>${r.stages.map((n) => `<td class="num">${n || ''}</td>`).join('')}<td class="num">${r.total}</td></tr>`).join('')}</tbody></table></div>
    ${p.overdue.length ? `<p class="notice err"><strong>Results overdue (${p.overdue.length}):</strong> ${links(p.overdue)}</p>` : ''}
    ${p.chase.length ? `<p class="notice"><strong>With a specialist over ${CHASE_DAYS / 7} weeks, no date due (${p.chase.length}):</strong> ${links(p.chase)}</p>` : ''}
    ${p.bySpecialist.size ? `<p><strong>With specialists:</strong> ${[...p.bySpecialist].map(([k, rs]) => `${esc(k)} (${rs.length})`).join(', ')}</p>` : ''}
    <p class="muted small">Set each find's or sample's <strong>Post-excavation</strong> stage on its form (with the specialist, and the dates sent and due) as it moves on. Anything without a stage counts as on site.</p>`;
}

// ---- Archive readiness ------------------------------------------------------------------------

const NUMBERED = ['context', 'intervention', 'find', 'sample', 'sheet', 'drawing', 'photomodel', 'trench'];
/** Numbers missing between the lowest and highest used in a register, and numbers used twice. */
export function numberGaps(records, type) {
  const ns = live(records).filter((r) => r.type === type).map((r) => String(r.number ?? '').trim()).filter((n) => /^\d+$/.test(n)).map(Number);
  if (!ns.length) return { gaps: [], twice: [], count: 0 };
  const set = new Set(ns), lo = Math.min(...ns), hi = Math.max(...ns);
  const gaps = [];
  if (hi - lo < 20000) for (let i = lo + 1; i < hi; i++) if (!set.has(i)) gaps.push(i);
  const twice = [...new Set(ns.filter((n, i) => ns.indexOf(n) !== i))];
  return { gaps, twice, count: ns.length, lo, hi };
}
const ranges = (ns) => {
  const out = [];
  for (const n of ns) { const l = out[out.length - 1]; if (l && n === l[1] + 1) l[1] = n; else out.push([n, n]); }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`));
};

/**
 * The archive checklist: each { label, ok, detail, href? }. files: the project's pictures
 * (drawing scans); cache: { layers } from the site plan (survey check).
 */
export function archiveChecks(project, records, { cache = null, files = [], canSee = () => true, links = {} } = {}) {
  const recs = live(records);
  const out = [];
  const meta = [['oasisId', 'OASIS ID'], ['rightsHolder', 'rights holder'], ['licence', 'data licence'], ['archive', 'archive'], ['accession', 'accession number']];
  const missing = meta.filter(([k]) => !String(project[k] || '').trim()).map(([, l]) => l);
  out.push({ label: 'Archive details in the project', ok: !missing.length, detail: missing.length ? `Missing: ${missing.join(', ')}` : 'OASIS ID, rights holder, licence, archive and accession number filled in', href: links.project });
  for (const type of NUMBERED.filter((t) => canSee(t) && recs.some((r) => r.type === t))) {
    const g = numberGaps(recs, type), d = TYPES[type];
    const pre = d.prefix || '';
    const bits = [];
    if (g.twice.length) bits.push(`used twice: ${g.twice.slice(0, 12).map((n) => pre + n).join(', ')}`);
    if (g.gaps.length) bits.push(`${plural(g.gaps.length, 'gap')}: ${ranges(g.gaps).slice(0, 12).map((x) => pre + x).join(', ')}${ranges(g.gaps).length > 12 ? '…' : ''} (mark any issued but not used as void)`);
    out.push({ label: `${d.plural}: numbering`, ok: !bits.length, detail: bits.length ? bits.join('; ') : g.count === 1 ? `1 record, ${pre}${g.lo}` : `${g.count} numbered ${pre}${g.lo}–${pre}${g.hi}, no gaps`, href: links.list?.(type) });
  }
  // H&S, the site diary and the staff log stay out of the archive, so they don't count here
  const tf = toFinish(recs, (t) => canSee(t) && !['safety', 'site'].includes(TYPES[t]?.group));
  out.push({ label: 'Records finished', ok: !tf.total, detail: tf.total ? [...tf.by].map(([t, n]) => `${n} ${TYPES[t].plural.toLowerCase()}`).join(', ') + ' with To finish prompts' : 'No To finish prompts', href: links.list?.([...tf.by.keys()][0] || 'context') });
  const ctx = recs.filter((r) => r.type === 'context');
  const bl = backlog(recs, project);
  if (ctx.length) {
    const noRel = bl.totals.rels;
    out.push({ label: 'Harris matrix', ok: !noRel, detail: noRel ? `${plural(noRel, 'context')} with no relationships (not counting the topsoil, subsoil and natural set in the project details)` : 'Every context has relationships', href: links.matrix });
  }
  if (ctx.length) out.push({ label: 'Photos and drawings', ok: !bl.totals.photo && !bl.totals.drawing, detail: `${plural(bl.totals.photo, 'context')} with no photo, ${bl.totals.drawing} not on a drawing`, href: links.backlog });
  const drawings = recs.filter((r) => r.type === 'drawing');
  if (drawings.length) {
    const scanned = new Set(files.map((f) => f.recordId ?? f.record_id));
    const noScan = drawings.filter((r) => !scanned.has(r.id));
    out.push({ label: 'Drawing sheets scanned', ok: !noScan.length, detail: noScan.length ? `${plural(noScan.length, 'drawing')} with no scan: ${noScan.slice(0, 15).map((r) => recName('drawing', r)).join(', ')}${noScan.length > 15 ? '…' : ''}` : `All ${drawings.length} drawings have a scan`, href: links.list?.('drawing') });
  }
  const finds = recs.filter((r) => ['find', 'bulk', 'sample'].includes(r.type));
  if (finds.length) {
    const notBagged = recs.filter((r) => ['find', 'bulk'].includes(r.type) && !r.bagged).length;
    const notReady = finds.filter((r) => r.stage !== 'Ready for archive').length;
    out.push({ label: 'Finds bagged and labelled', ok: !notBagged, detail: notBagged ? `${plural(notBagged, 'find')} not ticked as bagged & labelled` : 'All finds bagged and labelled', href: links.backlog });
    out.push({ label: 'Finds and samples ready for archive', ok: !notReady, detail: notReady ? `${notReady} of ${finds.length} not yet at “Ready for archive”` : `All ${finds.length} ready`, href: links.pipeline });
  }
  if (cache?.layers && Object.keys(cache.layers).length) {
    const sc = surveyCheck(recs, cache);
    const n = sc ? sc.types.reduce((s, t) => s + t.unlinked.length, 0) : 0;
    const orphans = sc ? sc.orphans.length : 0;
    out.push({ label: 'Records and survey agree', ok: !n && !orphans, detail: `${plural(n, 'record')} not on the survey; ${plural(orphans, 'survey number')} with no record`, href: links.survey });
  }
  return out;
}
export function archiveHTML(checks) {
  const ok = checks.filter((c) => c.ok).length;
  return `${bar((ok / checks.length) * 100, null, `${ok} of ${checks.length} ready`)}
    <p><strong>${ok} of ${checks.length}</strong> ready.</p>
    <ul class="pg-checks">${checks.map((c) => `<li class="${c.ok ? 'ok' : 'todo'}"><span class="pg-tick" aria-hidden="true">${c.ok ? '✓' : '●'}</span>
      <div><strong>${c.href ? `<a href="${c.href}">${esc(c.label)}</a>` : esc(c.label)}</strong><br><span class="muted small">${esc(c.detail)}</span></div></li>`).join('')}</ul>
    <p class="muted small">When these are all ticked, download the deposit pack with ⬇ Archive… at the top of the web map.</p>`;
}
