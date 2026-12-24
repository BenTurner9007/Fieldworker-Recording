// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Kit tracker, the pages: sign kit out to a project by its ID, bring it back in at the store, see
// where everything is, report damage, and (supervisors) add kit, its picture and calibration dates.
//
//   #/kit               the list            #/kit/out      take out to a project
//   #/kit/site/<id>     out on one project  #/kit/in       bring back in
//   #/kit/new           add kit             #/kit/labels   print ID labels
//   #/kit/<ID>          one item (an ID always has a number in it, so it can't clash with the words)
//
// The data side is js/kit-store.js; the database is supabase/kit.sql. The web map shows these same
// pages in a window (js/kit-web.js).

import { db } from './db.js';
import { csvCell, download } from './export.js';
import { icon } from './icons.js';
import { daysUntil } from './safety.js';
import { kitItems, moveKit, addKit, changeKit, setPicture, kitHistory, findKit, codeRun, nextCode } from './kit-store.js';

const KINDS = ['Survey', 'Detection (CAT, metal detector)', 'Hand tools', 'Cameras & tablets', 'Finds & sampling',
  'Power & lighting', 'Safety & welfare', 'Other'];

// Label sheets, in mm. Two common A4 sizes; any make with the same measurements works.
const SHEETS = {
  big: { name: '21 labels a sheet: 63.5 × 38.1 mm (Avery L7160 size)', cols: 3, rows: 7, w: 63.5, h: 38.1, left: 7.25, top: 15.15, gap: 2.5 },
  small: { name: '65 labels a sheet: 38.1 × 21.2 mm (Avery L7651 size)', cols: 5, rows: 13, w: 38.1, h: 21.2, left: 4.75, top: 10.7, gap: 2.5 },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const when = (t) => (t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const count = (n) => `${n} item${n === 1 ? '' : 's'}`;
const pref = {
  get: (k) => { try { return localStorage.getItem(`fr:kit-${k}`) || ''; } catch { return ''; } },
  set: (k, v) => { try { localStorage.setItem(`fr:kit-${k}`, v); } catch { /* ignore */ } },
};

let sites = new Map(); // project id → project, for names
const siteName = (id) => (sites.has(id) ? sites.get(id).siteCode || sites.get(id).name : 'a project no longer in the app');
const siteFull = (p) => [p.siteCode, p.name].filter(Boolean).join(' · ');
let projects = () => db.projects(); // the web map gives its own list
const loadSites = async () => { sites = new Map((await projects()).map((p) => [p.id, p])); };
const place = (x) => (x.is_out ? `Out: ${siteName(x.project_id)}` : 'In the store');
const byWhom = (x) => x.moved_name || x.moved_by || '';
const nice = (d) => (d ? new Date(`${d}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const CAL_SOON = 30; // days

/** What is wrong with an item: [{ level: 'bad' | 'warn', text }]. Nothing when it is fine to use. */
function flags(x) {
  const n = daysUntil(x.calibration_due);
  return [
    x.damaged && { level: 'bad', text: `Damaged${x.damage_note ? `: ${x.damage_note}` : ''}` },
    n != null && n < 0 && { level: 'bad', text: `Calibration ran out ${nice(x.calibration_due)}` },
    n != null && n >= 0 && n <= CAL_SOON && { level: 'warn', text: `Calibration due ${n === 0 ? 'today' : nice(x.calibration_due)}` },
  ].filter(Boolean);
}
const flagsHTML = (x) => flags(x).map((f) => `<span class="kit-flag ${f.level}">⚠ ${esc(f.text)}</span>`).join('');
/** The item's picture, or a plain box until it has one. */
const picHTML = (x, size = '') => `<span class="kit-pic ${size}">${x.pic ? `<img src="${esc(x.pic)}" alt="">` : icon('box')}</span>`;

const siteOptions = (chosen) => [...sites.values()].sort((a, b) => String(a.siteCode).localeCompare(String(b.siteCode), undefined, { numeric: true }))
  .map((p) => `<option value="${esc(p.id)}" ${p.id === chosen ? 'selected' : ''}>${esc(siteFull(p))}</option>`).join('');

// What to redraw when other people's changes arrive (set by each page; never a page being typed on)
let redraw = null;
export const refreshKit = () => redraw?.();

/** The link on a project's Records page: what kit is out there. Nothing when there is none. */
export async function kitCard(projectId) {
  const here = (await kitItems()).filter((x) => x.is_out && x.project_id === projectId);
  return here.length ? `<a class="panel reading-card" href="#/kit/site/${esc(projectId)}"><strong>Kit on this project</strong>
    <span class="muted">${count(here.length)} signed out</span></a>` : '';
}

/** ctx: { client, me, isSupervisor, toast, ask, setHeader, syncSoon, go(page address), projects() if not the phone's } */
export async function viewKit($el, parts, ctx) {
  redraw = null;
  if (ctx.projects) projects = ctx.projects;
  await loadSites();
  const [page, arg] = parts;
  if (page === 'out' || page === 'in') return movePage($el, page, ctx);
  if (page === 'new' || page === 'labels') {
    if (ctx.isSupervisor) return page === 'new' ? addPage($el, ctx) : labelsPage($el, ctx);
    ctx.setHeader('Kit', '#/kit');
    $el.innerHTML = '<div class="empty"><h2>Supervisors only</h2><p>A supervisor or admin adds kit and prints its ID labels.</p></div>';
    return undefined;
  }
  if (page && page !== 'site') return itemPage($el, decodeURIComponent(page), ctx);
  return listPage($el, page === 'site' ? arg : '', ctx);
}

// ---------- the list ----------

const look = { q: '', show: 'all' };

async function listPage($el, projectId, ctx) {
  ctx.setHeader(projectId ? `Kit · ${siteName(projectId)}` : 'Kit', projectId ? `#/p/${projectId}/records` : '#/');
  let items = [];
  $el.innerHTML = `
    <div class="kit-go">
      <a class="btn primary" href="#/kit/out">Take out to a project</a>
      <a class="btn primary" href="#/kit/in">Bring back in</a>
    </div>
    <p id="kit-total" class="muted" aria-live="polite"></p>
    <div id="kit-find">
      <div class="row"><input type="search" id="kit-q" placeholder="Find kit by name or ID" aria-label="Find kit" value="${esc(look.q)}"></div>
      ${projectId ? '' : `<div class="seg" role="group" aria-label="Show">${[['all', 'All'], ['in', 'In the store'], ['out', 'Out'], ['check', 'Needs attention'], ...(ctx.isSupervisor ? [['removed', 'Removed']] : [])]
    .map(([v, l]) => `<button type="button" data-show="${v}" aria-pressed="${look.show === v}">${l}</button>`).join('')}</div>`}
    </div>
    <div id="kit-list"></div>
    ${projectId ? '<p><a class="btn" href="#/kit">All kit</a></p>' : ''}
    ${ctx.isSupervisor && !projectId ? `<h2 class="sect-title">Look after the list</h2>
    <div class="row wrap"><a class="btn" href="#/kit/new">+ Add kit</a><a class="btn" href="#/kit/labels">Print ID labels</a>
      <button type="button" class="btn" id="kit-csv">Download as a spreadsheet</button></div>` : ''}`;
  const $list = $el.querySelector('#kit-list');

  const draw = () => {
    const live = items.filter((x) => !x.deleted);
    const out = live.filter((x) => x.is_out).length;
    const show = projectId ? 'out' : look.show;
    const q = look.q.trim().toLowerCase();
    const rows = items.filter((x) => (show === 'removed' ? x.deleted : !x.deleted && (show === 'all' || (show === 'check' ? flags(x).length > 0 : x.is_out === (show === 'out'))))
      && (!projectId || x.project_id === projectId)
      && (!q || [x.code, x.name, x.kind, x.kept_at, x.notes, x.damage_note].join(' ').toLowerCase().includes(q)));
    $el.querySelector('#kit-total').textContent = !live.length ? '' : projectId ? `${count(rows.length)} here` : [`${live.length - out} in the store`, `${out} out`, `${live.filter((x) => flags(x).length).length} needing attention`].filter((t) => !t.startsWith('0 needing')).join(' · ');
    $el.querySelector('#kit-find').hidden = !items.length;
    const row = (x) => `<li><a href="#/kit/${esc(x.code)}">${picHTML(x)}
      <span class="sum"><strong>${esc(x.code)}</strong> ${esc(x.name)}<small>${esc([x.is_out ? [byWhom(x), when(x.moved_at)].filter(Boolean).join(', ') : x.kept_at, x.waiting && 'waiting to upload'].filter(Boolean).join(' · '))}</small>${flagsHTML(x)}</span></a></li>`;
    const group = (title, list) => (list.length ? `<h2 class="sect-title">${esc(title)} <span class="muted">(${list.length})</span></h2><ul class="list kit-list">${list.map(row).join('')}</ul>` : '');
    if (show === 'removed') $list.innerHTML = group('Removed from the list', rows);
    else {
      const at = new Map();
      for (const x of rows.filter((r) => r.is_out)) at.set(x.project_id, [...(at.get(x.project_id) || []), x]);
      $list.innerHTML = [...at].map(([id, list]) => group(`Out: ${siteName(id)}`, list)).join('') + group('In the store', rows.filter((x) => !x.is_out));
    }
    if (!rows.length) {
      $list.innerHTML = live.length || show === 'removed' ? '<p class="empty">Nothing to show here.</p>'
        : `<div class="empty"><h2>No kit yet</h2><p>${ctx.isSupervisor ? 'Add your kit and mark each item with its ID. Then it can be signed out.' : 'A supervisor adds the kit.'}</p>
          ${ctx.isSupervisor ? '<a class="btn primary" href="#/kit/new">+ Add kit</a>' : ''}</div>`;
    }
  };
  redraw = async () => { await loadSites(); items = await kitItems({ removed: true }); if ($el.isConnected) draw(); };
  $el.querySelector('#kit-q').oninput = (e) => { look.q = e.target.value; draw(); };
  $el.querySelectorAll('[data-show]').forEach((b) => (b.onclick = () => {
    look.show = b.dataset.show;
    $el.querySelectorAll('[data-show]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    draw();
  }));
  const csv = $el.querySelector('#kit-csv');
  if (csv) csv.onclick = async () => {
    const lines = [['ID', 'Name', 'Kind', 'Kept at', 'Where now', 'Project', 'Last moved', 'Last moved by', 'Damaged', 'Damage', 'Last calibrated', 'Calibration due', 'Notes'],
      ...(await kitItems()).map((x) => [x.code, x.name, x.kind, x.kept_at, x.is_out ? 'Out' : 'In the store', x.is_out ? siteName(x.project_id) : '', when(x.moved_at), byWhom(x), x.damaged ? 'Yes' : 'No', x.damage_note, x.calibrated_on, x.calibration_due, x.notes])];
    download(`kit_${new Date().toISOString().slice(0, 10)}.csv`, '\ufeff' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n'), 'text/csv');
  };
  await redraw();
}

// ---------- out and in ----------

/**
 * Move one item out (to a project) or in. Returns { ok, text, detail, item: as it was before }.
 * ok: 'done' it moved; 'same' it was already there; 'no' they thought better of it; 'bad' it can't be.
 */
async function moveOne(id, action, projectId, ctx) {
  const item = findKit(await kitItems({ removed: true }), id);
  if (!item) return { ok: 'bad', text: `${id} isn’t an ID on the kit list`, detail: 'Find it by name in the list below. If it was added today, it may not have reached this device yet.' };
  const text = `${item.code} ${item.name}`;
  if (item.deleted) return { ok: 'bad', text, detail: 'This was taken off the kit list. Ask a supervisor.' };
  const out = action === 'out';
  if (out ? item.is_out && item.project_id === projectId : !item.is_out) return { ok: 'same', text, detail: out ? `Already out to ${siteName(projectId)}` : 'Already in the store' };
  const wrong = flags(item).filter((f) => f.level === 'bad').map((f) => f.text);
  if (out && wrong.length && !await ctx.ask(`Take ${item.code} anyway?`, { body: esc(item.name), items: wrong, ok: 'Take it anyway', cancel: 'Leave it' })) return { ok: 'no', text, detail: 'Not taken' };
  await moveKit(item, action, { projectId, who: ctx.me });
  return { ok: 'done', text, item, detail: out ? (item.is_out ? `Moved from ${siteName(item.project_id)} to ${siteName(projectId)}` : `Out to ${siteName(projectId)}`)
    : `Back in the store${item.kept_at ? `: ${item.kept_at}` : ''}` };
}

function movePage($el, action, ctx) {
  const out = action === 'out';
  ctx.setHeader(out ? 'Take kit out' : 'Bring kit back', '#/kit');
  if (out && !sites.size) {
    $el.innerHTML = '<div class="empty"><h2>No projects yet</h2><p>Make the project first, then sign kit out to it.</p><a class="btn" href="#/project/new">+ New project</a></div>';
    return undefined;
  }
  const last = pref.get('project');
  $el.innerHTML = `
    ${out ? `<div class="field kit-to"><label for="kit-project">Which project is it going to?</label>
      <select id="kit-project"><option value="">Choose a project</option>${siteOptions(sites.has(last) ? last : '')}</select></div>` : ''}
    <div id="kit-move-on" ${out ? 'hidden' : ''}>
      <form id="kit-type"><div class="field"><label for="kit-code">Type the ID on the kit, or find it by name</label>
        <div class="row"><input type="text" id="kit-code" placeholder="e.g. KIT-012, or just 12" autocomplete="off" autocapitalize="characters" enterkeyhint="go">
        <button class="btn primary">${out ? 'Take out' : 'Bring in'}</button></div></div></form>
      <div id="kit-now" class="kit-now" role="status" hidden></div>
      <h2 class="sect-title" id="kit-tally" hidden></h2>
      <ul class="kit-done" id="kit-done"></ul>
      <a class="btn primary kit-finish" id="kit-finish" href="#/kit" hidden>Finished</a>
      <h2 class="sect-title">${out ? 'Or tap what you’re taking' : 'Or tap what’s come back'}</h2>
      <ul class="kit-tap" id="kit-tap"></ul>
    </div>`;
  const $ = (id) => $el.querySelector(`#${id}`);
  const project = () => (out ? $('kit-project').value : '');
  const done = []; // moved while this page has been open, newest first

  const tell = (r) => {
    $('kit-now').hidden = false;
    $('kit-now').className = `kit-now ${r.ok}`;
    $('kit-now').innerHTML = `<strong>${r.ok === 'done' ? '✓' : r.ok === 'bad' ? '✕' : '•'} ${esc(r.text)}</strong><span>${esc(r.detail || '')}</span>`;
  };
  const drawDone = () => {
    $('kit-tally').hidden = $('kit-finish').hidden = !done.length;
    $('kit-tally').textContent = `${count(done.length)} ${out ? 'taken out' : 'back in'}`;
    $('kit-done').innerHTML = done.map((r, i) => `<li><span><strong>${esc(r.text)}</strong><small class="muted">${esc(r.detail)}</small>
      ${out ? '' : `<a href="#/kit/${esc(r.item.code)}">Damaged? Report it</a>`}</span>
      <button type="button" class="btn small" data-undo="${i}" aria-label="Undo ${esc(r.text)}">Undo</button></li>`).join('');
  };
  const drawTap = async () => {
    const q = $('kit-code').value.trim().toLowerCase();
    const list = (await kitItems()).filter((x) => (out ? !(x.is_out && x.project_id === project()) : x.is_out)
      && (!q || [x.code, x.name, x.kind].join(' ').toLowerCase().includes(q)));
    if (!$el.isConnected) return;
    $('kit-tap').innerHTML = list.map((x) => `<li><button type="button" data-id="${esc(x.code)}">${picHTML(x)}
      <span><strong>${esc(x.code)}</strong> ${esc(x.name)}${x.is_out ? `<small class="muted">${esc(place(x))}</small>` : ''}${flagsHTML(x)}</span></button></li>`).join('')
      || `<li class="muted">${q ? 'Nothing matches.' : out ? 'Nothing left in the store.' : 'Nothing is out.'}</li>`;
  };
  let queue = Promise.resolve(); // one at a time
  const move = (id) => (queue = queue.then(async () => {
    const r = await moveOne(id, action, project(), ctx);
    if (r.ok !== 'bad') $('kit-code').value = '';
    if (r.ok === 'done') { done.unshift(r); ctx.syncSoon(); drawDone(); }
    tell(r);
    await drawTap();
  }).catch((err) => tell({ ok: 'bad', text: 'That didn’t save', detail: err.message })));

  $('kit-done').onclick = (e) => {
    const b = e.target.closest('[data-undo]');
    if (!b) return;
    const r = done[Number(b.dataset.undo)];
    queue = queue.then(async () => {
      if (!done.includes(r)) return; // tapped twice
      const now = findKit(await kitItems({ removed: true }), r.item.code);
      await moveKit(now, r.item.is_out ? 'out' : 'in', { projectId: r.item.project_id, who: ctx.me }); // back where it was
      done.splice(done.indexOf(r), 1);
      drawDone();
      tell({ ok: 'same', text: r.text, detail: `Undone: ${r.item.is_out ? `out to ${siteName(r.item.project_id)}` : 'in the store'}` });
      ctx.syncSoon();
      await drawTap();
    }).catch((err) => ctx.toast(err.message, 'err'));
  };
  $('kit-tap').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) move(b.dataset.id); };
  $('kit-type').onsubmit = (e) => {
    e.preventDefault();
    const typed = $('kit-code').value.trim();
    if (typed) move(typed.toUpperCase());
  };
  $('kit-code').oninput = drawTap;
  const choose = () => {
    if (project()) pref.set('project', project());
    $('kit-move-on').hidden = out && !project();
    return drawTap();
  };
  if (out) $('kit-project').onchange = choose;
  redraw = drawTap;
  return choose();
}

// ---------- one item ----------

const PIC_SIZE = 480; // pixels: sharp enough to recognise, small enough to keep on every phone

/** A photo cut to a small square JPEG, as text to store. */
async function smallPicture(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('Couldn’t read that picture: try another'); }
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(side, PIC_SIZE);
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; // behind a see-through PNG
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}

const itemFields = (x = {}) => `
  <div class="field"><label for="k-name">What is it?</label><input id="k-name" required maxlength="120" value="${esc(x.name)}" placeholder="e.g. Leica GS18 GNSS rover"></div>
  <div class="field"><label for="k-kind">Kind</label><select id="k-kind">${[...new Set([...KINDS, x.kind || 'Survey'])].map((k) => `<option ${k === (x.kind || 'Survey') ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></div>
  <div class="field"><label for="k-kept">Where it’s kept in the store <span class="muted">(optional)</span></label><input id="k-kept" maxlength="80" value="${esc(x.kept_at)}" placeholder="e.g. Shelf 3"></div>
  <div class="field"><label for="k-cal-on">Last calibrated <span class="muted">(if it needs it)</span></label><input id="k-cal-on" type="date" value="${esc(x.calibrated_on)}"></div>
  <div class="field"><label for="k-cal-due">Calibration due <span class="muted">(if it needs it)</span></label><input id="k-cal-due" type="date" value="${esc(x.calibration_due)}"></div>
  <div class="field wide"><label for="k-notes">Notes <span class="muted">(optional)</span></label><textarea id="k-notes" rows="2" maxlength="1000" placeholder="e.g. serial number, what should be in the case">${esc(x.notes)}</textarea></div>`;
const readFields = ($el) => ({ name: $el.querySelector('#k-name').value.trim(), kind: $el.querySelector('#k-kind').value,
  kept_at: $el.querySelector('#k-kept').value.trim(), notes: $el.querySelector('#k-notes').value.trim(),
  calibrated_on: $el.querySelector('#k-cal-on').value || null, calibration_due: $el.querySelector('#k-cal-due').value || null });
const datesWrong = (f) => (f.calibrated_on && f.calibration_due && f.calibration_due < f.calibrated_on ? 'Calibration due is before the last calibration: check the dates' : '');

async function itemPage($el, code, ctx) {
  const item = (await kitItems({ removed: true })).find((x) => x.code === code.toUpperCase());
  ctx.setHeader(item ? item.code : 'Kit', '#/kit');
  if (!item) { $el.innerHTML = `<div class="empty"><h2>${esc(code)} isn’t on the kit list</h2><a class="btn" href="#/kit">All kit</a></div>`; return; }
  const again = () => itemPage($el, code, ctx);
  const history = await kitHistoryHTML(item, null);
  $el.innerHTML = `
    <article class="panel">
      <div class="kit-head">${picHTML(item, 'big')}<div><h2 class="kit-name">${esc(item.name)}</h2>
      ${flagsHTML(item)}</div></div>
      <p class="kit-place ${item.is_out ? 'out' : ''}">${esc(item.deleted ? 'Removed from the list' : place(item))}</p>
      ${item.moved_at ? `<p class="muted">${esc([when(item.moved_at), byWhom(item), item.waiting && 'waiting to upload'].filter(Boolean).join(' · '))}</p>` : ''}
      <p class="muted">${esc([item.kind, item.kept_at && `kept at ${item.kept_at}`].filter(Boolean).join(' · '))}</p>
      ${item.calibrated_on || item.calibration_due ? `<p class="muted">${esc([item.calibrated_on && `Last calibrated ${nice(item.calibrated_on)}`, item.calibration_due && `${item.calibrated_on ? 'due' : 'Calibration due'} ${nice(item.calibration_due)}`].filter(Boolean).join(' · '))}</p>` : ''}
      ${item.notes ? `<p class="kit-notes">${esc(item.notes)}</p>` : ''}
      ${item.deleted ? '' : `<form id="kit-move">
        ${item.is_out ? '<button class="btn primary" value="in">Back in the store</button>' : ''}
        ${sites.size ? `<div class="field"><label for="kit-to">${item.is_out ? 'Or move it to another project' : 'Take it to a project'}</label>
          <select id="kit-to"><option value="">Choose a project</option>${siteOptions(item.is_out ? '' : pref.get('project'))}</select></div>
          <button class="btn ${item.is_out ? '' : 'primary'}" value="out">${item.is_out ? 'Move it' : 'Sign it out'}</button>` : ''}
      </form>`}
    </article>
    ${item.deleted ? '' : item.damaged ? `<div class="panel bad"><h3>Damaged</h3>
      <p class="kit-notes">${esc(item.damage_note)}</p><p class="muted">${esc([when(item.damage_at), item.damage_name].filter(Boolean).join(' · '))}</p>
      ${ctx.isSupervisor ? '<button type="button" class="btn" id="kit-fixed">It’s been fixed</button>' : '<p>A supervisor marks it as fixed.</p>'}</div>`
    : `<details class="history kit-damage"><summary>Report damage</summary><form id="kit-damage"><div class="field"><label for="kit-wrong">What’s wrong with it?</label>
      <textarea id="kit-wrong" rows="2" maxlength="500" required placeholder="e.g. cracked screen, handle loose"></textarea></div>
      <button class="btn primary">Mark as damaged</button></form></details>`}
    <div id="kit-history">${history}</div>
    ${ctx.isSupervisor ? `<div class="row wrap">
      ${item.deleted ? '<button type="button" class="btn" id="kit-back">Put it back on the list</button>' : `
      <button type="button" class="btn" id="kit-edit">Edit</button>
      <label class="btn">${icon('camera')} ${item.picture_at ? 'Change picture' : 'Add picture'}<input type="file" accept="image/*" id="kit-photo" hidden></label>
      ${item.picture_at ? '<button type="button" class="btn" id="kit-nophoto">Remove picture</button>' : ''}<button type="button" class="btn" id="kit-label">Print its label</button>
      <button type="button" class="btn danger" id="kit-remove">Remove from the list</button>`}</div>` : ''}`;
  const on = (id, fn) => { const b = $el.querySelector(`#${id}`); if (b) b.onclick = () => fn().catch((err) => ctx.toast(err.message, 'err')); };
  const form = $el.querySelector('#kit-move');
  if (form) form.onsubmit = async (e) => {
    e.preventDefault();
    const action = e.submitter?.value || (item.is_out ? 'in' : 'out');
    const to = $el.querySelector('#kit-to')?.value || '';
    if (action === 'out' && !to) return ctx.toast('Choose a project first', 'err');
    if (action === 'out') pref.set('project', to);
    const r = await moveOne(item.code, action, to, ctx);
    ctx.toast(r.detail, r.ok === 'bad' ? 'err' : 'ok');
    ctx.syncSoon();
    return again();
  };
  const damage = $el.querySelector('#kit-damage');
  if (damage) damage.onsubmit = async (e) => {
    e.preventDefault();
    const note = $el.querySelector('#kit-wrong').value.trim();
    if (!note) return;
    await moveKit(item, 'damaged', { note, who: ctx.me });
    ctx.toast('Marked as damaged');
    ctx.syncSoon();
    await again();
  };
  on('kit-fixed', async () => { await moveKit(item, 'fixed', { who: ctx.me }); ctx.toast('Marked as fixed'); ctx.syncSoon(); await again(); });
  const photo = $el.querySelector('#kit-photo');
  if (photo) photo.onchange = async () => {
    if (!photo.files[0]) return;
    try {
      ctx.toast('Saving the picture…');
      await setPicture(ctx.client, [item.id], await smallPicture(photo.files[0]));
      ctx.toast('Picture saved');
      await again();
    } catch (err) { ctx.toast(err.message, 'err'); photo.value = ''; }
  };
  on('kit-nophoto', async () => {
    if (!await ctx.ask('Remove the picture?', { body: `${esc(item.code)} goes back to the plain box.`, ok: 'Remove' })) return;
    await setPicture(ctx.client, [item.id], '');
    await again();
  });
  on('kit-label', async () => { picked = new Set([item.id]); ctx.go('#/kit/labels'); });
  on('kit-back', async () => { await changeKit(ctx.client, item.id, { deleted: false }); ctx.toast('Back on the list'); await again(); });
  on('kit-remove', async () => {
    if (!await ctx.ask(`Remove ${item.code}?`, { body: `${esc(item.name)} comes off the kit list for everyone.${item.is_out ? ` It is still signed out to <strong>${esc(siteName(item.project_id))}</strong>.` : ''} Its history is kept, and you can put it back.`, ok: 'Remove', danger: true })) return;
    await changeKit(ctx.client, item.id, { deleted: true });
    ctx.toast('Removed');
    ctx.go('#/kit');
  });
  on('kit-edit', async () => {
    redraw = null; // don't redraw under someone typing
    $el.innerHTML = `<form class="form" id="kit-form"><div class="grid">${itemFields(item)}</div>
      <div class="actions"><button type="button" class="btn" id="k-cancel">Cancel</button><button class="btn primary">Save</button></div></form>`;
    $el.querySelector('#k-cancel').onclick = again;
    $el.querySelector('#kit-form').onsubmit = async (e) => {
      e.preventDefault();
      const f = readFields($el);
      if (datesWrong(f)) { ctx.toast(datesWrong(f), 'err'); return; }
      try { await changeKit(ctx.client, item.id, f); ctx.toast('Saved'); await again(); } catch (err) { ctx.toast(err.message, 'err'); }
    };
  });
  // Not while a project is being chosen or damage typed: that would lose it
  redraw = () => { if ($el.isConnected && !$el.contains(document.activeElement) && !$el.querySelector('#kit-wrong')?.value) return again(); return undefined; };
  const rows = await kitHistory(ctx.client, item.id);
  const $h = $el.querySelector('#kit-history');
  if ($h && item.code === code.toUpperCase()) $h.innerHTML = await kitHistoryHTML(item, rows);
}

async function kitHistoryHTML(item, rows) {
  if (!rows) return navigator.onLine ? '' : '<p class="muted">Its history shows when you have signal.</p>';
  if (!rows.length) return '';
  return `<details class="history" open><summary>History</summary><ol>${rows.map((r) => `<li>${esc(when(r.at))}: <strong>${esc({ out: `out to ${siteName(r.project_id)}`, in: 'back in the store', damaged: `damaged${r.note ? `: ${r.note}` : ''}`, fixed: 'fixed' }[r.action] || r.action)}</strong>
    <span class="muted">${esc(r.by_name || r.by_email || '')}</span></li>`).join('')}</ol></details>`;
}

// ---------- supervisors: add kit ----------

async function addPage($el, ctx) {
  ctx.setHeader('Add kit', '#/kit');
  const all = await kitItems({ removed: true });
  $el.innerHTML = `<form class="form" id="kit-form"><div class="grid">${itemFields()}
      <div class="field"><label for="k-n">How many the same?</label><input id="k-n" type="number" inputmode="numeric" min="1" max="100" value="1" required>
        <span class="help">Each gets its own ID.</span></div>
      <div class="field"><label for="k-code">ID</label><input id="k-code" required maxlength="20" autocapitalize="characters" autocomplete="off" value="${esc(nextCode(all))}">
        <span class="help" id="k-codes">Mark this on the kit. Use your own asset number if it has one.</span></div>
      <div class="field"><label for="k-pic">Picture <span class="muted">(optional)</span></label><input id="k-pic" type="file" accept="image/*"></div>
    </div>
    <div class="actions"><button class="btn primary">Add</button></div></form>`;
  const $ = (id) => $el.querySelector(`#${id}`);
  const codes = () => codeRun($('k-code').value, Math.min(100, Math.max(1, Number($('k-n').value) || 1)));
  const hint = () => {
    const c = codes();
    $('k-codes').textContent = c?.length > 1 ? `They will be ${c[0]} to ${c[c.length - 1]}.` : 'Mark this on the kit. Use your own asset number if it has one.';
  };
  $('k-n').oninput = $('k-code').oninput = hint;
  $('kit-form').onsubmit = async (e) => {
    e.preventDefault();
    const list = codes();
    const bad = !list ? 'To add several, the ID must end in a number'
      : list.some((c) => !/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(c) || !/\d/.test(c)) ? 'IDs are letters, numbers and dashes, with at least one number'
        : all.filter((x) => list.includes(x.code)).map((x) => `${x.code} is already used (${x.name})`)[0] || datesWrong(readFields($el));
    if (bad) return ctx.toast(bad, 'err');
    const btn = e.target.querySelector('.actions button');
    btn.disabled = true;
    try {
      const pic = $('k-pic').files[0] ? await smallPicture($('k-pic').files[0]) : '';
      await addKit(ctx.client, list.map((code) => ({ code, ...readFields($el) })));
      picked = new Set((await kitItems()).filter((x) => list.includes(x.code)).map((x) => x.id));
      // The kit is on the list by now, so a picture that fails mustn't look as if nothing was added
      const noPic = pic && picked.size && await setPicture(ctx.client, [...picked], pic).then(() => false, () => true);
      ctx.toast(noPic ? `${count(list.length)} added, but the picture didn’t save: add it from the item’s page` : `${count(list.length)} added`, noPic ? 'err' : 'ok');
      ctx.go('#/kit/labels');
    } catch (err) { ctx.toast(err.message, 'err'); btn.disabled = false; }
    return undefined;
  };
}

// ---------- supervisors: print labels ----------

let picked = new Set(); // items to print: the ones just added, or the item you came from

async function labelsPage($el, ctx) {
  ctx.setHeader('Print ID labels', '#/kit');
  const items = await kitItems();
  const size = SHEETS[pref.get('sheet')] ? pref.get('sheet') : 'big';
  $el.innerHTML = !items.length ? '<div class="empty"><h2>No kit yet</h2><a class="btn primary" href="#/kit/new">+ Add kit</a></div>' : `
    <p class="muted">Labels with each item’s ID and name, to stick on the kit. Print on A4 sticky label sheets, from a computer if you can. In the print window choose <strong>A4</strong> and <strong>100%</strong> (not “fit to page”).</p>
    <div class="grid">
      <div class="field"><label for="l-size">Label sheet</label><select id="l-size">${Object.entries(SHEETS).map(([k, s]) => `<option value="${k}" ${k === size ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="l-from">Start at label number</label><input id="l-from" type="number" inputmode="numeric" min="1" value="1">
        <span class="help">For a part-used sheet: count along each row from the top left.</span></div>
    </div>
    <div class="row wrap"><button type="button" class="btn primary" id="l-print"></button>
      <button type="button" class="btn" id="l-all">Tick all</button><button type="button" class="btn" id="l-none">Untick all</button></div>
    <ul class="kit-pick">${items.map((x) => `<li><label><input type="checkbox" value="${esc(x.id)}" ${picked.has(x.id) ? 'checked' : ''}> <strong>${esc(x.code)}</strong> ${esc(x.name)}</label></li>`).join('')}</ul>`;
  if (!items.length) return;
  const $ = (id) => $el.querySelector(`#${id}`);
  const boxes = [...$el.querySelectorAll('.kit-pick input')];
  const tally = () => {
    picked = new Set(boxes.filter((b) => b.checked).map((b) => b.value));
    $('l-print').textContent = picked.size ? `Print ${picked.size} label${picked.size === 1 ? '' : 's'}` : 'Tick some kit to print';
    $('l-print').disabled = !picked.size;
  };
  $el.querySelector('.kit-pick').onchange = tally;
  $('l-all').onclick = () => { boxes.forEach((b) => (b.checked = true)); tally(); };
  $('l-none').onclick = () => { boxes.forEach((b) => (b.checked = false)); tally(); };
  $('l-size').onchange = (e) => pref.set('sheet', e.target.value);
  $('l-print').onclick = () => {
    const s = SHEETS[$('l-size').value];
    const from = Math.min(s.cols * s.rows, Math.max(1, Number($('l-from').value) || 1)) - 1;
    printLabels(items.filter((x) => picked.has(x.id)), s, from);
  };
  tally();
}

/** Put the page back to normal after printing labels. */
export function clearLabels() {
  document.getElementById('kit-print')?.remove();
  document.body.classList.remove('kit-printing');
}

function printLabels(items, s, from) {
  document.getElementById('kit-print')?.remove();
  const per = s.cols * s.rows;
  const pages = [];
  items.forEach((x, i) => {
    const n = (from + i) % per;
    const page = Math.floor((from + i) / per);
    (pages[page] ||= []).push(`<div class="kit-label" style="left:${(s.left + (n % s.cols) * (s.w + s.gap)).toFixed(2)}mm;top:${(s.top + Math.floor(n / s.cols) * s.h).toFixed(2)}mm;width:${s.w}mm;height:${s.h}mm"><div class="kit-words"><strong>${esc(x.code)}</strong><span>${esc(x.name)}</span></div></div>`);
  });
  const box = document.createElement('div');
  box.id = 'kit-print';
  box.className = s === SHEETS.small ? 'small' : '';
  // The page margins are only for these labels, so they go when the labels do
  box.innerHTML = `<style>@page { size: A4; margin: 0 }</style>${pages.map((p) => `<div class="kit-sheet">${p.join('')}</div>`).join('')}`;
  document.body.append(box);
  document.body.classList.add('kit-printing');
  window.addEventListener('hashchange', clearLabels, { once: true }); // not afterprint: iPhones send that before the page is drawn
  window.print();
}
