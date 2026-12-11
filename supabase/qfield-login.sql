-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- ============================================================================
-- qfield-login.sql: a restricted database login for QGIS / QField / QFieldCloud.
--
-- qfield_editor can read and edit the survey layers in the gis schema (and
-- read the *_linked views and the saved QGIS styles). It cannot see the app's
-- own tables, the team list, or change table structures or styles.
--
-- It is created WITHOUT a password. Set one yourself in Supabase > SQL Editor
-- (never share it in chat or commit it):
--   alter role qfield_editor password 'a-long-random-password';
--
-- Connect through the Session pooler (IPv4, which QFieldCloud needs):
--   host=aws-0-<region>.pooler.supabase.com  port=5432  dbname=postgres
--   user=qfield_editor.<project-ref>  sslmode=require
-- ============================================================================

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'qfield_editor') then
    create role qfield_editor login noinherit;
  end if;
end $$;
alter role qfield_editor set search_path = gis, public, extensions;
alter role qfield_editor connection limit 20;

grant usage on schema gis to qfield_editor;
grant select, insert, update, delete on all tables in schema gis to qfield_editor;
grant usage, select on all sequences in schema gis to qfield_editor;
-- new layers and rebuilt *_linked views get the same rights
alter default privileges for role postgres in schema gis grant select, insert, update, delete on tables to qfield_editor;
alter default privileges for role postgres in schema gis grant usage, select on sequences to qfield_editor;

-- PostGIS and the saved QGIS styles (read only)
grant usage on schema extensions to qfield_editor;
grant select on public.layer_styles to qfield_editor;

comment on role qfield_editor is 'QGIS/QField/QFieldCloud login: read/write gis layers, read layer_styles. No access to app tables.';
