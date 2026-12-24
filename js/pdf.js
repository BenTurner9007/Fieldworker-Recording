// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Turns simple HTML (tables, headings, the matrix SVGs) into a PDF file with real, selectable text.
// The browser lays the page out in a hidden box, in the same font the PDF uses; each line of text,
// cell border and matrix box is then drawn in the PDF where the browser put it.
// jsPDF and the fonts are only fetched the first time a PDF is made.
const FAMILY = 'OpenTrowel PDF';
const PX = 25.4 / 96; // CSS pixels to millimetres
const PT = 72 / 25.4; // millimetres to points
const ASCENT = 0.905 / (0.905 + 0.212); // Arimo: baseline, as a share of the line box

const CSS = `:host { all: initial; }
* { font-family: '${FAMILY}' !important; font-kerning: none !important; font-variant-ligatures: none !important; font-style: normal !important; letter-spacing: 0 !important; }
.doc { color: #111; font-size: 9pt; line-height: 1.25; background: #fff; }
h1 { font-size: 15pt; margin: 0 0 2pt; } h2 { font-size: 12pt; margin: 0 0 2pt; } h3 { font-size: 9.5pt; margin: 8pt 0 4pt; }
p { margin: 0 0 6pt; } .muted { color: #555; }
td, th { overflow-wrap: anywhere; }
table.reg { width: 100%; border-collapse: collapse; font-size: 7.5pt; }
table.reg th, table.reg td { border: 1px solid #999; padding: 2pt 3pt; text-align: left; vertical-align: top; overflow-wrap: break-word; white-space: pre-line; }
table.reg th { background: #e9ebef; } table.reg .nw { white-space: nowrap; }
.mx svg { display: block; max-width: 100%; height: auto; max-height: 110mm; }`;

let kit = null; // { jsPDF, fonts: { normal, bold } as base64 }
function loadKit() {
  kit ||= (async () => {
    if (!window.jspdf) {
      await new Promise((ok, no) => {
        const s = document.createElement('script');
        s.src = new URL('./vendor/jspdf/jspdf.umd.min.js', import.meta.url);
        s.onload = ok;
        s.onerror = () => no(new Error('the PDF maker didn’t load. Check your connection'));
        document.head.append(s);
      });
    }
    const fonts = {};
    for (const [style, weight] of [['normal', '400'], ['bold', '700']]) {
      const res = await fetch(new URL(`../fonts/arimo-${weight}.ttf`, import.meta.url));
      if (!res.ok) throw new Error('the PDF font didn’t load. Check your connection');
      const buf = await res.arrayBuffer();
      let bin = '';
      const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
      fonts[style] = btoa(bin);
      document.fonts.add(await new FontFace(FAMILY, buf, { weight }).load());
    }
    return { jsPDF: window.jspdf.jsPDF, fonts };
  })().catch((e) => { kit = null; throw e; });
  return kit;
}

// What the fonts can show. Decorative marks are left out; a letter they lack becomes "?"
const NOT_IN_FONT = /[^\t\n\r\u0020-\u024F\u0259\u02C6-\u02DD\u0370-\u03FF\u0400-\u045F\u1E00-\u1EFF\u2010-\u2044\u2070-\u209F\u20AC\u2116\u2122\u2150-\u215E\u2190-\u2195\u2200-\u2265\u2500-\u25FF]/gu;
const printable = (s) => s.normalize('NFC').replace(NOT_IN_FONT, (c) => (/[\p{L}\p{N}]/u.test(c) ? '?' : ''));

/** 'rgb(1, 2, 3)' → [1, 2, 3]; null when there is nothing to draw */
function rgb(c) {
  const m = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(c || '');
  return m && m[4] !== '0' ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** One text node as lines: [{ s, x, top, h }] in page pixels */
function linesOf(node) {
  const out = [];
  const range = document.createRange();
  const put = (from, to) => {
    range.setStart(node, from);
    range.setEnd(node, to);
    const rects = [...range.getClientRects()].filter((r) => r.width);
    if (!rects.length) return;
    if (rects.length > 1 && to - from > 1 && rects.some((r) => Math.abs(r.top - rects[0].top) > 1)) { // a long word split over two lines
      for (let i = from; i < to; i++) put(i, i + 1);
      return;
    }
    const r = rects[0];
    const last = out[out.length - 1];
    const s = node.data.slice(from, to);
    if (last && Math.abs(last.top - r.top) < 1 && r.left >= last.right - 1) { last.s += (last.end < from ? ' ' : '') + s; last.right = r.right; last.end = to; }
    else out.push({ s, x: r.left, right: r.right, top: r.top, h: r.height, end: to });
  };
  for (const m of node.data.matchAll(/[^ \t\n\r]+/g)) put(m.index, m.index + m[0].length);
  return out;
}

/** Everything to draw in a laid-out section, in mm from its top left corner, and what must not be split */
function measure(root) {
  const o = root.getBoundingClientRect();
  const X = (v) => (v - o.left) * PX;
  const Y = (v) => (v - o.top) * PX;
  const ops = [];
  const keep = [];
  const head = root.querySelector('table.reg thead');
  const inHead = (el) => !!head && head.contains(el);
  const walk = (el) => {
    const cs = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    const tag = el.tagName.toLowerCase();
    const box = { x: X(b.left), y: Y(b.top), w: b.width * PX, h: b.height * PX, head: inHead(el) };
    if (tag === 'svg') return svg(el);
    if (tag === 'tr' || el.classList.contains('mx')) keep.push([box.y, box.y + box.h]);
    const fill = rgb(cs.backgroundColor);
    if (fill && tag !== 'table' && !el.classList.contains('doc')) ops.push({ ...box, op: 'rect', fill });
    if (tag === 'td' || tag === 'th' || tag === 'table') {
      const w = parseFloat(cs.borderTopWidth) * PX;
      if (w) ops.push({ ...box, op: 'rect', stroke: rgb(cs.borderTopColor), lw: w });
    }
    for (const n of el.childNodes) {
      if (n.nodeType === 1) walk(n);
      else if (n.nodeType === 3 && n.data.trim()) {
        for (const l of linesOf(n)) {
          const y = Y(l.top);
          const h = l.h * PX;
          keep.push([y, y + h]);
          ops.push({ op: 'text', s: l.s, x: X(l.x), y, h, base: y + h * ASCENT, size: parseFloat(cs.fontSize) * PX * PT, bold: Number(cs.fontWeight) >= 600, color: rgb(cs.color) || [0, 0, 0], head: box.head });
        }
      }
    }
  };
  const svg = (root2) => {
    for (const el of root2.querySelectorAll('rect,path,line,text')) {
      const cs = getComputedStyle(el);
      const m = el.getScreenCTM(); // the matrices only move and scale
      const k = m.a * PX;
      const x = (v) => X(m.a * v + m.e);
      const y = (v) => Y(m.d * v + m.f);
      const n = (a) => Number(el.getAttribute(a)) || 0;
      const paint = { fill: rgb(cs.fill), stroke: rgb(cs.stroke), lw: parseFloat(cs.strokeWidth) * k, dash: cs.strokeDasharray === 'none' ? null : cs.strokeDasharray.split(/[ ,]+/).map((v) => parseFloat(v) * k) };
      if (el.tagName === 'rect') ops.push({ op: 'rect', x: x(n('x')), y: y(n('y')), w: n('width') * k, h: n('height') * k, r: n('rx') * k, ...paint });
      else if (el.tagName === 'text') {
        const w = el.getComputedTextLength() * k;
        const at = x(n('x')) - ({ middle: w / 2, end: w }[cs.textAnchor] || 0);
        const size = parseFloat(cs.fontSize) * k;
        if (el.textContent.trim()) ops.push({ op: 'text', s: el.textContent, x: at, y: y(n('y')) - size, h: size, base: y(n('y')), size: size * PT, bold: Number(cs.fontWeight) >= 600, color: paint.fill || [0, 0, 0] });
      } else {
        const pts = []; // corners of a line made of M, L, H and V
        let cx = 0, cy = 0;
        const d = el.tagName === 'line' ? `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}` : el.getAttribute('d') || '';
        for (const [, c, args] of d.matchAll(/([MLHV])([^A-Za-z]*)/g)) {
          const v = (args.match(/-?[\d.]+/g) || []).map(Number);
          for (let i = 0; i < v.length; i += c === 'H' || c === 'V' ? 1 : 2) {
            const from = [x(cx), y(cy)];
            if (c === 'H') cx = v[i]; else if (c === 'V') cy = v[i]; else { cx = v[i]; cy = v[i + 1]; }
            if (c !== 'M' || i) pts.push([from, [x(cx), y(cy)]]);
          }
        }
        for (const [a, b2] of pts) ops.push({ op: 'line', a, b: b2, x: a[0], y: Math.min(a[1], b2[1]), h: Math.abs(a[1] - b2[1]), stroke: paint.stroke, lw: paint.lw, dash: paint.dash });
      }
    }
  };
  walk(root);
  const hb = head?.getBoundingClientRect();
  return { ops, keep, height: o.height * PX, head: hb ? { y: Y(hb.top), h: hb.height * PX } : null };
}

/** Where to end a page that starts at `from`: the lowest place that splits no row, line or matrix */
function pageEnd(from, room, m) {
  if (m.height - from <= room + 0.01) return m.height;
  const E = 0.05;
  const fit = (boxes) => {
    let y = from + room;
    for (let moved = true; moved;) {
      moved = false;
      for (const [a, b] of boxes) if (a < y - E && b > y + E) { y = a; moved = true; }
    }
    return y;
  };
  const y = fit(m.keep.filter(([a, b]) => b - a <= room)); // a row taller than a page has to split, between its lines
  return y > from + E ? y : from + room;
}

function draw(doc, op, dx, dy, top, bottom) {
  if (op.op === 'text') {
    doc.setFont(FAMILY, op.bold ? 'bold' : 'normal');
    doc.setFontSize(op.size);
    doc.setTextColor(...op.color);
    doc.text(op.s, op.x + dx, op.base + dy);
    return;
  }
  if (op.stroke) { doc.setDrawColor(...op.stroke); doc.setLineWidth(op.lw); }
  doc.setLineDashPattern(op.dash || [], 0);
  if (op.op === 'line') { if (op.stroke) doc.line(op.a[0] + dx, op.a[1] + dy, op.b[0] + dx, op.b[1] + dy); return; }
  if (op.fill) doc.setFillColor(...op.fill);
  const y = Math.max(op.y, top);
  const h = Math.min(op.y + op.h, bottom) - y;
  const how = op.fill && op.stroke ? 'FD' : op.fill ? 'F' : op.stroke ? 'S' : null;
  if (!how) return;
  if (op.r) doc.roundedRect(op.x + dx, y + dy, op.w, h, op.r, op.r, how);
  else doc.rect(op.x + dx, y + dy, op.w, h, how);
}

/**
 * Make a PDF. sections: HTML strings, each starting on a new page. foot: text at the bottom left
 * of every page. onProgress(done, of) is called as the sections are laid out. → Blob
 */
export async function makePDF({ title, sections, landscape = false, foot = '', onProgress = () => {} }) {
  const { jsPDF, fonts } = await loadKit();
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: landscape ? 'landscape' : 'portrait', compress: true });
  for (const [style, data] of Object.entries(fonts)) {
    doc.addFileToVFS(`arimo-${style}.ttf`, data);
    doc.addFont(`arimo-${style}.ttf`, FAMILY, style);
  }
  doc.setProperties({ title, creator: 'OpenTrowel' });
  const [W, H] = landscape ? [297, 210] : [210, 297];
  const M = 12;
  const FOOT = 6;
  const room = H - 2 * M - FOOT;

  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${W - 2 * M}mm;visibility:hidden;pointer-events:none`;
  const shadow = host.attachShadow({ mode: 'open' });
  document.body.append(host);
  try {
    for (let i = 0; i < sections.length; i++) {
      if (i % 5 === 0) { onProgress(i, sections.length); await new Promise((r) => setTimeout(r)); }
      shadow.innerHTML = `<style>${CSS}</style><div class="doc">${sections[i]}</div>`;
      const root = shadow.querySelector('.doc');
      const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) { const t = texts.currentNode; const s = printable(t.data); if (s !== t.data) t.data = s; }
      // A matrix that nearly fits under its sheet is made a little smaller, so it doesn't need a page of its own
      const pic = root.querySelector('.mx svg');
      if (pic) {
        const b = pic.getBoundingClientRect();
        const space = room / PX - (b.top - root.getBoundingClientRect().top) - 2;
        if (space < b.height && space > b.height * 0.7) pic.style.maxHeight = `${space}px`;
      }
      const m = measure(root);
      let from = 0;
      for (let first = true; first || from < m.height - 0.05; first = false) {
        if (i || !first) doc.addPage();
        const again = !first && m.head && from > m.head.y ? m.head : null; // repeat a register's headings
        const end = pageEnd(from, room - (again?.h || 0), m);
        if (again) for (const op of m.ops) if (op.head) draw(doc, op, M, M - again.y, again.y, again.y + again.h);
        const dy = M + (again?.h || 0) - from;
        for (const op of m.ops) {
          const mid = op.op === 'text' ? op.y + op.h / 2 : null;
          if (mid != null ? mid >= from && mid < end : op.y < end - 0.05 && op.y + op.h > from + 0.05 || (op.h === 0 && op.y >= from && op.y < end)) draw(doc, op, M, dy, from, end);
        }
        from = end;
      }
    }
  } finally {
    host.remove();
  }
  const pages = doc.getNumberOfPages();
  doc.setFont(FAMILY, 'normal');
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont(FAMILY, 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(85, 85, 85);
    doc.text(printable(foot), M, H - M + 1);
    doc.text(`Page ${p} of ${pages}`, W - M, H - M + 1, { align: 'right' });
  }
  return doc.output('blob');
}
