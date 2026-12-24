// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Editing the map on the web map:
//   * supervisors and admins draw new QGIS shapes, change their outlines and delete them
//     (straight into the gis layers: supabase/gis-shape-edit.sql), and
//   * any team member draws a hazard as a point, line or area (an app record, as on the phones).
// The drawing tools (Leaflet-Geoman, MIT licence) load only when someone starts editing.

import { wgs84ToBNG, toGridRef } from './osgb.js';
import { uid } from './db.js';

let A = null; // what the web map lends us: see setupEditing()
let loading = null;

/** Load Leaflet-Geoman the first time it's needed, and hook it to the map made before it loaded. */
function loadGeoman() {
  if (window.L?.PM && A.S.map.pm) return Promise.resolve();
  loading ||= new Promise((ok, bad) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'js/vendor/leaflet-geoman/leaflet-geoman.css';
    document.head.append(css);
    const s = document.createElement('script');
    s.src = 'js/vendor/leaflet-geoman/leaflet-geoman.min.js';
    s.onload = ok; s.onerror = () => bad(new Error('The drawing tools didn’t load: check your connection'));
    document.head.append(s);
  }).then(() => {
    const map = A.S.map;
    if (!map.pm) map.pm = new L.PM.Map(map);
    map.pm.setGlobalOptions({ snappable: true, snapDistance: 15, allowSelfIntersection: false,
      templineStyle: { color: '#b45309' }, hintlineStyle: { color: '#b45309', dashArray: '5 5' }, pathOptions: { color: '#b45309', weight: 3 } });
    map.pm.setLang?.('en');
  });
  return loading;
}

// ---- Geometry: Leaflet (lon/lat) ⇄ British National Grid ----------------------------------
const flat = (c) => (typeof c[0] === 'number' ? [c] : c.flatMap(flat));
/** A GeoJSON geometry in lon/lat → the same in BNG. old: the shape's previous BNG geometry, so
 *  heights carry over: a corner left where it was keeps its height, a new one takes the nearest's. */
function toBNG(geo, old = null) {
  const olds = old ? flat(old.coordinates).filter((p) => p.length > 2 && Number.isFinite(p[2])) : [];
  const conv = (c) => {
    if (typeof c[0] !== 'number') return c.map(conv);
    const { easting: e, northing: n } = wgs84ToBNG(c[1], c[0]);
    const xy = [Math.round(e * 1000) / 1000, Math.round(n * 1000) / 1000];
    if (!olds.length) return xy;
    let best = olds[0], d = Infinity;
    for (const p of olds) { const dd = Math.hypot(p[0] - e, p[1] - n); if (dd < d) { d = dd; best = p; } }
    return [...xy, best[2]];
  };
  return { type: geo.type, coordinates: conv(geo.coordinates) };
}
const geomOf = (layer) => (layer.toGeoJSON().geometry);

/** The Geoman tool for a layer's shape type. */
const toolFor = (type) => (/POINT/i.test(type) ? 'Marker' : /LINE/i.test(type) ? 'Line' : 'Polygon');
const kindWord = (type) => (/POINT/i.test(type) ? 'point' : /LINE/i.test(type) ? 'line' : 'area');

// ---- Leaving a tool --------------------------------------------------------------------------
function stopTools() {
  const map = A.S.map;
  if (map?.pm) { map.pm.disableDraw(); map.off('pm:create'); }
  if (A.S.edit?.tmp) map.removeLayer(A.S.edit.tmp);
  A.S.edit = null;
  map?.getContainer().classList.remove('drawing');
  document.querySelector('.edit-hint')?.remove();
}
/** A short note over the map while a tool is on, with a way out. */
function hint(text, onCancel) {
  document.querySelector('.edit-hint')?.remove();
  const box = L.DomUtil.create('div', 'edit-hint', A.S.map.getContainer());
  box.innerHTML = `<span>${A.esc(text)}</span> <button type="button" class="btn small">Cancel</button>`;
  L.DomEvent.disableClickPropagation(box);
  box.querySelector('button').onclick = () => { stopTools(); onCancel?.(); };
}

/** Draw one shape with the given tool; resolves with the Leaflet layer drawn (left on the map). */
async function drawOne(tool, text) {
  await loadGeoman();
  stopTools();
  const map = A.S.map;
  map.getContainer().classList.add('drawing');
  A.S.edit = { busy: true };
  hint(text);
  return new Promise((ok) => {
    map.once('pm:create', (e) => {
      map.pm.disableDraw();
      document.querySelector('.edit-hint')?.remove();
      map.getContainer().classList.remove('drawing');
      A.S.edit = { tmp: e.layer, busy: true };
      ok(e.layer);
    });
    map.pm.enableDraw(tool, tool === 'Marker' ? { markerStyle: { draggable: false } } : { finishOn: tool === 'Line' ? 'dblclick' : null });
  });
}

// ---- The Edit panel ------------------------------------------------------------------------------
export async function openEditPanel() {
  const { S, esc } = A;
  if (!(await A.okToLeave())) return;
  stopTools();
  S.open = { kind: 'edit' };
  A.showPanel();
  const sup = A.isSupervisor();
  if (sup && !S.shapeTypes) S.shapeTypes = await S.sb.rpc('fw_gis_shape_types').then((r) => r.data || {}, () => ({}));
  const layers = sup ? Object.keys(S.shapeTypes || {}).filter((n) => S.forms?.[n] && n !== 'slope_hachures')
    .sort((a, b) => A.layerTitle(a).localeCompare(A.layerTitle(b))) : [];
  const last = localStorage.getItem('webgis:edit-layer');
  A.panel().innerHTML = `
    <div class="sheet edit-tools">
      <div class="sheet-top"><button class="link" id="back">← Project summary</button></div>
      <p class="kicker">Edit the map</p>
      <h2>Draw and change shapes</h2>
      <h3>⚠ Hazards</h3>
      <p class="muted small">Draw a hazard for everyone to see on the phones' site plan and here. Then fill in what it is and its controls.</p>
      <div class="row wrap"><button class="btn" data-hz="Point">Point</button><button class="btn" data-hz="Line">Line</button><button class="btn" data-hz="Area">Area</button></div>
      ${sup ? `
      <h3>Site plan shapes</h3>
      <p class="muted small">New shapes go straight into the QGIS layers, so they show in QGIS and QField at once. Edits are stamped with your name.</p>
      <div class="field"><label for="ed-layer">Layer</label>
        <select id="ed-layer">${layers.map((n) => `<option value="${esc(n)}" ${n === last ? 'selected' : ''}>${esc(A.layerTitle(n))} (${kindWord(S.shapeTypes[n].type)}s)</option>`).join('')}</select></div>
      <p><button class="btn primary" id="ed-draw">Draw a new shape</button></p>
      <p class="muted small">To change a shape's outline, move it or delete it, click it on the map, then <strong>Change outline</strong> or <strong>Delete</strong>. Its details are changed with <strong>Edit details</strong> as before.</p>
      <p class="muted small">Drawing: click to add each corner; click the first corner to close an area, or the last point again to finish a line. Points snap to nearby shapes.</p>`
    : '<p class="muted small">Supervisors and admins can also draw, reshape and delete the site plan shapes here.</p>'}
    </div>`;
  A.wirePanel?.();
  A.$('back').onclick = () => { stopTools(); A.showSummary(); };
  for (const b of A.panel().querySelectorAll('[data-hz]')) b.onclick = () => drawHazard(b.dataset.hz);
  if (A.$('ed-draw')) A.$('ed-draw').onclick = () => drawNewShape(A.$('ed-layer').value);
}

// ---- New QGIS shapes -----------------------------------------------------------------------------
async function drawNewShape(name) {
  const { S } = A;
  if (!name) return;
  localStorage.setItem('webgis:edit-layer', name);
  const type = S.shapeTypes[name].type;
  const layer = await drawOne(toolFor(type), name === 'hachures'
    ? 'Click down the slope from the top for one hachure, or along the top with the slope on your right for a row. Click the last point again to finish'
    : name === 'break_of_slope' ? 'Click along the top or the base of the slope. Draw both and the hachures are worked out. Click the last point again to finish'
    : `Draw the new ${kindWord(type)} on ${A.layerTitle(name)}`);
  const geom = toBNG(geomOf(layer));
  // Fill in its details, then it is saved (Cancel takes the drawing away)
  A.editShape(name, null, { geom, onDone: () => stopTools() });
}

/** Save a new shape with its details (called from the web map's details form). */
export async function saveNewShape(name, geom, props) {
  const { S } = A;
  const { data, error } = await S.sb.rpc('fw_edit_gis_shape', { p_site_code: S.project.siteCode, p_layer: name, p_action: 'add', p_key: null, p_geom: geom, p_props: props });
  if (error) throw new Error(error.message);
  stopTools();
  (S.layers[name] ||= []).push(data);
  A.slopesChanged(name);
  return S.layers[name].length - 1;
}

// ---- Changing an outline -------------------------------------------------------------------------
export async function reshape(name, i) {
  const { S } = A;
  const f = S.layers[name]?.[i];
  const g = f && A.toLeaflet(f.geom);
  if (!g) return;
  await loadGeoman();
  stopTools();
  const style = { color: '#b45309', weight: 3, fillOpacity: 0.15 };
  const tmp = /Point/.test(g.type) ? L.marker(g.type === 'Point' ? g.ll : g.ll[0], { draggable: true })
    : /LineString/.test(g.type) ? L.polyline(g.ll, style) : L.polygon(g.ll, style);
  tmp.addTo(S.map);
  if (!/Point/.test(g.type)) tmp.pm.enable({ snappable: true, allowSelfIntersection: false, draggable: true });
  S.edit = { tmp, busy: true };
  S.map.fitBounds(tmp.getBounds ? tmp.getBounds().pad(0.3) : L.latLngBounds([tmp.getLatLng()]).pad(0.001), { maxZoom: 21 });
  A.panel().innerHTML = `
    <div class="sheet">
      <div class="sheet-top"><button class="link" id="ed-cancel">← Cancel</button><span class="spacer"></span><button class="btn primary" id="ed-save">Save outline</button></div>
      <p class="kicker">Changing the outline · ${A.esc(A.layerTitle(name))}</p>
      <h2>${A.esc(A.featureLabel(name, f.props) || A.layerTitle(name))}</h2>
      <p class="muted small">${/Point/.test(g.type) ? 'Drag the point to where it should be.'
        : 'Drag a corner to move it; drag a small middle marker to add a corner; right-click a corner to remove it. Drag the middle of the shape to move all of it.'}
        Heights are kept: a new corner takes the height of the nearest one.</p>
      <div class="actions"><button class="btn primary" id="ed-save2">Save outline</button> <button class="btn" id="ed-cancel2">Cancel</button></div>
    </div>`;
  const cancel = () => { stopTools(); A.openShape(name, i); };
  A.$('ed-cancel').onclick = A.$('ed-cancel2').onclick = cancel;
  A.$('ed-save').onclick = A.$('ed-save2').onclick = async () => {
    const geom = toBNG(geomOf(tmp), f.geom);
    const multi = /^Multi/.test(f.geom.type) && !/^Multi/.test(geom.type);
    const { data, error } = await S.sb.rpc('fw_edit_gis_shape', { p_site_code: S.project.siteCode, p_layer: name, p_action: 'geom',
      p_key: String(f.props?.[S.forms[name]?.key || 'fid']), p_geom: multi ? { type: `Multi${geom.type}`, coordinates: [geom.coordinates] } : geom });
    if (error) { A.toast(`Not saved: ${error.message}`, 'err'); return; }
    stopTools();
    S.layers[name][i] = data;
    A.toast('Outline saved: QGIS and QField see it now');
    A.drawMap(false); A.drawLayerList(); A.openShape(name, i);
    A.slopesChanged(name);
  };
}

export async function removeShape(name, i) {
  const { S } = A;
  const f = S.layers[name]?.[i];
  if (!f) return;
  const label = A.featureLabel(name, f.props) || 'this shape';
  if (!(await A.ask(`Delete ${label}?`, `It is taken out of ${A.layerTitle(name)} for everyone, in QGIS and QField too. The app's records are kept.`, { ok: 'Delete', danger: true }))) return;
  const { error } = await S.sb.rpc('fw_edit_gis_shape', { p_site_code: S.project.siteCode, p_layer: name, p_action: 'delete', p_key: String(f.props?.[S.forms[name]?.key || 'fid']) });
  if (error) { A.toast(`Not deleted: ${error.message}`, 'err'); return; }
  S.layers[name].splice(i, 1);
  A.toast('Deleted');
  A.drawMap(false); A.drawLayerList(); A.showSummary();
  A.slopesChanged(name);
}

// ---- Hazards (app records) -----------------------------------------------------------------------
/** Where a drawn hazard is: its outline, and a middle point for lists and the phones' plan. */
function hazardFromLayer(shape, layer) {
  const geo = toBNG(geomOf(layer));
  let coords, mid;
  if (shape === 'Point') mid = geo.coordinates;
  else {
    coords = shape === 'Area' ? geo.coordinates[0].slice(0, -1) : geo.coordinates;
    if (shape === 'Area') {
      let a = 0, cx = 0, cy = 0;
      for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
        const k = coords[j][0] * coords[i][1] - coords[i][0] * coords[j][1];
        a += k; cx += (coords[j][0] + coords[i][0]) * k; cy += (coords[j][1] + coords[i][1]) * k;
      }
      mid = a ? [cx / (3 * a), cy / (3 * a)] : coords[0];
    } else {
      const segs = coords.slice(1).map((p, i) => Math.hypot(p[0] - coords[i][0], p[1] - coords[i][1]));
      let half = segs.reduce((x, y) => x + y, 0) / 2, i = 0;
      while (i < segs.length - 1 && half > segs[i]) half -= segs[i++];
      const t = segs[i] ? half / segs[i] : 0;
      mid = [coords[i][0] + (coords[i + 1][0] - coords[i][0]) * t, coords[i][1] + (coords[i + 1][1] - coords[i][1]) * t];
    }
  }
  const [e, n] = mid.map((v) => Math.round(v * 100) / 100);
  const ll = layer.getLatLng ? layer.getLatLng() : layer.getBounds().getCenter();
  return {
    shape, outline: coords ? { coords: coords.map((p) => p.map((v) => Math.round(v * 100) / 100)), accuracy: null } : undefined,
    location: { easting: e, northing: n, lat: ll.lat, lon: ll.lng, gridRef: toGridRef(e, n), accuracy: null, at: new Date().toISOString(), placed: true },
  };
}

async function drawHazard(shape, rec = null) {
  const { S } = A;
  const layer = await drawOne(shape === 'Point' ? 'Marker' : shape === 'Line' ? 'Line' : 'Polygon',
    shape === 'Point' ? 'Click where the hazard is' : shape === 'Line' ? 'Click along the line; click the last point again to finish' : 'Click round the edge; click the first corner to close it');
  const where = hazardFromLayer(shape, layer);
  const now = new Date().toISOString();
  let r;
  if (rec) { // a hazard redrawn
    r = { ...rec, ...where, updated: now, updatedBy: S.me.email };
    if (shape === 'Point') delete r.outline;
  } else {
    const n = Math.max(0, ...S.records.filter((x) => x.type === 'hazard').map((x) => parseInt(x.number, 10) || 0)) + 1;
    r = { id: uid(), projectId: S.project.id, type: 'hazard', number: n, status: 'Active', ...where,
      date: now.slice(0, 10), recorder: S.me.name || '', updated: now, updatedBy: S.me.email };
  }
  const { id, type, number, _rowUpdated, _pos, ...rest } = r;
  const row = { id, project_id: S.project.id, type, number: String(number), data: { ...rest, id, type, number, projectId: S.project.id },
    latitude: r.location.lat, longitude: r.location.lon, easting: r.location.easting, northing: r.location.northing,
    deleted: false, updated_at: now, updated_by: S.me.email };
  const q = rec ? S.sb.from('fw_records').update(row).eq('id', id).eq('updated_at', rec._rowUpdated) : S.sb.from('fw_records').insert(row);
  const { data, error } = await q.select('id,type,number,data,updated_at,easting,northing');
  stopTools();
  if (error || !data?.length) { A.toast(error ? `Not saved: ${error.message}` : 'Someone else changed this hazard: refresh and try again', 'err'); return; }
  const fresh = A.fromRow(data[0]);
  if (rec) Object.assign(rec, fresh); else { S.records.push(fresh); S.byId.set(fresh.id, fresh); }
  A.drawMap(false); A.drawLayerList();
  if (rec) { A.toast('Hazard redrawn. The phones get it at their next sync.'); A.openRecord(rec.id, false); }
  else { A.toast('Hazard added: now say what it is and its controls'); A.editRecord(fresh); }
}
export const redrawHazard = (rec, shape) => drawHazard(shape, rec);

/** The web map's pieces this module uses (from webgis.js). */
export function setupEditing(api) {
  A = api;
  return { openEditPanel, drawNewShape, reshape, removeShape, saveNewShape, redrawHazard, stopTools };
}
