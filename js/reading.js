// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Project reading on the phone: PDFs a supervisor uploaded on the web map (WSI, RAMS, past
// reports). Download one with signal and it can be read without.
//
// The list and the downloaded PDFs sit in the phone's 'files' store, under the made-up record
// 'reading:<project id>'. They are never marked dirty, so sync never uploads them, and signing
// out clears them with everything else. Database: supabase/project-reading.sql.

import { db } from './db.js';
import { download } from './export.js';

export const BUCKET = 'project-reading';
export const TABLE = 'fw_reading';
export const CATEGORIES = [
  'Written scheme of investigation (WSI)', 'Risk assessment & method statement (RAMS)', 'Desk-based assessment',
  'Previous report', 'Plans & drawings', 'Guide or manual', 'Other',
];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const holder = (projectId) => `reading:${projectId}`;

export const sizeText = (n) => (!n ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** Documents in reading order: by kind (WSI and RAMS first), then title. */
export const inOrder = (docs) => {
  const at = (c) => { const i = CATEGORIES.indexOf(c); return i < 0 ? CATEGORIES.length : i; };
  return [...docs].sort((a, b) => at(a.category) - at(b.category) || a.title.localeCompare(b.title, undefined, { numeric: true }));
};

/** A file name that is safe to save, from the document's title. */
export const pdfName = (title) => `${String(title || 'document').replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').trim() || 'document'}.pdf`;

/** A project's documents as kept on this phone. blob: the PDF, once downloaded; stale: there is a newer version. */
export async function readingDocs(projectId) {
  const rows = await db.byIndex('files', 'recordId', holder(projectId));
  return inOrder(rows.map((f) => ({ ...f.reading, id: f.id, blob: f.blob || null, stale: !!f.blob && f.blobPath !== f.reading.path })));
}

/** Fetch the list for every project (called by each sync). True if anything changed. Downloaded PDFs are kept. */
export async function pullReading(client) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client.from(TABLE).select('id,project_id,title,category,note,path,size_bytes,updated_at')
      .eq('deleted', false).order('id').range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  const here = new Set((await db.projects()).map((p) => p.id)); // not for projects deleted from the app
  const had = new Map((await db.all('files')).filter((f) => f.reading).map((f) => [f.id, f]));
  let changed = false;
  for (const r of rows) {
    if (!here.has(r.project_id)) continue;
    const old = had.get(r.id);
    had.delete(r.id);
    if (old && old.reading.updated_at === r.updated_at) continue;
    await db.put('files', { id: r.id, recordId: holder(r.project_id), projectId: r.project_id, name: pdfName(r.title), mime: 'application/pdf',
      blob: old?.blob || null, blobPath: old?.blobPath || '', reading: r, dirty: false });
    changed = true;
  }
  for (const id of had.keys()) { await db.delete('files', id); changed = true; } // removed by a supervisor
  return changed;
}

/** Put one PDF on this phone. Throws with a message to show if it can't. */
export async function fetchDoc(client, doc) {
  if (!navigator.onLine || !client) throw new Error('No signal: download it when you have signal');
  const { data, error } = await client.storage.from(BUCKET).download(doc.path);
  if (error || !data) throw new Error('Couldn’t download it: try again with better signal');
  const cur = await db.get('files', doc.id);
  if (!cur) throw new Error('This document has been removed');
  const blob = new Blob([data], { type: 'application/pdf' });
  try {
    await db.put('files', { ...cur, blob, blobPath: doc.path });
  } catch (err) {
    throw new Error(err?.name === 'QuotaExceededError' ? 'This phone is out of space' : 'Couldn’t save it on this phone');
  }
}

/** Take the PDF off this phone (it stays in the list). */
async function dropDoc(id) {
  const cur = await db.get('files', id);
  if (cur) await db.put('files', { ...cur, blob: null, blobPath: '' });
}

/** Save a copy outside the app: the share sheet on an iPhone (Save to Files), the Downloads folder elsewhere. */
async function saveCopy(doc) {
  const name = pdfName(doc.title);
  const file = new File([doc.blob], name, { type: 'application/pdf' });
  const apple = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (apple && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (err) { if (err?.name === 'AbortError') return; }
  }
  download(name, doc.blob, 'application/pdf');
}

/** The link on the project's Records page. Nothing when there is nothing to read. */
export async function readingCard(projectId) {
  const docs = await readingDocs(projectId);
  if (!docs.length) return '';
  const wanting = docs.filter((d) => !d.blob || d.stale).length;
  return `<a class="panel reading-card" href="#/p/${esc(projectId)}/reading"><strong>Project reading</strong>
    <span class="muted">${docs.length} document${docs.length === 1 ? '' : 's'} · ${wanting ? `${wanting} to download` : 'all on this phone'}</span></a>`;
}

// Downloads carry on if the page is redrawn (a sync does that) or left, so these outlive it
const busy = new Set();
let refresh = async () => {};

/** The Project reading page. ctx: { client, toast, ask } */
export async function renderReading($el, project, ctx) {
  let docs = await readingDocs(project.id);
  const draw = () => {
    if (!$el.isConnected) return;
    const want = docs.filter((d) => !d.blob || d.stale);
    const size = want.reduce((t, d) => t + (d.size_bytes || 0), 0);
    let kind = null;
    $el.innerHTML = `
      <p class="muted">Download with signal, then read anywhere.</p>
      ${want.length > 1 ? `<button type="button" class="btn primary reading-all" data-all ${busy.size ? 'disabled' : ''}>⬇ Download all ${want.length}${size ? ` (${sizeText(size)})` : ''}</button>` : ''}
      ${docs.length ? docs.map((d) => {
        const head = d.category !== kind ? `<h2 class="sect-title">${esc(kind = d.category)}</h2>` : '';
        const state = busy.has(d.id) ? 'Downloading…' : d.stale ? 'New version to download' : d.blob ? '✓ On this phone' : 'Not on this phone';
        return `${head}<article class="panel reading-doc" data-doc="${esc(d.id)}">
          <h3>${esc(d.title)}</h3>
          ${d.note ? `<p>${esc(d.note)}</p>` : ''}
          <p class="muted">${esc([state, sizeText(d.size_bytes)].filter(Boolean).join(' · '))}</p>
          <div class="row wrap">
            ${d.blob ? '<button type="button" class="btn primary" data-act="read">Read</button>' : ''}
            ${!d.blob || d.stale ? `<button type="button" class="btn ${d.blob ? '' : 'primary'}" data-act="get" ${busy.has(d.id) ? 'disabled' : ''}>⬇ Download</button>` : ''}
            ${d.blob ? '<button type="button" class="btn" data-act="copy">Save a copy</button><button type="button" class="btn" data-act="drop">Remove from phone</button>' : ''}
          </div></article>`;
      }).join('') : '<div class="empty"><h2>Nothing to read yet</h2><p>Supervisors add PDFs on the web map, with the <strong>Reading…</strong> button.</p></div>'}`;
  };
  refresh = async () => { if ($el.isConnected) { docs = await readingDocs(project.id); draw(); } };
  const get = async (list) => {
    let failed = '';
    let done = 0;
    list.forEach((d) => busy.add(d.id));
    await refresh();
    for (const d of list) { // one at a time: kinder to a weak signal
      try { await fetchDoc(ctx.client, d); done++; } catch (err) { failed = err.message; }
      busy.delete(d.id);
      await refresh();
    }
    if (failed) ctx.toast(failed, 'err');
    else ctx.toast(done === 1 ? 'On this phone' : `${done} documents on this phone`);
  };
  $el.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('all' in b.dataset) return get(docs.filter((d) => (!d.blob || d.stale) && !busy.has(d.id)));
    const doc = docs.find((d) => d.id === b.closest('[data-doc]')?.dataset.doc);
    if (!doc) return;
    if (b.dataset.act === 'get') return get([doc]);
    if (b.dataset.act === 'read') { // opened straight from the tap, or the phone blocks it as a pop-up
      const url = URL.createObjectURL(doc.blob);
      if (!window.open(url, '_blank')) { ctx.toast('Couldn’t open it here: use Save a copy', 'err'); URL.revokeObjectURL(url); }
      return;
    }
    if (b.dataset.act === 'copy') return saveCopy(doc);
    if (b.dataset.act === 'drop' && await ctx.ask('Remove from this phone?', { body: `${esc(doc.title)} stays in the list, so you can download it again.`, ok: 'Remove' })) {
      await dropDoc(doc.id);
      await refresh();
    }
  };
  draw();
}
