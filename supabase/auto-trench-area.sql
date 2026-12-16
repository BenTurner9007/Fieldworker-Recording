-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- auto-trench-area.sql: fill in a record's Trench and Area from where it lies on the map.
--
-- A context or intervention record is "on the map" through the QGIS / QField shapes that
-- carry its number:
--   context       excavated_slots (its context_no, or the slot of its intervention), site_plan,
--                 context_labels, and the small finds, samples and bulk finds recorded in it
--   intervention  excavated_slots (intervention_no)
-- Where those shapes fall inside a trench (gis.trench_location) the record's Trench is filled
-- in; inside a limit of excavation with an area number (gis.limit_of_excavation.area_no) its
-- Area is filled in (contexts only: an intervention's "Trench / Area" takes the trench).
-- If the shapes fall in more than one, the one holding most of them wins.
--
-- Only EMPTY boxes are filled: a number typed on the phone is never changed, and once filled
-- the number stays (clear the box to have it worked out again). Runs when a record is saved
-- and whenever trenches, limits of excavation or the linked shapes change.
-- Run after site-boundary.sql and record-history.sql. Safe to run again.

-- Trench and area for a record, from its shapes on the map
create or replace function gis.fw_record_place(p_site text, p_type text, p_number text, p_ivn text,
                                               out trench text, out area text)
language plpgsql stable security definer set search_path = '' as $$
declare n text := gis.fw_bare(p_number); i text := gis.fw_bare(p_ivn); g extensions.geometry[];
begin
  if p_site is null or coalesce(n, '') = '' then return; end if;
  if p_type = 'intervention' then
    g := array(select s.geom from gis.excavated_slots s
                where s.site_code = p_site and s.geom is not null and gis.fw_bare(s.intervention_no) = n);
  elsif p_type = 'context' then
    g := array(
      select s.geom from gis.excavated_slots s
       where s.site_code = p_site and s.geom is not null
         and (gis.fw_bare(s.context_no) = n
              or (coalesce(i, '') <> '' and gis.fw_bare(s.intervention_no) = i))
      union all select x.geom from gis.site_plan x where x.site_code = p_site and x.geom is not null and gis.fw_bare(x.context_no) = n
      union all select x.geom from gis.context_labels x where x.site_code = p_site and x.geom is not null and gis.fw_bare(x.context_no) = n
      union all select x.geom from gis.small_finds x where x.site_code = p_site and x.geom is not null and gis.fw_bare(x.context_no) = n
      union all select x.geom from gis.enviro_samples x where x.site_code = p_site and x.geom is not null and gis.fw_bare(x.context_no) = n
      union all select x.geom from gis.bulk_finds x where x.site_code = p_site and x.geom is not null and gis.fw_bare(x.context_no) = n);
  else
    return;
  end if;
  if cardinality(g) = 0 then return; end if;

  select t.trench_no into trench
    from gis.trench_location t cross join unnest(g) s(geom)
   where t.site_code = p_site and t.geom is not null and nullif(trim(t.trench_no), '') is not null
     and extensions.st_intersects(t.geom, s.geom)
   group by t.trench_no
   order by count(*) desc, gis.fw_sort_no(t.trench_no) limit 1;
  trench := nullif(trim(trench), '');

  if p_type = 'context' then
    select a.area_no into area
      from gis.limit_of_excavation a cross join unnest(g) s(geom)
     where a.site_code = p_site and a.geom is not null and nullif(trim(a.area_no), '') is not null
       and extensions.st_intersects(a.geom, s.geom)
     group by a.area_no
     order by count(*) desc, gis.fw_sort_no(a.area_no) limit 1;
    area := nullif(trim(area), '');
  end if;
end
$$;

-- The trench number as the app writes it: the app's own trench record where there is one,
-- else the map's number without a "Tr" / "Trench" in front
create or replace function gis.fw_trench_ref(p_project text, p_trench text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select r.number from public.fw_records r
      where r.project_id = p_project and r.type = 'trench' and not r.deleted
        and gis.fw_bare(r.number) = gis.fw_bare(p_trench) limit 1),
    regexp_replace(trim(p_trench), '^(trench|tr)\.?\s*', '', 'i'))
$$;

-- data with its empty Trench / Area filled in, or null if there is nothing to fill
create or replace function gis.fw_fill_place(p_project text, p_type text, p_number text, p_data jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare site text; pl record; d jsonb := p_data;
  want_t boolean := coalesce(trim(p_data ->> 'trench'), '') = '';
  want_a boolean := p_type = 'context' and coalesce(trim(p_data ->> 'area'), '') = '';
begin
  if p_type not in ('context', 'intervention') or not (want_t or want_a) then return null; end if;
  select p.site_code into site from public.fw_projects p where p.id = p_project and not p.deleted;
  if site is null then return null; end if;
  select * into pl from gis.fw_record_place(site, p_type, p_number, p_data ->> 'intervention');
  if want_t and pl.trench is not null then
    d := jsonb_set(d, '{trench}', to_jsonb(gis.fw_trench_ref(p_project, pl.trench)));
  end if;
  if want_a and pl.area is not null then d := jsonb_set(d, '{area}', to_jsonb(regexp_replace(pl.area, '^area\s*', '', 'i'))); end if;
  return case when d is distinct from p_data then d end;
end
$$;

-- As a record is saved from a phone or the web map
create or replace function gis.fw_record_place_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d jsonb;
begin
  if new.deleted or new.type not in ('context', 'intervention') then return new; end if;
  -- an older edit arriving late is thrown away by fw_records_write: leave it alone
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then return new; end if;
  begin
    d := gis.fw_fill_place(new.project_id, new.type, new.number, new.data);
  exception when others then
    raise warning 'OpenTrowel trench / area not worked out: %', sqlerrm;   -- the record still saves
    return new;
  end;
  if d is not null then
    new.data := d;
    -- a new edit time, so the phone that sent it fetches the filled-in version back
    new.updated_at := greatest(new.updated_at + interval '1 millisecond', now());
  end if;
  return new;
end
$$;
-- "a_" so it runs before fw_records_audit (the change history sees the filled-in numbers)
drop trigger if exists fw_records_a_place on public.fw_records;
create trigger fw_records_a_place before insert or update on public.fw_records
  for each row execute function gis.fw_record_place_row();

-- Every record with an empty box (all sites, or one). Returns the number of records filled in.
create or replace function gis.fw_fill_places(p_site text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare k integer;
begin
  update public.fw_records r
     set data = f.d, updated_at = greatest(r.updated_at + interval '1 millisecond', now()),
         updated_by = 'OpenTrowel (from the map)'
    from (select r2.id, gis.fw_fill_place(r2.project_id, r2.type, r2.number, r2.data) as d
            from public.fw_records r2 join public.fw_projects p on p.id = r2.project_id
           where not r2.deleted and not p.deleted and r2.type in ('context', 'intervention')
             and (p_site is null or p.site_code = p_site)
             and (coalesce(trim(r2.data ->> 'trench'), '') = ''
                  or (r2.type = 'context' and coalesce(trim(r2.data ->> 'area'), '') = ''))) f
   where r.id = f.id and f.d is not null;
  get diagnostics k = row_count;
  return k;
end
$$;
revoke all on function gis.fw_record_place(text, text, text, text), gis.fw_trench_ref(text, text),
  gis.fw_fill_place(text, text, text, jsonb), gis.fw_fill_places(text) from public;

-- When trenches, limits of excavation or the linked shapes change
create or replace function gis.fw_refill_places() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform gis.fw_fill_places(null);
  return null;
exception when others then
  -- never let this stop a QGIS / QField save
  raise warning 'OpenTrowel trench / area not filled in: %', sqlerrm;
  return null;
end
$$;
do $$
declare t text;
begin
  foreach t in array array['trench_location', 'limit_of_excavation', 'excavated_slots', 'site_plan',
                           'context_labels', 'small_finds', 'enviro_samples', 'bulk_finds'] loop
    if to_regclass('gis.' || t) is not null then
      execute format('drop trigger if exists fw_refill_places on gis.%I', t);
      execute format('create trigger fw_refill_places after insert or update or delete on gis.%I
                        for each statement execute function gis.fw_refill_places()', t);
    end if;
  end loop;
end $$;

select gis.fw_fill_places();
