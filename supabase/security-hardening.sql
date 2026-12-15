-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- security-hardening.sql: tighten what the public API keys can do. Run after everything else
-- (it is safe to run again, and again after re-running schema.sql or site-diary.sql).
--
--   1. Record, project and file ids are plain ids (letters, digits, - and _). The app puts them
--      in links; this stops anyone writing an id that could break out of a link into the page.
--   2. Separate read / add / change rules, and permanent deletion only for admins. Signed-in
--      users already hold no DELETE right on these tables, so nobody can hard-delete through
--      the app's key today; this keeps it so if that right is ever granted. The app never
--      hard-deletes: it flags deletions (deleted = true) so they reach every phone and can be recovered.
--   3. The signed-out (anon) role can't run the team-check functions, and neither public
--      role holds table rights it never uses (TRUNCATE, TRIGGER, REFERENCES), including on
--      QGIS's layer_styles table, which only QGIS (the database owner) writes.

-- 1. ids ---------------------------------------------------------------------------------
do $$
declare t record;
begin
  for t in select * from (values
      ('fw_projects', 'fw_projects_id_plain', 'id ~ ''^[A-Za-z0-9_-]{1,64}$'''),
      ('fw_records',  'fw_records_id_plain',  'id ~ ''^[A-Za-z0-9_-]{1,64}$'' and project_id ~ ''^[A-Za-z0-9_-]{1,64}$'' and type ~ ''^[a-z]{1,20}$'''),
      ('fw_files',    'fw_files_id_plain',    'id ~ ''^[A-Za-z0-9_-]{1,64}$'' and coalesce(project_id, ''x'') ~ ''^[A-Za-z0-9_-]{1,64}$'' and coalesce(record_id, ''x'') ~ ''^[A-Za-z0-9_-]{1,64}$''')
    ) as v(tbl, name, chk)
  loop
    execute format('alter table public.%I drop constraint if exists %I', t.tbl, t.name);
    execute format('alter table public.%I add constraint %I check (%s)', t.tbl, t.name, t.chk);
  end loop;
end $$;

-- 2. permanent deletion: admins only -------------------------------------------------------
do $$
declare tbl text; cond text; wcond text;
begin
  foreach tbl in array array['fw_projects', 'fw_records', 'fw_files'] loop
    cond := case when tbl = 'fw_records'
                 then 'public.fw_is_member() and (type <> ''staff'' or public.fw_is_supervisor())'
                 else 'public.fw_is_member()' end;
    -- Custom form designs ('formdef' records) are read by everyone but made and changed by supervisors
    wcond := case when tbl = 'fw_records'
                  then 'public.fw_is_member() and (type not in (''staff'', ''formdef'') or public.fw_is_supervisor())'
                  else cond end;
    execute format('drop policy if exists "team can do everything" on public.%I', tbl);
    execute format('drop policy if exists "team can read" on public.%I', tbl);
    execute format('drop policy if exists "team can add" on public.%I', tbl);
    execute format('drop policy if exists "team can change" on public.%I', tbl);
    execute format('drop policy if exists "admins can remove" on public.%I', tbl);
    execute format('create policy "team can read" on public.%I for select to authenticated using (%s)', tbl, cond);
    execute format('create policy "team can add" on public.%I for insert to authenticated with check (%s)', tbl, wcond);
    execute format('create policy "team can change" on public.%I for update to authenticated using (%s) with check (%s)', tbl, wcond, wcond);
    execute format('create policy "admins can remove" on public.%I for delete to authenticated using (public.fw_is_admin())', tbl);
  end loop;
end $$;

-- 3. rights the public roles never use ---------------------------------------------------
revoke execute on function public.fw_is_member(), public.fw_is_supervisor(), public.fw_is_admin() from anon, public;
grant execute on function public.fw_is_member(), public.fw_is_supervisor(), public.fw_is_admin() to authenticated;
revoke truncate, trigger, references on public.fw_projects, public.fw_records, public.fw_files, public.fw_team from anon, authenticated;
do $$ begin
  revoke all on public.layer_styles from anon, authenticated;
exception when undefined_table then null; end $$;
