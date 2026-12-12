# OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
"""Build the QGIS print layouts for sample sheets and registers:

    qgis/sample-sheet-a4.qpt     one A4 sample sheet per sample (atlas over gis.sample_sheets)
    qgis/register-<name>.qpt     A4 landscape registers, one run per site (atlas over gis.register_sites)

Like the context sheet (tools/make-sheet-layout.py) they are built from ordinary layout items, so
they print in QGIS 3.30+ and QGIS 4. The data comes from supabase/print-views.sql.
Also writes supabase/sample-sheets-style.sql: the style that outlines this sheet's sample in red.

Needs QGIS's Python (PyQGIS). Run from the repo root:
    python3 tools/make-print-layouts.py              # writes the templates
    python3 tools/make-print-layouts.py --test DIR   # also exports sample PDFs to DIR
On a headless machine, prefix with: xvfb-run -a
"""
import os
import re
import sys

from qgis.core import (QgsApplication, QgsProject, QgsVectorLayer, QgsFeature, QgsPrintLayout, QgsGeometry,
                       QgsLayoutItemPage, QgsLayoutPoint, QgsLayoutSize, QgsUnitTypes, QgsScaleBarSettings,
                       QgsLayoutExporter, QgsReadWriteContext, QgsLayoutItemMap, QgsLayoutItemScaleBar,
                       QgsLayoutItemPicture, QgsLayoutItemLabel, QgsLayoutMeasurement, QgsRuleBasedRenderer,
                       QgsFillSymbol, QgsCoordinateReferenceSystem, QgsTextFormat, QgsLayoutObject, QgsProperty,
                       QgsRectangle, QgsMapLayer, QgsLayoutItemShape, QgsPalLayerSettings,
                       QgsLayoutItemAttributeTable, QgsLayoutFrame, QgsLayoutTableColumn, QgsLayoutTable,
                       QgsLayoutMultiFrame)
from qgis.PyQt.QtCore import Qt, QDate, QDateTime, QTime
from qgis.PyQt.QtGui import QColor, QFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MM = QgsUnitTypes.LayoutMillimeters
INK, SEC = '17,17,17', '233,235,239'
BLACK, LABEL, VALUE = QColor('#111111'), QColor('#555555'), QColor('#14306e')
test_dir = sys.argv[sys.argv.index('--test') + 1] if '--test' in sys.argv else None
if test_dir:
    os.makedirs(test_dir, exist_ok=True)

app = QgsApplication([], True)
app.initQgis()
project = QgsProject.instance()
project.setCrs(QgsCoordinateReferenceSystem('EPSG:27700'))


def memory_layer(name, fields, geom='None'):
    """A stand-in for a database view with the same columns, so the layout has something to point at."""
    spec = '&'.join('field=' + re.sub(r':string$', ':string(0)', f) for f in fields.split(','))
    uri = (geom + '?crs=EPSG:27700&' if geom != 'None' else 'None?') + spec
    lyr = QgsVectorLayer(uri, name, 'memory')
    assert lyr.isValid(), name
    project.addMapLayer(lyr)
    return lyr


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


class Sheet:
    """Building blocks for one layout: boxes, captions and values, laid out on six columns."""

    def __init__(self, layout, x0=10, width=190):
        self.layout, self.x0, self.w, self.u = layout, x0, width, width / 6

    def rect(self, x, y, w, h, fill=None, stroke=0.25, name=None):
        r = QgsLayoutItemShape(self.layout)
        r.setShapeType(QgsLayoutItemShape.Rectangle)
        r.setSymbol(QgsFillSymbol.createSimple({'color': fill or '255,255,255,0', 'style': 'solid' if fill else 'no',
                                                'outline_color': INK, 'outline_width': str(stroke),
                                                'outline_style': 'solid' if stroke else 'no'}))
        self.layout.addLayoutItem(r)
        r.attemptMove(QgsLayoutPoint(x, y, MM))
        r.attemptResize(QgsLayoutSize(w, h, MM))
        if name:
            r.setId(name)
        return r

    def label(self, x, y, w, h, text, fmt, name=None, halign=Qt.AlignLeft, valign=Qt.AlignTop, margin=0.8):
        lab = QgsLayoutItemLabel(self.layout)
        lab.setText(text)
        lab.setTextFormat(fmt)
        lab.setHAlign(halign)
        lab.setVAlign(valign)
        lab.setMarginX(margin)
        lab.setMarginY(0.4)
        self.layout.addLayoutItem(lab)
        lab.attemptMove(QgsLayoutPoint(x, y, MM))
        lab.attemptResize(QgsLayoutSize(w, h, MM))
        if name:
            lab.setId(name)
        return lab

    @staticmethod
    def shrink_expr(raw, w, h, sizes):
        """A font size that lets the text fit a w x h mm box, roughly (Arial is about half an em wide)."""
        n = "length(coalesce(%s, ''))" % raw
        cases = []
        for pt in sizes[:-1]:
            em = pt * 0.3528
            per_line = max(1, int((w - 2) / (em * 0.5)))
            rows = max(1, int(h / (em * 1.22)))
            cases.append('WHEN %s <= %d THEN %s' % (n, int(per_line * rows * 0.85), pt))
        return 'CASE %s ELSE %s END' % (' '.join(cases), sizes[-1])

    def cell(self, col, y, span, h, caption, field=None, expr=None, size=9, name=None, fmt=None):
        """One box: a border, a small grey caption, and the value of `field` (or the [% %] text `expr`).
        A dash marks an empty box, as on paper; a box with neither is left blank to fill in by hand."""
        name = name or caption or field
        x, w = self.x0 + col * self.u, span * self.u
        items = [self.rect(x, y, w, h, name=name + ' box')]
        top = 0.6
        if caption:
            items.append(self.label(x, y + 0.2, w, 3, caption if caption.startswith('[%') else caption.upper(),
                                    text_format(5.5, LABEL, True), name + ' caption'))
            top = 3.2
        vh = h - top - 0.3
        if field:
            raw = 'to_string("%s")' % field
            expr = "[% coalesce(nullif(" + raw + ", ''), '–') %]"
            fmt = text_format(size, VALUE, shrink=self.shrink_expr(raw, w, vh, (size, 8, 7, 6, 5.5, 5)))
        if expr:
            items.append(self.label(x, y + top, w, vh, expr, fmt or text_format(size, VALUE), name + ' value'))
        group = self.layout.groupItems(items)
        group.setId(name)
        return group

    def section(self, y, title, name=None):
        name = name or title.capitalize()
        group = self.layout.groupItems([
            self.rect(self.x0, y, self.w, 4.5, fill=SEC, name=name + ' band'),
            self.label(self.x0, y, self.w, 4.5, title, text_format(7, BLACK, True), name + ' title', valign=Qt.AlignVCenter)])
        group.setId('Section: ' + name)
        return y + 4.5

    def title(self, y, h, text, subtitle, span=4):
        self.layout.groupItems([
            self.rect(self.x0, y, span * self.u, h, fill=INK, name='Title band'),
            self.label(self.x0 + 1, y + 1.2, span * self.u - 2, 6, text, text_format(12, QColor('white'), True), name='Title text'),
            self.label(self.x0 + 1, y + h - 6.5, span * self.u - 2, 5, subtitle, text_format(7, QColor('#cccccc')),
                       name='Subtitle')]).setId('Title')


def ticks(options, field):
    """'■ Bulk  □ Monolith …', the paper sheet's tick boxes, with the recorded one filled in."""
    return ("[% array_to_string(array_foreach(array(" + ', '.join("'%s'" % o for o in options) + "), "
            "if(@element = \"" + field + "\", '■', '□') || char(160) || @element), '   ') %]")


def point_atlas_to(qpt_path, layer_name, kind):
    """Point the saved template's atlas (and tables) at the database layers by name, so QGIS finds them
    in a project that has them, instead of this script's stand-in layers."""
    qpt = open(qpt_path, encoding='utf-8').read()
    if kind == 'atlas':
        qpt = re.sub(r'(<Atlas [^>]*?)coverageLayer="[^"]*"', r'\1coverageLayer=""', qpt)
        qpt = re.sub(r'coverageLayerSource="[^"]*"', 'coverageLayerSource=""', qpt)
        qpt = re.sub(r'coverageLayerProvider="[^"]*"', 'coverageLayerProvider="postgres"', qpt)
        qpt = re.sub(r'coverageLayerName="[^"]*"', 'coverageLayerName="%s"' % layer_name, qpt)
    else:
        qpt = re.sub(r'vectorLayer="[^"]*"', 'vectorLayer=""', qpt)
        qpt = re.sub(r'vectorLayerSource="[^"]*"', 'vectorLayerSource=""', qpt)
        qpt = re.sub(r'vectorLayerProvider="[^"]*"', 'vectorLayerProvider="postgres"', qpt)
        qpt = re.sub(r'vectorLayerName="[^"]*"', 'vectorLayerName="%s"' % layer_name, qpt)
    open(qpt_path, 'w', encoding='utf-8').write(qpt)


def export(layout, name):
    if not test_dir:
        return
    settings = QgsLayoutExporter.PdfExportSettings()
    settings.dpi = 200
    res, err = QgsLayoutExporter.exportToPdf(layout.atlas(), os.path.join(test_dir, name), settings)
    print('test PDF', name, 'ok' if res == QgsLayoutExporter.Success else 'FAILED %s %s' % (res, err))


# =====================================================================================
# Sample sheets: one A4 page per sample
# =====================================================================================
SAMPLE_FIELDS = ('fid:integer,site_code:string,sample_no:string,sample_context:string,sample_type:string,'
                 'sample_purpose:string,sample_volume:double,sample_containers:double,sample_percent_of_deposit:double,'
                 'sample_level_z:double,sample_description:string,sample_recorder:string,sample_record_date:date,'
                 'sample_updated_by:string,sample_updated_at:datetime,context_type:string,context_intervention:string,'
                 'context_feature:string,context_trench:string,context_description:string,context_interpretation:string,'
                 'context_dating_evidence:string,survey_easting:double,survey_northing:double,survey_height:double,'
                 'survey_bucket_count:integer,located_by:string')
samples = memory_layer('sample_sheets', SAMPLE_FIELDS, 'MultiPolygon')
root = QgsRuleBasedRenderer.Rule(None)
root.appendChild(QgsRuleBasedRenderer.Rule(QgsFillSymbol.createSimple({
    'color': '214,40,40,60', 'outline_color': '214,40,40,255', 'outline_width': '0.6', 'outline_width_unit': 'MM'}),
    0, 0, '$id = @atlas_featureid', 'This sheet\'s sample'))
samples.setRenderer(QgsRuleBasedRenderer(root))
QML = os.path.join(ROOT, 'qgis', 'sample-sheets.qml')
samples.saveNamedStyle(QML, categories=QgsMapLayer.Symbology | QgsMapLayer.Rendering)

layout = QgsPrintLayout(project)
layout.initializeDefaults()
layout.pageCollection().page(0).setPageSize('A4', QgsLayoutItemPage.Portrait)
layout.setName('Sample sheets (A4)')
s = Sheet(layout)
X0, W = s.x0, s.w

y = 10
s.title(y, 14, 'SAMPLE RECORD SHEET', 'OpenTrowel · printed from the app record')
s.cell(4, y, 1, 14, 'Site code', 'site_code', size=10)
s.cell(5, y, 1, 14, 'Sample no.', expr='[% "sample_no" %]', size=18)
y += 14

CTX = ("[% CASE WHEN coalesce(\"sample_context\", '') = '' THEN '–' "
       "WHEN \"context_type\" = 'Cut' THEN '[' || \"sample_context\" || ']' "
       "WHEN \"context_type\" IS NOT NULL THEN '(' || \"sample_context\" || ')' ELSE \"sample_context\" END %]")
s.cell(0, y, 1, 10, 'Context', expr=CTX, size=11)
s.cell(1, y, 1, 10, 'Intervention', 'context_intervention')
s.cell(2, y, 1, 10, 'Feature', 'context_feature')
s.cell(3, y, 1, 10, 'Trench', 'context_trench')
s.cell(4, y, 2, 10, 'Context type', 'context_type')
y += 10

y = s.section(y, 'THE SAMPLE')
s.cell(0, y, 6, 9, 'Sample type', expr=ticks(['Bulk (environmental)', 'Monolith', 'Kubiena', 'Spot', 'Radiocarbon', 'OSL',
                                               'Archaeomagnetic', 'Other'], 'sample_type'), size=7)
y += 9
s.cell(0, y, 3, 10, 'Purpose', 'sample_purpose')
s.cell(3, y, 1, 10, 'Volume (litres)', 'sample_volume')
s.cell(4, y, 1, 10, 'Buckets / tubs', 'sample_containers')
s.cell(5, y, 1, 10, '% of deposit', 'sample_percent_of_deposit')
y += 10
s.cell(0, y, 6, 26, 'Description', 'sample_description', name='Sample description')
y += 26

y = s.section(y, 'WHERE IT WAS TAKEN')
s.cell(0, y, 1, 9, 'Level (m OD)', 'sample_level_z')
s.cell(1, y, 1, 9, 'Surveyed easting', expr="[% coalesce(format_number(\"survey_easting\", 2), '–') %]")
s.cell(2, y, 1, 9, 'Surveyed northing', expr="[% coalesce(format_number(\"survey_northing\", 2), '–') %]")
s.cell(3, y, 1, 9, 'Surveyed height', expr="[% coalesce(format_number(\"survey_height\", 2), '–') %]")
s.cell(4, y, 2, 9, 'Tubs counted by the surveyor', 'survey_bucket_count')
y += 9

y = s.section(y, 'THE DEPOSIT (FROM THE CONTEXT RECORD)', 'Deposit')
s.cell(0, y, 6, 22, 'Context description', 'context_description')
y += 22
s.cell(0, y, 3, 11, 'Interpretation', 'context_interpretation')
s.cell(3, y, 3, 11, 'Dating evidence', 'context_dating_evidence')
y += 11

y = s.section(y, 'PROCESSING (FILL IN BY HAND)', 'Processing')
for i, cap in enumerate(['Date processed', 'Processed by', 'Volume processed (L)', 'Flot volume (ml)', 'Residue sorted by',
                         'Sent to']):
    s.cell(i, y, 1, 10, cap)
y += 10
s.cell(0, y, 6, 12, 'Processing notes')
y += 12
s.cell(0, y, 3, 8, 'Recorded by', 'sample_recorder')
s.cell(3, y, 3, 8, 'Date recorded', expr="[% coalesce(format_date(\"sample_record_date\", 'dd/MM/yyyy'), '–') %]")
y += 8
s.rect(X0, 10, W, y - 10, stroke=0.6, name='Sheet border')
s.label(X0, y + 0.3, W, 4, "[% CASE WHEN \"sample_updated_by\" IS NULL AND \"sample_updated_at\" IS NULL "
        "THEN 'Printed from the app record. Edit the record in the app, not here.' "
        "ELSE 'Last edited in the app' || coalesce(' by ' || \"sample_updated_by\", '') || "
        "coalesce(' on ' || format_date(\"sample_updated_at\", 'dd/MM/yyyy HH:mm'), '') || "
        "'. Edit the record in the app, not here.' END %]", text_format(6.5, LABEL), name='Last edited', margin=0)
y += 6

PLAN_Y = y + 5.5
PLAN_H = 287 - PLAN_Y
assert PLAN_H > 35, 'no room for the plan: %.1f mm' % PLAN_H
fmt = text_format(9)
s.label(X0, PLAN_Y - 5.5, W, 5,
        "[% 'LOCATION PLAN' || CASE WHEN coalesce(geom_to_wkt(@atlas_geometry), '') = '' THEN '  —  not located yet' "
        "ELSE '   E ' || round(x(centroid(@atlas_geometry))) || '  N ' || round(y(centroid(@atlas_geometry))) || "
        "'  (BNG)  ·  placed by ' || coalesce(\"located_by\", '?') END %]", fmt, name='Location plan title', margin=0)
plan = QgsLayoutItemMap(layout)
plan.setExtent(QgsRectangle(400000, 300000, 400000 + W, 300000 + PLAN_H))
plan.setFrameEnabled(True)
plan.setFrameStrokeWidth(QgsLayoutMeasurement(0.35, MM))
plan.setCrs(QgsCoordinateReferenceSystem('EPSG:27700'))
plan.setAtlasDriven(True)
plan.setAtlasScalingMode(QgsLayoutItemMap.Auto)
plan.setAtlasMargin(6.0)      # the sample's 1 m square is small: show plenty round it
plan.setId('Location plan')
layout.addLayoutItem(plan)
plan.attemptMove(QgsLayoutPoint(X0, PLAN_Y, MM))
plan.attemptResize(QgsLayoutSize(W, PLAN_H, MM))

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
bar.setMaximumBarWidth(40)
bar.attemptMove(QgsLayoutPoint(X0 + 3, 287 - 12, MM))
bar.setId('Scale bar')

north = QgsLayoutItemPicture(layout)
arrow = QgsApplication.svgPaths()[0].rstrip('/') + '/arrows/NorthArrow_02.svg'
north.setPicturePath(arrow if os.path.exists(arrow) else ':/images/north_arrows/layout_default_north_arrow.svg')
north.setLinkedMap(plan)
layout.addLayoutItem(north)
north.attemptMove(QgsLayoutPoint(X0 + W - 11, PLAN_Y + 2, MM))
north.attemptResize(QgsLayoutSize(9, 12, MM))
north.setId('North arrow')
for item in (bar, north):
    item.dataDefinedProperties().setProperty(QgsLayoutObject.ExcludeFromExports,
                                             QgsProperty.fromExpression("coalesce(geom_to_wkt(@atlas_geometry), '') = ''"))
plan.dataDefinedProperties().setProperty(QgsLayoutObject.MapLayers,
    QgsProperty.fromExpression("CASE WHEN coalesce(geom_to_wkt(@atlas_geometry), '') = '' THEN '-' END"))

atlas = layout.atlas()
atlas.setCoverageLayer(samples)
atlas.setEnabled(True)
atlas.setHideCoverage(False)
atlas.setSortFeatures(True)
atlas.setSortExpression('"fid"')
atlas.setPageNameExpression('"site_code" || \' \' || "sample_no"')
atlas.setFilenameExpression('\'sample_sheet_\' || "site_code" || \'_\' || "sample_no"')

if test_dir:
    f1 = QgsFeature(samples.fields())
    for k, v in dict(fid=1, site_code='ABC24', sample_no='S1', sample_context='1004', sample_type='Bulk (environmental)',
                     sample_purpose='Charred plant remains', sample_volume=40, sample_containers=4,
                     sample_percent_of_deposit=50, sample_level_z=101.23, sample_description='Taken from the lower half of the fill. ' * 3,
                     sample_recorder='BT', sample_record_date=QDate(2026, 12, 3), context_type='Fill', context_intervention='12',
                     context_feature='105', context_trench='3', context_description='Mid greyish brown silty clay. ' * 4,
                     context_interpretation='Backfill of pit', context_dating_evidence='Pottery', survey_easting=400010.12,
                     survey_northing=300010.4, survey_height=101.2, survey_bucket_count=4, located_by='surveyed sample point',
                     sample_updated_by='BT', sample_updated_at=QDateTime(QDate(2026, 12, 3), QTime(15, 2))).items():
        f1[k] = v
    f1.setGeometry(QgsGeometry.fromWkt('POINT(400010 300010)').buffer(0.5, 1))
    f2 = QgsFeature(samples.fields())
    for k, v in dict(fid=2, site_code='ABC24', sample_no='S2', sample_type='Radiocarbon').items():
        f2[k] = v
    samples.dataProvider().addFeatures([f1, f2])
    samples.updateExtents()
    bg = QgsVectorLayer('Polygon?crs=EPSG:27700', 'excavated_slots (sample)', 'memory')
    bg.renderer().setSymbol(QgsFillSymbol.createSimple({'color': '200,200,200,120', 'outline_color': '90,90,90'}))
    g = QgsFeature()
    g.setGeometry(QgsGeometry.fromWkt('POINT(400010 300010)').buffer(1.2, 12))
    bg.dataProvider().addFeatures([g])
    project.addMapLayer(bg)
    plan.setLayers([samples, bg])
    export(layout, 'sample-sheets-sample.pdf')
    plan.setLayers([])

OUT = os.path.join(ROOT, 'qgis', 'sample-sheet-a4.qpt')
layout.saveAsTemplate(OUT, QgsReadWriteContext())
point_atlas_to(OUT, 'sample_sheets', 'atlas')
print('wrote', os.path.relpath(OUT, ROOT))

qml = re.sub(r'<!DOCTYPE[^>]*>\s*', '', open(QML, encoding='utf-8').read())
assert '$qml$' not in qml
SQL = os.path.join(ROOT, 'supabase', 'sample-sheets-style.sql')
open(SQL, 'w', encoding='utf-8').write(
    '-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)\n'
    '-- sample-sheets-style.sql: default QGIS style for gis.sample_sheets. On each printed sheet\'s\n'
    '-- location plan it outlines only that sheet\'s sample in red. GENERATED by tools/make-print-layouts.py.\n'
    'delete from public.layer_styles where f_table_schema = \'gis\' and f_table_name = \'sample_sheets\';\n'
    'insert into public.layer_styles (f_table_catalog, f_table_schema, f_table_name, f_geometry_column, stylename,\n'
    '  styleqml, useasdefault, description, type)\n'
    "values (current_database(), 'gis', 'sample_sheets', 'geom', 'sample_sheets', $qml$" + qml + "$qml$::xml, true,\n"
    "  'Outlines the current atlas sheet''s sample only (A4 sample sheets)', 'MultiPolygon');\n")
print('wrote', os.path.relpath(SQL, ROOT))

# =====================================================================================
# Registers: A4 landscape, one run of pages per site
# =====================================================================================
sites = memory_layer('register_sites', 'fid:integer,site_code:string,site_name:string,contexts:integer,small_finds:integer,samples:integer')
YN = "CASE WHEN \"{0}\" THEN 'Y' WHEN NOT \"{0}\" THEN 'N' END"
DATE = "format_date(\"record_date\", 'dd/MM/yy')"
# name, title, view columns, [(heading, expression, width mm; 0 = share what is left)]
REGISTERS = [
    ('contexts', 'CONTEXT REGISTER',
     'fid:integer,site_code:string,context_no:string,context_type:string,trench:string,area:string,intervention:string,'
     'feature:string,description:string,interpretation:string,recorder:string,record_date:date',
     [('Context', '"context_no"', 18), ('Type', '"context_type"', 18), ('Trench', '"trench"', 13), ('Area', '"area"', 12),
      ('Int.', '"intervention"', 12), ('Feature', '"feature"', 14), ('Description', '"description"', 0),
      ('Interpretation', '"interpretation"', 55), ('By', '"recorder"', 11), ('Date', DATE, 15)]),
    ('interventions', 'INTERVENTION REGISTER',
     'fid:integer,site_code:string,intervention_no:string,intervention_type:string,feature:string,trench:string,'
     'percent_excavated:double,orientation:string,contexts:string,description:string,recorder:string,record_date:date',
     [('Int.', '"intervention_no"', 13), ('Type', '"intervention_type"', 24), ('Feature', '"feature"', 15),
      ('Trench', '"trench"', 13), ('% dug', '"percent_excavated"', 12), ('Orient.', '"orientation"', 14),
      ('Contexts', '"contexts"', 50), ('Description', '"description"', 0), ('By', '"recorder"', 11), ('Date', DATE, 15)]),
    ('features', 'FEATURE REGISTER',
     'fid:integer,site_code:string,feature_no:string,feature_type:string,trench:string,period:string,interpretation:string,'
     'description:string,recorder:string,record_date:date',
     [('Feature', '"feature_no"', 16), ('Type', '"feature_type"', 25), ('Trench', '"trench"', 14), ('Period', '"period"', 25),
      ('Interpretation', '"interpretation"', 55), ('Description', '"description"', 0), ('By', '"recorder"', 11), ('Date', DATE, 15)]),
    ('trenches', 'TRENCH REGISTER',
     'fid:integer,site_code:string,trench_no:string,trench_type:string,purpose:string,length_m:double,width:double,'
     'depth_max:double,orientation:string,archaeology_present:boolean,backfilled:boolean,date_opened:date,recorder:string,'
     'record_date:date',
     [('Trench', '"trench_no"', 15), ('Type', '"trench_type"', 22), ('Purpose', '"purpose"', 0), ('Length (m)', '"length_m"', 17),
      ('Width (m)', '"width"', 16), ('Max depth (m)', '"depth_max"', 20), ('Orient.', '"orientation"', 15),
      ('Archaeology', YN.format('archaeology_present'), 20), ('Backfilled', YN.format('backfilled'), 18),
      ('Opened', "format_date(\"date_opened\", 'dd/MM/yy')", 15), ('By', '"recorder"', 11), ('Date', DATE, 15)]),
    ('small-finds', 'SMALL FINDS REGISTER',
     'fid:integer,site_code:string,find_no:string,context:string,material:string,object_type:string,count:double,'
     'period:string,bagged:boolean,description:string,recorder:string,record_date:date',
     [('SF', '"find_no"', 14), ('Context', '"context"', 16), ('Material', '"material"', 24), ('Object', '"object_type"', 28),
      ('Count', '"count"', 12), ('Period', '"period"', 24), ('Bagged', YN.format('bagged'), 13),
      ('Description', '"description"', 0), ('By', '"recorder"', 11), ('Date', DATE, 15)]),
    ('bulk-finds', 'BULK FINDS REGISTER',
     'fid:integer,site_code:string,context:string,intervention:string,material:string,count:double,weight_g:double,'
     'period:string,bagged:boolean,description:string,recorder:string,record_date:date',
     [('Context', '"context"', 16), ('Int.', '"intervention"', 13), ('Material', '"material"', 26), ('Count', '"count"', 13),
      ('Weight (g)', '"weight_g"', 17), ('Period', '"period"', 26), ('Bagged', YN.format('bagged'), 13),
      ('Description', '"description"', 0), ('By', '"recorder"', 11), ('Date', DATE, 15)]),
    ('samples', 'SAMPLE REGISTER',
     'fid:integer,site_code:string,sample_no:string,context:string,sample_type:string,purpose:string,volume_l:double,'
     'containers:double,percent_of_deposit:double,level_z:double,description:string,recorder:string,record_date:date',
     [('Sample', '"sample_no"', 14), ('Context', '"context"', 16), ('Type', '"sample_type"', 30), ('Purpose', '"purpose"', 38),
      ('Litres', '"volume_l"', 12), ('Tubs', '"containers"', 11), ('% dep.', '"percent_of_deposit"', 12),
      ('Level (m OD)', '"level_z"', 19), ('Description', '"description"', 0), ('By', '"recorder"', 11), ('Date', DATE, 15)]),
    ('drawings', 'DRAWING REGISTER',
     'fid:integer,site_code:string,drawing_no:string,drawing_type:string,scale:string,sheet:string,contexts:string,'
     'description:string,recorder:string,record_date:date',
     [('Drawing', '"drawing_no"', 16), ('Type', '"drawing_type"', 20), ('Scale', '"scale"', 13), ('Sheet', '"sheet"', 13),
      ('Contexts', '"contexts"', 50), ('Description', '"description"', 0), ('By', '"recorder"', 11), ('Date', DATE, 15)]),
    ('photos', 'PHOTO REGISTER',
     'fid:integer,site_code:string,camera:string,jpeg_no:string,subject:string,contexts:string,facing:string,scales:string,'
     'recorder:string,record_date:date',
     [('Camera', '"camera"', 14), ('JPEG no.', '"jpeg_no"', 17), ('Subject', '"subject"', 0), ('Contexts', '"contexts"', 50),
      ('Facing', '"facing"', 14), ('Scales', '"scales"', 30), ('By', '"recorder"', 11), ('Date', DATE, 15)]),
]

if test_dir:
    fs = []
    for i, (code, name) in enumerate([('ABC24', 'Sample site'), ('XYZ25', 'Empty site')], 1):
        f = QgsFeature(sites.fields())
        f['fid'], f['site_code'], f['site_name'] = i, code, name
        fs.append(f)
    sites.dataProvider().addFeatures(fs)

PW, PH = 297, 210
for key, title, fields, columns in REGISTERS:
    view = 'register_' + key.replace('-', '_')
    lyr = memory_layer(view, fields)
    layout = QgsPrintLayout(project)
    layout.initializeDefaults()
    layout.pageCollection().page(0).setPageSize('A4', QgsLayoutItemPage.Landscape)
    layout.setName(title.capitalize().replace('register', 'register (A4)'))
    s = Sheet(layout, 10, PW - 20)
    s.title(10, 14, title, 'OpenTrowel · printed from the app records', span=3)
    s.cell(3, 10, 1, 14, 'Site code', 'site_code', size=12)
    s.cell(4, 10, 2, 14, 'Site', expr="[% coalesce(\"site_name\", '') %]", size=10)
    s.label(10, PH - 9, PW - 20, 4, "[% 'Printed ' || format_date(now(), 'dd/MM/yyyy') || '. Edit the records in the app, not here.' %]",
            text_format(6.5, LABEL), name='Printed note', margin=0)

    table = QgsLayoutItemAttributeTable.create(layout)
    layout.addMultiFrame(table)
    table.setVectorLayer(lyr)
    cols = []
    fixed = sum(w for _, _, w in columns)
    share = [w for _, _, w in columns].count(0)
    for heading, expr, w in columns:
        c = QgsLayoutTableColumn(heading)
        c.setAttribute(expr)
        c.setWidth(w if w else max(30, (PW - 20 - fixed - 2 * len(columns)) / share))
        cols.append(c)
    table.setColumns(cols)
    srt = QgsLayoutTableColumn()
    srt.setAttribute('"fid"')
    srt.setSortOrder(Qt.AscendingOrder)
    table.setSortColumns([srt])
    table.setFilterFeatures(True)
    table.setFeatureFilter("\"site_code\" = attribute(@atlas_feature, 'site_code')")
    table.setMaximumNumberOfFeatures(100000)
    table.setWrapBehavior(QgsLayoutTable.WrapText)
    table.setHeaderMode(QgsLayoutTable.AllFrames)
    table.setHeaderTextFormat(text_format(7, BLACK, True))
    table.setContentTextFormat(text_format(7.5))
    table.setCellMargin(0.8)
    table.setGridStrokeWidth(0.2)
    table.setBackgroundColor(QColor('white'))
    table.setEmptyTableBehavior(QgsLayoutTable.ShowMessage)
    table.setEmptyTableMessage('No records on this site yet.')
    table.setResizeMode(QgsLayoutMultiFrame.ExtendToNextPage)
    frame = QgsLayoutFrame(layout, table)
    frame.attemptMove(QgsLayoutPoint(10, 28, MM))
    frame.attemptResize(QgsLayoutSize(PW - 20, PH - 28 - 11, MM))
    frame.setId('Register table')
    table.addFrame(frame)

    atlas = layout.atlas()
    atlas.setCoverageLayer(sites)
    atlas.setEnabled(True)
    atlas.setSortFeatures(True)
    atlas.setSortExpression('"site_code"')
    atlas.setPageNameExpression('"site_code"')
    atlas.setFilenameExpression("'%s_' || \"site_code\"" % view.replace('register_', 'register_'))

    if test_dir and key in ('contexts', 'photos'):
        rows = []
        for i in range(1, 46 if key == 'contexts' else 4):
            f = QgsFeature(lyr.fields())
            f['fid'], f['site_code'] = i, 'ABC24'
            if key == 'contexts':
                f['context_no'] = '[%d]' % (1000 + i) if i % 3 == 1 else '(%d)' % (1000 + i)
                f['context_type'] = 'Cut' if i % 3 == 1 else 'Fill'
                f['trench'], f['intervention'] = '3', str(10 + i // 3)
                f['description'] = 'Mid greyish brown silty clay with occasional flint. ' * (1 + i % 3)
                f['interpretation'] = 'Pit' if i % 3 == 1 else 'Backfill of pit'
                f['recorder'], f['record_date'] = 'BT', QDate(2026, 12, 3)
            else:
                f['camera'], f['jpeg_no'], f['subject'] = '1', str(4510 + i), 'N-facing section of pit [1003]'
                f['contexts'], f['facing'], f['scales'] = '1003, 1004', 'N', '1 × 1 m'
            rows.append(f)
        lyr.dataProvider().addFeatures(rows)
        export(layout, view + '-sample.pdf')

    out = os.path.join(ROOT, 'qgis', 'register-%s.qpt' % key)
    layout.saveAsTemplate(out, QgsReadWriteContext())
    point_atlas_to(out, 'register_sites', 'atlas')
    point_atlas_to(out, view, 'table')
    print('wrote', os.path.relpath(out, ROOT))

app.exitQgis()
