// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Proper drop-downs for word lists and number lists.
//
// A text box with a <datalist> (list="…") shows its suggestions however the browser likes: on
// Android, as a sideways strip of chips above the keyboard. This turns every such box into a
// combo box instead: a list opens under the box (▾, or as you type), filters as you type
// (words starting with what you typed first, then words containing it), shows each option's
// note (e.g. a period's dates), and still takes a word that isn't on the list.
//
// It works on every box, whenever it's added to the page: the box's list="…" moves to
// data-combo="…" (so the browser's own suggestions stay away) and a ▾ button goes beside it.
// The options are read from the <datalist> each time the list opens, so lists filled in later
// (area numbers, context numbers) are always current.

const MAX = 250;
let pop = null;      // the one open list: { input, box, items, active }

const norm = (s) => String(s ?? '').toLowerCase().trim();

function options(input) {
  const dl = document.getElementById(input.dataset.combo);
  if (!dl) return [];
  return [...dl.querySelectorAll('option')].map((o) => ({ value: o.value, note: (o.textContent || o.label || '').trim() }))
    .filter((o) => o.value);
}

function matches(input, all) {
  const q = norm(input.value);
  if (!q || input.dataset.comboAll === '1') return all.slice(0, MAX);
  const starts = [], has = [];
  for (const o of all) {
    const v = norm(o.value), n = norm(o.note);
    if (v.startsWith(q) || v.split(/[\s/(–-]+/).some((w) => w.startsWith(q))) starts.push(o);
    else if (v.includes(q) || n.includes(q)) has.push(o);
  }
  return [...starts, ...has].slice(0, MAX);
}

function place() {
  if (!pop) return;
  const r = pop.input.getBoundingClientRect();
  const vv = window.visualViewport;
  const top = vv ? vv.offsetTop : 0, h = vv ? vv.height : window.innerHeight;
  const below = top + h - r.bottom - 8, above = r.top - top - 8;
  const up = below < 160 && above > below;
  const room = Math.max(120, Math.min(320, up ? above : below));
  Object.assign(pop.box.style, {
    left: `${r.left + window.scrollX}px`,
    width: `${Math.max(r.width, 220)}px`,
    maxHeight: `${room}px`,
    top: up ? '' : `${r.bottom + window.scrollY + 2}px`,
    bottom: up ? `${document.documentElement.clientHeight - r.top - window.scrollY + 2}px` : '',
  });
}

function close() {
  if (!pop) return;
  pop.input.setAttribute('aria-expanded', 'false');
  pop.input.removeAttribute('aria-activedescendant');
  delete pop.input.dataset.comboAll;
  pop.box.remove();
  pop = null;
}

function choose(o) {
  if (!pop) return;
  const input = pop.input;
  input.value = o.value;
  close();
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function setActive(i) {
  if (!pop) return;
  pop.active = i;
  pop.box.querySelectorAll('[role=option]').forEach((el, j) => {
    el.setAttribute('aria-selected', String(j === i));
    if (j === i) { el.scrollIntoView({ block: 'nearest' }); pop.input.setAttribute('aria-activedescendant', el.id); }
  });
}

function open(input, all = false) {
  if (pop && pop.input !== input) close();
  if (all) input.dataset.comboAll = '1';
  const list = matches(input, options(input));
  if (!list.length) { close(); return; }
  if (!pop) {
    const box = document.createElement('div');
    box.className = 'combo-pop';
    box.id = `combo-${input.id || 'x'}-pop`;
    box.setAttribute('role', 'listbox');
    // Keep the focus (and the keyboard) on the box while an option is tapped
    box.addEventListener('pointerdown', (e) => e.preventDefault());
    document.body.appendChild(box);
    pop = { input, box, items: [], active: -1 };
    input.setAttribute('aria-controls', box.id);
  }
  pop.items = list;
  const cur = norm(input.value);
  pop.box.innerHTML = list.map((o, i) => `<div role="option" id="${pop.box.id}-${i}" class="combo-opt${norm(o.value) === cur ? ' cur' : ''}" aria-selected="false"><span>${esc(o.value)}</span>${o.note && o.note !== o.value ? `<small>${esc(o.note)}</small>` : ''}</div>`).join('');
  pop.box.querySelectorAll('[role=option]').forEach((el, i) => (el.onclick = () => choose(list[i])));
  input.setAttribute('aria-expanded', 'true');
  pop.active = -1;
  place();
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Turn the list="…" boxes inside root into combo boxes (safe to call again). */
export function upgradeCombos(root = document) {
  const found = root.querySelectorAll ? root.querySelectorAll('input[list]') : [];
  for (const input of (root.matches?.('input[list]') ? [root, ...found] : found)) {
    input.dataset.combo = input.getAttribute('list');
    input.removeAttribute('list');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('autocomplete', 'off');
    if (input.closest('.combo')) continue;
    const wrap = document.createElement('span');
    wrap.className = 'combo';
    input.replaceWith(wrap);
    wrap.appendChild(input);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'combo-btn';
    btn.tabIndex = -1;
    btn.setAttribute('aria-label', 'Show the list');
    btn.textContent = '▾';
    btn.addEventListener('pointerdown', (e) => e.preventDefault());
    btn.onclick = () => {
      if (pop?.input === input) { close(); return; }
      input.focus();
      open(input, true);
    };
    wrap.appendChild(btn);
  }
}

/** Start: upgrade every list box now and whenever one is added to the page. */
export function startCombos() {
  upgradeCombos(document);
  new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) upgradeCombos(n);
  }).observe(document.body, { childList: true, subtree: true });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (!t.dataset?.combo || !e.isTrusted) return;
    delete t.dataset.comboAll;
    open(t);
  });
  document.addEventListener('focusout', (e) => { if (pop && e.target === pop.input) setTimeout(() => { if (pop && document.activeElement !== pop.input) close(); }, 0); });
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (!t.dataset?.combo) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!pop) { open(t, true); }
      if (!pop) return;
      e.preventDefault();
      const n = pop.items.length;
      setActive(e.key === 'ArrowDown' ? (pop.active + 1) % n : (pop.active - 1 + n) % n);
    } else if (e.key === 'Enter' && pop && pop.active >= 0) {
      e.preventDefault();
      choose(pop.items[pop.active]);
    } else if (e.key === 'Escape' && pop) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }, true);
  window.addEventListener('resize', place);
  window.visualViewport?.addEventListener('resize', place);
  window.visualViewport?.addEventListener('scroll', place);
  document.addEventListener('scroll', place, true);
  // A list for a box that has gone (the page changed): close it
  window.addEventListener('hashchange', close);
}
