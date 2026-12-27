// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// "Make it work for me" (More → Display): reading and comfort settings. Everyone's needs differ, so each
// one is separate, optional, and kept on this phone only. The looks are in css/comfort.css, switched by
// data- attributes on <html>. To add a setting, add it to SETTINGS and style its attribute there.

const KEY = 'fr:comfort';
const root = document.documentElement;

/** The first choice of each is the standard one. */
export const SETTINGS = [
  { key: 'size', label: 'Text size', choices: [['', 'Standard'], ['l', 'Large'], ['xl', 'Larger'], ['xxl', 'Largest']] },
  { key: 'space', label: 'Spacing', hint: 'More room between lines, words and letters.', choices: [['', 'Standard'], ['wide', 'Wide']] },
  { key: 'font', label: 'Font', hint: 'Clear has letters that are hard to mix up (I, l, 1). OpenDyslexic has weighted letters, which some people with dyslexia prefer.',
    choices: [['', 'Standard'], ['clear', 'Clear'], ['dyslexic', 'OpenDyslexic']] },
  { key: 'scheme', label: 'Light or dark', choices: [['', 'Same as phone'], ['light', 'Light'], ['dark', 'Dark']] },
  { key: 'tint', label: 'Background', hint: 'A soft tint instead of white, on light screens.', choices: [['', 'Standard'], ['cream', 'Cream'], ['blue', 'Pale blue'], ['green', 'Pale green']] },
  { key: 'calm', label: 'Calm mode', hint: 'Softer colours and no movement. “To finish” prompts turn grey; errors and safety warnings keep their colours.', choices: [['', 'Off'], ['on', 'On']] },
  { key: 'focus', label: 'Focus mode', hint: 'Record forms show one step at a time, with Back and Next. “Whole form” on any form shows all of that one.', choices: [['', 'On'], ['off', 'Off']] },
  { key: 'essentials', label: 'Just the essentials', hint: 'In focus mode, optional fields stay out of the way until you want them. Health and safety forms always show everything.', choices: [['', 'Off'], ['on', 'On']] },
];

export function comfort() {
  let c = {};
  try { c = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* standard */ }
  return Object.fromEntries(SETTINGS.map((s) => [s.key, s.choices.some(([v]) => v === c[s.key]) ? c[s.key] : '']));
}

/** No movement: asked for here, or in the phone's own settings. */
export const still = () => root.dataset.calm === 'on' || matchMedia('(prefers-reduced-motion: reduce)').matches;
/** How to scroll to something: a glide, or straight there. */
export const glide = () => (still() ? 'auto' : 'smooth');

// Light or dark follows the phone through "prefers-color-scheme" rules in the CSS. Choosing one here
// switches those rules on or off, so the colours are only ever written once.
const wasFor = new WeakMap(); // rule → the scheme it was written for
function applyScheme() {
  const want = root.dataset.scheme;
  for (const sheet of document.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const r of rules) {
      if (!r.media) continue;
      const m = wasFor.get(r) || r.media.mediaText.match(/^\(prefers-color-scheme: (light|dark)\)$/)?.[1];
      if (!m) continue;
      wasFor.set(r, m);
      const text = !want ? `(prefers-color-scheme: ${m})` : want === m ? 'all' : 'not all';
      if (r.media.mediaText !== text) r.media.mediaText = text;
    }
  }
}

export function applyComfort() {
  for (const [k, v] of Object.entries(comfort())) if (v) root.dataset[k] = v; else delete root.dataset[k];
  applyScheme();
}

export function setComfort(changes) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...comfort(), ...changes })); } catch { /* private browsing: not kept */ }
  applyComfort();
}

/** The settings as rows of buttons. They take effect as they are tapped, so the screen is its own preview. */
export function renderComfort($el) {
  const now = comfort();
  $el.innerHTML = SETTINGS.map((s) => `<div class="field" role="group" aria-labelledby="cf-${s.key}"><span class="label" id="cf-${s.key}">${s.label}</span>
    <div class="seg">${s.choices.map(([v, l]) => `<button type="button" data-set="${s.key}" data-v="${v}" aria-pressed="${now[s.key] === v}">${l}</button>`).join('')}</div>
    ${s.hint ? `<small class="muted">${s.hint}</small>` : ''}</div>`).join('');
  $el.onclick = (e) => {
    const b = e.target.closest('[data-set]');
    if (!b) return;
    const top = b.getBoundingClientRect().top;
    setComfort({ [b.dataset.set]: b.dataset.v });
    for (const x of b.parentElement.children) x.setAttribute('aria-pressed', String(x === b));
    scrollBy(0, b.getBoundingClientRect().top - top); // bigger text moves the page: keep the button under the finger
  };
}

// Colours chosen in theme.js are written as new rules: put them on the same footing
window.addEventListener('fw:theme-applied', applyScheme);
