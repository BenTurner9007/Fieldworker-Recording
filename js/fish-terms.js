// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Links from the app's word lists to the national FISH vocabularies.
//
// The lists, their concept URIs and synonyms are in js/fish-vocab.js, built by
// tools/fish-import.py from Historic England's thesaurus downloads: every URI there
// is one the thesaurus files actually hold, never typed by hand.

import { SCHEMES, URIS } from './fish-vocab.js';

export { SCHEMES, URIS };

// Fields that use a list without a `list:` on the form (a select): field → list
export const FIELD_LISTS = {
  'fieldwalk.findType': 'object-list',
  'detect.findType': 'object-list',
};

/** Which list (if any) a field's values come from */
export const listFor = (type, f) => (SCHEMES[f.list] ? f.list : FIELD_LISTS[`${type}.${f.key}`] || '');

/** The thesaurus concept for a value (a listed term or a synonym of one), or null */
export const conceptFor = (list, value) => URIS[list]?.[String(value ?? '').trim().toLowerCase()] || null;
