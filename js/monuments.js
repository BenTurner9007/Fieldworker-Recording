// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Scheduled monuments (fieldwalking and metal detecting projects).
//
// The boundaries are the gis.scheduled_monuments layer (supabase/scheduled-monuments.sql), fetched
// from Historic England by the fw-scheduled-monuments Edge Function ("Fetch scheduled monuments" on
// the project page). Like every gis layer they reach the phone with the Site plan's layers, so the
// check below works offline.
//
// While the phone's position is live (a walk being logged, or "Find me" on the Site plan), each fix
// is checked against the boundaries: inside one → a red alert with a buzz and a beep; within
// NEAR metres (plus the GPS error) → an amber warning. The alert stays until you're back outside.

import { db } from './db.js';
import * as walk from './walk.js';
import * as sync from './sync.js';
import { WALKED_PROJECTS } from './schema.js';
import { fromGridRef } from './osgb.js';

const LAYER = 'scheduled_monuments';
const NEAR = 25;        // metres from the edge that counts as "close"
const MAX_ACC = 30;     // a worse fix than this doesn't widen the "close" zone any further
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Is the check on for this project? */
export const applies = (project) => WALKED_PROJECTS.includes(project?.projectType);

// ---- The boundaries, from the phone's copy of the site layers ----------------------------------
const cache = new Map(); // siteCode -> { fetched, list: [{ name, entry, link, polys, bbox }] }
export async function monumentsFor(siteCode) {
  const rec = await db.get('layers', siteCode);
  const hit = cache.get(siteCode);
  if (hit && hit.fetched === rec?.fetched) return hit.list;
  const list = [];
  for (const f of rec?.layers?.[LAYER] || []) {
    const g = f.geom;
    const polys = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [];
    if (!polys.length) continue;
    const xs = polys.flatMap((p) => p[0].map((c) => c[0])), ys = polys.flatMap((p) => p[0].map((c) => c[1]));
    list.push({ name: f.props?.name || 'Scheduled monument', entry: f.props?.list_entry || '', link: f.props?.link || '',
      polys, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
  }
  cache.set(siteCode, { fetched: rec?.fetched, list });
  return list;
}

function insideRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const insidePoly = (pt, poly) => insideRing(pt, poly[0]) && !poly.slice(1).some((h) => insideRing(pt, h));
function segDist([x, y], [x1, y1], [x2, y2]) {
  const dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / l)) : 0;
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}
const edgeDist = (pt, polys) => {
  let d = Infinity;
  for (const p of polys) for (const r of p) for (let i = 1; i < r.length; i++) d = Math.min(d, segDist(pt, r[i - 1], r[i]));
  return d;
};

/** Where a position stands: { state: 'inside' | 'near' | 'clear', m (the monument), dist (metres to its edge) }. */
export function check(list, { e, n, acc = 0 }) {
  const pt = [e, n];
  const zone = NEAR + Math.min(acc || 0, MAX_ACC);
  let near = null;
  for (const m of list) {
    const [x0, y0, x1, y1] = m.bbox;
    if (e < x0 - zone || e > x1 + zone || n < y0 - zone || n > y1 + zone) continue;
    if (m.polys.some((p) => insidePoly(pt, p))) return { state: 'inside', m, dist: 0 };
    const d = edgeDist(pt, m.polys);
    if (d <= zone && (!near || d < near.dist)) near = { state: 'near', m, dist: d };
  }
  return near || { state: 'clear' };
}

// ---- The alert banner ---------------------------------------------------------------------------
const live = new Map(); // source ('walk' | 'plan') -> latest result
let shownKey = '', dismissedKey = '';

/** A live position for a project (source: 'walk' or 'plan'). */
export async function notePosition(project, fix, source = 'plan') {
  if (!applies(project) || !fix || fix.error || fix.e == null) return;
  const list = await monumentsFor(project.siteCode);
  live.set(source, list.length ? { ...check(list, fix), project } : { state: 'clear' });
  draw();
}
/** That position source has stopped (walk ended, left the Site plan). */
export function clearPosition(source) { live.delete(source); draw(); }

function draw() {
  const rank = { inside: 2, near: 1, clear: 0 };
  const r = [...live.values()].sort((a, b) => rank[b.state] - rank[a.state])[0];
  let bar = document.getElementById('sm-alert');
  if (!r || r.state === 'clear') { bar?.remove(); shownKey = ''; dismissedKey = ''; return; }
  const key = `${r.state}:${r.m.entry || r.m.name}`;
  if (key === dismissedKey && r.state === 'near') { bar?.remove(); return; }
  if (key !== shownKey) { shownKey = key; if (r.state === 'inside') warnBuzz(); }
  if (!bar) {
    const anchor = document.getElementById('walk-bar') || document.querySelector('header.bar') || document.body.firstElementChild;
    anchor.insertAdjacentHTML('afterend', '<div class="sm-alert" id="sm-alert" role="alert"></div>');
    bar = document.getElementById('sm-alert');
  }
  const detecting = r.project?.projectType === 'Metal detecting';
  const what = detecting ? 'Metal detecting' : 'Collecting finds or disturbing the ground';
  bar.dataset.state = r.state;
  const name = `<strong>${esc(r.m.name)}</strong>${r.m.entry ? ` (list entry ${esc(r.m.entry)})` : ''}`;
  bar.innerHTML = r.state === 'inside'
    ? `<div><b>⚠ You are inside a scheduled monument</b><span>${name}. ${what} here needs Scheduled Monument Consent. Stop and move back outside the boundary.</span></div>`
    : `<div><b>Scheduled monument about ${Math.max(1, Math.round(r.dist))} m away</b><span>${name}. Check the Site plan and keep outside the purple boundary.</span></div>
       <button type="button" class="btn small" id="sm-ok">OK</button>`;
  bar.querySelector('#sm-ok')?.addEventListener('click', () => { dismissedKey = key; bar.remove(); });
}

function warnBuzz() {
  try { navigator.vibrate?.([500, 200, 500, 200, 500]); } catch { /* no vibration */ }
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = 880; g.gain.value = 0.15;
    o.connect(g).connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + 0.6);
    o.onended = () => ctx.close();
  } catch { /* no sound */ }
}

// Walks: every fix is checked
const projects = new Map();
walk.onWalk(async (rec, last) => {
  if (!rec) return clearPosition('walk');
  let p = projects.get(rec.projectId);
  if (!p) { p = await db.get('projects', rec.projectId); if (p) projects.set(rec.projectId, p); }
  if (p) notePosition(p, last, 'walk');
});

// ---- Project page panel: how many monuments are loaded, and a fetch button ---------------------
export async function panelHTML(project) {
  if (!applies(project)) return '';
  const rec = await db.get('layers', project.siteCode);
  const list = await monumentsFor(project.siteCode);
  const names = [...new Map(list.map((m) => [m.entry || m.name, m])).values()];
  const year = new Date().getFullYear();
  return `<div class="panel sm-panel" id="sm-panel">
    <p><strong>Scheduled monuments</strong>: ${names.length ? `${names.length} within 1 km of the site. You’ll be warned if your GPS puts you inside or close to one.`
      : rec?.fetched ? 'none loaded for this site. Fetch them before you go out (it needs signal).' : 'open the Site plan once with signal, then fetch them.'}</p>
    ${names.length ? `<ul class="sm-list">${names.slice(0, 6).map((m) => `<li>${m.link ? `<a href="${esc(m.link)}" target="_blank" rel="noopener">${esc(m.name)}</a>` : esc(m.name)}${m.entry ? ` <span class="muted">${esc(m.entry)}</span>` : ''}</li>`).join('')}${names.length > 6 ? `<li class="muted">and ${names.length - 6} more on the Site plan</li>` : ''}</ul>` : ''}
    <button type="button" class="btn small" id="sm-fetch">↻ Fetch scheduled monuments</button>
    <small class="muted">From Historic England’s list, for the area 1 km around everything recorded on this site (or the central NGR). Contains Historic England data © Historic England ${year}. Contains Ordnance Survey data © Crown copyright and database right ${year}.</small>
  </div>`;
}

export function attachPanel($el, project, toast, rerender) {
  const btn = $el.querySelector('#sm-fetch');
  if (!btn) return;
  btn.onclick = async () => {
    if (!sync.cloud.enabled || !sync.cloud.user) return toast('Sign in with team sharing to fetch scheduled monuments', 'err');
    if (!navigator.onLine) return toast('No signal: fetch scheduled monuments before you go to site', 'err');
    btn.disabled = true; btn.textContent = 'Fetching…';
    try {
      const c = fromGridRef(project.ngr);
      const { data, error } = await sync.cloud.client.functions.invoke('fw-scheduled-monuments', {
        body: { siteCode: project.siteCode, ...(c ? { e: c.easting, n: c.northing } : {}) },
      });
      if (error) {
        let msg = error.message;
        try { msg = (await error.context?.json?.())?.error || msg; } catch { /* keep the message */ }
        throw new Error(msg);
      }
      await sync.refreshSiteLayers(project, true);
      cache.delete(project.siteCode);
      const n = data?.monuments?.length || 0;
      toast(n ? `${n} scheduled monument${n === 1 ? '' : 's'} near the site` : 'No scheduled monuments within 1 km');
    } catch (err) {
      toast(err.message || String(err), 'err');
    }
    rerender();
  };
}
