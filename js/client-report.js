// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// The weekly client report from the web map: one self-contained page (map and photos inside it), to
// print to PDF or send. Only what a client should see: progress, the week's work, a plan, photos and
// the H&S figures as counts (no names, no staff log details, no incident descriptions).

import { TYPES, recName, niceDate } from './schema.js';
import * as pg from './progress.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const plural = (n, w, ws = `${w}s`) => `${n} ${n === 1 ? w : ws}`;
const dayOf = (r) => (/^\d{4}-\d{2}-\d{2}/.test(r.date || '') ? r.date.slice(0, 10) : String(r.updated || '').slice(0, 10));

// Trench and area status colours, as on the web map's Progress layers
const STATUS = {
  trench_location: [['Planned', '#999999'], ['Open', '#e69f00'], ['Recorded', '#56b4e9'], ['Backfilled', '#009e73']],
  limit_of_excavation: [['Stripped', '#e69f00'], ['Cleaned', '#f0e442'], ['Excavated', '#56b4e9'], ['Signed off', '#009e73']],
};
const statusColour = (layer, v) => STATUS[layer]?.find(([k]) => k.toLowerCase() === String(v ?? '').trim().toLowerCase())?.[1] || null;

// ---- A plan of the site (SVG, in BNG) ----------------------------------------------------------
export function rings(geom) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  if (geom.type === 'LineString') return [[geom.coordinates]];
  if (geom.type === 'MultiLineString') return geom.coordinates.map((l) => [l]);
  return [];
}
export function sitePlanSVG(layers, { width = 900, height = 560 } = {}) {
  const draw = [
    ['site_boundary', { stroke: '#d7191c', fill: 'none', w: 2.5, dash: '8 5' }],
    ['limit_of_excavation', { stroke: '#555', fill: '#f2f2f2', w: 1.2, status: true }],
    ['trench_location', { stroke: '#333', fill: '#fff', w: 1.2, status: true, label: 'trench_no' }],
    ['site_plan', { stroke: '#7a4a1d', fill: '#e9d3b5', w: 0.8 }],
    ['excavated_slots', { stroke: '#4a1d0a', fill: '#9a3412', w: 0.8 }],
  ].filter(([n]) => layers[n]?.length);
  const all = draw.flatMap(([n]) => layers[n].flatMap((f) => rings(f.geom).flat(2)));
  if (!all.length) return null;
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  let [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = Math.max(x1 - x0, y1 - y0) * 0.05 + 2;
  x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
  const k = Math.min(width / (x1 - x0), height / (y1 - y0));
  const ox = (width - (x1 - x0) * k) / 2, oy = (height - (y1 - y0) * k) / 2;
  const X = (x) => (ox + (x - x0) * k).toFixed(1), Y = (y) => (height - oy - (y - y0) * k).toFixed(1);
  const path = (polys, closed) => polys.map((p) => p.map((r) => r.map(([x, y], i) => `${i ? 'L' : 'M'}${X(x)} ${Y(y)}`).join('') + (closed ? 'Z' : '')).join('')).join('');
  let body = '', labels = '';
  for (const [name, st] of draw) {
    for (const f of layers[name]) {
      const g = f.geom; if (!g) continue;
      const line = /LineString/.test(g.type);
      const fill = line ? 'none' : (st.status && statusColour(name, f.props?.status)) || st.fill;
      body += `<path d="${path(rings(g), !line)}" fill="${fill}" fill-rule="evenodd" stroke="${st.stroke}" stroke-width="${st.w}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ''}/>`;
      if (st.label && f.props?.[st.label] != null && !line) {
        const pts = rings(g)[0]?.[0] || [];
        const cx = pts.reduce((s, p) => s + p[0], 0) / (pts.length || 1), cy = pts.reduce((s, p) => s + p[1], 0) / (pts.length || 1);
        labels += `<text x="${X(cx)}" y="${Y(cy)}" font-size="12" font-weight="700" text-anchor="middle" dy="4" paint-order="stroke" stroke="#fff" stroke-width="3">${esc(f.props[st.label])}</text>`;
      }
    }
  }
  // Scale bar (a round length near a fifth of the width) and north arrow
  const target = (width / k) / 5, p10 = 10 ** Math.floor(Math.log10(target));
  const len = [1, 2, 5, 10].map((m) => m * p10).filter((m) => m <= target).pop() || p10;
  const sb = `<g transform="translate(16 ${height - 18})"><rect width="${(len * k).toFixed(1)}" height="6" fill="#111"/><text y="-5" font-size="12">${len >= 1000 ? `${len / 1000} km` : `${len} m`}</text></g>`;
  const north = `<g transform="translate(${width - 28} 34)"><path d="M0 -20 L8 6 L0 0 L-8 6 Z" fill="#111"/><text y="20" font-size="12" font-weight="700" text-anchor="middle">N</text></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Plan of the site" font-family="system-ui, sans-serif">
    <rect width="${width}" height="${height}" fill="#fafafa"/>${body}${labels}${sb}${north}</svg>`;
}

// ---- The report ------------------------------------------------------------------------------------
/**
 * opts: { project, records, layers, files, from, to, notes, author, digs, include: { map, photos, safety },
 *         image: async (file) => dataURL | null }  (files: the web map's fw_files rows)
 */
export async function buildReport(o) {
  const { project, layers = {}, from, to } = o;
  const recs = o.records.filter((r) => !r.deleted && TYPES[r.type] && r.type !== 'staff');
  const inWeek = (r) => { const d = dayOf(r); return d && d >= from && d <= to; };
  const digs = o.digs !== false;

  // Progress
  const targets = digs ? pg.excavationTargets({ layers }, recs, project, { classes: project.featureClasses || {} }) : null;
  const f = pg.forecast(o.records, project, { targets, layers });
  const cov = digs ? pg.coverage(layers, project) : null;

  // The week's work
  const groups = [['Contexts', ['context']], ['Features', ['feature']], ['Interventions (slots and sections)', ['intervention']], ['Small finds', ['find']],
    ['Bulk finds bags', ['bulk']], ['Samples', ['sample']], ['Drawings', ['drawing']], ['Photos', ['photo']], ['Boreholes', ['borehole']],
    ['Fieldwalking finds', ['fieldwalk']], ['Metal detecting finds', ['detect']]];
  const week = recs.filter(inWeek);
  const work = groups.map(([label, types]) => [label, week.filter((r) => types.includes(r.type)).length, recs.filter((r) => types.includes(r.type)).length]).filter(([, w, t]) => w || t);
  const siteDays = new Set(o.records.filter((r) => r.type === 'staff' && inWeek(r)).map(dayOf));
  const daysWorked = siteDays.size || new Set(week.map(dayOf)).size;

  // Trenches / areas and their status
  const statusRows = ['trench_location', 'limit_of_excavation'].flatMap((n) => (layers[n] || []).filter((x) => x.props?.status).map((x) => ({
    n, no: x.props.trench_no ?? x.props.area_no ?? '', status: x.props.status, since: x.props.status_date ? String(x.props.status_date).slice(0, 10) : '' })))
    .sort((a, b) => String(a.no).localeCompare(String(b.no), undefined, { numeric: true }));

  // H&S: counts only
  const hs = {
    talks: week.filter((r) => r.type === 'briefing' && !/induction/i.test(r.kind || '')).length,
    inductions: week.filter((r) => r.type === 'briefing' && /induction/i.test(r.kind || '')).length,
    incidents: week.filter((r) => r.type === 'incident').length,
    nearMisses: week.filter((r) => r.type === 'incident' && /near miss/i.test(r.kind || '')).length,
    dras: week.filter((r) => r.type === 'dra').length,
    hazards: recs.filter((r) => r.type === 'hazard' && (r.status || 'Active') === 'Active').length,
  };

  // Photos from the week: photo records first, then anything else with a picture. Not from the site
  // diary (its name is the recorder's) or the H&S records (incidents and so on).
  const reportable = (r) => r.type !== 'diary' && TYPES[r.type].group !== 'safety' && !TYPES[r.type].photoSet;
  let photos = [];
  if (o.include?.photos && o.image) {
    const byId = new Map(recs.map((r) => [r.id, r]));
    const pics = (o.files || []).filter((x) => /^image\//.test(x.mime || 'image/') && byId.has(x.record_id) && reportable(byId.get(x.record_id)) && inWeek(byId.get(x.record_id)))
      .sort((a, b) => (byId.get(a.record_id).type === 'photo' ? 0 : 1) - (byId.get(b.record_id).type === 'photo' ? 0 : 1));
    for (const x of pics.slice(0, o.maxPhotos || 6)) {
      const src = await o.image(x).catch(() => null);
      if (!src) continue;
      const r = byId.get(x.record_id);
      const what = [r.subject, r.description, r.interpretation].find((v) => v && String(v).trim()) || '';
      photos.push({ src, caption: `${recName(r.type, r)}${what ? ` · ${String(what).slice(0, 120)}` : ''}` });
    }
  }

  const map = o.include?.map ? sitePlanSVG(layers) : null;
  const pctTxt = (x) => (x == null ? '—' : `${x >= 10 ? Math.round(x) : x.toFixed(1)}%`);
  const verdict = f.late == null ? '' : f.late > 0 ? `Forecast to finish about ${niceDate(f.latest)}, ${plural(f.late, 'working day')} after the planned finish (${niceDate(f.end)}).`
    : `On course to finish by the planned date (${niceDate(f.end)}).`;
  const title = `${project.name || project.siteCode}: progress report`;
  const para = (t) => String(t || '').split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

  return `<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8"><title>${esc(title)}, ${esc(niceDate(from))} to ${esc(niceDate(to))}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1f2328; max-width: 860px; margin: 2rem auto; padding: 0 1.2rem; }
  h1 { font-size: 1.6rem; margin: 0 0 .2rem; } h2 { font-size: 1.15rem; margin: 1.8rem 0 .5rem; border-bottom: 2px solid #e5e7eb; padding-bottom: .2rem; }
  .meta { color: #57606a; margin: 0 0 1rem; } dl { display: grid; grid-template-columns: max-content 1fr; gap: .2rem 1rem; margin: .5rem 0; } dt { color: #57606a; }
  table { border-collapse: collapse; width: 100%; } th, td { text-align: left; padding: .3rem .5rem; border-bottom: 1px solid #e5e7eb; } td.n, th.n { text-align: right; }
  .verdict { padding: .6rem .8rem; border-radius: 8px; background: #ecfdf3; border: 1px solid #a7f3d0; } .verdict.late { background: #fff7ed; border-color: #fed7aa; }
  .chip { display: inline-block; width: .8rem; height: .8rem; border-radius: 3px; vertical-align: -1px; margin-right: .3rem; border: 1px solid #0003; }
  .photos { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: .8rem; } figure { margin: 0; } figure img { width: 100%; border-radius: 6px; display: block; }
  figcaption { font-size: .85rem; color: #57606a; margin-top: .2rem; } .muted { color: #57606a; font-size: .9rem; }
  .print { position: fixed; top: 1rem; right: 1rem; padding: .5rem 1rem; font: inherit; border-radius: 8px; border: 1px solid #ccc; background: #fff; cursor: pointer; }
  @media print { .print { display: none; } body { margin: 0; max-width: none; } h2 { break-after: avoid; } figure, .plan, table { break-inside: avoid; } }
</style></head><body>
<button class="print" type="button">Print / save as PDF</button>
<h1>${esc(title)}</h1>
<p class="meta">${esc(niceDate(from))} to ${esc(niceDate(to))}${o.author ? ` · prepared by ${esc(o.author)}` : ''}</p>
<dl>
  <dt>Site</dt><dd>${esc(project.name || '')} (${esc(project.siteCode || '')})</dd>
  ${project.client ? `<dt>Client</dt><dd>${esc(project.client)}</dd>` : ''}
  ${project.projectType ? `<dt>Work</dt><dd>${esc(project.projectType)}</dd>` : ''}
  ${project.ngr ? `<dt>Grid reference</dt><dd>${esc(project.ngr)}</dd>` : ''}
  ${project.her ? `<dt>Planning / HER ref.</dt><dd>${esc(project.her)}</dd>` : ''}
</dl>
${o.notes?.trim() ? `<h2>Summary</h2>${para(o.notes)}` : ''}
<h2>Progress</h2>
${verdict ? `<p class="verdict${f.late > 0 ? ' late' : ''}">${esc(verdict)}</p>` : ''}
<ul>
  <li>${plural(daysWorked, 'day')} on site this period.</li>
  ${f.work.map((w) => `<li>${w.what === 'trenches' ? 'Trenches recorded or backfilled' : 'Features excavated to their sampling target'}: <strong>${w.done} of ${w.total}</strong>.</li>`).join('')}
  ${cov?.use && cov.site ? `<li>${cov.use === 'trench_location' ? 'Trenching' : 'Excavation'} covers <strong>${pctTxt(cov.pctAll)}</strong> of the site${cov.target ? ` (target ${cov.target}%)` : ''}.</li>` : ''}
  ${targets && (targets.linear.count || targets.discrete.count) ? `<li>Linear features: ${targets.linear.met} of ${targets.linear.count} at ${targets.linear.target}%; discrete features: ${targets.discrete.met} of ${targets.discrete.count} at ${targets.discrete.target}%.</li>` : ''}
</ul>
${statusRows.length ? `<table><thead><tr><th>${statusRows.some((r) => r.n === 'trench_location') ? 'Trench / area' : 'Area'}</th><th>Status</th><th>Since</th></tr></thead><tbody>
  ${statusRows.map((r) => `<tr><td>${esc(r.no)}</td><td><span class="chip" style="background:${statusColour(r.n, r.status) || '#ccc'}"></span>${esc(r.status)}</td><td>${r.since ? esc(niceDate(r.since)) : ''}</td></tr>`).join('')}</tbody></table>` : ''}
${map ? `<h2>Site plan</h2><div class="plan">${map}</div><p class="muted">Red dashed line: site boundary. ${statusRows.length ? 'Coloured by status: ' + Object.entries(STATUS).filter(([n]) => statusRows.some((r) => r.n === n)).flatMap(([, s]) => s).filter(([k], i, a) => a.findIndex(([x]) => x === k) === i).map(([k, c]) => `<span class="chip" style="background:${c}"></span>${esc(k)}`).join(' ') + '.' : ''} Excavated slots in dark red-brown.</p>` : ''}
<h2>Work this period</h2>
${work.length ? `<table><thead><tr><th>Records</th><th class="n">This period</th><th class="n">Total so far</th></tr></thead><tbody>
  ${work.map(([l, w, t]) => `<tr><td>${esc(l)}</td><td class="n">${w}</td><td class="n">${t}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No records yet.</p>'}
${o.include?.safety ? `<h2>Health and safety</h2><ul>
  <li>${plural(hs.talks, 'toolbox talk')} and ${plural(hs.inductions, 'induction')}.</li>
  <li>${hs.incidents ? `${plural(hs.incidents, 'incident')} reported${hs.nearMisses ? `, ${hs.nearMisses} of them ${hs.nearMisses === 1 ? 'a near miss' : 'near misses'}` : ''}.` : 'No incidents or near misses reported.'}</li>
  <li>${plural(hs.dras, 'dynamic risk assessment')} made on site; ${plural(hs.hazards, 'active hazard')} marked on the site plan.</li></ul>` : ''}
${photos.length ? `<h2>Photos</h2><div class="photos">${photos.map((p) => `<figure><img src="${p.src}" alt=""><figcaption>${esc(p.caption)}</figcaption></figure>`).join('')}</div>` : ''}
<p class="muted" style="margin-top:2rem">Made with OpenTrowel on ${esc(niceDate(new Date().toISOString().slice(0, 10)))}. Figures are from the site records and survey at the time of writing and may change as the work is checked.</p>
</body></html>`;
}

/** A picture as a small JPEG data URL (longest side `max` px), so the report carries its own photos. */
export async function shrink(blob, max = 1200) {
  const bmp = await createImageBitmap(blob);
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}
