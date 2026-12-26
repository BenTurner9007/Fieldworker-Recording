-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- photogrammetry.sql: photogrammetry models and their control points, for spreadsheets and QGIS.
--
-- Run after schema.sql and the gis tables. Safe to re-run. Makes two views (team members only):
--   public.fw_photogrammetry_models  one row per model
--   public.fw_photogrammetry_gcps    one row per control point (1.1, 1.2… on model 1), with a point to map
-- A control point's position is the survey's (gis.ground_control_points, where point_no is the same
-- number), or else the one typed on the form. Keep in step with js/photogrammetry.js.
--
-- To remove: drop view public.fw_photogrammetry_gcps, public.fw_photogrammetry_models.

drop view if exists public.fw_photogrammetry_gcps;
drop view if exists public.fw_photogrammetry_models;

create view public.fw_photogrammetry_models with (security_invoker = true) as
select
  r.id,
  p.site_code,
  r.number as number,
  nullif(r.data ->> 'subject', '') as subject,
  nullif(r.data ->> 'contexts', '') as contexts,
  nullif(r.data ->> 'intervention', '') as intervention,
  nullif(r.data ->> 'trench', '') as trench,
  nullif(r.data ->> 'description', '') as description,
  nullif(r.data ->> 'scaleBars', '') as scale_bars,
  nullif(r.data ->> 'camera', '') as camera,
  nullif(r.data ->> 'lighting', '') as lighting,
  nullif(r.data ->> 'stage', '') as stage,
  nullif(r.data ->> 'photoCount', '')::int as photos,
  (select count(*)::int from public.fw_files f where f.record_id = r.id and not f.deleted) as photos_uploaded,
  nullif(r.data ->> 'recorder', '') as recorder,
  nullif(r.data ->> 'date', '')::date as record_date,
  nullif(r.data ->> 'notes', '') as notes,
  r.updated_by,
  r.updated_at,
  r.synced_at
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
where r.type = 'photomodel' and not r.deleted and not p.deleted;

create view public.fw_photogrammetry_gcps with (security_invoker = true) as
with models as (
  select r.id, p.site_code, r.number::text as number, r.data,
    lower(regexp_replace(regexp_replace(trim(r.number::text), '^m\s*', '', 'i'), '^0+(?=\d)', '')) as model
  from public.fw_records r
  join public.fw_projects p on p.id = r.project_id
  where r.type = 'photomodel' and not r.deleted and not p.deleted
), listed as (
  select m.id, (g ->> 'p')::int as p, nullif(g ->> 'note', '') as note,
    nullif(g ->> 'e', '')::float8 as e, nullif(g ->> 'n', '')::float8 as n, nullif(g ->> 'z', '')::float8 as z
  from models m
  cross join lateral jsonb_array_elements(case when jsonb_typeof(m.data -> 'gcps') = 'array' then m.data -> 'gcps' else '[]'::jsonb end) g
  where coalesce(g ->> 'gone', '') <> 'true' and g ->> 'p' ~ '^\d{1,6}$'
), points as (
  select c.site_code, lower(x.m[1]) as model, x.m[2]::int as p, c.geom, c.easting, c.northing, c.height,
    c.horiz_accuracy, c.vert_accuracy, c.survey_method, c.survey_date, c.edited_at
  from gis.ground_control_points c
  cross join lateral regexp_match(trim(c.point_no), '^(?:gcp|m)?[\s_-]*0*(\d+[a-z]?)\.0*(\d{1,6})$', 'i') as x(m)
  where x.m is not null
), survey as ( -- surveyed more than once: the latest
  select distinct on (m.id, s.p) m.id, s.p,
    coalesce(st_x(g.pt), s.easting)::float8 as e, coalesce(st_y(g.pt), s.northing)::float8 as n,
    coalesce(nullif(s.height, 0), nullif(st_z(g.pt), 0))::float8 as z,
    s.horiz_accuracy, s.vert_accuracy, s.survey_method, s.survey_date,
    count(*) over (partition by m.id, s.p) as times
  from models m
  join points s on s.site_code = m.site_code and s.model = m.model
  cross join lateral (select case when st_isempty(s.geom) then null else st_geometryn(s.geom, 1) end as pt) g
  where coalesce(st_x(g.pt), s.easting) is not null and coalesce(st_y(g.pt), s.northing) is not null
  order by m.id, s.p, coalesce(s.survey_date::text, s.edited_at::text) desc nulls last
)
select
  m.id || ':' || coalesce(l.p, s.p) as id,
  m.site_code,
  m.number as model,
  m.model || '.' || coalesce(l.p, s.p) as gcp_no,
  l.note as location,
  case when s.id is not null then s.e else l.e end as easting,
  case when s.id is not null then s.n else l.n end as northing,
  case when s.id is not null then s.z else l.z end as height,
  case when s.id is not null then 'survey' when l.e is not null and l.n is not null then 'typed on the form' end as source,
  s.horiz_accuracy,
  s.vert_accuracy,
  s.survey_method,
  s.survey_date,
  coalesce(s.times, 0)::int as times_surveyed,
  st_setsrid(st_makepoint(case when s.id is not null then s.e else l.e end, case when s.id is not null then s.n else l.n end), 27700)::geometry(Point, 27700) as geom
from (select id, p from listed union select id, p from survey) k
join models m on m.id = k.id
left join listed l on l.id = k.id and l.p = k.p
left join survey s on s.id = k.id and s.p = k.p;

revoke all on public.fw_photogrammetry_models, public.fw_photogrammetry_gcps from anon;
grant select on public.fw_photogrammetry_models, public.fw_photogrammetry_gcps to authenticated;

comment on view public.fw_photogrammetry_models is 'One row per photogrammetry model recorded in the app.';
comment on view public.fw_photogrammetry_gcps is 'Ground control points for photogrammetry models, numbered model.point (1.1, 1.2), with their surveyed or typed position.';
comment on column public.fw_photogrammetry_models.number is 'The model number (shown as M1 in the app).';
comment on column public.fw_photogrammetry_models.contexts is 'Contexts shown in the model.';
comment on column public.fw_photogrammetry_models.photos is 'How many photos were added to the model in the app.';
comment on column public.fw_photogrammetry_models.photos_uploaded is 'How many of them have reached the database.';
comment on column public.fw_photogrammetry_gcps.gcp_no is 'Control point number: the model number, a dot, then the point (1.1, 1.2).';
comment on column public.fw_photogrammetry_gcps.location is 'Where the target was, from the form.';
comment on column public.fw_photogrammetry_gcps.source is 'Where the position came from: the survey, or typed on the form.';
comment on column public.fw_photogrammetry_gcps.times_surveyed is 'How many times it was surveyed. The latest is shown.';
comment on column gis.ground_control_points.point_no is 'Survey point number. For a photogrammetry target use the model number, a dot, then the point: 1.1, 1.2.';
