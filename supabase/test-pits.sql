-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- test-pits.sql: test pitting projects in QGIS and spreadsheets.
--
-- Run after schema.sql. Safe to re-run. Makes the app's export views (team members, like the
-- other fw_ views):
--   public.fw_test_pits        one row per test pit: size, depth, where the natural was reached,
--                              why it stopped, sieving, finds counts and weights, and its point (geom)
--   public.fw_test_pit_layers  one row per layer (or spit) of each test pit log, with its finds
--                              counts and weights and the pit's point (geom)
-- The pits are recorded in the app (register: Test pits, project type "Test pitting"). Positions
-- come from the phone's GPS or are placed by hand on the site plan. In QGIS, add either view as a
-- point layer (geometry column geom, EPSG:27700), e.g. to map pottery counts per pit.
--
-- To remove: drop view public.fw_test_pit_layers, public.fw_test_pits.

drop view if exists public.fw_test_pits;
drop view if exists public.fw_test_pit_layers;

create view public.fw_test_pit_layers with (security_invoker = true) as
select
  r.id as test_pit_id,
  p.site_code,
  'TP' || r.number as test_pit_no,
  u.n::int as row_order,
  nullif(trim(both '()[] ' from u.v ->> 'ctx'), '') as context_no,
  nullif(u.v ->> 'spit', '')::int as spit,
  nullif(u.v ->> 'top', '')::numeric as top_cm,
  nullif(u.v ->> 'base', '')::numeric as base_cm,
  nullif(u.v ->> 'deposit', '') as deposit,
  nullif(u.v ->> 'desc', '') as description,
  nullif(u.v ->> 'munsell', '') as munsell,
  nullif(u.v ->> 'sieved', '')::numeric as sieved_pct,
  nullif(u.v #>> '{finds,pottery,n}', '')::numeric as pottery_n, nullif(u.v #>> '{finds,pottery,g}', '')::numeric as pottery_g,
  nullif(u.v #>> '{finds,cbm,n}', '')::numeric as cbm_n,         nullif(u.v #>> '{finds,cbm,g}', '')::numeric as cbm_g,
  nullif(u.v #>> '{finds,flint,n}', '')::numeric as flint_n,     nullif(u.v #>> '{finds,flint,g}', '')::numeric as flint_g,
  nullif(u.v #>> '{finds,burnt,n}', '')::numeric as burnt_flint_n, nullif(u.v #>> '{finds,burnt,g}', '')::numeric as burnt_flint_g,
  nullif(u.v #>> '{finds,bone,n}', '')::numeric as bone_n,       nullif(u.v #>> '{finds,bone,g}', '')::numeric as bone_g,
  nullif(u.v #>> '{finds,shell,n}', '')::numeric as shell_n,     nullif(u.v #>> '{finds,shell,g}', '')::numeric as shell_g,
  nullif(u.v #>> '{finds,glass,n}', '')::numeric as glass_n,     nullif(u.v #>> '{finds,glass,g}', '')::numeric as glass_g,
  nullif(u.v #>> '{finds,metal,n}', '')::numeric as metal_n,     nullif(u.v #>> '{finds,metal,g}', '')::numeric as metal_g,
  nullif(u.v #>> '{finds,pipe,n}', '')::numeric as clay_pipe_n,  nullif(u.v #>> '{finds,pipe,g}', '')::numeric as clay_pipe_g,
  nullif(u.v #>> '{finds,slag,n}', '')::numeric as slag_n,       nullif(u.v #>> '{finds,slag,g}', '')::numeric as slag_g,
  nullif(u.v #>> '{finds,other,n}', '')::numeric as other_n,     nullif(u.v #>> '{finds,other,g}', '')::numeric as other_g,
  nullif(u.v ->> 'findsNote', '') as finds_notes,
  case when nullif(r.data -> 'location' ->> 'easting', '') is not null and nullif(r.data -> 'location' ->> 'northing', '') is not null
    then extensions.st_setsrid(extensions.st_makepoint((r.data -> 'location' ->> 'easting')::float8, (r.data -> 'location' ->> 'northing')::float8), 27700)::extensions.geometry(Point, 27700)
  end as geom
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
cross join lateral jsonb_array_elements(case when jsonb_typeof(r.data -> 'log') = 'array' then r.data -> 'log' else '[]' end) with ordinality u(v, n)
where r.type = 'testpit' and not r.deleted and not p.deleted;
grant select on public.fw_test_pit_layers to authenticated;

create view public.fw_test_pits with (security_invoker = true) as
select
  r.id,
  p.site_code,
  r.number,
  'TP' || r.number as test_pit_no,
  nullif(r.data ->> 'date', '')::date as record_date,
  nullif(r.data ->> 'recorder', '') as recorder,
  nullif(r.data ->> 'length', '')::numeric as length_m,
  nullif(r.data ->> 'width', '')::numeric as width_m,
  nullif(r.data ->> 'orientation', '') as orientation,
  nullif(r.data ->> 'groundLevel', '')::numeric as ground_level_m_od,
  coalesce(nullif(r.data ->> 'finalDepth', '')::numeric, l.deepest) as depth_cm,
  l.natural_at_cm,
  nullif(r.data ->> 'stopped', '') as stopped,
  nullif(r.data ->> 'sieving', '') as sieving,
  nullif(r.data ->> 'mesh', '')::numeric as mesh_mm,
  coalesce(l.rows, 0) as log_rows,
  l.contexts,
  l.pottery_n, l.pottery_g, l.cbm_n, l.cbm_g, l.flint_n, l.flint_g, l.burnt_flint_n, l.burnt_flint_g, l.bone_n, l.bone_g,
  l.shell_n, l.shell_g, l.glass_n, l.glass_g, l.metal_n, l.metal_g, l.clay_pipe_n, l.clay_pipe_g, l.slag_n, l.slag_g, l.other_n, l.other_g,
  coalesce(l.finds_n, 0) as finds_n,
  coalesce((r.data ->> 'backfilled')::boolean, false) as backfilled,
  nullif(r.data ->> 'notes', '') as notes,
  nullif(r.data -> 'location' ->> 'easting', '')::float8 as easting,
  nullif(r.data -> 'location' ->> 'northing', '')::float8 as northing,
  nullif(r.data -> 'location' ->> 'accuracy', '')::numeric as gps_accuracy_m,
  coalesce((r.data -> 'location' ->> 'placed')::boolean, false) as placed_by_hand,
  r.updated_by, r.updated_at,
  case when nullif(r.data -> 'location' ->> 'easting', '') is not null and nullif(r.data -> 'location' ->> 'northing', '') is not null
    then extensions.st_setsrid(extensions.st_makepoint((r.data -> 'location' ->> 'easting')::float8, (r.data -> 'location' ->> 'northing')::float8), 27700)::extensions.geometry(Point, 27700)
  end as geom
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
left join lateral (
  select count(*) as rows,
    max(x.base_cm) as deepest,
    min(x.top_cm) filter (where x.deposit = 'Natural') as natural_at_cm,
    string_agg(distinct '(' || x.context_no || ')', ' ') as contexts,
    sum(x.pottery_n) as pottery_n, sum(x.pottery_g) as pottery_g, sum(x.cbm_n) as cbm_n, sum(x.cbm_g) as cbm_g,
    sum(x.flint_n) as flint_n, sum(x.flint_g) as flint_g, sum(x.burnt_flint_n) as burnt_flint_n, sum(x.burnt_flint_g) as burnt_flint_g,
    sum(x.bone_n) as bone_n, sum(x.bone_g) as bone_g, sum(x.shell_n) as shell_n, sum(x.shell_g) as shell_g,
    sum(x.glass_n) as glass_n, sum(x.glass_g) as glass_g, sum(x.metal_n) as metal_n, sum(x.metal_g) as metal_g,
    sum(x.clay_pipe_n) as clay_pipe_n, sum(x.clay_pipe_g) as clay_pipe_g, sum(x.slag_n) as slag_n, sum(x.slag_g) as slag_g,
    sum(x.other_n) as other_n, sum(x.other_g) as other_g,
    sum(coalesce(x.pottery_n, 0) + coalesce(x.cbm_n, 0) + coalesce(x.flint_n, 0) + coalesce(x.burnt_flint_n, 0) + coalesce(x.bone_n, 0)
      + coalesce(x.shell_n, 0) + coalesce(x.glass_n, 0) + coalesce(x.metal_n, 0) + coalesce(x.clay_pipe_n, 0) + coalesce(x.slag_n, 0) + coalesce(x.other_n, 0)) as finds_n
  from public.fw_test_pit_layers x where x.test_pit_id = r.id
) l on true
where r.type = 'testpit' and not r.deleted and not p.deleted;
grant select on public.fw_test_pits to authenticated;

comment on view public.fw_test_pits is 'Test pits recorded in the app: one row per pit, with its depth, where the natural was reached, why it stopped, and the finds counted (n) and weighed (g, grams) in it. Point layer: geom, EPSG:27700.';
comment on view public.fw_test_pit_layers is 'Test pit logs: one row per layer or spit (cm below ground), with the finds counted (n) and weighed (g, grams) from it. Point layer (the pit''s position): geom, EPSG:27700.';
comment on column public.fw_test_pits.natural_at_cm is 'Depth (cm below ground) of the top of the first layer logged as Natural; empty if the natural was not reached.';
comment on column public.fw_test_pits.finds_n is 'All the finds counted in the pit, every material.';
comment on column public.fw_test_pit_layers.spit is 'Spit number when the layer was dug in spits (usually 10 cm); spits of one layer share its context number.';
