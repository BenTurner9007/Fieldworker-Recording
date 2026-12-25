// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Bayesian dating of the Harris matrix. No page code in here: js/chronology-view.js shows the results.
//
// Two things are combined: the order of the deposits (the matrix) and what each one's own finds and
// samples say (field spot dates, replaced by specialist dates as they come in). The answer is, for
// every deposit, the range of dates that fits both.
//
// What a find says about its deposit:
//   Most likely the deposit formed while that sort of thing was in use. It may be later, because old
//   finds get redeposited all the time (even very old ones, so that chance falls away slowly). It is
//   seldom earlier: that needs an intrusive find or a wrong identification. See WEIGHTS.
// Deposits with no dating of their own aren't in the sums, so a long run of undated fills can't
// stretch the sequence: their dates are read off from the dated ones above and below.
//
// The sums are a Gibbs sampler (each deposit's date is redrawn in turn, between its neighbours) with
// joint redraws of linked pairs, run three times from different starting points and compared.
// The random numbers always start the same way, so the same records give the same answer.
import { periodRange } from './research.js';
import { conceptFor } from './fish-terms.js';
import { bareNo } from './dating.js';

export const NOW = new Date().getFullYear();
const OLDEST = -12000; // the model looks no further back than this
const INTRUSIVE = 'Possibly intrusive finds';
export const USE = { same: 'Same age as the deposit', older: 'Older than the deposit', younger: 'Younger than the deposit', no: 'Don’t use for dating' };

// later: the chance the deposit is later than the find (residual). earlier: the chance it is earlier
// (intrusive or misidentified). any: a small chance the evidence says nothing at all.
export const WEIGHTS = {
  field: { later: 0.15, earlier: 0.03, any: 0.001 },
  specialist: { later: 0.1, earlier: 0.01, any: 0.0005 },
  sample: { later: 0.04, earlier: 0.02, any: 0.001 },
  intrusive: { later: 0.1, earlier: 0.4, any: 0.05 }, // "Possibly intrusive finds" ticked on the context
};
const FADE = { later: 150, earlier: 50 }; // years

/** "270", "AD 270", "50 BC", "-50", "c. 1450" → a year (BC negative); null if it can't be read */
export function parseYear(v) {
  const s = String(v ?? '').trim().replace(/[−–]/g, '-').replace(/,/g, '').replace(/^(c\.?|ca\.?|circa)\s*/i, '');
  const m = /^(?:(ad|ce)\s*)?(-?\d{1,5})\s*(bce|bc|ce|ad)?$/i.exec(s);
  if (!m || (m[1] && /^b/i.test(m[3] || ''))) return null;
  const n = Number(m[2]);
  const y = /^b/i.test(m[3] || '') ? -Math.abs(n) : n;
  return y > NOW ? null : y;
}

let curve = null;
/** The IntCal20 radiocarbon curve, fetched the first time a radiocarbon date is used. */
export async function loadCurve() {
  if (curve) return curve;
  const res = await fetch(new URL('./intcal20.json', import.meta.url));
  if (!res.ok) throw new Error('the radiocarbon calibration curve didn’t load');
  return setCurve(await res.json());
}
export function setCurve(d) {
  const sum = (a) => { let t = 0; return a.map((x) => (t += x)); };
  curve = { bp: sum(d.bp), c14: sum(d.c14), sd: d.sd };
  return curve;
}

/** The dating evidence on a project's records. mode: 'field' (spot dates only) or 'all' (specialist dates in place of them) */
export function gatherEvidence(contexts, finds, samples, mode = 'all') {
  const numbers = new Map(contexts.map((c) => [bareNo(c.number), String(c.number)]));
  const list = [], problems = [];
  const tooOld = (e) => {
    if (e.to >= OLDEST + 500) return false;
    problems.push({ rec: e.rec, number: e.number, text: `${e.name} (${e.label}): too old for this model, which goes back to ${-OLDEST} BC` });
    return true;
  };
  let specialist = 0;
  const name = (r) => (r.type === 'find' ? `SF${bareNo(r.number)} ${r.objectType || r.material || 'find'}` : r.type === 'sample' ? `Sample ${bareNo(r.number)}${r.labCode ? ` (${r.labCode})` : ''}` : r.material || 'Bulk find');
  for (const r of [...finds, ...samples]) {
    const number = numbers.get(bareNo(r.context));
    if (!number) continue;
    const has = (k) => String(r[k] ?? '').trim() !== '';
    const use = Object.keys(USE).find((k) => USE[k] === r.dateUse) || '';
    const isSample = r.type === 'sample';
    const entry = { number, rec: r, name: name(r), use, kind: isSample ? 'sample' : 'specialist' };
    const given = has('dateFrom') || has('dateTo') || (isSample && has('c14Age'));
    if (given) specialist += 1;
    if (mode === 'all' && use === 'no') continue;
    if (given && mode === 'all') {
      if (isSample && has('c14Age')) {
        const age = Number(r.c14Age), sd = Number(r.c14Error);
        if (age > 0 && age <= 11000 && sd > 0) { list.push({ ...entry, c14: { age, sd }, label: `${age} ± ${sd} BP` }); continue; }
        problems.push({ rec: r, number, text: `${entry.name}: a radiocarbon date needs an age (up to 11,000 BP) and its ± error` });
      } else {
        const a = parseYear(r.dateFrom), b = parseYear(r.dateTo);
        if (a != null && b != null && a <= b) {
          const e = { ...entry, from: a, to: b, label: rangeText([a, b]) };
          if (!tooOld(e)) list.push(e);
          continue;
        }
        problems.push({ rec: r, number, text: `${entry.name}: ${a != null && b != null ? '“Dated from” is after “Dated to”' : 'the specialist date needs both years, such as 50 BC and AD 120'}` });
      }
    }
    // The field spot date (also when the specialist date can't be read)
    const yrs = isSample ? null : periodRange(r.period);
    if (!yrs) continue;
    const e = { ...entry, use: mode === 'all' ? use : '', kind: 'field', from: yrs[0], to: Math.min(yrs[1] ?? NOW, NOW), label: conceptFor('period-list', r.period)?.label || String(r.period).trim() };
    if (!tooOld(e)) list.push(e);
  }
  return { list, problems, specialist };
}

/** [120, 260] → "AD 120–260", [-50, 60] → "50 BC–AD 60" */
export function rangeText([a, b]) {
  if (a === b) return a < 0 ? `${-a} BC` : `AD ${a}`;
  if (b < 0) return `${-a}–${-b} BC`;
  return a < 0 ? `${-a} BC–AD ${b}` : `AD ${a}–${b}`;
}
/** Rounded outwards, so it doesn't look more exact than it is */
export function rounded([a, b]) {
  const to = b - a > 60 ? 10 : 5;
  const r = [Math.floor(a / to) * to, Math.min(NOW, Math.ceil(b / to) * to)];
  return r.map((y) => y || 1); // there is no year 0
}

function randoms(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** One piece of evidence as a weight for every year of the grid, and the years [lo, hi] it points to */
function weigh(e, grid, w) {
  const { low, step, n } = grid;
  const year = (i) => low + (i + 0.5) * step;
  const core = new Float64Array(n);
  let lo = e.from, hi = e.to;
  if (e.c14) {
    const c = curve;
    let j = c.bp.length - 2;
    for (let i = 0; i < n; i++) {
      const bp = 1950 - year(i);
      if (bp < 0 || bp > c.bp[c.bp.length - 1]) continue;
      while (j > 0 && c.bp[j] > bp) j--;
      const f = (bp - c.bp[j]) / (c.bp[j + 1] - c.bp[j]);
      const mu = c.c14[j] + f * (c.c14[j + 1] - c.c14[j]), sd = c.sd[j] + f * (c.sd[j + 1] - c.sd[j]);
      const v = sd * sd + e.c14.sd ** 2;
      core[i] = Math.exp(-((e.c14.age - mu) ** 2) / (2 * v)) / Math.sqrt(v);
    }
  } else for (let i = 0; i < n; i++) core[i] = year(i) + step / 2 > lo && year(i) - step / 2 < hi + 1 ? 1 : 0;
  const total = core.reduce((t, x) => t + x, 0);
  if (total) for (let i = 0; i < n; i++) core[i] /= total;
  const cdf = new Float64Array(n);
  let t = 0;
  for (let i = 0; i < n; i++) cdf[i] = t += core[i];
  if (e.c14) { // the 95% range
    const at = (q) => { const i = cdf.findIndex((x) => x >= q); return i < 0 ? low : year(i); };
    lo = at(0.025); hi = at(0.975);
  }
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const y = year(i);
    // "Older / younger than the deposit": only says which side of the date the deposit is on
    if (e.use === 'older') out[i] = 0.99 * (total ? cdf[i] : 1) + 0.01;
    else if (e.use === 'younger') out[i] = 0.99 * (total ? 1 - cdf[i] + core[i] : 0) + 0.01;
    else {
      const late = y > hi ? (w.later / FADE.later) * step / (1 + (y - hi) / FADE.later) ** 2 : 0;
      const early = y < lo ? (w.earlier / FADE.earlier) * step * Math.exp(-(lo - y) / FADE.earlier) : 0;
      out[i] = (1 - w.later - w.earlier - w.any) * core[i] + late + early + w.any / n;
    }
  }
  return { out, lo, hi };
}

/**
 * Work out the dates.
 *   matrix: checkMatrix()   contexts   evidence: gatherEvidence().list
 *   unsure: also use relationships marked probable or possible
 * Returns { deposits: root → { nums, basis: 'own' | 'between' | 'after' | 'before' | 'none', evidence, likely, range, median, year },
 *   odd: [{ number, name, label, kind: 'residual' | 'intrusive', chance }], settled, dated, low, high }
 * likely: 68% range. range: 95% range. year: the one date for 'after' and 'before' (95% sure).
 * null when there is nothing to work with (no evidence, or the relationships loop).
 */
export async function modelDates(matrix, contexts, evidence, { unsure = true, onProgress = () => {}, cancelled = () => false, sweeps = 3000 } = {}) {
  const { graph, certain, groups, cycles } = matrix;
  if (cycles.length || !evidence.length) return null;
  if (evidence.some((e) => e.c14)) await loadCurve();
  const rootOf = new Map();
  for (const [root, nums] of groups) for (const m of nums) rootOf.set(m, root);
  const ticked = new Set(contexts.filter((c) => (c.observations || []).includes(INTRUSIVE)).map((c) => String(c.number)));

  // ---- the years to consider ----
  // A period with no real start ("Prehistoric") is given 4,000 years
  const starts = evidence.map((e) => (e.c14 ? 1950 - e.c14.age * 1.25 - 200 : e.from >= OLDEST ? e.from : Math.max(OLDEST, e.to - 4000)));
  const low = Math.max(OLDEST, Math.floor((Math.min(...starts, NOW - 200) - 300) / 10) * 10);
  const step = Math.max(1, Math.ceil((NOW + 1 - low) / 3000));
  const n = Math.ceil((NOW + 1 - low) / step);
  const grid = { low, step, n };

  // ---- each dated deposit's own evidence: finds of the same period from it count as one piece ----
  const own = new Map();
  for (const e of evidence) {
    const root = rootOf.get(e.number);
    if (root === undefined) continue;
    if (!own.has(root)) own.set(root, new Map());
    const key = e.kind === 'field' ? `field|${e.label}|${e.use}|${ticked.has(e.number)}` : e.rec.id;
    const same = own.get(root).get(key);
    if (same) same.items.push(e); else own.get(root).set(key, { ...e, items: [e] });
  }
  const ids = [...own.keys()].sort(); // the order is fixed, so the phone and the web map give the same dates
  const at = new Map(ids.map((r, i) => [r, i]));
  const sums = [], pieces = [];
  for (const r of ids) {
    const p = new Float64Array(n).fill(1);
    const list = [...own.get(r).values()];
    for (const e of list) {
      let w = ticked.has(e.number) && e.kind !== 'sample' ? WEIGHTS.intrusive : WEIGHTS[e.kind];
      if (e.items.length > 1 && w !== WEIGHTS.intrusive) w = { ...w, earlier: w.earlier / e.items.length, any: w.any / e.items.length }; // several agree: less likely all intrusive
      const { out, lo, hi } = weigh(e, grid, w);
      Object.assign(e, { lo, hi });
      let top = 0;
      for (let i = 0; i < n; i++) { p[i] *= out[i]; top = Math.max(top, p[i]); }
      for (let i = 0; i < n; i++) p[i] /= top;
    }
    const s = new Float64Array(n + 1); // running total, to draw a date between any two limits
    for (let i = 0; i < n; i++) s[i + 1] = s[i] + p[i] + 1e-13;
    sums.push(s); pieces.push(list);
  }

  // ---- the nearest dated deposits later and earlier than each, through any undated ones ----
  const kids = new Map([...graph.keys()].map((r) => [r, [...graph.get(r)].filter((b) => unsure || certain.has(`${r}|${b}`))]));
  const ups = new Map([...graph.keys()].map((r) => [r, []]));
  for (const [a, bs] of kids) for (const b of bs) ups.get(b).push(a);
  const nearest = (from, next) => {
    const seen = new Set([from]), out = [], todo = [from];
    while (todo.length) for (const x of next.get(todo.pop()) || []) {
      if (seen.has(x)) continue;
      seen.add(x);
      if (at.has(x)) out.push(at.get(x)); else todo.push(x);
    }
    return out;
  };
  const below = ids.map((r) => nearest(r, kids)), above = ids.map((r) => nearest(r, ups));
  const order = []; // earliest first
  const done = new Set();
  const visit = (i) => {
    if (done.has(i)) return;
    done.add(i);
    [...below[i]].sort((x, y) => x - y).forEach(visit);
    order.push(i);
  };
  ids.forEach((_, i) => visit(i));
  const pairs = below.flatMap((bs, a) => [...bs].sort((x, y) => x - y).map((b) => [a, b]));

  // ---- sampling ----
  const pick = (s, a, b, rnd) => { // a grid cell between a and b (inclusive), by weight
    const want = s[a] + rnd() * (s[b + 1] - s[a]);
    let lo = a, hi = b;
    while (lo < hi) { const m = (lo + hi) >> 1; if (s[m + 1] > want) hi = m; else lo = m + 1; }
    return lo;
  };
  const N = ids.length, RUNS = 3;
  const chains = [0, 1, 2].map((k) => {
    const rnd = randoms(1000 + k * 7919), x = new Int32Array(N);
    const peak = (i) => { let best = 0; const s = sums[i]; for (let j = 0; j < n; j++) if (s[j + 1] - s[j] > s[best + 1] - s[best]) best = j; return best; };
    if (k === 1) for (const i of [...order].reverse()) x[i] = Math.min(peak(i), ...above[i].map((j) => x[j]));
    else for (const i of order) x[i] = Math.max(k ? pick(sums[i], 0, n - 1, rnd) : peak(i), ...below[i].map((j) => x[j]));
    return { rnd, x, kept: ids.map(() => []) };
  });
  const between = (i, x, skip = -1) => {
    let a = 0, b = n - 1;
    for (const j of below[i]) if (j !== skip && x[j] > a) a = x[j];
    for (const j of above[i]) if (j !== skip && x[j] < b) b = x[j];
    return [a, b];
  };
  const run = new Float64Array(n + 1);
  const sweep = (c, joint) => {
    const { x, rnd } = c;
    for (let i = 0; i < N; i++) { const [a, b] = between(i, x); x[i] = pick(sums[i], a, b, rnd); }
    if (!joint) return;
    for (let q = Math.min(pairs.length, 60); q > 0; q--) { // two linked deposits together, so they can't hold each other in place
      const [a, b] = pairs[Math.floor(rnd() * pairs.length)];
      const [a0, a1] = between(a, x, b), [b0, b1] = between(b, x, a);
      const end = Math.min(b1, a1), sa = sums[a], sb = sums[b];
      run[b0] = 0;
      for (let t = b0; t <= end; t++) run[t + 1] = run[t] + (sb[t + 1] - sb[t]) * (sa[a1 + 1] - sa[Math.max(a0, t)]);
      if (!(run[end + 1] > 0)) continue;
      x[b] = pick(run, b0, end, rnd);
      x[a] = pick(sa, Math.max(a0, x[b]), a1, rnd);
    }
  };
  // Do the three runs agree? (Gelman and Rubin's R: 1 when they do)
  const agree = () => {
    let worst = 1;
    for (let i = 0; i < N; i++) {
      const m = chains.map((c) => c.kept[i].reduce((t, v) => t + v, 0) / c.kept[i].length);
      const v = chains.map((c, k) => c.kept[i].reduce((t, y) => t + (y - m[k]) ** 2, 0) / (c.kept[i].length - 1));
      const L = chains[0].kept[i].length, W = v.reduce((t, y) => t + y, 0) / RUNS + 0.25, mm = m.reduce((t, y) => t + y, 0) / RUNS;
      const B = m.reduce((t, y) => t + (y - mm) ** 2, 0) / (RUNS - 1);
      worst = Math.max(worst, Math.sqrt((L - 1) / L + B / W));
    }
    return worst;
  };
  let settled = false, pause = Date.now();
  for (let round = 0; round < 3 && !settled; round++) {
    const total = round ? sweeps * 2 ** round : sweeps, thin = Math.max(1, Math.round(total / 3000));
    for (const c of chains) for (const k of c.kept) k.length = 0; // earlier rounds were warming up
    for (let s = -Math.round(total / 4); s < total; s++) {
      for (const c of chains) {
        sweep(c, s % 5 === 0);
        if (s >= 0 && s % thin === 0) for (let i = 0; i < N; i++) c.kept[i].push(c.x[i]);
      }
      if (Date.now() - pause > 40) { // let the page breathe
        onProgress(Math.max(0, s) / total);
        await new Promise((r) => setTimeout(r));
        if (cancelled()) return null;
        pause = Date.now();
      }
    }
    settled = agree() < 1.05;
  }

  // ---- the answers ----
  const draws = ids.map((_, i) => chains.flatMap((c) => c.kept[i]));
  const M = draws[0].length, rnd = randoms(42);
  const quant = (v, q) => v[Math.min(v.length - 1, Math.floor(q * v.length))];
  const years = (cells) => Float64Array.from(cells, (c) => low + (c + rnd()) * step).sort();
  const ranges = (v) => ({ likely: [quant(v, 0.16), quant(v, 0.84)], range: [quant(v, 0.025), quant(v, 0.975)], median: quant(v, 0.5) });
  const deposits = new Map(), odd = [];
  for (const [root, nums] of [...groups].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    const i = at.get(root);
    if (i !== undefined) {
      deposits.set(root, { nums, basis: 'own', evidence: pieces[i], ...ranges(years(draws[i])) });
      for (const e of pieces[i]) {
        if (e.use === 'older' || e.use === 'younger') continue;
        const y = (c) => low + (c + 0.5) * step;
        const late = draws[i].filter((c) => y(c) > e.hi + 1).length / M, early = draws[i].filter((c) => y(c) < e.lo).length / M;
        if (Math.max(late, early) > 0.6) odd.push({ number: e.number, name: e.items.map((x) => x.name).join(', '), label: e.label, kind: late > early ? 'residual' : 'intrusive', chance: Math.max(late, early) });
      }
      continue;
    }
    if (!graph.has(root)) { deposits.set(root, { nums, basis: 'none' }); continue; }
    const lo = nearest(root, kids), hi = nearest(root, ups);
    if (!lo.length && !hi.length) { deposits.set(root, { nums, basis: 'none' }); continue; }
    const L = lo.length ? draws[lo[0]].map((_, s) => Math.max(...lo.map((j) => draws[j][s]))) : null;
    const U = hi.length ? draws[hi[0]].map((_, s) => Math.min(...hi.map((j) => draws[j][s]))) : null;
    if (L && U) deposits.set(root, { nums, basis: 'between', ...ranges(years(L.map((a, s) => a + Math.floor(rnd() * (U[s] - a + 1))))) });
    else if (L) deposits.set(root, { nums, basis: 'after', year: quant(years(L), 0.05) });
    else deposits.set(root, { nums, basis: 'before', year: quant(years(U), 0.95) });
  }
  odd.sort((a, b) => b.chance - a.chance);
  return { deposits, odd, settled, dated: N, low, high: NOW };
}

/** The year of an "after" or "before" date, rounded to the safe side */
export const oneYear = (d) => (d.basis === 'after' ? Math.floor(d.year / 10) * 10 : Math.min(NOW, Math.ceil(d.year / 10) * 10)) || 1;

/** A deposit's date in words, short enough for its box on the matrix */
export function dateText(d, which = 'likely') {
  if (!d || d.basis === 'none') return '';
  if (d.basis === 'after' || d.basis === 'before') {
    const y = oneYear(d);
    return `${d.basis} ${rangeText([y, y])}`;
  }
  return rangeText(rounded(d[which]));
}
