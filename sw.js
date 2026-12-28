// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Service worker: caches the app so it opens with no signal.
// Bump VERSION whenever app files change so devices pick up the update.
const VERSION = 'v174';
const CACHE = `fieldworker-${VERSION}`;
const FILES = [
  './', './index.html', './manifest.webmanifest', './css/styles.css', './css/comfort.css', './css/landscape.css', './js/focus.js', './js/comfort.js', './fonts/atkinson-hyperlegible-400.woff2', './fonts/atkinson-hyperlegible-700.woff2', './fonts/opendyslexic-400.woff2', './fonts/opendyslexic-700.woff2', './css/timeline.css', './config.js', './js/vendor/supabase.js', './js/sync.js', './js/plan.js', './js/timeline.js', './js/boreholes.js', './js/testpits.js', './js/unitmatch.js', './js/safety.js', './js/weather.js', './js/fence3d.js', './js/surfaces.js', './js/viewer3d.js', './js/stage3d.js', './js/vendor/three/three.js', './js/qgis-style.js', './js/hachures.js', './js/shape-fields.js',
  './js/app.js', './js/db.js', './js/drafts.js', './js/locks.js', './js/schema.js', './js/osgb.js', './js/export.js', './js/matrix.js', './js/matrix-view.js', './css/matrix.css', './js/dating.js', './js/chronology.js', './js/chronology-view.js', './js/intcal20.json', './js/helpers.js', './js/numbers.js', './js/import.js', './js/sketch.js',
  './js/photogrammetry.js', './js/munsell.js', './js/theme.js', './js/gps.js', './js/icons.js',
  './js/link-forward.js', './js/walk.js', './js/monuments.js', './js/archive.js', './js/fish-terms.js', './js/fish-vocab.js', './js/research.js', './js/custom-forms.js', './js/history.js', './js/reading.js', './js/kit.js', './js/kit-store.js', './css/kit.css', './js/basemap.js', './js/combo.js', './js/terms.js', './js/field-help.js', './machine-readable.html',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Network first (so updates arrive when online), cache as fallback offline.
// no-cache: always check with the server (GitHub Pages otherwise lets the
// browser reuse files for 10 minutes, so a fix wouldn't show straight away).
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))),
  );
});
