-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- ============================================================================
-- security-dec26.sql: fixes from the December 2026 security check.
-- Safe to run more than once. Run after everything else (with security-hardening.sql).
--
-- 1. Photos can't be overwritten or deleted by ordinary team members, only by admins.
--    When a recorder deletes a photo in the app it is hidden (fw_files.deleted) but the
--    image stays in storage, so a mistake or a bad actor can't destroy photos.
-- 2. The photo store only takes images, up to 25 MB each.
-- 3. Every OpenTrowel function gets a fixed search_path (Supabase's "Function Search
--    Path Mutable" warning), so it can't be tricked into using look-alike tables.
-- 4. Signed-out visitors (anon) lose the leftover rights they had on the fw_ views,
--    and nobody but the database can run the gis trigger functions directly.
-- ============================================================================

-- 1. Photo storage: replace and delete are for admins only
drop policy if exists "fw team change photos" on storage.objects;
drop policy if exists "fw team remove photos" on storage.objects;
drop policy if exists "fw admins change photos" on storage.objects;
drop policy if exists "fw admins remove photos" on storage.objects;
create policy "fw admins change photos" on storage.objects
  for update to authenticated using (bucket_id = 'fieldwork-photos' and public.fw_is_admin());
create policy "fw admins remove photos" on storage.objects
  for delete to authenticated using (bucket_id = 'fieldwork-photos' and public.fw_is_admin());

-- 2. Images only, 25 MB each (phone photos are usually 2–8 MB)
update storage.buckets
   set file_size_limit = 25 * 1024 * 1024,
       allowed_mime_types = array['image/*']
 where id = 'fieldwork-photos';

-- 3. Fixed search_path on every OpenTrowel function in public and gis that has none
--    (PostGIS and other extension functions are left alone). Own schema first.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as fn, n.nspname as sch
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'gis')
       and p.prokind in ('f', 'p')
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
       and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
  loop
    execute format('alter function %s set search_path = %s', f.fn,
      case f.sch when 'gis' then 'gis, public, extensions' else 'public, gis, extensions' end);
  end loop;
end $$;

-- 4. Leftover rights
do $$
declare v record;
begin
  for v in
    select c.oid::regclass as rel from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'v' and c.relname like 'fw\_%'
  loop
    execute format('revoke all on %s from anon', v.rel);
    execute format('revoke insert, update, delete, truncate, references, trigger on %s from authenticated', v.rel);
  end loop;
  for v in
    select p.oid::regprocedure as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'gis' and p.prorettype = 'trigger'::regtype
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', v.fn);
  end loop;
end $$;
