// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Spot dates for the Harris matrix, from the finds with a Period (small finds and bulk finds).
//
// A context's spot date is the period of its latest dateable find: the deposit can't be earlier
// than that. A find whose period had ended before the date of something stratigraphically
// EARLIER than its own context is older than the deposit it came from: probably redeposited.
import { periodRange } from './research.js';
import { conceptFor } from './fish-terms.js';

export const bareNo = (v) => String(v ?? '').trim().replace(/^[[(]\s*|\s*[\])]$/g, '').replace(/^[A-Za-z]+\s*/, '').toLowerCase();
const INTRUSIVE = 'Possibly intrusive finds'; // ticked on the context sheet (js/research.js)

/** The latest of some dates: the latest start, then the narrowest */
const latest = (dates) => dates.reduce((m, d) => (!m || d.start > m.start || (d.start === m.start && d.end < m.end) ? d : m), null);

/**
 * matrix: what checkMatrix() returned. finds: the small and bulk find records.
 * Returns {
 *   dates: context no. → [{ label, start, end, finds }], one per period, latest first
 *   flags: [{ number, label, finds, kind: 'sequence' | 'mixed', unsure, evidence: [{ number, label }] }]
 *   suspects: [{ number, label, flagged: [context nos] }]  one context's finds make several later ones look redeposited
 *   intrusive: context nos. left out as evidence ("Possibly intrusive finds" ticked)
 *   unknown: periods that aren't on the list, so can't be put in order
 * }
 */
export function spotDates(matrix, contexts, finds) {
  const { graph, certain, groups, cycles } = matrix;
  const numbers = new Map(contexts.map((c) => [bareNo(c.number), String(c.number)]));
  const dates = new Map();
  const unknown = new Set();
  for (const f of finds) {
    const n = numbers.get(bareNo(f.context)), period = String(f.period || '').trim();
    if (!n || !period) continue;
    const yrs = periodRange(period);
    if (!yrs) { unknown.add(period); continue; }
    const label = conceptFor('period-list', period)?.label || period;
    if (!dates.has(n)) dates.set(n, []);
    const same = dates.get(n).find((d) => d.label === label);
    if (same) same.finds.push(f);
    else dates.get(n).push({ label, start: yrs[0], end: yrs[1] ?? Infinity, finds: [f] });
  }
  for (const list of dates.values()) list.sort((a, b) => b.start - a.start || a.end - b.end);

  const flags = [];
  const intrusive = contexts.filter((c) => dates.has(String(c.number)) && (c.observations || []).includes(INTRUSIVE)).map((c) => String(c.number));
  const result = { dates, flags, suspects: [], intrusive, unknown: [...unknown] };
  if (cycles.length) return result; // no order to compare against until the loops are put right

  // The spot date of each deposit ("same as" numbers together), and which number it came from
  const spot = new Map();
  for (const [root, members] of groups) {
    const all = members.filter((m) => !intrusive.includes(m)).flatMap((m) => (dates.get(m) || []).map((d) => ({ ...d, number: m })));
    if (all.length) spot.set(root, latest(all));
  }
  // Every deposit earlier than this one, nearest first
  const earlier = (from, certainOnly) => {
    const seen = new Set([from]), order = [];
    for (let todo = [from]; todo.length;) {
      const next = [];
      for (const a of todo) for (const b of graph.get(a) || []) {
        if (seen.has(b) || (certainOnly && !certain.has(`${a}|${b}`))) continue;
        seen.add(b); order.push(b); next.push(b);
      }
      todo = next;
    }
    return order;
  };
  const why = (d) => ({ number: d.number, label: d.label });
  for (const [root, members] of groups) {
    if (!members.some((m) => dates.has(m))) continue;
    const below = earlier(root).filter((r) => spot.has(r)), sure = new Set(earlier(root, true));
    for (const m of members) for (const d of dates.get(m) || []) {
      const later = below.filter((r) => spot.get(r).start >= d.end);
      const flag = { number: m, label: d.label, finds: d.finds };
      if (later.length) flags.push({ ...flag, kind: 'sequence', unsure: !later.some((r) => sure.has(r)), evidence: later.map((r) => why(spot.get(r))) });
      else if (spot.get(root)?.start >= d.end) flags.push({ ...flag, kind: 'mixed', unsure: false, evidence: [why(spot.get(root))] });
    }
  }

  // One late find low in the sequence makes everything above it look redeposited: it may be the odd one out
  const alone = new Map();
  for (const f of flags) {
    if (f.kind !== 'sequence' || f.evidence.length !== 1) continue;
    const e = f.evidence[0];
    if (!alone.has(e.number)) alone.set(e.number, { ...e, flagged: new Set() });
    alone.get(e.number).flagged.add(f.number);
  }
  result.suspects = [...alone.values()].filter((s) => s.flagged.size > 1).map((s) => ({ ...s, flagged: [...s.flagged] }));
  return result;
}
