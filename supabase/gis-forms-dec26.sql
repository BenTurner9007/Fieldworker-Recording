-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- gis-forms-dec26.sql: layer fixes from field testing. Safe to run again.
--   * excavated_slots: form shows intervention_no / context_no / excavated_date
--     (it named old shapefile fields), labelled by intervention number.
--   * site_plan: form shows feature_no / context_no (old names "Feature #", "Context #", "HDOP").
--   * limit_of_excavation: new area_no field (matches the context sheet's Area), on the
--     form and labelled "Area 1".
--   * drawing_points: context_no removed: contexts come from the app's drawing record
--     (drawing_points_linked → drawing_contexts).
-- Styles in public.layer_styles are what QGIS loads when a layer is ADDED. For a layer
-- already in a project: Layer Properties → Style → Load Style → From database.

-- Backup of the styles before this script (once)
create schema if not exists fw_private;
create table if not exists fw_private.layer_styles_backup_dec26 as select * from public.layer_styles;

-- A simple QGIS label block (centred on the shape, bold, white halo)
create or replace function gis.fw_label_xml(expr text, is_expr boolean) returns text
language sql immutable as $$
  select '<labeling type="simple"><settings calloutType="simple">'
    || '<text-style fieldName="' || replace(replace(replace(replace(expr, '&', '&amp;'), '"', '&quot;'), '<', '&lt;'), '''', '&apos;')
    || '" isExpression="' || case when is_expr then '1' else '0' end || '" fontFamily="Arial" namedStyle="Bold" fontWeight="75" fontSize="10" fontSizeUnit="Point"'
    || ' textColor="0,0,0,255" textOpacity="1" fontItalic="0" fontUnderline="0" fontStrikeout="0" fontLetterSpacing="0" fontWordSpacing="0"'
    || ' multilineHeight="1" blendMode="0" previewBkgrdColor="255,255,255,255" useSubstitutions="0" capitalization="0">'
    || '<families/><text-buffer bufferDraw="1" bufferSize="1" bufferSizeUnits="MM" bufferColor="255,255,255,255" bufferOpacity="1"'
    || ' bufferJoinStyle="128" bufferNoFill="1" bufferBlendMode="0"/></text-style>'
    || '<text-format wrapChar="" multilineAlign="1" plussign="0" formatNumbers="0" decimals="3" addDirectionSymbol="0" placeDirectionSymbol="0"'
    || ' reverseDirectionSymbol="0" leftDirectionSymbol="&lt;" rightDirectionSymbol="&gt;" autoWrapLength="0" useMaxLineLengthForAutoWrap="1"/>'
    || '<placement placement="1" centroidInside="1" centroidWhole="0" fitInPolygonOnly="0" dist="0" priority="5" offsetType="0"'
    || ' quadOffset="4" xOffset="0" yOffset="0" offsetUnits="MM" overlapHandling="PreventOverlap"/>'
    || '<rendering drawLabels="1" obstacle="1" obstacleFactor="1" obstacleType="1" scaleVisibility="0" fontLimitPixelSize="0"'
    || ' fontMinPixelSize="3" fontMaxPixelSize="10000" upsidedownLabels="0" limitNumLabels="0" maxNumLabels="2000" mergeLines="0"'
    || ' minFeatureSize="0" labelPerPart="0" zIndex="0"/>'
    || '<dd_properties><Option type="Map"><Option name="name" type="QString" value=""/><Option name="properties"/>'
    || '<Option name="type" type="QString" value="collection"/></Option></dd_properties>'
    || '</settings></labeling>'
$$;

-- Swap any existing label block for a new one, and switch labels on
create or replace function gis.fw_set_label(qml text, expr text, is_expr boolean) returns text
language sql immutable as $$
  select regexp_replace(
           replace(regexp_replace(qml, '<labeling[ >].*</labeling>', ''), 'labelsEnabled="0"', 'labelsEnabled="1"'),
           '</qgis>\s*$', gis.fw_label_xml(expr, is_expr) || '</qgis>')
$$;

-- A form field with no styling of its own (QGIS fills in the rest)
create or replace function gis.fw_form_field(col text) returns text
language sql immutable as $$
  select '<attributeEditorField showLabel="1" index="-1" name="' || col || '" verticalStretch="0" horizontalStretch="0"/>'
$$;

-- Remove a form field element by name (with its label styling)
create or replace function gis.fw_drop_form_field(qml text, col text) returns text
language sql immutable as $$
  select regexp_replace(qml, '\s*<attributeEditorField [^>]*name="' || col || '"[^>]*>\s*<labelStyle[^>]*>\s*<labelFont[^>]*/>\s*</labelStyle>\s*</attributeEditorField>', '', 'g')
$$;

-- Set a field alias (replaces the empty one QGIS saved)
create or replace function gis.fw_set_alias(qml text, col text, label text) returns text
language sql immutable as $$
  select case when qml ~ ('<alias field="' || col || '"')
    then regexp_replace(qml, '<alias field="' || col || '" index="(-?[0-9]+)" name="[^"]*"/>', '<alias field="' || col || '" index="\1" name="' || label || '"/>')
    else replace(qml, '</aliases>', '<alias field="' || col || '" index="-1" name="' || label || '"/></aliases>') end
$$;

-- ---- excavated_slots ----
update public.layer_styles set update_time = now(), styleqml = (
  gis.fw_set_label(
    gis.fw_set_alias(gis.fw_set_alias(gis.fw_set_alias(
      case when styleqml::text ~ 'name="excavated_date" verticalStretch' then styleqml::text
           else replace(replace(replace(styleqml::text,
             'name="Intervention Number"', 'name="intervention_no"'),
             'name="Context Number"', 'name="context_no"'),
             '</attributeEditorForm>', gis.fw_form_field('excavated_date') || '</attributeEditorForm>') end,
      'intervention_no', 'Intervention no.'), 'context_no', 'Context no.'), 'excavated_date', 'Date excavated'),
    'intervention_no', false))::xml
where f_table_schema = 'gis' and f_table_name = 'excavated_slots';

-- ---- site_plan ----
update public.layer_styles set update_time = now(), styleqml = (
  gis.fw_set_alias(gis.fw_set_alias(
    gis.fw_drop_form_field(replace(replace(styleqml::text,
      'name="Feature #"', 'name="feature_no"'), 'name="Context #"', 'name="context_no"'), 'HDOP'),
    'feature_no', 'Feature no.'), 'context_no', 'Context no.'))::xml
where f_table_schema = 'gis' and f_table_name = 'site_plan';

-- ---- limit_of_excavation: area number ----
alter table gis.limit_of_excavation add column if not exists area_no varchar(20);
comment on column gis.limit_of_excavation.area_no is 'Area number: the same value as Area on the app''s context sheet';
update public.layer_styles set update_time = now(), styleqml = (
  gis.fw_set_label(
    gis.fw_set_alias(
      case when styleqml::text ~ 'name="area_no"' then styleqml::text
           else regexp_replace(styleqml::text, '(<attributeEditorField [^>]*name="area_m2")', gis.fw_form_field('area_no') || '\1') end,
      'area_no', 'Area no.'),
    '''Area '' || "area_no"', true))::xml
where f_table_schema = 'gis' and f_table_name = 'limit_of_excavation';

-- ---- drawing_points: no context_no (the app's drawing record has the contexts) ----
drop view if exists gis.drawing_points_linked;
alter table gis.drawing_points drop column if exists context_no;
update public.layer_styles set update_time = now(), styleqml = gis.fw_drop_form_field(styleqml::text, 'context_no')::xml
where f_table_schema = 'gis' and f_table_name = 'drawing_points';
