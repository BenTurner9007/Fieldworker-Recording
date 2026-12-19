// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Geoarchaeological borehole surveys: the borehole log (a list of units, top to bottom), its strip
// log, and the deposit model: a cross-section along a transect line drawn in QGIS / QField
// (gis.borehole_transects), with each borehole's log hung from its surveyed ground level
// (gis.boreholes) and the same units joined from one borehole to the next.
// Used by the phone app (js/app.js) and the web map (js/webgis.js). No DOM needed except logEditor().

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const m2 = (v) => (v == null ? '' : Number(v).toFixed(2));
import { fenceView, VES } from './fence3d.js';
import { surfacePanel, fenceGLB, waterSVG } from './surfaces.js';
import { viewer3d } from './viewer3d.js';

// ---- Word lists --------------------------------------------------------------------------

export const METHODS = ['Hand auger (Dutch / Edelman)', 'Gouge auger', 'Russian peat corer', 'Window sampler', 'Windowless sampler',
  'Cable percussion', 'Sonic / rotary core', 'Other'];
export const TERMINATIONS = ['Target depth reached', 'Refusal (stones / hard ground)', 'Bedrock reached', 'Hole collapsed',
  'Groundwater', 'Services / obstruction', 'Other'];
export const CONTACTS = ['Sharp', 'Clear', 'Gradual', 'Diffuse', 'Not seen'];
// What a sample from a borehole is for
export const SAMPLE_TYPES = ['Pollen', 'Diatoms', 'Foraminifera / ostracods', 'Plant macrofossils', 'Insects', 'Molluscs',
  'Radiocarbon dating', 'OSL dating', 'Tephra', 'Micromorphology', 'Particle size', 'Loss on ignition / organic content',
  'Magnetic susceptibility', 'Geochemistry (XRF)', 'Bulk', 'Whole core (archived)', 'Other'];

// Lithologies, with a colour and a fill pattern in the usual geological style: dots for sand,
// pebbles for gravel, lines for clay, short dashes for peat and organic deposits, bricks for rock
export const LITHS = [
  ['Topsoil', '#86693f', 'roots'], ['Made ground', '#8d8d8d', 'cross'], ['Subsoil', '#9c7a54', null],
  ['Colluvium', '#b9915e', 'dash'], ['Peat', '#3a2618', 'peat'], ['Organic silt / clay', '#68604a', 'dash'],
  ['Clay', '#8299a8', 'hline'], ['Silty clay', '#9cab9f', 'hline'], ['Clayey silt', '#b5b59a', 'hline'],
  ['Silt', '#cbc496', null], ['Sandy silt', '#dacd91', 'dots'], ['Silty sand', '#e6d48b', 'dots'],
  ['Sand', '#f1dc7e', 'dots'], ['Gravelly sand', '#e9c06b', 'pebbles'], ['Sandy gravel', '#e1a95d', 'pebbles'],
  ['Gravel', '#d48f4d', 'pebbles'], ['Tufa / marl', '#ece6cf', 'dots'], ['Chalk', '#f6f4ec', 'brick'],
  ['Bedrock', '#a98676', 'brick'], ['No recovery', '#ffffff', 'void'], ['Other', '#d4d4d4', null],
].map(([name, fill, pat]) => ({ name, fill, pat }));
export const LITH_NAMES = LITHS.map((l) => l.name);
const lithOf = (name) => LITHS.find((l) => l.name === name) || LITHS[LITHS.length - 1];
const patId = (prefix, name) => `${prefix}-${LITHS.indexOf(lithOf(name))}`;

/** SVG <pattern>s for the lithologies, ids `${prefix}-N`. */
function patternDefs(prefix, names) {
  const used = [...new Set(names.map((n) => lithOf(n)))];
  return used.map((l) => {
    const id = patId(prefix, l.name);
    const ink = ['Peat', 'Topsoil', 'Organic silt / clay'].includes(l.name) ? 'rgba(255,255,255,.55)' : 'rgba(0,0,0,.42)';
    const marks = {
      dots: `<circle cx="2" cy="2" r=".8" fill="${ink}"/><circle cx="6" cy="6" r=".8" fill="${ink}"/>`,
      pebbles: `<circle cx="2.5" cy="2.5" r="1.6" fill="none" stroke="${ink}" stroke-width=".6"/><circle cx="6.5" cy="6.2" r="1.1" fill="none" stroke="${ink}" stroke-width=".6"/>`,
      hline: `<path d="M0 2.5H8M0 6.5H8" stroke="${ink}" stroke-width=".5"/>`,
      dash: `<path d="M.5 2.5H3.5M4.5 6.5H7.5" stroke="${ink}" stroke-width=".6"/>`,
      peat: `<path d="M.5 2.5H3.5M2 2.5V1M4.5 6.5H7.5M6 6.5V5" stroke="${ink}" stroke-width=".6"/>`,
      roots: `<path d="M2 1V3.5M6 5V7.5" stroke="${ink}" stroke-width=".6"/>`,
      cross: `<path d="M1 1L4 4M4 1L1 4M5 5L7.5 7.5M7.5 5L5 7.5" stroke="${ink}" stroke-width=".6"/>`,
      brick: `<path d="M0 .3H8M0 4.3H8M4 .3V4.3M0 4.3V8M8 4.3V8" stroke="${ink}" stroke-width=".5" fill="none"/>`,
      void: `<path d="M0 0L8 8M8 0L0 8" stroke="rgba(0,0,0,.35)" stroke-width=".5"/>`,
    }[l.pat] || '';
    return `<pattern id="${id}" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="${l.fill}"/>${marks}</pattern>`;
  }).join('');
}

// ---- The log ---------------------------------------------------------------------------------

/** The units of a log with usable depths, top to bottom: [{top, base, …}] */
export function units(log) {
  return (Array.isArray(log) ? log : [])
    .map((u, idx) => ({ ...u, idx, top: num(u.top), base: num(u.base) }))
    .filter((u) => u.top != null && u.base != null && u.base > u.top)
    .sort((a, b) => a.top - b.top);
}
/** The samples of a borehole with usable depths, top to bottom: [{no, top, base, type, notes}] */
export function samples(list) {
  return (Array.isArray(list) ? list : [])
    .map((x) => ({ ...x, top: num(x.top), base: num(x.base) ?? num(x.top) }))
    .filter((x) => x.top != null)
    .sort((a, b) => a.top - b.top);
}
/** Side-by-side places for samples that overlap in depth: [lane, …] in the order given (sorted by top). */
const lanes = (list) => {
  const ends = [];
  return list.map((x) => {
    let l = ends.findIndex((e) => e <= x.top + 1e-9);
    if (l < 0) l = ends.length;
    ends[l] = Math.max(x.base, x.top + 0.02);
    return l;
  });
};
const sampleName = (x, i) => (String(x.no ?? '').trim() ? `S${String(x.no).trim().replace(/^s/i, '')}` : `sample ${i + 1}`);
/** A unit's context number as written, e.g. "12" (no brackets); ctxName gives "(12)". */
export const ctxNo = (u) => String(u?.ctx ?? '').trim().replace(/^\(|\)$/g, '').trim();
export const ctxName = (u) => (ctxNo(u) ? `(${ctxNo(u)})` : '');
const sampleText = (x) => `${sampleName(x)} ${m2(x.top)}${x.base > x.top ? `–${m2(x.base)}` : ''} m${x.type ? ` (${x.type.toLowerCase()})` : ''}`;
const bottomOf = (r) => Math.max(num(r.finalDepth) ?? 0, ...units(r.log).map((u) => u.base), 0);

/** The borehole's To-finish list (the record's `check`). */
export function logIssues(r) {
  const log = Array.isArray(r.log) ? r.log : [];
  const out = [];
  if (!r.method) out.push({ text: 'How was it bored? (method)', short: 'method', key: 'method' });
  if (!log.length) out.push({ text: 'No units logged yet', short: 'log', key: 'log' });
  log.forEach((u, i) => {
    const t = num(u.top), b = num(u.base);
    const at = t != null && b != null ? `${m2(t)}–${m2(b)} m` : `unit ${i + 1}`;
    if (t == null || b == null) out.push({ text: `Unit ${i + 1} needs a top and base depth`, short: 'depths', key: 'log' });
    else if (b <= t) out.push({ text: `Unit ${at}: the base must be deeper than the top`, short: 'depths', key: 'log' });
    if (!ctxNo(u)) out.push({ text: `Unit ${at} has no context number`, short: 'context numbers', key: 'log' });
    if (!u.lith) out.push({ text: `Unit ${at} has no lithology`, short: 'lithology', key: 'log' });
    if (String(u.desc || '').trim().length < 10) out.push({ text: `Unit ${at} has no description`, short: 'description', key: 'log' });
  });
  const cs = log.map((u) => ctxNo(u).toLowerCase()).filter(Boolean);
  const twiceC = [...new Set(cs.filter((n, i) => cs.indexOf(n) !== i))];
  if (twiceC.length) out.push({ text: `Context number used twice: (${twiceC.join('), (')})`, short: 'context numbers', key: 'log' });
  const us = units(log);
  for (let i = 1; i < us.length; i++) {
    const gap = us[i].top - us[i - 1].base;
    if (Math.abs(gap) > 0.005) out.push({ text: `${gap > 0 ? 'Gap' : 'Overlap'} between ${m2(us[i - 1].base)} m and ${m2(us[i].top)} m`, short: 'depths', key: 'log' });
  }
  if (us.length && us[0].top > 0.005) out.push({ text: `The log starts at ${m2(us[0].top)} m, not at the ground surface`, short: 'depths', key: 'log' });
  if (num(r.finalDepth) == null) out.push({ text: 'Final depth not recorded', short: 'final depth', key: 'finalDepth' });
  else if (us.length && num(r.finalDepth) < us[us.length - 1].base - 0.005) out.push({ text: 'The final depth is less than the base of the last unit', short: 'final depth', key: 'finalDepth' });
  if (!r.termination) out.push({ text: 'Why did it stop? (termination)', short: 'termination', key: 'termination' });
  const deepest = Math.max(num(r.finalDepth) ?? 0, ...us.map((u) => u.base), 0);
  (Array.isArray(r.samples) ? r.samples : []).forEach((x, i) => {
    const t = num(x.top), b = num(x.base), name = sampleName(x, i);
    if (t == null) out.push({ text: `${name} needs a depth`, short: 'sample depth', key: 'samples' });
    else if (b != null && b < t) out.push({ text: `${name}: the base must be deeper than the top`, short: 'sample depth', key: 'samples' });
    else if (deepest && (b ?? t) > deepest + 0.005) out.push({ text: `${name} is deeper than the borehole`, short: 'sample depth', key: 'samples' });
    if (!x.type) out.push({ text: `${name}: what is it for? (sample type)`, short: 'sample type', key: 'samples' });
  });
  const nos = (Array.isArray(r.samples) ? r.samples : []).map((x) => String(x.no ?? '').trim().toLowerCase()).filter(Boolean);
  const twice = [...new Set(nos.filter((n, i) => nos.indexOf(n) !== i))];
  if (twice.length) out.push({ text: `Sample number used twice: S${twice.join(', S')}`, short: 'sample numbers', key: 'samples' });
  return out;
}

/** One line for the register list, e.g. "Window sampler — 4.20 m — 6 units". */
export function logSummary(r) {
  const n = units(r.log).length;
  const ns = Array.isArray(r.samples) ? r.samples.length : 0;
  return [r.method, num(r.finalDepth) != null && `${m2(r.finalDepth)} m deep`, n && `${n} unit${n === 1 ? '' : 's'}`,
    ns && `${ns} sample${ns === 1 ? '' : 's'}`, num(r.waterStrike) != null && `water at ${m2(r.waterStrike)} m`].filter(Boolean).join(' — ');
}

/** A strip log: the units as a column, depth below ground down the side. */
export function stripLogSVG(r, { prefix = 'bhs', height = 320, gl = null } = {}) {
  const us = units(r.log);
  if (!us.length) return '';
  const depth = Math.max(bottomOf(r), 0.5);
  const top = 14, x = 46, w = 34, h = height - top - 10;
  const y = (d) => top + (d / depth) * h;
  const step = [0.1, 0.2, 0.25, 0.5, 1, 2, 5].find((s) => depth / s <= 10) || 10;
  let ticks = '';
  for (let d = 0; d <= depth + 1e-9; d += step) {
    ticks += `<line x1="${x - 4}" x2="${x}" y1="${y(d)}" y2="${y(d)}" stroke="#666"/><text x="${x - 6}" y="${y(d) + 3.5}" text-anchor="end">${+d.toFixed(2)}</text>`;
  }
  const rows = us.map((u) => {
    const label = [ctxName(u), u.unit || u.lith || ''].filter(Boolean).join(' ');
    return `<rect x="${x}" y="${y(u.top)}" width="${w}" height="${Math.max(0.5, y(u.base) - y(u.top))}" fill="url(#${patId(prefix, u.lith)})" stroke="#222" stroke-width=".6"><title>${esc(`${ctxName(u) ? `${ctxName(u)} ` : ''}${m2(u.top)}–${m2(u.base)} m: ${[u.lith, u.unit].filter(Boolean).join(' · ')}`)}</title></rect>`
      + (y(u.base) - y(u.top) >= 10 ? `<text x="${x + w + 6}" y="${(y(u.top) + y(u.base)) / 2 + 3.5}">${esc(label)}</text>` : '');
  }).join('');
  const water = num(r.waterStrike) != null ? `<path d="M${x + w + 2} ${y(r.waterStrike) - 7}h10l-5 7z" fill="#1d70b8"><title>Groundwater struck at ${m2(r.waterStrike)} m</title></path>` : '';
  // Samples: a red bar over the depth taken, labelled (labels pushed down so they don't overlap)
  const sx = 214;
  let lastY = -Infinity;
  const sl = samples(r.samples), lane = lanes(sl), nl = Math.max(0, ...lane) + 1;
  const smp = sl.map((x, i) => {
    const y1 = y(x.top), y2 = Math.max(y(x.base), y1 + 2), ly = Math.max(y1 + 3.5, lastY + 10);
    lastY = ly;
    return `<g class="bh-sample"><title>${esc(sampleText({ ...x, no: x.no ?? i + 1 }))}${x.notes ? `: ${esc(x.notes)}` : ''}</title>
      <rect x="${sx + lane[i] * 7}" y="${y1.toFixed(1)}" width="5" height="${(y2 - y1).toFixed(1)}" fill="#b91c1c"/>
      <text x="${sx + nl * 7 + 2}" y="${ly.toFixed(1)}" fill="#b91c1c">${esc(sampleName(x, i))}</text></g>`;
  }).join('');
  return `<svg class="bh-strip" viewBox="0 0 260 ${height}" width="260" height="${height}" role="img" aria-label="Strip log" font-family="system-ui, sans-serif" font-size="10" fill="#222">
    <defs>${patternDefs(prefix, us.map((u) => u.lith))}</defs>
    <text x="${x}" y="9" font-weight="700">m below ground${gl != null ? ` (top ${m2(gl)} m OD)` : ''}</text>
    ${ticks}${rows}${water}${smp ? `<text x="${sx}" y="9" font-weight="700" fill="#b91c1c">Samples</text>${smp}` : ''}
    ${num(r.finalDepth) != null ? `<text x="${x}" y="${Math.min(height - 1, y(num(r.finalDepth)) + 10)}" font-size="9">End ${m2(r.finalDepth)} m</text>` : ''}
  </svg>`;
}

// ---- The log editor (phone form) ---------------------------------------------------------------

/** The log field's place in the form (the hidden input holds the units as JSON). */
export function logFieldHTML(f, value) {
  return `<fieldset class="field wide bh-log" data-key="${f.key}"><legend>${esc(f.label)}</legend>
    <input type="hidden" id="f-${f.key}" name="${f.key}" value="${esc(JSON.stringify(Array.isArray(value) ? value : []))}">
    <small class="help">One unit per row, from the top down, depths in metres below ground. Each unit gets its own context number, running on through the whole project. Give units the same <strong>Unit</strong> name in every borehole (e.g. “Upper peat”) and the deposit model joins them up.</small>
    <div class="bh-log-body"><ol class="bh-units"></ol><div class="bh-strip-wrap"></div></div>
    <button type="button" class="btn" data-bh-add>＋ Add unit</button></fieldset>`;
}

/**
 * Make the log field work: draws the units, keeps the hidden input up to date, redraws the strip log.
 * unitNames: unit names already used on the project (for suggestions). get(): the rest of the record.
 */
export function logEditor(form, { unitNames = [], get = () => ({}), taken = new Map(), sameAs = () => [] } = {}) {
  const box = form.querySelector('.bh-log');
  if (!box) return;
  const $in = box.querySelector('input[type=hidden]'), $list = box.querySelector('.bh-units'), $strip = box.querySelector('.bh-strip-wrap');
  let log;
  try { log = JSON.parse($in.value || '[]'); } catch { log = []; }
  if (!document.getElementById('bh-unit-list')) {
    form.insertAdjacentHTML('beforeend', `<datalist id="bh-unit-list">${[...new Set(unitNames)].sort().map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>`);
  }
  const opt = (list, v) => `<option value="">Choose…</option>${list.map((o) => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}`;
  const save = () => { $in.value = JSON.stringify(log); $in.dispatchEvent(new Event('change', { bubbles: true })); strip(); };
  const strip = () => { $strip.innerHTML = stripLogSVG({ ...get(), log }, { prefix: 'bhe' }); };
  // Context numbers run on through the whole project: the next one after every number in use
  const nextCtx = () => Math.max(0, ...[...log.map(ctxNo), ...taken.keys()].map((n) => parseInt(String(n).replace(/\D/g, ''), 10) || 0)) + 1;
  const headText = (u, i) => {
    const c = ctxNo(u).toLowerCase(), on = c && taken.get(c);
    const twice = c && log.filter((x) => ctxNo(x).toLowerCase() === c).length > 1;
    const same = u.unit ? sameAs(u.unit) : [];
    return `<strong>Unit ${i + 1}${ctxNo(u) ? ` <span class="bh-ctx">${esc(ctxName(u))}</span>` : ''}</strong>`
      + (on != null ? ` <span class="bh-warn">⚠ ${esc(ctxName(u))} is already used on BH${esc(String(on).replace(/^bh/i, ''))}</span>` : '')
      + (twice ? ` <span class="bh-warn">⚠ used twice here</span>` : '')
      + (same.length ? ` <span class="muted bh-same">same as ${esc(same.slice(0, 6).join(', '))}${same.length > 6 ? '…' : ''}</span>` : '');
  };
  const draw = () => {
    const missing = log.filter((u) => !ctxNo(u)).length;
    $list.innerHTML = (missing ? `<li class="bh-ctx-missing"><span>${missing === 1 ? '1 unit has' : `${missing} units have`} no context number.</span> <button type="button" class="btn small" data-number>Number ${missing === 1 ? 'it' : 'them'}</button></li>` : '')
      + log.map((u, i) => `<li class="bh-unit" data-i="${i}">
      <div class="bh-unit-head"><span class="bh-unit-name">${headText(u, i)}</span>
        <span class="bh-unit-tools">
          <button type="button" class="btn small" data-move="-1" aria-label="Move unit ${i + 1} up"${i ? '' : ' disabled'}>↑</button>
          <button type="button" class="btn small" data-move="1" aria-label="Move unit ${i + 1} down"${i < log.length - 1 ? '' : ' disabled'}>↓</button>
          <button type="button" class="btn small danger" data-del aria-label="Remove unit ${i + 1}">✕</button></span></div>
      <div class="bh-grid">
        <label>Context no.<input data-k="ctx" autocomplete="off" inputmode="numeric" value="${esc(ctxNo(u))}"></label>
        <span></span>
        <label>Top (m)<input data-k="top" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(u.top)}"></label>
        <label>Base (m)<input data-k="base" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(u.base)}"></label>
        <label class="wide">Lithology<select data-k="lith">${opt(LITH_NAMES, u.lith)}</select></label>
        <label class="wide">Unit (joins boreholes up)<input data-k="unit" list="bh-unit-list" autocomplete="off" placeholder="e.g. Upper peat" value="${esc(u.unit)}"></label>
        <label class="wide">Description<textarea data-k="desc" rows="2" placeholder="e.g. Soft dark grey organic silty CLAY with plant remains">${esc(u.desc)}</textarea></label>
        <label>Munsell<input data-k="munsell" autocomplete="off" placeholder="e.g. 10YR 4/2" value="${esc(u.munsell)}"></label>
        <label>Lower contact<select data-k="contact">${opt(CONTACTS, u.contact)}</select></label>
        ${u.samples ? `<label class="wide">Samples (old note: add them to the Samples list)<input data-k="samples" autocomplete="off" value="${esc(u.samples)}"></label>` : ''}
      </div></li>`).join('');
    strip();
  };
  $list.addEventListener('input', (e) => {
    const k = e.target.dataset.k, li = e.target.closest('[data-i]');
    if (!k || !li) return;
    log[li.dataset.i][k] = e.target.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value;
    save();
  });
  $list.addEventListener('change', (e) => {
    if (!e.target.dataset.k) return;
    e.stopPropagation();
    // the heading: its context number, and the units it is the same as (only the heading, so focus stays put)
    const li = e.target.closest('[data-i]');
    if (li && ['ctx', 'unit'].includes(e.target.dataset.k)) li.querySelector('.bh-unit-name').innerHTML = headText(log[li.dataset.i], Number(li.dataset.i));
  });
  $list.addEventListener('click', (e) => {
    if (e.target.closest('[data-number]')) {
      let n = nextCtx();
      for (const u of log) if (!ctxNo(u)) u.ctx = String(n++);
      save(); draw();
      return;
    }
    const b = e.target.closest('button'), li = e.target.closest('[data-i]');
    if (!b || !li || b.disabled) return;
    const i = Number(li.dataset.i);
    if (b.hasAttribute('data-del')) {
      const u = log[i];
      if ((u.desc || u.lith || u.unit) && !confirm(`Remove unit ${i + 1}${u.lith ? ` (${u.lith})` : ''}?`)) return;
      log.splice(i, 1);
    } else if (b.dataset.move) {
      const j = i + Number(b.dataset.move);
      [log[i], log[j]] = [log[j], log[i]];
    }
    save(); draw();
  });
  box.querySelector('[data-bh-add]').onclick = () => {
    const last = log[log.length - 1];
    log.push({ ctx: String(nextCtx()), top: last ? (last.base === '' ? '' : last.base) : 0, base: '', lith: '', unit: '', desc: '', munsell: '', contact: '', samples: '' });
    save(); draw();
    const li = $list.lastElementChild;
    li?.scrollIntoView({ block: 'nearest' });
    li?.querySelector(last && last.base !== '' ? '[data-k="base"]' : '[data-k="top"]')?.focus();
  };
  form.addEventListener('input', (e) => { if (['groundLevel', 'finalDepth', 'waterStrike'].includes(e.target.name)) strip(); });
  form.addEventListener('change', (e) => { if (e.target.name === 'samples') strip(); });
  draw();
}

// ---- The samples list (phone form and web map) ------------------------------------------------

/** The samples field's place in the form (the hidden input holds the samples as JSON). */
export function samplesFieldHTML(f, value) {
  return `<fieldset class="field wide bh-samples" data-key="${f.key}"><legend>${esc(f.label)}</legend>
    <input type="hidden" id="f-${f.key}" name="${f.key}" value="${esc(JSON.stringify(Array.isArray(value) ? value : []))}">
    <small class="help">Each sample taken from the borehole, with the depth it came from (m below ground). Leave the base empty for a spot sample. Sample numbers run on through the whole project (they don't start again at 1 in each borehole). Samples show on the strip log and the deposit model.</small>
    <ol class="bh-sample-list"></ol>
    <button type="button" class="btn" data-bh-sample-add>＋ Add sample</button></fieldset>`;
}

/** The sample numbers used on a project's other boreholes: Map of number (no S, lower case) → borehole no. */
export function sampleNumbersIn(records, exceptId) {
  const used = new Map();
  for (const r of records || []) {
    if (r.id === exceptId || r.deleted) continue;
    for (const x of Array.isArray(r.samples) ? r.samples : []) {
      const n = String(x.no ?? '').trim().replace(/^s/i, '').toLowerCase();
      if (n && !used.has(n)) used.set(n, r.number);
    }
  }
  return used;
}

/** The context numbers used on a project's other boreholes: Map of number (lower case, no brackets) → borehole no. */
export function contextNumbersIn(records, exceptId) {
  const used = new Map();
  for (const r of records || []) {
    if (r.id === exceptId || r.deleted) continue;
    for (const u of Array.isArray(r.log) ? r.log : []) {
      const n = ctxNo(u).toLowerCase();
      if (n && !used.has(n)) used.set(n, r.number);
    }
  }
  return used;
}

/** For the log editor's "same as": the other boreholes' units with a unit name, as "(12) BH3". */
export function sameAsIn(records, exceptId) {
  const by = new Map();
  for (const r of records || []) {
    if (r.id === exceptId || r.deleted) continue;
    for (const u of Array.isArray(r.log) ? r.log : []) {
      const k = String(u.unit || '').trim().toLowerCase();
      if (!k) continue;
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(`${ctxName(u) ? `${ctxName(u)} ` : ''}BH${String(r.number).replace(/^bh/i, '')}`);
    }
  }
  return (name) => by.get(String(name || '').trim().toLowerCase()) || [];
}

/** Make the samples field work: one row per sample, kept in the hidden input. log(): the units, to suggest depths.
 *  taken: the numbers used on the project's other boreholes (sampleNumbersIn), as sample numbers run on
 *  through the whole project rather than starting at 1 in each borehole. */
export function samplesEditor(form, { log = () => [], taken = new Map() } = {}) {
  const box = form.querySelector('.bh-samples');
  if (!box) return;
  const $in = box.querySelector('input[type=hidden]'), $list = box.querySelector('.bh-sample-list');
  let list;
  try { list = JSON.parse($in.value || '[]'); } catch { list = []; }
  const save = () => { $in.value = JSON.stringify(list); $in.dispatchEvent(new Event('change', { bubbles: true })); };
  const opt = (v) => `<option value="">Choose…</option>${SAMPLE_TYPES.map((o) => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}${v && !SAMPLE_TYPES.includes(v) ? `<option selected>${esc(v)}</option>` : ''}`;
  const unitAt = (d) => units(log()).find((u) => d != null && d >= u.top && d < u.base);
  const usedOn = (x) => taken.get(String(x.no ?? '').trim().replace(/^s/i, '').toLowerCase());
  const headText = (x) => {
    const u = unitAt(num(x.top)), on = usedOn(x);
    return `<strong>Sample S${esc(x.no || '?')}</strong>${u ? ` <span class="muted">in ${esc([ctxName(u), u.unit || u.lith].filter(Boolean).join(' '))}</span>` : ''}${on != null ? ` <span class="bh-warn">⚠ S${esc(String(x.no).trim().replace(/^s/i, ''))} is already used on BH${esc(String(on).replace(/^bh/i, ''))}</span>` : ''}`;
  };
  const draw = () => {
    $list.innerHTML = list.map((x, i) => {
      return `<li class="bh-unit bh-sample-row" data-i="${i}">
      <div class="bh-unit-head"><span class="bh-sample-name">${headText(x)}</span>
        <span class="bh-unit-tools"><button type="button" class="btn small danger" data-del aria-label="Remove sample S${esc(x.no)}">✕</button></span></div>
      <div class="bh-grid">
        <label>Sample no.<input data-k="no" autocomplete="off" inputmode="numeric" value="${esc(x.no)}"></label>
        <label>Type<select data-k="type">${opt(x.type)}</select></label>
        <label>Top (m)<input data-k="top" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(x.top)}"></label>
        <label>Base (m)<input data-k="base" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(x.base)}" placeholder="spot sample"></label>
        <label class="wide">Notes<input data-k="notes" autocomplete="off" placeholder="e.g. tub 3; 1 cm slices; for the peat base date" value="${esc(x.notes)}"></label>
      </div></li>`;
    }).join('');
  };
  $list.addEventListener('input', (e) => {
    const k = e.target.dataset.k, li = e.target.closest('[data-i]');
    if (!k || !li) return;
    list[li.dataset.i][k] = e.target.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value;
    save();
  });
  $list.addEventListener('change', (e) => {
    if (!e.target.dataset.k) return;
    e.stopPropagation();
    const li = e.target.closest('[data-i]');
    // the heading: its number and the unit it came from (only the heading, so the next box tapped keeps focus)
    if (li && ['top', 'no'].includes(e.target.dataset.k)) li.querySelector('.bh-sample-name').innerHTML = headText(list[li.dataset.i]);
  });
  $list.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-del]'), li = e.target.closest('[data-i]');
    if (!b || !li) return;
    const x = list[li.dataset.i];
    if ((x.type || x.top !== '') && !confirm(`Remove sample S${x.no}?`)) return;
    list.splice(Number(li.dataset.i), 1);
    save(); draw();
  });
  box.querySelector('[data-bh-sample-add]').onclick = () => {
    // the next number in the whole project (numbers run on from borehole to borehole)
    const next = Math.max(0, ...[...list.map((x) => x.no), ...taken.keys()].map((n) => parseInt(String(n).replace(/\D/g, ''), 10) || 0)) + 1;
    list.push({ no: String(next), top: '', base: '', type: '', notes: '' });
    save(); draw();
    const li = $list.lastElementChild;
    li?.scrollIntoView({ block: 'nearest' });
    li?.querySelector('[data-k="type"]')?.focus();
  };
  draw();
}

// ---- Where the boreholes are -------------------------------------------------------------------

const bare = (v) => String(v ?? '').trim().replace(/^[^0-9]*/, '').toLowerCase();
// The words used for the columns: boreholes here; test pits use the same deposit model (js/testpits.js)
export const NOUN_BH = { one: 'borehole', many: 'boreholes', units: 'units', noPos: 'not surveyed yet (no position)' };

/** The transect lines in a site's layers: [{fid, label, coords: [[e, n], …]}] */
export function transectsIn(cache) {
  const feats = cache?.layers?.borehole_transects || [];
  return feats.map((f) => {
    const g = f.geom || {};
    const coords = g.type === 'LineString' ? g.coordinates : g.type === 'MultiLineString' ? g.coordinates.flat() : [];
    return { fid: f.props?.fid, label: String(f.props?.transect_no || f.props?.name || `Transect ${f.props?.fid}`).trim(), coords: coords.map((c) => [c[0], c[1]]) };
  }).filter((t) => t.coords.length > 1)
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
}

/** Each borehole record with its position and ground level: the survey point first, else the phone's GPS. */
export function boreholesWithSurvey(records, cache) {
  const pts = new Map();
  for (const f of cache?.layers?.boreholes || []) {
    const k = bare(f.props?.borehole_no);
    const c = f.geom?.coordinates;
    if (!k || !Array.isArray(c)) continue;
    pts.set(k, { e: c[0], n: c[1], gl: num(f.props.ground_level_m_od) ?? (c[2] ? Number(c[2]) : null) });
  }
  return records.filter((r) => r.type === 'borehole' && !r.deleted).map((r) => {
    const p = pts.get(bare(r.number));
    const gl = p?.gl ?? num(r.groundLevel);
    return {
      id: r.id, number: r.number, label: `BH${r.number}`, record: r,
      e: p?.e ?? num(r.location?.easting), n: p?.n ?? num(r.location?.northing),
      gl, glFrom: p?.gl != null ? 'survey' : num(r.groundLevel) != null ? 'app' : null, onSurvey: !!p,
      units: units(r.log), samples: samples(r.samples), finalDepth: num(r.finalDepth), waterStrike: num(r.waterStrike), transect: String(r.transect || '').trim(),
    };
  });
}

/** Distance along a line (chainage) and from it, of the point (e, n). */
function along(coords, e, n) {
  let best = { ch: 0, off: Infinity }, run = 0;
  for (let i = 1; i < coords.length; i++) {
    const [x1, y1] = coords[i - 1], [x2, y2] = coords[i];
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
    if (!len) continue;
    const t = Math.max(0, Math.min(1, ((e - x1) * dx + (n - y1) * dy) / (len * len)));
    const off = Math.hypot(e - (x1 + t * dx), n - (y1 + t * dy));
    if (off < best.off) best = { ch: run + t * len, off };
    run += len;
  }
  return best;
}
const lengthOf = (coords) => coords.slice(1).reduce((s, c, i) => s + Math.hypot(c[0] - coords[i][0], c[1] - coords[i][1]), 0);
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const bearing = (a, b) => COMPASS[Math.round(((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360 / 45) % 8];

/**
 * The boreholes on a transect, in order along it: those within `buffer` metres of the line, and any
 * whose record names the transect. { length, items: [borehole + {ch, off}], missing: [{label, why}] }
 */
export function onTransect(transect, boreholes, { buffer = 25, noun = NOUN_BH, depthOnly = false } = {}) {
  const items = [], missing = [];
  for (const b of boreholes) {
    const norm = (v) => String(v).toLowerCase().replace(/\s/g, '');
    const named = b.transect && norm(b.transect) === norm(transect.label);
    const pos = b.e != null && b.n != null ? along(transect.coords, b.e, b.n) : null;
    if (!named && !(pos && pos.off <= buffer)) continue;
    if (!pos) { missing.push({ label: b.label, why: noun.noPos }); continue; }
    if (b.gl == null) { missing.push({ label: b.label, why: 'no ground level' }); continue; }
    if (!b.units.length) { missing.push({ label: b.label, why: `no ${noun.units} logged` }); continue; }
    items.push({ ...b, ch: pos.ch, off: pos.off });
  }
  items.sort((a, b) => a.ch - b.ch);
  return { length: lengthOf(transect.coords), items, missing, noun, depthOnly,
    from: bearing(transect.coords[transect.coords.length - 1], transect.coords[0]), to: bearing(transect.coords[0], transect.coords[transect.coords.length - 1]) };
}

// ---- The deposit model -------------------------------------------------------------------------

/** A borehole's units with the key that joins them to the next borehole: the same name (or lithology),
 *  the nth of its kind each time. */
function keyedUnits(b, joinBy) {
  const seen = new Map();
  return b.units.map((u) => {
    const k = String(joinBy === 'lith' ? u.lith : u.unit || '').trim().toLowerCase();
    if (!k) return { ...u, key: null };
    const n = (seen.get(k) || 0) + 1; seen.set(k, n);
    return { ...u, key: `${k}#${n}` };
  });
}

/**
 * Everything the 3D fence diagram draws (js/fence3d.js): every borehole that has a position, a ground
 * level and units, as a column; each transect's line; and between neighbouring boreholes on a
 * transect, a panel for each unit they share (joined as in the deposit model).
 */
export function fenceScene(transects, boreholes, { joinBy = 'unit', buffer = 25, noun = NOUN_BH, depthOnly = false } = {}) {
  const ok = (b) => b.e != null && b.n != null && b.gl != null && b.units.length;
  const columns = boreholes.filter(ok).map((b) => ({ ...b, end: Math.max(b.finalDepth ?? 0, ...b.units.map((u) => u.base)) }));
  const panels = [], grounds = [], missing = boreholes.filter((b) => !ok(b)).map((b) => ({ label: b.label,
    why: b.e == null || b.n == null ? noun.noPos : b.gl == null ? 'no ground level' : `no ${noun.units} logged` }));
  for (const t of transects) {
    const items = onTransect(t, boreholes, { buffer, noun }).items;
    if (items.length > 1) grounds.push(items.map((b) => ({ e: b.e, n: b.n, z: b.gl })));
    const ks = items.map((b) => keyedUnits(b, joinBy));
    for (let i = 1; i < items.length; i++) {
      const a = items[i - 1], b = items[i];
      for (const ua of ks[i - 1]) {
        const ub = ua.key && ks[i].find((u) => u.key === ua.key);
        if (!ub) continue;
        panels.push({ transect: t.label, lith: ua.lith || 'Other', label: ua.unit || ua.lith || 'Unit', aLabel: a.label, bLabel: b.label,
          a: { e: a.e, n: a.n, zt: a.gl - ua.top, zb: a.gl - ua.base }, b: { e: b.e, n: b.n, zt: b.gl - ub.top, zb: b.gl - ub.base } });
      }
    }
  }
  const liths = [...new Set(columns.flatMap((b) => b.units.map((u) => u.lith || 'Other')))];
  return { columns, panels, grounds, lines: transects, liths, missing, noun, depthOnly };
}

const niceStep = (range, target) => {
  const raw = range / target, p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) || 10 * p;
};

/**
 * The deposit model of a transect as an SVG string (null if no borehole on it can be drawn).
 * joinBy: 'unit' (the Unit names) or 'lith' (lithologies). prefix: ids for the patterns.
 */
export function depositModelSVG(transect, model, { joinBy = 'unit', prefix = 'dm', width = 1100, water = null } = {}) {
  const wl = water != null && Number.isFinite(water) ? water : null;
  const items = model.items, noun = model.noun || NOUN_BH, depthOnly = !!model.depthOnly;
  const zText = (z) => (depthOnly ? +Math.abs(z).toFixed(2) : +z.toFixed(2)); // depth only: 0, 0.2, 0.4 m down
  if (!items.length) return null;
  const left = 70, right = 30, top = 66;
  const plotW = width - left - right;
  const ch0 = Math.min(0, ...items.map((b) => b.ch)), ch1 = Math.max(model.length, ...items.map((b) => b.ch));
  const xPad = (ch1 - ch0) * 0.04 || 5;
  const xMin = ch0 - xPad, xMax = ch1 + xPad;
  const zTop = Math.max(...items.map((b) => b.gl), wl ?? -Infinity);
  const zBot = Math.min(...items.map((b) => b.gl - Math.max(b.finalDepth ?? 0, ...b.units.map((u) => u.base))), wl ?? Infinity);
  const zPad = Math.max(0.3, (zTop - zBot) * 0.06);
  const yMax = zTop + zPad, yMin = zBot - zPad;
  // Vertical exaggeration: a round number that makes the section a readable height
  const natural = plotW * (yMax - yMin) / (xMax - xMin);
  const ve = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].reduce((best, v) => (Math.abs(natural * v - 360) < Math.abs(natural * best - 360) ? v : best), 1);
  const plotH = Math.max(180, Math.min(560, natural * ve));
  const X = (ch) => left + ((ch - xMin) / (xMax - xMin)) * plotW;
  const Y = (z) => top + ((yMax - z) / (yMax - yMin)) * plotH;
  const gaps = items.slice(1).map((b, i) => X(b.ch) - X(items[i].ch));
  const colW = Math.max(8, Math.min(26, (gaps.length ? Math.min(...gaps) : 60) * 0.42));
  const lithsUsed = [...new Set(items.flatMap((b) => b.units.map((u) => u.lith || 'Other')))];

  const ks = items.map((b) => keyedUnits(b, joinBy));
  let joins = '';
  for (let i = 1; i < items.length; i++) {
    const a = items[i - 1], b = items[i];
    const ax = X(a.ch) + colW / 2, bx = X(b.ch) - colW / 2;
    for (const ua of ks[i - 1]) {
      const ub = ua.key && ks[i].find((u) => u.key === ua.key);
      if (!ub) continue;
      const pts = [[ax, Y(a.gl - ua.top)], [bx, Y(b.gl - ub.top)], [bx, Y(b.gl - ub.base)], [ax, Y(a.gl - ua.base)]];
      joins += `<path d="M${pts.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L')}Z" fill="url(#${patId(prefix, ua.lith)})" fill-opacity=".55" stroke="#333" stroke-width=".5" stroke-dasharray="3 2"><title>${esc(ua.unit || ua.lith)}</title></path>`;
    }
  }

  // Axes and grid
  const yStep = niceStep(yMax - yMin, 8), xStep = niceStep(xMax - xMin, 10);
  let grid = '';
  for (let z = Math.ceil(yMin / yStep) * yStep; z <= yMax + 1e-9; z += yStep) {
    grid += `<line x1="${left}" x2="${left + plotW}" y1="${Y(z).toFixed(1)}" y2="${Y(z).toFixed(1)}" stroke="#e3e3e3"/><text x="${left - 8}" y="${(Y(z) + 4).toFixed(1)}" text-anchor="end">${zText(z)}</text>`;
  }
  for (let c = Math.ceil(xMin / xStep) * xStep; c <= xMax + 1e-9; c += xStep) {
    grid += `<line x1="${X(c).toFixed(1)}" x2="${X(c).toFixed(1)}" y1="${top + plotH}" y2="${top + plotH + 5}" stroke="#666"/><text x="${X(c).toFixed(1)}" y="${top + plotH + 18}" text-anchor="middle">${+c.toFixed(1)}</text>`;
  }
  // The ground surface between the boreholes
  const ground = items.length > 1 ? `<path d="M${items.map((b) => `${X(b.ch).toFixed(1)} ${Y(b.gl).toFixed(1)}`).join('L')}" fill="none" stroke="#3f6212" stroke-width="1.6"/>` : '';
  const cols = items.map((b) => {
    const x = X(b.ch) - colW / 2;
    const end = b.finalDepth ?? b.units[b.units.length - 1].base;
    return `<g class="bh-col" data-id="${esc(b.id)}" tabindex="0" role="link" aria-label="${esc(`${b.label}, ground level ${m2(b.gl)} m OD`)}">
      ${b.units.map((u) => `<rect x="${x.toFixed(1)}" y="${Y(b.gl - u.top).toFixed(1)}" width="${colW.toFixed(1)}" height="${Math.max(0.6, Y(b.gl - u.base) - Y(b.gl - u.top)).toFixed(1)}" fill="url(#${patId(prefix, u.lith)})" stroke="#222" stroke-width=".6"><title>${esc(`${b.label} · ${m2(u.top)}–${m2(u.base)} m (${m2(b.gl - u.top)} to ${m2(b.gl - u.base)} m OD) · ${[u.lith, u.unit].filter(Boolean).join(' · ')}${u.desc ? `\n${u.desc}` : ''}`)}</title></rect>`).join('')}
      <rect x="${x.toFixed(1)}" y="${Y(b.gl).toFixed(1)}" width="${colW.toFixed(1)}" height="${(Y(b.gl - end) - Y(b.gl)).toFixed(1)}" fill="none" stroke="#111" stroke-width="1"/>
      <text x="${X(b.ch).toFixed(1)}" y="${(Y(b.gl) - 18).toFixed(1)}" text-anchor="middle" font-weight="700">${esc(b.label)}</text>
      ${depthOnly ? '' : `<text x="${X(b.ch).toFixed(1)}" y="${(Y(b.gl) - 6).toFixed(1)}" text-anchor="middle" font-size="9" fill="#555">${m2(b.gl)}${b.glFrom === 'app' ? '*' : ''}</text>`}
      ${(b.samples || []).map((sm, j, all) => `<rect class="dm-sample" x="${(x - 6 - lanes(all)[j] * 5).toFixed(1)}" y="${Y(b.gl - sm.top).toFixed(1)}" width="4" height="${Math.max(2, Y(b.gl - sm.base) - Y(b.gl - sm.top)).toFixed(1)}" fill="#b91c1c"><title>${esc(`${b.label} ${sampleText({ ...sm, no: sm.no ?? j + 1 })}: ${m2(b.gl - sm.top)} m OD`)}</title></rect>`).join('')}
      ${b.waterStrike != null ? `<path d="M${(x + colW + 2).toFixed(1)} ${(Y(b.gl - b.waterStrike) - 7).toFixed(1)}h10l-5 7z" fill="#1d70b8"><title>${esc(`${b.label}: groundwater struck at ${m2(b.waterStrike)} m (${m2(b.gl - b.waterStrike)} m OD)`)}</title></path>` : ''}
      <text x="${X(b.ch).toFixed(1)}" y="${(Y(b.gl - end) + 12).toFixed(1)}" text-anchor="middle" font-size="9" fill="#555">${m2(end)} m</text>
    </g>`;
  }).join('');

  // Key
  const keyTop = top + plotH + 44;
  const perRow = Math.max(1, Math.floor(plotW / 170));
  const key = lithsUsed.map((name, i) => {
    const kx = left + (i % perRow) * 170, ky = keyTop + Math.floor(i / perRow) * 20;
    return `<rect x="${kx}" y="${ky}" width="22" height="13" fill="url(#${patId(prefix, name)})" stroke="#222" stroke-width=".6"/><text x="${kx + 28}" y="${ky + 10.5}">${esc(name)}</text>`;
  }).join('');
  const keyRows = Math.ceil(lithsUsed.length / perRow);
  const extras = [wl != null && `Blue dashed line: water level at ${m2(wl)} m OD (pale blue: ground below it)`, items.some((b) => b.waterStrike != null) && 'Blue triangle: groundwater strike', items.some((b) => b.samples?.length) && 'Red bar left of a borehole: a sample (hover for its number and type)', items.some((b) => b.glFrom === 'app') && '* ground level typed in the app, not surveyed',
    model.missing.length && `Not drawn: ${model.missing.map((m) => `${m.label} (${m.why})`).join(', ')}`].filter(Boolean);
  const height = keyTop + keyRows * 20 + extras.length * 16 + 14;

  return `<svg class="deposit-model" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="11" fill="#222" role="img" aria-label="${esc(`Deposit model along transect ${transect.label}`)}">
  <defs>${patternDefs(prefix, lithsUsed)}</defs>
  <rect width="${width}" height="${height}" fill="#fff"/>
  <text x="${left}" y="22" font-size="16" font-weight="700">Transect ${esc(transect.label)}: deposit model</text>
  <text x="${left}" y="40" fill="#555">${items.length} ${items.length === 1 ? noun.one : noun.many} · ${Math.round(model.length)} m long · vertical exaggeration ×${ve} · units joined by ${joinBy === 'lith' ? (noun === NOUN_BH ? 'lithology' : 'material') : noun === NOUN_BH ? 'unit name' : 'deposit'}</text>
  <text x="${left}" y="${top - 8}" font-weight="700" fill="#555">${esc(model.from)}</text>
  <text x="${left + plotW}" y="${top - 8}" text-anchor="end" font-weight="700" fill="#555">${esc(model.to)}</text>
  ${grid}
  <rect x="${left}" y="${top}" width="${plotW}" height="${plotH}" fill="none" stroke="#999"/>
  <text transform="translate(18 ${top + plotH / 2}) rotate(-90)" text-anchor="middle" font-weight="700">${depthOnly ? 'm below ground' : 'm OD'}</text>
  <text x="${left + plotW / 2}" y="${top + plotH + 34}" text-anchor="middle" font-weight="700">Distance along the transect (m)</text>
  ${joins}${ground}${cols}
  ${waterSVG(wl, { x0: left, x1: left + plotW, Y, ground: [items.map((b) => [X(b.ch), b.gl])] })}
  ${key}
  ${extras.map((t, i) => `<text x="${left}" y="${keyTop + keyRows * 20 + 12 + i * 16}" fill="#555">${esc(t)}</text>`).join('')}
</svg>`;
}

// ---- Drawing a transect on a plan of the boreholes ---------------------------------------------

/**
 * A plan of the boreholes and transects to draw a transect on (SVG). line: the points being drawn
 * ([[e, n], …]); selected: the transect being redrawn (shown faint). Returns { svg, width, height,
 * toGrid(sx, sy) → [e, n], snap(sx, sy, r) → the borehole within r px, or null }, or null with nothing to show.
 */
export function transectPlanSVG(boreholes, transects, { line = [], selected = null, width = 900 } = {}) {
  const pos = boreholes.filter((b) => b.e != null && b.n != null);
  const all = [...pos.map((b) => [b.e, b.n]), ...transects.flatMap((t) => t.coords), ...line];
  if (!all.length) return null;
  const es = all.map((p) => p[0]), ns = all.map((p) => p[1]);
  const span = Math.max(Math.max(...es) - Math.min(...es), Math.max(...ns) - Math.min(...ns), 20);
  const pad = Math.max(15, span * 0.12);
  const e0 = Math.min(...es) - pad, e1 = Math.max(...es) + pad, n0 = Math.min(...ns) - pad, n1 = Math.max(...ns) + pad;
  const left = 10, right = 10, top = 10, bottom = 34;
  const plotW = width - left - right, maxH = Math.min(520, Math.max(260, width * 0.7));
  const k = Math.min(plotW / (e1 - e0), maxH / (n1 - n0));
  const offX = left + (plotW - (e1 - e0) * k) / 2;
  const X = (e) => offX + (e - e0) * k, Y = (n) => top + (n1 - n) * k;
  const height = top + (n1 - n0) * k + bottom;
  const f = (v) => v.toFixed(1), pl = (pts) => pts.map((p) => `${f(X(p[0]))} ${f(Y(p[1]))}`).join('L');
  let body = `<rect x="${f(X(e0))}" y="${f(Y(n1))}" width="${f((e1 - e0) * k)}" height="${f((n1 - n0) * k)}" fill="#f6f7f4" stroke="#c9cec3"/>`;
  const gs = niceStep(e1 - e0, 6);
  for (let e = Math.ceil(e0 / gs) * gs; e < e1; e += gs) body += `<path d="M${f(X(e))} ${f(Y(n1))}V${f(Y(n0))}" stroke="#e3e6df" stroke-width=".6"/><text x="${f(X(e) + 2)}" y="${f(Y(n0) - 3)}" font-size="9" fill="#8a8f86">${e}</text>`;
  for (let n = Math.ceil(n0 / gs) * gs; n < n1; n += gs) body += `<path d="M${f(X(e0))} ${f(Y(n))}H${f(X(e1))}" stroke="#e3e6df" stroke-width=".6"/><text x="${f(X(e0) + 2)}" y="${f(Y(n) - 2)}" font-size="9" fill="#8a8f86">${n}</text>`;
  for (const t of transects) {
    const faint = selected != null && t.fid === selected;
    body += `<path d="M${pl(t.coords)}" fill="none" stroke="#1e40af" stroke-width="2" stroke-dasharray="8 4" opacity="${faint ? 0.3 : 0.85}"/>
      <text x="${f(X(t.coords[0][0]) - 4)}" y="${f(Y(t.coords[0][1]) - 6)}" text-anchor="end" font-size="11" font-weight="700" fill="#1e40af" opacity="${faint ? 0.4 : 1}" paint-order="stroke" stroke="#fff" stroke-width="3">${esc(t.label)}</text>`;
  }
  for (const b of pos) body += `<g><circle cx="${f(X(b.e))}" cy="${f(Y(b.n))}" r="5" fill="#fff" stroke="#111827" stroke-width="1.3"/><path d="M${f(X(b.e) - 5)} ${f(Y(b.n))}h10M${f(X(b.e))} ${f(Y(b.n) - 5)}v10" stroke="#111827" stroke-width="1.1"/>
      <text x="${f(X(b.e) + 8)}" y="${f(Y(b.n) + 4)}" font-size="11" font-weight="600" paint-order="stroke" stroke="#fff" stroke-width="3">${esc(b.label)}${b.planNote ?? (b.onSurvey ? '' : ' (GPS)')}</text></g>`;
  if (line.length) {
    body += `<path d="M${pl(line)}" fill="none" stroke="#c81e1e" stroke-width="2.6" stroke-linejoin="round"/>`;
    body += line.map((p, i) => `<circle cx="${f(X(p[0]))}" cy="${f(Y(p[1]))}" r="${i === 0 || i === line.length - 1 ? 5 : 3.5}" fill="#c81e1e" stroke="#fff" stroke-width="1.2"/>`).join('');
    body += `<text x="${f(X(line[0][0]) - 8)}" y="${f(Y(line[0][1]) + 4)}" text-anchor="end" font-size="13" font-weight="800" fill="#c81e1e" paint-order="stroke" stroke="#fff" stroke-width="3">A</text>`;
    if (line.length > 1) { const z = line[line.length - 1]; body += `<text x="${f(X(z[0]) + 8)}" y="${f(Y(z[1]) + 4)}" font-size="13" font-weight="800" fill="#c81e1e" paint-order="stroke" stroke="#fff" stroke-width="3">B</text>`; }
  }
  // north arrow and scale bar
  const sb = niceStep(e1 - e0, 5), sy = top + (n1 - n0) * k + 20;
  body += `<path d="M${f(X(e0))} ${f(sy)}h${f(sb * k)}" stroke="#333" stroke-width="2"/><text x="${f(X(e0) + sb * k + 6)}" y="${f(sy + 4)}" font-size="10">${sb} m</text>`;
  body += `<g transform="translate(${f(X(e1) - 16)} ${f(Y(n1) + 10)})"><path d="M0 18L6 0L12 18L6 13Z" fill="#333"/><text x="6" y="30" text-anchor="middle" font-size="10" font-weight="700">N</text></g>`;
  const svg = `<svg class="dm-plan-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${f(height)}" width="${width}" height="${f(height)}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" fill="#222" role="img" aria-label="Plan of the boreholes: tap to draw a transect">${body}</svg>`;
  return {
    svg, width, height,
    toGrid: (sx, sy2) => [+(e0 + (sx - offX) / k).toFixed(2), +(n1 - (sy2 - top) / k).toFixed(2)],
    snap: (sx, sy2, r) => pos.map((b) => ({ b, d: Math.hypot(X(b.e) - sx, Y(b.n) - sy2) })).filter((x) => x.d <= r).sort((a, c) => a.d - c.d)[0]?.b || null,
  };
}

// ---- The deposit model panel (phone app and web map) ------------------------------------------

/**
 * Fill $box with a transect picker, options and the deposit model.
 * records: the project's records. cache: its GIS layers ({layers:{…}}). open(id): open a borehole record.
 * download(name, svgText): save the drawing. name: the file name start (e.g. the site code).
 * transect: the transect to show first (fid or name). mode: what to show first: section | fence | surface | viewer.
 * saveTransect(action, { fid, transectNo, coords }): saves a transect drawn here ('add' | 'update' | 'delete')
 * and resolves to the saved feature ({ props, geom }, null after a delete); leave it out where transects
 * can't be saved (drawn lines are then only shown).
 * Returns {dispose}: frees the 3D viewer's WebGL context; call it when the panel goes away.
 */
export function depositModelPanel($box, { records, cache, open, download, name = 'site', transect: first = null, mode = 'section', saveTransect = null,
  columns = null, noun = NOUN_BH, depthOnly = false, modes = ['section', 'fence', 'surface', 'viewer'] } = {}) {
  const C = cache || { layers: {} };
  let transects = transectsIn(C);
  // columns: ready-made columns (test pits, js/testpits.js); else the project's boreholes
  const boreholes = columns || boreholesWithSurvey(records, C);
  const N = noun, cap = (w) => w[0].toUpperCase() + w.slice(1);
  if (columns && !transects.length && !boreholes.some((b) => b.e != null && b.n != null)) {
    $box.innerHTML = `<p class="muted">No transects drawn yet, and no ${N.one} has a position to draw one by. Take a GPS position on each ${N.one}, or place them on the site plan, then draw a transect here.</p>`;
    return { dispose() {} };
  }
  if (!transects.length && !boreholes.some((b) => b.e != null && b.n != null)) {
    $box.innerHTML = `<p class="muted">No transects drawn yet, and no borehole has a position to draw one by. Survey the boreholes (the <strong>boreholes</strong> layer in QField, or the phone's GPS on each log),
      then draw a transect here, or as a line in the <strong>borehole_transects</strong> layer in QGIS or QField (with a <em>transect_no</em> such as “T1”). Boreholes within 25 m of the line, or with the transect named on their record, are drawn on it.</p>`;
    return { dispose() {} };
  }
  const state = { t: transects.find((t) => String(t.fid) === String(first) || t.label === first) || transects[0] || null, joinBy: 'unit', buffer: 25, mode: modes.includes(mode) ? mode : 'section', draw: null };
  const water = { on: false, level: null }; // one water level for the sections and the 3D viewer
  $box.innerHTML = `
    <div class="row wrap dm-controls">
      <label>Show <select data-dm="mode"><option value="section">Section along a transect</option><option value="fence">3D fence diagram (all transects)</option><option value="surface">Modelled surfaces &amp; contours</option><option value="viewer">3D model with surfaces (3D viewer)</option></select></label>
      <label class="dm-2d dm-tpick">Transect <select data-dm="t"></select></label>
      <button type="button" class="btn dm-2d" data-dm-draw>✎ Draw a transect</button>
      <button type="button" class="btn dm-2d" data-dm-redraw hidden>Redraw line</button>
      <button type="button" class="btn dm-2d" data-dm-del hidden>Delete transect</button>
      <label>Join units by <select data-dm="joinBy"><option value="unit">Unit name</option><option value="lith">Lithology</option></select></label>
      <label>Search width (m) <input data-dm="buffer" type="number" min="1" max="500" step="1" value="25" inputmode="numeric" style="width:5em"></label>
      <label class="v3-water dm-wl"><span><input type="checkbox" data-dm="waterOn"> Water level <output class="dm-wl-out"></output></span><input type="range" data-dm="water" min="0" max="1" step="0.01" value="0.5" disabled></label>
      <label class="dm-3d" hidden>Vertical exaggeration <select data-dm="ve"><option value="0">Auto</option>${VES.map((v) => `<option value="${v}">×${v}</option>`).join('')}</select></label>
      <button type="button" class="btn dm-3d" data-dm-reset hidden>Reset view</button>
      <button type="button" class="btn dm-3d" data-dm-plan hidden>Plan view</button>
      <button type="button" class="btn dm-not-sf" data-dm-svg>⬇ SVG</button>
      <button type="button" class="btn dm-3d" data-dm-glb hidden>⬇ 3D model (GLB)</button>
    </div>
    <div class="dm-draw" hidden>
      <p class="muted small dm-draw-help">Tap the plan to add points along the transect, from one end to the other (A to B). Tap on or near a ${N.one} to put the line through it. The section below follows the line as you draw.</p>
      <div class="dm-plan"></div>
      <div class="row wrap dm-controls">
        <button type="button" class="btn" data-dm-undo>↶ Undo point</button>
        <button type="button" class="btn" data-dm-clear>Clear line</button>
        <label class="dm-save-bit">Transect number <input data-dm="tno" type="text" maxlength="40" autocomplete="off" style="width:7em"></label>
        <button type="button" class="btn primary dm-save-bit" data-dm-save>Save transect</button>
        <button type="button" class="btn" data-dm-cancel>Cancel</button>
      </div>
      <p class="small dm-draw-msg" role="status"></p>
    </div>
    <div class="dm-scroll"></div>
    <div class="dm-fence" hidden></div>
    <div class="dm-surface" hidden></div>
    <div class="dm-viewer" hidden></div>
    <p class="muted dm-note"></p>`;
  const $scroll = $box.querySelector('.dm-scroll'), $note = $box.querySelector('.dm-note'), $fence = $box.querySelector('.dm-fence'), $surface = $box.querySelector('.dm-surface'), $viewer = $box.querySelector('.dm-viewer');
  let svg = '', fence = null, surf = null, v3 = null;
  // the transect on show: the one being drawn (once it has two points), else the one picked
  const cur = () => (state.draw && state.draw.line.length > 1 ? { fid: state.draw.fid, label: state.draw.tno || 'New transect', coords: state.draw.line } : state.draw?.fid != null ? null : state.t);
  const draw = () => {
    if (state.mode === 'fence') return drawFence();
    if (state.mode === 'surface') return drawSurface();
    if (state.mode === 'viewer') return drawViewer();
    const t = state.draw && state.draw.line.length < 2 ? null : cur();
    if (!t) {
      svg = '';
      $scroll.innerHTML = `<p class="muted" style="padding:.75rem">${state.draw ? 'Tap at least two points on the plan to see the section along your line.' : 'No transects yet. Tap <strong>✎ Draw a transect</strong> to draw one on the plan, or draw it in the <strong>borehole_transects</strong> layer in QGIS or QField.'}</p>`;
      $note.textContent = ''; $box.querySelector('[data-dm-svg]').disabled = true;
      return;
    }
    const model = onTransect(t, boreholes, { buffer: state.buffer, noun: N, depthOnly });
    svg = depositModelSVG(t, model, { joinBy: state.joinBy, prefix: `dm${t.fid ?? 'x'}`, water: water.on ? water.level : null }) || '';
    $scroll.innerHTML = svg || `<p class="muted">No ${N.one} on transect ${esc(t.label)} can be drawn yet${model.missing.length ? `: ${esc(model.missing.map((m) => `${m.label} (${m.why})`).join(', '))}` : '. None is within the search width of the line, and none names it.'}</p>`;
    $note.textContent = svg ? `Tap a ${N.one} to open its log.${depthOnly ? ` Drawn in depth below ground: no ${N.one} has a ground level (m OD), so the ground is drawn flat.` : ''}${state.draw ? ' Not saved yet: this is the line you are drawing.' : ''}` : '';
    $box.querySelector('[data-dm-svg]').disabled = !svg;
  };

  // ---- Drawing a transect: tap points on a plan of the boreholes, then save it to the GIS layer
  const $draw = $box.querySelector('.dm-draw'), $plan = $box.querySelector('.dm-plan'), $msg = $box.querySelector('.dm-draw-msg');
  const $tsel = $box.querySelector('[data-dm="t"]'), $tno = $box.querySelector('[data-dm="tno"]');
  let plan = null;
  const nextNo = () => `T${Math.max(0, ...transects.map((t) => Number((/^T\s*(\d+)$/i.exec(t.label) || [])[1]) || 0)) + 1}`;
  const fillPicker = () => {
    $tsel.innerHTML = transects.map((t, i) => `<option value="${i}"${t === state.t ? ' selected' : ''}>${esc(t.label)}</option>`).join('');
    $box.querySelector('.dm-tpick').hidden = !transects.length || state.mode !== 'section';
    const saved = !!saveTransect && !!state.t && state.t.fid != null && !state.draw && state.mode === 'section';
    $box.querySelector('[data-dm-redraw]').hidden = !saved;
    $box.querySelector('[data-dm-del]').hidden = !saved;
    $box.querySelector('[data-dm-draw]').hidden = !!state.draw || state.mode !== 'section';
  };
  const drawPlan = () => {
    plan = transectPlanSVG(boreholes, transects, { line: state.draw?.line || [], selected: state.draw?.fid ?? null, width: Math.max(300, Math.round($box.clientWidth || 900)) });
    $plan.innerHTML = plan?.svg || '';
  };
  const say = (text, bad = false) => { $msg.textContent = text; $msg.classList.toggle('bh-warn', bad); };
  const startDraw = (redraw = false) => {
    state.draw = redraw && state.t ? { action: 'update', fid: state.t.fid, line: state.t.coords.map((c) => [...c]), tno: state.t.label } : { action: 'add', fid: null, line: [], tno: nextNo() };
    $tno.value = state.draw.tno;
    $box.querySelectorAll('.dm-save-bit').forEach((el) => { el.hidden = !saveTransect; });
    say(saveTransect ? '' : 'You can draw a line to see the section along it, but it can’t be saved from here.');
    $draw.hidden = false; drawPlan(); fillPicker(); draw();
  };
  const endDraw = () => { state.draw = null; $draw.hidden = true; say(''); fillPicker(); draw(); };
  const changed = () => { // the transects changed: the other views pick them up next time
    transects = transectsIn(C);
    surf = null;
  };
  $box.querySelector('[data-dm-draw]').onclick = () => startDraw(false);
  $box.querySelector('[data-dm-redraw]').onclick = () => startDraw(true);
  $box.querySelector('[data-dm-cancel]').onclick = endDraw;
  $box.querySelector('[data-dm-undo]').onclick = () => { if (state.draw?.line.length) { state.draw.line.pop(); drawPlan(); draw(); } };
  $box.querySelector('[data-dm-clear]').onclick = () => { if (state.draw) { state.draw.line = []; drawPlan(); draw(); } };
  $plan.addEventListener('click', (e) => {
    const el = $plan.querySelector('svg');
    if (!el || !plan || !state.draw) return;
    const r = el.getBoundingClientRect(), sc = plan.width / r.width;
    const sx = (e.clientX - r.left) * sc, sy = (e.clientY - r.top) * (plan.height / r.height);
    const b = plan.snap(sx, sy, 16 * sc);
    state.draw.line.push(b ? [b.e, b.n] : plan.toGrid(sx, sy));
    drawPlan(); draw();
  });
  const keep = (feat, gone = null) => { // the phone's / web map's copy of the layer follows the save
    C.layers ||= {};
    const list = (C.layers.borehole_transects ||= []);
    const at = list.findIndex((f) => String(f.props?.fid) === String(feat?.props?.fid ?? gone));
    if (gone != null) { if (at >= 0) list.splice(at, 1); } else if (at >= 0) list[at] = feat; else list.push(feat);
    changed();
  };
  $box.querySelector('[data-dm-save]').onclick = async (e) => {
    const d = state.draw;
    if (!d || !saveTransect) return;
    d.tno = $tno.value.trim();
    if (d.line.length < 2) return say('Tap at least two points on the plan first.', true);
    if (!d.tno) return say('Give the transect a number, e.g. T1.', true);
    if (transects.some((t) => t.fid !== d.fid && t.label.toLowerCase() === d.tno.toLowerCase())) return say(`There is already a transect ${d.tno}: pick another number.`, true);
    e.target.disabled = true; say('Saving…');
    try {
      const feat = await saveTransect(d.action, { fid: d.fid, transectNo: d.tno, coords: d.line });
      keep(feat);
      state.t = transects.find((t) => String(t.fid) === String(feat?.props?.fid)) || state.t;
      endDraw();
      $note.textContent = `Saved transect ${state.t?.label || d.tno}: it is on the borehole_transects layer now, in QGIS and QField too. Tap a ${N.one} to open its log.`;
    } catch (err) { say(err.message || String(err), true); }
    e.target.disabled = false;
  };
  let delArmed = 0;
  $box.querySelector('[data-dm-del]').onclick = async (e) => {
    const t = state.t;
    if (!t || t.fid == null || !saveTransect) return;
    if (Date.now() - delArmed > 4000) { delArmed = Date.now(); e.target.textContent = `Tap again to delete ${t.label}`; setTimeout(() => { e.target.textContent = 'Delete transect'; }, 4000); return; }
    delArmed = 0; e.target.disabled = true;
    try {
      await saveTransect('delete', { fid: t.fid });
      keep(null, t.fid);
      state.t = transects[0] || null;
      fillPicker(); draw();
      $note.textContent = `Deleted transect ${t.label}.`;
    } catch (err) { $note.textContent = err.message || String(err); }
    e.target.disabled = false; e.target.textContent = 'Delete transect';
  };
  $box.addEventListener('change', (e) => {
    const k = e.target.dataset.dm;
    if (k === 't') { state.t = transects[Number(e.target.value)]; fillPicker(); }
    else if (k === 'tno') { if (state.draw) state.draw.tno = e.target.value.trim(); }
    else if (k === 'joinBy') state.joinBy = e.target.value;
    else if (k === 'buffer') state.buffer = Math.max(1, Number(e.target.value) || 25);
    else if (k === 'mode') { state.mode = e.target.value; showMode(); }
    else if (k === 've') { fence?.setVe(e.target.value); return; }
    else if (k === 'waterOn') { water.on = e.target.checked; syncWater(); }
    else if (k === 'water') return;
    else return;
    draw();
  });
  // The 3D fence diagram: all transects at once, turnable
  const showMode = () => {
    const f = state.mode === 'fence', sf = state.mode === 'surface', v = state.mode === 'viewer';
    $box.querySelectorAll('.dm-2d').forEach((el) => { el.hidden = f || sf || v; });
    $box.querySelectorAll('.dm-3d').forEach((el) => { el.hidden = !f; });
    $box.querySelectorAll('.dm-not-sf').forEach((el) => { el.hidden = sf || v; });
    $scroll.hidden = f || sf || v; $fence.hidden = !f; $surface.hidden = !sf; $viewer.hidden = !v;
    $box.querySelectorAll('.dm-wl').forEach((el) => { el.hidden = f || v; }); // the 3D viewer has its own slider, sharing this level
    $draw.hidden = !state.draw || f || sf || v;
    fillPicker();
    syncWater();
  };
  // The water level on the 2D sections: from the lowest borehole base to just above the highest ground
  const $wl = $box.querySelector('[data-dm="water"]'), $wlOn = $box.querySelector('[data-dm="waterOn"]'), $wlOut = $box.querySelector('.dm-wl-out');
  function syncWater() {
    const cols = scene().columns;
    if (cols.length) {
      const lo = Math.min(...cols.map((b) => b.gl - b.end)), hi = Math.max(...cols.map((b) => b.gl)) + 0.2;
      $wl.min = lo.toFixed(2); $wl.max = hi.toFixed(2);
      if (water.level == null || water.level < lo || water.level > hi) {
        const strikes = cols.filter((b) => b.waterStrike != null).map((b) => b.gl - b.waterStrike);
        water.level = +(strikes.length ? strikes.reduce((a, z) => a + z, 0) / strikes.length : lo + (hi - lo) * 0.6).toFixed(2);
      }
    }
    $wlOn.checked = water.on; $wl.disabled = !water.on;
    if (water.level != null) $wl.value = String(water.level);
    $wlOut.textContent = water.on && water.level != null ? `${m2(water.level)} m OD` : '';
  }
  $wl.addEventListener('input', () => {
    water.level = Number($wl.value); syncWater();
    if (state.mode === 'section') draw(); else if (state.mode === 'surface') surf?.section();
  });
  // The 3D viewer (WebGL): boreholes, panels and modelled surfaces, with layers and a water level (js/viewer3d.js)
  function drawViewer() {
    if (!v3) v3 = viewer3d($viewer, { scene, joinBy: () => state.joinBy, colour: (l) => lithOf(l).fill, open, download, name, water });
    v3.draw();
    const m = scene().missing;
    $note.textContent = `Drag to turn it, pinch or scroll to zoom, two fingers (or right-drag) to move it. Tap a borehole to open its log. Tick layers on and off to strip the model back. The surfaces are modelled between boreholes (straight lines between neighbours, only inside the area they cover); the panels and columns are as logged.${m.length ? ` Not drawn: ${m.map((x) => `${x.label} (${x.why})`).join(', ')}.` : ''}`;
  }
  // Modelled surfaces: contour maps between the boreholes, and sections drawn anywhere (js/surfaces.js)
  const usable = () => fenceScene(transects, boreholes, { joinBy: state.joinBy, buffer: state.buffer, noun: N, depthOnly }).columns;
  function drawSurface() {
    if (!surf) surf = surfacePanel($surface, { boreholes: usable, transects, joinBy: () => state.joinBy, buffer: () => state.buffer, colour: (l) => lithOf(l).fill, open, download, name, water: () => (water.on ? water.level : null) });
    surf.draw();
    const m = scene().missing;
    $note.textContent = `Surfaces are modelled by straight lines between neighbouring boreholes (a TIN), only inside the area the boreholes cover, and fade with distance from the nearest borehole. Units are matched by ${state.joinBy === 'lith' ? 'lithology' : 'unit name'}. Where a unit is missing but a unit below it was reached, its thickness counts as 0. A model is only as good as the spread of boreholes: check it against the logs.${m.length ? ` Not used: ${m.map((x) => `${x.label} (${x.why})`).join(', ')}.` : ''}`;
  }
  const scene = () => fenceScene(transects, boreholes, { joinBy: state.joinBy, buffer: state.buffer, noun: N, depthOnly });
  function drawFence() {
    if (!fence) fence = fenceView($fence, { scene, colour: (l) => lithOf(l).fill, open, title: `${name}: 3D fence diagram${columns ? ` of the ${N.many}` : ''}` });
    fence.draw();
    const m = scene().missing;
    $note.textContent = `Drag to turn it, scroll or pinch to zoom (arrow keys also turn it). Tap a ${N.one} to open its log. Panels join the same ${state.joinBy === 'lith' ? 'lithology' : columns ? 'deposit' : 'unit name'} in neighbouring ${N.many} on a transect; nothing is drawn between transects.${depthOnly ? ` Drawn in depth below ground: no ${N.one} has a ground level.` : ''}${m.length ? ` Not drawn: ${m.map((x) => `${x.label} (${x.why})`).join(', ')}.` : ''}`;
    $box.querySelector('[data-dm-svg]').disabled = false;
  }
  $box.querySelector('[data-dm-glb]').onclick = () => {
    const sc = scene();
    if (sc.columns.length) download(`${String(name).replace(/[^\w-]+/g, '_')}_${columns ? 'test_pit' : 'borehole'}_model.glb`, fenceGLB(sc, sc.columns, { colour: (l) => lithOf(l).fill, joinBy: state.joinBy, ve: Number($box.querySelector('[data-dm="ve"]').value) || 0, site: name }));
  };
  $box.querySelector('[data-dm-reset]').onclick = () => fence?.reset();
  $box.querySelector('[data-dm-plan]').onclick = () => fence?.plan();
  $box.querySelector('[data-dm-svg]').onclick = () => (state.mode === 'fence'
    ? download(`${String(name).replace(/[^\w-]+/g, '_')}_fence_diagram.svg`, fence?.svg() || '')
    : svg && download(`${String(name).replace(/[^\w-]+/g, '_')}_transect_${(cur()?.label || 'new').replace(/[^\w-]+/g, '_')}_deposit_model.svg`, svg));
  const go = (e) => { const g = e.target.closest('.bh-col'); if (g) open(g.dataset.id); };
  $scroll.addEventListener('click', go);
  $scroll.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(e); });
  $box.querySelectorAll('[data-dm="mode"] option').forEach((o) => { if (!modes.includes(o.value)) o.remove(); });
  if (columns) { // test pits: join by deposit (topsoil, subsoil, natural…) or by the material
    const j = $box.querySelector('[data-dm="joinBy"]');
    j.options[0].textContent = 'Deposit'; j.options[1].textContent = 'Material (sand, clay…)';
  }
  $box.querySelector('[data-dm="mode"]').value = state.mode;
  showMode();
  if (depthOnly) $box.querySelectorAll('.dm-wl').forEach((el) => { el.remove(); });
  if (!transects.length && state.mode === 'section') startDraw(false); // nothing to show yet: start with drawing one
  else draw();
  let pw = 0; // keep the plan the width of the panel
  new ResizeObserver(() => { const w = Math.round($box.clientWidth); if (state.draw && w && Math.abs(w - pw) > 20) { pw = w; drawPlan(); } }).observe($box);
  return { dispose: () => v3?.dispose() };
}
