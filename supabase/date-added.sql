-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- date-added.sql: every shape and every record has a date, so the timeline can place it.
--
-- Run after gis-edit.sql and linked-views.sql. Safe to re-run (only empty dates are filled). Makes:
--   gis.<layer>.date_added        the day a shape joined the site plan. Filled in for new shapes; kept in step
--                                 with survey_date / excavated_date / located_on when those are changed; can be corrected.
--   gis.fw_date_added()           the trigger that fills it
--   public.fw_record_date()       the trigger that gives a record a date if it arrives without one
--
-- survey_date and excavated_date are never written to: they stay what the surveyor or digger entered.
--
-- Shapes drawn before this was set up are given the best date there is evidence for, in this order:
--   1. their own survey, excavated or located date
--   2. the date on the record whose number they carry (find, sample, drawing, borehole, intervention, context, trench)
--   3. the date of the nearest dated shape on the site within 2 m, if that is not after they were last edited
--   4. the day they were last edited
--   5. the date of the nearest dated shape on the site
-- 2 to 5 are estimates.

-- A shape's own date
create or replace function gis.fw_own_date(p jsonb) returns date
language sql immutable set search_path = '' as $$
  select left(coalesce(p ->> 'excavated_date', p ->> 'survey_date', p ->> 'located_on'), 10)::date
$$;

-- The date on the record whose number a shape carries, the most particular number first
create or replace function gis.fw_linked_date(p jsonb) returns date
language sql stable security definer set search_path = '' as $$
  select min(left(r.data ->> 'date', 10))::date
    from (values (1, 'find', 'find_no'), (2, 'sample', 'sample_no'), (3, 'drawing', 'drawing_no'), (4, 'borehole', 'borehole_no'),
                 (5, 'intervention', 'intervention_no'), (6, 'context', 'context_no'), (7, 'trench', 'trench_no')) k(n, type, col)
    join public.fw_projects pr on pr.site_code = p ->> 'site_code' and not pr.deleted
    join public.fw_records r on r.project_id = pr.id and r.type = k.type and not r.deleted
     and lower(r.number) = case when k.type = 'drawing' then gis.fw_drawing_base(p ->> k.col) else gis.fw_bare(p ->> k.col) end
   where r.data ->> 'date' ~ '^\d{4}-\d{2}-\d{2}'
   group by k.n order by k.n limit 1
$$;
revoke all on function gis.fw_linked_date(jsonb) from public, anon, authenticated;

create or replace function gis.fw_date_added() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  own date := gis.fw_own_date(to_jsonb(new));
begin
  if tg_op = 'UPDATE' then
    if own is not null and own is distinct from gis.fw_own_date(to_jsonb(old)) then new.date_added := own; end if;
    new.date_added := coalesce(new.date_added, old.date_added);
  end if;
  new.date_added := coalesce(new.date_added, own, gis.fw_linked_date(to_jsonb(new)), (now() at time zone 'Europe/London')::date);
  return new;
end $$;
revoke all on function gis.fw_date_added() from public, anon, authenticated;

do $$
declare
  t text;
  layers text[];
begin
  select array_agg(c.table_name::text) into layers
    from information_schema.columns c
    join information_schema.tables it using (table_schema, table_name)
   where c.table_schema = 'gis' and it.table_type = 'BASE TABLE' and c.column_name = 'edited_at'
     and exists (select 1 from information_schema.columns g where g.table_schema = 'gis' and g.table_name = c.table_name and g.column_name = 'geom');

  -- Filled with the layers' own triggers off, so this doesn't count as an edit (edited_by, edited_at stay as they are)
  foreach t in array layers loop
    execute format('alter table gis.%I add column if not exists date_added date', t);
    execute format('comment on column gis.%I.date_added is %L', t,
      'The day this shape joined the site plan, for the timeline. Filled in for you; correct it if it is wrong. Shapes drawn before 23 December 2026 with no survey or excavated date have an estimate.');
    execute format('alter table gis.%I disable trigger user', t);
    execute format('update gis.%I s set date_added = coalesce(gis.fw_own_date(to_jsonb(s)), gis.fw_linked_date(to_jsonb(s))) where date_added is null', t);
  end loop;

  create temp table fw_dated (site_code text, day date, geom extensions.geometry) on commit drop;
  foreach t in array layers loop
    if t <> 'site_boundary' then
      execute format('insert into fw_dated select site_code, date_added, geom from gis.%I where date_added is not null and geom is not null', t);
    end if;
  end loop;

  foreach t in array layers loop
    if t = 'site_boundary' then
      -- The boundary was there before the work inside it
      execute 'update gis.site_boundary s set date_added = least((select min(d.day) from fw_dated d where d.site_code = s.site_code), s.edited_at::date) where date_added is null';
    else
      execute format($q$
        update gis.%I s set date_added = coalesce(
          (select d.day from fw_dated d where d.site_code = s.site_code and extensions.st_dwithin(d.geom, s.geom, 2)
              and (s.edited_at is null or d.day <= s.edited_at::date)
            order by extensions.st_distance(d.geom, s.geom), d.day desc limit 1),
          s.edited_at::date,
          (select d.day from fw_dated d where d.site_code = s.site_code or s.site_code is null
            order by extensions.st_distance(d.geom, s.geom), d.day desc limit 1))
        where date_added is null$q$, t);
    end if;
    execute format('update gis.%I set date_added = current_date where date_added is null', t); -- nothing to go on
    execute format('alter table gis.%I enable trigger user', t);
    -- after fw_site_code_from_boundary in name order, so the site code is known
    execute format('drop trigger if exists fw_zz_date_added on gis.%I', t);
    execute format('create trigger fw_zz_date_added before insert or update on gis.%I for each row execute function gis.fw_date_added()', t);
  end loop;
end $$;

-- Records: the form's date, or what it was before, or the day the record was made
create or replace function public.fw_record_date() returns trigger
language plpgsql set search_path = '' as $$
declare
  day text;
begin
  if new.type = 'formdef' or new.data ->> 'date' ~ '^\d{4}-\d{2}-\d{2}' then return new; end if;
  if tg_op = 'UPDATE' and old.data ->> 'date' ~ '^\d{4}-\d{2}-\d{2}' then day := old.data ->> 'date'; end if;
  if day is null and jsonb_typeof(new.data -> 'changeLog') = 'array' then
    select left(e ->> 'at', 10) into day from jsonb_array_elements(new.data -> 'changeLog') e where e ->> 'created' = 'true' limit 1;
  end if;
  new.data := new.data || jsonb_build_object('date', coalesce(day, to_char(coalesce(new.updated_at, now()) at time zone 'Europe/London', 'YYYY-MM-DD')));
  return new;
end $$;
revoke all on function public.fw_record_date() from public, anon, authenticated;
drop trigger if exists fw_records_a_date on public.fw_records;
create trigger fw_records_a_date before insert or update on public.fw_records for each row execute function public.fw_record_date();
