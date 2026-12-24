-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- Kit tracker: the company's kit, each item with its own ID, signed out to a project and back in
-- at the store, with damage, calibration dates and a picture (js/kit.js, js/kit-store.js).
-- Run after schema.sql. Safe to run again.
--
--   1. public.fw_kit: one row per item, and where it is now
--   2. public.fw_kit_moves: every time it went out, came back, was damaged or fixed. Added to, never changed
--   3. public.fw_kit_pictures: one small picture per item
--
-- Who can do what: everyone on the team can see the kit, sign it out and in, and report damage;
-- supervisors and admins add, change and remove items, set pictures and dates, and mark damage as fixed. Clients (fw_clients) and signed-out visitors see nothing.
-- Where an item is and its condition (is_out, project_id, moved_..., damage...) are only ever set by fw_kit_moves.
--
-- To remove: drop table public.fw_kit_pictures; drop table public.fw_kit_moves; drop table public.fw_kit;
--            drop function public.fw_kit_stamp(), public.fw_kit_move_stamp(), public.fw_kit_move_apply(),
--                          public.fw_kit_picture_stamp();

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
alter table public.fw_kit
  add column if not exists damaged         boolean not null default false,
  add column if not exists damage_note     text not null default '',
  add column if not exists damage_at       timestamptz,
  add column if not exists damage_name     text,
  add column if not exists calibrated_on   date,
  add column if not exists calibration_due date,
  add column if not exists picture_at      timestamptz;
create unique index if not exists fw_kit_code on public.fw_kit (code);
create index if not exists fw_kit_project on public.fw_kit (project_id);
create index if not exists fw_kit_updated on public.fw_kit (updated_at);

comment on table public.fw_kit is 'Kit tracker: one row per item of company kit, where it is, its condition and its calibration dates.';
comment on column public.fw_kit.code is 'Its unique ID, marked on the kit, e.g. KIT-001. Never used again for another item, even after this one is removed.';
comment on column public.fw_kit.name is 'What it is, e.g. Leica GS18 GNSS rover.';
comment on column public.fw_kit.kind is 'The kind of kit, e.g. Survey.';
comment on column public.fw_kit.kept_at is 'Where it lives in the store, e.g. Shelf 3.';
comment on column public.fw_kit.notes is 'Anything worth knowing: serial number, what should be in the case.';
comment on column public.fw_kit.is_out is 'True while it is out on a project, false when it is in the store. Set by fw_kit_moves.';
comment on column public.fw_kit.project_id is 'The project it is out to (fw_projects.id). Empty when it is in the store.';
comment on column public.fw_kit.moved_at is 'When it last went out or came back.';
comment on column public.fw_kit.moved_by is 'Email of the person who last took it out or brought it back.';
comment on column public.fw_kit.moved_name is 'Name of the person who last took it out or brought it back.';
comment on column public.fw_kit.damaged is 'True from when someone reports damage until a supervisor marks it fixed. Set by fw_kit_moves.';
comment on column public.fw_kit.damage_note is 'What is wrong with it.';
comment on column public.fw_kit.damage_at is 'When it was last reported damaged or marked fixed.';
comment on column public.fw_kit.damage_name is 'Name of the person who did that.';
comment on column public.fw_kit.calibrated_on is 'When it was last calibrated. Empty if it does not need it.';
comment on column public.fw_kit.calibration_due is 'When its calibration runs out. Empty if it does not need it.';
comment on column public.fw_kit.picture_at is 'When its picture last changed (fw_kit_pictures), so phones know to fetch it. Empty if it has none.';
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

-- ---- 2. Out, in, damaged, fixed --------------------------------------------------------------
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
alter table public.fw_kit_moves add column if not exists note text not null default '';
alter table public.fw_kit_moves drop constraint if exists fw_kit_moves_action_check;
alter table public.fw_kit_moves add constraint fw_kit_moves_action_check check (action in ('out', 'in', 'damaged', 'fixed'));
create index if not exists fw_kit_moves_kit on public.fw_kit_moves (kit_id, at desc);
create index if not exists fw_kit_moves_project on public.fw_kit_moves (project_id);

comment on table public.fw_kit_moves is 'Kit tracker: every time an item went out to a project, came back to the store, was reported damaged or was fixed. Rows are added, never changed.';
comment on column public.fw_kit_moves.id is 'Made on the phone, so one sent twice over a weak signal is only kept once.';
comment on column public.fw_kit_moves.action is 'out = taken to a project; in = back in the store; damaged = damage reported; fixed = damage put right.';
comment on column public.fw_kit_moves.note is 'For damage: what is wrong.';
comment on column public.fw_kit_moves.at is 'When it happened, by the phone''s clock (never later than when it reached the database).';
comment on column public.fw_kit_moves.synced_at is 'When it reached the database: later than "at" if the phone had no signal.';

-- Who and when are set here, not taken from the phone
create or replace function public.fw_kit_move_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.synced_at := now();
  new.at := least(coalesce(new.at, now()), now()); -- a phone with a fast clock can't block later changes
  new.by_email := auth.jwt() ->> 'email';
  new.by_name := (select nullif(btrim(t.name), '') from public.fw_team t where lower(t.email) = lower(new.by_email) limit 1);
  if new.action <> 'out' or not exists (select 1 from public.fw_projects p where p.id = new.project_id) then
    new.project_id := null;
  end if;
  return new;
end $$;
drop trigger if exists fw_kit_move_stamp on public.fw_kit_moves;
create trigger fw_kit_move_stamp before insert on public.fw_kit_moves
  for each row execute function public.fw_kit_move_stamp();

-- The latest move says where the item is, and the latest damage report or fix its
-- condition. One that arrives late from a phone with no signal goes in the history without undoing a newer one.
create or replace function public.fw_kit_move_apply() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.fw_kit k
     set is_out = (new.action = 'out'), project_id = new.project_id,
         moved_at = new.at, moved_by = new.by_email, moved_name = new.by_name
   where new.action in ('out', 'in') and k.id = new.kit_id and (k.moved_at is null or k.moved_at <= new.at);
  update public.fw_kit k
     set damaged = (new.action = 'damaged'), damage_note = case when new.action = 'damaged' then new.note else '' end,
         damage_at = new.at, damage_name = coalesce(new.by_name, new.by_email)
   where new.action in ('damaged', 'fixed') and k.id = new.kit_id and (k.damage_at is null or k.damage_at <= new.at);
  return null;
end $$;
drop trigger if exists fw_kit_move_apply on public.fw_kit_moves;
create trigger fw_kit_move_apply after insert on public.fw_kit_moves
  for each row execute function public.fw_kit_move_apply();

revoke execute on function public.fw_kit_stamp() from public, anon, authenticated;
revoke execute on function public.fw_kit_move_stamp() from public, anon, authenticated;
revoke execute on function public.fw_kit_move_apply() from public, anon, authenticated;

-- ---- 3. Pictures ----------------------------------------------------------------------------
-- A small square JPEG as text (about 30 KB), made on the phone. In its own table so that signing
-- kit out and in doesn't send the picture to every phone again.
create table if not exists public.fw_kit_pictures (
  kit_id   text primary key references public.fw_kit (id) on delete cascade,
  picture  text not null check (length(picture) < 300000 and picture ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$')
);
comment on table public.fw_kit_pictures is 'Kit tracker: one small picture per item, shown beside it in the list.';
comment on column public.fw_kit_pictures.picture is 'A square JPEG up to 480 pixels across, as a data: URL.';

create or replace function public.fw_kit_picture_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then update public.fw_kit set picture_at = null where id = old.kit_id;
  else update public.fw_kit set picture_at = clock_timestamp() where id = new.kit_id; end if;
  return null;
end $$;
drop trigger if exists fw_kit_picture_stamp on public.fw_kit_pictures;
create trigger fw_kit_picture_stamp after insert or update or delete on public.fw_kit_pictures
  for each row execute function public.fw_kit_picture_stamp();
revoke execute on function public.fw_kit_picture_stamp() from public, anon, authenticated;

-- ---- 4. Access -------------------------------------------------------------------------------
alter table public.fw_kit enable row level security;
alter table public.fw_kit_moves enable row level security;
alter table public.fw_kit_pictures enable row level security;
revoke all on public.fw_kit, public.fw_kit_moves, public.fw_kit_pictures from anon, authenticated;
grant select on public.fw_kit, public.fw_kit_moves, public.fw_kit_pictures to authenticated;
grant insert (id, code, name, kind, kept_at, notes, calibrated_on, calibration_due) on public.fw_kit to authenticated;
grant update (name, kind, kept_at, notes, calibrated_on, calibration_due, deleted) on public.fw_kit to authenticated;
grant insert (id, kit_id, action, project_id, note, at) on public.fw_kit_moves to authenticated;
grant insert, update, delete on public.fw_kit_pictures to authenticated;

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
drop policy if exists "team can scan" on public.fw_kit_moves; -- its first name
drop policy if exists "team can add" on public.fw_kit_moves;
create policy "team can read" on public.fw_kit_moves
  for select to authenticated using ((select public.fw_is_member()));
create policy "team can add" on public.fw_kit_moves
  for insert to authenticated with check ((select public.fw_is_member()) and (action <> 'fixed' or (select public.fw_is_supervisor())));

drop policy if exists "team can read" on public.fw_kit_pictures;
drop policy if exists "supervisors can add" on public.fw_kit_pictures;
drop policy if exists "supervisors can change" on public.fw_kit_pictures;
drop policy if exists "supervisors can remove" on public.fw_kit_pictures;
create policy "team can read" on public.fw_kit_pictures
  for select to authenticated using ((select public.fw_is_member()));
create policy "supervisors can add" on public.fw_kit_pictures
  for insert to authenticated with check ((select public.fw_is_supervisor()));
create policy "supervisors can change" on public.fw_kit_pictures
  for update to authenticated using ((select public.fw_is_supervisor())) with check ((select public.fw_is_supervisor()));
create policy "supervisors can remove" on public.fw_kit_pictures
  for delete to authenticated using ((select public.fw_is_supervisor()));

-- Phones hear about a change straight away
do $$ begin alter publication supabase_realtime add table public.fw_kit;
exception when duplicate_object then null; end $$;
