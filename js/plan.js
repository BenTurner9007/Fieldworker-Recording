// Site plan: excavated slots from QGIS (gis.excavated_slots) plus the app's own
// GPS-tagged records, drawn in British National Grid on a plain background.
// Works offline from the copy saved on the phone at the last sync.
import { db } from './db.js';
import { TYPES } from './schema.js';
import { wgs84ToBNG } from './osgb.js';
import * as sync from './sync.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Point layers from the app's registers, and their colours.
const POINT_LAYERS = [
  ['context', '#2f4f3a'], ['feature', '#7a4b9c'], ['intervention', '#c2410c'],
  ['find', '#0e7490'], ['sample', '#a16207'], ['photo', '#57534e'],
];
const SLOT_COLOUR = '#e4002b';

// Columns QGIS layers might use for the intervention / context numbers.
const pick = (props, ...keys) => {
  for (const k of keys) if (props[k] != null && props[k] !== '') return String(props[k]).trim();
  return '';
};
const slotIntervention = (p) => pick(p, 'intervention_no', 'Intervention Number', 'intervention');
const slotContext = (p) => pick(p, 'context_no', 'Context Number', 'context');

function rings(geom) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  return [];
}

function insideRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const insidePolygon = (pt, poly) => insideRing(pt, poly[0]) && !poly.slice(1).some((hole) => insideRing(pt, hole));

function centroid(poly) {
  // Area-weighted centroid of the outer ring (good enough for labels).
  const r = poly[0];
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const f = r[j][0] * r[i][1] - r[i][0] * r[j][1];
    a += f; cx += (r[j][0] + r[i][0]) * f; cy += (r[j][1] + r[i][1]) * f;
  }
  if (!a) return r[0];
  return [cx / (3 * a), cy / (3 * a)];
}

function niceLength(m) {
  const p = Math.pow(10, Math.floor(Math.log10(m)));
  for (const n of [5, 2, 1]) if (n * p <= m) return n * p;
  return p;
}

/**
 * Render the Site plan into $el.
 * ctx = { project, records, onCheckOut(interventionNo) → Promise<record>, href(type, id) }
 */
export async function renderPlan($el, ctx) {
  const { project, records } = ctx;
  const stored = await db.get('layers', project.siteCode);

  const state = {
    slots: [],
    points: records.filter((r) => r.location?.easting != null),
    show: Object.fromEntries([['slots', true], ...POINT_LAYERS.map(([t]) => [t, t !== 'photo'])]),
    view: null, // { cx, cy, k } centre in BNG metres, k = pixels per metre
    me: null,
    selected: null,
    layerInfo: stored,
  };
  const setSlots = (rec) => {
    state.layerInfo = rec;
    state.slots = (rec?.layers?.excavated_slots || [])
      .map((s) => ({ props: s.props || {}, polys: rings(s.geom) }))
      .filter((s) => s.polys.length);
  };
  setSlots(stored);

  const counts = { slots: state.slots.length };
  for (const [t] of POINT_LAYERS) counts[t] = state.points.filter((r) => r.type === t).length;

  $el.innerHTML = `
    <div class="plan-tools">
      <div class="chips" id="plan-layers"></div>
      <div class="row wrap plan-buttons">
        <button type="button" class="btn small" id="plan-fit">Fit all</button>
        <button type="button" class="btn small" id="plan-me">📍 Where am I?</button>
        <button type="button" class="btn small" id="plan-refresh" ${ctx.cloud ? '' : 'hidden'}>↻ Update slots</button>
      </div>
    </div>
    <div class="plan" id="plan" tabindex="0" aria-label="Site plan. Drag to pan, pinch or scroll to zoom, tap a slot for details."></div>
    <p class="muted plan-status" id="plan-status"></p>
    <div id="plan-info"></div>`;

  const $plan = document.getElementById('plan');
  const $info = document.getElementById('plan-info');
  const $status = document.getElementById('plan-status');

  function drawStatus() {
    const li = state.layerInfo;
    const bits = [];
    if (!ctx.cloud) bits.push('Slots appear here when team sharing is switched on.');
    else if (li?.error && /fw_site_layers|function|does not exist|schema cache/i.test(li.error)) bits.push('Slots not set up yet: run supabase/site-plan.sql in Supabase (see the README).');
    else if (li?.error && /site_code|intervention_no|relation/i.test(li.error)) bits.push(`The slots layer needs fixing in Supabase: ${li.error}`);
    else if (li?.error) bits.push(`Couldn’t update slots: ${li.error}`);
    else if (li?.fetched) bits.push(`${state.slots.length} slot${state.slots.length === 1 ? '' : 's'} · updated ${new Date(li.fetched).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`);
    else if (ctx.cloud) bits.push('Slots download at the next sync.');
    $status.textContent = bits.join(' ');
  }

  function drawLayerChips() {
    const chip = (key, label, colour, n) =>
      `<label class="chip${state.show[key] ? ' on' : ''}"><input type="checkbox" data-layer="${key}" ${state.show[key] ? 'checked' : ''}>
        <span class="sw" style="--c:${colour}"></span>${esc(label)} <small>${n}</small></label>`;
    document.getElementById('plan-layers').innerHTML =
      chip('slots', 'Slots', SLOT_COLOUR, state.slots.length) +
      POINT_LAYERS.filter(([t]) => counts[t]).map(([t, c]) => chip(t, TYPES[t].plural, c, counts[t])).join('');
    document.querySelectorAll('[data-layer]').forEach((cb) => (cb.onchange = () => {
      state.show[cb.dataset.layer] = cb.checked;
      cb.closest('.chip').classList.toggle('on', cb.checked);
      draw();
    }));
  }

  function bounds() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
    if (state.show.slots) for (const s of state.slots) for (const p of s.polys) for (const [x, y] of p[0]) add(x, y);
    for (const r of state.points) if (state.show[r.type]) add(r.location.easting, r.location.northing);
    return isFinite(x0) ? [x0, y0, x1, y1] : null;
  }

  function fit() {
    const b = bounds();
    const W = $plan.clientWidth, H = $plan.clientHeight;
    if (!b) { state.view = state.me ? { cx: state.me.e, cy: state.me.n, k: 8 } : null; return draw(); }
    const w = Math.max(b[2] - b[0], 10), h = Math.max(b[3] - b[1], 10);
    state.view = { cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, k: Math.min((W - 48) / w, (H - 48) / h, 60) };
    draw();
  }

  const toScreen = (x, y) => {
    const { cx, cy, k } = state.view, W = $plan.clientWidth, H = $plan.clientHeight;
    return [W / 2 + (x - cx) * k, H / 2 - (y - cy) * k];
  };
  const toMap = (sx, sy) => {
    const { cx, cy, k } = state.view, W = $plan.clientWidth, H = $plan.clientHeight;
    return [cx + (sx - W / 2) / k, cy - (sy - H / 2) / k];
  };

  function draw() {
    const W = $plan.clientWidth, H = $plan.clientHeight;
    if (!state.view) {
      $plan.innerHTML = `<div class="plan-empty"><p><strong>Nothing to show yet.</strong></p>
        <p>Slots drawn in QGIS appear here after a sync, and so does any record with a GPS point.</p></div>`;
      return;
    }
    const { k } = state.view;
    let svg = '';

    // Grid every 5/10/50 m depending on zoom, labelled in BNG
    const step = niceLength(90 / k) >= 1 ? niceLength(90 / k) : 1;
    const [mx0, my1] = toMap(0, 0), [mx1, my0] = toMap(W, H);
    for (let x = Math.ceil(mx0 / step) * step; x <= mx1; x += step) {
      const [sx] = toScreen(x, 0);
      svg += `<line class="grid" x1="${sx}" y1="0" x2="${sx}" y2="${H}"/>`;
    }
    for (let y = Math.ceil(my0 / step) * step; y <= my1; y += step) {
      const [, sy] = toScreen(0, y);
      svg += `<line class="grid" x1="0" y1="${sy}" x2="${W}" y2="${sy}"/>`;
    }

    // Slots
    if (state.show.slots) {
      for (const [i, s] of state.slots.entries()) {
        const d = s.polys.map((poly) => poly.map((ring) => 'M' + ring.map(([x, y]) => toScreen(x, y).map((v) => v.toFixed(1)).join(',')).join('L') + 'Z').join('')).join('');
        const sel = state.selected?.kind === 'slot' && state.selected.i === i;
        svg += `<path class="slot${sel ? ' sel' : ''}" d="${d}" fill-rule="evenodd"/>`;
      }
      for (const s of state.slots) {
        const n = slotIntervention(s.props);
        if (!n) continue;
        const big = s.polys.reduce((a, p) => (Math.abs(area(p[0])) > Math.abs(area(a[0])) ? p : a));
        const [lx, ly] = toScreen(...centroid(big));
        svg += `<text class="slot-label" x="${lx}" y="${ly + 5}" text-anchor="middle">${esc(n)}</text>`;
      }
    }

    // Record points
    for (const [t, colour] of POINT_LAYERS) {
      if (!state.show[t]) continue;
      for (const r of state.points.filter((p) => p.type === t)) {
        const [sx, sy] = toScreen(r.location.easting, r.location.northing);
        if (sx < -20 || sy < -20 || sx > W + 20 || sy > H + 20) continue;
        const sel = state.selected?.kind === 'point' && state.selected.id === r.id;
        svg += `<circle class="pt${sel ? ' sel' : ''}" cx="${sx}" cy="${sy}" r="${sel ? 8 : 6}" fill="${colour}"/>`;
        if (k > 6) svg += `<text class="pt-label" x="${sx + 9}" y="${sy + 4}">${esc(TYPES[t].prefix + r.number)}</text>`;
      }
    }

    // You are here
    if (state.me) {
      const [sx, sy] = toScreen(state.me.e, state.me.n);
      svg += `<circle class="me-acc" cx="${sx}" cy="${sy}" r="${Math.max(state.me.acc * k, 8)}"/><circle class="me" cx="${sx}" cy="${sy}" r="7"/>`;
    }

    // Scale bar and north arrow
    const len = niceLength(120 / k);
    const px = len * k;
    svg += `<g class="scale" transform="translate(14 ${H - 18})"><rect x="0" y="-6" width="${px}" height="6"/><text x="${px + 8}" y="0">${len >= 1 ? len : len.toFixed(1)} m</text></g>
      <g class="north" transform="translate(${W - 26} 30)"><path d="M0,-16 L8,8 L0,3 L-8,8Z"/><text x="0" y="24" text-anchor="middle">N</text></g>`;

    $plan.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">${svg}</svg>`;
  }

  function area(r) {
    let a = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
    return a / 2;
  }

  // ---------- tap for details ----------
  function select(sx, sy) {
    if (!state.view) return;
    let best = null, bestD = 18;
    for (const r of state.points) {
      if (!state.show[r.type]) continue;
      const [px, py] = toScreen(r.location.easting, r.location.northing);
      const d = Math.hypot(px - sx, py - sy);
      if (d < bestD) { bestD = d; best = { kind: 'point', id: r.id }; }
    }
    if (!best && state.show.slots) {
      const pt = toMap(sx, sy);
      const i = state.slots.findIndex((s) => s.polys.some((p) => insidePolygon(pt, p)));
      if (i >= 0) best = { kind: 'slot', i };
    }
    state.selected = best;
    draw();
    showInfo();
  }

  function showInfo() {
    const s = state.selected;
    if (!s) { $info.innerHTML = ''; return; }
    if (s.kind === 'point') {
      const r = records.find((x) => x.id === s.id);
      const d = TYPES[r.type];
      $info.innerHTML = `<div class="panel plan-card"><h3>${esc(d.label)} ${esc(d.prefix + r.number)}</h3>
        <p>${esc(d.summary(r) || '—')}</p><a class="btn small" href="${ctx.href(r.type, r.id)}">Open ${esc(d.label.toLowerCase())}</a></div>`;
      return;
    }
    const slot = state.slots[s.i];
    const n = slotIntervention(slot.props);
    const c = slotContext(slot.props);
    const intv = n && records.find((r) => r.type === 'intervention' && String(r.number) === n);
    const ctxRec = c && records.find((r) => r.type === 'context' && String(r.number) === c);
    const inSlot = n ? records.filter((r) => r.type === 'context' && String(r.intervention ?? '') === n) : [];
    const sqm = slot.polys.reduce((a, p) => a + Math.abs(area(p[0])) - p.slice(1).reduce((h, r) => h + Math.abs(area(r)), 0), 0);
    const extra = Object.entries(slot.props)
      .filter(([key, v]) => v != null && v !== '' && !['fid', 'id', 'site_code', 'intervention_no', 'Intervention Number', 'context_no', 'Context Number'].includes(key))
      .map(([key, v]) => { const label = key.replace(/_/g, ' '); return `<dt>${esc(label[0].toUpperCase() + label.slice(1))}</dt><dd>${esc(v)}</dd>`; }).join('');

    $info.innerHTML = `<div class="panel plan-card">
      <h3>${n ? `Slot · intervention ${esc(n)}` : 'Slot (no intervention number)'}</h3>
      <dl class="loc"><dt>Area</dt><dd>${sqm.toFixed(2)} m²</dd>${c ? `<dt>Context</dt><dd>${esc(c)}</dd>` : ''}${extra}</dl>
      ${intv ? `<p><strong>${esc(TYPES.intervention.summary(intv) || 'Intervention ' + n)}</strong></p>` : ''}
      ${inSlot.length ? `<p class="muted">Contexts in this intervention: ${inSlot.map((r) => `<a class="ctx" href="${ctx.href('context', r.id)}">${esc(r.number)}</a>`).join('')}</p>` : ''}
      <div class="row wrap">
        ${intv ? `<a class="btn small primary" href="${ctx.href('intervention', intv.id)}">Open intervention ${esc(n)}</a>`
          : n ? `<button type="button" class="btn small primary" id="plan-checkout">Check out intervention ${esc(n)}</button>` : ''}
        ${ctxRec ? `<a class="btn small" href="${ctx.href('context', ctxRec.id)}">Open context ${esc(c)}</a>` : ''}
      </div>
      ${!intv && n ? '<p class="muted">Intervention ' + esc(n) + ' isn’t in the register yet. Checking it out issues the number so you can record it.</p>' : ''}
    </div>`;
    const btn = document.getElementById('plan-checkout');
    if (btn) btn.onclick = async () => {
      btn.disabled = true;
      const rec = await ctx.onCheckOut(n, slot.props);
      location.hash = ctx.href('intervention', rec.id);
    };
  }

  // ---------- pan and zoom (mouse, touch, pinch) ----------
  const pos = (e) => { const b = $plan.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const pointers = new Map();
  let moved = false, last = null, pinch = null;
  $plan.addEventListener('pointerdown', (e) => {
    $plan.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, pos(e));
    moved = false;
    last = pos(e);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: state.view?.k, mid: toMap((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) };
    }
  });
  $plan.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId) || !state.view) return;
    const [ex, ey] = pos(e);
    pointers.set(e.pointerId, [ex, ey]);
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      state.view.k = Math.min(Math.max(pinch.k * (d / pinch.d), 0.05), 400);
      const [mx, my] = toMap((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      state.view.cx += pinch.mid[0] - mx;
      state.view.cy += pinch.mid[1] - my;
      moved = true;
    } else if (pointers.size === 1) {
      const dx = ex - last[0], dy = ey - last[1];
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      state.view.cx -= dx / state.view.k;
      state.view.cy += dy / state.view.k;
      last = [ex, ey];
    }
    requestDraw();
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!pointers.size && !moved) select(...pos(e));
  };
  $plan.addEventListener('pointerup', end);
  $plan.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); pinch = null; });
  $plan.addEventListener('wheel', (e) => {
    if (!state.view) return;
    e.preventDefault();
    const [wx, wy] = pos(e);
    const before = toMap(wx, wy);
    state.view.k = Math.min(Math.max(state.view.k * Math.pow(1.0015, -e.deltaY), 0.05), 400);
    const after = toMap(wx, wy);
    state.view.cx += before[0] - after[0];
    state.view.cy += before[1] - after[1];
    requestDraw();
  }, { passive: false });
  let frame = 0;
  const requestDraw = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); }); };

  // ---------- buttons ----------
  document.getElementById('plan-fit').onclick = fit;
  let watch = null;
  document.getElementById('plan-me').onclick = (e) => {
    if (!navigator.geolocation) return;
    const btn = e.currentTarget;
    btn.textContent = '📍 Finding you…';
    if (watch != null) navigator.geolocation.clearWatch(watch);
    let first = true;
    watch = navigator.geolocation.watchPosition((pos) => {
      const { easting, northing } = wgs84ToBNG(pos.coords.latitude, pos.coords.longitude);
      state.me = { e: easting, n: northing, acc: pos.coords.accuracy };
      btn.textContent = `📍 ± ${Math.round(pos.coords.accuracy)} m`;
      if (first) {
        first = false;
        if (!state.view) state.view = { cx: easting, cy: northing, k: 8 };
        else { state.view.cx = easting; state.view.cy = northing; }
      }
      requestDraw();
    }, () => { btn.textContent = '📍 No GPS fix'; }, { enableHighAccuracy: true, maximumAge: 5000 });
  };
  const refreshBtn = document.getElementById('plan-refresh');
  refreshBtn.onclick = async () => {
    refreshBtn.disabled = true;
    refreshBtn.textContent = 'Updating…';
    const rec = await sync.refreshSiteLayers(project, true);
    setSlots(rec);
    refreshBtn.disabled = false;
    refreshBtn.textContent = '↻ Update slots';
    drawLayerChips(); drawStatus(); fit();
  };

  // Stop GPS when leaving the tab
  const stop = () => { if (watch != null) navigator.geolocation.clearWatch(watch); window.removeEventListener('hashchange', stop); };
  window.addEventListener('hashchange', stop);

  const planObserver = new ResizeObserver(() => (state.view ? requestDraw() : fit()));
  planObserver.observe($plan);

  drawLayerChips();
  drawStatus();
  fit();

  // Fetch the latest slots in the background (if online and due)
  if (ctx.cloud && navigator.onLine) {
    sync.refreshSiteLayers(project).then((rec) => {
      if (rec && rec.fetched !== state.layerInfo?.fetched) {
        const hadView = !!state.view && state.slots.length;
        setSlots(rec);
        drawLayerChips(); drawStatus();
        hadView ? draw() : fit();
      }
    }).catch(() => {});
  }
}
