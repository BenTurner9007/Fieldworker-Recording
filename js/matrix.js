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

  return { missing, cycles, conflicts, levels, lines, groups, isolated, uncertain, graph, certain: certainEdge };
}

/**
 * The matrix with each intervention in its own column. Rows are the same as the plain matrix, so
 * latest is still at the top, right across the site. A deposit recorded under different numbers in
 * several interventions ("same as") gets a box in each.
 *   result: what checkMatrix() returned.   laneOf(number): its intervention, or ''.
 * Returns { nodes: id → { id, lane, nums, others, row }, links: [{ from, to, uncertain, via }],
 *   lanes: [intervention …], place(size) } where place() sets x and y on everything.
 */
export function groupByLane(result, contexts, laneOf) {
  const { levels, lines, groups } = result;
  const nodes = new Map(), idOf = new Map();
  levels.forEach((row, r) => {
    for (const root of row) {
      if (root.startsWith('~')) continue;
      const members = groups.get(root) || [root];
      const home = members.map(laneOf).find(Boolean) || ''; // numbers with no intervention stay with one that has
      for (const m of members) {
        const lane = laneOf(m) || home, id = `${root}@${lane}`;
        if (!nodes.has(id)) nodes.set(id, { id, lane, nums: [], row: r, others: [] });
        nodes.get(id).nums.push(m);
        idOf.set(m, id);
      }
      for (const id of new Set(members.map((m) => idOf.get(m)))) nodes.get(id).others = members.filter((m) => idOf.get(m) !== id);
    }
  });

  // The direct links, between the boxes they were recorded on
  const direct = new Set(lines.map((l) => `${l.from}|${l.to}`));
  const links = new Map();
  for (const c of contexts) for (const r of c.relationships || []) {
    const me = String(c.number), t = String(r.target ?? '').trim();
    const [later, earlier] = LATER_THAN.includes(r.rel) ? [me, t] : LATER_THAN.includes(RECIPROCAL[r.rel]) ? [t, me] : [];
    const from = idOf.get(later), to = idOf.get(earlier);
    if (!from || !to || !direct.has(`${from.split('@')[0]}|${to.split('@')[0]}`)) continue;
    const l = links.get(`${from}|${to}`) || { from, to, uncertain: true, via: [] };
    if (!r.certainty) l.uncertain = false;
    links.set(`${from}|${to}`, l);
  }

  // Long links get a waypoint in each row they pass, in the column they are heading for
  const all = [...links.values()];
  const rows = levels.map(() => []);
  for (const n of nodes.values()) rows[n.row].push(n);
  const up = new Map(), down = new Map();
  const join = (a, b) => { (down.get(a) || down.set(a, []).get(a)).push(b); (up.get(b) || up.set(b, []).get(b)).push(a); };
  all.forEach((l, i) => {
    const a = nodes.get(l.from), b = nodes.get(l.to);
    let prev = a;
    for (let r = a.row + 1; r < b.row; r++) {
      const w = { id: `~${i}~${r}`, lane: b.lane || a.lane, row: r, pass: true, w: 4 };
      rows[r].push(w); l.via.push(w); join(prev, w); prev = w;
    }
    join(prev, b);
    l.path = [a, ...l.via, b];
  });
  const lanes = [...new Set([...nodes.values()].map((n) => n.lane).filter(Boolean))].sort(num);

  /** Sizes: gapX, laneGap, pad (inside a frame), head (its title), minW(lane). Each node needs w and h first. */
  const place = ({ x0, y0, gapX, laneGap, pad, head, minW }) => {
    // A row with nothing but site-wide contexts (topsoil, natural) is centred over the lot
    const wide = rows.map((row) => row.every((n) => !n.lane && !n.pass));
    const rowW = (ns) => ns.reduce((t, n) => t + n.w, 0) + Math.max(0, ns.length - 1) * gapX;
    const order = [...lanes];
    if (rows.some((row, r) => !wide[r] && row.some((n) => !n.lane))) order.splice(Math.ceil(lanes.length / 2), 0, '');
    let x = x0;
    const cols = order.map((lane) => {
      const w = Math.max(lane ? minW(lane) : 0, ...rows.map((row, r) => (wide[r] ? 0 : rowW(row.filter((n) => n.lane === lane)))));
      const col = { lane, x: x + pad, w };
      x += w + pad * 2 + laneGap;
      return col;
    });
    const total = Math.max(x - laneGap, x0 + Math.max(...rows.map((row, r) => (wide[r] ? rowW(row) : 0))));
    const set = (ns, left, w) => { let at = left + (w - rowW(ns)) / 2; for (const n of ns) { n.x = at; at += n.w + gapX; } };
    const setRow = (r) => {
      if (wide[r]) set(rows[r], x0, total - x0);
      else for (const c of cols) set(rows[r].filter((n) => n.lane === c.lane), c.x, c.w);
    };
    const mid = (n) => n.x + n.w / 2;
    rows.forEach((_, r) => setRow(r));
    for (let pass = 0; pass < 8; pass++) {
      const near = pass % 2 ? down : up;
      const avg = new Map();
      for (const r of pass % 2 ? rows.map((_, i) => i).reverse() : rows.keys()) {
        for (const n of rows[r]) { const ns = near.get(n); avg.set(n, ns ? ns.reduce((t, m) => t + mid(m), 0) / ns.length : mid(n)); }
        rows[r].sort((a, b) => avg.get(a) - avg.get(b) || num(a.id, b.id));
        setRow(r);
      }
    }

    // Between two rows, links that share neither end run at different heights, so they can't be read as joined
    const top = new Map(lanes.map((l) => [l, Math.min(...[...nodes.values()].filter((n) => n.lane === l).map((n) => n.row))]));
    const titles = (r) => ([...top.values()].includes(r) ? head : 0); // room for the titles of frames starting on this row
    let y = y0 + titles(0);
    rows.forEach((row, r) => {
      const h = Math.max(30, ...row.filter((n) => !n.pass).map((n) => n.h));
      for (const n of row) { n.y = y; if (n.pass) n.h = h; }
      const runs = new Map();
      for (const l of all) {
        const i = l.path.findIndex((n) => n.row === r);
        if (i < 0 || i === l.path.length - 1) continue;
        const a = l.path[i], b = l.path[i + 1];
        const key = up.get(b).length > down.get(a).length ? b : a;
        const run = runs.get(key) || runs.set(key, { a: Infinity, b: -Infinity, links: [] }).get(key);
        run.a = Math.min(run.a, mid(a), mid(b)); run.b = Math.max(run.b, mid(a), mid(b));
        run.links.push([l, i]);
      }
      const tracks = [];
      for (const run of [...runs.values()].sort((p, q) => p.a - q.a)) {
        let t = tracks.findIndex((end) => end + 6 < run.a);
        if (t < 0) t = tracks.push(0) - 1;
        tracks[t] = run.b;
        for (const [l, i] of run.links) (l.bend ||= [])[i] = y + h + pad + 6 + t * 8;
      }
      y += h + pad + 12 + Math.max(1, tracks.length) * 8 + titles(r + 1);
    });
  };
  return { nodes, links: all, lanes, place };
}
