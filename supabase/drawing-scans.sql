-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- drawing-scans.sql: photos / scans of drawing sheets, attached to drawing records in the app.
--
--   public.fw_drawing_files  one row per scan, for the app's team (and qgis/download-drawing-scans.py,
--                            which signs in as an app user and reads it through the REST API)
--   gis.drawing_scans        the same rows for QGIS (qfield_editor), placed at the drawing's surveyed
--                            points (gis.drawing_points), with project_file = 'drawing_scans/<file name>'
--                            so an Attachment widget finds the file in a drawing_scans folder next to
--                            the QGIS project
--
-- File names (e.g. LEI26_D4_3f9a1c2e.jpg) are built the same way as drawingScanFileName() in
-- js/export.js, so the app's ZIP and the QGIS download script give the same names. Keep them in step.
-- Run after print-views.sql. Safe to run again.

create or replace function public.fw_scan_ext(mime text) returns text
language sql immutable set search_path = '' as $$
  select case when mime ilike '%png%' then 'png' when mime ~* 'tiff?' then 'tif'
              when mime ilike '%webp%' then 'webp' else 'jpg' end
$$;

drop view if exists public.fw_drawing_files cascade;
create view public.fw_drawing_files with (security_invoker = true) as
select
  f.id,
  p.site_code,
  r.number::text as drawing_no,
  regexp_replace(coalesce(p.site_code, 'SITE'), '[^A-Za-z0-9_-]+', '_', 'g') || '_D' || r.number || '_' || left(f.id, 8)
    || '.' || public.fw_scan_ext(f.mime) as file_name,
  nullif(r.data ->> 'drawingType', '') as drawing_type,
  nullif(r.data ->> 'scale', '') as scale,
  nullif(r.data ->> 'sheet', '') as sheet,
  nullif(r.data ->> 'contexts', '') as contexts,
  nullif(r.data ->> 'description', '') as description,
  nullif(r.data ->> 'date', '')::date as record_date,
  f.mime,
  f.name as original_name,
  f.path as storage_path,
  f.updated_at
from public.fw_files f
join public.fw_records r on r.id = f.record_id
join public.fw_projects p on p.id = r.project_id
where r.type = 'drawing' and not f.deleted and not r.deleted and not p.deleted
  and f.path is not null;
grant select on public.fw_drawing_files to authenticated;
grant execute on function public.fw_scan_ext(text) to authenticated;

-- QGIS side: rebuilt with the other print views (fw_private is dropped and remade each time)
create or replace function gis.fw_build_drawing_scans() returns void
language plpgsql as $fn$
begin
  if to_regclass('fw_private.fw_contexts') is null or to_regclass('public.fw_drawing_files') is null then return; end if;

  drop view if exists fw_private.fw_drawing_files cascade;
  execute format('create view fw_private.fw_drawing_files as %s', pg_get_viewdef('public.fw_drawing_files'::regclass));

  -- One point per scan: the middle of the drawing's surveyed points (drawing_no 4, 4.1, 4.2…),
  -- or no position if it hasn't been surveyed yet (it still shows in the attribute table).
  drop view if exists gis.drawing_scans;
  create view gis.drawing_scans as
  select row_number() over (order by d.site_code, gis.fw_sort_no(d.drawing_no), d.file_name)::bigint as fid,
    d.site_code, d.drawing_no, d.file_name, 'drawing_scans/' || d.file_name as project_file,
    d.drawing_type, d.scale, d.sheet, d.contexts, d.description, d.record_date, d.original_name,
    d.updated_at, pt.n as survey_points,
    pt.geom::extensions.geometry(Point, 27700) as geom
  from fw_private.fw_drawing_files d
  left join lateral (
    select count(*)::int as n,
           extensions.st_centroid(extensions.st_collect(extensions.st_force2d(g.geom))) as geom
      from gis.drawing_points g
     where g.site_code = d.site_code and gis.fw_drawing_base(g.drawing_no) = gis.fw_bare(d.drawing_no)
  ) pt on true;

  if exists (select 1 from pg_roles where rolname = 'qfield_editor') then
    grant select on gis.drawing_scans to qfield_editor;
  end if;
end
$fn$;
revoke all on function gis.fw_build_drawing_scans() from public;

-- Hook it into the print views rebuild (print-views.sql calls it when it exists)
select gis.fw_build_linked_views();
