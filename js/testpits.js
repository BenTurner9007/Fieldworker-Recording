// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Test pitting: the test pit log (layers from the top down, each with its own context number,
// optionally dug in 10 cm spits), quick finds counts and weights on each row, the pit's section
// drawing, its To-finish list, and the summary of every pit on the Test pits register.
// Used by the phone app (js/app.js) and the web map (js/webgis.js). No DOM needed except logEditor().
// Depths are in centimetres below the ground surface.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));

// ---- Word lists ------------------------------------------------------------------------------
export const TP_DEPOSITS = ['Turf / topsoil', 'Ploughsoil', 'Subsoil', 'Made ground / rubble', 'Layer', 'Fill of a feature', 'Natural', 'Other'];
export const TP_STOPS = ['Natural reached', 'Natural reached and dug into', 'Depth limit reached (1.2 m)', 'Obstruction (stone, roots, services)',
  'Archaeology found: left in situ', 'Water', 'Out of time', 'Other'];
export const TP_SIEVING = ['All spoil sieved', 'Part of the spoil sieved', 'Hand-sorted, not sieved'];
// [key, label]: the finds counted on each row
export const TP_MATERIALS = [['pottery', 'Pottery'], ['cbm', 'CBM (brick and tile)'], ['flint', 'Worked flint'], ['burnt', 'Burnt flint / stone'],
  ['bone', 'Animal bone'], ['shell', 'Shell'], ['glass', 'Glass'], ['metal', 'Metal'], ['pipe', 'Clay pipe'], ['slag', 'Slag'], ['other', 'Other']];
const SHORT = { pottery: 'pottery', cbm: 'CBM', flint: 'flint', burnt: 'burnt flint', bone: 'bone', shell: 'shell', glass: 'glass', metal: 'metal', pipe: 'clay pipe', slag: 'slag', other: 'other' };
const COLOURS = { 'Turf / topsoil': '#6b4f2a', Ploughsoil: '#8a6a3f', Subsoil: '#b08a55', 'Made ground / rubble': '#9ca3af', Layer: '#a3825a',
  'Fill of a feature': '#7c5a3a', Natural: '#d9b26f', Other: '#cbb89a' };

// ---- The log ---------------------------------------------------------------------------------
/** A row's context number as written, no brackets */
export const ctxNo = (u) => String(u?.ctx ?? '').trim().replace(/^[[(]\s*|\s*[\])]$/g, '').trim();
/** A row's name: "(301)" or "(301) spit 2" */
export const rowName = (u, i) => (ctxNo(u) ? `(${ctxNo(u)})${num(u.spit) ? ` spit ${num(u.spit)}` : ''}` : `row ${i + 1}`);
/** The rows with usable depths, top to bottom */
export function rows(log) {
  return (Array.isArray(log) ? log : []).map((u, idx) => ({ ...u, idx, top: num(u.top), base: num(u.base) }))
    .filter((u) => u.top != null && u.base != null && u.base > u.top).sort((a, b) => a.top - b.top);
}
/** Finds on one row: [[key, label, n, g]] for the materials with any */
export const rowFinds = (u) => TP_MATERIALS.map(([k, l]) => [k, l, num(u?.finds?.[k]?.n) || 0, num(u?.finds?.[k]?.g) || 0]).filter(([, , n, g]) => n || g);
/** Finds in a whole pit (or several): { key: { n, g } } */
export function findTotals(pits) {
  const out = Object.fromEntries(TP_MATERIALS.map(([k]) => [k, { n: 0, g: 0 }]));
  for (const r of [].concat(pits)) for (const u of Array.isArray(r?.log) ? r.log : []) for (const [k, , n, g] of rowFinds(u)) { out[k].n += n; out[k].g += g; }
  return out;
}
const findsText = (t) => TP_MATERIALS.filter(([k]) => t[k].n || t[k].g).map(([k]) => `${t[k].n || ''}${t[k].n ? ' ' : ''}${SHORT[k]}${t[k].g ? ` (${Math.round(t[k].g)} g)` : ''}`).join(', ');
const rowFindsText = (u) => { const t = Object.fromEntries(TP_MATERIALS.map(([k]) => [k, { n: num(u?.finds?.[k]?.n) || 0, g: num(u?.finds?.[k]?.g) || 0 }])); return findsText(t); };
/** The depth the natural was reached at (top of the first Natural row), or null */
export const naturalAt = (r) => rows(r.log).find((u) => u.deposit === 'Natural')?.top ?? null;
/** The pit's depth: its final depth, else the base of its last row */
export const depthOf = (r) => num(r.finalDepth) ?? Math.max(0, ...rows(r.log).map((u) => u.base));

/** The pit's To-finish list (the record's `check`) */
export function logIssues(r) {
  const log = Array.isArray(r.log) ? r.log : [];
  const out = [];
  const add = (text, short, key = 'log') => out.push({ text, short, key });
  if (!r.location) add('No position: take a GPS position or place it on the site plan', 'position', 'location');
  if (!log.length) add('No layers logged yet', 'log');
  log.forEach((u, i) => {
    const t = num(u.top), b = num(u.base), at = t != null && b != null ? `${t}–${b} cm` : rowName(u, i);
    if (t == null || b == null) add(`${rowName(u, i)} needs a top and base depth`, 'depths');
    else if (b <= t) add(`${at}: the base must be deeper than the top`, 'depths');
    if (!ctxNo(u)) add(`${at} has no context number`, 'context numbers');
    if (!u.deposit) add(`${rowName(u, i)}: what is it? (deposit)`, 'deposit');
    if (String(u.desc || '').trim().length < 8 && !log.some((x, j) => j < i && ctxNo(x) && ctxNo(x) === ctxNo(u) && String(x.desc || '').trim().length >= 8)) add(`${rowName(u, i)} has no description`, 'description');
    if (r.sieving === 'Part of the spoil sieved' && num(u.sieved) == null) add(`${rowName(u, i)}: how much was sieved (%)?`, 'sieved %');
  });
  const keys = log.map((u) => `${ctxNo(u).toLowerCase()}|${num(u.spit) ?? ''}`).filter((k) => !k.startsWith('|'));
  const twice = [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];
  if (twice.length) add(`Used twice: ${twice.map((k) => { const [c, s] = k.split('|'); return `(${c})${s ? ` spit ${s}` : ''}`; }).join(', ')}`, 'context numbers');
  const us = rows(log);
  for (let i = 1; i < us.length; i++) {
    const gap = us[i].top - us[i - 1].base;
    if (Math.abs(gap) > 0.5) add(`${gap > 0 ? 'Gap' : 'Overlap'} between ${us[i - 1].base} cm and ${us[i].top} cm`, 'depths');
  }
  if (us.length && us[0].top > 0.5) add(`The log starts at ${us[0].top} cm, not at the ground surface`, 'depths');
  if (!r.stopped) add('Why did it stop? (natural, depth limit…)', 'why it stopped', 'stopped');
  if (/^Natural/.test(r.stopped || '') && us.length && !us.some((u) => u.deposit === 'Natural')) add('Stopped at the natural: log the natural as the last layer', 'natural', 'log');
  if (num(r.finalDepth) != null && us.length && num(r.finalDepth) < us[us.length - 1].base - 0.5) add('The final depth is less than the base of the last layer', 'final depth', 'finalDepth');
  if (!r.sieving) add('Was the spoil sieved?', 'sieving', 'sieving');
  return out;
}

/** One line for the register list, e.g. "1 × 1 m — 65 cm — natural at 48 cm — 12 pottery, 3 CBM" */
export function logSummary(r) {
  const d = depthOf(r), nat = naturalAt(r);
  const size = num(r.length) && num(r.width) ? `${num(r.length)} × ${num(r.width)} m` : '';
  return [size, d && `${d} cm deep`, nat != null && `natural at ${nat} cm`, findsText(findTotals(r)) || (rows(r.log).length ? 'no finds' : ''), r.backfilled && 'backfilled']
    .filter(Boolean).join(' — ');
}

/** The context numbers used on a project's other test pits: Map of number (lower case) → where, e.g. "TP2" */
export function contextNumbersIn(records, exceptId) {
  const used = new Map();
  for (const r of records || []) {
    if (r.id === exceptId || r.deleted || r.type !== 'testpit') continue;
    for (const u of Array.isArray(r.log) ? r.log : []) { const n = ctxNo(u).toLowerCase(); if (n && !used.has(n)) used.set(n, `TP${r.number}`); }
  }
  return used;
}

// ---- Context sheets ---------------------------------------------------------------------------
const CTX_INTERP = { 'Turf / topsoil': 'Topsoil', Ploughsoil: 'Ploughsoil', Subsoil: 'Subsoil', 'Made ground / rubble': 'Made ground', Natural: 'Natural' };
/** The pit's contexts in log order, each with its rows (a layer dug in spits has several) */
export function contextsOf(log) {
  const out = [];
  (Array.isArray(log) ? log : []).forEach((u, i) => {
    const n = ctxNo(u);
    if (!n) return;
    let c = out.find((x) => x.number.toLowerCase() === n.toLowerCase());
    if (!c) out.push(c = { number: n, rows: [], first: i });
    c.rows.push(u);
  });
  return out;
}
/**
 * A context sheet for each context in the pit's log that has none yet (have: Set of numbers, lower case),
 * filled in from the log: type, interpretation (topsoil, subsoil, natural…), description, Munsell,
 * thickness, the spits it was dug in, and ABOVE / BELOW the contexts next to it in the pit.
 */
export function contextSheetsFrom(pit, have = new Set()) {
  const cs = contextsOf(pit.log);
  return cs.map((c, i) => {
    if (have.has(c.number.toLowerCase())) return null;
    const tops = c.rows.map((u) => num(u.top)).filter((v) => v != null), bases = c.rows.map((u) => num(u.base)).filter((v) => v != null);
    const top = tops.length ? Math.min(...tops) : null, base = bases.length ? Math.max(...bases) : null;
    const dep = c.rows.find((u) => u.deposit)?.deposit || '';
    const descs = [...new Set(c.rows.map((u) => String(u.desc || '').trim()).filter(Boolean))];
    const spits = c.rows.filter((u) => num(u.spit)).length;
    const where = top != null && base != null ? `${top}–${base} cm below ground` : '';
    const rels = [];
    if (cs[i - 1]) rels.push({ rel: 'below', target: cs[i - 1].number });
    if (cs[i + 1]) rels.push({ rel: 'above', target: cs[i + 1].number });
    const finds = findsText(findTotals({ log: c.rows }));
    return {
      number: /^\d+$/.test(c.number) ? Number(c.number) : c.number,
      testPit: String(pit.number ?? ''),
      contextType: dep === 'Fill of a feature' ? 'Fill' : 'Layer',
      interpretation: CTX_INTERP[dep] || '',
      confidence: CTX_INTERP[dep] ? 'Certain' : '',
      description: [descs.map((d) => (/[.!?]$/.test(d) ? d : `${d}.`)).join(' '), where && `In TP${pit.number ?? ''}, ${where}${spits > 1 ? `, dug in ${spits} spits` : ''}.`].filter(Boolean).join(' '),
      munsell: c.rows.find((u) => u.munsell)?.munsell || '',
      depth: top != null && base != null ? Math.round(base - top) / 100 : '',
      length: num(pit.length) ?? '', width: num(pit.width) ?? '',
      excavationMethod: 'Hand — 100%',
      datingEvidence: finds ? `Finds: ${finds}` : '',
      relationships: rels,
      recorder: pit.recorder || '', date: pit.date || '',
      notes: `Made from the TP${pit.number ?? ''} log`,
    };
  }).filter(Boolean);
}

// ---- Finds bag labels -----------------------------------------------------------------------
/** One bag per context and spit: [{ site, pit, ctx, spit, depth, date, finds }] in log order */
export function bagsOf(pit, site = '') {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(pit.date || '') ? pit.date.split('-').reverse().join('/') : pit.date || '';
  return (Array.isArray(pit.log) ? pit.log : []).map((u) => ({
    site, pit: pit.number != null && pit.number !== '' ? `TP${pit.number}` : '', ctx: ctxNo(u) ? `(${ctxNo(u)})` : '', spit: num(u.spit) ? `Spit ${num(u.spit)}` : '',
    depth: num(u.top) != null && num(u.base) != null ? `${num(u.top)}–${num(u.base)} cm` : '', date: day,
    finds: rowFinds(u).map(([k]) => SHORT[k]).join(', '),
  }));
}
/** The labelling guide on the test pit form: a picture of each bag with what to write on its strips */
export function bagGuideHTML(pit, site = '') {
  const bags = bagsOf(pit, site);
  const v = (x, what) => (x ? `<span class="bag-v">${esc(x)}</span>` : what ? `<span class="bag-v missing">${esc(what)}?</span>` : '<span></span>');
  if (!bags.length) return '<p class="muted">Add the layers to the log: a bag label for each context and spit shows here.</p>';
  return `<p class="small">One bag for each context, and for each spit when the layer is dug in spits. Write on the white strips as shown. Small finds go in their own bag with the find number (Finds register).</p>
    <div class="tp-bags-list">${bags.map((b) => `<figure class="tp-bag"><div class="bag">
      <div class="bag-seal"></div>
      <div class="bag-strip">${v(b.site, 'site code')}${v(b.pit, 'TP no.')}</div>
      <div class="bag-strip">${v(b.ctx, 'context')}${v(b.spit, '')}</div>
      <div class="bag-strip">${v(b.depth, 'depths')}${v(b.date, 'date')}</div>
    </div><figcaption>${esc([b.ctx, b.spit && b.spit.toLowerCase()].filter(Boolean).join(' ') || 'Row')}${b.finds ? `: ${esc(b.finds)}` : ': no finds counted yet'}</figcaption></figure>`).join('')}</div>`;
}
/** A printable sheet of bag labels for every pit (A4, cut out or copy onto the bags) */
export function labelsPrintHTML(pits, site = '') {
  const live = pits.filter((r) => !r.deleted).sort((a, b) => (parseFloat(a.number) || 0) - (parseFloat(b.number) || 0));
  const bags = live.flatMap((p) => bagsOf(p, site));
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(site)} test pit bag labels</title>
<style>body{font:14px system-ui,sans-serif;margin:12mm}h1{font-size:16px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:4mm}
.l{border:1px dashed #555;padding:3mm 4mm;break-inside:avoid;font:700 15px/1.35 system-ui,sans-serif;text-transform:uppercase}
.l small{display:block;font:400 11px system-ui,sans-serif;text-transform:none;color:#444}.r{display:flex;justify-content:space-between;gap:3mm}
.print{margin:0 0 4mm}@media print{.print,.hint{display:none}body{margin:8mm}}</style></head><body>
<h1>${esc(site)}: finds bag labels, by test pit, context and spit (${bags.length})</h1>
<p class="hint">One label per bag. Print, cut out and put in the bag, or copy onto the bag.</p><button class="print">Print</button>
<div class="grid">${bags.map((b) => `<div class="l"><div class="r"><span>${esc(b.site)}</span><span>${esc(b.pit)}</span></div>
<div class="r"><span>${esc(b.ctx || '( )')}</span><span>${esc(b.spit)}</span></div><div class="r"><span>${esc(b.depth)}</span><span>${esc(b.date)}</span></div>
${b.finds ? `<small>${esc(b.finds)}</small>` : ''}</div>`).join('')}</div></body></html>`;
}

// ---- Deposit model and fence diagram (drawn by js/boreholes.js) --------------------------------
export const NOUN = { one: 'test pit', many: 'test pits', units: 'layers', noPos: 'no position (take a GPS position or place it on the site plan)' };
const DEPOSIT_LITH = { 'Turf / topsoil': 'Topsoil', Ploughsoil: 'Topsoil', Subsoil: 'Subsoil', 'Made ground / rubble': 'Made ground' };
// The material of a natural, layer or fill, from the words of its description
const LITH_WORDS = [[/peat/, 'Peat'], [/chalk/, 'Chalk'], [/sandy gravel/, 'Sandy gravel'], [/gravelly sand/, 'Gravelly sand'], [/gravel/, 'Gravel'],
  [/silty clay/, 'Silty clay'], [/clayey silt/, 'Clayey silt'], [/sandy silt/, 'Sandy silt'], [/silty sand/, 'Silty sand'], [/clay/, 'Clay'],
  [/sand/, 'Sand'], [/silt/, 'Silt'], [/colluvi/, 'Colluvium'], [/bedrock|limestone|sandstone|mudstone|ironstone/, 'Bedrock'], [/rubble|brick|made ground/, 'Made ground']];
export const lithFor = (deposit, desc) => DEPOSIT_LITH[deposit] || LITH_WORDS.find(([re]) => re.test(String(desc || '').toLowerCase()))?.[1] || 'Other';
/**
 * Each test pit as a column for the deposit model and fence diagram: its contexts top to bottom in metres
 * (the spits of a layer joined into one unit), joined between pits by deposit (topsoil, subsoil, natural…).
 * With no ground levels at all, every pit hangs from 0 and the sections are drawn in depth below ground.
 */
export function columnsOf(pits) {
  const live = pits.filter((r) => !r.deleted && r.type === 'testpit');
  const depthOnly = !live.some((r) => num(r.groundLevel) != null);
  const columns = live.map((r) => {
    const us = contextsOf(r.log).map((c) => {
      const tops = c.rows.map((u) => num(u.top)).filter((v) => v != null), bases = c.rows.map((u) => num(u.base)).filter((v) => v != null);
      if (!tops.length || !bases.length) return null;
      const dep = c.rows.find((u) => u.deposit)?.deposit || '', desc = c.rows.map((u) => u.desc).filter(Boolean).join('; ');
      return { top: Math.min(...tops) / 100, base: Math.max(...bases) / 100, unit: dep === 'Turf / topsoil' ? 'Topsoil' : dep, lith: lithFor(dep, desc), desc, ctx: c.number,
        munsell: c.rows.find((u) => u.munsell)?.munsell || '' };
    }).filter((u) => u && u.base > u.top).sort((a, b) => a.top - b.top);
    const fd = num(r.finalDepth);
    return { id: r.id, number: r.number, label: `TP${r.number}`, record: r,
      e: num(r.location?.easting), n: num(r.location?.northing),
      gl: depthOnly ? 0 : num(r.groundLevel), glFrom: null, onSurvey: false, planNote: '',
      units: us, samples: [], finalDepth: fd != null ? fd / 100 : null, waterStrike: null, transect: '' };
  });
  return { columns, depthOnly };
}

// ---- The section drawing ---------------------------------------------------------------------
/** The pit's section: its rows as a column, depth (cm) down the side, spit lines dashed, finds counts beside each row. */
export function sectionSVG(r, { prefix = 'tps', height = 300 } = {}) {
  const us = rows(r.log);
  if (!us.length) return '';
  const deep = Math.max(depthOf(r), us[us.length - 1].base, 10);
  const top = 14, left = 40, colW = 70, W = 330, H = height;
  const y = (cm) => top + (cm / deep) * (H - top - 18);
  const tick = deep > 150 ? 50 : deep > 60 ? 20 : 10;
  let s = '';
  for (let cm = 0; cm <= deep + 0.1; cm += tick) s += `<line x1="${left - 4}" x2="${left}" y1="${y(cm)}" y2="${y(cm)}" stroke="#555"/><text x="${left - 7}" y="${y(cm) + 4}" text-anchor="end" font-size="10">${cm}</text>`;
  let prevCtx = null;
  for (const u of us) {
    const c = COLOURS[u.deposit] || COLOURS.Other, same = prevCtx != null && ctxNo(u) === prevCtx;
    s += `<rect x="${left}" y="${y(u.top)}" width="${colW}" height="${Math.max(1, y(u.base) - y(u.top))}" fill="${c}" stroke="#333" stroke-width="${same ? 0 : 1}"/>`;
    if (same) s += `<line x1="${left}" x2="${left + colW}" y1="${y(u.top)}" y2="${y(u.top)}" stroke="#333" stroke-dasharray="4 3"/>`;
    const mid = (y(u.top) + y(u.base)) / 2 + 4;
    if (!same || num(u.spit)) s += `<text x="${left + colW / 2}" y="${mid}" text-anchor="middle" font-size="10" fill="#fff" stroke="#000" stroke-width=".3">${esc(same ? `s${num(u.spit)}` : `(${ctxNo(u)})`)}</text>`;
    const f = rowFindsText(u);
    if (f) s += `<text x="${left + colW + 6}" y="${mid}" font-size="10">${esc(f.length > 42 ? f.slice(0, 41) + '…' : f)}</text>`;
    prevCtx = ctxNo(u);
  }
  const nat = naturalAt(r);
  if (nat != null) s += `<text x="${left + colW + 6}" y="${y(nat) - 2}" font-size="9" fill="#92400e">▲ natural ${nat} cm</text>`;
  return `<svg class="tp-section" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Section of the test pit: ${us.length} rows, ${deep} cm deep">
    <title>Test pit section, depth in cm below ground</title><text x="${left - 7}" y="9" text-anchor="end" font-size="9">cm</text>${s}</svg>`;
}

// ---- The log field (phone form and web map) --------------------------------------------------
export function logFieldHTML(f, value) {
  return `<fieldset class="field wide tp-log" data-key="${f.key}"><legend>${esc(f.label)}</legend>
    <input type="hidden" id="f-${f.key}" name="${f.key}" value="${esc(JSON.stringify(Array.isArray(value) ? value : []))}">
    <small class="help">One row per layer, from the top down, depths in cm below ground. Each layer gets its own context number. Digging a layer in 10 cm spits? Use <strong>＋ Next spit</strong>: the spit keeps the layer's context number. Count and weigh the finds on each row.</small>
    <div class="tp-log-body"><ol class="tp-rows"></ol><div class="tp-section-wrap"></div></div>
    <div class="row wrap"><button type="button" class="btn" data-tp-add>＋ Add layer</button><button type="button" class="btn" data-tp-spit>＋ Next spit</button></div>
    <button type="button" class="btn tp-sheets-btn" data-tp-sheets hidden></button></fieldset>`;
}

/**
 * Make the log field work. taken: context numbers on the project's other pits (contextNumbersIn);
 * pitNo(): this pit's number, for suggesting context numbers (TP3 → 301, 302…); get(): the rest of the record.
 */
export function logEditor(form, { taken = new Map(), pitNo = () => '', get = () => ({}), site = '', sheets = null, makeSheets = null, openSheet = null } = {}) {
  const box = form.querySelector('.tp-log');
  if (!box) return;
  const $in = box.querySelector('input[type=hidden]'), $list = box.querySelector('.tp-rows'), $sec = box.querySelector('.tp-section-wrap');
  let log;
  try { log = JSON.parse($in.value || '[]'); } catch { log = []; }
  const opt = (list, v) => `<option value="">Choose…</option>${list.map((o) => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}`;
  const $bags = form.querySelector('.tp-bags'), $make = box.querySelector('[data-tp-sheets]');
  const sheetMap = () => (sheets ? sheets() : new Map());
  const pit = () => ({ ...get(), number: String(pitNo() || '').replace(/^tp/i, ''), log });
  // Context sheets still to make (one per context), shown on the button
  const missing = () => (sheets ? contextsOf(log).filter((c) => !sheetMap().has(c.number.toLowerCase())) : []);
  const sheetButton = () => { if (!$make) return; const m = missing(); $make.hidden = !makeSheets || !m.length; $make.textContent = `＋ Make the context sheet${m.length === 1 ? '' : 's'} for ${m.map((c) => `(${c.number})`).join(', ')}`; };
  const section = () => { $sec.innerHTML = sectionSVG({ ...get(), log }, { prefix: 'tpe' }); if ($bags) $bags.innerHTML = bagGuideHTML(pit(), site); sheetButton(); };
  const save = () => { $in.value = JSON.stringify(log); $in.dispatchEvent(new Event('change', { bubbles: true })); section(); };
  // A new layer's context number: the pit's hundreds (TP3 → 301), else on from the highest in use
  const nextCtx = () => {
    const used = new Set([...log.map(ctxNo), ...taken.keys()].map((n) => String(n).toLowerCase()));
    const mine = log.map((u) => parseInt(ctxNo(u), 10)).filter(Number.isFinite);
    const p = parseInt(String(pitNo() || '').replace(/\D/g, ''), 10);
    let n = mine.length ? Math.max(...mine) + 1 : Number.isFinite(p) && p > 0 ? p * 100 + 1 : 1;
    while (used.has(String(n))) n++;
    return String(n);
  };
  const head = (u, i) => {
    const c = ctxNo(u).toLowerCase(), on = c && taken.get(c);
    const first = c && log.findIndex((x) => ctxNo(x).toLowerCase() === c) === i, sh = first && sheets ? sheetMap().get(c) : null;
    return `<strong>${esc(rowName(u, i))}</strong>${u.deposit ? ` <span class="muted">${esc(u.deposit)}</span>` : ''}`
      + (on != null ? ` <span class="bh-warn">⚠ (${esc(ctxNo(u))}) is already used on ${esc(on)}</span>` : '')
      + (sh ? ` <button type="button" class="btn small linked" data-sheet="${esc(sh.id)}" title="Open the context sheet for (${esc(ctxNo(u))})">Context sheet ›</button>`
        : first && sheets && on == null ? ' <span class="tp-nosheet">no context sheet yet</span>' : '');
  };
  const findsSummary = (u) => { const t = rowFindsText(u); return t ? `Finds: ${esc(t)}` : 'Finds: none yet'; };
  const draw = () => {
    $list.innerHTML = log.map((u, i) => `<li class="bh-unit tp-row" data-i="${i}">
      <div class="bh-unit-head"><span class="bh-unit-name">${head(u, i)}</span>
        <span class="bh-unit-tools">
          <button type="button" class="btn small" data-move="-1" aria-label="Move row ${i + 1} up"${i ? '' : ' disabled'}>↑</button>
          <button type="button" class="btn small" data-move="1" aria-label="Move row ${i + 1} down"${i < log.length - 1 ? '' : ' disabled'}>↓</button>
          <button type="button" class="btn small danger" data-del aria-label="Remove row ${i + 1}">✕</button></span></div>
      <div class="bh-grid">
        <label>Context no.<input data-k="ctx" autocomplete="off" inputmode="numeric" value="${esc(ctxNo(u))}"></label>
        <label>Spit (optional)<input data-k="spit" type="number" min="1" step="1" inputmode="numeric" value="${esc(u.spit ?? '')}"></label>
        <label>Top (cm)<input data-k="top" type="number" step="1" min="0" inputmode="decimal" value="${esc(u.top)}"></label>
        <label>Base (cm)<input data-k="base" type="number" step="1" min="0" inputmode="decimal" value="${esc(u.base)}"></label>
        <label class="wide">Deposit<select data-k="deposit">${opt(TP_DEPOSITS, u.deposit)}</select></label>
        <label class="wide">Description<textarea data-k="desc" rows="2" placeholder="e.g. Mid greyish brown silty loam, friable, occasional small stones">${esc(u.desc)}</textarea></label>
        <label>Munsell<input data-k="munsell" autocomplete="off" placeholder="e.g. 10YR 4/2" value="${esc(u.munsell)}"></label>
        <label>Sieved (%)<input data-k="sieved" type="number" min="0" max="100" step="5" inputmode="numeric" value="${esc(u.sieved ?? '')}"></label>
      </div>
      <details class="tp-finds"${rowFinds(u).length ? ' open' : ''}><summary>${findsSummary(u)}</summary>
        <div class="tp-finds-grid"><span></span><span class="muted small">Count</span><span class="muted small">Weight (g)</span>
        ${TP_MATERIALS.map(([k, l]) => `<span>${esc(l)}</span>
          <input data-f="${k}" data-m="n" type="number" min="0" step="1" inputmode="numeric" aria-label="${esc(l)}: count" value="${esc(u.finds?.[k]?.n ?? '')}">
          <input data-f="${k}" data-m="g" type="number" min="0" step="1" inputmode="decimal" aria-label="${esc(l)}: weight in grams" value="${esc(u.finds?.[k]?.g ?? '')}">`).join('')}
        </div>
        <label class="tp-finds-note">Finds notes<input data-k="findsNote" autocomplete="off" placeholder="e.g. 1 sherd Roman greyware; SF3 from this spit" value="${esc(u.findsNote)}"></label>
      </details></li>`).join('');
    section();
  };
  $list.addEventListener('input', (e) => {
    const li = e.target.closest('[data-i]');
    if (!li) return;
    const u = log[li.dataset.i];
    if (e.target.dataset.f) {
      const v = e.target.value === '' ? '' : Number(e.target.value);
      u.finds ||= {};
      u.finds[e.target.dataset.f] = { ...(u.finds[e.target.dataset.f] || {}), [e.target.dataset.m]: v };
      li.querySelector('.tp-finds > summary').innerHTML = findsSummary(u);
    } else if (e.target.dataset.k) {
      u[e.target.dataset.k] = e.target.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value;
    } else return;
    save();
  });
  $list.addEventListener('change', (e) => {
    if (!e.target.dataset.k && !e.target.dataset.f) return;
    e.stopPropagation();
    const li = e.target.closest('[data-i]');
    if (li && ['ctx', 'spit', 'deposit'].includes(e.target.dataset.k)) li.querySelector('.bh-unit-name').innerHTML = head(log[li.dataset.i], Number(li.dataset.i));
  });
  $list.addEventListener('click', (e) => {
    const b = e.target.closest('button'), li = e.target.closest('[data-i]');
    if (b?.dataset.sheet) { if (!dirty || confirm('Leave the test pit without saving? Save it first to keep your changes.')) openSheet?.(b.dataset.sheet); return; }
    if (!b || !li || b.disabled) return;
    const i = Number(li.dataset.i);
    if (b.hasAttribute('data-del')) {
      const u = log[i];
      if ((u.desc || u.deposit || rowFinds(u).length) && !confirm(`Remove ${rowName(u, i)}?`)) return;
      log.splice(i, 1);
    } else if (b.dataset.move) {
      const j = i + Number(b.dataset.move);
      [log[i], log[j]] = [log[j], log[i]];
    }
    save(); draw();
  });
  const focusLast = (sel) => { const li = $list.lastElementChild; li?.scrollIntoView({ block: 'nearest' }); li?.querySelector(sel)?.focus(); };
  box.querySelector('[data-tp-add]').onclick = () => {
    const last = log[log.length - 1];
    log.push({ ctx: nextCtx(), spit: '', top: last ? (last.base === '' ? '' : last.base) : 0, base: '', deposit: '', desc: '', munsell: '', sieved: '', finds: {} });
    save(); draw(); focusLast(last && last.base !== '' ? '[data-k="base"]' : '[data-k="top"]');
  };
  // The next 10 cm spit of the last layer: same context number, spit number up by one
  box.querySelector('[data-tp-spit]').onclick = () => {
    const last = log[log.length - 1];
    if (!last) { box.querySelector('[data-tp-add]').click(); return; }
    if (!num(last.spit)) last.spit = 1;
    const t = num(last.base) ?? (num(last.top) != null ? num(last.top) + 10 : 10);
    if (num(last.base) == null) last.base = t;
    log.push({ ctx: ctxNo(last), spit: num(last.spit) + 1, top: t, base: t + 10, deposit: last.deposit || '', desc: '', munsell: last.munsell || '', sieved: last.sieved ?? '', finds: {} });
    save(); draw(); focusLast('[data-k="base"]');
  };
  let dirty = false;
  form.addEventListener('input', (e) => { dirty = true; if (['finalDepth', 'date', 'number'].includes(e.target.name)) section(); });
  form.addEventListener('change', () => { dirty = true; });
  if ($make) $make.onclick = async () => {
    const have = new Set(sheetMap().keys());
    const list = contextSheetsFrom(pit(), have);
    if (!list.length) return;
    $make.disabled = true;
    try { await makeSheets(list); } finally { $make.disabled = false; }
    draw();
  };
  draw();
}

// ---- Read-only views (web map, exports) ------------------------------------------------------
/** The log as a table (web map record panel) */
export function logViewHTML(r) {
  const log = Array.isArray(r?.log) ? r.log : [];
  if (!log.length) return '';
  return `<div class="bh-view"><table class="mini bh-table"><tr><th>Context</th><th>Spit</th><th>Top (cm)</th><th>Base (cm)</th><th>Deposit</th><th>Description</th><th>Munsell</th><th>Sieved</th><th>Finds</th></tr>${log
    .map((u) => `<tr><td>${esc(ctxNo(u) ? `(${ctxNo(u)})` : '')}</td><td>${esc(u.spit ?? '')}</td><td>${esc(u.top)}</td><td>${esc(u.base)}</td><td>${esc(u.deposit)}</td><td>${esc(u.desc)}</td><td>${esc(u.munsell)}</td>
      <td>${num(u.sieved) != null ? `${num(u.sieved)}%` : ''}</td><td>${esc([rowFindsText(u), u.findsNote].filter(Boolean).join('; '))}</td></tr>`).join('')}</table>
    ${sectionSVG(r, { prefix: `tpv${String(r.id || '').slice(0, 6)}` })}</div>`;
}
/** The log as text for a CSV cell: "0–25 cm (301) Turf / topsoil: dark brown loam [3 pottery]; …" */
export function logText(log) {
  return (Array.isArray(log) ? log : []).map((u, i) => `${u.top ?? ''}–${u.base ?? ''} cm ${rowName(u, i)}${u.deposit ? ` ${u.deposit}` : ''}${u.desc ? `: ${u.desc}` : ''}${rowFindsText(u) ? ` [${rowFindsText(u)}]` : ''}`).join('; ');
}

/** The Test pits register's summary: every pit with its depth, natural and finds, and the totals; plus a CSV. */
export function summaryHTML(pits) {
  const live = pits.filter((r) => !r.deleted).sort((a, b) => (parseFloat(a.number) || 0) - (parseFloat(b.number) || 0));
  if (!live.length) return '';
  const main = TP_MATERIALS.filter(([k]) => live.some((r) => findTotals(r)[k].n || findTotals(r)[k].g));
  const tot = findTotals(live);
  const cell = (t, k) => (t[k].n || t[k].g ? `${t[k].n || ''}${t[k].g ? `<br><small class="muted">${Math.round(t[k].g)} g</small>` : ''}` : '');
  const nat = live.filter((r) => naturalAt(r) != null);
  return `<details class="panel tp-summary" open><summary>Test pit summary: ${live.length} pit${live.length === 1 ? '' : 's'}${nat.length ? `, natural reached in ${nat.length}` : ''}</summary>
    <div class="table-wrap"><table class="check-table"><thead><tr><th>Pit</th><th class="num">Depth (cm)</th><th class="num">Natural at</th>${main.map(([k, l]) => `<th class="num" title="${esc(l)}">${esc(SHORT[k][0].toUpperCase() + SHORT[k].slice(1))}</th>`).join('')}<th>Stopped</th></tr></thead>
    <tbody>${live.map((r) => { const t = findTotals(r); return `<tr data-id="${esc(r.id)}"><td><a href="#" data-open="${esc(r.id)}">TP${esc(r.number)}</a></td><td class="num">${depthOf(r) || ''}</td>
      <td class="num">${naturalAt(r) ?? ''}</td>${main.map(([k]) => `<td class="num">${cell(t, k)}</td>`).join('')}<td>${esc(r.stopped || '')}</td></tr>`; }).join('')}
    <tr class="tp-total"><th>Total</th><td></td><td></td>${main.map(([k]) => `<td class="num"><strong>${cell(tot, k)}</strong></td>`).join('')}<td></td></tr></tbody></table></div>
    <div class="row wrap"><button type="button" class="btn small" data-tp-csv>⤓ Finds by pit and layer (.csv)</button>
    <button type="button" class="btn small" data-tp-labels>🖨 Finds bag labels (every pit, by context and spit)</button></div></details>`;
}
/** One row per pit layer (or spit), for a spreadsheet */
export function layersCSV(pits, site = '') {
  const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ['site', 'test_pit', 'context', 'spit', 'top_cm', 'base_cm', 'deposit', 'description', 'munsell', 'sieved_pct',
    ...TP_MATERIALS.flatMap(([k]) => [`${k}_n`, `${k}_g`]), 'finds_notes'];
  const out = [head.join(',')];
  for (const r of pits.filter((x) => !x.deleted).sort((a, b) => (parseFloat(a.number) || 0) - (parseFloat(b.number) || 0))) {
    for (const u of Array.isArray(r.log) ? r.log : []) {
      out.push([site, `TP${r.number}`, ctxNo(u), u.spit ?? '', u.top, u.base, u.deposit, u.desc, u.munsell, u.sieved ?? '',
        ...TP_MATERIALS.flatMap(([k]) => [u.finds?.[k]?.n ?? '', u.finds?.[k]?.g ?? '']), u.findsNote].map(q).join(','));
    }
  }
  return '\ufeff' + out.join('\r\n');
}
