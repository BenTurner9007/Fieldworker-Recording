// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Archive deposit pack (FAIR): one ZIP with the registers, relationships, GIS layers,
// pictures, a data dictionary, metadata (DataCite-style JSON and Dublin Core XML),
// a licence, a file list with SHA-256 checksums and a CIDOC CRM / CRMarchaeo mapping.
// Laid out for the Archaeology Data Service (ADS); check their current guidance.
import { termsOf } from './terms.js';
import { db } from './db.js';
import { TYPES, RELATIONSHIPS, LICENCES } from './schema.js';
import { changeRows } from './history.js';
import { registerRows, csvCell, makeZip, photoFileName, drawingScanFileName, imageExt, licenceText } from './export.js';
import { downloadFile } from './sync.js';
import { sketchData, sketchFileName, sketchPNGBlob, SKETCHED, SKETCH_KINDS } from './sketch.js';
import { SCHEMES, listFor, conceptFor } from './fish-terms.js';
import { parseInclusions, parseMunsell, periodRange, OBSERVATIONS, INCL_FREQ, INCL_SIZE, INCL_SHAPE, INCL_STUFF } from './research.js';

// Left out of the pack: personal or day-to-day admin (staff hours, the site diary, notebook).
export const ARCHIVE_SKIP = ['staff', 'diary', 'note', 'incident', 'briefing', 'dra', 'plantcheck', 'vehiclecheck', 'drive', 'equipment', 'hazard']; // team records: health and safety stays with the company
export const archiveTypes = (project, canSee = () => true) =>
  Object.keys(TYPES).filter((t) => !ARCHIVE_SKIP.includes(t) && canSee(t));

const enc = new TextEncoder();
const csv = (cols, rows) => enc.encode('﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\r\n'));
const xml = (s) => String(s ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
async function sha256(bytes) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------- data dictionary ----------

const DATATYPE = {
  text: 'text', textarea: 'text (free)', number: 'decimal number', select: 'text (from a list)', date: 'date (YYYY-MM-DD)',
  time: 'time (HH:MM)', checkbox: 'yes/no (Y or N)', ref: 'text (a register number)', sketch: 'flag ("drawn")', gcps: 'text (control points)',
};
const BUILT_IN = {
  number: ['Register number', 'text', 'The record’s number with its register prefix (e.g. SF12, D4, or a plain context number)'],
  easting: ['Easting', 'decimal number', 'British National Grid easting', 'm (EPSG:27700)'],
  northing: ['Northing', 'decimal number', 'British National Grid northing', 'm (EPSG:27700)'],
  grid_ref: ['Grid reference', 'text', 'Ordnance Survey grid reference, e.g. SP 12345 67890'],
  gps_accuracy_m: ['GPS accuracy', 'decimal number', 'Horizontal accuracy the phone reported for the position', 'm'],
  latitude: ['Latitude', 'decimal number', 'WGS84 latitude as recorded by the phone', 'decimal degrees (EPSG:4326)'],
  longitude: ['Longitude', 'decimal number', 'WGS84 longitude as recorded by the phone', 'decimal degrees (EPSG:4326)'],
  gps_time: ['GPS time', 'date-time (ISO 8601)', 'When the position was taken'],
  length_m: ['Route length', 'decimal number', 'Length of the walked route (gaps not counted)', 'm'],
  sections: ['Route sections', 'whole number', 'Number of separate stretches walked'],
  look_width_m: ['Look width', 'decimal number', 'How far each side of the route finds were looked for', 'm'],
  walk: ['Walk', 'text', 'Number of the walk (route) the record belongs to'],
  relationships: ['Stratigraphic relationships', 'text', 'Every relationship, e.g. "is ABOVE 1002; CUTS 1003 (probable)". Also in relationships.csv, one per row.'],
  interpretation_history: ['Interpretation history', 'text', 'Earlier interpretations with the date each was changed (newest last)'],
  updated: ['Last edited', 'date-time (ISO 8601, UTC)', 'When the record was last changed'],
};
const unitsFrom = (label) => (String(label).match(/\((m|mm|cm|kg|g|%|mins?|m OD)\)/) || [])[1] || '';

function dictionaryRows(type, cols) {
  const def = TYPES[type];
  const out = [];
  for (const c of cols) {
    const f = def.fields.find((x) => x.key === c);
    if (!f) {
      const [label, dt, desc, units] = BUILT_IN[c] || [c, 'text', ''];
      out.push({ column: c, label, datatype: dt, description: desc, units: units || '' });
      continue;
    }
    const list = listFor(type, f);
    out.push({
      column: c, label: f.label, datatype: DATATYPE[f.type] || 'text', units: unitsFrom(f.label),
      required: f.required ? 'Y' : '', description: f.hint ? (/^e\.g\./i.test(f.hint) ? f.hint : `Example or hint: ${f.hint}`) : '',
      allowed: f.options ? f.options.join(' | ') : f.type === 'ref' ? `A number from the ${TYPES[f.refType]?.plural.toLowerCase() || f.refType} register` : '',
      vocabulary: list ? SCHEMES[list].name : '', vocabulary_uri: list ? SCHEMES[list].uri : '',
    });
    if (/^munsell2?$/.test(c)) out.push(
      { column: `${c}_hue`, label: `${f.label}: hue`, datatype: 'text', description: 'Munsell hue page, e.g. 10YR, 2.5Y, GLEY1' },
      { column: `${c}_value`, label: `${f.label}: value`, datatype: 'decimal number', description: 'Munsell value (lightness, 0–10)' },
      { column: `${c}_chroma`, label: `${f.label}: chroma`, datatype: 'decimal number', description: 'Munsell chroma (strength of colour; 0 for neutral Gley N)' },
      { column: `${c}_moisture`, label: `${f.label}: moisture`, datatype: 'text', allowed: 'moist | dry | wet', description: 'Blank if not written with the code' });
    if (list === 'period-list') out.push(
      { column: `${c}_start_year`, label: `${f.label}: start`, datatype: 'whole number (year)', description: 'Start of the period (Historic England Periods List). BC negative, AD positive, no year 0: -800 = 800 BC' },
      { column: `${c}_end_year`, label: `${f.label}: end`, datatype: 'whole number (year)', description: 'End of the period, same convention' });
    if (list) out.push({ column: `${c}_fish_uri`, label: `${f.label}: thesaurus concept`, datatype: 'URI',
      description: `The ${SCHEMES[list].name} concept for the value, where it matches a thesaurus term exactly${f.terms ? '. Several values and their concepts are separated by "; "' : ''}`, vocabulary: SCHEMES[list].name, vocabulary_uri: SCHEMES[list].uri });
  }
  return out;
}
const MUNSELL_PARTS = ['hue', 'value', 'chroma', 'moisture'];
const DICT_COLS = ['file', 'column', 'label', 'datatype', 'units', 'required', 'description', 'allowed', 'vocabulary', 'vocabulary_uri'];

// ---------- CIDOC CRM / CRMarchaeo mapping ----------
// From CRMarchaeo 2.0, CRMsci and CIDOC CRM 7.1 as known when written: check the codes
// against https://cidoc-crm.org before publishing (rows marked "check").
export const CRM_MAPPING = [
  ['Project (site code, OASIS ID)', 'A9 Archaeological Excavation', 'P1 is identified by → E42 Identifier (site code, OASIS ID)', ''],
  ['Trench / open area', 'A1 Excavation Process Unit; its extent E53 Place', 'A9 P9 consists of → A1; P7 took place at → E53', ''],
  ['Intervention (slot, section)', 'A1 Excavation Process Unit', 'A9 P9 consists of → A1', ''],
  ['Context: fill, layer, deposit, masonry, timber', 'A2 Stratigraphic Volume Unit', 'excavated by an A1 (dig of the context)', 'check property linking A1 to the unit'],
  ['Context: cut', 'A3 Stratigraphic Interface', 'AP12 confines → the A2 fills it contains', 'check'],
  ['Context: skeleton', 'A2 Stratigraphic Volume Unit', 'AP15 is or contains remains of → E20 Biological Object', 'check'],
  ['Feature (group of contexts)', 'A6 Group Declaration Event (the grouping) / E55 Type for the feature type', 'groups A8 Stratigraphic Units', 'check'],
  ['Relationship: is above / is below', 'AP13 has stratigraphic relation', 'AP13.1 has type → E55 Type ("above", "below")', 'check'],
  ['Relationship: cuts / is cut by, fills / is filled by, abuts, same as', 'AP13 has stratigraphic relation', 'AP13.1 has type → E55 Type (the relationship word); cuts can also be expressed through the A3 interface', 'check'],
  ['Relationship certainty (probable, possible)', 'E13 Attribute Assignment (or CRMinf I2 Belief)', 'records how sure the excavator was', 'check'],
  ['Description: colour, Munsell, composition, compaction, inclusions', 'E13 Attribute Assignment / P2 has type → E55 Type', 'Munsell codes as E55 Types in a Munsell scheme', ''],
  ['Dimensions (length, width, depth)', 'P43 has dimension → E54 Dimension', 'P90 has value, P91 has unit → E58 Measurement Unit (m)', ''],
  ['Survey levels', 'E16 Measurement', 'P40 observed dimension → E54 (height, m OD); P39 measured → the unit', ''],
  ['Interpretation, confidence, interpretation history', 'E13 Attribute Assignment (or CRMinf I2 Belief)', 'one per interpretation; P4 has time-span for when it was made', 'check'],
  ['Period (field ID)', 'E4 Period', 'Historic England Periods List concept (column period_fish_uri)', ''],
  ['Small find', 'E22 Human-Made Object (E19 Physical Object if natural)', 'found in its context: A7 Embedding; P45 consists of → E57 Material; P2 has type → E55 (FISH object URI)', 'check A7 properties'],
  ['Bulk find', 'E19 Physical Object (an assemblage)', 'P57 has number of parts (count); P43 has dimension → E54 (weight, g); P45 consists of → E57 Material', ''],
  ['Fieldwalking find', 'E22 Human-Made Object', 'found by CRMsci S19 Encounter Event at an E53 Place (the GPS point)', 'check'],
  ['Metal detecting find', 'E22 Human-Made Object', 'found by CRMsci S19 Encounter Event at an E53 Place (the GPS point); depth as P43 has dimension → E54 (cm)', 'check'],
  ['Sample', 'CRMsci S13 Sample', 'taken by S2 Sample Taking from the A2 context', 'check S2 properties'],
  ['Photo', 'E38 Image (carried by the digital file)', 'P138 represents / P62 depicts → the units shown; P2 has type → facing', ''],
  ['Drawing (and sheet scan)', 'E31 Document + E36 Visual Item', 'P70 documents → the units drawn; scan as E38 Image', ''],
  ['Context sketch (plan or section)', 'E36 Visual Item', 'P138 represents → the A1 / units sketched', ''],
  ['GPS position, survey shapes', 'E53 Place', 'P168 place is defined by → E94 Space Primitive (WKT, EPSG:27700)', ''],
  ['Recorded by', 'E21 Person', 'P14 carried out by (on the recording activity)', ''],
  ['Date / time recorded', 'E52 Time-Span', 'P4 has time-span', ''],
  ['Last edited by / when', 'E65 Creation of the record (or PROV-O)', 'provenance of the record itself', ''],
];

// ---------- the pack ----------

/** Where the pack reads from: the phone's own copy (default), or the web map's (js/webgis.js). */
export const phoneSource = {
  records: (projectId, type) => db.records(projectId, type),
  filesFor: (recordId) => db.filesFor(recordId),
  layers: async (siteCode) => (siteCode ? (await db.get('layers', siteCode))?.layers : null) || {},
  blob: async (f) => f.blob || (await downloadFile(f)),
};

/**
 * The archive deposit pack as a ZIP.
 *   types     record types to include
 *   src       where to read records, pictures and GIS layers (phoneSource by default)
 *   pictures  false: leave out photos, scans and sketches (a much smaller download)
 *   extras    more files to add: [{ name, data (Uint8Array), mime, description }]
 */
export async function depositPack(project, { types, onProgress = () => {}, appVersion = '', src = phoneSource, pictures = true, extras = [] } = {}) {
  const site = String(project.siteCode || 'SITE').replace(/[^A-Za-z0-9_-]+/g, '_');
  const files = [];            // { name, data }
  const listRows = [];         // file_list.csv
  const dict = [];
  const add = async (name, data, meta = {}) => {
    files.push({ name, data });
    listRows.push({ path: name, bytes: data.length, sha256: await sha256(data), ...meta });
  };
  const counts = {};
  const periods = new Set();
  let missing = 0;

  // Registers, with thesaurus URIs next to the words they match
  for (const type of types) {
    const records = await src.records(project.id, type);
    if (!records.length) continue;
    counts[type] = records.length;
    const def = TYPES[type];
    const { cols, rows } = await registerRows(project, type, records, src);
    const outCols = [];
    for (const c of cols) {
      outCols.push(c);
      const f = def.fields.find((x) => x.key === c);
      // Munsell codes split into their parts, so colours can be sorted and compared
      if (/^munsell2?$/.test(c)) {
        outCols.push(...MUNSELL_PARTS.map((k) => `${c}_${k}`));
        for (const row of rows) { const m = parseMunsell(row[c]); for (const k of MUNSELL_PARTS) row[`${c}_${k}`] = m?.[k] ?? ''; }
      }
      const list = f && listFor(type, f);
      if (!list) continue;
      outCols.push(`${c}_fish_uri`);
      if (list === 'period-list') outCols.push(`${c}_start_year`, `${c}_end_year`);
      for (const row of rows) {
        row[`${c}_fish_uri`] = (f.terms ? termsOf(row[c]) : [row[c]]).map((t) => conceptFor(list, t)?.uri || '').filter(Boolean).join('; ');
        if (list === 'period-list' && row[c]) {
          periods.add(String(row[c]).trim());
          const r = periodRange(row[c]);
          if (r) [row[`${c}_start_year`], row[`${c}_end_year`]] = r;
        }
      }
    }
    const name = `data/${slug(def.plural)}.csv`;
    await add(name, csv(outCols, rows), { mime: 'text/csv', description: `${def.plural} register` });
    for (const d of dictionaryRows(type, cols)) dict.push({ file: name, ...d });

    // Contexts: inclusions and key observations, one per row
    if (type === 'context') {
      const inc = [], obs = [];
      for (const r of records) {
        for (const [i, p] of (parseInclusions(r.inclusions) || []).entries()) inc.push({ context: r.number, order: i + 1, ...p });
        for (const o of r.observations || []) obs.push({ context: r.number, observation: o, on_list: 'yes' });
        for (const o of String(r.observationsOther || '').split(/\s*[;\n]\s*/)) if (o.trim()) obs.push({ context: r.number, observation: o.trim(), on_list: 'no' });
      }
      const incCols = ['context', 'order', 'frequency', 'size', 'shape', 'material', 'text'];
      await add('data/context_inclusions.csv', csv(incCols, inc), { mime: 'text/csv', description: 'Inclusions split into their parts (one per row)' });
      dict.push(
        { file: 'data/context_inclusions.csv', column: 'context', label: 'Context', datatype: 'text (a register number)' },
        { file: 'data/context_inclusions.csv', column: 'order', label: 'Order', datatype: 'whole number', description: 'Position in the inclusions box (recorders list the commonest first)' },
        { file: 'data/context_inclusions.csv', column: 'frequency', label: 'Frequency', datatype: 'text (from a list)', allowed: INCL_FREQ.join(' | ') },
        { file: 'data/context_inclusions.csv', column: 'size', label: 'Size', datatype: 'text (from a list)', allowed: INCL_SIZE.join(' | ') },
        { file: 'data/context_inclusions.csv', column: 'shape', label: 'Shape', datatype: 'text (from a list)', allowed: INCL_SHAPE.join(' | ') },
        { file: 'data/context_inclusions.csv', column: 'material', label: 'Material', datatype: 'text (from a list)', allowed: INCL_STUFF.join(' | '), description: 'Blank if the words did not match the list: see text' },
        { file: 'data/context_inclusions.csv', column: 'text', label: 'As written', datatype: 'text', description: 'The part of the inclusions box this row was read from' });
      await add('data/context_observations.csv', csv(['context', 'observation', 'on_list'], obs), { mime: 'text/csv', description: 'Key observations on each context, one per row: ticked from the list, or typed under Other observations' });
      dict.push(
        { file: 'data/context_observations.csv', column: 'context', label: 'Context', datatype: 'text (a register number)' },
        { file: 'data/context_observations.csv', column: 'observation', label: 'Observation', datatype: 'text', allowed: OBSERVATIONS.join(' | '), description: 'From the list when on_list is yes; typed by the recorder (Other observations) when no' },
        { file: 'data/context_observations.csv', column: 'on_list', label: 'On the list', datatype: 'yes / no', allowed: 'yes | no' });
    }
  }

  // Stratigraphic relationships, one per row
  if (types.includes('context')) {
    const rows = [];
    for (const c of await src.records(project.id, 'context')) {
      for (const r of c.relationships || []) rows.push({ context: c.number, relationship: r.rel, relationship_text: RELATIONSHIPS[r.rel] || r.rel, target: r.target, certainty: r.certainty || 'Certain' });
    }
    const cols = ['context', 'relationship', 'relationship_text', 'target', 'certainty'];
    await add('data/relationships.csv', csv(cols, rows), { mime: 'text/csv', description: 'Stratigraphic relationships (one per row; each pair appears from both sides)' });
    dict.push(
      { file: 'data/relationships.csv', column: 'context', label: 'Context', datatype: 'text (a register number)', description: 'The context the relationship is recorded on' },
      { file: 'data/relationships.csv', column: 'relationship', label: 'Relationship code', datatype: 'text (from a list)', allowed: Object.keys(RELATIONSHIPS).join(' | ') },
      { file: 'data/relationships.csv', column: 'relationship_text', label: 'Relationship', datatype: 'text', description: 'Reads as a sentence: [context] [relationship] [target]', allowed: Object.values(RELATIONSHIPS).join(' | ') },
      { file: 'data/relationships.csv', column: 'target', label: 'Other context', datatype: 'text (a register number)' },
      { file: 'data/relationships.csv', column: 'certainty', label: 'Certainty', datatype: 'text (from a list)', allowed: 'Certain | Probable | Possible' });
  }

  // Change history (provenance): every logged change to the archived records, one row per field.
  // Who: the part of the sign-in before the @ (no email addresses in a public archive).
  {
    const recs = [];
    for (const t of types) recs.push(...await src.records(project.id, t));
    const { cols, rows } = changeRows(recs);
    if (rows.length) {
      for (const r of rows) r.changed_by = String(r.changed_by || '').replace(/@[^\s)]*/, '');
      await add('data/change_history.csv', csv(cols, rows), { mime: 'text/csv', description: 'Change history: each field changed on each record, when, by whom, before and after' });
      dict.push(
        { file: 'data/change_history.csv', column: 'register', label: 'Register', datatype: 'text' },
        { file: 'data/change_history.csv', column: 'record', label: 'Record', datatype: 'text (a register number)' },
        { file: 'data/change_history.csv', column: 'record_id', label: 'Record id', datatype: 'text', description: 'The app’s internal id of the record' },
        { file: 'data/change_history.csv', column: 'changed_at', label: 'Changed at', datatype: 'date-time (ISO 8601, UTC)' },
        { file: 'data/change_history.csv', column: 'changed_by', label: 'Changed by', datatype: 'text', description: 'User name or initials of who saved the change' },
        { file: 'data/change_history.csv', column: 'field', label: 'Field', datatype: 'text', description: 'The form label of the field that changed, or "(record created)"' },
        { file: 'data/change_history.csv', column: 'from', label: 'Before', datatype: 'text' },
        { file: 'data/change_history.csv', column: 'to', label: 'After', datatype: 'text' });
    }
  }

  // GIS layers as GeoJSON (British National Grid)
  const gisLayers = await src.layers(project.siteCode);
  let bbox = null;
  for (const [layer, feats] of Object.entries(gisLayers)) {
    if (!feats?.length) continue;
    const fc = { type: 'FeatureCollection', name: layer, crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::27700' } },
      features: feats.map((f) => ({ type: 'Feature', properties: f.props || {}, geometry: f.geom || null })) };
    for (const f of feats) walkCoords(f.geom?.coordinates, (x, y) => {
      bbox = bbox ? [Math.min(bbox[0], x), Math.min(bbox[1], y), Math.max(bbox[2], x), Math.max(bbox[3], y)] : [x, y, x, y];
    });
    const name = `gis/${slug(layer)}.geojson`;
    await add(name, enc.encode(JSON.stringify(fc)), { mime: 'application/geo+json', description: `GIS layer ${layer} (EPSG:27700)` });
    const keys = [...new Set(feats.flatMap((f) => Object.keys(f.props || {})))];
    for (const k of keys) dict.push({ file: name, column: k, label: k, datatype: typeof feats.find((f) => f.props?.[k] != null)?.props[k] === 'number' ? 'number' : 'text', description: `Attribute of the ${layer} survey layer` });
  }

  // Pictures (photos, drawing scans, trench and other record pictures) and sketches
  const pics = [];
  for (const type of pictures ? types : []) {
    if (TYPES[type].photoSet) continue; // hundreds of MB each: downloaded model by model (js/model-pack.js)
    for (const r of await src.records(project.id, type)) {
      for (const f of await src.filesFor(r.id)) {
        const def = TYPES[type];
        const name = type === 'photo' ? photoFileName(project.siteCode, r.number, f)
          : type === 'drawing' ? drawingScanFileName(project.siteCode, r.number, f)
          : `${site}_${slug(def.label)}_${String(def.prefix || '') + r.number}_${String(f.id).slice(0, 8)}.${imageExt(f.mime)}`;
        pics.push({ type, r, f, path: `files/${slug(def.plural)}/${name}` });
      }
    }
  }
  const sketches = [];
  for (const [type, letter] of pictures ? SKETCHED.filter(([t]) => types.includes(t)) : []) {
    for (const r of await src.records(project.id, type)) {
      for (const [key, kind] of SKETCH_KINDS) {
        const data = sketchData(r[key]);
        if (data) sketches.push({ type, r, kind, data, path: `files/sketches/${sketchFileName(project.siteCode, r.number, kind, letter)}` });
      }
    }
  }
  const total = pics.length + sketches.length;
  let done = 0;
  for (const p of pics) {
    onProgress(++done, total);
    const blob = await src.blob(p.f).catch(() => null);
    if (!blob) { missing++; continue; }
    const def = TYPES[p.type];
    await add(p.path, new Uint8Array(await blob.arrayBuffer()), {
      mime: p.f.mime || blob.type, record_type: def.label, record: (def.prefix || '') + p.r.number,
      description: p.type === 'photo' ? [p.r.subject, p.r.facing && `facing ${p.r.facing}`].filter(Boolean).join(', ') : p.f.name || '' });
  }
  for (const s of sketches) {
    onProgress(++done, total);
    const blob = await sketchPNGBlob(s.data, `${project.siteCode} · ${TYPES[s.type].label} ${s.r.number} · ${s.kind} sketch`);
    await add(s.path, new Uint8Array(await blob.arrayBuffer()), { mime: 'image/png', record_type: TYPES[s.type].label, record: s.r.number, description: `${s.kind} sketch (not to scale)` });
  }

  for (const x of extras) await add(x.name, x.data, { mime: x.mime, description: x.description || '' });

  // Data dictionary, CRM mapping, metadata, licence, readme
  await add('metadata/data_dictionary.csv', csv(DICT_COLS, dict), { mime: 'text/csv', description: 'What every column in every data and GIS file means' });
  const crmCols = ['app_record', 'crm_class', 'how_linked', 'note'];
  await add('metadata/crmarchaeo_mapping.csv', csv(crmCols, CRM_MAPPING.map(([a, b, c, d]) => ({ app_record: a, crm_class: b, how_linked: c, note: d }))),
    { mime: 'text/csv', description: 'How the records map to CIDOC CRM and CRMarchaeo (check the codes before relying on them)' });

  const now = new Date().toISOString();
  const lic = project.licence ? { licence: project.licence, uri: LICENCES[project.licence] || '' } : null;
  const meta = {
    schema: 'DataCite-style metadata written by OpenTrowel (map onto the archive’s own form)',
    title: `${project.name || project.siteCode}${project.projectType ? ` (${project.projectType.toLowerCase()})` : ''}: archaeological fieldwork archive`,
    identifiers: [project.siteCode && { type: 'Site code', value: project.siteCode }, project.oasisId && { type: 'OASIS', value: project.oasisId },
      project.her && { type: 'HER / planning reference', value: project.her }, project.accession && { type: 'Accession number', value: project.accession }].filter(Boolean),
    creators: [project.rightsHolder && { name: project.rightsHolder, type: 'Organisation' }].filter(Boolean),
    contributors: [project.supervisor && { name: project.supervisor, role: 'Site supervisor' }, project.client && { name: project.client, role: 'Client' }].filter(Boolean),
    rights: lic ? { ...lic, holder: project.rightsHolder || '' } : null,
    dates: { fieldworkStarted: project.startDate || null, exported: now },
    resourceType: 'Dataset',
    subjects: ['Archaeology', 'Excavation records', project.projectType].filter(Boolean),
    temporalCoverage: [...periods].sort(),
    spatialCoverage: { ngr: project.ngr || null, crs: 'EPSG:27700', bbox: bbox ? bbox.map((v) => Math.round(v * 100) / 100) : null },
    archive: project.archive || null,
    contents: Object.fromEntries(Object.entries(counts).map(([t, n]) => [TYPES[t].plural, n])),
    software: { name: 'OpenTrowel', version: appVersion, licence: 'GPL-3.0-or-later' },
    vocabularies: Object.values(SCHEMES),
    language: 'en-GB',
  };
  await add('metadata/metadata.json', enc.encode(JSON.stringify(meta, null, 2)), { mime: 'application/json', description: 'Project metadata (DataCite-style)' });
  const dc = `<?xml version="1.0" encoding="UTF-8"?>
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/">
  <dc:title>${xml(meta.title)}</dc:title>
${meta.creators.map((c) => `  <dc:creator>${xml(c.name)}</dc:creator>`).join('\n')}
${meta.contributors.map((c) => `  <dc:contributor>${xml(c.name)} (${xml(c.role)})</dc:contributor>`).join('\n')}
${meta.subjects.map((s) => `  <dc:subject>${xml(s)}</dc:subject>`).join('\n')}
  <dc:description>Field records exported from OpenTrowel: ${xml(Object.entries(meta.contents).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(', ') || 'no records')}.</dc:description>
  <dc:date>${xml(now.slice(0, 10))}</dc:date>
  <dc:type>Dataset</dc:type>
  <dc:format>text/csv; application/geo+json; image/jpeg; image/png</dc:format>
${meta.identifiers.map((i) => `  <dc:identifier>${xml(i.type)}: ${xml(i.value)}</dc:identifier>`).join('\n')}
${project.ngr ? `  <dcterms:spatial>${xml(project.ngr)}</dcterms:spatial>\n` : ''}${meta.temporalCoverage.map((p) => `  <dcterms:temporal>${xml(p)}</dcterms:temporal>`).join('\n')}
  <dc:rights>${xml(lic ? `${lic.licence}${lic.uri ? ` ${lic.uri}` : ''}${project.rightsHolder ? `; © ${project.rightsHolder}` : ''}` : 'Not stated')}</dc:rights>
  <dc:language>en-GB</dc:language>
</metadata>
`.replace(/\n{2,}/g, '\n');
  await add('metadata/dublin_core.xml', enc.encode(dc), { mime: 'application/xml', description: 'Project metadata (Dublin Core)' });

  const licence = licenceText(project) || 'No licence has been chosen for this data yet (Edit project details → Data licence).\r\n';
  await add('LICENCE.txt', enc.encode(licence), { mime: 'text/plain', description: 'Copyright and licence' });
  await add('README.txt', enc.encode(readme(project, meta, counts, missing, Object.keys(gisLayers).length, { pictures, extras })), { mime: 'text/plain', description: 'What is in this pack' });

  // The file list goes last: it lists everything above (not itself)
  const listCols = ['path', 'bytes', 'sha256', 'mime', 'record_type', 'record', 'description'];
  files.push({ name: 'metadata/file_list.csv', data: csv(listCols, listRows) });
  return { blob: makeZip(files.map((f) => ({ name: `${site}_archive/${f.name}`, data: f.data }))), files: files.length, missing, counts };
}

function walkCoords(c, fn) {
  if (!Array.isArray(c)) return;
  if (typeof c[0] === 'number') { fn(c[0], c[1]); return; }
  for (const x of c) walkCoords(x, fn);
}

function readme(project, meta, counts, missing, layers, { pictures = true, extras = [] } = {}) {
  const hasSheets = extras.some((x) => x.name.startsWith('sheets/'));
  const lines = [
    meta.title, '='.repeat(Math.min(meta.title.length, 78)), '',
    `Site code: ${project.siteCode || '—'}`,
    project.oasisId ? `OASIS ID: ${project.oasisId}` : null,
    project.her ? `HER / planning reference: ${project.her}` : null,
    project.ngr ? `Central NGR: ${project.ngr}` : null,
    project.topsoilContext ? `Topsoil context: ${project.topsoilContext}` : null,
    project.subsoilContext ? `Subsoil context: ${project.subsoilContext}` : null,
    project.naturalContext ? `Natural substrate context(s): ${project.naturalContext}` : null,
    project.client ? `Client: ${project.client}` : null,
    project.rightsHolder ? `Rights holder: ${project.rightsHolder}` : null,
    `Licence: ${project.licence || 'not chosen yet'}`,
    project.archive ? `Archive: ${project.archive}${project.accession ? `, accession ${project.accession}` : ''}` : null,
    `Exported: ${meta.dates.exported.slice(0, 16).replace('T', ' ')} UTC, from OpenTrowel ${meta.software.version}`.trim(),
    '',
    'CONTENTS',
    ...Object.entries(counts).map(([t, n]) => `  ${TYPES[t].plural}: ${n}`),
    layers ? `  GIS layers: ${layers}` : '  GIS layers: none (open the Site plan once with signal to include them)',
    missing ? `  WARNING: ${missing} picture(s) could not be downloaded and are NOT in this pack. Export again with signal.` : null,
    pictures ? null : '  Pictures: left out of this download (photos, scans and sketches are not in files/).',
    '',
    'FOLDERS',
    '  data/      One CSV per register (UTF-8, comma separated, first row = column names),',
    '             plus relationships.csv (stratigraphic relationships, one per row).',
    '  gis/       Survey layers as GeoJSON in British National Grid (EPSG:27700).',
    '             To make a GeoPackage: open in QGIS, Export → Save Features As → GeoPackage.',
    pictures ? '  files/     Photos, drawing sheet scans, record pictures and sketches. file_list.csv says' : null,
    pictures ? '             which record each belongs to.' : null,
    hasSheets ? '  sheets/    Printable record sheets (open in a web browser, then Print or Save as PDF):' : null,
    hasSheets ? '             context sheets in the paper layout, one per page, each with its Harris' : null,
    hasSheets ? '             matrix; a sheet for every record of the other registers; and the Harris' : null,
    hasSheets ? '             matrices (SVG), one per intervention.' : null,
    '  metadata/  data_dictionary.csv  what every column means, its units and allowed values',
    '             metadata.json        project metadata (DataCite-style)',
    '             dublin_core.xml      project metadata (Dublin Core)',
    '             crmarchaeo_mapping.csv  how the records map to CIDOC CRM / CRMarchaeo',
    '             file_list.csv        every file with its size and SHA-256 checksum',
    '',
    'CONVENTIONS',
    '  Context numbers: [1000] is a cut, (1001) a deposit, as on paper.',
    '  Dates are YYYY-MM-DD; date-times are ISO 8601 in UTC.',
    '  Coordinates are British National Grid metres (EPSG:27700) unless a column says otherwise.',
    '  Columns ending _fish_uri link the word beside them to the Historic England / FISH',
    '  thesaurus concept, where the word matches a thesaurus term exactly; blank otherwise.',
    '  Left out on purpose: staff timesheets, the site diary and the notebook (personal and',
    '  day-to-day project information).',
    '',
    'Check the archive’s own deposit guidance (e.g. ADS) before depositing: they may ask for',
    'other formats, a different folder layout or their own metadata form.',
  ];
  return lines.filter((l) => l != null).join('\r\n').replace(/(\r\n){3,}/g, '\r\n\r\n') + '\r\n';
}
