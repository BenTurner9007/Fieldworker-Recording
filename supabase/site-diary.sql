-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- Site diary and staff log (forms only: no map data). Run after schema.sql and sketches.sql.
-- Adds a Supervisor role; only supervisors and admins can read or write staff logs.

alter table public.fw_team drop constraint if exists fw_team_role_check;
alter table public.fw_team add constraint fw_team_role_check check (role in ('recorder', 'supervisor', 'admin'));

create or replace function public.fw_is_supervisor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.fw_team where lower(email) = lower(auth.jwt() ->> 'email') and role in ('supervisor', 'admin'));
$$;

-- Staff logs hold personal information (who was on site, their hours): supervisors and admins only.
drop policy if exists "team can do everything" on public.fw_records;
drop policy if exists "team can read" on public.fw_records;
drop policy if exists "team can add" on public.fw_records;
drop policy if exists "team can change" on public.fw_records;
drop policy if exists "admins can remove" on public.fw_records;
create policy "team can read" on public.fw_records
  for select to authenticated using (public.fw_is_member() and (type <> 'staff' or public.fw_is_supervisor()));
create policy "team can add" on public.fw_records
  for insert to authenticated with check (public.fw_is_member() and (type <> 'staff' or public.fw_is_supervisor()));
create policy "team can change" on public.fw_records
  for update to authenticated using (public.fw_is_member() and (type <> 'staff' or public.fw_is_supervisor())) with check (public.fw_is_member() and (type <> 'staff' or public.fw_is_supervisor()));
-- Permanent deletion: admins only (the app only ever flags deletions)
create policy "admins can remove" on public.fw_records
  for delete to authenticated using (public.fw_is_admin());

-- Site diary: one row per entry
create or replace view public.fw_site_diary with (security_invoker = true) as
select
  r.id,
  p.site_code,
  nullif(r.data ->> 'date', '')::date as diary_date,
  nullif(r.data ->> 'time', '') as diary_time,
  nullif(r.data ->> 'recorder', '') as name,
  nullif(r.data ->> 'area', '') as area,
  nullif(r.data ->> 'notes', '') as notes,
  nullif(r.data ->> 'weather', '') as weather,
  nullif(r.data ->> 'ground', '') as ground_conditions,
  nullif(r.data ->> 'visitors', '') as visitors,
  nullif(r.data ->> 'healthSafety', '') as health_safety,
  nullif(r.data ->> 'delays', '') as delays,
  coalesce((r.data ->> 'followUp')::boolean, false) as follow_up,
  r.updated_by,
  r.updated_at,
  -- The diary sketch (sketches.sql): drawn or not, and as a picture
  coalesce(jsonb_array_length(r.data -> 'sketch' -> 's'), 0) > 0 as sketch_drawn,
  public.fw_sketch_image(r.data -> 'sketch') as sketch_image,
  -- The site story (the public web page made on the web map): what may be published, and where it is
  coalesce((r.data ->> 'story')::boolean, false) as in_story,
  nullif(r.data ->> 'storyTitle', '') as story_title,
  nullif(r.data ->> 'storyText', '') as story_text,
  nullif(r.data ->> 'storyChapter', '') as story_chapter,
  nullif(r.data ->> 'storyTrench', '') as story_trench,
  nullif(r.data ->> 'storyContext', '') as story_context,
  nullif(r.data ->> 'storyCaption', '') as story_caption,
  nullif(r.data ->> 'storyPeople', '') as story_photo_permission,
  nullif(r.data ->> 'storyHold', '')::date as story_not_before,
  nullif(r.data -> 'location' ->> 'easting', '')::float8 as story_easting,
  nullif(r.data -> 'location' ->> 'northing', '')::float8 as story_northing
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
where r.type = 'diary' and not r.deleted and not p.deleted;
grant select on public.fw_site_diary to authenticated;

-- Staff log: one row per day, with head count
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

-- Staff attendance: one row per person per day (for timesheets and totals)
-- QGIS uses a view's first column as its row ID and refuses the layer if it repeats, so each
-- view that has several rows per record starts with a unique fid.
drop view if exists public.fw_staff_attendance;
create view public.fw_staff_attendance with (security_invoker = true) as
select
  (row_number() over (order by r.id, s.ord))::int as fid,
  r.id as log_id,
  p.site_code,
  nullif(r.data ->> 'date', '')::date as log_date,
  nullif(r.data ->> 'recorder', '') as supervisor,
  s.v ->> 'name' as name,
  nullif(s.v ->> 'role', '') as role,
  nullif(s.v ->> 'in', '') as time_in,
  nullif(s.v ->> 'out', '') as time_out,
  case when nullif(s.v ->> 'in', '') is not null and nullif(s.v ->> 'out', '') is not null
            and (s.v ->> 'out')::time > (s.v ->> 'in')::time
       then round(greatest(0, extract(epoch from ((s.v ->> 'out')::time - (s.v ->> 'in')::time)) / 3600
            - coalesce(nullif(r.data ->> 'breakMins', '')::numeric, 0) / 60)::numeric, 2) end as hours,
  nullif(s.v ->> 'notes', '') as notes
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
cross join lateral jsonb_array_elements(coalesce(r.data -> 'staff', '[]'::jsonb)) with ordinality as s(v, ord)
where r.type = 'staff' and not r.deleted and not p.deleted and nullif(s.v ->> 'name', '') is not null;
grant select on public.fw_staff_attendance to authenticated;
