-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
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
-- links to the app's bulk finds for that context whose material is its finds type.
-- The layer's list is the app's materials (bulk-finds-types.sql); the earlier broad types
-- still match what they covered (Animal bone and Burnt bone are both "Bone").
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

-- Does a survey finds type cover a bulk find's material? The same material, or an old broad type
create or replace function gis.fw_bulk_type_match(material text, finds_type text) returns boolean
language sql immutable as $$
  select coalesce(lower(trim(finds_type)) in (lower(trim(material)), lower(gis.fw_bulk_survey_type(material))), false)
$$;

-- "SF12", "sf 12" and "12" are the same number, and so are "[1000]" / "(1000)"
-- and "1000" (brackets are the [cut] / (deposit) convention typed on labels)
create or replace function gis.fw_bare(v text) returns text
language sql immutable as $$
  select lower(regexp_replace(regexp_replace(trim(v), '^[\[(]\s*|\s*[\])]$', '', 'g'), '^[A-Za-z]+\s*', ''))
$$;

-- Drawing points are surveyed as drawing.point ("3.1", "3.2"…): drawing 3.
-- A number with no point ("3") is the drawing itself.
create or replace function gis.fw_drawing_base(v text) returns text
language sql immutable as $$ select regexp_replace(gis.fw_bare(v), '^(.*\d)\.(\d+)$', '\1') $$;
create or replace function gis.fw_drawing_point(v text) returns text
language sql immutable as $$ select substring(gis.fw_bare(v) from '^.*\d\.(\d+)$') $$;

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
  t text[]; tname text; vname text; key text; ctxkey text; alias text; outname text; gcol text; gtype text;
  layer_cols text[]; used text[]; joined text[]; joined_views text[]; sel text[]; joins text[]; src text; cols_expr text;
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
    select array_agg(column_name::text order by ordinal_position) into layer_cols from information_schema.columns where table_schema = 'gis' and table_name = r.tab;
    -- only layers that name at least one app record (or an area, for the limit of excavation)
    if not layer_cols && array['find_no', 'sample_no', 'drawing_no', 'context_no', 'intervention_no', 'feature_no', 'trench_no', 'area_no'] then
      continue;
    end if;
    used := layer_cols; joined := '{}'; joined_views := '{}'; sel := array['s.*']; joins := '{}'; ctxkey := null;
    src := format('gis.%I', r.tab);

    -- Slots: one copy of the shape for each context dug in it (the slot's own
    -- context_no plus every app context with that intervention number), so each
    -- context can be styled, labelled and joined on its own. fid stays the
    -- unique key QGIS/QField expect (slot fid × 1000 + n); slot_fid is the slot's own fid.
    if r.tab = 'excavated_slots' and layer_cols @> array['context_no', 'intervention_no'] and to_regclass('fw_private.fw_contexts') is not null then
      select string_agg(case when x = 'context_no' then 'coalesce(c.ctx, s0.context_no::text)::varchar as context_no'
                             when x = 'fid' then '(s0.fid * 1000 + coalesce(c.n, 1))::bigint as fid'
                             else format('s0.%I', x) end, ', ' order by i)
        into cols_expr from unnest(layer_cols) with ordinality as u(x, i);
      src := format($q$(select %s, s0.fid as slot_fid
        from gis.excavated_slots s0
        left join lateral (
          select d.ctx, row_number() over (order by length(d.ctx), d.ctx) as n
          from (select distinct on (gis.fw_bare(u.ctx)) u.ctx
                from (select nullif(trim(s0.context_no::text), '') as ctx
                      union all
                      select x.number::text from fw_private.fw_contexts x
                      where x.site_code = s0.site_code and nullif(trim(s0.intervention_no::text), '') is not null
                        and gis.fw_bare(x.intervention) = gis.fw_bare(s0.intervention_no::text)) u
                where u.ctx is not null order by gis.fw_bare(u.ctx), u.ctx) d) c on true)$q$, cols_expr);
      used := used || 'slot_fid'::text;
    end if;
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
      -- "3.1", "3.2"… are points on drawing 3; drawing_point is the "1", "2"…
      if tname = 'drawing' then
        key := format('gis.fw_drawing_base(%s)', key);
        if gcol = any(layer_cols) and not 'drawing_point' = any(used) then
          sel := sel || format('gis.fw_drawing_point(s.%I::text) as drawing_point', gcol); used := used || 'drawing_point'::text;
        end if;
      end if;

      alias := 'a_' || tname;
      joins := joins || format(
        'left join lateral (select * from fw_private.%I a where a.site_code = s.site_code and gis.fw_bare(a.number::text) = gis.fw_bare(%s) '
        'order by a.updated_at desc nulls last limit 1) %I on true', vname, key, alias);
      joined := joined || alias; joined_views := joined_views || vname;
      if tname = 'context' then ctxkey := key; end if;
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

    -- The app's context record drawn as a paper-style sheet, for the "Context sheet"
    -- form tab (gis.fw_linked_form): plain HTML a QGIS Text widget can show
    if r.tab in ('context_labels', 'excavated_slots') and 'a_context' = any(joined)
       and to_regprocedure('gis.fw_context_sheet_rich(jsonb,text)') is not null and not 'context_sheet' = any(used) then
      sel := sel || format('gis.fw_context_sheet_rich(case when a_context.id is null then null else to_jsonb(a_context) end, %s) as context_sheet', ctxkey);
      used := used || 'context_sheet'::text;
    end if;

    -- Bulk finds: matched on context and finds type, totalled over the bags
    if r.tab = 'bulk_finds' and layer_cols @> array['context_no', 'finds_type'] and to_regclass('fw_private.fw_bulk_finds') is not null then
      joins := joins || $$left join lateral (select count(*) as n, string_agg(b.material, ', ' order by b.material) as materials,
          sum(b.count) as cnt, sum(b.weight) as wt, bool_and(b.bagged) as bagged,
          string_agg(distinct b.period, '; ') as period, string_agg(b.description, '; ') as descr
        from fw_private.fw_bulk_finds b
        where b.site_code = s.site_code and gis.fw_bare(b.context) = gis.fw_bare(s.context_no::text)
          and gis.fw_bulk_type_match(b.material, s.finds_type::text)) a_bulk on true$$::text;
      sel := sel || array['(a_bulk.n > 0) as bulk_recorded', 'a_bulk.materials as bulk_materials', 'a_bulk.cnt as bulk_count',
        'a_bulk.wt as bulk_weight_g', 'a_bulk.bagged as bulk_bagged', 'a_bulk.period as bulk_period', 'a_bulk.descr as bulk_description'];
    end if;

    -- Handy summaries
    if r.tab = 'excavated_slots' and 'intervention_no' = any(layer_cols) and to_regclass('public.fw_contexts') is not null then
      sel := sel || $$(select string_agg(x.number, ', ' order by length(x.number), x.number) from fw_private.fw_contexts x
                      where x.site_code = s.site_code and gis.fw_bare(x.intervention) = gis.fw_bare(s.intervention_no::text)) as contexts_in_slot$$::text;
    end if;
    -- Slots: each context's base and top height, for 3D blocks (slot-heights.sql). The function runs once per read.
    if r.tab = 'excavated_slots' and 'slot_fid' = any(used) and to_regprocedure('gis.fw_slot_heights()') is not null then
      joins := joins || $$left join gis.fw_slot_heights() a_z on a_z.site = s.site_code and a_z.ctx = gis.fw_bare(s.context_no::text)
        and a_z.ivn = coalesce(nullif(gis.fw_bare(s.intervention_no::text), ''), '~' || gis.fw_bare(s.context_no::text))$$::text;
      sel := sel || array['a_z.z_base', 'a_z.z_top', 'a_z.z_thickness', 'a_z.rel_base', 'a_z.rel_top', 'a_z.z_from', 'a_z.z_check'];
    end if;
    -- Site plan: every context dug in a slot that crosses the shape, e.g. "1000, 1001, 1002"
    if r.tab = 'site_plan' and to_regclass('gis.excavated_slots') is not null and to_regclass('fw_private.fw_contexts') is not null then
      sel := sel || format($q$(select string_agg(d.ctx, ', ' order by length(d.ctx), d.ctx)
          from (select distinct on (gis.fw_bare(u.ctx)) u.ctx from (
                  select nullif(trim(e.context_no::text), '') as ctx from gis.excavated_slots e
                  where e.site_code = s.site_code and extensions.st_intersects(e.geom, s.%1$I) and not extensions.st_touches(e.geom, s.%1$I)
                  union all
                  select x.number::text from gis.excavated_slots e
                  join fw_private.fw_contexts x on x.site_code = e.site_code and gis.fw_bare(x.intervention) = gis.fw_bare(e.intervention_no::text)
                  where e.site_code = s.site_code and nullif(trim(e.intervention_no::text), '') is not null
                    and extensions.st_intersects(e.geom, s.%1$I) and not extensions.st_touches(e.geom, s.%1$I)) u
                where u.ctx is not null order by gis.fw_bare(u.ctx), u.ctx) d) as slot_contexts$q$, r.geomcol)
        || format($q$(select string_agg(distinct e.intervention_no::text, ', ') from gis.excavated_slots e
          where e.site_code = s.site_code and nullif(trim(e.intervention_no::text), '') is not null
            and extensions.st_intersects(e.geom, s.%1$I) and not extensions.st_touches(e.geom, s.%1$I)) as slot_interventions$q$, r.geomcol);
    end if;
    -- Limit of excavation: the contexts recorded in each area (context sheet → Area)
    if r.tab = 'limit_of_excavation' and 'area_no' = any(layer_cols) and to_regclass('fw_private.fw_contexts') is not null then
      sel := sel || $$(select count(*) from fw_private.fw_contexts x
                      where x.site_code = s.site_code and gis.fw_bare(x.area) = gis.fw_bare(s.area_no::text)) as contexts_recorded$$::text
                 || $$(select string_agg(x.number, ', ' order by length(x.number), x.number) from fw_private.fw_contexts x
                      where x.site_code = s.site_code and gis.fw_bare(x.area) = gis.fw_bare(s.area_no::text)) as contexts_in_area$$::text;
    end if;
    if r.tab = 'trench_location' and 'trench_no' = any(layer_cols) and to_regclass('public.fw_contexts') is not null then
      sel := sel || $$(select count(*) from fw_private.fw_contexts x
                      where x.site_code = s.site_code and gis.fw_bare(x.trench) = gis.fw_bare(s.trench_no::text)) as contexts_recorded$$::text;
    end if;

    execute format('drop view if exists gis.%I', r.tab || '_linked');
    execute format('create view gis.%I as select %s from %s s %s',
      r.tab || '_linked', array_to_string(sel, ', '), src, array_to_string(joins, ' '));
    execute format('comment on view gis.%I is %L', r.tab || '_linked',
      'gis.' || r.tab || ' with every field of its linked app records. Rebuilt by gis.fw_build_linked_views().');
    built := built || (r.tab || '_linked (' || cardinality(sel) - 1 || ' extra columns)');
  end loop;
  -- Every app context as a table, for printing A4 context sheets (context-sheets.sql)
  if to_regprocedure('gis.fw_build_context_sheets()') is not null then
    perform gis.fw_build_context_sheets();
    built := built || 'context_sheets (every app context, for printing)'::text;
  end if;
  -- Sample sheets and registers, for printing (print-views.sql)
  if to_regprocedure('gis.fw_build_print_views()') is not null then
    perform gis.fw_build_print_views();
    built := built || 'sample_sheets and register_* (for printing)'::text;
  end if;
  -- QGIS styles: each linked layer gets its base layer's style
  if to_regclass('public.layer_styles') is not null then perform gis.fw_copy_linked_styles(); end if;
  -- Plain-English descriptions for the QGIS Browser tooltips (layer-descriptions.sql)
  if to_regprocedure('gis.fw_describe_layers()') is not null then
    begin perform gis.fw_describe_layers(); exception when others then null; end;
  end if;
  return array_to_string(built, E'\n');
end
$fn$;

revoke all on function gis.fw_build_linked_views() from public;

-- ---- Extra form tabs on some linked layers --------------------------------------
-- context_labels_linked and excavated_slots_linked get a first tab, "Context
-- sheet": the app record laid out like a paper sheet. The database draws it
-- (the context_sheet column, gis.fw_context_sheet_rich in context-sheet-render.sql)
-- and a QGIS Text widget shows it, so it works in QGIS 3.30+ and in QGIS 4, which
-- has no web engine for HTML widgets. The layer's own form moves to a second tab,
-- "Survey fields". It also gets a display name that reads "Context [1000] · Cut · …"
-- (slots: "Int 12 · Context …"). Applied each time the linked styles are copied.
create or replace function gis.fw_linked_form(tab text, qml text) returns text
language plpgsql stable as $fn$
declare a int; b int; cont text; pe text;
begin
  if qml is null or tab not in ('context_labels_linked', 'excavated_slots_linked')
     or not exists (select 1 from information_schema.columns
                    where table_schema = 'gis' and table_name = tab and column_name = 'context_sheet') then return qml; end if;
  cont := '<attributeEditorContainer name="Context sheet" showLabel="1" groupBox="0" type="Tab" columnCount="1"'
    || ' visibilityExpressionEnabled="0" visibilityExpression="" collapsed="0" collapsedExpressionEnabled="0" collapsedExpression=""'
    || ' backgroundColor="" horizontalStretch="0" verticalStretch="0">'
    || '<attributeEditorTextElement name="Context sheet" showLabel="0" horizontalStretch="0" verticalStretch="0">'
    || '<labelStyle overrideLabelColor="0" labelColor="0,0,0,255" overrideLabelFont="0">'
    || '<labelFont bold="0" style="" italic="0" strikethrough="0" description="Sans Serif,9,-1,5,50,0,0,0,0,0" underline="0"/>'
    || '</labelStyle>[% "context_sheet" %]</attributeEditorTextElement></attributeEditorContainer>';
  a := strpos(qml, '<attributeEditorForm>');
  b := strpos(qml, '</attributeEditorForm>');
  if a > 0 and b > a then
    qml := substr(qml, 1, a - 1) || '<attributeEditorForm>' || cont
      || '<attributeEditorContainer name="Survey fields" showLabel="1" groupBox="0" type="Tab" columnCount="1"'
      || ' visibilityExpressionEnabled="0" visibilityExpression="" collapsed="0" collapsedExpressionEnabled="0" collapsedExpression=""'
      || ' backgroundColor="" horizontalStretch="0" verticalStretch="0">'
      || substr(qml, a + 21, b - a - 21) || '</attributeEditorContainer></attributeEditorForm>' || substr(qml, b + 22);
  else
    qml := replace(qml, '</qgis>', '<attributeEditorForm>' || cont || '</attributeEditorForm></qgis>');
  end if;
  if strpos(qml, '<editorlayout>') > 0 then
    qml := regexp_replace(qml, '<editorlayout>[^<]*</editorlayout>', '<editorlayout>tablayout</editorlayout>');
  else
    qml := replace(qml, '</qgis>', '<editorlayout>tablayout</editorlayout></qgis>');
  end if;
  -- Display name (attribute table form view, search, QField lists):
  -- "Context [1000] · Cut · ditch terminus", slots led by "Int 12 · "
  -- context_no may already carry typed brackets: strip them, then [cut] / (deposit) from the type
  pe := 'with_variable(''n'', trim(replace(replace(replace(replace("context_no", ''['', ''''), '']'', ''''), ''('', ''''), '')'', '''')),'
    || ' coalesce(''Context '' || CASE WHEN "context_type" = ''Cut'' THEN ''['' || @n || '']'''
    || ' WHEN "context_type" IN (''Fill'', ''Layer'', ''Deposit'') THEN ''('' || @n || '')'' ELSE @n END, ''Context ?''))'
    || ' || coalesce('' · '' || "context_type", '''') || coalesce('' · '' || CASE WHEN length("context_interpretation") > 40 THEN left("context_interpretation", 39) || ''…'' ELSE "context_interpretation" END, '''')'
    || ' || if("context_recorded", '''', '' · not in the app yet'')';
  if tab = 'excavated_slots_linked' then pe := '''Int '' || coalesce("intervention_no", ''?'') || '' · '' || ' || pe; end if;
  pe := replace(replace(replace(pe, '&', '&amp;'), '<', '&lt;'), '>', '&gt;');
  if strpos(qml, '<previewExpression') > 0 then
    qml := regexp_replace(qml, '<previewExpression>.*?</previewExpression>|<previewExpression/>', '<previewExpression>' || pe || '</previewExpression>');
  else
    qml := replace(qml, '</qgis>', '<previewExpression>' || pe || '</previewExpression></qgis>');
  end if;
  return qml;
end
$fn$;
revoke all on function gis.fw_linked_form(text, text) from public;

-- ---- Linked layers look like their base layers --------------------------------
-- Copies the default QGIS style of gis.<layer> to gis.<layer>_linked (symbols,
-- labels, form). Runs after every rebuild, and whenever a base layer's style is
-- saved to the database from QGIS, so the linked copy always follows.
create or replace function gis.fw_copy_linked_styles(only_table text default null) returns integer
language plpgsql security definer set search_path = public, gis as $fn$
declare n integer := 0; b record;
begin
  for b in
    select * from public.layer_styles ls
    where ls.f_table_schema = 'gis' and ls.useasdefault and ls.f_table_name not like '%\_linked'
      and (only_table is null or ls.f_table_name = only_table)
      and to_regclass('gis.' || quote_ident(ls.f_table_name || '_linked')) is not null
  loop
    delete from public.layer_styles where f_table_schema = 'gis' and f_table_name = b.f_table_name || '_linked';
    insert into public.layer_styles (f_table_catalog, f_table_schema, f_table_name, f_geometry_column, stylename, styleqml,
      stylesld, useasdefault, description, owner, ui, update_time, type, r_raster_column)
    values (b.f_table_catalog, 'gis', b.f_table_name || '_linked', b.f_geometry_column, b.stylename || ' (linked)',
      gis.fw_linked_form(b.f_table_name || '_linked', b.styleqml::text)::xml,
      b.stylesld, true, 'Copied from ' || b.f_table_name || ' (follows it automatically)', b.owner, b.ui, now(), b.type, b.r_raster_column);
    n := n + 1;
  end loop;
  return n;
end
$fn$;
revoke all on function gis.fw_copy_linked_styles(text) from public;

create or replace function gis.fw_layer_style_follow() returns trigger
language plpgsql security definer set search_path = public, gis as $fn$
begin
  if pg_trigger_depth() > 1 then return null; end if;
  if new.f_table_schema = 'gis' and new.useasdefault and new.f_table_name not like '%\_linked' then
    perform gis.fw_copy_linked_styles(new.f_table_name);
  end if;
  return null;
end
$fn$;
drop trigger if exists fw_layer_style_follow on public.layer_styles;
create trigger fw_layer_style_follow after insert or update on public.layer_styles
  for each row execute function gis.fw_layer_style_follow();

select gis.fw_build_linked_views();
