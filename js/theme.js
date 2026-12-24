// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Your own app colours, chosen from a Munsell-style chart (More → App colours).
// Colours are personal: kept on this phone and, when signed in, on your account,
// so they follow you to any phone you sign in on. Nobody else sees them.
//
// A ready-made scheme (PRESETS) can be picked, and three colours can be chosen on top of it: the header bar, buttons and links, and highlights
// (focus rings, the line under the header). Munsell value is lightness, so the app
// keeps text readable by moving a chosen colour lighter or darker on the same hue
// page when it would be too faint (WCAG contrast 4.5:1 for text, 3:1 for highlights),
// separately for light and dark screens. Sun mode ignores these colours.
//
// Colours can be saved as your own named themes ("My themes"), to switch back to later.
// They travel with the colours, so they follow you to other phones too.
//
// Screen colours are approximate, from the public Munsell renotation data
// (tools/make-theme-chart.py makes CHART).

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Hue page → value → hex of chroma /2, /4, /6 … ('' = can't be shown on a screen). N = the neutral greys. */
const CHART = {"5R":{"2":"412b2d,4d252a,571d28,620e25","3":"5a4141,693a3b,743335,802830,8b182b","4":"725a59,825452,8f4d4c,9b4545,a63b3f,b12f39,bc1a33","5":"8a7573,9b6e6c,aa6765,b7605e,c45756,d04c50,da414a","6":"a48e8d,b58986,c4827e,d17b77,df7370,ec6a69,f86062","7":"bea9a7,cfa39f,df9d98,ee9590,fc8e89","8":"d6c4c2,eabdb9,fbb7b1","9":"f1dfdd"},"10R":{"2":"412b29,4d2521,571e1a,611212,6b000a","3":"5a423d,683c33,733529,7e2c1e,882111,910e00","4":"735b55,82554a,8e4f3e,9a4832,a44024,ad3712","5":"8b756f,9b6f62,a96955,b66248,c25b39,cc5328,d44c13","6":"a58e88,b6897b,c4846f,d17d62,de7753,e96f42,f4682f","7":"bfa9a2,d0a395,e09e88,ef9779,fb916c","8":"d7c4be,ecbeae,fdb8a0","9":"f3dfd9"},"5YR":{"2":"3f2d25,4a2817,522303","3":"584338,633f2a,6d3b19,743700","4":"715c4f,7f573f,88532f,904f1b","5":"8a7569,987158,a46d46,ae6931,b6651a","6":"a58f82,b38b71,c0875e,ca834b,d47f35,db7b17","7":"bfa99c,cea58a,dba177,e69d64,f0994f,f99534,ff9204","8":"d9c4b6,e9c0a2,f7bc90","9":"f4dfd0"},"10YR":{"2":"3c2e21,442c0d","3":"544535,5d4322,634008","4":"6e5d4b,785b36,7f5921,845700","5":"877764,92744f,9b7237,a2701b","6":"a1917d,ac8f67,b68c50,be8a36,c38813","7":"bcab96,c7a97f,d1a768,d9a450,e0a234","8":"d6c6af,e2c498,ecc181,f5bf68,fdbd4e,ffbb2a","9":"f1e1c8,fedfaf"},"5Y":{"2":"37301f,3d2f04","3":"4f4733,54461e,594500","4":"686049,6f5f30,735e15","5":"817961,887948,8e782c,927702","6":"9b9379,a29361,a89245,ad9124","7":"b6ad92,bcad78,c2ad5e,c7ac41,ccab13","8":"d0c8ab,d6c891,dcc876,e2c759,e6c737","9":"ece3c3,f2e3a8,f8e38c,fde370,ffe251"},"10Y":{"2":"333221,343205","3":"4a4934,4b491d","4":"626149,656230,666312","5":"7c7b62,7e7c48,807d2a","6":"969579,999660,9a9743,9c971f","7":"b0af92,b3b078,b5b15d,b7b23d,b8b200","8":"cbcaaa,cecb90,d0cc74,d2cd57,d3cd31","9":"e7e5c2,e9e6a7,ece78b,ede86c,efe94b,f0e90f"},"5GY":{"2":"2e3325,293513","3":"444a38,3f4c25,3b4e0c","4":"5c634d,586538,536821","5":"767c65,727f50,6d8138,698318","6":"8f977c,8c9967,889c4f,839e32,7fa000","7":"aab194,a6b47e,a2b667,9eb84d,9aba28","8":"c5cbac,c2ce95,bed17d,bad364,b6d544,b1d708","9":"e0e7c4,ddeaaa,d9ec91,d5ef75,d2f158,cef32c"},"10GY":{"2":"29342a,1b3720,053a16","3":"3e4b3e,304f32,205226,005418","4":"556454,486847,386c39,226f29","5":"6e7e6c,61825f,538651,428941,298c30","6":"869984,7a9d76,6ca067,5ca458,4aa748,2faa35","7":"a0b39d,93b78e,87bb80,78be70,67c25f,51c54d,34c838","8":"b9ceb6,add2a6,9fd696,91da87,80de76,6de163,56e450","9":"d3e9cf,c6eebe,b5f3ab,a8f79b,97fb89,85fe78,6fff64"},"5G":{"2":"26342d,113829","3":"3a4c43,24503d","4":"50655a,3b6954,186d4f","5":"687f73,54836d,3b8767","6":"80998c,6b9e85,54a27f,32a67a","7":"99b4a5,85b99e,70bd98,53c192,1cc58d","8":"b2cfbe,9fd4b7,86d9b0,6bddaa,44e1a4","9":"ccead8,b6f0d0,9bf6c8,7efbc1,59ffbb"},"10G":{"2":"243430,08382f","3":"374c46,1b5045","4":"4e655e,346a5c","5":"667f77,4f8475,2f8873","6":"7e9990,659f8e,4aa38c,0fa78a","7":"97b4aa,81b9a7,67bda4,41c2a2","8":"b0cfc4,99d4c0,7dd9be,5cddbb,19e2b9","9":"c9eade,b0f0da,91f6d7,6cfbd4,35ffd2"},"5BG":{"2":"223434,003837","3":"354c4a,12504e","4":"4c6562,2f6966","5":"647f7c,4b837e,238781","6":"7d9995,629e97,3fa29a","7":"96b4af,7db9b0,61bdb2,2bc1b4","8":"afcec8,96d4ca,78d9cb,4cddcd","9":"c9eae3,adf0e4,8af6e5,5afbe7"},"10BG":{"2":"213437","3":"344c4f,0e4f57","4":"4c6467,2e686f","5":"657e80,4b8287,1b868f","6":"7e989a,639da1,3da1a8","7":"97b3b4,7db8ba,5fbcc0,20c0c8","8":"b1cdce,96d3d4,75d7db,43dce1","9":"cae9e9,aceff0,87f5f6,50fafc"},"5B":{"2":"21343a,003645","3":"354b52,154e5e","4":"4e646a,356776","5":"687d83,50818e,2d849a","6":"81979d,6b9ba8,4b9eb3","7":"9bb1b7,84b5c2,67b9cd,3dbcd9","8":"b6ccd1,9cd0dd,7fd4e9,50d8f6","9":"d0e7ec,b2edfa"},"10B":{"2":"25323d,0f3449","3":"394a55,264b62","4":"53626d,42647a,2a6686","5":"6d7c86,5c7e93,48809f,2482ad","6":"87969f,7798ab,629ab9,479cc7,059ed4","7":"a1b0b8,90b2c6,7cb5d3,63b7e2,36b9f1","8":"bbcad2,a9cde1,94d0f0,74d3ff","9":"d6e5ed,bfe9ff"},"5PB":{"2":"2a313f,21314b,113158","3":"404857,374864,2a4872,15487e","4":"59606e,51617b,466189,376196,2062a3","5":"737a86,6b7a94,617ba2,547bb0,437cbd,267ccb","6":"8d949f,8594ad,7a95bc,6f95ca,6096d8,4896e8,1997f8","7":"a7aeb9,9eafc7,94afd6,87b0e5,77b1f6","8":"c1c8d3,b7c9e2,abcaf4","9":"dde4ed,d2e4ff"},"10PB":{"2":"322f3f,342c4a,352a54,37265f,3a2169,3d1b71,40137a","3":"494557,494363,4b416f,4c3d7a,4e3a85,50368f,53309a","4":"615e6e,615c7a,625a87,625892,63559e,6451a9,664eb5","5":"7a7886,7a7693,7a74a0,7a72ac,7b6fb8,7c6dc4,7c69d1","6":"93929f,9390ac,938fba,928dc6,938ad3,9388e1,9384ef","7":"adacb8,acabc6,aca9d4,aba7e3,aba4f2,aba1ff","8":"c8c7d2,c6c5e0,c5c3f1,c5c1ff","9":"e3e2ec,e1e0ff"},"5P":{"2":"372d3c,3d2945,42254c,481f56,4d175d,530965","3":"4f4355,55405f,5a3b67,603670,66307a,6c2882,711d8a","4":"665d6c,6c5976,715580,765189,7c4c92,82479b,8840a4","5":"7f7784,84738e,8a7099,906ba3,9567ac,9b62b6,a05dbf","6":"98919d,9d8ea8,a38ab3,a886bd,ae82c8,b47dd1,ba78dc","7":"b2abb7,b7a8c2,bca5cd,c2a1d8,c89ce4,ce98ef,d492fa","8":"cbc6d0,d0c3dd,d6bfe9,dcbbf6,e3b6ff","9":"e6e1eb,ebddfa"},"10P":{"2":"3b2c39,432840,492246,51194d,580d54","3":"544250,5d3d58,65375e,6d3066,75276d,7d1974,84007b","4":"6b5b68,75566f,7e5175,864b7c,8e4482,963c89,9e3190","5":"837680,8e7186,986b8d,a26594,aa5f9b,b358a2,bb4fa8","6":"9d8f99,a78ba0,b286a7,bb81ad,c57ab4,ce74bb,d86bc2","7":"b6aab2,c1a5b9,cca0c0,d79ac7,e194ce,ea8ed5,f486dc","8":"d0c5cc,dcc0d3,e8bada,f4b4e2,ffaeea","9":"ebe0e7,f9daee"},"5RP":{"2":"3f2b35,482638,501f3c,5a1441,620045","3":"57424a,643b4d,6e3450,782a54,821d57,8b035b","4":"6f5b62,7c5564,884e67,934669,9c3e6c,a7326f,b02271","5":"87757b,956f7c,a2697e,af6180,b95982,c54f85,cf4487","6":"a18f94,ae8a96,bc8397,c87d99,d3769b,e06d9d,eb639f","7":"baa9ae,c8a4af,d79eb1,e596b2,f190b4,fe87b6","8":"d2c4c8,e3bfc9,f3b8ca,ffb0cc","9":"eddfe3,ffd9e4"},"10RP":{"2":"402b31,4b2532,541d33,5e1035","3":"594145,673a44,733343,7e2742,891741","4":"715a5d,80545b,8c4d59,994458,a33b57,af2d55,b91655","5":"897577,996e74,a76871,b4606f,c0576d,cd4b6b,d7406a","6":"a28f90,b2898d,c2828a,ce7c88,db7385,e86a83,f46081","7":"bca9aa,cca3a7,dc9da4,eb96a0,f88e9e","8":"d4c4c5,e7bec1,f8b7bd","9":"efdfe0"},"N":{"2":"313131","3":"474848","4":"606060","5":"797979","6":"939393","7":"adadad","8":"c8c8c8","9":"e3e3e3"}};

const CHROMAS = [2, 4, 6, 8, 10, 12, 14];
const VALUES = [9, 8, 7, 6, 5, 4, 3, 2];
const HUES = Object.keys(CHART).filter((h) => h !== 'N');
const KEY = 'fr:colours';

// Ready-made colour schemes: a main colour (buttons, links, highlights) and three greys
// tinted to suit it (page background, lines, header bar). Each was checked for contrast:
// text on buttons and links 4.5:1 or better on light and dark screens, highlights 3:1.
// Picking a scheme clears single colours chosen from the chart; any picked after it go on top.
export const PRESETS = [
  { id: 'estuary', name: 'Estuary', primary: '#0e6a70', primaryDark: '#6fd0d6', accent: '#2a9aa1', accentDark: '#4fbcc2',
    greys: { light: '#f1f5f5', mid: '#c3cfd0', dark: '#22302f' } },
  { id: 'oxford', name: 'Oxford blue', primary: '#1d4e89', primaryDark: '#8db8f0', accent: '#4a7fc0', accentDark: '#6a9ee0',
    greys: { light: '#f2f4f7', mid: '#c5ccd5', dark: '#232c38' } },
  { id: 'moss', name: 'Moss', primary: '#2f6a39', primaryDark: '#8fd19a', accent: '#4f9a5b', accentDark: '#6dbb78',
    greys: { light: '#f2f4f0', mid: '#c7cec5', dark: '#29312a' } },
  { id: 'heather', name: 'Heather', primary: '#6a3e9e', primaryDark: '#c4a8f0', accent: '#9469c9', accentDark: '#a989dd',
    greys: { light: '#f4f2f6', mid: '#cdc7d4', dark: '#2f2a36' } },
  { id: 'terracotta', name: 'Terracotta', primary: '#9a4524', primaryDark: '#f0a586', accent: '#c86a45', accentDark: '#e08a66',
    greys: { light: '#f6f3f0', mid: '#d3cac3', dark: '#352c27' } },
  { id: 'graphite', name: 'Graphite', primary: '#3b4350', primaryDark: '#c9d2de', accent: '#7d8794', accentDark: '#8f99a6',
    greys: { light: '#f4f4f3', mid: '#c9cacc', dark: '#1f2124' } },
];
const presetOf = (choice) => PRESETS.find((x) => x.id === choice?.preset) || null;

export const ROLES = {
  head: { label: 'Header bar', hint: 'The bar across the top of every screen.' },
  brand: { label: 'Buttons and links', hint: 'Main buttons, links, numbers and selected choices.' },
  accent: { label: 'Highlights', hint: 'The line under the header and the ring round whatever you tap.' },
};

/** Screen colour of a chip, e.g. hex('5PB', 4, 10) → '#…', or null if it isn't on the chart. */
export function hex(hue, v, c) {
  if (hue === 'N') return CHART.N?.[v] ? '#' + CHART.N[v] : null;
  const row = CHART[hue]?.[v];
  if (!row) return null;
  const x = row.split(',')[CHROMAS.indexOf(c)];
  return x ? '#' + x : null;
}
const code = (hue, v, c) => (hue === 'N' ? `N ${v}/` : `${hue} ${v}/${c}`);
export function parse(text) {
  const m = String(text || '').match(/^(N|\d+[A-Z]+) (\d)\/(\d*)$/);
  return m ? { hue: m[1], v: Number(m[2]), c: m[1] === 'N' ? 0 : Number(m[3]) } : null;
}
const hexOf = (text) => { const p = parse(text); return p ? hex(p.hue, p.v, p.c) : null; };

// WCAG contrast
function lum(h) {
  const n = parseInt(h.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; })
    .reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
}
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const textOn = (bg) => (contrast('#ffffff', bg) >= contrast('#111111', bg) ? '#ffffff' : '#111111');

/** The chip nearest the chosen one (same hue page) that reads well enough on bg: lighter or darker as needed. */
export function readable(text, bg, min) {
  const p = parse(text);
  if (!p) return null;
  const darker = lum(bg) > 0.18;
  const vs = VALUES.filter((v) => (darker ? v <= p.v : v >= p.v)).sort((a, b) => (darker ? b - a : a - b));
  for (const v of vs) {
    // Same chroma if it exists at this value, else the strongest there is below it
    const c = p.hue === 'N' ? 0 : [...CHROMAS].reverse().find((x) => x <= p.c && hex(p.hue, v, x));
    const h = c !== undefined && hex(p.hue, v, c);
    if (h && contrast(h, bg) >= min) return { code: code(p.hue, v, c), hex: h, moved: v !== p.v || c !== p.c };
  }
  const last = darker ? '#111111' : '#ffffff';
  return { code: null, hex: last, moved: true };
}

// The page's own background colours (css/styles.css), light and dark
const SCREEN = { light: { bg: '#f3f3f2' }, dark: { bg: '#151618', surface: '#202226', line: '#3a3c40' } };

// The web map (webgis.html, marked data-webmap) has its own, light-only colours: the same choice maps onto them
const WEBMAP = document.documentElement.hasAttribute('data-webmap');
const WEB = { bg: '#f5f6f4' };

/** CSS for the web map: header bar, buttons and links, the line under the header, and a scheme's greys. */
export function webmapCSS(choice) {
  const pre = presetOf(choice), out = [];
  const head = hexOf(choice.head) || pre?.greys.dark;
  if (head) out.push(`--head:${head}`, `--head-ink:${textOn(head)}`);
  const brand = parse(choice.brand) ? readable(choice.brand, WEB.bg, 4.5).hex : pre?.primary;
  if (brand) out.push(`--accent:${brand}`, `--accent-ink:${textOn(brand)}`);
  const ring = parse(choice.accent) ? readable(choice.accent, WEB.bg, 3).hex : pre?.accent;
  if (ring) out.push(`--ring:${ring}`);
  if (pre) out.push(`--bg:${pre.greys.light}`, `--line:${pre.greys.mid}`);
  return out.length ? `:root{${out.join(';')}}` : '';
}

/** CSS for the chosen colours, or '' for the standard ones. */
export function themeCSS(choice) {
  const light = [], dark = [];
  // A scheme first; colours picked from the chart afterwards come later, so they win
  const pre = presetOf(choice);
  if (pre) {
    light.push(`--brand:${pre.primary}`, `--brand-text:${textOn(pre.primary)}`, `--accent:${pre.accent}`,
      `--head:${pre.greys.dark}`, `--head-text:${textOn(pre.greys.dark)}`, `--bg:${pre.greys.light}`, `--line:${pre.greys.mid}`);
    // Dark screens keep their own dark background and lines (the light greys would wash them out);
    // the header colour above applies to both
    dark.push(`--brand:${pre.primaryDark}`, `--brand-text:${textOn(pre.primaryDark)}`, `--accent:${pre.accentDark}`,
      `--bg:${SCREEN.dark.bg}`, `--line:${SCREEN.dark.line}`);
  }
  const head = hexOf(choice.head);
  if (head) light.push(`--head:${head}`, `--head-text:${textOn(head)}`);
  if (parse(choice.brand)) {
    const l = readable(choice.brand, SCREEN.light.bg, 4.5), d = readable(choice.brand, SCREEN.dark.surface, 4.5);
    light.push(`--brand:${l.hex}`, `--brand-text:${textOn(l.hex)}`);
    dark.push(`--brand:${d.hex}`, `--brand-text:${textOn(d.hex)}`);
  }
  if (parse(choice.accent)) {
    light.push(`--accent:${readable(choice.accent, SCREEN.light.bg, 3).hex}`);
    dark.push(`--accent:${readable(choice.accent, SCREEN.dark.bg, 3).hex}`);
  }
  if (!light.length) return '';
  return `:root:not([data-sun]){${light.join(';')}}`
    + (dark.length ? `@media (prefers-color-scheme: dark){:root:not([data-sun]){${dark.join(';')}}}` : '');
}

// ---- Saving and applying ----

export function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
function store(choice) {
  try { localStorage.setItem(KEY, JSON.stringify(choice)); } catch { /* private browsing: this visit only */ }
}

/** Colour for the phone's status bar: the header colour, black in sun mode. */
export function headColour() {
  if (document.documentElement.hasAttribute('data-sun')) return '#000000';
  const choice = load();
  return hexOf(choice.head) || presetOf(choice)?.greys.dark || (WEBMAP ? '#2b2a26' : '#2b2e33');
}

export function apply(choice = load()) {
  let el = document.getElementById('my-colours');
  if (!el) {
    el = document.createElement('style');
    el.id = 'my-colours';
    document.head.append(el);
  }
  el.textContent = WEBMAP ? webmapCSS(choice) : themeCSS(choice);
  window.dispatchEvent(new Event('fw:theme-applied')); // light or dark may have been chosen by hand (js/comfort.js)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', headColour());
}

/** Save a new choice here, and tell sync.js so it goes to the account too.
 *  Your saved themes are kept unless the choice brings its own list. */
export function save(choice) {
  const c = { saved: load().saved, ...choice, at: new Date().toISOString() };
  c.saved = cleanSaved(c.saved);
  if (!c.saved.length) delete c.saved;
  for (const r of Object.keys(ROLES)) if (!parse(c[r])) delete c[r];
  if (!presetOf(c)) delete c.preset;
  store(c);
  apply(c);
  window.dispatchEvent(new CustomEvent('fw:colours', { detail: c }));
  return c;
}

// ---- My themes: the current colours saved under a name ----

export const MAX_THEMES = 12;
const THEME_PARTS = ['preset', ...Object.keys(ROLES)];
/** Just the colours of a choice (no saved list, no date). */
const coloursOf = (choice) => Object.fromEntries(THEME_PARTS.filter((k) => (k === 'preset' ? presetOf(choice) : parse(choice?.[k]))).map((k) => [k, choice[k]]));
export const sameColours = (a, b) => THEME_PARTS.every((k) => (coloursOf(a)[k] || '') === (coloursOf(b)[k] || ''));
function cleanSaved(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((t) => t && typeof t.name === 'string' && t.name.trim())
    .map((t) => ({ id: String(t.id || Math.random().toString(36).slice(2, 10)), name: t.name.trim().slice(0, 40), ...coloursOf(t) }))
    .slice(0, MAX_THEMES);
}
/** The three colours a theme shows (header, buttons, highlights), using the standard ones where it has none. */
export function themeDots(t) {
  const pre = presetOf(t);
  return { head: hexOf(t.head) || pre?.greys.dark || '#2b2e33', brand: hexOf(t.brand) || pre?.primary || '#1f56c4', accent: hexOf(t.accent) || pre?.accent || '#4a90e2' };
}
/** What a theme is made of, in words: its scheme and its Munsell chips, e.g. "Moss · Buttons 5PB 4/10". */
export function themeCodes(t) {
  const parts = [presetOf(t)?.name, ...Object.entries(ROLES).filter(([r]) => parse(t[r])).map(([r, d]) => `${SHORT[r]} ${t[r]}`)].filter(Boolean);
  return parts.join(' · ') || 'Standard colours';
}
const SHORT = { head: 'Header', brand: 'Buttons', accent: 'Highlights' };
/** Save the colours now in use as a theme called name (a theme of that name is replaced). Returns the list, or an error. */
export function saveTheme(name) {
  name = String(name || '').trim().slice(0, 40);
  if (!name) return { error: 'Give the theme a name first.' };
  const choice = load();
  const list = cleanSaved(choice.saved);
  const i = list.findIndex((t) => t.name.toLowerCase() === name.toLowerCase());
  if (i < 0 && list.length >= MAX_THEMES) return { error: `You can keep up to ${MAX_THEMES} themes: delete one first.` };
  const t = { id: i >= 0 ? list[i].id : Math.random().toString(36).slice(2, 10), name, ...coloursOf(choice) };
  if (i >= 0) list[i] = t; else list.push(t);
  save({ ...choice, saved: list });
  return { theme: t, replaced: i >= 0 };
}
export function useTheme(id) {
  const choice = load();
  const t = (choice.saved || []).find((x) => x.id === id);
  if (t) save({ ...coloursOf(t), saved: choice.saved });
  return t;
}
export function renameTheme(id, name) {
  name = String(name || '').trim().slice(0, 40);
  const choice = load();
  if (!name || (choice.saved || []).some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) return false;
  save({ ...choice, saved: (choice.saved || []).map((x) => (x.id === id ? { ...x, name } : x)) });
  return true;
}
export function deleteTheme(id) {
  const choice = load();
  save({ ...choice, saved: (choice.saved || []).filter((x) => x.id !== id) });
}

// Colours saved on the account (from sync.js after sign-in): use them if newer
window.addEventListener('fw:colours-remote', (e) => {
  const remote = e.detail;
  if (!remote || typeof remote !== 'object') return;
  if (String(remote.at || '') <= String(load().at || '')) return;
  store(remote);
  apply(remote);
  window.dispatchEvent(new CustomEvent('fw:colours-changed'));
});

apply();

// ---- The chart picker ----

/** Draw the App colours picker into $el. */
export function renderColours($el) {
  const pageOf = (text) => parse(text)?.hue || '5PB';
  const st = { role: 'brand', page: pageOf(load().brand) };

  const draw = () => {
    const choice = load();
    const cur = choice[st.role];
    const p = parse(cur);
    const isN = st.page === 'N';
    const cols = isN ? [0] : CHROMAS;
    const rows = VALUES.filter((v) => cols.some((c) => hex(st.page, v, c)));
    const chip = (v, c) => {
      const h = hex(st.page, v, c), k = code(st.page, v, c);
      return h ? `<button type="button" class="mun-chip" data-k="${esc(k)}" style="--c:${h}" aria-pressed="${k === cur}" title="${esc(k)}"><span>${isN ? `${v}/` : `${v}/${c}`}</span></button>`
        : '<span class="mun-none"></span>';
    };
    const fromScheme = { head: presetOf(choice)?.greys.dark, brand: presetOf(choice)?.primary, accent: presetOf(choice)?.accent };
    const swatch = (text, role) => { const h = hexOf(text) || fromScheme[role]; return h ? `<i class="dot" style="background:${h}"></i>` : '<i class="dot std"></i>'; };
    const pageDot = (h) => {
      if (h === 'N') return hex('N', 5, 0);
      const row = CHART[h][5]?.split(',').filter(Boolean) || [];
      return '#' + row[row.length - 1];
    };
    // What the app will actually use, if it had to move the colour to keep text readable
    let note = '';
    if (p && st.role !== 'head') {
      const min = st.role === 'brand' ? 4.5 : 3;
      const l = readable(cur, SCREEN.light.bg, min), d = readable(cur, st.role === 'brand' ? SCREEN.dark.surface : SCREEN.dark.bg, min);
      const said = [l.moved && `${l.code || 'near-black'} on light screens`, d.moved && `${d.code || 'near-white'} on dark screens`].filter(Boolean);
      if (said.length) note = `<p class="muted">To keep it easy to read, the app uses ${esc(said.join(' and '))}.</p>`;
    }

    const pre = presetOf(choice);
    const mine = choice.saved || [];
    const custom = pre || Object.keys(ROLES).some((r) => parse(choice[r]));
    const themeBtn = (t) => { const d = themeDots(t); return `<div class="my-theme">
        <button type="button" class="scheme" data-theme="${esc(t.id)}" aria-pressed="${sameColours(t, choice)}">
          <span class="scheme-dots"><i class="dot big" style="background:${d.brand}"></i><i class="dot" style="background:${d.head}"></i><i class="dot" style="background:${d.accent}"></i></span>
          <span class="t-name">${esc(t.name)}</span>
          <span class="t-codes">${esc(themeCodes(t))}</span></button>
        <span class="my-theme-tools">
          <button type="button" class="btn small" data-rename="${esc(t.id)}" aria-label="Rename ${esc(t.name)}">Rename</button>
          <button type="button" class="btn small" data-del="${esc(t.id)}" aria-label="Delete ${esc(t.name)}">Delete</button>
        </span></div>`; };
    const schemeDots = (x) => `<span class="scheme-dots"><i class="dot big" style="background:${x.primary}"></i>`
      + [x.greys.light, x.greys.mid, x.greys.dark].map((g) => `<i class="dot" style="background:${g}"></i>`).join('') + '</span>';

    $el.innerHTML = `
      <p class="muted">Choose your own colours: a ready-made scheme, or single colours from a Munsell-style chart.
        They’re only yours: kept on this phone and, when you’re signed in, on your account, so they follow you to
        other phones. Sun mode uses its own colours.</p>
      <h3 class="colour-head">Colour schemes</h3>
      <p class="muted">A main colour for buttons, links and highlights, and three greys to go with it: the page
        background, lines, and the header bar. On dark screens the background stays dark.</p>
      <div class="schemes" role="group" aria-label="Colour schemes">
        ${PRESETS.map((x) => `<button type="button" class="scheme" data-preset="${esc(x.id)}" aria-pressed="${x.id === pre?.id}">${schemeDots(x)}<span>${esc(x.name)}</span></button>`).join('')}
      </div>
      <h3 class="colour-head">My themes</h3>
      ${mine.length ? `<div class="schemes my-themes" role="group" aria-label="My themes">${mine.map(themeBtn).join('')}</div>`
        : '<p class="muted">None yet. Pick a scheme and colours you like, then save them below with a name.</p>'}
      <form class="save-theme" autocomplete="off">
        <label for="theme-name">Save the colours you’re using now as a theme</label>
        <div class="row wrap">
          <input id="theme-name" maxlength="40" placeholder="e.g. Winter dig, Night shift" required>
          <button type="submit" class="btn small primary"${custom ? '' : ' disabled title="Choose some colours first"'}>Save theme</button>
        </div>
        <small class="muted">${custom ? `Up to ${MAX_THEMES} themes. Saving with a name you’ve used already replaces that theme.` : 'Choose a scheme or some colours first: the standard colours are always there.'}</small>
      </form>
      <h3 class="colour-head">Single colours</h3>
      <p class="muted">Change one colour${pre ? ` on top of the ${esc(pre.name)} scheme` : ''}, from the chart.</p>
      <div class="seg colour-roles" role="group" aria-label="Which colour">
        ${Object.entries(ROLES).map(([r, d]) => `<button type="button" data-role="${r}" aria-pressed="${r === st.role}">${swatch(choice[r], r)} ${esc(d.label)}</button>`).join('')}
      </div>
      <p class="colour-now"><strong>${esc(ROLES[st.role].label)}:</strong> ${p ? esc(cur) : pre ? `from the ${esc(pre.name)} scheme` : 'standard colour'}
        <span class="muted">· ${esc(ROLES[st.role].hint)}</span></p>
      ${note}
      <div class="pick-row"><span class="pick-label">Chart page</span><div class="picks">
        ${[...HUES, 'N'].map((h) => `<button type="button" class="pick" data-page="${esc(h)}" aria-pressed="${h === st.page}"><i class="dot" style="background:${pageDot(h)}"></i> ${h === 'N' ? 'Greys' : esc(h)}</button>`).join('')}
      </div></div>
      <div class="mun-grid" style="--cols:${cols.length}"><span></span>${cols.map((c) => `<b>${isN ? 'N' : '/' + c}</b>`).join('')}
        ${rows.map((v) => `<b>${v}/</b>${cols.map((c) => chip(v, c)).join('')}`).join('')}
      </div>
      <div class="colour-preview" aria-hidden="true">
        <div class="cp-bar">OpenTrowel</div>
        <div class="cp-body"><span class="btn primary small">Save</span> <a>A link</a> <span class="pick on">Chosen</span> <span class="cp-ring">Tapped</span></div>
      </div>
      <div class="row wrap">
        <button type="button" class="btn small" data-reset="one"${p ? '' : ' disabled'}>Standard ${esc(ROLES[st.role].label.toLowerCase())}</button>
        <button type="button" class="btn small" data-reset="all"${pre || Object.keys(ROLES).some((r) => parse(choice[r])) ? '' : ' disabled'}>Standard colours for everything</button>
      </div>`;
  };

  $el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled || b.type === 'submit') return;   // Save theme: the form's submit handles it
    const choice = load();
    if (b.dataset.role) { st.role = b.dataset.role; if (parse(choice[st.role])) st.page = pageOf(choice[st.role]); }
    if (b.dataset.page) st.page = b.dataset.page;
    if (b.dataset.preset) save({ preset: b.dataset.preset });   // a fresh start: drops single colours picked before
    if (b.dataset.k) save({ ...choice, [st.role]: b.dataset.k });
    if (b.dataset.reset === 'one') save({ ...choice, [st.role]: null });
    if (b.dataset.reset === 'all' && confirm('Go back to the standard colours? Your saved themes stay.')) save({});
    if (b.dataset.theme) useTheme(b.dataset.theme);
    if (b.dataset.rename) {
      const t = (choice.saved || []).find((x) => x.id === b.dataset.rename);
      const name = t && prompt('New name for this theme', t.name);
      if (name != null && name.trim() && name.trim() !== t.name && !renameTheme(t.id, name)) alert('You already have a theme with that name.');
    }
    if (b.dataset.del) {
      const t = (choice.saved || []).find((x) => x.id === b.dataset.del);
      if (t && confirm(`Delete the theme “${t.name}”? The colours you’re using now stay as they are.`)) deleteTheme(t.id);
    }
    draw();
  });
  $el.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $el.querySelector('#theme-name');
    const name = input.value.trim();
    const existing = (load().saved || []).find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (existing && !confirm(`Replace your theme “${existing.name}” with the colours you’re using now?`)) return;
    const r = saveTheme(name);
    if (r.error) { alert(r.error); return; }
    draw();
    $el.querySelector(`[data-theme="${CSS.escape(r.theme.id)}"]`)?.focus();
  });
  window.addEventListener('fw:colours-changed', () => { if ($el.isConnected) draw(); });
  draw();
}
