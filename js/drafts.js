// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Drafts: what has been typed on a record form but not saved yet, kept on this phone as you go,
// so a phone call, a wrong tap or a flat battery never loses it. A draft goes when the record is
// saved or the draft is discarded. Drafts never upload and are not in backups: they aren't records yet.
//
// They have their own small database, so the records database never has to change for them:
//   drafts  { id, projectId, type, isNew, at, step, values, base, record }
//     id      the record's id (a new record already has the id it will be saved with)
//     values  only the fields that were changed; base = what those fields held before
//     step    where focus mode was up to
//     record  the whole record as it was when the form opened (what a new one is built from)
//   photos  { id, draftId, file }   pictures added to the form and not saved yet

const DB_NAME = 'opentrowel-drafts';
let dbPromise = null;
let queue = Promise.resolve(); // one thing at a time, so a late write can't bring back a finished draft

function open() {
  dbPromise ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('drafts', { keyPath: 'id' });
      req.result.createObjectStore('photos', { keyPath: 'id' }).createIndex('draftId', 'draftId');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}

/** Run fn(drafts store, photos store) in one go; resolves to the result of the request it returns. */
function run(mode, fn) {
  const job = queue.then(async () => {
    const tx = (await open()).transaction(['drafts', 'photos'], mode);
    return new Promise((resolve, reject) => {
      const req = fn(tx.objectStore('drafts'), tx.objectStore('photos'));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  });
  queue = job.catch(() => {});
  return job;
}

export const drafts = {
  get: (id) => run('readonly', (d) => d.get(id)),
  photos: async (id) => ((await run('readonly', (_, p) => p.index('draftId').getAll(id))) || []).map((x) => x.file),
  /** Newest first; all projects if no id is given. */
  async list(projectId) {
    const all = (await run('readonly', (d) => d.getAll())) || [];
    return all.filter((x) => !projectId || x.projectId === projectId).sort((a, b) => b.at.localeCompare(a.at));
  },
  /** files: the pictures on the draft now; had: ids of those already kept (big, so written once). */
  put: (draft, files = [], had = new Set()) => run('readwrite', (d, p) => {
    d.put(draft);
    const now = new Set(files.map((f) => f.id));
    for (const f of files) if (!had.has(f.id)) p.put({ id: f.id, draftId: draft.id, file: f });
    for (const id of had) if (!now.has(id)) p.delete(id);
  }),
  remove: (id) => run('readwrite', (d, p) => {
    d.delete(id);
    const req = p.index('draftId').getAllKeys(id);
    req.onsuccess = () => req.result.forEach((k) => p.delete(k));
  }),
  wipe: () => run('readwrite', (d, p) => { d.clear(); p.clear(); }),
};

/** One value as comparable text: empty, missing, unticked and [] are all "nothing". */
const norm = (v) => (v == null || v === '' || v === false || (Array.isArray(v) && !v.length) ? ''
  : typeof v === 'object' ? JSON.stringify(v) : String(v).trim());
export const sameValue = (a, b) => norm(a) === norm(b);

/** Relationships as they are now, with the ones the draft added and took off. */
export function mergeRels(now = [], base = [], mine = []) {
  const key = (r) => `${r.rel}|${r.target}`;
  const had = new Map(base.map((r) => [key(r), r])), want = new Map(mine.map((r) => [key(r), r]));
  const out = now.filter((r) => !had.has(key(r)) || want.has(key(r)))
    .map((r) => { const m = want.get(key(r)); return m && norm(m) !== norm(had.get(key(r))) ? m : r; });
  const have = new Set(out.map(key));
  return [...out, ...mine.filter((r) => !have.has(key(r)) && !had.has(key(r)))];
}

/**
 * Keep a draft of a form while it is filled in.
 *   draft     the draft it was opened with, if any
 *   snapshot  () → { key: value } for everything on the form
 *   details   () → the rest of the draft: { id, projectId, type, isNew, record }
 *   files     () → pictures added and not saved
 *   onState   ('kept' | 'none' | 'failed')
 *   onLeave   called when the form is left with a draft kept
 * Nothing is kept until the person does something themselves: a GPS fix arriving isn't enough.
 */
export function attachDraft(form, { draft, snapshot, details, files, onState, onLeave }) {
  let base = { ...snapshot(), ...draft?.base };
  let touched = false, kept = !!draft, timer = null, last = '', writing = null;
  let photoIds = new Set(files().map((f) => f.id));

  const flush = () => {
    clearTimeout(timer);
    if (!touched) return;
    const now = snapshot();
    const keys = Object.keys(now).filter((k) => !sameValue(now[k], base[k]));
    if (!keys.length) { // everything put back as it was
      if (kept) { drafts.remove(details().id).catch(() => {}); kept = false; last = ''; photoIds = new Set(); onState('none'); }
      return;
    }
    const pick = (o) => Object.fromEntries(keys.map((k) => [k, o[k] ?? null]));
    const values = pick(now), text = JSON.stringify(values);
    if (text === last) return;
    const list = files();
    // structuredClone: the form carries on changing these while the draft is being written
    writing = drafts.put(structuredClone({ ...details(), at: new Date().toISOString(), values, base: pick(base) }), list, photoIds)
      .then(() => { if (kept) onState('kept'); }, () => { last = ''; onState('failed'); });
    last = text;
    photoIds = new Set(list.map((f) => f.id));
    kept = true;
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(flush, 400); };
  const touch = () => { touched = true; later(); };
  const heard = (e) => (e.isTrusted ? touch() : later());
  form.addEventListener('input', heard);
  form.addEventListener('change', heard);
  form.addEventListener('filled', touch); // filled in by a button outside the form
  // The app's own buttons (tap lists, relationships, picture tools) count too; finding your way round doesn't
  form.addEventListener('click', (e) => { if (e.isTrusted && !e.target.closest('.jump, .focusbar, .focus-tools, .focus-enter, summary, a, .actions')) touch(); });

  // Leaving the form, or the app going to the background (phones can close it without warning)
  const hidden = () => { if (document.visibilityState === 'hidden') flush(); };
  const leave = () => {
    flush();
    if (kept && touched) onLeave();
    stop();
  };
  const stop = () => {
    clearTimeout(timer);
    touched = false;
    window.removeEventListener('hashchange', leave);
    window.removeEventListener('pagehide', flush);
    document.removeEventListener('visibilitychange', hidden);
  };
  window.addEventListener('hashchange', leave);
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', hidden);

  return {
    touch,
    /** Keep what's there now. Is there a draft? */
    keepNow() { flush(); return kept; },
    /** The form is about to be drawn again: keep what's there and stop watching this copy of it. */
    async close() { flush(); stop(); await writing; },
    /** The form has finished setting itself up: what it holds now is the starting point. */
    ready: () => { if (!touched) base = { ...snapshot(), ...draft?.base }; },
    /** Saved, deleted or discarded: the draft goes, and the form as it stands is the new starting point. */
    async done() {
      clearTimeout(timer);
      touched = false; kept = false; last = '';
      base = snapshot();
      photoIds = new Set();
      onState('none');
      await drafts.remove(details().id).catch(() => {});
    },
  };
}
