// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// OpenStreetMap background for the maps (the Site plan and the trench map).
//
// The maps are drawn in British National Grid metres (EPSG:27700); OSM tiles are Web
// Mercator. Over a site the difference is a small rotation and stretch, so each tile is
// placed with an affine transform worked out from where three of its corners land in BNG.
//
// Map data © OpenStreetMap contributors, under the Open Database Licence (ODbL 1.0):
// https://www.openstreetmap.org/copyright. The attribution must show whenever the tiles do,
// including on snapshots. Tiles come from the OpenStreetMap Foundation's server under its
// tile usage policy (https://operations.osmfoundation.org/policies/tiles/): light use only,
// no bulk downloading for offline use, and the browser's normal caching. On an offline
// phone the background is simply blank.

import { wgs84ToBNG } from './osgb.js';

const URL_T = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
export const ATTRIBUTION = '© OpenStreetMap contributors';
export const COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
const MAX_Z = 19;
const MAX_TILES = 64;
const KEY = 'fr:basemap';

/** Is the background switched on on this phone? (on unless switched off) */
export const basemapOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export const setBasemap = (on) => { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* ignore */ } };

/** BNG easting/northing → WGS84 [lat, lon]: Newton's method on the forward conversion (to a few mm). */
export function bngToWgs84(e, n, guess = [54, -2]) {
  let [lat, lon] = guess;
  for (let i = 0; i < 8; i++) {
    const p = wgs84ToBNG(lat, lon);
    const dE = e - p.easting, dN = n - p.northing;
    if (Math.abs(dE) < 0.001 && Math.abs(dN) < 0.001) break;
    const h = 1e-5;
    const a = wgs84ToBNG(lat + h, lon), b = wgs84ToBNG(lat, lon + h);
    // Jacobian of (E, N) with respect to (lat, lon)
    const j11 = (a.easting - p.easting) / h, j12 = (b.easting - p.easting) / h;
    const j21 = (a.northing - p.northing) / h, j22 = (b.northing - p.northing) / h;
    const det = j11 * j22 - j12 * j21;
    if (!det) break;
    lat += (j22 * dE - j12 * dN) / det;
    lon += (-j21 * dE + j11 * dN) / det;
  }
  return [lat, lon];
}

const lon2x = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const lat2y = (lat, z) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z; };
const x2lon = (x, z) => (x / 2 ** z) * 360 - 180;
const y2lat = (y, z) => { const t = Math.PI - (2 * Math.PI * y) / 2 ** z; return (180 / Math.PI) * Math.atan(Math.sinh(t)); };

/**
 * The tiles behind a view, as SVG <image> elements. toMap(sx, sy) → [e, n] and
 * toScreen(e, n) → [sx, sy] are the map's own conversions; k is pixels per metre.
 */
export function basemapSVG(W, H, k, toMap, toScreen) {
  const corners = [[0, 0], [W, 0], [0, H], [W, H]].map(([sx, sy]) => toMap(sx, sy));
  const mid = bngToWgs84(...toMap(W / 2, H / 2));
  const ll = corners.map(([e, n]) => bngToWgs84(e, n, mid));
  // A zoom where a tile pixel is about a screen pixel (Web Mercator metres per pixel at this latitude)
  let z = Math.round(Math.log2(156543.03392 * Math.cos((mid[0] * Math.PI) / 180) * k));
  z = Math.max(0, Math.min(MAX_Z, z));
  let x0, x1, y0, y1;
  for (;;) {
    const xs = ll.map(([, lon]) => lon2x(lon, z)), ys = ll.map(([lat]) => lat2y(lat, z));
    x0 = Math.floor(Math.min(...xs)); x1 = Math.floor(Math.max(...xs));
    y0 = Math.floor(Math.min(...ys)); y1 = Math.floor(Math.max(...ys));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) <= MAX_TILES || z === 0) break;
    z--; // a big screen at a fine zoom: fewer, coarser tiles
  }
  const at = (x, y) => { const p = wgs84ToBNG(y2lat(y, z), x2lon(x, z)); return toScreen(p.easting, p.northing); };
  const f = (v) => v.toFixed(3);
  let out = '';
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      if (y < 0 || y >= 2 ** z) continue;
      const [ax, ay] = at(x, y), [bx, by] = at(x + 1, y), [cx, cy] = at(x, y + 1);
      // unit square → the tile's three corners on screen (a tiny overlap hides hairline seams)
      const m = [bx - ax, by - ay, cx - ax, cy - ay, ax, ay].map(f).join(' ');
      const wx = ((x % 2 ** z) + 2 ** z) % 2 ** z;
      out += `<image class="osm-tile" href="${URL_T(z, wx, y)}" x="0" y="0" width="1.004" height="1.004" preserveAspectRatio="none" transform="matrix(${m})"/>`;
    }
  }
  return `<g class="basemap" opacity="0.85">${out}</g>`;
}

/** Draw the tiles in an SVG onto a canvas (snapshots: an SVG drawn as an image can't load them itself). */
export async function drawBasemapOnCanvas(g, svg) {
  const tiles = [...svg.querySelectorAll('image.osm-tile')];
  if (!tiles.length) return false;
  const load = (src) => new Promise((resolve) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = src;
  });
  const imgs = await Promise.all(tiles.map((t) => load(t.getAttribute('href'))));
  g.save();
  g.globalAlpha = 0.85;
  const base = g.getTransform();
  tiles.forEach((t, i) => {
    if (!imgs[i]) return;
    const [a, b, c, d, e, f] = (/matrix\(([^)]+)\)/.exec(t.getAttribute('transform'))?.[1] || '').split(/\s+/).map(Number);
    g.setTransform(base.multiply(new DOMMatrix([a, b, c, d, e, f])));
    g.drawImage(imgs[i], 0, 0, 1.004, 1.004);
  });
  g.restore();
  return true;
}
