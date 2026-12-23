-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- project-progress.sql: views for the project manager (the app's Project progress page works
-- the same things out on the phone, offline).
--   gis.excavation_targets   one row per feature on the site plan: its area, the area inside
--                            excavated slots, the % dug, whether it counts as linear or discrete,
--                            the project's target and whether it is met. With the feature's
--                            shape, so QGIS can shade features by % dug.
--   public.fw_finds_postex   every small find, bulk find and sample with its post-excavation
--                            stage, specialist and dates, and whether its results are overdue.
-- Safe to re-run. To remove: drop view gis.excavation_targets, public.fw_finds_postex;

-- ---- Excavation targets -------------------------------------------------------------------
-- For QGIS (owner's rights, like the other gis.*_linked views): add it from the gis schema and
-- shade the features by pct_dug or target_met.
-- Only profile slots count: a slot counts for the feature its intervention (app record) names, or
-- any feature it crosses if it names none; interventions of type "Relationship slot" don't count
-- ("Profile and relationship slot" does).
-- A feature's kind: chosen on the Project progress page (data.featureClasses on the project),
-- else from its plan type (ditches and gullies linear; pits, postholes and graves discrete; tree
-- throws, natural and modern features not counted). The app also guesses from the shape when the
-- type says nothing; here those are 'unknown'.
create or replace view gis.excavation_targets as
with f as (
  select site_code, trim(feature_no) as feature_no, max(plan_type) as plan_type,
         extensions.st_union(extensions.st_makevalid(extensions.st_force2d(geom))) as g
  from gis.site_plan
  where nullif(trim(feature_no), '') is not null and extensions.st_dimension(geom) = 2
  group by site_code, trim(feature_no)
), p as (
  select id, site_code, data from public.fw_projects where not deleted
), s as (
  -- each slot with the feature its intervention was dug on, and whether it is a relationship slot
  select e.site_code, extensions.st_makevalid(extensions.st_force2d(e.geom)) as g,
         nullif(lower(regexp_replace(trim(i.data ->> 'feature'), '^[^0-9]*', '')), '') as feature_key,
         coalesce(i.data ->> 'interventionType', '') ~* 'relationship'
           and coalesce(i.data ->> 'interventionType', '') !~* 'profile' as rel
  from gis.excavated_slots e
  left join p on p.site_code = e.site_code
  left join public.fw_records i on i.project_id = p.id and i.type = 'intervention' and not i.deleted
    and lower(regexp_replace(trim(i.number), '^[^0-9]*', '')) = lower(regexp_replace(trim(e.intervention_no), '^[^0-9]*', ''))
), k as (
  select f.*, p.data as pdata,
    coalesce(nullif(p.data -> 'featureClasses' ->> f.feature_no, ''),
      case
        when f.plan_type ~* '(tree[ -]?throw|natural|root|burrow|modern|land[ -]?drain|field[ -]?drain|plough|service)' then 'none'
        when f.plan_type ~* '(ditch|gull(y|ies)|drain|boundary|enclosure|palisade|beam[ -]?slot|foundation trench|furrow|track|road|linear|channel|curvilinear|penannular)' then 'linear'
        when f.plan_type ~* '(pit|post[ -]?hole|stake[ -]?hole|grave|burial|inhumation|cremation|hearth|oven|kiln|well|scoop|corn[ -]?dryer|cist|quarry|sunken|cess|latrine)' then 'discrete'
        else 'unknown'
      end) as kind,
    extensions.st_area(f.g) as area,
    -- only profile slots: those dug on this feature (or naming no feature), not relationship slots
    coalesce(extensions.st_area(extensions.st_intersection(f.g,
      (select extensions.st_union(s.g) from s
        where s.site_code = f.site_code and not s.rel and extensions.st_intersects(s.g, f.g)
          and (s.feature_key is null or s.feature_key = lower(regexp_replace(f.feature_no, '^[^0-9]*', '')))))), 0) as dug
  from f
  left join p on p.site_code = f.site_code
)
select
  site_code, feature_no, plan_type, kind,
  round(area::numeric, 2) as area_m2,
  round(dug::numeric, 2) as dug_m2,
  round((100 * dug / nullif(area, 0))::numeric, 1) as pct_dug,
  case kind when 'linear' then coalesce(nullif(pdata ->> 'targetLinear', '')::numeric, 10)
            when 'discrete' then coalesce(nullif(pdata ->> 'targetDiscrete', '')::numeric, 50) end as target_pct,
  case when kind in ('linear', 'discrete') then
    100 * dug / nullif(area, 0) >= case kind when 'linear' then coalesce(nullif(pdata ->> 'targetLinear', '')::numeric, 10)
                                            else coalesce(nullif(pdata ->> 'targetDiscrete', '')::numeric, 50) end - 0.05
  end as target_met,
  extensions.st_multi(extensions.st_collectionextract(g, 3))::extensions.geometry(MultiPolygon, 27700) as geom
from k;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'qfield_editor') then
    grant select on gis.excavation_targets to qfield_editor;
  end if;
end $$;
comment on view gis.excavation_targets is 'Excavation targets: each feature on the site plan with the % of its area inside excavated slots, whether it counts as linear or discrete, the project''s target and whether it is met.';
comment on column gis.excavation_targets.kind is 'linear, discrete, none (not counted: natural, tree throws, modern) or unknown (no type: give it one, or choose on the Project progress page).';
comment on column gis.excavation_targets.pct_dug is 'Area of the feature inside its profile slots (not relationship slots, nor slots dug on other features), as a % of the feature''s area (for a linear feature of even width, also the % of its length).';
comment on column gis.excavation_targets.target_pct is 'The project''s target for this kind of feature (project details; 10% linear and 50% discrete if not set).';

-- ---- Finds and samples after site -------------------------------------------------------------
create or replace view public.fw_finds_postex with (security_invoker = true) as
select
  p.site_code,
  case r.type when 'find' then 'Small find' when 'bulk' then 'Bulk find' else 'Sample' end as kind,
  case r.type when 'find' then 'SF' || r.number when 'sample' then 'S' || r.number
              else 'Context ' || coalesce(r.data ->> 'context', '?') || ' · ' || coalesce(r.data ->> 'material', '?') end as ref,
  nullif(r.data ->> 'context', '') as context_no,
  coalesce(nullif(r.data ->> 'material', ''), nullif(r.data ->> 'sampleType', '')) as material_or_type,
  coalesce(nullif(r.data ->> 'stage', ''), 'On site') as stage,
  nullif(r.data ->> 'specialist', '') as specialist,
  nullif(r.data ->> 'sentDate', '')::date as sent_date,
  nullif(r.data ->> 'dueDate', '')::date as due_date,
  nullif(r.data ->> 'resultsDate', '')::date as results_date,
  (r.data ->> 'stage') = 'With specialist' and nullif(r.data ->> 'dueDate', '')::date < current_date as overdue,
  r.id as record_id
from public.fw_records r
join public.fw_projects p on p.id = r.project_id and not p.deleted
where r.type in ('find', 'bulk', 'sample') and not r.deleted;
grant select on public.fw_finds_postex to authenticated;
comment on view public.fw_finds_postex is 'Small finds, bulk finds and samples with their post-excavation stage (On site, Processed, With specialist, Results back, Ready for archive), specialist and dates.';
comment on column public.fw_finds_postex.overdue is 'With a specialist and past the date the results were due.';
