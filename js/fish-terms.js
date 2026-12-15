// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Links from the app's word lists to the national FISH vocabularies (heritagedata.org).
//
// SCHEMES says which thesaurus each list belongs to. URIS holds the concept URI of each
// term, filled in by tools/fish-lookup.py from heritagedata.org — never typed by hand,
// so every URI here is one the thesaurus actually returned. A term with no URI simply
// has none in the exports (the scheme and the word are still given).
//
// Run `python3 tools/fish-lookup.py` on a computer with internet to (re)fill URIS.

export const SCHEMES = {
  'period-list': { name: 'Historic England Periods List', uri: 'http://purl.org/heritagedata/schemes/eh_period' },
  'object-list': { name: 'FISH Archaeological Objects Thesaurus', uri: 'http://purl.org/heritagedata/schemes/mda_obj' },
  'monument-list': { name: 'FISH Thesaurus of Monument Types', uri: 'http://purl.org/heritagedata/schemes/eh_tmt2' },
};

// Fields that use a list without a `list:` datalist on the form (a select): field → list
export const FIELD_LISTS = {
  'fieldwalk.findType': 'object-list',
  'detect.findType': 'object-list',
};

// list → { term (lower case) → { label, uri } }. Generated: don't edit by hand.
export const URIS = {
  'period-list': {},
  'object-list': {},
  'monument-list': {},
};

/** Which list (if any) a field's values come from */
export const listFor = (type, f) => (SCHEMES[f.list] ? f.list : FIELD_LISTS[`${type}.${f.key}`] || '');

/** The thesaurus concept for a value, or null */
export const conceptFor = (list, value) => URIS[list]?.[String(value ?? '').trim().toLowerCase()] || null;
