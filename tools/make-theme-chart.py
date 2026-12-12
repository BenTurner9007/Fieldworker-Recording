# OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
# Makes the Munsell chart used to choose the app's own colours (CHART in js/theme.js):
# 20 hues (5 and 10 of each hue family), values 2–9, chromas 2–14, plus the neutral greys.
# Each row is the comma-separated hex colours of chroma /2, /4, /6 … (blank = outside the screen gamut).
# Source: the public Munsell renotation data via colour-science (illuminant C → sRGB, Bradford).
#   pip install colour-science scipy && python3 tools/make-theme-chart.py
# Then paste the JSON into js/theme.js as CHART.
import colour, json, warnings, numpy as np
warnings.filterwarnings('ignore')
C = colour.CCS_ILLUMINANTS['CIE 1931 2 Degree Standard Observer']['C']
def hexof(spec):
    xyY = colour.munsell_colour_to_xyY(spec)
    rgb = colour.XYZ_to_sRGB(colour.xyY_to_XYZ(xyY), illuminant=C, chromatic_adaptation_transform='Bradford')
    if np.any(rgb < -0.02) or np.any(rgb > 1.02): return None
    rgb = np.clip(rgb, 0, 1)
    return '%02x%02x%02x' % tuple(int(round(v*255)) for v in rgb)
hues = [f'{n}{f}' for f in ['R','YR','Y','GY','G','BG','B','PB','P','RP'] for n in ['5','10']]
out = {}
for h in hues:
    row = {}
    for v in [2,3,4,5,6,7,8,9]:
        cells = []
        for c in [2,4,6,8,10,12,14]:
            try: x = hexof(f'{h} {v}/{c}')
            except Exception: x = None
            cells.append(x or '')
        while cells and not cells[-1]: cells.pop()
        if cells: row[v] = ','.join(cells)
    out[h] = row
out['N'] = {v: hexof(f'N{v}') for v in [2, 3, 4, 5, 6, 7, 8, 9]}
s = json.dumps(out, separators=(',',':'))
print(s)
