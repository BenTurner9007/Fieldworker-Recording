// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Photogrammetry models: the photos for one model kept together, with its ground control points.
// The app doesn't make the model: the web map hands over a ZIP (js/model-pack.js) to process
// in Metashape, WebODM or similar.
//
// Control points are numbered model.point: 1.1, 1.2, 1.3… on model 1. The record keeps
//   gcps: [{ p: 1, note, e, n, z }]   p = the point's own number; e, n, z only if typed by hand
//         [{ p: 3, gone: true }]      taken off after it was saved, so 1.3 is never given out again
// Coordinates normally come from the survey: points on gis.ground_control_points whose point_no
// is the same number (1.1, or M1.1 / GCP 1.1). Keep in step with supabase/photogrammetry.sql.

import { icon } from './icons.js';
import { isPicture } from './helpers.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const GCP_LAYER = 'ground_control_points';
export const MAX_PHOTO = 25 * 1024 * 1024; // the photo store's limit for one file
const SAME = 0.03; // metres: a point surveyed twice that differs by more than this is flagged

/** "1.2", "M1.2" or "GCP 1.2" → { model: '1', p: 2 }; null for anything else (GCP1 is site control). */
export function gcpParts(v) {
  const m = /^(?:gcp|m)?[\s_-]*0*(\d+[a-z]?)\.0*(\d+)$/i.exec(String(v ?? '').trim());
  return m ? { model: m[1].toLowerCase(), p: Number(m[2]) } : null;
}
const modelNo = (v) => String(v ?? '').trim().replace(/^m\s*/i, '').replace(/^0+(?=\d)/, '').toLowerCase();

/** The control points listed on a record (not the ones taken off). */
export const gcpsOf = (r) => (Array.isArray(r?.gcps) ? r.gcps : []).filter((g) => g && !g.gone);

const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const flat = (geom) => (geom?.type === 'Point' ? geom.coordinates : geom?.type === 'MultiPoint' ? geom.coordinates[0] : null);

/**
 * A model's control points with their coordinates: the surveyed ones first choice, else those typed
 * on the form. feats: the site's ground_control_points layer. Points surveyed under this model's
 * number but not listed on the form are included (listed: false).
 * [{ p, no, note, e, n, z, hAcc, vAcc, method, date, source: 'survey' | 'typed' | '', listed, times, apart }]
 */
export function resolveGcps(record, feats) {
  const me = modelNo(record?.number);
  const seen = new Map();
  for (const f of feats || []) {
    const g = gcpParts(f.props?.point_no);
    if (!g || g.model !== me) continue;
    const c = flat(f.geom), p = f.props;
    const e = num(c?.[0]) ?? num(p.easting), n = num(c?.[1]) ?? num(p.northing);
    if (e == null || n == null) continue;
    // QField saves 0 when there was no height
    const z = num(p.height) || num(c?.[2]) || null;
    const at = { e, n, z, hAcc: num(p.horiz_accuracy), vAcc: num(p.vert_accuracy), method: p.survey_method || '', date: String(p.survey_date || '').slice(0, 10), when: String(p.survey_date || p.edited_at || '') };
    if (!seen.has(g.p)) seen.set(g.p, []);
    seen.get(g.p).push(at);
  }
  const listed = gcpsOf(record);
  const row = (p, g) => {
    // Surveyed more than once: the latest is used, and how far apart they are is shown
    const pts = (seen.get(p) || []).sort((a, b) => b.when.localeCompare(a.when));
    const base = { p, no: `${me}.${p}`, note: g?.note || '', listed: !!g };
    if (pts.length) {
      const apart = Math.max(0, ...pts.map((q) => Math.hypot(q.e - pts[0].e, q.n - pts[0].n, q.z != null && pts[0].z != null ? q.z - pts[0].z : 0)));
      const { when, ...at } = pts[0];
      return { ...base, ...at, source: 'survey', times: pts.length, apart: apart > SAME ? apart : 0 };
    }
    const e = num(g?.e), n = num(g?.n), z = num(g?.z);
    return e != null && n != null
      ? { ...base, e, n, z, hAcc: null, vAcc: null, method: 'Typed on the form', date: '', source: 'typed', times: 0, apart: 0 }
      : { ...base, e: null, n: null, z: null, hAcc: null, vAcc: null, method: '', date: '', source: '', times: 0, apart: 0 };
  };
  const out = listed.map((g) => row(Number(g.p), g));
  const have = new Set(out.map((g) => g.p));
  for (const p of seen.keys()) if (!have.has(p)) out.push(row(p, null));
  return out.sort((a, b) => a.p - b.p);
}

/** Outside Great Britain's grid, or eastings and northings that look swapped or cut short. */
export const offGrid = (g) => g.e != null && (g.e < 1000 || g.e > 700000 || g.n < 1000 || g.n > 1300000);

/** What is wrong with a point, in a few words ('' if nothing). */
export function gcpProblem(g) {
  if (!g.source) return 'No coordinates yet';
  if (offGrid(g)) return 'Not a British National Grid position';
  if (g.z == null) return 'No height';
  if (g.apart) return `Surveyed ${g.times} times, up to ${g.apart.toFixed(2)} m apart: the latest is used`;
  return '';
}
/** Can the point be used to process the model? It needs all three coordinates. */
export const gcpReady = (g) => !!g.source && g.z != null && !offGrid(g);

/** For the CSV registers and the change history: "1.1 445000.120 335000.450 52.180 (SE corner); 1.2". */
export const gcpText = (list, model = '') => (Array.isArray(list) ? list : []).filter((g) => g && !g.gone)
  .map((g) => [`${model === '' ? 'point ' : `${model}.`}${g.p}`, ...[g.e, g.n, g.z].map(num).filter((v) => v != null), g.note && `(${g.note})`].filter(Boolean).join(' ')).join('; ');

/** Prompts for a model worth a second look (js/schema.js check). */
export function modelIssues(r) {
  const out = [];
  const find = r.subject === 'Find';
  if (!String(r.contexts || '').trim() && !['Trench', 'Open area'].includes(r.subject)) out.push({ text: 'No contexts given: which ones does the model show?', short: 'contexts', key: 'contexts' });
  if (!(Number(r.photoCount) > 0)) out.push({ text: 'No photos added yet', short: 'photos', key: null });
  const n = gcpsOf(r).length;
  if (!find && n < 4) out.push({ text: `${n ? `Only ${n} control point${n === 1 ? '' : 's'}` : 'No control points'} listed: 3 is the least that will place a model, and 4 or more let you check it`, short: 'control points', key: 'gcps' });
  if (find && !String(r.scaleBars || '').trim()) out.push({ text: 'No scale bar given: a find’s model has no size without one', short: 'scale bar', key: 'scaleBars' });
  return out;
}

const m3 = (v) => Number(v).toFixed(3);

/** The control points as a table, for reading (web map record, printed sheets). */
export function gcpTableHTML(rows) {
  if (!rows.length) return '';
  return `<div class="gcp-wrap"><table class="mini gcp-table"><tr><th>GCP</th><th>Easting</th><th>Northing</th><th>Height</th><th>Where</th></tr>${rows.map((g) => {
    const bad = gcpProblem(g);
    return `<tr><td><b>${esc(g.no)}</b></td>${g.source ? `<td>${m3(g.e)}</td><td>${m3(g.n)}</td><td>${g.z == null ? '' : m3(g.z)}</td>` : '<td colspan="3"></td>'}
      <td>${esc(g.note)}${g.listed ? '' : ' <span class="muted">(surveyed, not listed on the form)</span>'}${g.source === 'typed' ? ' <span class="muted">(typed by hand)</span>' : ''}${bad ? ` <span class="gcp-bad">${esc(bad)}</span>` : ''}</td></tr>`;
  }).join('')}</table></div>`;
}

// ---------- the control points on the form (phone, and Edit on the web map) ----------

export const gcpFieldHTML = (f, value) => `<fieldset class="field wide gcp-field" data-key="${f.key}"><legend>${esc(f.label)}</legend>
  <input type="hidden" id="f-${f.key}" name="${f.key}" value="${esc(JSON.stringify(Array.isArray(value) ? value : []))}">
  <p class="muted small gcp-help">Mark each target on the ground with its number <strong>before</strong> taking the photos. The surveyor records it on the <strong>ground control points</strong> layer with the same number as its point no.</p>
  <ul class="gcp-list"></ul>
  <button type="button" class="btn gcp-add"></button></fieldset>`;

/**
 * Wire up the control point list. number: () → the model's number as typed;
 * feats: the ground_control_points layer; saved: the record as it was opened (null if new).
 */
export function attachGcps(form, { number, feats = [], saved = null }) {
  const box = form.querySelector('.gcp-field');
  if (!box) return;
  const $in = box.querySelector('input[type="hidden"]'), $list = box.querySelector('.gcp-list'), $add = box.querySelector('.gcp-add');
  let list = [];
  try { list = JSON.parse($in.value) || []; } catch { /* start empty */ }
  const wasSaved = new Set((Array.isArray(saved?.gcps) ? saved.gcps : []).map((g) => Number(g.p)));
  const rows = () => resolveGcps({ number: number(), gcps: list }, feats);
  // Never a number that has been used, on the form or on the survey
  const next = () => Math.max(0, ...list.map((g) => Number(g.p) || 0), ...rows().map((g) => g.p)) + 1;
  const store = () => { $in.value = JSON.stringify(list); };
  const status = (g) => {
    const bad = gcpProblem(g);
    const pos = g.source ? `E ${m3(g.e)} · N ${m3(g.n)}${g.z == null ? '' : ` · ${m3(g.z)} m`}` : '';
    return `<span class="${!g.source ? 'muted' : bad ? 'gcp-bad' : 'gcp-ok'}">${g.source === 'survey' ? 'Surveyed: ' : g.source ? 'Typed: ' : ''}${pos}${bad ? `${pos ? '. ' : ''}${esc(g.source ? bad : 'Not surveyed yet')}` : ''}</span>`;
  };
  const draw = () => {
    const no = modelNo(number()) || '?';
    $list.innerHTML = rows().map((g) => {
      const own = list.find((x) => !x.gone && Number(x.p) === g.p);
      const typed = g.source !== 'survey';
      return `<li data-p="${g.p}"><strong class="gcp-no">${esc(`${no}.${g.p}`)}</strong>
        <div class="gcp-body">${own ? `<input type="text" data-k="note" value="${esc(own.note || '')}" placeholder="Where it is, e.g. NE corner" aria-label="Where ${esc(no)}.${g.p} is">` : '<span class="muted">Surveyed, but not listed here</span>'}
          <small class="gcp-status">${status(g)}</small>
          ${own && typed ? `<details${own.e || own.n || own.z ? ' open' : ''}><summary>Type the coordinates</summary><div class="gcp-xyz">
            ${[['e', 'Easting'], ['n', 'Northing'], ['z', 'Height (m OD)']].map(([k, l]) => `<label>${l}<input type="number" step="any" inputmode="decimal" data-k="${k}" value="${esc(own[k] ?? '')}"></label>`).join('')}</div></details>` : ''}</div>
        ${own ? `<button type="button" class="x" data-off aria-label="Take ${esc(no)}.${g.p} off">✕</button>` : `<button type="button" class="btn small" data-on>List it</button>`}</li>`;
    }).join('') || '<li class="gcp-none muted">No control points yet</li>';
    $add.textContent = `＋ Add ${no}.${next()}`;
  };
  const changed = () => { store(); draw(); $in.dispatchEvent(new Event('input', { bubbles: true })); $in.dispatchEvent(new Event('change', { bubbles: true })); };
  $add.onclick = () => {
    list.push({ p: next() });
    changed();
    $list.querySelector('li:last-child [data-k="note"]')?.focus();
  };
  $list.addEventListener('input', (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    const p = Number(e.target.closest('li').dataset.p), g = list.find((x) => !x.gone && Number(x.p) === p);
    if (e.target.value.trim() === '') delete g[k]; else g[k] = k === 'note' ? e.target.value : Number(e.target.value);
    store();
    e.target.closest('li').querySelector('.gcp-status').innerHTML = status(rows().find((x) => x.p === p));
  });
  $list.addEventListener('click', (e) => {
    const p = Number(e.target.closest('li')?.dataset.p);
    if (e.target.closest('[data-on]')) list = [...list.filter((x) => Number(x.p) !== p), { p }];
    else if (e.target.closest('[data-off]')) {
      // One that was saved may already be on a target: its number is kept aside, not given out again
      list = list.filter((x) => Number(x.p) !== p);
      if (wasSaved.has(p)) list.push({ p, gone: true });
    } else return;
    list.sort((a, b) => a.p - b.p);
    changed();
  });
  // The model's number changed: its points are renumbered with it
  form.querySelector('[name="number"]')?.addEventListener('input', draw);
  draw();
}

// ---------- the photos on the form (phone) ----------

export const photoSetHTML = () => `<fieldset class="panel" id="photo-set"><legend>Photos</legend>
  <p id="set-count" aria-live="polite"></p>
  <div class="row wrap">
    <label class="btn primary">${icon('image')} Add photos<input type="file" accept="image/*" id="set-many" multiple hidden></label>
    <label class="btn">${icon('camera')} Take one<input type="file" accept="image/*" capture="environment" id="set-one" hidden></label>
  </div>
  <p class="muted small">Quickest: take the whole set with the phone’s own camera app, then tap <strong>Add photos</strong> and pick them all. They’re kept at full size, with their camera details, and go up last so your records aren’t held up. A set can be a few hundred MB: use Wi-Fi if you can.</p>
  <details class="set-tips"><summary>Getting a good set</summary><ul>
    <li>Put out the targets and scale bars first, and don’t move them.</li>
    <li>Overlap each photo with the last by about two thirds.</li>
    <li>Walk right round it: one ring looking down, one lower down, then some from above.</li>
    <li>Get every control point sharp in at least three photos.</li>
    <li>Keep the zoom the same. No flash, and try for even light: shade the lot or none of it.</li>
  </ul></details>
  <div class="thumbs set-thumbs" id="thumbs"></div>
</fieldset>`;

const mb = (b) => (b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

/** A small picture for the form, so 60 full-size photos aren't all opened at once. '' if it can't be read. */
async function thumbOf(blob) {
  try {
    const bmp = await createImageBitmap(blob, { resizeWidth: 200, resizeQuality: 'medium' });
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    c.getContext('2d').drawImage(bmp, 0, 0);
    bmp.close?.();
    return c.toDataURL('image/jpeg', 0.7);
  } catch { return ''; }
}

/**
 * Camera details from a JPEG's EXIF: { camera, focal (mm), focal35 (mm), taken }. null if it has none, which
 * is what happens to a photo sent by WhatsApp or edited. bytes: the start of the file (128 KB is plenty).
 */
export function exifOf(bytes) {
  try {
    const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (d.getUint16(0) !== 0xffd8) return null;
    let i = 2;
    while (i + 10 < d.byteLength) {
      const mark = d.getUint16(i), len = d.getUint16(i + 2);
      if ((mark & 0xff00) !== 0xff00 || mark === 0xffda) return null;
      if (mark === 0xffe1 && d.getUint32(i + 4) === 0x45786966) break; // "Exif"
      i += 2 + len;
    }
    const t = i + 10; // the TIFF header everything is counted from
    const le = d.getUint16(t) === 0x4949;
    const u16 = (o) => d.getUint16(t + o, le), u32 = (o) => d.getUint32(t + o, le);
    const read = (at) => {
      const out = {};
      for (let k = 0, n = u16(at); k < n; k++) {
        const o = at + 2 + k * 12, type = u16(o + 2), count = u32(o + 4);
        if (type === 2) {
          const s = count > 4 ? u32(o + 8) : o + 8;
          out[u16(o)] = String.fromCharCode(...new Uint8Array(d.buffer, d.byteOffset + t + s, count)).replace(/\0.*$/s, '').trim();
        } else if (type === 5) { const s = u32(o + 8), b = u32(s + 4); out[u16(o)] = b ? u32(s) / b : 0; }
        else if (type === 12) out[u16(o)] = d.getFloat64(t + u32(o + 8), le);
        else out[u16(o)] = type === 3 ? u16(o + 8) : u32(o + 8);
      }
      return out;
    };
    const main = read(u32(4)), sub = main[0x8769] ? read(main[0x8769]) : {};
    const make = main[0x010f] || '', model = main[0x0110] || '';
    return { camera: model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`.trim(),
      focal: sub[0x920a] ? Math.round(sub[0x920a] * 100) / 100 : '', focal35: sub[0xa405] || '', taken: sub[0x9003] || main[0x0132] || '' };
  } catch { return null; }
}

/**
 * Wire up the photo set. saved: files already on the record; pending / removed: the form's own lists,
 * changed in place; count(n): tell the form how many there are now; make(file) → a new file entry;
 * fetchFile(f) → its blob from the photo store; storeThumb(f): keep a small picture made here.
 */
export function attachPhotoSet(form, { saved, pending, removed, count, make, fetchFile, storeThumb = () => {}, toast, touch }) {
  const $n = form.querySelector('#set-count'), $box = form.querySelector('#thumbs');
  const items = () => [...saved.filter((f) => !removed.includes(f.id)), ...pending];
  const say = (busy = '') => {
    const list = items(), up = list.filter((f) => !f.uploaded && f.blob);
    const plain = pending.filter((f) => f.exif === false).length;
    $n.innerHTML = busy || (list.length
      ? `<strong>${list.length} photo${list.length === 1 ? '' : 's'}</strong>${up.length ? ` · ${up.length} still to upload (${mb(up.reduce((t, f) => t + f.blob.size, 0))})` : ' · all uploaded'}${
        plain ? `<br><span class="gcp-bad">${plain} ha${plain === 1 ? 's' : 've'} no camera details, so ${plain === 1 ? 'it' : 'they'} may not process well. Use the originals, not copies sent by WhatsApp or edited.</span>` : ''}`
      : 'No photos yet.');
  };
  const drawn = new Map(); // file id → its tile, so adding to a set of 60 doesn't draw them all again
  const tile = (f) => {
    const fig = document.createElement('figure');
    const face = document.createElement('button');
    face.type = 'button';
    face.className = 'set-pic';
    const name = f.name || 'photo';
    const show = () => { face.innerHTML = f.thumb ? `<img src="${esc(f.thumb)}" alt="${esc(name)}">` : `<span>${icon('camera')}<small>${esc(name)}</small></span>`; };
    show();
    face.setAttribute('aria-label', `Open ${name}`);
    face.onclick = async () => {
      const tab = window.open('', '_blank');
      const blob = f.blob || (await fetchFile(f).catch(() => null));
      if (!blob) { tab?.close(); toast('Not on this phone: try again with signal', 'err'); return; }
      const url = URL.createObjectURL(blob);
      if (tab) tab.location = url;
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      if (!f.thumb) { f.thumb = await thumbOf(blob); show(); if (f.thumb) storeThumb(f); }
    };
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'x';
    x.textContent = '✕';
    x.setAttribute('aria-label', `Remove ${name}`);
    x.onclick = () => {
      const i = pending.indexOf(f);
      if (i >= 0) pending.splice(i, 1); else removed.push(f.id);
      draw(); count(items().length); touch();
    };
    fig.append(face, x);
    return fig;
  };
  const draw = () => {
    const list = items(), ids = new Set(list.map((f) => f.id));
    for (const [id, el] of drawn) if (!ids.has(id)) { el.remove(); drawn.delete(id); }
    for (const f of list) if (!drawn.has(f.id)) { const el = tile(f); drawn.set(f.id, el); $box.append(el); }
    say();
  };
  const add = async (e) => {
    const files = [...e.target.files];
    const bad = [];
    let same = 0, done = 0;
    // Room for them on the phone (kept twice for a moment: as the draft, then as the saved record)
    const room = await navigator.storage?.estimate?.().catch(() => null);
    const need = files.reduce((t, f) => t + f.size, 0) * 2;
    if (room?.quota && need > room.quota - (room.usage || 0)) {
      e.target.value = '';
      toast(`Not enough room on this phone for ${files.length} photo${files.length === 1 ? '' : 's'}`, 'err');
      return;
    }
    for (const file of files) {
      say(`Adding ${++done} of ${files.length}…`);
      if (!file.type || !isPicture(file)) { bad.push(`${file.name} isn’t a picture the app can keep`); continue; }
      if (file.size > MAX_PHOTO) { bad.push(`${file.name} is over 25 MB`); continue; }
      // Picked twice (iPhones call every shot from "Take one" image.jpg, so the size counts too)
      if (items().some((f) => f.name === file.name && f.blob?.size === file.size)) { same++; continue; }
      const f = make(file);
      f.exif = /jpe?g/i.test(file.type) ? !!exifOf(new Uint8Array(await file.slice(0, 131072).arrayBuffer()))?.focal : null;
      f.thumb = await thumbOf(file);
      pending.push(f);
      draw();
    }
    e.target.value = '';
    draw();
    count(items().length);
    touch();
    if (bad.length) toast(bad.length === 1 ? bad[0] : `${bad.length} not added: ${bad[0]}…`, 'err');
    else if (same) toast(`${same} already in the set, so not added again`);
  };
  form.querySelector('#set-many').onchange = add;
  form.querySelector('#set-one').onchange = add;
  draw();
}
