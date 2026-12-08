-- ============================================================================
-- gis-tidy.sql: tidy the QGIS survey layers in the gis schema and link them
-- to the Fieldworker app records.
--
-- What it does (all in one transaction: if any step fails, nothing changes):
--   1. Renames tables and columns to lower_case names with no spaces.
--   2. Rewrites the saved QGIS styles (public.layer_styles) to the new names.
--   3. Converts text dates to real timestamps.
--   4. Sorts out the Levels import columns (level type, trench number).
--   5. Adds site_code to every layer and fills existing rows with SITE CODE.
--   6. Creates *_linked views joining each layer to the app records.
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
-- App numbers carry a prefix (finds SF1, samples S1, drawings D1); the survey
-- may hold "1" or "SF1", so both are matched.

create or replace view gis.small_finds_linked as
select s.*, f.material, f.object_type, f.count as find_count, f.period,
       f.description as find_description, c.context_type,
       c.interpretation as context_interpretation, c.feature as feature_no
from gis.small_finds s
left join public.fw_finds f on f.site_code = s.site_code and f.number in (s.find_no, 'SF' || s.find_no)
left join public.fw_contexts c on c.site_code = s.site_code and c.number = s.context_no;

create or replace view gis.enviro_samples_linked as
select s.*, a.purpose, a.volume, a.containers, a.percent_of_deposit,
       a.description as sample_description, c.context_type,
       c.interpretation as context_interpretation, c.feature as feature_no
from gis.enviro_samples s
left join public.fw_samples a on a.site_code = s.site_code and a.number in (s.sample_no, 'S' || s.sample_no)
left join public.fw_contexts c on c.site_code = s.site_code and c.number = s.context_no;

create or replace view gis.bulk_finds_linked as
select b.*, c.context_type, c.interpretation as context_interpretation,
       c.feature as feature_no, c.intervention as intervention_no
from gis.bulk_finds b
left join public.fw_contexts c on c.site_code = b.site_code and c.number = b.context_no;

create or replace view gis.levels_linked as
select l.*, c.context_type, c.interpretation as context_interpretation,
       c.feature as feature_no, c.intervention as intervention_no
from gis.levels l
left join public.fw_contexts c on c.site_code = l.site_code and c.number = l.context_no;

create or replace view gis.drawing_points_linked as
select p.*, d.drawing_type as app_drawing_type, d.scale, d.contexts as drawn_contexts,
       d.description as drawing_description
from gis.drawing_points p
left join public.fw_drawings d on d.site_code = p.site_code and d.number in (p.drawing_no, 'D' || p.drawing_no);

create or replace view gis.site_plan_linked as
select p.*, f.feature_type, f.interpretation as feature_interpretation,
       f.period as feature_period, c.context_type,
       c.interpretation as context_interpretation
from gis.site_plan p
left join public.fw_features f on f.site_code = p.site_code and f.number = p.feature_no
left join public.fw_contexts c on c.site_code = p.site_code and c.number = p.context_no;

commit;

-- ---- Check: run this afterwards to see the result ---------------------------
-- select table_name, string_agg(column_name, ', ' order by ordinal_position)
-- from information_schema.columns where table_schema = 'gis'
-- group by 1 order by 1;
