// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// The 3D model of a borehole survey in a proper 3D viewer (WebGL, three.js): the boreholes as columns,
// the transect panels of the fence diagram, and the modelled surfaces (the ground and the top of each
// unit, as in js/surfaces.js), with a layer list to show or hide each, a water level that can be raised
// through the model, vertical exaggeration, plan view, a saved image, and the GLB download.
// three.js is loaded only when the viewer is opened (js/vendor/three/three.js, cached for offline use).

import { extentOf, VES, DEFAULT_VIEW } from './fence3d.js';
import { makeTin, unitsAcross, fenceGLB } from './surfaces.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const m2 = (v) => Number(v).toFixed(2);
const niceStep = (range, target) => {
  const raw = range / target, p = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) || 10 * p;
};

/**
 * The viewer in $box. scene(): the fence scene (js/boreholes.js fenceScene). joinBy(): 'unit' or 'lith'.
 * colour(lith): its fill. open(id): open a borehole. download(name, blob). name: the site code.
 * water: {on, level (m OD)}, shared with the 2D sections so they all show the same level; changed in place.
 * Returns {draw} (rebuilds the model from scene()) and {dispose} (frees the WebGL context: call it when the box goes away).
 */
export function viewer3d($box, { scene, joinBy = () => 'unit', colour = () => '#ccc', open = () => {}, download = () => {}, name = 'site', water: W = { on: false, level: null } }) {
  $box.innerHTML = `
    <div class="row wrap dm-controls v3-controls">
      <label>Vertical exaggeration <select data-v3="ve"><option value="0">Auto</option>${VES.map((v) => `<option value="${v}">×${v}</option>`).join('')}</select></label>
      <label class="v3-water"><span><input type="checkbox" data-v3="waterOn"> Water level <output class="v3-water-out"></output></span><input type="range" data-v3="water" min="0" max="1" step="0.01" value="0.5" disabled></label>
      <button type="button" class="btn" data-v3-reset>Reset view</button>
      <button type="button" class="btn" data-v3-plan>Plan view</button>
      <button type="button" class="btn" data-v3-png>⬇ Image (PNG)</button>
      <button type="button" class="btn" data-v3-glb>⬇ 3D model (GLB)</button>
    </div>
    <details class="v3-layers"${window.matchMedia?.('(max-width: 640px)').matches ? '' : ' open'}><summary>Layers</summary><div class="v3-toggles"></div></details>
    <div class="v3-stage"><div class="v3-canvas"></div><div class="v3-north" aria-hidden="true"><span>N</span>▲</div><p class="v3-msg muted">Loading the 3D viewer…</p></div>`;
  const $stage = $box.querySelector('.v3-stage'), $canvas = $box.querySelector('.v3-canvas'), $msg = $box.querySelector('.v3-msg');
  const $north = $box.querySelector('.v3-north'), $toggles = $box.querySelector('.v3-toggles');
  const $ve = $box.querySelector('[data-v3="ve"]'), $water = $box.querySelector('[data-v3="water"]'), $waterOn = $box.querySelector('[data-v3="waterOn"]'), $waterOut = $box.querySelector('.v3-water-out');
  const state = { hidden: new Set(['ground']), ve: 0 };
  let T = null, renderer, cam, controls, world, labels, model = null, ready = null, frame = 0, watch = null, gone = false;

  const render = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (renderer) { renderer.render(world, cam); $north.style.transform = `rotate(${controls.getAzimuthalAngle()}rad)`; } }); };

  async function init() {
    try { T = await import('./vendor/three/three.js'); } catch { $msg.textContent = 'The 3D viewer could not be loaded. Try again when online, or use the 3D fence diagram.'; return false; }
    try { renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); } catch {
      $msg.textContent = "This browser can't show 3D (WebGL is off or not supported). Use the 3D fence diagram instead."; return false;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = T.SRGBColorSpace;
    $canvas.appendChild(renderer.domElement);
    world = new T.Scene();
    world.background = new T.Color('#f3f5f1');
    world.add(new T.HemisphereLight(0xffffff, 0x8a8f86, 1.6));
    const sun = new T.DirectionalLight(0xffffff, 1.4); sun.position.set(-1, 2, 1.2); world.add(sun);
    cam = new T.PerspectiveCamera(35, 1, 0.1, 1e6);
    controls = new T.OrbitControls(cam, renderer.domElement);
    controls.maxPolarAngle = Math.PI / 2 - 0.001; // stay above the floor
    controls.addEventListener('change', render);
    // tap a borehole to open its log (a tap, not the end of a turn)
    let down = null;
    renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    renderer.domElement.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6 || !model) return;
      const r = renderer.domElement.getBoundingClientRect();
      const ray = new T.Raycaster();
      ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
      const hit = ray.intersectObjects(model.layers.get('boreholes').obj.children, false)[0];
      if (hit?.object.userData.id) open(hit.object.userData.id);
    });
    if (gone) { renderer.dispose(); renderer = null; return false; }
    watch = new ResizeObserver(size); watch.observe($stage);
    size();
    $msg.hidden = true;
    return true;
  }

  function size() {
    if (!renderer) return;
    const w = Math.max(300, Math.round($stage.clientWidth || 900)), h = Math.round(Math.max(360, Math.min(700, w * 0.62)));
    renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); render();
  }

  const label = (text, colourText = '#111') => {
    const cv = document.createElement('canvas'), ctx = cv.getContext('2d'), fs = 40;
    ctx.font = `700 ${fs}px system-ui, sans-serif`;
    cv.width = Math.ceil(ctx.measureText(text).width) + 24; cv.height = fs + 20;
    ctx.font = `700 ${fs}px system-ui, sans-serif`; ctx.textBaseline = 'middle';
    ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.strokeText(text, 12, cv.height / 2);
    ctx.fillStyle = colourText; ctx.fillText(text, 12, cv.height / 2);
    const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
    const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.userData.aspect = cv.width / cv.height; sp.renderOrder = 10;
    return sp;
  };
  const meshOf = (positions, indices, mat) => {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    g.setIndex(indices); g.computeVertexNormals();
    return new T.Mesh(g, mat);
  };

  /** Build the model: everything in metres from the site centre (x east, y up, -z north), y scaled by the exaggeration. */
  function build() {
    if (model) { world.remove(model.root); world.remove(model.labels); model.root.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); }
    const sc = scene();
    if (!sc.columns.length) { model = null; $msg.hidden = false; $msg.textContent = 'No borehole can be drawn yet: each needs a survey point (or a phone position), a ground level and logged units.'; render(); return; }
    $msg.hidden = true;
    const x = extentOf(sc), floorZ = x.z0 - Math.max(0.3, (x.z1 - x.z0) * 0.08);
    const P = (e, n, z) => [e - x.ce, z - x.cz, -(n - x.cn)];
    const root = new T.Group(), lab = new T.Group();
    const layers = new Map();
    const layer = (id, title, swatch = '') => { const g = new T.Group(); root.add(g); layers.set(id, { obj: g, title, swatch }); return g; };
    const w = Math.max(0.5, x.span / 130);

    // boreholes: a box per unit
    const gB = layer('boreholes', 'Boreholes (as logged)');
    const mats = new Map(), lam = (c, extra = {}) => { const k = `${c}|${JSON.stringify(extra)}`; if (!mats.has(k)) mats.set(k, new T.MeshLambertMaterial({ color: c, ...extra })); return mats.get(k); };
    for (const col of sc.columns) for (const u of col.units) {
      const h = u.base - u.top, mesh = new T.Mesh(new T.BoxGeometry(w, h, w), lam(colour(u.lith)));
      mesh.position.set(...P(col.e, col.n, col.gl - (u.top + u.base) / 2));
      mesh.userData = { id: col.id, title: `${col.label} · ${m2(u.top)}–${m2(u.base)} m · ${[u.lith, u.unit].filter(Boolean).join(' · ')}` };
      gB.add(mesh);
    }
    // transect panels, one mesh per lithology
    const gP = layer('panels', 'Transect panels (joined between boreholes)');
    const byLith = new Map();
    for (const p of sc.panels) {
      const b = byLith.get(p.lith) || { pos: [], idx: [] }; byLith.set(p.lith, b);
      const o = b.pos.length / 3;
      b.pos.push(...P(p.a.e, p.a.n, p.a.zt), ...P(p.b.e, p.b.n, p.b.zt), ...P(p.b.e, p.b.n, p.b.zb), ...P(p.a.e, p.a.n, p.a.zb));
      b.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    for (const [lith, b] of byLith) gP.add(meshOf(b.pos, b.idx, lam(colour(lith), { side: T.DoubleSide, transparent: true, opacity: 0.92 })));
    // modelled surfaces: the ground, and the top of each unit
    const surface = (id, title, tin, c, opacity) => {
      if (!tin) return;
      const g = layer(id, title, c);
      const pos = tin.pts.flatMap((p) => P(p.e, p.n, p.v));
      g.add(meshOf(pos, tin.tris.flat(), new T.MeshLambertMaterial({ color: c, side: T.DoubleSide, transparent: true, opacity, depthWrite: false })));
      const edges = new T.LineSegments(new T.EdgesGeometry(g.children[0].geometry), new T.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18 }));
      g.add(edges);
    };
    surface('ground', 'Modelled ground surface', makeTin(sc.columns.map((b) => ({ e: b.e, n: b.n, v: b.gl, label: b.label }))), '#7aa35c', 0.35);
    for (const U of unitsAcross(sc.columns, joinBy())) {
      const has = sc.columns.filter((b) => U.at.has(b.id));
      surface(`top:${U.key}`, `Modelled top of ${U.name}`, makeTin(has.map((b) => ({ e: b.e, n: b.n, v: b.gl - U.at.get(b.id).top, label: b.label }))), colour(U.lith), 0.62);
    }
    // the floor: a plan of the site at the level of the deepest borehole, with the transect lines
    const gF = layer('floor', 'Floor grid and transect lines');
    const fw = x.e1 - x.e0, fd = x.n1 - x.n0;
    const floor = new T.Mesh(new T.PlaneGeometry(fw, fd), new T.MeshBasicMaterial({ color: 0xe8ebe4, side: T.DoubleSide }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(...P((x.e0 + x.e1) / 2, (x.n0 + x.n1) / 2, floorZ));
    gF.add(floor);
    const gs = niceStep(Math.max(fw, fd), 8), grid = [];
    for (let e = Math.ceil(x.e0 / gs) * gs; e <= x.e1; e += gs) grid.push(...P(e, x.n0, floorZ + 0.001), ...P(e, x.n1, floorZ + 0.001));
    for (let n = Math.ceil(x.n0 / gs) * gs; n <= x.n1; n += gs) grid.push(...P(x.e0, n, floorZ + 0.001), ...P(x.e1, n, floorZ + 0.001));
    const gg = new T.BufferGeometry(); gg.setAttribute('position', new T.Float32BufferAttribute(grid, 3));
    gF.add(new T.LineSegments(gg, new T.LineBasicMaterial({ color: 0xc4c9bf })));
    for (const t of sc.lines) {
      const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.Float32BufferAttribute(t.coords.flatMap(([e, n]) => P(e, n, floorZ + 0.002)), 3));
      gF.add(new T.Line(lg, new T.LineBasicMaterial({ color: 0x4b5563 })));
    }
    // drop lines from each borehole to the floor
    const drops = sc.columns.flatMap((c) => [...P(c.e, c.n, c.gl - c.end), ...P(c.e, c.n, floorZ)]);
    const dg = new T.BufferGeometry(); dg.setAttribute('position', new T.Float32BufferAttribute(drops, 3));
    gF.add(new T.LineSegments(dg, new T.LineBasicMaterial({ color: 0x9ca3af })));
    // the water level: a flat sheet that can be raised through the model
    const water = new T.Mesh(new T.PlaneGeometry(fw, fd), new T.MeshLambertMaterial({ color: 0x2f7fd0, transparent: true, opacity: 0.38, side: T.DoubleSide, depthWrite: false }));
    water.rotation.x = -Math.PI / 2; water.position.set(0, 0, P((x.e0 + x.e1) / 2, (x.n0 + x.n1) / 2, 0)[2]);
    root.add(water);
    // labels (outside the exaggerated group, so they keep their shape)
    const labelled = [];
    for (const c of sc.columns) { const s = label(`${c.label}${c.glFrom === 'app' ? '*' : ''}`); lab.add(s); labelled.push({ s, e: c.e, n: c.n, z: c.gl, lift: 1 }); }
    for (const t of sc.lines) { const [e, n] = t.coords[t.coords.length - 1]; const s = label(t.label, '#4b5563'); lab.add(s); labelled.push({ s, e, n, z: floorZ, lift: 0.4 }); }
    layers.set('labels', { obj: lab, title: 'Labels' });

    world.add(root); world.add(lab);
    model = { root, labels: lab, layers, x, floorZ, water, labelled, P };
    // the water slider runs from the floor to the highest ground
    const lo = floorZ, hi = x.z1 + 0.2;
    $water.min = String(lo.toFixed(2)); $water.max = String(hi.toFixed(2));
    if (W.level == null || W.level < lo || W.level > hi) W.level = +(x.z0 + (x.z1 - x.z0) * 0.6).toFixed(2);
    $water.value = String(W.level);
    $waterOn.checked = !!W.on; $water.disabled = !W.on;
    toggles(); apply(); render();
  }

  function toggles() {
    $toggles.innerHTML = [...model.layers].map(([id, l]) => `<label class="v3-toggle"><input type="checkbox" data-layer="${esc(id)}"${state.hidden.has(id) ? '' : ' checked'}>${l.swatch ? `<i style="background:${esc(l.swatch)}"></i>` : ''}${esc(l.title)}</label>`).join('');
  }

  /** Apply the exaggeration, layer visibility and water level. */
  function apply() {
    if (!model) return;
    const ve = state.ve || model.x.autoVe;
    model.root.scale.y = ve;
    for (const [id, l] of model.layers) l.obj.visible = !state.hidden.has(id);
    model.water.visible = !!W.on;
    model.water.position.y = W.level - model.x.cz;
    $waterOut.textContent = W.on ? `${m2(W.level)} m OD` : '';
    const span = model.x.span, h = span / 28;
    for (const L of model.labelled) {
      const [px, py, pz] = model.P(L.e, L.n, L.z);
      L.s.position.set(px, py * ve + h * L.lift, pz);
      L.s.scale.set(h * L.s.userData.aspect * 0.55, h * 0.55, 1);
    }
    render();
  }

  function view(yaw = DEFAULT_VIEW.yaw, pitch = DEFAULT_VIEW.pitch) {
    if (!model) return;
    const ve = state.ve || model.x.autoVe;
    const R = Math.hypot((model.x.e1 - model.x.e0) / 2, (model.x.n1 - model.x.n0) / 2, ((model.x.z1 - model.floorZ) / 2) * ve);
    const d = R * 2.4, yr = (yaw * Math.PI) / 180, pr = (Math.min(89.5, pitch) * Math.PI) / 180;
    const cy = ((model.x.z1 + model.floorZ) / 2 - model.x.cz) * ve;
    controls.target.set(0, cy, 0);
    cam.position.set(-Math.sin(yr) * Math.cos(pr) * d, cy + Math.sin(pr) * d, Math.cos(yr) * Math.cos(pr) * d);
    cam.near = d / 100; cam.far = d * 20; cam.updateProjectionMatrix();
    controls.update(); render();
  }

  $box.addEventListener('change', (e) => {
    const k = e.target.dataset.v3, lid = e.target.dataset.layer;
    if (!k && !lid) return;
    e.stopPropagation();
    if (lid) { if (e.target.checked) state.hidden.delete(lid); else state.hidden.add(lid); }
    if (k === 've') { state.ve = Number(e.target.value) || 0; apply(); view(); return; }
    if (k === 'waterOn') { W.on = e.target.checked; $water.disabled = !W.on; }
    apply();
  });
  $water.addEventListener('input', () => { W.level = Number($water.value); apply(); });
  $box.querySelector('[data-v3-reset]').onclick = () => view();
  $box.querySelector('[data-v3-plan]').onclick = () => view(0, 89.5);
  const safe = String(name).replace(/[^\w-]+/g, '_');
  $box.querySelector('[data-v3-png]').onclick = () => { if (!renderer) return; renderer.render(world, cam); renderer.domElement.toBlob((b) => b && download(`${safe}_3d_model.png`, b), 'image/png'); };
  $box.querySelector('[data-v3-glb]').onclick = () => { const sc = scene(); if (sc.columns.length) download(`${safe}_borehole_model.glb`, fenceGLB(sc, sc.columns, { colour, joinBy: joinBy(), ve: state.ve, site: name })); };

  return {
    async draw() {
      ready ||= init();
      if (!(await ready)) return;
      const first = !model;
      build();
      if (first) view();
    },
    dispose() {
      gone = true;
      watch?.disconnect();
      if (frame) cancelAnimationFrame(frame);
      controls?.dispose();
      world?.traverse((o) => { o.geometry?.dispose(); [].concat(o.material || []).forEach((m) => { m.map?.dispose(); m.dispose(); }); });
      renderer?.dispose(); renderer?.forceContextLoss(); renderer = null;
    },
  };
}
