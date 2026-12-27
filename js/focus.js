// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Focus mode: a record form one step at a time, with Back and Next, instead of the whole form at once.
// Every record form opens this way unless it is switched off in More → Display.
// Each section or panel is a step; labels, linked records, "To finish" and the history come together
// at the end as "Check and save". Nothing is taken off the form: steps not in view are only hidden, so
// saving, drafts and prompts work exactly as they do on the whole form.
//
// "Just the essentials" also hides optional fields. A field is never hidden if it is required, has
// something in it, or is on the "To finish" list. Health & safety and site forms always show everything.

import { comfort, setComfort } from './comfort.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The fields worth filling in on site, by record type. Types not here have no essentials switch. */
const ESSENTIALS = {
  trench: 'trenchType length width depthMax orientation topsoilDepth subsoilDepth natural archaeologyPresent description servicePlans catScan catBy catDate catKit servicesFound recorder date',
  context: 'contextType testPit trench area intervention fillOf filledBy colour composition compaction inclusions shapePlan sides base materials bonding bodyPosition headAt bonesPresent length width depth description interpretation confidence recorder date',
  intervention: 'interventionType feature trench percentExcavated description recorder date',
  find: 'context material objectType count levelZ recorder date',
  bulk: 'context intervention material count weight bags recorder date',
  sample: 'context sampleType purpose volume containers recorder date',
  photo: 'camera subject contexts facing recorder date',
  drawing: 'drawingType scale sheet contexts recorder date',
  photomodel: 'subject contexts gcps recorder date',
  fieldwalk: 'findType quantity location area recorder date',
  detect: 'findType material quantity location area depth treasure recorder date',
  borehole: 'date recorder groundLevel location finalDepth termination waterStrike log',
  testpit: 'date recorder location length width finalDepth stopped log backfilled',
};
const essentialsFor = (type, def) => (ESSENTIALS[type] ? new Set(ESSENTIALS[type].split(' '))
  : def.custom && def.fields.some((f) => f.required) ? new Set() : null);

const empty = (v) => v == null || v === '' || v === false || (Array.isArray(v) && !v.length);

// Panels that are a step of their own; any other panel goes in "Check and save"
const OWN_STEP = /^(Stratigraphy|Drawings on this sheet|Finds & samples|Photos|Images|Pictures|Scan|Photos and)/;

/**
 * values: () → what the form holds; flagged: () → keys still on the "To finish" list.
 * start: the title of the step to open at (from a draft).
 */
export function attachFocus(form, { type, def, values, flagged, start }) {
  const essentials = essentialsFor(type, def);
  const required = new Set(def.fields.filter((f) => f.required).map((f) => f.key));
  const $actions = form.querySelector('.actions');
  let on = false, cur = null, ess = false, wasOpen = null;

  // ----- Working out the steps: afresh each time, as fields and panels come and go with the answers -----
  const usable = (el) => !el.hidden && (!el.matches('details.sect, .grid') || !el.querySelector('.field')
    || [...el.querySelectorAll('.field')].some((f) => !f.hidden && !f.classList.contains('ess-hide')));
  const steps = () => {
    const list = [], check = [], first = [];
    for (const el of form.children) {
      if (el.matches('.jump, .focusbar, .focus-tools, .actions, datalist')) continue;
      const legend = el.matches('fieldset.panel') ? el.querySelector('legend').firstChild.textContent.replace(/\(.*/, '').trim() : '';
      if (el.matches('details.sect')) list.push({ title: el.querySelector('summary').firstChild.textContent.trim(), els: [el] });
      else if (el.matches('.grid')) list.push({ title: 'Details', els: [el] });
      else if (legend && (OWN_STEP.test(legend) || el.querySelector('#thumbs'))) list.push({ title: legend, els: [el] });
      else if (legend || el.matches('#todo-panel, #change-history, .row')) check.push(el);
      else first.push(el); // the draft, the intro, the survey note
    }
    const out = list.filter((s) => s.els.some(usable));
    if (out[0]) out[0].els.push(...first, ...document.querySelectorAll('.trench-plan'));
    if (check.some((el) => !el.hidden)) out.push({ title: 'Check and save', els: check });
    return out;
  };
  const at = (list) => Math.max(0, list.findIndex((s) => s.title === cur));

  // full: also hide what can be hidden. While someone is on a step, fields only ever appear.
  const applyEssentials = (full) => {
    if (!essentials) return;
    const v = ess ? values() : {}, todo = new Set(ess ? flagged() : []);
    for (const el of form.querySelectorAll('.field[data-key]')) {
      const k = el.dataset.key;
      const hide = on && ess && !essentials.has(k) && !required.has(k) && !todo.has(k) && empty(v[k]);
      if (!hide || full) el.classList.toggle('ess-hide', hide);
    }
  };

  // ----- The bar at the top, and Back / Next beside Save -----
  const $bar = document.createElement('div');
  $bar.className = 'focusbar';
  $bar.innerHTML = `<div class="fb-text"><strong tabindex="-1"></strong><small></small></div>
    <button type="button" class="btn small" data-whole>Whole form</button><div class="fb-line" aria-hidden="true"><i></i></div>`;
  const $tools = document.createElement('div');
  $tools.className = 'focus-tools';
  if (essentials) $tools.innerHTML = '<label class="check"><input type="checkbox" data-ess> <span>Just the essentials</span></label> <small class="muted" role="status"></small>';
  form.prepend($bar, $tools);
  const $jump = form.querySelector('.jump');
  const $enter = document.createElement('button');
  $enter.type = 'button';
  $enter.className = $jump ? 'focus-enter' : 'btn small focus-enter';
  $enter.textContent = '◎ Focus';
  $enter.setAttribute('aria-label', 'Focus mode: one step at a time');
  if ($jump) $jump.prepend($enter); else $tools.before($enter);
  const $back = document.createElement('button'), $next = document.createElement('button');
  $back.type = $next.type = 'button';
  $back.className = 'btn focus-back';
  $next.className = 'btn primary focus-next';
  $back.textContent = '‹ Back';
  $next.textContent = 'Next ›';
  form.querySelector('#draft-note').after($back, $next);

  const draw = () => {
    const list = steps(), i = at(list), last = i === list.length - 1;
    cur = list[i]?.title ?? null;
    form.classList.toggle('focus-on', on);
    form.classList.toggle('focus-last', on && last);
    for (const el of [...form.children, ...document.querySelectorAll('.trench-plan')]) {
      if (el.matches('.jump, .focusbar, .focus-tools, .focus-enter, .actions, datalist')) continue;
      el.classList.toggle('focus-hide', on && !list[i]?.els.includes(el));
    }
    $enter.hidden = on || list.length < 2;
    $back.hidden = !on || i === 0;
    $next.hidden = !on || last;
    if (!on) return;
    for (const el of list[i].els) if (el.matches('details.sect, #todo-panel > details')) el.open = true;
    $bar.querySelector('small').textContent = `Step ${i + 1} of ${list.length}${last ? '' : `, then ${list[i + 1].title}`}`;
    $bar.querySelector('strong').textContent = cur;
    $bar.querySelector('.fb-line i').style.width = `${((i + 1) / list.length) * 100}%`;
    if (essentials) {
      const n = list[i].els.flatMap((el) => [...el.querySelectorAll('.ess-hide')]).filter((f) => !f.hidden).length;
      $tools.querySelector('input').checked = ess;
      $tools.querySelector('small').textContent = n ? `${n} optional ${n === 1 ? 'field' : 'fields'} hidden on this step` : '';
    }
  };
  const go = (title, move = true) => {
    cur = title;
    applyEssentials(true);
    draw();
    if (!move) return;
    window.scrollTo(0, 0);
    $bar.querySelector('strong').focus({ preventScroll: true }); // so a screen reader says where it is
  };
  const turn = (want, move) => {
    if (want && steps().length < 2) want = false; // a one-part form has nothing to step through
    if (want === on) return;
    on = want;
    const sects = [...form.querySelectorAll('details.sect')];
    if (on) wasOpen = new Set(sects.filter((d) => d.open));
    else sects.forEach((d) => { d.open = wasOpen.has(d) || d.querySelector('summary').firstChild.textContent.trim() === cur; });
    const here = cur;
    go(cur, move);
    if (!on && move) { // stay where they were on the whole form
      const el = steps().find((s) => s.title === here)?.els[0];
      el?.scrollIntoView({ block: 'start' });
    }
  };
  const step = (by) => { const list = steps(); const s = list[at(list) + by]; if (s) go(s.title); };

  $back.onclick = () => step(-1);
  $next.onclick = () => step(1);
  // For this form only: the next one opens in focus mode again, unless it is off in More → Display
  $enter.onclick = () => { turn(true, true); };
  $bar.querySelector('[data-whole]').onclick = () => { turn(false, true); };
  if (essentials) $tools.querySelector('input').onchange = (e) => {
    e.stopPropagation(); // not an answer on the form
    ess = e.target.checked;
    setComfort({ essentials: ess ? 'on' : '' });
    go(cur, false);
  };
  // A step is always open: its heading isn't a switch here
  form.addEventListener('click', (e) => { if (on && e.target.closest('details.sect > summary')) e.preventDefault(); }, true);
  // An answer can add or remove fields and steps: look again once the form has dealt with it
  const again = () => setTimeout(() => { if (on && form.isConnected) { applyEssentials(false); draw(); } });
  form.addEventListener('change', again);
  form.addEventListener('rels-changed', again);

  cur = start || null;
  ess = comfort().essentials === 'on';
  turn(comfort().focus !== 'off', false);
  if (!on) draw();

  return {
    /** The step in view, for the draft. */
    current: () => (on ? cur : null),
    /** Go to the step that holds el (a prompt was tapped, or something needs filling in). */
    reveal(el) {
      if (!on || !el) return;
      el.closest('.ess-hide')?.classList.remove('ess-hide');
      const s = steps().find((x) => x.els.some((y) => y.contains(el)));
      if (s && s.title !== cur) { cur = s.title; applyEssentials(false); draw(); }
    },
  };
}
