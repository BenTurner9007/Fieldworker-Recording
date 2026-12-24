// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Scan QR codes with the phone's camera, inside the app, with no signal needed.
// Uses the phone's own reader where there is one (Android), otherwise jsQR (iPhones, computers).

let jsqr = null;
const loadJsQR = () => (jsqr ||= new Promise((resolve, reject) => {
  if (window.jsQR) return resolve(window.jsQR);
  const s = document.createElement('script');
  s.src = './js/vendor/qr/jsQR.js';
  s.onload = () => resolve(window.jsQR);
  s.onerror = () => { jsqr = null; s.remove(); reject(new Error('Couldn’t load the QR reader')); };
  document.head.append(s);
}));

async function ownReader() {
  try {
    if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('qr_code')) return new BarcodeDetector({ formats: ['qr_code'] });
  } catch { /* use jsQR */ }
  return null;
}

const why = (err) => (err?.name === 'NotAllowedError' ? 'The camera is blocked. Allow it for OpenTrowel in the phone’s settings, or type the code below.'
  : err?.name === 'NotFoundError' ? 'No camera found: type the code below.'
    : `Couldn’t start the camera: type the code below.`);

/**
 * Show the camera in $box and call onCode(text) for each code seen. The same code isn't sent
 * again until it has been out of view for a couple of seconds. The camera is let go when $box
 * leaves the page or the app goes to the background, and comes back when the app does.
 * onProblem(message) if it can't start.
 */
export function startScanner($box, onCode, onProblem = () => {}) {
  const video = document.createElement('video');
  video.muted = true;
  video.setAttribute('playsinline', '');
  $box.replaceChildren(video);
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d', { willReadFrequently: true });
  let stream = null;
  let turn = 0; // goes up at each start and stop, so an older loop knows to finish
  let reader = null;
  let last = '';
  let lastSeen = 0;

  const release = () => { turn++; stream?.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null; };
  const stop = () => { release(); document.removeEventListener('visibilitychange', onVisible); };
  const onVisible = () => {
    if (!$box.isConnected) return stop();
    if (document.visibilityState === 'visible') start(); else release();
  };

  async function read() {
    if (reader) {
      try { return (await reader.detect(video))[0]?.rawValue || ''; } catch { reader = null; } // some phones say they can, then can't
    }
    const jsQR = await loadJsQR();
    // The middle square of the picture, small enough to read several times a second
    const side = Math.min(video.videoWidth, video.videoHeight);
    const size = Math.min(side, 560);
    canvas.width = canvas.height = size;
    g.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, size, size);
    return jsQR(g.getImageData(0, 0, size, size).data, size, size, { inversionAttempts: 'dontInvert' })?.data || '';
  }

  async function start() {
    release();
    const mine = turn;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera');
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (mine !== turn || !$box.isConnected) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s;
      video.srcObject = s;
      await video.play();
      reader = await ownReader();
      if (!reader) await loadJsQR();
    } catch (err) {
      if (mine !== turn) return;
      console.warn('Scanner:', err);
      release();
      return onProblem(why(err));
    }
    while (mine === turn) {
      if (!$box.isConnected) return stop();
      let text = '';
      if (video.videoWidth) { try { text = await read(); } catch (err) { console.warn('Scanner:', err); } }
      if (mine !== turn) return;
      if (text) {
        const now = Date.now();
        const again = text === last && now - lastSeen < 2000;
        last = text;
        lastSeen = now;
        if (!again) await onCode(text);
      }
      await new Promise((r) => setTimeout(r, 120));
    }
  }

  document.addEventListener('visibilitychange', onVisible);
  start();
  return { stop };
}
