# OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
# Makes the approximate Munsell → screen colour table used by js/munsell.js (MUNSELL)
# and supabase/munsell.sql (fw_munsell_hex). Source: the public Munsell renotation
# data via the colour-science package (illuminant C → sRGB, Bradford adaptation).
#   pip install colour-science scipy && python3 tools/make-munsell.py > munsell.json
# Then paste the JSON into both files.
import colour, json, warnings, numpy as np
warnings.filterwarnings('ignore')
C = colour.CCS_ILLUMINANTS['CIE 1931 2 Degree Standard Observer']['C']
def hexof(spec):
    xyY = colour.munsell_colour_to_xyY(spec)
    XYZ = colour.xyY_to_XYZ(xyY)
    rgb = colour.XYZ_to_sRGB(XYZ, illuminant=C, chromatic_adaptation_transform='Bradford')
    if np.any(rgb < -0.02) or np.any(rgb > 1.02): return None
    rgb = np.clip(rgb, 0, 1)
    return '#%02x%02x%02x' % tuple(int(round(v*255)) for v in rgb)
out = {}
soil = ['10R','2.5YR','5YR','7.5YR','10YR','2.5Y','5Y']
vals = [2, 2.5, 3, 4, 5, 6, 7, 8]
for h in soil:
    for v in vals:
        for c in [1,2,3,4,6,8]:
            try: x = hexof(f'{h} {v}/{c}')
            except Exception as e: x = None
            if x: out[f'{h} {v:g}/{c}'] = x
for v in [2.5,3,4,5,6,7,8]:
    out[f'N {v:g}/'] = hexof(f'N{v}')
    for h in ['10Y','5GY','10GY','5G','10G','5BG','10BG','5B','10B','5PB']:
        try: x = hexof(f'{h} {v}/1')
        except Exception: x = None
        if x: out[f'{h} {v:g}/1'] = x
print(json.dumps(out, separators=(',', ':')))
