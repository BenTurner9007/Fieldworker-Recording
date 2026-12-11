// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Recording helpers for site staff: tap-to-build descriptions (colour, inclusions,
// cut profile pictures) and the photo board (what to write on the whiteboard).
// Each picker fills the normal text box, so the recorder can always type over it.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Colour ----------
const SHADES = ['light', 'mid', 'dark'];
const TONES = ['greyish', 'brownish', 'reddish', 'yellowish', 'orangey', 'greenish', 'bluish', 'blackish'];
const BASES = ['brown', 'grey', 'red', 'orange', 'yellow', 'black', 'white', 'green', 'blue'];
// Rough screen colours, only for the preview swatch
const RGB = { brown: [120, 84, 52], grey: [128, 126, 120], red: [150, 62, 45], orange: [196, 120, 50], yellow: [205, 175, 90],
  black: [38, 36, 34], white: [232, 228, 218], green: [96, 112, 76], blue: [92, 108, 128] };
const TONE_OF = { greyish: 'grey', brownish: 'brown', reddish: 'red', yellowish: 'yellow', orangey: 'orange', greenish: 'green', bluish: 'blue', blackish: 'black' };

function swatch(shade, tone, base) {
  if (!base) return null;
  let c = RGB[base];
  if (tone && TONE_OF[tone] !== base) c = c.map((v, i) => v * 0.7 + RGB[TONE_OF[tone]][i] * 0.3);
  if (shade === 'light') c = c.map((v) => v + (255 - v) * 0.4);
  if (shade === 'dark') c = c.map((v) => v * 0.6);
  return `rgb(${c.map((v) => Math.round(v)).join(',')})`;
}

// ---------- Inclusions ----------
const FREQ = ['rare', 'occasional', 'moderate', 'frequent', 'abundant'];
const SIZE = ['flecks', '<20 mm', '20–60 mm', '>60 mm'];
const ANG = ['rounded', 'sub-rounded', 'sub-angular', 'angular'];
const STUFF = ['charcoal', 'flint', 'chalk', 'gravel', 'pebbles', 'stone', 'sandstone', 'limestone', 'ironstone',
  'burnt clay', 'burnt stone', 'CBM', 'pottery', 'animal bone', 'shell', 'mortar', 'slag'];

// ---------- Cut profile pictures (48 × 32, drawn in the current text colour) ----------
const GROUND = 'M1 5H47'; // ground surface in section icons
const ICONS = {
  shapePlan: {
    circular: '<circle cx="24" cy="16" r="11"/>',
    'sub-circular': '<path d="M13 17c0-8 5-12 12-12s11 4 11 11-5 11-12 11-11-3-11-10z"/>',
    oval: '<ellipse cx="24" cy="16" rx="18" ry="10"/>',
    'sub-rectangular': '<rect x="6" y="7" width="36" height="18" rx="6"/>',
    rectangular: '<rect x="6" y="7" width="36" height="18"/>',
    square: '<rect x="13" y="5" width="22" height="22"/>',
    linear: '<path d="M2 11H46M2 21H46"/>',
    curvilinear: '<path d="M2 18Q24-2 46 18M2 28Q24 8 46 28"/>',
    irregular: '<path d="M8 14L15 6 26 9 34 5 42 13 38 21 41 27 28 26 19 28 10 24Z"/>',
  },
  sidesAngle: {
    vertical: '<path d="M2 6H18V29"/>',
    steep: '<path d="M2 6H14L21 29"/>',
    moderate: '<path d="M2 6H10L27 29"/>',
    gentle: '<path d="M2 6H6L44 29"/>',
  },
  sidesForm: {
    straight: '<path d="M2 6H10L24 29"/>',
    concave: '<path d="M2 6H10Q12 27 26 29"/>',
    convex: '<path d="M2 6H10Q24 8 24 29"/>',
    stepped: '<path d="M2 6H10V14H17V21H24V29"/>',
    irregular: '<path d="M2 6H10L14 12 11 18 19 22 22 29"/>',
    undercut: '<path d="M2 6H16L9 20Q12 29 26 29"/>',
  },
  base: {
    flat: `<path d="${GROUND}" class="g"/><path d="M5 5L13 27H35L43 5"/>`,
    concave: `<path d="${GROUND}" class="g"/><path d="M5 5C9 36 39 36 43 5"/>`,
    pointed: `<path d="${GROUND}" class="g"/><path d="M5 5L24 29 43 5"/>`,
    sloping: `<path d="${GROUND}" class="g"/><path d="M5 5L10 19 38 29 43 5"/>`,
    uneven: `<path d="${GROUND}" class="g"/><path d="M5 5L10 25 17 27 22 23 30 28 37 25 43 5"/>`,
    irregular: `<path d="${GROUND}" class="g"/><path d="M5 5L10 14 7 22 16 28 26 24 34 29 40 18 43 5"/>`,
  },
  breakTop: {
    sharp: '<path d="M2 8H22L26 30"/>',
    gradual: '<path d="M2 8H14Q24 8 26 30"/>',
    imperceptible: '<path d="M2 8C18 8 26 14 30 30"/>',
  },
  breakBase: {
    sharp: '<path d="M12 2L17 26H46"/>',
    gradual: '<path d="M12 2L15 16Q18 26 28 26H46"/>',
    imperceptible: '<path d="M12 2C14 20 22 26 46 26"/>',
  },
};

const chip = (group, v, on, inner = '', title = '') =>
  `<button type="button" class="pick${inner ? ' pic' : ''}" data-g="${group}" data-v="${esc(v)}" aria-pressed="${on}"${title ? ` title="${esc(title)}"` : ''}>${inner}<span>${esc(v)}</span></button>`;
const icon = (d) => `<svg viewBox="0 0 48 32" aria-hidden="true">${d}</svg>`;
const row = (label, html) => `<div class="pick-row"><span class="pick-label">${esc(label)}</span><div class="picks">${html}</div></div>`;

/** Set a form field and tell the form (show/hide rules, bag labels…) it changed. */
function setValue(el, v) {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

// The picker panels, keyed by field
const BUILDERS = {
  colour(el) {
    const words = () => el.value.toLowerCase().split(/[\s,-]+/);
    const pick = (list) => { const w = words(); return list.find((x) => w.includes(x)) || ''; };
    const draw = () => {
      const s = pick(SHADES), t = pick(TONES), b = [...words()].reverse().find((x) => BASES.includes(x)) || '';
      const sw = swatch(s, t, b);
      return row('Shade', SHADES.map((v) => chip('shade', v, v === s)).join(''))
        + row('Tone', TONES.map((v) => chip('tone', v, v === t)).join(''))
        + row('Colour', BASES.map((v) => chip('base', v, v === b, `<i class="dot" style="background:rgb(${RGB[v].join(',')})"></i>`)).join(''))
        + (sw ? `<p class="pick-preview"><i class="dot big" style="background:${sw}"></i> Roughly this. Judge it on moist soil in daylight, not in shade.</p>` : '');
    };
    const tap = (g, v) => {
      const w = words();
      let s = SHADES.find((x) => w.includes(x)) || '', t = TONES.find((x) => w.includes(x)) || '', b = [...w].reverse().find((x) => BASES.includes(x)) || '';
      if (g === 'shade') s = s === v ? '' : v;
      if (g === 'tone') t = t === v ? '' : v;
      if (g === 'base') b = b === v ? '' : v;
      setValue(el, [s, t, b].filter(Boolean).join(' '));
    };
    return { draw, tap, summary: 'Pick the colour' };
  },

  inclusions(el) {
    const sel = { freq: '', size: '', ang: '', stuff: '' };
    const phrase = () => sel.stuff && `${sel.freq ? sel.freq + ' ' : ''}${sel.ang && sel.size !== 'flecks' ? sel.ang + ' ' : ''}${sel.stuff}${sel.size === 'flecks' ? ' flecks' : sel.size ? ' ' + sel.size : ''}`;
    const draw = () => row('How many', FREQ.map((v) => chip('freq', v, v === sel.freq)).join(''))
      + row('Size', SIZE.map((v) => chip('size', v, v === sel.size)).join(''))
      + (sel.size === 'flecks' ? '' : row('Shape', ANG.map((v) => chip('ang', v, v === sel.ang)).join('')))
      + row('What', STUFF.map((v) => chip('stuff', v, v === sel.stuff)).join(''))
      + `<div class="row wrap pick-add"><button type="button" class="btn small primary" data-act="add"${phrase() ? '' : ' disabled'}>＋ Add${phrase() ? ` “${esc(phrase())}”` : ''}</button>
         <button type="button" class="btn small" data-act="none">None</button>
         <button type="button" class="btn small" data-act="clear">Clear box</button></div>
         <p class="pick-preview muted">Add one line per kind of inclusion, commonest first.</p>`;
    const tap = (g, v) => {
      if (g === 'act') {
        if (v === 'add' && phrase()) {
          const cur = el.value.trim();
          setValue(el, !cur || /^none\.?$/i.test(cur) ? phrase() : `${cur.replace(/[,;.\s]+$/, '')}, ${phrase()}`);
          Object.keys(sel).forEach((k) => { sel[k] = ''; });
        }
        if (v === 'none') setValue(el, 'none');
        if (v === 'clear') setValue(el, '');
        return;
      }
      sel[g] = sel[g] === v ? '' : v;
    };
    return { draw, tap, summary: 'Build it from the list' };
  },

  // One picture per option; a tap sets the field (tap again to clear)
  ...Object.fromEntries(['shapePlan', 'base', 'breakTop', 'breakBase'].map((key) => [key, (el) => {
    const draw = () => {
      const cur = el.value.trim().toLowerCase();
      return `<div class="picks">${Object.entries(ICONS[key]).map(([v, d]) => chip('one', v, v === cur, icon(d))).join('')}</div>`;
    };
    const tap = (g, v) => setValue(el, el.value.trim().toLowerCase() === v ? '' : v);
    return { draw, tap, summary: 'Pick from pictures' };
  }])),

  sides(el) {
    const parts = () => el.value.toLowerCase().split(/[\s,]+/);
    const draw = () => {
      const p = parts();
      return row('Angle', Object.entries(ICONS.sidesAngle).map(([v, d]) => chip('angle', v, p.includes(v), icon(d))).join(''))
        + row('Form', Object.entries(ICONS.sidesForm).map(([v, d]) => chip('form', v, p.includes(v), icon(d))).join(''));
    };
    const tap = (g, v) => {
      const p = parts();
      let a = Object.keys(ICONS.sidesAngle).find((x) => p.includes(x)) || '', f = Object.keys(ICONS.sidesForm).find((x) => p.includes(x)) || '';
      if (g === 'angle') a = a === v ? '' : v;
      if (g === 'form') f = f === v ? '' : v;
      setValue(el, [a, f].filter(Boolean).join(', '));
    };
    return { draw, tap, summary: 'Pick from pictures' };
  },
};

/** Add the pickers under the fields this form has (closed until tapped open). */
export function attachBuilders(form) {
  for (const [key, make] of Object.entries(BUILDERS)) {
    const el = form.querySelector(`[name="${key}"]`);
    const wrap = el?.closest('.field');
    if (!wrap) continue;
    const b = make(el);
    const det = document.createElement('details');
    det.className = 'builder';
    det.innerHTML = `<summary>${esc(b.summary)}</summary><div class="builder-body"></div>`;
    wrap.append(det);
    const body = det.querySelector('.builder-body');
    const draw = () => { body.innerHTML = b.draw(); };
    det.addEventListener('toggle', () => { if (det.open) draw(); });
    el.addEventListener('input', () => { if (det.open) draw(); });
    body.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.act) b.tap('act', btn.dataset.act);
      else b.tap(btn.dataset.g, btn.dataset.v);
      draw();
    });
  }
}

/** A context number as it's written: [cut] or (everything else). */
export const ctxLabel = (n, c) => (c?.contextType === 'Cut' ? `[${n}]` : `(${n})`);

/**
 * Pick several contexts from the register for a "Contexts shown" box (photos,
 * drawings). The box keeps the plain list ("1003, 1004"); the picker shows them
 * in [cut] / (fill) brackets. Typing in the box still works.
 */
export function contextPicker(form, contexts, key = 'contexts') {
  const el = form.querySelector(`[name="${key}"]`);
  const wrap = el?.closest('.field');
  if (!wrap) return;
  const bare = (v) => String(v ?? '').trim().replace(/^[A-Za-z]+\s*/, '').toLowerCase();
  const byNo = new Map(contexts.map((c) => [bare(c.number), c]));
  const list = () => el.value.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  const sortNo = (a, b) => (parseFloat(a) - parseFloat(b)) || String(a).localeCompare(String(b));
  const box = document.createElement('div');
  box.className = 'ctx-pick';
  box.innerHTML = `<div class="ctx-chosen" aria-live="polite"></div>
    <details class="builder"><summary>Pick from the context register</summary><div class="builder-body">
      <input type="search" class="ctx-filter" placeholder="Filter: number, type or interpretation" aria-label="Filter contexts">
      <div class="picks ctx-all"></div></div></details>`;
  wrap.append(box);
  const $chosen = box.querySelector('.ctx-chosen'), $all = box.querySelector('.ctx-all'), $f = box.querySelector('.ctx-filter');
  const all = [...contexts].sort((a, b) => sortNo(a.number, b.number));
  const draw = () => {
    const sel = list();
    const on = new Set(sel.map(bare));
    $chosen.innerHTML = sel.length
      ? sel.map((n) => `<button type="button" class="pick on" data-x="${esc(n)}" aria-label="Remove ${esc(n)}">${esc(ctxLabel(n, byNo.get(bare(n))))} <b aria-hidden="true">×</b></button>`).join('')
      : '<span class="muted">No contexts chosen yet</span>';
    const q = $f.value.trim().toLowerCase();
    const shown = all.filter((c) => !q || `${c.number} ${c.contextType || ''} ${c.interpretation || ''}`.toLowerCase().includes(q));
    $all.innerHTML = shown.length ? shown.map((c) => `<button type="button" class="pick" data-n="${esc(c.number)}" aria-pressed="${on.has(bare(c.number))}"
        title="${esc([c.contextType, c.interpretation].filter(Boolean).join(' — '))}">${esc(ctxLabel(c.number, c))}${c.interpretation ? `<small>${esc(String(c.interpretation).slice(0, 24))}</small>` : ''}</button>`).join('')
      : `<span class="muted">${all.length ? 'No match' : 'No contexts recorded yet: type the numbers in the box'}</span>`;
  };
  const set = (arr) => { setValue(el, [...new Set(arr)].sort(sortNo).join(', ')); };
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.x !== undefined) set(list().filter((n) => n !== b.dataset.x));
    else if (b.dataset.n !== undefined) {
      const cur = list(), has = cur.some((n) => bare(n) === bare(b.dataset.n));
      set(has ? cur.filter((n) => bare(n) !== bare(b.dataset.n)) : [...cur, b.dataset.n]);
    }
    draw();
  });
  $f.addEventListener('input', draw);
  el.addEventListener('input', draw);
  box.querySelector('details').open = !list().length; // open on a new entry
  draw();
}

/**
 * The photo whiteboard as it should be written: site, trench/area, contexts in
 * [cut] / (deposit) brackets and date. Missing values show in red.
 */
export function photoBoardHTML({ siteCode, where, contexts, date, scales }) {
  const miss = (what) => `<span class="missing">${esc(what)}?</span>`;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date.split('-').reverse().join('/') : date;
  const line = (label, v, what) => `<div class="wb-line"><span class="wb-k">${label}</span><span class="wb-v">${v ? esc(v) : miss(what)}</span></div>`;
  return `<div class="whiteboard" role="img" aria-label="Photo board">
      ${line('Site', [siteCode, where].filter(Boolean).join('  '), 'site code')}
      ${line('Context', contexts, 'contexts shown')}
      ${line('Date', day, 'date')}
    </div>
    <ul class="wb-check">
      <li><strong>Two shots: the 1st with the board, the 2nd the same view without it.</strong> Save &amp; new keeps this entry’s details for the next one.</li>
      <li><strong>North arrow out, pointing north</strong></li>
      <li>Scale${scales ? `: <strong>${esc(scales)}</strong>` : ''}: upright against a section, flat in a plan shot</li>
      <li>Board readable but not covering the feature; no tools, feet or shadows in shot</li>
      <li>Check the JPEG number on the camera matches this entry</li>
    </ul>`;
}
