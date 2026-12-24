// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// The kit tracker on the web map: the phone app's own pages (js/kit.js) in a window. Changes go
// straight to the database; nothing is kept on the computer. Team only (also enforced by the database).
import { viewKit, refreshKit, clearLabels } from './kit.js';
import { keepInMemory, syncKit, kitPending } from './kit-store.js';

const EVERY = 30000; // how often to look for other people's changes while the window is open
let app = null;      // what openKit was given
let unsaved = false; // a change hasn't reached the database yet
let typedIn = null;  // the form last typed in; once saved or left it is taken off the page
let page = 0;        // counts page changes, so a slow one can't draw over a newer one
let timer = 0;
let toastTimer = 0;

/** How much kit is signed out to a project (0 if it can't be read). */
export async function kitOut(sb, projectId) {
  const { count, error } = await sb.from('fw_kit').select('id', { count: 'exact', head: true })
    .eq('project_id', projectId).eq('is_out', true).eq('deleted', false);
  return error ? 0 : count || 0;
}

const typed = () => !!typedIn?.isConnected;
const $ = (id) => app.dlg.querySelector(`#${id}`);

function toast(msg, kind = '') {
  const t = $('kitw-toast');
  t.textContent = msg;
  t.className = `toast ${kind === 'err' ? 'err' : ''}`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, kind === 'err' ? 7000 : 3500);
}

let queue = Promise.resolve(); // one at a time
/** Send waiting changes and fetch everyone else's. True if it worked. */
const sync = () => (queue = queue.then(async () => {
  let ok = true;
  try {
    const changed = await syncKit(app.sb);
    if (changed || unsaved) refreshKit();
  } catch (err) {
    ok = false;
    console.warn('Kit list:', err.message);
  }
  unsaved = await kitPending() > 0;
  $('kitw-state').textContent = unsaved ? 'Not saved yet. Trying again…' : ok ? '' : 'Can’t reach the database. Trying again…';
  clearTimeout(timer);
  if (unsaved || app.dlg.open) timer = setTimeout(sync, ok ? EVERY : 5000);
  return ok;
}));

/** True when it's fine to leave the page: nothing typed, or they don't mind losing it. */
async function leave() {
  if (typed() && !await app.ask('Discard what you’ve typed?', 'It hasn’t been saved.', { ok: 'Discard', cancel: 'Keep it', danger: true })) return false;
  typedIn = null;
  return true;
}

async function go(to) {
  const mine = ++page;
  typedIn = null;
  clearLabels();
  const parts = to.replace(/^#\/?/, '').split('/').filter(Boolean).slice(1);
  // Each page gets a box of its own, so one still loading can't draw over the next
  const box = document.createElement('section');
  $('kitw-body').replaceChildren(box);
  $('kitw-body').scrollTop = 0;
  try {
    await viewKit(box, parts, {
      client: app.sb, me: app.me, isSupervisor: app.isSupervisor, projects: async () => app.projects(), toast, go,
      syncSoon: () => { unsaved = true; sync(); },
      ask: (title, { body = '', items = [], ...rest } = {}) => app.ask(title, [body, ...items.map((t) => `<strong>${t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)}</strong>`)].filter(Boolean).join('<br>'), rest),
      setHeader: (title, back) => {
        if (mine !== page) return;
        $('kitw-title').textContent = title === 'Kit' ? 'Kit tracker' : title;
        $('kitw-back').hidden = !parts.length;
        $('kitw-back').onclick = async () => { if (await leave()) go(back.startsWith('#/kit') ? back : '#/kit'); };
      },
    });
  } catch (err) { if (mine === page) toast(err.message, 'err'); }
}

/** Open the window. { sb, dlg, ask, me, isSupervisor, projects(), to: page address } */
export async function openKit(options) {
  const first = !app;
  app = options;
  const { dlg } = app;
  keepInMemory();
  if (first) {
    dlg.innerHTML = `
      <header class="kitw-head"><button type="button" class="link" id="kitw-back" hidden>← Back</button><h2 id="kitw-title">Kit tracker</h2>
        <span class="muted small" id="kitw-state" role="status"></span><span class="spacer"></span>
        <button type="button" class="btn" id="kitw-close">Close</button></header>
      <div class="kitw-body" id="kitw-body"></div>
      <div class="toast" id="kitw-toast" role="status" hidden></div>`;
    $('kitw-close').onclick = async () => { if (await leave()) dlg.close(); };
    dlg.addEventListener('cancel', (e) => { // Esc
      if (e.target !== dlg || !typed()) return;
      e.preventDefault();
      leave().then((ok) => ok && dlg.close());
    });
    dlg.addEventListener('close', (e) => { if (e.target === dlg) { page++; clearLabels(); $('kitw-body').replaceChildren(); } });
    dlg.addEventListener('input', (e) => { typedIn = e.target.closest('#kit-form, #kit-damage') || typedIn; });
    // The pages link to each other by address (#/kit/…): open those here, not in the web map
    dlg.addEventListener('click', async (e) => {
      const a = e.target.closest('a[href^="#/"]');
      if (!a) return;
      e.preventDefault();
      if (await leave()) go(a.getAttribute('href'));
    });
    window.addEventListener('beforeunload', (e) => { if (unsaved || typed()) { e.preventDefault(); e.returnValue = ''; } });
  }
  $('kitw-title').textContent = 'Kit tracker';
  $('kitw-back').hidden = true;
  $('kitw-body').innerHTML = '<p class="muted">Loading the kit list…</p>';
  dlg.showModal();
  const mine = ++page;
  await sync();
  if (dlg.open && mine === page) await go(app.to);
}
