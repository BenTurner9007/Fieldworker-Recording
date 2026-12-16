-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- level-contexts.sql: give every surveyed level (gis.levels) a context number automatically.
--
--   Inside an intervention (gis.excavated_slots)  → the LOWEST CUT of that intervention
--                                                   (the base of the slot)
--   On a site plan feature (gis.site_plan: ditch, pit, posthole…) but outside every intervention
--                                                 → the TOP context of the nearest intervention
--                                                   in that feature (the surface of the feature)
--   Anywhere else                                  → the NATURAL substrate context
--   A level type chosen on the level (Ground surface, Top of context, Base of cut, Top of natural)
--   comes first: see gis.fw_level_pick_typed below.
--
-- "Lowest" and "top" come from the context records' stratigraphic relationships in the app
-- (above / below / cuts / fills, followed through the whole matrix). Where the matrix can't
-- decide (relationships not entered yet), the context with most of the intervention above it
-- (lowest) or below it (top) wins, then the lower number.
--
-- The natural substrate number(s) are set on the project in the app (Edit project details →
-- Natural substrate context no(s).); without one, a context interpreted as "Natural…" is used.
-- Where the geology changes across the site, list several (e.g. "1002, 1010"): a level then gets
-- the one seen nearest to it, in a trench (gis.trench_location, matched by the context records'
-- trench), an intervention (gis.excavated_slots) or a level the surveyor numbered by hand.
--
-- A number the surveyor types into context_no is never overwritten (context_from = 'surveyor').
-- Clear it and the level goes back to automatic. context_from says why each level got its number.
-- Levels are re-labelled whenever levels, slots, site plan features, context records or the
-- project change. Run after site-boundary.sql and print-views.sql. Safe to run again.

alter table gis.levels add column if not exists context_from text;
comment on column gis.levels.context_from is
  'Why the level has this context number: "surveyor" (typed, never changed automatically) or "auto: …" (worked out from the slots, site plan and matrix; clear context_no to go back to automatic)';

-- Lowest cut and top context of each intervention on a site, from the app matrix:
-- { "<intervention>": { "low": "1003", "low_is_cut": true, "top": "1004" } }
create or replace function gis.fw_intervention_ends(p_site text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with recursive
  recs as (
    select gis.fw_bare(r.number) as b, r.number as n, r.data
      from public.fw_records r join public.fw_projects p on p.id = r.project_id
     where p.site_code = p_site and not p.deleted and not r.deleted and r.type = 'context'),
  edges as (
    select distinct
      case when x.rel in ('above', 'cuts', 'fills') then r.b else gis.fw_bare(x.target) end as up,
      case when x.rel in ('above', 'cuts', 'fills') then gis.fw_bare(x.target) else r.b end as lo
      from recs r
      cross join lateral jsonb_to_recordset(case when jsonb_typeof(r.data -> 'relationships') = 'array'
                                                 then r.data -> 'relationships' else '[]'::jsonb end) as x(rel text, target text)
     where x.rel in ('above', 'below', 'cuts', 'cutBy', 'fills', 'filledBy') and nullif(trim(x.target), '') is not null),
  clo(up, lo) as (                                   -- up is (somewhere) above lo
    select up, lo from edges
    union
    select c.up, e.lo from clo c join edges e on e.up = c.lo),
  mem as (                                           -- the contexts of each intervention
    select distinct gis.fw_bare(r.data ->> 'intervention') as ivn, r.b, r.n, coalesce(r.data ->> 'contextType', '') = 'Cut' as is_cut
      from recs r where nullif(gis.fw_bare(r.data ->> 'intervention'), '') is not null
    union
    select distinct gis.fw_bare(s.intervention_no), r.b, r.n, coalesce(r.data ->> 'contextType', '') = 'Cut'
      from gis.excavated_slots s join recs r on r.b = gis.fw_bare(s.context_no)
     where s.site_code = p_site and nullif(gis.fw_bare(s.intervention_no), '') is not null),
  cand as (                                          -- the cuts, or every context if no cut is recorded
    select m.*, m.is_cut or not exists (select 1 from mem x where x.ivn = m.ivn and x.is_cut) as c from mem m),
  low as (
    select distinct on (m.ivn) m.ivn, m.n, m.is_cut from cand m where m.c
     order by m.ivn,
       exists (select 1 from cand x join clo on clo.up = m.b and clo.lo = x.b where x.ivn = m.ivn and x.c),
       (select count(*) from mem x join clo on clo.up = x.b and clo.lo = m.b where x.ivn = m.ivn) desc,
       gis.fw_sort_no(m.n)),
  top as (
    select distinct on (m.ivn) m.ivn, m.n from mem m
     order by m.ivn,
       exists (select 1 from mem x join clo on clo.up = x.b and clo.lo = m.b where x.ivn = m.ivn),
       (select count(*) from mem x join clo on clo.up = m.b and clo.lo = x.b where x.ivn = m.ivn) desc,
       gis.fw_sort_no(m.n))
  select coalesce(jsonb_object_agg(low.ivn, jsonb_build_object('low', low.n, 'low_is_cut', low.is_cut, 'top', top.n)), '{}'::jsonb)
    from low join top using (ivn)
$$;

-- The site's natural substrate context(s), as a comma-separated list: the project setting
-- (one or several numbers), else a context interpreted as natural
create or replace function gis.fw_natural_context(p_site text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select nullif(array_to_string(array(select trim(x) from regexp_split_to_table(trim(p.data ->> 'naturalContext'), '\s*([,;/&+]|\yand\y)\s*') x
                                          where trim(x) <> ''), ', '), '')
       from public.fw_projects p
      where p.site_code = p_site and not p.deleted order by p.updated_at desc limit 1),
    (select r.number from public.fw_records r join public.fw_projects p on p.id = r.project_id
      where p.site_code = p_site and not p.deleted and not r.deleted and r.type = 'context'
        and coalesce(r.data ->> 'interpretation', '') ~* '^\s*(natural|substrate|geology)'
      order by gis.fw_sort_no(r.number) limit 1))
$$;

-- Which of several natural numbers a level at p_geom gets: the one seen nearest to it
create or replace function gis.fw_natural_pick(p_site text, p_geom extensions.geometry, p_natural text,
                                               out ctx text, out why text)
language plpgsql stable security definer set search_path = '' as $$
declare nums text[]; best record;
begin
  nums := array(select x from regexp_split_to_table(coalesce(p_natural, ''), '\s*,\s*') x where x <> '');
  if cardinality(nums) = 0 then
    why := 'auto: natural substrate (set its context number in the app: Edit project details)';
    return;
  end if;
  if cardinality(nums) = 1 then
    ctx := nums[1]; why := 'auto: natural substrate'; return;
  end if;
  with nat as (                                     -- the natural context records on this site
    select r.number as n, gis.fw_bare(r.data ->> 'trench') as trench, gis.fw_bare(r.data ->> 'intervention') as ivn
      from public.fw_records r join public.fw_projects p on p.id = r.project_id
     where p.site_code = p_site and not p.deleted and not r.deleted and r.type = 'context'
       and gis.fw_bare(r.number) = any (array(select gis.fw_bare(x) from unnest(nums) x))),
  seen as (
    select n.n, 'trench ' || t.trench_no as place, t.geom
      from gis.trench_location t join nat n on n.trench <> '' and n.trench = gis.fw_bare(t.trench_no)
     where t.site_code = p_site and t.geom is not null
    union all
    select x, 'intervention ' || s.intervention_no, s.geom
      from gis.excavated_slots s cross join unnest(nums) x
     where s.site_code = p_site and s.geom is not null
       and (gis.fw_bare(s.context_no) = gis.fw_bare(x)
            or exists (select 1 from nat n where gis.fw_bare(n.n) = gis.fw_bare(x) and n.ivn <> '' and n.ivn = gis.fw_bare(s.intervention_no)))
    union all
    select x, 'a level numbered by the surveyor', l.geom
      from gis.levels l cross join unnest(nums) x
     where l.site_code = p_site and l.geom is not null and l.context_from = 'surveyor'
       and gis.fw_bare(l.context_no) = gis.fw_bare(x))
  select s.n, s.place into best from seen s order by extensions.st_distance(s.geom, p_geom) limit 1;
  if found then
    ctx := best.n;
    why := format('auto: natural substrate %s, the nearest seen (%s)', best.n, best.place);
  else
    ctx := nums[1];
    why := format('auto: natural substrate (the first of %s; none of them recorded in a trench yet)', array_to_string(nums, ', '));
  end if;
end
$$;

drop function if exists gis.fw_layer_context(text, text);

-- The context number for a level at p_geom, and why
drop function if exists gis.fw_level_pick(text, extensions.geometry, jsonb, text, text);
create or replace function gis.fw_level_pick(p_site text, p_geom extensions.geometry, p_ends jsonb, p_natural text,
                                             out ctx text, out why text)
language plpgsql stable security definer set search_path = '' as $$
declare s record; f record; e jsonb; kind text;
begin
  -- 1. inside an intervention: its lowest cut
  select gis.fw_bare(x.intervention_no) as ivn, x.intervention_no, x.context_no into s
    from gis.excavated_slots x
   where x.site_code = p_site and nullif(gis.fw_bare(x.intervention_no), '') is not null
     and extensions.st_dwithin(x.geom, p_geom, 0.02)
   order by extensions.st_area(x.geom) limit 1;
  if found then
    e := p_ends -> s.ivn;
    if e is not null then
      ctx := e ->> 'low';
      why := case when (e ->> 'low_is_cut')::boolean then format('auto: lowest cut in intervention %s', s.intervention_no)
                  else format('auto: lowest context in intervention %s (no cut recorded yet)', s.intervention_no) end;
    else
      ctx := nullif(trim(s.context_no), '');
      why := format('auto: inside intervention %s, which has no contexts in the app yet', s.intervention_no);
    end if;
    return;
  end if;

  -- 2. on a site plan feature: the top of the nearest intervention in it
  select x.plan_type, x.context_no, x.geom into f
    from gis.site_plan x
   where x.site_code = p_site and extensions.st_dwithin(x.geom, p_geom, 0.02)
   order by extensions.st_area(x.geom) limit 1;
  if found then
    kind := lower(coalesce(nullif(trim(f.plan_type), ''), 'feature'));
    select gis.fw_bare(x.intervention_no) as ivn, x.intervention_no, x.context_no into s
      from gis.excavated_slots x
     where x.site_code = p_site and nullif(gis.fw_bare(x.intervention_no), '') is not null
       and extensions.st_intersects(x.geom, f.geom)
     order by extensions.st_distance(x.geom, p_geom) limit 1;
    if found then
      e := p_ends -> s.ivn;
      if e is not null then
        ctx := e ->> 'top';
        why := format('auto: top of intervention %s, the nearest in this %s', s.intervention_no, kind);
      else
        ctx := nullif(trim(s.context_no), '');
        why := format('auto: on a %s; its nearest intervention (%s) has no contexts in the app yet', kind, s.intervention_no);
      end if;
    else
      ctx := nullif(trim(f.context_no), '');
      why := case when ctx is null then format('auto: on a %s with no intervention (or context number) yet', kind)
                  else format('auto: on a %s with no intervention yet: its own context number', kind) end;
    end if;
    return;
  end if;

  -- 3. anywhere else: natural (the nearest one, where the site has several)
  select x.ctx, x.why into ctx, why from gis.fw_natural_pick(p_site, p_geom, p_natural) x;
end
$$;

-- A level type chosen by the surveyor (levels.level_type, survey-attributes.sql) comes first:
-- ground surface → topsoil, top of natural → natural, top of context / base of cut → that end of
-- the intervention it is in. Spot heights, no type and the old imported "Natural": by location.
-- The site's topsoil context (project setting)
create or replace function gis.fw_topsoil_context(p_site text) returns text
language sql stable security definer set search_path = '' as $$
  select nullif(trim(p.data ->> 'topsoilContext'), '') from public.fw_projects p
   where p.site_code = p_site and not p.deleted order by p.updated_at desc limit 1
$$;

create or replace function gis.fw_level_pick_typed(p_site text, p_geom extensions.geometry, p_ends jsonb, p_natural text,
                                                   p_type text, out ctx text, out why text)
language plpgsql stable security definer set search_path = '' as $$
declare k text := lower(trim(coalesce(p_type, ''))); s record; e jsonb;
begin
  if k = 'ground surface' then
    ctx := gis.fw_topsoil_context(p_site);
    if ctx is not null then why := 'auto: ground surface (the topsoil context)'; return; end if;
  elsif k = 'top of natural' then
    select x.ctx, x.why into ctx, why from gis.fw_natural_pick(p_site, p_geom, p_natural) x;
    return;
  elsif k in ('top of context', 'base of cut') then
    select gis.fw_bare(x.intervention_no) as ivn, x.intervention_no into s
      from gis.excavated_slots x
     where x.site_code = p_site and nullif(gis.fw_bare(x.intervention_no), '') is not null
       and extensions.st_dwithin(x.geom, p_geom, 0.02)
     order by extensions.st_area(x.geom) limit 1;
    if found then
      e := p_ends -> s.ivn;
      if e is not null then
        ctx := e ->> case when k = 'base of cut' then 'low' else 'top' end;
        why := format('auto: %s, intervention %s', k, s.intervention_no);
        return;
      end if;
    end if;
  end if;
  -- spot heights, no type, the old imported "Natural", or nothing found for the type: by location
  select x.ctx, x.why into ctx, why from gis.fw_level_pick(p_site, p_geom, p_ends, p_natural) x;
end
$$;

-- Re-label every automatic level (all sites, or one). Returns the number of levels changed.
create or replace function gis.fw_assign_level_contexts(p_site text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare site text; ends jsonb; nat text; k integer; n integer := 0;
  old_editor text := current_setting('fw.editor', true);
  old_auto text := current_setting('fw.level_auto', true);
begin
  perform set_config('fw.editor', 'OpenTrowel (level contexts)', true);   -- edited_by on the changed levels
  perform set_config('fw.level_auto', 'on', true);                         -- the row trigger leaves these alone
  for site in select distinct l.site_code from gis.levels l where l.site_code is not null and (p_site is null or l.site_code = p_site) loop
    ends := gis.fw_intervention_ends(site);
    nat := gis.fw_natural_context(site);
    update gis.levels l set context_no = p.ctx, context_from = p.why
      from (select l2.fid, x.ctx, x.why
              from gis.levels l2 cross join lateral gis.fw_level_pick_typed(site, l2.geom, ends, nat, l2.level_type) x
             where l2.site_code = site and l2.geom is not null
               and (l2.context_from like 'auto%' or (l2.context_from is null and nullif(trim(l2.context_no), '') is null))) p
     where l.fid = p.fid and (l.context_no is distinct from p.ctx or l.context_from is distinct from p.why);
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  perform set_config('fw.editor', coalesce(old_editor, ''), true);
  perform set_config('fw.level_auto', coalesce(old_auto, ''), true);
  return n;
end
$$;
revoke all on function gis.fw_intervention_ends(text), gis.fw_natural_context(text),
  gis.fw_natural_pick(text, extensions.geometry, text),
  gis.fw_level_pick(text, extensions.geometry, jsonb, text), gis.fw_assign_level_contexts(text),
  gis.fw_topsoil_context(text), gis.fw_level_pick_typed(text, extensions.geometry, jsonb, text, text) from public;

-- Each level as it is added, moved or has its context number typed / cleared
create or replace function gis.fw_level_context_row() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('fw.level_auto', true), '') = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    new.context_from := case when nullif(trim(new.context_no), '') is not null and coalesce(new.context_from, '') not like 'auto%'
                             then 'surveyor' else null end;
  elsif new.context_no is distinct from old.context_no then
    new.context_from := case when nullif(trim(new.context_no), '') is null then null else 'surveyor' end;
  end if;
  if new.site_code is not null and new.geom is not null and (new.context_from is null or new.context_from like 'auto%') then
    begin
      select x.ctx, x.why into new.context_no, new.context_from
        from gis.fw_level_pick_typed(new.site_code, new.geom, gis.fw_intervention_ends(new.site_code),
                                     gis.fw_natural_context(new.site_code), new.level_type) x;
    exception when others then
      raise warning 'OpenTrowel level context not worked out: %', sqlerrm;   -- the level still saves
    end;
  end if;
  return new;
end
$$;
-- "zz" so it runs after the site code is filled in from the site boundary
drop trigger if exists fw_zz_level_context on gis.levels;
create trigger fw_zz_level_context before insert or update on gis.levels
  for each row execute function gis.fw_level_context_row();

-- Everything else that can change a level's context: re-label the automatic ones
create or replace function gis.fw_relevel() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform gis.fw_assign_level_contexts(null);
  return null;
exception when others then
  -- never let labelling levels stop a phone syncing or a QGIS / QField save
  raise warning 'OpenTrowel level contexts not updated: %', sqlerrm;
  return null;
end
$$;
drop trigger if exists fw_relevel on gis.excavated_slots;
create trigger fw_relevel after insert or update or delete on gis.excavated_slots for each statement execute function gis.fw_relevel();
drop trigger if exists fw_relevel on gis.site_plan;
create trigger fw_relevel after insert or update or delete on gis.site_plan for each statement execute function gis.fw_relevel();
drop trigger if exists fw_relevel on public.fw_records;
create trigger fw_relevel after insert or update or delete on public.fw_records for each statement execute function gis.fw_relevel();
drop trigger if exists fw_relevel on public.fw_projects;
create trigger fw_relevel after insert or update or delete on public.fw_projects for each statement execute function gis.fw_relevel();

select gis.fw_assign_level_contexts();
