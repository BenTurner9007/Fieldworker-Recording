-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- Health and safety (js/safety.js, the H&S record types in js/schema.js). Run after schema.sql,
-- record-history.sql and security-dec26.sql. Safe to run again.
--
--   1. fw_records.created_by: who first saved each record (set by the database, kept on edits)
--   2. Incidents and near misses are private: seen only by supervisors, admins and the person
--      who reported it (they can hold names, injuries and medical details). The same goes for
--      their photos and their change history.
--   3. gis.buried_services: a line layer for services found by the cable avoidance scan or on
--      plans, drawn in QGIS / QField, coloured by the usual utility colours
--   4. public.fw_health_safety: one row per project with its H&S figures (for QGIS / reports)
--   5. Views: fw_incidents, fw_briefings, fw_risk_assessments, fw_plant_checks, fw_vehicle_checks, fw_drive_log,
--      fw_safety_equipment, fw_hazards,
--      and the new columns on fw_trenches and fw_staff_log
--   6. PDFs allowed in the photo bucket (documents attached to records)
--
-- To remove: drop view public.fw_health_safety; drop table gis.buried_services; put back the
-- policies from security-dec26.sql; drop functions public.fw_storage_visible(text), public.fw_record_visible(text, text) and public.fw_file_visible(text).

-- ---- 1. Who made each record ---------------------------------------------------------------
alter table public.fw_records add column if not exists created_by text;
comment on column public.fw_records.created_by is 'Email of the person whose phone first saved the record to the database. Kept when others edit it.';
update public.fw_records set created_by = synced_by where created_by is null and synced_by is not null;

create or replace function public.fw_keep_creator() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.jwt() ->> 'email', new.created_by);
  else
    new.created_by := coalesce(old.created_by, new.created_by);
  end if;
  return new;
end $$;
drop trigger if exists fw_records_creator on public.fw_records;
create trigger fw_records_creator before insert or update on public.fw_records
  for each row execute function public.fw_keep_creator();

-- ---- 2. Incidents: supervisors, admins and the reporter only --------------------------------
-- Can this person see a record of this type made by this person? (Staff logs: supervisors only.)
create or replace function public.fw_record_visible(p_type text, p_created_by text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.fw_is_member()
     and (p_type is distinct from 'staff' or public.fw_is_supervisor())
     and (p_type is distinct from 'incident' or public.fw_is_supervisor()
          or lower(p_created_by) = lower(auth.jwt() ->> 'email'))
$$;
revoke all on function public.fw_record_visible(text, text) from public, anon;
grant execute on function public.fw_record_visible(text, text) to authenticated;

-- A file is visible unless it belongs to a record this person can't see
create or replace function public.fw_file_visible(p_record_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.fw_is_member() and not exists (
    select 1 from public.fw_records r
     where r.id = p_record_id and r.type in ('incident', 'staff')
       and not public.fw_record_visible(r.type, r.created_by))
$$;
revoke all on function public.fw_file_visible(text) from public, anon;
grant execute on function public.fw_file_visible(text) to authenticated;

drop policy if exists "team can read" on public.fw_records;
create policy "team can read" on public.fw_records for select to authenticated
  using (public.fw_record_visible(type, created_by));
drop policy if exists "team can add" on public.fw_records;
create policy "team can add" on public.fw_records for insert to authenticated
  with check (public.fw_is_member() and (type <> all (array['staff', 'formdef']) or public.fw_is_supervisor()));
drop policy if exists "team can change" on public.fw_records;
create policy "team can change" on public.fw_records for update to authenticated
  using (public.fw_is_member() and (type <> all (array['staff', 'formdef']) or public.fw_is_supervisor())
         and public.fw_record_visible(type, created_by))
  with check (public.fw_is_member() and (type <> all (array['staff', 'formdef']) or public.fw_is_supervisor()));

drop policy if exists "team can read" on public.fw_files;
create policy "team can read" on public.fw_files for select to authenticated
  using (public.fw_file_visible(record_id));

-- The stored picture itself: hidden too when its file row is. The check runs in a SECURITY
-- DEFINER function because the file row is itself hidden from the person asking: looked up
-- with their rights it would never be found, and the picture would be shown.
create or replace function public.fw_storage_visible(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.fw_is_member() and not exists (
    select 1 from public.fw_files f
     where f.path = p_name and not public.fw_file_visible(f.record_id))
$$;
revoke all on function public.fw_storage_visible(text) from public, anon;
grant execute on function public.fw_storage_visible(text) to authenticated;
drop policy if exists "fw team read photos" on storage.objects;
create policy "fw team read photos" on storage.objects for select to authenticated
  using (bucket_id = 'fieldwork-photos' and public.fw_storage_visible(name));
create index if not exists fw_files_path on public.fw_files (path);

drop policy if exists "team can read history" on public.fw_record_changes;
create policy "team can read history" on public.fw_record_changes for select to authenticated
  using (public.fw_is_member() and ((type <> all (array['staff', 'incident'])) or public.fw_is_supervisor()));

-- ---- 3. Buried services layer -------------------------------------------------------------
create table if not exists gis.buried_services (
  fid bigint generated by default as identity primary key,
  site_code text,
  service_type text,
  status text,
  depth_m double precision,
  located_by text,
  located_on date,
  notes text,
  geom extensions.geometry(LineString, 27700)
);
create index if not exists buried_services_geom on gis.buried_services using gist (geom);
comment on table gis.buried_services is 'Buried services: one line per cable or pipe found by the cable avoidance scan (CAT and Genny), seen in a trench or taken from the utility plans. Keep machines and hand digging away from them.';

do $$
declare seq text;
begin
  if to_regprocedure('gis.fw_attach_site_boundary()') is not null then perform gis.fw_attach_site_boundary(); end if;
  if to_regprocedure('public.fw_gis_stamp()') is not null then
    alter table gis.buried_services add column if not exists edited_by text;
    alter table gis.buried_services add column if not exists edited_at timestamptz;
    drop trigger if exists fw_gis_stamp on gis.buried_services;
    create trigger fw_gis_stamp before insert or update on gis.buried_services for each row execute function public.fw_gis_stamp();
  end if;
  if exists (select 1 from pg_roles where rolname = 'qfield_editor') then
    grant select, insert, update, delete on gis.buried_services to qfield_editor;
    seq := pg_get_serial_sequence('gis.buried_services', 'fid');
    if seq is not null then execute format('grant usage, select on sequence %s to qfield_editor', seq); end if;
  end if;
end $$;

-- QGIS style: the usual UK utility colours (NJUG), a value list for service_type and status
delete from public.layer_styles where f_table_schema = 'gis' and f_table_name = 'buried_services';
insert into public.layer_styles (f_table_catalog, f_table_schema, f_table_name, f_geometry_column, stylename, styleqml, stylesld, useasdefault, description, owner, update_time, type)
select current_database(), 'gis', 'buried_services', 'geom', 'buried_services_style', format($qml$<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>
<qgis version="3.34.0" styleCategories="AllStyleCategories" labelsEnabled="1">
 <renderer-v2 type="categorizedSymbol" attr="service_type" symbollevels="0" enableorderby="0" forceraster="0" referencescale="-1">
  <categories>%s</categories>
  <symbols>%s</symbols>
 </renderer-v2>
 <labeling type="simple"><settings calloutType="simple">
  <text-style fieldName="service_type || coalesce(' ' || depth_m || ' m', '')" isExpression="1" fontSize="8" textColor="17,24,39,255"><text-buffer bufferDraw="1" bufferSize="0.8" bufferColor="255,255,255,255"/></text-style>
  <placement placement="2" dist="1"/>
 </settings></labeling>
 <fieldConfiguration>
  <field name="service_type"><editWidget type="ValueMap"><config><Option type="Map"><Option name="map" type="List">%s</Option></Option></config></editWidget></field>
  <field name="status"><editWidget type="ValueMap"><config><Option type="Map"><Option name="map" type="List">%s</Option></Option></config></editWidget></field>
 </fieldConfiguration>
 <layerGeometryType>1</layerGeometryType>
</qgis>$qml$,
  string_agg(format('<category render="true" symbol="%s" value="%s" label="%s"/>', i - 1, v, v), '' order by i),
  string_agg(format('<symbol type="line" name="%s" alpha="1" clip_to_extent="1" force_rhr="0"><layer class="SimpleLine" enabled="1" locked="0" pass="0"><Option type="Map"><Option name="line_color" type="QString" value="%s"/><Option name="line_width" type="QString" value="0.8"/><Option name="line_width_unit" type="QString" value="MM"/><Option name="line_style" type="QString" value="%s"/></Option></layer></symbol>', i - 1, c, d), '' order by i),
  string_agg(format('<Option type="Map"><Option name="%s" type="QString" value="%s"/></Option>', v, v), '' order by i),
  (select string_agg(format('<Option type="Map"><Option name="%s" type="QString" value="%s"/></Option>', s, s), '') from unnest(array['Located (CAT and Genny)', 'Seen (exposed)', 'From plans only', 'Disused / dead', 'Not known']) s))::xml,
  null, true, 'Buried services: coloured by service (electric red, gas yellow, water blue, telecoms green, sewer brown), labelled with depth', 'postgres', now(), 'LineString'
from (values (1, 'Electric', '220,38,38,255', 'solid'), (2, 'Gas', '234,179,8,255', 'solid'), (3, 'Water', '37,99,235,255', 'solid'),
             (4, 'Telecoms', '22,163,74,255', 'solid'), (5, 'Sewer or drain', '120,72,32,255', 'solid'), (6, 'Oil or fuel', '17,24,39,255', 'solid'),
             (7, 'Street lighting', '249,115,22,255', 'solid'), (8, 'Unknown', '219,39,119,255', 'dash')) as x(i, v, c, d);

-- Minutes at the wheel on a drive log journey: set off to arrived (past midnight is fine), less breaks.
-- Keep in step with driveMinutes() in js/safety.js.
create or replace function public.fw_drive_minutes(d jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select case when d ->> 'departed' ~ '^\d{1,2}:\d\d' and d ->> 'arrived' ~ '^\d{1,2}:\d\d' then round(greatest(0,
    ((extract(epoch from (substring(d ->> 'arrived' from '^\d{1,2}:\d\d')::time - substring(d ->> 'departed' from '^\d{1,2}:\d\d')::time)) / 60 + 1440)::numeric % 1440)
    - coalesce(nullif(d ->> 'breakMins', '')::numeric, 0))) end
$$;

-- ---- 4. H&S figures per project (what the app's H&S summary shows) -------------------------
-- Runs with the caller's rights, so each person's figures only count what they may see.
create or replace view public.fw_health_safety with (security_invoker = true) as
with r as (select * from public.fw_records where not deleted)
select p.id as project_id, p.site_code, p.name,
  (select count(*) from r where r.project_id = p.id and r.type = 'incident') as incidents,
  (select count(*) from r where r.project_id = p.id and r.type = 'incident' and r.data ->> 'kind' = 'Near miss') as near_misses,
  (select count(*) from r where r.project_id = p.id and r.type = 'incident'
     and (coalesce((r.data ->> 'riddorSpecified')::boolean, false) or coalesce((r.data ->> 'riddorOver7')::boolean, false)
       or coalesce((r.data ->> 'riddorPublic')::boolean, false) or coalesce((r.data ->> 'riddorDangerous')::boolean, false)
       or coalesce((r.data ->> 'riddorDisease')::boolean, false))) as riddor_reportable,
  (select count(*) from r where r.project_id = p.id and r.type = 'incident' and not coalesce((r.data ->> 'closed')::boolean, false)) as incidents_open,
  (select count(*) from r where r.project_id = p.id and r.type = 'briefing' and r.data ->> 'kind' not ilike '%induction%') as toolbox_talks,
  (select count(*) from r where r.project_id = p.id and r.type = 'briefing' and r.data ->> 'kind' ilike '%induction%') as inductions,
  (select count(*) from r where r.project_id = p.id and r.type = 'plantcheck') as plant_checks,
  (select count(*) from r where r.project_id = p.id and r.type = 'plantcheck' and r.data ->> 'safe' = 'Not safe to use') as plant_not_safe,
  (select count(*) from r where r.project_id = p.id and r.type = 'equipment' and r.data ->> 'nextDue' ~ '^\d{4}-\d\d-\d\d$'
     and (r.data ->> 'nextDue')::date < current_date and coalesce(r.data ->> 'status', '') not in ('Out of use', 'Gone')) as equipment_overdue,
  (select count(*) from r where r.project_id = p.id and r.type = 'hazard' and coalesce(r.data ->> 'status', 'Active') <> 'Removed') as hazards_active,
  (select count(*) from r where r.project_id = p.id and r.type = 'trench'
     and not (r.data ->> 'catScan' = 'Yes' and coalesce(r.data ->> 'permit', '') <> '')) as trenches_without_permit,
  (select count(*) from r where r.project_id = p.id and r.type = 'vehiclecheck') as vehicle_checks,
  (select count(*) from r where r.project_id = p.id and r.type = 'vehiclecheck' and r.data ->> 'safe' = 'Not safe to drive') as vehicles_not_safe,
  (select count(*) from r where r.project_id = p.id and r.type = 'drive') as journeys,
  (select round(coalesce(sum(public.fw_drive_minutes(r.data)), 0) / 60.0, 1) from r where r.project_id = p.id and r.type = 'drive') as driving_hours
from public.fw_projects p where not p.deleted;
comment on view public.fw_health_safety is 'Health and safety figures for each project: incidents, RIDDOR, toolbox talks, inductions, plant checks, equipment, hazards, vehicle checks and driving. Incidents count only those you may see.';
grant select on public.fw_health_safety to authenticated;

-- ---- 5. Views for QGIS and exports ---------------------------------------------------------
-- The trench and staff log views gain their new columns at the end (so they are extended in
-- place: also in views.sql and site-diary.sql); the H&S registers get a view each, as
-- tools/make-views.mjs would make them. All run with the caller's rights, so incidents follow
-- the rules above.
create or replace view public.fw_trenches with (security_invoker = true) as
select
  r.id,
  p.site_code,
  r.number as number,
  nullif(r.data ->> 'trenchType', '') as trench_type,
  nullif(r.data ->> 'purpose', '') as purpose,
  nullif(r.data ->> 'length', '')::numeric as length_m,
  nullif(r.data ->> 'width', '')::numeric as width,
  nullif(r.data ->> 'area', '')::numeric as area,
  nullif(r.data ->> 'depthMax', '')::numeric as depth_max,
  nullif(r.data ->> 'orientation', '') as orientation,
  nullif(r.data ->> 'topsoilDepth', '')::numeric as topsoil_depth,
  nullif(r.data ->> 'subsoilDepth', '')::numeric as subsoil_depth,
  nullif(r.data ->> 'levelTop', '')::numeric as level_top,
  nullif(r.data ->> 'levelNatural', '')::numeric as level_natural,
  nullif(r.data ->> 'natural', '') as natural,
  nullif(r.data ->> 'machine', '') as machine,
  nullif(r.data ->> 'dateOpened', '')::date as date_opened,
  nullif(r.data ->> 'archaeologyPresent', '') as archaeology_present,
  nullif(r.data ->> 'archaeologyRecorded', '') as archaeology_recorded,
  nullif(r.data ->> 'backfilled', '') as backfilled,
  nullif(r.data ->> 'description', '') as description,
  nullif(r.data ->> 'notes', '') as notes,
  nullif(r.data ->> 'recorder', '') as recorder,
  nullif(r.data ->> 'date', '')::date as record_date,
  r.data -> 'location' ->> 'gridRef' as grid_ref,
  nullif(r.data -> 'location' ->> 'accuracy', '')::numeric as gps_accuracy_m,
  r.latitude,
  r.longitude,
  r.easting,
  r.northing,
  r.geom,
  r.updated_by,
  r.updated_at,
  r.synced_at,
  -- services and permit to dig (health-safety.sql), last so the view can be extended in place
  nullif(r.data ->> 'servicePlans', '') as service_plans,
  nullif(r.data ->> 'catScan', '') as cat_scan,
  nullif(r.data ->> 'catBy', '') as cat_by,
  nullif(r.data ->> 'catDate', '')::date as cat_date,
  nullif(r.data ->> 'catKit', '') as cat_kit,
  nullif(r.data ->> 'servicesFound', '') as services_found,
  nullif(r.data ->> 'permit', '') as permit,
  nullif(r.data ->> 'permitBy', '') as permit_by,
  nullif(r.data ->> 'permitNo', '') as permit_no
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
where r.type = 'trench' and not r.deleted and not p.deleted;
grant select on public.fw_trenches to authenticated;

create or replace view public.fw_staff_log with (security_invoker = true) as
select
  r.id,
  p.site_code,
  nullif(r.data ->> 'date', '')::date as log_date,
  nullif(r.data ->> 'recorder', '') as supervisor,
  nullif(r.data ->> 'dayStart', '') as day_start,
  nullif(r.data ->> 'dayEnd', '') as day_end,
  nullif(r.data ->> 'breakMins', '')::numeric as unpaid_break_mins,
  (select count(*) from jsonb_array_elements(coalesce(r.data -> 'staff', '[]'::jsonb)) s where nullif(s ->> 'name', '') is not null) as head_count,
  (select string_agg(s ->> 'name', ', ') from jsonb_array_elements(coalesce(r.data -> 'staff', '[]'::jsonb)) s where nullif(s ->> 'name', '') is not null) as staff_names,
  nullif(r.data ->> 'visitors', '') as visitors,
  nullif(r.data ->> 'briefing', '') as briefing,
  nullif(r.data ->> 'plant', '') as plant,
  nullif(r.data ->> 'notes', '') as notes,
  r.updated_by,
  r.updated_at,
  -- the daily safety check (health-safety.sql): Yes, No or N/A each
  nullif(r.data ->> 'chkWelfare', '') as chk_welfare,
  nullif(r.data ->> 'chkFirstAid', '') as chk_first_aid,
  nullif(r.data ->> 'chkFire', '') as chk_fire,
  nullif(r.data ->> 'chkEmergency', '') as chk_emergency,
  nullif(r.data ->> 'chkEdges', '') as chk_edges,
  nullif(r.data ->> 'chkSpoil', '') as chk_spoil,
  nullif(r.data ->> 'chkAccess', '') as chk_access,
  nullif(r.data ->> 'chkSupport', '') as chk_support,
  nullif(r.data ->> 'chkServices', '') as chk_services,
  nullif(r.data ->> 'chkPlant', '') as chk_plant,
  nullif(r.data ->> 'chkWeather', '') as chk_weather,
  nullif(r.data ->> 'chkPPE', '') as chk_ppe,
  nullif(r.data ->> 'chkActions', '') as chk_actions,
  (select count(*) from unnest(array[r.data ->> 'chkWelfare', r.data ->> 'chkFirstAid', r.data ->> 'chkFire', r.data ->> 'chkEmergency', r.data ->> 'chkEdges', r.data ->> 'chkSpoil', r.data ->> 'chkAccess', r.data ->> 'chkSupport', r.data ->> 'chkServices', r.data ->> 'chkPlant', r.data ->> 'chkWeather', r.data ->> 'chkPPE']) a where a = 'No')::int as chk_no_count
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
where r.type = 'staff' and not r.deleted and not p.deleted;
grant select on public.fw_staff_log to authenticated;

drop view if exists public.fw_incidents cascade; -- the QGIS *_linked views are rebuilt at the end
create view public.fw_incidents with (security_invoker = true) as
select
  r.id,
  p.site_code,
  r.number as number,
  nullif(r.data ->> 'kind', '') as kind,
  nullif(r.data ->> 'date', '')::date as record_date,
  nullif(r.data ->> 'time', '') as time,
  nullif(r.data ->> 'recorder', '') as recorder,
  nullif(r.data ->> 'area', '') as area,
  nullif(r.data ->> 'people', '') as people,
  nullif(r.data ->> 'description', '') as description,
  nullif(r.data ->> 'injury', '') as injury,
  nullif(r.data ->> 'firstAid', '') as first_aid,
  nullif(r.data ->> 'firstAider', '') as first_aider,
  nullif(r.data ->> 'treatment', '') as treatment,
  nullif(r.data ->> 'timeOff', '') as time_off,
  coalesce((r.data ->> 'riddorSpecified')::boolean, false) as riddor_specified,
  coalesce((r.data ->> 'riddorOver7')::boolean, false) as riddor_over7,
  coalesce((r.data ->> 'riddorPublic')::boolean, false) as riddor_public,
  coalesce((r.data ->> 'riddorDangerous')::boolean, false) as riddor_dangerous,
  coalesce((r.data ->> 'riddorDisease')::boolean, false) as riddor_disease,
  coalesce((r.data ->> 'riddorReported')::boolean, false) as riddor_reported,
  nullif(r.data ->> 'riddorRef', '') as riddor_ref,
  nullif(r.data ->> 'immediateAction', '') as immediate_action,
  nullif(r.data ->> 'cause', '') as cause,
  nullif(r.data ->> 'actions', '') as actions,
  nullif(r.data ->> 'actionOwner', '') as action_owner,
  nullif(r.data ->> 'actionDue', '')::date as action_due,
  coalesce((r.data ->> 'closed')::boolean, false) as closed,
  nullif(r.data ->> 'closedBy', '') as closed_by,
  r.data -> 'location' ->> 'gridRef' as grid_ref,
  nullif(r.data -> 'location' ->> 'accuracy', '')::numeric as gps_accuracy_m,
  r.latitude,
  r.longitude,
  r.easting,
  r.northing,
  r.geom,
  r.updated_by,
  r.updated_at,
  r.synced_at
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
where r.type = 'incident' and not r.deleted and not p.deleted;
grant select on public.fw_incidents to authenticated;

drop view if exists public.fw_briefings cascade; -- the QGIS *_linked views are rebuilt at the end
create view public.fw_briefings with (security_invoker = true) as
select
  r.id,
  p.site_code,
  r.number as number,
  nullif(r.data ->> 'kind', '') as kind,
  nullif(r.data ->> 'topic', '') as topic,
  nullif(r.data ->> 'topicOther', '') as topic_other,
  nullif(r.data ->> 'date', '')::date as record_date,
  nullif(r.data ->> 'time', '') as time,
  nullif(r.data ->> 'givenBy', '') as given_by,
  nullif(r.data ->> 'recorder', '') as recorder,
  (select string_agg(a, '; ') from jsonb_array_elements_text(case when jsonb_typeof(r.data -> 'attendees') = 'array' then r.data -> 'attendees' else '[]'::jsonb end) a) as attendees,
  nullif(r.data ->> 'attendeesOther', '') as attendees_other,
  nullif(r.data ->> 'content', '') as content,
  coalesce((r.data ->> 'signedSheet')::boolean, false) as signed_sheet,
  r.data -> 'location' ->> 'gridRef' as grid_ref,
  nullif(r.data -> 'location' ->> 'accuracy', '')::numeric as gps_accuracy_m,
  r.latitude,
  r.longitude,
  r.easting,
  r.northing,
  r.geom,
  r.updated_by,
  r.updated_at,
  r.synced_at
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
where r.type = 'briefing' and not r.deleted and not p.deleted;
grant select on public.fw_briefings to authenticated;

drop view if exists public.fw_rams cascade; -- replaced by the dynamic risk assessments (the RAMS are kept outside the app)
drop view if exists public.fw_risk_assessments cascade; -- the QGIS *_linked views are rebuilt at the end
create view public.fw_risk_assessments with (security_invoker = true) as
select
  r.id,
  p.site_code,
  r.number as number,
  nullif(r.data ->> 'date', '')::date as record_date,
  nullif(r.data ->> 'time', '') as time,
  nullif(r.data ->> 'recorder', '') as assessed_by,
  nullif(r.data ->> 'reason', '') as reason,
  nullif(r.data ->> 'task', '') as task,
  nullif(r.data ->> 'taskOther', '') as task_other,
  nullif(r.data ->> 'area', '') as area,
  nullif(r.data ->> 'conditions', '') as conditions,
  (select string_agg(a, '; ') from jsonb_array_elements_text(case when jsonb_typeof(r.data -> 'hazards') = 'array' then r.data -> 'hazards' else '[]'::jsonb end) a) as hazards,
  nullif(r.data ->> 'hazardsOther', '') as hazards_other,
  nullif(r.data ->> 'riskBefore', '') as risk_before,
  (select string_agg(a, '; ') from jsonb_array_elements_text(case when jsonb_typeof(r.data -> 'controls') = 'array' then r.data -> 'controls' else '[]'::jsonb end) a) as controls,
  nullif(r.data ->> 'controlsOther', '') as controls_other,
  nullif(r.data ->> 'riskAfter', '') as risk_after,
  nullif(r.data ->> 'decision', '') as decision,
  nullif(r.data ->> 'supervisorTold', '') as supervisor_told,
  nullif(r.data ->> 'restart', '') as restart,
  (r.data ->> 'decision' = 'Stop: tell the supervisor' and coalesce(trim(r.data ->> 'restart'), '') = '') as work_stopped,
  (select string_agg(a, '; ') from jsonb_array_elements_text(case when jsonb_typeof(r.data -> 'briefed') = 'array' then r.data -> 'briefed' else '[]'::jsonb end) a) as briefed,
  nullif(r.data ->> 'briefedOther', '') as briefed_other,
  nullif(r.data ->> 'review', '') as review,
  r.data -> 'location' ->> 'gridRef' as grid_ref,
  nullif(r.data -> 'location' ->> 'accuracy', '')::numeric as gps_accuracy_m,
  r.latitude,
  r.longitude,
  r.easting,
  r.northing,
  r.geom,
  r.updated_by,
  r.updated_at,
  r.synced_at
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
where r.type = 'dra' and not r.deleted and not p.deleted;
grant select on public.fw_risk_assessments to authenticated;

drop view if exists public.fw_plant_checks cascade; -- the QGIS *_linked views are rebuilt at the end
create view public.fw_plant_checks with (security_invoker = true) as
select
  r.id,
  p.site_code,
  r.number as number,
  nullif(r.data ->> 'machine', '') as machine,
  nullif(r.data ->> 'plantId', '') as plant_id,
  nullif(r.data ->> 'date', '')::date as record_date,
  nullif(r.data ->> 'operator', '') as operator,
  nullif(r.data ->> 'cardSeen', '') as card_seen,
  nullif(r.data ->> 'banksman', '') as banksman,
  nullif(r.data ->> 'recorder', '') as recorder,
  nullif(r.data ->> 'pcTracks', '') as pc_tracks,
  nullif(r.data ->> 'pcHydraulics', '') as pc_hydraulics,
  nullif(r.data ->> 'pcFluids', '') as pc_fluids,
  nullif(r.data ->> 'pcLights', '') as pc_lights,
  nullif(r.data ->> 'pcAlarms', '') as pc_alarms,
  nullif(r.data ->> 'pcVision', '') as pc_vision,
  nullif(r.data ->> 'pcHitch', '') as pc_hitch,
  nullif(r.data ->> 'pcBucket', '') as pc_bucket,
  nullif(r.data ->> 'pcSeatbelt', '') as pc_seatbelt,
  nullif(r.data ->> 'pcExtinguisher', '') as pc_extinguisher,
  nullif(r.data ->> 'pcSpillKit', '') as pc_spill_kit,
  nullif(r.data ->> 'defects', '') as defects,
  nullif(r.data ->> 'safe', '') as safe,
  r.data -> 'location' ->> 'gridRef' as grid_ref,
  nullif(r.data -> 'location' ->> 'accuracy', '')::numeric as gps_accuracy_m,
  r.latitude,
  r.longitude,
  r.easting,
  r.northing,
  r.geom,
  r.updated_by,
  r.updated_at,
  r.synced_at
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
where r.type = 'plantcheck' and not r.deleted and not p.deleted;
grant select on public.fw_plant_checks to authenticated;

drop view if exists public.fw_vehicle_checks cascade;
create view public.fw_vehicle_checks with (security_invoker = true) as
select
  r.id,
  p.site_code,
  upper(nullif(r.data ->> 'reg', '')) as reg,
  nullif(r.data ->> 'vehicle', '') as vehicle,
  nullif(r.data ->> 'owner', '') as owner,
  nullif(r.data ->> 'date', '')::date as record_date,
  nullif(r.data ->> 'driver', '') as driver,
  nullif(r.data ->> 'odometer', '')::numeric as odometer,
  nullif(r.data ->> 'vcTyres', '') as vc_tyres,
  nullif(r.data ->> 'vcLights', '') as vc_lights,
  nullif(r.data ->> 'vcVision', '') as vc_vision,
  nullif(r.data ->> 'vcBrakes', '') as vc_brakes,
  nullif(r.data ->> 'vcFluids', '') as vc_fluids,
  nullif(r.data ->> 'vcWarnings', '') as vc_warnings,
  nullif(r.data ->> 'vcSeatbelts', '') as vc_seatbelts,
  nullif(r.data ->> 'vcBody', '') as vc_body,
  nullif(r.data ->> 'vcLoad', '') as vc_load,
  nullif(r.data ->> 'vcKit', '') as vc_kit,
  nullif(r.data ->> 'vcDocs', '') as vc_docs,
  nullif(r.data ->> 'defects', '') as defects,
  nullif(r.data ->> 'safe', '') as safe,
  r.updated_by,
  r.updated_at,
  r.synced_at
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
where r.type = 'vehiclecheck' and not r.deleted and not p.deleted;
grant select on public.fw_vehicle_checks to authenticated;

drop view if exists public.fw_drive_log cascade;
create view public.fw_drive_log with (security_invoker = true) as
select
  r.id,
  p.site_code,
  nullif(r.data ->> 'date', '')::date as record_date,
  nullif(r.data ->> 'driver', '') as driver,
  upper(nullif(r.data ->> 'reg', '')) as reg,
  nullif(r.data ->> 'purpose', '') as purpose,
  nullif(r.data ->> 'from', '') as from_place,
  nullif(r.data ->> 'to', '') as to_place,
  nullif(r.data ->> 'departed', '') as departed,
  nullif(r.data ->> 'arrived', '') as arrived,
  nullif(r.data ->> 'breakMins', '')::numeric as break_mins,
  public.fw_drive_minutes(r.data) as driving_mins,
  nullif(r.data ->> 'miles', '')::numeric as miles,
  (select string_agg(x, '; ') from jsonb_array_elements_text(case when jsonb_typeof(r.data -> 'passengers') = 'array' then r.data -> 'passengers' else '[]'::jsonb end) x) as passengers,
  nullif(r.data ->> 'fit', '') as fit_to_drive,
  nullif(r.data ->> 'conditions', '') as conditions,
  nullif(r.data ->> 'notes', '') as notes,
  -- is there a vehicle check for this vehicle on the same day?
  exists (select 1 from public.fw_records c where c.project_id = r.project_id and c.type = 'vehiclecheck' and not c.deleted
    and regexp_replace(upper(c.data ->> 'reg'), '[^A-Z0-9]', '', 'g') = regexp_replace(upper(r.data ->> 'reg'), '[^A-Z0-9]', '', 'g')
    and c.data ->> 'date' = r.data ->> 'date') as vehicle_checked,
  r.updated_by,
  r.updated_at,
  r.synced_at
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
where r.type = 'drive' and not r.deleted and not p.deleted;
grant select on public.fw_drive_log to authenticated;

drop view if exists public.fw_safety_equipment cascade; -- the QGIS *_linked views are rebuilt at the end
create view public.fw_safety_equipment with (security_invoker = true) as
select
  r.id,
  p.site_code,
  r.number as number,
  nullif(r.data ->> 'kind', '') as kind,
  nullif(r.data ->> 'item', '') as item,
  nullif(r.data ->> 'serial', '') as serial,
  nullif(r.data ->> 'keptAt', '') as kept_at,
  nullif(r.data ->> 'lastCheck', '')::date as last_check,
  nullif(r.data ->> 'nextDue', '')::date as next_due,
  nullif(r.data ->> 'status', '') as status,
  nullif(r.data ->> 'recorder', '') as recorder,
  nullif(r.data ->> 'notes', '') as notes,
  r.data -> 'location' ->> 'gridRef' as grid_ref,
  nullif(r.data -> 'location' ->> 'accuracy', '')::numeric as gps_accuracy_m,
  r.latitude,
  r.longitude,
  r.easting,
  r.northing,
  r.geom,
  r.updated_by,
  r.updated_at,
  r.synced_at
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
where r.type = 'equipment' and not r.deleted and not p.deleted;
grant select on public.fw_safety_equipment to authenticated;

drop view if exists public.fw_hazards cascade; -- the QGIS *_linked views are rebuilt at the end
create view public.fw_hazards with (security_invoker = true) as
select
  r.id,
  p.site_code,
  r.number as number,
  nullif(r.data ->> 'hazardType', '') as hazard_type,
  nullif(r.data ->> 'title', '') as title,
  nullif(r.data ->> 'status', '') as status,
  nullif(r.data ->> 'area', '') as area,
  nullif(r.data ->> 'description', '') as description,
  nullif(r.data ->> 'controls', '') as controls,
  nullif(r.data ->> 'date', '')::date as record_date,
  nullif(r.data ->> 'recorder', '') as recorder,
  r.data -> 'location' ->> 'gridRef' as grid_ref,
  nullif(r.data -> 'location' ->> 'accuracy', '')::numeric as gps_accuracy_m,
  r.latitude,
  r.longitude,
  r.easting,
  r.northing,
  r.geom,
  r.updated_by,
  r.updated_at,
  r.synced_at,
  -- Drawn as a line or an area on the site plan (the point above is its middle)
  coalesce(nullif(r.data ->> 'shape', ''), 'Point') as shape,
  h.line::extensions.geometry(LineString, 27700) as outline_line,
  h.area::extensions.geometry(Polygon, 27700) as outline_area,
  nullif(r.data -> 'outline' ->> 'accuracy', '')::numeric as outline_gps_accuracy_m,
  -- The GPS accuracy as a buffer round the hazard (none if it was placed by hand)
  extensions.st_multi(extensions.st_buffer(coalesce(extensions.st_makevalid(h.area), h.line, r.geom),
    coalesce(nullif(r.data -> 'outline' ->> 'accuracy', '')::numeric, nullif(r.data -> 'location' ->> 'accuracy', '')::numeric)::float8)
  )::extensions.geometry(MultiPolygon, 27700) as gps_buffer
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
left join lateral (
  select
    case when r.data ->> 'shape' = 'Line' and count(*) >= 2 then extensions.st_makeline(array_agg(v.pt order by v.i)) end as line,
    case when r.data ->> 'shape' = 'Area' and count(*) >= 3
      then extensions.st_makepolygon(extensions.st_addpoint(extensions.st_makeline(array_agg(v.pt order by v.i)), (array_agg(v.pt order by v.i))[1])) end as area
  from (select c.i, extensions.st_setsrid(extensions.st_makepoint((c.xy ->> 0)::float8, (c.xy ->> 1)::float8), 27700) as pt
        from jsonb_array_elements(case when jsonb_typeof(r.data -> 'outline' -> 'coords') = 'array' then r.data -> 'outline' -> 'coords' else '[]'::jsonb end)
          with ordinality as c(xy, i)) v
) h on true
where r.type = 'hazard' and not r.deleted and not p.deleted;
grant select on public.fw_hazards to authenticated;

-- ---- 6. Documents (PDF) attached to records --------------------------------------------------------
update storage.buckets set allowed_mime_types = array['image/*', 'application/pdf']
 where id = 'fieldwork-photos' and not ('application/pdf' = any (coalesce(allowed_mime_types, array[]::text[])));
