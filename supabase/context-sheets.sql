-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- context-sheets.sql: gis.context_sheets, every context recorded in the app
-- (with or without a surveyed shape), for printing paper-style A4 context
-- sheets from QGIS with qgis/context-sheet-a4.qpt.
--
-- No geometry: add it in QGIS as a table and use it as the atlas coverage layer.
-- Columns carry the same names as on the *_linked layers (context_type,
-- context_colour…), so the printed sheet and the form sheet share one design.
-- Rebuilt by gis.fw_build_linked_views() (linked-views.sql), so new app fields
-- appear here too. Run after linked-views.sql.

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
  execute format('create view gis.context_sheets as select row_number() over (order by c.site_code, length(c.number::text), c.number::text)::bigint as fid, %s, true as context_recorded from fw_private.fw_contexts c', cols);
  comment on view gis.context_sheets is 'Every app context, for printing A4 context sheets (qgis/context-sheet-a4.qpt). Rebuilt by gis.fw_build_linked_views().';
  if exists (select 1 from pg_roles where rolname = 'qfield_editor') then
    grant select on gis.context_sheets to qfield_editor;
  end if;
end
$fn$;
revoke all on function gis.fw_build_context_sheets() from public;

select gis.fw_build_linked_views();
