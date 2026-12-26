// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// CSV import: the same files the Export tab writes (or a blank template filled in
// on a computer) are read back into a register. Nothing is saved here: planImport()
// works out what each row would do so the person can check it first.
import { TYPES, RELATIONSHIPS, CONFIDENCE } from './schema.js';

/** Registers that can be imported (the staff log CSV is one row per person, so it can't). */
export const IMPORTABLE = (t) => t !== 'staff' && !!TYPES[t] && !TYPES[t].noNew;

/** Read CSV text (Excel or the app's own export) into rows of cells. */
export function parseCSV(text) {
  text = String(text).replace(/^﻿/, '');
  // Excel in some regions saves with semicolons: use whichever the header line has more of
  const head = text.slice(0, text.search(/\r?\n|$/));
  const sep = (head.match(/;/g) || []).length > (head.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** The columns a register's CSV has (as the export writes them, minus the read-only ones). */
export function templateColumns(type) {
  const def = TYPES[type];
  const cols = [...(def.noNumber ? [] : ['number']), ...def.fields.filter((f) => !f.readonly && !['sketch', 'gps', 'track'].includes(f.type)).map((f) => f.key)];
  if (type === 'context') cols.push('relationships');
  return cols;
}

export function csvTemplate(type) {
  return templateColumns(type).join(',') + '\r\n';
}

const squash = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Header cell -> field key. Accepts the export's own names or the form's labels. */
function headerMap(type) {
  const def = TYPES[type];
  const map = new Map();
  for (const f of def.fields) { const k = ['sketch', 'gps', 'track'].includes(f.type) ? null : f.key; map.set(squash(f.key), k); map.set(squash(f.label), k); }
  if (!def.noNumber) for (const n of ['number', 'no', 'num', def.numberLabel, `${def.label} no`, `${def.label} number`]) if (n) map.set(squash(n), 'number');
  if (type === 'context') { map.set('relationships', 'relationships'); map.set('stratigraphy', 'relationships'); }
  for (const skip of ['updated', 'interpretationhistory']) map.set(skip, null);
  return map;
}

const TRUE = ['y', 'yes', 'true', '1', 'x', '✓', 'tick'];
const FALSE = ['n', 'no', 'false', '0'];

/** 25/03/2026, 25-3-26, 2026-03-25 -> 2026-03-25 (UK day-first, as Excel writes it here). */
function toISODate(v) {
  const s = v.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  if (!m) return null;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  const d = new Date(Date.UTC(+y, +m[2] - 1, +m[1]));
  return d.getUTCDate() === +m[1] && d.getUTCMonth() === +m[2] - 1 ? `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

/** "is ABOVE 1002; FILLS 1000 (probable)" -> relationship list. Also accepts "above 1002". */
function parseRelationships(text, problems) {
  const byWords = Object.entries(RELATIONSHIPS).map(([k, w]) => [squash(w), k]).concat(Object.keys(RELATIONSHIPS).map((k) => [squash(k), k]))
    .sort((a, b) => b[0].length - a[0].length);
  const out = [];
  for (const part of text.split(/[;\n]+/).map((x) => x.trim()).filter(Boolean)) {
    const m = part.match(/^(.*?)\s*(?:context\s*)?([A-Za-z]*\d[\w./-]*)\s*(?:\(([^)]*)\))?$/i);
    const rel = m && byWords.find(([w]) => squash(m[1]) === w)?.[1];
    if (!rel) { problems.push(`couldn’t read the relationship “${part}”`); continue; }
    const c = m[3] && CONFIDENCE.find((x) => x.toLowerCase() === m[3].trim().toLowerCase());
    out.push({ rel, target: m[2].replace(/^context\s*/i, ''), ...(c && c !== 'Certain' ? { certainty: c } : {}) });
  }
  return out;
}

/** Turn one cell into a field value. Returns undefined for an empty cell. */
function cellValue(f, raw, problems) {
  let v = String(raw ?? '').trim();
  // Undo the ' that OpenTrowel's CSV export adds in front of =, +, - and @ to stop Excel formulas.
  if (/^'[=+\-@]/.test(v)) v = v.slice(1);
  if (v === '') return undefined;
  switch (f.type) {
    case 'checkbox':
      if (TRUE.includes(v.toLowerCase())) return true;
      if (FALSE.includes(v.toLowerCase())) return false;
      problems.push(`${f.label}: “${v}” isn’t yes or no (left blank)`); return undefined;
    case 'number': {
      const n = Number(v.replace(/,(?=\d{3}\b)/g, ''));
      if (Number.isFinite(n)) return n;
      problems.push(`${f.label}: “${v}” isn’t a number (left blank)`); return undefined;
    }
    case 'date': {
      const d = toISODate(v);
      if (d) return d;
      problems.push(`${f.label}: “${v}” isn’t a date (use 25/03/2026) (left blank)`); return undefined;
    }
    case 'select': {
      const opt = (f.options || []).find((o) => squash(o) === squash(v));
      if (opt) return opt;
      const old = Object.keys(f.renamed || {}).find((o) => squash(o) === squash(v));
      if (old) return f.renamed[old];
      problems.push(`${f.label}: “${v}” isn’t one of the choices (kept as typed)`); return v;
    }
    case 'gcps': return undefined; // control points come from the form and the survey, not a spreadsheet cell
    default: return v;
  }
}

/** Number as the app stores it: without the register's prefix (SF7 -> 7). */
function bareNumber(type, v) {
  const p = TYPES[type].prefix;
  const s = String(v ?? '').trim();
  return p && s.toLowerCase().startsWith(p.toLowerCase()) ? s.slice(p.length).trim() : s;
}

/** Which existing record a row is: by number (photos: number + camera), or for unnumbered registers by their content. */
function identity(type, r) {
  const def = TYPES[type];
  if (def.uniqueKey) return def.uniqueKey(r);
  if (type === 'bulk') return `${squash(r.context)}|${squash(r.material)}`;
  if (type === 'diary') return `${r.date || ''}|${r.time || ''}|${squash(r.recorder)}|${squash(r.notes).slice(0, 40)}`;
  return String(r.number ?? '').trim().toLowerCase();
}

/**
 * Work out what importing a CSV into a register would do.
 * Returns { rows: [{ line, values, match, action, problems }], ignored, error }
 *   action: 'new' | 'update' (changes an existing record) | 'same' (nothing new) | 'skip'
 *   values: only the cells that were filled in (empty cells never wipe anything)
 */
export function planImport(type, text, existing) {
  const def = TYPES[type];
  const table = parseCSV(text);
  if (!table.length) return { error: 'The file is empty.' };
  const map = headerMap(type);
  const header = table[0].map((h) => h.trim());
  const cols = header.map((h) => (map.has(squash(h)) ? map.get(squash(h)) : undefined));
  const ignored = header.filter((h, i) => h && cols[i] === undefined);
  if (!def.noNumber && !cols.includes('number')) return { error: `There’s no number column. The first row must be the column names, e.g. ${templateColumns(type).slice(0, 4).join(', ')}…` };
  if (!cols.some((c) => c && c !== 'number')) return { error: 'None of the column names match this register. Download the blank template to see them.' };

  const fields = Object.fromEntries(def.fields.map((f) => [f.key, f]));
  const byId = new Map(existing.map((r) => [identity(type, r), r]));
  const seen = new Map();
  const rows = [];
  table.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const problems = [];
    const values = {};
    cols.forEach((c, j) => {
      if (!c) return;
      const raw = cells[j];
      if (c === 'number') { const n = bareNumber(type, raw); if (n) values.number = n; return; }
      if (c === 'relationships') { if (String(raw ?? '').trim()) values.relationships = parseRelationships(raw, problems); return; }
      const v = cellValue(fields[c], raw, problems);
      if (v !== undefined) values[c] = v;
    });
    if (!Object.keys(values).length) return; // blank row
    if (!def.noNumber && !values.number) return rows.push({ line, values, action: 'skip', problems: ['no number', ...problems] });
    const id = identity(type, values);
    if (seen.has(id)) return rows.push({ line, values, action: 'skip', problems: [`same ${def.noNumber ? 'entry' : 'number'} as row ${seen.get(id)}`, ...problems] });
    seen.set(id, line);
    const missing = def.fields.filter((f) => f.required && values[f.key] === undefined).map((f) => f.label);
    const match = byId.get(id);
    if (missing.length && !match) problems.push(`missing ${missing.join(', ')}`);
    let action = 'new';
    if (match) {
      const differs = Object.entries(values).some(([k, v]) => k !== 'number' && JSON.stringify(match[k] ?? null) !== JSON.stringify(v));
      action = differs ? 'update' : 'same';
    }
    rows.push({ line, values, match, action, problems });
  });
  return { rows, ignored };
}

/** The record a row becomes. New records take only the filled cells; existing ones keep anything the file leaves blank. */
export function mergeRow(row, base) {
  const out = { ...base };
  for (const [k, v] of Object.entries(row.values)) {
    if (k === 'relationships') {
      // add to the context's relationships rather than replacing them
      const have = out.relationships ? [...out.relationships] : [];
      for (const r of v) {
        const same = have.find((x) => x.rel === r.rel && String(x.target) === String(r.target));
        if (!same) have.push(r);
        else if (r.certainty) same.certainty = r.certainty;
      }
      out.relationships = have;
    } else out[k] = v;
  }
  return out;
}
