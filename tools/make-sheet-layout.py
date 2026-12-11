# OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
"""Build qgis/context-sheet-a4.qpt: an A4 print layout that prints one paper-style
context sheet per context, as a QGIS atlas over gis.context_sheets, with a small
location plan at the foot zoomed to the context (its slot, label point or GPS point).
Also writes qgis/context-sheets.qml: the coverage layer style that outlines only the
current sheet's context in red on the plan (stored as the layer's default in Supabase).

Needs QGIS's Python (PyQGIS). Run from the repo root, after node tools/make-sheet-form.mjs:
    python3 tools/make-sheet-layout.py              # writes the template
    python3 tools/make-sheet-layout.py --test DIR   # also exports a 4-page sample PDF to DIR
On a headless machine, prefix with: xvfb-run -a
"""
import os
import re
import sys

from qgis.core import (QgsApplication, QgsProject, QgsVectorLayer, QgsFeature, QgsPrintLayout, QgsGeometry,
                       QgsLayoutItemHtml, QgsLayoutItemPage, QgsLayoutFrame, QgsLayoutMultiFrame, QgsLayoutPoint,
                       QgsLayoutSize, QgsUnitTypes, QgsScaleBarSettings, QgsLayoutExporter, QgsReadWriteContext, QgsLayoutItemMap,
                       QgsLayoutItemScaleBar, QgsLayoutItemPicture, QgsLayoutItemLabel, QgsLayoutMeasurement,
                       QgsRuleBasedRenderer, QgsFillSymbol, QgsCoordinateReferenceSystem, QgsTextFormat,
                       QgsLayoutObject, QgsProperty, QgsRectangle, QgsMapLayer, QgsLayoutItemShape)
from qgis.PyQt.QtCore import QDate, QDateTime, QTime
from qgis.PyQt.QtGui import QColor, QFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'qgis', 'context-sheet-a4.qpt')
QML = os.path.join(ROOT, 'qgis', 'context-sheets.qml')
MM = QgsUnitTypes.LayoutMillimeters
SHEET_H = 210          # mm of A4 for the written sheet; the plan takes the rest
PLAN_Y = 10 + SHEET_H + 6
PLAN_W = 93            # plan on the left of the foot of the page, Harris matrix on the right
MX_X = 10 + PLAN_W + 4
MX_W = 200 - MX_X
FOOT_H = 287 - PLAN_Y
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
          'context_updated_at:datetime,context_matrix:string(0)')
layer = QgsVectorLayer('MultiPolygon?crs=EPSG:27700&' + '&'.join('field=' + f for f in FIELDS.split(',')), 'context_sheets', 'memory')
QgsProject.instance().setCrs(QgsCoordinateReferenceSystem('EPSG:27700'))

# Outline only the context this sheet is for; every other context stays invisible on its plan
root = QgsRuleBasedRenderer.Rule(None)
rule = QgsRuleBasedRenderer.Rule(QgsFillSymbol.createSimple({
    'color': '214,40,40,45', 'outline_color': '214,40,40,255', 'outline_width': '0.6', 'outline_width_unit': 'MM'}),
    0, 0, '$id = @atlas_featureid', 'This sheet\'s context')
root.appendChild(rule)
layer.setRenderer(QgsRuleBasedRenderer(root))
layer.saveNamedStyle(QML, categories=QgsMapLayer.Symbology | QgsMapLayer.Rendering)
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
frame.attemptResize(QgsLayoutSize(190, SHEET_H, QgsUnitTypes.LayoutMillimeters))
sheet.addFrame(frame)
layout.addMultiFrame(sheet)

# Location plan: shows whatever layers are switched on in the project, zoomed by the atlas
fmt = QgsTextFormat()
fmt.setFont(QFont('Arial'))
fmt.setSize(9)
title = QgsLayoutItemLabel(layout)
title.setTextFormat(fmt)
title.setText("[% 'LOCATION PLAN' || CASE WHEN coalesce(geom_to_wkt(@atlas_geometry), '') = '' "
              "THEN '  —  not located yet' ELSE '   E ' || "
              "round(x(centroid(@atlas_geometry))) || '  N ' || round(y(centroid(@atlas_geometry))) || '  (BNG)' END %]")
title.attemptMove(QgsLayoutPoint(10, PLAN_Y - 5.5, MM))
title.attemptResize(QgsLayoutSize(PLAN_W, 5, MM))
layout.addLayoutItem(title)

plan = QgsLayoutItemMap(layout)
plan.attemptMove(QgsLayoutPoint(10, PLAN_Y, MM))
plan.attemptResize(QgsLayoutSize(PLAN_W, FOOT_H, MM))
# A starting extent the same shape as the box (an empty one makes the atlas square the box off)
plan.setExtent(QgsRectangle(400000, 300000, 400000 + PLAN_W, 300000 + FOOT_H))
plan.setFrameEnabled(True)
plan.setFrameStrokeWidth(QgsLayoutMeasurement(0.35, MM))
plan.setCrs(QgsCoordinateReferenceSystem('EPSG:27700'))
plan.setAtlasDriven(True)
plan.setAtlasScalingMode(QgsLayoutItemMap.Auto)
plan.setAtlasMargin(3.0)          # 300 % round the context, so neighbouring features show
plan.setId('Location plan')
layout.addLayoutItem(plan)
plan.attemptMove(QgsLayoutPoint(10, PLAN_Y, MM))
plan.attemptResize(QgsLayoutSize(PLAN_W, FOOT_H, MM))

bar = QgsLayoutItemScaleBar(layout)
bar.setStyle('Single Box')
bar.setLinkedMap(plan)
bar.setUnits(QgsUnitTypes.DistanceMeters)
bar.setUnitLabel('m')
bar.setNumberOfSegments(2)
bar.setNumberOfSegmentsLeft(0)
bar.setSegmentSizeMode(QgsScaleBarSettings.SegmentSizeFitWidth)
bar.setMinimumBarWidth(18)
bar.setMaximumBarWidth(36)
bar.setHeight(1.5)
bar.setTextFormat(fmt)
bar.setBackgroundEnabled(True)
bar.setBackgroundColor(QColor(255, 255, 255, 220))
bar.attemptMove(QgsLayoutPoint(13, 287 - 12, MM))
layout.addLayoutItem(bar)
bar.applyDefaultSize(QgsUnitTypes.DistanceMeters)
bar.setSegmentSizeMode(QgsScaleBarSettings.SegmentSizeFitWidth)
bar.setMinimumBarWidth(18)
bar.setMaximumBarWidth(36)
bar.attemptMove(QgsLayoutPoint(13, 287 - 12, MM))

north = QgsLayoutItemPicture(layout)
north.setPicturePath(QgsApplication.svgPaths()[0].rstrip('/') + '/arrows/NorthArrow_02.svg'
                     if os.path.exists(QgsApplication.svgPaths()[0].rstrip('/') + '/arrows/NorthArrow_02.svg')
                     else ':/images/north_arrows/layout_default_north_arrow.svg')
north.setLinkedMap(plan)
north.attemptMove(QgsLayoutPoint(10 + PLAN_W - 11, PLAN_Y + 2, MM))
north.attemptResize(QgsLayoutSize(9, 12, MM))
layout.addLayoutItem(north)

# Harris matrix of the sheet's intervention, drawn by qgis/context-matrix-print.html
mx_title = QgsLayoutItemLabel(layout)
mx_title.setTextFormat(fmt)
mx_title.setText("[% 'HARRIS MATRIX' || CASE WHEN coalesce(\"context_intervention\", '') = '' THEN '  —  this context' "
                 "ELSE '  —  intervention ' || \"context_intervention\" END || '  (latest at top)' %]")
mx_title.attemptMove(QgsLayoutPoint(MX_X, PLAN_Y - 5.5, MM))
mx_title.attemptResize(QgsLayoutSize(MX_W, 5, MM))
layout.addLayoutItem(mx_title)

mx_box = QgsLayoutItemShape(layout)   # the black border, like the plan's
mx_box.setShapeType(QgsLayoutItemShape.Rectangle)
mx_box.setSymbol(QgsFillSymbol.createSimple({'style': 'no', 'outline_color': '0,0,0', 'outline_width': '0.35'}))
mx_box.attemptMove(QgsLayoutPoint(MX_X, PLAN_Y, MM))
mx_box.attemptResize(QgsLayoutSize(MX_W, FOOT_H, MM))
layout.addLayoutItem(mx_box)

matrix = QgsLayoutItemHtml(layout)
matrix.setContentMode(QgsLayoutItemHtml.ManualHtml)
matrix.setEvaluateExpressions(False)
matrix.setUseSmartBreaks(False)
inner_w, inner_h = MX_W - 3, FOOT_H - 3
matrix.setHtml(open(os.path.join(ROOT, 'qgis', 'context-matrix-print.html'), encoding='utf-8').read()
               .replace('MX_ASPECT_VALUE', '%.4f' % (inner_h / inner_w)))
matrix.setResizeMode(QgsLayoutMultiFrame.UseExistingFrames)
mx_frame = QgsLayoutFrame(layout, matrix)
mx_frame.attemptMove(QgsLayoutPoint(MX_X + 1.5, PLAN_Y + 1.5, MM))
mx_frame.attemptResize(QgsLayoutSize(inner_w, inner_h, MM))
matrix.addFrame(mx_frame)
layout.addMultiFrame(matrix)

# No location yet: blank the plan (the atlas would otherwise keep the last sheet's view)
no_place = QgsProperty.fromExpression("coalesce(geom_to_wkt(@atlas_geometry), '') = ''")
for item in (bar, north):
    item.dataDefinedProperties().setProperty(QgsLayoutObject.ExcludeFromExports, no_place)
plan.dataDefinedProperties().setProperty(QgsLayoutObject.MapLayers,
    QgsProperty.fromExpression("CASE WHEN coalesce(geom_to_wkt(@atlas_geometry), '') = '' THEN '-' END"))

atlas = layout.atlas()
atlas.setCoverageLayer(layer)
atlas.setEnabled(True)
atlas.setHideCoverage(False)   # the coverage layer's style shows only this sheet's context
atlas.setSortFeatures(True)
atlas.setSortExpression('"site_code" || lpad("context_no", 10, \'0\')')
atlas.setPageNameExpression('"site_code" || \' \' || "context_no"')
atlas.setFilenameExpression('\'context_sheet_\' || "site_code" || \'_\' || "context_no"')
sheet.loadHtml()
matrix.loadHtml()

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
        dict(site_code='ABC24', context_no='1030', context_type='Layer', context_description='Not surveyed yet.'),
    ]
    # Made-up shapes (not a real site): a pit and its fill share a slot; the grave sits apart
    pit = 'POINT(400010 300010)'
    shapes = [QgsGeometry.fromWkt(pit).buffer(0.6, 12), QgsGeometry.fromWkt(pit).buffer(0.6, 12),
              QgsGeometry.fromWkt('POLYGON((400003 300002,400005 300002.4,400004.7 300003.2,400002.7 300002.8,400003 300002))'),
              QgsGeometry()]
    # A pit sealed by subsoil, with two fills; the grave has no intervention so shows itself only
    import json
    pit_mx = json.dumps([
        ['1001', 'Layer', [{'rel': 'above', 'target': '1004'}, {'rel': 'above', 'target': '1005'}, {'rel': 'below', 'target': '1000'}]],
        ['1002', 'Layer', [{'rel': 'cutBy', 'target': '1003'}]],
        ['1003', 'Cut', [{'rel': 'cuts', 'target': '1002'}, {'rel': 'filledBy', 'target': '1004'}, {'rel': 'filledBy', 'target': '1005'}]],
        ['1004', 'Fill', [{'rel': 'fills', 'target': '1003'}, {'rel': 'below', 'target': '1005', 'certainty': 'Probable'}]],
        ['1005', 'Fill', [{'rel': 'fills', 'target': '1003'}]],
        ['1007', 'Cut', [{'rel': 'cuts', 'target': '1005'}, {'rel': 'below', 'target': '1001'}]]])
    samples[0]['context_matrix'] = samples[1]['context_matrix'] = pit_mx
    samples[2]['context_matrix'] = json.dumps([['1020', 'Skeleton', [{'rel': 'below', 'target': '1021'}, {'rel': 'above', 'target': '1022'}]]])
    samples[3]['context_matrix'] = json.dumps([['1030', 'Layer', []]])
    feats = []
    for i, s in enumerate(samples, 1):
        f = QgsFeature(layer.fields())
        f['fid'] = i
        f['context_recorded'] = True
        for k, v in s.items():
            f[k] = v
        f.setGeometry(shapes[i - 1])
        feats.append(f)
    layer.dataProvider().addFeatures(feats)
    layer.updateExtents()

    # Stand-in for the project's own survey layers, drawn under the outline
    bg = QgsVectorLayer('Polygon?crs=EPSG:27700', 'excavated_slots (sample)', 'memory')
    bg.setRenderer(bg.renderer().clone())
    bg.renderer().setSymbol(QgsFillSymbol.createSimple({'color': '200,200,200,120', 'outline_color': '90,90,90', 'outline_width': '0.25'}))
    trench = QgsVectorLayer('Polygon?crs=EPSG:27700', 'trench_location (sample)', 'memory')
    trench.renderer().setSymbol(QgsFillSymbol.createSimple({'style': 'no', 'outline_color': '30,30,30', 'outline_width': '0.5', 'outline_style': 'dash'}))
    bgf = []
    for w in ['POINT(400010 300010)', 'POINT(400014 300012)', 'POINT(400007 300015)', 'POINT(400016 300006)']:
        g = QgsFeature(); g.setGeometry(QgsGeometry.fromWkt(w).buffer(0.8, 12)); bgf.append(g)
    g = QgsFeature(); g.setGeometry(QgsGeometry.fromWkt('POLYGON((400003 300002,400005 300002.4,400004.7 300003.2,400002.7 300002.8,400003 300002))')); bgf.append(g)
    bg.dataProvider().addFeatures(bgf)
    t = QgsFeature(); t.setGeometry(QgsGeometry.fromWkt('POLYGON((400000 300000,400020 300000,400020 300020,400000 300020,400000 300000))'))
    trench.dataProvider().addFeatures([t])
    QgsProject.instance().addMapLayers([trench, bg])
    QgsProject.instance().layerTreeRoot().findLayer(layer.id()).parent().insertChildNode(0, QgsProject.instance().layerTreeRoot().findLayer(layer.id()).clone())
    QgsProject.instance().layerTreeRoot().removeLayer(layer)
    plan.setLayers([layer, bg, trench])
    settings = QgsLayoutExporter.PdfExportSettings()
    settings.dpi = 300
    res, err = QgsLayoutExporter.exportToPdf(atlas, os.path.join(test_dir, 'context-sheets-sample.pdf'), settings)
    print('sample PDF:', res == QgsLayoutExporter.Success, res, err)
    plan.setLayers([])   # the template follows the project's visible layers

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

# The outline style as gis.context_sheets' default in public.layer_styles, so QGIS uses it on load
qml = re.sub(r'<!DOCTYPE[^>]*>\s*', '', open(QML, encoding='utf-8').read())
assert '$qml$' not in qml
SQL = os.path.join(ROOT, 'supabase', 'context-sheets-style.sql')
open(SQL, 'w', encoding='utf-8').write(
    '-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)\n'
    '-- context-sheets-style.sql: default QGIS style for gis.context_sheets. On each printed sheet\'s\n'
    '-- location plan it outlines only that sheet\'s context in red. GENERATED by tools/make-sheet-layout.py.\n'
    'delete from public.layer_styles where f_table_schema = \'gis\' and f_table_name = \'context_sheets\';\n'
    'insert into public.layer_styles (f_table_catalog, f_table_schema, f_table_name, f_geometry_column, stylename,\n'
    '  styleqml, useasdefault, description, type)\n'
    "values (current_database(), 'gis', 'context_sheets', 'geom', 'context_sheets', $qml$" + qml + "$qml$::xml, true,\n"
    "  'Outlines the current atlas sheet''s context only (A4 context sheets)', 'MultiPolygon');\n")
print('wrote', os.path.relpath(SQL, ROOT))
app.exitQgis()
