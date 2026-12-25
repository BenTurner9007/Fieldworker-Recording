// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// The Harris matrix as it is drawn, with spot dates and a frame for each intervention: the app's
// Matrix tab and the web map's Matrix button. Layout: js/matrix.js. Dates: js/dating.js. Styles: css/matrix.css.
import { groupByLane } from './matrix.js';
import { bareNo } from './dating.js';
import { dateText as modelText } from './chronology.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** context number → its intervention, or '' */
export const laneOfContext = (contexts) => {
  const lanes = new Map(contexts.map((c) => [String(c.number), bareNo(c.intervention)]));
  return (n) => lanes.get(n) || '';
};

// ---- Finds older than the deposit they came from ----
export function redepositedHTML(dating, link) {
  const { flags, suspects, intrusive } = dating;
  const what = (f) => `${esc(f.label)} (${f.finds.map((x) => (x.type === 'find' ? `SF${esc(bareNo(x.number))} ${esc(x.objectType || x.material || 'find')}` : esc(x.material || 'bulk find')) + (Number(x.count) > 1 ? ` × ${esc(x.count)}` : '')).join(', ')})`;
  const list = (ev) => ev.slice(0, 3).map((e) => `${link(e.number)} (${esc(e.label)})`).join(', ') + (ev.length > 3 ? ` and ${ev.length - 3} more` : '');
  const seq = flags.filter((f) => f.kind === 'sequence'), mixed = flags.filter((f) => f.kind === 'mixed');
  const left = intrusive.length ? `<p class="muted">Not used to date anything above, because “Possibly intrusive finds” is ticked: ${intrusive.map(link).join(' ')}</p>` : '';
  if (!flags.length) return left && `<div class="panel">${left}</div>`;
  return `<div class="panel warn"><h3>⚠ Likely redeposited finds (${flags.length})</h3>
    ${seq.length ? `<p>Older than finds from contexts <strong>earlier</strong> in the sequence, so probably disturbed from older deposits:</p>
      <ul>${seq.map((f) => `<li>${link(f.number)} ${what(f)}: but the context is later than ${list(f.evidence)}${f.unsure ? ' <span class="tag">relies on a probable / possible relationship</span>' : ''}</li>`).join('')}</ul>` : ''}
    ${mixed.length ? `<p>Older than other finds from the <strong>same</strong> context:</p>
      <ul>${mixed.map((f) => `<li>${link(f.number)} ${what(f)}: found with ${esc(f.evidence[0].label)} finds</li>`).join('')}</ul>` : ''}
    ${suspects.length ? `<p><strong>Or is the later find the odd one out?</strong> These are each the only reason several contexts are listed, so check for intrusive finds or a wrong relationship:</p>
      <ul>${suspects.map((s) => `<li>${link(s.number)} (${esc(s.label)}): behind ${s.flagged.map(link).join(' ')}</li>`).join('')}</ul>` : ''}
    ${left}<p class="muted">From field IDs, so a prompt to check, not a final date.</p></div>`;
}

/**
 * Draw the matrix into $wrap and return its <svg>.
 *   matrix: checkMatrix()   dating: spotDates()   interventions: bare no. → record
 *   grouped: a frame for each intervention   saved: { box id: { x, y } } moved by hand
 *   link(type, record): the attributes of the <a> that opens it
 *   onMove({ box id: { x, y } }): boxes can be dragged, and this saves them. Left out: they stay put
 *   current: a context number to pick out
 *   model: modelDates() (js/chronology.js), to show its likely dates in place of the spot dates
 */
export function drawMatrix($wrap, { matrix, dating, contexts, interventions, grouped, saved = {}, link, onMove = null, current = '', model = null }) {
  const { levels, lines, groups } = matrix;
  const byNo = new Map(contexts.map((c) => [String(c.number), c]));
  const laneOf = laneOfContext(contexts);
  saved ||= {};
  const CH = 8.4, PAD = 10, BH = 30, GAPX = 16, GAPY = 46, M = 12, SNAP = 4;
  const label = (n) => {
    const c = byNo.get(n);
    return !c ? n : c.contextType === 'Cut' ? `[${n}]` : `(${n})`;
  };
  // Under the numbers: the spot date, and ⚠ the periods that look redeposited
  const modelled = new Map([...(model?.deposits.values() || [])].flatMap((d) => d.nums.map((n) => [n, d])));
  const dateLine = (nums) => {
    if (model) return { spot: modelText(modelled.get(nums[0])), old: '' };
    const old = [...new Set(dating.flags.filter((f) => nums.includes(f.number)).map((f) => f.label))];
    const spot = nums.flatMap((n) => dating.dates.get(n) || []).sort((p, q) => q.start - p.start || p.end - q.end)[0]?.label;
    return { spot: spot && !old.includes(spot) ? spot : '', old: old.length ? `⚠ ${old[0]}${old.length > 1 ? ` +${old.length - 1}` : ''}` : '' };
  };
  // Box per deposit: its numbers side by side with "=" between (others: the same deposit in other interventions)
  const makeBox = (nums, elsewhere = []) => {
    const parts = [...nums.map((m) => ({ n: m, t: label(m) })), ...elsewhere.map((m) => ({ n: m, t: label(m), other: true }))];
    const date = dateLine(nums), dateText = [date.spot, date.old].filter(Boolean).join('  ');
    const numW = parts.reduce((t, p) => t + p.t.length * CH, 0) + (parts.length - 1) * 3 * CH;
    return { parts, nums, date, numW, w: PAD * 2 + Math.max(numW, dateText.length * 6.8), h: dateText ? BH + 17 : BH };
  };
  let box = new Map(), links = lines, lanes = [];
  const PADF = 9, HEAD = 36; // inside an intervention's frame, and its title
  const laneName = (lane) => {
    const i = interventions.get(lane), t = String(i?.monumentType || '').split(';')[0].trim();
    return { title: `Int. ${i?.number ?? lane}`, sub: t.length > 18 ? t.slice(0, 17) + '…' : t, id: i?.id };
  };
  if (grouped) {
    const g = groupByLane(matrix, contexts, laneOf);
    for (const [id, n] of g.nodes) box.set(id, Object.assign(n, makeBox(n.nums, n.others)));
    g.place({ x0: M, y0: M, gapX: GAPX, laneGap: 14, pad: PADF, head: HEAD, minW: (l) => { const t = laneName(l); return Math.max(t.title.length * 7.6, t.sub.length * 6.4); } });
    links = g.links; lanes = g.lanes;
  } else {
    for (const row of levels) for (const n of row) box.set(n, n.startsWith('~') ? { via: true, w: 4, h: BH } : makeBox(groups.get(n) || [n])); // ~: where a long line passes this row
    // Automatic layout: rows centred under each other
    const rowW = levels.map((row) => row.reduce((t, n) => t + box.get(n).w, 0) + (row.length - 1) * GAPX);
    const autoW = Math.max(...rowW) + M * 2;
    levels.forEach((row, i) => {
      let x = M + (autoW - M * 2 - rowW[i]) / 2;
      for (const n of row) { const b = box.get(n); b.x = x; b.y = M + i * (BH + GAPY); x += b.w + GAPX; }
    });
  }
  // …then where people have moved boxes
  for (const [n, b] of box) if (saved[n] && !b.via) { b.x = saved[n].x; b.y = saved[n].y; }

  const f = (v) => v.toFixed(1);
  const lineD = (l) => {
    const a = box.get(l.from), b = box.get(l.to);
    const x1 = a.x + a.w / 2, x2 = b.x + b.w / 2;
    // Grouped: down, across at this link's own height, down (through any rows it passes)
    if (l.bend && a.y + a.h <= l.bend[0] && b.y >= l.bend[l.bend.length - 1]) {
      return `M${f(x1)} ${f(a.y + a.h)}` + l.path.slice(1).map((p, i) => `V${f(l.bend[i])}H${f(p.x + p.w / 2)}`).join('') + `V${f(b.y)}`;
    }
    // Harris-style: down from the later box, across, down into the earlier one.
    // A line that skips rows runs down the gaps kept for it in each row (unless a box was dragged out of order).
    const via = grouped ? [] : (l.via || []).map((v) => box.get(v)).filter(Boolean);
    if (via.length && via.every((v, i) => v.y >= (i ? via[i - 1].y + BH : a.y + a.h)) && b.y >= via[via.length - 1].y + BH) {
      let d = `M${f(x1)} ${f(a.y + a.h)}`, y = a.y + a.h;
      for (const p of [...via.map((v) => ({ x: v.x + v.w / 2, top: v.y, bot: v.y + BH })), { x: x2, top: b.y, bot: null }]) {
        const ym = (y + p.top) / 2;
        d += `V${f(ym)}H${f(p.x)}V${f(p.top)}`;
        if (p.bot != null) { d += `V${f(p.bot)}`; y = p.bot; }
      }
      return d;
    }
    const [y1, y2] = b.y >= a.y + a.h ? [a.y + a.h, b.y] : [a.y, b.y + b.h];
    const ym = (y1 + y2) / 2;
    return `M${f(x1)} ${f(y1)}V${f(ym)}H${f(x2)}V${f(y2)}`;
  };
  const nodeHTML = (n, b) => {
    let tx = (b.w - b.numW) / 2;
    const txt = b.parts.map((p, i) => {
      const c = byNo.get(p.n);
      const eq = i ? `<text class="mx-eq" x="${(tx + CH * 1.5).toFixed(1)}" y="20" text-anchor="middle">=</text>` : '';
      if (i) tx += 3 * CH;
      const el = c ? `<a ${link('context', c)}><text class="mx-no${p.other ? ' other' : ''}" x="${tx.toFixed(1)}" y="20">${esc(p.t)}</text></a>`
        : `<text class="mx-no missing" x="${tx.toFixed(1)}" y="20">${esc(p.t)}</text>`;
      tx += p.t.length * CH;
      return eq + el;
    }).join('');
    const miss = b.nums.every((m) => !byNo.has(m));
    const { spot, old } = b.date;
    const when = spot || old ? `<text class="mx-date" x="${(b.w / 2).toFixed(1)}" y="38" text-anchor="middle">${spot ? `<tspan>${esc(spot)}</tspan>` : ''}${old ? `<tspan class="old">${spot ? '\u00a0\u00a0' : ''}${esc(old)}</tspan>` : ''}</text>` : '';
    return `<g class="mx-node${current && b.nums.includes(String(current)) ? ' current' : ''}" data-n="${esc(n)}" transform="translate(${b.x.toFixed(1)},${b.y.toFixed(1)})">
      <rect class="mx-box${miss ? ' missing' : ''}${b.parts.length > 1 ? ' same' : ''}${old ? ' old' : ''}" width="${b.w.toFixed(1)}" height="${b.h}" rx="4"/>${txt}${when}</g>`;
  };
  // A frame round each intervention's boxes, wherever they have been dragged
  const frames = () => lanes.map((lane) => {
    const t = laneName(lane), bs = [...box.values()].filter((b) => b.lane === lane);
    const x = Math.min(...bs.map((b) => b.x)), x2 = Math.max(...bs.map((b) => b.x + b.w)), y = Math.min(...bs.map((b) => b.y)), y2 = Math.max(...bs.map((b) => b.y + b.h));
    const w = Math.max(x2 - x, t.title.length * 7.6, t.sub.length * 6.4) + PADF * 2, left = (x + x2 - w) / 2, top = y - HEAD;
    const title = `<text class="mx-lane-t" x="${f(left + PADF)}" y="${f(top + 15)}">${esc(t.title)}</text>`;
    return { x2: left + w, y2: y2 + PADF,
      rect: `<rect class="mx-lane" x="${f(left)}" y="${f(top)}" width="${f(w)}" height="${f(y2 + PADF - top)}" rx="8"/>`,
      text: `${t.id ? `<a ${link('intervention', t)}>${title}</a>` : title}<text class="mx-lane-s" x="${f(left + PADF)}" y="${f(top + 28)}">${esc(t.sub)}</text>` };
  });
  const drawFrames = () => {
    const fs = frames();
    $svg.querySelector('.mx-lanes').innerHTML = fs.map((x) => x.rect).join('');
    $svg.querySelector('.mx-titles').innerHTML = fs.map((x) => x.text).join('');
  };
  const size = () => {
    let w = 0, h = 0;
    for (const b of box.values()) { w = Math.max(w, b.x + b.w); h = Math.max(h, b.y + b.h); }
    for (const x of frames()) { w = Math.max(w, x.x2); h = Math.max(h, x.y2); }
    return [w + M + 60, h + M + 40]; // room to drag further right / down
  };
  const [W, H] = size();
  $wrap.innerHTML = `<svg class="matrix${onMove ? ' moves' : ''}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Harris matrix">
    <g class="mx-lanes"></g><g class="mx-lines">${links.map((l, i) => `<path class="mx-line${l.uncertain ? ' unsure' : ''}" data-i="${i}" d="${lineD(l)}"/>`).join('')}</g><g class="mx-titles"></g>
    <g class="mx-nodes">${[...box].filter(([, b]) => !b.via).map(([n, b]) => nodeHTML(n, b)).join('')}</g></svg>`;
  const $svg = $wrap.querySelector('svg');
  drawFrames();
  const $lines = [...$svg.querySelectorAll('.mx-line')];
  const redrawLines = (n) => links.forEach((l, i) => { if (!n || l.from === n || l.to === n) $lines[i].setAttribute('d', lineD(l)); });
  const fit = () => { const [w, h] = size(); $svg.setAttribute('width', w); $svg.setAttribute('height', h); $svg.setAttribute('viewBox', `0 0 ${w} ${h}`); };

  if (!onMove) return $svg;

  // Drag: pointer moves more than a few px = move the box; otherwise a tap opens the context
  let drag = null;
  $svg.addEventListener('pointerdown', (e) => {
    const g = e.target.closest('.mx-node');
    if (!g || e.button > 0) return;
    const b = box.get(g.dataset.n);
    drag = { g, n: g.dataset.n, b, sx: e.clientX, sy: e.clientY, ox: b.x, oy: b.y, moved: false, id: e.pointerId };
  });
  $svg.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    if (!drag.moved) { drag.moved = true; drag.g.classList.add('dragging'); $svg.setPointerCapture(e.pointerId); drag.g.parentNode.append(drag.g); }
    e.preventDefault();
    const snap = (v) => Math.round(v / SNAP) * SNAP;
    drag.b.x = Math.max(M / 2, snap(drag.ox + dx));
    drag.b.y = Math.max(M / 2, snap(drag.oy + dy));
    drag.g.setAttribute('transform', `translate(${drag.b.x},${drag.b.y})`);
    redrawLines(drag.n);
    if (drag.b.lane) drawFrames();
  });
  const end = async (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.moved) return; // a tap: the link opens as normal
    d.g.classList.remove('dragging');
    // Swallow the click that follows a drag, so it doesn't open the context
    $svg.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); }, { capture: true, once: true });
    fit();
    await onMove({ [d.n]: { x: d.b.x, y: d.b.y } });
  };
  $svg.addEventListener('pointerup', end);
  $svg.addEventListener('pointercancel', end);
  return $svg;
}

// Print colours for the picture, on the shapes themselves: QGIS and Word don't follow a stylesheet
const MONO = { 'font-family': 'Courier New, Courier, monospace', 'font-size': 14, 'font-weight': 'bold' }, SANS = { 'font-family': 'Arial, Helvetica, sans-serif' };
const PRINT = [
  ['.mx-line', { fill: 'none', stroke: '#111', 'stroke-width': 1.4 }], ['.mx-line.unsure', { 'stroke-dasharray': '4 3' }],
  ['.mx-box', { fill: '#fff', stroke: '#111', 'stroke-width': 1.2 }], ['.mx-box.missing', { stroke: '#888', 'stroke-dasharray': '3 2' }],
  ['.mx-box.old', { fill: '#fff1cf', stroke: '#8a5a00' }],
  ['.mx-lane', { fill: '#eef3fa', stroke: '#9db4d3', 'stroke-width': 1 }],
  ['.mx-no, .mx-eq', { ...MONO, fill: '#111' }], ['.mx-no.other', { fill: '#666', 'font-weight': 'normal' }],
  ['.mx-date', { ...SANS, 'font-size': 11, 'font-weight': 'bold', fill: '#111' }], ['.mx-date .old', { fill: '#8a5a00' }],
  ['.mx-lane-t', { ...SANS, 'font-size': 13, 'font-weight': 'bold', fill: '#111' }], ['.mx-lane-s', { ...SANS, 'font-size': 11, fill: '#555' }],
];
/** The drawn matrix as an SVG file: no links, print colours, for a report or a QGIS print layout */
export function matrixFile($svg) {
  const svg = $svg.cloneNode(true);
  for (const [sel, attrs] of PRINT) for (const el of svg.querySelectorAll(sel)) for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  // A pale edge round the frame titles, so a line behind doesn't strike them through
  for (const t of svg.querySelectorAll('.mx-lane-t, .mx-lane-s')) {
    const edge = t.cloneNode(true);
    for (const [k, v] of [['fill', '#eef3fa'], ['stroke', '#eef3fa'], ['stroke-width', 4], ['stroke-linejoin', 'round']]) edge.setAttribute(k, v);
    t.before(edge);
  }
  for (const a of svg.querySelectorAll('a')) a.replaceWith(...a.childNodes);
  for (const el of svg.querySelectorAll('[class], [data-n], [data-i]')) for (const k of ['class', 'data-n', 'data-i']) el.removeAttribute(k);
  svg.removeAttribute('class'); svg.removeAttribute('style');
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(svg)}`;
}
