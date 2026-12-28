// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Recording helpers for site staff: tap-to-build descriptions (colour, inclusions,
// cut profile pictures) and the photo board (what to write on the whiteboard).
// Each picker fills the normal text box, so the recorder can always type over it.
import { INCL_FREQ, INCL_SIZE, INCL_SHAPE, INCL_STUFF } from './research.js';
import { IVN_FROM, contextIvn, contextRefs } from './shape-fields.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Pictures the app can keep ----------
// Photos only. SVG "pictures" are left out: they are documents that can carry code. The photo store
// keeps the same list (supabase/security-dec26.sql, part 8), so change both together: a type the app
// takes but the store refuses would never upload.
const PICTURE_TYPES = new Set([
  'jpeg', 'jpg', 'pjpeg', 'png', 'webp', 'gif', 'bmp', 'x-ms-bmp', 'tiff', 'avif', 'jxl', 'heic',
  'heif', 'heic-sequence', 'heif-sequence', 'dng', 'x-dng', 'x-adobe-dng', 'x-canon-cr2',
  'x-canon-cr3', 'x-nikon-nef', 'x-sony-arw', 'x-fuji-raf', 'x-panasonic-rw2', 'x-olympus-orf',
  'x-samsung-srw',
].map((t) => `image/${t}`));

/** Is this file (or saved { mime, name }) a photo the app can keep? One with no type at all goes by its name. */
export const isPicture = ({ type, mime, name }) => {
  const t = String(type || mime || '').toLowerCase();
  return t ? PICTURE_TYPES.has(t) : !/\.(svgz?|x?html?|xml)$/i.test(name || '');
};

// ---------- Colour ----------
const SHADES = ['light', 'mid', 'dark'];
const TONES = ['greyish', 'brownish', 'reddish', 'yellowish', 'orangey', 'greenish', 'bluish', 'blackish'];
const BASES = ['brown', 'grey', 'red', 'orange', 'yellow', 'black', 'white', 'green', 'blue'];
// Rough screen colours, only for the preview swatch
const RGB = { brown: [120, 84, 52], grey: [128, 126, 120], red: [150, 62, 45], orange: [196, 120, 50], yellow: [205, 175, 90],
  black: [38, 36, 34], white: [232, 228, 218], green: [96, 112, 76], blue: [92, 108, 128] };
const TONE_OF = { greyish: 'grey', brownish: 'brown', reddish: 'red', yellowish: 'yellow', orangey: 'orange', greenish: 'green', bluish: 'blue', blackish: 'black' };

function swatch(shade, tone, base) {
  if (!base) return null;
  let c = RGB[base];
  if (tone && TONE_OF[tone] !== base) c = c.map((v, i) => v * 0.7 + RGB[TONE_OF[tone]][i] * 0.3);
  if (shade === 'light') c = c.map((v) => v + (255 - v) * 0.4);
  if (shade === 'dark') c = c.map((v) => v * 0.6);
  return `rgb(${c.map((v) => Math.round(v)).join(',')})`;
}

// ---------- Inclusions ----------
// Shared with js/research.js, which reads the sentences back into their parts
const FREQ = INCL_FREQ, SIZE = INCL_SIZE, ANG = INCL_SHAPE, STUFF = INCL_STUFF;

// ---------- Cut profile pictures (48 × 32, drawn in the current text colour) ----------
const GROUND = 'M1 5H47'; // ground surface in section icons
const ICONS = {
  shapePlan: {
    circular: '<circle cx="24" cy="16" r="11"/>',
    'sub-circular': '<path d="M13 17c0-8 5-12 12-12s11 4 11 11-5 11-12 11-11-3-11-10z"/>',
    oval: '<ellipse cx="24" cy="16" rx="18" ry="10"/>',
    'sub-rectangular': '<rect x="6" y="7" width="36" height="18" rx="6"/>',
    rectangular: '<rect x="6" y="7" width="36" height="18"/>',
    square: '<rect x="13" y="5" width="22" height="22"/>',
    linear: '<path d="M2 11H46M2 21H46"/>',
    curvilinear: '<path d="M2 18Q24-2 46 18M2 28Q24 8 46 28"/>',
    irregular: '<path d="M8 14L15 6 26 9 34 5 42 13 38 21 41 27 28 26 19 28 10 24Z"/>',
  },
  sidesAngle: {
    vertical: '<path d="M2 6H18V29"/>',
    steep: '<path d="M2 6H14L21 29"/>',
    moderate: '<path d="M2 6H10L27 29"/>',
    gentle: '<path d="M2 6H6L44 29"/>',
  },
  sidesForm: {
    straight: '<path d="M2 6H10L24 29"/>',
    concave: '<path d="M2 6H10Q12 27 26 29"/>',
    convex: '<path d="M2 6H10Q24 8 24 29"/>',
    stepped: '<path d="M2 6H10V14H17V21H24V29"/>',
    irregular: '<path d="M2 6H10L14 12 11 18 19 22 22 29"/>',
    undercut: '<path d="M2 6H16L9 20Q12 29 26 29"/>',
  },
  base: {
    flat: `<path d="${GROUND}" class="g"/><path d="M5 5L13 27H35L43 5"/>`,
    concave: `<path d="${GROUND}" class="g"/><path d="M5 5C9 36 39 36 43 5"/>`,
    pointed: `<path d="${GROUND}" class="g"/><path d="M5 5L24 29 43 5"/>`,
    sloping: `<path d="${GROUND}" class="g"/><path d="M5 5L10 19 38 29 43 5"/>`,
    uneven: `<path d="${GROUND}" class="g"/><path d="M5 5L10 25 17 27 22 23 30 28 37 25 43 5"/>`,
    irregular: `<path d="${GROUND}" class="g"/><path d="M5 5L10 14 7 22 16 28 26 24 34 29 40 18 43 5"/>`,
  },
  breakTop: {
    sharp: '<path d="M2 8H22L26 30"/>',
    gradual: '<path d="M2 8H14Q24 8 26 30"/>',
    imperceptible: '<path d="M2 8C18 8 26 14 30 30"/>',
  },
  breakBase: {
    sharp: '<path d="M12 2L17 26H46"/>',
    gradual: '<path d="M12 2L15 16Q18 26 28 26H46"/>',
    imperceptible: '<path d="M12 2C14 20 22 26 46 26"/>',
  },
};

// ---------- Masonry: bonds and coursing in elevation, joints in section ----------
// Courses of bricks drawn as outlines, clipped to the 48 × 32 icon. Each course is
// [offset, widths…] repeated across; S = stretcher (12), H = header (6).
const S = 12, H = 6;
function wall(courses, h = 6) {
  let out = '';
  courses.forEach(([off, ...ws], ci) => {
    const y = 1 + ci * h;
    let x = off, i = 0;
    while (x < 48) {
      const w = ws[i++ % ws.length], x0 = Math.max(x, 0), x1 = Math.min(x + w, 48);
      if (x1 > x0) out += `<rect x="${x0}" y="${y}" width="${x1 - x0}" height="${h}"/>`;
      x += w;
    }
  });
  return out;
}
// Herringbone: columns of bricks laid at 45°, alternating direction
function herring() {
  let d = '';
  for (let c = 0; c < 3; c++) {
    const x0 = c * 16, dir = c % 2 ? -1 : 1;
    d += `M${x0} 0V32`;
    for (let y = -16; y < 48; y += 6) d += `M${x0} ${y}L${x0 + 16} ${y - dir * 16}`;
  }
  return `<path d="${d}M48 0V32"/>`;
}
const BOND = {
  'stretcher bond': wall([[0, S], [-H, S], [0, S], [-H, S], [0, S]]),
  'English bond': wall([[0, S], [-3, H], [0, S], [-3, H], [0, S]]),
  'Flemish bond': wall([[0, S, H], [-9, S, H], [0, S, H], [-9, S, H], [0, S, H]]),
  'header bond': wall([[0, H], [-3, H], [0, H], [-3, H], [0, H]]),
  'English garden wall bond': wall([[0, S], [-H, S], [0, S], [-3, H], [0, S]]),
  herringbone: herring(),
};
const COURSING = {
  ashlar: wall([[0, 16], [-8, 16], [0, 16]], 10),
  'squared rubble': '<path d="M1 1H47V31H1Z M1 9H14V1 M14 9H30V1 M30 9H47 M1 17H9V9 M9 17H26V9 M26 17H38V9 M38 17H47 M1 24H18V17 M18 24H31V17 M31 24H47 M12 31V24 M25 31V24 M38 31V24"/>',
  'coursed rubble': '<path d="M2 2Q8 0 13 2T23 2Q29 0 35 2T46 2 M2 11Q7 9 12 11T21 10Q28 12 34 10T46 11 M2 21Q9 19 15 21T27 20Q34 22 40 20T46 21 M2 30Q8 28 14 30T25 30Q31 28 37 30T46 30 M12 2Q14 6 12 11 M24 2Q22 6 23 10 M35 2Q37 7 34 10 M7 11Q9 16 8 21 M19 10Q17 15 20 20 M31 11Q33 16 30 20 M41 11Q39 16 42 21 M13 21Q11 25 14 30 M26 20Q28 25 25 30 M37 21Q35 25 38 30"/>',
  'random rubble': '<path d="M2 3L12 2 14 10 6 14 2 11Z M15 2L26 4 24 12 15 11Z M27 3L38 2 40 9 30 13 25 12Z M39 2L46 3 46 14 41 11Z M2 15L7 15 11 22 4 26 2 24Z M12 13L23 14 21 22 12 22Z M24 14L32 14 34 21 26 24 22 23Z M35 12L46 16 44 24 36 22Z M3 28L10 24 17 25 16 30 4 30Z M19 24L28 26 26 30 18 30Z M30 25L39 24 46 26 46 30 31 30Z"/>',
};
// Joints in section: two bricks with the wall face on the left, mortar shaded
const BRICKS = '<path d="M12 2H46V13H12Z M12 19H46V30H12Z"/>';
const mortar = (d) => BRICKS + `<path class="m" d="${d}"/>`;
const JOINT = {
  flush: mortar('M12 13H46V19H12Z'),
  recessed: mortar('M20 13H46V19H20Z'),
  'weather struck': mortar('M17 13H46V19H12Z'),
  'bucket handle': mortar('M12 13Q19 16 12 19H46V13Z'),
  'raked / unpointed': mortar('M32 13H46V19H32Z'),
};
const BINDER = { 'lime mortar': [228, 222, 204], 'cement mortar': [150, 150, 146], 'clay / earth': [140, 100, 64], 'gypsum mortar': [245, 244, 238] };
const MORTAR_FEEL = ['soft', 'friable', 'firm', 'hard'];
const MORTAR_AGG = ['fine sand', 'coarse sand', 'gravel', 'chalk', 'charcoal', 'shell', 'lime lumps', 'brick dust'];

// ---------- Skeleton: tap the bones present (front view, lying face up) ----------
// Each bone is drawn once for the right side; the left is the mirror image.
// The skeleton's right is on the viewer's left, as it lies in the grave.
const cap = (x1, y1, x2, y2, w) => {
  const len = Math.hypot(x2 - x1, y2 - y1), a = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
  return `<rect x="${x1}" y="${y1 - w / 2}" width="${len.toFixed(1)}" height="${w}" rx="${w / 2}" transform="rotate(${a.toFixed(1)} ${x1} ${y1})"/>`;
};
const MID = [
  ['skull', '<ellipse cx="100" cy="34" rx="21" ry="25"/>'],
  ['mandible', '<path d="M84 54Q86 72 100 72Q114 72 116 54Q108 62 100 62Q92 62 84 54Z"/>'],
  ['cervical vertebrae', '<rect x="95.5" y="75" width="9" height="17" rx="3"/>'],
  ['thoracic vertebrae', '<rect x="94" y="94" width="12" height="84" rx="3"/>'],
  ['sternum', cap(100, 104, 100, 136, 9)],
  ['lumbar vertebrae', '<rect x="94.5" y="180" width="11" height="36" rx="3"/>'],
  ['sacrum', '<path d="M91 219H109L100 248Z"/>'],
];
const SIDE = [
  ['clavicle', cap(96, 97, 66, 92, 6)],
  ['scapula', '<path d="M58 98L74 100 71 138Z"/>'],
  ['ribs', '<path d="M93 100C70 100 64 142 72 180L82 176C76 144 80 112 93 110Z"/>'],
  ['humerus', cap(62, 104, 52, 190, 9)],
  ['radius', cap(50, 197, 43, 276, 5)],
  ['ulna', cap(57, 197, 52, 278, 5)],
  ['hand', '<ellipse cx="47" cy="298" rx="9" ry="16"/>'],
  ['os coxa', '<path d="M92 218C72 204 60 230 70 250 76 260 90 258 93 246Z"/>'],
  ['femur', cap(80, 258, 77, 350, 11)],
  ['patella', '<circle cx="77" cy="360" r="6"/>'],
  ['tibia', cap(81, 372, 81, 450, 8)],
  ['fibula', cap(71, 374, 71, 448, 5)],
  ['foot', '<ellipse cx="76" cy="466" rx="12" ry="10"/>'],
];
export const BONES = [...MID.map(([n]) => n), ...SIDE.flatMap(([n]) => [`R ${n}`, `L ${n}`])];
const bone = (name, shape, on, tag = 'g') => `<${tag} class="bn${on ? ' on' : ''}" data-g="bone" data-v="${name}" role="button" tabindex="0" aria-pressed="${on}" aria-label="${name}"><title>${name}</title>${shape}</${tag}>`;
/** The skeleton picture; `has(name)` says which bones to show as present. */
export function skeletonSVG(has) {
  return `<svg class="skel" viewBox="0 0 200 484" role="group" aria-label="Skeleton: tap the bones present">
    <text x="4" y="14" class="skel-t">its R</text><text x="196" y="14" class="skel-t" text-anchor="end">its L</text>
    ${MID.map(([n, d]) => bone(n, d, has(n))).join('')}
    ${SIDE.map(([n, d]) => bone(`R ${n}`, d, has(`R ${n}`))).join('')}
    <g transform="translate(200 0) scale(-1 1)">${SIDE.map(([n, d]) => bone(`L ${n}`, d, has(`L ${n}`))).join('')}</g></svg>`;
}

const chip = (group, v, on, inner = '', title = '') =>
  `<button type="button" class="pick${inner ? ' pic' : ''}" data-g="${group}" data-v="${esc(v)}" aria-pressed="${on}"${title ? ` title="${esc(title)}"` : ''}>${inner}<span>${esc(v)}</span></button>`;
const icon = (d, cls = '') => `<svg viewBox="0 0 48 32"${cls ? ` class="${cls}"` : ''} aria-hidden="true">${d}</svg>`;
const row = (label, html) => `<div class="pick-row"><span class="pick-label">${esc(label)}</span><div class="picks">${html}</div></div>`;

/** Set a form field and tell the form (show/hide rules, bag labels…) it changed. */
function setValue(el, v) {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

// The picker panels, keyed by field
const BUILDERS = {
  colour(el) {
    const words = () => el.value.toLowerCase().split(/[\s,-]+/);
    const pick = (list) => { const w = words(); return list.find((x) => w.includes(x)) || ''; };
    const draw = () => {
      const s = pick(SHADES), t = pick(TONES), b = [...words()].reverse().find((x) => BASES.includes(x)) || '';
      const sw = swatch(s, t, b);
      return row('Shade', SHADES.map((v) => chip('shade', v, v === s)).join(''))
        + row('Tone', TONES.map((v) => chip('tone', v, v === t)).join(''))
        + row('Colour', BASES.map((v) => chip('base', v, v === b, `<i class="dot" style="background:rgb(${RGB[v].join(',')})"></i>`)).join(''))
        + (sw ? `<p class="pick-preview"><i class="dot big" style="background:${sw}"></i> Roughly this. Judge it on moist soil in daylight, not in shade.</p>` : '');
    };
    const tap = (g, v) => {
      const w = words();
      let s = SHADES.find((x) => w.includes(x)) || '', t = TONES.find((x) => w.includes(x)) || '', b = [...w].reverse().find((x) => BASES.includes(x)) || '';
      if (g === 'shade') s = s === v ? '' : v;
      if (g === 'tone') t = t === v ? '' : v;
      if (g === 'base') b = b === v ? '' : v;
      setValue(el, [s, t, b].filter(Boolean).join(' '));
    };
    return { draw, tap, summary: 'Pick the colour' };
  },

  inclusions(el) {
    const sel = { freq: '', size: '', ang: '', stuff: '' };
    const phrase = () => sel.stuff && `${sel.freq ? sel.freq + ' ' : ''}${sel.ang && sel.size !== 'flecks' ? sel.ang + ' ' : ''}${sel.stuff}${sel.size === 'flecks' ? ' flecks' : sel.size ? ' ' + sel.size : ''}`;
    const draw = () => row('How many', FREQ.map((v) => chip('freq', v, v === sel.freq)).join(''))
      + row('Size', SIZE.map((v) => chip('size', v, v === sel.size)).join(''))
      + (sel.size === 'flecks' ? '' : row('Shape', ANG.map((v) => chip('ang', v, v === sel.ang)).join('')))
      + row('What', STUFF.map((v) => chip('stuff', v, v === sel.stuff)).join(''))
      + `<div class="row wrap pick-add"><button type="button" class="btn small primary" data-act="add"${phrase() ? '' : ' disabled'}>＋ Add${phrase() ? ` “${esc(phrase())}”` : ''}</button>
         <button type="button" class="btn small" data-act="none">None</button>
         <button type="button" class="btn small" data-act="clear">Clear box</button></div>
         <p class="pick-preview muted">Add one line per kind of inclusion, commonest first.</p>`;
    const tap = (g, v) => {
      if (g === 'act') {
        if (v === 'add' && phrase()) {
          const cur = el.value.trim();
          setValue(el, !cur || /^none\.?$/i.test(cur) ? phrase() : `${cur.replace(/[,;.\s]+$/, '')}, ${phrase()}`);
          Object.keys(sel).forEach((k) => { sel[k] = ''; });
        }
        if (v === 'none') setValue(el, 'none');
        if (v === 'clear') setValue(el, '');
        return;
      }
      sel[g] = sel[g] === v ? '' : v;
    };
    return { draw, tap, summary: 'Build it from the list' };
  },

  // One picture per option; a tap sets the field (tap again to clear)
  ...Object.fromEntries(['shapePlan', 'base', 'breakTop', 'breakBase'].map((key) => [key, (el) => {
    const draw = () => {
      const cur = el.value.trim().toLowerCase();
      return `<div class="picks">${Object.entries(ICONS[key]).map(([v, d]) => chip('one', v, v === cur, icon(d))).join('')}</div>`;
    };
    const tap = (g, v) => setValue(el, el.value.trim().toLowerCase() === v ? '' : v);
    return { draw, tap, summary: 'Pick from pictures' };
  }])),

  sides(el) {
    const parts = () => el.value.toLowerCase().split(/[\s,]+/);
    const draw = () => {
      const p = parts();
      return row('Angle', Object.entries(ICONS.sidesAngle).map(([v, d]) => chip('angle', v, p.includes(v), icon(d))).join(''))
        + row('Form', Object.entries(ICONS.sidesForm).map(([v, d]) => chip('form', v, p.includes(v), icon(d))).join(''));
    };
    const tap = (g, v) => {
      const p = parts();
      let a = Object.keys(ICONS.sidesAngle).find((x) => p.includes(x)) || '', f = Object.keys(ICONS.sidesForm).find((x) => p.includes(x)) || '';
      if (g === 'angle') a = a === v ? '' : v;
      if (g === 'form') f = f === v ? '' : v;
      setValue(el, [a, f].filter(Boolean).join(', '));
    };
    return { draw, tap, summary: 'Pick from pictures' };
  },

  // Masonry: one brick bond and/or one stone coursing, e.g. "Flemish bond, coursed rubble"
  bond(el) {
    const parts = () => el.value.split(',').map((x) => x.trim().toLowerCase());
    const has = (v) => parts().includes(v.toLowerCase());
    const draw = () => row('Brick bond', Object.entries(BOND).map(([v, d]) => chip('brick', v, has(v), icon(d, 'fine'))).join(''))
      + row('Stone', Object.entries(COURSING).map(([v, d]) => chip('stone', v, has(v), icon(d, 'fine'))).join(''))
      + '<p class="pick-preview muted">Drawn as the wall face. Pick one of each if the wall mixes brick and stone.</p>';
    const tap = (g, v) => {
      const list = g === 'brick' ? BOND : COURSING, other = g === 'brick' ? COURSING : BOND;
      const p = parts();
      const cur = Object.keys(list).find((x) => p.includes(x.toLowerCase())) || '';
      const keep = Object.keys(other).find((x) => p.includes(x.toLowerCase())) || '';
      const mine = cur === v ? '' : v;
      setValue(el, (g === 'brick' ? [mine, keep] : [keep, mine]).filter(Boolean).join(', '));
    };
    return { draw, tap, summary: 'Pick from pictures' };
  },

  // Bonding material: what it is, how hard, what's in it and how the joints are finished,
  // e.g. "lime mortar, friable, coarse sand, recessed joints"
  bonding(el) {
    const GROUPS = { binder: Object.keys(BINDER).concat('dry-laid (none)'), feel: MORTAR_FEEL, agg: MORTAR_AGG, joint: Object.keys(JOINT) };
    const parts = () => el.value.split(',').map((x) => x.trim().toLowerCase().replace(/ joints$/, ''));
    const pick = (g) => GROUPS[g].find((x) => parts().includes(x)) || '';
    const draw = () => row('Binder', GROUPS.binder.map((v) => chip('binder', v, v === pick('binder'),
        BINDER[v] ? `<i class="dot" style="background:rgb(${BINDER[v].join(',')})"></i>` : '<i class="dot" style="background:none;border-style:dashed"></i>')).join(''))
      + (pick('binder').startsWith('dry') ? '' : row('Feel', MORTAR_FEEL.map((v) => chip('feel', v, v === pick('feel'))).join(''))
        + row('Mixed with', MORTAR_AGG.map((v) => chip('agg', v, v === pick('agg'))).join('')))
      + row('Joints', Object.entries(JOINT).map(([v, d]) => chip('joint', v, v === pick('joint'), icon(d, 'fine'))).join(''))
      + '<p class="pick-preview muted">Joints are drawn in section: wall face on the left. Scratch the mortar with a trowel to judge its feel.</p>';
    const tap = (g, v) => {
      const sel = Object.fromEntries(Object.keys(GROUPS).map((k) => [k, pick(k)]));
      sel[g] = sel[g] === v ? '' : v;
      if (sel.binder.startsWith('dry')) { sel.feel = ''; sel.agg = ''; }
      setValue(el, [sel.binder, sel.feel, sel.agg, sel.joint && `${sel.joint} joints`].filter(Boolean).join(', '));
    };
    return { draw, tap, summary: 'Pick from the list' };
  },

  // Skeleton: tap bones on the picture; the box keeps the list in head-to-toe order
  bonesPresent(el) {
    const parts = () => el.value.split(/[,;]\s*/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    const has = (n) => parts().includes(n.toLowerCase());
    const draw = () => {
      const n = BONES.filter(has).length;
      return `<div class="skel-wrap">${skeletonSVG(has)}<div class="skel-side">
          <p class="pick-preview"><strong>${n} of ${BONES.length}</strong> parts marked present${n ? ` (about ${Math.round(n / BONES.length * 100)}%)` : ''}. A rough guide for completeness.</p>
          <div class="picks"><button type="button" class="btn small" data-act="all">All present</button><button type="button" class="btn small" data-act="clear">Clear</button></div>
          <p class="pick-preview muted">Drawn as it lies face up: its right is on your left. Tap a bone again to unmark it. Hands, feet, ribs and spine count as one part each.</p></div></div>`;
    };
    const tap = (g, v) => {
      if (g === 'act') return setValue(el, v === 'all' ? BONES.join(', ') : '');
      const on = new Set(BONES.filter(has));
      if (on.has(v)) on.delete(v); else on.add(v);
      const extra = parts().filter((x) => !BONES.some((b) => b.toLowerCase() === x));
      setValue(el, [...BONES.filter((b) => on.has(b)), ...extra].join(', '));
    };
    return { draw, tap, summary: 'Tap the bones on the skeleton' };
  },
};

/** Add the pickers under the fields this form has (closed until tapped open). */
export function attachBuilders(form) {
  for (const [key, make] of Object.entries(BUILDERS)) {
    const el = form.querySelector(`[name="${key}"]`);
    const wrap = el?.closest('.field');
    if (!wrap) continue;
    const b = make(el);
    const det = document.createElement('details');
    det.className = 'builder';
    det.innerHTML = `<summary>${esc(b.summary)}</summary><div class="builder-body"></div>`;
    wrap.append(det);
    const body = det.querySelector('.builder-body');
    const draw = () => { body.innerHTML = b.draw(); };
    det.addEventListener('toggle', () => { if (det.open) draw(); });
    el.addEventListener('input', () => { if (det.open) draw(); });
    const hit = (btn) => {
      if (btn.dataset.act) b.tap('act', btn.dataset.act);
      else b.tap(btn.dataset.g, btn.dataset.v);
      draw();
      // Keep keyboard focus on the same control after redrawing
      const again = [...body.querySelectorAll('[data-v],[data-act]')].find((x) => x.dataset.v === btn.dataset.v && x.dataset.act === btn.dataset.act);
      if (again && document.activeElement === document.body) again.focus();
    };
    body.addEventListener('click', (e) => {
      const btn = e.target.closest('button, [role="button"][data-v]');
      if (btn) hit(btn);
    });
    body.addEventListener('keydown', (e) => {
      const btn = e.target.closest('[role="button"][data-v]');
      if (btn && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); hit(btn); }
    });
  }
}

/** A context number as it's written: [cut] or (everything else). */
export const ctxLabel = (n, c) => (c?.contextType === 'Cut' ? `[${n}]` : `(${n})`);

/**
 * Pick several contexts from the register for a "Contexts shown" box (photos,
 * drawings). The box keeps the plain list ("1003, 1004"); the picker shows them
 * in [cut] / (fill) brackets. Typing in the box still works.
 * opts: the same picker for another register (the drawings on a sheet): what (its plural), label(number,
 * record), small(record): the words under a number, find(record): the text the filter looks in.
 */
export function contextPicker(form, contexts, key = 'contexts', opts = {}) {
  const { what = 'contexts', register = 'context', filter = 'Filter: number, type or interpretation', label = ctxLabel,
    small = (c) => c.interpretation, title = (c) => [c.contextType, c.interpretation].filter(Boolean).join(' — '),
    find = (c) => `${c.number} ${c.contextType || ''} ${c.interpretation || ''}` } = opts;
  const el = form.querySelector(`[name="${key}"]`);
  const wrap = el?.closest('.field');
  if (!wrap) return;
  const bare = (v) => String(v ?? '').trim().replace(/^[[(]\s*|\s*[\])]$/g, '').replace(/^[A-Za-z]+\s*/, '').toLowerCase();
  const byNo = new Map(contexts.map((c) => [bare(c.number), c]));
  const list = () => el.value.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  const sortNo = (a, b) => (parseFloat(a) - parseFloat(b)) || String(a).localeCompare(String(b));
  const box = document.createElement('div');
  box.className = 'ctx-pick';
  box.innerHTML = `<div class="ctx-chosen" aria-live="polite"></div>
    <details class="builder"><summary>Pick from the ${register} register</summary><div class="builder-body">
      <input type="search" class="ctx-filter" placeholder="${esc(filter)}" aria-label="Filter ${what}">
      <div class="picks ctx-all"></div></div></details>`;
  wrap.append(box);
  const $chosen = box.querySelector('.ctx-chosen'), $all = box.querySelector('.ctx-all'), $f = box.querySelector('.ctx-filter');
  const all = [...contexts].sort((a, b) => sortNo(a.number, b.number));
  const draw = () => {
    const sel = list();
    const on = new Set(sel.map(bare));
    $chosen.innerHTML = sel.length
      ? sel.map((n) => `<button type="button" class="pick on" data-x="${esc(n)}" aria-label="Remove ${esc(n)}">${esc(label(n, byNo.get(bare(n))))} <b aria-hidden="true">×</b></button>`).join('')
      : '<span class="muted">No ' + what + ' chosen yet</span>';
    const q = $f.value.trim().toLowerCase();
    const shown = all.filter((c) => !q || find(c).toLowerCase().includes(q));
    $all.innerHTML = shown.length ? shown.map((c) => `<button type="button" class="pick" data-n="${esc(c.number)}" aria-pressed="${on.has(bare(c.number))}"
        title="${esc(title(c))}">${esc(label(c.number, c))}${small(c) ? `<small>${esc(String(small(c)).slice(0, 24))}</small>` : ''}</button>`).join('')
      : `<span class="muted">${all.length ? 'No match' : `No ${what} recorded yet: type the numbers in the box`}</span>`;
  };
  const set = (arr) => { setValue(el, [...new Set(arr)].sort(sortNo).join(', ')); };
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.x !== undefined) set(list().filter((n) => n !== b.dataset.x));
    else if (b.dataset.n !== undefined) {
      const cur = list(), has = cur.some((n) => bare(n) === bare(b.dataset.n));
      set(has ? cur.filter((n) => bare(n) !== bare(b.dataset.n)) : [...cur, b.dataset.n]);
    }
    draw();
  });
  $f.addEventListener('input', draw);
  el.addEventListener('input', draw);
  box.querySelector('details').open = !list().length; // open on a new entry
  draw();
}

/**
 * Bulk finds, drawings and photogrammetry models: the intervention is the context's, so it shows as a
 * line of text, not a box. The box is only there while no context is listed (e.g. a drawing of a whole
 * slot). The box still holds the value, so saving and drafts work as they do for any other field.
 */
export function followContexts(form, type, contexts) {
  const key = IVN_FROM[type];
  const $ctx = key && form.querySelector(`[name="${key}"]`), $int = form.querySelector('[name="intervention"]');
  if (!$ctx || !$int) return;
  const box = $int.closest('.field'), line = document.createElement('p');
  line.className = 'ivn-line';
  line.setAttribute('aria-live', 'polite');
  box.append(line);
  const refsOf = (v) => contextRefs({ [key]: v });
  const start = { refs: refsOf($ctx.value), ivn: $int.value.trim() };
  let typed = null; // put in the box by hand, while no context was listed
  const draw = (first) => {
    const got = contextIvn(type, { [key]: $ctx.value, intervention: '' }, contexts);
    // The contexts don't say: one typed by hand stays; one that came with other contexts doesn't
    const kept = start.refs.length && start.refs.join() === got.refs.join() ? start.ivn : typed ?? (start.refs.length ? '' : start.ivn);
    const v = got.state === 'one' ? got.value : got.state === 'many' ? '' : kept;
    if ($int.value !== v) { if (first) $int.value = v; else setValue($int, v); }
    box.classList.toggle('from-ctx', got.state !== 'typed');
    const many = got.refs.length > 1, which = `context${many ? 's' : ''} ${got.refs.join(', ')}`;
    const why = got.state === 'one' ? 'from the context'
      : got.state === 'many' ? `more than one (${got.ivns.join(', ')}), so none is stored`
      : got.state === 'unknown' ? `${which} ${many ? 'aren’t' : 'isn’t'} recorded yet` : `${which} ${many ? 'have' : 'has'} none: add it on the context sheet`;
    line.innerHTML = got.state === 'typed' ? '' : `${v ? `<strong>${esc(v)}</strong> ` : ''}<span class="muted">${esc(v || got.state === 'many' ? why : `None yet. ${why.charAt(0).toUpperCase()}${why.slice(1)}`)}</span>`;
  };
  $int.addEventListener('change', () => { if (!box.classList.contains('from-ctx') && !refsOf($ctx.value).length) typed = $int.value.trim(); });
  $ctx.addEventListener('change', () => draw(false));
  draw(true);
}

/**
 * The photo whiteboard as it should be written: site, trench/area, contexts in
 * [cut] / (deposit) brackets and date. Missing values show in red.
 */
export function photoBoardHTML({ siteCode, where, contexts, date, scales }) {
  const miss = (what) => `<span class="missing">${esc(what)}?</span>`;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date.split('-').reverse().join('/') : date;
  const line = (label, v, what) => `<div class="wb-line"><span class="wb-k">${label}</span><span class="wb-v">${v ? esc(v) : miss(what)}</span></div>`;
  return `<div class="whiteboard" role="img" aria-label="Photo board">
      ${line('Site', [siteCode, where].filter(Boolean).join('  '), 'site code')}
      ${line('Context', contexts, 'contexts shown')}
      ${line('Date', day, 'date')}
    </div>
    <ul class="wb-check">
      <li><strong>Two shots: the 1st with the board, the 2nd the same view without it.</strong> Save &amp; new keeps this entry’s details for the next one.</li>
      <li><strong>North arrow out, pointing north</strong></li>
      <li>Scale${scales ? `: <strong>${esc(scales)}</strong>` : ''}: upright against a section, flat in a plan shot</li>
      <li>Board readable but not covering the feature; no tools, feet or shadows in shot</li>
      <li>Check the JPEG number on the camera matches this entry</li>
    </ul>`;
}
