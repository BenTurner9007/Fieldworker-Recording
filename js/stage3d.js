// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// The 3D stage shared by the 3D viewers (js/viewer3d.js: boreholes; js/slots3d.js: excavated slots): the WebGL
// canvas, light, camera and its controls, text labels, taps, a saved image, and freeing it all afterwards.
// three.js is loaded only when a viewer is opened (js/vendor/three/three.js, cached for offline use).

/** The markup of a stage: put it where the 3D picture goes. */
export const STAGE_HTML = '<div class="v3-stage"><div class="v3-canvas"></div><div class="v3-north" aria-hidden="true"><span>N</span>▲</div><p class="v3-msg muted">Loading the 3D viewer…</p></div>';

/**
 * The stage in $box, which holds STAGE_HTML. instead: what to suggest when 3D can't be shown.
 * onTap(raycaster): a tap on the picture (not the end of a turn).
 * ready() → true once it can be drawn on; then T (three.js) and world (the scene) are there.
 */
export function stage3d($box, { instead = '', onTap = () => {} } = {}) {
  const $stage = $box.querySelector('.v3-stage'), $canvas = $box.querySelector('.v3-canvas'), $msg = $box.querySelector('.v3-msg'), $north = $box.querySelector('.v3-north');
  let renderer = null, cam, controls, started = null, frame = 0, watch = null, gone = false;
  const st = { T: null, world: null, render, message, ready: () => (started ||= init()), label, look, png, dispose };

  function message(text = '') { $msg.hidden = !text; $msg.textContent = text; }

  function render() {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; if (renderer) { renderer.render(st.world, cam); $north.style.transform = `rotate(${controls.getAzimuthalAngle()}rad)`; } });
  }

  async function init() {
    let T;
    try { T = st.T = await import('./vendor/three/three.js'); } catch { message(`The 3D viewer could not be loaded. Try again when online${instead ? `, or use ${instead}` : ''}.`); return false; }
    if (gone) return false;
    try { renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); } catch {
      message(`This browser can't show 3D (WebGL is off or not supported).${instead ? ` Use ${instead} instead.` : ''}`); return false;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = T.SRGBColorSpace;
    $canvas.appendChild(renderer.domElement);
    const world = st.world = new T.Scene();
    world.background = new T.Color('#f3f5f1');
    world.add(new T.HemisphereLight(0xffffff, 0x8a8f86, 1.6));
    const sun = new T.DirectionalLight(0xffffff, 1.4); sun.position.set(-1, 2, 1.2); world.add(sun);
    cam = new T.PerspectiveCamera(35, 1, 0.1, 1e6);
    controls = new T.OrbitControls(cam, renderer.domElement);
    controls.maxPolarAngle = Math.PI / 2 - 0.001; // stay above the floor
    controls.addEventListener('change', render);
    let down = null;
    renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    renderer.domElement.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
      const r = renderer.domElement.getBoundingClientRect(), ray = new T.Raycaster();
      ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
      onTap(ray);
    });
    watch = new ResizeObserver(size); watch.observe($stage);
    size();
    message();
    return true;
  }

  function size() {
    if (!renderer) return;
    const w = Math.max(300, Math.round($stage.clientWidth || 900)), h = Math.round(Math.max(360, Math.min(700, w * 0.62)));
    renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); render();
  }

  /** Text that always faces the viewer: a sprite; userData.aspect is its width / height. */
  function label(text, colourText = '#111') {
    const { T } = st, cv = document.createElement('canvas'), ctx = cv.getContext('2d'), fs = 40;
    ctx.font = `700 ${fs}px system-ui, sans-serif`;
    cv.width = Math.ceil(ctx.measureText(text).width) + 24; cv.height = fs + 20;
    ctx.font = `700 ${fs}px system-ui, sans-serif`; ctx.textBaseline = 'middle';
    ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.strokeText(text, 12, cv.height / 2);
    ctx.fillStyle = colourText; ctx.fillText(text, 12, cv.height / 2);
    const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
    const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.userData.aspect = cv.width / cv.height; sp.renderOrder = 10;
    return sp;
  }

  /** Look at a point at height y above the middle of the model, from yaw and pitch (degrees), to fit a ball of radius R. */
  function look(y, R, yaw, pitch) {
    const d = R * 2.4, yr = (yaw * Math.PI) / 180, pr = (Math.min(89.5, pitch) * Math.PI) / 180;
    controls.target.set(0, y, 0);
    cam.position.set(-Math.sin(yr) * Math.cos(pr) * d, y + Math.sin(pr) * d, Math.cos(yr) * Math.cos(pr) * d);
    cam.near = d / 100; cam.far = d * 20; cam.updateProjectionMatrix();
    controls.update(); render();
  }

  /** The picture as it is now: save(blob). */
  function png(save) { if (!renderer) return; renderer.render(st.world, cam); renderer.domElement.toBlob((b) => b && save(b), 'image/png'); }

  function dispose() {
    gone = true;
    watch?.disconnect();
    if (frame) cancelAnimationFrame(frame);
    controls?.dispose();
    if (st.world) clear(st.world);
    renderer?.dispose(); renderer?.forceContextLoss(); renderer = null;
  }
  return st;
}

/** Free the shapes, materials and pictures of everything in a group. */
export function clear(group) {
  group.traverse((o) => { o.geometry?.dispose(); [].concat(o.material || []).forEach((m) => { m.map?.dispose(); m.dispose(); }); });
}
