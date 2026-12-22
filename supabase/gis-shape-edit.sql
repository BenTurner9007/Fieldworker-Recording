-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- gis-shape-edit.sql: let supervisors and admins draw, reshape and delete QGIS shapes from the web map.
--
-- Run after gis-edit.sql. Safe to re-run. Changes go straight into the gis layers, so they show in QGIS
-- and QField at once, stamped with the editor's name like other app edits (gis-edit.sql's trigger).
--
-- fw_gis_shape_types()                                              → { layer: { type: 'POLYGON', dims: 4 }, … }
-- fw_edit_gis_shape('SITE', 'site_plan', 'add',  null, <geojson>, '{"feature_no": "12"}') → { props, geom }
-- fw_edit_gis_shape('SITE', 'site_plan', 'geom', '57', <geojson>)                         → { props, geom }
-- fw_edit_gis_shape('SITE', 'site_plan', 'delete', '57')                                  → null
--
-- <geojson> is a GeoJSON geometry in British National Grid (EPSG:27700). It is made to fit the layer:
-- Multi… if the layer is, and the layer's dimensions (heights sent are kept; missing ones are 0).
-- Attributes on 'add' follow the same rules as fw_update_gis_feature (never the key, site code or stamp).

-- ---- What kind of shape each layer holds -----------------------------------------------------
create or replace function public.fw_gis_shape_types()
returns jsonb
language sql
stable
security definer
set search_path = public, extensions
as $$
  select coalesce(jsonb_object_agg(g.f_table_name, jsonb_build_object('type', g.type, 'dims', g.coord_dimension)), '{}'::jsonb)
    from geometry_columns g
   where g.f_table_schema = 'gis'
     and g.f_table_name <> 'scheduled_monuments' -- read-only: from Historic England (scheduled-monuments.sql)
     and (public.fw_is_member() or public.fw_is_client())
     and exists (select 1 from information_schema.columns c
                  where c.table_schema = 'gis' and c.table_name = g.f_table_name and c.column_name = 'site_code')
     and exists (select 1 from information_schema.tables t
                  where t.table_schema = 'gis' and t.table_name = g.f_table_name and t.table_type = 'BASE TABLE');
$$;

-- ---- Draw, reshape or delete a shape -----------------------------------------------------------
create or replace function public.fw_edit_gis_shape(p_site_code text, p_layer text, p_action text,
  p_key text default null, p_geom jsonb default null, p_props jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, gis
as $$
declare
  editor text;
  keycol text;
  geomcol text;
  gtype text;
  dims integer;
  g geometry;
  allowed text[];
  bad text[];
  cols text;
  result jsonb;
begin
  if not public.fw_is_supervisor() then
    raise exception 'Only supervisors and admins can change shapes' using errcode = '42501';
  end if;
  if p_action not in ('add', 'geom', 'delete') then
    raise exception 'Unknown action %', p_action;
  end if;
  if not exists (select 1 from public.fw_projects where site_code = p_site_code and not deleted) then
    raise exception 'Unknown site %', p_site_code;
  end if;

  -- the layer must be a gis table with a site_code, a single-column key and one geometry column
  select a.attname into keycol
    from pg_index i
    join pg_class c on c.oid = i.indrelid and c.relname = p_layer and c.relkind = 'r'
    join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'gis'
    join pg_attribute a on a.attrelid = c.oid and a.attnum = i.indkey[0]
   where i.indisprimary and i.indnatts = 1;
  select f_geometry_column, upper(type), coord_dimension into geomcol, gtype, dims
    from geometry_columns where f_table_schema = 'gis' and f_table_name = p_layer limit 1;
  if keycol is null or geomcol is null or not exists (select 1 from information_schema.columns
       where table_schema = 'gis' and table_name = p_layer and column_name = 'site_code') then
    raise exception 'Unknown layer %', p_layer;
  end if;

  select coalesce(nullif(trim(name), ''), email) into editor
    from public.fw_team where lower(email) = lower(auth.jwt() ->> 'email');
  perform set_config('fw.editor', editor || ' (web map)', true);

  if p_action = 'delete' then
    execute format('delete from gis.%I where %I::text = $1 and site_code = $2', p_layer, keycol) using p_key, p_site_code;
    return null;
  end if;

  -- The shape, made to fit the layer
  if p_geom is null then raise exception 'No shape to save'; end if;
  g := st_setsrid(st_geomfromgeojson(p_geom::text), 27700);
  if gtype like 'MULTI%' then g := st_multi(g); end if;
  g := case dims when 2 then st_force2d(g) when 3 then st_force3dz(g) else st_force4d(g) end;
  if gtype not in ('GEOMETRY', 'GEOMETRYZ', 'GEOMETRYM', 'GEOMETRYZM')
     and upper(replace(st_geometrytype(g), 'ST_', '')) <> regexp_replace(gtype, '(ZM|Z|M)$', '') then
    raise exception 'This layer holds % shapes, not %', lower(regexp_replace(gtype, '(ZM|Z|M)$', '')), lower(replace(st_geometrytype(g), 'ST_', ''));
  end if;
  if not st_isvalid(g) then
    raise exception 'The outline crosses itself: redraw it so the edges don''t cross';
  end if;

  if p_action = 'geom' then
    execute format('update gis.%I t set %I = $1 where t.%I::text = $2 and t.site_code = $3
                    returning jsonb_build_object(''props'', jsonb_strip_nulls(to_jsonb(t) - %L), ''geom'', st_asgeojson(t.%I, 2)::jsonb)',
                   p_layer, geomcol, keycol, geomcol, geomcol)
      into result using g, p_key, p_site_code;
    if result is null then
      raise exception 'That shape was not found on site % (it may have been deleted in QGIS)', p_site_code;
    end if;
    return result;
  end if;

  -- add: the shape with any attributes given
  select array_agg(column_name::text) into allowed from information_schema.columns
   where table_schema = 'gis' and table_name = p_layer and is_generated = 'NEVER'
     and column_name not in ('site_code', 'edited_by', 'edited_at', keycol, geomcol);
  p_props := coalesce(p_props, '{}'::jsonb);
  if jsonb_typeof(p_props) <> 'object' then raise exception 'Attributes must be an object'; end if;
  select array_agg(k) into bad from jsonb_object_keys(p_props) k where not (k = any (allowed));
  if bad is not null then
    raise exception 'These fields can''t be set from the web map: %', array_to_string(bad, ', ');
  end if;
  select string_agg(format('%I', k), ', ') into cols from jsonb_object_keys(p_props) k;
  execute format(
    'insert into gis.%I (site_code, %I%s) select $2, $3%s from jsonb_populate_record(null::gis.%I, $1) r
     returning jsonb_build_object(''props'', jsonb_strip_nulls(to_jsonb(%I.*) - %L), ''geom'', st_asgeojson(%I.%I, 2)::jsonb)',
    p_layer, geomcol,
    coalesce(', ' || cols, ''),
    coalesce(', ' || (select string_agg(format('r.%I', k), ', ') from jsonb_object_keys(p_props) k), ''),
    p_layer, p_layer, geomcol, p_layer, geomcol)
    into result using p_props, p_site_code, g;
  return result;
end $$;

revoke all on function public.fw_gis_shape_types() from public, anon;
grant execute on function public.fw_gis_shape_types() to authenticated;
revoke all on function public.fw_edit_gis_shape(text, text, text, text, jsonb, jsonb) from public, anon;
grant execute on function public.fw_edit_gis_shape(text, text, text, text, jsonb, jsonb) to authenticated;
