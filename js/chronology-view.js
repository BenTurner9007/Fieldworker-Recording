// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// The modelled dates panel, above the Harris matrix in the app and on the web map.
// The sums: js/chronology.js. Styles: css/matrix.css.
import { gatherEvidence, modelDates, dateText, oneYear, rounded } from './chronology.js';
import { csvCell } from './export.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BASIS = { own: 'Its own finds or samples', between: 'Only from the contexts above and below', after: 'Only from the contexts below', before: 'Only from the contexts above' };
const evidenceText = (d) => (d.evidence || []).map((e) => `${e.label}: ${e.items.map((x) => x.name).join(', ')}${e.kind === 'field' ? '' : ' (specialist)'}${e.use && e.use !== 'same' ? `, ${e.use} than the deposit` : ''}`).join('; ');
const axisYear = (y) => (y < 0 ? `${-y} BC` : `AD ${y || 1}`);

/** What the database keeps for each context with a date: { no, likely, outer, from, to, basis } */
export function savedRows(model) {
  return [...model.deposits.values()].filter((d) => d.basis !== 'none').flatMap((d) => {
    const l = d.likely ? rounded(d.likely) : null, one = d.year == null ? null : oneYear(d);
    return d.nums.map((no) => ({ no, likely: dateText(d), outer: d.range ? dateText(d, 'range') : '', basis: BASIS[d.basis],
      from: l ? l[0] : d.basis === 'after' ? one : null, to: l ? l[1] : d.basis === 'before' ? one : null }));
  });
}

/**
 * Put the panel in $el. link(number): HTML that opens a context. onModel(model or null): redraw the matrix.
 * save(name, text): download a file.
 * store (web map only): the dates QGIS and the printed sheets show (supabase/modelled-dates.sql).
 *   run: the saved run or null   canSave   fresh(): { key, matrix, contexts, finds, samples } straight from the database
 *   put(key, run, dates) → the new run   clear()
 */
export function chronologyPanel($el, { matrix, contexts, finds, samples, link, onModel, save, store = null }) {
  let all, field;
  const gather = () => { all = gatherEvidence(contexts, finds, samples, 'all'); field = gatherEvidence(contexts, finds, samples, 'field'); };
  gather();
  // What the sheets show now, and the buttons to change it
  const sheets = (model) => {
    if (!store || (!store.run && !(store.canSave && model))) return '';
    const r = store.run, day = r && new Date(r.made_at).toLocaleDateString('en-GB');
    return `<div class="chr-sheets${r?.stale ? ' stale' : ''}"><p><strong>QGIS and printed sheets:</strong> ${!r ? 'showing spot dates.'
        : `showing modelled dates from ${esc(day)} (${r.specialist ? 'with specialist dates' : 'field dates only'}).${r.stale ? ' <strong>⚠ Out of date: records have changed since.</strong>' : ''}`}</p>
      ${store.canSave ? `<div class="chr-opts">${model ? `<button type="button" class="btn small" data-chr="put">${r ? 'Update them with these dates' : 'Show these dates on them'}</button>` : ''}
        ${r ? '<button type="button" class="btn small" data-chr="clear">Go back to spot dates on them</button>' : ''}</div>` : ''}<p data-chr="said" role="status"></p></div>`;
  };
  if (matrix.cycles.length || (!all.list.length && !field.list.length && !all.problems.length)) { $el.innerHTML = ''; return; }
  let run = 0, mode = 'all', unsure = true, current = null;
  const problems = () => {
    const list = (mode === 'all' ? all : field).problems;
    return list.length ? `<p class="warn-text">⚠ Not used as given: ${list.map((p) => `${link(p.number)} ${esc(p.text)}`).join('; ')}</p>` : '';
  };
  const start = () => {
    run += 1;
    $el.innerHTML = `<div class="row wrap"><button type="button" class="btn small" data-chr="go">Work out dates (Bayesian)</button>
      <span class="muted small">Combines the matrix with ${all.specialist ? 'spot dates and specialist dates' : 'the spot dates'} to give each context a date range.</span></div>${sheets(null)}`;
    current = null;
    onModel(null);
  };
  const work = async () => {
    const mine = ++run, set = mode === 'all' ? all : field;
    $el.innerHTML = '<p class="muted" role="status">Working out the dates… <span data-chr="pc"></span></p>';
    const $pc = $el.querySelector('[data-chr="pc"]');
    let model = null, error = '';
    try {
      model = await modelDates(matrix, contexts, set.list, { unsure, cancelled: () => mine !== run || !$el.isConnected, onProgress: (p) => { $pc.textContent = `${Math.round(p * 100)}%`; } });
    } catch (e) { error = e.message || String(e); }
    if (mine !== run || !$el.isConnected) return;
    draw(model, set, error);
    onModel(model);
  };

  const draw = (model, set, error) => {
    current = model;
    const opts = `<div class="chr-opts">
        ${all.specialist ? `<label class="mx-toggle"><input type="checkbox" data-chr="spec"${mode === 'all' ? ' checked' : ''}> Use specialist dates (${all.specialist})</label>` : ''}
        ${matrix.uncertain.length ? `<label class="mx-toggle"><input type="checkbox" data-chr="unsure"${unsure ? ' checked' : ''}> Use probable and possible relationships</label>` : ''}
        ${model ? '<button type="button" class="btn small" data-chr="csv">⬇ CSV</button>' : ''}
        <button type="button" class="btn small" data-chr="off">Back to spot dates</button></div>`;
    if (!model) {
      $el.innerHTML = `<div class="panel"><h3>Modelled dates</h3>${opts}<p>${error ? `The dates couldn’t be worked out: ${esc(error)}.` : 'Nothing to date from with these choices.'}</p>${problems()}</div>`;
      return;
    }
    const rows = [...model.deposits.values()], ranged = rows.filter((d) => d.range).sort((a, b) => b.median - a.median);
    const own = ranged.filter((d) => d.basis === 'own'), rest = ranged.filter((d) => d.basis !== 'own');
    const oneSided = rows.filter((d) => d.basis === 'after' || d.basis === 'before'), none = rows.filter((d) => d.basis === 'none');
    // The scale: every range shown, with a round number of years between the lines
    let lo = Math.min(...ranged.map((d) => d.range[0])), hi = Math.max(...ranged.map((d) => d.range[1]));
    const gap = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((g) => (hi - lo) / g <= 5) || 5000;
    const edge = (hi - lo) * 0.02 || 10;
    lo -= edge; hi += edge;
    const pc = (y) => `${(((y - lo) / (hi - lo)) * 100).toFixed(2)}%`;
    const ticks = []; for (let y = Math.ceil(lo / gap) * gap; y <= hi; y += gap) ticks.push(y);
    const lines = ticks.map((y) => `<i style="left:${pc(y)}"></i>`).join('');
    const bar = (c, [a, b]) => `<b class="${c}" style="left:${pc(a)};width:${(((b - a) / (hi - lo)) * 100).toFixed(2)}%"></b>`;
    const nums = (d) => d.nums.map(link).join(' = ');
    const row = (d) => `<tr><td>${nums(d)}</td><td><strong>${esc(dateText(d))}</strong></td><td>${esc(dateText(d, 'range'))}</td>
      <td class="chr-bar"><div class="chr-plot" title="${esc(`${d.nums.join(' = ')}: likely ${dateText(d)}, 95% ${dateText(d, 'range')}`)}">${lines}${bar('wide', d.range)}${bar('likely', d.likely)}</div></td></tr>`;
    const axis = ticks.filter((y) => (y - lo) / (hi - lo) > 0.08 && (y - lo) / (hi - lo) < 0.92).map((y) => `<span style="left:${pc(y)}">${axisYear(y)}</span>`).join('');
    const table = (list) => `<div class="chr-table-wrap"><table class="chr-table"><thead><tr><th>Context</th><th>Likely date (68%)</th><th>Outer range (95%)</th><th class="chr-bar"><div class="chr-axis">${axis}</div></th></tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>`;
    $el.innerHTML = `<div class="panel"><h3>Modelled dates (${mode === 'all' && all.specialist ? 'with specialist dates' : 'field spot dates only'})</h3>
      ${opts}
      ${sheets(model)}
      ${model.settled ? '' : '<p class="warn-text">⚠ The model didn’t settle, so treat these dates with extra care. Contradictions in the finds or relationships are the usual cause.</p>'}
      ${problems()}
      ${model.odd.length ? `<details open><summary><strong>⚠ Finds that don’t fit the sequence (${model.odd.length})</strong></summary><ul>${model.odd.map((o) => `<li>${link(o.number)} ${esc(o.label)} (${esc(o.name)}): ${o.kind === 'residual' ? 'probably older than its context (residual)' : 'probably later than its context (intrusive), or a relationship is wrong'}</li>`).join('')}</ul></details>` : ''}
      <p class="muted small">Each context’s likely date is now under its number on the matrix below.</p>
      ${own.length ? `<details><summary><strong>Dates for each context (${own.length})</strong></summary>
      <p class="muted small"><span class="chr-key"></span> likely date (68%) &nbsp; <span class="chr-key wide"></span> outer range (95%)</p>
      ${table(own)}</details>` : ''}
      ${rest.length ? `<details><summary>No dating of their own, placed by the contexts above and below (${rest.length})</summary>${table(rest)}</details>` : ''}
      ${oneSided.length ? `<details><summary>Only “before” or “after” a date (${oneSided.length})</summary><p>${oneSided.map((d) => `${nums(d)} ${esc(dateText(d))}`).join(' · ')}</p></details>` : ''}
      ${none.length ? `<p class="muted small">No date possible yet (no dated context above or below): ${none.map(nums).join(' ')}</p>` : ''}
      <p class="muted small">A guide while you dig and assess. For a published chronology, have a specialist run and report the model (for example in OxCal). Radiocarbon dates use the IntCal20 curve.</p></div>`;
  };

  const csv = (model) => {
    const y = (v) => (v == null ? '' : Math.round(v)), odd = new Map();
    for (const o of model.odd) odd.set(o.number, [...(odd.get(o.number) || []), `${o.label} (${o.name}): ${o.kind}`]);
    const out = [['context', 'same_as', 'likely_date_68', 'range_95', 'likely_from', 'likely_to', 'range_from', 'range_to', 'after', 'before', 'dated_from', 'evidence', 'does_not_fit']];
    for (const d of model.deposits.values()) for (const n of d.nums) {
      const l = d.likely ? rounded(d.likely) : [], r = d.range ? rounded(d.range) : [];
      out.push([n, d.nums.filter((m) => m !== n).join('; '), d.range ? dateText(d) : '', d.range ? dateText(d, 'range') : '', ...[l[0], l[1], r[0], r[1]].map(y),
        d.basis === 'after' ? y(d.year) : '', d.basis === 'before' ? y(d.year) : '', BASIS[d.basis] || 'No date possible yet', evidenceText(d), (odd.get(n) || []).join('; ')]);
    }
    out.splice(1, out.length, ...out.slice(1).sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })));
    return out.map((r) => r.map(csvCell).join(',')).join('\r\n');
  };

  // Save for QGIS and the sheets: worked out again from what is in the database now, so nothing stale is kept
  const put = async () => {
    const mine = ++run;
    for (const b of $el.querySelectorAll('button, input')) b.disabled = true;
    const say = (t) => { const s = $el.querySelector('[data-chr="said"]'); if (s) s.textContent = t; };
    say('Saving…');
    try {
      const now = await store.fresh();
      if (now.matrix.cycles.length) throw new Error('the relationships loop, so put those right first');
      const set = gatherEvidence(now.contexts, now.finds, now.samples, mode);
      const model = await modelDates(now.matrix, now.contexts, set.list, { unsure, onProgress: (p) => say(`Saving… ${Math.round(p * 100)}%`) });
      if (!model) throw new Error('there is nothing to date from');
      store.run = await store.put(now.key, { specialist: mode === 'all' && set.specialist > 0, unsure, settled: model.settled }, savedRows(model));
      if (mine !== run || !$el.isConnected) return;
      ({ matrix, contexts, finds, samples } = now);
      gather();
      draw(model, set, '');
      onModel(model);
      say('✓ Saved. In QGIS, refresh the map to see them.');
    } catch (e) {
      if (mine !== run || !$el.isConnected) return;
      for (const b of $el.querySelectorAll('button, input')) b.disabled = false;
      say(`Not saved: ${e.message || e}`);
    }
  };
  const clear = async (b) => {
    b.disabled = true;
    try {
      await store.clear();
      store.run = null;
      const was = current;
      if (was) { draw(was, mode === 'all' ? all : field, ''); } else start();
    } catch (e) { b.disabled = false; $el.querySelector('[data-chr="said"]').textContent = `Not changed: ${e.message || e}`; }
  };

  $el.onclick = (e) => {
    const b = e.target.closest('button[data-chr]');
    if (!b) return;
    if (b.dataset.chr === 'go') work();
    if (b.dataset.chr === 'put') put();
    if (b.dataset.chr === 'clear') clear(b);
    if (b.dataset.chr === 'off') start();
    if (b.dataset.chr === 'csv') save(`modelled_dates_${mode === 'all' && all.specialist ? 'specialist' : 'field'}.csv`, '\ufeff' + csv(current));
  };
  $el.onchange = (e) => {
    if (e.target.dataset.chr === 'spec') { mode = e.target.checked ? 'all' : 'field'; work(); }
    if (e.target.dataset.chr === 'unsure') { unsure = e.target.checked; work(); }
  };
  start();
}
