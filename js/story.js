// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// The site story: a public web page in the style of an ArcGIS StoryMap, made on the web map from
// diary entries marked "Use this entry in the site story". One self-contained .html file (photos,
// map and script inside it) that can go on any website.
//
// What gets published: the story boxes (heading, text, chapter, caption), the date, and photos
// cleared to publish. Never the diary notes, names, visitors, H&S or delays. The map is drawn in
// metres from its own corner, so no grid references are in the page, and photos are redrawn by
// shrink() (client-report.js), which drops the position a phone stores inside them.

import { STORY_PEOPLE, niceDate } from './schema.js';
import { rings } from './client-report.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const para = (t) => String(t || '').trim().split(/\n{2,}/).filter(Boolean).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

/** Photos go in only once someone has said they can. */
export const photosAllowed = (r) => STORY_PEOPLE.slice(0, 2).includes(r.storyPeople);

/** The diary entries marked for the story, oldest first. held: not to be published yet; noText: nothing to publish. */
export function storyEntries(records, today) {
  return records.filter((r) => r.type === 'diary' && r.story && !r.deleted)
    .sort((a, b) => `${a.date || ''} ${a.time || ''}`.localeCompare(`${b.date || ''} ${b.time || ''}`))
    .map((r) => ({ r, held: !!r.storyHold && r.storyHold > today, noText: !String(r.storyText || '').trim() }));
}

/** Entries in the saved order; ones added since then go at the end, by date. */
export function orderEntries(entries, order) {
  if (!order?.length) return entries;
  const at = new Map(order.map((id, i) => [id, i]));
  return entries.map((e, i) => [e, at.has(e.r.id) ? at.get(e.r.id) : order.length + i]).sort((a, b) => a[1] - b[1]).map(([e]) => e);
}

// ---- The map -------------------------------------------------------------------------------------
const LAYERS = [
  ['site_boundary', { stroke: '#a33a2a', fill: '#fffdf8', w: 2.5, dash: '9 6' }],
  ['fieldwalking_areas', { stroke: '#8d8a7c', fill: '#eef0e2', w: 1.2 }],
  ['limit_of_excavation', { stroke: '#6b6558', fill: '#f1e9da', w: 1.4 }],
  ['trench_location', { stroke: '#4a453b', fill: '#f1e9da', w: 1.4, label: 'trench_no' }],
  ['site_plan', { stroke: '#7a5230', fill: '#d3b48c', w: 1 }],
  ['excavated_slots', { stroke: '#5b2c12', fill: '#a9683c', w: 1 }],
];
const pointsOf = (g) => (g.type === 'Point' ? [g.coordinates] : g.type === 'MultiPoint' ? g.coordinates : []);
const boxOf = (pts) => pts.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
const coordsOf = (g) => [...pointsOf(g), ...rings(g).flat(2)];

/** The site map as SVG, and the view (x y width height, in metres from its corner) for each place. Null with nothing to draw. */
export function storyMap(layers, places) {
  const draw = LAYERS.map(([n, st]) => [(layers[n] || []).filter((f) => f.geom), st]).filter(([f]) => f.length);
  const all = [...draw.flatMap(([fs]) => fs.flatMap((f) => coordsOf(f.geom))), ...places.flat().flatMap(coordsOf)];
  if (!draw.length || !all.length) return null;
  let [x0, y0, x1, y1] = boxOf(all);
  const pad = Math.max(x1 - x0, y1 - y0) * 0.06 + 3;
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  const X = (x) => +(x - x0).toFixed(2), Y = (y) => +(y1 - y).toFixed(2);
  const path = (g) => rings(g).map((p) => p.map((r) => r.map(([x, y], i) => `${i ? 'L' : 'M'}${X(x)} ${Y(y)}`).join('') + (/LineString/.test(g.type) ? '' : 'Z')).join('')).join('');
  let body = '', labels = '';
  for (const [feats, st] of draw) {
    for (const { geom: g, props } of feats) {
      const d = path(g);
      if (!d) continue;
      body += `<path d="${d}" fill="${/LineString/.test(g.type) ? 'none' : st.fill}" fill-rule="evenodd" stroke="${st.stroke}" stroke-width="${st.w}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ''}/>`;
      if (st.label && props?.[st.label] != null && props[st.label] !== '') {
        const [a, b, c, e] = boxOf(coordsOf(g));
        labels += `<text x="${X((a + c) / 2)}" y="${Y((b + e) / 2)}">${esc(props[st.label])}</text>`;
      }
    }
  }
  const full = [0, 0, +(x1 - x0).toFixed(2), +(y1 - y0).toFixed(2)];
  const views = places.map((geoms) => {
    if (!geoms.length) return full;
    const [a, b, c, e] = boxOf(geoms.flatMap(coordsOf));
    const w = Math.max((c - a) * 1.8, 30), h = Math.max((e - b) * 1.8, 30);
    return [X((a + c) / 2) - w / 2, Y((b + e) / 2) - h / 2, w, h].map((n) => +n.toFixed(2));
  });
  // The highlighted place: its outline, or for a point (and small shapes seen from afar) a dot of fixed size
  const marks = places.map((geoms, i) => (geoms.length ? `<g class="mark" data-mark="${i}">${geoms.map((g) => (pointsOf(g).length
    ? pointsOf(g).map(([x, y]) => `<path class="dot" d="M${X(x)} ${Y(y)}h0"/>`).join('')
    : `<path class="shape${/LineString/.test(g.type) ? ' line' : ''}" d="${path(g)}"/>`)).join('')}</g>` : '')).join('');
  return { full, views, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${full.join(' ')}" data-full="${full.join(' ')}" role="img" aria-label="Map of the site"><g class="base">${body}</g>${marks}<g class="labels">${labels}</g></svg>` };
}

// ---- The page's own script --------------------------------------------------------------------------
/** Moves the map to the entry being read. Written into the page, and run from the web map for the preview: uses nothing outside itself. */
export function storyScript(w) {
  const d = w.document, svg = d.querySelector('.map svg');
  if (!svg) return;
  const steps = [...d.querySelectorAll('[data-view]')], nums = (s) => s.split(' ').map(Number);
  const bar = d.querySelector('.scale'), labels = svg.querySelector('.labels');
  const still = w.matchMedia('(prefers-reduced-motion: reduce)');
  let view = nums(svg.dataset.full), current = null, run = 0;
  const show = (v) => {
    view = v;
    svg.setAttribute('viewBox', v.join(' '));
    const box = svg.getBoundingClientRect(), k = Math.min(box.width / v[2], box.height / v[3]); // pixels to a metre
    if (!k) return;
    labels.style.fontSize = `${13 / k}px`;
    labels.style.strokeWidth = `${3 / k}px`;
    const most = 130 / k, ten = 10 ** Math.floor(Math.log10(most));
    const len = [5, 2, 1].map((m) => m * ten).find((m) => m <= most) || ten;
    bar.style.width = `${len * k}px`;
    bar.textContent = len >= 1000 ? `${len / 1000} km` : `${+len.toPrecision(1)} m`;
  };
  const go = (to) => {
    const from = view, me = ++run;
    if (still.matches) { show(to); return; }
    let t0 = null;
    const frame = (t) => {
      if (me !== run) return;
      if (t0 == null) t0 = t;
      const p = Math.min(1, (t - t0) / 1100), e = p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2;
      show(from.map((a, i) => a + (to[i] - a) * e));
      if (p < 1) w.requestAnimationFrame(frame);
    };
    w.requestAnimationFrame(frame);
  };
  const pick = () => {
    // The entry crossing the reading line (on a phone the map covers the top of the screen)
    const line = w.innerHeight * (w.innerWidth < 900 ? 0.7 : 0.5);
    const now = steps.filter((s) => s.getBoundingClientRect().top <= line).pop() || steps[0];
    if (now === current) return;
    current = now;
    steps.forEach((s) => s.classList.toggle('on', s === now));
    svg.querySelectorAll('.mark').forEach((m) => m.classList.toggle('on', m.dataset.mark === now.dataset.step));
    go(nums(now.dataset.view));
  };
  w.addEventListener('scroll', pick, { passive: true });
  w.addEventListener('resize', () => { show(view); pick(); });
  show(view);
  pick();
}

const CSS = `
  :root { --ink: #26231d; --soft: #6b6558; --paper: #fbf9f4; --line: #ddd6c7; --mark: #c2410c; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 18px/1.65 Georgia, "Times New Roman", serif; }
  h1, h2 { line-height: 1.15; text-wrap: balance; margin: 0; }
  img { display: block; width: 100%; }
  .cover { position: relative; display: grid; align-content: end; min-height: 46vh; padding: 12vh 6vw 7vh; background: #3b3428; color: #fff; }
  .cover.pic { min-height: 88vh; }
  .cover > img { position: absolute; inset: 0; height: 100%; object-fit: cover; }
  .cover.pic::after { content: ""; position: absolute; inset: 0; background: linear-gradient(to top, #000c, #0005 55%, #0002); }
  .cover > div { position: relative; z-index: 1; max-width: 48rem; }
  .cover h1 { font-size: clamp(2.2rem, 6vw, 4.2rem); }
  .cover p { font-size: 1.15rem; margin: 1rem 0 0; }
  .when { font: 600 .82rem/1.4 system-ui, sans-serif; color: var(--soft); margin: 0 0 .5rem; }
  .story { max-width: 44rem; margin: 0 auto; }
  .story.mapped { max-width: none; }
  .step { padding: 9vh 6vw; }
  .step h2 { font-size: clamp(1.5rem, 3vw, 2.1rem); }
  .step + .step { border-top: 1px solid var(--line); }
  figure { margin: 1.4rem 0 0; }
  figure img { margin-top: .6rem; border-radius: 4px; }
  figcaption { font: .88rem/1.45 system-ui, sans-serif; color: var(--soft); margin-top: .5rem; }
  .map { position: sticky; top: 0; height: 42vh; z-index: 2; background: #e9e4d6; border-bottom: 1px solid var(--line); overflow: hidden; }
  .map svg { width: 100%; height: 100%; display: block; }
  .map path { vector-effect: non-scaling-stroke; stroke-linejoin: round; }
  .labels { font-family: system-ui, sans-serif; font-weight: 700; text-anchor: middle; dominant-baseline: central; fill: #3b3428; stroke: #fff; paint-order: stroke; }
  .mark { opacity: 0; transition: opacity .5s; }
  .mark.on { opacity: 1; }
  .mark .shape { fill: #c2410c40; stroke: var(--mark); stroke-width: 4; }
  .mark .line { fill: none; }
  .mark .dot { stroke: var(--mark); stroke-width: 20; stroke-linecap: round; }
  .north, .scale { position: absolute; bottom: 14px; font: 600 .78rem/1.3 system-ui, sans-serif; }
  .north { right: 16px; text-align: center; }
  .scale { left: 16px; border-bottom: 3px solid var(--ink); white-space: nowrap; }
  footer { padding: 9vh 6vw; background: #3b3428; color: #fff; }
  footer > div { max-width: 44rem; margin: 0 auto; }
  footer .credits { font: .88rem/1.5 system-ui, sans-serif; opacity: .85; }
  @media (min-width: 900px) {
    .story.mapped { display: grid; grid-template-columns: minmax(0, 11fr) minmax(0, 9fr); }
    .map { height: 100vh; order: 2; border: 0; border-left: 1px solid var(--line); }
    .mapped .step { min-height: 85vh; padding: 14vh 4vw; display: grid; align-content: center; }
  }
  @media (prefers-reduced-motion: reduce) { .mark { transition: none; } }
  @media print { .map { position: static; height: 12cm; } .story.mapped { display: block; } .cover, .cover.pic, .mapped .step { min-height: 0; } .step, footer { padding: 1cm 0; } figure { break-inside: avoid; } }
`;

/**
 * o: { title, intro, closing, credits, map, dates, entries: [diary records, in order], layers,
 *      picsOf(r): fw_files rows, placeOf(r): BNG geometries, image: async (file) => data URL | null }
 * Resolves to { html, missing: photos that couldn't be fetched }.
 */
export async function buildStory(o) {
  let missing = 0, cover = null;
  const pics = [];
  for (const r of o.entries) {
    const got = [];
    for (const f of photosAllowed(r) ? o.picsOf(r) : []) {
      const src = await o.image(f).catch(() => null);
      if (src) got.push(src); else missing++;
    }
    pics.push(got);
    if (!cover && got.length) cover = got[0];
  }
  const map = o.map === false ? null : storyMap(o.layers || {}, o.entries.map((r) => o.placeOf(r)));
  const steps = o.entries.map((r, i) => {
    const kicker = [r.storyChapter, o.dates !== false && r.date && niceDate(r.date)].filter(Boolean).join(' · ');
    const alt = r.storyCaption || r.storyTitle || 'Photo from the site';
    return `<section class="step"${map ? ` data-step="${i}" data-view="${map.views[i].join(' ')}"` : ''}><div>
      ${kicker ? `<p class="when">${esc(kicker)}</p>` : ''}${r.storyTitle ? `<h2>${esc(r.storyTitle)}</h2>` : ''}
      ${para(r.storyText)}
      ${pics[i].length ? `<figure>${pics[i].map((src) => `<img src="${src}" alt="${esc(alt)}">`).join('')}${r.storyCaption ? `<figcaption>${esc(r.storyCaption)}</figcaption>` : ''}</figure>` : ''}
    </div></section>`;
  }).join('\n');
  const html = `<!DOCTYPE html>
<html lang="en-GB"><head><meta charset="utf-8"><title>${esc(o.title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${esc(String(o.intro || '').replace(/\s+/g, ' ').slice(0, 160))}">
<style>${CSS}</style></head><body>
<header class="cover${cover ? ' pic' : ''}">${cover ? `<img src="${cover}" alt="">` : ''}<div><h1>${esc(o.title)}</h1>${para(o.intro)}</div></header>
<main class="story${map ? ' mapped' : ''}">
${map ? `<div class="map">${map.svg}<div class="scale"></div><div class="north" aria-hidden="true">▲<br>N</div></div>` : ''}
<div>${steps}</div>
</main>
<footer><div>${para(o.closing)}<p class="credits">${o.credits ? `${esc(o.credits)}<br>` : ''}Made with OpenTrowel.</p></div></footer>
${map ? `<script>(${storyScript})(window)</script>` : ''}
</body></html>`;
  return { html, missing };
}
