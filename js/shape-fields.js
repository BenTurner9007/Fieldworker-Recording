// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Which QGIS shape attributes (gis schema columns) fill which app record fields.
// Used when the Site plan creates a record from a shape, and when a shape's
// attributes are edited so the linked app record stays the same.
import { TYPES, bulkMaterialFor, bulkSurveyType } from './schema.js';
import { gcpParts } from './photogrammetry.js';

const bare = (v) => String(v ?? '').trim().replace(/^[[(]\s*|\s*[\])]$/g, '').replace(/^[A-Za-z]+\s*/, ''); // "[1000]" / "(1001)" too
// Drawing points are surveyed as drawing.point ("3.1", "3.2"…): the drawing is the
// part before the last dot. A register number on a shape, for that record type.
const POINTED = /^(.*\d)\.(\d+)$/;
export const recordNo = (type, v) => (type === 'drawing' ? bare(v).replace(POINTED, '$1') : bare(v));
/** The register number a shape's column gives for a record type. As recordNo, but control points are
 *  model.point (1.2 is on model 1), and site control such as GCP1 belongs to no model: ''. */
export const shapeNo = (type, v) => (type === 'photomodel' ? gcpParts(v)?.model || '' : recordNo(type, v));
const pointSuffix = (type, v) => (type === 'photomodel' ? `.${gcpParts(v)?.p}` : type === 'drawing' ? (bare(v).match(POINTED)?.[2] ? '.' + bare(v).match(POINTED)[2] : '') : '');

// column → { field, types, kind }  (kind: ref = strip "SF"/"S" prefixes, number, height = a number where 0 means
// none (QField saves 0 without a height), pick = match a dropdown option)
const MAP = [
  { col: 'trench_no', field: 'trench' },
  { col: 'intervention_no', field: 'intervention', kind: 'ref' },
  { col: 'feature_no', field: 'feature', kind: 'ref', types: ['intervention', 'context'] },
  { col: 'context_no', field: 'context', kind: 'ref', types: ['find', 'sample', 'bulk'] },
  { col: 'height', field: 'levelZ', kind: 'height', types: ['sample', 'find'] },
  { col: 'bag_count', field: 'bags', kind: 'number', types: ['bulk'] },
  { col: 'finds_type', field: 'material', kind: 'pick', else: 'objectType', types: ['find'] },
  { col: 'finds_type', field: 'material', kind: 'bulk', types: ['bulk'] },
  { col: 'sample_type', field: 'sampleType', kind: 'pick', else: 'purpose', types: ['sample'] },
  { col: 'bucket_count', field: 'containers', kind: 'number', types: ['sample'] },
  { col: 'sheet_no', field: 'sheet', types: ['drawing'] },
  { col: 'drawing_type', field: 'drawingType', kind: 'pick', types: ['drawing'] },
  { col: 'archaeology_present', field: 'archaeologyPresent', kind: 'pick', types: ['trench'] },
  { col: 'archaeology_recorded', field: 'archaeologyRecorded', kind: 'pick', types: ['trench'] },
  { col: 'backfilled', field: 'backfilled', kind: 'pick', types: ['trench'] },
  { col: 'notes', field: 'notes', types: ['trench'] },
];

// "Lithic" → "Flint / Lithic", "bulk" → "Bulk (environmental)"
function pick(options, v) {
  const s = v.toLowerCase();
  return options.find((o) => o.toLowerCase() === s)
    || options.find((o) => o.toLowerCase().split(/[^a-z]+/).includes(s))
    || options.find((o) => s.length > 2 && o.toLowerCase().startsWith(s));
}

/**
 * App field values for a record of `type`, taken from a shape's attributes.
 * cols: only look at these columns (e.g. the ones just edited); null = all.
 * A cleared column gives '' so the record is cleared too.
 */
export function shapeFields(type, props, cols = null) {
  const def = TYPES[type];
  if (!def) return {};
  const out = {};
  for (const m of MAP) {
    if (m.types && !m.types.includes(type)) continue;
    if (m.field === type) continue; // a context's own number isn't a field
    if (cols && !cols.includes(m.col)) continue;
    if (!(m.col in props) && !cols) continue;
    const field = def.fields.find((f) => f.key === m.field);
    if (!field) continue;
    const raw = props[m.col] == null ? '' : String(props[m.col]).trim();
    if (!raw) { if (cols) out[m.field] = ''; continue; }
    if (m.kind === 'ref') out[m.field] = bare(raw);
    else if (m.kind === 'bulk') out[m.field] = bulkMaterialFor(raw);
    else if (m.kind === 'number') { if (!isNaN(Number(raw))) out[m.field] = Number(raw); }
    else if (m.kind === 'height') { if (!isNaN(Number(raw)) && Number(raw) !== 0) out[m.field] = Number(raw); else if (cols) out[m.field] = ''; }
    else if (m.kind === 'pick') {
      const hit = pick(field.options || [], raw);
      if (hit) out[m.field] = hit;
      else {
        if (cols) out[m.field] = ''; // the old dropdown choice no longer applies
        if (m.else && def.fields.some((f) => f.key === m.else)) out[m.else] = raw;
      }
    } else out[m.field] = raw;
  }
  return out;
}

// ---------- the other way: an app record was edited → update its shapes ----------

// The column on a shape that holds each record type's number
export const OWN_COLUMN = { trench: 'trench_no', context: 'context_no', intervention: 'intervention_no', find: 'find_no', sample: 'sample_no', drawing: 'drawing_no', borehole: 'borehole_no', photomodel: 'point_no' };
// A shape's "identity": e.g. a slot IS intervention 1, a small find IS SF7. A
// context record that merely touches that shape must never renumber it.
const IDENTITY = ['find_no', 'sample_no', 'drawing_no', 'intervention_no', 'feature_no'];
// Survey-derived or bookkeeping columns the app never writes
const NEVER = ['fid', 'id', 'site_code', 'edited_by', 'edited_at', 'easting', 'northing', 'source_layer', 'import_note', 'last_user', 'area_m2', 'survey_date', 'date_added'];

const same = (a, b) => String(a ?? '').trim() === String(b ?? '').trim();
const prefixOf = (v) => (String(v ?? '').trim().replace(/^[[(]\s*|\s*[\])]$/g, '').match(/^[A-Za-z]+\s*/) || [''])[0];
// A new number written the way the shape had it: "[1000]" → "[1001]", "SF12" → "SF13"
const wrapLike = (old, n) => {
  const o = String(old ?? '').trim();
  const open = /^[[(]/.test(o) ? o[0] : '', close = /[\])]$/.test(o) ? o.slice(-1) : '';
  return open + prefixOf(o) + n + close;
};

// An app value as the shape column expects it; undefined = can't be expressed
function toColumn(col, value, old, kind) {
  if (value == null || value === '') return null;
  if (kind === 'ref') return wrapLike(old, bare(value));
  if (col.options?.length) {
    const v = String(value).toLowerCase();
    const words = v.split(/[^a-z0-9]+/);
    const hit = col.options.find((o) => o.value.toLowerCase() === v || (o.label || '').toLowerCase() === v)
      || col.options.find((o) => words.includes(o.value.toLowerCase()) || o.value.toLowerCase().split(/[^a-z0-9]+/).includes(v));
    return hit ? hit.value : undefined; // don't write a value the QGIS dropdown doesn't know
  }
  if (col.type === 'number') return isNaN(Number(value)) ? undefined : Number(value);
  return String(value);
}

/**
 * Shape edits for an app record that changed from `before` to `after`.
 * cache = the phone's copy of the site's layers ({ layers, forms }).
 * Returns [{ layer, key, changes, label }].
 */
export function recordToShapes(type, before, after, cache) {
  const own = OWN_COLUMN[type];
  if (!own || !before || !cache?.layers || !cache?.forms) return [];
  const def = TYPES[type];
  const renumbered = !same(before.number, after.number);
  const changedFields = def.fields.map((f) => f.key).filter((k) => !same(before[k], after[k]));
  if (!renumbered && !changedFields.length) return [];
  const edits = [];
  for (const [layer, feats] of Object.entries(cache.layers)) {
    const form = cache.forms[layer];
    if (!form?.key || !Array.isArray(feats)) continue;
    const cols = Object.fromEntries(form.columns.filter((c) => c.edit && !NEVER.includes(c.name)).map((c) => [c.name, c]));
    const identity = IDENTITY.find((c) => form.columns.some((x) => x.name === c));
    for (const f of feats) {
      const p = f.props || {};
      // A level the database labelled itself gets relabelled there; writing to it would mark it as the surveyor's
      if (isGuess(p)) continue;
      if (p[form.key] == null || !bare(p[own]) || shapeNo(type, p[own]) !== bare(before.number)) continue;
      const changes = {};
      if (renumbered && cols[own]) changes[own] = wrapLike(p[own], bare(after.number) + pointSuffix(type, p[own]));
      // Columns fed by the fields that changed (finds type ← material, else object)
      const byCol = {};
      for (const m of MAP) {
        if (m.types && !m.types.includes(type)) continue;
        if (!cols[m.col] || m.col === own || m.col === identity) continue;
        const fields = [m.field, m.else].filter((k) => k && def.fields.some((x) => x.key === k));
        if (!fields.some((k) => changedFields.includes(k))) continue;
        (byCol[m.col] ||= { m, fields: [] }).fields.push(...fields);
      }
      for (const [col, { m, fields }] of Object.entries(byCol)) {
        // First edited field that gives a usable value; all of them empty → clear the column;
        // otherwise (e.g. a material QGIS's dropdown doesn't list) leave QGIS alone
        const vals = fields.filter((k) => changedFields.includes(k)).map((k) => toColumn(cols[col], after[k], p[col], m.kind));
        let v = vals.find((x) => x != null);
        if (v === undefined && vals.every((x) => x === null)) v = null;
        if (v !== undefined && !same(v, p[col])) changes[col] = v;
      }
      if (Object.keys(changes).length) edits.push({ layer, key: String(p[form.key]), changes });
    }
  }
  return edits;
}

// ---------- is a record on the survey? ----------

// The shape column that holds each record type's own number. Features are drawn on the site plan.
// Bulk finds have no number: a bulk_finds survey point is matched on its context and finds type
// (the same rule as gis.bulk_finds_linked in supabase/linked-views.sql).
const SURVEY_COLUMN = { ...OWN_COLUMN, feature: 'feature_no', bulk: 'finds_type' };
const BULK_COLS = ['context_no', 'finds_type'];
const bulkKey = (ctx, ft) => {
  const c = bare(ctx).toLowerCase(), t = String(ft ?? '').trim().toLowerCase();
  return c && t ? `${c}|${t}` : '';
};
/** A bulk find's survey keys: its context with its material (the layer's list is the app's materials,
 *  bulk-finds-types.sql), and with the broad type on the old list ("1004|animal bone", "1004|bone"). */
export const bulkRecordKeys = (r) => (r?.material
  ? [...new Set([bulkKey(r.context, r.material), bulkKey(r.context, bulkSurveyType(r.material))])].filter(Boolean) : []);
/** A bulk_finds survey point's key, to compare with bulkRecordKeys. */
export const bulkShapeKey = (p) => bulkKey(p?.context_no, p?.finds_type);
/** Does a layer hold bulk find points (it has both columns)? */
export const isBulkLayer = (cols) => BULK_COLS.every((c) => cols.includes(c));

/** What links a record to the survey: its number, or for a bulk find its context and finds type. '' if nothing. */
export const surveyKey = (type, r) => (type === 'bulk' ? bulkRecordKeys(r)[0] || '' : recordNo(type, r?.number).toLowerCase());
const surveyKeys = (type, r) => (type === 'bulk' ? bulkRecordKeys(r) : [surveyKey(type, r)].filter(Boolean));
const shapeKey = (type, props) => (type === 'bulk' ? bulkShapeKey(props) : shapeNo(type, props?.[SURVEY_COLUMN[type]]).toLowerCase());

/** A level whose context number the database worked out (context_from 'auto: …'), not one the surveyor typed:
 *  it doesn't show the record was surveyed. */
const isGuess = (p) => /^auto/i.test(p?.context_from || '');

/** The cached layers that could carry a record type's number (a small find, sample or bulk find point
 *  carries its context's and intervention's numbers but isn't the context or intervention, so those
 *  layers don't count for them). */
function surveyLayers(type, cache) {
  const col = SURVEY_COLUMN[type];
  if (!col || !cache?.layers) return [];
  return Object.entries(cache.layers).filter(([layer, feats]) => {
    if (!Array.isArray(feats)) return false;
    const cols = cache.forms?.[layer]?.columns?.map((c) => c.name) || Object.keys(feats[0]?.props || {});
    if (type === 'bulk') return isBulkLayer(cols);
    if (!cols.includes(col)) return false;
    return !(['context', 'intervention'].includes(type) && (cols.some((c) => c === 'find_no' || c === 'sample_no') || isBulkLayer(cols) || /find|sample/i.test(layer)));
  }).map(([layer]) => layer);
}

// ---------- the intervention comes from the context ----------
// It is only typed on the context. Bulk finds, drawings and models take it from the context(s) they
// list, so the numbers can't drift apart. The database keeps the same rule (intervention-from-context.sql).
export const IVN_FROM = { bulk: 'context', drawing: 'contexts', photomodel: 'contexts' };
/** The context numbers a record lists, tidied: "[1001], 1002" → ['1001', '1002'] */
export const contextRefs = (r) => [...new Set(`${r?.contexts || ''} ${r?.context || ''}`.split(/[\s,;]+/).map((n) => bare(n).toLowerCase()).filter(Boolean))];
/**
 * A record's intervention, from the contexts it lists.
 * state: 'typed' (no context listed: whatever was typed), 'unknown' (contexts not recorded yet),
 * 'none' (they have no intervention), 'one', or 'many' (more than one: none is stored).
 * value: what the record should hold; if the contexts don't say, what it holds already.
 */
export function contextIvn(type, record, contexts) {
  const refs = contextRefs({ [IVN_FROM[type]]: record?.[IVN_FROM[type]] });
  const known = contexts.filter((c) => !c.deleted && refs.includes(bare(c.number).toLowerCase()));
  const ivns = [...new Map(known.filter((c) => bare(c.intervention)).map((c) => [bare(c.intervention).toLowerCase(), String(c.intervention).trim()])).values()].sort();
  const state = !refs.length ? 'typed' : ivns.length === 1 ? 'one' : ivns.length ? 'many' : known.length ? 'none' : 'unknown';
  return { state, refs, ivns, value: state === 'one' ? ivns[0] : state === 'many' ? '' : record?.intervention ?? '' };
}
/**
 * After a context is saved: the bulk finds, drawings and models that list it and hold a different
 * intervention now. → [{ rec, value }]. before: the context as it was (null if new).
 */
export function ivnFollowers(before, after, records) {
  const ivn = (c) => bare(c?.intervention).toLowerCase();
  if (before && ivn(before) === ivn(after) && same(before.number, after.number)) return [];
  const nos = [before, after].filter(Boolean).map((c) => bare(c.number).toLowerCase());
  const contexts = [after, ...records.filter((r) => r.type === 'context' && r.id !== after.id)];
  return records.filter((r) => IVN_FROM[r.type] && !r.deleted && contextRefs({ [IVN_FROM[r.type]]: r[IVN_FROM[r.type]] }).some((n) => nos.includes(n))).map((rec) => {
    const got = contextIvn(rec.type, rec, contexts);
    // The context has none now: take off the one that came from it, but not one typed by hand
    const gone = ['none', 'unknown'].includes(got.state) && ivn(before) && ivn(rec) === ivn(before);
    return { rec, value: gone ? '' : got.value };
  }).filter(({ rec, value }) => bare(value).toLowerCase() !== ivn(rec));
}

// ---------- bulk finds, samples and models: placed by their context ----------
// They don't need surveying themselves: once their context's label or shapes are on the survey (or
// their intervention's slot), so are they. A point of their own still counts.
export const PLACED_BY_CONTEXT = ['bulk', 'sample', 'photomodel'];
/** The context and intervention numbers such a record is placed by. ivn: the context's
 *  intervention, if the caller knows it (bulk finds and models carry their own). */
const placeOf = (record, ivn) => ({ ctx: contextRefs(record), ivn: bare(record?.intervention || ivn).toLowerCase() });
/** Where "Show on map" goes: the context label first, then the slot, then anything else that is the
 *  record. layers: the names of the layers its shapes are on. → the ones to go to. */
export const mapLayers = (layers) => {
  const best = ['context_labels', 'excavated_slots'].find((l) => layers.includes(l));
  return best ? [best] : layers;
};
/** For each placing type, a test of whether a shape is the record's context or intervention. */
function placeTests(record, cache, ivn) {
  const { ctx, ivn: i } = placeOf(record, ivn);
  const tests = [];
  if (ctx.length) tests.push(['context', new Set(surveyLayers('context', cache)), ctx]);
  if (i) tests.push(['intervention', new Set(surveyLayers('intervention', cache)), [i]]);
  return tests;
}
/** context number → its intervention, from the app's context records */
export const contextInterventions = (records) => new Map((records || []).filter((r) => r.type === 'context' && !r.deleted && r.intervention)
  .map((r) => [bare(r.number).toLowerCase(), r.intervention]));

/**
 * (layer, props) → is this a shape to zoom the Site plan to for the record? The same rule as surveyMatches,
 * but a record found by its context goes to the context's label if there is one, then the slot (mapLayers).
 * record: { number } (a bulk find: { context, material }). null if nothing surveyed could carry it.
 */
export function surveyMatcher(type, record, cache, ivn = '') {
  const want = new Set(surveyKeys(type, record));
  const layers = new Set(surveyLayers(type, cache));
  const own = want.size && layers.size ? (layer, props) => layers.has(layer) && !isGuess(props) && want.has(shapeKey(type, props)) : null;
  const nearest = (match) => {
    const on = match && mapLayers(Object.entries(cache.layers).filter(([l, fs]) => Array.isArray(fs) && fs.some((f) => match(l, f.props))).map(([l]) => l));
    return on?.length ? (layer, props) => on.includes(layer) && match(layer, props) : match;
  };
  if (type === 'context') return nearest(own);
  if (!PLACED_BY_CONTEXT.includes(type)) return own;
  const tests = placeTests(record, cache, ivn).filter(([, l]) => l.size);
  if (!tests.length) return own;
  const placed = (layer, props) => !isGuess(props) && tests.some(([t, l, n]) => l.has(layer) && n.includes(shapeKey(t, props)));
  // Its own point if it has one, otherwise where its context / intervention is
  if (own && Object.entries(cache.layers).some(([l, fs]) => fs.some((f) => own(l, f.props)))) return own;
  return nearest(placed);
}

/**
 * Where a record shows on the surveyed layers: { layers: [layers that could hold it], hits: [{ layer, n }: layers that do, and how many shapes] }.
 * null = can't tell (no copy of the site's layers on this phone, or nothing surveyed carries that number type).
 */
export function surveyMatches(type, record, cache, ivn = '') {
  const want = new Set(surveyKeys(type, record));
  const layers = want.size ? surveyLayers(type, cache) : [];
  const hits = [];
  for (const layer of layers) {
    const n = cache.layers[layer].filter((f) => !isGuess(f.props) && want.has(shapeKey(type, f.props))).length;
    if (n) hits.push({ layer, n });
  }
  if (!PLACED_BY_CONTEXT.includes(type)) return layers.length ? { layers, hits } : null;
  // Bulk finds and samples: also (or instead) placed by their context and intervention
  const tests = placeTests(record, cache, ivn).filter(([, l]) => l.size);
  const placed = [];
  for (const [t, l, n] of tests) {
    for (const layer of l) {
      const k = cache.layers[layer].filter((f) => !isGuess(f.props) && n.includes(shapeKey(t, f.props))).length;
      if (k) placed.push({ layer, n: k, via: t, number: n.join(', ') });
    }
  }
  const all = [...new Set([...layers, ...tests.flatMap(([, l]) => [...l])])];
  if (!all.length) return null;
  const { ctx, ivn: i } = placeOf(record, ivn);
  return { layers: all, hits, placed, ctx: ctx.join(', '), ivn: i };
}

/**
 * The whole site at once, for the supervisors' survey check:
 *  types:   [{ type, layers, total, linked, unlinked: [records with no shape] }] (types the site surveys)
 *  orphans: [{ type, number, shapes: [{ layer, key, props }] }] — numbers on the survey with no app record
 * null if the phone has no copy of the site's layers.
 */
export function surveyCheck(records, cache) {
  if (!cache?.layers || !Object.keys(cache.layers).length) return null;
  const types = [], orphans = [];
  const ivns = contextInterventions(records);
  // Contexts and interventions on the survey, for bulk finds and samples placed by them
  const onSurveyAs = (t) => new Set(surveyLayers(t, cache).flatMap((l) => cache.layers[l].filter((f) => !isGuess(f.props)).map((f) => shapeKey(t, f.props))).filter(Boolean));
  const ctxOn = onSurveyAs('context'), ivnOn = onSurveyAs('intervention');
  for (const type of Object.keys(SURVEY_COLUMN)) {
    const placedBy = PLACED_BY_CONTEXT.includes(type);
    const ownLayers = surveyLayers(type, cache);
    const layers = placedBy ? [...new Set([...ownLayers, ...surveyLayers('context', cache), ...surveyLayers('intervention', cache)])] : ownLayers;
    if (!TYPES[type] || !layers.length) continue;
    const col = SURVEY_COLUMN[type];
    const onSurvey = new Map();
    for (const layer of ownLayers) {
      const key = cache.forms?.[layer]?.key || 'fid';
      for (const f of cache.layers[layer]) {
        if (isGuess(f.props)) continue;
        const n = shapeKey(type, f.props);
        if (!n) continue;
        if (!onSurvey.has(n)) onSurvey.set(n, []);
        onSurvey.get(n).push({ layer, key: f.props?.[key], props: f.props || {} });
      }
    }
    const recs = records.filter((r) => r.type === type && !r.deleted);
    const have = new Set(recs.flatMap((r) => surveyKeys(type, r)));
    const placed = (r) => {
      if (!placedBy) return false;
      const { ctx, ivn } = placeOf(r, ivns.get(bare(r.context).toLowerCase()));
      return ctx.some((c) => ctxOn.has(c)) || (ivn && ivnOn.has(ivn));
    };
    const unlinked = recs.filter((r) => !surveyKeys(type, r).some((k) => onSurvey.has(k)) && !placed(r));
    for (const [n, shapes] of onSurvey) {
      if (have.has(n)) continue;
      const p = shapes[0].props;
      orphans.push({ type, key: n, number: type === 'bulk' ? `context ${bare(p.context_no)} · ${String(p.finds_type).trim()}` : shapeNo(type, p[col]), shapes });
    }
    types.push({ type, layers, total: recs.length, linked: recs.length - unlinked.length, unlinked });
  }
  return { types, orphans };
}

// ---------- trench dimensions from its outline ----------

const ringArea = (r) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

/**
 * Length, width (smallest rotated rectangle round the outline), area and
 * orientation of a (Multi)Polygon in metres. null if it isn't a polygon.
 */
export function measure(geom) {
  if (!geom) return null;
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : null;
  if (!polys?.length) return null;
  const area = polys.reduce((a, rings) => a + ringArea(rings[0]) - rings.slice(1).reduce((b, h) => b + ringArea(h), 0), 0);
  const pts = polys.flatMap((rings) => rings[0]);
  let best = null;
  for (let deg = 0; deg < 180; deg += 0.5) {
    const t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of pts) {
      const u = x * c + y * s, v = -x * s + y * c;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const a = (u1 - u0) * (v1 - v0);
    if (!best || a < best.a - 1e-9) best = { a, deg, du: u1 - u0, dv: v1 - v0 };
  }
  // Long axis as a compass bearing (0–180°): along u if du is longer, else along v
  const axis = best.du >= best.dv ? best.deg : best.deg + 90; // degrees anticlockwise from east
  const bearing = ((90 - axis) % 180 + 180) % 180;
  const NAMES = ['N–S', 'NNE–SSW', 'NE–SW', 'ENE–WSW', 'E–W', 'WNW–ESE', 'NW–SE', 'NNW–SSE'];
  const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
  return {
    length: round(Math.max(best.du, best.dv)),
    width: round(Math.min(best.du, best.dv)),
    area: round(area),
    orientation: NAMES[Math.round(bearing / 22.5) % 8],
  };
}
