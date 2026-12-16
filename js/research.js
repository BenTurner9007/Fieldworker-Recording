// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Machine-readable versions of what the forms record as words: inclusions split into their
// parts, Munsell codes split into hue / value / chroma, periods as date ranges. Used when a
// record is saved (so the database and QGIS have them) and in the exports.

// The inclusion picker's words (js/helpers.js builds sentences from these)
export const INCL_FREQ = ['rare', 'occasional', 'moderate', 'frequent', 'abundant'];
export const INCL_SIZE = ['flecks', '<20 mm', '20–60 mm', '>60 mm'];
export const INCL_SHAPE = ['rounded', 'sub-rounded', 'sub-angular', 'angular'];
export const INCL_STUFF = ['charcoal', 'flint', 'chalk', 'gravel', 'pebbles', 'stone', 'sandstone', 'limestone', 'ironstone',
  'burnt clay', 'burnt stone', 'CBM', 'pottery', 'animal bone', 'shell', 'mortar', 'slag'];

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').replace(/(\d)\s*-\s*(\d)/g, '$1–$2').replace(/\s*mm\b/g, ' mm').trim();

/**
 * "occasional sub-angular flint <20 mm, rare charcoal flecks" →
 * [{ frequency: 'occasional', size: '<20 mm', shape: 'sub-angular', material: 'flint', text: '…' }, …]
 * Typed text works too, as long as it uses the same words; parts it can't place stay in `text`.
 * "none" gives an empty list; nothing written gives null (not recorded).
 */
export function parseInclusions(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (/^(none|nil|no inclusions)\.?$/i.test(t)) return [];
  return t.split(/[,;]|\band\b/i).map((p) => p.trim()).filter(Boolean).map((part) => {
    const s = norm(part);
    const word = (list) => list.find((w) => new RegExp(`(^|[^a-z-])${w.toLowerCase().replace(/[<>]/g, '\\$&')}([^a-z-]|$)`).test(s)) || '';
    // longest material first, so "burnt stone" wins over "stone"
    const material = [...INCL_STUFF].sort((a, b) => b.length - a.length).find((w) => new RegExp(`(^|[^a-z])${w.toLowerCase()}([^a-z]|$)`).test(s)) || '';
    let size = /\bflecks?\b/.test(s) ? 'flecks' : '';
    if (!size) {
      const m = s.match(/(<|>)\s*(\d+) mm|(\d+)\s*[–-]\s*(\d+) mm/);
      if (m) size = m[1] ? `${m[1]}${m[2]} mm` : `${m[3]}–${m[4]} mm`;
    }
    return { frequency: word(INCL_FREQ), size, shape: word(INCL_SHAPE), material, text: part };
  });
}

/** "10YR 4/3 (moist)" → { hue: '10YR', value: 4, chroma: 3, moisture: 'moist' }; Gley "GLEY1 5/N" works too */
export function parseMunsell(code) {
  const s = String(code || '').trim();
  const m = s.match(/^\s*((?:\d+(?:\.\d+)?\s*(?:R|YR|Y|GY|G|BG|B|PB|P|RP))|GLEY\s*[12])\s+(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?|N)?\s*(?:\((moist|dry|wet)\))?/i);
  if (!m) return null;
  return {
    hue: m[1].replace(/\s+/g, '').toUpperCase(), value: Number(m[2]),
    chroma: m[3] && m[3].toUpperCase() !== 'N' ? Number(m[3]) : (m[3] ? 0 : null),
    moisture: (m[4] || '').toLowerCase(),
  };
}

/**
 * Period date ranges from the Historic England Periods List (years; BC negative, AD positive,
 * no year 0: -4000 = 4000 BC). Check against the list before relying on them for analysis.
 */
export const PERIOD_RANGES = {
  Prehistoric: [-500000, 42], Palaeolithic: [-500000, -10001], Mesolithic: [-10000, -4001],
  Neolithic: [-4000, -2201], 'Early Neolithic': [-4000, -3301], 'Middle Neolithic': [-3300, -2901], 'Late Neolithic': [-2900, -2201],
  'Bronze Age': [-2600, -701], 'Early Bronze Age': [-2600, -1501], 'Middle Bronze Age': [-1600, -1001], 'Late Bronze Age': [-1000, -701],
  'Iron Age': [-800, 42], 'Early Iron Age': [-800, -401], 'Middle Iron Age': [-400, -101], 'Late Iron Age': [-100, 42],
  Roman: [43, 409], 'Early Medieval': [410, 1065], Medieval: [1066, 1539], 'Post Medieval': [1540, 1900], Modern: [1901, 2050],
};
const PERIOD_KEY = Object.fromEntries(Object.keys(PERIOD_RANGES).map((k) => [k.toLowerCase().replace(/[^a-z]/g, ''), k]));
/** [start, end] for a period name ("roman", "Post-medieval" …), or null */
export const periodRange = (name) => PERIOD_RANGES[PERIOD_KEY[String(name || '').toLowerCase().replace(/[^a-z]/g, '')]] || null;
/** -4000 → "4000 BC", 43 → "AD 43" */
export const yearText = (y) => (y == null ? '' : y < 0 ? `${-y} BC` : `AD ${y}`);

// Searchable traits ticked on the context sheet: a list for each context type, so the
// chips offered fit what is being recorded. Disturbance terms are on every list, in the
// same words, so one search finds them across all types.
const DISTURBED = ['Truncated', 'Root disturbance', 'Animal burrowing', 'Modern contamination'];
const DEPOSIT = ['Burnt / heat-affected', 'Charcoal-rich', 'Waterlogged', 'Organic preservation', 'Mineralised / iron-panned',
  'Mottled / gleyed', 'Redeposited', 'Finds-rich', 'Possibly intrusive finds', 'Articulated bone'];
export const OBSERVATIONS_BY_TYPE = {
  Cut: ['Edges unclear', 'Recut', 'Cut by a later feature', 'Undercut sides', 'Stepped profile', 'Tool marks',
    'Post-pipe / ghost', 'Packing stones', 'Scorched sides (burnt in situ)', 'Terminus', 'Waterlogged at base', ...DISTURBED],
  Fill: [...DEPOSIT, 'Primary fill (slump / weathering)', 'Natural silting', 'Deliberate backfill', 'Placed deposit',
    'Tip lines', 'Edges unclear', ...DISTURBED],
  Layer: [...DEPOSIT, 'Possible buried soil', 'Trampled / occupation surface', 'Made ground', 'Plough-disturbed',
    'Colluvium', 'Alluvium', 'Edges unclear', ...DISTURBED],
  Deposit: [...DEPOSIT, 'Tip lines', 'Made ground', 'Possible buried soil', 'Edges unclear', ...DISTURBED],
  Masonry: ['Mortar bonded', 'Dry-stone', 'Reused material', 'Rendered / plastered', 'Burnt / heat-affected',
    'Construction cut visible', 'Footing / offset', 'Repair / rebuild', 'Partly robbed', 'Robbed out', ...DISTURBED],
  Timber: ['Waterlogged', 'Organic preservation', 'Charred', 'Tool marks', 'Joints / pegs', 'Bark edge surviving',
    'Reused timber', 'Suitable for dendro', ...DISTURBED],
  Skeleton: ['Articulated bone', 'Disturbed / partly disarticulated', 'Grave goods', 'Coffin fittings', 'Intercutting burials',
    'Charnel / redeposited bone', 'Pathology visible', 'Poor bone survival', 'Waterlogged', ...DISTURBED],
};
// Every term (the old single list first, so its order is kept for types with no list of their own)
export const OBSERVATIONS = [...new Set([
  'Burnt / heat-affected', 'Charcoal-rich', 'Waterlogged', 'Organic preservation', 'Mineralised / iron-panned',
  'Root disturbance', 'Animal burrowing', 'Truncated', 'Redeposited', 'Finds-rich', 'Possibly intrusive finds',
  'Articulated bone', 'Modern contamination', 'Edges unclear',
  ...Object.values(OBSERVATIONS_BY_TYPE).flat(),
])];
/** The key observations offered for a context type (no type or Other: every term) */
export const observationsFor = (contextType) => OBSERVATIONS_BY_TYPE[contextType] || OBSERVATIONS;
