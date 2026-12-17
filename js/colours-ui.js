// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// The web map's Colours… window: your saved themes and the ready-made schemes (js/theme.js).
// They're the same colours as in the phone app, so a theme chosen here is used there too.
// Single colours from the Munsell chart are picked in the app (More → Display → App colours).

import { PRESETS, load, save, saveTheme, useTheme, renameTheme, deleteTheme, themeDots, themeCodes, sameColours, MAX_THEMES } from './theme.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dots = (d) => `<span class="col-dots" aria-hidden="true"><i style="background:${d.brand}"></i><i style="background:${d.head}"></i><i style="background:${d.accent}"></i></span>`;

export function openColours() {
  const dlg = $('col-dlg');
  draw();
  if (!dlg.open) dlg.showModal();
}

function draw() {
  const dlg = $('col-dlg');
  const choice = load();
  const mine = choice.saved || [];
  const custom = !!(choice.preset || choice.head || choice.brand || choice.accent);
  const card = (t) => `<div class="col-card">
      <button type="button" class="col-pick" data-theme="${esc(t.id)}" aria-pressed="${sameColours(t, choice)}">${dots(themeDots(t))}
        <span>${esc(t.name)}</span><span class="codes">${esc(themeCodes(t))}</span></button>
      <span class="col-tools">
        <button type="button" class="btn" data-rename="${esc(t.id)}" aria-label="Rename ${esc(t.name)}">Rename</button>
        <button type="button" class="btn" data-del="${esc(t.id)}" aria-label="Delete ${esc(t.name)}">Delete</button>
      </span></div>`;
  dlg.innerHTML = `
    <div class="dlg-body col-body">
      <h2>Your colours</h2>
      <p class="muted small">The same colours as your phone app: what you pick here is used there too, once you’re signed in.
        To pick single colours from the Munsell chart, use the app: <b>More → Display → App colours</b>.</p>
      <h3>My themes</h3>
      ${mine.length ? `<div class="col-grid">${mine.map(card).join('')}</div>` : '<p class="muted small">None yet. Pick a scheme below, or colours in the app, then save them here with a name.</p>'}
      <form class="col-save" id="col-save" autocomplete="off">
        <input id="col-name" maxlength="40" placeholder="Name, e.g. Office, Winter dig" aria-label="Theme name" required>
        <button type="submit" class="btn primary"${custom ? '' : ' disabled title="Choose some colours first"'}>Save current colours</button>
      </form>
      <p class="muted small">Up to ${MAX_THEMES} themes. Saving with a name you’ve used already replaces that theme.</p>
      <h3>Colour schemes</h3>
      <div class="col-grid">${PRESETS.map((x) => `<div class="col-card"><button type="button" class="col-pick" data-preset="${esc(x.id)}" aria-pressed="${choice.preset === x.id && !choice.head && !choice.brand && !choice.accent}">
        ${dots({ brand: x.primary, head: x.greys.dark, accent: x.accent })}<span>${esc(x.name)}</span></button></div>`).join('')}</div>
      <div class="row" style="display:flex;gap:.5rem;justify-content:space-between;margin-top:1rem">
        <button type="button" class="btn" data-standard${custom ? '' : ' disabled'}>Standard colours</button>
        <button type="button" class="btn" id="col-close">Close</button>
      </div>
    </div>`;
  $('col-close').onclick = () => dlg.close();
  dlg.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled || b.type === 'submit') return;
    const cur = load();
    if (b.dataset.theme) useTheme(b.dataset.theme);
    else if (b.dataset.preset) save({ preset: b.dataset.preset });
    else if (b.hasAttribute('data-standard')) save({});
    else if (b.dataset.rename) {
      const t = (cur.saved || []).find((x) => x.id === b.dataset.rename);
      const name = t && prompt('New name for this theme', t.name);
      if (name != null && name.trim() && name.trim() !== t.name && !renameTheme(t.id, name)) alert('You already have a theme with that name.');
    } else if (b.dataset.del) {
      const t = (cur.saved || []).find((x) => x.id === b.dataset.del);
      if (!t || !confirm(`Delete the theme “${t.name}”? The colours you’re using now stay as they are.`)) return;
      deleteTheme(t.id);
    } else return;
    draw();
  };
  $('col-save').onsubmit = (e) => {
    e.preventDefault();
    const name = $('col-name').value.trim();
    const existing = (load().saved || []).find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (existing && !confirm(`Replace your theme “${existing.name}” with the colours you’re using now?`)) return;
    const r = saveTheme(name);
    if (r.error) { alert(r.error); return; }
    draw();
  };
}

// Colours changed on another device (arriving after sign-in): redraw if the window is open
window.addEventListener('fw:colours-changed', () => { if ($('col-dlg')?.open) draw(); });
