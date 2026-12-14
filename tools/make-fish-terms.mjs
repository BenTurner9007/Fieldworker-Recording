// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Writes tools/fish-terms.json: every term in the app's FISH-linked word lists, for
// tools/fish-lookup.py to look up. Run after changing a list in js/schema.js:
//   node tools/make-fish-terms.mjs && python3 tools/fish-lookup.py
import { writeFileSync } from 'node:fs';
import { TYPES, VOCAB } from '../js/schema.js';
import { SCHEMES, FIELD_LISTS } from '../js/fish-terms.js';

const out = {};
for (const [list, scheme] of Object.entries(SCHEMES)) out[list] = { scheme: scheme.uri, name: scheme.name, terms: new Set((VOCAB[list] || []).map(([t]) => t)) };
for (const [path, list] of Object.entries(FIELD_LISTS)) {
  const [type, key] = path.split('.');
  for (const o of TYPES[type].fields.find((f) => f.key === key).options) if (!/^other\b/i.test(o)) out[list].terms.add(o);
}
for (const v of Object.values(out)) v.terms = [...v.terms].sort();
writeFileSync(new URL('./fish-terms.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(Object.entries(out).map(([l, v]) => `${l}: ${v.terms.length} terms`).join('\n'));
