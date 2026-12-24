-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- Project reading: PDFs for the team to read (WSI, RAMS, past reports), uploaded on the web map
-- and downloaded to phones (js/reading.js, js/webgis-reading.js).
-- Run after schema.sql. Safe to run again.
--
--   1. public.fw_reading: one row per document
--   2. The private 'project-reading' file store: PDFs only, 50 MB each
--
-- Who can do what: everyone on the team can read; supervisors and admins add, change and remove.
-- Clients (fw_clients) and signed-out visitors see nothing.
--
-- To remove: delete the files in the project-reading bucket (Supabase > Storage), then
-- drop table public.fw_reading;

-- ---- 1. The list of documents ----------------------------------------------------------------
create table if not exists public.fw_reading (
  id          text primary key,
  project_id  text not null references public.fw_projects (id) on delete cascade,
  title       text not null check (btrim(title) <> ''),
  category    text not null default 'Other',
  note        text not null default '',
  file_name   text not null default '',
  path        text not null,
  size_bytes  bigint,
  deleted     boolean not null default false,
  added_by    text,
  added_at    timestamptz not null default now(),
  updated_by  text,
  updated_at  timestamptz not null default now()
);
create index if not exists fw_reading_project on public.fw_reading (project_id);

comment on table public.fw_reading is 'Project reading: PDFs supervisors have uploaded for the team to read on site, such as the WSI, RAMS and past reports. One row per document.';
comment on column public.fw_reading.project_id is 'The project it belongs to (fw_projects.id).';
comment on column public.fw_reading.title is 'The name shown in the list.';
comment on column public.fw_reading.category is 'The kind of document, e.g. Written scheme of investigation (WSI).';
comment on column public.fw_reading.note is 'What to read it for, e.g. Read sections 4 and 5 before you start.';
comment on column public.fw_reading.file_name is 'The name of the PDF as it was uploaded.';
comment on column public.fw_reading.path is 'Where the PDF is in the project-reading file store. A new version gets a new path, so phones know to fetch it again.';
comment on column public.fw_reading.size_bytes is 'File size in bytes.';
comment on column public.fw_reading.deleted is 'True once removed: phones drop their copy at the next sync.';
comment on column public.fw_reading.added_by is 'Email of the person who uploaded it.';
comment on column public.fw_reading.updated_by is 'Email of the person who last changed it.';

create or replace function public.fw_reading_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.jwt() ->> 'email', new.updated_by);
  if tg_op = 'INSERT' then
    new.added_at := now();
    new.added_by := coalesce(auth.jwt() ->> 'email', new.added_by);
  else
    new.added_at := old.added_at;
    new.added_by := old.added_by;
  end if;
  return new;
end $$;
revoke execute on function public.fw_reading_stamp() from public, anon, authenticated;
drop trigger if exists fw_reading_stamp on public.fw_reading;
create trigger fw_reading_stamp before insert or update on public.fw_reading
  for each row execute function public.fw_reading_stamp();

alter table public.fw_reading enable row level security;
revoke all on public.fw_reading from anon, authenticated;
grant select, insert, update on public.fw_reading to authenticated;

drop policy if exists "team can read" on public.fw_reading;
drop policy if exists "supervisors can add" on public.fw_reading;
drop policy if exists "supervisors can change" on public.fw_reading;
create policy "team can read" on public.fw_reading
  for select to authenticated using ((select public.fw_is_member()));
create policy "supervisors can add" on public.fw_reading
  for insert to authenticated with check ((select public.fw_is_supervisor()));
create policy "supervisors can change" on public.fw_reading
  for update to authenticated using ((select public.fw_is_supervisor())) with check ((select public.fw_is_supervisor()));

-- Phones hear about a new document straight away
do $$ begin alter publication supabase_realtime add table public.fw_reading;
exception when duplicate_object then null; end $$;

-- ---- 2. The PDFs -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-reading', 'project-reading', false, 50 * 1024 * 1024, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "fw team read reading" on storage.objects;
drop policy if exists "fw supervisors add reading" on storage.objects;
drop policy if exists "fw supervisors remove reading" on storage.objects;
create policy "fw team read reading" on storage.objects
  for select to authenticated using (bucket_id = 'project-reading' and (select public.fw_is_member()));
create policy "fw supervisors add reading" on storage.objects
  for insert to authenticated with check (bucket_id = 'project-reading' and (select public.fw_is_supervisor()));
create policy "fw supervisors remove reading" on storage.objects
  for delete to authenticated using (bucket_id = 'project-reading' and (select public.fw_is_supervisor()));
