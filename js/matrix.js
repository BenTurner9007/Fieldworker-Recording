// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Stratigraphic checks and a Harris matrix: missing contexts, loops (A above B
// above A), "same as" groups drawn as one deposit, and a layout of contexts into
// rows from latest (top) to earliest (bottom) with only the direct links drawn.
import { LATER_THAN, RECIPROCAL } from './schema.js';

const num = (a, b) => {
  const na = parseFloat(a), nb = parseFloat(b);
  return !isNaN(na) && !isNaN(nb) && na !== nb ? na - nb : String(a).localeCompare(String(b), undefined, { numeric: true });
};

export function checkMatrix(contexts) {
  const known = new Set(contexts.map((c) => String(c.number)));

  // ---- "Same as": one deposit with two (or more) numbers ----
  const parent = new Map();
  const find = (n) => {
    let r = n;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r);
    while (parent.has(n) && parent.get(n) !== r) { const next = parent.get(n); parent.set(n, r); n = next; }
    return r;
  };
  const union = (a, b) => {
    const ra = find(a), rb = find(b);
    if (ra === rb) return;
    const [keep, drop] = num(ra, rb) <= 0 ? [ra, rb] : [rb, ra];
    parent.set(drop, keep);
    parent.set(keep, keep);
  };
  for (const c of contexts) for (const r of c.relationships || []) {
    if (r.rel === 'sameAs' && r.target !== undefined && String(r.target).trim()) union(String(c.number), String(r.target).trim());
  }

  // ---- later → earlier edges between deposits (same-as groups merged) ----
  const graph = new Map();
  const node = (n) => { if (!graph.has(n)) graph.set(n, new Set()); return n; };
  const certainEdge = new Set(); // edges backed by at least one relationship not marked probable/possible
  const conflicts = []; // same as, but also recorded above / below each other
  const referenced = new Set();
  for (const c of contexts) node(find(String(c.number)));
  for (const c of contexts) {
    const me = String(c.number);
    for (const r of c.relationships || []) {
      const t = String(r.target ?? '').trim();
      if (!t) continue;
      referenced.add(t);
      let later, earlier;
      if (LATER_THAN.includes(r.rel)) [later, earlier] = [me, t];
      else if (LATER_THAN.includes(RECIPROCAL[r.rel])) [later, earlier] = [t, me];
      else { node(find(t)); continue; } // abuts / same as: no order
      const a = node(find(later)), b = node(find(earlier));
      if (a === b) { conflicts.push({ from: later, to: earlier, rel: r.rel }); continue; }
      graph.get(a).add(b);
      if (!r.certainty) certainEdge.add(a + '|' + b);
    }
  }

  // Members of each deposit, e.g. 1006 → ['1006', '1010']
  const groups = new Map();
  for (const n of new Set([...known, ...referenced])) {
    const r = find(n);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(n);
  }
  for (const m of groups.values()) m.sort(num);

  const missing = [...referenced].filter((n) => !known.has(n)).sort(num);

  // ---- Loops (DFS with colours) ----
  const cycles = [];
  const state = new Map();
  const stack = [];
  const visit = (n) => {
    state.set(n, 1);
    stack.push(n);
    for (const m of graph.get(n)) {
      if (state.get(m) === 1) cycles.push([...stack.slice(stack.indexOf(m)), m]);
      else if (!state.get(m)) visit(m);
    }
    stack.pop();
    state.set(n, 2);
  };
  for (const n of graph.keys()) if (!state.get(n)) visit(n);

  // Deposits with no order to anything (shown apart from the matrix)
  const hasEdge = new Set();
  for (const [a, kids] of graph) if (kids.size) { hasEdge.add(a); for (const b of kids) hasEdge.add(b); }
  const isolated = [...graph.keys()].filter((n) => !hasEdge.has(n) && known.has(n)).sort(num);

  // ---- Harris matrix layout (only with no loops) ----
  let levels = [];
  let lines = [];
  if (!cycles.length) {
    const parents = new Map([...graph.keys()].map((n) => [n, []]));
    for (const [a, kids] of graph) for (const b of kids) parents.get(b).push(a);
    // Row = longest chain of later deposits above it
    const depth = new Map();
    const d = (n) => {
      if (depth.has(n)) return depth.get(n);
      depth.set(n, 0);
      const v = parents.get(n).reduce((m, p) => Math.max(m, d(p) + 1), 0);
      depth.set(n, v);
      return v;
    };
    for (const n of hasEdge) d(n);

    // Only direct links: drop a→b when b can also be reached from a another way
    const reach = (from, to, skip) => {
      const seen = new Set(), todo = [...graph.get(from)].filter((x) => x !== skip);
      while (todo.length) {
        const x = todo.pop();
        if (x === to) return true;
        if (seen.has(x)) continue;
        seen.add(x);
        todo.push(...graph.get(x));
      }
      return false;
    };
    for (const [a, kids] of graph) for (const b of kids) {
      if (!reach(a, b, b)) lines.push({ from: a, to: b, uncertain: !certainEdge.has(a + '|' + b) });
    }

    // Sit each deposit just above the highest thing it seals (cut 1003 straight
    // above natural 1002, not up beside the topsoil), so long lines are few
    const kids = new Map([...hasEdge].map((n) => [n, []]));
    for (const l of lines) kids.get(l.from).push(l.to);
    for (const n of [...hasEdge].sort((x, y) => depth.get(y) - depth.get(x))) {
      if (kids.get(n).length) depth.set(n, Math.min(...kids.get(n).map((k) => depth.get(k))) - 1);
    }
    // No empty rows left behind
    const used = [...new Set(depth.values())].sort((a, b) => a - b);
    for (const [n, v] of depth) depth.set(n, used.indexOf(v));
    for (const n of hasEdge) (levels[depth.get(n)] ||= []).push(n);
    levels = levels.map((l) => (l || []).sort(num));

    // A line that skips rows gets a waypoint in each row it passes (ids "~line~row"),
    // ordered with the boxes so it runs between them, never through one
    const down = new Map(), up = new Map();
    const link = (a, b) => { (down.get(a) || down.set(a, []).get(a)).push(b); (up.get(b) || up.set(b, []).get(b)).push(a); };
    lines.forEach((l, i) => {
      const r1 = depth.get(l.from), r2 = depth.get(l.to);
      l.via = [];
      let prev = l.from;
      for (let r = r1 + 1; r < r2; r++) {
        const w = `~${i}~${r}`;
        levels[r].push(w);
        l.via.push(w);
        link(prev, w);
        prev = w;
      }
      link(prev, l.to);
    });

    // Order each row to keep lines short and uncrossed (average position of neighbours)
    const pos = new Map();
    const setPos = () => levels.forEach((row) => row.forEach((n, i) => pos.set(n, (i + 0.5) / row.length)));
    setPos();
    const avg = (ns, own) => (ns && ns.length ? ns.reduce((t, x) => t + pos.get(x), 0) / ns.length : pos.get(own));
    for (let pass = 0; pass < 8; pass++) {
      const goingDown = pass % 2 === 0;
      const order = goingDown ? levels.map((_, i) => i).slice(1) : levels.map((_, i) => i).reverse().slice(1);
      for (const i of order) {
        levels[i] = [...levels[i]].sort((x, y) => avg((goingDown ? up : down).get(x), x) - avg((goingDown ? up : down).get(y), y) || num(x, y));
        setPos();
      }
    }
  }

  // Relationships marked probable / possible (each pair once, from the later side)
  const pairs = new Map();
  for (const c of contexts) for (const r of c.relationships || []) {
    if (!r.certainty) continue;
    const pair = [String(c.number), String(r.target)].sort().join('|');
    if (!pairs.has(pair) || LATER_THAN.includes(r.rel)) pairs.set(pair, { from: String(c.number), rel: r.rel, to: String(r.target), certainty: r.certainty });
  }
  const uncertain = [...pairs.values()];

  return { missing, cycles, conflicts, levels, lines, groups, isolated, uncertain };
}
