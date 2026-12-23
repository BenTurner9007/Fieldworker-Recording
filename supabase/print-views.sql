-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- print-views.sql: tables for printing sample sheets and registers from QGIS.
--
--   gis.sample_sheets      one row per app sample, for qgis/sample-sheet-a4.qpt (one A4 sheet each)
--   gis.register_sites     one row per site: the atlas behind the register layouts (one run per site)
--   gis.register_contexts, register_interventions, register_features, register_trenches,
--   register_small_finds, register_bulk_finds, register_samples, register_drawings,
--   register_photos        the app's registers, one row per record, for qgis/register-*.qpt
--
-- All read only: they read the app records through fw_private (see linked-views.sql), so the
-- QGIS login (qfield_editor) can print them without any access to the app tables.
-- Rebuilt by gis.fw_build_linked_views(), which drops and remakes fw_private. Run after
-- linked-views.sql and context-sheets.sql.

-- A sort key that puts 2 before 10 and keeps letters (S2, SF10…) out of the way
create or replace function gis.fw_sort_no(v text) returns text
language sql immutable as $$ select lpad(coalesce(gis.fw_bare(v), ''), 12, '0') || coalesce(v, '') $$;

create or replace function gis.fw_build_print_views() returns void
language plpgsql as $fn$
begin
  if to_regclass('fw_private.fw_contexts') is null then return; end if;

  -- Photos have no linked GIS layer, so linked-views.sql makes no private copy: make one here
  if to_regclass('public.fw_photos') is not null then
    drop view if exists fw_private.fw_photos cascade;
    execute format('create view fw_private.fw_photos as %s', pg_get_viewdef('public.fw_photos'::regclass));
  end if;

  -- ---- Sample sheets ------------------------------------------------------------------
  -- geom places each sheet's location plan, best first: the surveyed sample point
  -- (gis.enviro_samples), its context's excavated slot, its context label, the app's GPS point.
  drop view if exists gis.sample_sheets;
  create view gis.sample_sheets as
  select row_number() over (order by s.site_code, gis.fw_sort_no(s.number))::bigint as fid,
    s.site_code, s.number as sample_no, s.context as sample_context, s.sample_type, s.purpose as sample_purpose,
    s.volume as sample_volume, s.containers as sample_containers, s.percent_of_deposit as sample_percent_of_deposit,
    s.level_z as sample_level_z, s.description as sample_description, s.recorder as sample_recorder,
    s.record_date as sample_record_date, s.updated_by as sample_updated_by, s.updated_at as sample_updated_at,
    c.context_type, c.intervention as context_intervention, c.feature as context_feature, c.trench as context_trench,
    c.description as context_description, c.interpretation as context_interpretation,
    c.dating_evidence as context_dating_evidence,
    pt.easting as survey_easting, pt.northing as survey_northing, pt.height as survey_height,
    pt.bucket_count as survey_bucket_count,
    case when pt.geom is not null then 'surveyed sample point'
         when slot.geom is not null then 'its context''s excavated slot'
         when lab.geom is not null then 'its context label'
         when s.geom is not null then 'the app''s GPS point' end as located_by,
    extensions.st_multi(extensions.st_force2d(extensions.st_collectionextract(coalesce(
      extensions.st_expand(pt.geom, 0.5), slot.geom, extensions.st_expand(lab.geom, 0.5),
      extensions.st_expand(extensions.st_transform(s.geom, 27700), 0.5)), 3)))::extensions.geometry(MultiPolygon, 27700) as geom
  from fw_private.fw_samples s
  left join lateral (select * from fw_private.fw_contexts x
                      where x.site_code = s.site_code and gis.fw_bare(x.number::text) = gis.fw_bare(s.context)
                      limit 1) c on true
  left join lateral (select e.easting, e.northing, e.height, e.bucket_count, extensions.st_centroid(e.geom) as geom
                       from gis.enviro_samples e
                      where e.site_code = s.site_code and gis.fw_bare(e.sample_no::text) = gis.fw_bare(s.number)
                      order by e.fid limit 1) pt on true
  left join lateral (select extensions.st_union(e.geom) as geom from gis.excavated_slots e
                      where e.site_code = s.site_code and gis.fw_bare(e.context_no::text) = gis.fw_bare(s.context)) slot on true
  left join lateral (select extensions.st_centroid(extensions.st_collect(l.geom)) as geom from gis.context_labels l
                      where l.site_code = s.site_code and gis.fw_bare(l.context_no::text) = gis.fw_bare(s.context)) lab on true;
  comment on view gis.sample_sheets is 'Every app sample, for printing A4 sample sheets (qgis/sample-sheet-a4.qpt). Rebuilt by gis.fw_build_linked_views().';

  -- ---- Registers ----------------------------------------------------------------------
  drop view if exists gis.register_sites;
  create view gis.register_sites as
  select row_number() over (order by p.site_code)::bigint as fid, p.site_code, max(p.name) as site_name,
    (select count(*) from fw_private.fw_contexts x where x.site_code = p.site_code) as contexts,
    (select count(*) from fw_private.fw_finds x where x.site_code = p.site_code) as small_finds,
    (select count(*) from fw_private.fw_samples x where x.site_code = p.site_code) as samples
  from public.fw_projects p where not p.deleted and coalesce(p.site_code, '') <> ''
  group by p.site_code;
  comment on view gis.register_sites is 'One row per site: the atlas behind the register layouts (qgis/register-*.qpt).';

  drop view if exists gis.register_contexts;
  create view gis.register_contexts as
  select row_number() over (order by site_code, gis.fw_sort_no(number::text))::bigint as fid, site_code,
    case when context_type = 'Cut' then '[' || number || ']' else '(' || number || ')' end as context_no,
    context_type, trench, area, intervention, feature, description, interpretation, recorder, record_date
  from fw_private.fw_contexts;

  drop view if exists gis.register_interventions;
  create view gis.register_interventions as
  select row_number() over (order by i.site_code, gis.fw_sort_no(i.number::text))::bigint as fid, i.site_code,
    i.number::text as intervention_no, i.intervention_type, i.feature, i.trench, i.percent_excavated, i.orientation,
    (select string_agg(case when x.context_type = 'Cut' then '[' || x.number || ']' else '(' || x.number || ')' end,
                       ' ' order by gis.fw_sort_no(x.number::text))
       from fw_private.fw_contexts x where x.site_code = i.site_code
        and gis.fw_bare(x.intervention) = gis.fw_bare(i.number::text)) as contexts,
    i.description, i.recorder, i.record_date
  from fw_private.fw_interventions i;

  drop view if exists gis.register_features;
  create view gis.register_features as
  select row_number() over (order by site_code, gis.fw_sort_no(number::text))::bigint as fid, site_code,
    number::text as feature_no, feature_type, trench, period, interpretation, description, recorder, record_date
  from fw_private.fw_features;

  drop view if exists gis.register_trenches;
  create view gis.register_trenches as
  select row_number() over (order by site_code, gis.fw_sort_no(number::text))::bigint as fid, site_code,
    number::text as trench_no, trench_type, purpose, length_m, width, depth_max, orientation,
    archaeology_present, backfilled, date_opened, recorder, record_date
  from fw_private.fw_trenches;

  drop view if exists gis.register_small_finds;
  create view gis.register_small_finds as
  select row_number() over (order by site_code, gis.fw_sort_no(number))::bigint as fid, site_code,
    number as find_no, context, material, object_type, count, period, bagged, description, recorder, record_date
  from fw_private.fw_finds;

  drop view if exists gis.register_bulk_finds;
  create view gis.register_bulk_finds as
  select row_number() over (order by site_code, gis.fw_sort_no(context), material)::bigint as fid, site_code,
    context, intervention, material, count, weight as weight_g, period, bagged, description, recorder, record_date
  from fw_private.fw_bulk_finds;

  drop view if exists gis.register_samples;
  create view gis.register_samples as
  select row_number() over (order by site_code, gis.fw_sort_no(number))::bigint as fid, site_code,
    number as sample_no, context, sample_type, purpose, volume as volume_l, containers, percent_of_deposit,
    level_z, description, recorder, record_date
  from fw_private.fw_samples;

  drop view if exists gis.register_drawings;
  create view gis.register_drawings as
  select row_number() over (order by site_code, gis.fw_sort_no(number))::bigint as fid, site_code,
    number as drawing_no, drawing_type, scale, sheet, contexts, description, recorder, record_date, intervention
  from fw_private.fw_drawings;

  if to_regclass('fw_private.fw_photos') is not null then
    drop view if exists gis.register_photos;
    create view gis.register_photos as
    select row_number() over (order by site_code, camera, gis.fw_sort_no(number::text))::bigint as fid, site_code,
      camera, number::text as jpeg_no, subject, contexts, facing, scales, recorder, record_date
    from fw_private.fw_photos;
  end if;

  if exists (select 1 from pg_roles where rolname = 'qfield_editor') then
    grant select on gis.sample_sheets, gis.register_sites, gis.register_contexts, gis.register_interventions,
      gis.register_features, gis.register_trenches, gis.register_small_finds, gis.register_bulk_finds,
      gis.register_samples, gis.register_drawings to qfield_editor;
    if to_regclass('gis.register_photos') is not null then grant select on gis.register_photos to qfield_editor; end if;
  end if;

  -- Drawing sheet scans (supabase/drawing-scans.sql), if that has been run
  if to_regprocedure('gis.fw_build_drawing_scans()') is not null then perform gis.fw_build_drawing_scans(); end if;
end
$fn$;
revoke all on function gis.fw_build_print_views() from public;

select gis.fw_build_linked_views();
