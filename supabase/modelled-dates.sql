-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- Modelled (Bayesian) dates for QGIS and the printed sheets. The dates are worked out in the browser
-- (js/chronology.js); a supervisor saves them from the web map's Matrix window, and everything the
-- database draws reads the saved copy.
-- Run after schema.sql and BEFORE views.sql (fw_contexts uses it). Safe to run again.
--
--   1. public.fw_model_runs:     one row per project: when its dates were worked out, by whom, how
--   2. public.fw_modelled_dates: one row per context with a date
--   3. fw_records changes that would alter the dates mark the project's run out of date
--
-- The team can read them; only supervisors save or remove them, through fw_save_modelled_dates and
-- fw_clear_modelled_dates. Clients and signed-out visitors see nothing.
--
-- To remove: take the modelled_... columns out of fw_contexts (views.sql), then
--            drop table public.fw_modelled_dates, public.fw_model_runs;
--            drop function public.fw_model_stale() cascade; drop function public.fw_dating_part(text, text, jsonb, boolean),
--              public.fw_dating_key(text), public.fw_save_modelled_dates(text, text, jsonb, jsonb), public.fw_clear_modelled_dates(text);

create table if not exists public.fw_model_runs (
  project_id  text primary key references public.fw_projects (id) on delete cascade,
  made_at     timestamptz not null default now(),
  made_by     text,
  specialist  boolean not null default false,
  unsure      boolean not null default true,
  settled     boolean not null default true,
  stale       boolean not null default false
);
comment on table public.fw_model_runs is 'Modelled (Bayesian) dates: one row per project, for the dates now shown in QGIS and on the printed sheets.';
comment on column public.fw_model_runs.made_at is 'When the dates were worked out and saved.';
comment on column public.fw_model_runs.made_by is 'Email of the supervisor who saved them.';
comment on column public.fw_model_runs.specialist is 'True if specialist dates were used, false for field spot dates only.';
comment on column public.fw_model_runs.unsure is 'True if probable and possible relationships were used.';
comment on column public.fw_model_runs.settled is 'False if the model did not settle, so the dates need extra care.';
comment on column public.fw_model_runs.stale is 'True once a context, find or sample has changed in a way that could alter the dates.';

create table if not exists public.fw_modelled_dates (
  project_id   text not null references public.fw_model_runs (project_id) on delete cascade,
  context_no   text not null,
  likely       text not null check (length(likely) between 1 and 40),
  outer_range  text check (length(outer_range) <= 40),
  year_from    integer,
  year_to      integer,
  dated_from   text check (length(dated_from) <= 60),
  primary key (project_id, context_no)
);
comment on table public.fw_modelled_dates is 'Modelled (Bayesian) dates: one row per context with a date.';
comment on column public.fw_modelled_dates.context_no is 'The context number.';
comment on column public.fw_modelled_dates.likely is 'The likely date (68%), or only before or after a date.';
comment on column public.fw_modelled_dates.outer_range is 'The outer range (95%). Empty when the date is only before or after.';
comment on column public.fw_modelled_dates.year_from is 'First year of the likely date (BC is negative). Empty for "before".';
comment on column public.fw_modelled_dates.year_to is 'Last year of the likely date (BC is negative). Empty for "after".';
comment on column public.fw_modelled_dates.dated_from is 'What the date rests on: its own finds or samples, or only the contexts around it.';

alter table public.fw_model_runs enable row level security;
alter table public.fw_modelled_dates enable row level security;
revoke all on public.fw_model_runs, public.fw_modelled_dates from anon, authenticated;
grant select on public.fw_model_runs, public.fw_modelled_dates to authenticated;
drop policy if exists "team can read" on public.fw_model_runs;
create policy "team can read" on public.fw_model_runs for select to authenticated using ((select public.fw_is_member()));
drop policy if exists "team can read" on public.fw_modelled_dates;
create policy "team can read" on public.fw_modelled_dates for select to authenticated using ((select public.fw_is_member()));

-- ---- What a record adds to the dating: null if nothing. Keep in step with gatherEvidence() in js/chronology.js ----
create or replace function public.fw_dating_part(p_type text, p_number text, p_data jsonb, p_deleted boolean) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_deleted then null
    when p_type = 'context' then jsonb_build_array(p_number, p_data -> 'relationships',
      jsonb_typeof(p_data -> 'observations') = 'array' and p_data -> 'observations' ? 'Possibly intrusive finds')::text
    when p_type in ('find', 'bulk', 'sample') and nullif(concat(case when p_type <> 'sample' then p_data ->> 'period' end,
        p_data ->> 'dateFrom', p_data ->> 'dateTo', case when p_type = 'sample' then p_data ->> 'c14Age' end), '') is not null
      then jsonb_build_array(p_type, p_data ->> 'context', case when p_type <> 'sample' then p_data ->> 'period' end, p_data ->> 'dateFrom', p_data ->> 'dateTo',
        p_data ->> 'dateUse', case when p_type = 'sample' then p_data ->> 'c14Age' end, case when p_type = 'sample' then p_data ->> 'c14Error' end)::text
  end
$$;

create or replace function public.fw_model_stale() returns trigger
language plpgsql security definer set search_path = '' as $$
declare was text; now_is text; was_in text; now_in text;
begin
  if tg_op <> 'INSERT' and old.type in ('context', 'find', 'bulk', 'sample') then
    was := public.fw_dating_part(old.type, old.number::text, old.data, old.deleted); was_in := old.project_id;
  end if;
  if tg_op <> 'DELETE' and new.type in ('context', 'find', 'bulk', 'sample') then
    now_is := public.fw_dating_part(new.type, new.number::text, new.data, new.deleted); now_in := new.project_id;
  end if;
  if was is distinct from now_is or (was is not null and was_in is distinct from now_in) then
    update public.fw_model_runs set stale = true where project_id in (was_in, now_in) and not stale;
  end if;
  return null;
end $$;
drop trigger if exists fw_records_model_stale on public.fw_records;
create trigger fw_records_model_stale after insert or update or delete on public.fw_records
  for each row execute function public.fw_model_stale();
revoke execute on function public.fw_model_stale() from public, anon, authenticated;
revoke execute on function public.fw_dating_part(text, text, jsonb, boolean) from public, anon, authenticated;

-- ---- Saving ----
-- The web map asks for this key, then loads the records and works out the dates. If the key has changed
-- by the time it saves, something was edited meanwhile and the dates are refused.
create or replace function public.fw_dating_key(p_project text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.fw_is_member() then raise exception 'Not on the team' using errcode = '42501'; end if;
  return (select md5(coalesce(string_agg(r.id || public.fw_dating_part(r.type, r.number::text, r.data, r.deleted), '|' order by r.id), ''))
            from public.fw_records r where r.project_id = p_project and r.type in ('context', 'find', 'bulk', 'sample') and not r.deleted);
end $$;

-- p_run: { specialist, unsure, settled }   p_dates: [{ no, likely, outer, from, to, basis }]
create or replace function public.fw_save_modelled_dates(p_project text, p_key text, p_run jsonb, p_dates jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.fw_is_supervisor() then raise exception 'Only supervisors can save modelled dates' using errcode = '42501'; end if;
  if not exists (select 1 from public.fw_projects p where p.id = p_project and not p.deleted) then raise exception 'Project not found'; end if;
  if jsonb_typeof(p_dates) is distinct from 'array' or jsonb_array_length(p_dates) = 0 then raise exception 'No dates to save'; end if;
  -- The project's row is taken first, so an edit arriving now waits, then marks these dates out of date
  insert into public.fw_model_runs as m (project_id, made_at, made_by, specialist, unsure, settled, stale)
  values (p_project, now(), auth.jwt() ->> 'email', coalesce((p_run ->> 'specialist')::boolean, false),
          coalesce((p_run ->> 'unsure')::boolean, true), coalesce((p_run ->> 'settled')::boolean, true), false)
  on conflict (project_id) do update set made_at = excluded.made_at, made_by = excluded.made_by, specialist = excluded.specialist,
    unsure = excluded.unsure, settled = excluded.settled, stale = false;
  if p_key is distinct from public.fw_dating_key(p_project) then
    raise exception 'Records have changed since the dates were worked out. Try again' using errcode = '40001';
  end if;
  delete from public.fw_modelled_dates where project_id = p_project;
  insert into public.fw_modelled_dates (project_id, context_no, likely, outer_range, year_from, year_to, dated_from)
  select distinct on (r.number::text) p_project, r.number::text, x.likely, nullif(x."outer", ''), x."from", x."to", nullif(x.basis, '')
    from jsonb_to_recordset(p_dates) as x(no text, likely text, "outer" text, "from" integer, "to" integer, basis text)
    join public.fw_records r on r.project_id = p_project and r.type = 'context' and not r.deleted and r.number::text = x.no
   order by r.number::text;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.fw_clear_modelled_dates(p_project text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.fw_is_supervisor() then raise exception 'Only supervisors can remove modelled dates' using errcode = '42501'; end if;
  delete from public.fw_model_runs where project_id = p_project;
end $$;

revoke all on function public.fw_dating_key(text), public.fw_save_modelled_dates(text, text, jsonb, jsonb), public.fw_clear_modelled_dates(text) from public, anon;
grant execute on function public.fw_dating_key(text), public.fw_save_modelled_dates(text, text, jsonb, jsonb), public.fw_clear_modelled_dates(text) to authenticated;
