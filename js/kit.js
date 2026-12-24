// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Kit tracker, the pages: scan kit out to a project, scan it back in at the store, see where
// everything is, and (supervisors) add kit and print its QR labels.
//
//   #/kit               the list            #/kit/out      scan out to a project
//   #/kit/site/<id>     out on one project  #/kit/in       scan back in
//   #/kit/new           add kit             #/kit/labels   print labels
//   #/kit/<code>        one item (a code always has a number in it, so it can't clash with the words)
//
// The data side is js/kit-store.js; the camera is js/qr-scan.js; the database is supabase/kit.sql.

import { db } from './db.js';
import { csvCell, download } from './export.js';
import { startScanner } from './qr-scan.js';
import { qrcode } from './vendor/qr/qrcode.js';
import { kitItems, moveKit, addKit, changeKit, kitHistory, codeFromLabel, findKit, codeRun, nextCode, LABEL } from './kit-store.js';

const KINDS = ['Survey', 'Detection (CAT, metal detector)', 'Hand tools', 'Cameras & tablets', 'Finds & sampling',
  'Power & lighting', 'Safety & welfare', 'Other'];

// Label sheets, in mm. Two common A4 sizes; any make with the same measurements works.
const SHEETS = {
  big: { name: '21 labels a sheet: 63.5 × 38.1 mm (Avery L7160 size)', cols: 3, rows: 7, w: 63.5, h: 38.1, left: 7.25, top: 15.15, gap: 2.5, qr: 29 },
  small: { name: '65 labels a sheet: 38.1 × 21.2 mm (Avery L7651 size)', cols: 5, rows: 13, w: 38.1, h: 21.2, left: 4.75, top: 10.7, gap: 2.5, qr: 17 },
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
const loadSites = async () => { sites = new Map((await db.projects()).map((p) => [p.id, p])); };
const place = (x) => (x.is_out ? `Out: ${siteName(x.project_id)}` : 'In the store');
const byWhom = (x) => x.moved_name || x.moved_by || '';

const siteOptions = (chosen) => [...sites.values()].sort((a, b) => String(a.siteCode).localeCompare(String(b.siteCode), undefined, { numeric: true }))
  .map((p) => `<option value="${esc(p.id)}" ${p.id === chosen ? 'selected' : ''}>${esc(siteFull(p))}</option>`).join('');

// What to redraw when other people's scans arrive (set by each page; never a page being typed on)
let redraw = null;
export const refreshKit = () => redraw?.();

/** The link on a project's Records page: what kit is out there. Nothing when there is none. */
export async function kitCard(projectId) {
  const here = (await kitItems()).filter((x) => x.is_out && x.project_id === projectId);
  return here.length ? `<a class="panel reading-card" href="#/kit/site/${esc(projectId)}"><strong>Kit on this project</strong>
    <span class="muted">${count(here.length)} signed out</span></a>` : '';
}

/** ctx: { client, me, isSupervisor, toast, ask, setHeader, syncSoon } */
export async function viewKit($el, parts, ctx) {
  redraw = null;
  await loadSites();
  const [page, arg] = parts;
  if (page === 'out' || page === 'in') return scanPage($el, page, ctx);
  if (page === 'new' || page === 'labels') {
    if (ctx.isSupervisor) return page === 'new' ? addPage($el, ctx) : labelsPage($el, ctx);
    ctx.setHeader('Kit', '#/kit');
    $el.innerHTML = '<div class="empty"><h2>Supervisors only</h2><p>A supervisor or admin adds kit and prints its labels.</p></div>';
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
    <div class="kit-scan-buttons">
      <a class="btn primary" href="#/kit/out">Scan out to a project</a>
      <a class="btn primary" href="#/kit/in">Scan back in</a>
    </div>
    <p id="kit-total" class="muted" aria-live="polite"></p>
    <div id="kit-find">
      <div class="row"><input type="search" id="kit-q" placeholder="Find kit by name or code" aria-label="Find kit" value="${esc(look.q)}"></div>
      ${projectId ? '' : `<div class="seg" role="group" aria-label="Show">${[['all', 'All'], ['in', 'In the store'], ['out', 'Out'], ...(ctx.isSupervisor ? [['removed', 'Removed']] : [])]
    .map(([v, l]) => `<button type="button" data-show="${v}" aria-pressed="${look.show === v}">${l}</button>`).join('')}</div>`}
    </div>
    <div id="kit-list"></div>
    ${projectId ? '<p><a class="btn" href="#/kit">All kit</a></p>' : ''}
    ${ctx.isSupervisor && !projectId ? `<h2 class="sect-title">Look after the list</h2>
    <div class="row wrap"><a class="btn" href="#/kit/new">+ Add kit</a><a class="btn" href="#/kit/labels">Print labels</a>
      <button type="button" class="btn" id="kit-csv">Download as a spreadsheet</button></div>` : ''}`;
  const $list = $el.querySelector('#kit-list');

  const draw = () => {
    const live = items.filter((x) => !x.deleted);
    const out = live.filter((x) => x.is_out).length;
    const show = projectId ? 'out' : look.show;
    const q = look.q.trim().toLowerCase();
    const rows = items.filter((x) => (show === 'removed' ? x.deleted : !x.deleted && (show === 'all' || x.is_out === (show === 'out')))
      && (!projectId || x.project_id === projectId)
      && (!q || [x.code, x.name, x.kind, x.kept_at, x.notes].join(' ').toLowerCase().includes(q)));
    $el.querySelector('#kit-total').textContent = !live.length ? '' : projectId ? `${count(rows.length)} here` : `${live.length - out} in the store · ${out} out`;
    $el.querySelector('#kit-find').hidden = !items.length;
    const row = (x) => `<li><a href="#/kit/${esc(x.code)}"><span class="num">${esc(x.code)}</span>
      <span class="sum">${esc(x.name)}<small>${esc([x.is_out ? [byWhom(x), when(x.moved_at)].filter(Boolean).join(', ') : x.kept_at, x.waiting && 'waiting to upload'].filter(Boolean).join(' · '))}</small></span></a></li>`;
    const group = (title, list) => (list.length ? `<h2 class="sect-title">${esc(title)} <span class="muted">(${list.length})</span></h2><ul class="list kit-list">${list.map(row).join('')}</ul>` : '');
    if (show === 'removed') $list.innerHTML = group('Removed from the list', rows);
    else {
      const at = new Map();
      for (const x of rows.filter((r) => r.is_out)) at.set(x.project_id, [...(at.get(x.project_id) || []), x]);
      $list.innerHTML = [...at].map(([id, list]) => group(`Out: ${siteName(id)}`, list)).join('') + group('In the store', rows.filter((x) => !x.is_out));
    }
    if (!rows.length) {
      $list.innerHTML = live.length || show === 'removed' ? '<p class="empty">Nothing to show here.</p>'
        : `<div class="empty"><h2>No kit yet</h2><p>${ctx.isSupervisor ? 'Add your kit, print its labels, stick them on, and it’s ready to scan.' : 'A supervisor adds the kit and prints its labels.'}</p>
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
    const lines = [['Code', 'Name', 'Kind', 'Kept at', 'Where now', 'Project', 'Last scanned', 'Last scanned by', 'Notes'],
      ...(await kitItems()).map((x) => [x.code, x.name, x.kind, x.kept_at, x.is_out ? 'Out' : 'In the store', x.is_out ? siteName(x.project_id) : '', when(x.moved_at), byWhom(x), x.notes])];
    download(`kit_${new Date().toISOString().slice(0, 10)}.csv`, '\ufeff' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n'), 'text/csv');
  };
  await redraw();
}

// ---------- scanning ----------

/**
 * Scan one item out (to a project) or in. Returns { ok, text, move?, item, before }.
 * ok: 'done' it moved; 'same' it was already there; 'bad' it can't be.
 */
async function scanOne(code, action, projectId, me) {
  const item = findKit(await kitItems({ removed: true }), code);
  if (!item) return { ok: 'bad', text: `${code} isn’t on the kit list`, detail: 'If it was added today, this phone needs signal once to hear about it.' };
  const name = `${item.code} ${item.name}`;
  if (item.deleted) return { ok: 'bad', text: name, detail: 'This was taken off the kit list. Ask a supervisor.' };
  const out = action === 'out';
  if (out ? item.is_out && item.project_id === projectId : !item.is_out) return { ok: 'same', text: name, detail: out ? `Already out to ${siteName(projectId)}` : 'Already in the store' };
  await moveKit(item, action, projectId, me);
  return { ok: 'done', text: name, item, detail: out ? (item.is_out ? `Moved from ${siteName(item.project_id)} to ${siteName(projectId)}` : `Out to ${siteName(projectId)}`)
    : `Back in the store${item.kept_at ? `: ${item.kept_at}` : ''}` };
}

function scanPage($el, action, ctx) {
  const out = action === 'out';
  ctx.setHeader(out ? 'Scan out' : 'Scan back in', '#/kit');
  if (out && !sites.size) {
    $el.innerHTML = '<div class="empty"><h2>No projects yet</h2><p>Make the project first, then scan kit out to it.</p><a class="btn" href="#/project/new">+ New project</a></div>';
    return;
  }
  const last = pref.get('project');
  $el.innerHTML = `
    ${out ? `<div class="field kit-to"><label for="kit-project">Which project is it going to?</label>
      <select id="kit-project"><option value="">Choose a project</option>${siteOptions(sites.has(last) ? last : '')}</select></div>` : ''}
    <div id="kit-scan" ${out ? 'hidden' : ''}>
      <p class="muted">Point the camera at each label in turn.</p>
      <div class="qr-view" id="kit-cam"></div>
      <div id="kit-now" class="kit-now" role="status"></div>
      <form class="row" id="kit-type"><input type="text" id="kit-code" placeholder="Or type the code" aria-label="Kit code" autocomplete="off" autocapitalize="characters">
        <button class="btn">${out ? 'Scan out' : 'Scan in'}</button></form>
      <h2 class="sect-title" id="kit-tally" hidden></h2>
      <ul class="kit-done" id="kit-done"></ul>
      <a class="btn primary kit-finish" id="kit-finish" href="#/kit" hidden>Finished</a>
    </div>`;
  const $ = (id) => $el.querySelector(`#${id}`);
  const project = () => (out ? $('kit-project').value : '');
  const done = []; // this session's moves, newest first

  const tell = (r) => {
    $('kit-now').className = `kit-now ${r.ok}`;
    $('kit-now').innerHTML = `<strong>${r.ok === 'done' ? '✓' : r.ok === 'same' ? '•' : '✕'} ${esc(r.text)}</strong><span>${esc(r.detail || '')}</span>`;
    navigator.vibrate?.(r.ok === 'done' ? 80 : [60, 60, 60]);
  };
  const drawDone = () => {
    $('kit-tally').hidden = $('kit-finish').hidden = !done.length;
    $('kit-tally').textContent = `${count(done.length)} ${out ? 'scanned out' : 'back in'}`;
    $('kit-done').innerHTML = done.map((r, i) => `<li><span><strong>${esc(r.text)}</strong><small class="muted">${esc(r.detail)}</small></span>
      <button type="button" class="btn small" data-undo="${i}" aria-label="Undo ${esc(r.text)}">Undo</button></li>`).join('');
  };
  let queue = Promise.resolve(); // one scan at a time
  const scan = (code) => (queue = queue.then(async () => {
    const r = await scanOne(code, action, project(), ctx.me);
    if (r.ok === 'done') { done.unshift(r); ctx.syncSoon(); drawDone(); }
    tell(r);
  }).catch((err) => tell({ ok: 'bad', text: 'That didn’t save', detail: err.message })));

  $('kit-done').onclick = (e) => {
    const b = e.target.closest('[data-undo]');
    if (!b) return;
    const r = done[Number(b.dataset.undo)];
    queue = queue.then(async () => {
      const now = findKit(await kitItems({ removed: true }), r.item.code);
      await moveKit(now, r.item.is_out ? 'out' : 'in', r.item.project_id, ctx.me); // back where it was
      done.splice(done.indexOf(r), 1);
      drawDone();
      tell({ ok: 'same', text: r.text, detail: `Undone: ${r.item.is_out ? `out to ${siteName(r.item.project_id)}` : 'in the store'}` });
      ctx.syncSoon();
    }).catch((err) => ctx.toast(err.message, 'err'));
  };
  $('kit-type').onsubmit = (e) => {
    e.preventDefault();
    const typed = $('kit-code').value.trim();
    if (typed) scan(typed.toUpperCase());
    $('kit-code').value = '';
  };
  let camera = null;
  const begin = () => {
    $('kit-scan').hidden = false;
    camera ||= startScanner($('kit-cam'), (text) => {
      const code = codeFromLabel(text);
      return code ? scan(code) : tell({ ok: 'bad', text: 'Not a kit label', detail: 'That QR code is for something else.' });
    }, (msg) => { camera = null; $('kit-cam').innerHTML = `<p>${esc(msg)}</p>`; });
  };
  if (!out) return begin();
  const choose = () => {
    if (project()) { pref.set('project', project()); begin(); return; }
    camera?.stop();
    camera = null;
    $('kit-scan').hidden = true;
  };
  $('kit-project').onchange = choose;
  choose();
}

// ---------- one item ----------

const itemFields = (x = {}) => `
  <div class="field"><label for="k-name">What is it?</label><input id="k-name" required maxlength="120" value="${esc(x.name)}" placeholder="e.g. Leica GS18 GNSS rover"></div>
  <div class="field"><label for="k-kind">Kind</label><select id="k-kind">${[...new Set([...KINDS, x.kind || 'Survey'])].map((k) => `<option ${k === (x.kind || 'Survey') ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></div>
  <div class="field"><label for="k-kept">Where it’s kept in the store <span class="muted">(optional)</span></label><input id="k-kept" maxlength="80" value="${esc(x.kept_at)}" placeholder="e.g. Shelf 3"></div>
  <div class="field wide"><label for="k-notes">Notes <span class="muted">(optional)</span></label><textarea id="k-notes" rows="2" maxlength="1000" placeholder="e.g. serial number, what should be in the case">${esc(x.notes)}</textarea></div>`;
const readFields = ($el) => ({ name: $el.querySelector('#k-name').value.trim(), kind: $el.querySelector('#k-kind').value,
  kept_at: $el.querySelector('#k-kept').value.trim(), notes: $el.querySelector('#k-notes').value.trim() });

async function itemPage($el, code, ctx) {
  const item = (await kitItems({ removed: true })).find((x) => x.code === code.toUpperCase());
  ctx.setHeader(item ? item.code : 'Kit', '#/kit');
  if (!item) { $el.innerHTML = `<div class="empty"><h2>${esc(code)} isn’t on the kit list</h2><a class="btn" href="#/kit">All kit</a></div>`; return; }
  const again = () => itemPage($el, code, ctx);
  const history = await kitHistoryHTML(item, null);
  $el.innerHTML = `
    <article class="panel">
      <h2 class="kit-name">${esc(item.name)}</h2>
      <p class="kit-place ${item.is_out ? 'out' : ''}">${esc(item.deleted ? 'Removed from the list' : place(item))}</p>
      ${item.moved_at ? `<p class="muted">${esc([when(item.moved_at), byWhom(item), item.waiting && 'waiting to upload'].filter(Boolean).join(' · '))}</p>` : ''}
      <p class="muted">${esc([item.kind, item.kept_at && `kept at ${item.kept_at}`].filter(Boolean).join(' · '))}</p>
      ${item.notes ? `<p class="kit-notes">${esc(item.notes)}</p>` : ''}
      ${item.deleted ? '' : `<form id="kit-move">
        ${item.is_out ? '<button class="btn primary" value="in">Back in the store</button>' : ''}
        ${sites.size ? `<div class="field"><label for="kit-to">${item.is_out ? 'Or move it to another project' : 'Take it to a project'}</label>
          <select id="kit-to"><option value="">Choose a project</option>${siteOptions(item.is_out ? '' : pref.get('project'))}</select></div>
          <button class="btn ${item.is_out ? '' : 'primary'}" value="out">${item.is_out ? 'Move it' : 'Sign it out'}</button>` : ''}
      </form>`}
    </article>
    <div id="kit-history">${history}</div>
    ${ctx.isSupervisor ? `<div class="row wrap">
      ${item.deleted ? '<button type="button" class="btn" id="kit-back">Put it back on the list</button>' : `
      <button type="button" class="btn" id="kit-edit">Edit</button><button type="button" class="btn" id="kit-label">Print its label</button>
      <button type="button" class="btn danger" id="kit-remove">Remove from the list</button>`}</div>` : ''}`;
  const on = (id, fn) => { const b = $el.querySelector(`#${id}`); if (b) b.onclick = () => fn().catch((err) => ctx.toast(err.message, 'err')); };
  const form = $el.querySelector('#kit-move');
  if (form) form.onsubmit = async (e) => {
    e.preventDefault();
    const action = e.submitter?.value || (item.is_out ? 'in' : 'out');
    const to = $el.querySelector('#kit-to')?.value || '';
    if (action === 'out' && !to) return ctx.toast('Choose a project first', 'err');
    if (action === 'out') pref.set('project', to);
    const r = await scanOne(item.code, action, to, ctx.me);
    ctx.toast(r.detail, r.ok === 'bad' ? 'err' : 'ok');
    ctx.syncSoon();
    return again();
  };
  on('kit-label', async () => { picked = new Set([item.id]); location.hash = '#/kit/labels'; });
  on('kit-back', async () => { await changeKit(ctx.client, item.id, { deleted: false }); ctx.toast('Back on the list'); await again(); });
  on('kit-remove', async () => {
    if (!await ctx.ask(`Remove ${item.code}?`, { body: `${esc(item.name)} comes off the kit list for everyone.${item.is_out ? ` It is still signed out to <strong>${esc(siteName(item.project_id))}</strong>.` : ''} Its history is kept, and you can put it back.`, ok: 'Remove', danger: true })) return;
    await changeKit(ctx.client, item.id, { deleted: true });
    ctx.toast('Removed');
    location.hash = '#/kit';
  });
  on('kit-edit', async () => {
    redraw = null; // don't redraw under someone typing
    $el.innerHTML = `<form class="form" id="kit-form"><div class="grid">${itemFields(item)}</div>
      <div class="actions"><button type="button" class="btn" id="k-cancel">Cancel</button><button class="btn primary">Save</button></div></form>`;
    $el.querySelector('#k-cancel').onclick = again;
    $el.querySelector('#kit-form').onsubmit = async (e) => {
      e.preventDefault();
      try { await changeKit(ctx.client, item.id, readFields($el)); ctx.toast('Saved'); await again(); } catch (err) { ctx.toast(err.message, 'err'); }
    };
  });
  // Not while a project is being chosen: that would undo the choice
  redraw = () => { if ($el.isConnected && !$el.contains(document.activeElement)) return again(); return undefined; };
  const rows = await kitHistory(ctx.client, item.id);
  const $h = $el.querySelector('#kit-history');
  if ($h && item.code === code.toUpperCase()) $h.innerHTML = await kitHistoryHTML(item, rows);
}

async function kitHistoryHTML(item, rows) {
  if (!rows) return navigator.onLine ? '' : '<p class="muted">Its history shows when you have signal.</p>';
  if (!rows.length) return '';
  return `<details class="history" open><summary>Where it has been</summary><ol>${rows.map((r) => `<li>${esc(when(r.at))}: <strong>${r.action === 'out' ? `out to ${esc(siteName(r.project_id))}` : 'back in the store'}</strong>
    <span class="muted">${esc(r.by_name || r.by_email || '')}</span></li>`).join('')}</ol></details>`;
}

// ---------- supervisors: add kit ----------

async function addPage($el, ctx) {
  ctx.setHeader('Add kit', '#/kit');
  const all = await kitItems({ removed: true });
  $el.innerHTML = `<form class="form" id="kit-form"><div class="grid">${itemFields()}
      <div class="field"><label for="k-n">How many the same?</label><input id="k-n" type="number" inputmode="numeric" min="1" max="100" value="1" required>
        <span class="help">Each gets its own code and label.</span></div>
      <div class="field"><label for="k-code">Code</label><input id="k-code" required maxlength="20" autocapitalize="characters" autocomplete="off" value="${esc(nextCode(all))}">
        <span class="help" id="k-codes">Printed on the label. Use your own asset number if it has one.</span></div>
    </div>
    <div class="actions"><button class="btn primary">Add and print labels</button></div></form>`;
  const $ = (id) => $el.querySelector(`#${id}`);
  const codes = () => codeRun($('k-code').value, Math.min(100, Math.max(1, Number($('k-n').value) || 1)));
  const hint = () => {
    const c = codes();
    $('k-codes').textContent = c?.length > 1 ? `They will be ${c[0]} to ${c[c.length - 1]}.` : 'Printed on the label. Use your own asset number if it has one.';
  };
  $('k-n').oninput = $('k-code').oninput = hint;
  $('kit-form').onsubmit = async (e) => {
    e.preventDefault();
    const list = codes();
    const bad = !list ? 'To add several, the code must end in a number'
      : list.some((c) => !/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(c) || !/\d/.test(c)) ? 'Codes are letters, numbers and dashes, with at least one number'
        : all.filter((x) => list.includes(x.code)).map((x) => `${x.code} is already used (${x.name})`)[0];
    if (bad) return ctx.toast(bad, 'err');
    const btn = e.target.querySelector('.actions button');
    btn.disabled = true;
    try {
      await addKit(ctx.client, list.map((code) => ({ code, ...readFields($el) })));
      picked = new Set((await kitItems()).filter((x) => list.includes(x.code)).map((x) => x.id));
      ctx.toast(`${count(list.length)} added`);
      location.hash = '#/kit/labels';
    } catch (err) { ctx.toast(err.message, 'err'); btn.disabled = false; }
    return undefined;
  };
}

// ---------- supervisors: print labels ----------

let picked = new Set(); // items to print: the ones just added, or the item you came from

const qrSVG = (code) => {
  const q = qrcode(0, 'M');
  q.addData(LABEL + code, 'Alphanumeric');
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
};

async function labelsPage($el, ctx) {
  ctx.setHeader('Print labels', '#/kit');
  const items = await kitItems();
  const size = SHEETS[pref.get('sheet')] ? pref.get('sheet') : 'big';
  $el.innerHTML = !items.length ? '<div class="empty"><h2>No kit yet</h2><a class="btn primary" href="#/kit/new">+ Add kit</a></div>' : `
    <p class="muted">Print on A4 sticky label sheets, from a computer if you can. In the print window choose <strong>A4</strong> and <strong>100%</strong> (not “fit to page”).</p>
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

function printLabels(items, s, from) {
  document.getElementById('kit-print')?.remove();
  const per = s.cols * s.rows;
  const pages = [];
  items.forEach((x, i) => {
    const n = (from + i) % per;
    const page = Math.floor((from + i) / per);
    (pages[page] ||= []).push(`<div class="kit-label" style="left:${(s.left + (n % s.cols) * (s.w + s.gap)).toFixed(2)}mm;top:${(s.top + Math.floor(n / s.cols) * s.h).toFixed(2)}mm;width:${s.w}mm;height:${s.h}mm">
      <div class="kit-qr" style="width:${s.qr}mm;height:${s.qr}mm">${qrSVG(x.code)}</div><div class="kit-words"><strong>${esc(x.code)}</strong><span>${esc(x.name)}</span></div></div>`);
  });
  const box = document.createElement('div');
  box.id = 'kit-print';
  box.className = s === SHEETS.small ? 'small' : '';
  // The page margins are only for these labels, so they go when the labels do
  box.innerHTML = `<style>@page { size: A4; margin: 0 }</style>${pages.map((p) => `<div class="kit-sheet">${p.join('')}</div>`).join('')}`;
  document.body.append(box);
  document.body.classList.add('kit-printing');
  const clear = () => { box.remove(); if (!document.getElementById('kit-print')) document.body.classList.remove('kit-printing'); };
  window.addEventListener('hashchange', clear, { once: true }); // not afterprint: iPhones send that before the page is drawn
  window.print();
}
