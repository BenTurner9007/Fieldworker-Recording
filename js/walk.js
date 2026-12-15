// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Walked routes (fieldwalking and metal detecting): the phone logs the line the walker takes.
//
// Start a walk from the Records page of a fieldwalking or metal detecting project. The GPS track is
// kept on a 'walk' record as track = { lookWidth, segs: [[[easting, northing,
// accuracy, seconds], …], …] }, saved every few seconds and sent to the team every minute, so the
// Site plan shows everyone's routes buffered by the look width (the strip each
// side the walker notionally scans). Gaps between the strips haven't been looked at.
//
// A new segment starts each time tracking starts (after a reload, or the phone
// killed the page), so a gap isn't drawn as a straight line across the field.
// Finds recorded during a walk are tagged with it (walkId).

import { db, uid } from './db.js';
import { wgs84ToBNG } from './osgb.js';
import * as sync from './sync.js';

const KEY = 'fr:walk';        // the walk in progress on this phone: { id, pid }
const MAX_ACC = 15;           // ignore fixes worse than this (metres)
const MIN_MOVE = 2;           // log a point once the walker has moved this far (metres)
const SAVE_MS = 5000;         // save the track on the phone this often while walking
const SYNC_MS = 60000;        // and send it to the team this often

let cur = null;               // { rec, watch, lock, lastSave, lastSync, last, t0 }
const listeners = new Set();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const write = (v) => { try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* ignore */ } };
const hhmm = (d = new Date()) => d.toTimeString().slice(0, 5);

/** The walk in progress on this phone (or null), and its latest GPS fix. */
export const activeWalk = () => cur?.rec || null;
export const lastFix = () => cur?.last || null;
/** Be told when the walk changes (a point added, started, stopped). Returns an unsubscribe. */
export function onWalk(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() {
  for (const fn of listeners) { try { fn(cur?.rec || null, cur?.last || null); } catch { /* ignore */ } }
  drawBar();
}

/** Length of a track in metres (gaps between segments not counted). */
export function trackLength(track) {
  let m = 0;
  for (const s of track?.segs || []) for (let i = 1; i < s.length; i++) m += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
  return m;
}
export const fmtLength = (m) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);
/** "Walked 1.24 km in 2 sections" for lists and the walk form. */
export function trackSummary(track) {
  const segs = (track?.segs || []).filter((s) => s.length > 1);
  if (!segs.length) return 'No route logged yet';
  return `${fmtLength(trackLength(track))}${segs.length > 1 ? ` in ${segs.length} sections` : ''} · look width ${track.lookWidth ?? 1} m each side`;
}

/** Start a walk on this project. */
export async function startWalk(project, { recorder = '', initials = '' } = {}) {
  if (cur) return cur.rec;
  if (!navigator.geolocation) throw new Error('This phone has no GPS in the browser');
  const ini = String(initials || recorder || '').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 3) || 'W';
  const mine = (await db.records(project.id, 'walk')).map((r) => String(r.number)).filter((n) => n.startsWith(ini))
    .map((n) => parseInt(n.slice(ini.length), 10) || 0);
  const now = new Date();
  const rec = {
    id: uid(), projectId: project.id, type: 'walk', number: `${ini}${Math.max(0, ...mine) + 1}`,
    recorder, date: now.toISOString().slice(0, 10), startTime: hhmm(now), active: true, relationships: [],
    ...(project.projectType === 'Metal detecting' ? { survey: 'detecting' } : {}),
    track: { lookWidth: Number(project.lookWidth) > 0 ? Number(project.lookWidth) : 1, segs: [] },
  };
  await db.save('records', rec);
  write({ id: rec.id, pid: project.id });
  begin(rec);
  sync.syncSoon();
  return rec;
}

/** Carry on a walk after the page was reloaded (or the phone killed it). */
export async function resumeWalk() {
  const a = read();
  if (!a || cur) return;
  const rec = await db.get('records', a.id);
  if (!rec || rec.deleted || !rec.active) { write(null); return; }
  begin(rec);
}

/** Stop the walk in progress and save it. */
export async function stopWalk() {
  if (!cur) return null;
  const c = cur;
  if (c.watch != null) navigator.geolocation.clearWatch(c.watch);
  c.lock?.release?.().catch(() => {});
  c.rec.active = false;
  c.rec.endTime = hhmm();
  cur = null;
  write(null);
  const rec = await persist(c.rec);
  emit();
  sync.syncSoon();
  return rec;
}

function begin(rec) {
  rec.track ||= { lookWidth: 1, segs: [] };
  rec.track.segs.push([]); // a new section each time tracking (re)starts
  cur = { rec, watch: null, lock: null, lastSave: Date.now(), lastSync: Date.now(), last: null, t0: Date.parse(`${rec.date}T${rec.startTime || '00:00'}`) || Date.now() };
  cur.watch = navigator.geolocation.watchPosition(onFix, (err) => {
    if (cur) cur.last = { error: err.code === 1 ? 'Location is blocked: allow it for this site' : 'No GPS fix' };
    emit();
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 60000 });
  keepAwake();
  emit();
}

function onFix(p) {
  if (!cur) return;
  const { latitude, longitude, accuracy } = p.coords;
  const { easting: e, northing: n } = wgs84ToBNG(latitude, longitude);
  cur.last = { e, n, acc: accuracy, at: Date.now() };
  const seg = cur.rec.track.segs[cur.rec.track.segs.length - 1];
  const prev = seg[seg.length - 1];
  if (accuracy <= MAX_ACC && (!prev || Math.hypot(e - prev[0], n - prev[1]) >= MIN_MOVE)) {
    seg.push([Math.round(e * 10) / 10, Math.round(n * 10) / 10, Math.round(accuracy), Math.round((Date.now() - cur.t0) / 1000)]);
    if (Date.now() - cur.lastSave > SAVE_MS) {
      cur.lastSave = Date.now();
      const share = Date.now() - cur.lastSync > SYNC_MS;
      if (share) cur.lastSync = Date.now();
      persist(cur.rec).then(() => { if (share) sync.syncSoon(); });
    }
  }
  emit();
}

// Save the track onto the latest copy of the record (someone may have edited its notes meanwhile)
async function persist(rec) {
  const fresh = (await db.get('records', rec.id)) || rec;
  const out = { ...fresh, track: rec.track, active: rec.active, ...(rec.endTime ? { endTime: rec.endTime } : {}) };
  if (out.deleted) return out;
  await db.save('records', out);
  if (cur?.rec.id === rec.id) cur.rec = { ...out, track: rec.track };
  return out;
}

// Keep the screen on while walking: phones stop the GPS when the screen locks
async function keepAwake() {
  if (!cur || !navigator.wakeLock) return;
  try { cur.lock = await navigator.wakeLock.request('screen'); } catch { /* not allowed now */ }
}
document.addEventListener('visibilitychange', () => {
  if (!cur) return;
  if (document.visibilityState === 'visible') keepAwake();
  else persist(cur.rec); // the phone may kill the page while it's hidden
});
window.addEventListener('pagehide', () => { if (cur) persist(cur.rec); });

// The "Walking" bar shown on every page while a walk is going
function drawBar() {
  let bar = document.getElementById('walk-bar');
  if (!cur) { bar?.remove(); document.body.classList.remove('walking'); return; }
  if (!bar) {
    (document.querySelector('header.bar') || document.body.firstElementChild).insertAdjacentHTML('afterend', `<div class="walk-bar" id="walk-bar" role="status" aria-live="off">
      <span class="walk-dot" aria-hidden="true"></span><span class="walk-text"></span>
      <button type="button" class="btn small" id="walk-stop">■ Stop walk</button></div>`);
    bar = document.getElementById('walk-bar');
    bar.querySelector('#walk-stop').onclick = async () => {
      if (!confirm('Stop logging this walk?')) return;
      const r = await stopWalk();
      window.dispatchEvent(new CustomEvent('fw:walk-stopped', { detail: r }));
    };
  }
  document.body.classList.add('walking');
  const l = cur.last;
  const mins = Math.max(0, Math.round((Date.now() - cur.t0) / 60000));
  bar.dataset.q = !l || l.error ? 'wait' : l.acc <= 5 ? 'good' : l.acc <= MAX_ACC ? 'fair' : 'poor';
  bar.querySelector('.walk-text').innerHTML = `<strong>Walking ${esc(cur.rec.number)}</strong> · ${fmtLength(trackLength(cur.rec.track))} · ${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}
    <small>${!l ? 'Finding your position…' : l.error ? esc(l.error) : `± ${Math.round(l.acc)} m${l.acc > MAX_ACC ? ': too poor to log' : ''}`}</small>`;
}
