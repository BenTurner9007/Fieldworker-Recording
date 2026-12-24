# OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
"""Builds supabase/hachures.sql (the gis.hachures line layer and its QGIS style) and supabase/slope-hachures.sql
(hachures worked out from the break of slope lines; its SQL is in tools/slope-hachures.in.sql).

    python3 tools/make-hachures.py                  write both files
    python3 tools/make-hachures.py --test OUTDIR    also (needs PyQGIS and node) check that QGIS and
                                                    js/hachures.js make the same shapes, and save a picture

The table of types and the geometry match js/hachures.js: change both together.
"""
import json, os, subprocess, sys
from xml.sax.saxutils import quoteattr

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# name: row?, head, wide, len, gap, alt, open (see js/hachures.js)
TYPES = [
    ('Single hachure', dict(head=.3, wide=.1)),
    ('Single hachure (steep)', dict(head=1, wide=.12)),
    ('Single hachure (uncertain)', dict(head=.3, wide=.1, open=1)),
    ('Row: steep slope', dict(row=1, head=1, wide=.16, len=.25, gap=.45)),
    ('Row: moderate slope', dict(row=1, head=.3, wide=.1, len=.4, gap=.45)),
    ('Row: gentle slope', dict(row=1, head=.22, wide=.07, len=.7, gap=.4, alt=.6)),
    ('Row: uncertain slope', dict(row=1, head=.3, wide=.1, len=.4, gap=.6, open=1)),
]
# gis.slope_hachures: every part of the shape is one hachure, its points in order: the triangle's top edge along
# the outline, the triangle's tip, then the end of its tail if it has one (sizes: fw_slope_hachures in slope-hachures.in.sql)
SLOPES = [
    ('Steep slope', dict(tail=0)),
    ('Moderate slope', dict(tail=1)),
    ('Gentle slope', dict(tail=1)),
    ('Slope (no heights)', dict(tail=1, open=1)),
]
FLIP = 'coalesce("flip", false)'


def let(expr, **names):
    for k, v in reversed(list(names.items())):
        expr = f"with_variable('{k}', {v}, {expr})"
    return expr


def triangle(p, a, wide, head):
    left = f'project({p}, {wide}, {a} - pi()/2)'
    return f'make_polygon(make_line({left}, project({p}, {wide}, {a} + pi()/2), project({p}, {head}, {a}), {left}))'


def points(line, n):
    return f'array_foreach(generate_series(1, {n}), point_n({line}, @element))'


def expressions(t, multi=False):
    """(heads, tails or None) as QGIS geometry generator expressions."""
    if multi:
        names = dict(hg='geometry_n($geometry, @element)', hn='num_points(@hg)')
        each = lambda shape: f'collect_geometries(array_foreach(generate_series(1, num_geometries($geometry)), {let(shape, **names)}))'
        return (each(f"make_polygon(make_line(array_append({points('@hg', '@hn - 1' if t['tail'] else '@hn')}, start_point(@hg))))"),
                each('make_line(point_n(@hg, @hn - 1), point_n(@hg, @hn))') if t['tail'] else None)
    head, wide = t['head'], t['wide']
    if not t.get('row'):
        names = dict(hg=f'if({FLIP}, reverse($geometry), $geometry)',
                     hl='length(@hg)', p0='start_point(@hg)', nk=f'line_interpolate_point(@hg, @hl * {head})')
        heads = let(triangle('@p0', 'azimuth(@p0, @nk)', f'@hl * {wide}', 'distance(@p0, @nk)'), **names)
        tails = let(f'line_substring(@hg, @hl * {head}, @hl)', **names) if head < 1 else None
        return heads, tails
    names = dict(hs=f'if(coalesce("length_m", 0) > 0, "length_m", {t["len"]})', hl='length($geometry)',
                 hn=f'min(1000, max(1, floor(@hl / (@hs * {t["gap"]}) + 0.5)))', ht=f'if({FLIP}, -90, 90)')
    each = lambda shape: let('collect_geometries(array_foreach(generate_series(0, @hn - 1), ' + let(
        shape, hk='@element', hd='@hl * (@hk + 0.5) / @hn', hp='line_interpolate_point($geometry, @hd)',
        ha='radians(line_interpolate_angle($geometry, @hd) + @ht)') + '))', **names)
    # the triangle's top edge is a piece of the line itself, so it follows bends and corners
    heads = each(let(f'make_polygon(make_line(array_cat(@hr, array(project(@hp, @hs * {head}, @ha), @hr[0]))))',
                     he=f'line_substring($geometry, max(0, @hd - @hs * {wide}), min(@hl, @hd + @hs * {wide}))', hr=points('@he', 'num_points(@he)')))
    full = f'@hs * if(@hk % 2 = 1, {t["alt"]}, 1)' if t.get('alt') else '@hs'
    tails = each(f'make_line(project(@hp, @hs * {head}, @ha), project(@hp, {full}, @ha))') if head < 1 else None
    return heads, tails


INK = '17,24,39,255'
# type="QString" matters: without it QGIS reads the value as nothing and draws the plain line
opt = lambda **o: '<Option type="Map">' + ''.join(f'<Option type="QString" name="{k}" value={quoteattr(str(v))}/>' for k, v in o.items()) + '</Option>'


def line_layer(dashed=False):
    return ('<layer class="SimpleLine" enabled="1">' + opt(
        capstyle='round', joinstyle='round', line_color=INK, line_style='solid', line_width='0.18', line_width_unit='MM',
        **(dict(use_custom_dash=1, customdash='1;0.7', customdash_unit='MM') if dashed else {})) + '</layer>')


def fill_layer(open_):
    return ('<layer class="SimpleFill" enabled="1">' + opt(
        color=INK, style='no' if open_ else 'solid', joinstyle='round', outline_color=INK, outline_style='solid',
        outline_width='0.18', outline_width_unit='MM') + '</layer>')


def generator(kind, expr, name, inner):
    return ('<layer class="GeometryGenerator" enabled="1">' + opt(SymbolType=kind, geometryModifier=expr, units='MapUnit')
            + f'<symbol type="{kind.lower()}" name="{name}">{inner}</symbol></layer>')


def symbol(i, t, multi=False):
    layers = ''
    if t is None:
        layers = line_layer()
    else:
        heads, tails = expressions(t, multi)
        if t.get('row'):
            layers += line_layer(t.get('open'))
        if tails:
            layers += generator('Line', tails, f'@{i}@1', line_layer(t.get('open')))
        layers += generator('Fill', heads, f'@{i}@2', fill_layer(t.get('open')))
    return f'<symbol type="line" name="{i}" clip_to_extent="0">{layers}</symbol>'


def qml():
    names = [n for n, _ in TYPES]
    cats = ''.join(f'<category render="true" symbol="{i}" value={quoteattr(n)} label={quoteattr(n)}/>' for i, n in enumerate(names))
    cats += f'<category render="true" symbol="{len(names)}" value="" label="No type picked yet"/>'
    symbols = ''.join(symbol(i, t) for i, (_, t) in enumerate(TYPES)) + symbol(len(TYPES), None)
    values = ''.join(f'<Option type="Map"><Option type="QString" name={quoteattr(n)} value={quoteattr(n)}/></Option>' for n in names)
    site = "coalesce(array_first(overlay_intersects('site_boundary', \"site_code\")), @site_code)"
    fields = ['hachure_type', 'length_m', 'flip', 'notes']
    alias = {'hachure_type': 'Hachure type', 'length_m': 'Hachure length (m), rows only', 'flip': 'Flip (point the other way)', 'notes': 'Notes'}
    return f"""<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>
<qgis version="3.34.0" styleCategories="AllStyleCategories" labelsEnabled="0">
 <renderer-v2 type="categorizedSymbol" attr="hachure_type" symbollevels="0" enableorderby="0" forceraster="0" referencescale="-1">
  <categories>{cats}</categories>
  <symbols>{symbols}</symbols>
 </renderer-v2>
 <fieldConfiguration>
  <field name="hachure_type"><editWidget type="ValueMap"><config><Option type="Map"><Option name="map" type="List">{values}</Option></Option></config></editWidget></field>
  <field name="length_m"><editWidget type="TextEdit"><config><Option/></config></editWidget></field>
  <field name="flip"><editWidget type="CheckBox"><config><Option/></config></editWidget></field>
  <field name="notes"><editWidget type="TextEdit"><config><Option type="Map"><Option type="bool" name="IsMultiline" value="true"/></Option></config></editWidget></field>
 </fieldConfiguration>
 <aliases>{''.join(f'<alias field="{f}" name={quoteattr(alias[f])}/>' for f in fields)}</aliases>
 <defaults><default field="site_code" expression={quoteattr(site)} applyOnUpdate="1"/></defaults>
 <editorlayout>tablayout</editorlayout>
 <attributeEditorForm>{''.join(f'<attributeEditorField showLabel="1" name="{f}" index="-1"/>' for f in fields)}</attributeEditorForm>
 <reuseLastValue>{''.join(f'<field name="{f}" reuseLastValue="{int(f in ("hachure_type", "length_m"))}"/>' for f in fields)}</reuseLastValue>
 <layerGeometryType>1</layerGeometryType>
</qgis>"""


def slope_qml():
    cats = ''.join(f'<category render="true" symbol="{i}" value={quoteattr(n)} label={quoteattr(n)}/>' for i, (n, _) in enumerate(SLOPES))
    symbols = ''.join(symbol(i, t, True) for i, (_, t) in enumerate(SLOPES))
    alias = {'hachure_type': 'Slope', 'slope_deg': 'Angle (degrees)', 'height_m': 'Height, base to top (m)', 'width_m': 'Width on plan (m)', 'slope_no': 'Slope number', 'notes': 'Notes'}
    return f"""<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>
<qgis version="3.34.0" styleCategories="AllStyleCategories" labelsEnabled="0" readOnly="1">
 <renderer-v2 type="categorizedSymbol" attr="hachure_type" symbollevels="0" enableorderby="0" forceraster="0" referencescale="-1">
  <categories>{cats}</categories>
  <symbols>{symbols}</symbols>
 </renderer-v2>
 <aliases>{''.join(f'<alias field="{f}" name={quoteattr(a)}/>' for f, a in alias.items())}</aliases>
 <layerGeometryType>1</layerGeometryType>
</qgis>"""


def slope_sql():
    return open(f'{ROOT}/tools/slope-hachures.in.sql').read().replace('@@QML@@', slope_qml())


def sql():
    return f"""-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- Hachures: a line layer whose dropdown (hachure_type) decides how each line is drawn.
-- Built by tools/make-hachures.py (change that, not this). Run after gis-edit.sql, site-boundary.sql and
-- date-added.sql. Safe to run again: lines are kept, but the QGIS style is put back to this one.
--
--   Single …: the line is one hachure, drawn from the top of the slope down it
--   Row: …:   the line is the top of the slope; hachures are added along it, to the right of the way it was drawn
--
-- The app and the web map draw the same shapes: js/hachures.js.
-- To remove: drop table gis.hachures; delete from public.layer_styles where f_table_schema = 'gis' and f_table_name = 'hachures';

create table if not exists gis.hachures (
  fid bigint generated by default as identity primary key,
  site_code text,
  hachure_type text default 'Single hachure',
  length_m double precision check (length_m > 0),
  flip boolean default false,
  notes text,
  edited_by text,
  edited_at timestamptz,
  date_added date,
  geom extensions.geometry(LineString, 27700)
);
create index if not exists hachures_geom on gis.hachures using gist (geom);
create index if not exists hachures_site_code_idx on gis.hachures (site_code);

comment on table gis.hachures is 'Hachures showing slopes on the site plan: one line per hachure, or one line along the top of a slope with hachures added to it. The hachure_type dropdown sets how it is drawn.';
comment on column gis.hachures.hachure_type is 'How the line is drawn. Single: the line is one hachure, drawn from the top of the slope down. Row: the line is the top of the slope, with hachures along it to the right of the way it was drawn.';
comment on column gis.hachures.length_m is 'How long the hachures in a row are, in metres. Empty: the usual length for the type. Not used for single hachures.';
comment on column gis.hachures.flip is 'Yes: the hachures point the other way (a row to the left of the line; a single one from its other end).';
comment on column gis.hachures.date_added is 'The day this shape joined the site plan, for the timeline. Filled in for you; correct it if it is wrong.';

-- Names on edits, a number and a date for new lines, the site code from the boundary, and the QField login
drop trigger if exists fw_fill_fid on gis.hachures;
create trigger fw_fill_fid before insert on gis.hachures for each row execute function gis.fw_fill_fid();
drop trigger if exists fw_gis_stamp on gis.hachures;
create trigger fw_gis_stamp before insert or update on gis.hachures for each row execute function public.fw_gis_stamp();
drop trigger if exists fw_site_code_from_boundary on gis.hachures;
create trigger fw_site_code_from_boundary before insert or update on gis.hachures for each row execute function gis.fw_site_code_from_boundary();
drop trigger if exists fw_zz_date_added on gis.hachures;
create trigger fw_zz_date_added before insert or update on gis.hachures for each row execute function gis.fw_date_added();
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'qfield_editor') then
    grant select, insert, update, delete on gis.hachures to qfield_editor;
    execute format('grant usage, select on sequence %s to qfield_editor', pg_get_serial_sequence('gis.hachures', 'fid'));
  end if;
end $$;

-- The QGIS style: symbols, dropdown and form
delete from public.layer_styles where f_table_schema = 'gis' and f_table_name = 'hachures';
insert into public.layer_styles (f_table_catalog, f_table_schema, f_table_name, f_geometry_column, stylename, styleqml, stylesld, useasdefault, description, owner, update_time, type)
values (current_database(), 'gis', 'hachures', 'geom', 'hachures_style', $qml${qml()}$qml$,
  null, true, 'Hachures drawn from the hachure_type dropdown', current_user, now(), 'Line');
"""


def loaded(lay, types, multi):
    """The style as QGIS has loaded it: every symbol has its formulas and its colour."""
    for c, (n, t) in zip(lay.renderer().categories(), types):
        assert c.value() == n
        gens = [y for y in c.symbol().symbolLayers() if y.layerType() == 'GeometryGenerator']
        assert sorted(y.properties().get('geometryModifier') for y in gens) == sorted(e for e in expressions(t, multi) if e), (n, 'formulas not loaded')
        for y in gens:
            p = y.subSymbol().symbolLayer(0).properties()
            assert (p.get('line_color') or p.get('color')).startswith(INK), (n, p)


def test(out):
    os.environ.setdefault('QT_QPA_PLATFORM', 'offscreen')
    from qgis.core import (QgsApplication, QgsVectorLayer, QgsFeature, QgsGeometry, QgsExpression, QgsExpressionContext,
                           QgsExpressionContextUtils, QgsMapSettings, QgsMapRendererParallelJob, QgsRectangle)
    from qgis.PyQt.QtCore import QSize
    from qgis.PyQt.QtGui import QColor
    app = QgsApplication([], False); app.initQgis()
    os.makedirs(out, exist_ok=True)
    open(f'{out}/hachures.qml', 'w').write(qml())
    lay = QgsVectorLayer('LineString?crs=EPSG:27700&field=hachure_type:string&field=length_m:double&field=flip:bool&field=notes:string', 'hachures', 'memory')
    msg, ok = lay.loadNamedStyle(f'{out}/hachures.qml'); assert ok, msg
    assert len(lay.renderer().categories()) == len(TYPES) + 1
    loaded(lay, TYPES, False)
    choices = lay.editorWidgetSetup(lay.fields().indexOf('hachure_type')).config()['map']
    assert [list(c.items())[0] for c in choices] == [(n, n) for n, _ in TYPES], choices
    E, N = 445000, 335000
    feats = []
    for i, (n, t) in enumerate(TYPES + [('', {})]):
        y = N - i * 1.3
        shapes = [[(E, y), (E + 1.5, y + .2), (E + 3, y - .1), (E + 4, y + .15)]] if t.get('row') else [[(E + j * .5, y + .3), (E + j * .5 + .05, y), (E + j * .5 + .2, y - .3)] for j in range(6)]
        for j, pts in enumerate(shapes):
            feats.append((pts, dict(hachure_type=n or None, length_m=None, flip=None if j % 2 else False)))
        feats.append(([(E + 6, y + .3), (E + 6.3, y - .3)] if not t.get('row') else [(E + 6, y), (E + 9, y + .1)], dict(hachure_type=n or None, length_m=.3 if t.get('row') else None, flip=True)))
    for pts, a in feats:
        f = QgsFeature(lay.fields()); f.setGeometry(QgsGeometry.fromWkt('LineString(' + ','.join(f'{x} {y}' for x, y in pts) + ')'))
        for k, v in a.items(): f[k] = v
        lay.dataProvider().addFeature(f)
    js = f"import {{ hachureParts }} from {json.dumps('file://' + ROOT + '/js/hachures.js')};import {{ readFileSync }} from 'node:fs';" \
         "console.log(JSON.stringify(JSON.parse(readFileSync(0)).map(([l, p]) => hachureParts(l, p))));"
    mine = json.loads(subprocess.run(['node', '--input-type=module', '-e', js], input=json.dumps(feats), capture_output=True, text=True, check=True).stdout)
    worst = 0; n = 0
    for f, h in zip(lay.getFeatures(), mine):
        t = dict(TYPES).get(f['hachure_type'])
        if not t: assert h is None; continue
        ctx = QgsExpressionContext(QgsExpressionContextUtils.globalProjectLayerScopes(lay)); ctx.setFeature(f)
        for expr, theirs in zip(expressions(t), (h['heads'], h['tails'])):
            if expr is None: assert not theirs; continue
            e = QgsExpression(expr); g = e.evaluate(ctx); assert not e.hasEvalError() and not e.hasParserError(), e.evalErrorString() + e.parserErrorString()
            parts = [p for p in g.asGeometryCollection()] or [g]
            assert len(parts) == len(theirs), (f['hachure_type'], len(parts), len(theirs))
            for p, q in zip(parts, theirs):
                a = [(v.x(), v.y()) for v in p.vertices()]; assert len(a) == len(q), (f['hachure_type'], a, q)
                worst = max([worst] + [abs(u - v) for r, s in zip(a, q) for u, v in zip(r, s)]); n += 1
    print(f'{n} shapes match js/hachures.js to {worst:.2g} m'); assert worst < 1e-4
    # The worked-out slopes: one shape of several hachures for each type
    open(f'{out}/slopes.qml', 'w').write(slope_qml())
    sl = QgsVectorLayer('MultiLineString?crs=EPSG:27700&field=hachure_type:string', 'slopes', 'memory')
    msg, ok = sl.loadNamedStyle(f'{out}/slopes.qml'); assert ok and len(sl.renderer().categories()) == len(SLOPES), msg
    loaded(sl, SLOPES, True)
    made = lambda t: [[(E + x, N), (E + x + .05, N + .02), (E + x + .1, N), (E + x + .07, N - .3)] + [(E + x + .08, N - 1)] * t['tail'] for x in (0, 1, 2)]
    got = json.loads(subprocess.run(['node', '--input-type=module', '-e', js], input=json.dumps([(l, dict(hachure_type=n)) for n, t in SLOPES for l in made(t)]),
                                    capture_output=True, text=True, check=True).stdout)
    for i, (n, t) in enumerate(SLOPES):
        f = QgsFeature(sl.fields()); f['hachure_type'] = n; lines = made(t)
        f.setGeometry(QgsGeometry.fromWkt('MultiLineString(' + ','.join('(' + ','.join(f'{x} {y}' for x, y in l) + ')' for l in lines) + ')'))
        ctx = QgsExpressionContext(QgsExpressionContextUtils.globalProjectLayerScopes(sl)); ctx.setFeature(f)
        for expr, key in zip(expressions(t, True), ('heads', 'tails')):
            theirs = [r for h in got[i * 3:i * 3 + 3] for r in h[key]]
            if expr is None: assert not theirs; continue
            g = QgsExpression(expr).evaluate(ctx).asGeometryCollection(); assert len(g) == len(theirs) == 3
            for p, r in zip(g, theirs):
                a = [(v.x(), v.y()) for v in p.vertices()]; assert len(a) == len(r)
                assert max(abs(u - v) for x, y in zip(a, r) for u, v in zip(x, y)) < 1e-4
    print('worked-out slopes match too')
    for i, (n, t) in enumerate(SLOPES):
        f = QgsFeature(sl.fields()); f['hachure_type'] = n
        f.setGeometry(QgsGeometry.fromWkt('MultiLineString(' + ','.join('(' + ','.join(f'{x + 5} {y - i * 1.3 - .1}' for x, y in l) + ')' for l in made(t)) + ')'))
        sl.dataProvider().addFeature(f)
    s = QgsMapSettings(); s.setLayers([lay, sl]); s.setBackgroundColor(QColor('white')); s.setOutputSize(QSize(1300, 1450)); s.setOutputDpi(192)
    s.setDestinationCrs(lay.crs()); s.setExtent(QgsRectangle(E - .4, N - 9.9, E + 9.4, N + .8))
    j = QgsMapRendererParallelJob(s); j.start(); j.waitForFinished(); j.renderedImage().save(f'{out}/qgis.png')
    json.dump(feats, open(f'{out}/feats.json', 'w'))


if __name__ == '__main__':
    with open(f'{ROOT}/supabase/hachures.sql', 'w') as fh: fh.write(sql())
    with open(f'{ROOT}/supabase/slope-hachures.sql', 'w') as fh: fh.write(slope_sql())
    if '--test' in sys.argv: test(sys.argv[sys.argv.index('--test') + 1])
