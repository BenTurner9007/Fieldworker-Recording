# OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
"""Reload every layer's default style (symbols, labels, form, dropdowns, default values) from the
database, for all the layers in the open project that come from the Supabase (PostgreSQL) connection.

QGIS only loads a database style when a layer is first added: after the styles change in the
database (new fields such as Survey method, Status or Level type, a new dropdown list), run this
instead of Layer Properties → Style → Load Style → From database on each layer in turn.

How to run it (QGIS 3.30+ or QGIS 4):
  1. Open your OpenTrowel project.
  2. Plugins → Python Console → Show Editor (the notepad button) → Open Script → pick this file.
  3. Click Run Script (the green triangle).
  4. Save the project, then sync it to QFieldCloud so the phones get the new forms too.

Layers with no style saved in the database are left as they are.
"""
from qgis.core import QgsProject, QgsVectorLayer

done, skipped, failed = [], [], []
for layer in QgsProject.instance().mapLayers().values():
    if not isinstance(layer, QgsVectorLayer) or layer.providerType() != 'postgres':
        continue
    message, ok = layer.loadDefaultStyle()
    if ok:
        layer.triggerRepaint()
        done.append(layer.name())
    elif 'not found' in (message or '').lower() or 'no style' in (message or '').lower():
        skipped.append(layer.name())
    else:
        failed.append(f'{layer.name()}: {message}')

try:
    from qgis.utils import iface
    for lyr in QgsProject.instance().mapLayers().values():
        iface.layerTreeView().refreshLayerSymbology(lyr.id())
except Exception:  # no interface (e.g. run headless): nothing to refresh
    pass

print(f'Styles reloaded from the database: {len(done)} layer(s).')
if done:
    print('  ' + ', '.join(sorted(done)))
if skipped:
    print(f'No database style (left as they are): {", ".join(sorted(skipped))}')
if failed:
    print('Could not reload:')
    for f in failed:
        print('  ' + f)
print('Now save the project, and sync it to QFieldCloud for the phones.')
