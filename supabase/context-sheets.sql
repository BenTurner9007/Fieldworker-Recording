-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- context-sheets.sql: gis.context_sheets, every context recorded in the app
-- (with or without a surveyed shape), for printing paper-style A4 context
-- sheets from QGIS with qgis/context-sheet-a4.qpt.
--
-- geom (MultiPolygon, EPSG:27700) places each sheet's location plan, best first:
--   1. its excavated slot(s): context_no matches, or else the slot of its intervention
--   2. else a 1 m square round its context label point
--   3. else a 1 m square round the app's GPS point
-- Contexts with none of these still print, with an empty plan.
-- context_matrix (JSON text) lists the contexts of the same intervention, each as
-- [number, type, relationships], for the Harris matrix box (qgis/context-matrix.html).
-- A context with no intervention gets just itself.
-- Columns carry the same names as on the *_linked layers (context_type,
-- context_colour…), so the printed sheet and the form sheet share one design.
-- Rebuilt by gis.fw_build_linked_views() (linked-views.sql), so new app fields
-- appear here too. Run after linked-views.sql, then context-sheets-style.sql.

create or replace function gis.fw_build_context_sheets() returns void
language plpgsql as $fn$
declare cols text;
begin
  if to_regclass('fw_private.fw_contexts') is null then return; end if;
  select string_agg(case
      when column_name = 'number' then 'c.number::text as context_no'
      when column_name = 'site_code' then 'c.site_code'
      when column_name like 'context\_%' then format('c.%I', column_name)
      else format('c.%I as %I', column_name, 'context_' || column_name) end, ', ' order by ordinal_position)
    into cols
    from information_schema.columns
    where table_schema = 'fw_private' and table_name = 'fw_contexts' and column_name not in ('id', 'geom');
  drop view if exists gis.context_sheets;
  execute format($q$create view gis.context_sheets as
    select row_number() over (order by c.site_code, length(c.number::text), c.number::text)::bigint as fid, %s,
      true as context_recorded,
      extensions.st_multi(extensions.st_force2d(extensions.st_collectionextract(coalesce(
        (select extensions.st_union(e.geom) from gis.excavated_slots e
          where e.site_code = c.site_code and gis.fw_bare(e.context_no::text) = gis.fw_bare(c.number::text)),
        (select extensions.st_union(e.geom) from gis.excavated_slots e
          where e.site_code = c.site_code and nullif(trim(c.intervention), '') is not null
            and gis.fw_bare(e.intervention_no::text) = gis.fw_bare(c.intervention)),
        (select extensions.st_expand(extensions.st_centroid(extensions.st_collect(l.geom)), 0.5) from gis.context_labels l
          where l.site_code = c.site_code and gis.fw_bare(l.context_no::text) = gis.fw_bare(c.number::text)),
        extensions.st_expand(c.geom, 0.5)), 3)))::extensions.geometry(MultiPolygon, 27700) as geom,
      (select json_agg(json_build_array(x.number::text, x.context_type, coalesce(rr.data -> 'relationships', '[]'::jsonb))
              order by length(x.number::text), x.number::text)
        from fw_private.fw_contexts x join public.fw_records rr on rr.id = x.id
        where x.id = c.id or (x.site_code = c.site_code and nullif(trim(c.intervention), '') is not null
                              and gis.fw_bare(x.intervention) = gis.fw_bare(c.intervention)))::text as context_matrix
    from fw_private.fw_contexts c$q$, cols);
  comment on view gis.context_sheets is 'Every app context, for printing A4 context sheets (qgis/context-sheet-a4.qpt). Rebuilt by gis.fw_build_linked_views().';
  if exists (select 1 from pg_roles where rolname = 'qfield_editor') then
    grant select on gis.context_sheets to qfield_editor;
  end if;
end
$fn$;
revoke all on function gis.fw_build_context_sheets() from public;

select gis.fw_build_linked_views();
