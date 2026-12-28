-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- One person at a time on a record's form: the first to open it (with signal) has the lock.
--
-- The form renews its lock every 20 seconds. A lock not renewed for 2 minutes has lapsed (the phone lost
-- signal, was locked or ran flat), so nothing stays locked for good. js/locks.js is the other half.
-- A lock only guards the forms. Saves are never refused here: a phone that was offline must still be able
-- to send its work, and then the latest edit wins, as before. Safe to run again.

create table if not exists public.fw_locks (
  record_id text primary key references public.fw_records (id) on delete cascade,
  key   text not null,                        -- one opening of the form, on one device
  email text not null,
  name  text not null,
  since timestamptz not null default now(),
  seen  timestamptz not null default now()
);
-- Reached only through the two functions below
alter table public.fw_locks enable row level security;
revoke all on public.fw_locks from public, anon, authenticated;

-- p_mode: 'open'  take it if it's free, or if it's your own from another device or an earlier opening
--         'keep'  renew it, or take it if it's free
--         'force' take it from whoever has it (supervisors and admins)
--         'peek'  only look
-- Returns { ok, mine, name, since, self, updated }. ok: this form can be edited. self: your own login has it.
create or replace function public.fw_lock(p_record text, p_key text, p_mode text default 'open')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me text := lower(auth.jwt() ->> 'email');
  who text;
  rec record;
  l public.fw_locks;
  lapse constant interval := interval '2 minutes';
begin
  if not public.fw_is_member() then raise exception 'Team members only' using errcode = '42501'; end if;
  if p_mode not in ('open', 'keep', 'force', 'peek') or coalesce(length(p_key), 0) not between 8 and 80 then
    raise exception 'Bad lock request' using errcode = '22023';
  end if;
  if p_mode = 'force' and not public.fw_is_supervisor() then raise exception 'Supervisors only' using errcode = '42501'; end if;
  select r.updated_at, r.type, r.created_by into rec from public.fw_records r where r.id = p_record and not r.deleted;
  -- Not uploaded yet, or not theirs to see: nothing to lock, and nothing said about it
  if not found or not public.fw_record_visible(rec.type, rec.created_by) then
    return jsonb_build_object('ok', true, 'mine', false);
  end if;
  if p_mode <> 'peek' then
    select coalesce(nullif(trim(t.name), ''), nullif(trim(t.initials), ''), 'A team member') into who from public.fw_team t where lower(t.email) = me;
    insert into public.fw_locks as k (record_id, key, email, name) values (p_record, p_key, me, who)
    on conflict (record_id) do update
      set key = excluded.key, email = excluded.email, name = excluded.name, seen = now(),
          since = case when k.key = excluded.key and k.seen > now() - lapse then k.since else now() end
      where k.key = excluded.key or k.seen <= now() - lapse or p_mode = 'force' or (p_mode = 'open' and k.email = excluded.email);
  end if;
  select * into l from public.fw_locks k where k.record_id = p_record and k.seen > now() - lapse;
  return jsonb_build_object('ok', l.key is null or l.key = p_key, 'mine', coalesce(l.key = p_key, false),
    'name', l.name, 'since', l.since, 'self', coalesce(l.email = me, false), 'updated', rec.updated_at);
end $$;

create or replace function public.fw_unlock(p_record text, p_key text)
returns void language sql volatile security definer set search_path = '' as $$
  delete from public.fw_locks
   where public.fw_is_member() and ((record_id = p_record and key = p_key) or seen < now() - interval '1 day')
$$;

revoke all on function public.fw_lock(text, text, text), public.fw_unlock(text, text) from public, anon;
grant execute on function public.fw_lock(text, text, text), public.fw_unlock(text, text) to authenticated;
