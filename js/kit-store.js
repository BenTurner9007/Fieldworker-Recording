// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Kit tracker, the data side: the kit list kept on this phone, and the changes waiting to upload.
//
// They have their own small database (like drafts), so the records database never has to change:
//   items  rows of fw_kit as last downloaded, each with its picture (pic, a small JPEG as text)
//   moves  { id, kit_id, action: 'out'|'in'|'damaged'|'fixed', project_id, note, at }   not uploaded yet
// What the app shows is the downloaded list with the waiting changes laid on top, so signing kit
// out and in and reporting damage work with no signal. Database: supabase/kit.sql.
// The web map uses the same code but keeps nothing on the computer: see keepInMemory().

import { uid } from './db.js';

export const TABLE = 'fw_kit';
const MOVES = 'fw_kit_moves';
const PICTURES = 'fw_kit_pictures';
const COLUMNS = 'id,code,name,kind,kept_at,notes,is_out,project_id,moved_at,moved_by,moved_name,damaged,damage_note,damage_at,damage_name,calibrated_on,calibration_due,picture_at,deleted,updated_at';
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
/** The web map: hold the list in the open page only, apart from any phone app used in the same browser. */
let memory = null;
export function keepInMemory() {
  const store = () => {
    const rows = new Map();
    const put = (x) => { rows.set(x.id, x); return {}; };
    return { getAll: () => ({ result: [...rows.values()] }), get: (id) => ({ result: rows.get(id) }), count: () => ({ result: rows.size }),
      put, delete: (id) => { rows.delete(id); return {}; }, clear: () => { rows.clear(); return {}; } };
  };
  memory ||= { items: store(), moves: store(), cursor: null };
}

/** Run fn(items store, moves store) in one go; resolves once it is safely saved. */
async function run(mode, fn) {
  if (memory) return fn(memory.items, memory.moves)?.result;
  const tx = (await open()).transaction(['items', 'moves'], mode);
  return new Promise((resolve, reject) => {
    const req = fn(tx.objectStore('items'), tx.objectStore('moves'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

/** An item after a change. One older than the last of its sort changes nothing. (As fw_kit_move_apply in the database.) */
const applyMove = (item, m) => {
  const damage = m.action === 'damaged' || m.action === 'fixed';
  const last = damage ? item.damage_at : item.moved_at;
  if (last && Date.parse(m.at) < Date.parse(last)) return item;
  if (damage) return { ...item, damaged: m.action === 'damaged', damage_note: m.action === 'damaged' ? m.note : '', damage_at: m.at, damage_name: m.by_name || '' };
  return { ...item, is_out: m.action === 'out', project_id: m.action === 'out' ? m.project_id : null, moved_at: m.at, moved_by: m.by_email || '', moved_name: m.by_name || '' };
};

const waiting = async () => (await run('readonly', (_, m) => m.getAll())).sort((a, b) => a.at.localeCompare(b.at));

export const kitPending = async () => run('readonly', (_, m) => m.count());

/** All the kit, by code, with this phone's waiting changes applied. Removed items only if asked for. */
export async function kitItems({ removed = false } = {}) {
  const items = new Map((await run('readonly', (i) => i.getAll())).map((x) => [x.id, x]));
  for (const m of await waiting()) if (items.has(m.kit_id)) items.set(m.kit_id, { ...applyMove(items.get(m.kit_id), m), waiting: true });
  return [...items.values()].filter((x) => removed || !x.deleted).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

/** Record a change on this phone (it uploads at the next sync). who: { email, name } */
export async function moveKit(item, action, { projectId = null, note = '', who = {} } = {}) {
  // Never earlier than the item's last change, even if this phone's clock is slow
  const at = new Date(Math.max(Date.now(), ...[item.moved_at, item.damage_at].filter(Boolean).map((t) => Date.parse(t) + 1))).toISOString();
  const m = { id: uid(), kit_id: item.id, action, project_id: action === 'out' ? projectId : null, note, at, by_email: who.email || '', by_name: who.name || '' };
  await run('readwrite', (_, s) => s.put(m));
  return m;
}

// ---------- sync (called by sync.js) ----------

async function pushMoves(client) {
  for (const m of await waiting()) {
    const { error } = await client.from(MOVES).insert({ id: m.id, kit_id: m.kit_id, action: m.action, project_id: m.project_id, note: m.note || '', at: m.at });
    // No longer a supervisor: that can never go up, so don't let it hold up the rest
    if (error?.code === '42501' && m.action === 'fixed') { await run('readwrite', (_, s) => s.delete(m.id)); continue; }
    if (error && error.code !== '23505') throw error; // 23505: an earlier try got through before the signal dropped
    const item = await run('readonly', (i) => i.get(m.kit_id));
    await run('readwrite', (i, s) => { if (item) i.put(applyMove(item, m)); s.delete(m.id); });
  }
}

/** Fetch what has changed on the kit list. True if anything has. */
export async function pullKit(client) {
  let cursor = memory?.cursor || null;
  if (!memory) try { cursor = localStorage.getItem(CURSOR); } catch { /* fetch it all */ }
  const since = cursor ? new Date(Date.parse(cursor) - OVERLAP_MS).toISOString() : '1970-01-01T00:00:00Z';
  const had = new Map((await run('readonly', (i) => i.getAll())).map((x) => [x.id, x]));
  let changed = false;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client.from(TABLE).select(COLUMNS).gt('updated_at', since)
      .order('updated_at').order('id').range(from, from + 999);
    if (error) throw error;
    const news = data.filter((r) => had.get(r.id)?.updated_at !== r.updated_at);
    if (news.length) { await run('readwrite', (i) => { news.forEach((r) => i.put({ ...r, pic: had.get(r.id)?.pic || '', pic_at: had.get(r.id)?.pic_at || null })); }); changed = true; }
    if (data.length) cursor = data[data.length - 1].updated_at;
    if (data.length < 1000) break;
  }
  if (memory) memory.cursor = cursor;
  else try { if (cursor) localStorage.setItem(CURSOR, cursor); } catch { /* fetched again next time */ }
  return await pullPictures(client) || changed;
}

/** Fetch the pictures that are new or have changed, so they show with no signal too. */
async function pullPictures(client) {
  const want = (await run('readonly', (i) => i.getAll())).filter((x) => (x.picture_at || null) !== (x.pic_at || null));
  for (let n = 0; n < want.length; n += 20) {
    const some = want.slice(n, n + 20);
    const ids = some.filter((x) => x.picture_at).map((x) => x.id);
    const { data, error } = ids.length ? await client.from(PICTURES).select('kit_id,picture').in('kit_id', ids) : { data: [] };
    if (error) throw error;
    const got = new Map(data.map((r) => [r.kit_id, r.picture]));
    await run('readwrite', (i) => { some.forEach((x) => i.put({ ...x, pic: got.get(x.id) || '', pic_at: x.picture_at || null })); });
  }
  return want.length > 0;
}

export async function syncKit(client) {
  await pushMoves(client);
  return pullKit(client);
}

/** Forget everything on this phone (signing out). */
export const wipeKit = () => run('readwrite', (i, m) => { i.clear(); m.clear(); });

// ---------- supervisors: the list itself (needs signal) ----------

const signal = (client) => { if (!client || !navigator.onLine) throw new Error('No signal: the kit list is changed straight in the database. Try again when you have signal.'); };

/** rows: [{ code, name, kind, kept_at, notes, calibrated_on, calibration_due }]. All are added, or none. */
export async function addKit(client, rows) {
  signal(client);
  const { error } = await client.from(TABLE).insert(rows);
  await pullKit(client).catch(() => {});
  if (error) throw new Error(error.code === '23505' ? 'One of those IDs is already used: choose another' : error.message);
}
export async function changeKit(client, id, changes) {
  signal(client);
  const { error } = await client.from(TABLE).update(changes).eq('id', id);
  if (error) throw error;
  await pullKit(client).catch(() => {});
}
/** Give items a picture (a data: URL from kit.js), or take it away with ''. */
export async function setPicture(client, ids, picture) {
  signal(client);
  const { error } = picture ? await client.from(PICTURES).upsert(ids.map((id) => ({ kit_id: id, picture })))
    : await client.from(PICTURES).delete().in('kit_id', ids);
  if (error) throw error;
  await pullKit(client).catch(() => {});
}
/** The history of one item in the database, newest first; null when they can't be read. */
export async function kitHistory(client, id) {
  if (!client || !navigator.onLine) return null;
  const { data, error } = await client.from(MOVES).select('id,action,project_id,note,at,by_email,by_name').eq('kit_id', id)
    .order('at', { ascending: false }).limit(50);
  return error ? null : data;
}

// ---------- IDs (the code column) ----------

/** Find an item from what someone typed: the whole ID, or just its number ("12" for KIT-012) if only one item has it. */
export function findKit(items, typed) {
  const t = String(typed || '').trim().toUpperCase().replace(/\s+/g, '-');
  const exact = items.find((x) => x.code === t);
  if (exact || !/^\d+$/.test(t)) return exact || null;
  const same = items.filter((x) => Number(x.code.match(/(\d+)$/)?.[1] ?? NaN) === Number(t));
  return same.length === 1 ? same[0] : null;
}

/** n IDs in a row from the first: KIT-009, KIT-010… */
export function codeRun(first, n) {
  const [, stem, digits] = String(first).trim().toUpperCase().match(/^(.*?)(\d+)$/) || [];
  if (digits === undefined) return n === 1 ? [String(first).trim().toUpperCase()] : null;
  return Array.from({ length: n }, (_, i) => stem + String(Number(digits) + i).padStart(digits.length, '0'));
}

/** The next free ID, following on from the highest KIT- number (removed items count: their IDs aren't used again). */
export const nextCode = (items) => {
  const top = Math.max(0, ...items.map((x) => Number(x.code.match(/^KIT-(\d+)$/)?.[1] || 0)));
  return `KIT-${String(top + 1).padStart(3, '0')}`;
};
