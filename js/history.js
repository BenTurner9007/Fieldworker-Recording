// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Change history: who changed which field on a record, when, and what it was before.
//
// Two layers:
//  1. record.changeLog on the record itself: written by the phone at every save, so it
//     works offline and travels with the record. [{ at, by, created?, changes: [[key, from, to]] }]
//  2. public.fw_record_changes in the database (supabase/record-history.sql): a trigger keeps
//     every version that reaches the database, including an offline edit that arrived after a
//     newer one and was not applied, and edits that replaced someone else's. Nobody can edit
//     or delete it from the app. Shown under the phone's own log when there is signal.

import { TYPES, RELATIONSHIPS } from './schema.js';
import { gcpText } from './photogrammetry.js';

const MAX_LOG = 200;       // entries kept on a record (the database keeps everything)
const MAX_TEXT = 300;      // longest value kept in an entry
// Not compared: housekeeping, derived values, and the live walk track (changes every few seconds)
export const SKIP = new Set(['id', 'projectId', 'type', 'updated', 'updatedBy', 'createdBy', 'dirty', 'deleted', 'changeLog',
  'interpretationHistory', 'track', 'active', 'pics']);

const clip = (s) => (s.length > MAX_TEXT ? s.slice(0, MAX_TEXT - 1) + '…' : s);
const relText = (rels) => (rels || []).map((x) => `${RELATIONSHIPS[x.rel] || x.rel} ${x.target}${x.certainty ? ` (${String(x.certainty).toLowerCase()})` : ''}`).join('; ');

/** A field's value as short text, for the log ('' when empty). */
export function valueText(f, v) {
  if (v === undefined || v === null || v === '' || v === false) return '';
  if (f?.key === 'relationships') return relText(v);
  switch (f?.type) {
    case 'gps': return v.gridRef ? `${v.gridRef}${v.accuracy != null ? ` ± ${Math.round(v.accuracy)} m` : ''}` : (Number.isFinite(v.easting) ? `E ${Math.round(v.easting)} N ${Math.round(v.northing)}` : '');
    case 'checkbox': return 'Yes';
    case 'sketch': return v?.s?.length ? `drawn (${v.s.length} line${v.s.length === 1 ? '' : 's'})` : '';
    case 'gcps': return clip(gcpText(v));
    case 'staff': return (v || []).filter((p) => p.name).map((p) => `${p.name}${p.in || p.out ? ` ${p.in || '?'}–${p.out || '?'}` : ''}`).join('; ');
    default: break;
  }
  if (Array.isArray(v)) return clip(v.map((x) => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join('; '));
  if (typeof v === 'object') return clip(JSON.stringify(v));
  return clip(String(v));
}

/** The fields a register's form can change, with their labels. */
function fieldsOf(type) {
  const def = TYPES[type];
  const list = def.fields.filter((f) => !SKIP.has(f.key) && f.type !== 'track');
  return [
    ...(def.noNumber ? [] : [{ key: 'number', label: def.numberLabel || `${def.label} number`, type: 'text' }]),
    ...list,
    ...(type === 'context' ? [{ key: 'relationships', label: 'Relationships', type: 'relationships' }] : []),
  ];
}
export const labelOf = (type, key) => fieldsOf(type).find((f) => f.key === key)?.label || key;

/** [[key, from, to], …] for every field whose value differs. */
export function diffRecord(type, before, after) {
  const out = [];
  for (const f of fieldsOf(type)) {
    const a = valueText(f, before?.[f.key]), b = valueText(f, after?.[f.key]);
    if (a !== b) out.push([f.key, a, b]);
  }
  return out;
}

/**
 * Add this save to record.changeLog: a "created" entry for a new record, or the
 * fields that changed since `original`. Returns the entry (null when nothing changed).
 */
export function logChanges(type, original, record, by) {
  const at = new Date().toISOString();
  let entry = null;
  if (!original) entry = { at, by, created: true, changes: [] };
  else {
    const changes = diffRecord(type, original, record);
    if (changes.length) entry = { at, by, changes };
  }
  if (entry) record.changeLog = [...(record.changeLog || []), entry].slice(-MAX_LOG);
  return entry;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const who = (s) => esc(String(s || 'someone').split('@')[0]);
export const whenText = (t) => {
  const d = new Date(t);
  return isNaN(d) ? esc(t) : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const change = (type, [key, from, to]) => `<li><span class="ch-field">${esc(labelOf(type, key))}</span>
  ${from ? `<del>${esc(from)}</del>` : '<span class="muted">(blank)</span>'} → ${to ? `<ins>${esc(to)}</ins>` : '<span class="muted">(blank)</span>'}</li>`;

/** The phone's log for the form, newest first. */
export function historyHTML(type, record) {
  const log = record.changeLog || [];
  return `<details class="field wide history change-history" id="change-history">
    <summary>Change history (${log.length})</summary>
    ${log.length ? `<ol class="ch-list">${[...log].reverse().map((e) => `<li class="ch-entry">
      <span class="muted">${whenText(e.at)} · ${who(e.by)}</span>
      ${e.created ? '<strong>Record created</strong>' : `<ul>${e.changes.map((c) => change(type, c)).join('')}</ul>`}</li>`).join('')}</ol>`
    : '<p class="muted">No changes since this record was made (or since change history started).</p>'}
    <div id="db-history"></div>
  </details>`;
}

const ACTION = {
  created: 'Created', edited: 'Edited', deleted: 'Deleted', restored: 'Restored',
  'not applied': '⚠ Not applied: an older edit that arrived after a newer one',
};
/** The database's history of the record (every version that reached it), newest first. */
export function dbHistoryHTML(type, rows) {
  if (!rows?.length) return '<p class="muted">No changes in the database history yet.</p>';
  return `<h4>Database history</h4><p class="muted">Every version that reached the database, including edits that were overwritten or not applied.</p>
    <ol class="ch-list">${rows.map((r) => {
      const ch = Object.entries(r.changes || {}).map(([k, v]) => [k, v?.from ?? '', v?.to ?? '']);
      const over = r.action === 'edited' && r.replaced_by && r.edited_by && r.replaced_by !== r.edited_by;
      return `<li class="ch-entry${r.action === 'not applied' ? ' warn' : ''}">
        <span class="muted">${whenText(r.edited_at)} · ${who(r.edited_by)} · synced ${whenText(r.synced_at)}</span>
        <strong>${esc(ACTION[r.action] || r.action)}</strong>
        ${over ? `<br><span class="warn-text">Replaced ${who(r.replaced_by)}’s version from ${whenText(r.replaced_at)}</span>` : ''}
        ${ch.length ? `<ul>${ch.map((c) => change(type, c)).join('')}</ul>` : ''}</li>`;
    }).join('')}</ol>`;
}

/** Every logged change in a project, one row per field (CSV export and the deposit pack). */
export function changeRows(records) {
  const cols = ['register', 'record', 'record_id', 'changed_at', 'changed_by', 'field', 'from', 'to'];
  const rows = [];
  for (const r of records) {
    const def = TYPES[r.type];
    if (!def) continue;
    const name = def.name ? def.name(r) : `${def.prefix}${r.number}`;
    for (const e of r.changeLog || []) {
      if (e.created) rows.push({ register: def.plural, record: name, record_id: r.id, changed_at: e.at, changed_by: e.by, field: '(record created)', from: '', to: '' });
      for (const [k, from, to] of e.changes || []) rows.push({ register: def.plural, record: name, record_id: r.id, changed_at: e.at, changed_by: e.by, field: labelOf(r.type, k), from, to });
    }
  }
  rows.sort((a, b) => String(a.changed_at).localeCompare(String(b.changed_at)));
  return { cols, rows };
}
