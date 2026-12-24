// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Project reading on the web map: supervisors upload PDFs for the team, who download them to
// their phones (js/reading.js). Everyone on the team can open them here; clients never see them.
// Database: supabase/project-reading.sql.

import { BUCKET, TABLE, CATEGORIES, inOrder, sizeText } from './reading.js';
import { uid } from './db.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const MAX = 50 * 1024 * 1024; // the file store's limit (supabase/project-reading.sql)
const titleOf = (name) => name.replace(/\.pdf$/i, '').replace(/_+/g, ' ').trim() || 'Document';
const options = (cur) => [...new Set([...CATEGORIES, ...(cur ? [cur] : [])])].map((c) => `<option${c === cur ? ' selected' : ''}>${esc(c)}</option>`).join('');

/** Why a file can't be uploaded, or '' when it can. */
async function problem(file) {
  if (file.size > MAX) return `${file.name} is ${sizeText(file.size)}: the limit is 50 MB. Save a smaller copy (reduced image quality) and try again.`;
  const head = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer());
  return head.includes('%PDF-') ? '' : `${file.name} isn’t a PDF.`;
}

/** o: { sb, dlg, project, canEdit, ask, toast, busy } */
export async function readingDialog(o) {
  const { sb, dlg, project, canEdit, ask, toast, busy } = o;
  let docs = [], editing = null;

  const load = async () => {
    const { data, error } = await sb.from(TABLE).select('*').eq('project_id', project.id).eq('deleted', false);
    if (error) throw new Error(/fw_reading/.test(error.message) ? 'The database needs updating: run supabase/project-reading.sql' : error.message);
    docs = inOrder(data);
  };
  // A change the access rules refuse comes back with no row rather than an error
  const change = async (id, patch) => {
    const { data, error } = await sb.from(TABLE).update(patch).eq('id', id).select('id');
    if (error) throw error;
    if (!data.length) throw new Error('only supervisors can change this');
  };
  const store = async (docId, file) => {
    const path = `${project.id}/${docId}/${uid()}.pdf`;
    const { error } = await sb.storage.from(BUCKET).upload(path, file, { contentType: 'application/pdf', upsert: false });
    if (error) throw error;
    return path;
  };
  const unstore = (path) => sb.storage.from(BUCKET).remove([path]).catch(() => {});

  const item = (d) => (editing === d.id ? `<li><form class="grid rd-edit" data-id="${esc(d.id)}">
      <label class="wide">Title <input name="title" value="${esc(d.title)}" required></label>
      <label class="wide">Kind of document <select name="category">${options(d.category)}</select></label>
      <label class="wide">Note for the team <input name="note" value="${esc(d.note)}"></label>
      <div class="actions wide"><button class="btn primary">Save</button> <button type="button" class="btn" data-act="cancel">Cancel</button></div></form></li>`
    : `<li data-id="${esc(d.id)}"><div class="rd-what"><button type="button" class="link" data-act="open">${esc(d.title)}</button>
        <span class="muted small">${esc([d.category, sizeText(d.size_bytes), new Date(d.updated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(' · '))}</span>
        ${d.note ? `<span class="small">${esc(d.note)}</span>` : ''}</div>
      ${canEdit ? `<div class="rd-btns"><button type="button" class="btn small" data-act="edit">Edit</button>
        <button type="button" class="btn small" data-act="replace" title="Upload a new version of this document">New version</button>
        <button type="button" class="btn small" data-act="remove">Remove</button></div>` : ''}</li>`);

  const draw = () => {
    dlg.innerHTML = `<div class="dlg-body">
      <h2>Project reading</h2>
      <p class="muted">PDFs for the team to read on site. On the phone they are under <strong>Records → Project reading</strong>, to download and read with no signal. Clients can’t see them.</p>
      ${docs.length ? `<ul class="rd-list">${docs.map(item).join('')}</ul>` : '<p>No documents yet.</p>'}
      ${canEdit ? `<form id="rd-add"><h3>Add PDFs</h3><div class="grid">
          <label class="wide">Files (up to 50 MB each) <input type="file" name="files" accept="application/pdf,.pdf" multiple required></label>
          <label class="wide">Kind of document <select name="category">${options('')}</select></label>
          <label class="wide">Note for the team (optional) <input name="note" placeholder="e.g. Read sections 4 and 5 before you start"></label></div>
        <div class="actions"><button class="btn primary">Upload</button> <button type="button" class="btn" data-act="close">Close</button></div></form>
        <input type="file" id="rd-new" accept="application/pdf,.pdf" hidden>`
    : '<p class="muted small">Supervisors add and remove documents.</p><div class="actions"><button type="button" class="btn" data-act="close">Close</button></div>'}
    </div>`;
    dlg.querySelector('.dlg-body').onclick = click; // on the content, so it goes when another dialog is shown
    const add = dlg.querySelector('#rd-add');
    if (add) add.onsubmit = upload;
    const edit = dlg.querySelector('.rd-edit');
    if (edit) { edit.onsubmit = saveEdit; edit.elements.title.focus(); }
  };
  const again = async () => { // after a change, or a question that used the same dialog
    try { await load(); } catch (err) { toast(err.message, 'err'); }
    draw();
    if (!dlg.open) dlg.showModal();
  };

  async function upload(e) {
    e.preventDefault();
    const f = e.target.elements, files = [...f.files.files], category = f.category.value, note = f.note.value.trim();
    const bad = [];
    let done = 0;
    e.target.querySelector('.btn.primary').disabled = true;
    try {
      for (const [i, file] of files.entries()) {
        busy(true, `Uploading ${i + 1} of ${files.length}…`);
        let path = '';
        try {
          const why = await problem(file);
          if (why) { bad.push(why); continue; }
          const id = uid();
          path = await store(id, file);
          const { error } = await sb.from(TABLE).insert({ id, project_id: project.id, title: titleOf(file.name), category, note, file_name: file.name, path, size_bytes: file.size });
          if (error) throw error;
          done++;
        } catch (err) {
          if (path) await unstore(path); // don't leave a file no one can see
          bad.push(`${file.name} didn’t upload: ${err.message}`);
        }
      }
    } finally { busy(false); }
    await again();
    if (bad.length) toast(bad.join(' '), 'err');
    else toast(done === 1 ? 'Added: the team can download it now' : `${done} documents added: the team can download them now`);
  }

  async function saveEdit(e) {
    e.preventDefault();
    const f = e.target.elements;
    const patch = { title: f.title.value.trim(), category: f.category.value, note: f.note.value.trim() };
    if (!patch.title) { toast('Give it a title', 'err'); return; }
    try { await change(e.target.dataset.id, patch); } catch (err) { toast(`Not saved: ${err.message}`, 'err'); return; }
    editing = null;
    await again();
  }

  async function replace(d, file) {
    const why = await problem(file);
    if (why) { toast(why, 'err'); return; }
    busy(true, 'Uploading the new version…');
    let path = '';
    try {
      path = await store(d.id, file);
      await change(d.id, { path, file_name: file.name, size_bytes: file.size });
      await unstore(d.path);
      toast('New version added: phones will offer it to download');
    } catch (err) {
      if (path) await unstore(path);
      toast(`Couldn’t add the new version: ${err.message}`, 'err');
    } finally { busy(false); }
    await again();
  }

  const click = async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const d = docs.find((x) => x.id === b.closest('[data-id]')?.dataset.id);
    switch (b.dataset.act) {
      case 'close': dlg.close(); break;
      case 'edit': editing = d.id; draw(); break;
      case 'cancel': editing = null; draw(); break;
      case 'open': {
        const tab = window.open('', '_blank'); // opened from the click, or the browser blocks it
        const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(d.path, 3600);
        if (error || !data?.signedUrl) { tab?.close(); toast('Couldn’t open the document', 'err'); } else if (tab) tab.location = data.signedUrl;
        else toast('Your browser blocked the new tab: allow pop-ups for this page', 'err');
        break;
      }
      case 'replace': {
        const pick = dlg.querySelector('#rd-new');
        pick.value = '';
        pick.onchange = () => { if (pick.files[0]) replace(d, pick.files[0]); };
        pick.click();
        break;
      }
      case 'remove': {
        const yes = await ask(`Remove ${d.title}?`, 'It comes off the list, the stored PDF is deleted, and phones drop their copy when they next sync.', { ok: 'Remove', danger: true });
        if (yes) {
          try { await change(d.id, { deleted: true }); await unstore(d.path); toast('Removed'); } catch (err) { toast(`Not removed: ${err.message}`, 'err'); }
        }
        await again();
        break;
      }
    }
  };

  busy(true);
  try { await load(); } catch (err) { toast(err.message, 'err'); return; } finally { busy(false); }
  draw();
  dlg.showModal();
}
