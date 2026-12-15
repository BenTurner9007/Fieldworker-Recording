// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Custom forms: registers that people design in the app (More → Custom forms), without editing
// js/schema.js. Each form is kept as a 'formdef' record in its project, so it syncs to the
// team like everything else. Its records are ordinary records whose type is the form's code
// ("cf" + 8 letters), so lists, numbering, pictures, exports and the deposit pack all work.
//
// In Supabase the records are in fw_records like the rest. supabase/custom-forms.sql adds
// views over them (fw_custom_forms, fw_custom_records, fw_custom_values) and
// fw_make_form_views(), which the database owner runs to give each form its own typed view
// (fw_form_<name>) for QGIS and the Table Editor.

import { TYPES, niceDate } from './schema.js';

// The data types people choose from. `app` is how the form shows it (a js/schema.js field).
export const DATA_TYPES = {
  text: { label: 'Short text', app: { type: 'text' }, sql: 'text' },
  textarea: { label: 'Long text (paragraphs)', app: { type: 'textarea', wide: true }, sql: 'text' },
  integer: { label: 'Whole number', app: { type: 'number', step: 1 }, sql: 'integer' },
  decimal: { label: 'Decimal number', app: { type: 'number' }, sql: 'numeric' },
  date: { label: 'Date', app: { type: 'date' }, sql: 'date' },
  time: { label: 'Time', app: { type: 'time' }, sql: 'time' },
  yesno: { label: 'Yes / No (tick box)', app: { type: 'checkbox' }, sql: 'boolean' },
  choice: { label: 'Pick one from a list', app: { type: 'select' }, sql: 'text', options: true },
  multi: { label: 'Tick any from a list', app: { type: 'tags', wide: true }, sql: 'text (joined with "; ")', options: true },
  context: { label: 'Context number', app: { type: 'ref', refType: 'context' }, sql: 'text' },
  period: { label: 'Period (Historic England list)', app: { type: 'text', list: 'period-list' }, sql: 'text' },
};

// Column names the app or the database already use
export const RESERVED = new Set(['id', 'type', 'number', 'recorder', 'date', 'location', 'relationships', 'updated', 'deleted',
  'dirty', 'files', 'track', 'active', 'latitude', 'longitude', 'easting', 'northing', 'geom', 'site_code', 'project_id',
  'record_id', 'record_no', 'record_date', 'form', 'form_code', 'form_name', 'data', 'synced_at', 'synced_by', 'updated_at', 'updated_by']);

export const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;
export const CODE_RE = /^cf[a-z]{8}$/;
export const VIEW_RE = /^fw_form_[a-z0-9_]{1,40}$/;

const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/** A column name from a field name: "Depth to natural (m)" → depth_to_natural_m */
export function keyFor(label, taken = new Set()) {
  let k = slug(label).slice(0, 36) || 'field';
  if (!/^[a-z]/.test(k)) k = 'f_' + k;
  k = k.slice(0, 36);
  let out = k, i = 2;
  while (RESERVED.has(out) || taken.has(out)) out = `${k}_${i++}`;
  return out;
}

/** The database view a form's records get: fw_form_test_pits */
export const viewNameFor = (plural) => 'fw_form_' + (slug(plural).slice(0, 40) || 'records');

/** A new form's record type: "cf" + 8 random letters (the database only takes plain lower-case types). */
export function newCode() {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return 'cf' + [...b].map((x) => String.fromCharCode(97 + (x % 26))).join('');
}

/** "Test pit" → "Test pits" (people can change it). */
export const pluralOf = (name) => {
  const n = String(name || '').trim();
  if (!n) return '';
  if (/[^aeiou]y$/i.test(n)) return n.slice(0, -1) + 'ies';
  if (/(s|x|z|ch|sh)$/i.test(n)) return n + 'es';
  return n + 's';
};

/** Problems with a form before it's saved (empty list = fine). */
export function checkForm(form, others = []) {
  const out = [];
  if (!String(form.name || '').trim()) out.push('Give the form a name');
  if (!CODE_RE.test(form.code || '')) out.push('The form has no valid code');
  if (!VIEW_RE.test(form.viewName || '')) out.push('The form has no valid database view name');
  if (others.some((o) => o.id !== form.id && String(o.name).trim().toLowerCase() === String(form.name).trim().toLowerCase()))
    out.push(`This project already has a form called “${form.name}”`);
  if (others.some((o) => o.id !== form.id && o.viewName === form.viewName))
    out.push(`Another form already uses the database view ${form.viewName}: change the plural name`);
  if (Object.values(TYPES).some((d) => !d.custom && [d.label, d.plural].some((x) => String(x).toLowerCase() === String(form.name).trim().toLowerCase())))
    out.push(`“${form.name}” is already a built-in register`);
  const fields = form.fields || [];
  if (!fields.length) out.push('Add at least one field');
  const seen = new Set(), labels = new Set();
  fields.forEach((f, i) => {
    const n = `Field ${i + 1}`;
    if (!String(f.label || '').trim()) out.push(`${n}: give it a name`);
    else if (labels.has(f.label.trim().toLowerCase())) out.push(`${n}: there is already a field called “${f.label}”`);
    labels.add(String(f.label || '').trim().toLowerCase());
    if (!DATA_TYPES[f.dataType]) out.push(`${n}: choose a data type`);
    if (!KEY_RE.test(f.key || '')) out.push(`${n}: the column name must start with a letter and use only a–z, 0–9 and _ (up to 40)`);
    else if (RESERVED.has(f.key)) out.push(`${n}: “${f.key}” is used by the app already: choose another column name`);
    else if (seen.has(f.key)) out.push(`${n}: column name “${f.key}” is used twice`);
    seen.add(f.key);
    if (DATA_TYPES[f.dataType]?.options && !(f.options || []).filter(Boolean).length) out.push(`${n}: add the choices, one per line`);
  });
  return out;
}

/** The register definition (as in js/schema.js TYPES) for a form. */
export function typeDef(form) {
  const userFields = (form.fields || []).filter((f) => DATA_TYPES[f.dataType] && KEY_RE.test(f.key)).map((f) => ({
    ...DATA_TYPES[f.dataType].app,
    key: f.key,
    label: f.label,
    ...(f.hint ? { hint: f.hint } : {}),
    ...(f.required ? { required: true } : {}),
    ...(DATA_TYPES[f.dataType].options ? { options: (f.options || []).filter(Boolean) } : {}),
    ...(f.dataType === 'textarea' ? { rows: 4 } : {}),
  }));
  const shown = (r, f) => {
    const v = r[f.key];
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '';
    if (f.type === 'checkbox') return v ? f.label : '';
    if (Array.isArray(v)) return v.join(', ');
    return f.type === 'date' ? niceDate(v) : String(v);
  };
  const firstText = userFields.find((f) => ['text', 'select'].includes(f.type));
  const numbered = form.numbered !== false;
  return {
    label: form.name,
    plural: form.plural || pluralOf(form.name),
    custom: true,
    group: 'custom',
    formId: form.id,
    projectId: form.projectId,
    view: form.viewName,
    prefix: numbered ? String(form.prefix || '') : '',
    startNumber: 1,
    ...(numbered ? {} : { noNumber: true, blockSize: 0, name: (r) => (firstText && shown(r, firstText)) || `${form.name} ${niceDate(r.date)}` }),
    hasImages: !!form.pictures,
    imagesLabel: 'Pictures',
    intro: form.instructions || '',
    summary: (r) => userFields.filter((f) => f !== (numbered ? null : firstText)).map((f) => shown(r, f)).filter(Boolean).slice(0, 3).join(' — ')
      .replace(/\s+/g, ' ').slice(0, 120),
    fields: [
      ...(form.gps ? [{ key: 'location', label: 'Position (GPS)', type: 'gps', hint: 'Taken automatically. Wait until it settles.' }] : []),
      ...userFields,
      { key: 'recorder', label: 'Recorded by', type: 'text', hint: 'Initials' },
      { key: 'date', label: 'Date', type: 'date' },
    ],
  };
}

// ---------- the forms on this phone, as registers ----------

let registered = [];

/** Put the forms into TYPES (replacing the last lot). A form whose code clashes is skipped. */
export function registerForms(forms) {
  for (const c of registered) delete TYPES[c];
  registered = [];
  const latest = new Map();
  for (const f of forms) if (CODE_RE.test(f.code || '') && !f.deleted) {
    const had = latest.get(f.code);
    if (!had || String(f.updated || '') > String(had.updated || '')) latest.set(f.code, f);
  }
  for (const f of [...latest.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)))) {
    if (TYPES[f.code]) continue;
    TYPES[f.code] = typeDef(f);
    registered.push(f.code);
  }
}

/** Read every project's forms from the phone and register them. */
export async function loadForms(db) {
  const forms = [];
  for (const p of await db.projects()) forms.push(...await db.records(p.id, 'formdef'));
  registerForms(forms);
  return forms;
}

/** A form as a file to share with another team or project (no ids, so it imports as new). */
export function formFile(form) {
  const { name, plural, viewName, prefix, numbered, pictures, gps, instructions, fields } = form;
  return JSON.stringify({ opentrowelForm: 1, name, plural, viewName, prefix, numbered, pictures, gps, instructions,
    fields: (fields || []).map(({ key, label, dataType, required, options, hint }) => ({ key, label, dataType, required: !!required, options: options || [], hint: hint || '' })) }, null, 2);
}

/** A form read back from a file or copied from another project: a fresh form for this project. */
export function formFromCopy(src, projectId, others = []) {
  const fields = Array.isArray(src.fields) ? src.fields : [];
  const baseName = String(src.name || 'Form').slice(0, 55), basePlural = String(src.plural || pluralOf(baseName)).slice(0, 55);
  const names = new Set(others.map((o) => String(o.name).toLowerCase()));
  let name = baseName, plural = basePlural;
  for (let i = 2; names.has(name.toLowerCase()); i++) { name = `${baseName} (${i})`; plural = `${basePlural} (${i})`; }
  const views = new Set(others.map((o) => o.viewName));
  let viewName = name === baseName && VIEW_RE.test(src.viewName || '') ? src.viewName : viewNameFor(plural); // a copy keeps its view, so one view covers every project
  for (let i = 2; views.has(viewName); i++) viewName = viewNameFor(`${plural}_${i}`);
  const taken = new Set();
  return {
    projectId, type: 'formdef', code: newCode(), name, plural, viewName,
    prefix: String(src.prefix || '').slice(0, 8), numbered: src.numbered !== false, pictures: !!src.pictures, gps: !!src.gps,
    instructions: String(src.instructions || '').slice(0, 2000),
    fields: fields.slice(0, 100).map((f) => {
      const key = KEY_RE.test(f.key || '') && !RESERVED.has(f.key) && !taken.has(f.key) ? f.key : keyFor(f.label, taken);
      taken.add(key);
      return { key, label: String(f.label || key).slice(0, 80), dataType: DATA_TYPES[f.dataType] ? f.dataType : 'text',
        required: !!f.required, options: (Array.isArray(f.options) ? f.options : []).map(String).slice(0, 200), hint: String(f.hint || '').slice(0, 120) };
    }),
  };
}

/** The line to run in the Supabase SQL editor to (re)make a form's typed view. */
export const makeViewSQL = (form) => `select public.fw_make_form_views('${form.code}');`;

