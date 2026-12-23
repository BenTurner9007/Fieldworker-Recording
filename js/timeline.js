// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Site timeline: plays the site plan and the records forward in time, one working day at a time.
// Shared by the phone's Site plan (js/plan.js) and the web map (js/webgis.js). This file works out the
// day each shape and record belongs to and draws the player; each map does its own showing and hiding.
//
// The day of a shape: its own survey or excavation date, or else the date on the record it carries the
// number of (a slot's intervention, a label's context). edited_at is never used: it is the last edit,
// often made in the office long after. Anything with no date is shown throughout, and the player says so.

import { OWN_COLUMN, recordNo } from './shape-fields.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const isoDay = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v ?? '')) ? String(v).slice(0, 10) : '');

const SHAPE_DATES = ['excavated_date', 'survey_date', 'located_on'];
// Which record dates a shape that has no date: the most particular number on it first
const LINK_ORDER = ['find', 'sample', 'drawing', 'borehole', 'intervention', 'context', 'trench'];

// What is counted. Diary, staff log and notes are not: they don't change the site's record.
const COUNTED = [
  ['trench', 'trench', 'trenches'], ['testpit', 'test pit', 'test pits'], ['intervention', 'intervention', 'interventions'], ['context', 'context', 'contexts'],
  ['find', 'small find', 'small finds'], ['bulk', 'bulk find', 'bulk finds'], ['sample', 'sample', 'samples'], ['drawing', 'drawing', 'drawings'], ['photo', 'photo', 'photos'],
  ['borehole', 'borehole', 'boreholes'], ['fieldwalk', 'fieldwalking find', 'fieldwalking finds'], ['detect', 'detector find', 'detector finds'],
  ['walk', 'walked route', 'walked routes'], ['hazard', 'hazard', 'hazards'], ['shape', 'map shape', 'map shapes'],
];
const COUNTED_TYPES = new Set(COUNTED.map(([t]) => t));

/** The day a record was made (YYYY-MM-DD), or '' if it doesn't say. */
export const recordDay = (r) => isoDay(r.date) || isoDay(r.dateOpened) || isoDay((r.changeLog || []).find((e) => e.created)?.at);

/** Returns (props) → the day a shape first belongs on the plan, or '' if nothing dates it. */
export function shapeDater(records) {
  const byNo = new Map();
  for (const r of records) {
    if (r.deleted || !LINK_ORDER.includes(r.type)) continue;
    const day = recordDay(r);
    if (day) byNo.set(`${r.type}:${recordNo(r.type, r.number).toLowerCase()}`, day);
  }
  return (props) => {
    for (const k of SHAPE_DATES) { const d = isoDay(props?.[k]); if (d) return d; }
    for (const t of LINK_ORDER) {
      const n = recordNo(t, props?.[OWN_COLUMN[t]]).toLowerCase();
      const d = n && byNo.get(`${t}:${n}`);
      if (d) return d;
    }
    return '';
  };
}

/** The days on which something was added, oldest first: [{ day, added: {type: n}, total: {type: n}, n }]. */
export function timelineSteps(records, shapeDays) {
  const days = new Map();
  let undated = 0;
  const add = (day, type) => {
    if (!day) { undated++; return; }
    if (!days.has(day)) days.set(day, {});
    days.get(day)[type] = (days.get(day)[type] || 0) + 1;
  };
  for (const r of records) if (!r.deleted && COUNTED_TYPES.has(r.type)) add(recordDay(r), r.type);
  for (const d of shapeDays) add(d, 'shape');
  const total = {};
  const steps = [...days.keys()].sort().map((day) => {
    const added = days.get(day);
    for (const [t, n] of Object.entries(added)) total[t] = (total[t] || 0) + n;
    return { day, added, total: { ...total }, n: Object.values(added).reduce((a, b) => a + b, 0) };
  });
  return { steps, undated };
}

const utc = (day) => Date.parse(`${day}T00:00:00Z`);
export const dayText = (day) => new Date(utc(day)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const listText = (counts, sep, plus = '') => COUNTED.filter(([t]) => counts[t]).map(([t, one, many]) => `${plus}${counts[t]} ${counts[t] === 1 ? one : many}`).join(sep);

const SPEEDS = [['2000', 'Slow'], ['1000', 'Normal'], ['400', 'Fast']];

/**
 * The player. o = { host: element it goes in, wrap: element that gets .tl-on and --tl-h (its height),
 *   data: from timelineSteps(), onDay(day): show the map as it was at the end of that day,
 *   onClose(): show everything again }
 * Returns { close(), update(data) }.
 */
export function openTimeline(o) {
  let { steps, undated } = o.data;
  let i = 0, timer = null, closed = false;
  const bar = document.createElement('section');
  bar.className = 'tl-bar';
  bar.setAttribute('aria-label', 'Site timeline');
  bar.innerHTML = `
    <div class="tl-top">
      <button type="button" class="tl-btn tl-play"></button>
      <button type="button" class="tl-btn tl-prev" aria-label="Day before" title="Day before">‹</button>
      <button type="button" class="tl-btn tl-next" aria-label="Next day" title="Next day">›</button>
      <div class="tl-date"><strong></strong> <span></span></div>
      <select class="tl-speed" aria-label="Speed">${SPEEDS.map(([v, t]) => `<option value="${v}"${v === '1000' ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <button type="button" class="tl-btn tl-close" aria-label="Close the timeline" title="Close the timeline">✕</button>
    </div>
    <div class="tl-track"><div class="tl-bars" aria-hidden="true"></div><input type="range" class="tl-range" min="0" step="1" aria-label="Day"></div>
    <p class="tl-new"></p>
    <p class="tl-total"></p>`;
  const q = (s) => bar.querySelector(s);
  const range = q('.tl-range'), play = q('.tl-play');

  function drawBars() {
    const max = Math.max(1, ...steps.map((s) => s.n)), last = Math.max(1, steps.length - 1);
    // Bars are centred on where the slider's handle stops for that day
    q('.tl-bars').innerHTML = steps.map((s, k) => `<i style="left:${((k / last) * 100).toFixed(2)}%;height:${Math.max(8, (s.n / max) * 100).toFixed(1)}%;width:clamp(1px,${(60 / steps.length).toFixed(2)}%,18px)" title="${esc(dayText(s.day))}: ${s.n} added"></i>`).join('');
    range.max = steps.length - 1;
    range.disabled = steps.length < 2;
  }
  // The bar only ever grows, so the map above it doesn't jump as the text gets longer and shorter
  function measure() {
    const h = `${bar.offsetHeight}px`;
    bar.style.minHeight = h;
    o.wrap.style.setProperty('--tl-h', h);
  }
  const resized = () => { bar.style.minHeight = ''; measure(); };
  function show(k) {
    i = Math.min(steps.length - 1, Math.max(0, k));
    const s = steps[i];
    range.value = i;
    range.setAttribute('aria-valuetext', dayText(s.day));
    q('.tl-date strong').textContent = dayText(s.day);
    // Days with nothing added are skipped, so say when there was a break
    const gap = i ? Math.round((utc(s.day) - utc(steps[i - 1].day)) / 86400000) : 0;
    q('.tl-date span').textContent = `day ${i + 1} of ${steps.length}${gap > 7 ? ` · ${gap} days later` : ''}`;
    q('.tl-new').textContent = `New: ${listText(s.added, ', ', '+')}`;
    q('.tl-total').textContent = `So far: ${listText(s.total, ' · ')}${undated ? `. ${undated} with no date ${undated === 1 ? 'is' : 'are'} always shown` : ''}`;
    bar.querySelectorAll('.tl-bars i').forEach((b, n) => { b.classList.toggle('past', n < i); b.classList.toggle('now', n === i); });
    q('.tl-prev').disabled = i === 0;
    q('.tl-next').disabled = i === steps.length - 1;
    o.onDay(s.day);
    measure();
  }
  function setPlay(on) {
    clearTimeout(timer);
    timer = on ? setTimeout(tick, Number(q('.tl-speed').value)) : null;
    play.textContent = on ? '❚❚' : '▶';
    play.title = on ? 'Pause' : 'Play';
    play.setAttribute('aria-label', play.title);
  }
  function tick() {
    if (!bar.isConnected) { close(); return; } // the page was redrawn under it
    if (i < steps.length - 1) show(i + 1);
    setPlay(i < steps.length - 1);
  }
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    window.removeEventListener('resize', resized);
    bar.remove();
    o.wrap.classList.remove('tl-on');
    o.wrap.style.removeProperty('--tl-h');
    o.onClose();
  }

  play.onclick = () => {
    if (timer) { setPlay(false); return; }
    if (i === steps.length - 1) show(0); // at the end: start again
    setPlay(steps.length > 1);
  };
  q('.tl-prev').onclick = () => { setPlay(false); show(i - 1); };
  q('.tl-next').onclick = () => { setPlay(false); show(i + 1); };
  q('.tl-close').onclick = close;
  range.oninput = () => { setPlay(false); show(Number(range.value)); };
  q('.tl-speed').onchange = () => { if (timer) setPlay(true); };
  // Arrow keys move the slider, not the map behind it
  bar.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
  window.addEventListener('resize', resized);

  o.host.appendChild(bar);
  o.wrap.classList.add('tl-on');
  drawBars();
  show(0);
  setPlay(steps.length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches);
  play.focus({ preventScroll: true });

  return {
    close,
    /** The records or layers were fetched again: keep to the same day. */
    update(data) {
      if (closed) return;
      if (!data.steps.length) { close(); return; }
      const day = steps[i].day;
      ({ steps, undated } = data);
      drawBars();
      show(Math.max(0, steps.findLastIndex((s) => s.day <= day)));
    },
  };
}
