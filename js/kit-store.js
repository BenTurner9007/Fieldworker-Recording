// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Kit tracker, the data side: the kit list kept on this phone, and the scans waiting to upload.
//
// They have their own small database (like drafts), so the records database never has to change:
//   items  rows of fw_kit as last downloaded
//   moves  { id, kit_id, action: 'out'|'in', project_id, at }   scans not uploaded yet
// What the app shows is the downloaded list with the waiting scans laid on top, so scanning
// works with no signal. Database: supabase/kit.sql.

import { uid } from './db.js';

export const TABLE = 'fw_kit';
const MOVES = 'fw_kit_moves';
const COLUMNS = 'id,code,name,kind,kept_at,notes,is_out,project_id,moved_at,moved_by,moved_name,deleted,updated_at';
const CURSOR = 'fw-sync:cursor:kit'; // cleared with the other fw-sync: keys on sign-out
const OVERLAP_MS = 2 * 60 * 1000;

let dbPromise = null;
function open() {
  dbPromise ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('opentrowel-kit', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('items', { keyPath: 'id' });
      req.result.createObjectStore('moves', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}
/** Run fn(items store, moves store) in one go; resolves once it is safely saved. */
async function run(mode, fn) {
  const tx = (await open()).transaction(['items', 'moves'], mode);
  return new Promise((resolve, reject) => {
    const req = fn(tx.objectStore('items'), tx.objectStore('moves'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

/** An item after a scan. An older scan than the last one changes nothing. */
export const applyMove = (item, m) => (item.moved_at && Date.parse(m.at) < Date.parse(item.moved_at) ? item
  : { ...item, is_out: m.action === 'out', project_id: m.action === 'out' ? m.project_id : null, moved_at: m.at, moved_by: m.by_email || '', moved_name: m.by_name || '' });

const waiting = async () => (await run('readonly', (_, m) => m.getAll())).sort((a, b) => a.at.localeCompare(b.at));

export const kitPending = async () => run('readonly', (_, m) => m.count());

/** All the kit, by code, with this phone's waiting scans applied. Removed items only if asked for. */
export async function kitItems({ removed = false } = {}) {
  const items = new Map((await run('readonly', (i) => i.getAll())).map((x) => [x.id, x]));
  for (const m of await waiting()) if (items.has(m.kit_id)) items.set(m.kit_id, { ...applyMove(items.get(m.kit_id), m), waiting: true });
  return [...items.values()].filter((x) => removed || !x.deleted).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

/** Record a scan on this phone (it uploads at the next sync). who: { email, name } */
export async function moveKit(item, action, projectId, who = {}) {
  // Never earlier than the item's last scan, even if this phone's clock is slow
  const at = new Date(Math.max(Date.now(), item.moved_at ? Date.parse(item.moved_at) + 1 : 0)).toISOString();
  const m = { id: uid(), kit_id: item.id, action, project_id: action === 'out' ? projectId : null, at, by_email: who.email || '', by_name: who.name || '' };
  await run('readwrite', (_, s) => s.put(m));
  return m;
}

// ---------- sync (called by sync.js) ----------

async function pushMoves(client) {
  for (const m of await waiting()) {
    const { error } = await client.from(MOVES).insert({ id: m.id, kit_id: m.kit_id, action: m.action, project_id: m.project_id, at: m.at });
    if (error && error.code !== '23505') throw error; // 23505: an earlier try got through before the signal dropped
    const item = await run('readonly', (i) => i.get(m.kit_id));
    await run('readwrite', (i, s) => { if (item) i.put(applyMove(item, m)); s.delete(m.id); });
  }
}

/** Fetch what has changed on the kit list. True if anything has. */
export async function pullKit(client) {
  let cursor = null;
  try { cursor = localStorage.getItem(CURSOR); } catch { /* fetch it all */ }
  const since = cursor ? new Date(Date.parse(cursor) - OVERLAP_MS).toISOString() : '1970-01-01T00:00:00Z';
  const had = new Map((await run('readonly', (i) => i.getAll())).map((x) => [x.id, x.updated_at]));
  let changed = false;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client.from(TABLE).select(COLUMNS).gt('updated_at', since)
      .order('updated_at').order('id').range(from, from + 999);
    if (error) throw error;
    const news = data.filter((r) => had.get(r.id) !== r.updated_at);
    if (news.length) { await run('readwrite', (i) => { news.forEach((r) => i.put(r)); }); changed = true; }
    if (data.length) cursor = data[data.length - 1].updated_at;
    if (data.length < 1000) break;
  }
  try { if (cursor) localStorage.setItem(CURSOR, cursor); } catch { /* fetched again next time */ }
  return changed;
}

export async function syncKit(client) {
  await pushMoves(client);
  return pullKit(client);
}

/** Forget everything on this phone (signing out). */
export const wipeKit = () => run('readwrite', (i, m) => { i.clear(); m.clear(); });

// ---------- supervisors: the list itself (needs signal) ----------

const signal = (client) => { if (!client || !navigator.onLine) throw new Error('No signal: the kit list is changed straight in the database. Try again when you have signal.'); };

/** rows: [{ code, name, kind, kept_at, notes }]. All are added, or none. */
export async function addKit(client, rows) {
  signal(client);
  const { error } = await client.from(TABLE).insert(rows);
  await pullKit(client).catch(() => {});
  if (error) throw new Error(error.code === '23505' ? 'One of those codes is already used: choose another' : error.message);
}
export async function changeKit(client, id, changes) {
  signal(client);
  const { error } = await client.from(TABLE).update(changes).eq('id', id);
  if (error) throw error;
  await pullKit(client).catch(() => {});
}
/** The scans of one item in the database, newest first; null when they can't be read. */
export async function kitHistory(client, id) {
  if (!client || !navigator.onLine) return null;
  const { data, error } = await client.from(MOVES).select('id,action,project_id,at,by_email,by_name').eq('kit_id', id)
    .order('at', { ascending: false }).limit(50);
  return error ? null : data;
}

// ---------- codes ----------

export const LABEL = 'OPENTROWEL:KIT:'; // what a label's QR code holds, then the item's code: an ID and nothing else

/** The kit code in a scanned QR code, or '' if it isn't one of our kit labels. */
export const codeFromLabel = (text) => {
  const t = String(text || '').trim().toUpperCase();
  return t.startsWith(LABEL) ? t.slice(LABEL.length) : '';
};

/** Find an item from what someone typed: the whole code, or just its number ("12" for KIT-012) if only one item has it. */
export function findKit(items, typed) {
  const t = String(typed || '').trim().toUpperCase().replace(/\s+/g, '-');
  const exact = items.find((x) => x.code === t);
  if (exact || !/^\d+$/.test(t)) return exact || null;
  const same = items.filter((x) => Number(x.code.match(/(\d+)$/)?.[1] ?? NaN) === Number(t));
  return same.length === 1 ? same[0] : null;
}

/** n codes in a row from the first: KIT-009, KIT-010… */
export function codeRun(first, n) {
  const [, stem, digits] = String(first).trim().toUpperCase().match(/^(.*?)(\d+)$/) || [];
  if (digits === undefined) return n === 1 ? [String(first).trim().toUpperCase()] : null;
  return Array.from({ length: n }, (_, i) => stem + String(Number(digits) + i).padStart(digits.length, '0'));
}

/** The next free code, following on from the highest KIT- number (removed items count: their codes aren't used again). */
export const nextCode = (items) => {
  const top = Math.max(0, ...items.map((x) => Number(x.code.match(/^KIT-(\d+)$/)?.[1] || 0)));
  return `KIT-${String(top + 1).padStart(3, '0')}`;
};
