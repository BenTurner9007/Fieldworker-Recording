// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Site plan: every QGIS layer in the gis schema (slots, levels, trenches, section
// lines…) plus the app's own GPS-tagged records, drawn in British National Grid
// on a plain background. Works offline from the copy saved at the last sync.
import { glide } from './comfort.js';
import { db } from './db.js';
import { icon } from './icons.js';
import { TYPES, recName, bulkMaterialFor, findGroup, hazardShape } from './schema.js';
import { wgs84ToBNG, toGridRef, fromGridRef } from './osgb.js';
import * as sync from './sync.js';
import * as walk from './walk.js';
import * as monuments from './monuments.js';
import { bngToWgs84, basemapOn, setBasemap, basemapSVG, drawBasemapOnCanvas, ATTRIBUTION, COPYRIGHT_URL } from './basemap.js';
import { shapeFields, shapeNo, bulkRecordKeys, bulkShapeKey } from './shape-fields.js';
import { recordDay, buildTimeline, openTimeline, dayText } from './timeline.js';
import { SLOPE_LAYER, isHachures, drawHachures } from './hachures.js';
import { symbolFor, drawSymbol, styleColour, mainColour, evalLabel, drawLabel } from './qgis-style.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// "Small find" → "small find", but acronyms stay as they are ("CAT", "PPE")
const lowerLabel = (s) => String(s || '').replace(/\b[A-Z][a-z]+\b/g, (w) => w.toLowerCase());

// How each QGIS layer looks. Layers not listed get a colour from PALETTE.
// label: the chip name; tag: the column shown next to each feature when zoomed in
// (past tagZoom pixels per metre; default 25 for small markers, else 6).
const LOOK = {
  excavated_slots:               { label: 'Slots', colour: '#e4002b', tag: 'intervention_no' },
  limit_of_excavation:           { label: 'Limit of excavation', colour: '#111827', outline: true, tag: 'area_no' },
  trench_location:               { label: 'Trenches', colour: '#2563eb', tag: 'trench_no' },
  watching_brief_area_monitored: { label: 'Watching brief area', colour: '#0891b2' },
  site_plan:                     { label: 'Site plan', colour: '#7a4b9c', tag: 'feature_no' },
  plan_digitisation_template:    { label: 'Plan lines', colour: '#374151' },
  section_drawing_template:      { label: 'Section lines', colour: '#9a3412' },
  break_of_slope:                { label: 'Break of slope', colour: '#65a30d' },
  hachures:                      { label: 'Hachures', colour: '#111827' },
  slope_hachures:                { label: 'Hachures from slopes', colour: '#111827' },
  levels:                        { label: 'Levels', colour: '#0f766e', tag: 'height', small: true },
  context_labels:                { label: 'Context labels', colour: '#1f2937', tag: 'context_no', small: true, tagZoom: 1.5 },
  drawing_points:                { label: 'Drawing points', colour: '#9333ea', tag: 'drawing_no' },
  small_finds:                   { label: 'Small finds (survey)', colour: '#0e7490', tag: 'find_no' },
  bulk_finds:                    { label: 'Bulk finds (survey)', colour: '#b45309', tag: 'context_no' },
  enviro_samples:                { label: 'Samples (survey)', colour: '#a16207', tag: 'sample_no' },
  ground_control_points:         { label: 'Control points', colour: '#dc2626', tag: 'point_no' },
  fieldwalking_areas:            { label: 'Fieldwalking areas', colour: '#23693c', outline: true, tag: 'area_no' },
  borehole_transects:            { label: 'Borehole transects', colour: '#1e40af', tag: 'transect_no' },
  boreholes:                     { label: 'Boreholes', colour: '#111827', tag: 'borehole_no', small: true },
  buried_services:               { label: 'Buried services', colour: '#dc2626', tag: 'service_type', tagZoom: 3 },
};
const PALETTE = ['#4f46e5', '#db2777', '#059669', '#d97706', '#0284c7', '#7c3aed'];
const ORDER = Object.keys(LOOK);

// The app's own records with a GPS point.
const POINT_LAYERS_STD = [
  ['context', '#2f4f3a'], ['intervention', '#c2410c'],
  ['find', '#0e7490'], ['sample', '#a16207'], ['fieldwalk', '#7a3e9d'], ['detect', '#b45309'],
  ['borehole', '#111827', 'bh'], ['testpit', '#7c2d12', 'tp'], ['hazard', '#f59e0b', 'warn'],
];

// Colourblind mode (More → Colour vision): Okabe–Ito colours, which stay apart for
// red–green and blue–yellow colour blindness, plus a marker shape per point layer
// and dash patterns on lines, so colour is never the only clue.
const OI = { black: '#000000', orange: '#E69F00', sky: '#56B4E9', green: '#009E73', yellow: '#F0E442', blue: '#0072B2', red: '#D55E00', pink: '#CC79A7', grey: '#6b6b6b' };
const CVD_LOOK = {
  excavated_slots: { colour: OI.red }, limit_of_excavation: { colour: OI.black }, trench_location: { colour: OI.blue },
  watching_brief_area_monitored: { colour: OI.sky }, site_plan: { colour: OI.pink }, plan_digitisation_template: { colour: OI.grey },
  section_drawing_template: { colour: OI.orange, dash: '8 4' }, break_of_slope: { colour: OI.green, dash: '2 4' }, hachures: { colour: OI.black }, slope_hachures: { colour: OI.black },
  levels: { colour: OI.black, shape: 'circle' }, context_labels: { colour: OI.grey, shape: 'circle' }, drawing_points: { colour: OI.pink, shape: 'circle' },
  small_finds: { colour: OI.blue, shape: 'triangle' }, bulk_finds: { colour: OI.orange, shape: 'square' },
  enviro_samples: { colour: OI.green, shape: 'diamond' }, ground_control_points: { colour: OI.red, shape: 'plus' },
  fieldwalking_areas: { colour: OI.black, dash: '6 3' },
  borehole_transects: { colour: OI.blue, dash: '8 3' }, boreholes: { colour: OI.black, shape: 'plus' },
  buried_services: { colour: OI.red, dash: '10 3 2 3' },
};
const CVD_PALETTE = [OI.sky, OI.pink, OI.green, OI.orange, OI.blue, OI.red];
const POINT_LAYERS_CVD = [
  ['context', OI.green, 'circle'], ['intervention', OI.red, 'triangle'],
  ['find', OI.blue, 'diamond'], ['sample', OI.orange, 'plus'], ['fieldwalk', OI.pink, 'square'], ['detect', OI.orange, 'diamond'],
  ['borehole', OI.black, 'bh'], ['testpit', OI.red, 'tp'], ['hazard', OI.yellow, 'warn'],
];
// Fieldwalking and metal detecting finds: coloured and shaped by find-type group (as in the QGIS style), with a GPS accuracy ring
const FW_SHAPE = { triangle: 'triangle', circle: 'circle', square: 'square', diamond: 'diamond', pentagon: 'circle', star: 'diamond', hexagon: 'square', cross_fill: 'plus' };
const cvd = () => !!document.documentElement.dataset.cvd;
let POINT_LAYERS = POINT_LAYERS_STD;

/** A point marker: circle, square, triangle, diamond or plus, centred on (x, y). */
function marker(shape, x, y, r, attrs) {
  const f = (n) => n.toFixed(1);
  switch (shape) {
    case 'square': return `<rect x="${f(x - r * .85)}" y="${f(y - r * .85)}" width="${f(r * 1.7)}" height="${f(r * 1.7)}" ${attrs}/>`;
    case 'triangle': return `<path d="M${f(x)} ${f(y - r * 1.15)}L${f(x + r)} ${f(y + r * .75)}L${f(x - r)} ${f(y + r * .75)}Z" ${attrs}/>`;
    case 'diamond': return `<path d="M${f(x)} ${f(y - r * 1.2)}L${f(x + r * 1.2)} ${f(y)}L${f(x)} ${f(y + r * 1.2)}L${f(x - r * 1.2)} ${f(y)}Z" ${attrs}/>`;
    case 'plus': { const a = r * 1.15, b = r * .42;
      return `<path d="M${f(x - b)} ${f(y - a)}H${f(x + b)}V${f(y - b)}H${f(x + a)}V${f(y + b)}H${f(x + b)}V${f(y + a)}H${f(x - b)}V${f(y + b)}H${f(x - a)}V${f(y - b)}H${f(x - b)}Z" ${attrs}/>`; }
    case 'bh': // a borehole placed in the app (not surveyed yet): the usual white circle with a cross
      return `<g ${attrs}><circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="#fff" stroke="currentColor" stroke-width="1.6"/>`
        + `<path d="M${f(x - r)} ${f(y)}H${f(x + r)}M${f(x)} ${f(y - r)}V${f(y + r)}" stroke="currentColor" stroke-width="1.4"/></g>`;
    case 'tp': { // a test pit: a white square with a dark outline and a dot in the middle
      const a = r * .95;
      return `<g ${attrs}><rect x="${f(x - a)}" y="${f(y - a)}" width="${f(a * 2)}" height="${f(a * 2)}" fill="#fff" stroke="currentColor" stroke-width="1.8"/>`
        + `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r * .32)}" fill="currentColor"/></g>`; }
    case 'warn': { // hazard: a warning triangle with "!"
      const a = r * 1.45;
      return `<g ${attrs}><path d="M${f(x)} ${f(y - a)}L${f(x + a * 1.05)} ${f(y + a * .75)}L${f(x - a * 1.05)} ${f(y + a * .75)}Z" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/>`
        + `<path d="M${f(x)} ${f(y - a * .45)}V${f(y + a * .2)}M${f(x)} ${f(y + a * .42)}v.1" stroke="#111" stroke-width="${f(Math.max(1.6, r * .32))}" stroke-linecap="round" fill="none"/></g>`; }
    default: return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" ${attrs}/>`;
  }
}
/** Legend swatch: the marker shape when there is one. */
const swatch = (colour, shape) => (shape
  ? `<svg class="sw-shape" viewBox="0 0 16 16" aria-hidden="true">${marker(shape, 8, 8.5, 5.5, `fill="${colour}"`)}</svg>`
  : `<span class="sw" style="--c:${colour}"></span>`);

// Columns in QGIS layers that hold app register numbers.
const LINKS = [
  ['trench_no', 'trench'], ['intervention_no', 'intervention'], ['context_no', 'context'],
  ['find_no', 'find'], ['sample_no', 'sample'], ['drawing_no', 'drawing'], ['point_no', 'photomodel'],
];
const HIDDEN_PROPS = ['fid', 'id', 'site_code', 'edited_by', 'edited_at'];
// Shown but not editable in the app: survey-derived or bookkeeping columns
const READ_ONLY = ['id', 'easting', 'northing', 'source_layer', 'import_note', 'last_user', 'area_m2'];

const K_MIN = 0.0002; // pixels per metre: about the whole of Britain on a phone
const K_MAX = 400;

const val = (p, k) => (p[k] == null || p[k] === '' ? '' : String(p[k]).trim());
const prettyKey = (k) => { const s = k.replace(/_/g, ' '); return s[0].toUpperCase() + s.slice(1); };
const prettyVal = (v) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v) ? v.slice(0, 16).replace('T', ' ') : v);
// "SF12" / "12" both match register number 12
const bare = (v) => String(v).trim().replace(/^[[(]\s*|\s*[\])]$/g, '').replace(/^[A-Za-z]+\s*/, ''); // "[1000]" / "(1001)" too

function parts(geom, out = { pts: [], lines: [], polys: [] }) {
  if (!geom) return out;
  const c = geom.coordinates;
  switch (geom.type) {
    case 'Point': out.pts.push(c); break;
    case 'MultiPoint': out.pts.push(...c); break;
    case 'LineString': out.lines.push(c); break;
    case 'MultiLineString': out.lines.push(...c); break;
    case 'Polygon': out.polys.push(c); break;
    case 'MultiPolygon': out.polys.push(...c); break;
    case 'GeometryCollection': for (const g of geom.geometries || []) parts(g, out); break;
  }
  return out;
}

function ringArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return a / 2;
}
const polyArea = (poly) => Math.abs(ringArea(poly[0])) - poly.slice(1).reduce((h, r) => h + Math.abs(ringArea(r)), 0);

function insideRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const insidePolygon = (pt, poly) => insideRing(pt, poly[0]) && !poly.slice(1).some((hole) => insideRing(pt, hole));

function segDist(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function centroid(poly) {
  // measured from the first corner: with full grid coordinates, rounding would throw a small pit's centre metres off
  const [ox, oy] = poly[0][0], r = poly[0].map(([x, y]) => [x - ox, y - oy]);
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const f = r[j][0] * r[i][1] - r[i][0] * r[j][1];
    a += f; cx += (r[j][0] + r[i][0]) * f; cy += (r[j][1] + r[i][1]) * f;
  }
  return a ? [ox + cx / (3 * a), oy + cy / (3 * a)] : poly[0][0];
}

function niceLength(m) {
  const p = Math.pow(10, Math.floor(Math.log10(m)));
  for (const n of [5, 2, 1]) if (n * p <= m) return n * p;
  return p;
}
const fmtLen = (m) => (m >= 1000 ? `${m / 1000} km` : m >= 1 ? `${m} m` : `${m.toFixed(1)} m`);

/** Turn the downloaded layers into drawable features with bounding boxes. */
/** A layer's display name, e.g. levels → "Levels", small_finds → "Small finds (survey)". */
export const layerLabel = (name) => LOOK[name]?.label || prettyKey(name);

function buildLayers(rec) {
  const raw = rec?.layers || {};
  const names = Object.keys(raw).sort((a, b) => {
    const ia = ORDER.indexOf(a), ib = ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  let extra = 0;
  const safe = cvd();
  return names.map((name) => {
    let look = LOOK[name] || { label: prettyKey(name), colour: (safe ? CVD_PALETTE : PALETTE)[extra++ % PALETTE.length] };
    if (safe) look = { ...look, ...(CVD_LOOK[name] || {}) };
    const style = rec?.styles?.[name] || null;
    const feats = (raw[name] || []).map((f, i) => {
      const g = parts(f.geom);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const add = ([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
      g.pts.forEach(add); g.lines.forEach((l) => l.forEach(add)); g.polys.forEach((p) => p[0].forEach(add));
      const props = f.props || {};
      // sym: the QGIS symbol (null = QGIS wouldn't draw this feature, undefined = no usable style)
      return { layer: name, i, props, ...g, bbox: [x0, y0, x1, y1], area: g.polys.reduce((a, p) => a + polyArea(p), 0), sym: symbolFor(style, props) };
    }).filter((f) => isFinite(f.bbox[0]));
    const hasStyle = feats.some((f) => f.sym !== undefined);
    return { name, ...look, appColour: look.colour, qColour: (hasStyle && styleColour(style)) || look.colour, style: hasStyle ? style : null, feats };
  }).filter((l) => l.feats.length);
}

/**
 * Render the Site plan into $el.
 * ctx = { project, records, cloud, createRecord(type, number, props, from) → Promise<record>,
 *         updateRecord(record, fields) → Promise<bool>, href(type, id),
 *         focus?: { layer, column, value } — open zoomed to that feature (e.g. a trench in its form),
 *         backHash?: where linked records return to (default: the Site plan tab) }
 */
export async function renderPlan($el, ctx) {
  const { project, records } = ctx;
  // A context label's number in the brackets its context sheet says: [cut] or (fill, layer…).
  // No sheet yet (or no type chosen on it): the number as typed.
  const contextSheet = (n) => records.find((r) => !r.deleted && r.type === 'context' && bare(r.number) === bare(n));
  const bracketed = (n) => { const c = contextSheet(n); return !c?.contextType ? String(n) : c.contextType === 'Cut' ? `[${bare(n)}]` : `(${bare(n)})`; };
  POINT_LAYERS = cvd() ? POINT_LAYERS_CVD : POINT_LAYERS_STD;
  const stored = await db.get('layers', project.siteCode);

  const state = {
    layers: [],
    // App records with their own GPS point (fieldwalking and metal detecting finds); everything else is positioned by the QGIS / QField layers
    // and hazards (health and safety), so everyone can see them; removed hazards are left off
    // hazards (health and safety), so everyone can see them (removed ones are left off); and boreholes
    // placed or GPS'd in the app until the surveyor's point is in gis.boreholes
    points: [],
    // Walked routes (fieldwalking): everyone's, drawn as strips the look width each side
    walks: records.filter((r) => !r.deleted && r.type === 'walk' && r.track?.segs?.some((sg) => sg.length > 1)),
    show: { ...Object.fromEntries(POINT_LAYERS.map(([t]) => ['rec:' + t, t !== 'photo'])), 'rec:walk': true },
    view: null, // { cx, cy, k } centre in BNG metres, k = pixels per metre
    me: null,
    selected: null,
    layerInfo: stored,
    qgis: !cvd(), // draw with the QGIS styles saved in the database (colourblind mode: the safe colours; QGIS styles can still be turned on)
    editing: false,
    placing: null, // adding or moving a context label: { kind: 'add' } | { kind: 'move', fid }
    pending: null, // where a new label is going: [x, y]
  };
  // Remember the view and selection while this tab is open, so coming back from
  // editing a linked record shows the same place.
  // A fresh focus (a record's "Show on the map" link) zooms there now and is then remembered as the
  // Site plan tab's own view, so coming back from a linked record returns to the same place.
  const focus = ctx.focus;
  const VIEW_KEY = 'fw:plan:' + project.id + (focus && !focus.fresh ? `:${focus.layer}:${focus.value}` : '');
  // A plan inside a form (a trench's) always opens on its own shape, not on the last view
  const inForm = !!focus && !focus.fresh;
  let homeView = '';
  const saved = focus ? null : (() => { try { return JSON.parse(sessionStorage.getItem(VIEW_KEY) || 'null'); } catch { return null; } })();
  const remember = () => { try { sessionStorage.setItem(VIEW_KEY, JSON.stringify({ view: state.view, selected: state.selected })); } catch {} };
  const setLayers = (rec) => {
    tl?.player?.close(); // new shapes: the timeline would be out of date
    state.layerInfo = rec;
    state.layers = buildLayers(rec);
    state.forms = rec?.forms || {};
    for (const l of state.layers) if (!(('gis:' + l.name) in state.show)) state.show['gis:' + l.name] = true;
    applyColours();
    state.selected = null;
    state.editing = false;
  };
  function applyColours() {
    for (const l of state.layers) l.colour = state.qgis && l.style ? l.qColour : l.appColour;
  }
  // QGIS-styled and shown? (null symbol = hidden by the QGIS categories)
  const styled = (l, f) => state.qgis && l.style && f.sym !== undefined;
  const hiddenByStyle = (l, f) => styled(l, f) && f.sym === null;
  // The timeline (js/timeline.js), while it's open: { day, days: Map(shape → its day), recs: Map(record id → its day), player }
  let tl = null;
  const later = (day) => !!tl && !!day && day > tl.day;
  const hidden = (l, f) => hiddenByStyle(l, f) || later(tl?.days.get(f));
  const recDay = (r) => tl?.recs.get(r.id) || recordDay(r);
  const laterRec = (r) => !!tl && later(recDay(r));
  setLayers(stored);
  const counts = {};
  const pointsFrom = () => {
    const surveyed = new Set((state.layerInfo?.layers?.boreholes || []).map((f) => bare(f.props?.borehole_no)).filter(Boolean));
    state.points = records.filter((r) => !r.deleted && Number.isFinite(r.location?.easting) && Number.isFinite(r.location?.northing)
      && (r.type === 'fieldwalk' || r.type === 'detect' || (r.type === 'hazard' && r.status !== 'Removed')
        || r.type === 'testpit' || (r.type === 'borehole' && !surveyed.has(bare(r.number)))));
    for (const [t] of POINT_LAYERS) counts[t] = state.points.filter((r) => r.type === t).length;
  };
  pointsFrom();
  // The walk being logged on this phone: its track grows live
  const liveTrack = (r) => { const w = walk.activeWalk(); return w?.id === r.id ? w.track : r.track; };
  const syncLive = () => {
    const w = walk.activeWalk();
    if (w?.projectId === project.id && !state.walks.some((r) => r.id === w.id)) {
      const r = records.find((x) => x.id === w.id) || w;
      state.walks.push(r);
    }
  };
  syncLive();
  const WALK_COLOUR = () => (cvd() ? OI.green : '#0b8a6a');

  // The map fills the space; layers and "find" live in a pull-up panel, and the
  // feature card slides up over the bottom of the map.
  $el.innerHTML = `
    <div class="plan-wrap${ctx.full ? ' full' : ''}">
      <div class="plan" id="plan" tabindex="0" aria-label="Site plan. Drag to pan, pinch or scroll to zoom, tap a feature for details."></div>
      <button type="button" class="fab plan-layers-btn" id="plan-layers-btn" aria-expanded="false" aria-controls="plan-sheet">${icon('menu')} Layers &amp; find</button>
      <button type="button" class="fab plan-snap-btn" id="plan-snap" aria-label="Snapshot to the notebook" title="Snapshot this view to the notebook" ${ctx.snapshot && !ctx.snapFor ? '' : 'hidden'}>${icon('camera')}<span class="snap-word"> Snapshot</span></button>
      <button type="button" class="fab plan-timeline-btn" id="plan-timeline" aria-label="Timeline" title="Timeline: play the site forward day by day" ${inForm || ctx.snapFor ? 'hidden' : ''}>${icon('timeline')}</button>
      <div class="plan-fabs">
        <button type="button" class="fab" id="plan-in" aria-label="Zoom in">＋</button>
        <button type="button" class="fab" id="plan-out" aria-label="Zoom out">－</button>
        <button type="button" class="fab" id="plan-me" aria-label="Where am I?" title="Where am I?">◎</button>
        <button type="button" class="fab" id="plan-fit" aria-label="Fit all" title="Fit all">⤢</button>
        <button type="button" class="fab plan-bh" id="plan-bh" aria-label="Place a new borehole" title="Place a new borehole" ${ctx.canAdd?.('borehole') ? '' : 'hidden'}>＋BH</button>
        <button type="button" class="fab plan-bh" id="plan-tp" aria-label="Place a new test pit" title="Place a new test pit" ${ctx.canAdd?.('testpit') ? '' : 'hidden'}>＋TP</button>
        <button type="button" class="fab plan-hazard" id="plan-hazard" aria-label="Add a hazard here" title="Add a hazard here" ${ctx.href && TYPES.hazard && (ctx.canAdd?.('hazard') ?? true) ? '' : 'hidden'}>⚠</button>
        <button type="button" class="fab" id="plan-label" aria-label="Add a context label" title="Add a context label" ${ctx.cloud ? '' : 'hidden'}><svg class="tag-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12V4h8l10 10-8 8L3 12z"/><circle cx="7.5" cy="8.5" r="1.6"/></svg></button>
        <button type="button" class="fab" id="plan-slope" aria-label="Draw slope" title="Draw slope: the top and base, and the hachures are worked out" ${ctx.cloud ? '' : 'hidden'}><svg class="tag-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 5h20"/><path d="M4 5h4l-2 14zM10 5h4l-2 14zM16 5h4l-2 14z" fill="currentColor" stroke="none"/></svg></button>
      </div>
      ${ctx.snapFor ? `<div class="plan-banner snap" id="plan-snapbar"><span>Move the map to what you want, then add it to <strong>${esc(ctx.snapFor)}</strong></span><span class="snap-btns"><button type="button" class="btn small" id="plan-snapbar-x">Cancel</button><button type="button" class="btn primary" id="plan-snapbar-go">${icon('camera')} Add this view</button></span></div>` : ''}
      <div class="plan-banner" id="plan-banner" hidden><span id="plan-banner-msg"></span>
        <span class="banner-shapes" id="plan-banner-shapes" hidden role="group" aria-label="Hazard shape">${['Point', 'Line', 'Area'].map((sh) => `<button type="button" class="btn small" data-shape="${sh}" aria-pressed="${sh === 'Point'}">${sh}</button>`).join('')}</span>
        <span class="banner-draw" id="plan-banner-draw" hidden><button type="button" class="btn small" id="plan-draw-gps" title="Add a point where you are standing (GPS)">${icon('pin')} Here</button><button type="button" class="btn small" id="plan-draw-undo">Undo</button><button type="button" class="btn small primary" id="plan-draw-done">Done</button></span>
        <button type="button" class="btn small" id="plan-banner-x">Cancel</button></div>
      <div class="plan-sheet" id="plan-sheet" hidden>
        <div class="sheet-head"><strong>Layers &amp; find</strong><button type="button" class="fab small" id="plan-sheet-close" aria-label="Close">✕</button></div>
        <div class="plan-feature">
          <select id="plan-goto" aria-label="Find: choose a layer"></select>
          <select id="plan-feature" aria-label="Find: choose a feature" hidden></select>
        </div>
        <div class="chips" id="plan-layers"></div>
        <div class="row wrap plan-buttons">
          <button type="button" class="btn" id="plan-refresh" ${ctx.cloud ? '' : 'hidden'}>↻ Update layers</button>
          <label class="chip on" id="plan-qgis-chip" hidden><input type="checkbox" id="plan-qgis" checked>QGIS styles</label>
          <label class="chip${basemapOn() ? ' on' : ''}" id="plan-osm-chip"><input type="checkbox" id="plan-osm" ${basemapOn() ? 'checked' : ''}>${icon('map')} OpenStreetMap background</label>
        </div>
        <p class="muted plan-status" id="plan-status"></p>
      </div>
      <a class="plan-attrib" id="plan-attrib" href="${COPYRIGHT_URL}" target="_blank" rel="noopener" ${basemapOn() ? '' : 'hidden'}>${ATTRIBUTION}</a>
      <div class="plan-info" id="plan-info"></div>
    </div>`;
  const $sheet = document.getElementById('plan-sheet');
  const $sheetBtn = document.getElementById('plan-layers-btn');
  const openSheet = (open) => { $sheet.hidden = !open; $sheetBtn.setAttribute('aria-expanded', String(open)); };
  $sheetBtn.onclick = () => openSheet($sheet.hidden);
  document.getElementById('plan-sheet-close').onclick = () => openSheet(false);
  // Picking a feature to zoom to closes the panel so the map shows
  $el.querySelector('#plan-feature').addEventListener('change', (e) => { if (e.target.value) openSheet(false); });

  const $plan = document.getElementById('plan');
  const $info = document.getElementById('plan-info');
  const $status = document.getElementById('plan-status');
  const $goto = document.getElementById('plan-goto');
  const $feat = document.getElementById('plan-feature');

  const nFeats = () => state.layers.reduce((a, l) => a + l.feats.length, 0);

  function drawStatus() {
    const li = state.layerInfo;
    let msg = '';
    if (!ctx.cloud) msg = 'QGIS layers appear here when team sharing is switched on.';
    else if (li?.error && /fw_site_layers|function|does not exist|schema cache/i.test(li.error)) msg = 'Layers not set up yet: run supabase/site-plan.sql in Supabase (see the README).';
    else if (li?.error) msg = `Couldn’t update layers: ${li.error}`;
    else if (li?.fetched) {
      const n = nFeats();
      msg = `${n} feature${n === 1 ? '' : 's'} in ${state.layers.length} layer${state.layers.length === 1 ? '' : 's'} · updated ${new Date(li.fetched).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
    } else msg = 'Layers download at the next sync.';
    $status.textContent = msg;
  }

  function drawLayerChips() {
    const chip = (key, label, colour, n, shape) =>
      `<label class="chip${state.show[key] ? ' on' : ''}"><input type="checkbox" data-layer="${esc(key)}" ${state.show[key] ? 'checked' : ''}>
        ${swatch(colour, shape)}${esc(label)} <small>${n}</small></label>`;
    document.getElementById('plan-layers').innerHTML =
      state.layers.map((l) => chip('gis:' + l.name, l.label, l.colour, l.feats.length, l.shape)).join('') +
      POINT_LAYERS.filter(([t]) => counts[t]).map(([t, c, sh]) => chip('rec:' + t, TYPES[t].plural, c, counts[t], sh)).join('') +
      (state.walks.length ? chip('rec:walk', TYPES.walk.plural, WALK_COLOUR(), state.walks.length) : '');
    document.querySelectorAll('[data-layer]').forEach((cb) => (cb.onchange = () => {
      state.show[cb.dataset.layer] = cb.checked;
      cb.closest('.chip').classList.toggle('on', cb.checked);
      draw();
    }));
    const chosen = $goto.value;
    $goto.innerHTML = '<option value="">Find a feature: choose a layer…</option>' +
      state.layers.map((l) => `<option value="gis:${esc(l.name)}">${esc(l.label)} (${l.feats.length})</option>`).join('') +
      POINT_LAYERS.filter(([t]) => counts[t]).map(([t]) => `<option value="rec:${t}">${esc(TYPES[t].plural)} (${counts[t]})</option>`).join('');
    $goto.hidden = $goto.options.length < 2;
    if (chosen && [...$goto.options].some((o) => o.value === chosen)) { $goto.value = chosen; fillFeatures(chosen); }
    else { $feat.hidden = true; }
    document.getElementById('plan-qgis-chip').hidden = !state.layers.some((l) => l.style);
  }

  // Bounding box of the given layer keys (default: every layer switched on)
  function bounds(keys) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const want = (key) => (keys ? keys.includes(key) : state.show[key]);
    for (const l of state.layers) if (want('gis:' + l.name)) for (const f of l.feats) {
      x0 = Math.min(x0, f.bbox[0]); y0 = Math.min(y0, f.bbox[1]); x1 = Math.max(x1, f.bbox[2]); y1 = Math.max(y1, f.bbox[3]);
    }
    if (want('rec:walk')) for (const r of state.walks) for (const sg of liveTrack(r)?.segs || []) for (const [x, y] of sg) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    for (const r of state.points) if (want('rec:' + r.type)) {
      const { easting: x, northing: y } = r.location, a = Math.min(r.location.accuracy || 0, 50); // keep the GPS accuracy ring in view
      x0 = Math.min(x0, x - a); y0 = Math.min(y0, y - a); x1 = Math.max(x1, x + a); y1 = Math.max(y1, y + a);
    }
    return isFinite(x0) ? [x0, y0, x1, y1] : null;
  }

  const clampK = (k) => Math.min(Math.max(k, K_MIN), K_MAX);
  function fit(keys) {
    const b = bounds(keys);
    const W = $plan.clientWidth, H = $plan.clientHeight;
    if (!b) { state.view = state.me ? { cx: state.me.e, cy: state.me.n, k: 8 } : null; return draw(); }
    const w = Math.max(b[2] - b[0], 10), h = Math.max(b[3] - b[1], 10);
    state.view = { cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, k: clampK(Math.min((W - 48) / w, (H - 48) / h, 60)) };
    draw();
  }

  const toScreen = (x, y) => {
    const { cx, cy, k } = state.view, W = $plan.clientWidth, H = $plan.clientHeight;
    return [W / 2 + (x - cx) * k, H / 2 - (y - cy) * k];
  };
  const toMap = (sx, sy) => {
    const { cx, cy, k } = state.view, W = $plan.clientWidth, H = $plan.clientHeight;
    return [cx + (sx - W / 2) / k, cy - (sy - H / 2) / k];
  };
  const path = (ring) => 'M' + ring.map(([x, y]) => toScreen(x, y).map((v) => v.toFixed(1)).join(',')).join('L');
  const pxSize = (f) => Math.max(f.bbox[2] - f.bbox[0], f.bbox[3] - f.bbox[1]) * state.view.k;
  const bboxMid = (f) => [(f.bbox[0] + f.bbox[2]) / 2, (f.bbox[1] + f.bbox[3]) / 2];

  function draw() {
    const W = $plan.clientWidth, H = $plan.clientHeight;
    // Nothing on the map yet: no zoom or snapshot buttons over an empty screen
    $plan.closest('.plan-wrap')?.classList.toggle('empty', !state.view);
    if (!state.view) {
      $plan.innerHTML = `<div class="plan-empty"><p><strong>Nothing to show yet.</strong></p>
        <p>Layers from QGIS appear here after a sync, and so does any record with a GPS point.</p>
        ${ctx.canAdd?.('borehole') ? '<p>No survey yet? Tap <strong>＋BH</strong> to place a borehole by hand.</p>' : ''}
        ${ctx.canAdd?.('testpit') ? '<p>Tap <strong>＋TP</strong> to place a test pit where you tap, or take a GPS position on its form.</p>' : ''}</div>`;
      return;
    }
    const { k } = state.view;
    const [mx0, my1] = toMap(0, 0), [mx1, my0] = toMap(W, H);
    const onScreen = (b, pad = 0) => b[2] >= mx0 - pad && b[0] <= mx1 + pad && b[3] >= my0 - pad && b[1] <= my1 + pad;
    let grid = '', shapes = '', lines = '', dots = '', far = '', labels = '', hl = '';
    const placed = []; // label boxes, so QGIS labels don't overlap (like QGIS's "prevent overlap")
    const place = (lab) => {
      const b = lab.box;
      if (b[2] < 0 || b[0] > W || b[3] < 0 || b[1] > H) return;
      if (placed.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])) return;
      placed.push(b); labels += lab.svg;
    };

    // Grid, roughly every 90 px, in round BNG metres
    const step = Math.max(niceLength(90 / k), 1);
    for (let x = Math.ceil(mx0 / step) * step; x <= mx1; x += step) { const [sx] = toScreen(x, 0); grid += `<line class="grid" x1="${sx}" y1="0" x2="${sx}" y2="${H}"/>`; }
    for (let y = Math.ceil(my0 / step) * step; y <= my1; y += step) { const [, sy] = toScreen(0, y); grid += `<line class="grid" x1="0" y1="${sy}" x2="${W}" y2="${sy}"/>`; }

    const sel = state.selected;
    // Walked routes: one translucent layer of strips, so overlaps don't darken and gaps show
    let swaths = '', walkLines = '';
    if (state.show['rec:walk'] && state.walks.length) {
      const wc = WALK_COLOUR();
      const groups = new Map(); // stroke width → path data
      for (const r of state.walks) {
        if (laterRec(r)) continue;
        const tr = liveTrack(r);
        const d = (tr?.segs || []).filter((sg) => sg.length > 1).map(path).join('');
        if (!d) continue;
        const w = Math.max(2 * (Number(tr.lookWidth) || 1) * k, 2).toFixed(1);
        groups.set(w, (groups.get(w) || '') + d);
        const isSel = sel?.kind === 'rec' && sel.id === r.id;
        walkLines += `<path class="walk-line${isSel ? ' sel' : ''}${r.active ? ' live' : ''}" stroke="${wc}" d="${d}"/>`;
      }
      swaths = `<g class="swaths" opacity="0.32">${[...groups].map(([w, d]) => `<path d="${d}" stroke="${wc}" stroke-width="${w}"/>`).join('')}</g>`;
    }
    for (const l of state.layers) {
      if (!state.show['gis:' + l.name]) continue;
      const showTag = l.tag && k > (l.tagZoom ?? (l.small ? 25 : 6));
      for (const f of l.feats) {
        if (!onScreen(f.bbox, 30 / k) || hidden(l, f)) continue;
        const isSel = sel?.kind === 'gis' && sel.layer === l.name && sel.i === f.i;
        const q = styled(l, f);
        const st = `style="--c:${(q && mainColour(f.sym)) || l.colour}"`;
        const isNew = !!tl && tl.days.get(f) === tl.day; // added on the timeline's day
        // Too small to see at this zoom: draw a marker so far-away layers are easy to find
        if (isHachures(l.name) && pxSize(f) < 5 && !isSel && !isNew) { // one hachure is tiny: small, never a far-away marker
          if (pxSize(f) >= 1.5) lines += drawHachures(f, toScreen, k, l.colour);
          continue;
        }
        if (!f.pts.length && pxSize(f) < 5) {
          const [sx, sy] = toScreen(...bboxMid(f));
          if (isNew) hl += `<circle class="tl-hl" cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="7"/>`;
          far += `<circle class="far${isSel ? ' sel' : ''}" ${st} cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${isSel ? 7 : 5}"/>`;
          continue;
        }
        if (isSel || isNew) {
          // highlight under the selected feature, and what the timeline has just added
          const cls = isSel ? 'hl' : 'tl-hl';
          if (f.polys.length) hl += `<path class="${cls}" d="${f.polys.map((p) => p.map((r) => path(r) + 'Z').join('')).join('')}"/>`;
          if (f.lines.length) hl += `<path class="${cls}" d="${f.lines.map(path).join('')}"/>`;
          for (const pt of f.pts) { const [sx, sy] = toScreen(...pt); hl += `<circle class="${cls}" cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${isSel ? 11 : 8}"/>`; }
        }
        // Hachures are drawn from their type (the QGIS style's geometry generators, js/hachures.js)
        if (isHachures(l.name)) { lines += drawHachures(f, toScreen, k, (q && mainColour(f.sym)) || l.colour); continue; }
        if (q) {
          const svg = drawSymbol(f.sym, f, toScreen, k);
          if (f.polys.length) shapes += svg; else if (f.lines.length) lines += svg; else dots += svg;
          // QGIS label: text, null (QGIS shows none) or undefined (no label set / too complex: use the app's)
          let lab = l.style.label ? (k > 1.5 ? evalLabel(l.style.label, f.props) : null) : undefined;
          // Context labels: the number in its context sheet's brackets, whichever way it was typed
          if (lab && l.name === 'context_labels' && bare(lab) === bare(val(f.props, 'context_no'))) lab = bracketed(lab);
          if (lab) {
            if (f.polys.length) {
              const big = f.polys.reduce((a, p) => (polyArea(p) > polyArea(a) ? p : a));
              place(drawLabel(l.style.label, lab, ...toScreen(...centroid(big)), 'middle'));
            } else if (f.lines.length) {
              const ln = f.lines[0];
              place(drawLabel(l.style.label, lab, ...toScreen(...ln[Math.floor(ln.length / 2)]), 'middle'));
            } else {
              const [sx, sy] = toScreen(...f.pts[0]);
              place(drawLabel(l.style.label, lab, sx + 8, sy));
            }
            continue;
          }
          if (lab === null) continue;
        } else {
        if (f.polys.length) {
          const d = f.polys.map((p) => p.map((r) => path(r) + 'Z').join('')).join('');
          shapes += `<path class="poly${l.outline ? ' outline' : ''}${l.name === 'excavated_slots' ? ' slot' : ''}${isSel ? ' sel' : ''}" ${st} d="${d}" fill-rule="evenodd"/>`;
        }
        if (f.lines.length) lines += `<path class="line${isSel ? ' sel' : ''}" ${st} d="${f.lines.map(path).join('')}"${l.dash ? ` stroke-dasharray="${l.dash}"` : ''}/>`;
        for (const [x, y] of f.pts) {
          const [sx, sy] = toScreen(x, y);
          dots += marker(l.shape, sx, sy, isSel ? 8 : l.small ? 3.5 : 5.5, `class="pt${isSel ? ' sel' : ''}" fill="${l.colour}"`);
        }
        }
        if (showTag && val(f.props, l.tag)) {
          let t = val(f.props, l.tag);
          if (l.tag === 'height' && !isNaN(t)) t = Number(t).toFixed(2);
          if (l.name === 'context_labels') t = bracketed(t);
          if (f.polys.length) {
            const big = f.polys.reduce((a, p) => (polyArea(p) > polyArea(a) ? p : a));
            const [lx, ly] = toScreen(...centroid(big));
            labels += `<text class="slot-label" x="${lx.toFixed(1)}" y="${(ly + 5).toFixed(1)}" text-anchor="middle">${esc(t)}</text>`;
          } else {
            const [sx, sy] = toScreen(...(f.pts[0] || f.lines[0][0]));
            labels += `<text class="pt-label" x="${(sx + 8).toFixed(1)}" y="${(sy + 4).toFixed(1)}">${esc(t)}</text>`;
          }
        }
      }
    }

    // Hazards drawn as a line or an area, with their GPS accuracy as a buffer round them
    const hzColour = (POINT_LAYERS.find(([t]) => t === 'hazard') || [])[1] || '#f59e0b';
    const pathOf = (coords, close) => coords.map(([x, y], i) => `${i ? 'L' : 'M'}${toScreen(x, y).map((v) => v.toFixed(1)).join(' ')}`).join('') + (close ? 'Z' : '');
    if (state.show['rec:hazard']) {
      for (const r of state.points) {
        if (r.type !== 'hazard' || laterRec(r)) continue;
        const sh = hazardShape(r), c = r.outline?.coords || [];
        const isSel = sel?.kind === 'rec' && sel.id === r.id;
        if (sh !== 'Point' && c.length >= (sh === 'Line' ? 2 : 3)) {
          const d = pathOf(c, sh === 'Area'), acc = Number(r.outline.accuracy) || 0;
          if (acc * k > 1) shapes += `<path class="hz-buf" d="${d}" stroke="${hzColour}" stroke-width="${(2 * acc * k).toFixed(1)}"${sh === 'Area' ? ` fill="${hzColour}" fill-opacity=".12"` : ' fill="none"'}><title>GPS accuracy ± ${Math.round(acc)} m</title></path>`;
          shapes += `<path class="hz-shape${isSel ? ' sel' : ''}" d="${d}" stroke="${hzColour}"${sh === 'Area' ? ` fill="${hzColour}" fill-opacity=".22"` : ' fill="none"'}/>`;
        } else if (sh === 'Point') {
          const acc = Number(r.location.accuracy) || 0;
          if (acc * k > 4) {
            const [sx, sy] = toScreen(r.location.easting, r.location.northing);
            shapes += `<circle class="hz-buf" cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${(acc * k).toFixed(1)}" fill="${hzColour}" fill-opacity=".12" stroke="${hzColour}"><title>GPS accuracy ± ${Math.round(acc)} m</title></circle>`;
          }
        }
      }
    }
    // A line or area being drawn
    // A slope being drawn: the top line while the base is drawn, then both while the depth is typed
    for (const [k, pts] of Object.entries(state.placing?.top ? { top: state.placing.top } : state.slope || {})) {
      shapes += `<path class="slope-draft ${k}" d="${pathOf(pts.map((q) => q.xy), false)}"/>`;
    }
    if (state.placing?.kind === 'draw' && state.drawPts?.length) {
      const pts = state.drawPts, area = state.placing.shape === 'Area';
      if (pts.length > 1) shapes += `<path class="hz-shape drawing" d="${pathOf(pts.map((p) => p.xy), area && pts.length > 2)}" stroke="${hzColour}"${area ? ` fill="${hzColour}" fill-opacity=".22"` : ' fill="none"'}/>`;
      for (const p of pts) { const [sx, sy] = toScreen(...p.xy); shapes += `<circle class="hz-vertex" cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="5" fill="${p.acc != null ? '#1d6fe0' : '#fff'}" stroke="#111"/>`; }
    }

    // The app's own records
    for (const [t, colour, shape] of POINT_LAYERS) {
      if (!state.show['rec:' + t]) continue;
      for (const r of state.points) {
        if (r.type !== t || laterRec(r)) continue;
        const [sx, sy] = toScreen(r.location.easting, r.location.northing);
        if (sx < -20 || sy < -20 || sx > W + 20 || sy > H + 20) continue;
        if (tl && recDay(r) === tl.day) hl += `<circle class="tl-hl" cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="9"/>`;
        const isSel = sel?.kind === 'rec' && sel.id === r.id;
        if (t === 'fieldwalk' || t === 'detect') {
          const g = findGroup(t, r.findType);
          const c = g?.colour || colour;
          const acc = r.location.accuracy * k;
          if (acc > 4) dots += `<circle class="acc-ring" cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${acc.toFixed(1)}" stroke="${c}"/>`;
          dots += marker(FW_SHAPE[g?.shape] || 'circle', sx, sy, isSel ? 8 : 6, `class="pt rec${isSel ? ' sel' : ''}" fill="${c}"`);
        } else dots += marker(shape, sx, sy, isSel ? 8 : 6, `class="pt rec${isSel ? ' sel' : ''}" fill="${colour}" color="${colour}"`);
        if (k > 6 || (t === 'hazard' && k > 1.5)) labels += `<text class="pt-label" x="${(sx + 11).toFixed(1)}" y="${(sy + 4).toFixed(1)}">${esc(TYPES[t].noNumber ? recName(t, r) : TYPES[t].prefix + r.number)}</text>`;
      }
    }

    // You are here
    let me = '';
    if (state.pending) {
      const [sx, sy] = toScreen(...state.pending);
      me += `<circle class="label-new" cx="${sx}" cy="${sy}" r="9"/><circle class="label-new-dot" cx="${sx}" cy="${sy}" r="3"/>`;
    }
    if (state.me) {
      const [sx, sy] = toScreen(state.me.e, state.me.n);
      me += `<circle class="me-acc" cx="${sx}" cy="${sy}" r="${Math.max(state.me.acc * k, 8)}"/><circle class="me" cx="${sx}" cy="${sy}" r="7"/>`;
    }

    // Scale bar and north arrow
    const len = niceLength(120 / k);
    const px = len * k;
    const furniture = `<g class="scale" transform="translate(14 ${H - 18})"><rect x="0" y="-6" width="${px}" height="6"/><text x="${px + 8}" y="0">${fmtLen(len)}</text></g>
      <g class="north" transform="translate(${W - 26} 30)"><path d="M0,-16 L8,8 L0,3 L-8,8Z"/><text x="0" y="24" text-anchor="middle">N</text></g>`;

    remember();
    // OpenStreetMap tiles underneath everything (js/basemap.js), unless switched off on this phone
    const base = basemapOn() ? basemapSVG(W, H, k, toMap, toScreen) : '';
    $plan.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">${base}${grid}${swaths}${hl}${shapes}${walkLines}${lines}${far}${dots}${labels}${me}${furniture}</svg>`;
  }

  // ---------- tap for details ----------
  function select(sx, sy) {
    if (!state.view) return;
    const [mx, my] = toMap(sx, sy);
    let best = null, bestD = 16;
    const near = (d, cand) => { if (d < bestD) { bestD = d; best = cand; } };
    // points and far-away markers first, then lines, then the smallest polygon underneath
    for (const r of state.points) {
      if (!state.show['rec:' + r.type] || laterRec(r)) continue;
      const [px, py] = toScreen(r.location.easting, r.location.northing);
      near(Math.hypot(px - sx, py - sy), { kind: 'rec', id: r.id });
    }
    for (const l of state.layers) {
      if (!state.show['gis:' + l.name]) continue;
      for (const f of l.feats) {
        if (hidden(l, f)) continue;
        const cand = { kind: 'gis', layer: l.name, i: f.i };
        if (!f.pts.length && pxSize(f) < 5) { const [px, py] = toScreen(...bboxMid(f)); near(Math.hypot(px - sx, py - sy), cand); }
        for (const pt of f.pts) { const [px, py] = toScreen(...pt); near(Math.hypot(px - sx, py - sy), cand); }
      }
    }
    if (!best && state.show['rec:walk']) {
      bestD = 10;
      for (const r of state.walks) if (!laterRec(r)) for (const sg of liveTrack(r)?.segs || []) for (let i = 1; i < sg.length; i++) {
        near(segDist(sx, sy, toScreen(sg[i - 1][0], sg[i - 1][1]), toScreen(sg[i][0], sg[i][1])), { kind: 'rec', id: r.id });
      }
    }
    if (!best) {
      bestD = 10;
      for (const l of state.layers) {
        if (!state.show['gis:' + l.name]) continue;
        for (const f of l.feats) if (!hidden(l, f)) for (const line of f.lines) for (let i = 1; i < line.length; i++) {
          near(segDist(sx, sy, toScreen(...line[i - 1]), toScreen(...line[i])), { kind: 'gis', layer: l.name, i: f.i });
        }
      }
    }
    if (!best) {
      let smallest = Infinity;
      for (const l of state.layers) {
        if (!state.show['gis:' + l.name]) continue;
        for (const f of l.feats) {
          if (!hidden(l, f) && f.area < smallest && f.polys.some((p) => insidePolygon([mx, my], p))) { smallest = f.area; best = { kind: 'gis', layer: l.name, i: f.i }; }
        }
      }
    }
    state.selected = best;
    state.editing = false;
    draw();
    showInfo();
  }

  const findRecord = (type, v) => v && records.find((r) => r.type === type && String(r.number) === shapeNo(type, v));

  function showInfo() {
    const top = $plan.getBoundingClientRect().top;
    renderInfo();
    // The card sits over the bottom of the map: give it a close button
    if ($info.firstElementChild) {
      $info.firstElementChild.insertAdjacentHTML('afterbegin', '<button type="button" class="info-close" aria-label="Close">✕</button>');
      $info.querySelector('.info-close').onclick = () => { state.selected = null; state.editing = false; draw(); showInfo(); };
    }
    const shift = $plan.getBoundingClientRect().top - top;
    if (shift && !state.editing) window.scrollBy(0, shift); // keep the map where the finger is
  }
  function renderInfo() {
    const s = state.selected;
    if (!s) { $info.innerHTML = ''; return; }
    if (s.kind === 'rec') {
      const r = records.find((x) => x.id === s.id) || state.walks.find((x) => x.id === s.id);
      if (!r) { $info.innerHTML = ''; return; }
      const d = TYPES[r.type];
      $info.innerHTML = `<div class="panel plan-card"><h3>${r.type === 'hazard' ? `⚠ ${esc(recName(r.type, r))}` : `${esc(d.label)} ${esc(r.type === 'walk' ? r.number : d.prefix + r.number)}`}</h3>
        <p>${esc(r.type === 'walk' ? d.summary({ ...r, track: liveTrack(r) }) : d.summary(r) || '—')}</p>
        ${r.type === 'borehole' && !r.location?.placed ? '<p class="muted small">Position from the phone’s GPS until the surveyor’s point is in.</p>' : r.type === 'borehole' ? '<p class="muted small">Placed by hand until the surveyor’s point is in.</p>' : ''}
        ${r.type === 'testpit' ? `<p class="muted small">${r.location?.placed ? 'Placed by hand on the plan.' : `GPS position${r.location?.accuracy != null ? ` (± ${Math.round(r.location.accuracy)} m)` : ''}.`}</p>` : ''}
        <div class="row wrap"><a class="btn small" href="${ctx.href(r.type, r.id)}">Open ${esc(lowerLabel(d.label))}</a>
        ${ctx.moveRecord && ['borehole', 'testpit', 'hazard'].includes(r.type) ? `<button type="button" class="btn small" id="plan-rec-move">${icon('move')} Move</button>` : ''}</div></div>`;
      const mv = document.getElementById('plan-rec-move');
      if (mv) mv.onclick = () => startMoveRec(r);
      return;
    }
    const layer = state.layers.find((l) => l.name === s.layer);
    const f = layer?.feats.find((x) => x.i === s.i);
    if (!f) { $info.innerHTML = ''; return; }
    const p = f.props;
    const isSlot = layer.name === 'excavated_slots';
    const n = val(p, 'intervention_no');
    const intv = findRecord('intervention', n);
    const inSlot = n ? records.filter((r) => r.type === 'context' && String(r.intervention ?? '') === n) : [];

    const rows = [];
    if (f.area) rows.push(['Area', `${f.area.toFixed(2)} m²`]);
    if (f.lines.length && layer.name !== SLOPE_LAYER) {
      const len = f.lines.reduce((a, l) => a + l.slice(1).reduce((b, pt, i) => b + Math.hypot(pt[0] - l[i][0], pt[1] - l[i][1]), 0), 0);
      rows.push(['Length', `${len.toFixed(2)} m`]);
    }
    for (const [key, v] of Object.entries(p)) if (!HIDDEN_PROPS.includes(key) && v !== '' && v != null) rows.push([prettyKey(key), prettyVal(v)]);

    const links = [], missing = [], direct = isSlot && intv ? [intv] : [];
    for (const [key, type] of LINKS) {
      if (isSlot && type === 'intervention') continue;
      const rec = findRecord(type, val(p, key));
      if (rec) { direct.push(rec); links.push(`<a class="btn small" href="${ctx.href(type, rec.id)}" data-link="${esc(linkData(layer, f, key, rec))}">${icon('pencil')} ${esc(TYPES[type].label)} ${esc(TYPES[type].prefix + rec.number)}</a>`); }
      else if (bare(val(p, key)) && shapeNo(type, val(p, key))) missing.push([key, type]);
    }
    // Linked through the app's sheets, not only by the numbers on the shape: a find's or sample's
    // context, a context's intervention, trench or test pit, an intervention's trench
    const through = [], seen = new Set(direct.map((r) => r.id)), queue = [...direct];
    while (queue.length) {
      const r = queue.shift();
      const next = r.type === 'find' || r.type === 'sample' ? [['context', r.context]]
        : r.type === 'context' ? [['intervention', r.intervention], ['trench', r.trench], ['testpit', r.testPit]]
        : r.type === 'intervention' ? [['trench', r.trench]] : [];
      for (const [t, v] of next) {
        const x = v != null && String(v).trim() !== '' ? findRecord(t, String(v)) : null;
        if (x && !x.deleted && !seen.has(x.id)) { seen.add(x.id); through.push([x, r]); queue.push(x); }
      }
    }
    for (const [x, from] of through) links.push(`<a class="btn small linked" href="${ctx.href(x.type, x.id)}" title="From ${esc(lowerLabel(TYPES[from.type].label))} ${esc(TYPES[from.type].prefix + from.number)}’s sheet">↳ ${esc(TYPES[x.type].label)} ${esc(TYPES[x.type].prefix + x.number)}</a>`);
    const throughNote = through.length ? `<p class="muted small">↳ Linked through the sheets: ${through.map(([x, from]) =>
      `${esc(TYPES[x.type].label)} ${esc(TYPES[x.type].prefix + x.number)} (from ${esc(lowerLabel(TYPES[from.type].label))} ${esc(TYPES[from.type].prefix + from.number)})`).join(', ')}.</p>` : '';
    // A bulk_finds survey point: the app's bulk finds for its context under its finds type
    let bulkMissing = '';
    if (layer.name === 'bulk_finds' && bare(val(p, 'context_no')) && val(p, 'finds_type')) {
      const want = bulkShapeKey({ context_no: val(p, 'context_no'), finds_type: val(p, 'finds_type') });
      const bags = records.filter((r) => r.type === 'bulk' && bulkRecordKeys(r).includes(want));
      for (const r of bags) links.push(`<a class="btn small" href="${ctx.href('bulk', r.id)}">${icon('pencil')} ${esc(recName('bulk', r))}</a>`);
      if (!bags.length) {
        bulkMissing = recName('bulk', { context: bare(val(p, 'context_no')), material: bulkMaterialFor(val(p, 'finds_type')) });
        links.push(`<button type="button" class="btn small" id="plan-create-bulk">＋ Create bulk find</button>`);
      }
    }
    for (const [key, type] of missing) links.push(`<button type="button" class="btn small" data-create="${esc(key)}">＋ Create ${esc(lowerLabel(TYPES[type].label))} ${esc(TYPES[type].prefix + shapeNo(type, val(p, key)))}</button>`);
    const title = isSlot ? (n ? `Slot · intervention ${esc(n)}` : 'Slot (no intervention number)')
      : `${esc(layer.label)}${layer.tag && val(p, layer.tag) ? ' · ' + esc(layer.name === 'context_labels' ? bracketed(val(p, layer.tag)) : val(p, layer.tag)) : ''}`;

    const form = state.forms?.[layer.name];
    // Hachures worked out from slope lines: their top line holds the depth
    const slopeTop = ctx.cloud && layer.name === SLOPE_LAYER ? state.layers.find((l) => l.name === 'break_of_slope')?.feats.find((x) => String(x.props.fid) === String(p.fid)) : null;
    const canEdit = ctx.cloud && form?.key && p[form.key] != null && layer.name !== SLOPE_LAYER;
    if (state.editing && canEdit) return editForm(layer, f, form, title);
    const edited = p.edited_by ? `<p class="muted small">Last edited by ${esc(p.edited_by)}${p.edited_at ? ' · ' + esc(new Date(p.edited_at).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })) : ''}</p>` : '';
    $info.innerHTML = `<div class="panel plan-card">
      <h3><span class="sw" style="--c:${layer.colour}"></span>${title}</h3>
      <dl class="loc">${rows.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>
      ${edited}
      ${isSlot && intv ? `<p><strong>${esc(TYPES.intervention.summary(intv) || 'Intervention ' + n)}</strong></p>` : ''}
      ${isSlot && inSlot.length ? `<p class="muted">Contexts in this intervention: ${inSlot.map((r) => `<a class="ctx" href="${ctx.href('context', r.id)}">${esc(r.number)}</a>`).join('')}</p>` : ''}
      <div class="row wrap">
        ${isSlot && intv ? `<a class="btn small primary" href="${ctx.href('intervention', intv.id)}" data-link="${esc(linkData(layer, f, 'intervention_no', intv))}">${icon('pencil')} Intervention ${esc(n)}</a>`
          : isSlot && n ? `<button type="button" class="btn small primary" id="plan-checkout">Check out intervention ${esc(n)}</button>` : ''}
        ${canEdit ? `<button type="button" class="btn small" id="plan-edit">${icon('pencil')} Edit attributes</button>` : ''}
        ${slopeTop && state.forms?.break_of_slope ? `<button type="button" class="btn small" id="plan-slope-depth">${icon('pencil')} Edit depth</button>` : ''}
        ${slopeTop?.props.source_layer === 'Drawn in the app' ? '<button type="button" class="btn small" id="plan-slope-del">Delete slope</button>' : ''}
        ${layer.name === 'context_labels' && ctx.cloud && p.fid != null ? `<button type="button" class="btn small" id="plan-label-move">${icon('move')} Move</button><button type="button" class="btn small danger" id="plan-label-del">Delete label</button>` : ''}
        ${links.join('')}
        <button type="button" class="btn small" id="plan-zoomto">Zoom to this</button>
      </div>
      ${isSlot && !intv && n ? '<p class="muted">Intervention ' + esc(n) + ' isn’t in the register yet. Checking it out issues the number so you can record it.</p>' : ''}
      ${throughNote}
      ${bulkMissing ? `<p class="muted">Bulk find <strong>${esc(bulkMissing)}</strong> isn’t in the app yet. Tap <strong>＋ Create bulk find</strong> to add it (you can change the finds type).</p>` : ''}
      ${layer.name === 'context_labels' && missing.some(([k]) => k === 'context_no') ? `<p class="warn-text small">No context sheet for ${esc(bare(val(p, 'context_no')))} yet, so this label has no brackets ([cut] or (fill)).</p>` : ''}
      ${missing.length ? `<p class="muted">${missing.map(([k, t]) => esc(TYPES[t].label + ' ' + TYPES[t].prefix + shapeNo(t, val(p, k)))).join(', ')} ${missing.length === 1 ? 'isn’t' : 'aren’t'} in the app yet. Tap <strong>＋ Create</strong> to add ${missing.length === 1 ? 'it' : 'them'}, filled in from this shape.</p>` : ''}
    </div>`;
    const editBtn = document.getElementById('plan-edit');
    if (editBtn) editBtn.onclick = () => { state.editing = true; showInfo(); };
    const moveBtn = document.getElementById('plan-label-move');
    if (moveBtn) moveBtn.onclick = () => startPlacing({ kind: 'move', fid: p.fid });
    const slopeDel = document.getElementById('plan-slope-del');
    if (slopeDel) slopeDel.onclick = async () => {
      if (!confirm('Delete this slope (its top line, base line and hachures) from the GIS for everyone?')) return;
      slopeDel.disabled = true;
      try { await sync.slope(project, 'delete', { fid: p.fid }); await reloadSlopes(); ctx.toast?.('Slope deleted'); }
      catch (err) { slopeDel.disabled = false; ctx.toast?.(err.message, 'err'); }
    };
    const depthBtn = document.getElementById('plan-slope-depth');
    if (depthBtn) depthBtn.onclick = () => { state.selected = { kind: 'gis', layer: 'break_of_slope', i: slopeTop.i }; state.editing = true; draw(); showInfo(); };
    const delBtn = document.getElementById('plan-label-del');
    if (delBtn) delBtn.onclick = async () => {
      if (!confirm(`Delete the label ${val(p, 'context_no') || ''} from the GIS for everyone?`)) return;
      delBtn.disabled = true;
      try {
        await sync.contextLabel(project, 'delete', { fid: p.fid });
        await reloadLabels(null);
        ctx.toast?.('Label deleted');
      } catch (err) { delBtn.disabled = false; ctx.toast?.(err.message, 'err'); }
    };
    const open = async (btn, key, type) => {
      btn.disabled = true;
      const rec = await ctx.createRecord(type, shapeNo(type, val(p, key)), p, `${layer.label} ${featureName(layer, f)}`);
      rememberLink(type === 'bulk' ? '' : linkData(layer, f, key, rec)); // a bulk find doesn't edit its survey point
      location.hash = ctx.href(type, rec.id);
    };
    const btn = document.getElementById('plan-checkout');
    if (btn) btn.onclick = () => open(btn, 'intervention_no', 'intervention');
    const bulkBtn = document.getElementById('plan-create-bulk');
    if (bulkBtn) bulkBtn.onclick = () => open(bulkBtn, 'context_no', 'bulk');
    for (const b of $info.querySelectorAll('[data-create]')) b.onclick = () => open(b, b.dataset.create, LINKS.find(([k]) => k === b.dataset.create)[1]);
    document.getElementById('plan-zoomto').onclick = () => {
      zoomToFeature(f, cardHeight());
      draw();
      $plan.scrollIntoView({ block: 'nearest', behavior: glide() });
    };
  }

  // ---------- snapshot of the plan for the notebook ----------
  // The map is one SVG: copy it with every colour and line style written in (the page's stylesheet
  // doesn't travel with it), draw it onto a canvas and add a caption line.
  const SNAP_PROPS = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-linecap',
    'stroke-linejoin', 'opacity', 'font-family', 'font-size', 'font-weight', 'font-style', 'paint-order', 'text-anchor', 'dominant-baseline',
    'letter-spacing', 'visibility', 'display'];
  async function snapshot() {
    const svg = $plan.querySelector('svg');
    if (!svg || !state.view) throw new Error('Nothing on the plan to capture yet');
    const W = $plan.clientWidth, H = $plan.clientHeight;
    const copy = svg.cloneNode(true);
    copy.querySelector('.basemap')?.remove(); // drawn onto the canvas separately (an SVG image can't load them)
    const from = [svg, ...[...svg.querySelectorAll('*')].filter((el) => !el.closest('.basemap'))], to = [copy, ...copy.querySelectorAll('*')];
    from.forEach((el, i) => {
      const cs = getComputedStyle(el);
      to[i].setAttribute('style', SNAP_PROPS.map((k) => `${k}:${cs.getPropertyValue(k)}`).join(';'));
      to[i].removeAttribute('class');
    });
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    copy.setAttribute('width', W); copy.setAttribute('height', H);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }));
    try {
      const im = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('Could not capture the plan')); i.src = url; });
      const r = 2, foot = 30; // twice the screen's pixels, and a caption line under the map
      const cv = document.createElement('canvas');
      cv.width = W * r; cv.height = (H + foot) * r;
      const g = cv.getContext('2d');
      g.scale(r, r);
      const bg = getComputedStyle($plan).backgroundColor;
      g.fillStyle = !bg || /rgba\(0, 0, 0, 0\)|transparent/.test(bg) ? '#ffffff' : bg;
      g.fillRect(0, 0, W, H);
      const withOSM = await drawBasemapOnCanvas(g, svg);
      g.drawImage(im, 0, 0, W, H);
      if (withOSM) { // the licence asks for the attribution wherever the map is shown
        g.font = '11px system-ui, sans-serif'; g.textBaseline = 'bottom';
        const w = g.measureText(ATTRIBUTION).width + 10;
        g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(W - w, H - 18, w, 18);
        g.fillStyle = '#222222'; g.fillText(ATTRIBUTION, W - w + 5, H - 4);
      }
      g.fillStyle = '#ffffff'; g.fillRect(0, H, W, foot);
      g.fillStyle = '#222222'; g.font = '600 13px system-ui, sans-serif'; g.textBaseline = 'middle';
      const [e0, n1] = toMap(0, 0), [e1, n0] = toMap(W, H);
      const when = new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      g.fillText(`${project.siteCode || ''} site plan${tl ? ` as at ${dayText(tl.day)}` : ''} · ${when} · centre E ${Math.round((e0 + e1) / 2)} N ${Math.round((n0 + n1) / 2)}`, 10, H + foot / 2);
      const blob = await new Promise((resolve) => cv.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Could not capture the plan');
      // where it shows, in British National Grid (so it could be placed back on a map later)
      return { blob, meta: { extent: [e0, n0, e1, n1].map((v) => Math.round(v * 100) / 100), at: new Date().toISOString(), w: W, h: H } };
    } finally { URL.revokeObjectURL(url); }
  }
  const takeSnap = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try { const shot = await snapshot(); await ctx.snapshot(shot.blob, shot.meta); }
    catch (err) { ctx.toast?.(err.message || String(err), 'err'); }
    finally { b.disabled = false; }
  };
  document.getElementById('plan-snap').onclick = takeSnap;
  const $snapGo = document.getElementById('plan-snapbar-go');
  if ($snapGo) $snapGo.onclick = takeSnap;
  const $snapX = document.getElementById('plan-snapbar-x');
  if ($snapX) $snapX.onclick = () => ctx.snapCancel?.();

  // ---------- context labels placed from the app ----------
  const $banner = document.getElementById('plan-banner');
  function startPlacing(mode) {
    // An empty plan (a new survey with nothing on it yet): open on the project's grid reference,
    // or on the phone's position, so there is somewhere to tap
    if (!state.view) {
      const at = fromGridRef(project.ngr);
      if (at) { state.view = { cx: at.easting + 50, cy: at.northing + 50, k: 2 }; draw(); }
      else document.getElementById('plan-me').click();
    }
    state.placing = mode;
    state.pending = null;
    state.slope = null;
    if (mode.kind === 'draw') state.drawPts = mode.pts || [];
    document.getElementById('plan-banner-shapes').hidden = !(mode.kind === 'hazard' || (mode.kind === 'draw' && mode.isNew));
    document.querySelectorAll('#plan-banner-shapes [data-shape]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.shape === (mode.kind === 'draw' ? mode.shape : 'Point'))));
    document.getElementById('plan-banner-draw').hidden = mode.kind !== 'draw';
    document.getElementById('plan-draw-done').textContent = mode.slope === 'top' ? 'Next' : 'Done';
    $banner.classList.toggle('drawing', mode.kind === 'draw' || mode.kind === 'hazard');
    document.getElementById('plan-banner-msg').textContent = mode.kind === 'move' ? 'Tap the new spot'
      : mode.slope === 'top' ? '1 of 2: tap along the TOP of the slope. Tap the first point again to close a ring'
      : mode.slope === 'base' ? '2 of 2: now tap along the BASE of the slope'
      : mode.kind === 'draw' ? (mode.shape === 'Line' ? 'Tap along the line (or walk it: Here)' : 'Tap round the edge (or walk it: Here)')
      : mode.kind === 'hazard' ? 'Tap where the hazard is'
      : mode.kind === 'new' ? `Tap where the new ${lowerLabel(TYPES[mode.type].label)} is`
      : mode.kind === 'moveRec' ? `Tap where ${mode.name} is` : 'Tap where the label goes';
    $banner.hidden = false;
    $plan.classList.add('placing');
    state.selected = null; state.editing = false; showInfo(); // the card would cover the map
  }
  function stopPlacing() {
    state.placing = null;
    state.drawPts = null;
    $banner.hidden = true;
    $plan.classList.remove('placing');
  }
  document.getElementById('plan-banner-x').onclick = () => { stopPlacing(); state.pending = null; draw(); showInfo(); };
  document.getElementById('plan-label').onclick = () => (state.placing ? (stopPlacing(), draw()) : startPlacing({ kind: 'add' }));
  document.getElementById('plan-slope').onclick = () => { if (state.placing) stopPlacing(); else startPlacing({ kind: 'draw', shape: 'Line', slope: 'top' }); draw(); };
  document.getElementById('plan-hazard').onclick = () => (state.placing ? (stopPlacing(), draw()) : startPlacing({ kind: 'hazard' }));
  document.getElementById('plan-bh').onclick = () => (state.placing ? (stopPlacing(), draw()) : startPlacing({ kind: 'new', type: 'borehole' }));
  document.getElementById('plan-tp').onclick = () => (state.placing ? (stopPlacing(), draw()) : startPlacing({ kind: 'new', type: 'testpit' }));
  // Moving a record's position by hand (a borehole or hazard): from its card here, or "Place on the site plan" on its form
  const startMoveRec = (r, back = null) => startPlacing({ kind: 'moveRec', id: r.id, name: recName(r.type, r), back });
  // Sent here by a form's "Place on the site plan": go straight into placing that record
  try {
    const want = JSON.parse(sessionStorage.getItem('fw:place') || 'null');
    sessionStorage.removeItem('fw:place');
    const r = want && records.find((x) => x.id === want.id);
    if (r && want.draw) setTimeout(() => startPlacing({ kind: 'draw', shape: want.draw, id: r.id, name: recName(r.type, r), back: want.back }), 0);
    else if (r) setTimeout(() => startMoveRec(r, want.back), 0);
  } catch {}

  // The phone's copy of the layers changed: redraw and select the label (if any)
  async function reloadLabels(fid) {
    const rec = await db.get('layers', project.siteCode);
    setLayers(rec);
    if (!state.forms?.context_labels) sync.refreshSiteLayers(project, true).then((r) => { if (r?.forms) state.forms = r.forms; }).catch(() => {});
    const l = state.layers.find((x) => x.name === 'context_labels');
    const f = fid != null && l?.feats.find((x) => String(x.props.fid) === String(fid));
    if (f) state.selected = { kind: 'gis', layer: l.name, i: f.i };
    drawLayerChips(); draw(); showInfo();
  }

  // ---------- hazards drawn as a line or an area ----------
  document.querySelectorAll('#plan-banner-shapes [data-shape]').forEach((b) => {
    b.onclick = () => {
      const sh = b.dataset.shape;
      startPlacing(sh === 'Point' ? { kind: 'hazard' } : { kind: 'draw', shape: sh, isNew: true });
      draw();
    };
  });
  // Once drawing has started, the shape can't change: hide the chooser to leave more of the plan to tap on
  const drawChanged = () => { document.getElementById('plan-banner-shapes').hidden = !state.placing?.isNew || state.drawPts?.length > 0; draw(); };
  const isRing = (pts) => pts.length > 3 && pts[0].xy.join() === pts.at(-1).xy.join();
  const addVertex = (xy, acc = null) => {
    const pts = state.drawPts;
    if (state.placing.slope) {
      if (isRing(pts)) { ctx.toast?.(`The ring is closed: tap ${state.placing.slope === 'top' ? 'Next' : 'Done'}, or Undo`); return; }
      // The first point tapped again (within a fingertip) closes a ring, e.g. round a pit
      if (acc == null && pts.length > 2 && Math.hypot(xy[0] - pts[0].xy[0], xy[1] - pts[0].xy[1]) * state.view.k < 18) { xy = [...pts[0].xy]; acc = pts[0].acc; }
      if (pts.length && xy.join() === pts.at(-1).xy.join()) return;
    }
    pts.push({ xy, acc }); drawChanged();
  };
  document.getElementById('plan-draw-undo').onclick = () => {
    const m = state.placing;
    if (m?.slope === 'base' && !state.drawPts.length) startPlacing({ kind: 'draw', shape: 'Line', slope: 'top', pts: m.top }); // back to the top line
    else state.drawPts?.pop();
    drawChanged();
  };
  document.getElementById('plan-draw-gps').onclick = () => {
    if (!state.me) { document.getElementById('plan-me').click(); ctx.toast?.('Finding your position… tap Here again once it shows'); return; }
    addVertex([state.me.e, state.me.n], Math.round(state.me.acc * 10) / 10);
  };
  document.getElementById('plan-draw-done').onclick = () => finishDrawing();
  async function finishDrawing() {
    const mode = state.placing, pts = state.drawPts || [];
    const need = mode.shape === 'Line' ? 2 : 3;
    if (pts.length < need) { ctx.toast?.(`Add at least ${need} points`, 'err'); return; }
    stopPlacing();
    if (mode.slope === 'top') { startPlacing({ kind: 'draw', shape: 'Line', slope: 'base', top: pts }); draw(); return; }
    if (mode.slope === 'base') { slopeForm(mode.top, pts); return; }
    const coords = pts.map((p) => p.xy.map((v) => Math.round(v * 100) / 100));
    const accs = pts.map((p) => p.acc).filter((a) => a != null);
    const outline = { coords, accuracy: accs.length ? Math.max(...accs) : null };
    // The record's position: the middle of the area, or halfway along the line
    let mid;
    if (mode.shape === 'Area') mid = centroid([coords]);
    else {
      const segs = coords.slice(1).map((p, i) => Math.hypot(p[0] - coords[i][0], p[1] - coords[i][1]));
      let half = segs.reduce((a, b) => a + b, 0) / 2, i = 0;
      while (i < segs.length - 1 && half > segs[i]) half -= segs[i++];
      const t = segs[i] ? half / segs[i] : 0;
      mid = [coords[i][0] + (coords[i + 1][0] - coords[i][0]) * t, coords[i][1] + (coords[i + 1][1] - coords[i][1]) * t];
    }
    const [lat, lon] = bngToWgs84(...mid);
    const loc = { easting: Math.round(mid[0] * 100) / 100, northing: Math.round(mid[1] * 100) / 100, lat, lon, gridRef: toGridRef(...mid),
      accuracy: outline.accuracy, at: new Date().toISOString(), placed: accs.length < pts.length };
    if (mode.isNew) {
      try {
        sessionStorage.setItem('fw:prefill', JSON.stringify({ type: 'hazard', fields: { location: loc, shape: mode.shape, outline, status: 'Active' } }));
        sessionStorage.setItem('fw:back', window.location.hash);
      } catch {}
      window.location.hash = ctx.href('hazard', 'new');
      return;
    }
    const r = records.find((x) => x.id === mode.id);
    if (!r || !ctx.moveRecord) return;
    await ctx.moveRecord(r, loc, { shape: mode.shape, outline });
    pointsFrom();
    state.selected = { kind: 'rec', id: r.id };
    drawLayerChips(); draw(); showInfo();
    ctx.toast?.(`${recName(r.type, r)}: ${mode.shape.toLowerCase()} saved`);
    if (mode.back) window.location.hash = mode.back;
  }

  // Draw slope: both lines are drawn, now its depth, then save
  function slopeForm(top, base) {
    state.slope = { top, base };
    draw();
    $info.innerHTML = `<form class="panel plan-card plan-edit" id="slope-form" novalidate>
      <button type="button" class="info-close" aria-label="Cancel">✕</button>
      <h3>New slope</h3>
      <div class="field"><label for="slope-depth">Depth, top to base (m)</label>
        <input id="slope-depth" type="text" inputmode="decimal" autocomplete="off" placeholder="e.g. 0.45"></div>
      <p class="muted small">Measured straight down with a tape or level. It sets steep, moderate or gentle. Leave it empty if you don’t know.</p>
      <p class="err-msg" id="slope-err" hidden></p>
      <div class="row wrap"><button type="submit" class="btn primary" id="slope-save">Save to GIS</button>
        <button type="button" class="btn" id="slope-back">Change the base line</button>
        <button type="button" class="btn" id="slope-cancel">Cancel</button></div>
    </form>`;
    const $f = document.getElementById('slope-form'), $err = document.getElementById('slope-err'), $save = document.getElementById('slope-save');
    const cancel = () => { state.slope = null; $info.innerHTML = ''; draw(); };
    $f.querySelector('.info-close').onclick = document.getElementById('slope-cancel').onclick = cancel;
    document.getElementById('slope-back').onclick = () => { startPlacing({ kind: 'draw', shape: 'Line', slope: 'base', top, pts: base }); draw(); };
    document.getElementById('slope-depth').focus({ preventScroll: true });
    $f.onsubmit = async (e) => {
      e.preventDefault();
      const typed = document.getElementById('slope-depth').value.trim().replace(',', '.').replace(/\s*m$/i, '');
      const depth = typed === '' ? null : Number(typed);
      const fail = (msg) => { $err.textContent = msg; $err.hidden = false; $save.disabled = false; $save.textContent = 'Save to GIS'; };
      if (depth != null && !(depth > 0 && depth <= 100)) return fail('Type the depth in metres, e.g. 0.45, or leave it empty');
      $save.disabled = true; $save.textContent = 'Saving…'; $err.hidden = true;
      const xy = (pts) => pts.map((q) => q.xy.map((v) => Math.round(v * 1000) / 1000));
      const method = [...top, ...base].every((q) => q.acc != null) ? 'GNSS (handheld)' : 'Digitised from a plan';
      try {
        const fid = await sync.slope(project, 'add', { top: xy(top), base: xy(base), depth, method });
        state.slope = null;
        await reloadSlopes(fid);
        ctx.toast?.('Slope saved to GIS');
      } catch (err) { fail(err.message); }
    };
  }
  // The slope lines or their hachures changed: redraw, and select the slope (if any)
  async function reloadSlopes(fid = null) {
    setLayers(await db.get('layers', project.siteCode));
    if (!state.forms?.break_of_slope || !state.layers.some((x) => x.name === SLOPE_LAYER)) sync.refreshSiteLayers(project, true).then((r) => { if (r?.forms) state.forms = r.forms; }).catch(() => {});
    const f = fid != null && state.layers.find((x) => x.name === SLOPE_LAYER)?.feats.find((x) => String(x.props.fid) === String(fid));
    state.selected = f ? { kind: 'gis', layer: SLOPE_LAYER, i: f.i } : null;
    drawLayerChips(); draw(); showInfo();
  }

  async function placeAt([x, y]) {
    const mode = state.placing;
    if (mode.kind === 'draw') { addVertex([x, y]); return; }
    stopPlacing();
    const [lat, lon] = bngToWgs84(x, y);
    // A position placed by hand: no GPS accuracy, marked as placed on the site plan
    const loc = { easting: Math.round(x * 100) / 100, northing: Math.round(y * 100) / 100, lat, lon, gridRef: toGridRef(x, y), accuracy: null, at: new Date().toISOString(), placed: true };
    if (mode.kind === 'hazard' || mode.kind === 'new') { // a new record at the spot tapped (the form opens filled in)
      const type = mode.type || 'hazard';
      try {
        sessionStorage.setItem('fw:prefill', JSON.stringify({ type, fields: { location: loc, ...(type === 'hazard' ? { status: 'Active' } : {}) } }));
        sessionStorage.setItem('fw:back', window.location.hash);
      } catch {}
      window.location.hash = ctx.href(type, 'new');
      return;
    }
    if (mode.kind === 'moveRec') {
      const r = records.find((x) => x.id === mode.id);
      if (!r || !ctx.moveRecord) return;
      await ctx.moveRecord(r, loc);
      pointsFrom();
      state.selected = { kind: 'rec', id: r.id };
      drawLayerChips(); draw(); showInfo();
      ctx.toast?.(`${recName(r.type, r)} placed at ${loc.gridRef}`);
      if (mode.back) window.location.hash = mode.back;
      return;
    }
    if (mode.kind === 'move') {
      try {
        const saved = await sync.contextLabel(project, 'move', { fid: mode.fid, x, y });
        await reloadLabels(saved.props.fid);
        ctx.toast?.('Label moved · saved to GIS');
      } catch (err) { ctx.toast?.(err.message, 'err'); }
      return;
    }
    state.pending = [x, y];
    draw();
    const nums = [...new Set(records.filter((r) => r.type === 'context').map((r) => String(r.number)))].sort((a, b) => parseFloat(a) - parseFloat(b));
    $info.innerHTML = `<form class="panel plan-card plan-edit" id="label-form" novalidate>
      <button type="button" class="info-close" aria-label="Cancel">✕</button>
      <h3>New context label</h3>
      <div class="field"><label for="label-no">Context no.</label>
        <input id="label-no" type="text" inputmode="numeric" list="label-ctx" autocomplete="off" required>
        <datalist id="label-ctx">${nums.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist></div>
      <div id="label-sheet" aria-live="polite"></div>
      <p class="muted small">Saves straight to the GIS (needs signal), so it shows in QGIS and QField too. Tap ✥ Move on the label to adjust it later.</p>
      <p class="err-msg" id="label-err" hidden></p>
      <div class="row wrap"><button type="button" class="btn primary" id="label-create" hidden>Save and create the context sheet</button>
        <button type="submit" class="btn primary" id="label-save">Save to GIS</button>
        <button type="button" class="btn" id="label-again">Pick another spot</button>
        <button type="button" class="btn" id="label-cancel">Cancel</button></div>
    </form>`;
    const $f = document.getElementById('label-form'), $no = document.getElementById('label-no'), $err = document.getElementById('label-err');
    const cancel = () => { state.pending = null; $info.innerHTML = ''; draw(); };
    $f.querySelector('.info-close').onclick = cancel;
    document.getElementById('label-cancel').onclick = cancel;
    document.getElementById('label-again').onclick = () => { state.pending = null; draw(); startPlacing({ kind: 'add' }); $info.innerHTML = ''; };
    // Whether the context has a sheet: its brackets come from the sheet; none yet, offer to make one
    const $sheet = document.getElementById('label-sheet'), $create = document.getElementById('label-create'), $save = document.getElementById('label-save');
    const showSheet = () => {
      const n = bare($no.value);
      const c = n && contextSheet(n);
      $create.hidden = !n || !!c;
      $save.textContent = n && !c ? 'Save label only' : 'Save to GIS';
      $save.classList.toggle('primary', !n || !!c);
      $sheet.innerHTML = !n ? ''
        : c ? `<p class="small">Context sheet ${esc(bracketed(n))}: <strong>${esc(c.contextType || 'type not set')}</strong>${c.description ? ` · ${esc(String(c.description).slice(0, 60))}` : ''}. The label shows as <strong>${esc(bracketed(n))}</strong>.</p>`
        : `<p class="small warn-text">No context sheet for ${esc(n)} yet, so the label can’t be given its brackets ([cut] or (fill)). Create the sheet now, or save the label and make the sheet later.</p>`;
    };
    $no.addEventListener('input', showSheet);
    $no.focus();
    const save = async (createSheet) => {
      const n = $no.value.trim();
      if (!n) { $err.textContent = 'Type the context number'; $err.hidden = false; return $no.focus(); }
      const btn = createSheet ? $create : $save, was = btn.textContent;
      $create.disabled = $save.disabled = true; btn.textContent = 'Saving…'; $err.hidden = true;
      try {
        const saved = await sync.contextLabel(project, 'add', { contextNo: n, x: state.pending[0], y: state.pending[1] });
        state.pending = null;
        if (createSheet) { // make the context sheet (as ＋ Create context on a label's card does) and open it
          const rec = await ctx.createRecord('context', bare(n), saved.props || { context_no: n }, `Context labels ${n}`);
          ctx.toast?.(`Label ${n} saved to GIS · now fill in context ${bare(n)}`);
          location.hash = ctx.href('context', rec.id);
          return;
        }
        await reloadLabels(saved.props.fid);
        ctx.toast?.(`Label ${n} saved to GIS${contextSheet(n) ? '' : ' · no context sheet for ' + bare(n) + ' yet'}`);
      } catch (err) {
        $err.textContent = err.message; $err.hidden = false;
        $create.disabled = $save.disabled = false; btn.textContent = was;
      }
    };
    $f.onsubmit = (e) => { e.preventDefault(); save(false); };
    $create.onclick = () => save(true);
  }

  // below = pixels covered at the bottom of the map (the feature card): fit the shape into the part still showing
  function zoomToFeature(f, below = 0) {
    const W = $plan.clientWidth, H = $plan.clientHeight, b = f.bbox;
    below = Math.min(Math.max(below, 0), H * 0.6);
    const w = Math.max(b[2] - b[0], 4), h = Math.max(b[3] - b[1], 4);
    const k = clampK(Math.min((W - 80) / w, (H - below - 80) / h, 80));
    state.view = { cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2 - below / 2 / k, k };
  }
  const cardHeight = () => ($info.offsetParent ? $info.offsetHeight + 8 : 0);

  // A readable name for each feature in the "Find" list
  const KIND_COLS = ['level_type', 'line_type', 'finds_type', 'sample_type', 'plan_type', 'slope_type', 'hachure_type', 'drawing_type', 'trench_no'];
  function featureName(l, f) {
    const p = f.props;
    let main = '';
    if (l.name === 'excavated_slots') main = val(p, 'intervention_no') ? `Intervention ${val(p, 'intervention_no')}` : '';
    if (!main && l.style?.label) { const t = evalLabel(l.style.label, p); if (t) main = t; }
    if (!main && l.tag && val(p, l.tag)) main = l.tag === 'height' && !isNaN(val(p, l.tag)) ? `${Number(val(p, l.tag)).toFixed(2)} m` : val(p, l.tag);
    const extra = KIND_COLS.map((c) => val(p, c) && (c === 'trench_no' ? `Tr ${val(p, c)}` : val(p, c))).filter((x) => x && !main.includes(x)).slice(0, 2);
    const key = p.fid ?? p.id ?? f.i + 1;
    return [main || `Feature ${key}`, ...extra].join(' · ');
  }
  function fillFeatures(key) {
    const [kind, name] = [key.slice(0, 3), key.slice(4)];
    let opts = [];
    if (kind === 'gis') {
      const l = state.layers.find((x) => x.name === name);
      if (!l) { $feat.hidden = true; return; }
      opts = l.feats.filter((f) => !hiddenByStyle(l, f)).map((f) => [`gis:${l.name}:${f.i}`, featureName(l, f)]);
    } else {
      opts = state.points.filter((r) => r.type === name).map((r) => [`rec:${r.id}`, [TYPES[name].prefix + r.number, TYPES[name].summary(r)].filter(Boolean).join(' · ')]);
    }
    const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    opts.sort((a, b) => coll.compare(a[1], b[1]));
    $feat.innerHTML = `<option value="">All ${opts.length} — choose one to zoom to it…</option>` +
      opts.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
    $feat.hidden = false;
  }

  // ---------- edit a QGIS feature's attributes ----------
  function editForm(layer, f, form, title) {
    const p = f.props;
    const cols = form.columns.filter((c) => !HIDDEN_PROPS.includes(c.name) && c.widget !== 'Hidden');
    const input = (c) => {
      const id = 'ga-' + c.name;
      const v = p[c.name];
      const label = c.alias || prettyKey(c.name);
      if (!c.edit || READ_ONLY.includes(c.name)) {
        return `<div class="field"><label>${esc(label)}</label><div class="ro">${esc(v == null || v === '' ? '—' : prettyVal(v))}</div></div>`;
      }
      let ctl;
      if (c.options?.length) {
        const opts = c.options.some((o) => o.value === String(v ?? '')) || v == null || v === '' ? c.options : [{ value: String(v), label: String(v) }, ...c.options];
        ctl = `<select id="${id}" name="${esc(c.name)}"><option value=""></option>${opts.map((o) => `<option value="${esc(o.value)}"${String(v ?? '') === o.value ? ' selected' : ''}>${esc(o.label || o.value)}</option>`).join('')}</select>`;
      } else if (c.type === 'boolean') {
        ctl = `<select id="${id}" name="${esc(c.name)}"><option value=""></option><option value="true"${v === true ? ' selected' : ''}>Yes</option><option value="false"${v === false ? ' selected' : ''}>No</option></select>`;
      } else {
        const type = c.type === 'number' ? 'number" step="any' : c.type === 'date' ? 'date' : c.type === 'datetime' ? 'datetime-local' : 'text';
        const val = v == null ? '' : c.type === 'datetime' ? String(v).slice(0, 16) : c.type === 'date' ? String(v).slice(0, 10) : String(v);
        ctl = `<input id="${id}" name="${esc(c.name)}" type="${type}" value="${esc(val)}"${c.type === 'number' ? ' inputmode="decimal"' : ''}>`;
      }
      return `<div class="field"><label for="${id}">${esc(label)}</label>${ctl}</div>`;
    };
    $info.innerHTML = `<form class="panel plan-card plan-edit" id="plan-edit-form" novalidate>
      <h3><span class="sw" style="--c:${layer.colour}"></span>Edit ${title}</h3>
      <p class="muted small">Changes save straight to the GIS database (needs signal) and are stamped with your name.</p>
      ${cols.map(input).join('')}
      <p class="err-msg" id="plan-edit-err" hidden></p>
      <div class="row wrap">
        <button type="submit" class="btn primary">Save to GIS</button>
        <button type="button" class="btn" id="plan-edit-cancel">Cancel</button>
      </div>
    </form>`;
    const $form = document.getElementById('plan-edit-form');
    const $err = document.getElementById('plan-edit-err');
    document.getElementById('plan-edit-cancel').onclick = () => { state.editing = false; showInfo(); };
    $form.onsubmit = async (e) => {
      e.preventDefault();
      const changes = {};
      for (const c of cols) {
        const el = $form.elements.namedItem(c.name);
        if (!el || !el.name) continue;
        let nv = el.value.trim() === '' ? null : el.value.trim();
        if (nv != null && c.type === 'number') {
          if (isNaN(Number(nv))) { $err.textContent = `${c.alias || prettyKey(c.name)} must be a number`; $err.hidden = false; el.focus(); return; }
          nv = Number(nv);
        }
        if (nv != null && c.type === 'boolean') nv = nv === 'true';
        const ov = p[c.name] ?? null;
        const same = c.type === 'datetime' ? String(ov ?? '').slice(0, 16) === String(nv ?? '')
          : c.type === 'date' ? String(ov ?? '').slice(0, 10) === String(nv ?? '')
          : String(ov ?? '') === String(nv ?? '');
        if (!same) changes[c.name] = nv;
      }
      if (!Object.keys(changes).length) { state.editing = false; showInfo(); return; }
      const btn = $form.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Saving…'; $err.hidden = true;
      try {
        const saved = await sync.updateGisFeature(project, layer.name, p[form.key], changes);
        f.props = saved;
        if (layer.name === 'break_of_slope') { // the database has redrawn its hachures
          state.editing = false;
          await sync.refreshSiteLayers(project, true);
          await reloadSlopes(saved.fid);
          ctx.toast?.('Saved to GIS');
          return;
        }
        // A number typed here that has no app record yet: create the record
        const made = [], madeIds = new Set();
        for (const [key, type] of LINKS) {
          if (!(key in changes) || !bare(val(saved, key)) || !shapeNo(type, val(saved, key)) || findRecord(type, val(saved, key))) continue;
          const rec = await ctx.createRecord(type, shapeNo(type, val(saved, key)), saved, `${layer.label} ${featureName(layer, f)}`);
          madeIds.add(rec.id);
          made.push(`${lowerLabel(TYPES[type].label)} ${TYPES[type].prefix}${rec.number}`);
        }
        // Records this shape already points at: copy the edited values across
        const updated = [];
        for (const [key, type] of LINKS) {
          const rec = findRecord(type, val(saved, key));
          if (!rec || madeIds.has(rec.id)) continue;
          if (await ctx.updateRecord(rec, shapeFields(type, saved, Object.keys(changes)))) updated.push(`${lowerLabel(TYPES[type].label)} ${TYPES[type].prefix}${rec.number}`);
        }
        f.sym = symbolFor(layer.style, saved); // a changed category may change its look
        state.editing = false;
        if ($goto.value) { const keep = $feat.value; fillFeatures($goto.value); $feat.value = keep; }
        draw(); showInfo();
        ctx.toast?.(`Saved to GIS · ${Object.keys(changes).length} change${Object.keys(changes).length === 1 ? '' : 's'}${made.length ? ` · created ${made.join(', ')}` : ''}${updated.length ? ` · updated ${updated.join(', ')}` : ''}`);
      } catch (err) {
        $err.textContent = err.message; $err.hidden = false;
        btn.disabled = false; btn.textContent = 'Save to GIS';
      }
    };
    $info.scrollIntoView({ block: 'nearest', behavior: glide() });
  }

  // Which shape a record was opened from, so renumbering the record updates that shape
  function linkData(layer, f, column, rec) {
    const keyCol = state.forms?.[layer.name]?.key || 'fid';
    if (f.props[keyCol] == null) return '';
    const v = val(f.props, column);
    return JSON.stringify({ recordId: rec.id, layer: layer.name, key: String(f.props[keyCol]), column,
      prefixed: /^[A-Za-z]/.test(v), label: `${layer.label} ${featureName(layer, f)}` });
  }
  const rememberLink = (json) => { try { json ? sessionStorage.setItem('fw:link', json) : sessionStorage.removeItem('fw:link'); sessionStorage.setItem('fw:back', ctx.backHash || `#/p/${project.id}/plan`); } catch {} };
  // Links from the Site plan to app records come back here afterwards
  $info.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#/p/"]');
    if (a) rememberLink(a.dataset.link || '');
  });

  // ---------- pan and zoom (mouse, touch, pinch, buttons) ----------
  let frame = 0;
  const requestDraw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); }); };
  const zoomAt = (sx, sy, factor) => {
    if (!state.view) return;
    const before = toMap(sx, sy);
    state.view.k = clampK(state.view.k * factor);
    const after = toMap(sx, sy);
    state.view.cx += before[0] - after[0];
    state.view.cy += before[1] - after[1];
    requestDraw();
  };
  const pos = (e) => { const b = $plan.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const pointers = new Map();
  let moved = false, last = null, pinch = null;
  $plan.addEventListener('pointerdown', (e) => {
    $plan.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, pos(e));
    moved = false;
    last = pos(e);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: state.view?.k, mid: toMap((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) };
    }
  });
  $plan.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId) || !state.view) return;
    const [ex, ey] = pos(e);
    pointers.set(e.pointerId, [ex, ey]);
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      state.view.k = clampK(pinch.k * (d / pinch.d));
      const [mx, my] = toMap((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      state.view.cx += pinch.mid[0] - mx;
      state.view.cy += pinch.mid[1] - my;
      moved = true;
    } else if (pointers.size === 1) {
      const dx = ex - last[0], dy = ey - last[1];
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      state.view.cx -= dx / state.view.k;
      state.view.cy += dy / state.view.k;
      last = [ex, ey];
    }
    requestDraw();
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!pointers.size && !moved) (state.placing ? placeAt(toMap(...pos(e))) : select(...pos(e)));
  };
  $plan.addEventListener('pointerup', end);
  $plan.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); pinch = null; });
  $plan.addEventListener('wheel', (e) => {
    if (!state.view) return;
    e.preventDefault();
    zoomAt(...pos(e), Math.pow(1.0015, -e.deltaY));
  }, { passive: false });
  $plan.addEventListener('keydown', (e) => {
    if (e.key === '+' || e.key === '=') zoomAt($plan.clientWidth / 2, $plan.clientHeight / 2, 2);
    else if (e.key === '-') zoomAt($plan.clientWidth / 2, $plan.clientHeight / 2, 0.5);
  });

  // ---------- buttons ----------
  document.getElementById('plan-in').onclick = () => zoomAt($plan.clientWidth / 2, $plan.clientHeight / 2, 2);
  document.getElementById('plan-out').onclick = () => zoomAt($plan.clientWidth / 2, $plan.clientHeight / 2, 0.5);
  document.getElementById('plan-fit').onclick = () => fit();
  document.getElementById('plan-qgis').onchange = (e) => {
    state.qgis = e.target.checked;
    e.target.closest('.chip').classList.toggle('on', state.qgis);
    applyColours(); drawLayerChips(); draw(); showInfo();
  };
  // OpenStreetMap background: on or off for every map on this phone
  document.getElementById('plan-osm').onchange = (e) => {
    setBasemap(e.target.checked);
    e.target.closest('.chip').classList.toggle('on', e.target.checked);
    document.getElementById('plan-attrib').hidden = !e.target.checked;
    draw();
  };
  $goto.onchange = () => {
    const key = $goto.value;
    if (!key) { $feat.hidden = true; return; }
    if (!state.show[key]) { state.show[key] = true; drawLayerChips(); }
    fillFeatures(key);
    fit([key]);
  };
  $feat.onchange = () => {
    const [kind, ...rest] = $feat.value.split(':');
    if (!kind) return fit([$goto.value]);
    if (kind === 'rec') {
      const r = records.find((x) => x.id === rest.join(':'));
      if (!r) return;
      state.view = { cx: r.location.easting, cy: r.location.northing, k: clampK(Math.max(state.view?.k || 0, 20)) };
      state.selected = { kind: 'rec', id: r.id };
    } else {
      const [layerName, i] = [rest.slice(0, -1).join(':'), Number(rest[rest.length - 1])];
      const f = state.layers.find((l) => l.name === layerName)?.feats.find((x) => x.i === i);
      if (!f) return;
      zoomToFeature(f);
      state.selected = { kind: 'gis', layer: layerName, i };
    }
    state.editing = false;
    draw(); showInfo();
  };
  let watch = null;
  document.getElementById('plan-me').onclick = (e) => {
    if (!navigator.geolocation) return;
    const btn = e.currentTarget;
    btn.innerHTML = `${icon('pin')} Finding you…`;
    if (watch != null) navigator.geolocation.clearWatch(watch);
    let first = true;
    watch = navigator.geolocation.watchPosition((p) => {
      const { easting, northing } = wgs84ToBNG(p.coords.latitude, p.coords.longitude);
      state.me = { e: easting, n: northing, acc: p.coords.accuracy };
      monuments.notePosition(project, state.me, 'plan');
      btn.innerHTML = `${icon('pin')} ± ${Math.round(p.coords.accuracy)} m`;
      if (first) {
        first = false;
        if (!state.view) state.view = { cx: easting, cy: northing, k: 8 };
        else { state.view.cx = easting; state.view.cy = northing; }
      }
      requestDraw();
    }, () => { btn.innerHTML = `${icon('pin')} No GPS fix`; }, { enableHighAccuracy: true, maximumAge: 5000 });
  };
  const refreshBtn = document.getElementById('plan-refresh');
  refreshBtn.onclick = async () => {
    refreshBtn.disabled = true;
    refreshBtn.textContent = 'Updating…';
    const rec = await sync.refreshSiteLayers(project, true);
    setLayers(rec);
    refreshBtn.disabled = false;
    refreshBtn.textContent = '↻ Update layers';
    drawLayerChips(); drawStatus(); showInfo();
    if (inForm) goHome(); else fit();
  };

  // ---------- timeline: the plan and records day by day (js/timeline.js) ----------
  function timelineData() {
    return buildTimeline(records, state.layers.flatMap((l) => l.feats.filter((f) => !hiddenByStyle(l, f)).map((f) => ({ key: f, layer: l.name, props: f.props }))));
  }
  document.getElementById('plan-timeline').onclick = () => {
    const data = timelineData(), days = data.shapeDay;
    if (!data.steps.length) { ctx.toast?.('Nothing on this project has a date yet, so there is no timeline to play'); return; }
    if (state.placing) stopPlacing();
    openSheet(false);
    state.selected = null; state.editing = false; showInfo();
    tl = { day: '', days, recs: data.recDay, player: null };
    const wrap = $plan.closest('.plan-wrap');
    const player = openTimeline({ host: wrap, wrap, data, onDay: (day) => {
      tl.day = day;
      // A shape that isn't there yet can't stay selected
      const s = state.selected, r = s?.kind === 'rec' && records.find((x) => x.id === s.id);
      const f = s?.kind === 'gis' && state.layers.find((l) => l.name === s.layer)?.feats.find((x) => x.i === s.i);
      if (!state.editing && ((r && laterRec(r)) || (f && later(days.get(f))))) { state.selected = null; showInfo(); }
      draw();
    }, onClose: () => { tl = null; if ($plan.isConnected) draw(); } });
    if (tl) tl.player = player;
  };

  // Stop GPS when leaving the tab
  const offWalk = walk.onWalk(() => {
    const n = state.walks.length;
    syncLive();
    if (state.walks.length !== n) drawLayerChips();
    if (state.view) requestDraw();
  });
  const stop = () => { if (watch != null) navigator.geolocation.clearWatch(watch); monuments.clearPosition('plan'); offWalk(); tl?.player?.close(); window.removeEventListener('hashchange', stop); };
  window.addEventListener('hashchange', stop);

  const planObserver = new ResizeObserver(() => (state.view ? requestDraw() : goHome()));
  planObserver.observe($plan);

  drawLayerChips();
  drawStatus();
  if (saved?.view) { state.view = saved.view; state.selected = saved.selected; draw(); showInfo(); } else goHome();

  // Where the plan opens: on the record it was opened for, or else everything. In a form, homeView is kept
  // to tell whether anyone has moved the map since.
  function goHome() {
    if (!focusOn()) fit();
    homeView = JSON.stringify(state.view);
  }

  // Opened from a record (e.g. a trench form): zoom to its shape, or else to
  // everything tagged with it (levels, slots… with that trench number)
  function focusOn() {
    if (focus?.match) return focusShapes();
    if (!focus || !bare(focus.value)) return false;
    const match = (f) => bare(val(f.props, focus.column)) === bare(focus.value);
    const l = state.layers.find((x) => x.name === focus.layer);
    const f = l?.feats.find(match);
    if (f) {
      if (!$plan.clientWidth) return false;
      zoomToFeature(f);
      state.selected = { kind: 'gis', layer: l.name, i: f.i };
      draw(); showInfo();
      return true;
    }
    let b = null;
    for (const x of state.layers) for (const g of x.feats) if (match(g)) b = b ? [Math.min(b[0], g.bbox[0]), Math.min(b[1], g.bbox[1]), Math.max(b[2], g.bbox[2]), Math.max(b[3], g.bbox[3])] : [...g.bbox];
    if (!b) return false;
    zoomToFeature({ bbox: b });
    draw();
    return true;
  }

  // Opened from a record's "Show on the map": every shape that is that record (focus.match(layer, props)).
  // One shape → zoom to it and select it; several (a context on slots and labels) → fit them all, select the first.
  function focusShapes() {
    if (!$plan.clientWidth) return false;
    const hits = [];
    for (const l of state.layers) for (const f of l.feats) if (focus.match(l.name, f.props)) hits.push([l, f]);
    if (!hits.length) return false;
    for (const [l] of hits) state.show['gis:' + l.name] = true; // a switched-off layer would hide the very shape
    const b = hits.reduce((a, [, f]) => (a ? [Math.min(a[0], f.bbox[0]), Math.min(a[1], f.bbox[1]), Math.max(a[2], f.bbox[2]), Math.max(a[3], f.bbox[3])] : [...f.bbox]), null);
    state.selected = { kind: 'gis', layer: hits[0][0].name, i: hits[0][1].i };
    drawLayerChips(); showInfo();
    zoomToFeature({ bbox: b }, cardHeight()); // after the card is up, so the shape lands above it
    draw(); remember();
    return true;
  }

  // Fetch the latest layers in the background (if online and due)
  if (ctx.cloud && navigator.onLine) {
    sync.refreshSiteLayers(project).then((rec) => {
      if (rec && rec.fetched !== state.layerInfo?.fetched) {
        const hadView = !!state.view && nFeats();
        setLayers(rec);
        drawLayerChips(); drawStatus(); showInfo();
        // New shapes: a form's plan goes to its trench, unless the map has been moved by hand
        hadView && !(inForm && JSON.stringify(state.view) === homeView) ? draw() : goHome();
      }
    }).catch(() => {});
  }
}
