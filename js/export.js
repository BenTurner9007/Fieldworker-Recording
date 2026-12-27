// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Exports: CSV registers, photos ZIP and full JSON backups.
import { logText as tpLogText } from './testpits.js';
import { db } from './db.js';
import { TYPES, RELATIONSHIPS, LICENCES, staffHours } from './schema.js';
import { downloadFile } from './sync.js';
import { gcpText } from './photogrammetry.js';
import { isPicture } from './helpers.js';
import { sketchData, sketchFileName, sketchPNGBlob, SKETCHED, SKETCH_KINDS } from './sketch.js';

export function csvCell(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'boolean') v = v ? 'Y' : 'N';
  let s = String(v);
  // A cell starting with = + - @ would run as a formula in Excel. Put ' in front, unless it is just a number.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s.trim())) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function relationshipText(r) {
  return (r.relationships || [])
    .map((x) => `${RELATIONSHIPS[x.rel] || x.rel} ${x.target}${x.certainty ? ` (${x.certainty.toLowerCase()})` : ''}`)
    .join('; ');
}

// Length of a walked route in metres (gaps between its sections not counted)
const walkMetres = (t) => (t?.segs || []).reduce((m, s) => m + s.reduce((a, p, i) => (i ? a + Math.hypot(p[0] - s[i - 1][0], p[1] - s[i - 1][1]) : 0), 0), 0);

export function flatten(record, type, walks = {}) {
  const def = TYPES[type];
  const row = def.noNumber ? (type === 'walk' ? { walk: record.number } : {}) : { number: def.prefix + record.number };
  for (const f of def.fields) {
    if (f.type === 'gps') { // position as separate columns (EPSG:27700 for QGIS / ArcGIS "XY table to point")
      const p = record[f.key] || {};
      Object.assign(row, { easting: p.easting, northing: p.northing, grid_ref: p.gridRef, gps_accuracy_m: p.accuracy, latitude: p.lat, longitude: p.lon, gps_time: p.at });
    } else if (f.type === 'track') { // the route itself is in QGIS (walked_routes): here its length
      const t = record[f.key];
      Object.assign(row, { length_m: Math.round(walkMetres(t)), sections: (t?.segs || []).filter((s) => s.length > 1).length, look_width_m: t?.lookWidth ?? '' });
    } else if (f.key === 'walkId') row.walk = walks[record.walkId] || '';
    else if (f.type === 'boreholeSamples') { // "S1 1.20–1.30 m Pollen; S2 2.05 m Radiocarbon dating"
      const m = (v) => (v === '' || v == null || isNaN(Number(v)) ? '' : Number(v).toFixed(2));
      row[f.key] = (Array.isArray(record[f.key]) ? record[f.key] : []).map((x) => `S${x.no ?? ''} ${m(x.top)}${m(x.base) && m(x.base) !== m(x.top) ? `–${m(x.base)}` : ''} m ${x.type || ''}${x.notes ? ` (${x.notes})` : ''}`.trim()).join('; ');
    } else if (f.type === 'boreholeLog') { // one unit per part: "0.00–0.30 m Topsoil (Topsoil): dark brown silty loam"
      const m = (v) => (v === '' || v == null || isNaN(Number(v)) ? '?' : Number(v).toFixed(2));
      row[f.key] = (Array.isArray(record[f.key]) ? record[f.key] : []).map((u) => `${String(u.ctx ?? '').trim() ? `(${String(u.ctx).trim().replace(/^\(|\)$/g, '')}) ` : ''}${m(u.top)}–${m(u.base)} m ${u.lith || ''}${u.unit ? ` (${u.unit})` : ''}${u.desc ? `: ${u.desc}` : ''}`.trim()).join('; ');
    } else if (f.type === 'gcps') row[f.key] = gcpText(record[f.key], record.number); // "1.1 (NE corner); 1.2": the surveyed positions are in the model's ZIP
    else if (f.type === 'testpitLog') row[f.key] = tpLogText(record[f.key]); // "0–25 cm (301) Turf / topsoil: dark brown loam [3 pottery]; …"
    else row[f.key] = f.type === 'sketch' ? (record[f.key]?.s?.length ? 'drawn' : '') : f.type === 'tags' ? (record[f.key] || []).join('; ') : record[f.key];
  }
  if (type === 'context') row.relationships = relationshipText(record);
  if (def.history) row.interpretation_history = (record.interpretationHistory || [])
    .map((h) => `${String(h.at || '').slice(0, 10)}: ${h.interpretation || '—'}${h.confidence ? ` (${h.confidence.toLowerCase()})` : ''}`).join('; ');
  row.updated = record.updated;
  return row;
}

export function columns(type) {
  const def = TYPES[type];
  const cols = [...(def.noNumber ? (type === 'walk' ? ['walk'] : []) : ['number']), ...def.fields.flatMap((f) => (f.type === 'gps'
    ? ['easting', 'northing', 'grid_ref', 'gps_accuracy_m', 'latitude', 'longitude', 'gps_time']
    : f.type === 'track' ? ['length_m', 'sections', 'look_width_m'] : f.key === 'walkId' ? ['walk'] : [f.key]))];
  if (type === 'context') cols.push('relationships');
  if (def.history) cols.push('interpretation_history');
  cols.push('updated');
  return cols;
}

/** Staff log: one row per person per day (easy to total up in Excel) */
export function staffRows(records) {
  const cols = ['date', 'site', 'supervisor', 'name', 'role', 'time_in', 'time_out', 'unpaid_break_mins', 'hours', 'notes'];
  const rows = [];
  for (const r of [...records].sort((a, b) => String(a.date).localeCompare(String(b.date)))) {
    for (const p of r.staff || []) {
      const h = staffHours(p, r.breakMins);
      rows.push({ date: r.date, site: r.site, supervisor: r.recorder, name: p.name, role: p.role, time_in: p.in, time_out: p.out, unpaid_break_mins: r.breakMins, hours: h ? Math.round(h * 100) / 100 : '', notes: p.notes });
    }
  }
  return { cols, rows };
}

/** One register as CSV text. records and src: the web map's own copy, instead of the phone's */
export async function registerCSV(project, type, records = null, src = null) {
  records ||= await db.records(project.id, type);
  const { cols, rows } = type === 'staff' ? staffRows(records) : await registerRows(project, type, records, src);
  return [cols.join(','), ...rows.map((row) => cols.map((c) => csvCell(row[c])).join(','))].join('\r\n');
}

/** A register as columns and flat rows (CSV exports and the ADS deposit pack) */
export async function registerRows(project, type, records = null, src = null) {
  const recs = src ? (t) => src.records(project.id, t) : (t) => db.records(project.id, t);
  records ||= await recs(type);
  const walks = type === 'fieldwalk' || type === 'detect' ? Object.fromEntries((await recs('walk')).map((w) => [w.id, w.number])) : {};
  return { cols: columns(type), rows: records.map((r) => flatten(r, type, walks)) };
}

/** Who owns the data and how it may be reused, for the top of a ZIP (null when not filled in) */
export function licenceText(project) {
  if (!project.licence && !project.rightsHolder) return null;
  const uri = LICENCES[project.licence] || '';
  return [
    `${project.siteCode || ''} ${project.name || ''}`.trim(),
    project.rightsHolder ? `© ${new Date().getFullYear()} ${project.rightsHolder}` : '',
    project.licence ? `Licence: ${project.licence}${uri ? ` (${uri})` : ''}` : '',
    project.oasisId ? `OASIS ID: ${project.oasisId}` : '',
    project.archive ? `Archive: ${project.archive}${project.accession ? `, accession ${project.accession}` : ''}` : '',
  ].filter(Boolean).join('\r\n') + '\r\n';
}
const withLicence = (project, entries) => {
  const t = licenceText(project);
  if (t) entries.push({ name: 'LICENCE.txt', data: new TextEncoder().encode(t) });
  return entries;
};

// ---------- photos ----------

/**
 * Standard file name for a photo image, e.g. "LEI26_P12_3f9a1c2e.jpg".
 * The same name is built by the fw_photo_files database view (tools/make-views.mjs),
 * so QGIS can match database points to the downloaded files. Keep the two in step.
 */
export { imageExt };
export function photoFileName(siteCode, photoNumber, file) {
  const site = String(siteCode || 'SITE').replace(/[^A-Za-z0-9_-]+/g, '_');
  const ext = /png/i.test(file.mime || '') ? 'png' : 'jpg';
  return `${site}_P${photoNumber}_${String(file.id).slice(0, 8)}.${ext}`;
}

async function photoFiles(project) {
  const out = [];
  for (const p of await db.records(project.id, 'photo')) {
    for (const f of await db.filesFor(p.id)) out.push({ photo: p, file: f, name: photoFileName(project.siteCode, p.number, f) });
  }
  return out;
}

/** ZIP of every photo image (named as above) plus the photo register. Downloads any not yet on this phone. */
export async function photosZip(project, onProgress = () => {}) {
  const items = await photoFiles(project);
  const entries = [];
  let missing = 0;
  for (const [i, it] of items.entries()) {
    onProgress(i + 1, items.length);
    const blob = it.file.blob || (await downloadFile(it.file));
    if (!blob) { missing++; continue; }
    entries.push({ name: it.name, data: new Uint8Array(await blob.arrayBuffer()) });
  }
  const enc = new TextEncoder();
  entries.push({ name: 'photo_register.csv', data: enc.encode('\ufeff' + (await registerCSV(project, 'photo'))) });
  const list = ['file_name,photo,subject,facing,contexts', ...items.map((it) =>
    [it.name, 'P' + it.photo.number, it.photo.subject, it.photo.facing, it.photo.contexts].map(csvCell).join(','))];
  entries.push({ name: 'photo_files.csv', data: enc.encode('\ufeff' + list.join('\r\n')) });
  return { blob: makeZip(withLicence(project, entries)), count: items.length - missing, missing };
}

// ---------- drawing sheet scans ----------

/** File extension for a stored image (scans may be PNG or TIFF). Keep in step with gis.fw_scan_ext(). */
function imageExt(mime) {
  const m = String(mime || '').toLowerCase();
  return /png/.test(m) ? 'png' : /tiff?/.test(m) ? 'tif' : /webp/.test(m) ? 'webp' : 'jpg';
}

/**
 * Standard file name for a drawing sheet scan, e.g. "LEI26_D4_3f9a1c2e.jpg".
 * The same name is built by the fw_drawing_files / gis.drawing_scans views
 * (supabase/drawing-scans.sql), so QGIS finds the downloaded file. Keep the two in step.
 */
export function drawingScanFileName(siteCode, drawingNumber, file) {
  const site = String(siteCode || 'SITE').replace(/[^A-Za-z0-9_-]+/g, '_');
  return `${site}_D${drawingNumber}_${String(file.id).slice(0, 8)}.${imageExt(file.mime)}`;
}

/** ZIP of every drawing sheet scan (named as above) plus drawing_files.csv. Downloads any not yet on this phone. */
export async function drawingScansZip(project, onProgress = () => {}) {
  const items = [];
  for (const d of await db.records(project.id, 'drawing')) {
    for (const f of await db.filesFor(d.id)) items.push({ d, file: f, name: drawingScanFileName(project.siteCode, d.number, f) });
  }
  const entries = [];
  let missing = 0;
  for (const [i, it] of items.entries()) {
    onProgress(i + 1, items.length);
    const blob = it.file.blob || (await downloadFile(it.file));
    if (!blob) { missing++; continue; }
    entries.push({ name: it.name, data: new Uint8Array(await blob.arrayBuffer()) });
  }
  const list = ['file_name,drawing,type,scale,sheet,intervention,contexts', ...items.map((it) =>
    [it.name, 'D' + it.d.number, it.d.drawingType, it.d.scale, it.d.sheet, it.d.intervention, it.d.contexts].map(csvCell).join(','))];
  entries.push({ name: 'drawing_files.csv', data: new TextEncoder().encode('\ufeff' + list.join('\r\n')) });
  return { blob: makeZip(withLicence(project, entries)), count: items.length - missing, missing };
}

/** ZIP of every plan and section sketch as a PNG (e.g. LEI26_C1003_plan.png) plus sketch_files.csv.
 *  The names match the sketch_plan_file / sketch_section_file columns on the QGIS linked layers. */
export async function sketchesZip(project, onProgress = () => {}) {
  const items = [];
  for (const [type, letter] of SKETCHED) {
    for (const r of await db.records(project.id, type)) {
      for (const [key, kind] of SKETCH_KINDS) {
        const data = sketchData(r[key]);
        if (data) items.push({ r, type, kind, data, name: sketchFileName(project.siteCode, r.number, kind, letter) });
      }
    }
  }
  const entries = [];
  for (const [i, it] of items.entries()) {
    onProgress(i + 1, items.length);
    const blob = await sketchPNGBlob(it.data, `${project.siteCode} · ${TYPES[it.type].label} ${it.r.number} · ${it.kind === 'plan' ? 'Plan' : 'Section'} sketch`);
    entries.push({ name: it.name, data: new Uint8Array(await blob.arrayBuffer()) });
  }
  const list = ['file_name,context,intervention,sketch,feature', ...items.map((it) =>
    [it.name, it.type === 'context' ? it.r.number : '', it.type === 'context' ? it.r.intervention : it.r.number, it.kind, it.r.feature].map(csvCell).join(','))];
  entries.push({ name: 'sketch_files.csv', data: new TextEncoder().encode('\ufeff' + list.join('\r\n')) });
  return { blob: makeZip(withLicence(project, entries)), count: items.length };
}

// Minimal ZIP writer (no compression — JPEGs don't compress anyway).
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(d) {
  let c = 0xffffffff;
  for (let i = 0; i < d.length; i++) c = CRC_TABLE[(c ^ d[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/**
 * One big file (a photo) as a ZIP entry, without holding every file's contents in memory at once.
 * head: its first 128 KB, for the camera details.
 */
export async function zipBlob(name, blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { entry: { name, blob, crc: crc32(bytes), size: bytes.length }, head: bytes.slice(0, 131072) };
}

/** entries: [{ name, data (Uint8Array) }], or ones from zipBlob */
export function makeZip(entries) {
  if (entries.reduce((t, e) => t + (e.blob ? e.size : e.data.length), 0) > 4e9) throw new Error('it would be over 4 GB, too big for one ZIP file');
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [], central = [];
  let offset = 0, centralSize = 0;
  for (const e of entries) {
    // A file name is built from typed record numbers: keep each folder and file name plain, so a
    // number like "../../x" can't make an unzip tool write outside the folder it's unzipping into.
    // "/" separates the pack's own folders; no part may be empty or start with a dot.
    const name = new TextEncoder().encode(String(e.name).split('/')
      .map((part) => part.replace(/[\\:*?"<>|\x00-\x1f]+/g, '_').replace(/^\.+/, '_'))
      .filter(Boolean).join('/'));
    const crc = e.blob ? e.crc : crc32(e.data), size = e.blob ? e.size : e.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
    h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true);
    h.setUint32(18, size, true); h.setUint32(22, size, true); h.setUint16(26, name.length, true);
    parts.push(h, name, e.blob || e.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true);
    c.setUint32(20, size, true); c.setUint32(24, size, true); c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(c, name);
    offset += 30 + name.length + size;
    centralSize += 46 + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

async function dataURLToBlob(url) {
  return (await fetch(url)).blob();
}

// Photogrammetry sets are hundreds of MB: one that is already uploaded is safe in the photo store, and
// more than this waiting to upload would make a backup file too big to save at all.
const MAX_SET_BACKUP = 150e6;

/** Full backup of one project, photos included. leftOut(n): photogrammetry photos not in it that aren't uploaded either. */
export async function projectBackup(project, { includePhotos = true, leftOut = () => {} } = {}) {
  const records = await db.records(project.id);
  const files = [];
  let sets = 0, left = 0;
  if (includePhotos) {
    for (const r of records) {
      for (const f of await db.filesFor(r.id)) {
        if (!f.blob) continue; // photo from another phone that hasn't been downloaded here
        if (TYPES[r.type]?.photoSet) {
          if (f.uploaded) continue;
          if (sets + f.blob.size > MAX_SET_BACKUP) { left++; continue; }
          sets += f.blob.size;
        }
        files.push({ id: f.id, recordId: f.recordId, projectId: f.projectId, name: f.name, mime: f.mime, data: await blobToDataURL(f.blob) });
      }
    }
  }
  if (left) leftOut(left);
  // "fieldworker-recording" is the app's original name: kept so every version can read every backup
  return JSON.stringify({ app: 'fieldworker-recording', version: 1, exported: new Date().toISOString(), project, records, files });
}

export async function importBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This is not an OpenTrowel backup file.'); }
  if (!['fieldworker-recording', 'opentrowel'].includes(data.app) || !data.project) throw new Error('This is not an OpenTrowel backup file.');
  const records = data.records || [];
  const fileList = data.files || [];
  if (!data.project.id || !Array.isArray(records) || !Array.isArray(fileList) || records.some((r) => !r || !r.id)) {
    throw new Error('This backup file is damaged, so nothing was imported.');
  }
  // Only plain ids and photos (or PDFs), as the app makes them and the database insists on. Anything
  // else means the file was changed by hand, and could put someone else's links or pages in the app.
  const plain = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id);
  if (!plain(data.project.id) || records.some((r) => !plain(r.id) || !plain(r.projectId) || !/^[a-z]{1,20}$/.test(r.type || ''))
    || fileList.some((f) => f && ((f.id && !plain(f.id)) || !plain(f.recordId) || (f.projectId && !plain(f.projectId))
      || !(f.mime === 'application/pdf' || isPicture({ mime: f.mime, name: f.name }))))) {
    throw new Error('This backup file has been changed since the app made it, so nothing was imported.');
  }
  // Decode every photo first. If one is damaged, stop before anything is written,
  // so a failed import never leaves a half-restored project behind.
  const blobs = [];
  for (const f of fileList) {
    try {
      if (!f || !f.id || !/^data:/.test(f.data || '')) throw new Error();
      blobs.push(new Blob([await dataURLToBlob(f.data)], { type: f.mime || 'image/jpeg' })); // its listed type, never the one inside the data
    } catch {
      const name = f && f.name ? `Photo ${f.name}` : 'A photo';
      throw new Error(`${name} in this backup is damaged, so nothing was imported.`);
    }
  }
  const existing = await db.get('projects', data.project.id);
  if (existing && !confirm(`Project ${existing.siteCode} already exists on this device. Overwrite it with the backup?`)) return null;
  // Imported items are marked "dirty" so they upload to the shared database (when sharing is on).
  await db.put('projects', { ...data.project, dirty: true });
  const projectOf = {};
  for (const r of records) {
    projectOf[r.id] = r.projectId;
    await db.put('records', { ...r, dirty: true });
  }
  for (const [i, f] of fileList.entries()) {
    await db.put('files', {
      id: f.id, recordId: f.recordId, projectId: f.projectId || projectOf[f.recordId], name: f.name, mime: f.mime,
      blob: blobs[i], dirty: true, updated: new Date().toISOString(),
    });
  }
  return data.project;
}

export function download(filename, content, mime = 'text/plain') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  // inside an open modal dialog the rest of the page is inert, so the link goes in the dialog
  ([...document.querySelectorAll('dialog[open]')].pop() || document.body).appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
