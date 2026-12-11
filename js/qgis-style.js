// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Draw features with the QGIS style saved in the database (public.layer_styles),
// as summarised by the fw_site_styles() function. Supports single-symbol,
// categorised and graduated renderers; simple fills, lines and markers; dashes;
// and simple label expressions. Anything fancier falls back to a plain version
// in the right colour.

const MM = 3.78; // screen pixels per millimetre (96 dpi)
const PT = 1.333; // pixels per point

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const f2 = (v) => (Math.round(v * 10) / 10).toString();

/** "r,g,b,a,rgb:…" → "rgba(r,g,b,a)", or null if fully transparent */
export function colour(str, alpha = 1) {
  if (!str) return null;
  const n = String(str).split(',').slice(0, 4).map(Number);
  if (n.length < 3 || n.some((x) => isNaN(x))) return null;
  const a = ((n[3] ?? 255) / 255) * alpha;
  return a <= 0.01 ? null : `rgba(${n[0]},${n[1]},${n[2]},${Math.round(a * 1000) / 1000})`;
}

/** A size in QGIS units → screen pixels. k = pixels per map metre. */
function px(v, unit, k, min = 0) {
  const x = parseFloat(v);
  if (!isFinite(x)) return min;
  const u = unit || 'MM';
  const p = u === 'MapUnit' || u === 'RenderMetersInMapUnits' ? x * k : u === 'Pixel' ? x : u === 'Point' ? x * PT : u === 'Inch' ? x * 96 : x * MM;
  return Math.max(p, min);
}

function dash(o, width, k) {
  if (o.use_custom_dash === '1' && o.customdash) {
    const parts = o.customdash.split(';').map((d) => px(d, o.customdash_unit, k));
    if (parts.every((d) => d > 0.3)) return parts.map(f2).join(' ');
  }
  const w = Math.max(width, 1);
  return ({ dash: [4 * w, 2 * w], dot: [w, 2 * w], 'dash dot': [4 * w, 2 * w, w, 2 * w], 'dash dot dot': [4 * w, 2 * w, w, 2 * w, w, 2 * w] })[o.line_style]?.map(f2).join(' ') || '';
}

/** The symbol for one feature: a symbol, null (QGIS would not draw it), or undefined (no style). */
export function symbolFor(style, props) {
  if (!style?.symbols) return undefined;
  if (style.renderer === 'categorizedSymbol' && style.attr) {
    const v = props[style.attr];
    const s = v == null || v === '' ? null : String(v);
    const cats = style.categories || [];
    // exact match (NULL values match the "NULL" category), else QGIS's "all other values" (empty value)
    const cat = cats.find((c) => c.value === (s == null ? 'NULL' : s)) || cats.find((c) => c.value === '');
    if (!cat || !cat.render) return null;
    return style.symbols[cat.symbol] || null;
  }
  if (style.renderer === 'graduatedSymbol' && style.attr) {
    const v = parseFloat(props[style.attr]);
    const r = isFinite(v) && (style.ranges || []).find((x) => v >= x.lower && v <= x.upper);
    if (!r || !r.render) return null;
    return style.symbols[r.symbol] || null;
  }
  if (style.renderer === 'singleSymbol') return style.symbols['0'] || Object.values(style.symbols)[0] || null;
  return undefined; // rule-based etc.: use the app's own look
}

/** The main colour of a symbol (for legend chips and far-away markers). */
export function mainColour(sym) {
  if (!sym) return null;
  for (const l of sym.layers || []) {
    const o = l.o || {};
    const c = (l.class === 'SimpleFill' && o.style !== 'no' && colour(o.color, sym.alpha))
      || colour(o.line_color, sym.alpha) || colour(o.color, sym.alpha)
      || (o.outline_style !== 'no' && colour(o.outline_color, sym.alpha))
      || mainColour(l.sub);
    if (c) return c;
  }
  return null;
}

/** Legend colour for a whole layer style. */
export function styleColour(style) {
  if (!style?.symbols) return null;
  for (const s of Object.values(style.symbols)) { const c = mainColour(s); if (c) return c; }
  return null;
}

// ---------- drawing ----------
function strokeAttrs(o, alpha, k, colourKey = 'line_color', widthKey = 'line_width', unitKey = 'line_width_unit', styleKey = 'line_style') {
  if (o[styleKey] === 'no') return null;
  const c = colour(o[colourKey], alpha);
  if (!c) return null;
  const w = px(o[widthKey] ?? 0.26, o[unitKey], k, 1);
  const d = dash({ ...o, line_style: o[styleKey] }, w, k);
  const cap = o.capstyle === 'square' ? 'square' : o.capstyle === 'flat' ? 'butt' : 'round';
  return `stroke="${c}" stroke-width="${f2(w)}" stroke-linecap="${cap}" stroke-linejoin="round"${d ? ` stroke-dasharray="${d}"` : ''}`;
}

function markerShape(name, s) {
  const h = s / 2;
  const pts = (a) => a.map(([x, y]) => `${f2(x * h)},${f2(y * h)}`).join(' ');
  switch (name) {
    case 'square': case 'rectangle': return `<rect x="${f2(-h)}" y="${f2(-h)}" width="${f2(s)}" height="${f2(s)}"/>`;
    case 'diamond': return `<polygon points="${pts([[0, -1], [1, 0], [0, 1], [-1, 0]])}"/>`;
    case 'triangle': case 'equilateral_triangle': return `<polygon points="${pts([[0, -1], [1, 0.8], [-1, 0.8]])}"/>`;
    case 'pentagon': return `<polygon points="${pts([0, 1, 2, 3, 4].map((i) => [Math.sin(i * 1.2566), -Math.cos(i * 1.2566)]))}"/>`;
    case 'hexagon': return `<polygon points="${pts([0, 1, 2, 3, 4, 5].map((i) => [Math.sin(i * 1.0472), -Math.cos(i * 1.0472)]))}"/>`;
    case 'star': return `<polygon points="${pts([...Array(10)].map((_, i) => { const r = i % 2 ? 0.45 : 1; return [r * Math.sin(i * 0.6283), -r * Math.cos(i * 0.6283)]; }))}"/>`;
    case 'cross': case 'cross_fill': return `<path d="M0,${f2(-h)}V${f2(h)}M${f2(-h)},0H${f2(h)}" data-line="1"/>`;
    case 'cross2': case 'x': return `<path d="M${f2(-h)},${f2(-h)}L${f2(h)},${f2(h)}M${f2(h)},${f2(-h)}L${f2(-h)},${f2(h)}" data-line="1"/>`;
    case 'line': return `<path d="M0,${f2(-h)}V${f2(h)}" data-line="1"/>`;
    case 'arrowhead': return `<path d="M${f2(-h)},${f2(-h)}L0,0L${f2(-h)},${f2(h)}" data-line="1"/>`;
    case 'arrow': return `<polygon points="${pts([[0, -1], [0.8, 0], [0.3, 0], [0.3, 1], [-0.3, 1], [-0.3, 0], [-0.8, 0]])}"/>`;
    default: return `<circle r="${f2(h)}"/>`;
  }
}

function marker(l, alpha, k, sx, sy) {
  const o = l.o || {};
  const s = px(o.size ?? 2, o.size_unit, k, 3);
  const fill = colour(o.color, alpha);
  const name = l.class === 'SimpleMarker' ? o.name : 'circle';
  const shape = markerShape(name, s);
  const isLine = shape.includes('data-line');
  const ow = px(o.outline_width ?? 0, o.outline_width_unit, k, isLine ? 1.2 : 0.6);
  const outline = colour(o.outline_color, alpha);
  const stroke = isLine ? `fill="none" stroke="${fill || outline || '#000'}" stroke-width="${f2(Math.max(ow, 1.2))}"`
    : `fill="${fill || 'none'}"${outline && o.outline_style !== 'no' ? ` stroke="${outline}" stroke-width="${f2(ow)}"` : ''}`;
  const [ox, oy] = String(o.offset || '0,0').split(',').map((v) => px(v, o.offset_unit, k));
  const angle = parseFloat(o.angle) || 0;
  return `<g transform="translate(${f2(sx + (ox || 0))} ${f2(sy + (oy || 0))})${angle ? ` rotate(${angle})` : ''}" ${stroke}>${shape}</g>`;
}

/**
 * SVG for one feature drawn with a QGIS symbol.
 * f = { pts, lines, polys }, toScreen(x, y) → [sx, sy], k = pixels per metre.
 */
export function drawSymbol(sym, f, toScreen, k) {
  const a = sym.alpha ?? 1;
  const path = (ring, close) => 'M' + ring.map(([x, y]) => toScreen(x, y).map(f2).join(',')).join('L') + (close ? 'Z' : '');
  const polyD = () => f.polys.map((p) => p.map((r) => path(r, true)).join('')).join('');
  const lineD = () => f.lines.map((l) => path(l)).join('');
  let out = '';
  for (const l of sym.layers || []) {
    const o = l.o || {};
    const sub = l.sub;
    if (f.polys.length) {
      if (l.class === 'SimpleFill') {
        const fill = o.style === 'no' ? null : colour(o.color, a);
        const st = strokeAttrs(o, a, k, 'outline_color', 'outline_width', 'outline_width_unit', 'outline_style');
        // hatched fills are drawn as a light tint of their colour
        const tint = fill && o.style && o.style !== 'solid' ? ' fill-opacity="0.35"' : '';
        out += `<path d="${polyD()}" fill-rule="evenodd" fill="${fill || 'none'}"${tint} ${st || 'stroke="none"'}/>`;
      } else if (l.class === 'SimpleLine') {
        const st = strokeAttrs(o, a, k);
        if (st) out += `<path d="${polyD()}" fill="none" ${st}/>`;
      } else if (sub) {
        const c = mainColour(sub);
        if (c) out += `<path d="${polyD()}" fill="none" stroke="${c}" stroke-width="1.5"/>`;
      }
    }
    if (f.lines.length) {
      if (l.class === 'SimpleLine') {
        const st = strokeAttrs(o, a, k);
        if (st) out += `<path d="${lineD()}" fill="none" ${st}/>`;
      } else if (sub && sub.type === 'line') {
        out += drawSymbol(sub, { pts: [], lines: f.lines, polys: [] }, toScreen, k);
      } else if (sub) {
        // marker lines, arrows and other generated geometry: a plain line in the symbol's colour
        const c = mainColour(sub);
        if (c) out += `<path d="${lineD()}" fill="none" stroke="${c}" stroke-width="${l.class === 'MarkerLine' ? 2 : 1.5}"${l.class === 'MarkerLine' ? ' stroke-dasharray="1 5" stroke-linecap="round"' : ''}/>`;
      }
    }
    if (f.pts.length) {
      for (const [x, y] of f.pts) {
        const [sx, sy] = toScreen(x, y);
        if (/Marker$/.test(l.class) && l.class !== 'FilledMarker') out += marker(l, a, k, sx, sy);
        else if (l.class === 'FilledMarker' || sub) {
          // filled / SVG markers: a dot in the symbol's colour
          const c = mainColour(sub || sym);
          if (c) out += `<circle cx="${f2(sx)}" cy="${f2(sy)}" r="${f2(px(o.size ?? 2, o.size_unit, k, 3) / 2)}" fill="${c}"/>`;
        }
      }
    }
  }
  return out;
}

// ---------- labels ----------
/**
 * Evaluate a simple QGIS label expression: 'text' || "field" || field.
 * Returns null like QGIS does when any part is NULL, or undefined if the
 * expression is too complex for the app.
 */
export function evalLabel(label, props) {
  if (!label?.expr) return null;
  const get = (name) => { const v = props[name] ?? props[name.toLowerCase()]; return v == null || v === '' ? null : v; };
  if (!label.isExpr) { const v = get(label.expr); return v == null ? null : fmt(v); }
  const tokens = [];
  const re = /\s*(?:'((?:[^']|'')*)'|"((?:[^"]|"")*)"|(\|\||\+)|([A-Za-z_][A-Za-z0-9_]*)|(-?\d+(?:\.\d+)?))/y;
  let m, pos = 0;
  const src = label.expr.trim();
  while (pos < src.length) {
    re.lastIndex = pos;
    m = re.exec(src);
    if (!m) return undefined;
    pos = re.lastIndex;
    if (m[1] != null) tokens.push({ v: m[1].replace(/''/g, "'") });
    else if (m[2] != null) tokens.push({ v: get(m[2].replace(/""/g, '"')) });
    else if (m[3]) tokens.push({ op: true });
    else if (m[4]) { if (src.slice(pos).trimStart().startsWith('(')) return undefined; tokens.push({ v: get(m[4]) }); }
    else if (m[5]) tokens.push({ v: m[5] });
  }
  let out = '';
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (i % 2 === 1) { if (!t.op) return undefined; continue; }
    if (t.op) return undefined;
    if (t.v == null) return null;
    out += fmt(t.v);
  }
  return out;
}
const fmt = (v) => (typeof v === 'number' && !Number.isInteger(v) ? String(Math.round(v * 1000) / 1000) : String(v));

/** SVG text for a label at (sx, sy). Returns { svg, box } so overlapping labels can be skipped. */
export function drawLabel(label, text, sx, sy, anchor = 'start') {
  const size = Math.min(Math.max(px(label.size ?? 10, label.unit || 'Point', 1), 10), 22);
  const fill = colour(label.colour) || '#333';
  const buf = colour(label.buffer);
  const w = text.length * size * 0.55, h = size;
  const x0 = anchor === 'middle' ? sx - w / 2 : sx;
  const svg = `<text class="ql" x="${f2(sx)}" y="${f2(sy + size * 0.35)}" text-anchor="${anchor}" font-size="${f2(size)}" fill="${fill}"${label.bold ? ' font-weight="700"' : ''}${buf ? ` stroke="${buf}" stroke-width="3" paint-order="stroke"` : ''}>${esc(text)}</text>`;
  return { svg, box: [x0 - 2, sy - h / 2 - 2, x0 + w + 2, sy + h / 2 + 2] };
}
