# OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
"""Build qgis/context-sheet-a4.qpt: an A4 print layout that prints one paper-style
context sheet per context, as a QGIS atlas over gis.context_sheets.

Needs QGIS's Python (PyQGIS). Run from the repo root, after node tools/make-sheet-form.mjs:
    python3 tools/make-sheet-layout.py              # writes the template
    python3 tools/make-sheet-layout.py --test DIR   # also exports a 3-page sample PDF to DIR
On a headless machine, prefix with: xvfb-run -a
"""
import os
import re
import sys

from qgis.core import (QgsApplication, QgsProject, QgsVectorLayer, QgsFeature, QgsPrintLayout,
                       QgsLayoutItemHtml, QgsLayoutItemPage, QgsLayoutFrame, QgsLayoutMultiFrame, QgsLayoutPoint,
                       QgsLayoutSize, QgsUnitTypes, QgsLayoutExporter, QgsReadWriteContext)
from qgis.PyQt.QtCore import QDate, QDateTime, QTime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'qgis', 'context-sheet-a4.qpt')
test_dir = sys.argv[sys.argv.index('--test') + 1] if '--test' in sys.argv else None

app = QgsApplication([], True)
app.initQgis()
html = open(os.path.join(ROOT, 'qgis', 'context-sheet-print.html'), encoding='utf-8').read()

# A stand-in for gis.context_sheets with its fields, so the atlas has something to point at
FIELDS = ('fid:integer,site_code:string,context_no:string,context_recorded:boolean,context_type:string,context_trench:string,'
          'context_area:string,context_feature:string,context_intervention:string,context_colour:string,context_munsell:string,'
          'context_munsell_2:string,context_munsell_hex:string,context_composition:string,context_compaction:string,'
          'context_inclusions:string,context_shape_plan:string,context_sides:string,context_base_shape:string,'
          'context_break_top:string,context_break_base:string,context_orientation:string,context_materials:string,'
          'context_bond:string,context_bonding:string,context_body_position:string,context_head_at:string,context_arms:string,'
          'context_legs:string,context_bones_present:string,context_bones_count:integer,context_skel_completeness:string,'
          'context_skel_preservation:string,context_age_group:string,context_burial_evidence:string,context_length_m:double,'
          'context_width:double,context_depth:double,context_level_top:double,context_excavation_method:string,'
          'context_relationships:string,context_description:string,context_interpretation:string,context_confidence:string,'
          'context_confidence_basis:string,context_reflection:string,context_dating_evidence:string,'
          'context_interpretation_history:string,context_small_finds:string,context_bulk_finds:string,context_samples:string,'
          'context_notes:string,context_recorder:string,context_record_date:date,context_updated_by:string,'
          'context_updated_at:datetime')
layer = QgsVectorLayer('None?' + '&'.join('field=' + f for f in FIELDS.split(',')), 'context_sheets', 'memory')
QgsProject.instance().addMapLayer(layer)

layout = QgsPrintLayout(QgsProject.instance())
layout.initializeDefaults()
layout.pageCollection().page(0).setPageSize('A4', QgsLayoutItemPage.Portrait)
layout.setName('Context sheets (A4)')

sheet = QgsLayoutItemHtml(layout)
sheet.setContentMode(QgsLayoutItemHtml.ManualHtml)
sheet.setEvaluateExpressions(False)  # values come in through setFeature(), not [% %]
sheet.setUseSmartBreaks(True)        # long records break between rows onto a second page
sheet.setHtml(html)
sheet.setResizeMode(QgsLayoutMultiFrame.ExtendToNextPage)
frame = QgsLayoutFrame(layout, sheet)
frame.attemptMove(QgsLayoutPoint(10, 10, QgsUnitTypes.LayoutMillimeters))
frame.attemptResize(QgsLayoutSize(190, 277, QgsUnitTypes.LayoutMillimeters))
sheet.addFrame(frame)
layout.addMultiFrame(sheet)

atlas = layout.atlas()
atlas.setCoverageLayer(layer)
atlas.setEnabled(True)
atlas.setHideCoverage(True)
atlas.setSortFeatures(True)
atlas.setSortExpression('"site_code" || lpad("context_no", 10, \'0\')')
atlas.setPageNameExpression('"site_code" || \' \' || "context_no"')
atlas.setFilenameExpression('\'context_sheet_\' || "site_code" || \'_\' || "context_no"')
sheet.loadHtml()

if test_dir:
    os.makedirs(test_dir, exist_ok=True)
    samples = [
        dict(site_code='ABC24', context_no='1003', context_type='Cut', context_trench='3', context_intervention='12',
             context_feature='105', context_shape_plan='sub-circular', context_sides='steep, concave', context_base_shape='concave',
             context_break_top='sharp', context_break_base='gradual', context_orientation='NE–SW', context_length_m=1.2,
             context_width=0.65, context_depth=0.32, context_excavation_method='Hand — 50%',
             context_relationships='CUTS 1002 (certain); is FILLED BY 1004 (certain)',
             context_description='Sub-circular pit with steep concave sides and a concave base. ' * 3,
             context_interpretation='Pit', context_confidence='Certain', context_recorder='BT',
             context_record_date=QDate(2026, 12, 3)),
        dict(site_code='ABC24', context_no='1004', context_type='Fill', context_trench='3', context_intervention='12',
             context_colour='mid greyish brown', context_munsell='10YR 4/3', context_munsell_hex='#735c41',
             context_composition='Silty clay', context_compaction='Firm',
             context_inclusions='occasional sub-angular flint <20 mm, rare charcoal flecks',
             context_relationships='FILLS 1003 (certain); is BELOW 1002 (probable)',
             context_description='Single fill of pit [1003]. Homogeneous with a sharp lower boundary.',
             context_interpretation='Backfill of pit', context_confidence='Probable', context_small_finds='SF12 Copper alloy',
             context_recorder='BT', context_record_date=QDate(2026, 12, 3), context_updated_by='BT',
             context_updated_at=QDateTime(QDate(2026, 12, 3), QTime(14, 20))),
        dict(site_code='ABC24', context_no='1020', context_type='Skeleton', context_body_position='Supine extended',
             context_head_at='W', context_arms='both by sides', context_legs='extended',
             context_bones_present='skull, mandible, thoracic vertebrae, R humerus, L femur', context_bones_count=5,
             context_skel_completeness='25–50%', context_skel_preservation='Moderate', context_age_group='Adult',
             context_burial_evidence='coffin nails'),
    ]
    feats = []
    for i, s in enumerate(samples, 1):
        f = QgsFeature(layer.fields())
        f['fid'] = i
        f['context_recorded'] = True
        for k, v in s.items():
            f[k] = v
        feats.append(f)
    layer.dataProvider().addFeatures(feats)
    settings = QgsLayoutExporter.PdfExportSettings()
    settings.dpi = 300
    res, err = QgsLayoutExporter.exportToPdf(atlas, os.path.join(test_dir, 'context-sheets-sample.pdf'), settings)
    print('sample PDF:', res == QgsLayoutExporter.Success, err)

layout.saveAsTemplate(OUT, QgsReadWriteContext())

# Point the atlas at the database table by name, so QGIS finds gis.context_sheets when the
# template is loaded into a project that has it (instead of this script's stand-in layer)
qpt = open(OUT, encoding='utf-8').read()
qpt, n = re.subn(r'(<Atlas [^>]*?)coverageLayer="[^"]*"', r'\1coverageLayer=""', qpt)
qpt = re.sub(r'coverageLayerSource="[^"]*"', 'coverageLayerSource=""', qpt)
qpt = re.sub(r'coverageLayerProvider="[^"]*"', 'coverageLayerProvider="postgres"', qpt)
qpt = re.sub(r'coverageLayerName="[^"]*"', 'coverageLayerName="context_sheets"', qpt)
open(OUT, 'w', encoding='utf-8').write(qpt)
print('wrote', os.path.relpath(OUT, ROOT), '(atlas settings found:', n, ')')
app.exitQgis()
