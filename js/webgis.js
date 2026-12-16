// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// The web map (webgis.html): the site plan and every record of a project, readable in a
// desktop browser. Team members (fw_team) see and edit everything the app lets them;
// clients (fw_clients, supabase/webgis.sql) see their own projects, read only, without
// staff names or internal records.
//
// Data: the same Supabase tables and functions as the app. Records are read from
// fw_records and saved back the way the phones save them (change log, interpretation
// history, newer-edit-wins), so the phones pick the edits up at their next sync.
// The map: Leaflet on OpenStreetMap tiles; site plan shapes come in British National
// Grid and are converted to latitude/longitude here.
import { TYPES, RELATIONSHIPS, VOCAB, recName, niceDate, findGroup } from './schema.js';
import { logChanges, labelOf, whenText } from './history.js';
import { bngToWgs84, ATTRIBUTION, COPYRIGHT_URL } from './basemap.js';
import { toGridRef } from './osgb.js';
import { symbolFor, colour, evalLabel } from './qgis-style.js';
import { registerForms } from './custom-forms.js';
import { recordNo, OWN_COLUMN, recordToShapes } from './shape-fields.js';
import { munsellHex } from './munsell.js';
import { depositPack, archiveTypes } from './archive.js';
import { download } from './export.js';
import { numericSort } from './db.js';

const CFG = window.FIELDWORKER_CONFIG || {};
const BUCKET = 'fieldwork-photos';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const bare = (v) => String(v ?? '').trim().replace(/^[[(]\s*|\s*[\])]$/g, '').replace(/^[A-Za-z]+\s*/, '').toLowerCase();
const isEmpty = (v) => v == null || v === '' || v === false || (Array.isArray(v) && !v.length);

const S = {
  sb: null,
  me: null,            // { email, name, role, team }
  projects: [],
  project: null,
  client: false,       // showing the client view (a client, or a team member previewing it)
  records: [],
  byId: new Map(),
  layers: {},          // gis layer name → [{ props, geom }]
  styles: {},
  forms: {},
  files: [],
  map: null,
  groups: new Map(),   // map layer key → { title, group: L.LayerGroup, count, colour, kind, on }
  open: null,          // what the panel shows: { kind: 'record', id } | { kind: 'shape', layer, i }
  highlight: null,
};

// ---------- small UI helpers ----------
let toastTimer;
function toast(msg, kind = '') {
  const t = $('toast');
  t.textContent = msg;
  t.className = `toast ${kind}`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), kind === 'err' ? 7000 : 3500);
}
const busy = (on, text = 'Loading…') => { $('busy').textContent = text; $('busy').hidden = !on; };
const canEdit = () => S.me?.team && !S.client;
const isSupervisor = () => ['supervisor', 'admin'].includes(S.me?.role);

// ---------- start ----------
async function start() {
  if (!CFG.SUPABASE_URL || !window.supabase || !window.L) {
    document.body.innerHTML = '<p style="padding:2rem">The web map needs team sharing set up (config.js) and an internet connection.</p>';
    return;
  }
  S.sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  const { data } = await S.sb.auth.getSession();
  if (data?.session) await signedIn();
  else showSignIn();

  $('signin-form').onsubmit = async (e) => {
    e.preventDefault();
    $('signin-msg').textContent = '';
    const { error } = await S.sb.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
    if (error) { $('signin-msg').textContent = error.message === 'Invalid login credentials' ? 'That email and password don’t match.' : error.message; return; }
    await signedIn();
  };
  $('signout').onclick = async () => { await S.sb.auth.signOut().catch(() => {}); location.reload(); };
  $('project').onchange = () => openProject($('project').value);
  $('preview').onchange = () => openProject(S.project.id);
  $('refresh-btn').onclick = refreshProject;
  $('clients-btn').onclick = clientsDialog;
  $('archive-btn').onclick = archiveDialog;
  document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
  $('reg').onchange = drawRegister;
  $('reg-filter').oninput = drawRegister;
  setupSearch();
  window.addEventListener('hashchange', fromHash);
}

function showSignIn() {
  $('signin').hidden = false;
  $('main').hidden = true;
  $('signout').hidden = true;
  $('email').focus();
}

async function signedIn() {
  busy(true);
  const { data, error } = await S.sb.rpc('fw_portal_projects');
  busy(false);
  if (error) {
    showSignIn();
    $('signin-msg').textContent = /fw_portal_projects/.test(error.message) ? 'The database needs updating: run supabase/webgis.sql.' : error.message;
    return;
  }
  S.me = data.me;
  S.projects = data.projects || [];
  $('signin').hidden = true;
  $('signout').hidden = false;
  $('who').textContent = `${S.me.name}${S.me.team ? '' : ' · client'}`;
  $('preview-wrap').hidden = !S.me.team;
  if (!S.projects.length) {
    $('main').hidden = true;
    $('signin').hidden = false;
    $('signin-form').innerHTML = `<h1>No projects yet</h1><p>You’re signed in as ${esc(S.me.email)}, but no project has been shared with you. Ask your project manager to add you.</p><button class="btn" id="so2">Sign out</button>`;
    $('so2').onclick = () => $('signout').click();
    return;
  }
  $('project').innerHTML = S.projects.map((p) => `<option value="${esc(p.id)}">${esc(p.name || p.siteCode)}${p.siteCode && p.name ? ` (${esc(p.siteCode)})` : ''}</option>`).join('');
  $('main').hidden = false;
  initMap();
  const want = new URLSearchParams(location.hash.slice(1)).get('p') || localStorage.getItem('webgis:project');
  await openProject(S.projects.some((p) => p.id === want) ? want : S.projects[0].id);
  fromHash();
}

// ---------- loading a project ----------
const fromRow = (row) => ({
  ...(row.data || {}), id: row.id, type: row.type,
  number: /^\d+$/.test(row.number) ? Number(row.number) : row.number,
  updated: row.updated_at || row.updated, _rowUpdated: row.updated_at || row.updated,
  _pos: row.easting != null ? { easting: row.easting, northing: row.northing } : null,
});
// Where a record is: its GPS field, or the position the database worked out from it
const posOf = (r) => (r.location && Number.isFinite(Number(r.location.easting)) ? r.location : r._pos);

async function allRows(q) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q().range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

/**
 * Load a project. With { refresh: true }: fetch the latest records, files and map layers again
 * but keep the map where it is, the layers that are ticked off, and the record or shape that
 * is open (instead of reloading the whole page).
 */
async function openProject(id, { refresh = false } = {}) {
  S.project = S.projects.find((p) => p.id === id);
  if (!S.project) return;
  $('refresh-btn').hidden = false;
  $('project').value = id;
  localStorage.setItem('webgis:project', id);
  S.client = !S.me.team || $('preview').checked;
  $('clients-btn').hidden = !(S.me.team && isSupervisor());
  $('archive-btn').hidden = !S.me.team || S.client;
  document.body.classList.toggle('client-view', S.client);
  if (!refresh) busy(true, `Loading ${S.project.name || S.project.siteCode}…`);
  try {
    const [styles, forms] = await Promise.all([
      S.sb.rpc('fw_site_styles').then((r) => r.data || {}, () => ({})),
      S.sb.rpc('fw_gis_forms').then((r) => r.data || {}, () => ({})),
    ]);
    S.styles = styles; S.forms = forms;
    if (S.client) {
      const { data, error } = await S.sb.rpc('fw_portal_site', { p_project: id });
      if (error) throw error;
      S.project = { ...S.project, ...data.project };
      S.layers = data.layers || {};
      S.records = (data.records || []).map(fromRow);
      S.files = [];
      registerForms([]);
    } else {
      const [rows, layers, files] = await Promise.all([
        allRows(() => S.sb.from('fw_records').select('id,type,number,data,updated_at,easting,northing').eq('project_id', id).eq('deleted', false).order('id')),
        S.sb.rpc('fw_site_layers', { p_site_code: S.project.siteCode }).then((r) => { if (r.error) throw r.error; return r.data || {}; }),
        allRows(() => S.sb.from('fw_files').select('id,record_id,path,name,mime').eq('project_id', id).eq('deleted', false).order('id')),
      ]);
      registerForms(rows.filter((r) => r.type === 'formdef').map((r) => ({ ...r.data, id: r.id, updated: r.updated_at })));
      S.records = rows.filter((r) => r.type !== 'formdef').map(fromRow);
      S.layers = layers;
      S.files = files;
    }
  } catch (err) {
    busy(false);
    toast(`Couldn’t ${refresh ? 'refresh' : 'load'} the project: ${err.message}`, 'err');
    return false;
  }
  S.byId = new Map(S.records.map((r) => [r.id, r]));
  S.loadedAt = new Date();
  $('refresh-btn').title = `Fetch the latest records and map layers (last fetched ${S.loadedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`;
  busy(false);
  drawMap(!refresh);
  drawLayerList();
  fillRegisterSelect();
  const was = S.open;
  if (was?.kind === 'record' && S.byId.has(was.id)) openRecord(was.id, false);
  else if (refresh && was?.kind === 'shape' && S.layers[was.name]?.[was.i]) openShape(was.name, was.i);
  else showSummary();
  return true;
}

// ↻ Refresh: the latest from the phones and QGIS, without reloading the page
async function refreshProject() {
  if (!S.project) return;
  if (panel().querySelector('form.edit')) { toast('Save or cancel your edit first, then refresh', 'err'); return; }
  const b = $('refresh-btn');
  const before = { records: S.records.length, shapes: Object.values(S.layers).reduce((t, l) => t + (l?.length || 0), 0) };
  b.disabled = true; b.classList.add('spinning');
  const ok = await openProject(S.project.id, { refresh: true });
  b.disabled = false; b.classList.remove('spinning');
  if (!ok) return;
  const shapes = Object.values(S.layers).reduce((t, l) => t + (l?.length || 0), 0);
  const d = (n, w) => (n ? `${n > 0 ? '+' : ''}${n} ${w}` : '');
  const diff = [d(S.records.length - before.records, 'records'), d(shapes - before.shapes, 'map shapes')].filter(Boolean).join(', ');
  toast(diff ? `Refreshed: ${diff}` : 'Refreshed: up to date');
}

// ---------- the map ----------
const toLatLng = ([e, n]) => bngToWgs84(e, n);
const conv = (c, depth) => (depth === 0 ? toLatLng(c) : c.map((x) => conv(x, depth - 1)));
function toLeaflet(geom) {
  if (!geom) return null;
  const d = { Point: 0, MultiPoint: 1, LineString: 1, MultiLineString: 2, Polygon: 2, MultiPolygon: 3 }[geom.type];
  if (d == null) return null;
  return { type: geom.type, ll: conv(geom.coordinates, d) };
}

function initMap() {
  if (S.map) return;
  S.map = L.map('map', { zoomControl: true, preferCanvas: false, maxZoom: 22 });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 22, maxNativeZoom: 19,
    attribution: `<a href="${COPYRIGHT_URL}" target="_blank" rel="noopener">${ATTRIBUTION}</a>`,
  }).addTo(S.map);
  L.control.scale({ imperial: false }).addTo(S.map);
  S.map.setView([52.6, -1.5], 7);
  S.map.on('zoomend', () => S.map.getContainer().classList.toggle('far', S.map.getZoom() < 18));
}

// Layers listed (and drawn) in this order: big areas at the bottom, points on top
const ORDER = ['site_boundary', 'fieldwalking_areas', 'watching_brief_area_monitored', 'limit_of_excavation', 'trench_location',
  'site_plan', 'excavated_slots', 'break_of_slope', 'plan_digitisation_template', 'section_drawing_template',
  'levels', 'ground_control_points', 'drawing_points', 'enviro_samples', 'bulk_finds', 'small_finds', 'context_labels'];
const OFF = new Set(['plan_digitisation_template', 'section_drawing_template', 'ground_control_points']);
const NICE = {
  site_boundary: 'Site boundary', trench_location: 'Trenches', limit_of_excavation: 'Limit of excavation',
  watching_brief_area_monitored: 'Watching brief: area monitored', site_plan: 'Site plan', excavated_slots: 'Excavated slots',
  break_of_slope: 'Break of slope', levels: 'Levels', small_finds: 'Small finds (surveyed)', bulk_finds: 'Bulk finds (surveyed)',
  enviro_samples: 'Samples (surveyed)', drawing_points: 'Drawing points', ground_control_points: 'Survey control',
  context_labels: 'Context labels', fieldwalking_areas: 'Fieldwalking areas',
  plan_digitisation_template: 'Plan digitising', section_drawing_template: 'Section drawing',
};
const layerTitle = (name) => NICE[name] || name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const PALETTE = ['#0072b2', '#d55e00', '#009e73', '#cc79a7', '#e69f00', '#56b4e9', '#8c6d46', '#555555'];

// A QGIS symbol → Leaflet path options
function leafletStyle(sym, fallback, kind) {
  const base = { color: fallback, weight: 2, fillColor: fallback, fillOpacity: kind === 'poly' ? 0.15 : 0.9, opacity: 1 };
  const l = sym?.layers?.[0];
  if (!l) return base;
  const o = l.o || {};
  const a = sym.alpha ?? 1;
  const mm = (v, d) => Math.max(1, (parseFloat(v ?? d) || d) * 3.78);
  if (kind === 'poly') {
    // A QGIS fill symbol can be built from several symbol layers: a Simple fill (fill + border)
    // and/or a Simple line drawn round the outline (an outline-only style, e.g. a red site
    // boundary or a dashed limit of excavation). Take the fill from the one and the line from the other.
    const fl = sym.layers.find((x) => x.class === 'SimpleFill' || (x.o && 'outline_color' in x.o));
    const ln = sym.layers.find((x) => x.class === 'SimpleLine' || (x.o && 'line_color' in x.o));
    const fo = fl?.o || {}, lo = ln?.o || {};
    const fill = fl && fo.style !== 'no' ? colour(fo.color, a) : null;
    const lineStroke = ln && lo.line_style !== 'no' ? colour(lo.line_color, a) : null;
    const fillStroke = fl && fo.outline_style !== 'no' ? colour(fo.outline_color, a) : null;
    const stroke = lineStroke || fillStroke;
    const style = lineStroke ? lo.line_style : fo.outline_style;
    const width = lineStroke ? mm(lo.line_width, 0.26) : mm(fo.outline_width, 0.26);
    if (!fill && !stroke) return base;   // a symbol type we can't read: show it rather than hide it
    return { color: stroke || fill, weight: stroke ? width : 1, opacity: stroke ? 1 : 0,
      fill: !!fill, fillColor: fill || stroke, fillOpacity: fill ? 0.35 : 0,
      dashArray: style && !['solid', 'no'].includes(style) ? (/dot/.test(style) ? '8 3 2 3' : '6 4') : null };
  }
  if (kind === 'line') {
    const c = colour(o.line_color, a) || colour(o.color, a) || fallback;
    return { color: c, weight: mm(o.line_width, 0.4), dashArray: o.line_style && o.line_style !== 'solid' ? '6 4' : null };
  }
  const fill = colour(o.color, a) || fallback;
  return { color: colour(o.outline_color, a) || '#222', weight: 1, fillColor: fill, fillOpacity: 0.95, radius: Math.max(4, (parseFloat(o.size) || 2) * 1.9) };
}

function featureLabel(name, props) {
  const st = S.styles[name];
  const lab = st?.label ? evalLabel(st.label, props) : null;
  if (lab) return String(lab);
  for (const k of ['context_no', 'find_no', 'sample_no', 'drawing_no', 'intervention_no', 'trench_no', 'feature_no', 'area_no', 'point_no', 'name', 'site_name']) {
    if (props[k] != null && props[k] !== '') return String(props[k]);
  }
  return '';
}

function drawMap(fit) {
  for (const g of S.groups.values()) S.map.removeLayer(g.group);
  const keepOff = new Set([...S.groups].filter(([, g]) => !g.on).map(([k]) => k));
  S.groups.clear();
  const bounds = L.latLngBounds([]);
  let pi = 0;

  // Site plan (QGIS) layers
  const names = Object.keys(S.layers).filter((n) => S.layers[n]?.length)
    .sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b));
  for (const name of names) {
    const fallback = PALETTE[pi++ % PALETTE.length];
    const group = L.featureGroup();
    let legend = null;
    S.layers[name].forEach((f, i) => {
      const g = toLeaflet(f.geom);
      if (!g) return;
      const sym = symbolFor(S.styles[name], f.props);
      if (sym === null) return; // QGIS wouldn't draw it either
      const label = featureLabel(name, f.props);
      const open = () => openShape(name, i);
      let lyr;
      if (name === 'context_labels' && /Point/.test(g.type)) {
        const pts = g.type === 'Point' ? [g.ll] : g.ll;
        lyr = L.layerGroup(pts.map((p) => L.marker(p, { icon: L.divIcon({ className: 'ctx-label', html: esc(label || '?'), iconSize: null }) }).on('click', open)));
      } else if (/Point/.test(g.type)) {
        const st = leafletStyle(sym, fallback, 'point');
        legend ||= st.fillColor;
        const pts = g.type === 'Point' ? [g.ll] : g.ll;
        lyr = L.layerGroup(pts.map((p) => L.circleMarker(p, st).on('click', open)));
      } else if (/LineString/.test(g.type)) {
        const st = leafletStyle(sym, fallback, 'line');
        legend ||= st.color;
        lyr = L.polyline(g.ll, st).on('click', open);
      } else {
        // No QGIS style: the red line of a site boundary is an outline, not a fill
        const st = !sym && name === 'site_boundary' ? { color: '#d7191c', weight: 3, fill: false, dashArray: '8 5' } : leafletStyle(sym, fallback, 'poly');
        legend ||= st.fill !== false && st.fillOpacity ? st.fillColor : st.color;   // outline-only: the line colour
        lyr = L.polygon(g.ll, st).on('click', open);
      }
      if (label && name !== 'context_labels' && lyr.bindTooltip) lyr.bindTooltip(esc(label), { sticky: true, className: 'tip' });
      lyr.featureRef = { name, i };
      group.addLayer(lyr);
    });
    addGroup(`gis:${name}`, { title: layerTitle(name), group, count: S.layers[name].length, colour: legend || fallback, section: 'Site plan',
      on: !OFF.has(name) && !keepOff.has(`gis:${name}`) });
    if (!OFF.has(name) && name !== 'site_boundary') try { const b = group.getBounds(); if (b.isValid()) bounds.extend(b); } catch { /* empty */ }
  }

  // Records with a GPS position, by register
  const byType = new Map();
  for (const r of S.records) {
    const loc = posOf(r);
    if (!loc || !Number.isFinite(Number(loc.easting)) || !Number.isFinite(Number(loc.northing))) continue;
    if (!byType.has(r.type)) byType.set(r.type, []);
    byType.get(r.type).push(r);
  }
  for (const [type, list] of byType) {
    const def = TYPES[type];
    if (!def) continue;
    const fallback = PALETTE[pi++ % PALETTE.length];
    const group = L.featureGroup();
    for (const r of list) {
      const ll = toLatLng([Number(posOf(r).easting), Number(posOf(r).northing)]);
      const c = findGroup(type, r.findType)?.colour || fallback;
      group.addLayer(L.circleMarker(ll, { radius: 6, color: '#fff', weight: 1.5, fillColor: c, fillOpacity: 0.95 })
        .bindTooltip(esc(recName(type, r) + (r.findType ? ` · ${r.findType}` : '')), { className: 'tip' })
        .on('click', () => openRecord(r.id)));
    }
    addGroup(`rec:${type}`, { title: `${def.plural} (GPS)`, group, count: list.length, colour: fallback, section: 'Recorded on the phones', on: !keepOff.has(`rec:${type}`) });
    try { bounds.extend(group.getBounds()); } catch { /* empty */ }
  }

  // Walked routes
  const walks = S.records.filter((r) => r.type === 'walk' && r.track?.segs?.length);
  if (walks.length) {
    const group = L.featureGroup();
    for (const r of walks) {
      for (const seg of r.track.segs) {
        const pts = seg.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])).map((p) => toLatLng([p[0], p[1]]));
        if (pts.length > 1) group.addLayer(L.polyline(pts, { color: '#7b3294', weight: 3, opacity: 0.75 })
          .bindTooltip(esc(recName('walk', r)), { sticky: true, className: 'tip' }).on('click', () => openRecord(r.id)));
      }
    }
    addGroup('walks', { title: 'Walked routes', group, count: walks.length, colour: '#7b3294', section: 'Recorded on the phones', on: !keepOff.has('walks') });
    try { bounds.extend(group.getBounds()); } catch { /* empty */ }
  }

  if (fit) {
    if (bounds.isValid()) S.map.fitBounds(bounds.pad(0.1), { maxZoom: 19 });
    else toast('Nothing to show on the map yet: no site plan shapes or GPS positions for this project.');
  }
}

function addGroup(key, g) {
  S.groups.set(key, g);
  if (g.on) g.group.addTo(S.map);
}

function drawLayerList() {
  const el = $('tab-layers');
  if (!S.groups.size) { el.innerHTML = '<p class="muted pad">No map layers for this project yet. Shapes drawn in QGIS or QField for this site code, and records with a GPS position, appear here.</p>'; return; }
  const sections = new Map();
  for (const [key, g] of S.groups) {
    if (!sections.has(g.section)) sections.set(g.section, []);
    sections.get(g.section).push([key, g]);
  }
  el.innerHTML = [...sections].map(([title, list]) => `<h3>${esc(title)}</h3><ul class="layers">${list.map(([key, g]) => `
    <li><label><input type="checkbox" data-key="${esc(key)}" ${g.on ? 'checked' : ''}>
      <span class="swatch" style="background:${esc(g.colour)}"></span>${esc(g.title)}</label>
      <button class="zoom" data-zoom="${esc(key)}" title="Zoom to this layer" aria-label="Zoom to ${esc(g.title)}">⤢</button>
      <span class="count">${g.count}</span></li>`).join('')}</ul>`).join('')
    + '<p class="muted pad small">Hover over a shape to see its number; click it for the full record.</p>';
  el.querySelectorAll('input[data-key]').forEach((cb) => (cb.onchange = () => {
    const g = S.groups.get(cb.dataset.key);
    g.on = cb.checked;
    if (g.on) g.group.addTo(S.map); else S.map.removeLayer(g.group);
  }));
  el.querySelectorAll('[data-zoom]').forEach((b) => (b.onclick = () => {
    const g = S.groups.get(b.dataset.zoom);
    try { const bb = g.group.getBounds(); if (bb.isValid()) S.map.fitBounds(bb.pad(0.15), { maxZoom: 20 }); } catch { /* empty */ }
  }));
}

function showTab(tab) {
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  $('tab-layers').hidden = tab !== 'layers';
  $('tab-records').hidden = tab !== 'records';
}

// ---------- highlighting ----------
function flash(layers) {
  if (S.highlight) S.map.removeLayer(S.highlight);
  S.highlight = L.featureGroup(layers).addTo(S.map);
  try { const b = S.highlight.getBounds(); if (b.isValid()) S.map.fitBounds(b.pad(0.6), { maxZoom: 20 }); } catch { /* empty */ }
}
function highlightGeom(geoms) {
  const out = [];
  for (const geom of geoms) {
    const g = toLeaflet(geom);
    if (!g) continue;
    if (/Point/.test(g.type)) for (const p of g.type === 'Point' ? [g.ll] : g.ll) out.push(L.circleMarker(p, { radius: 12, color: '#ffd400', weight: 4, fill: false, className: 'hl' }));
    else if (/LineString/.test(g.type)) out.push(L.polyline(g.ll, { color: '#ffd400', weight: 7, opacity: 0.8, className: 'hl' }));
    else out.push(L.polygon(g.ll, { color: '#ffd400', weight: 4, fill: false, className: 'hl' }));
  }
  if (out.length) flash(out);
}

// ---------- links between shapes and records ----------
const COL_TYPE = { ...Object.fromEntries(Object.entries(OWN_COLUMN).map(([t, c]) => [c, t])), feature_no: 'feature' };

/** Records a shape's attributes point at: [{ col, type, rec }] */
function recordsForShape(props) {
  const out = [];
  for (const [col, type] of Object.entries(COL_TYPE)) {
    const v = props[col];
    if (v == null || v === '') continue;
    const want = recordNo(type, v).toLowerCase();
    const rec = S.records.find((r) => r.type === type && bare(r.number) === want);
    out.push({ col, type, value: v, rec });
  }
  if (props.area_no != null && props.area_no !== '') {
    const want = bare(props.area_no);
    const ctx = S.records.filter((r) => r.type === 'context' && bare(r.area) === want);
    if (ctx.length) out.push({ col: 'area_no', type: 'context', value: props.area_no, list: ctx });
  }
  return out;
}

/** Shapes that are (or carry the number of) a record */
function shapesForRecord(r) {
  const col = OWN_COLUMN[r.type] || (r.type === 'feature' ? 'feature_no' : null);
  if (!col) return [];
  const want = bare(r.number);
  const hits = [];
  for (const [name, feats] of Object.entries(S.layers)) {
    feats.forEach((f, i) => {
      if (f.props?.[col] != null && f.props[col] !== '' && recordNo(r.type, f.props[col]).toLowerCase() === want) hits.push({ name, i, f });
    });
  }
  return hits;
}

/** Other records that refer to this one (finds and samples from a context, contexts in a trench…) */
function relatedTo(r) {
  const n = bare(r.number);
  const out = [];
  for (const o of S.records) {
    if (o.id === r.id || !TYPES[o.type]) continue;
    const fields = TYPES[o.type].fields.filter((f) => (f.type === 'ref' && f.refType === r.type) || f.key === r.type || (r.type === 'context' && f.key === 'contexts'));
    for (const f of fields) {
      const v = o[f.key];
      if (isEmpty(v)) continue;
      const parts = f.key === 'contexts' ? String(v).split(/[,;\s]+/) : [v];
      if (parts.some((p) => bare(p) === n)) { out.push({ rec: o, via: f.label }); break; }
    }
  }
  return out;
}

const refRecord = (type, v) => S.records.find((r) => r.type === type && bare(r.number) === bare(v));

// ---------- the side panel ----------
const panel = () => $('panel');
function setHash(kind, id) {
  const h = new URLSearchParams({ p: S.project.id, ...(kind ? { [kind]: id } : {}) });
  history.replaceState(null, '', `#${h}`);
}
function fromHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('p') && h.get('p') !== S.project?.id && S.projects.some((p) => p.id === h.get('p'))) { openProject(h.get('p')); return; }
  if (h.get('r') && S.byId.has(h.get('r'))) openRecord(h.get('r'), false);
}

function showSummary() {
  S.open = null;
  setHash();
  const p = S.project;
  const counts = new Map();
  let latest = '';
  for (const r of S.records) {
    counts.set(r.type, (counts.get(r.type) || 0) + 1);
    if (String(r.updated || '') > latest) latest = String(r.updated);
  }
  const trenches = S.records.filter((r) => r.type === 'trench');
  const yes = trenches.filter((t) => t.archaeologyPresent === 'Yes').length;
  const back = trenches.filter((t) => t.backfilled === 'Yes').length;
  panel().innerHTML = `
    <div class="sheet">
      <p class="kicker">${esc(p.projectType || 'Project')}</p>
      <h2>${esc(p.name || p.siteCode)}</h2>
      <dl class="facts">
        ${p.siteCode ? `<dt>Site code</dt><dd>${esc(p.siteCode)}</dd>` : ''}
        ${p.client ? `<dt>Client</dt><dd>${esc(p.client)}</dd>` : ''}
        ${latest ? `<dt>Last updated</dt><dd>${esc(whenText(latest))}</dd>` : ''}
      </dl>
      ${trenches.length ? `<h3>Progress</h3><p>${trenches.length} trench${trenches.length === 1 ? '' : 'es'} recorded: archaeology in ${yes}, ${back} backfilled.</p>` : ''}
      <h3>Records</h3>
      ${counts.size ? `<ul class="counts">${[...counts].filter(([t]) => TYPES[t]).sort((a, b) => b[1] - a[1]).map(([t, n]) => `
        <li><button class="link" data-reg="${esc(t)}">${esc(TYPES[t].plural)}</button><span>${n}</span></li>`).join('')}</ul>` : '<p class="muted">Nothing recorded yet.</p>'}
      <p class="muted small">${S.client
        ? 'This is a read-only view of the project. Click a shape on the map, or open Records, to see the details.'
        : 'Click a shape on the map, or open Records, to read a record in full. Team members can edit records here; the phones pick up changes at their next sync.'}</p>
    </div>`;
  panel().querySelectorAll('[data-reg]').forEach((b) => (b.onclick = () => { showTab('records'); $('reg').value = b.dataset.reg; drawRegister(); }));
}

// A field's value, for reading
function display(f, v, r) {
  if (isEmpty(v)) return '';
  switch (f.type) {
    case 'date': return esc(niceDate(v));
    case 'checkbox': return 'Yes';
    case 'textarea': return String(v).split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
    case 'tags': return (Array.isArray(v) ? v : String(v).split(/;\s*/)).map((t) => `<span class="tag">${esc(t)}</span>`).join(' ');
    case 'gps': {
      const e = Number(v.easting), n = Number(v.northing);
      if (!Number.isFinite(e)) return '';
      return `${esc(v.gridRef || toGridRef(e, n))}${v.accuracy != null ? ` <span class="muted">± ${Math.round(v.accuracy)} m</span>` : ''}`;
    }
    case 'ref': {
      const o = refRecord(f.refType, v);
      return o ? `<button class="link" data-open="${esc(o.id)}">${esc(recName(f.refType, o))}</button>` : esc(v);
    }
    case 'sketch': return v?.s?.length ? '<span class="muted">Sketch drawn on the phone</span>' : '';
    case 'track': {
      const segs = v?.segs || [];
      let m = 0, pts = 0;
      for (const s of segs) { pts += s.length; for (let i = 1; i < s.length; i++) m += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]); }
      return pts ? `${m >= 1000 ? (m / 1000).toFixed(2) + ' km' : Math.round(m) + ' m'} walked` : '';
    }
    case 'staff': return `<table class="mini"><tr><th>Name</th><th>Role</th><th>In</th><th>Out</th></tr>${(v || []).filter((p) => p.name)
      .map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.role)}</td><td>${esc(p.in)}</td><td>${esc(p.out)}</td></tr>`).join('')}</table>`;
    default: break;
  }
  if (f.key === 'munsell' || f.key === 'munsell2') {
    const hex = munsellHex(v);
    return `${hex ? `<span class="chipc" style="background:${hex}"></span>` : ''}${esc(v)}`;
  }
  if (f.key === 'contexts' && r) {
    return String(v).split(/([,;\s]+)/).map((p) => {
      const o = /\d/.test(p) && refRecord('context', p);
      return o ? `<button class="link" data-open="${esc(o.id)}">${esc(p.trim())}</button>` : esc(p);
    }).join('');
  }
  if (Array.isArray(v)) return esc(v.join(', '));
  if (typeof v === 'object') return '';
  return esc(v);
}

function visibleFields(type, r) {
  return (TYPES[type]?.fields || []).filter((f) => !f.hidden && (!f.showIf || safeShow(f, r)));
}
const safeShow = (f, r) => { try { return f.showIf(r, S.project) !== false; } catch { return true; } };

function sheetHTML(r) {
  const def = TYPES[r.type];
  let sec = '';
  let rows = '';
  const parts = [];
  const flush = () => { if (rows) parts.push(`${sec ? `<h3>${esc(sec)}</h3>` : ''}<dl class="facts">${rows}</dl>`); rows = ''; };
  for (const f of visibleFields(r.type, r)) {
    if (f.section && f.section !== sec) { flush(); sec = f.section; }
    const v = display(f, r[f.key], r);
    if (!v) continue;
    rows += f.type === 'textarea' || f.wide ? `<dt class="wide">${esc(f.label)}</dt><dd class="wide">${v}</dd>` : `<dt>${esc(f.label)}</dt><dd>${v}</dd>`;
  }
  flush();
  if (r.type === 'context' && r.relationships?.length) {
    parts.push(`<h3>Relationships</h3><ul class="rels">${r.relationships.map((x) => {
      const o = refRecord('context', x.target);
      const who = o ? `<button class="link" data-open="${esc(o.id)}">${esc(x.target)}</button>` : esc(x.target);
      return `<li>${esc(RELATIONSHIPS[x.rel] || x.rel)} ${who}${x.certainty ? ` <span class="muted">(${esc(String(x.certainty).toLowerCase())})</span>` : ''}</li>`;
    }).join('')}</ul>`);
  }
  if (!parts.length) parts.push('<p class="muted">Nothing filled in yet.</p>');
  return parts.join('');
}

async function openRecord(id, zoom = true) {
  const r = S.byId.get(id);
  if (!r) return;
  S.open = { kind: 'record', id };
  setHash('r', id);
  const def = TYPES[r.type] || { label: r.type, fields: [] };
  const shapes = shapesForRecord(r);
  const related = relatedTo(r);
  const pics = S.client ? [] : S.files.filter((f) => f.record_id === r.id && /^image\//.test(f.mime || 'image/'));
  const log = !S.client && Array.isArray(r.changeLog) ? [...r.changeLog].reverse() : [];
  const hist = !S.client && Array.isArray(r.interpretationHistory) ? r.interpretationHistory : [];
  const editable = canEdit() && def.fields?.length && r.type !== 'walk' && (r.type !== 'staff' || isSupervisor());
  const summary = (() => { try { return def.summary?.(r) || ''; } catch { return ''; } })();
  panel().innerHTML = `
    <div class="sheet">
      <div class="sheet-top">
        <button class="link" id="back">← Project summary</button>
        <span class="spacer"></span>
        ${shapes.length || posOf(r) ? '<button class="btn" id="zoom">Show on map</button>' : ''}
        ${editable ? '<button class="btn primary" id="edit">Edit</button>' : ''}
      </div>
      <p class="kicker">${esc(def.label)}</p>
      <h2>${esc(recName(r.type, r))}</h2>
      ${summary ? `<p class="summary">${esc(summary)}</p>` : ''}
      ${sheetHTML(r)}
      ${pics.length ? `<h3>Photos and drawings</h3><div class="pics" id="pics">${pics.map((f) => `<a class="pic" data-path="${esc(f.path)}" target="_blank" rel="noopener"><span>${esc(f.name || 'picture')}</span></a>`).join('')}</div>` : ''}
      ${shapes.length ? `<h3>On the site plan</h3><ul class="links">${shapes.map((s) => `<li><button class="link" data-shape="${esc(s.name)}:${s.i}">${esc(layerTitle(s.name))}${featureLabel(s.name, s.f.props) ? ` · ${esc(featureLabel(s.name, s.f.props))}` : ''}</button></li>`).join('')}</ul>` : ''}
      ${related.length ? `<h3>Linked records</h3><ul class="links">${related.slice(0, 200).map(({ rec, via }) => `<li><button class="link" data-open="${esc(rec.id)}">${esc(recName(rec.type, rec))}</button> <span class="muted">${esc(TYPES[rec.type].label.toLowerCase())}, ${esc(via.toLowerCase())}</span></li>`).join('')}</ul>` : ''}
      ${hist.length ? `<h3>Earlier interpretations</h3><ul class="log">${hist.map((h) => `<li>${esc(h.interpretation || '')}${h.confidence ? ` <span class="muted">(${esc(h.confidence)})</span>` : ''} <span class="muted">${esc([h.by, h.at && whenText(h.at)].filter(Boolean).join(', '))}</span></li>`).join('')}</ul>` : ''}
      ${log.length ? `<details class="history"><summary>Change history (${log.length})</summary><ul class="log">${log.slice(0, 50).map((e) => `
        <li><strong>${esc(whenText(e.at))}</strong> ${esc(e.by || '')}${e.created ? ' · created' : ''}
          ${(e.changes || []).length ? `<ul>${e.changes.map(([k, a, b]) => `<li>${esc(labelOf(r.type, k))}: ${a ? `<del>${esc(a)}</del> → ` : ''}<ins>${esc(b || '(cleared)')}</ins></li>`).join('')}</ul>` : ''}</li>`).join('')}</ul></details>` : ''}
      ${!S.client ? `<p class="muted small">Last saved ${esc(whenText(r.updated))}${r.updatedBy ? ` by ${esc(r.updatedBy)}` : ''}.</p>` : ''}
    </div>`;
  wirePanel();
  $('back').onclick = showSummary;
  if ($('zoom')) $('zoom').onclick = () => zoomToRecord(r, shapes);
  if ($('edit')) $('edit').onclick = () => editRecord(r);
  if (pics.length) loadPics(pics);
  if (zoom) zoomToRecord(r, shapes, true);
}

function zoomToRecord(r, shapes, quiet = false) {
  const geoms = shapes.map((s) => s.f.geom);
  const pos = posOf(r);
  if (pos && Number.isFinite(Number(pos.easting))) geoms.push({ type: 'Point', coordinates: [Number(pos.easting), Number(pos.northing)] });
  if (r.type === 'walk' && r.track?.segs) for (const s of r.track.segs) if (s.length > 1) geoms.push({ type: 'LineString', coordinates: s.map((p) => [p[0], p[1]]) });
  if (geoms.length) highlightGeom(geoms);
  else if (!quiet) toast('This record has no position on the map.');
}

function wirePanel() {
  panel().querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openRecord(b.dataset.open)));
  panel().querySelectorAll('[data-shape]').forEach((b) => (b.onclick = () => { const [n, i] = b.dataset.shape.split(':'); openShape(n, Number(i)); }));
}

async function loadPics(pics) {
  const { data } = await S.sb.storage.from(BUCKET).createSignedUrls(pics.map((f) => f.path), 3600);
  if (!data) return;
  for (const { path, signedUrl } of data) {
    const a = panel().querySelector(`.pic[data-path="${CSS.escape(path)}"]`);
    if (!a || !signedUrl) continue;
    a.href = signedUrl;
    a.innerHTML = `<img src="${esc(signedUrl)}" alt="${esc(a.textContent)}" loading="lazy">`;
  }
}

// ---------- a site plan shape ----------
const NOT_SHOWN = new Set(['fid', 'id', 'geom', 'site_code']);
function openShape(name, i) {
  const f = S.layers[name]?.[i];
  if (!f) return;
  S.open = { kind: 'shape', name, i };
  setHash();
  const form = S.forms[name];
  const alias = (c) => form?.columns?.find((x) => x.name === c)?.alias || c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
  const optLabel = (c, v) => form?.columns?.find((x) => x.name === c)?.options?.find((o) => o.value === String(v))?.label || v;
  const props = f.props || {};
  const label = featureLabel(name, props);
  const links = recordsForShape(props);
  const rows = Object.entries(props).filter(([k, v]) => !NOT_SHOWN.has(k) && v !== '' && v != null && !(S.client && ['edited_by', 'edited_at'].includes(k)))
    .map(([k, v]) => `<dt>${esc(alias(k))}</dt><dd>${esc(/_at$/.test(k) ? whenText(v) : optLabel(k, v))}</dd>`).join('');
  const editable = canEdit() && form?.columns?.some((c) => c.edit);
  panel().innerHTML = `
    <div class="sheet">
      <div class="sheet-top">
        <button class="link" id="back">← Project summary</button><span class="spacer"></span>
        <button class="btn" id="zoom">Show on map</button>
        ${editable ? '<button class="btn primary" id="edit">Edit details</button>' : ''}
      </div>
      <p class="kicker">${esc(layerTitle(name))}</p>
      <h2>${esc(label || layerTitle(name))}</h2>
      ${measureText(f.geom)}
      ${links.length ? `<h3>Records</h3><ul class="links">${links.map((l) => l.list
        ? `<li>Contexts in area ${esc(l.value)}: ${l.list.map((c) => `<button class="link" data-open="${esc(c.id)}">${esc(recName('context', c))}</button>`).join(', ')}</li>`
        : `<li>${l.rec ? `<button class="link" data-open="${esc(l.rec.id)}">${esc(recName(l.type, l.rec))}</button> <span class="muted">${esc(TYPES[l.type].label.toLowerCase())}${(() => { try { const s = TYPES[l.type].summary?.(l.rec); return s ? ': ' + esc(s) : ''; } catch { return ''; } })()}</span>`
          : `${esc(TYPES[l.type]?.label || l.type)} ${esc(l.value)} <span class="muted">(not recorded in the app yet)</span>`}</li>`).join('')}</ul>` : ''}
      <h3>Details</h3>
      ${rows ? `<dl class="facts">${rows}</dl>` : '<p class="muted">No details filled in.</p>'}
    </div>`;
  wirePanel();
  $('back').onclick = showSummary;
  $('zoom').onclick = () => highlightGeom([f.geom]);
  if ($('edit')) $('edit').onclick = () => editShape(name, i);
  highlightGeom([f.geom]);
}

function measureText(geom) {
  if (!geom) return '';
  const ring = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); };
  const len = (l) => l.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0);
  let area = 0, length = 0;
  if (geom.type === 'Polygon') area = ring(geom.coordinates[0]) - geom.coordinates.slice(1).reduce((s, h) => s + ring(h), 0);
  if (geom.type === 'MultiPolygon') area = geom.coordinates.reduce((s, p) => s + ring(p[0]) - p.slice(1).reduce((t, h) => t + ring(h), 0), 0);
  if (geom.type === 'LineString') length = len(geom.coordinates);
  if (geom.type === 'MultiLineString') length = geom.coordinates.reduce((s, l) => s + len(l), 0);
  if (geom.type === 'Point') {
    const [e, n] = geom.coordinates;
    return `<p class="summary">${esc(toGridRef(e, n))} <span class="muted">(E ${e.toFixed(2)}, N ${n.toFixed(2)}${geom.coordinates[2] != null ? `, ${geom.coordinates[2].toFixed(2)} m OD` : ''})</span></p>`;
  }
  if (area) return `<p class="summary">${area >= 10000 ? (area / 10000).toFixed(2) + ' ha' : area.toFixed(1) + ' m²'}</p>`;
  if (length) return `<p class="summary">${length.toFixed(1)} m long</p>`;
  return '';
}

// ---------- editing a record (team) ----------
function inputFor(f, v) {
  const id = `f-${f.key}`;
  const common = `id="${id}" name="${esc(f.key)}"`;
  const list = f.list && VOCAB[f.list] ? ` list="dl-${esc(f.list)}"` : '';
  switch (f.type) {
    case 'textarea': return `<textarea ${common} rows="${f.rows || 4}">${esc(v ?? '')}</textarea>`;
    case 'number': return `<input ${common} type="number" step="any" value="${esc(v ?? '')}">`;
    case 'date': return `<input ${common} type="date" value="${esc(v ?? '')}">`;
    case 'time': return `<input ${common} type="time" value="${esc(v ?? '')}">`;
    case 'checkbox': return `<input ${common} type="checkbox" ${v ? 'checked' : ''}>`;
    case 'select': {
      const groups = Array.isArray(f.options?.[0]) ? f.options : [[null, f.options || []]];
      const all = groups.flatMap(([, o]) => o);
      const extra = v && !all.includes(v) ? `<option selected>${esc(v)}</option>` : '';
      return `<select ${common}><option value=""></option>${extra}${groups.map(([h, opts]) => {
        const o = opts.map((x) => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('');
        return h ? `<optgroup label="${esc(h)}">${o}</optgroup>` : o;
      }).join('')}</select>`;
    }
    case 'tags': {
      const have = new Set(Array.isArray(v) ? v : String(v ?? '').split(/;\s*/).filter(Boolean));
      // keep values that aren't in today's list (older lists, imports)
      const opts = [...(f.options || []), ...[...have].filter((x) => !(f.options || []).includes(x))];
      return `<div class="tagpick" ${common}>${opts.map((o) => `<label><input type="checkbox" value="${esc(o)}" ${have.has(o) ? 'checked' : ''}> ${esc(o)}</label>`).join('')}</div>`;
    }
    case 'ref': {
      const opts = S.records.filter((r) => r.type === f.refType).sort((a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true }));
      return `<input ${common} value="${esc(v ?? '')}" list="dl-ref-${esc(f.refType)}">
        <datalist id="dl-ref-${esc(f.refType)}">${opts.map((r) => `<option value="${esc(r.number)}">${esc(recName(f.refType, r))}</option>`).join('')}</datalist>`;
    }
    default: return `<input ${common} value="${esc(v ?? '')}"${list}>`;
  }
}
const READ_ONLY = new Set(['gps', 'sketch', 'staff', 'track']);

function editRecord(r) {
  const def = TYPES[r.type];
  const draft = { ...r };
  const lists = [...new Set(def.fields.filter((f) => f.list && VOCAB[f.list]).map((f) => f.list))];
  const render = () => {
    let sec = '';
    const html = def.fields.filter((f) => !f.hidden).map((f) => {
      const shown = !f.showIf || safeShow(f, draft);
      const head = f.section && f.section !== sec ? ((sec = f.section), `<h3 class="wide">${esc(sec)}</h3>`) : '';
      const ro = READ_ONLY.has(f.type);
      return `${head}<div class="field${f.wide || f.type === 'textarea' || f.type === 'tags' ? ' wide' : ''}" data-key="${esc(f.key)}" ${shown ? '' : 'hidden'}>
        <label for="f-${esc(f.key)}">${esc(f.label)}${f.required ? ' *' : ''}</label>
        ${ro ? `<div class="ro">${display(f, draft[f.key], draft) || '<span class="muted">—</span>'} <span class="muted small">(change this on the phone)</span></div>` : inputFor(f, draft[f.key])}
        ${f.hint && !ro ? `<small>${esc(f.hint)}</small>` : ''}</div>`;
    }).join('');
    panel().innerHTML = `
      <form class="sheet edit" id="edit-form" novalidate>
        <div class="sheet-top">
          <button type="button" class="link" id="cancel">← Cancel</button><span class="spacer"></span>
          <button class="btn primary">Save</button>
        </div>
        <p class="kicker">Editing · ${esc(def.label)}</p>
        <h2>${esc(recName(r.type, r))}</h2>
        <p class="muted small">The number can only be changed on the phone, where the app also renumbers everything linked to it.${r.type === 'context' ? ' Relationships too.' : ''}</p>
        <div class="grid">${html}</div>
        ${lists.map((l) => `<datalist id="dl-${esc(l)}">${VOCAB[l].map(([t]) => `<option value="${esc(t)}">`).join('')}</datalist>`).join('')}
        <div class="actions"><button class="btn primary">Save</button> <button type="button" class="btn" id="cancel2">Cancel</button></div>
      </form>`;
    const form = $('edit-form');
    form.oninput = form.onchange = () => {
      readInto(form, def, draft);
      for (const el of form.querySelectorAll('.field[data-key]')) {
        const f = def.fields.find((x) => x.key === el.dataset.key);
        if (f?.showIf) el.hidden = !safeShow(f, draft);
      }
    };
    $('cancel').onclick = $('cancel2').onclick = () => openRecord(r.id, false);
    form.onsubmit = (e) => { e.preventDefault(); readInto(form, def, draft); saveRecord(r, draft, form); };
  };
  render();
}

function readInto(form, def, rec) {
  for (const f of def.fields) {
    if (f.hidden || READ_ONLY.has(f.type)) continue;
    const box = form.querySelector(`.field[data-key="${CSS.escape(f.key)}"]`);
    if (!box || box.hidden) continue;
    if (f.type === 'tags') { rec[f.key] = [...box.querySelectorAll('input:checked')].map((x) => x.value); continue; }
    const el = box.querySelector(`[name="${CSS.escape(f.key)}"]`);
    if (!el) continue;
    if (f.type === 'checkbox') rec[f.key] = el.checked;
    else if (f.type === 'number') rec[f.key] = el.value === '' ? '' : Number(el.value);
    else rec[f.key] = el.value.trim();
  }
}

async function saveRecord(original, draft, form) {
  const def = TYPES[original.type];
  const missing = def.fields.filter((f) => f.required && !f.hidden && !READ_ONLY.has(f.type) && (!f.showIf || safeShow(f, draft)) && isEmpty(draft[f.key]));
  if (missing.length) { toast(`Fill in: ${missing.map((f) => f.label).join(', ')}`, 'err'); return; }
  const before = { ...original };
  const rec = { ...draft };
  delete rec._rowUpdated;
  delete rec._pos;
  // Same bookkeeping as the app's own save (js/app.js)
  if (def.history && def.history.some((k) => original[k]) && def.history.some((k) => String(original[k] ?? '') !== String(rec[k] ?? ''))) {
    rec.interpretationHistory = [...(original.interpretationHistory || []), {
      ...Object.fromEntries(def.history.map((k) => [k, original[k] ?? ''])),
      by: original.recorder || original.updatedBy || '', at: original.updated || original.date || '',
    }];
  }
  const by = `${S.me.name} (web map)`;
  if (!logChanges(original.type, original, rec, by)) { toast('Nothing has changed.'); openRecord(original.id, false); return; }
  try { def.derive?.(rec); } catch { /* keep going */ }
  const now = new Date().toISOString();
  rec.updated = now;
  rec.updatedBy = S.me.email;
  const { id, type, number, ...rest } = rec;
  const data = { ...rest, id, type, number, projectId: S.project.id };
  for (const b of form.querySelectorAll('button')) b.disabled = true;
  const { data: saved, error } = await S.sb.from('fw_records')
    .update({ data, updated_at: now, updated_by: S.me.email })
    .eq('id', original.id).eq('updated_at', original._rowUpdated)
    .select('id,type,number,data,updated_at,easting,northing');
  for (const b of form.querySelectorAll('button')) b.disabled = false;
  if (error) { toast(`Not saved: ${error.message}`, 'err'); return; }
  if (!saved?.length) {
    toast('Not saved: someone changed this record since you opened it. Reload the page to see their version, then make your change again.', 'err');
    return;
  }
  const fresh = fromRow(saved[0]);
  Object.keys(original).forEach((k) => delete original[k]);
  Object.assign(original, fresh);
  toast('Saved. The phones get it at their next sync.');
  // Shapes on the site plan that are this record follow the edit, as on the phone
  try {
    const edits = recordToShapes(original.type, before, fresh, { layers: S.layers, forms: S.forms });
    for (const e of edits) await S.sb.rpc('fw_update_gis_feature', { p_site_code: S.project.siteCode, p_layer: e.layer, p_key: String(e.key), p_changes: e.changes });
    if (edits.length) await reloadLayers();
  } catch (err) { console.warn('Shape update skipped:', err); }
  openRecord(original.id, false);
  drawRegister();
}

async function reloadLayers() {
  const { data } = await S.sb.rpc('fw_site_layers', { p_site_code: S.project.siteCode });
  if (data) { S.layers = data; drawMap(false); drawLayerList(); }
}

// ---------- editing a shape's details (team) ----------
function editShape(name, i) {
  const f = S.layers[name][i];
  const form = S.forms[name];
  const cols = form.columns.filter((c) => c.edit);
  const val = (c) => f.props?.[c.name] ?? '';
  panel().innerHTML = `
    <form class="sheet edit" id="shape-form">
      <div class="sheet-top"><button type="button" class="link" id="cancel">← Cancel</button><span class="spacer"></span><button class="btn primary">Save</button></div>
      <p class="kicker">Editing · ${esc(layerTitle(name))}</p>
      <h2>${esc(featureLabel(name, f.props) || layerTitle(name))}</h2>
      <p class="muted small">Change the shape itself in QGIS or QField.</p>
      <div class="grid">${cols.map((c) => `<div class="field${c.type === 'text' && !c.options ? ' wide' : ''}">
        <label for="g-${esc(c.name)}">${esc(c.alias || c.name.replace(/_/g, ' '))}</label>
        ${c.options?.length
          ? `<select id="g-${esc(c.name)}" name="${esc(c.name)}"><option value=""></option>${c.options.map((o) => `<option value="${esc(o.value)}" ${String(val(c)) === o.value ? 'selected' : ''}>${esc(o.label || o.value)}</option>`).join('')}</select>`
          : c.type === 'boolean' ? `<select id="g-${esc(c.name)}" name="${esc(c.name)}"><option value=""></option><option value="true" ${val(c) === true ? 'selected' : ''}>Yes</option><option value="false" ${val(c) === false ? 'selected' : ''}>No</option></select>`
          : `<input id="g-${esc(c.name)}" name="${esc(c.name)}" type="${c.type === 'number' ? 'number' : c.type === 'date' ? 'date' : 'text'}" step="any" value="${esc(c.type === 'date' ? String(val(c)).slice(0, 10) : val(c))}">`}
      </div>`).join('')}</div>
      <div class="actions"><button class="btn primary">Save</button> <button type="button" class="btn" id="cancel2">Cancel</button></div>
    </form>`;
  $('cancel').onclick = $('cancel2').onclick = () => openShape(name, i);
  $('shape-form').onsubmit = async (e) => {
    e.preventDefault();
    const changes = {};
    for (const c of cols) {
      const el = e.target.elements[c.name];
      let v = el.value.trim();
      v = v === '' ? null : c.type === 'number' ? Number(v) : c.type === 'boolean' ? v === 'true' : v;
      const old = f.props?.[c.name] ?? null;
      if (String(old ?? '') !== String(v ?? '')) changes[c.name] = v;
    }
    if (!Object.keys(changes).length) { toast('Nothing has changed.'); openShape(name, i); return; }
    const key = f.props?.[form.key || 'fid'];
    const { data, error } = await S.sb.rpc('fw_update_gis_feature', { p_site_code: S.project.siteCode, p_layer: name, p_key: String(key), p_changes: changes });
    if (error) { toast(`Not saved: ${error.message}`, 'err'); return; }
    f.props = data;
    toast('Saved');
    drawMap(false);
    drawLayerList();
    openShape(name, i);
  };
}

// ---------- the records list ----------
function fillRegisterSelect() {
  const present = new Set(S.records.map((r) => r.type));
  const types = Object.keys(TYPES).filter((t) => present.has(t));
  const cur = $('reg').value;
  $('reg').innerHTML = types.map((t) => `<option value="${esc(t)}">${esc(TYPES[t].plural)} (${S.records.filter((r) => r.type === t).length})</option>`).join('')
    || '<option value="">No records yet</option>';
  if (types.includes(cur)) $('reg').value = cur;
  drawRegister();
}

function drawRegister() {
  const type = $('reg').value;
  const def = TYPES[type];
  const q = $('reg-filter').value.trim().toLowerCase();
  if (!def) { $('reg-list').innerHTML = ''; return; }
  const sum = (r) => { try { return def.summary?.(r) || ''; } catch { return ''; } };
  let list = S.records.filter((r) => r.type === type);
  list = def.sort ? list.sort(def.sort) : list.sort((a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true }));
  if (q) list = list.filter((r) => `${recName(type, r)} ${sum(r)} ${r.description || ''} ${r.interpretation || ''}`.toLowerCase().includes(q));
  $('reg-list').innerHTML = list.slice(0, 1000).map((r) => `<li><button data-open="${esc(r.id)}" class="${S.open?.id === r.id ? 'on' : ''}">
      <strong>${esc(recName(type, r))}</strong><span>${esc(sum(r))}</span></button></li>`).join('') || '<li class="muted pad">None match.</li>';
  $('reg-list').querySelectorAll('[data-open]').forEach((b) => (b.onclick = () => openRecord(b.dataset.open)));
}

// ---------- search ----------
function setupSearch() {
  const hits = $('hits');
  const find = (q) => {
    q = q.trim().toLowerCase();
    if (!q) return [];
    const n = bare(q);
    const scored = [];
    for (const r of S.records) {
      if (!TYPES[r.type]) continue;
      const name = recName(r.type, r).toLowerCase();
      let s = 0;
      if (name === q || bare(r.number) === n) s = 3;
      else if (name.startsWith(q)) s = 2;
      else if (`${name} ${r.description || ''} ${r.interpretation || ''} ${r.subject || ''} ${r.findType || ''} ${r.objectType || ''}`.toLowerCase().includes(q)) s = 1;
      if (s) scored.push([s, r]);
    }
    return scored.sort((a, b) => b[0] - a[0]).slice(0, 12).map(([, r]) => r);
  };
  const show = () => {
    const list = find($('q').value);
    hits.hidden = !list.length;
    hits.innerHTML = list.map((r) => `<button type="button" data-open="${esc(r.id)}"><strong>${esc(recName(r.type, r))}</strong> <span>${esc(TYPES[r.type].label)}</span></button>`).join('');
    hits.querySelectorAll('[data-open]').forEach((b) => (b.onmousedown = (e) => { e.preventDefault(); hits.hidden = true; openRecord(b.dataset.open); }));
  };
  $('q').oninput = show;
  $('q').onfocus = show;
  $('q').onblur = () => setTimeout(() => (hits.hidden = true), 150);
  $('search').onsubmit = (e) => { e.preventDefault(); const r = find($('q').value)[0]; hits.hidden = true; if (r) openRecord(r.id); else toast('No record matches that.'); };
}

// ---------- archive download (team) ----------
// The phone app's archive deposit pack (js/archive.js), made from the web map's copy of the
// project, plus printable sheets: context sheets in the paper layout with their Harris matrix
// (drawn by the database: supabase/archive-sheets.sql), a sheet for every other record, and
// the matrices. Same records left out as on the phone: staff timesheets, site diary, notebook.

const ARCHIVE_SKIP_SHEETS = new Set(['context', 'walk']);
const safeName = (s) => String(s || 'SITE').replace(/[^A-Za-z0-9_-]+/g, '_');
const enc = new TextEncoder();

const webSource = () => ({
  records: async (_pid, type) => S.records.filter((r) => r.type === type).sort((a, b) => numericSort(a.number, b.number)),
  filesFor: async (recordId) => S.files.filter((f) => f.record_id === recordId)
    .map((f) => ({ id: f.id, recordId: f.record_id, name: f.name, mime: f.mime, path: f.path })),
  layers: async () => S.layers || {},
  blob: async (f) => {
    const { data, error } = await S.sb.storage.from(BUCKET).download(f.path);
    if (error) throw error;
    return data;
  },
});

const PRINT_CSS = `@page { size: A4; margin: 12mm; }
body { font: 10pt Arial, Helvetica, sans-serif; color: #111; margin: 0 auto; max-width: 186mm; }
h1 { font-size: 16pt; margin: 0 0 4px; } h2 { font-size: 13pt; margin: 0 0 2px; } h3 { font-size: 10.5pt; margin: 10px 0 4px; }
.how { background: #fff4dc; border: 1px solid #d9a400; padding: 8px 10px; margin: 0 0 14px; }
.page { break-after: page; page-break-after: always; padding-bottom: 8px; }
.page:last-child { break-after: auto; page-break-after: auto; }
.rec { break-inside: avoid; page-break-inside: avoid; border-top: 2px solid #111; padding: 8px 0 12px; }
.kicker { text-transform: uppercase; font-size: 8pt; letter-spacing: .05em; color: #555; margin: 0; }
.summary { margin: 2px 0 6px; color: #333; }
dl.facts { display: grid; grid-template-columns: 42mm 1fr; gap: 3px 10px; margin: 0; }
dt { font-weight: bold; } dd { margin: 0; } dt.wide, dd.wide { grid-column: 1 / -1; } dd.wide { margin-bottom: 4px; } dd p { margin: 0 0 4px; }
.tag { border: 1px solid #999; border-radius: 3px; padding: 0 3px; }
.chipc { display: inline-block; width: 10px; height: 10px; border: 1px solid #333; margin-right: 4px; vertical-align: middle; }
table.mini { border-collapse: collapse; } table.mini td, table.mini th { border: 1px solid #999; padding: 1px 4px; }
ul.rels { margin: 0; padding-left: 18px; } .muted { color: #555; }
.mx { margin-top: 10px; break-inside: avoid; page-break-inside: avoid; }
.mx svg { max-width: 100%; height: auto; max-height: 110mm; }
@media print { .how { display: none; } }`;

function printDoc(title, body, pages = 'Each sheet starts on a new page.') {
  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}</style></head>
<body><p class="how">To print or save as PDF: use your browser's Print (Ctrl+P, or ⌘P on a Mac) and choose A4. ${pages}</p>
${body}
</body></html>`;
}

// The readable sheet without the web map's links (plain text in a printed sheet)
const plainSheet = (r) => sheetHTML(r).replace(/<button class="link" data-open="[^"]*">([\s\S]*?)<\/button>/g, '$1');

function recordSheetsDoc(type, records) {
  const def = TYPES[type];
  const site = S.project.siteCode || '';
  const body = records.map((r) => {
    const summary = (() => { try { return def.summary?.(r) || ''; } catch { return ''; } })();
    return `<section class="rec"><p class="kicker">${esc(site)} · ${esc(def.label)}</p><h2>${esc(recName(type, r))}</h2>
      ${summary ? `<p class="summary">${esc(summary)}</p>` : ''}${plainSheet(r)}</section>`;
  }).join('\n');
  return printDoc(`${site} ${def.plural}`, `<h1>${esc(site)}: ${esc(def.plural)}</h1><p class="muted">${records.length} record${records.length === 1 ? '' : 's'} · printed from OpenTrowel ${esc(new Date().toLocaleDateString('en-GB'))}</p>\n${body}`, 'Records run on from one to the next, but none is split across two pages.');
}

// For an archive: no email addresses (keep the name part, as the change history does), and
// no "edit in the app" note, which is for the QGIS form
const archiveSafe = (html) => String(html || '')
  .replace(/([A-Za-z0-9._%+-]+)@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/g, '$1')
  .replace(/\s*Edit the record in the app, not here\./g, '');

function contextSheetsDoc(sheets) {
  const site = S.project.siteCode || '';
  const body = sheets.map((c) => `<section class="page">${archiveSafe(c.html)}
    ${c.matrix ? `<div class="mx"><h3>Harris matrix: intervention ${esc(c.intervention)} (context ${esc(c.number)} in black)</h3>${c.matrix}</div>` : ''}</section>`).join('\n');
  return printDoc(`${site} context sheets`, body);
}

function matricesDoc(matrices) {
  const site = S.project.siteCode || '';
  return printDoc(`${site} Harris matrices`, matrices.map((m) => `<section class="page"><h1>${esc(site)}: Harris matrix</h1>
    <h2>${m.intervention ? `Intervention ${esc(m.intervention)}` : 'Contexts not in an intervention'} <span class="muted">(${m.contexts} context${m.contexts === 1 ? '' : 's'})</span></h2>
    <div class="mx">${m.svg}</div></section>`).join('\n'));
}

async function fetchSheets() {
  const { data, error } = await S.sb.rpc('fw_archive_sheets', { p_project: S.project.id });
  if (error) throw new Error(/fw_archive_sheets/.test(error.message) ? 'The database needs updating: run supabase/archive-sheets.sql' : error.message);
  return data || { sheets: [], matrices: [] };
}

/** The printable sheets as files for the ZIP: [{ name, data, mime, description }] */
async function sheetFiles(types, withContexts, withOthers) {
  const out = [];
  const add = (name, text, mime, description) => out.push({ name: `sheets/${name}`, data: enc.encode(text), mime, description });
  if (withContexts && types.includes('context')) {
    const { sheets, matrices } = await fetchSheets();
    if (sheets.length) add('context_sheets.html', contextSheetsDoc(sheets), 'text/html', 'Context sheets in the paper layout, one per page, with the Harris matrix (print from a browser)');
    if (matrices.length) add('harris_matrices.html', matricesDoc(matrices), 'text/html', 'Harris matrices, one per intervention (print from a browser)');
    for (const m of matrices) {
      add(`harris_matrix_${m.intervention ? `intervention_${safeName(m.intervention)}` : 'no_intervention'}.svg`,
        `<?xml version="1.0" encoding="UTF-8"?>\n${m.svg}`, 'image/svg+xml', `Harris matrix: ${m.intervention ? `intervention ${m.intervention}` : 'contexts not in an intervention'}`);
    }
  }
  if (withOthers) {
    for (const t of types) {
      if (ARCHIVE_SKIP_SHEETS.has(t)) continue;
      const recs = await webSource().records(null, t);
      if (recs.length) add(`${safeName(TYPES[t].plural.toLowerCase())}_sheets.html`, recordSheetsDoc(t, recs), 'text/html', `${TYPES[t].plural}: one sheet per record (print from a browser)`);
    }
  }
  return out;
}

async function fullProject() {
  const { data } = await S.sb.from('fw_projects').select('id,name,site_code,data').eq('id', S.project.id).maybeSingle();
  return data ? { ...data.data, id: data.id, name: data.name || data.data?.name, siteCode: data.site_code || data.data?.siteCode } : S.project;
}

async function archiveDialog() {
  const dlg = $('dlg');
  const canSee = (t) => t !== 'staff' || isSupervisor();
  const types = archiveTypes(S.project, canSee).filter((t) => S.records.some((r) => r.type === t));
  const nPics = S.files.filter((f) => S.byId.has(f.record_id) && types.includes(S.byId.get(f.record_id).type)).length;
  const nCtx = S.records.filter((r) => r.type === 'context').length;
  const site = safeName(S.project.siteCode);
  dlg.innerHTML = `
    <form method="dialog" class="dlg-body" id="ar-form">
      <h2>Download the archive: ${esc(S.project.name || S.project.siteCode)}</h2>
      <p class="muted">One ZIP file, laid out for the Archaeology Data Service (ADS) deposit, made from what is in the database now.</p>
      <ul class="ar-list">
        <li><label><input type="checkbox" checked disabled> <span><strong>Registers</strong>: one spreadsheet (CSV) per register, with relationships, inclusions and the change history</span></label></li>
        <li><label><input type="checkbox" name="ctx" ${nCtx ? 'checked' : 'disabled'}> <span><strong>Context sheets</strong> in the paper layout (${nCtx}), one per page, each with its <strong>Harris matrix</strong>, ready to print or save as PDF</span></label></li>
        <li><label><input type="checkbox" name="others" checked> <span><strong>Record sheets</strong> for the other registers (finds, samples, drawings and so on), ready to print</span></label></li>
        <li><label><input type="checkbox" checked disabled> <span><strong>Map layers</strong> as GeoJSON (British National Grid)</span></label></li>
        <li><label><input type="checkbox" name="pics" ${nPics ? 'checked' : 'disabled'}> <span><strong>Photos, drawing scans and sketches</strong> (${nPics} file${nPics === 1 ? '' : 's'}${nPics > 40 ? ': this can take a few minutes' : ''})</span></label></li>
        <li><label><input type="checkbox" checked disabled> <span><strong>Metadata</strong>: data dictionary, Dublin Core, file list with checksums, licence and a README</span></label></li>
      </ul>
      <p class="muted small">Left out on purpose, as on the phone: staff timesheets, the site diary and the notebook.</p>
      <div class="actions">
        <button type="button" class="btn primary" id="ar-go">⬇ Download archive (ZIP)</button>
        ${nCtx ? '<button type="button" class="btn" id="ar-print">🖨 Open context sheets to print</button>' : ''}
        <button class="btn">Close</button>
      </div>
      <p class="msg" id="ar-msg" role="status"></p>
    </form>`;
  const f = $('ar-form').elements;
  const msg = (t) => ($('ar-msg').textContent = t);
  $('ar-go').onclick = async (e) => {
    const btn = e.target;
    btn.disabled = true;
    try {
      msg('Making the printable sheets…');
      const extras = await sheetFiles(types, f.ctx.checked, f.others.checked);
      const project = await fullProject();
      msg('Packing the registers and map layers…');
      const { blob, files, missing } = await depositPack(project, {
        types, src: webSource(), pictures: f.pics.checked, extras, appVersion: '(web map)',
        onProgress: (i, n) => msg(`Adding picture ${i} of ${n}…`),
      });
      download(`${site}_archive.zip`, blob);
      msg('');
      toast(missing ? `Archive saved (${files} files), but ${missing} picture${missing === 1 ? '' : 's'} couldn’t be downloaded` : `Archive saved: ${files} files`, missing ? 'err' : '');
      if (!missing) dlg.close();
    } catch (err) {
      msg(`Couldn’t make the archive: ${err.message || err}`);
    } finally {
      btn.disabled = false;
    }
  };
  if ($('ar-print')) $('ar-print').onclick = async (e) => {
    const win = window.open('', '_blank');
    e.target.disabled = true;
    msg('Drawing the context sheets…');
    try {
      const { sheets } = await fetchSheets();
      const url = URL.createObjectURL(new Blob([contextSheetsDoc(sheets)], { type: 'text/html' }));
      if (win) win.location = url; else window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      msg('Opened in a new tab: use Print there, or Save as PDF.');
    } catch (err) {
      win?.close();
      msg(`Couldn’t draw the sheets: ${err.message || err}`);
    } finally {
      e.target.disabled = false;
    }
  };
  dlg.showModal();
}

// ---------- clients (supervisors and admins) ----------
async function clientsDialog() {
  const dlg = $('dlg');
  const draw = async () => {
    const { data, error } = await S.sb.from('fw_clients').select('*').eq('project_id', S.project.id).order('email');
    dlg.innerHTML = `
      <form method="dialog" class="dlg-body" id="cl-form">
        <h2>Clients for ${esc(S.project.name || S.project.siteCode)}</h2>
        <p class="muted">Clients see this project on the web map, read only: the site plan and the main registers, without staff names, the site diary, notes, the staff log, photos or the change history.</p>
        ${error ? `<p class="msg">${esc(/fw_clients/.test(error.message) ? 'The database needs updating: run supabase/webgis.sql.' : error.message)}</p>` : ''}
        <ul class="cl-list">${(data || []).map((c) => `<li><span><strong>${esc(c.name || c.email)}</strong> ${esc(c.organisation)} <span class="muted">${esc(c.email)}</span></span>
          <button type="button" class="btn ghost" data-rm="${esc(c.email)}">Remove</button></li>`).join('') || '<li class="muted">No clients yet.</li>'}</ul>
        <h3>Add a client</h3>
        <div class="grid">
          <label>Email <input name="email" type="email"></label>
          <label>Name <input name="name"></label>
          <label class="wide">Organisation <input name="org"></label>
        </div>
        <p class="muted small"><strong>Then create their login:</strong> Supabase → Authentication → Users → Add user → Create new user, with the same email and a password, and tick <em>Auto confirm user</em>. Send them the link to this page and their password.</p>
        <div class="actions"><button type="button" class="btn primary" id="cl-add">Add</button> <button class="btn">Close</button></div>
      </form>`;
    dlg.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = async () => {
      if (!confirm(`Remove ${b.dataset.rm}? They’ll lose access to this project straight away.`)) return;
      const { error: e2 } = await S.sb.from('fw_clients').delete().eq('project_id', S.project.id).eq('email', b.dataset.rm);
      if (e2) toast(e2.message, 'err'); else draw();
    }));
    $('cl-add').onclick = async () => {
      const f = $('cl-form').elements;
      const email = f.email.value.trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) { toast('Enter their email address', 'err'); return; }
      const { error: e3 } = await S.sb.from('fw_clients').upsert({ email, project_id: S.project.id, name: f.name.value.trim(), organisation: f.org.value.trim(), added_by: S.me.email });
      if (e3) toast(e3.message, 'err'); else { toast('Added. Now create their login in Supabase.'); draw(); }
    };
  };
  await draw();
  dlg.showModal();
}

start();
