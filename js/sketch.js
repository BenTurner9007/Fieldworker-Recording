// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Hand-drawn sketches (context plan and section). Drawn with a finger or stylus
// in a full-screen pad, kept as lines and labels (not a picture) in the record, so
// they stay small, sync with everything else and can be added to later.
//
// Stored value: { v: 1, w, h, s: [ stroke | label ] }
//   stroke: { c: colour, w: width, p: [x0, y0, x1, y1, …] }   (whole numbers, sketch units)
//   label:  { c: colour, t: 'text', x, y, z: size }

const W = 1000; // sketch units across; height follows the field's shape
const INKS = [['#111111', 'Black'], ['#c62828', 'Red'], ['#1565c0', 'Blue']];
const SIZES = [[3, 'Thin'], [7, 'Thick']];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const blank = (f) => ({ v: 1, w: W, h: Math.round(W * (f.aspect || 0.75)), s: [] });
const parse = (txt, f) => { try { const d = JSON.parse(txt || 'null'); return d && Array.isArray(d.s) ? d : blank(f); } catch { return blank(f); } };

/** Field markup: a preview with Draw / Save image buttons and the value in a hidden input. */
export function sketchFieldHTML(f, value) {
  const id = `f-${f.key}`;
  return `<fieldset class="field wide sketch-field" data-key="${f.key}"><legend>${esc(f.label)}</legend>
    <input type="hidden" id="${id}" name="${f.key}" value="${esc(value ? JSON.stringify(value) : '')}">
    <button type="button" class="sketch-preview" data-sketch-open="${f.key}" aria-label="Open the ${esc(f.label.toLowerCase())} to draw">
      <canvas></canvas><span class="sketch-empty">✎ Tap to draw</span></button>
    ${f.hint ? `<small class="muted">${esc(f.hint)}</small>` : ''}
    <div class="row wrap">
      <button type="button" class="btn" data-sketch-open="${f.key}">✎ Draw</button>
      <button type="button" class="btn" data-sketch-png="${f.key}">⤓ Save as image</button>
    </div></fieldset>`;
}

/** Draw a sketch onto a canvas, scaled to fit width × height (CSS pixels). */
function paint(cv, data, cssW, cssH, { grid = true, bg = '#ffffff', dpr = window.devicePixelRatio || 1, img = null } = {}) {
  cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
  cv.style.width = `${cssW}px`; cv.style.height = `${cssH}px`;
  const g = cv.getContext('2d');
  const k = (cssW / data.w) * dpr;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = bg; g.fillRect(0, 0, cv.width, cv.height);
  g.setTransform(k, 0, 0, k, 0, 0);
  if (img) g.drawImage(img, 0, 0, data.w, data.h); // annotating a picture: it is the background
  else if (grid) { // faint squares, like gridded drafting film (not to scale)
    g.strokeStyle = '#dfe6ee'; g.lineWidth = 1.5;
    for (let x = 50; x < data.w; x += 50) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, data.h); g.stroke(); }
    for (let y = 50; y < data.h; y += 50) { g.beginPath(); g.moveTo(0, y); g.lineTo(data.w, y); g.stroke(); }
  }
  for (const s of data.s) drawItem(g, s);
}

function drawItem(g, s) {
  if (s.t != null) {
    g.fillStyle = s.c; g.font = `600 ${s.z || 34}px system-ui, sans-serif`; g.textBaseline = 'middle'; g.textAlign = 'center';
    g.lineWidth = 8; g.strokeStyle = 'rgba(255,255,255,.85)'; g.strokeText(s.t, s.x, s.y); g.fillText(s.t, s.x, s.y);
    return;
  }
  const p = s.p;
  g.strokeStyle = s.c; g.fillStyle = s.c; g.lineWidth = s.w; g.lineCap = 'round'; g.lineJoin = 'round';
  if (p.length === 2) { g.beginPath(); g.arc(p[0], p[1], s.w / 2, 0, Math.PI * 2); g.fill(); return; }
  g.beginPath(); g.moveTo(p[0], p[1]);
  // smooth: curve through the midpoints between recorded points
  for (let i = 2; i < p.length - 2; i += 2) g.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
  g.lineTo(p[p.length - 2], p[p.length - 1]);
  g.stroke();
}

/** Is a point near a stroke or label? (for the eraser) */
function hits(s, x, y, r) {
  if (s.t != null) return Math.abs(x - s.x) < Math.max(r, (s.z || 34) * s.t.length * 0.32) && Math.abs(y - s.y) < Math.max(r, (s.z || 34) * 0.7);
  const p = s.p;
  for (let i = 0; i < p.length; i += 2) {
    if (i + 3 >= p.length) { if (Math.hypot(p[i] - x, p[i + 1] - y) < r + s.w) return true; continue; }
    const ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3];
    const L = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = L ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L)) : 0;
    if (Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y) < r + s.w) return true;
  }
  return false;
}

/**
 * Wire up every sketch field in a form. fields: the record type's field list;
 * title(f): heading for a saved image (e.g. "LEI26 · Intervention 3 · Plan sketch").
 */
export function attachSketches(form, fields, title = (f) => f.label) {
  const defs = fields.filter((f) => f.type === 'sketch');
  for (const f of defs) {
    const input = form.querySelector(`[name="${f.key}"]`);
    const box = form.querySelector(`.sketch-field[data-key="${f.key}"]`);
    if (!input || !box) continue;
    const preview = () => {
      const data = parse(input.value, f);
      const btn = box.querySelector('.sketch-preview');
      const w = Math.max(200, btn.clientWidth || 300);
      paint(btn.querySelector('canvas'), data, w, Math.round(w * data.h / data.w));
      btn.classList.toggle('has-ink', data.s.length > 0);
    };
    preview();
    new ResizeObserver(() => preview()).observe(box);
    box.querySelectorAll(`[data-sketch-open="${f.key}"]`).forEach((b) => (b.onclick = () => openPad(f, input, preview)));
    box.querySelector(`[data-sketch-png="${f.key}"]`).onclick = () => savePNG(parse(input.value, f), title(f));
  }
}

/** Records with a plan and a section sketch: [type, letter in the file name].
 *  Contexts since Dec 2026; interventions drawn before then keep theirs. */
export const SKETCHED = [['context', 'C'], ['intervention', 'I']];
export const SKETCH_KINDS = [['sketchPlan', 'plan'], ['sketchSection', 'section']];

/** File name used for a sketch in the "Download sketches" ZIP, e.g. LEI26_C1003_plan.png.
 *  Keep in step with public.fw_sketch_file() in supabase/sketches.sql, which QGIS uses to find the file. */
export function sketchFileName(siteCode, number, kind, letter = 'C') {
  const safe = (v) => String(v ?? '').replace(/[^A-Za-z0-9_-]+/g, '_');
  return `${safe(siteCode)}_${letter}${safe(number)}_${kind}.png`;
}

/** A sketch's stored value (object or JSON text) as drawing data, or null when nothing is drawn. */
export function sketchData(v) {
  try { const d = typeof v === 'string' ? JSON.parse(v) : v; return d && Array.isArray(d.s) && d.s.length ? d : null; } catch { return null; }
}

/** Render a sketch as a PNG (1600 px wide, with a heading strip). Same size on every phone. */
export function sketchPNGBlob(data, heading) {
  const cssW = 1600, pad = 90;
  const cv = document.createElement('canvas');
  paint(cv, data, cssW, Math.round(cssW * data.h / data.w), { grid: true, dpr: 1 });
  const out = document.createElement('canvas');
  out.width = cv.width; out.height = cv.height + pad;
  const g = out.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, out.width, out.height);
  g.fillStyle = '#111'; g.font = '600 34px system-ui, sans-serif'; g.textBaseline = 'middle';
  g.fillText(heading, 24, pad / 2);
  g.fillStyle = '#666'; g.font = '24px system-ui, sans-serif'; g.textAlign = 'right';
  g.fillText('Sketch, not to scale', out.width - 24, pad / 2);
  g.drawImage(cv, 0, pad);
  return new Promise((res) => out.toBlob(res, 'image/png'));
}

async function savePNG(data, heading) {
  const blob = await sketchPNGBlob(data, heading);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${heading.replace(/[^\w-]+/g, '_').replace(/_+/g, '_')}.png`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** The full-screen drawing pad. Changes go back into the form's hidden input on Done. */
function openPad(f, input, onDone, img = null) {
  const data = JSON.parse(JSON.stringify(parse(input.value, f)));
  const undo = [];
  let ink = INKS[0][0], size = SIZES[0][0], tool = 'pen';

  const el = document.createElement('div');
  el.className = 'sketch-pad';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', f.label);
  el.innerHTML = `
    <div class="sketch-bar">
      <div class="sketch-head"><strong>${esc(f.label)}</strong><button type="button" class="btn primary" data-act="done">Done</button></div>
      <div class="sketch-tools" role="toolbar">
        ${INKS.map(([c, n]) => `<button type="button" data-ink="${c}" aria-label="${n} pen" title="${n} pen"><i style="background:${c}"></i></button>`).join('')}
        ${SIZES.map(([w, n]) => `<button type="button" data-size="${w}" aria-label="${n} line" title="${n} line"><i class="dot" style="width:${w + 4}px;height:${w + 4}px"></i></button>`).join('')}
        <button type="button" data-tool="text" title="Add a label, e.g. a context number">Aa</button>
        <button type="button" data-tool="erase" title="Rubber: tap or drag over a line to remove it">⌫</button>
        <button type="button" data-act="undo" title="Undo">↶</button>
        <button type="button" data-act="clear" title="Clear the whole sketch">Clear</button>
      </div>
    </div>
    <p class="sketch-tip" aria-live="polite"></p>
    <div class="sketch-stage"><canvas></canvas></div>`;
  document.body.appendChild(el);
  document.body.classList.add('sketching');
  const cv = el.querySelector('canvas'), stage = el.querySelector('.sketch-stage'), tip = el.querySelector('.sketch-tip');
  let cssW = 0;
  const layout = () => {
    const r = stage.getBoundingClientRect();
    cssW = Math.min(r.width, r.height * data.w / data.h);
    paint(cv, data, cssW, cssW * data.h / data.w, { img });
  };
  const ro = new ResizeObserver(layout); ro.observe(stage);
  const tips = { pen: img ? 'Draw on the picture with your finger or a stylus: ring things, add arrows, label them.' : 'Draw with your finger or a stylus. Not to scale: show shapes, edges and what’s next to what.', text: 'Tap where the label goes (e.g. a context number).', erase: 'Tap or drag over a line or label to remove it.' };
  const sync = () => {
    el.querySelectorAll('[data-ink]').forEach((b) => b.setAttribute('aria-pressed', String(tool !== 'erase' && b.dataset.ink === ink)));
    el.querySelectorAll('[data-size]').forEach((b) => b.setAttribute('aria-pressed', String(tool === 'pen' && +b.dataset.size === size)));
    el.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
    tip.textContent = tips[tool];
  };
  sync();
  const toUnits = (e) => { const r = cv.getBoundingClientRect(); const k = data.w / r.width; return [Math.round((e.clientX - r.left) * k), Math.round((e.clientY - r.top) * k)]; };
  const snapshot = () => { undo.push(JSON.stringify(data.s)); if (undo.length > 60) undo.shift(); };

  let cur = null, erased = false, down = false;
  cv.onpointerdown = (e) => {
    e.preventDefault();
    down = true;
    cv.setPointerCapture(e.pointerId);
    const [x, y] = toUnits(e);
    if (tool === 'text') {
      const t = prompt('Label (e.g. a context number):');
      if (t && t.trim()) { snapshot(); data.s.push({ c: ink, t: t.trim().slice(0, 40), x, y, z: 34 }); layout(); }
      return;
    }
    if (tool === 'erase') { erased = false; erase(x, y); return; }
    snapshot();
    cur = { c: ink, w: size, p: [x, y] };
    data.s.push(cur);
    layout();
  };
  const erase = (x, y) => {
    const i = data.s.findIndex((s) => hits(s, x, y, 14));
    if (i < 0) return;
    if (!erased) { snapshot(); erased = true; }
    data.s.splice(i, 1);
    layout();
  };
  cv.onpointermove = (e) => {
    if (!down) return;
    if (tool === 'erase') { erase(...toUnits(e)); return; }
    if (!cur) return;
    for (const ev of e.getCoalescedEvents ? e.getCoalescedEvents() : [e]) {
      const [x, y] = toUnits(ev);
      const p = cur.p;
      if (Math.hypot(x - p[p.length - 2], y - p[p.length - 1]) >= 3) p.push(x, y);
    }
    // draw just the new bit (cheap), the full redraw happens on lift
    const g = cv.getContext('2d'), p = cur.p, k = (cssW / data.w) * (window.devicePixelRatio || 1);
    if (p.length >= 4) {
      g.setTransform(k, 0, 0, k, 0, 0);
      g.strokeStyle = cur.c; g.lineWidth = cur.w; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(p[p.length - 4], p[p.length - 3]); g.lineTo(p[p.length - 2], p[p.length - 1]); g.stroke();
    }
  };
  cv.onpointerup = cv.onpointercancel = () => { down = false; if (cur) { cur = null; layout(); } };

  el.querySelector('.sketch-bar').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.ink) { ink = b.dataset.ink; if (tool === 'erase') tool = 'pen'; }
    else if (b.dataset.size) { size = +b.dataset.size; tool = 'pen'; }
    else if (b.dataset.tool) tool = tool === b.dataset.tool ? 'pen' : b.dataset.tool;
    else if (b.dataset.act === 'undo') { if (undo.length) { data.s = JSON.parse(undo.pop()); layout(); } }
    else if (b.dataset.act === 'clear') { if (data.s.length && confirm('Clear the whole sketch?')) { snapshot(); data.s = []; layout(); } }
    else if (b.dataset.act === 'done') {
      ro.disconnect();
      el.remove();
      document.body.classList.remove('sketching');
      input.value = data.s.length ? JSON.stringify(data) : '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      onDone();
      return;
    }
    sync();
  };
}

// ---------- drawing on pictures (notebook) ----------
// The marks are kept as lines and labels in the record, like a sketch, sized to the picture
// (1000 units across); the picture itself is never changed, so marks can be edited later.

const loadImage = (blob) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(blob);
  const im = new Image();
  im.onload = () => resolve(im); // the URL stays valid while the picture is in use
  im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not open the picture')); };
  im.src = url;
});

/** Open the drawing pad over a picture. Resolves with the marks ({ v, w, h, s }), or null if none. */
export async function annotateImage(blob, marks, title = 'Draw on the picture') {
  const im = await loadImage(blob);
  const aspect = im.naturalHeight / im.naturalWidth;
  const start = marks?.s?.length ? { v: 1, w: W, h: Math.round(W * aspect), s: marks.s } : null;
  const input = { value: start ? JSON.stringify(start) : '', dispatchEvent() {} };
  return new Promise((resolve) => openPad({ label: title, aspect }, input, () => {
    resolve(input.value ? JSON.parse(input.value) : null);
  }, im));
}

/** The picture with its marks drawn on, at up to maxPx across (JPEG for photos, PNG for site plan snapshots). */
export async function composeImage(blob, marks, { maxPx = 2400, type = blob.type === 'image/png' ? 'image/png' : 'image/jpeg' } = {}) {
  if (!marks?.s?.length) return blob;
  const im = await loadImage(blob);
  const w = Math.min(im.naturalWidth, maxPx), h = Math.round(w * im.naturalHeight / im.naturalWidth);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  g.drawImage(im, 0, 0, w, h);
  const k = w / (marks.w || W);
  g.setTransform(k, 0, 0, k, 0, 0);
  for (const s of marks.s) drawItem(g, s);
  return new Promise((resolve) => cv.toBlob((b) => resolve(b || blob), type, 0.9));
}
