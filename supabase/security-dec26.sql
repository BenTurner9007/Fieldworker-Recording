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
-- 5. Pictures on private records (incidents, staff log) are hidden in storage too.
-- 6. Nobody can call the public trigger functions directly.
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

-- 2. Photos only (see part 8), 25 MB each (phone photos are usually 2–8 MB). PDFs stay allowed once
--    health-safety.sql has added them (for H&S documents), so running this again is safe.
update storage.buckets
   set file_size_limit = 25 * 1024 * 1024,
       allowed_mime_types = array[
           'image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/webp', 'image/gif',
           'image/bmp', 'image/x-ms-bmp', 'image/tiff', 'image/avif', 'image/jxl', 'image/heic',
           'image/heif', 'image/heic-sequence', 'image/heif-sequence', 'image/dng', 'image/x-dng',
           'image/x-adobe-dng', 'image/x-canon-cr2', 'image/x-canon-cr3', 'image/x-nikon-nef',
           'image/x-sony-arw', 'image/x-fuji-raf', 'image/x-panasonic-rw2', 'image/x-olympus-orf',
           'image/x-samsung-srw']
         || case when 'application/pdf' = any (coalesce(allowed_mime_types, array[]::text[]))
                 then array['application/pdf'] else array[]::text[] end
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

-- 5. (Second check, 19 Dec 2026) Pictures on private records really are private.
--    The rule from health-safety.sql had two faults: the bare word "name" in its sub-query
--    meant fw_files.name, not the stored picture's name; and the sub-query ran with the
--    asker's rights, so the hidden file row was never found. Either way any team member
--    could open a picture on someone else's incident report or the staff log if they had
--    its path. The check now runs in public.fw_storage_visible (SECURITY DEFINER).
--    Only once health-safety.sql has made fw_file_visible.
do $$
begin
  if to_regprocedure('public.fw_file_visible(text)') is null then return; end if;
  execute $f$
    create or replace function public.fw_storage_visible(p_name text)
    returns boolean language sql stable security definer set search_path = ''
    as $b$
      select public.fw_is_member() and not exists (
        select 1 from public.fw_files f
         where f.path = p_name and not public.fw_file_visible(f.record_id))
    $b$ $f$;
  revoke all on function public.fw_storage_visible(text) from public, anon;
  grant execute on function public.fw_storage_visible(text) to authenticated;
  drop policy if exists "fw team read photos" on storage.objects;
  create policy "fw team read photos" on storage.objects for select to authenticated
    using (bucket_id = 'fieldwork-photos' and public.fw_storage_visible(name));
  create index if not exists fw_files_path on public.fw_files (path);
end $$;

-- 6. Trigger functions in public can't be called directly through the API either
--    (triggers still run: firing a trigger doesn't need EXECUTE).
do $$
declare v record;
begin
  for v in
    select p.oid::regprocedure as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'fw\_%' and p.prorettype = 'trigger'::regtype
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', v.fn);
  end loop;
end $$;

-- 7. (Third check, 27 Dec 2026) Changing a file's entry needs the same right as seeing it, so a
--    recorder can't move a picture off someone else's incident report onto a record they can open.
do $$
begin
  if to_regprocedure('public.fw_file_visible(text)') is null then return; end if;
  drop policy if exists "team can change" on public.fw_files;
  create policy "team can change" on public.fw_files for update to authenticated
    using (public.fw_file_visible(record_id)) with check (public.fw_file_visible(record_id));
end $$;

-- 8. (Third check) The photo store no longer takes SVG, which can carry code: part 2 above lists the
--    photo types it keeps, the same list as PICTURE_TYPES in js/helpers.js. The client view
--    (fw_portal_site in webgis.sql) also leaves out who did the CAT scan and who located services.
