// Matching borehole units: which units in different boreholes look like the same deposit.
//
// Every unit has its own context number (unique across the project). Units that are the same deposit
// are matched by giving them the same unit name, which is what the deposit models, surfaces and 3D
// views join on. This module suggests matches from what was logged: the lithology, the level (m OD
// where the ground level is known, else depth), the order down the hole, the words of the
// description, the Munsell colour and how far apart the boreholes are. It only suggests: nothing
// changes until someone taps Match.
import { boreholesWithSurvey, ctxNo, ctxName } from './boreholes.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const m2 = (v) => (v == null ? '' : Number(v).toFixed(2));
const bhNo = (b) => String(b.number).replace(/^bh/i, '');
const nameKey = (u) => String(u.unit || '').trim().toLowerCase();

// Lithologies that may be the same deposit logged a little differently
const FAMILY = {
  Topsoil: 'top', 'Made ground': 'made', Subsoil: 'sub', Colluvium: 'colluvium',
  Peat: 'organic', 'Organic silt / clay': 'organic',
  Clay: 'fine', 'Silty clay': 'fine', 'Clayey silt': 'fine', Silt: 'fine', 'Sandy silt': 'fine',
  'Silty sand': 'sand', Sand: 'sand', 'Gravelly sand': 'sand',
  'Sandy gravel': 'gravel', Gravel: 'gravel', 'Tufa / marl': 'tufa', Chalk: 'rock', Bedrock: 'rock',
};
const STOP = new Set(('with and the some very occasional occasionally frequent frequently rare rarely common moderate moderately '
  + 'slightly mid light dark pale towards toward from into onto over under below above top base upper lower small medium large '
  + 'fine coarse thin thick also has have its this that unit deposit layer material less more mostly well poorly').split(' '));
const words = (t) => new Set(String(t || '').toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/[\s-]+/).filter((w) => w.length >= 3 && !STOP.has(w)));
const munsell = (t) => { const m = String(t || '').toUpperCase().match(/([\d.]+\s*[A-Z]+)\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+)/); return m ? { hue: m[1].replace(/\s/g, ''), value: Number(m[2]) } : null; };

/** How alike two units in different boreholes are: { score, reasons } (higher is more alike). */
function compare(a, b) {
  const ua = a.u, ub = b.u, reasons = [];
  let score = 0;
  // lithology
  if (ua.lith && ua.lith === ub.lith) { score += 3; reasons.push(`both ${ua.lith.toLowerCase()}`); }
  else if (ua.lith && ub.lith && FAMILY[ua.lith] && FAMILY[ua.lith] === FAMILY[ub.lith]) { score += 1; reasons.push(`similar lithology (${ua.lith.toLowerCase()} / ${ub.lith.toLowerCase()})`); }
  else if (ua.lith && ub.lith) score -= 2;
  // level: m OD when both ground levels are known (deposits can dip, so allow more the further apart they are)
  const dist = a.b.e != null && b.b.e != null && a.b.n != null && b.b.n != null ? Math.hypot(a.b.e - b.b.e, a.b.n - b.b.n) : null;
  const od = a.b.gl != null && b.b.gl != null;
  const top = (x) => (od ? x.b.gl - x.u.top : -x.u.top), base = (x) => (od ? x.b.gl - x.u.base : -x.u.base);
  const overlap = Math.min(top(a), top(b)) - Math.max(base(a), base(b));
  const thin = Math.max(0.05, Math.min(ua.base - ua.top, ub.base - ub.top));
  const w = od ? 1 : 0.6, where = od ? 'm OD' : 'm below ground';
  if (overlap > 0) { score += 2 * w * Math.min(1, overlap / thin); reasons.push(`at the same level (${m2(overlap)} m overlap, ${where})`); }
  else {
    const gap = -overlap, allow = 0.3 + (dist ?? 50) / 100;
    if (gap <= allow) { score += 0.5 * w; reasons.push(`close in level (${m2(gap)} m apart, ${where})`); }
    else score -= Math.min(3, (gap - allow) / 0.5) * w;
  }
  // order down the hole
  if (Math.abs(a.pos - b.pos) <= 0.2) score += 0.5;
  // description
  const wa = words(ua.desc), wb = words(ub.desc), shared = [...wa].filter((x) => wb.has(x));
  const jac = wa.size && wb.size ? shared.length / (wa.size + wb.size - shared.length) : 0;
  if (jac >= 0.15) { score += Math.min(2, 2.5 * jac); reasons.push(`descriptions share ${shared.slice(0, 4).join(', ')}`); }
  // colour
  const ma = munsell(ua.munsell), mb = munsell(ub.munsell);
  if (ma && mb && ma.hue === mb.hue && Math.abs(ma.value - mb.value) <= 1) { score += 0.5; reasons.push('same Munsell colour'); }
  // distance: the further apart, the less sure
  if (dist != null) score -= Math.min(1, dist / 400);
  return { score, reasons, dist };
}

const unitLabel = (b, u) => `${ctxName(u) ? `${ctxName(u)} ` : ''}BH${bhNo(b)}`;

/**
 * Suggested matches: groups of units, one per borehole at most, that look like the same deposit.
 * Pairs are linked where each is the other's best match in the other borehole, without crossing
 * (a deposit above another stays above it), then linked boreholes are grouped. Units already given
 * different unit names are never suggested together; units that share a name are already matched.
 * dismissed: Set of group keys someone said were not the same.
 */
export function suggestMatches(bores, { dismissed = new Set(), threshold = 3.5 } = {}) {
  const items = bores.map((b) => b.units.filter((u) => u.lith !== 'No recovery').map((u, i, all) => ({ b, u, pos: all.length > 1 ? i / (all.length - 1) : 0.5 })));
  const links = [];
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const A = items[i], B = items[j];
    if (!A.length || !B.length) continue;
    const sc = A.map((a) => B.map((b) => {
      const ka = nameKey(a.u), kb = nameKey(b.u);
      if (ka && kb) return null; // matched already, or named as different deposits
      return compare(a, b);
    }));
    const best = (row) => row.reduce((m, c, k) => (c && (m < 0 || c.score > row[m].score) ? k : m), -1);
    const cand = [];
    A.forEach((a, x) => {
      const y = best(sc[x]);
      if (y < 0 || sc[x][y].score < threshold) return;
      if (best(sc.map((row) => row[y])) !== x) return; // not each other's best
      cand.push({ x, y, a, b: B[y], ...sc[x][y] });
    });
    // no crossing links between the same two boreholes
    cand.sort((p, q) => q.score - p.score);
    const kept = [];
    for (const c of cand) if (kept.every((k) => (k.x - c.x) * (k.y - c.y) > 0)) kept.push(c);
    links.push(...kept);
  }
  // group the linked units (strongest first): one unit per borehole, and no two different unit names
  links.sort((p, q) => q.score - p.score);
  const groupOf = new Map(), groups = [];
  const id = (it) => `${it.b.id}#${it.u.idx}`;
  for (const l of links) {
    let ga = groupOf.get(id(l.a)), gb = groupOf.get(id(l.b));
    if (ga && ga === gb) { ga.links.push(l); continue; }
    const members = [...(ga?.members || [l.a]), ...(gb?.members || [l.b])];
    const bs = members.map((m) => m.b.id), names = new Set(members.map((m) => nameKey(m.u)).filter(Boolean));
    if (new Set(bs).size < bs.length || names.size > 1) continue;
    const g = { members, links: [...(ga?.links || []), ...(gb?.links || []), l] };
    for (const old of [ga, gb]) if (old) groups.splice(groups.indexOf(old), 1);
    groups.push(g);
    for (const m of members) groupOf.set(id(m), g);
  }
  return groups.map((g) => {
    g.members.sort((p, q) => String(p.b.number).localeCompare(String(q.b.number), undefined, { numeric: true }));
    g.key = g.members.map(id).sort().join('|');
    g.score = g.links.reduce((s, l) => s + l.score, 0) / g.links.length;
    g.sure = g.score >= 5 ? 'Likely' : 'Possible';
    g.name = g.members.map((m) => String(m.u.unit || '').trim()).find(Boolean) || '';
    // why: what the units have in common
    const liths = [...new Set(g.members.map((m) => m.u.lith).filter(Boolean))];
    const od = g.members.every((m) => m.b.gl != null);
    const tops = g.members.map((m) => (od ? m.b.gl - m.u.top : m.u.top));
    const counts = new Map();
    for (const m of g.members) for (const w of words(m.u.desc)) counts.set(w, (counts.get(w) || 0) + 1);
    const common = [...counts].filter(([, n]) => n >= Math.max(2, Math.ceil(g.members.length * 0.6))).sort((p, q) => q[1] - p[1]).slice(0, 5).map(([w]) => w);
    const dists = g.links.map((l) => l.dist).filter((d) => d != null);
    g.why = [
      liths.length === 1 ? `all ${liths[0].toLowerCase()}` : `${liths.map((l) => l.toLowerCase()).join(' / ')}`,
      `tops ${od ? `between ${m2(Math.min(...tops))} and ${m2(Math.max(...tops))} m OD` : `${m2(Math.min(...tops))}–${m2(Math.max(...tops))} m below ground`}`,
      common.length ? `descriptions share ${common.join(', ')}` : '',
      dists.length ? `linked boreholes ${Math.round(Math.min(...dists))}–${Math.round(Math.max(...dists))} m apart` : '',
    ].filter(Boolean);
    return g;
  }).filter((g) => !dismissed.has(g.key))
    .sort((p, q) => q.score - p.score);
}

/** Units already matched: one entry per unit name used in two or more boreholes. */
export function matchedDeposits(bores) {
  const by = new Map();
  for (const b of bores) for (const u of b.units) {
    const k = nameKey(u);
    if (!k) continue;
    if (!by.has(k)) by.set(k, { name: String(u.unit).trim(), members: [] });
    by.get(k).members.push({ b, u });
  }
  return [...by.values()].filter((d) => new Set(d.members.map((m) => m.b.id)).size > 1)
    .map((d) => ({ ...d, top: Math.min(...d.members.map((m) => m.u.top)) }))
    .sort((p, q) => p.top - q.top);
}

/** Context numbers that are on more than one unit: [{ no, where: ['BH1', 'BH3'] }] */
export function duplicateContexts(records) {
  const by = new Map();
  for (const r of records) if (!r.deleted) for (const u of Array.isArray(r.log) ? r.log : []) {
    const n = ctxNo(u).toLowerCase();
    if (!n) continue;
    if (!by.has(n)) by.set(n, { no: ctxNo(u), where: [] });
    by.get(n).where.push(`BH${String(r.number).replace(/^bh/i, '')}`);
  }
  return [...by.values()].filter((d) => d.where.length > 1);
}

/** A name for a new matched deposit: its lithology, numbered if that name is taken (e.g. "Peat 2"). */
function newName(g, used) {
  const liths = g.members.map((m) => m.u.lith).filter(Boolean);
  const base = liths.sort((p, q) => liths.filter((x) => x === q).length - liths.filter((x) => x === p).length)[0] || 'Unit';
  const clean = base.replace(/ \/ .*/, '');
  if (!used.has(clean.toLowerCase())) return clean;
  for (let n = 2; ; n++) if (!used.has(`${clean} ${n}`.toLowerCase())) return `${clean} ${n}`;
}

/**
 * The "Matching units" panel on the Boreholes register.
 * saveUnits(changes): writes [{ id, idx, set: {ctx?, unit?} }] to the records (a promise).
 * open(id): opens a borehole. storeKey: where "not the same" answers are kept on this phone.
 */
export function matchPanel($box, { records, cache, saveUnits, open, storeKey }) {
  const dismissed = new Set((() => { try { return JSON.parse(localStorage.getItem(storeKey) || '[]'); } catch { return []; } })());
  const keep = () => { try { localStorage.setItem(storeKey, JSON.stringify([...dismissed])); } catch {} };
  let groups = [];
  const draw = () => {
    const bores = boreholesWithSurvey(records, cache);
    const live = records.filter((r) => r.type === 'borehole' && !r.deleted);
    const unnumbered = live.flatMap((r) => (Array.isArray(r.log) ? r.log : []).map((u, idx) => ({ r, u, idx }))).filter((x) => !ctxNo(x.u));
    const dupes = duplicateContexts(live);
    groups = suggestMatches(bores, { dismissed });
    const matched = matchedDeposits(bores);
    const used = new Set(bores.flatMap((b) => b.units.map(nameKey)).filter(Boolean));
    for (const g of groups) if (!g.name) { g.name = newName(g, used); used.add(g.name.toLowerCase()); }
    const chip = (b, u, extra = '') => `<button type="button" class="um-chip" data-open="${esc(b.id)}" title="Open BH${esc(bhNo(b))}">
        <strong>${esc(unitLabel(b, u))}</strong> <span class="muted">${m2(u.top)}–${m2(u.base)} m${b.gl != null ? ` (${m2(b.gl - u.top)} m OD)` : ''} · ${esc(u.lith || '?')}${extra}</span></button>`;
    $box.innerHTML = `
      <p class="muted small">Every unit has its own context number. Units in different boreholes that look like the same deposit are suggested here, from their lithology, level, order, description, colour and distance apart. <strong>Match</strong> gives them the same unit name, so the deposit models join them up; untick any unit that doesn't belong first.</p>
      ${unnumbered.length ? `<div class="notice"><p>${unnumbered.length === 1 ? '1 unit has' : `${unnumbered.length} units have`} no context number (${esc([...new Set(unnumbered.map((x) => `BH${String(x.r.number).replace(/^bh/i, '')}`))].join(', '))}).</p>
        <button type="button" class="btn" data-number-all>Number them</button> <span class="muted small">in borehole order, top down, after the last number used</span></div>` : ''}
      ${dupes.length ? `<div class="notice err"><p><strong>Context numbers used twice:</strong> ${dupes.map((d) => `(${esc(d.no)}) on ${esc(d.where.join(' and '))}`).join('; ')}. Change one of each in its borehole's log.</p></div>` : ''}
      <h4>Suggested matches${groups.length ? ` (${groups.length})` : ''}</h4>
      ${groups.length ? `<ol class="um-list">${groups.map((g, gi) => {
        // units already in a matched deposit are shown, not ticked: only the new ones are changed
        const named = g.members.filter((m) => nameKey(m.u));
        return `<li class="um-group" data-g="${gi}">
          <div class="um-head"><span class="badge ${g.sure === 'Likely' ? 'ok' : 'warn'}">${g.sure} match</span> <span class="muted small">${esc(g.why.join('; '))}</span></div>
          ${named.length ? `<p class="small um-joins">Joins <strong>${esc(g.name)}</strong>, already matched in ${named.map((m) => `<button type="button" class="linkish" data-open="${esc(m.b.id)}">${esc(unitLabel(m.b, m.u))}</button>`).join(', ')}:</p>` : ''}
          <ul class="um-members">${g.members.map((m, mi) => (nameKey(m.u) ? '' : `<li><label class="um-tick"><input type="checkbox" data-m="${mi}" checked aria-label="Include ${esc(unitLabel(m.b, m.u))}"></label>${chip(m.b, m.u)}</li>`)).join('')}</ul>
          <div class="row wrap um-actions"><label class="um-name">Unit name <input data-name value="${esc(g.name)}" autocomplete="off"${named.length ? ' readonly' : ''}></label>
            <button type="button" class="btn primary" data-match>Match</button>
            <button type="button" class="btn" data-no>Not the same</button></div>
        </li>`;
      }).join('')}</ol>`
        : `<p class="muted">${bores.filter((b) => b.units.length).length < 2 ? 'Log units in at least two boreholes to see suggestions.' : 'No new matches to suggest: units that look alike are already matched, or have different unit names.'}${dismissed.size ? ` <button type="button" class="btn small" data-undismiss>Show the ${dismissed.size} marked “not the same”</button>` : ''}</p>`}
      <h4>Matched deposits${matched.length ? ` (${matched.length})` : ''}</h4>
      ${matched.length ? `<ul class="um-matched">${matched.map((d) => `<li><strong>${esc(d.name)}</strong>: ${d.members.map((m) => `<button type="button" class="linkish" data-open="${esc(m.b.id)}">${esc(unitLabel(m.b, m.u))}</button>`).join(', ')}</li>`).join('')}</ul>`
        : '<p class="muted">None yet: units with the same unit name in two or more boreholes show here, as one deposit.</p>'}`;
  };
  $box.addEventListener('click', async (e) => {
    const o = e.target.closest('[data-open]');
    if (o && !e.target.closest('input')) { open(o.dataset.open); return; }
    if (e.target.closest('[data-undismiss]')) { dismissed.clear(); keep(); draw(); return; }
    if (e.target.closest('[data-number-all]')) {
      const live = records.filter((r) => r.type === 'borehole' && !r.deleted)
        .sort((p, q) => String(p.number).localeCompare(String(q.number), undefined, { numeric: true }));
      let n = Math.max(0, ...live.flatMap((r) => (Array.isArray(r.log) ? r.log : []).map((u) => parseInt(ctxNo(u).replace(/\D/g, ''), 10) || 0))) + 1;
      const changes = [];
      for (const r of live) {
        const log = Array.isArray(r.log) ? r.log : [];
        // top down, as the log is written (units without a depth last)
        const order = log.map((u, idx) => ({ u, idx })).sort((p, q) => (Number(p.u.top) || 0) - (Number(q.u.top) || 0));
        for (const { u, idx } of order) if (!ctxNo(u)) changes.push({ id: r.id, idx, set: { ctx: String(n++) } });
      }
      await saveUnits(changes);
      draw();
      return;
    }
    const li = e.target.closest('.um-group');
    if (!li) return;
    const g = groups[li.dataset.g];
    if (e.target.closest('[data-no]')) { dismissed.add(g.key); keep(); draw(); return; }
    if (e.target.closest('[data-match]')) {
      const name = li.querySelector('[data-name]').value.trim();
      const picked = [...li.querySelectorAll('[data-m]')].filter((c) => c.checked).map((c) => g.members[c.dataset.m]);
      if (!name) { li.querySelector('[data-name]').focus(); return; }
      const already = g.members.some((m) => nameKey(m.u));
      if (picked.length < (already ? 1 : 2)) { alert(already ? 'Tick the unit to add.' : 'Tick at least two units to match.'); return; }
      const btn = e.target.closest('[data-match]');
      btn.disabled = true;
      await saveUnits(picked.map((m) => ({ id: m.b.id, idx: m.u.idx, set: { unit: name } })));
      draw();
    }
  });
  draw();
  return { redraw: draw };
}

