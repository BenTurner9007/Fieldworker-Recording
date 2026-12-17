// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Research search (web map, team only): find contexts or finds across every project with the
// machine-readable fields: FISH monument and object types (matched by thesaurus concept, so
// synonyms count), period years, key observations and inclusions.
//
// The search runs in the database (fw_research_query, supabase/research-query.sql), which
// refuses anyone who isn't on the team. The web map also hides the Research button from
// clients and in the client view.
import { PERIOD_RANGES, yearText } from './research.js';
import { download } from './export.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const $ = (id) => document.getElementById(id);
const FIND_TYPES = [['find', 'Small finds'], ['bulk', 'Bulk finds'], ['detect', 'Metal-detecting finds']];
const TYPE_NAME = { context: 'Context', find: 'Small find', bulk: 'Bulk find', detect: 'Detecting find' };
const NO = { find: 'SF', bulk: 'BF', detect: 'MD' };

const R = {
  app: null,      // { sb, toast, openRecordIn(projectId, recordId) }
  opts: null,     // fw_research_options()
  result: null,   // the last fw_research_query() answer
  query: null,    // the parameters it was asked with
  state: { kind: 'context', projects: null, text: '', from: '', fromEra: 'BC', to: '', toEra: 'AD', mode: 'overlap',
    mons: [], ctypes: [], obs: [], obsAll: false, incs: [], ftypes: ['find', 'bulk', 'detect'], mats: [], objs: [] },
};

/** Open the Research window. */
export async function openResearch(app) {
  R.app = app;
  const dlg = $('rq-dlg');
  if (!R.opts) {
    dlg.innerHTML = '<div class="rq-load">Loading the word lists from every project…</div>';
    dlg.showModal();
    const { data, error } = await app.sb.rpc('fw_research_options');
    if (error) {
      dlg.innerHTML = `<div class="rq-load"><p>${/fw_research_options/.test(error.message) ? 'The database needs updating: run supabase/research-query.sql.' : esc(error.message)}</p>
        <form method="dialog"><button class="btn">Close</button></form></div>`;
      return;
    }
    R.opts = data;
    if (!R.state.projects) R.state.projects = data.projects.map((p) => p.id);
  }
  draw();
  if (!dlg.open) dlg.showModal();
}

// ---------- the window ----------
const checks = (name, items, selected, { empty = 'None recorded yet', key = (x) => x.uri || x.label } = {}) => (items.length
  ? `<div class="rq-checks">${items.map((x) => `<label><input type="checkbox" name="${name}" value="${esc(key(x))}" ${selected.includes(key(x)) ? 'checked' : ''}>
      <span>${esc(x.label)}${x.uri ? '' : (name === 'mons' || name === 'objs') ? ' <em class="muted">(not a thesaurus term)</em>' : ''}</span><span class="n">${x.n}</span></label>`).join('')}</div>`
  : `<p class="muted small">${empty}</p>`);

function draw() {
  const s = R.state, o = R.opts;
  const periods = Object.entries(PERIOD_RANGES);
  $('rq-dlg').innerHTML = `
    <div class="rq">
      <header class="rq-head">
        <h2>Search across projects</h2>
        <a class="link" href="machine-readable.html" target="_blank" rel="noopener">How the machine-readable fields work</a>
        <span class="spacer"></span>
        <button type="button" class="btn" id="rq-close">Close</button>
      </header>
      <form class="rq-form" id="rq-form">
        <fieldset class="rq-kind"><legend>Search for</legend>
          <label><input type="radio" name="kind" value="context" ${s.kind === 'context' ? 'checked' : ''}> Contexts</label>
          <label><input type="radio" name="kind" value="find" ${s.kind === 'find' ? 'checked' : ''}> Finds</label>
        </fieldset>

        <details ${s.projects.length < o.projects.length ? 'open' : ''}><summary>Projects <span class="muted">(${s.projects.length} of ${o.projects.length})</span></summary>
          <p class="small"><button type="button" class="link" data-all="projects">All</button> · <button type="button" class="link" data-none="projects">None</button></p>
          ${checks('projects', o.projects.map((p) => ({ label: `${p.siteCode}${p.name ? `: ${p.name}` : ''}`, id: p.id, n: '' })), s.projects, { key: (x) => x.id })}
        </details>

        <label class="rq-field">Words <input type="search" name="text" value="${esc(s.text)}" placeholder="In descriptions, interpretations, notes…"></label>

        <fieldset><legend>Date ${s.kind === 'context' ? '<span class="muted small">(from the finds in each context)</span>' : ''}</legend>
          <select name="period" aria-label="Fill the dates from a period">
            <option value="">Pick a period, or type years below…</option>
            ${periods.map(([k, [a, b]]) => `<option value="${esc(k)}">${esc(k)} (${esc(yearText(a))} – ${esc(yearText(b))})</option>`).join('')}
          </select>
          <div class="rq-years">
            <label>From <span><input type="number" name="from" min="0" value="${esc(s.from)}" aria-label="From year"><select name="fromEra" aria-label="BC or AD"><option ${s.fromEra === 'BC' ? 'selected' : ''}>BC</option><option ${s.fromEra === 'AD' ? 'selected' : ''}>AD</option></select></span></label>
            <label>To <span><input type="number" name="to" min="0" value="${esc(s.to)}" aria-label="To year"><select name="toEra" aria-label="BC or AD"><option ${s.toEra === 'BC' ? 'selected' : ''}>BC</option><option ${s.toEra === 'AD' ? 'selected' : ''}>AD</option></select></span></label>
          </div>
          <label class="rq-inline"><input type="radio" name="mode" value="overlap" ${s.mode === 'overlap' ? 'checked' : ''}> Could date to this range</label>
          <label class="rq-inline"><input type="radio" name="mode" value="within" ${s.mode === 'within' ? 'checked' : ''}> Dates only within it <span class="muted small">(so “Prehistoric” doesn’t count for the Iron Age)</span></label>
        </fieldset>

        ${s.kind === 'context' ? `
        <details open><summary>Monument type</summary>${checks('mons', o.monumentTypes, s.mons)}</details>
        <details ${s.ctypes.length ? 'open' : ''}><summary>Context type</summary>${checks('ctypes', o.contextTypes, s.ctypes)}</details>
        <details open><summary>Key observations</summary>
          ${checks('obs', o.observations, s.obs)}
          <label class="rq-inline small"><input type="checkbox" name="obsAll" ${s.obsAll ? 'checked' : ''}> Must have every ticked observation (not just one)</label>
        </details>
        <details ${s.incs.length ? 'open' : ''}><summary>Inclusions</summary>${checks('incs', o.inclusions, s.incs)}</details>` : `
        <fieldset><legend>Registers</legend>${FIND_TYPES.map(([v, l]) => `<label class="rq-inline"><input type="checkbox" name="ftypes" value="${v}" ${s.ftypes.includes(v) ? 'checked' : ''}> ${l}</label>`).join('')}</fieldset>
        <details open><summary>Object</summary>${checks('objs', o.objectTypes, s.objs)}</details>
        <details open><summary>Material</summary>${checks('mats', o.materials, s.mats)}</details>`}

        <div class="rq-go">
          <button type="submit" class="btn primary">Search</button>
          <button type="button" class="btn" id="rq-clear">Clear filters</button>
        </div>
        <p class="msg" id="rq-msg" role="alert"></p>
      </form>
      <section class="rq-out" id="rq-out" aria-live="polite">${R.result ? resultsHTML() : introHTML()}</section>
    </div>`;
  wire();
}

const introHTML = () => `<div class="rq-intro">
  <h3>Ask a question of every project at once</h3>
  <p>Tick what you want on the left and press <strong>Search</strong>. For example:</p>
  <ul>
    <li>Every <strong>pit</strong> with <strong>charcoal-rich</strong> fills, on every site</li>
    <li>Contexts with finds that <strong>could date to the 1st century AD</strong></li>
    <li>Every <strong>loomweight</strong> or <strong>spindle whorl</strong>, with its period and context</li>
  </ul>
  <p class="muted small">Monument and object types are matched by their FISH thesaurus concept, so “Posthole” and “Post hole” count as the same thing. Periods are compared by their start and end years from the Historic England Periods List.</p>
</div>`;

function wire() {
  const form = $('rq-form');
  $('rq-close').onclick = () => $('rq-dlg').close();
  form.onsubmit = (e) => { e.preventDefault(); run(); };
  form.querySelectorAll('input[name="kind"]').forEach((r) => (r.onchange = () => { R.state = { ...readForm(), kind: r.value }; R.result = null; draw(); }));
  form.elements.period.onchange = (e) => {
    const yrs = PERIOD_RANGES[e.target.value];
    if (!yrs) return;
    const [a, b] = yrs;
    form.elements.from.value = Math.abs(a); form.elements.fromEra.value = a < 0 ? 'BC' : 'AD';
    form.elements.to.value = Math.abs(b); form.elements.toEra.value = b < 0 ? 'BC' : 'AD';
  };
  form.querySelectorAll('[data-all],[data-none]').forEach((b) => (b.onclick = () => {
    form.querySelectorAll(`input[name="${b.dataset.all || b.dataset.none}"]`).forEach((c) => { c.checked = !!b.dataset.all; });
  }));
  $('rq-clear').onclick = () => {
    R.state = { ...R.state, text: '', from: '', to: '', fromEra: 'BC', toEra: 'AD', mode: 'overlap', mons: [], ctypes: [], obs: [], obsAll: false, incs: [], ftypes: ['find', 'bulk', 'detect'], mats: [], objs: [] };
    R.result = null; draw();
  };
  wireResults();
}

function wireResults() {
  const out = $('rq-out');
  out.querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => {
    const [pid, id] = b.dataset.open.split('|');
    $('rq-dlg').close();
    R.app.openRecordIn(pid, id);
  }));
  const csv = $('rq-csv');
  if (csv) csv.onclick = downloadCSV;
}

function readForm() {
  const f = $('rq-form');
  // A list that isn't on screen (the other kind's filters) keeps what it had
  const all = (n) => (f.querySelector(`input[name="${n}"]`) ? [...f.querySelectorAll(`input[name="${n}"]:checked`)].map((c) => c.value) : R.state[n]);
  const e = f.elements;
  return {
    kind: f.querySelector('input[name="kind"]:checked').value,
    projects: all('projects'), text: e.text.value.trim(),
    from: e.from.value, fromEra: e.fromEra.value, to: e.to.value, toEra: e.toEra.value,
    mode: f.querySelector('input[name="mode"]:checked').value,
    mons: all('mons'), ctypes: all('ctypes'), obs: all('obs'), obsAll: e.obsAll ? e.obsAll.checked : R.state.obsAll, incs: all('incs'),
    ftypes: all('ftypes'), mats: all('mats'), objs: all('objs'),
  };
}

/** The year a From/To box means: BC as negative. Blank → null. */
const yearOf = (v, era) => (v === '' || v == null ? null : (era === 'BC' ? -Math.abs(Number(v)) : Math.abs(Number(v))));

async function run() {
  const s = R.state = { ...R.state, ...readForm() };
  const msg = (t) => ($('rq-msg').textContent = t);
  msg('');
  if (!s.projects.length) { msg('Tick at least one project.'); return; }
  if (s.kind === 'find' && !s.ftypes.length) { msg('Tick at least one register.'); return; }
  const y0 = yearOf(s.from, s.fromEra), y1 = yearOf(s.to, s.toEra);
  if (y0 != null && y1 != null && y0 > y1) { msg('The date range starts after it ends.'); return; }
  const allProjects = s.projects.length === R.opts.projects.length;
  const q = {
    kind: s.kind, projects: allProjects ? [] : s.projects, text: s.text,
    year_from: y0, year_to: y1, date_mode: s.mode,
    ...(s.kind === 'context'
      ? { monument_uris: s.mons, context_types: s.ctypes, observations: s.obs, obs_all: s.obsAll, inclusions: s.incs }
      : { types: s.ftypes, materials: s.mats, object_uris: s.objs }),
  };
  $('rq-out').innerHTML = '<div class="rq-intro"><p>Searching…</p></div>';
  const { data, error } = await R.app.sb.rpc('fw_research_query', { p: q });
  if (error) { $('rq-out').innerHTML = `<div class="rq-intro"><p class="msg">${esc(error.message)}</p></div>`; return; }
  R.result = data; R.query = q;
  $('rq-out').innerHTML = resultsHTML();
  wireResults();
}

// ---------- results ----------
const recNo = (r) => (r.type === 'context' ? r.number : `${NO[r.type] || ''}${r.number}`);
const range = (a, b) => (a == null ? '' : `${yearText(a)} – ${yearText(b)}`);
const what = () => (R.query?.kind === 'context' ? ['context', 'contexts'] : ['find', 'finds']);

function bars(title, counts) {
  const list = [...counts.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  const top = list.slice(0, 10), max = Math.max(1, ...top.map((x) => x[1]));
  return `<div class="rq-bars"><h4>${esc(title)}</h4>${top.map(([k, n]) => `<div class="bar"><span class="k">${esc(k)}</span>
    <span class="track"><span style="width:${(n / max) * 100}%"></span></span><span class="v">${n}</span></div>`).join('')}
    ${list.length > 10 ? `<p class="muted small">and ${list.length - 10} more</p>` : ''}</div>`;
}
const countBy = (rows, f) => rows.reduce((m, r) => { for (const k of [].concat(f(r))) m.set(k, (m.get(k) || 0) + 1); return m; }, new Map());

function resultsHTML() {
  const { rows, total, truncated } = R.result;
  const [one, many] = what();
  const sites = new Set(rows.map((r) => r.siteCode));
  if (!total) return `<div class="rq-intro"><h3>No ${many} match</h3><p>Try fewer filters, or tick more projects. With a date range, only ${many} ${one === 'context' ? 'with dated finds' : 'with a period from the list'} can match.</p></div>`;
  const ctx = R.query.kind === 'context';
  return `
    <div class="rq-sum">
      <p class="rq-count"><strong>${total}</strong> ${total === 1 ? one : many} on <strong>${sites.size}</strong> ${sites.size === 1 ? 'site' : 'sites'}${truncated ? ` <span class="muted">(showing the first ${rows.length})</span>` : ''}</p>
      <button type="button" class="btn" id="rq-csv">⬇ Download CSV</button>
    </div>
    <div class="rq-charts">
      ${bars('By site', countBy(rows, (r) => r.siteCode))}
      ${ctx ? bars('By monument type', countBy(rows, (r) => r.monumentTerm || r.monumentType || 'Not recorded'))
    : bars('By period', countBy(rows, (r) => r.period || 'Not recorded'))}
    </div>
    <div class="rq-table"><table>
      <thead><tr>${ctx
    ? '<th>Site</th><th>Context</th><th>Type</th><th>Monument type</th><th>Dated by its finds</th><th>Observations</th><th>Interpretation</th>'
    : '<th>Site</th><th>Find</th><th>Object / material</th><th>Period</th><th>Context</th><th>Description</th>'}</tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td>${esc(r.siteCode)}</td>
        <td><button type="button" class="link" data-open="${esc(r.projectId)}|${esc(r.id)}" title="Open on the map">${esc(recNo(r))}</button>${ctx ? '' : ` <span class="muted small">${esc(TYPE_NAME[r.type] || r.type)}</span>`}</td>
        ${ctx ? `<td>${esc(r.contextType || '')}</td>
          <td>${esc(r.monumentType || '')}${r.monumentTerm && r.monumentTerm !== r.monumentType ? ` <span class="muted small">(${esc(r.monumentTerm)})</span>` : ''}</td>
          <td>${r.findPeriods?.length ? `${esc(r.findPeriods.join(', '))}<br><span class="muted small">${esc(range(r.startYear, r.endYear))}</span>` : '<span class="muted">—</span>'}</td>
          <td class="small">${esc((r.observations || []).join(', '))}</td>
          <td class="small">${esc(r.interpretation || r.description || '')}</td>`
    : `<td>${esc([r.objectType, r.material].filter(Boolean).join(' · '))}</td>
          <td>${esc(r.period || '')}${r.startYear != null ? `<br><span class="muted small">${esc(range(r.startYear, r.endYear))}</span>` : ''}</td>
          <td>${esc(r.context || '')}</td>
          <td class="small">${esc(r.description || '')}</td>`}
      </tr>`).join('')}</tbody>
    </table></div>`;
}

const list = (v) => (Array.isArray(v) ? v.join('; ') : v ?? '');

function downloadCSV() {
  const { rows } = R.result;
  const ctx = R.query.kind === 'context';
  const cols = ctx
    ? [['site_code', 'siteCode'], ['project', 'project'], ['context', 'number'], ['context_type', 'contextType'], ['monument_type', 'monumentType'],
      ['monument_term', 'monumentTerm'], ['monument_type_uri', 'monumentUri'], ['find_count', 'findCount'], ['find_periods', (r) => list(r.findPeriods)],
      ['finds_start_year', 'startYear'], ['finds_end_year', 'endYear'], ['observations', (r) => list(r.observations)],
      ['inclusions', (r) => list(r.inclusions)], ['interpretation', 'interpretation'], ['description', 'description'], ['easting', 'easting'], ['northing', 'northing']]
    : [['site_code', 'siteCode'], ['project', 'project'], ['register', (r) => TYPE_NAME[r.type] || r.type], ['number', 'number'], ['context', 'context'],
      ['material', 'material'], ['object_type', 'objectType'], ['object_term', 'objectTerm'], ['object_uri', 'objectUri'], ['period', 'period'],
      ['period_start_year', 'startYear'], ['period_end_year', 'endYear'], ['period_uri', 'periodUri'], ['count', 'count'], ['weight', 'weight'],
      ['description', 'description'], ['easting', 'easting'], ['northing', 'northing']];
  const cell = (v) => { const t = String(v ?? ''); return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const lines = [cols.map(([h]) => h).join(','), ...rows.map((r) => cols.map(([, k]) => cell(typeof k === 'function' ? k(r) : r[k])).join(','))];
  const day = new Date();
  const stamp = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  download(`opentrowel_${ctx ? 'contexts' : 'finds'}_search_${stamp}.csv`, `\ufeff${lines.join('\r\n')}\r\n`, 'text/csv');
}
