// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// A box that takes several words from one word list (a field with `terms: true` in schema.js,
// e.g. an intervention's feature types). Used by the app's forms and the web map's edit form.
//
// The value is one piece of text, "Ditch; Pit", so older records (one word), exports, imports and
// the database need nothing special. The first is the main one; tap another's name to make it main.

import { VOCAB } from './schema.js';
import { conceptFor } from './fish-terms.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** "Ditch; Pit" -> ['Ditch', 'Pit'] (each word once) */
export function termsOf(v) {
  const seen = new Set();
  return String(v ?? '').split(';').map((s) => s.trim()).filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
}

const listed = (list, t) => (VOCAB[list] || []).some(([v]) => v.toLowerCase() === t.toLowerCase());

function chipsHTML(list, terms) {
  const chips = terms.map((t, i) => `<li class="term${listed(list, t) || conceptFor(list, t) ? '' : ' off'}">${
    i ? `<button type="button" class="term-name" data-main="${i}" title="Make this the main type">${esc(t)}</button>`
      : `<span class="term-name">${esc(t)}${terms.length > 1 ? ' <small>main</small>' : ''}</span>`
  }<button type="button" class="term-x" data-drop="${i}" aria-label="Remove ${esc(t)}">✕</button></li>`).join('');
  const notes = terms.map((t, i) => {
    if (listed(list, t)) return '';
    const syn = conceptFor(list, t);
    return syn ? `<li>${esc(t)}: the thesaurus term is <strong>${esc(syn.label)}</strong> <button type="button" class="link vocab-use" data-use="${i}">Use it</button></li>`
      : `<li>${esc(t)}: not on the list. That’s fine, but a listed term is easier to search and archive</li>`;
  }).join('');
  return `${chips ? `<ul class="term-chips">${chips}</ul>` : ''}${notes ? `<ul class="term-notes">${notes}</ul>` : ''}`;
}

/** The box: the chosen words, and a list box to add another. listId: the <datalist> to pick from. */
export function termsFieldHTML(f, value, id, listId = f.list) {
  const terms = termsOf(value);
  return `<div class="terms" data-list="${esc(f.list)}">
    <input type="hidden" name="${esc(f.key)}" value="${esc(terms.join('; '))}">
    <div class="terms-now" aria-live="polite">${chipsHTML(f.list, terms)}</div>
    <input type="text" id="${esc(id)}" class="terms-add" list="${esc(listId)}" autocomplete="off" placeholder="Pick or type, one at a time"></div>`;
}

function set(box, terms) {
  const hidden = box.querySelector('input[type=hidden]');
  terms = termsOf(terms.join(';'));
  box.querySelector('.terms-now').innerHTML = chipsHTML(box.dataset.list, terms);
  if (hidden.value === terms.join('; ')) return;
  hidden.value = terms.join('; ');
  for (const e of ['input', 'change']) hidden.dispatchEvent(new Event(e, { bubbles: true }));
}
const now = (box) => termsOf(box.querySelector('input[type=hidden]').value);

function add(input) {
  const box = input.closest('.terms');
  const words = termsOf(input.value);
  input.value = '';
  // a listed word is kept as the list spells it
  if (words.length) set(box, [...now(box), ...words.map((w) => (VOCAB[box.dataset.list] || []).find(([v]) => v.toLowerCase() === w.toLowerCase())?.[0] || w)]);
}

// One set of listeners for every such box, whenever it is drawn
if (typeof document !== 'undefined') {
  document.addEventListener('change', (e) => { if (e.target.matches?.('.terms-add')) add(e.target); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches?.('.terms-add') || e.defaultPrevented) return;
    e.preventDefault(); // add the word, don't save the form
    add(e.target);
    e.target.dispatchEvent(new Event('input', { bubbles: true }));
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('.terms [data-drop], .terms [data-main], .terms [data-use]');
    if (!b) return;
    const box = b.closest('.terms'), terms = now(box), d = b.dataset;
    if (d.drop) terms.splice(Number(d.drop), 1);
    else if (d.main) terms.unshift(...terms.splice(Number(d.main), 1));
    else terms[Number(d.use)] = conceptFor(box.dataset.list, terms[Number(d.use)])?.label || terms[Number(d.use)];
    set(box, terms);
  });
}
