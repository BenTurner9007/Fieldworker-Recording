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

/** The context numbers used on a project's other test pits: Map of number (lower case) → pit number */
export function contextNumbersIn(records, exceptId) {
  const used = new Map();
  for (const r of records || []) {
    if (r.id === exceptId || r.deleted || r.type !== 'testpit') continue;
    for (const u of Array.isArray(r.log) ? r.log : []) { const n = ctxNo(u).toLowerCase(); if (n && !used.has(n)) used.set(n, r.number); }
  }
  return used;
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
    <div class="row wrap"><button type="button" class="btn" data-tp-add>＋ Add layer</button><button type="button" class="btn" data-tp-spit>＋ Next spit</button></div></fieldset>`;
}

/**
 * Make the log field work. taken: context numbers on the project's other pits (contextNumbersIn);
 * pitNo(): this pit's number, for suggesting context numbers (TP3 → 301, 302…); get(): the rest of the record.
 */
export function logEditor(form, { taken = new Map(), pitNo = () => '', get = () => ({}) } = {}) {
  const box = form.querySelector('.tp-log');
  if (!box) return;
  const $in = box.querySelector('input[type=hidden]'), $list = box.querySelector('.tp-rows'), $sec = box.querySelector('.tp-section-wrap');
  let log;
  try { log = JSON.parse($in.value || '[]'); } catch { log = []; }
  const opt = (list, v) => `<option value="">Choose…</option>${list.map((o) => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}`;
  const section = () => { $sec.innerHTML = sectionSVG({ ...get(), log }, { prefix: 'tpe' }); };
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
    return `<strong>${esc(rowName(u, i))}</strong>${u.deposit ? ` <span class="muted">${esc(u.deposit)}</span>` : ''}`
      + (on != null ? ` <span class="bh-warn">⚠ (${esc(ctxNo(u))}) is already used on TP${esc(String(on).replace(/^tp/i, ''))}</span>` : '');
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
  form.addEventListener('input', (e) => { if (e.target.name === 'finalDepth') section(); });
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
    <button type="button" class="btn small" data-tp-csv>⤓ Finds by pit and layer (.csv)</button></details>`;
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
