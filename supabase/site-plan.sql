-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- Site plan: lets the app show your QGIS layers (gis schema) on its Site plan tab.
-- Paste into Supabase > SQL Editor and click Run. Safe to run again.
--
-- Every table in the gis schema that has a geometry column and a site_code
-- column is sent to the app, filtered to the site being viewed. New layers
-- appear in the app automatically once they have a site_code column.
-- Views (e.g. *_linked) are skipped: the app does its own linking.
--
-- The gis schema stays private: this function is the only way in, it only
-- answers signed-in team members, and only for the site they ask for.

create or replace function public.fw_site_layers(p_site_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions, gis
as $$
declare
  r record;
  part jsonb;
  result jsonb := '{}'::jsonb;
begin
  if not public.fw_is_member() then
    raise exception 'Not on the team' using errcode = '42501';
  end if;

  for r in
    select g.f_table_name as t, g.f_geometry_column as c
    from geometry_columns g
    join information_schema.tables it
      on it.table_schema = g.f_table_schema and it.table_name = g.f_table_name
     and it.table_type = 'BASE TABLE'
    where g.f_table_schema = 'gis'
      and exists (select 1 from information_schema.columns col
                  where col.table_schema = 'gis' and col.table_name = g.f_table_name
                    and col.column_name = 'site_code')
    order by 1
  loop
    execute format(
      'select coalesce(jsonb_agg(jsonb_build_object(
                ''props'', jsonb_strip_nulls(to_jsonb(s) - %L),
                ''geom'', extensions.st_asgeojson(s.%I, 2)::jsonb)), ''[]''::jsonb)
         from gis.%I s
        where s.site_code = $1 and s.%I is not null',
      r.c, r.c, r.t, r.c)
    into part using p_site_code;
    result := result || jsonb_build_object(r.t, part);
  end loop;

  return result;
end $$;

revoke all on function public.fw_site_layers(text) from public, anon;
grant execute on function public.fw_site_layers(text) to authenticated;

-- ---------------------------------------------------------------------------
-- QGIS styles for the Site plan. Reads the saved style of each gis layer
-- (public.layer_styles, saved from QGIS with "Save as default > Datasource
-- database") and returns just what the app needs to draw it the same way:
-- renderer type, categories, symbol colours/widths/dashes, and the label.
-- ---------------------------------------------------------------------------

-- One QGIS <symbol> element as JSON: { type, alpha, layers: [{ class, o: {options}, sub }] }
create or replace function public.fw_qgis_symbol(sy xml)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  lyr xml;
  layers jsonb := '[]'::jsonb;
  opts jsonb;
  sub xml;
begin
  if sy is null then return null; end if;
  for lyr in select unnest(xpath('/*/layer[@enabled="1" or not(@enabled)]', sy)) loop
    select coalesce(jsonb_object_agg(n, v), '{}'::jsonb) into opts from (
      select (xpath('/*/@name', o))[1]::text n, (xpath('/*/@value', o))[1]::text v
        from unnest(xpath('/*/Option/Option[@value]', lyr)) o
      union all
      select (xpath('/*/@k', o))[1]::text, (xpath('/*/@v', o))[1]::text
        from unnest(xpath('/*/prop', lyr)) o
    ) x where n is not null;
    sub := (xpath('/*/symbol', lyr))[1];
    layers := layers || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'class', (xpath('/*/@class', lyr))[1]::text,
      'o', opts,
      'sub', case when sub is not null then public.fw_qgis_symbol(sub) end)));
  end loop;
  return jsonb_build_object(
    'type', (xpath('/*/@type', sy))[1]::text,
    'alpha', coalesce((xpath('/*/@alpha', sy))[1]::text, '1')::float,
    'layers', layers);
end $$;

-- Clients (webgis.sql) can read the styles and form layouts too. Until webgis.sql has
-- been run there are no clients: this stand-in says so.
do $$ begin
  if to_regprocedure('public.fw_is_client()') is null then
    create function public.fw_is_client() returns boolean language sql stable as 'select false';
  end if;
end $$;

create or replace function public.fw_site_styles()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  if not (public.fw_is_member() or public.fw_is_client()) then
    raise exception 'Not on the team' using errcode = '42501';
  end if;

  with s as (
    select distinct on (f_table_name) f_table_name as t, styleqml as q
      from public.layer_styles
     where f_table_schema = 'gis' and styleqml is not null
     order by f_table_name, useasdefault desc, update_time desc nulls last, id desc
  )
  select coalesce(jsonb_object_agg(t, jsonb_strip_nulls(jsonb_build_object(
    'renderer', (xpath('/qgis/renderer-v2/@type', q))[1]::text,
    'attr',     (xpath('/qgis/renderer-v2/@attr', q))[1]::text,
    'categories', (
      select jsonb_agg(jsonb_build_object(
               'value',  (xpath('/*/@value', c))[1]::text,
               'symbol', (xpath('/*/@symbol', c))[1]::text,
               'label',  (xpath('/*/@label', c))[1]::text,
               'render', coalesce((xpath('/*/@render', c))[1]::text, 'true') <> 'false'))
        from unnest(xpath('/qgis/renderer-v2/categories/category', q)) c),
    'ranges', (
      select jsonb_agg(jsonb_build_object(
               'lower',  (xpath('/*/@lower', c))[1]::text::float,
               'upper',  (xpath('/*/@upper', c))[1]::text::float,
               'symbol', (xpath('/*/@symbol', c))[1]::text,
               'render', coalesce((xpath('/*/@render', c))[1]::text, 'true') <> 'false'))
        from unnest(xpath('/qgis/renderer-v2/ranges/range', q)) c),
    'symbols', (
      select jsonb_object_agg(coalesce((xpath('/*/@name', sy))[1]::text, '0'), public.fw_qgis_symbol(sy))
        from unnest(xpath('/qgis/renderer-v2/symbols/symbol', q)) sy),
    'label', case when coalesce((xpath('/qgis/@labelsEnabled', q))[1]::text, '0') = '1' then (
      select jsonb_strip_nulls(jsonb_build_object(
               'expr',     (xpath('/*/@fieldName', ts))[1]::text,
               'isExpr',   (xpath('/*/@isExpression', ts))[1]::text = '1',
               'colour',   (xpath('/*/@textColor', ts))[1]::text,
               'size',     (xpath('/*/@fontSize', ts))[1]::text::float,
               'unit',     (xpath('/*/@fontSizeUnit', ts))[1]::text,
               'bold',     coalesce((xpath('/*/@fontWeight', ts))[1]::text, '400')::int >= 600,
               'buffer',   case when (xpath('/*/text-buffer/@bufferDraw', ts))[1]::text = '1'
                                then (xpath('/*/text-buffer/@bufferColor', ts))[1]::text end))
        from (select (xpath('/qgis/labeling//text-style', q))[1] as ts) x
       where ts is not null) end
  ))), '{}'::jsonb)
  into result from s;

  return result;
end $$;

revoke all on function public.fw_site_styles() from public, anon;
grant execute on function public.fw_site_styles() to authenticated;
revoke all on function public.fw_qgis_symbol(xml) from public, anon;
