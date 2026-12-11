-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- ============================================================================
-- gis-tidy.sql: tidy the QGIS survey layers in the gis schema and link them
-- to the OpenTrowel app records.
--
-- What it does (all in one transaction: if any step fails, nothing changes):
--   1. Renames tables and columns to lower_case names with no spaces.
--   2. Rewrites the saved QGIS styles (public.layer_styles) to the new names.
--   3. Converts text dates to real timestamps.
--   4. Sorts out the Levels import columns (level type, trench number).
--   5. Adds site_code to every layer and fills existing rows with SITE CODE.
--   6. Rebuilds the *_linked views (see linked-views.sql) if that's been run.
--
-- Afterwards in QGIS: remove the old layers and re-add them from the Browser
-- (gis schema). The saved styles load automatically. Re-package QField.
--
-- Re-running is safe: renames only happen if the old name still exists.
-- ============================================================================

begin;

-- ---- SETTINGS: the site code given to EXISTING rows (check before running) --
create temp table tidy_settings on commit drop as
select 'BOS26'::text as site_code;

-- ---- Helpers (temporary, dropped at the end of the session) ---------------
create function pg_temp.restyle(s text, cols jsonb) returns text
language plpgsql immutable as $$
declare k text; v text; rx text;
begin
  if s is null then return null; end if;
  for k, v in select * from jsonb_each_text(cols) loop
    rx := regexp_replace(k, '([.^$*+?()\[\]{}|\\/-])', '\\\1', 'g');
    -- field references in attributes: field="Old", name="Old", attr="Old"
    s := regexp_replace(s, '((?:field|name|attr|fieldName|fieldname)=")' || rx || '"',
                        '\1' || v || '"', 'g');
    -- quoted field names inside expressions: &quot;Old&quot;
    s := replace(s, '&quot;' || k || '&quot;', '&quot;' || v || '&quot;');
  end loop;
  return s;
end $$;

create function pg_temp.tidy(p_old text, p_new text, cols jsonb) returns void
language plpgsql as $$
declare k text; v text; done jsonb := '{}';
begin
  if p_old <> p_new and to_regclass(format('gis.%I', p_old)) is not null then
    execute format('alter table gis.%I rename to %I', p_old, p_new);
  end if;
  -- only rename (and restyle) columns that really exist in this table
  for k, v in select * from jsonb_each_text(cols) loop
    if exists (select 1 from information_schema.columns
               where table_schema = 'gis' and table_name = p_new and column_name = k) then
      execute format('alter table gis.%I rename column %I to %I', p_new, k, v);
      done := done || jsonb_build_object(k, v);
    end if;
  end loop;
  update public.layer_styles
     set f_table_name = p_new,
         styleqml = pg_temp.restyle(styleqml::text, done)::xml,
         stylesld = pg_temp.restyle(stylesld::text, done)::xml,
         update_time = now()
   where f_table_schema = 'gis' and f_table_name in (p_old, p_new);
end $$;

create function pg_temp.to_timestamp(p_table text, p_col text) returns void
language plpgsql as $$
begin
  if (select data_type from information_schema.columns
      where table_schema = 'gis' and table_name = p_table and column_name = p_col)
     in ('character varying', 'text') then
    execute format('alter table gis.%I alter column %I type timestamp using nullif(trim(%I), '''')::timestamp',
                   p_table, p_col, p_col);
  end if;
end $$;

-- ---- 1 & 2. Rename tables, columns and styles ------------------------------
-- Columns shared by most layers
create temp table tidy_common on commit drop as
select '{"Easting":"easting","Northing":"northing","Height":"height","Layer":"source_layer",
         "Date":"survey_date","Date Surveyed":"survey_date","Date Surve":"survey_date"}'::jsonb as cols;

select pg_temp.tidy(o, n, (select cols from tidy_common) || c::jsonb) from (values
  ('BreakofSlope', 'break_of_slope',
     '{"Type":"slope_type"}'),
  ('Bulk Finds', 'bulk_finds',
     '{"Context Nu":"context_no","Number of":"bag_count","Finds Type":"finds_type"}'),
  ('Drawing Points', 'drawing_points',
     '{"Sheet Numb":"sheet_no","Drawing Po":"drawing_no","Type":"drawing_type",
       "Context Nu":"context_no","field_6":"import_note"}'),
  ('Enviro Samples', 'enviro_samples',
     '{"Sample Number":"sample_no","Context Number":"context_no","Sample Type":"sample_type",
       "Number of Buckets/Bags":"bucket_count"}'),
  ('Ground Control Points', 'ground_control_points',
     '{"Control Point Number":"point_no"}'),
  ('Levels', 'levels',
     '{"Context Nu":"level_type","field_6":"import_note"}'),
  ('Limit of Excavation', 'limit_of_excavation',
     '{"Area":"area_m2"}'),
  ('Small_finds', 'small_finds',
     '{"Small Find Number":"find_no","Context Number":"context_no","Finds Type":"finds_type"}'),
  ('plan_digitisation_template', 'plan_digitisation_template',
     '{"Line Type":"line_type","Last User":"last_user"}'),
  ('section_drawing_template', 'section_drawing_template',
     '{"line type":"line_type","Last User":"last_user","Cut Label":"cut_label",
       "Fill Label":"fill_label","Drawing Info":"drawing_info","Scale":"scale"}'),
  ('site_plan', 'site_plan',
     '{"Type":"plan_type","Phase":"phase","Feature Number":"feature_no","Context Number":"context_no"}'),
  ('trench_location', 'trench_location',
     '{"Trench Number":"trench_no","Archaeology Present?":"archaeology_present",
       "Archaeology Recorded?":"archaeology_recorded","Backfilled?":"backfilled","Free Text":"notes"}'),
  ('watching_brief_area_monitored', 'watching_brief_area_monitored',
     '{"Archaeology Present?":"archaeology_present"}')
) as t(o, n, c);

-- ---- 3. Text dates to timestamps --------------------------------------------
select pg_temp.to_timestamp(t, 'survey_date') from unnest(array[
  'break_of_slope', 'bulk_finds', 'drawing_points', 'enviro_samples', 'ground_control_points',
  'levels', 'small_finds', 'trench_location', 'watching_brief_area_monitored']) t;

-- ---- 4. Levels: pull trench number and level type out of the import column --
alter table gis.levels add column if not exists trench_no text;
alter table gis.levels add column if not exists context_no text;
update gis.levels set trench_no = substring(import_note from 'Trench_No=(\S+)')
 where trench_no is null and import_note ~ 'Trench_No=';
update gis.levels set level_type = nullif(trim(substring(import_note from 'Type=(.*)$')), '')
 where level_type is null and import_note ~ 'Type=';

-- ---- 5. site_code on every layer --------------------------------------------
do $$
declare t text;
begin
  for t in select table_name from information_schema.tables
           where table_schema = 'gis' and table_type = 'BASE TABLE' loop
    execute format('alter table gis.%I add column if not exists site_code text', t);
    -- excavated_slots is left alone: it already has site codes (check its blank row by hand)
    if t <> 'excavated_slots' then
      execute format('update gis.%I set site_code = (select site_code from tidy_settings) where site_code is null', t);
    end if;
    execute format('create index if not exists %I on gis.%I (site_code)', t || '_site_code_idx', t);
  end loop;
end $$;

-- ---- 6. Linked views ----------------------------------------------------------
-- Now built by supabase/linked-views.sql (every app field, kept up to date).
do $$ begin
  if to_regprocedure('gis.fw_build_linked_views()') is not null then
    perform gis.fw_build_linked_views();
  end if;
end $$;

commit;

-- ---- Check: run this afterwards to see the result ---------------------------
-- select table_name, string_agg(column_name, ', ' order by ordinal_position)
-- from information_schema.columns where table_schema = 'gis'
-- group by 1 order by 1;
