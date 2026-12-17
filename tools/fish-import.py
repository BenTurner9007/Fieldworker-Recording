#!/usr/bin/env python3
# OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
"""Build the app's word lists from the FISH thesauri downloads.

Reads the terms picked in tools/fish-lists.json, checks each against Historic England's
FISH thesaurus files (heritage-standards.org.uk/fish-vocabularies) and writes
js/fish-vocab.js: the lists, their thesaurus URIs, synonyms and period dates.

    python3 tools/fish-import.py              # downloads the files it needs
    python3 tools/fish-import.py --from DIR   # or uses files already in DIR

Stops without writing if a term isn't in the thesaurus, or isn't the preferred term
(it then says which term to use). Needs Python 3.8+ and nothing else.
Then: node tools/make-research-sql.mjs, bump VERSION in sw.js, commit.
The FISH vocabularies are © Historic England, under the Open Government Licence v3.0.
"""
import csv
import io
import json
import re
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LISTS = ROOT / 'tools' / 'fish-lists.json'
TARGET = ROOT / 'js' / 'fish-vocab.js'
BASE = 'https://heritage-standards.org.uk/2026/'


def fetch(name, folder):
    path = Path(folder) / name
    if not path.exists():
        sub = 'csv_files/' if name.endswith('.csv') else 'zip_files/'
        print(f'Downloading {name}…')
        req = urllib.request.Request(BASE + sub + name, headers={'User-Agent': 'OpenTrowel-fish-import'})
        with urllib.request.urlopen(req, timeout=120) as r:
            path.write_bytes(r.read())
    return path


def rows(z, name):
    with z.open(name) as f:
        return list(csv.DictReader(io.TextIOWrapper(f, encoding='utf-8-sig')))


def sentence(term):
    """POST HOLE → Post hole; keeps the thesaurus words, just not in capitals."""
    t = term.strip().lower()
    return t[:1].upper() + t[1:]


def title(term):
    """EARLY BRONZE AGE → Early Bronze Age (periods are proper names)."""
    return re.sub(r"\b[A-Za-z][A-Za-z']*", lambda m: m.group(0)[:1].upper() + m.group(0)[1:].lower(), term.strip())


def thesaurus(spec, folder, problems):
    z = zipfile.ZipFile(fetch(spec['zip'], folder))
    terms = {r['THE_TE_UID']: r for r in rows(z, 'ThesaurusTerms.csv')}
    prefer = {r['THE_TE_UID_1']: r['THE_TE_UID_2'] for r in rows(z, 'ThesaurusTermPreferences.csv')}
    version = rows(z, 'ThesaurusVersion.csv')[0]
    by_label = {}
    for uid, r in terms.items():
        by_label.setdefault(r['TERM'].strip().lower(), []).append(uid)
    out, uris = [], {}
    for want in spec['terms']:
        uids = by_label.get(want.lower(), [])
        pref = [u for u in uids if u not in prefer]
        if not pref:
            if uids:
                problems.append(f'{want}: not the preferred term; use "{sentence(terms[prefer[uids[0]]]["TERM"])}"')
            else:
                problems.append(f'{want}: not in the {spec["name"]}')
            continue
        uid = pref[0]
        label = sentence(terms[uid]['TERM'])
        out.append([label])
        uri = f'{spec["scheme"]}/concepts/{uid}'
        uris[label.lower()] = {'label': label, 'uri': uri}
        for alt, to in prefer.items():  # synonyms that point at this term
            if to == uid and alt in terms:
                uris.setdefault(terms[alt]['TERM'].strip().lower(), {'label': label, 'uri': uri, 'alias': True})
    out.sort(key=lambda t: t[0].lower())  # A–Z on the form
    return out, uris, f'version {version["VersionNumber"]}, {version["ReleaseDate"]}'


def year_text(y):
    return f'{-y} BC' if y < 0 else f'AD {y}'


def periods(spec, folder, problems):
    with open(fetch(spec['csv'], folder), encoding='utf-8-sig') as f:
        by_code = {r['SHORT_NAME']: r for r in csv.DictReader(f) if r['VALID_FLAG'] == 'Y'}
    out, uris, years = [], {}, {}
    for code in spec['codes']:
        r = by_code.get(code)
        if not r:
            problems.append(f'period {code}: not in the periods list')
            continue
        label = title(r['NAME'])
        lo, hi = (int(r['MIN_DATE']) if r['MIN_DATE'] else None), (int(r['MAX_DATE']) if r['MAX_DATE'] else None)
        if lo is not None and hi is not None:
            years[label] = [lo, hi]
        out.append([label, f'{year_text(lo)} – {year_text(hi)}' if label in years else ''])
        uri = f'{spec["scheme"]}/concepts/{code}'
        uris[label.lower()] = {'label': label, 'uri': uri}
        for alt in (r.get('altLabel') or '').split(','):
            if alt.strip():
                uris.setdefault(alt.strip().lower(), {'label': label, 'uri': uri, 'alias': True})
    for label, lo, hi in spec.get('extra', []):  # in common use, not on the list (no URI)
        out.append([label, f'{year_text(lo)} – present'])
        years[label] = [lo, hi]
    for alt, to in spec.get('aliases', {}).items():
        hit = uris.get(to.lower())
        if hit:
            uris.setdefault(alt.lower(), {**hit, 'alias': True})
        else:
            problems.append(f'period alias {alt}: "{to}" is not on the list')
    return out, uris, years, f'list of {spec["csv"][-12:-4]}'


def main():
    folder = sys.argv[sys.argv.index('--from') + 1] if '--from' in sys.argv else tempfile.mkdtemp()
    spec = json.loads(LISTS.read_text(encoding='utf-8'))
    problems, lists, uris, schemes, years = [], {}, {}, {}, {}
    for name, s in spec.items():
        if name.startswith('_'):
            continue
        if 'codes' in s:
            lists[name], uris[name], years, src = periods(s, folder, problems)
        else:
            lists[name], uris[name], src = thesaurus(s, folder, problems)
        schemes[name] = {'name': s['name'], 'uri': s['scheme'], 'source': src}
        print(f'{name}: {len(lists[name])} terms, {sum(1 for v in uris[name].values() if v.get("alias"))} synonyms')
    if problems:
        sys.exit('Nothing was written. Fix these in tools/fish-lists.json:\n  ' + '\n  '.join(problems))
    j = lambda v: json.dumps(v, ensure_ascii=False)
    lines = [
        '// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)',
        '// GENERATED by tools/fish-import.py from tools/fish-lists.json and the FISH thesauri. Don\'t edit by hand.',
        '// FISH vocabularies © Historic England, Open Government Licence v3.0 (heritage-standards.org.uk).',
        '',
        f'export const SCHEMES = {j(schemes)};',
        '',
        '// list → [[term, note]] in the order shown on the form',
        'export const LISTS = {',
        *[f'  {j(k)}: {j(v)},' for k, v in lists.items()],
        '};',
        '',
        '// Period → [first year, last year] (BC negative), from the Historic England Periods List',
        f'export const PERIOD_YEARS = {j(years)};',
        '',
        '// list → { term or synonym (lower case) → { label, uri, alias? } }',
        'export const URIS = {',
        *[f'  {j(k)}: {j(v)},' for k, v in uris.items()],
        '};',
        '',
    ]
    TARGET.write_text('\n'.join(lines), encoding='utf-8')
    print(f'Wrote {TARGET.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
