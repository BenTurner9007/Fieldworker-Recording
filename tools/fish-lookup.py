#!/usr/bin/env python3
# OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
"""Fill in the FISH thesaurus URIs for the app's word lists.

Looks up every term in tools/fish-terms.json on heritagedata.org (Historic England's
FISH vocabularies) and writes the matches into the URIS block of js/fish-terms.js.
Only exact matches on the preferred label are kept; everything else is listed at the
end for you to check (e.g. "Hone" may be filed under "Whetstone").

Run from the repository folder, on a computer with internet:
    python3 tools/fish-lookup.py
Needs Python 3.8+ and nothing else. Then commit js/fish-terms.js and bump sw.js.
"""
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TERMS = ROOT / 'tools' / 'fish-terms.json'
TARGET = ROOT / 'js' / 'fish-terms.js'
API = 'http://heritagedata.org/live/services/getConceptLabelMatch'


def items(data):
    """The service's answer as (uri, label) pairs, whatever shape the JSON takes."""
    if isinstance(data, dict):
        for k in ('results', 'concepts', 'data'):
            if isinstance(data.get(k), list):
                data = data[k]
                break
    for it in data if isinstance(data, list) else []:
        if isinstance(it, dict):
            uri = it.get('uri') or it.get('u') or it.get('id')
            label = it.get('label') or it.get('l') or it.get('prefLabel')
            if uri and label:
                yield str(uri), str(label)


def lookup(scheme, term):
    q = urllib.parse.urlencode({'schemeURI': scheme, 'contains': term})
    req = urllib.request.Request(f'{API}?{q}', headers={'Accept': 'application/json', 'User-Agent': 'OpenTrowel-fish-lookup'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return list(items(json.loads(r.read().decode('utf-8'))))


def main():
    lists = json.loads(TERMS.read_text(encoding='utf-8'))
    found, unmatched = {}, []
    for name, spec in lists.items():
        found[name] = {}
        hits_in_scheme = 0
        for term in spec['terms']:
            try:
                hits = lookup(spec['scheme'], term)
            except Exception as e:  # network, or the service changed
                sys.exit(f'Lookup failed for "{term}" in {name}: {e}\nNothing was written.')
            hits_in_scheme += len(hits)
            exact = [(u, l) for u, l in hits if l.strip().lower() == term.lower()]
            if exact:
                uri, label = exact[0]
                found[name][term.lower()] = {'label': label, 'uri': uri}
            else:
                unmatched.append((name, term, [l for _, l in hits][:5]))
            time.sleep(0.2)  # be gentle with the service
        if not hits_in_scheme:
            sys.exit(f'No results at all for {name} ({spec["scheme"]}): check the scheme URI in js/fish-terms.js. Nothing was written.')
        print(f'{name}: {len(found[name])} of {len(spec["terms"])} terms matched')

    block = 'export const URIS = ' + json.dumps(found, indent=2, ensure_ascii=False, sort_keys=True) + ';'
    js = TARGET.read_text(encoding='utf-8')
    new, n = re.subn(r'export const URIS = \{.*?\n\};', lambda _: block, js, count=1, flags=re.S)
    if not n:
        sys.exit('Could not find the URIS block in js/fish-terms.js. Nothing was written.')
    TARGET.write_text(new, encoding='utf-8')
    print(f'Wrote {TARGET.relative_to(ROOT)}')
    if unmatched:
        print('\nNo exact match (check these by hand; similar labels shown):')
        for name, term, near in unmatched:
            print(f'  {name}: {term}  ->  {", ".join(near) or "nothing found"}')


if __name__ == '__main__':
    main()
