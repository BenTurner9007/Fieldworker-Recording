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
import { watchLock, sweepLocks, lockText, freeze } from './locks.js';
import { glide } from './comfort.js';
import { TYPES, RELATIONSHIPS, VOCAB, PROJECT_FIELDS, recName, checkList, niceDate, findGroup, hazardShape } from './schema.js';
import { logChanges, labelOf, whenText } from './history.js';
import { bngToWgs84, ATTRIBUTION, COPYRIGHT_URL } from './basemap.js';
import { toGridRef, wgs84ToBNG } from './osgb.js';
import { icon } from './icons.js';
import { symbolFor, colour, evalLabel, mainColour } from './qgis-style.js';
import { HACHURE_LAYER, SLOPE_LAYER, isHachures, hachureParts } from './hachures.js';
import { registerForms } from './custom-forms.js';
import { shapeNo, OWN_COLUMN, recordToShapes, bulkRecordKeys, bulkShapeKey, PLACED_BY_CONTEXT, surveyCheck, contextRefs, mapLayers, ivnFollowers } from './shape-fields.js';
import { munsellHex } from './munsell.js';
import { termsFieldHTML, termsOf } from './terms.js';
import { depositPack, archiveTypes } from './archive.js';
import { download, registerCSV, registerRows, staffRows } from './export.js';
import { makePDF } from './pdf.js';
import * as photogram from './photogrammetry.js';
import { modelPack } from './model-pack.js';
import { followContexts } from './helpers.js';
import { openKit, kitOut } from './kit-web.js';
import { numericSort } from './db.js';
import { openResearch } from './research-ui.js';
import { openColours } from './colours-ui.js';
import * as bh from './boreholes.js';
import * as tp from './testpits.js';
import { slotsOf, slots3d } from './slots3d.js';
import { safetySummaryHTML } from './safety.js';
import * as pg from './progress.js';
import { checkMatrix } from './matrix.js';
import { drawMatrix, laneOfContext, matrixFile, redepositedHTML } from './matrix-view.js';
import { spotDates } from './dating.js';
import { chronologyPanel } from './chronology-view.js';
import { buildTimeline, openTimeline } from './timeline.js';
import { setupEditing } from './webgis-edit.js';
import { readingDialog } from './webgis-reading.js';
import { buildReport, shrink } from './client-report.js';
import { buildStory, storyScript, storyEntries, orderEntries, photosAllowed } from './story.js';

const CFG = window.FIELDWORKER_CONFIG || {};
const BUCKET = 'fieldwork-photos';
const $ = (id) => document.getElementById(id);
const jsonOf = (el) => { try { return JSON.parse(el?.value || '[]'); } catch { return []; } };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// "Small find" → "small find", but acronyms stay as they are ("CAT", "PPE")
const lowerLabel = (s) => String(s || '').replace(/\b[A-Z][a-z]+\b/g, (w) => w.toLowerCase());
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
  dirty: false,        // an edit form has changes that aren't saved yet
  measuring: null,     // the measure tool, while it's on
  timeline: null,      // the timeline player (js/timeline.js), while it's open: { day, player }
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
// Measuring or drawing: clicks on the map are for the tool, not for opening shapes
const mapBusy = () => S.measuring || S.edit?.busy;

/** A question in the page's own dialog: resolves true for the OK button, false for the other or Esc. */
function ask(title, body, { ok = 'OK', cancel = 'Cancel', danger = false } = {}) {
  return new Promise((resolve) => {
    const dlg = $('dlg');
    const show = () => {
      dlg.innerHTML = `<form method="dialog" class="dlg-body ask">
      <h2>${esc(title)}</h2>${body ? `<p>${body}</p>` : ''}
      <div class="actions"><button value="ok" class="btn ${danger ? 'danger' : 'primary'}">${esc(ok)}</button>
        <button value="no" class="btn" autofocus>${esc(cancel)}</button></div></form>`;
      dlg.returnValue = '';
      dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
      dlg.showModal();
    };
    // Asked from an open dialog: its close event comes a moment later, and must not count as the answer
    if (dlg.open) { dlg.addEventListener('close', show, { once: true }); dlg.close(); } else show();
  });
}

/** Before leaving an edit form with changes: ask. True when it's fine to go on. */
async function okToLeave() {
  if (!S.dirty || !panel().querySelector('form.edit')) { S.dirty = false; return true; }
  const ok = await ask('Discard your changes?', 'You’ve changed this record but not saved it. If you go on, the changes are lost.',
    { ok: 'Discard changes', cancel: 'Keep editing', danger: true });
  if (ok) S.dirty = false;
  return ok;
}
const isSupervisor = () => ['supervisor', 'admin'].includes(S.me?.role);

// ---------- start ----------
async function start() {
  if (!CFG.SUPABASE_URL || !window.supabase || !window.L) {
    document.body.innerHTML = '<p style="padding:2rem">The web map needs team sharing set up (config.js) and an internet connection.</p>';
    return;
  }
  // Arriving from a login link (a client's invitation, or a new password): the link's details are in the address
  const link = new URLSearchParams(location.hash.slice(1));
  const linkType = link.get('type');
  const linkError = link.get('error_description') || link.get('error');
  S.sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

  $('signin-form').onsubmit = async (e) => {
    e.preventDefault();
    $('signin-msg').textContent = '';
    const { error } = await S.sb.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
    if (error) { $('signin-msg').textContent = error.message === 'Invalid login credentials' ? 'That email and password don’t match.' : error.message; return; }
    await signedIn();
  };
  $('signout').onclick = async () => {
    if (!(await okToLeave())) return;
    await S.sb.auth.signOut().catch(() => {}); location.reload();
  };
  $('project').onchange = async () => {
    if (!(await okToLeave())) { $('project').value = S.project.id; return; }
    openProject($('project').value);
  };
  $('preview').onchange = async () => {
    if (!(await okToLeave())) { $('preview').checked = !$('preview').checked; return; }
    openProject(S.project.id);
  };
  // Closing the tab or following a link away with unsaved changes: the browser asks
  window.addEventListener('beforeunload', (e) => {
    if (S.dirty && panel().querySelector('form.edit')) { e.preventDefault(); e.returnValue = ''; }
  });
  document.addEventListener('keydown', onKey);
  setupHeader();
  $('refresh-btn').onclick = refreshProject;
  $('clients-btn').onclick = clientsDialog;
  $('archive-btn').onclick = archiveDialog;
  $('story-btn').onclick = storyDialog;
  $('progress-btn').onclick = () => progressDialog();
  $('reading-btn').onclick = async () => {
    if (await okToLeave()) readingDialog({ sb: S.sb, dlg: $('dlg'), project: S.project, canEdit: isSupervisor(), ask, toast, busy });
  };
  $('matrix-btn').onclick = () => matrixDialog();
  $('kit-btn').onclick = () => kitDialog();
  $('research-btn').onclick = () => openResearch({ sb: S.sb, toast, openRecordIn });
  $('colours-btn').onclick = openColours;
  // Colours chosen here go on the account too, so the phone app picks them up (as js/sync.js does)
  window.addEventListener('fw:colours', (e) => { S.sb.auth.updateUser({ data: { opentrowel_colours: e.detail } }).catch(() => {}); });
  document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
  $('reg').onchange = drawRegister;
  $('reg-filter').oninput = drawRegister;
  setupSearch();
  window.addEventListener('hashchange', fromHash);
  sweepLocks(S.sb).catch(() => {}); // locks left by a tab that shut without letting go

  const { data } = await S.sb.auth.getSession();
  if (linkError && (link.has('error') || link.has('error_code'))) {
    history.replaceState(null, '', location.pathname);
    showSignIn();
    $('signin-msg').textContent = /expired|invalid/i.test(linkError)
      ? 'That login link has run out or has been used already. Ask your project manager for a new one.' : linkError;
  } else if (data?.session && ['invite', 'recovery'].includes(linkType)) showSetPassword(data.session.user.email);
  else if (data?.session) await signedIn();
  else showSignIn();
}

function showSetPassword(email) {
  history.replaceState(null, '', location.pathname);
  $('signin').hidden = false;
  $('main').hidden = true;
  $('signin-form').innerHTML = `<h1>Choose a password</h1>
    <p class="muted">You’re signed in as ${esc(email)}. Choose a password: next time, sign in at this page with your email and this password.</p>
    <label>New password <input id="pw1" type="password" autocomplete="new-password" minlength="8" required></label>
    <label>Type it again <input id="pw2" type="password" autocomplete="new-password" required></label>
    <button class="btn primary">Save and open the map</button>
    <p id="signin-msg" class="msg" role="alert"></p>`;
  $('pw1').focus();
  $('signin-form').onsubmit = async (e) => {
    e.preventDefault();
    const pw = $('pw1').value;
    if (pw.length < 8) { $('signin-msg').textContent = 'Use at least 8 characters.'; return; }
    if (pw !== $('pw2').value) { $('signin-msg').textContent = 'The two passwords don’t match.'; return; }
    e.submitter && (e.submitter.disabled = true);
    const { error } = await S.sb.auth.updateUser({ password: pw });
    if (e.submitter) e.submitter.disabled = false;
    if (error) { $('signin-msg').textContent = error.message; return; }
    toast('Password saved');
    await signedIn();
  };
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
  $('colours-btn').hidden = false;
  // Your colours from the account (chosen on a phone, perhaps): used if newer than this browser's
  S.sb.auth.getSession().then(({ data: d }) => {
    const c = d?.session?.user?.user_metadata?.opentrowel_colours;
    if (c) window.dispatchEvent(new CustomEvent('fw:colours-remote', { detail: c }));
  }).catch(() => {});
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
  $('story-btn').hidden = !(S.me.team && isSupervisor()) || S.client; // what gets published is the PM's decision
  $('kit-btn').hidden = !S.me.team || S.client; // the company's kit: never clients
  $('reading-btn').hidden = !S.me.team || S.client; // WSI, RAMS…: team only
  $('progress-btn').hidden = !S.me.team || S.client; // project management: team only, never clients
  $('research-btn').hidden = !S.me.team || S.client; // team only: never clients, nor the client view
  if (S.editBtn) S.editBtn.hidden = !canEdit();
  S.ed?.stopTools();
  if (!refresh) S.timeline?.player.close();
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
  $('matrix-btn').hidden = !S.records.some((r) => r.type === 'context');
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
  if (!(await okToLeave())) return;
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
// Hazard buffers: stroke width in pixels for the GPS accuracy in metres at this zoom (twice: one each side)
function sizeBuffers() {
  if (!S.map) return;
  const z = S.map.getZoom(), lat = S.map.getCenter().lat;
  const mPerPx = 40075016.686 * Math.cos(lat * Math.PI / 180) / 2 ** (z + 8);
  const thin = z < 20 ? 0.5 : z < 21 ? 0.8 : 1.2; // hachures: finer when zoomed out, so they don't close up
  S.map.eachLayer((l) => {
    if (l.bufferMetres) l.setStyle({ weight: Math.max(1, (2 * l.bufferMetres) / mPerPx) });
    else if (l.hachure) l.setStyle({ weight: thin });
  });
}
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
  // Hazard lines and areas: the GPS accuracy buffer is a stroke as wide as the accuracy, in metres
  S.map.on('zoomend', sizeBuffers);
  S.map.on('layeradd', (e) => { if ((e.layer.bufferMetres || e.layer.hachure) && !S.sizing) { S.sizing = true; setTimeout(() => { S.sizing = false; sizeBuffers(); }); } });
  setupPanels();
  setupMeasure();
  setupTimeline();
  setupGridRef();
  // Editing the map: hazards (team), and QGIS shapes (supervisors and admins)
  S.ed = setupEditing({ S, $, esc, toast, ask, okToLeave, showPanel, panel, wirePanel, showSummary, openShape, editShape, openRecord, editRecord,
    drawMap, drawLayerList, slopesChanged, layerTitle, featureLabel, fromRow, toLeaflet, isSupervisor });
  S.editBtn = mapButton('topleft', 'edit-btn', () => { S.timeline?.player.close(); S.ed.openEditPanel(); });
  S.editBtn.textContent = '✎';
  S.editBtn.title = 'Edit the map: draw hazards (and, for supervisors, site plan shapes)';
  S.editBtn.setAttribute('aria-label', S.editBtn.title);
  S.editBtn.hidden = true;
}

// A button on the map (Leaflet control)
function mapButton(position, cls, onClick) {
  const C = L.Control.extend({ onAdd() {
    const b = L.DomUtil.create('button', `map-btn ${cls}`);
    b.type = 'button';
    L.DomEvent.disableClickPropagation(b);
    L.DomEvent.on(b, 'click', onClick);
    return b;
  } });
  const c = new C({ position });
  c.addTo(S.map);
  return c.getContainer();
}

// ---------- side panels: hide one or both to give the map more room ----------
const panelsHidden = () => new Set((localStorage.getItem('webgis:hide') || '').split(',').filter(Boolean));
function setPanels(hide) {
  localStorage.setItem('webgis:hide', [...hide].join(','));
  document.body.classList.toggle('no-side', hide.has('side'));
  document.body.classList.toggle('no-panel', hide.has('panel'));
  const sb = S.sideBtn, pb = S.panelBtn;
  sb.innerHTML = hide.has('side') ? `${icon('menu')} Layers` : '◀';
  sb.title = hide.has('side') ? 'Show the map layers and records list' : 'Hide the map layers and records list';
  sb.setAttribute('aria-label', sb.title);
  pb.innerHTML = hide.has('panel') ? '◀ Details' : '▶';
  pb.title = hide.has('panel') ? 'Show the record panel' : 'Hide the record panel';
  pb.setAttribute('aria-label', pb.title);
  S.map.invalidateSize();
}
function setupPanels() {
  const flip = (k) => () => { const h = panelsHidden(); if (h.has(k)) h.delete(k); else h.add(k); setPanels(h); };
  S.sideBtn = mapButton('topleft', 'side-btn', flip('side'));
  S.panelBtn = mapButton('topright', 'panel-btn', flip('panel'));
  setPanels(panelsHidden());
}
// Opening a record or shape brings the record panel back
function showPanel() {
  const h = panelsHidden();
  if (h.delete('panel')) setPanels(h);
}

// ---------- grid reference under the pointer ----------
function setupGridRef() {
  const C = L.Control.extend({ onAdd() {
    const d = L.DomUtil.create('button', 'gridref');
    d.type = 'button';
    d.title = 'British National Grid reference under the pointer. Click to copy it.';
    L.DomEvent.disableClickPropagation(d);
    return d;
  } });
  const c = new C({ position: 'bottomleft' });
  c.addTo(S.map);
  const el = c.getContainer();
  const idle = 'Grid ref: point at the map';
  el.textContent = idle;
  let last = '';
  S.map.on('mousemove', (e) => {
    const { easting: E, northing: N } = wgs84ToBNG(e.latlng.lat, e.latlng.lng);
    if (!(E > 0 && E < 700000 && N > 0 && N < 1300000)) { el.textContent = 'Outside the British National Grid'; last = ''; return; }
    last = toGridRef(E, N);
    el.innerHTML = `<strong>${esc(last)}</strong> <span>E ${E.toFixed(1)} N ${N.toFixed(1)}</span>`;
  });
  S.map.on('mouseout', () => { el.textContent = last ? `${last} (click to copy)` : idle; });
  el.onclick = () => { if (last) navigator.clipboard?.writeText(last).then(() => toast(`Copied ${last}`), () => {}); };
}

// ---------- measuring a distance or an area ----------
function setupMeasure() {
  S.measureBtn = mapButton('topleft', 'measure-btn', () => (S.measuring ? stopMeasure() : startMeasure()));
  S.measureBtn.innerHTML = icon('ruler');
  S.measureBtn.title = 'Measure a distance or an area';
  S.measureBtn.setAttribute('aria-label', S.measureBtn.title);
  S.map.on('click', (e) => { if (S.measuring) { S.measuring.pts.push(e.latlng); drawMeasure(); } });
  S.map.on('mousemove', (e) => { if (S.measuring?.pts.length) { S.measuring.hover = e.latlng; drawMeasure(); } });
}
function startMeasure() {
  const box = L.DomUtil.create('div', 'measure-box', S.map.getContainer());
  L.DomEvent.disableClickPropagation(box);
  S.measuring = { pts: [], hover: null, layer: L.featureGroup().addTo(S.map), box };
  S.map.doubleClickZoom.disable();
  S.map.getContainer().classList.add('measuring');
  S.measureBtn.classList.add('on');
  drawMeasure();
}
function stopMeasure() {
  const m = S.measuring;
  if (!m) return;
  S.map.removeLayer(m.layer);
  m.box.remove();
  S.measuring = null;
  S.map.doubleClickZoom.enable();
  S.map.getContainer().classList.remove('measuring');
  S.measureBtn.classList.remove('on');
}
const metres = (m) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m.toFixed(m < 100 ? 2 : 1)} m`);
const sqm = (a) => (a >= 10000 ? `${(a / 10000).toFixed(2)} ha (${Math.round(a).toLocaleString('en-GB')} m²)` : `${a.toFixed(1)} m²`);
function drawMeasure() {
  const m = S.measuring;
  m.layer.clearLayers();
  const en = m.pts.map((p) => wgs84ToBNG(p.lat, p.lng));
  let len = 0;
  for (let i = 1; i < en.length; i++) len += Math.hypot(en[i].easting - en[i - 1].easting, en[i].northing - en[i - 1].northing);
  let area = 0, perim = 0;
  if (en.length > 2) {
    for (let i = 0, j = en.length - 1; i < en.length; j = i++) area += (en[j].easting + en[i].easting) * (en[j].northing - en[i].northing);
    area = Math.abs(area / 2);
    const a = en[0], z = en[en.length - 1];
    perim = len + Math.hypot(a.easting - z.easting, a.northing - z.northing);
    L.polygon(m.pts, { color: '#e6007e', weight: 0, fillOpacity: 0.12, interactive: false }).addTo(m.layer);
  }
  if (m.pts.length > 1) L.polyline(m.pts, { color: '#e6007e', weight: 3, interactive: false }).addTo(m.layer);
  if (m.pts.length && m.hover) L.polyline([m.pts[m.pts.length - 1], m.hover], { color: '#e6007e', weight: 2, dashArray: '5 5', interactive: false }).addTo(m.layer);
  for (const p of m.pts) L.circleMarker(p, { radius: 4, color: '#e6007e', weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(m.layer);
  m.box.innerHTML = `<strong>Measure</strong>
    ${m.pts.length ? `<span>Length <b>${metres(len)}</b></span>` : '<span>Click points on the map</span>'}
    ${area ? `<span>Area <b>${sqm(area)}</b>, perimeter ${metres(perim)}</span>` : m.pts.length ? '<span class="muted">Add a third point for an area</span>' : ''}
    <span class="mb-btns"><button type="button" data-m="undo" ${m.pts.length ? '' : 'disabled'}>Undo</button><button type="button" data-m="clear" ${m.pts.length ? '' : 'disabled'}>Clear</button><button type="button" data-m="done">Done</button></span>`;
  m.box.querySelector('[data-m=undo]').onclick = () => { m.pts.pop(); drawMeasure(); };
  m.box.querySelector('[data-m=clear]').onclick = () => { m.pts = []; m.hover = null; drawMeasure(); };
  m.box.querySelector('[data-m=done]').onclick = stopMeasure;
}

// ---------- timeline: the map and records day by day (js/timeline.js) ----------
// Every map layer carries its day (tlDay, set in drawMap). Later ones are hidden with CSS rather than
// taken off the map, so shapes keep their drawing order and the layer ticks still work.
function setDay(layer, day) {
  if (layer.eachLayer) layer.eachLayer((l) => setDay(l, day));
  layer.tlDay = day;
}
function applyDay(layer) {
  const el = layer.tlDay && layer.getElement?.();
  if (!el) return;
  const now = S.timeline?.day;
  el.classList.toggle('tl-later', !!now && layer.tlDay > now);
  el.classList.toggle('tl-added', !!now && layer.tlDay === now);
}
function timelineData() {
  return buildTimeline(S.records, Object.entries(S.layers).flatMap(([layer, feats]) => (feats || [])
    .filter((f) => symbolFor(S.styles[layer], f.props) !== null).map((f) => ({ key: f, layer, props: f.props }))));
}
function setupTimeline() {
  const b = S.timelineBtn = mapButton('topleft', 'timeline-btn', () => {
    if (S.timeline) { S.timeline.player.close(); return; }
    const data = timelineData();
    if (!data.steps.length) { toast('Nothing on this project has a date yet, so there is no timeline to play'); return; }
    if (S.measuring) stopMeasure();
    S.ed.stopTools();
    if (S.highlight) { S.map.removeLayer(S.highlight); S.highlight = null; }
    const wrap = S.map.getContainer();
    S.timeline = { day: '', player: null };
    b.classList.add('on');
    S.timeline.player = openTimeline({ host: wrap, wrap, data,
      onDay: (day) => { S.timeline.day = day; S.map.eachLayer(applyDay); },
      onClose: () => { S.timeline = null; b.classList.remove('on'); S.map.eachLayer(applyDay); } });
    const bar = wrap.querySelector('.tl-bar');
    L.DomEvent.disableClickPropagation(bar);
    L.DomEvent.disableScrollPropagation(bar);
  });
  b.innerHTML = icon('timeline');
  b.title = 'Timeline: play the site forward day by day';
  b.setAttribute('aria-label', b.title);
  // A layer ticked on while the timeline is open
  S.map.on('layeradd', (e) => { if (S.timeline) applyDay(e.layer); });
}

// ---------- keys: Esc closes, ↑ ↓ step through the records list ----------
function onKey(e) {
  if (document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (e.key === 'Escape') {
    if (S.measuring) { stopMeasure(); return; }
    if (e.target.id === 'q') return;
    if (panel().querySelector('form.edit')) {
      if (S.open?.kind === 'record') openRecord(S.open.id, false);
      else if (S.open?.kind === 'shape') openShape(S.open.name, S.open.i);
    } else if (S.open) showSummary();
    return;
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  if (typing || e.target.closest?.('#map') || panel().querySelector('form.edit')) return;
  const btns = [...$('reg-list').querySelectorAll('[data-open]')];
  if (!btns.length) return;
  let i = btns.findIndex((b) => b.dataset.open === S.open?.id);
  if (i < 0 && $('tab-records').hidden) return;
  e.preventDefault();
  i = i < 0 ? 0 : Math.min(btns.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)));
  btns[i].focus({ preventScroll: true });
  openRecord(btns[i].dataset.open);
}

// ---------- top bar: icons, so it fits on a laptop screen ----------
function setupHeader() {
  const set = (id, ico, text) => { const b = $(id); b.innerHTML = `${ico}<span class="lbl"> ${text}</span>`; b.setAttribute('aria-label', b.title || text); };
  $('archive-btn').title ||= 'Download the project archive';
  set('archive-btn', '<span class="ico" aria-hidden="true">⬇</span>', 'Archive…');
  set('story-btn', '<span class="ico" aria-hidden="true">★</span>', 'Story…');
  $('progress-btn').title = 'Project progress: excavation targets, budget, backlog, finds & samples, archive checklist';
  set('progress-btn', '<span class="ico" aria-hidden="true">▤</span>', 'Progress…');
  set('reading-btn', '<span class="ico" aria-hidden="true">▯</span>', 'Reading…');
  $('clients-btn').title = 'Clients who can see this project';
  set('kit-btn', icon('box'), 'Kit…');
  set('clients-btn', icon('users'), 'Clients…');
  set('refresh-btn', '<span class="ico" aria-hidden="true">↻</span>', 'Refresh');
  set('matrix-btn', '<span class="ico" aria-hidden="true">⋮⋮</span>', 'Matrix…');
  set('research-btn', '<span class="ico" aria-hidden="true">⌕</span>', 'Research…');
  set('colours-btn', '<span class="ico" aria-hidden="true">◐</span>', 'Colours…');
}

// Layers listed (and drawn) in this order: big areas at the bottom, points on top
const ORDER = ['site_boundary', 'fieldwalking_areas', 'watching_brief_area_monitored', 'limit_of_excavation', 'trench_location',
  'site_plan', 'excavated_slots', 'break_of_slope', 'slope_hachures', 'hachures', 'plan_digitisation_template', 'section_drawing_template',
  'levels', 'ground_control_points', 'drawing_points', 'enviro_samples', 'bulk_finds', 'small_finds', 'context_labels',
  'borehole_transects', 'boreholes', 'buried_services'];
const OFF = new Set(['plan_digitisation_template', 'section_drawing_template', 'ground_control_points']);
const NICE = {
  site_boundary: 'Site boundary', trench_location: 'Trenches', limit_of_excavation: 'Limit of excavation',
  watching_brief_area_monitored: 'Watching brief: area monitored', site_plan: 'Site plan', excavated_slots: 'Excavated slots',
  break_of_slope: 'Break of slope', hachures: 'Hachures', slope_hachures: 'Hachures from slopes', levels: 'Levels', small_finds: 'Small finds (surveyed)', bulk_finds: 'Bulk finds (surveyed)',
  enviro_samples: 'Samples (surveyed)', drawing_points: 'Drawing points', ground_control_points: 'Survey control',
  context_labels: 'Context labels', fieldwalking_areas: 'Fieldwalking areas', boreholes: 'Boreholes (surveyed)', borehole_transects: 'Borehole transects', buried_services: 'Buried services',
  plan_digitisation_template: 'Plan digitising', section_drawing_template: 'Section drawing',
};
// Trench and area status (the status column, set in QGIS / QField): the Progress layer's colours
const STATUS = {
  // areas first, so the trenches are drawn on top
  limit_of_excavation: { title: 'Area progress', fill: 0.3, steps: [['Stripped', '#e69f00'], ['Cleaned', '#f0e442'], ['Excavated', '#56b4e9'], ['Signed off', '#009e73']] },
  trench_location: { title: 'Trench progress', fill: 0.6, steps: [['Planned', '#999999'], ['Open', '#e69f00'], ['Recorded', '#56b4e9'], ['Backfilled', '#009e73']] },
};
const statusOf = (name, props) => {
  const v = String(props?.status ?? '').trim().toLowerCase();
  return v ? STATUS[name]?.steps.find(([k]) => k.toLowerCase() === v) || null : null;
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

// A context label's number in the brackets its context sheet says: [cut] or (fill, layer…).
// No sheet, or no type on it yet: as typed.
function ctxBracketed(label, props) {
  const plain = (v) => String(v ?? '').trim().replace(/^[[(]\s*|\s*[\])]$/g, '');
  const n = plain(props.context_no);
  if (!label || plain(label) !== n) return label;
  const c = S.records.find((r) => r.type === 'context' && !r.deleted && plain(r.number) === n);
  return !c?.contextType ? label : c.contextType === 'Cut' ? `[${n}]` : `(${n})`;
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

/** A hachure line on the web map: its triangles, tails and edge, with a wide unseen line to click on. */
function hachureLayer(f, ll, st) {
  const line = { color: st.color, weight: 1.2, smoothFactor: 0 };
  const parts = (f.geom.type === 'MultiLineString' ? f.geom.coordinates : [f.geom.coordinates]).map((l) => hachureParts(l, f.props));
  const all = (key) => parts.flatMap((h) => h?.[key] || []).map((pts) => pts.map(toLatLng));
  const open = parts.some((h) => h?.open);
  const dashed = { ...line, dashArray: open ? '4 3' : null };
  const heads = all('heads'), tails = all('tails');
  const out = [];
  if (parts.some((h) => !h)) out.push(L.polyline(ll, line)); // no type picked yet: a plain line
  else if (parts.some((h) => h.edge)) out.push(L.polyline(ll, dashed));
  if (tails.length) out.push(L.polyline(tails, dashed));
  if (heads.length) out.push(L.polygon(heads.map((r) => [r]), { ...line, fill: !open, fillColor: st.color, fillOpacity: 1 }));
  for (const l of out) l.hachure = true;
  out.push(L.polyline(ll, { weight: 12, opacity: 0, color: st.color }));
  return L.featureGroup(out);
}

function drawMap(fit) {
  for (const g of S.groups.values()) S.map.removeLayer(g.group);
  const keepOff = new Set([...S.groups].filter(([, g]) => !g.on).map(([k]) => k));
  S.statusOn = new Set([...S.groups].filter(([k, g]) => k.startsWith('status:') && g.on).map(([k]) => k));
  S.groups.clear();
  const bounds = L.latLngBounds([]);
  let pi = 0;
  const time = timelineData(); // the day each shape and record appears on the timeline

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
      const label = name === 'context_labels' ? ctxBracketed(featureLabel(name, f.props), f.props) : featureLabel(name, f.props);
      const open = () => mapBusy() || openShape(name, i);
      let lyr;
      if (name === 'context_labels' && /Point/.test(g.type)) {
        const pts = g.type === 'Point' ? [g.ll] : g.ll;
        lyr = L.layerGroup(pts.map((p) => L.marker(p, { bubblingMouseEvents: true, icon: L.divIcon({ className: 'ctx-label', html: esc(label || '?'), iconSize: null }) }).on('click', open)));
        legend ||= { kind: 'label' };
      } else if (/Point/.test(g.type)) {
        const st = leafletStyle(sym, fallback, 'point');
        legend ||= { kind: 'point', fill: st.fillColor, stroke: st.color };
        const pts = g.type === 'Point' ? [g.ll] : g.ll;
        lyr = L.layerGroup(pts.map((p) => L.circleMarker(p, st).on('click', open)));
      } else if (/LineString/.test(g.type)) {
        const st = isHachures(name) ? { color: mainColour(sym) || '#111827', weight: 2 } : leafletStyle(sym, fallback, 'line');
        legend ||= { kind: 'line', stroke: st.color, dash: st.dashArray, weight: st.weight };
        lyr = (isHachures(name) ? hachureLayer(f, g.ll, st) : L.polyline(g.ll, st)).on('click', open);
      } else {
        // No QGIS style: the red line of a site boundary is an outline, not a fill
        const st = !sym && name === 'site_boundary' ? { color: '#d7191c', weight: 3, fill: false, dashArray: '8 5' } : leafletStyle(sym, fallback, 'poly');
        legend ||= { kind: 'poly', fill: st.fill !== false && st.fillOpacity ? st.fillColor : null, fillOpacity: st.fillOpacity,
          stroke: st.opacity === 0 ? null : st.color, dash: st.dashArray, weight: st.weight };
        lyr = L.polygon(g.ll, st).on('click', open);
      }
      if (label && name !== 'context_labels' && lyr.bindTooltip) lyr.bindTooltip(esc(label), { sticky: true, className: 'tip' });
      lyr.featureRef = { name, i };
      setDay(lyr, time.shapeDay.get(f));
      group.addLayer(lyr);
    });
    addGroup(`gis:${name}`, { title: layerTitle(name), group, count: S.layers[name].length, swatch: legend || { kind: 'poly', fill: fallback, stroke: fallback }, section: 'Site plan',
      on: !OFF.has(name) && !keepOff.has(`gis:${name}`) });
    if (!OFF.has(name) && name !== 'site_boundary') try { const b = group.getBounds(); if (b.isValid()) bounds.extend(b); } catch { /* empty */ }
  }

  // Progress: trenches and areas coloured by their status (off until switched on)
  for (const [name, st] of Object.entries(STATUS)) {
    const feats = (S.layers[name] || []).filter((f) => f.props?.status != null && String(f.props.status).trim());
    if (!feats.length) continue;
    const group = L.featureGroup();
    for (const f of feats) {
      const g = toLeaflet(f.geom);
      if (!g || /Point/.test(g.type)) continue;
      const hit = statusOf(name, f.props);
      const c = hit ? hit[1] : '#555555';
      const label = featureLabel(name, f.props);
      const tip = `${label ? `${label} · ` : ''}${f.props.status}${f.props.status_date ? ` since ${niceDate(String(f.props.status_date).slice(0, 10))}` : ''}`;
      const i = S.layers[name].indexOf(f);
      const lyr = /LineString/.test(g.type) ? L.polyline(g.ll, { color: c, weight: 4 })
        : L.polygon(g.ll, { color: c, weight: 2, fillColor: c, fillOpacity: st.fill });
      lyr.bindTooltip(esc(tip), { sticky: true, className: 'tip' }).on('click', () => mapBusy() || openShape(name, i));
      lyr.featureRef = { name, i };
      // Its colour is today's status: on the timeline it shows from the day it got it
      setDay(lyr, String(f.props.status_date || '').slice(0, 10) || time.shapeDay.get(f));
      group.addLayer(lyr);
    }
    const used = new Set(feats.map((f) => statusOf(name, f.props)?.[0] || 'Other'));
    const legend = st.steps.filter(([k]) => used.has(k)).map(([k, c]) => ({ label: k, swatch: { kind: 'poly', fill: c, fillOpacity: st.fill, stroke: c } }));
    if (used.has('Other')) legend.push({ label: 'Other', swatch: { kind: 'poly', fill: '#555555', fillOpacity: 0.55, stroke: '#555555' } });
    addGroup(`status:${name}`, { title: st.title, group, count: feats.length, legend, section: 'Progress',
      swatch: legend[0]?.swatch || { kind: 'poly', fill: '#999', stroke: '#999' }, on: S.statusOn?.has(`status:${name}`) || false });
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
      const add = (l) => { setDay(l, time.recDay.get(r.id)); group.addLayer(l); };
      const ll = toLatLng([Number(posOf(r).easting), Number(posOf(r).northing)]);
      if (type === 'hazard') { // a warning sign, as on the phones' site plan
        if (r.status === 'Removed') continue;
        const sh = hazardShape(r), coords = r.outline?.coords || [], tip = esc(recName(type, r) + (r.status ? ` · ${r.status}` : ''));
        if (sh !== 'Point' && coords.length >= (sh === 'Line' ? 2 : 3)) {
          const lls = coords.map(toLatLng), acc = Number(r.outline.accuracy) || 0;
          if (acc) {
            const buf = (sh === 'Line' ? L.polyline(lls, { fill: false }) : L.polygon(lls, { fillColor: '#f59e0b', fillOpacity: 0.1 }))
              .setStyle({ color: '#f59e0b', opacity: 0.25, lineJoin: 'round', lineCap: 'round', interactive: false });
            buf.bufferMetres = acc;
            add(buf);
          }
          const shp = sh === 'Line' ? L.polyline(lls, { color: '#b45309', weight: 3, dashArray: '9 4' })
            : L.polygon(lls, { color: '#b45309', weight: 2.5, dashArray: '9 4', fillColor: '#f59e0b', fillOpacity: 0.25 });
          add(shp.bindTooltip(tip + (acc ? ` · GPS ± ${Math.round(acc)} m` : ''), { sticky: true, className: 'tip' }).on('click', () => mapBusy() || openRecord(r.id)));
        } else if (Number(posOf(r).accuracy) > 0) { // a point taken by GPS: a ring as wide as its accuracy
          add(L.circle(ll, { radius: Number(posOf(r).accuracy), color: '#f59e0b', weight: 1.2, dashArray: '4 3', fillColor: '#f59e0b', fillOpacity: 0.1, interactive: false }));
        }
        add(L.marker(ll, { icon: L.divIcon({ className: 'hz-ico', html: '<span>⚠</span>', iconSize: [26, 24], iconAnchor: [13, 14] }) })
          .bindTooltip(esc(recName(type, r) + (r.status ? ` · ${r.status}` : '')), { className: 'tip' })
          .on('click', () => mapBusy() || openRecord(r.id)));
        continue;
      }
      const c = findGroup(type, r.findType)?.colour || fallback;
      add(L.circleMarker(ll, { radius: 6, color: '#fff', weight: 1.5, fillColor: c, fillOpacity: 0.95 })
        .bindTooltip(esc(recName(type, r) + (r.findType ? ` · ${r.findType}` : '')), { className: 'tip' })
        .on('click', () => mapBusy() || openRecord(r.id)));
    }
    addGroup(`rec:${type}`, { title: type === 'hazard' ? '⚠ Hazards' : `${def.plural} (GPS)`, group, count: list.length, swatch: { kind: 'point', fill: type === 'hazard' ? '#f59e0b' : fallback, stroke: type === 'hazard' ? '#111' : '#fff' }, section: 'Recorded on the phones', on: !keepOff.has(`rec:${type}`) });
    try { bounds.extend(group.getBounds()); } catch { /* empty */ }
  }

  // Walked routes
  const walks = S.records.filter((r) => r.type === 'walk' && r.track?.segs?.length);
  if (walks.length) {
    const group = L.featureGroup();
    for (const r of walks) {
      const add = (l) => { setDay(l, time.recDay.get(r.id)); group.addLayer(l); };
      for (const seg of r.track.segs) {
        const pts = seg.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])).map((p) => toLatLng([p[0], p[1]]));
        if (pts.length > 1) add(L.polyline(pts, { color: '#7b3294', weight: 3, opacity: 0.75 })
          .bindTooltip(esc(recName('walk', r)), { sticky: true, className: 'tip' }).on('click', () => mapBusy() || openRecord(r.id)));
      }
    }
    addGroup('walks', { title: 'Walked routes', group, count: walks.length, swatch: { kind: 'line', stroke: '#7b3294', weight: 3 }, section: 'Recorded on the phones', on: !keepOff.has('walks') });
    try { bounds.extend(group.getBounds()); } catch { /* empty */ }
  }

  S.timeline?.player.update(time);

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
      ${swatchSVG(g.swatch)}${esc(g.title)}</label>
      <button class="zoom" data-zoom="${esc(key)}" title="Zoom the map to this layer" aria-label="Zoom to ${esc(g.title)}">Zoom to</button>
      <span class="count">${g.count}</span></li>${g.legend?.length ? `<li class="legend"><ul>${g.legend.map((x) => `<li>${swatchSVG(x.swatch)}${esc(x.label)}</li>`).join('')}</ul></li>` : ''}`).join('')}</ul>`).join('')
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

// A legend key drawn the way the layer is drawn: outline or fill, dashed or solid, line or point
function swatchSVG(sw = {}) {
  const a = (v) => esc(v || 'none');
  const dash = sw.dash ? ` stroke-dasharray="${esc(String(sw.dash).split(/\s+/).map((n) => Math.max(1, Math.round(n / 2))).join(' '))}"` : '';
  const w = Math.min(3, Math.max(1, sw.weight || 1.5));
  let body;
  if (sw.kind === 'line') body = `<path d="M2 11 Q7 3 11 8 T20 4" fill="none" stroke="${a(sw.stroke)}" stroke-width="${w}"${dash}/>`;
  else if (sw.kind === 'point') body = `<circle cx="11" cy="7.5" r="5" fill="${a(sw.fill)}" stroke="${a(sw.stroke || '#222')}" stroke-width="1"/>`;
  else if (sw.kind === 'label') body = '<text x="11" y="11.5" text-anchor="middle" font-size="10" font-weight="700" fill="#222">12</text>';
  else body = `<rect x="2" y="2" width="18" height="11" rx="1" fill="${a(sw.fill)}" fill-opacity="${sw.fill ? Math.max(0.35, sw.fillOpacity || 0) : 0}" stroke="${a(sw.stroke)}" stroke-width="${sw.stroke ? w : 0}"${dash}/>`;
  return `<svg class="swatch" viewBox="0 0 22 15" width="22" height="15" aria-hidden="true">${body}</svg>`;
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
    const want = shapeNo(type, v).toLowerCase();
    if (!want && type === 'photomodel') continue; // site control (GCP1), not a model's point
    const rec = S.records.find((r) => r.type === type && bare(r.number) === want);
    out.push({ col, type, value: v, rec });
  }
  if (props.area_no != null && props.area_no !== '') {
    const want = bare(props.area_no);
    const ctx = S.records.filter((r) => r.type === 'context' && bare(r.area) === want);
    if (ctx.length) out.push({ col: 'area_no', type: 'context', value: props.area_no, list: ctx, title: `Contexts in area ${props.area_no}` });
  }
  // A bulk finds survey point: the bulk finds for its context under its finds type (no number of their own)
  const bk = bulkShapeKey(props);
  if (bk) {
    const bags = S.records.filter((r) => r.type === 'bulk' && bulkRecordKeys(r).includes(bk));
    out.push({ col: 'finds_type', type: 'bulk', value: `context ${bare(props.context_no)} · ${props.finds_type}`, list: bags, title: 'Bulk finds' });
  }
  return out;
}

/** Shapes that are (or carry the number of) a record. Bulk finds, samples, models and drawings with no
 *  shape of their own: the shapes of their contexts and intervention, marked via. */
function shapesForRecord(r) {
  const own = ownShapes(r);
  return own.length || !(PLACED_BY_CONTEXT.includes(r.type) || r.type === 'drawing') ? own : placedShapes(r);
}
function placedShapes(r) {
  const ctx = contextRefs(r);
  const ctxRec = ctx.length === 1 ? S.records.find((c) => c.type === 'context' && bare(c.number).toLowerCase() === ctx[0]) : null;
  const ivn = bare(r.intervention || ctxRec?.intervention);
  const hits = [];
  for (const [name, feats] of Object.entries(S.layers)) {
    // A find, sample or bulk find point carries the context's number but isn't the context
    if (feats.some((f) => f.props && ('find_no' in f.props || 'sample_no' in f.props || 'finds_type' in f.props)) || /find|sample/i.test(name)) continue;
    feats.forEach((f, i) => {
      if (/^auto/i.test(f.props?.context_from || '')) return;
      if ((f.props?.context_no != null && ctx.includes(bare(f.props.context_no).toLowerCase())) || (ivn && f.props?.intervention_no != null && bare(f.props.intervention_no) === ivn)) hits.push({ name, i, f, via: true });
    });
  }
  return hits;
}
function ownShapes(r) {
  if (r.type === 'bulk') {
    const want = bulkRecordKeys(r);
    const hits = [];
    for (const [name, feats] of Object.entries(S.layers)) feats.forEach((f, i) => { const k = bulkShapeKey(f.props); if (k && want.includes(k)) hits.push({ name, i, f }); });
    return hits;
  }
  const col = OWN_COLUMN[r.type] || (r.type === 'feature' ? 'feature_no' : null);
  if (!col) return [];
  const want = bare(r.number);
  const hits = [];
  for (const [name, feats] of Object.entries(S.layers)) {
    feats.forEach((f, i) => {
      if (f.props?.[col] != null && f.props[col] !== '' && shapeNo(r.type, f.props[col]).toLowerCase() === want) hits.push({ name, i, f });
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

// A record found by the Research search: open its project if need be, then the record
async function openRecordIn(projectId, id) {
  if (S.project?.id !== projectId) {
    if (!(await okToLeave())) return;
    if (!(await openProject(projectId))) return;
  }
  if (S.byId.has(id)) openRecord(id);
  else toast('That record isn’t in this project any more: press Refresh.', 'err');
}

async function showSummary() {
  if (!(await okToLeave())) return;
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
  // Trench status from the site plan (QGIS / QField): one per trench number, the furthest on
  const tStatus = new Map();
  for (const f of S.layers.trench_location || []) {
    const hit = statusOf('trench_location', f.props), no = bare(f.props?.trench_no);
    if (!hit || !no) continue;
    const rank = STATUS.trench_location.steps.indexOf(hit);
    if (!tStatus.has(no) || rank > tStatus.get(no)) tStatus.set(no, rank);
  }
  const atLeast = (step) => [...tStatus.values()].filter((r) => r >= step).length;
  const backNos = new Set(trenches.filter((t) => t.backfilled === 'Yes').map((t) => bare(t.number)));
  for (const [no, r] of tStatus) if (r >= 3) backNos.add(no);
  const back = backNos.size;
  // Trenches opened: recorded in the app, or marked Open (or further on) on the site plan
  const openNos = new Set(trenches.map((t) => bare(t.number)));
  for (const [no, r] of tStatus) if (r >= 1) openNos.add(no);
  const opened = openNos.size;
  // Trenches planned: the trench outlines on the site plan, or the trenches opened if there are more
  const planned = Math.max(opened, new Set((S.layers.trench_location || []).map((f) => bare(f.props?.trench_no)).filter(Boolean)).size);
  // Areas (limit of excavation) by status
  const areaSteps = STATUS.limit_of_excavation.steps.map(([k]) => [k, (S.layers.limit_of_excavation || []).filter((f) => statusOf('limit_of_excavation', f.props)?.[0] === k).length]).filter(([, c]) => c);
  const areas = (S.layers.limit_of_excavation || []).length;
  // The last day work was recorded: the latest record date (not the latest edit, which can be in the office)
  const lastDay = S.records.reduce((m, r) => (/^\d{4}-\d{2}-\d{2}/.test(r.date || '') && r.date > m ? r.date.slice(0, 10) : m), '');
  const bar = (n, of) => `<span class="bar" aria-hidden="true"><span style="width:${of ? Math.round((100 * n) / of) : 0}%"></span></span>`;
  const n = (t) => counts.get(t) || 0;
  const progress = trenches.length || planned || lastDay || areaSteps.length ? `<h3>Progress</h3><div class="progress">
    ${planned ? `<div><span>Trenches opened</span><b>${opened} of ${planned}</b>${bar(opened, planned)}</div>
      ${tStatus.size ? `<div><span>Recorded</span><b>${atLeast(2)} of ${planned}</b>${bar(atLeast(2), planned)}</div>` : ''}
      <div><span>Backfilled</span><b>${back} of ${planned}</b>${bar(back, planned)}</div>` : ''}
    ${areaSteps.length ? `<div><span>Areas</span><b>${areaSteps.map(([k, c]) => `${c} ${esc(k.toLowerCase())}`).join(', ')}${areas > areaSteps.reduce((t, [, c]) => t + c, 0) ? ` (of ${areas})` : ''}</b></div>` : ''}
    ${trenches.length ? `<div><span>With archaeology</span><b>${yes} of ${trenches.length} opened</b></div>` : ''}
    <div><span>Finds so far</span><b>${n('find')} small find${n('find') === 1 ? '' : 's'}${n('bulk') ? `, ${n('bulk')} bulk` : ''}${n('detect') ? `, ${n('detect')} metal detected` : ''}${n('fieldwalk') ? `, ${n('fieldwalk')} fieldwalking` : ''}</b></div>
    <div><span>Samples so far</span><b>${n('sample')}</b></div>
    ${lastDay ? `<div><span>Last day of work recorded</span><b>${esc(niceDate(lastDay))}</b></div>` : ''}
  </div>` : '';
  // Health and safety records get their own section at the bottom, so they don't crowd the records
  const isHS = (t) => TYPES[t]?.group === 'safety';
  const sorted = [...counts].filter(([t]) => TYPES[t]).sort((a, b) => b[1] - a[1]);
  const recCounts = sorted.filter(([t]) => !isHS(t)), hsCounts = sorted.filter(([t]) => isHS(t));
  const countList = (list) => `<ul class="counts">${list.map(([t, n]) => `
        <li><button class="link" data-reg="${esc(t)}">${esc(TYPES[t].plural)}</button><span>${n}</span></li>`).join('')}</ul>`;
  panel().innerHTML = `
    <div class="sheet">
      <p class="kicker">${esc(p.projectType || 'Project')}</p>
      <h2>${esc(p.name || p.siteCode)}</h2>
      <dl class="facts">
        ${p.siteCode ? `<dt>Site code</dt><dd>${esc(p.siteCode)}</dd>` : ''}
        ${p.client ? `<dt>Client</dt><dd>${esc(p.client)}</dd>` : ''}
        ${latest ? `<dt>Last updated</dt><dd>${esc(whenText(latest))}</dd>` : ''}
      </dl>
      ${progress}
      ${S.records.some((x) => x.type === 'borehole' && !x.deleted) || (bh.transectsIn({ layers: S.layers }).length && !S.records.some((x) => x.type === 'testpit' && !x.deleted)) ? '<p class="row wrap"><button class="btn" id="dm-all">Borehole deposit models</button><button class="btn" id="dm-3d">3D model</button></p>' : ''}
      ${S.records.some((x) => x.type === 'testpit' && !x.deleted) ? '<p class="row wrap"><button class="btn" id="tp-dm">Test pit sections</button><button class="btn" id="tp-fence">Test pit fence diagram</button></p>' : ''}
      ${(S.layers.excavated_slots || []).some((f) => slotNo(f)) ? '<p class="row wrap"><button class="btn" id="slots-3d">Slots in 3D</button></p>' : ''}
      ${S.me.team && !S.client ? '<p class="row wrap"><button class="btn" id="pg-open">▤ Project progress…</button> <button class="btn" id="kit-here" hidden></button></p>' : ''}
      <h3>Records</h3>
      ${recCounts.length ? countList(recCounts) : '<p class="muted">Nothing recorded yet.</p>'}
      <p class="muted small">${S.client
        ? 'This is a read-only view of the project. Click a shape on the map, or open Records, to see the details.'
        : 'Click a shape on the map, or open Records, to read a record in full. Team members can edit records here; the phones pick up changes at their next sync.'}</p>
      ${!S.client && hsCounts.length ? `<section class="hs-section">
        <h3>Health &amp; safety</h3>
        ${countList(hsCounts)}
        <details class="hs-panel"><summary>H&amp;S summary for this project</summary>${safetySummaryHTML(S.records, { staffHidden: !isSupervisor() })}
          ${isSupervisor() ? '' : '<p class="muted small">Incidents reported by others, and the staff log, are seen by supervisors only.</p>'}</details>
      </section>` : ''}
    </div>`;
  panel().querySelectorAll('[data-reg]').forEach((b) => (b.onclick = () => { showTab('records'); $('reg').value = b.dataset.reg; drawRegister(); }));
  if ($('dm-all')) $('dm-all').onclick = () => depositDialog();
  if ($('dm-3d')) $('dm-3d').onclick = () => depositDialog(null, 'viewer');
  if ($('tp-dm')) $('tp-dm').onclick = () => depositDialog(null, 'section', true);
  if ($('tp-fence')) $('tp-fence').onclick = () => depositDialog(null, 'fence', true);
  if ($('slots-3d')) $('slots-3d').onclick = () => slotsDialog();
  if ($('pg-open')) $('pg-open').onclick = () => progressDialog();
  if ($('kit-here')) kitOut(S.sb, p.id).then((n) => { // signed out to this project, if anything is
    const b = $('kit-here');
    if (!b || !n || S.project !== p) return;
    b.hidden = false;
    b.textContent = `Kit on this project (${n})…`;
    b.onclick = () => kitDialog(`#/kit/site/${p.id}`);
  });
}

/** Save a transect drawn in the deposit model (team only): straight to gis.borehole_transects, then the map follows. */
async function saveTransect(action, { fid = null, transectNo = null, coords = null } = {}) {
  const { data, error } = await S.sb.rpc('fw_borehole_transect', {
    p_site_code: S.project.siteCode, p_action: action, p_fid: fid, p_transect_no: transectNo, p_coords: coords,
  });
  if (error) throw new Error(/fw_borehole_transect/.test(error.message) ? 'The database needs updating: run supabase/transect-drawing.sql' : error.message);
  const list = (S.layers.borehole_transects ||= []);
  const at = list.findIndex((f) => String(f.props?.fid) === String(data?.props?.fid ?? fid));
  if (action === 'delete') { if (at >= 0) list.splice(at, 1); } else if (at >= 0) list[at] = data; else list.push(data);
  drawMap(false); drawLayerList();
  return data;
}

/** What a slot shape is linked by: its intervention number, else its own context's. */
const slotNo = (f) => bare(f.props?.intervention_no) || bare(f.props?.context_no);
/** The slot a record was dug in: a context's or an intervention's shape on excavated_slots. */
function slotOf(r) {
  const n = bare(r.number), ivn = r.type === 'intervention' ? n : r.type === 'context' ? bare(r.intervention) : '';
  return (S.layers.excavated_slots || []).find((f) => (ivn && bare(f.props?.intervention_no) === ivn) || (r.type === 'context' && bare(f.props?.context_no) === n));
}

/** Every context in the excavated slots as a 3D block (js/slots3d.js), in a dialog. fid: the slot to show first. */
async function slotsDialog(fid = null) {
  const dlg = $('dlg');
  dlg.innerHTML = `<form method="dialog" class="dlg-body dm-dlg">
      <h2>Slots in 3D: ${esc(S.project.name || S.project.siteCode)}</h2>
      <div class="s3-body"><p class="muted">Working out the heights…</p></div>
      <div class="actions"><button class="btn">Close</button></div>
    </form>`;
  const $body = dlg.querySelector('.s3-body');
  let view = null, closed = false;
  dlg.addEventListener('close', () => { closed = true; view?.dispose(); }, { once: true }); // free the graphics
  dlg.showModal();
  const { data, error } = await S.sb.rpc('fw_slot_heights', { p_project: S.project.id });
  if (closed) return;
  if (error) {
    $body.innerHTML = `<p>${esc(/fw_slot_heights/.test(error.message) ? 'The database needs updating: run supabase/slot-heights.sql' : `Couldn’t fetch the heights: ${error.message}`)}</p>`;
    return;
  }
  view = slots3d($body, {
    slots: slotsOf({ layers: S.layers, records: S.records, heights: data || [] }), show: fid == null ? '' : String(fid), name: S.project.siteCode,
    openContext: (r) => { dlg.close(); openRecord(r.id); }, download: (name, blob) => download(name, blob, blob.type),
  });
  view.draw();
}

/** The deposit model of a borehole transect (js/boreholes.js), in a dialog. transect: its fid or name.
 *  mode: what to show first (section | fence | surface | viewer, the 3D viewer). */
function depositDialog(transect = null, mode = 'section', testPits = false) {
  const dlg = $('dlg');
  const pits = testPits ? tp.columnsOf(S.records) : null; // test pits: their logs as columns, joined by deposit
  dlg.innerHTML = `<form method="dialog" class="dlg-body dm-dlg">
      <h2>${testPits ? 'Test pit sections' : 'Deposit models'}: ${esc(S.project.name || S.project.siteCode)}</h2>
      <div class="dm-body"></div>
      <p class="muted small">${testPits ? `Positions from each test pit's GPS or where it was placed on the site plan${pits.depthOnly ? '; no ground levels yet, so drawn in depth below ground' : '; ground levels as typed on the pit sheets'}. The lines are on the <strong>borehole_transects</strong> layer.`
        : 'Positions and ground levels come from the <strong>boreholes</strong> survey layer (else the level typed on the log); the lines from <strong>borehole_transects</strong>.'}</p>
      <div class="actions"><button class="btn">Close</button></div>
    </form>`;
  const panel = bh.depositModelPanel(dlg.querySelector('.dm-body'), {
    records: S.records, cache: { layers: S.layers }, name: S.project.siteCode, transect, mode,
    ...(pits ? { columns: pits.columns, depthOnly: pits.depthOnly, noun: tp.NOUN, modes: ['section', 'fence'] } : {}),
    saveTransect: S.client ? null : saveTransect,
    open: (id) => { dlg.close(); openRecord(id); },
    download: (name, svg) => download(name, svg, 'image/svg+xml'),
  });
  dlg.addEventListener('close', () => panel?.dispose(), { once: true }); // free the 3D viewer's graphics
  dlg.showModal();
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
    case 'gcps': return photogram.gcpTableHTML(photogram.resolveGcps(r || {}, S.layers?.[photogram.GCP_LAYER]));
    case 'testpitLog': return tp.logViewHTML({ ...(r || {}), log: v });
    case 'boreholeLog': {
      const us = Array.isArray(v) ? v : [];
      if (!us.length) return '';
      const m = (x) => (x === '' || x == null || isNaN(Number(x)) ? '' : Number(x).toFixed(2));
      const old = us.some((u) => u.samples); // free-text sample notes from before the Samples list
      return `<div class="bh-view"><table class="mini bh-table"><tr><th>Context</th><th>Top (m)</th><th>Base (m)</th><th>Lithology</th><th>Unit</th><th>Description</th><th>Munsell</th><th>Lower contact</th>${old ? '<th>Samples</th>' : ''}</tr>${us
        .map((u) => `<tr><td>${esc(bh.ctxName(u))}</td><td>${m(u.top)}</td><td>${m(u.base)}</td><td>${esc(u.lith)}</td><td>${esc(u.unit)}</td><td>${esc(u.desc)}</td><td>${esc(u.munsell)}</td><td>${esc(u.contact)}</td>${old ? `<td>${esc(u.samples)}</td>` : ''}</tr>`).join('')}</table>
        ${r ? bh.stripLogSVG(r, { prefix: `bhv${String(r.id || '').slice(0, 6)}`, gl: Number.isFinite(Number(r.groundLevel)) && r.groundLevel !== '' ? Number(r.groundLevel) : null }) : ''}</div>`;
    }
    case 'boreholeSamples': {
      const xs = Array.isArray(v) ? v : [];
      if (!xs.length) return '';
      const m = (x) => (x === '' || x == null || isNaN(Number(x)) ? '' : Number(x).toFixed(2));
      return `<table class="mini bh-table"><tr><th>Sample</th><th>Top (m)</th><th>Base (m)</th><th>Type</th><th>Notes</th></tr>${xs
        .map((x) => `<tr><td>S${esc(x.no)}</td><td>${m(x.top)}</td><td>${m(x.base)}</td><td>${esc(x.type)}</td><td>${esc(x.notes)}</td></tr>`).join('')}</table>`;
    }
    case 'staff': return `<table class="mini"><tr><th>Name</th><th>Role</th><th>In</th><th>Out</th></tr>${(v || []).filter((p) => p.name)
      .map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.role)}</td><td>${esc(p.in)}</td><td>${esc(p.out)}</td></tr>`).join('')}</table>`;
    default: break;
  }
  if (f.terms) return termsOf(v).map((t) => `<span class="tag">${esc(t)}</span>`).join(' ');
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
    rows += f.type === 'textarea' || /^borehole|^testpit|^gcps/.test(f.type) || f.wide ? `<dt class="wide">${esc(f.label)}</dt><dd class="wide">${v}</dd>` : `<dt>${esc(f.label)}</dt><dd>${v}</dd>`;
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
  if (!(await okToLeave())) return;
  S.open = { kind: 'record', id };
  showPanel();
  setHash('r', id);
  const def = TYPES[r.type] || { label: r.type, fields: [] };
  const shapes = shapesForRecord(r);
  const related = relatedTo(r);
  const set = !S.client && def.photoSet;
  const pics = S.client || set ? [] : S.files.filter((f) => f.record_id === r.id && /^image\//.test(f.mime || 'image/'));
  const docs = S.client ? [] : S.files.filter((f) => f.record_id === r.id && f.mime === 'application/pdf');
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
        ${r.type === 'context' ? '<button class="btn" id="mx-open">Matrix</button>' : ''}
        ${slotOf(r) ? '<button class="btn" id="slots-3d">Slot in 3D</button>' : ''}
        ${r.type === 'borehole' ? '<button class="btn" id="dm">Deposit model</button><button class="btn" id="dm-3d">3D model</button>' : ''}
        ${editable ? '<button class="btn primary" id="edit">Edit</button>' : ''}
      </div>
      <p class="kicker">${esc(def.label)}</p>
      <h2>${esc(recName(r.type, r))}</h2>
      ${summary ? `<p class="summary">${esc(summary)}</p>` : ''}
      ${r.type === 'hazard' && editable ? '<p class="row wrap shape-tools"><span class="muted small">Redraw on the map as a</span> <button class="btn small" data-redraw="Point">point</button> <button class="btn small" data-redraw="Line">line</button> <button class="btn small" data-redraw="Area">area</button></p>' : ''}
      ${r.type === 'context' && canEdit() ? '<p class="dl-row"><span>Context sheet:</span> <button class="btn small" id="cs-pdf">⬇ PDF</button> <button class="btn small" id="cs-csv">⬇ CSV</button></p>' : ''}
      ${set ? modelPhotosHTML(r) : ''}
      ${todoHTML(r, editable)}
      ${sheetHTML(r)}
      ${docs.length ? `<h3>Documents</h3><ul class="links">${docs.map((f) => `<li><button class="link" data-doc="${esc(f.path)}">📄 ${esc(f.name || 'document.pdf')}</button></li>`).join('')}</ul>` : ''}
      ${pics.length ? `<h3>Photos and drawings</h3><div class="pics" id="pics">${pics.map((f) => `<a class="pic" data-path="${esc(f.path)}" target="_blank" rel="noopener"><span>${esc(f.name || 'picture')}</span></a>`).join('')}</div>` : ''}
      ${shapes.length ? `<h3>On the site plan${shapes[0].via ? ' <span class="muted small">(through its context / intervention: no survey point needed)</span>' : ''}</h3><ul class="links">${shapes.map((s) => `<li><button class="link" data-shape="${esc(s.name)}:${s.i}">${esc(layerTitle(s.name))}${featureLabel(s.name, s.f.props) ? ` · ${esc(featureLabel(s.name, s.f.props))}` : ''}</button></li>`).join('')}</ul>` : ''}
      ${related.length ? `<h3>Linked records</h3><ul class="links">${related.slice(0, 200).map(({ rec, via }) => `<li><button class="link" data-open="${esc(rec.id)}">${esc(recName(rec.type, rec))}</button> <span class="muted">${esc(lowerLabel(TYPES[rec.type].label))}, ${esc(via.toLowerCase())}</span></li>`).join('')}</ul>` : ''}
      ${hist.length ? `<h3>Earlier interpretations</h3><ul class="log">${hist.map((h) => `<li>${esc(h.interpretation || '')}${h.confidence ? ` <span class="muted">(${esc(h.confidence)})</span>` : ''} <span class="muted">${esc([h.by, h.at && whenText(h.at)].filter(Boolean).join(', '))}</span></li>`).join('')}</ul>` : ''}
      ${log.length ? `<details class="history"><summary>Change history (${log.length})</summary><ul class="log">${log.slice(0, 50).map((e) => `
        <li><strong>${esc(whenText(e.at))}</strong> ${esc(e.by || '')}${e.created ? ' · created' : ''}
          ${(e.changes || []).length ? `<ul>${e.changes.map(([k, a, b]) => `<li>${esc(labelOf(r.type, k))}: ${a ? `<del>${esc(a)}</del> → ` : ''}<ins>${esc(b || '(cleared)')}</ins></li>`).join('')}</ul>` : ''}</li>`).join('')}</ul></details>` : ''}
      ${!S.client ? `<p class="muted small">Last saved ${esc(whenText(r.updated))}${r.updatedBy ? ` by ${esc(r.updatedBy)}` : ''}.</p>` : ''}
    </div>`;
  wirePanel();
  if (editable) watchRecord(r);
  $('back').onclick = showSummary;
  if ($('zoom')) $('zoom').onclick = () => zoomToRecord(r, shapes);
  if ($('md-zip')) $('md-zip').onclick = () => working(() => downloadModel(r));
  if ($('cs-pdf')) $('cs-pdf').onclick = () => working(() => sheetsPDF([r]));
  if ($('cs-csv')) $('cs-csv').onclick = () => working(() => saveCSV('context', [r], `context_${r.number}`));
  if ($('mx-open')) $('mx-open').onclick = () => matrixDialog(r.number);
  if ($('slots-3d')) $('slots-3d').onclick = () => slotsDialog(slotOf(r).props.fid);
  if ($('dm')) $('dm').onclick = () => depositDialog(r.transect || null);
  if ($('dm-3d')) $('dm-3d').onclick = () => depositDialog(r.transect || null, 'viewer');
  for (const b of panel().querySelectorAll('[data-redraw]')) b.onclick = () => S.ed.redrawHazard(r, b.dataset.redraw);
  if ($('edit')) $('edit').onclick = () => editRecord(r);
  // A "to finish" item opens the edit form at its box
  panel().querySelectorAll('[data-jump]').forEach((b) => (b.onclick = () => {
    if ($('edit')?.disabled) { toast('This record is locked: someone else is editing it', 'err'); return; }
    editRecord(r);
    const el = panel().querySelector(`[name="${CSS.escape(b.dataset.jump)}"]`);
    if (!el) return;
    el.closest('details')?.setAttribute('open', '');
    el.scrollIntoView({ block: 'center' });
    el.focus({ preventScroll: true });
  }));
  if (pics.length) loadPics(pics);
  panel().querySelectorAll('[data-doc]').forEach((b) => (b.onclick = async () => {
    const tab = window.open('', '_blank');
    const { data, error } = await S.sb.storage.from(BUCKET).createSignedUrl(b.dataset.doc, 3600);
    if (error || !data?.signedUrl) { tab?.close(); return toast('Couldn’t open the document'); }
    if (tab) tab.location = data.signedUrl; else window.open(data.signedUrl, '_blank');
  }));
  if (zoom) zoomToRecord(r, shapes, true);
  markInList(id);
}

// ---------- photogrammetry models: the photos and control points, handed over as a ZIP ----------
const modelFiles = (r) => S.files.filter((f) => f.record_id === r.id && /^image\//.test(f.mime || 'image/'));
function modelPhotosHTML(r) {
  const here = modelFiles(r).length, want = Math.max(here, Number(r.photoCount) || 0);
  const pts = photogram.resolveGcps(r, S.layers?.[photogram.GCP_LAYER]), ok = pts.filter(photogram.gcpReady).length;
  return `<div class="model-box">
    <p><strong>${here} photo${here === 1 ? '' : 's'}</strong>${want > here ? ` <span class="gcp-bad">of ${want}: ${want - here} still to come from a phone</span>` : ''}<br>
      <strong>${ok} of ${pts.length} control point${pts.length === 1 ? '' : 's'}</strong> with coordinates</p>
    <button class="btn primary" id="md-zip" ${here || ok ? '' : 'disabled'}>⬇ Photos and GCPs (ZIP)</button>
    <p class="muted small">Full-size photos, the control points as a CSV, the form’s details and notes for Metashape and WebODM. To add photos from a camera card, open this model in the app on a computer.</p></div>`;
}
/** Fetch the model's photos (the list and survey points afresh, as phones may have added some) and save the ZIP. */
async function downloadModel(r) {
  busy(true, 'Checking for new photos…');
  const { data, error } = await S.sb.from('fw_files').select('id,record_id,path,name,mime').eq('record_id', r.id).eq('deleted', false).order('name');
  if (error) throw error;
  S.files = [...S.files.filter((f) => f.record_id !== r.id), ...data];
  await reloadLayers();
  const project = await fullProject();
  const out = await modelPack(project, r, { files: modelFiles(r), layers: S.layers,
    blob: async (f) => { const { data: b, error: e } = await S.sb.storage.from(BUCKET).download(f.path); if (e) throw e; return b; },
    onProgress: (i, n) => busy(true, `Fetching photo ${i} of ${n}…`) });
  if (!out.photos && !out.ready) throw new Error('there are no photos or control points to download yet');
  download(out.name, out.blob);
  if (S.open?.id === r.id) openRecord(r.id, false);
  const lost = out.missing.length + out.waiting;
  toast(lost ? `Saved with ${out.photos} photos, but ${lost} ${lost === 1 ? 'is' : 'are'} missing: see README.txt in the ZIP` : `Saved: ${out.photos} photos and ${out.ready} control points`, lost ? 'err' : '');
}

// What a record still lacks (the same prompts the phones give): team only
const todoOf = (r) => { try { return S.client ? [] : checkList(r.type, r); } catch { return []; } };
function todoHTML(r, editable) {
  const items = todoOf(r);
  if (!items.length) return '';
  const fieldKeys = new Set((TYPES[r.type]?.fields || []).map((f) => f.key));
  return `<details class="todo-box"><summary><span class="todo-dot" aria-hidden="true">●</span> <strong>To finish (${items.length}):</strong> ${esc(items.map((x) => x.short).join(', '))}</summary>
    <ul>${items.map((x) => `<li>${editable && x.key && fieldKeys.has(x.key)
      ? `<button type="button" class="link" data-jump="${esc(x.key)}">${esc(x.text)} ›</button>` : esc(x.text)}</li>`).join('')}</ul>
    <p class="muted small">Prompts, not rules: leave any that don’t apply.${editable ? ' Click one to edit that box.' : ''}</p></details>`;
}

function markInList(id) {
  for (const b of $('reg-list').querySelectorAll('[data-open]')) {
    const on = b.dataset.open === id;
    b.classList.toggle('on', on);
    if (on) b.scrollIntoView({ block: 'nearest' });
  }
}

function zoomToRecord(r, shapes, quiet = false) {
  // A context, or a record placed by one: go to the context's label, else the slot, else whatever there is
  const on = r.type === 'context' || shapes[0]?.via ? mapLayers(shapes.map((s) => s.name)) : null;
  const geoms = shapes.filter((s) => !on || on.includes(s.name)).map((s) => s.f.geom);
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
async function openShape(name, i) {
  const f = S.layers[name]?.[i];
  if (!f) return;
  if (!(await okToLeave())) return;
  S.open = { kind: 'shape', name, i };
  showPanel();
  setHash();
  const form = S.forms[name];
  const alias = (c) => form?.columns?.find((x) => x.name === c)?.alias || c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
  const optLabel = (c, v) => form?.columns?.find((x) => x.name === c)?.options?.find((o) => o.value === String(v))?.label || v;
  const props = f.props || {};
  const label = featureLabel(name, props);
  const links = recordsForShape(props);
  const rows = Object.entries(props).filter(([k, v]) => !NOT_SHOWN.has(k) && v !== '' && v != null && !(S.client && ['edited_by', 'edited_at'].includes(k)))
    .map(([k, v]) => `<dt>${esc(alias(k))}</dt><dd>${esc(/_at$/.test(k) ? whenText(v) : optLabel(k, v))}</dd>`).join('');
  const editable = canEdit() && name !== SLOPE_LAYER && form?.columns?.some((c) => c.edit);
  panel().innerHTML = `
    <div class="sheet">
      <div class="sheet-top">
        <button class="link" id="back">← Project summary</button><span class="spacer"></span>
        <button class="btn" id="zoom">Show on map</button>
        ${name === 'borehole_transects' || name === 'boreholes' ? '<button class="btn" id="dm">Deposit model</button><button class="btn" id="dm-3d">3D model</button>' : ''}
        ${name === 'excavated_slots' && slotNo(f) ? '<button class="btn" id="slots-3d">Slot in 3D</button>' : ''}
        ${editable ? '<button class="btn primary" id="edit">Edit details</button>' : ''}
      </div>
      ${name === SLOPE_LAYER ? '<p class="muted small">Worked out from the top and base of slope lines: change those and it is redrawn.</p>' : ''}
      ${canEdit() && isSupervisor() && name !== SLOPE_LAYER ? '<p class="row wrap shape-tools"><button class="btn small" id="reshape">✎ Change outline</button> <button class="btn small danger" id="del-shape">Delete</button></p>' : ''}
      <p class="kicker">${esc(layerTitle(name))}</p>
      <h2>${esc(label || layerTitle(name))}</h2>
      ${name === SLOPE_LAYER ? '' : measureText(f.geom)}
      ${links.length ? `<h3>Records</h3><ul class="links">${links.map((l) => l.list
        ? (l.list.length ? `<li>${esc(l.title)}: ${l.list.map((c) => `<button class="link" data-open="${esc(c.id)}">${esc(recName(l.type, c))}</button>${(() => { try { const s = TYPES[l.type].summary?.(c); return s ? ` <span class="muted">${esc(s)}</span>` : ''; } catch { return ''; } })()}`).join(', ')}</li>`
          : `<li>${esc(TYPES[l.type].label)}, ${esc(l.value)} <span class="muted">(not recorded in the app yet)</span></li>`)
        : `<li>${l.rec ? `<button class="link" data-open="${esc(l.rec.id)}">${esc(recName(l.type, l.rec))}</button> <span class="muted">${esc(lowerLabel(TYPES[l.type].label))}${(() => { try { const s = TYPES[l.type].summary?.(l.rec); return s ? ': ' + esc(s) : ''; } catch { return ''; } })()}</span>`
          : `${esc(TYPES[l.type]?.label || l.type)} ${esc(l.value)} <span class="muted">(not recorded in the app yet)</span>`}</li>`).join('')}</ul>` : ''}
      <h3>Details</h3>
      ${rows ? `<dl class="facts">${rows}</dl>` : '<p class="muted">No details filled in.</p>'}
    </div>`;
  wirePanel();
  $('back').onclick = showSummary;
  $('zoom').onclick = () => highlightGeom([f.geom]);
  if ($('slots-3d')) $('slots-3d').onclick = () => slotsDialog(props.fid);
  if ($('dm')) $('dm').onclick = () => depositDialog(name === 'borehole_transects' ? props.fid : null);
  if ($('dm-3d')) $('dm-3d').onclick = () => depositDialog(name === 'borehole_transects' ? props.fid : null, 'viewer');
  if ($('edit')) $('edit').onclick = () => editShape(name, i);
  if ($('reshape')) $('reshape').onclick = () => S.ed.reshape(name, i);
  if ($('del-shape')) $('del-shape').onclick = () => S.ed.removeShape(name, i);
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
function inputFor(f, v, rec = {}) {
  const id = `f-${f.key}`;
  const common = `id="${id}" name="${esc(f.key)}"`;
  const list = f.list && VOCAB[f.list] ? ` list="dl-${esc(f.list)}"` : '';
  switch (f.type) {
    case 'textarea': return `<textarea ${common} rows="${f.rows || 4}">${esc(v ?? '')}</textarea>`;
    case 'boreholeLog': return bh.logFieldHTML(f, v);
    case 'testpitLog': return tp.logFieldHTML(f, v);
    case 'gcps': return photogram.gcpFieldHTML(f, v);
    case 'boreholeSamples': return bh.samplesFieldHTML(f, v);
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
      const base = (f.optionsFor ? f.optionsFor(rec) : f.options) || [];
      const opts = [...base, ...[...have].filter((x) => !base.includes(x))];
      return `<div class="tagpick" ${common}>${opts.map((o) => `<label><input type="checkbox" value="${esc(o)}" ${have.has(o) ? 'checked' : ''}> ${esc(o)}</label>`).join('')}</div>`;
    }
    case 'ref': {
      const opts = S.records.filter((r) => r.type === f.refType).sort((a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true }));
      return `<input ${common} value="${esc(v ?? '')}" list="dl-ref-${esc(f.refType)}">
        <datalist id="dl-ref-${esc(f.refType)}">${opts.map((r) => `<option value="${esc(r.number)}">${esc(recName(f.refType, r))}</option>`).join('')}</datalist>`;
    }
    default: return f.terms ? termsFieldHTML(f, v, id, `dl-${f.list}`) : `<input ${common} value="${esc(v ?? '')}"${list}>`;
  }
}
const READ_ONLY = new Set(['gps', 'sketch', 'staff', 'track']);

/**
 * The edit form. opts.draft: start from these values instead of the record's (after a clash,
 * their version with your changes on top); opts.notice: a message at the top; opts.mine: the
 * boxes you had changed, marked so you can check them.
 */
// ---------- one person at a time (js/locks.js) ----------
let recLock = null, lockGone = null;
// Let go of the last lock before asking for another, so it isn't mistaken for someone else's
function newLock(el, id, opts) {
  if (recLock) endLock();
  const wait = lockGone && Promise.race([lockGone, new Promise((r) => setTimeout(r, 3000))]);
  recLock = { el, watch: watchLock(S.sb, id, { ...opts, after: wait }) };
  if (!newLock.seen) { // the panel moves on in many ways: whichever it is, the lock goes with the form
    newLock.seen = new MutationObserver(() => { if (recLock && !recLock.el.isConnected) endLock(); });
    newLock.seen.observe(panel(), { childList: true });
  }
  return recLock.watch;
}
window.addEventListener('pagehide', () => recLock?.watch.leaving(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY));
window.addEventListener('online', () => sweepLocks(S.sb).catch(() => {}));
function endLock() { lockGone = recLock.watch.stop(); recLock = null; }

/** Fetch the record as it is now. */
async function freshen(r) {
  const { data } = await S.sb.from('fw_records').select('id,type,number,data,updated_at,easting,northing').eq('id', r.id).maybeSingle();
  if (!data) return;
  Object.keys(r).forEach((k) => delete r[k]);
  Object.assign(r, fromRow(data));
}

/** Reading a record: say so if someone is editing it, and hold back the Edit button. */
function watchRecord(r) {
  const page = panel().querySelector('.sheet'), $edit = $('edit');
  let $n = null;
  newLock(page, r.id, { peek: true,
    onLocked: (s) => {
      $edit.disabled = true;
      if (!$n) { $n = document.createElement('div'); $n.className = 'notice'; $n.setAttribute('role', 'status'); page.querySelector('.sheet-top').after($n); }
      $n.innerHTML = lockText(s, { page: true });
      const b = $n.querySelector('[data-lock-mine]');
      if (b) b.onclick = () => editRecord(r);
    },
    onFree: async () => { await freshen(r); if (page.isConnected) openRecord(r.id, false); },
  });
}

/** Editing a record: hold its lock while the form is open. */
function holdRecord(r, form, draft, opts) {
  const $n = document.createElement('div');
  const again = async () => {
    if (!form.isConnected) return;
    if (S.dirty) editRecord(r, { ...opts, draft: draft() }); // a newer version is caught on saving
    else { await freshen(r); if (form.isConnected) editRecord(r); }
  };
  const watch = newLock(form, r.id, {
    onLocked: (s) => {
      if (!$n.isConnected) {
        $n.className = 'notice';
        $n.setAttribute('role', 'alert');
        form.querySelector('.sheet-top').after($n);
        freeze(form, '#cancel, #cancel2, .notice *');
        if (S.dirty) toast(`Locked: ${s.self ? 'open on your other device' : `${s.name} is editing this record`}`, 'err');
      }
      $n.innerHTML = lockText(s, { unsaved: S.dirty });
      const b = $n.querySelector('[data-lock-mine]');
      if (b) b.onclick = () => watch.takeMine();
    },
    onFree: async () => { await again(); toast('Unlocked: you can edit this record now'); },
    onMine: (s) => { if (!S.dirty && s.updated && Date.parse(s.updated) > Date.parse(r._rowUpdated)) again(); },
  });
}

function editRecord(r, opts = {}) {
  const def = TYPES[r.type];
  const draft = opts.draft || { ...r };
  const mine = opts.mine || new Set();
  const lists = [...new Set(def.fields.filter((f) => f.list && VOCAB[f.list]).map((f) => f.list))];
  const render = () => {
    let sec = '';
    const html = def.fields.filter((f) => !f.hidden).map((f) => {
      const shown = !f.showIf || safeShow(f, draft);
      const head = f.section && f.section !== sec ? ((sec = f.section), `<h3 class="wide">${esc(sec)}</h3>`) : '';
      const ro = READ_ONLY.has(f.type);
      return `${head}<div class="field${f.wide || f.type === 'textarea' || f.type === 'tags' || /^borehole|^testpit|^gcps/.test(f.type) ? ' wide' : ''}${mine.has(f.key) ? ' mine' : ''}" data-key="${esc(f.key)}" ${shown ? '' : 'hidden'}>
        <label for="f-${esc(f.key)}">${esc(f.label)}${f.required ? ' *' : ''}</label>
        ${ro ? `<div class="ro">${display(f, draft[f.key], draft) || '<span class="muted">—</span>'} <span class="muted small">(change this on the phone)</span></div>` : inputFor(f, draft[f.key], draft)}
        ${f.hint && !ro ? `<small>${esc(f.hint)}</small>` : ''}
        ${opts.theirs?.[f.key] != null ? `<small class="theirs">Their version: ${esc(opts.theirs[f.key]) || '(empty)'}</small>` : ''}</div>`;
    }).join('');
    panel().innerHTML = `
      <form class="sheet edit" id="edit-form" novalidate>
        <div class="sheet-top">
          <button type="button" class="link" id="cancel">← Cancel</button><span class="spacer"></span>
          <button class="btn primary">Save</button>
        </div>
        <p class="kicker">Editing · ${esc(def.label)}</p>
        <h2>${esc(recName(r.type, r))}</h2>
        ${opts.notice ? `<div class="notice" role="alert">${opts.notice}</div>` : ''}
        <div id="stale" class="notice err" role="alert" hidden></div>
        <p class="muted small">The number can only be changed on the phone, where the app also renumbers everything linked to it.${r.type === 'context' ? ' Relationships too.' : ''}</p>
        <div class="grid">${html}</div>
        ${lists.map((l) => `<datalist id="dl-${esc(l)}">${VOCAB[l].map(([t]) => `<option value="${esc(t)}">`).join('')}</datalist>`).join('')}
        <div class="actions"><button class="btn primary">Save</button> <button type="button" class="btn" id="cancel2">Cancel</button></div>
      </form>`;
    const form = $('edit-form');
    if (def.fields.some((f) => f.type === 'boreholeLog')) {
      bh.logEditor(form, {
        unitNames: S.records.filter((x) => x.type === r.type).flatMap((x) => (Array.isArray(x.log) ? x.log : []).map((u) => String(u.unit || '').trim())).filter(Boolean),
        taken: bh.contextNumbersIn(S.records.filter((x) => x.type === r.type), r.id), sameAs: bh.sameAsIn(S.records.filter((x) => x.type === r.type), r.id),
        get: () => ({ groundLevel: form.elements.groundLevel?.value, finalDepth: form.elements.finalDepth?.value, waterStrike: form.elements.waterStrike?.value, samples: jsonOf(form.elements.samples) }),
      });
      bh.samplesEditor(form, { log: () => jsonOf(form.elements.log), taken: bh.sampleNumbersIn(S.records.filter((x) => x.type === r.type), r.id) });
    }
    if (def.fields.some((f) => f.type === 'testpitLog')) {
      tp.logEditor(form, { taken: tp.contextNumbersIn(S.records.filter((x) => x.type === r.type), r.id), pitNo: () => r.number, site: S.project?.siteCode || '', get: () => ({ finalDepth: form.elements.finalDepth?.value, date: form.elements.date?.value }) });
    }
    if (def.fields.some((f) => f.type === 'gcps')) photogram.attachGcps(form, { number: () => r.number, feats: S.layers?.[photogram.GCP_LAYER], saved: r });
    followContexts(form, r.type, S.records.filter((x) => x.type === 'context'));
    S.dirty = !!opts.draft;
    form.oninput = form.onchange = () => {
      S.dirty = true;
      readInto(form, def, draft);
      for (const el of form.querySelectorAll('.field[data-key]')) {
        const f = def.fields.find((x) => x.key === el.dataset.key);
        if (f?.showIf) el.hidden = !safeShow(f, draft);
      }
    };
    $('cancel').onclick = $('cancel2').onclick = () => { S.dirty = false; openRecord(r.id, false); };
    form.onsubmit = (e) => { e.preventDefault(); readInto(form, def, draft); saveRecord(r, draft, form); };
    holdRecord(r, form, () => draft, opts);
    form.querySelector('.field.mine input, .field.mine select, .field.mine textarea')?.scrollIntoView({ block: 'center' });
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
    else if (f.type === 'boreholeLog' || f.type === 'boreholeSamples' || f.type === 'testpitLog' || f.type === 'gcps') { try { rec[f.key] = JSON.parse(el.value || '[]'); } catch { /* keep what was there */ } }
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
  if (!logChanges(original.type, original, rec, by)) { S.dirty = false; toast('Nothing has changed.'); openRecord(original.id, false); return; }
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
  if (!saved?.length) { staleSave(original, draft, form); return; }
  S.dirty = false;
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
  if (original.type === 'context') await followersFrom(before, original);
  openRecord(original.id, false);
  drawRegister();
}

// A context's intervention changed: the database has moved its bulk finds, drawings and models too, so fetch those
async function followersFrom(before, after) {
  const ids = ivnFollowers(before, after, S.records).map(({ rec }) => rec.id);
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await S.sb.from('fw_records').select('id,type,number,data,updated_at,easting,northing').in('id', ids.slice(i, i + 100));
    for (const row of data || []) {
      const rec = S.byId.get(row.id);
      if (!rec) continue;
      Object.keys(rec).forEach((k) => delete rec[k]);
      Object.assign(rec, fromRow(row));
    }
  }
}

/**
 * Someone else saved this record after it was opened here. Say so in the form (the typed
 * changes stay in the boxes), and offer to fetch their version with these changes put back on top.
 */
function staleSave(original, draft, form) {
  const box = form.querySelector('#stale');
  box.innerHTML = `<p><strong>Not saved: someone else changed this record since you opened it.</strong>
    Your changes are still in the boxes below.</p>
    <button type="button" class="btn" id="stale-load">↻ Get their version and keep my changes</button>`;
  box.hidden = false;
  box.scrollIntoView({ block: 'nearest' });
  toast('Not saved: someone else changed this record. See the message in the form.', 'err');
  $('stale-load').onclick = async (e) => {
    e.target.disabled = true;
    const { data, error } = await S.sb.from('fw_records').select('id,type,number,data,updated_at,easting,northing').eq('id', original.id).maybeSingle();
    if (error || !data) { e.target.disabled = false; toast(`Couldn’t fetch it: ${error?.message || 'the record has been deleted'}`, 'err'); return; }
    const def = TYPES[original.type];
    const norm = (v) => (Array.isArray(v) ? v.map((x) => (x && typeof x === 'object' ? JSON.stringify(x) : x)).join('; ') : v === false ? '' : String(v ?? ''));
    const same = (x, y) => norm(x) === norm(y);
    const fresh = fromRow(data);
    const mine = new Set(), theirs = {};
    for (const f of def.fields) {
      if (f.hidden || READ_ONLY.has(f.type) || same(draft[f.key], original[f.key])) continue;
      mine.add(f.key);
      // both changed the same box: show what theirs says under it
      if (!same(fresh[f.key], original[f.key]) && !same(fresh[f.key], draft[f.key])) theirs[f.key] = norm(fresh[f.key]);
    }
    const next = { ...fresh };
    for (const k of mine) next[k] = draft[k];
    Object.keys(original).forEach((k) => delete original[k]);
    Object.assign(original, fresh);
    const n = Object.keys(theirs).length;
    editRecord(original, { draft: next, mine, theirs,
      notice: `Their version is loaded, with your ${mine.size} change${mine.size === 1 ? '' : 's'} put back on top (marked in yellow).${n ? ` You both changed ${n} box${n === 1 ? '' : 'es'}: their wording is shown under ${n === 1 ? 'it' : 'each'}.` : ''} Check, then Save.` });
    drawRegister();
  };
}

async function reloadLayers() {
  const { data } = await S.sb.rpc('fw_site_layers', { p_site_code: S.project.siteCode });
  if (data) { S.layers = data; drawMap(false); drawLayerList(); }
}

// The database redraws the worked-out hachures when a slope line changes: fetch them
async function slopesChanged(name) {
  if (name !== 'break_of_slope') return;
  const site = S.project.siteCode;
  const { data } = await S.sb.rpc('fw_site_layers', { p_site_code: site });
  if (!data || S.project?.siteCode !== site) return;
  S.layers[SLOPE_LAYER] = data[SLOPE_LAYER] || [];
  drawMap(false); drawLayerList();
}

// ---------- editing a shape's details (team) ----------
// opts.geom: a shape just drawn (supervisors): fill in its details, then it is saved (webgis-edit.js)
function editShape(name, i, opts = {}) {
  const isNew = !!opts.geom;
  // Hachures are drawn many at a time: a new one starts with the type and length of the last
  const again = isNew && name === HACHURE_LAYER;
  const f = isNew ? { props: {}, geom: opts.geom } : S.layers[name][i];
  if (again) f.props = { hachure_type: 'Single hachure', ...S.lastHachure };
  const form = S.forms[name];
  const cols = form.columns.filter((c) => c.edit);
  const val = (c) => f.props?.[c.name] ?? '';
  panel().innerHTML = `
    <form class="sheet edit" id="shape-form">
      <div class="sheet-top"><button type="button" class="link" id="cancel">← Cancel</button><span class="spacer"></span><button class="btn primary">Save</button></div>
      <p class="kicker">${isNew ? 'New shape' : 'Editing'} · ${esc(layerTitle(name))}</p>
      <h2>${isNew ? 'Its details' : esc(featureLabel(name, f.props) || layerTitle(name))}</h2>
      <p class="muted small">${isNew ? 'Fill in what you know (the number links it to the app’s records), then Save: it goes into the layer for QGIS and QField too.'
        : isSupervisor() ? 'Change the outline with ✎ Change outline on the shape.' : 'Change the shape itself in QGIS or QField.'}</p>
      <div class="grid">${cols.map((c) => `<div class="field${c.type === 'text' && !c.options ? ' wide' : ''}">
        <label for="g-${esc(c.name)}">${esc(c.alias || c.name.replace(/_/g, ' '))}</label>
        ${c.options?.length
          ? `<select id="g-${esc(c.name)}" name="${esc(c.name)}"><option value=""></option>${c.options.map((o) => `<option value="${esc(o.value)}" ${String(val(c)) === o.value ? 'selected' : ''}>${esc(o.label || o.value)}</option>`).join('')}</select>`
          : c.type === 'boolean' ? `<select id="g-${esc(c.name)}" name="${esc(c.name)}"><option value=""></option><option value="true" ${val(c) === true ? 'selected' : ''}>Yes</option><option value="false" ${val(c) === false ? 'selected' : ''}>No</option></select>`
          : `<input id="g-${esc(c.name)}" name="${esc(c.name)}" type="${c.type === 'number' ? 'number' : c.type === 'date' ? 'date' : 'text'}" step="any" value="${esc(c.type === 'date' ? String(val(c)).slice(0, 10) : val(c))}">`}
      </div>`).join('')}</div>
      <div class="actions"><button class="btn primary">Save</button>${again ? ' <button class="btn" name="another" value="1">Save and draw another</button>' : ''} <button type="button" class="btn" id="cancel2">Cancel</button></div>
    </form>`;
  S.dirty = false;
  $('shape-form').oninput = $('shape-form').onchange = () => { S.dirty = true; };
  $('cancel').onclick = $('cancel2').onclick = () => { S.dirty = false; if (isNew) { opts.onDone?.(); S.ed.openEditPanel(); } else openShape(name, i); };
  $('shape-form').onsubmit = async (e) => {
    e.preventDefault();
    const changes = {};
    for (const c of cols) {
      const el = e.target.elements[c.name];
      let v = el.value.trim();
      v = v === '' ? null : c.type === 'number' ? Number(v) : c.type === 'boolean' ? v === 'true' : v;
      const old = f.props?.[c.name] ?? null;
      if (isNew ? v !== null : String(old ?? '') !== String(v ?? '')) changes[c.name] = v;
    }
    if (isNew) {
      try {
        const at = await S.ed.saveNewShape(name, f.geom, changes);
        S.dirty = false;
        toast('Shape added: QGIS and QField see it now');
        drawMap(false); drawLayerList();
        if (again) S.lastHachure = { hachure_type: changes.hachure_type, length_m: changes.length_m };
        if (again && e.submitter?.name === 'another') S.ed.drawNewShape(name);
        else openShape(name, at);
      } catch (err) { toast(`Not saved: ${err.message}`, 'err'); }
      return;
    }
    if (!Object.keys(changes).length) { S.dirty = false; toast('Nothing has changed.'); openShape(name, i); return; }
    const key = f.props?.[form.key || 'fid'];
    const { data, error } = await S.sb.rpc('fw_update_gis_feature', { p_site_code: S.project.siteCode, p_layer: name, p_key: String(key), p_changes: changes });
    if (error) { toast(`Not saved: ${error.message}`, 'err'); return; }
    f.props = data;
    S.dirty = false;
    toast('Saved');
    slopesChanged(name);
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
  const opt = (t) => `<option value="${esc(t)}">${esc(TYPES[t].plural)} (${S.records.filter((r) => r.type === t).length})</option>`;
  const hs = types.filter((t) => TYPES[t].group === 'safety');
  // Health and safety in a group of its own at the bottom of the list
  $('reg').innerHTML = types.filter((t) => !hs.includes(t)).map(opt).join('')
    + (hs.length ? `<optgroup label="Health & safety">${hs.map(opt).join('')}</optgroup>` : '')
    || '<option value="">No records yet</option>';
  if (types.includes(cur)) $('reg').value = cur;
  drawRegister();
}

function drawRegister() {
  const type = $('reg').value;
  const def = TYPES[type];
  const q = $('reg-filter').value.trim().toLowerCase();
  if (!def) { $('reg-list').innerHTML = ''; $('reg-dl').hidden = true; return; }
  const sum = (r) => { try { return def.summary?.(r) || ''; } catch { return ''; } };
  let list = S.records.filter((r) => r.type === type);
  list = def.sort ? list.sort(def.sort) : list.sort((a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true }));
  if (q) list = list.filter((r) => `${recName(type, r)} ${sum(r)} ${r.description || ''} ${r.interpretation || ''}`.toLowerCase().includes(q));
  const todo = new Map(list.map((r) => [r.id, todoOf(r)]).filter(([, l]) => l.length));
  if (!todo.size) S.todoOnly = false;
  if (S.todoOnly) list = list.filter((r) => todo.has(r.id));
  $('reg-todo').hidden = !todo.size;
  $('reg-todo').innerHTML = todo.size ? `<button type="button" class="btn small" id="todo-only" aria-pressed="${!!S.todoOnly}"><span class="todo-dot" aria-hidden="true">●</span>
    ${S.todoOnly ? `Showing the ${todo.size} to finish · show all` : `${todo.size} ${esc((todo.size === 1 ? def.label : def.plural).toLowerCase())} to finish`}</button>` : '';
  drawDownloads(type, list, !!q || !!S.todoOnly);
  if ($('todo-only')) $('todo-only').onclick = () => { S.todoOnly = !S.todoOnly; drawRegister(); };
  $('reg-list').innerHTML = list.slice(0, 1000).map((r) => `<li><button data-open="${esc(r.id)}" class="${S.open?.id === r.id ? 'on' : ''}">
      <strong>${esc(recName(type, r))}${todo.has(r.id) ? ' <span class="todo-dot" aria-hidden="true">●</span>' : ''}</strong><span>${esc(sum(r))}</span>
      ${todo.has(r.id) ? `<span class="todo-what">To finish: ${esc(todo.get(r.id).map((x) => x.short).join(', '))}</span>` : ''}</button></li>`).join('') || '<li class="muted pad">None match.</li>';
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

const contextSheet = (c) => `${archiveSafe(c.html)}
    ${c.matrix ? `<div class="mx"><h3>Harris matrix: intervention ${esc(c.intervention)} (context ${esc(c.number)} in black)</h3>${c.matrix}</div>` : ''}`;

function contextSheetsDoc(sheets) {
  const site = S.project.siteCode || '';
  const body = sheets.map((c) => `<section class="page">${contextSheet(c)}</section>`).join('\n');
  return printDoc(`${site} context sheets`, body);
}

function matricesDoc(matrices) {
  const site = S.project.siteCode || '';
  return printDoc(`${site} Harris matrices`, matrices.map((m) => `<section class="page"><h1>${esc(site)}: Harris matrix</h1>
    <h2>${m.intervention ? `Intervention ${esc(m.intervention)}` : 'Contexts not in an intervention'} <span class="muted">(${m.contexts} context${m.contexts === 1 ? '' : 's'})</span></h2>
    <div class="mx">${m.svg}</div></section>`).join('\n'));
}

/** The sheets the database draws: every context, or just the numbers given */
async function fetchSheets(numbers = null) {
  const { data, error } = await S.sb.rpc('fw_archive_sheets', { p_project: S.project.id, ...(numbers ? { p_numbers: numbers } : {}) });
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

// ---------- register and context sheet downloads (team) ----------
// Under the register list: the records listed, as a spreadsheet (CSV, every column) or a register to
// print (PDF, main columns), and for contexts all their sheets in one PDF. On an open context: its own.

// The main columns of each printed register; one not listed here prints its first filled-in columns
const PDF_COLUMNS = {
  trench: 'number trenchType length width depthMax orientation natural description dateOpened backfilled recorder',
  context: 'number contextType trench area intervention description interpretation relationships recorder date',
  intervention: 'number feature monumentType interventionType trench percentExcavated description recorder date',
  find: 'number context material objectType count period levelZ description bagged recorder date',
  bulk: 'context intervention material count weight bags period bagged description recorder date',
  sample: 'number context sampleType purpose volume containers percentOfDeposit levelZ description recorder date',
  photo: 'number camera subject contexts facing scales recorder date',
  sheet: 'number sheetSize description recorder date',
  drawing: 'number drawingType scale sheet intervention contexts description recorder date',
  photomodel: 'number subject contexts intervention trench description gcps photoCount camera stage recorder date',
  fieldwalk: 'number findType quantity description grid_ref area walk recorder date',
  detect: 'number findType material quantity period description grid_ref depth treasure pasId recorder date',
  borehole: 'number method transect grid_ref groundLevel finalDepth termination waterStrike notes recorder date',
  testpit: 'number grid_ref length width groundLevel finalDepth stopped log recorder date',
};
const COLUMN_NAMES = { number: 'No.', grid_ref: 'Grid reference', gps_accuracy_m: 'GPS accuracy (m)', gps_time: 'GPS time', length_m: 'Length (m)', look_width_m: 'Width searched (m)' };
const columnName = (type, k) => (type !== 'staff' && k !== 'number' && TYPES[type].fields.find((f) => f.key === k)?.label) || COLUMN_NAMES[k] || k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** Run a download with the "busy" note showing; say so if it fails */
async function working(job) {
  if (S.making) return;
  S.making = true;
  busy(true, 'Making the file…');
  try { await job(); } catch (err) { toast(`Couldn’t make the file: ${err.message || err}`, 'err'); } finally { S.making = false; busy(false); }
}
const pdfFoot = (what) => `${S.project.siteCode || ''} · ${what} · OpenTrowel ${new Date().toLocaleDateString('en-GB')}`;
const pdfProgress = (n, of) => { if (of > 5) busy(true, `Making the PDF: ${n} of ${of}…`); };

function drawDownloads(type, list, some) {
  const el = $('reg-dl');
  el.hidden = !canEdit() || !list.length;
  if (el.hidden) return;
  const n = some ? `the ${list.length} listed` : `all ${list.length}`;
  el.innerHTML = `<p class="dl-row"><span>Register (${n})</span> <button type="button" class="btn small" id="reg-csv" title="A spreadsheet with every column">⬇ CSV</button> <button type="button" class="btn small" id="reg-pdf" title="A register to print, with the main columns">⬇ PDF</button></p>
    ${type === 'context' ? `<p class="dl-row"><span>Context sheets (${n})</span> <button type="button" class="btn small" id="sheets-pdf" title="Every sheet in one PDF, each starting on a new page">⬇ PDF</button></p>` : ''}`;
  const plural = safeName(TYPES[type].plural.toLowerCase());
  $('reg-csv').onclick = () => working(() => saveCSV(type, list, `${plural}_register`));
  $('reg-pdf').onclick = () => working(() => registerPDF(type, list, some));
  if ($('sheets-pdf')) $('sheets-pdf').onclick = () => working(() => sheetsPDF(list));
}

async function saveCSV(type, records, name) {
  download(`${safeName(S.project.siteCode)}_${safeName(name)}.csv`, `\ufeff${await registerCSV(S.project, type, records, webSource())}`, 'text/csv');
}

async function registerPDF(type, records, some) {
  const def = TYPES[type];
  const { cols, rows } = type === 'staff' ? staffRows(records) : await registerRows(S.project, type, records, webSource());
  const filled = (k) => rows.some((r) => !isEmpty(r[k]));
  const all = cols.filter((k) => k !== 'updated' && filled(k));
  const main = PDF_COLUMNS[type]?.split(' ').filter((k) => cols.includes(k));
  const show = type === 'staff' ? cols : main || all.slice(0, 11);
  const cell = (v) => (v === true ? 'Yes' : isEmpty(v) ? '' : typeof v === 'object' ? (Array.isArray(v) ? v.filter((x) => typeof x !== 'object').join(', ') : '') : /^\d{4}-\d\d-\d\d$/.test(v) ? String(v).split('-').reverse().join('/') : String(v));
  const short = (k) => rows.every((r) => cell(r[k]).length <= 12);
  const nw = new Map(show.map((k) => [k, short(k) ? ' class="nw"' : '']));
  const left = all.filter((k) => !show.includes(k)).length;
  const html = `<h1>${esc(S.project.siteCode)}: ${esc(def.plural)} register</h1>
    <p class="muted">${esc(S.project.name || '')}${S.project.name ? ' · ' : ''}${records.length} record${records.length === 1 ? '' : 's'}${some ? ' (part of the register)' : ''}${left ? ' · main columns only: the CSV download has them all' : ''}</p>
    <table class="reg"><thead><tr>${show.map((k) => `<th>${esc(columnName(type, k))}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${show.map((k) => `<td${nw.get(k)}>${esc(cell(r[k]))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const title = `${S.project.siteCode || ''} ${def.plural} register`;
  const pdf = await makePDF({ title, sections: [html], landscape: true, foot: pdfFoot(`${def.plural} register`) });
  download(`${safeName(S.project.siteCode)}_${safeName(def.plural.toLowerCase())}_register.pdf`, pdf);
}

async function sheetsPDF(records) {
  const { sheets } = await fetchSheets(records.map((r) => String(r.number)));
  if (!sheets.length) throw new Error('no context sheets found. Try Refresh');
  const one = records.length === 1;
  const what = one ? `Context ${records[0].number}` : 'Context sheets';
  const pdf = await makePDF({ title: `${S.project.siteCode || ''} ${what}`, sections: sheets.map(contextSheet), foot: pdfFoot(what), onProgress: pdfProgress });
  download(`${safeName(S.project.siteCode)}_${one ? `context_${safeName(records[0].number)}` : 'context_sheets'}.pdf`, pdf);
}

// ---------- Harris matrix ----------
// The whole site's matrix, as on the phone: look only (boxes are moved on the phone). A number
// opens its record. Clients see the matrix and dates, not the team's checks.
async function matrixDialog(current = '') {
  const dlg = $('mx-dlg'), of = (...t) => S.records.filter((r) => t.includes(r.type));
  const contexts = of('context'), matrix = checkMatrix(contexts);
  const dating = spotDates(matrix, contexts, of('find', 'bulk'));
  if (S.client) dating.flags = [];
  const interventions = new Map(of('intervention').map((r) => [bare(r.number), r]));
  const byNo = new Map(contexts.map((c) => [String(c.number), c]));
  const link = (n) => (byNo.has(n) ? `<button class="link" data-open="${esc(byNo.get(n).id)}">${esc(n)}</button>` : esc(n));
  const laneOf = laneOfContext(contexts), { cycles, conflicts, missing, isolated, levels } = matrix;
  const canGroup = levels.some((row) => row.some((n) => (matrix.groups.get(n) || []).some(laneOf)));
  const [project, run] = S.client ? [S.project, null] : await Promise.all([fullProject().catch(() => S.project), modelRun()]); // boxes moved on a phone; saved dates
  const loops = cycles.length + conflicts.length;
  const checks = S.client ? '' : `
      ${loops ? `<div class="mx-note"><strong>Stratigraphic loops (${loops})</strong><ul>${cycles.map((c) => `<li>${c.map(link).join(' → ')}</li>`).join('')}${conflicts.map((x) => `<li>${link(x.from)} is the same as ${link(x.to)}, but also ${esc((RELATIONSHIPS[x.rel] || x.rel).toLowerCase())} it</li>`).join('')}</ul></div>` : ''}
      ${dating.flags.length || dating.intrusive.length ? `<details class="mx-note"><summary>${dating.flags.length ? `⚠ Likely redeposited finds (${dating.flags.length})` : 'Contexts not used for dating'}</summary>${redepositedHTML(dating, link)}</details>` : ''}
      ${missing.length ? `<p class="small">Referenced but not recorded: ${missing.map(esc).join(', ')}</p>` : ''}
      ${dating.unknown.length ? `<p class="small warn-text">Periods not on the list, so not used: ${dating.unknown.map(esc).join(', ')}</p>` : ''}`;
  dlg.innerHTML = `<div class="mx-head">
      <h2>Harris matrix: ${esc(S.project.siteCode || S.project.name)}</h2>
      ${canGroup ? `<label class="mx-toggle"><input type="checkbox" id="mxw-group"${localStorage.getItem('webgis:mxgroup') === 'off' ? '' : ' checked'}> Group by intervention</label>` : ''}
      ${levels.length ? '<label class="mx-toggle"><input type="checkbox" id="mxw-fit"> Fit to window</label>' : ''}
      <span class="spacer"></span>
      ${levels.length ? '<button type="button" class="btn" id="mxw-save" title="For a report or a QGIS print layout">⬇ Picture (SVG)</button>' : ''}
      <button type="button" class="btn" id="mxw-close">Close</button></div>
    <div class="mx-body">
      ${levels.length ? `<p class="muted small">Latest at the top. [Cuts] in square brackets, (deposits) in round; dashed lines are probable or possible. Under a number is its spot date: the period of the latest dateable find.${S.client ? '' : ' ⚠ marks finds that look redeposited.'} Click a number to open it.</p>`
        : `<p>${cycles.length ? 'The relationships loop, so no matrix can be drawn yet.' : 'No relationships between contexts have been recorded yet.'}</p>`}
      ${checks}
      <div id="mxw-model"></div>
      <div class="matrix-wrap" id="mxw"></div>
      ${isolated.length ? `<p class="small">No relationships yet: ${isolated.map(link).join(' ')}</p>` : ''}
    </div>`;
  if (!dlg.open) dlg.showModal();
  let model = null;
  // The dates QGIS and the printed sheets show (supabase/modelled-dates.sql)
  const store = S.client ? null : { run, canSave: isSupervisor(), fresh: freshDating, put: putModel, clear: clearModel };
  const draw = () => {
    const grouped = !!$('mxw-group')?.checked;
    const svg = drawMatrix($('mxw'), { matrix, dating, contexts, interventions, grouped, current, model,
      saved: project[grouped ? 'matrixLayoutGrouped' : 'matrixLayout'], link: (type, rec) => `href="#" data-open="${esc(rec.id)}"` });
    svg.classList.toggle('fit', $('mxw-fit').checked);
    svg.querySelector('.mx-node.current')?.scrollIntoView({ block: 'center', inline: 'center' });
  };
  if (levels.length) {
    draw();
    if ($('mxw-group')) $('mxw-group').onchange = () => { localStorage.setItem('webgis:mxgroup', $('mxw-group').checked ? 'on' : 'off'); draw(); };
    $('mxw-fit').onchange = draw;
    if (!S.client) chronologyPanel($('mxw-model'), { store, matrix, contexts, finds: of('find', 'bulk'), samples: of('sample'), link, onModel: (m) => { model = m; draw(); },
      save: (name, text) => download(`${safeName(S.project.siteCode)}_${name}`, new Blob([text], { type: 'text/csv' })) });
    $('mxw-save').onclick = () => download(`${safeName(S.project.siteCode)}_harris_matrix${model ? '_modelled_dates' : ''}.svg`, new Blob([matrixFile($('mxw').querySelector('svg'))], { type: 'image/svg+xml' }));
  }
  $('mxw-close').onclick = () => dlg.close();
  dlg.onclick = (e) => {
    const b = e.target.closest('[data-open]');
    if (!b) return;
    e.preventDefault();
    dlg.close();
    openRecord(b.dataset.open);
  };
}

const rpc = async (name, args) => {
  const { data, error } = await S.sb.rpc(name, args);
  if (error) throw error;
  return data;
};
async function modelRun() {
  const { data } = await S.sb.from('fw_model_runs').select('made_at,specialist,settled,stale').eq('project_id', S.project.id).maybeSingle();
  return data || null;
}
/** Everything the dates rest on, as it is in the database now. The key says if any of it changes before they are saved. */
async function freshDating() {
  const pid = S.project.id, key = await rpc('fw_dating_key', { p_project: pid });
  const rows = (await allRows(() => S.sb.from('fw_records').select('id,type,number,data,updated_at,easting,northing').eq('project_id', pid)
    .in('type', ['context', 'find', 'bulk', 'sample']).eq('deleted', false).order('id'))).map(fromRow);
  const of = (...t) => rows.filter((r) => t.includes(r.type)), contexts = of('context');
  return { key, matrix: checkMatrix(contexts), contexts, finds: of('find', 'bulk'), samples: of('sample') };
}
async function putModel(key, run, dates) {
  await rpc('fw_save_modelled_dates', { p_project: S.project.id, p_key: key, p_run: run, p_dates: dates });
  return modelRun();
}
const clearModel = () => rpc('fw_clear_modelled_dates', { p_project: S.project.id });

async function fullProject() {
  const { data } = await S.sb.from('fw_projects').select('id,name,site_code,data').eq('id', S.project.id).maybeSingle();
  return data ? { ...data.data, id: data.id, name: data.name || data.data?.name, siteCode: data.site_code || data.data?.siteCode } : S.project;
}

async function archiveDialog() {
  const dlg = $('dlg');
  const canSee = (t) => t !== 'staff' || isSupervisor();
  const types = archiveTypes(S.project, canSee).filter((t) => S.records.some((r) => r.type === t));
  const nPics = S.files.filter((f) => { const t = S.byId.get(f.record_id)?.type; return t && types.includes(t) && !TYPES[t].photoSet; }).length;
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
      <p class="muted small">Left out on purpose, as on the phone: staff timesheets, the site diary, the notebook and the health and safety records.${S.records.some((r) => r.type === 'photomodel') ? ' The photos for photogrammetry models are left out too, as they’re very big: download each set from its own record.' : ''}</p>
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

// ---------- kit tracker (team) ----------
const kitDialog = (to = '#/kit') => openKit({ sb: S.sb, dlg: $('kit-dlg'), ask, isSupervisor: isSupervisor(), to,
  me: { email: S.me.email, name: S.me.name }, projects: () => S.projects });

// ---------- project progress (team only; on the web map, not the phone app) ----------
// js/progress.js: excavation targets, records day by day, person-days against the budget, the
// recording backlog, finds and samples after site, and the archive checklist, worked out from
// the records and layers loaded for the project. Supervisors set the targets and budget here.
const DIG_KINDS = new Set(['Evaluation', 'Excavation', 'Strip, map & sample', 'Watching brief', 'Test pitting', 'Other']);
// The start date is also on the phone's project form; the PM sets it here with the finish and allowance
const OFFICE_FIELDS = PROJECT_FIELDS.filter((f) => f.office || f.key === 'startDate');

/** Save some project details (supervisors): onto the latest copy, so nothing else is lost. */
async function saveProjectData(patch) {
  const { data: row, error } = await S.sb.from('fw_projects').select('data').eq('id', S.project.id).single();
  if (error) throw error;
  const data = { ...(row.data || {}), ...patch, updatedBy: S.me.email };
  const { error: e2 } = await S.sb.from('fw_projects').update({ data, updated_at: new Date().toISOString(), updated_by: S.me.email }).eq('id', S.project.id);
  if (e2) throw e2;
  return data;
}

/** Records not on the survey yet (null if the project has no site plan layers). */
function unsurveyedCount(recs) {
  if (!Object.keys(S.layers || {}).length) return null;
  try { const sc = surveyCheck(recs, { layers: S.layers }); return sc ? sc.types.reduce((t, x) => t + x.unlinked.length, 0) : null; } catch { return null; }
}

// ---------- the client report (js/client-report.js) ----------
function reportDialog(project, digs) {
  const dlg = $('dlg');
  const d = new Date(), iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const to = iso(d), from = iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 6));
  const noteKey = `webgis:report-notes:${S.project.id}`;
  dlg.innerHTML = `
    <form class="dlg-body" id="rep-form">
      <div class="pg-head"><h2>Client report</h2><button type="button" class="btn" id="rep-back">← Progress</button></div>
      <p class="muted">A one-page progress report to print to PDF or send: progress and forecast, the period's work, a plan of the site, photos and H&amp;S figures (counts only: no names, no staff log, no incident details).</p>
      <div class="grid">
        <div class="field"><label for="rep-from">From</label><input type="date" id="rep-from" value="${from}" required></div>
        <div class="field"><label for="rep-to">To</label><input type="date" id="rep-to" value="${to}" required></div>
        <div class="field wide"><label for="rep-notes">Summary for the client</label><textarea id="rep-notes" rows="5" placeholder="e.g. Trenches 1–6 excavated and recorded. A Roman ditch was found in Trench 3…">${esc(localStorage.getItem(noteKey) || '')}</textarea><small>Kept on this computer for next time.</small></div>
        <div class="field wide"><label><input type="checkbox" id="rep-map" checked> Plan of the site</label>
          <label><input type="checkbox" id="rep-photos" checked> Photos from the period (up to 6)</label>
          <label><input type="checkbox" id="rep-safety" checked> Health and safety figures</label></div>
      </div>
      <div class="actions"><button class="btn primary" id="rep-open">Open the report</button> <button type="button" class="btn" id="rep-dl">Download (.html)</button></div>
    </form>`;
  if (!dlg.open) dlg.showModal();
  $('rep-back').onclick = () => progressDialog();
  const make = async () => {
    const f = $('rep-from').value, t = $('rep-to').value;
    if (!f || !t || f > t) { toast('Pick a From date on or before the To date', 'err'); return null; }
    localStorage.setItem(noteKey, $('rep-notes').value);
    busy(true, 'Making the report…');
    try {
      return await buildReport({ project, records: S.records, layers: S.layers, files: S.files, from: f, to: t, digs,
        notes: $('rep-notes').value, author: S.me?.name || '',
        include: { map: $('rep-map').checked, photos: $('rep-photos').checked, safety: $('rep-safety').checked },
        image: async (file) => { const { data, error } = await S.sb.storage.from(BUCKET).download(file.path); return error || !data ? null : shrink(data); } });
    } catch (err) { toast(`Couldn’t make the report: ${err.message}`, 'err'); return null; } finally { busy(false); }
  };
  const fname = () => `${S.project.siteCode || 'site'}-report-${$('rep-to').value}.html`;
  $('rep-form').onsubmit = async (e) => {
    e.preventDefault();
    const w = window.open('', '_blank');
    const html = await make();
    if (!html) { w?.close(); return; }
    if (!w) { download(fname(), html, 'text/html'); return; } // pop-ups blocked: download instead
    w.document.open(); w.document.write(html); w.document.close();
    // The page can't run its own script (it shares the web map's security policy): wire its Print button from here
    w.document.querySelector('.print')?.addEventListener('click', () => w.print());
  };
  $('rep-dl').onclick = async () => { const html = await make(); if (html) download(fname(), html, 'text/html'); };
}

// ---------- site story ----------
/** Where a diary entry's story is, as BNG shapes: its context, else its trench, else its position. */
function storyPlace(r) {
  for (const [type, v] of [['context', r.storyContext], ['trench', r.storyTrench]]) {
    if (isEmpty(v)) continue;
    const geoms = shapesForRecord(refRecord(type, v) || { type, number: v }).map((s) => s.f.geom).filter(Boolean);
    if (geoms.length) return geoms;
  }
  const p = posOf(r);
  return p && Number.isFinite(Number(p.easting)) ? [{ type: 'Point', coordinates: [Number(p.easting), Number(p.northing)] }] : [];
}

/** The site story: pick and order the diary entries marked for it, then preview or download the page. */
async function storyDialog() {
  if (!(await okToLeave())) return;
  const dlg = $('dlg');
  let project;
  busy(true);
  try { project = await fullProject(); } finally { busy(false); }
  const saved = project.story || {};
  const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const picsOf = (r) => S.files.filter((f) => f.record_id === r.id && /^image\//.test(f.mime || 'image/'));
  const entries = storyEntries(S.records, today);
  let list = orderEntries(entries, saved.order);
  const off = new Set(saved.off || []);
  dlg.innerHTML = `
    <form class="dlg-body" id="st-form">
      <h2>Site story</h2>
      <p class="muted">A web page for the public: text and photos that scroll beside a map of the site, like an ArcGIS StoryMap. It is made from diary entries with <strong>Use this entry in the site story</strong> ticked. Only the story boxes and cleared photos go in: never the diary notes, staff names, visitors or grid references.</p>
      ${entries.length ? `<div class="grid">
        <div class="field wide"><label for="st-title">Title</label><input id="st-title" value="${esc(saved.title ?? project.name ?? '')}" required></div>
        <div class="field wide"><label for="st-intro">Introduction</label><textarea id="st-intro" rows="3" placeholder="e.g. This summer our team is digging a Roman farm before new homes are built…">${esc(saved.intro || '')}</textarea></div>
        <div class="field wide"><label for="st-end">Closing words</label><textarea id="st-end" rows="2" placeholder="e.g. What happens next, and where the finds will go">${esc(saved.closing || '')}</textarea></div>
        <div class="field wide"><label for="st-credits">Credits</label><input id="st-credits" value="${esc(saved.credits || '')}" placeholder="e.g. Your company, the client, the museum"></div>
      </div>
      <h3>Entries</h3>
      <ol class="st-list" id="st-list"></ol>
      <div class="st-opts"><label><input type="checkbox" id="st-map" ${saved.map === false ? '' : 'checked'}> Site map beside the text</label>
        <label><input type="checkbox" id="st-dates" ${saved.dates === false ? '' : 'checked'}> Show dates</label></div>
      <p class="muted small">The map shows the shape of the site and its trenches without coordinates, but local people may still recognise it. Get the client’s agreement before you publish.</p>
      <div class="actions"><button class="btn primary">Preview</button> <button type="button" class="btn" id="st-dl">⬇ Download web page (.html)</button> <button type="button" class="btn" id="st-save">Save for later</button> <button type="button" class="btn" id="st-close">Close</button></div>`
    : `<p>No diary entries are marked for the story yet. On the phone, open a <strong>Site diary</strong> entry, go to <strong>Site story</strong> and tick the box. You can also edit an entry here, from the Records list.</p>
      <div class="actions"><button type="button" class="btn" id="st-close">Close</button></div>`}
    </form>`;
  dlg.classList.add('st-dlg');
  dlg.addEventListener('close', () => dlg.classList.remove('st-dlg'), { once: true });
  if (!dlg.open) dlg.showModal();
  $('st-close').onclick = () => dlg.close();
  if (!entries.length) return;

  const draw = () => {
    $('st-list').innerHTML = list.map(({ r, held, noText }, i) => {
      const n = picsOf(r).length;
      const notes = [
        held && `Held until ${niceDate(r.storyHold)}`, noText && 'No story text yet',
        n && !photosAllowed(r) && `${n} photo${n === 1 ? '' : 's'} left out: not cleared to publish`,
        !storyPlace(r).length && 'No place on the map',
      ].filter(Boolean);
      const blocked = held || noText;
      return `<li><input type="checkbox" data-use="${esc(r.id)}" aria-label="Use ${esc(r.storyTitle || 'this entry')}" ${!blocked && !off.has(r.id) ? 'checked' : ''} ${blocked ? 'disabled' : ''}>
        <div><button type="button" class="link" data-entry="${esc(r.id)}">${esc(r.storyTitle || '(no heading)')}</button>
          <span class="muted small">${esc([niceDate(r.date), r.storyChapter, n && photosAllowed(r) && `${n} photo${n === 1 ? '' : 's'}`].filter(Boolean).join(' · '))}</span>
          ${notes.length ? `<span class="st-note small">${esc(notes.join('. '))}</span>` : ''}</div>
        <button type="button" class="btn small" data-move="-1" data-i="${i}" aria-label="Move up" ${i ? '' : 'disabled'}>↑</button>
        <button type="button" class="btn small" data-move="1" data-i="${i}" aria-label="Move down" ${i < list.length - 1 ? '' : 'disabled'}>↓</button></li>`;
    }).join('');
    $('st-list').querySelectorAll('[data-use]').forEach((c) => (c.onchange = () => { if (c.checked) off.delete(c.dataset.use); else off.add(c.dataset.use); }));
    $('st-list').querySelectorAll('[data-entry]').forEach((b) => (b.onclick = () => { dlg.close(); openRecord(b.dataset.entry); }));
    $('st-list').querySelectorAll('[data-move]').forEach((b) => (b.onclick = () => {
      const i = Number(b.dataset.i), j = i + Number(b.dataset.move);
      list = [...list];
      [list[i], list[j]] = [list[j], list[i]];
      moved = true;
      draw();
      const again = $('st-list').querySelector(`[data-i="${j}"][data-move="${b.dataset.move}"]`);
      (again?.disabled ? $('st-list').querySelector(`[data-i="${j}"]:not([disabled])`) : again)?.focus();
    }));
  };
  let moved = !!saved.order; // until something is moved, new entries simply fall in by date
  draw();
  const settings = () => ({ title: $('st-title').value.trim(), intro: $('st-intro').value.trim(), closing: $('st-end').value.trim(), credits: $('st-credits').value.trim(),
    map: $('st-map').checked, dates: $('st-dates').checked, off: [...off], ...(moved ? { order: list.map((x) => x.r.id) } : {}) });
  const keep = async () => {
    try { await saveProjectData({ story: settings() }); return true; } catch (err) { toast(`Couldn’t save the story settings: ${err.message}`, 'err'); return false; }
  };
  const make = async () => {
    const use = list.filter((x) => !x.held && !x.noText && !off.has(x.r.id)).map((x) => x.r);
    if (!$('st-title').value.trim()) { toast('Give the story a title', 'err'); return null; }
    if (!use.length) { toast('Tick at least one entry with story text', 'err'); return null; }
    await keep();
    busy(true, 'Making the story…');
    try {
      const { html, missing } = await buildStory({ ...settings(), entries: use, layers: S.layers, picsOf, placeOf: storyPlace,
        image: async (file) => { const { data, error } = await S.sb.storage.from(BUCKET).download(file.path); return error || !data ? null : shrink(data, 1600); } });
      if (missing) toast(`${missing} photo${missing === 1 ? '' : 's'} couldn’t be fetched and ${missing === 1 ? 'is' : 'are'} not in the page`, 'err');
      return html;
    } catch (err) { toast(`Couldn’t make the story: ${err.message}`, 'err'); return null; } finally { busy(false); }
  };
  const fname = `${safeName(S.project.siteCode)}-story.html`;
  $('st-form').onsubmit = async (e) => {
    e.preventDefault();
    const w = window.open('', '_blank');
    const html = await make();
    if (!html) { w?.close(); return; }
    if (!w) { download(fname, html, 'text/html'); return; } // pop-ups blocked: download instead
    w.document.open(); w.document.write(html); w.document.close();
    // The preview shares the web map's security policy, so its own script can't run: run it from here
    storyScript(w);
  };
  $('st-dl').onclick = async () => { const html = await make(); if (html) download(fname, html, 'text/html'); };
  $('st-save').onclick = async () => { if (await keep()) toast('Story saved'); };
}

async function progressDialog(jump = null) {
  const dlg = $('dlg');
  busy(true, 'Working out the progress…');
  let project;
  try { project = await fullProject(); } catch { project = S.project; } finally { busy(false); }
  const sup = isSupervisor();
  const canSee = (t) => t !== 'staff' || sup;
  const recs = S.records.filter((r) => !r.deleted && TYPES[r.type] && canSee(r.type));
  const cache = { layers: S.layers };
  const digs = DIG_KINDS.has(project.projectType || 'Excavation');
  const href = (r) => (r.id ? `#open:${r.id}` : `#reg:${r.type}`);
  const drawTargets = () => pg.targetsHTML(pg.excavationTargets(cache, recs, project, { classes: project.featureClasses || {} }), { canEdit: sup });
  const section = (id, title, body, open = true) => `<details class="pg-panel" id="pg-${id}"${open ? ' open' : ''}><summary><h3>${title}</h3></summary><div class="pg-body">${body}</div></details>`;
  const fields = OFFICE_FIELDS.filter((f) => !f.showIf || safeShow(f, project));
  const settings = `<form id="pg-set" class="grid">${fields.map((f) => `<div class="field" data-key="${esc(f.key)}">
      <label for="f-${esc(f.key)}">${esc(f.label)}</label>${sup ? inputFor(f, project[f.key]) : `<div class="ro">${esc(project[f.key] ?? '') || '<span class="muted">—</span>'}</div>`}
      ${f.hint && sup ? `<small>${esc(f.hint)}</small>` : ''}</div>`).join('')}
    ${sup ? '<div class="wide"><button class="btn primary">Save targets &amp; budget</button></div>' : '<p class="muted small wide">Supervisors can change these.</p>'}</form>`;
  dlg.classList.add('pg-dlg');
  dlg.innerHTML = `
    <div class="dlg-body">
      <div class="pg-head"><h2>Project progress: ${esc(project.name || project.siteCode)}</h2><button type="button" class="btn" id="pg-report">Client report…</button><button type="button" class="btn" id="pg-close">Close</button></div>
      <nav class="pg-jump" aria-label="Sections">${[['settings', 'Targets & budget'], ['forecast', 'Forecast'], digs && ['coverage', 'Coverage'], digs && ['targets', 'Excavation targets'], ['activity', 'Day by day'], sup && ['budget', 'Budget'],
        ['backlog', 'Backlog'], ['pipeline', 'Finds & samples'], ['archive', 'Archive']].filter(Boolean)
        .map(([k, l]) => `<a class="btn small" href="#pg-${k}">${l}</a>`).join('')}</nav>
      ${section('settings', 'Targets &amp; budget', settings, jump === 'settings')}
      ${section('forecast', 'Forecast finish', pg.forecastHTML(pg.forecast(recs, project,
        { targets: digs ? pg.excavationTargets(cache, recs, project, { classes: project.featureClasses || {} }) : null, layers: S.layers }), '#pg-settings'))}
      ${digs ? section('coverage', 'Coverage of the site', pg.coverageHTML(pg.coverage(S.layers, project), '#pg-settings')) : ''}
      ${digs ? section('targets', 'Excavation targets', `<div id="pg-targets-body">${drawTargets()}</div>`) : ''}
      ${section('activity', 'Records day by day', pg.activityHTML(pg.activity(recs), pg.toFinish(recs, canSee), unsurveyedCount(recs)))}
      ${sup ? section('budget', 'Person-days against the budget', pg.budgetHTML(pg.budget(recs, project), '#pg-settings', (d) => `#open:${d.id}`)) : ''}
      ${section('backlog', 'Recording backlog', pg.backlogHTML(pg.backlog(recs, project), href))}
      ${section('pipeline', 'Finds &amp; samples after site', pg.pipelineHTML(pg.pipeline(recs), href))}
      ${section('archive', 'Archive readiness', pg.archiveHTML(pg.archiveChecks(project, recs, {
        cache, files: S.files, canSee,
        links: { project: '#pg-settings', list: (t) => `#reg:${t}`, backlog: '#pg-backlog', pipeline: '#pg-pipeline' },
      })))}
    </div>`;
  const go = (id) => { const d = $(id); if (d) { d.open = true; d.scrollIntoView({ behavior: glide(), block: 'start' }); } };
  dlg.onclick = (e) => {
    const a = e.target.closest('a[href]');
    if (!a) return;
    const h = a.getAttribute('href');
    if (h.startsWith('#pg-')) { e.preventDefault(); go(h.slice(1)); }
    else if (h.startsWith('#open:')) { e.preventDefault(); dlg.close(); openRecord(h.slice(6)); }
    else if (h.startsWith('#reg:')) { e.preventDefault(); dlg.close(); showTab('records'); $('reg').value = h.slice(5); drawRegister(); }
  };
  $('pg-close').onclick = () => dlg.close();
  $('pg-report').onclick = () => reportDialog(project, digs);
  dlg.addEventListener('close', () => { dlg.classList.remove('pg-dlg'); dlg.onclick = null; }, { once: true });
  // A feature's kind (linear / discrete / not counted), chosen by a supervisor: kept on the project
  dlg.onchange = async (e) => {
    const sel = e.target.closest('[data-cls]');
    if (!sel) return;
    const featureClasses = { ...(project.featureClasses || {}), [sel.dataset.cls]: sel.value };
    sel.disabled = true;
    try {
      await saveProjectData({ featureClasses });
      project.featureClasses = featureClasses;
      $('pg-targets-body').innerHTML = drawTargets();
      $('pg-targets-body').querySelector('details.pg-more')?.setAttribute('open', '');
      toast(`Feature ${sel.dataset.cls} counts as ${pg.CLASSES[sel.value].toLowerCase()}`);
    } catch (err) {
      sel.disabled = false;
      toast(`Not saved: ${err.message}`, 'err');
    }
  };
  if (sup) $('pg-set').onsubmit = async (e) => {
    e.preventDefault();
    const patch = {};
    for (const f of fields) {
      const el = e.target.elements[f.key];
      if (el) patch[f.key] = f.type === 'number' ? (el.value === '' ? '' : Number(el.value)) : el.value.trim();
    }
    if (patch.startDate && patch.endDate && patch.endDate < patch.startDate) { toast('The planned finish date is before the start date', 'err'); return; }
    if (patch.budgetDays !== '' && patch.budgetDays != null && !(patch.budgetDays >= 0)) { toast('The person-days allowance must be a number, 0 or more', 'err'); return; }
    try {
      await saveProjectData(patch);
      toast('Targets & budget saved');
      progressDialog('budget');
    } catch (err) { toast(`Not saved: ${err.message}`, 'err'); }
  };
  if (!dlg.open) dlg.showModal();
  if (jump) go(`pg-${jump}`);
}

// ---------- clients (supervisors and admins) ----------
// Adding a client puts them in fw_clients; "Login link" asks the fw-invite function
// (supabase/functions/fw-invite) for a one-off link that lets them set a password and sign in.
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
          <span class="cl-btns"><button type="button" class="btn" data-inv="${esc(c.email)}" data-name="${esc(c.name || '')}" title="Make a link that lets them set a password and sign in">${icon('mail')} Login link</button>
          <button type="button" class="btn ghost" data-rm="${esc(c.email)}">Remove</button></span>
          <div class="inv" data-for="${esc(c.email)}" hidden></div></li>`).join('') || '<li class="muted">No clients yet.</li>'}</ul>
        <h3>Add a client</h3>
        <div class="grid">
          <label>Email <input name="email" type="email"></label>
          <label>Name <input name="name"></label>
          <label class="wide">Organisation <input name="org"></label>
        </div>
        <p class="muted small">Then click <strong>Login link</strong> next to them and send them the link. It lets them choose a password and sign in; after that they sign in at this page with their email and password.</p>
        <div class="actions"><button type="button" class="btn primary" id="cl-add">Add</button> <button class="btn">Close</button></div>
      </form>`;
    dlg.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = async () => {
      const ok = await ask(`Remove ${b.dataset.rm}?`, 'They’ll lose access to this project straight away.', { ok: 'Remove', danger: true });
      if (ok) {
        const { error: e2 } = await S.sb.from('fw_clients').delete().eq('project_id', S.project.id).eq('email', b.dataset.rm);
        if (e2) toast(e2.message, 'err');
      }
      await draw();
      dlg.showModal();
    }));
    dlg.querySelectorAll('[data-inv]').forEach((b) => (b.onclick = () => loginLink(b)));
    $('cl-add').onclick = async () => {
      const f = $('cl-form').elements;
      const email = f.email.value.trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) { toast('Enter their email address', 'err'); return; }
      const { error: e3 } = await S.sb.from('fw_clients').upsert({ email, project_id: S.project.id, name: f.name.value.trim(), organisation: f.org.value.trim(), added_by: S.me.email });
      if (e3) { toast(e3.message, 'err'); return; }
      toast('Added. Now send them a login link.');
      await draw();
      dlg.querySelector(`[data-inv="${CSS.escape(email)}"]`)?.focus();
    };
  };
  await draw();
  dlg.showModal();
}

async function loginLink(b) {
  const email = b.dataset.inv;
  const box = $('dlg').querySelector(`.inv[data-for="${CSS.escape(email)}"]`);
  b.disabled = true;
  box.hidden = false;
  box.textContent = 'Making the link…';
  const back = `${location.origin}${location.pathname}`;
  const { data, error } = await S.sb.functions.invoke('fw-invite', { body: { email, project: S.project.id, redirectTo: back } });
  b.disabled = false;
  let msg = data?.error || '';
  if (error && !msg) { try { msg = (await error.context?.json?.())?.error; } catch { /* keep going */ } msg ||= error.message; }
  if (msg || !data?.link) { box.innerHTML = `<p class="msg">Couldn’t make a link: ${esc(msg || 'no answer')}</p>`; return; }
  const who = b.dataset.name || '';
  const site = S.project.name || S.project.siteCode;
  const body = `Hello${who ? ` ${who.split(' ')[0]}` : ''},\n\nYou can now follow the ${site} project on our web map. Open this link to choose a password and sign in:\n\n${data.link}\n\nThe link works once and runs out after a while; if it has, ask me for a new one. After that, sign in at ${back} with this email address and your password.\n\n${S.me.name}`;
  box.innerHTML = `<p class="small">${data.kind === 'recovery' ? 'They already have a login: this link lets them set a new password.' : 'A link to set their password and sign in.'} It works once, and runs out after a while (send it soon).</p>
    <div class="inv-row"><input readonly value="${esc(data.link)}" aria-label="Login link">
    <button type="button" class="btn" data-copy>Copy</button>
    <a class="btn primary" href="mailto:${esc(email)}?subject=${encodeURIComponent(`${site}: your web map login`)}&body=${encodeURIComponent(body)}">${icon('mail')} Email it</a></div>`;
  box.querySelector('[data-copy]').onclick = () => navigator.clipboard?.writeText(data.link).then(() => toast('Link copied'), () => box.querySelector('input').select());
}

start();
