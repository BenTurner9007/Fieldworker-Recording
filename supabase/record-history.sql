-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- record-history.sql: an audit trail of every change to a record that reaches the database.
--
-- Run after schema.sql (and site-diary.sql). Safe to re-run. Makes:
--   public.fw_record_changes    one row per version that reached the database: who made the edit and
--                               when (on the phone), who synced it, and each changed field's old and
--                               new value. Includes edits that were NOT applied because a newer
--                               version was already saved (a phone offline all day syncing late),
--                               and says whose version an edit replaced.
--   public.fw_record_audit()    the trigger that fills it (before insert or update on fw_records)
--
-- Nobody can add to, change or delete the history through the app: only the trigger writes to it.
-- Team members can read it, with the same rule as the records (the staff log stays supervisor-only).
-- The live walk track, photos' drawings and housekeeping fields are not compared (see the key list).
--
-- To remove: drop trigger fw_records_audit on public.fw_records; drop function public.fw_record_audit();
--   drop table public.fw_record_changes.

create table if not exists public.fw_record_changes (
  id bigint generated always as identity primary key,
  record_id text not null,
  project_id text not null,
  type text not null,
  number text,
  action text not null,                -- created | edited | deleted | restored | not applied
  changes jsonb not null default '{}', -- { field: { from, to } }
  edited_by text,                      -- who made the edit on the phone
  edited_at timestamptz,               -- when they made it
  replaced_by text,                    -- the version it replaced (or would have replaced)
  replaced_at timestamptz,
  synced_by text,                      -- the signed-in user whose phone sent it
  synced_at timestamptz not null default now()
);
create index if not exists fw_record_changes_record on public.fw_record_changes (record_id, synced_at);
create index if not exists fw_record_changes_project on public.fw_record_changes (project_id, synced_at);
comment on table public.fw_record_changes is 'Every version of an OpenTrowel record that reached the database, with the fields it changed. Written only by the fw_records_audit trigger. Built by supabase/record-history.sql.';

-- One value as short text for the history (long values, e.g. sketches, are summarised)
create or replace function public.fw_change_text(v jsonb) returns text
language sql immutable set search_path = '' as $$
  select case
    when v is null or v = 'null'::jsonb or v = '""'::jsonb or v = 'false'::jsonb then null
    when jsonb_typeof(v) = 'string' then left(v #>> '{}', 300)
    when length(v::text) > 300 then '(changed: ' || length(v::text) || ' characters)'
    else v::text end
$$;

create or replace function public.fw_record_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  skip text[] := array['id', 'projectId', 'type', 'updated', 'updatedBy', 'createdBy', 'dirty', 'deleted',
                       'changeLog', 'interpretationHistory', 'track', 'active', 'pics'];
  diff jsonb;
  act text;
begin
  if tg_op = 'INSERT' then
    -- an upsert of a record already here fires this first, then the UPDATE: log it there
    if exists (select 1 from public.fw_records r where r.id = new.id) then return new; end if;
    insert into public.fw_record_changes (record_id, project_id, type, number, action, edited_by, edited_at, synced_by)
    values (new.id, new.project_id, new.type, new.number, 'created', new.updated_by, new.updated_at, auth.jwt() ->> 'email');
    return new;
  end if;

  -- the fields whose values differ (by their text, so 1 and "1" count as the same)
  select coalesce(jsonb_object_agg(k, jsonb_build_object('from', public.fw_change_text(o.v), 'to', public.fw_change_text(n.v))), '{}')
    into diff
    from (select key as k, value as v from jsonb_each(old.data)) o
    full join (select key as k, value as v from jsonb_each(new.data)) n using (k)
   where not (k = any (skip))
     and public.fw_change_text(o.v) is distinct from public.fw_change_text(n.v);
  if new.number is distinct from old.number then
    diff := diff || jsonb_build_object('number', jsonb_build_object('from', old.number, 'to', new.number));
  end if;

  act := case
    when new.updated_at < old.updated_at then 'not applied'   -- fw_on_write keeps the newer version
    when new.deleted and not old.deleted then 'deleted'
    when old.deleted and not new.deleted then 'restored'
    else 'edited' end;
  -- a re-upload of the same version, or a change only to skipped fields: nothing to record
  if diff = '{}'::jsonb and act in ('edited', 'not applied') then return new; end if;

  insert into public.fw_record_changes (record_id, project_id, type, number, action, changes,
                                        edited_by, edited_at, replaced_by, replaced_at, synced_by)
  values (new.id, new.project_id, new.type, coalesce(new.number, old.number), act, diff,
          new.updated_by, new.updated_at, old.updated_by, old.updated_at, auth.jwt() ->> 'email');
  return new;
end $$;
revoke execute on function public.fw_record_audit() from anon, authenticated, public;

-- Runs before fw_records_write (triggers fire in name order), so an edit that the write
-- trigger then refuses as older is still recorded, marked 'not applied'.
drop trigger if exists fw_records_audit on public.fw_records;
create trigger fw_records_audit before insert or update on public.fw_records
  for each row execute function public.fw_record_audit();

-- Read only, for team members; the staff log's history for supervisors only (as the records)
alter table public.fw_record_changes enable row level security;
revoke all on public.fw_record_changes from anon, authenticated;
grant select on public.fw_record_changes to authenticated;
drop policy if exists "team can read history" on public.fw_record_changes;
create policy "team can read history" on public.fw_record_changes
  for select to authenticated using (public.fw_is_member() and (type <> 'staff' or public.fw_is_supervisor()));

-- Export view: one row per changed field, easy to filter in Excel or QGIS
-- QGIS uses a view's first column as its row ID and refuses the layer if it repeats, so each
-- view that has several rows per record starts with a unique fid.
drop view if exists public.fw_change_history;
create view public.fw_change_history with (security_invoker = true) as
select (row_number() over (order by c.id, f.key))::int as fid, c.id as change_id, p.site_code, c.type as register, c.number as record_no, c.record_id, c.action,
       c.edited_by, c.edited_at, c.synced_by, c.synced_at, c.replaced_by, c.replaced_at,
       f.key as field, f.value ->> 'from' as value_from, f.value ->> 'to' as value_to
  from public.fw_record_changes c
  join public.fw_projects p on p.id = c.project_id
  left join lateral jsonb_each(c.changes) f on true;
grant select on public.fw_change_history to authenticated;
