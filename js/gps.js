// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// GPS position field (field type 'gps'): the phone's position and how accurate
// it is, kept on the record as { lat, lon, easting, northing, gridRef, accuracy, at }.
// Sync sends it to the database's latitude / longitude / easting / northing
// columns, which give the record its point in QGIS (EPSG:27700).
//
// On a new record (unless the field is `manual`) the position is taken straight away and keeps updating while
// the form is open, so it settles as the fix improves; tap "Hold this position"
// to stop it. Saved records keep their position unless "Take again" is tapped.
// Works offline: GPS doesn't need signal.

import { wgs84ToBNG, toGridRef } from './osgb.js';
import { icon } from './icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** How good a fix is, for the colour and the quality prompt. */
export const fixQuality = (acc) => (acc == null ? 'none' : acc <= 5 ? 'good' : acc <= 10 ? 'fair' : 'poor');

export function gpsFieldHTML(f, value) {
  return `<fieldset class="field wide gps-field" data-key="${f.key}"><legend>${esc(f.label)}</legend>
    <input type="hidden" id="f-${f.key}" name="${f.key}" value="${esc(value ? JSON.stringify(value) : '')}">
    <div class="gps-box" aria-live="polite">
      <span class="gps-dot" aria-hidden="true"></span>
      <div class="gps-text"><strong class="gps-main"></strong><small class="gps-sub"></small></div>
    </div>
    <div class="row wrap gps-tools">
      <button type="button" class="btn small" data-gps="hold"></button>
      <button type="button" class="btn small" data-gps="clear">Clear position</button>
    </div>
    ${f.hint ? `<small class="muted">${esc(f.hint)}</small>` : ''}
  </fieldset>`;
}

/** Start the GPS for the 'gps' fields on a form. isNew: start taking the position straight away. */
export function attachGPS(form, fields, isNew) {
  for (const f of fields.filter((x) => x.type === 'gps')) {
    const box = form.querySelector(`.gps-field[data-key="${f.key}"]`);
    if (!box) continue;
    const input = box.querySelector('input');
    const $main = box.querySelector('.gps-main'), $sub = box.querySelector('.gps-sub');
    const $hold = box.querySelector('[data-gps="hold"]');
    let pos = null;
    try { pos = input.value ? JSON.parse(input.value) : null; } catch { pos = null; }
    let watch = null, status = '';

    const show = () => {
      const q = fixQuality(pos?.accuracy);
      box.querySelector('.gps-box').dataset.q = watch != null && !pos ? 'wait' : q;
      if (pos) {
        $main.textContent = pos.placed ? pos.gridRef : `± ${Math.round(pos.accuracy)} m · ${pos.gridRef}`;
        $sub.textContent = pos.placed && watch == null ? 'Placed on the site plan' : watch != null
          ? `Live: updating as the fix improves${q === 'poor' ? '. Poor fix: stand still, away from hedges and buildings' : ''}`
          : `Held · ${new Date(pos.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
      } else {
        $main.textContent = watch != null ? 'Finding your position…' : 'No position';
        $sub.textContent = status || (watch != null ? (f.manual ? 'Stand still' : 'Stand still at the find') : `Tap “Take position” ${f.manual ? 'where this happened' : 'at the find'}`);
      }
      $hold.innerHTML = watch != null ? (pos ? '✓ Hold this position' : 'Stop') : `${icon('pin')} ${pos ? 'Take again' : 'Take position'}`;
    };
    const set = (p) => {
      pos = p;
      input.value = p ? JSON.stringify(p) : '';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      show();
    };
    const stop = () => { if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; show(); };
    const start = () => {
      if (!navigator.geolocation) { status = 'This phone has no GPS in the browser'; show(); return; }
      status = '';
      watch = navigator.geolocation.watchPosition((p) => {
        const { latitude: lat, longitude: lon, accuracy } = p.coords;
        const { easting, northing } = wgs84ToBNG(lat, lon);
        // keep a new reading unless it's much worse than the one we have (a brief bad fix)
        if (pos && watch != null && accuracy > pos.accuracy * 2 && Date.now() - Date.parse(pos.at) < 15000) return;
        set({ lat, lon, easting: Math.round(easting * 100) / 100, northing: Math.round(northing * 100) / 100,
          gridRef: toGridRef(easting, northing, 10), accuracy: Math.round(accuracy * 10) / 10, at: new Date().toISOString() });
      }, (err) => {
        // blocked: give up; no fix yet (or a timeout): keep listening, it often comes
        status = err.code === 1 ? 'Location is blocked: allow it for this site in the browser settings' : 'No GPS fix yet: keep still in the open';
        if (err.code === 1) stop(); else show();
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 60000 });
      show();
    };

    $hold.onclick = () => (watch != null ? stop() : start());
    box.querySelector('[data-gps="clear"]').onclick = () => { stop(); set(null); };
    // stop the GPS when the form goes (saved, or left)
    const leave = () => { stop(); window.removeEventListener('hashchange', leave); };
    window.addEventListener('hashchange', leave);
    form.addEventListener('submit', stop, { capture: true });

    if (isNew && !pos && !f.manual) start(); else show();
  }
}
