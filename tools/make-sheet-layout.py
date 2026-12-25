# OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
"""Build qgis/context-sheet-a4.qpt: an A4 print layout that prints one paper-style
context sheet per context, as a QGIS atlas over gis.context_sheets, with a small
location plan and the intervention's Harris matrix at the foot of the page.
Also writes qgis/context-sheets.qml: the coverage layer style that outlines only the
current sheet's context in red on the plan (stored as the layer's default in Supabase).

The sheet is made of ordinary layout items (rectangles, labels and pictures), not an
HTML frame, so it prints in QGIS 3.30+ and in QGIS 4, which has no web engine for
print layouts. Each box is a group named after its caption: move or resize groups in
the layout designer to rearrange the sheet. The matrix is drawn by the database
(gis.fw_matrix_svg, supabase/context-sheet-render.sql) and shown as a picture.

Needs QGIS's Python (PyQGIS). Run from the repo root:
    python3 tools/make-sheet-layout.py              # writes the template
    python3 tools/make-sheet-layout.py --test DIR   # also exports a 4-page sample PDF to DIR
On a headless machine, prefix with: xvfb-run -a
"""
import base64
import json
import os
import re
import sys

from qgis.core import (QgsApplication, QgsProject, QgsVectorLayer, QgsFeature, QgsPrintLayout, QgsGeometry,
                       QgsLayoutItemPage, QgsLayoutPoint, QgsLayoutSize, QgsUnitTypes, QgsScaleBarSettings,
                       QgsLayoutExporter, QgsReadWriteContext, QgsLayoutItemMap, QgsLayoutItemScaleBar,
                       QgsLayoutItemPicture, QgsLayoutItemLabel, QgsLayoutMeasurement, QgsRuleBasedRenderer,
                       QgsFillSymbol, QgsCoordinateReferenceSystem, QgsTextFormat, QgsLayoutObject, QgsProperty,
                       QgsRectangle, QgsMapLayer, QgsLayoutItemShape, QgsPalLayerSettings, QgsSymbolLayer)
from qgis.PyQt.QtCore import Qt, QDate, QDateTime, QTime
from qgis.PyQt.QtGui import QColor, QFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'qgis', 'context-sheet-a4.qpt')
QML = os.path.join(ROOT, 'qgis', 'context-sheets.qml')
MM = QgsUnitTypes.LayoutMillimeters
X0, W = 10, 190        # the sheet's left edge and width (mm)
U = W / 6              # laid out on 6 columns, like the app's paper sheet
SHEET_H = 210          # mm of A4 for the written sheet; the plan and matrix take the rest
PLAN_Y = 10 + SHEET_H + 6
PLAN_W = 93            # plan on the left of the foot of the page, Harris matrix on the right
MX_X = 10 + PLAN_W + 4
MX_W = 200 - MX_X
FOOT_H = 287 - PLAN_Y
INK, SEC = '17,17,17', '233,235,239'
BLACK, LABEL, VALUE = QColor('#111111'), QColor('#555555'), QColor('#14306e')
DEPOSIT, CUT, MASONRY, SKELETON = ['Fill', 'Layer', 'Deposit'], ['Cut'], ['Masonry'], ['Skeleton']
test_dir = sys.argv[sys.argv.index('--test') + 1] if '--test' in sys.argv else None

app = QgsApplication([], True)
app.initQgis()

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
          'context_modelled_date:string,context_modelled_range:string,context_modelled_status:string,'
          'context_interpretation_history:string,context_small_finds:string,context_bulk_finds:string,context_samples:string,'
          'context_notes:string,context_recorder:string,context_record_date:date,context_updated_by:string,'
          'context_updated_at:datetime,context_matrix_svg:string')
layer = QgsVectorLayer('MultiPolygon?crs=EPSG:27700&' + '&'.join('field=' + re.sub(r':string$', ':string(0)', f) for f in FIELDS.split(',')), 'context_sheets', 'memory')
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


# ---- Building blocks ----------------------------------------------------------------
def text_format(size, color=BLACK, bold=False, shrink=None):
    fmt = QgsTextFormat()
    font = QFont('Arial')
    font.setBold(bold)
    fmt.setFont(font)
    fmt.setSize(size)
    fmt.setColor(color)
    if shrink:  # a smaller font for long text, so it still fits its box
        fmt.dataDefinedProperties().setProperty(QgsPalLayerSettings.Size, QgsProperty.fromExpression(shrink))
    return fmt


def only_for(types):
    """Expression that is true on sheets where an item should NOT print (it belongs to other context types)."""
    if types is None:
        return None
    if types == 'other':
        return "coalesce(\"context_type\", '') IN (%s)" % ', '.join("'%s'" % t for t in DEPOSIT + CUT + MASONRY + SKELETON)
    return "NOT (coalesce(\"context_type\", '') IN (%s))" % ', '.join("'%s'" % t for t in types)


def hide(item, expr):
    if expr:
        item.dataDefinedProperties().setProperty(QgsLayoutObject.ExcludeFromExports, QgsProperty.fromExpression(expr))


def rect(x, y, w, h, fill=None, stroke=0.25, types=None, name=None):
    r = QgsLayoutItemShape(layout)
    r.setShapeType(QgsLayoutItemShape.Rectangle)
    r.setSymbol(QgsFillSymbol.createSimple({'color': fill or '255,255,255,0', 'style': 'solid' if fill else 'no',
                                            'outline_color': INK, 'outline_width': str(stroke),
                                            'outline_style': 'solid' if stroke else 'no'}))
    layout.addLayoutItem(r)
    r.attemptMove(QgsLayoutPoint(x, y, MM))
    r.attemptResize(QgsLayoutSize(w, h, MM))
    hide(r, only_for(types))
    if name:
        r.setId(name)
    return r


def label(x, y, w, h, text, fmt, types=None, name=None, halign=Qt.AlignLeft, valign=Qt.AlignTop, margin=0.8):
    lab = QgsLayoutItemLabel(layout)
    lab.setText(text)
    lab.setTextFormat(fmt)
    lab.setHAlign(halign)
    lab.setVAlign(valign)
    lab.setMarginX(margin)
    lab.setMarginY(0.4)
    layout.addLayoutItem(lab)
    lab.attemptMove(QgsLayoutPoint(x, y, MM))
    lab.attemptResize(QgsLayoutSize(w, h, MM))
    hide(lab, only_for(types))
    if name:
        lab.setId(name)
    return lab


def shrink_expr(raw, w, h, lines, sizes):
    """A font size that lets the text fit a w x h mm box, roughly (Arial is about half an em wide)."""
    n = "length(coalesce(%s, ''))" % raw
    breaks = "(length(coalesce(%s, '')) - length(replace(coalesce(%s, ''), ';', '')))" % (raw, raw)
    cases = []
    for pt in sizes[:-1]:
        em = pt * 0.3528
        per_line = max(1, int((w - 2) / (em * 0.5)))
        rows = max(1, int(h / (em * 1.22)))
        need = n + (' + %s * %d' % (breaks, per_line // 2) if lines else '')
        cases.append('WHEN %s <= %d THEN %s' % (need, int(per_line * rows * 0.85), pt))
    return 'CASE %s ELSE %s END' % (' '.join(cases), sizes[-1])


def cell(col, y, span, h, caption, field=None, expr=None, types=None, lines=False, size=9, swatch=False, name=None):
    """One box of the sheet: a border, a small grey caption, and the app's value for `field`
    (or the text of `expr`, a [% %] template). A dash marks an empty box, as on paper."""
    name = name or caption or field.replace('_', ' ').capitalize()
    x, w = X0 + col * U, span * U
    items = [rect(x, y, w, h, types=types, name=name + ' box')]
    top = 0.6
    if caption:
        items.append(label(x, y + 0.2, w, 3, caption if caption.startswith('[%') else caption.upper(),
                           text_format(5.5, LABEL, True), types, name + ' caption'))
        top = 3.2
    vx, vw, vh = x, w, h - top - 0.3
    if swatch:   # Munsell colour chip, filled with the colour the app worked out
        chip = rect(x + 1.2, y + top + 0.6, 5, 3.6, fill='255,255,255', stroke=0.15, name='Munsell chip')
        chip.symbol().symbolLayer(0).setDataDefinedProperty(QgsSymbolLayer.PropertyFillColor,
                                                            QgsProperty.fromExpression('"context_munsell_hex"'))
        hide(chip, only_for(types) + " OR NOT regexp_match(coalesce(\"context_munsell_hex\", ''), '^#[0-9A-Fa-f]{6}$')")
        items.append(chip)
        vx, vw = x + 6.5, w - 6.5
    fmt = text_format(size, VALUE)
    if field:
        col_name = field if field in ('site_code', 'context_no') else 'context_' + field
        raw = 'to_string("%s")' % col_name
        shown = "regexp_replace(%s, '\\\\s*;\\\\s*', '\\n')" % raw if lines else raw   # "a; b" on two lines
        expr = "[% coalesce(nullif(" + shown + ", ''), '–') %]"
        fmt = text_format(size, VALUE, shrink=shrink_expr(raw, vw, vh, lines, (size, 8, 7, 6, 5.5, 5)))
    items.append(label(vx, y + top, vw, vh, expr, fmt, types, name + ' value'))
    group = layout.groupItems(items)
    group.setId(name)
    return group


def section(y, title, name=None):
    """A grey band across the sheet that starts a section."""
    name = name or title.capitalize()
    group = layout.groupItems([rect(X0, y, W, 4.5, fill=SEC, name=name + ' band'),
                               label(X0, y, W, 4.5, title, text_format(7, BLACK, True), None, name + ' title',
                                     valign=Qt.AlignVCenter)])
    group.setId('Section: ' + name)
    return y + 4.5


def ticks(options, field):
    """'■ Cut  □ Fill …', the paper sheet's tick boxes, with the recorded one filled in."""
    return ("[% array_to_string(array_foreach(array(" + ', '.join("'%s'" % o for o in options) + "), "
            "if(@element = \"context_" + field + "\", '■', '□') || char(160) || @element), '   ') %]")


# ---- The sheet ----------------------------------------------------------------------
y = 10
H = 14   # title row: a black band, then site code and the big context number
layout.groupItems([
    rect(X0, y, 4 * U, H, fill=INK, name='Title band'),
    label(X0 + 1, y + 1.2, 4 * U - 2, 6,   # one sheet per context type, as on paper
          "[% CASE WHEN \"context_type\" IN ('Fill', 'Layer', 'Deposit') THEN 'DEPOSIT' "
          "WHEN \"context_type\" IN ('Cut', 'Masonry', 'Skeleton', 'Timber') THEN upper(\"context_type\") "
          "ELSE 'CONTEXT' END || ' RECORD SHEET' %]", text_format(12, QColor('white'), True), name='Title text'),
    label(X0 + 1, y + 7.5, 4 * U - 2, 5, 'OpenTrowel · printed from the app record', text_format(7, QColor('#cccccc')),
          name='Subtitle')]).setId('Title')
cell(4, y, 1, H, 'Site code', 'site_code', size=10)
cell(5, y, 1, H, 'Context no.', expr="[% CASE WHEN \"context_type\" = 'Cut' THEN '[' || \"context_no\" || ']' "
                                     "ELSE '(' || \"context_no\" || ')' END %]", size=18)
y += H

H = 10
for i, f in enumerate(['trench', 'area', 'intervention', 'feature']):
    cell(i, y, 1, H, f.capitalize(), f)
cell(4, y, 2, H, 'Context type', expr=ticks(['Cut', 'Fill', 'Layer', 'Deposit', 'Masonry', 'Timber', 'Skeleton', 'Other'], 'type'),
     size=6.5)
y += H

# Fields for the context's type: each variant is laid out in the same space and only
# the one for the sheet's context type prints (the designer shows them on top of each other)
y = section(y, "[% CASE WHEN \"context_type\" IN ('Fill', 'Layer', 'Deposit') THEN 'DEPOSIT' "
               "WHEN \"context_type\" IN ('Cut', 'Masonry', 'Skeleton') THEN upper(\"context_type\") "
               "ELSE 'TYPE' END %]", 'Type')
TY, TH = y, 30
cell(0, TY, 2, 9, 'Colour', 'colour', types=DEPOSIT)
cell(2, TY, 2, 9, 'Munsell', 'munsell', types=DEPOSIT, swatch=True)
cell(4, TY, 2, 9, 'Second colour / mottles', 'munsell_2', types=DEPOSIT)
cell(0, TY + 9, 3, 8, 'Composition', 'composition', types=DEPOSIT)
cell(3, TY + 9, 3, 8, 'Compaction', 'compaction', types=DEPOSIT)
cell(0, TY + 17, 6, 13, 'Inclusions', 'inclusions', types=DEPOSIT)

cell(0, TY, 2, 15, 'Shape in plan', 'shape_plan', types=CUT)
cell(2, TY, 2, 15, 'Sides', 'sides', types=CUT)
cell(4, TY, 2, 15, 'Base', 'base_shape', types=CUT)
cell(0, TY + 15, 2, 15, 'Break of slope (top)', 'break_top', types=CUT)
cell(2, TY + 15, 2, 15, 'Break of slope (base)', 'break_base', types=CUT)
cell(4, TY + 15, 2, 15, 'Orientation', 'orientation', types=CUT)

cell(0, TY, 2, TH, 'Materials', 'materials', types=MASONRY)
cell(2, TY, 2, TH, 'Bond / coursing', 'bond', types=MASONRY)
cell(4, TY, 2, TH, 'Bonding material', 'bonding', types=MASONRY)

cell(0, TY, 2, 9, 'Body position', 'body_position', types=SKELETON)
cell(2, TY, 1, 9, 'Head at', 'head_at', types=SKELETON)
cell(3, TY, 1, 9, 'Age (field est.)', 'age_group', types=SKELETON)
cell(4, TY, 1, 9, 'Completeness', 'skel_completeness', types=SKELETON)
cell(5, TY, 1, 9, 'Preservation', 'skel_preservation', types=SKELETON)
cell(0, TY + 9, 3, 7, 'Arms', 'arms', types=SKELETON)
cell(3, TY + 9, 3, 7, 'Legs', 'legs', types=SKELETON)
cell(0, TY + 16, 6, 7, "[% 'BONES PRESENT' || coalesce(' (' || \"context_bones_count\" || ' OF 33 PARTS)', '') %]",
     'bones_present', types=SKELETON, name='Bones present')
cell(0, TY + 23, 6, 7, 'Coffin / shroud evidence', 'burial_evidence', types=SKELETON)

layout.groupItems([
    rect(X0, TY, W, TH, types='other', name='Other type box'),
    label(X0, TY, W, TH, "[% 'No extra fields for ' || CASE WHEN coalesce(\"context_type\", '') = '' "
                         "THEN 'a context with no type' ELSE lower(\"context_type\") || ' contexts' END || '.' %]",
          text_format(8, LABEL), 'other', 'Other type note', Qt.AlignHCenter, Qt.AlignVCenter)]).setId('Other type')
y = TY + TH

y = section(y, 'DIMENSIONS')
cell(0, y, 1, 9, 'Length (m)', 'length_m')
cell(1, y, 1, 9, 'Width / diam. (m)', 'width')
cell(2, y, 1, 9, 'Depth / thick. (m)', 'depth')
cell(3, y, 1, 9, 'Level top (m OD)', 'level_top')
cell(4, y, 2, 9, 'Method', 'excavation_method')
y += 9

y = section(y, 'STRATIGRAPHIC RELATIONSHIPS')
cell(0, y, 6, 16, '', 'relationships', lines=True, name='Relationships')
y += 16

y = section(y, 'DESCRIPTION')
cell(0, y, 6, 31, '', 'description', name='Description')
y += 31

y = section(y, 'INTERPRETATION')
cell(0, y, 4, 11, 'Interpretation', 'interpretation')
cell(4, y, 2, 11, 'Confidence', expr=ticks(['Certain', 'Probable', 'Possible'], 'confidence'), size=7)
y += 11
cell(0, y, 3, 11, 'Why? (the evidence)', 'confidence_basis')
cell(3, y, 3, 11, 'What would change it?', 'reflection')
y += 11
cell(0, y, 4, 7, 'Dating evidence', 'dating_evidence')
cell(4, y, 2, 7, "[% 'MODELLED DATE (68%)' || if(\"context_modelled_status\" LIKE '%OUT OF DATE%', ': OUT OF DATE', '') %]", 'modelled_date', name='Modelled date')
y += 7
cell(0, y, 6, 7, 'Earlier interpretations', 'interpretation_history', lines=True)
y += 7

y = section(y, 'FINDS & SAMPLES', 'Finds and samples')
cell(0, y, 2, 13, 'Small finds', 'small_finds', lines=True)
cell(2, y, 2, 13, 'Bulk finds', 'bulk_finds', lines=True)
cell(4, y, 2, 13, 'Samples', 'samples', lines=True)
y += 13
cell(0, y, 6, 10, 'Notes', 'notes')
y += 10
cell(0, y, 3, 8, 'Recorded by', 'recorder')
cell(3, y, 3, 8, 'Date recorded', expr="[% coalesce(format_date(\"context_record_date\", 'dd/MM/yyyy'), '–') %]")
y += 8
rect(X0, 10, W, y - 10, stroke=0.6, name='Sheet border')
label(X0, y + 0.3, W, 4, "[% CASE WHEN \"context_updated_by\" IS NULL AND \"context_updated_at\" IS NULL "
      "THEN 'Printed from the app record. Edit the record in the app, not here.' "
      "ELSE 'Last edited in the app' || coalesce(' by ' || \"context_updated_by\", '') || "
      "coalesce(' on ' || format_date(\"context_updated_at\", 'dd/MM/yyyy HH:mm'), '') || "
      "'. Edit the record in the app, not here.' END %]", text_format(6.5, LABEL), name='Last edited', margin=0)
assert y + 4.5 <= PLAN_Y - 5.5, 'the sheet runs into the plan: %.1f mm' % y

# ---- Location plan: shows whatever layers are switched on in the project, zoomed by the atlas
fmt = text_format(9)
plan_title = label(10, PLAN_Y - 5.5, PLAN_W, 5,
                   "[% 'LOCATION PLAN' || CASE WHEN coalesce(geom_to_wkt(@atlas_geometry), '') = '' "
                   "THEN '  —  not located yet' ELSE '   E ' || round(x(centroid(@atlas_geometry))) || "
                   "'  N ' || round(y(centroid(@atlas_geometry))) || '  (BNG)' END %]", fmt, name='Location plan title', margin=0)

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
bar.setHeight(1.5)
bar.setTextFormat(fmt)
bar.setBackgroundEnabled(True)
bar.setBackgroundColor(QColor(255, 255, 255, 220))
layout.addLayoutItem(bar)
bar.applyDefaultSize(QgsUnitTypes.DistanceMeters)
bar.setSegmentSizeMode(QgsScaleBarSettings.SegmentSizeFitWidth)
bar.setMinimumBarWidth(18)
bar.setMaximumBarWidth(36)
bar.attemptMove(QgsLayoutPoint(13, 287 - 12, MM))
bar.setId('Scale bar')

north = QgsLayoutItemPicture(layout)
arrow = QgsApplication.svgPaths()[0].rstrip('/') + '/arrows/NorthArrow_02.svg'
north.setPicturePath(arrow if os.path.exists(arrow) else ':/images/north_arrows/layout_default_north_arrow.svg')
north.setLinkedMap(plan)
layout.addLayoutItem(north)
north.attemptMove(QgsLayoutPoint(10 + PLAN_W - 11, PLAN_Y + 2, MM))
north.attemptResize(QgsLayoutSize(9, 12, MM))
north.setId('North arrow')

# ---- Harris matrix of the sheet's intervention, drawn by the database as a picture
label(MX_X, PLAN_Y - 5.5, MX_W, 5,
      "[% 'HARRIS MATRIX' || CASE WHEN coalesce(\"context_intervention\", '') = '' THEN '  —  this context' "
      "ELSE '  —  intervention ' || \"context_intervention\" END || '  (latest at top)' %]", fmt,
      name='Harris matrix title', margin=0)
rect(MX_X, PLAN_Y, MX_W, FOOT_H, stroke=0.35, name='Harris matrix border')
matrix = QgsLayoutItemPicture(layout)
matrix.dataDefinedProperties().setProperty(QgsLayoutObject.PictureSource, QgsProperty.fromExpression('"context_matrix_svg"'))
matrix.setResizeMode(QgsLayoutItemPicture.Zoom)   # fit the box, keeping its shape
layout.addLayoutItem(matrix)
matrix.attemptMove(QgsLayoutPoint(MX_X + 1.5, PLAN_Y + 1.5, MM))
matrix.attemptResize(QgsLayoutSize(MX_W - 3, FOOT_H - 3, MM))
hide(matrix, "coalesce(\"context_matrix_svg\", '') = ''")
matrix.setId('Harris matrix')

# No location yet: blank the plan (the atlas would otherwise keep the last sheet's view)
for item in (bar, north):
    hide(item, "coalesce(geom_to_wkt(@atlas_geometry), '') = ''")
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


def matrix_for(svg, me):
    """Python twin of gis.fw_matrix_for(): this context's box black, the rest white."""
    tok = next((t for t in re.findall(r'\{\{F( [^}]*)\}\}', svg) if (' %s ' % me) in t), None)
    if tok:
        svg = svg.replace('{{F%s}}' % tok, '#111').replace('{{T%s}}' % tok, '#fff')
    svg = re.sub(r'\{\{F[^}]*\}\}', '#fff', svg)
    svg = re.sub(r'\{\{T[^}]*\}\}', '#111', svg)
    svg = re.sub(r'\{\{O[^}]*\}\}', '#777', svg)
    return 'base64:' + base64.b64encode(svg.encode('utf-8')).decode('ascii')


if test_dir:
    os.makedirs(test_dir, exist_ok=True)
    samples = [
        dict(site_code='ABC24', context_no='1003', context_type='Cut', context_trench='3', context_intervention='12',
             context_feature='105', context_shape_plan='sub-circular', context_sides='steep, concave', context_base_shape='concave',
             context_break_top='sharp', context_break_base='gradual', context_orientation='NE–SW', context_length_m=1.2,
             context_width=0.65, context_depth=0.32, context_excavation_method='Hand — 50%',
             context_relationships='CUTS 1002 (certain); is FILLED BY 1004 (certain); is FILLED BY 1005 (certain)',
             context_description='Sub-circular pit with steep concave sides and a concave base. ' * 9,
             context_interpretation='Pit', context_confidence='Certain', context_recorder='BT',
             context_record_date=QDate(2026, 12, 3)),
        dict(site_code='ABC24', context_no='1004', context_type='Fill', context_trench='3', context_intervention='12',
             context_colour='mid greyish brown', context_munsell='10YR 4/3', context_munsell_hex='#735c41',
             context_composition='Silty clay', context_compaction='Firm',
             context_inclusions='occasional sub-angular flint <20 mm, rare charcoal flecks',
             context_relationships='FILLS 1003 (certain); is BELOW 1005 (probable)',
             context_description='Single fill of pit [1003]. Homogeneous with a sharp lower boundary.',
             context_interpretation='Backfill of pit', context_confidence='Probable', context_small_finds='SF12 Copper alloy',
             context_bulk_finds='Pottery ×3; Animal bone ×5', context_interpretation_history='Natural silting (3/12/2026)',
             context_recorder='BT', context_record_date=QDate(2026, 12, 3), context_updated_by='BT', context_modelled_date='AD 270–340',
             context_dating_evidence='Roman greyware and a coin of Tetricus', context_modelled_status='OUT OF DATE',
             context_updated_at=QDateTime(QDate(2026, 12, 3), QTime(14, 20))),
        dict(site_code='ABC24', context_no='1020', context_type='Skeleton', context_body_position='Supine extended',
             context_head_at='W', context_arms='both by sides', context_legs='extended',
             context_bones_present='skull, mandible, thoracic vertebrae, R humerus, L femur', context_bones_count=5,
             context_skel_completeness='25–50%', context_skel_preservation='Moderate', context_age_group='Adult',
             context_burial_evidence='coffin nails', context_relationships='is BELOW 1021; is ABOVE 1022'),
        dict(site_code='ABC24', context_no='1030', context_type='Layer', context_description='Not surveyed yet.'),
    ]
    # Made-up shapes (not a real site): a pit and its fill share a slot; the grave sits apart
    pit = 'POINT(400010 300010)'
    shapes = [QgsGeometry.fromWkt(pit).buffer(0.6, 12), QgsGeometry.fromWkt(pit).buffer(0.6, 12),
              QgsGeometry.fromWkt('POLYGON((400003 300002,400005 300002.4,400004.7 300003.2,400002.7 300002.8,400003 300002))'),
              QgsGeometry()]
    mx = json.load(open(os.path.join(ROOT, 'tools', 'sheet-test-matrices.json'), encoding='utf-8'))
    for s, key in zip(samples, ['pit', 'pit', 'skeleton', 'lone']):
        s['context_matrix_svg'] = matrix_for(mx[key], s['context_no'])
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
