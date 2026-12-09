-- Fieldworker Recording · Copyright (c) 2026 Ben Turner. All rights reserved. See LICENSE.
-- ============================================================================
-- linked-views.sql: join EVERY app form field onto the QGIS survey layers.
--
-- For each gis layer that carries a record number (trench_no, feature_no,
-- intervention_no, context_no, find_no, sample_no, drawing_no) this builds
-- gis.<layer>_linked: the layer plus every field of the matching app record,
-- prefixed with the record type (context_colour, find_material, trench_type…).
--
-- Records the layer doesn't name directly are found through the chain:
-- a small find's context gives its intervention, feature and trench, so
-- small_finds_linked carries the find, its context, intervention, feature
-- and trench forms. <type>_recorded is true when the app has that record —
-- handy for styling "surveyed but not yet recorded" in QGIS.
--
-- Run after views.sql. It rebuilds itself: views.sql calls it at the end, so
-- new app fields appear in QGIS after you re-run views.sql. To rebuild by hand:
--   select gis.fw_build_linked_views();
-- ============================================================================

-- Bulk finds have no number: a bulk_finds survey point (context_no + finds_type)
-- links to the app's bulk finds for that context whose material falls under
-- that survey finds type (e.g. Animal bone and Burnt bone are both "Bone").
-- bulk_finds_linked carries their totals: bulk_recorded, bulk_materials,
-- bulk_count, bulk_weight_g, bulk_bagged… Keep in step with SURVEY_TYPE in js/schema.js.
create or replace function gis.fw_bulk_survey_type(material text) returns text
language sql immutable as $$
  select case lower(trim(material))
    when 'pottery' then 'Pottery' when 'cbm' then 'CBM' when 'glass' then 'Glass'
    when 'animal bone' then 'Bone' when 'human bone' then 'Bone' when 'burnt bone' then 'Bone'
    when 'flint / lithic' then 'Lithic' when 'burnt flint' then 'Lithic'
    when 'iron' then 'Metal' when 'slag' then 'Industrial Residue' when 'fired clay' then 'Fired Clay'
    else 'Unsure' end
$$;

-- "SF12", "sf 12" and "12" are the same number
create or replace function gis.fw_bare(v text) returns text
language sql immutable as $$ select lower(regexp_replace(trim(v), '^[A-Za-z]+\s*', '')) $$;

create or replace function gis.fw_build_linked_views() returns text
language plpgsql as $fn$
declare
  -- record type, app view, column on the shape; processed in this order so a
  -- find or sample can lead to its context, and a context to its intervention,
  -- feature and trench
  types constant text[][] := array[
    ['find', 'fw_finds', 'find_no'], ['sample', 'fw_samples', 'sample_no'], ['drawing', 'fw_drawings', 'drawing_no'],
    ['context', 'fw_contexts', 'context_no'], ['intervention', 'fw_interventions', 'intervention_no'],
    ['feature', 'fw_features', 'feature_no'], ['trench', 'fw_trenches', 'trench_no']];
  -- app view columns not worth repeating on a shape (the shape is the location)
  skip constant text[] := array['id', 'site_code', 'number', 'geom', 'latitude', 'longitude', 'easting',
    'northing', 'synced_at', 'grid_ref', 'gps_accuracy_m'];
  r record; c record;
  t text[]; tname text; vname text; key text; alias text; outname text; gcol text; gtype text;
  layer_cols text[]; used text[]; joined text[]; joined_views text[]; sel text[]; joins text[];
  built text[] := '{}';
begin
  -- Private copies of the app views for the linked views to read. The app
  -- views check the *user's* rights (security_invoker); these check the owner's,
  -- so a QGIS/QField login like qfield_editor sees app fields through the
  -- linked views without any access to the app tables themselves.
  create schema if not exists fw_private;
  revoke all on schema fw_private from public;
  foreach t slice 1 in array types loop
    if to_regclass('public.' || t[2]) is null then continue; end if;
    execute format('drop view if exists fw_private.%I cascade', t[2]);
    execute format('create view fw_private.%I as %s', t[2], pg_get_viewdef(('public.' || t[2])::regclass));
  end loop;
  if to_regclass('public.fw_bulk_finds') is not null then
    drop view if exists fw_private.fw_bulk_finds cascade;
    execute format('create view fw_private.fw_bulk_finds as %s', pg_get_viewdef('public.fw_bulk_finds'::regclass));
  end if;

  for r in
    select g.f_table_name as tab, g.f_geometry_column as geomcol, g.type as gtype
    from extensions.geometry_columns g
    where g.f_table_schema = 'gis'
      and exists (select 1 from information_schema.tables x where x.table_schema = 'gis' and x.table_name = g.f_table_name and x.table_type = 'BASE TABLE')
      and exists (select 1 from information_schema.columns x where x.table_schema = 'gis' and x.table_name = g.f_table_name and x.column_name = 'site_code')
    order by 1
  loop
    select array_agg(column_name::text) into layer_cols from information_schema.columns where table_schema = 'gis' and table_name = r.tab;
    -- only layers that name at least one app record
    if not layer_cols && array['find_no', 'sample_no', 'drawing_no', 'context_no', 'intervention_no', 'feature_no', 'trench_no'] then
      continue;
    end if;
    used := layer_cols; joined := '{}'; joined_views := '{}'; sel := array['s.*']; joins := '{}';
    gtype := upper(r.gtype);
    if gtype like '%POLYGON%' and not 'area_m2' = any(used) then
      sel := sel || format('round(extensions.st_area(s.%I)::numeric, 2) as area_m2', r.geomcol); used := used || 'area_m2'::text;
    elsif gtype like '%LINE%' and not 'length_m' = any(used) then
      sel := sel || format('round(extensions.st_length(s.%I)::numeric, 2) as length_m', r.geomcol); used := used || 'length_m'::text;
    end if;

    foreach t slice 1 in array types loop
      tname := t[1]; vname := t[2]; gcol := t[3];
      if to_regclass('public.' || vname) is null then continue; end if;
      -- The number from an app record already joined (a find's context, a
      -- context's intervention…), else the number typed on the shape. The app
      -- record comes first so a small find picks up its context even when the
      -- shape's context_no was left blank in QField.
      key := null;
      for i in 1 .. coalesce(cardinality(joined), 0) loop
        if exists (select 1 from information_schema.columns where table_schema = 'public'
                     and table_name = joined_views[i] and column_name = tname) then
          key := format('nullif(trim(%I.%I::text), %L)', joined[i], tname, '');
          exit;
        end if;
      end loop;
      if gcol = any(layer_cols) then
        key := case when key is null then format('s.%I::text', gcol)
                    else format('coalesce(%s, nullif(trim(s.%I::text), %L))', key, gcol, '') end;
      end if;
      if key is null then continue; end if;

      alias := 'a_' || tname;
      joins := joins || format(
        'left join lateral (select * from fw_private.%I a where a.site_code = s.site_code and gis.fw_bare(a.number::text) = gis.fw_bare(%s) '
        'order by a.updated_at desc nulls last limit 1) %I on true', vname, key, alias);
      joined := joined || alias; joined_views := joined_views || vname;
      outname := tname || '_recorded';
      if not outname = any(used) then sel := sel || format('(%I.id is not null) as %I', alias, outname); used := used || outname; end if;

      for c in select column_name::text as col from information_schema.columns
               where table_schema = 'public' and table_name = vname and not column_name = any(skip) order by ordinal_position loop
        outname := case when c.col like tname || '\_%' then c.col else tname || '_' || c.col end;
        if outname = any(used) then outname := tname || '_' || c.col; end if;
        if outname = any(used) then continue; end if;
        sel := sel || format('%I.%I as %I', alias, c.col, outname);
        used := used || outname;
      end loop;
    end loop;

    -- Bulk finds: matched on context and finds type, totalled over the bags
    if r.tab = 'bulk_finds' and layer_cols @> array['context_no', 'finds_type'] and to_regclass('fw_private.fw_bulk_finds') is not null then
      joins := joins || $$left join lateral (select count(*) as n, string_agg(b.material, ', ' order by b.material) as materials,
          sum(b.count) as cnt, sum(b.weight) as wt, bool_and(b.bagged) as bagged,
          string_agg(distinct b.period, '; ') as period, string_agg(b.description, '; ') as descr
        from fw_private.fw_bulk_finds b
        where b.site_code = s.site_code and gis.fw_bare(b.context) = gis.fw_bare(s.context_no::text)
          and lower(gis.fw_bulk_survey_type(b.material)) = lower(trim(s.finds_type::text))) a_bulk on true$$::text;
      sel := sel || array['(a_bulk.n > 0) as bulk_recorded', 'a_bulk.materials as bulk_materials', 'a_bulk.cnt as bulk_count',
        'a_bulk.wt as bulk_weight_g', 'a_bulk.bagged as bulk_bagged', 'a_bulk.period as bulk_period', 'a_bulk.descr as bulk_description'];
    end if;

    -- Handy summaries
    if r.tab = 'excavated_slots' and 'intervention_no' = any(layer_cols) and to_regclass('public.fw_contexts') is not null then
      sel := sel || $$(select string_agg(x.number, ', ' order by length(x.number), x.number) from fw_private.fw_contexts x
                      where x.site_code = s.site_code and gis.fw_bare(x.intervention) = gis.fw_bare(s.intervention_no::text)) as contexts_in_slot$$::text;
    end if;
    if r.tab = 'trench_location' and 'trench_no' = any(layer_cols) and to_regclass('public.fw_contexts') is not null then
      sel := sel || $$(select count(*) from fw_private.fw_contexts x
                      where x.site_code = s.site_code and gis.fw_bare(x.trench) = gis.fw_bare(s.trench_no::text)) as contexts_recorded$$::text;
    end if;

    execute format('drop view if exists gis.%I', r.tab || '_linked');
    execute format('create view gis.%I as select %s from gis.%I s %s',
      r.tab || '_linked', array_to_string(sel, ', '), r.tab, array_to_string(joins, ' '));
    execute format('comment on view gis.%I is %L', r.tab || '_linked',
      'gis.' || r.tab || ' with every field of its linked app records. Rebuilt by gis.fw_build_linked_views().');
    built := built || (r.tab || '_linked (' || cardinality(sel) - 1 || ' extra columns)');
  end loop;
  return array_to_string(built, E'\n');
end
$fn$;

revoke all on function gis.fw_build_linked_views() from public;

select gis.fw_build_linked_views();
