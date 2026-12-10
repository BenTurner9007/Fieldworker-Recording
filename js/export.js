// Fieldworker Recording · Copyright (c) 2026 Ben Turner. All rights reserved. See LICENSE.
// Exports: CSV registers, GeoJSON for QGIS / ArcGIS Pro, and full JSON backups.
import { db } from './db.js';
import { TYPES, RELATIONSHIPS, staffHours } from './schema.js';
import { downloadFile } from './sync.js';

const LOCATION_COLS = ['latitude', 'longitude', 'accuracy_m', 'easting', 'northing', 'gridRef'];

function csvCell(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'boolean') v = v ? 'Y' : 'N';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function relationshipText(r) {
  return (r.relationships || [])
    .map((x) => `${RELATIONSHIPS[x.rel] || x.rel} ${x.target}${x.certainty ? ` (${x.certainty.toLowerCase()})` : ''}`)
    .join('; ');
}

function flatten(record, type) {
  const def = TYPES[type];
  const row = def.noNumber ? {} : { number: def.prefix + record.number };
  for (const f of def.fields) row[f.key] = record[f.key];
  if (type === 'context') row.relationships = relationshipText(record);
  if (def.history) row.interpretation_history = (record.interpretationHistory || [])
    .map((h) => `${String(h.at || '').slice(0, 10)}: ${h.interpretation || '—'}${h.confidence ? ` (${h.confidence.toLowerCase()})` : ''}`).join('; ');
  if (def.location) {
    const loc = record.location || {};
    row.latitude = loc.lat;
    row.longitude = loc.lon;
    row.accuracy_m = loc.accuracy != null ? Math.round(loc.accuracy) : undefined;
    row.easting = loc.easting != null ? loc.easting.toFixed(1) : undefined;
    row.northing = loc.northing != null ? loc.northing.toFixed(1) : undefined;
    row.gridRef = loc.gridRef;
  }
  row.updated = record.updated;
  return row;
}

function columns(type) {
  const def = TYPES[type];
  const cols = [...(def.noNumber ? [] : ['number']), ...def.fields.map((f) => f.key)];
  if (type === 'context') cols.push('relationships');
  if (def.history) cols.push('interpretation_history');
  if (def.location) cols.push(...LOCATION_COLS);
  cols.push('updated');
  return cols;
}

export async function registerCSV(project, type) {
  const records = await db.records(project.id, type);
  // Staff log: one row per person per day (easy to total up in Excel)
  if (type === 'staff') {
    const cols = ['date', 'site', 'supervisor', 'name', 'role', 'time_in', 'time_out', 'unpaid_break_mins', 'hours', 'notes'];
    const lines = [cols.join(',')];
    for (const r of [...records].sort((a, b) => String(a.date).localeCompare(String(b.date)))) {
      for (const p of r.staff || []) {
        const h = staffHours(p, r.breakMins);
        lines.push([r.date, r.site, r.recorder, p.name, p.role, p.in, p.out, r.breakMins, h ? Math.round(h * 100) / 100 : '', p.notes].map(csvCell).join(','));
      }
    }
    return lines.join('\r\n');
  }
  const cols = columns(type);
  const lines = [cols.join(',')];
  for (const r of records) {
    const row = flatten(r, type);
    lines.push(cols.map((c) => csvCell(row[c])).join(','));
  }
  return lines.join('\r\n');
}

// ---------- photos ----------

/**
 * Standard file name for a photo image, e.g. "LEI26_P12_3f9a1c2e.jpg".
 * The same name is built by the fw_photo_files database view (tools/make-views.mjs),
 * so QGIS can match database points to the downloaded files. Keep the two in step.
 */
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
  return { blob: makeZip(entries), count: items.length - missing, missing };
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
export function makeZip(entries) {
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [], central = [];
  let offset = 0, centralSize = 0;
  for (const e of entries) {
    const name = new TextEncoder().encode(e.name);
    const crc = crc32(e.data), size = e.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
    h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true);
    h.setUint32(18, size, true); h.setUint32(22, size, true); h.setUint16(26, name.length, true);
    parts.push(h, name, e.data);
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

/** GeoJSON in WGS84 (EPSG:4326) — opens directly in QGIS and ArcGIS Pro. BNG coords kept as attributes. */
export async function projectGeoJSON(project) {
  const records = await db.records(project.id);
  const names = {};
  for (const it of await photoFiles(project)) (names[it.photo.id] ||= []).push(it.name);
  const features = records
    .filter((r) => r.location && r.location.lat != null)
    .map((r) => {
      const props = { record_type: r.type, site_code: project.siteCode, ...flatten(r, r.type) };
      if (names[r.id]) { props.photo_file = names[r.id][0]; props.photo_files = names[r.id].join('; '); }
      delete props.latitude;
      delete props.longitude;
      for (const k of Object.keys(props)) if (props[k] === undefined || props[k] === '') delete props[k];
      return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [r.location.lon, r.location.lat] },
        properties: props,
      };
    });
  return JSON.stringify({ type: 'FeatureCollection', name: `${project.siteCode}_points`, features }, null, 2);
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

/** Full backup of one project, photos included. */
export async function projectBackup(project, { includePhotos = true } = {}) {
  const records = await db.records(project.id);
  const files = [];
  if (includePhotos) {
    for (const r of records) {
      for (const f of await db.filesFor(r.id)) {
        if (!f.blob) continue; // photo from another phone that hasn't been downloaded here
        files.push({ id: f.id, recordId: f.recordId, projectId: f.projectId, name: f.name, mime: f.mime, data: await blobToDataURL(f.blob) });
      }
    }
  }
  return JSON.stringify({ app: 'fieldworker-recording', version: 1, exported: new Date().toISOString(), project, records, files });
}

export async function importBackup(text) {
  const data = JSON.parse(text);
  if (data.app !== 'fieldworker-recording' || !data.project) throw new Error('This is not a Fieldworker Recording backup file.');
  const existing = await db.get('projects', data.project.id);
  if (existing && !confirm(`Project ${existing.siteCode} already exists on this device. Overwrite it with the backup?`)) return null;
  // Imported items are marked "dirty" so they upload to the shared database (when sharing is on).
  await db.put('projects', { ...data.project, dirty: true });
  const projectOf = {};
  for (const r of data.records || []) {
    projectOf[r.id] = r.projectId;
    await db.put('records', { ...r, dirty: true });
  }
  for (const f of data.files || []) {
    await db.put('files', {
      id: f.id, recordId: f.recordId, projectId: f.projectId || projectOf[f.recordId], name: f.name, mime: f.mime,
      blob: await dataURLToBlob(f.data), dirty: true, updated: new Date().toISOString(),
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
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
