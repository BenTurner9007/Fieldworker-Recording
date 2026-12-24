-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- Kit tracker: the company's kit, each item with a QR label, scanned out to a project and
-- scanned back in at the store (js/kit.js, js/kit-store.js).
-- Run after schema.sql. Safe to run again.
--
--   1. public.fw_kit: one row per item, and where it is now
--   2. public.fw_kit_moves: every scan out and back in. Added to, never changed
--
-- Who can do what: everyone on the team can see the kit and scan it out and in; supervisors and
-- admins add, change and remove items. Clients (fw_clients) and signed-out visitors see nothing.
-- Where an item is (is_out, project_id, moved_...) is only ever set by its scans, not by hand.
--
-- To remove: drop table public.fw_kit_moves; drop table public.fw_kit;
--            drop function public.fw_kit_stamp(), public.fw_kit_move_stamp(), public.fw_kit_move_apply();

-- ---- 1. The kit list -------------------------------------------------------------------------
create table if not exists public.fw_kit (
  id           text primary key default gen_random_uuid()::text,
  code         text not null check (code ~ '^[A-Z0-9][A-Z0-9-]{0,19}$' and code ~ '[0-9]'),
  name         text not null check (btrim(name) <> ''),
  kind         text not null default 'Other',
  kept_at      text not null default '',
  notes        text not null default '',
  is_out       boolean not null default false,
  project_id   text references public.fw_projects (id) on delete set null,
  moved_at     timestamptz,
  moved_by     text,
  moved_name   text,
  deleted      boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  updated_by   text
);
create unique index if not exists fw_kit_code on public.fw_kit (code);
create index if not exists fw_kit_project on public.fw_kit (project_id);
create index if not exists fw_kit_updated on public.fw_kit (updated_at);

comment on table public.fw_kit is 'Kit tracker: one row per item of company kit with a QR label, and whether it is in the store or out on a project.';
comment on column public.fw_kit.code is 'The code on the label, e.g. KIT-001. Never used again for another item, even after this one is removed.';
comment on column public.fw_kit.name is 'What it is, e.g. Leica GS18 GNSS rover.';
comment on column public.fw_kit.kind is 'The kind of kit, e.g. Survey.';
comment on column public.fw_kit.kept_at is 'Where it lives in the store, e.g. Shelf 3.';
comment on column public.fw_kit.notes is 'Anything worth knowing: serial number, what should be in the case.';
comment on column public.fw_kit.is_out is 'True while it is out on a project, false when it is in the store. Set by its scans.';
comment on column public.fw_kit.project_id is 'The project it is out to (fw_projects.id). Empty when it is in the store.';
comment on column public.fw_kit.moved_at is 'When it was last scanned out or in.';
comment on column public.fw_kit.moved_by is 'Email of the person who last scanned it.';
comment on column public.fw_kit.moved_name is 'Name of the person who last scanned it.';
comment on column public.fw_kit.deleted is 'True once a supervisor has taken it off the list (sold, lost, scrapped). Its history is kept.';

create or replace function public.fw_kit_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.jwt() ->> 'email', new.updated_by);
  return new;
end $$;
drop trigger if exists fw_kit_stamp on public.fw_kit;
create trigger fw_kit_stamp before insert or update on public.fw_kit
  for each row execute function public.fw_kit_stamp();

-- ---- 2. The scans ----------------------------------------------------------------------------
create table if not exists public.fw_kit_moves (
  id          text primary key,
  kit_id      text not null references public.fw_kit (id) on delete cascade,
  action      text not null check (action in ('out', 'in')),
  project_id  text references public.fw_projects (id) on delete set null,
  at          timestamptz not null default now(),
  by_email    text,
  by_name     text,
  synced_at   timestamptz not null default now()
);
create index if not exists fw_kit_moves_kit on public.fw_kit_moves (kit_id, at desc);
create index if not exists fw_kit_moves_project on public.fw_kit_moves (project_id);

comment on table public.fw_kit_moves is 'Kit tracker: every time an item was scanned out to a project or back in to the store. Rows are added, never changed.';
comment on column public.fw_kit_moves.id is 'Made on the phone, so a scan sent twice over a weak signal is only kept once.';
comment on column public.fw_kit_moves.action is 'out = taken to a project; in = back in the store.';
comment on column public.fw_kit_moves.at is 'When it was scanned, by the phone''s clock (never later than when it reached the database).';
comment on column public.fw_kit_moves.synced_at is 'When the scan reached the database: later than "at" if the phone had no signal.';

-- Who and when are set here, not taken from the phone
create or replace function public.fw_kit_move_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.synced_at := now();
  new.at := least(coalesce(new.at, now()), now()); -- a phone with a fast clock can't block later scans
  new.by_email := auth.jwt() ->> 'email';
  new.by_name := (select nullif(btrim(t.name), '') from public.fw_team t where lower(t.email) = lower(new.by_email) limit 1);
  if new.action = 'in' or not exists (select 1 from public.fw_projects p where p.id = new.project_id) then
    new.project_id := null;
  end if;
  return new;
end $$;
drop trigger if exists fw_kit_move_stamp on public.fw_kit_moves;
create trigger fw_kit_move_stamp before insert on public.fw_kit_moves
  for each row execute function public.fw_kit_move_stamp();

-- The latest scan says where the item is. One that arrives late from a phone with no signal
-- goes in the history without undoing a newer one.
create or replace function public.fw_kit_move_apply() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.fw_kit k
     set is_out = (new.action = 'out'), project_id = new.project_id,
         moved_at = new.at, moved_by = new.by_email, moved_name = new.by_name
   where k.id = new.kit_id and (k.moved_at is null or k.moved_at <= new.at);
  return null;
end $$;
drop trigger if exists fw_kit_move_apply on public.fw_kit_moves;
create trigger fw_kit_move_apply after insert on public.fw_kit_moves
  for each row execute function public.fw_kit_move_apply();

revoke execute on function public.fw_kit_stamp() from public, anon, authenticated;
revoke execute on function public.fw_kit_move_stamp() from public, anon, authenticated;
revoke execute on function public.fw_kit_move_apply() from public, anon, authenticated;

-- ---- 3. Access -------------------------------------------------------------------------------
alter table public.fw_kit enable row level security;
alter table public.fw_kit_moves enable row level security;
revoke all on public.fw_kit, public.fw_kit_moves from anon, authenticated;
grant select on public.fw_kit, public.fw_kit_moves to authenticated;
grant insert (id, code, name, kind, kept_at, notes) on public.fw_kit to authenticated;
grant update (name, kind, kept_at, notes, deleted) on public.fw_kit to authenticated;
grant insert (id, kit_id, action, project_id, at) on public.fw_kit_moves to authenticated;

drop policy if exists "team can read" on public.fw_kit;
drop policy if exists "supervisors can add" on public.fw_kit;
drop policy if exists "supervisors can change" on public.fw_kit;
create policy "team can read" on public.fw_kit
  for select to authenticated using ((select public.fw_is_member()));
create policy "supervisors can add" on public.fw_kit
  for insert to authenticated with check ((select public.fw_is_supervisor()));
create policy "supervisors can change" on public.fw_kit
  for update to authenticated using ((select public.fw_is_supervisor())) with check ((select public.fw_is_supervisor()));

drop policy if exists "team can read" on public.fw_kit_moves;
drop policy if exists "team can scan" on public.fw_kit_moves;
create policy "team can read" on public.fw_kit_moves
  for select to authenticated using ((select public.fw_is_member()));
create policy "team can scan" on public.fw_kit_moves
  for insert to authenticated with check ((select public.fw_is_member()));

-- Phones hear about a scan straight away
do $$ begin alter publication supabase_realtime add table public.fw_kit;
exception when duplicate_object then null; end $$;
