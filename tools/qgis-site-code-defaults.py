# OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
# Paste into QGIS: Plugins > Python Console > Show Editor, then Run (or paste into the console).
# Sets the site_code default on every layer in the open project, so QGIS and QField fill it
# from the site boundary the shape is drawn in (else the project's @site_code variable).
# Skips site_boundary itself and the read-only _linked views. Save the project afterwards.
from qgis.core import QgsProject, QgsVectorLayer, QgsDefaultValue, QgsFieldConstraints

EXPR = "coalesce(array_first(overlay_intersects('site_boundary', \"site_code\")), @site_code)"

done = []
for lyr in QgsProject.instance().mapLayers().values():
    if not isinstance(lyr, QgsVectorLayer):
        continue
    if lyr.name() == 'site_boundary' or lyr.name().endswith('_linked'):
        continue
    i = lyr.fields().indexOf('site_code')
    if i < 0:
        continue
    lyr.setDefaultValueDefinition(i, QgsDefaultValue(EXPR, True))  # True = apply on update
    lyr.setFieldConstraint(i, QgsFieldConstraints.ConstraintNotNull, QgsFieldConstraints.ConstraintStrengthHard)
    done.append(lyr.name())

print('site_code default set on %d layers: %s' % (len(done), ', '.join(sorted(done))))
print('Now save the project (Ctrl+S), then QFieldSync > Synchronize and Package.')
