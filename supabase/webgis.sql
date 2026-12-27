-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- webgis.sql: the web map (webgis.html) for desktop browsers.
-- Paste into Supabase > SQL Editor and Run, after schema.sql, site-plan.sql and gis-edit.sql.
-- Safe to run again.
--
-- Who sees what:
--   Team (fw_team)   every project, as in the app; can edit records and GIS attributes.
--                    The web map reads fw_records, fw_files and the gis layers with the
--                    app's own rules (staff log: supervisors only).
--   Clients          only the projects they are given in fw_clients, read only, through
--   (fw_clients)     fw_portal_site(): the site plan layers and the main registers, with
--                    names of staff, the change history, the staff log, site diary, notes
--                    and photos left out. Clients get no access to the tables themselves.
--
-- Supervisors and admins add clients from the web map (Clients button). Each client also
-- needs a login: Supabase > Authentication > Users > Add user > Create new user, with the
-- same email and a password, and tick Auto confirm user.

-- ---------------------------------------------------------------------------
-- Clients: who can view which project
-- ---------------------------------------------------------------------------
create table if not exists public.fw_clients (
  email       text not null,
  project_id  text not null references public.fw_projects (id) on delete cascade,
  name        text not null default '',
  organisation text not null default '',
  added_by    text not null default '',
  added_at    timestamptz not null default now(),
  primary key (email, project_id),
  constraint fw_clients_email check (email = lower(trim(email)) and email like '%_@_%')
);
comment on table public.fw_clients is 'Clients who can view a project on the web map, read only. Supervisors and admins add them from the web map.';
comment on column public.fw_clients.email is 'The email address the client signs in with (lower case).';
comment on column public.fw_clients.project_id is 'The project (site) they can view.';
comment on column public.fw_clients.name is 'The client''s name.';
comment on column public.fw_clients.organisation is 'Who they work for.';
comment on column public.fw_clients.added_by is 'Who gave them access.';
comment on column public.fw_clients.added_at is 'When they were given access.';

alter table public.fw_clients enable row level security;
revoke all on public.fw_clients from anon, public;
grant select, insert, update, delete on public.fw_clients to authenticated;

drop policy if exists "team can read clients" on public.fw_clients;
drop policy if exists "supervisors manage clients" on public.fw_clients;
create policy "team can read clients" on public.fw_clients
  for select to authenticated using (public.fw_is_member());
create policy "supervisors manage clients" on public.fw_clients
  for all to authenticated using (public.fw_is_supervisor()) with check (public.fw_is_supervisor());

-- Is the signed-in person a client of any project?
create or replace function public.fw_is_client()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.fw_clients where email = lower(auth.jwt() ->> 'email'));
$$;
revoke all on function public.fw_is_client() from public, anon;
grant execute on function public.fw_is_client() to authenticated;

-- Clients can read the QGIS styles and form layouts (colours, labels, field names: nothing
-- about the site itself), so their map looks the same as the team's.
do $$
declare f text; d text;
begin
  foreach f in array array['public.fw_site_styles()', 'public.fw_gis_forms()'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('fw_is_client' in d) = 0 then
      d := replace(d, 'if not public.fw_is_member() then', 'if not (public.fw_is_member() or public.fw_is_client()) then');
      execute d;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- The projects the signed-in person can open on the web map, and who they are
-- ---------------------------------------------------------------------------
create or replace function public.fw_portal_projects()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me text := lower(auth.jwt() ->> 'email');
  t record;
begin
  select name, role into t from public.fw_team where lower(email) = me;
  if found then
    return jsonb_build_object(
      'me', jsonb_build_object('email', me, 'name', coalesce(nullif(t.name, ''), me), 'role', t.role, 'team', true),
      'projects', coalesce((select jsonb_agg(jsonb_build_object(
          'id', p.id, 'name', p.name, 'siteCode', p.site_code, 'projectType', p.data ->> 'projectType',
          'client', p.data ->> 'client') order by p.name)
        from public.fw_projects p where not p.deleted), '[]'::jsonb));
  end if;
  return jsonb_build_object(
    'me', jsonb_build_object('email', me,
      'name', coalesce((select nullif(name, '') from public.fw_clients where email = me limit 1), me),
      'role', 'client', 'team', false),
    'projects', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'siteCode', p.site_code, 'projectType', p.data ->> 'projectType',
        'client', p.data ->> 'client') order by p.name)
      from public.fw_projects p
      join public.fw_clients c on c.project_id = p.id and c.email = me
      where not p.deleted), '[]'::jsonb));
end $$;
revoke all on function public.fw_portal_projects() from public, anon;
grant execute on function public.fw_portal_projects() to authenticated;

-- ---------------------------------------------------------------------------
-- One project as a client sees it: read only, no staff names, no internal records.
-- The team can call it too, to preview the client view.
-- ---------------------------------------------------------------------------
create or replace function public.fw_portal_site(p_project text)
returns jsonb language plpgsql stable security definer set search_path = public, extensions, gis as $$
declare
  me text := lower(auth.jwt() ->> 'email');
  prj record;
  r record;
  part jsonb;
  layers jsonb := '{}'::jsonb;
  -- Registers a client sees. Left out: staff log, site diary, notebook notes, walk
  -- conditions, custom forms and their definitions.
  shown constant text[] := array['trench', 'context', 'intervention', 'feature', 'find', 'bulk', 'sample',
    'photo', 'drawing', 'fieldwalk', 'detect', 'walk', 'borehole'];
  -- Fields a client doesn't see: who recorded, scanned and edited things, and the change history.
  hidden constant text[] := array['recorder', 'catBy', 'updatedBy', 'createdBy', 'changeLog', 'interpretationHistory',
    'reflection', 'pics', 'dirty'];
begin
  select p.id, p.name, p.site_code, p.data into prj from public.fw_projects p where p.id = p_project and not p.deleted;
  if prj.id is null or not (public.fw_is_member()
      or exists (select 1 from public.fw_clients c where c.project_id = prj.id and c.email = me)) then
    raise exception 'You don''t have access to this project' using errcode = '42501';
  end if;

  -- The site plan layers (as fw_site_layers), without who surveyed or edited them
  for r in
    select g.f_table_name as t, g.f_geometry_column as c
    from extensions.geometry_columns g
    join information_schema.tables it
      on it.table_schema = g.f_table_schema and it.table_name = g.f_table_name and it.table_type = 'BASE TABLE'
    where g.f_table_schema = 'gis'
      and exists (select 1 from information_schema.columns col
                  where col.table_schema = 'gis' and col.table_name = g.f_table_name and col.column_name = 'site_code')
    order by 1
  loop
    execute format(
      'select coalesce(jsonb_agg(jsonb_build_object(
                ''props'', jsonb_strip_nulls(to_jsonb(s) - %L - ''edited_by'' - ''edited_at'' - ''last_user'' - ''located_by'' - ''import_note''),
                ''geom'', extensions.st_asgeojson(s.%I, 2)::jsonb)), ''[]''::jsonb)
         from gis.%I s
        where s.site_code = $1 and s.%I is not null',
      r.c, r.c, r.t, r.c)
    into part using prj.site_code;
    if part <> '[]'::jsonb then layers := layers || jsonb_build_object(r.t, part); end if;
  end loop;

  return jsonb_build_object(
    'project', jsonb_build_object('id', prj.id, 'name', prj.name, 'siteCode', prj.site_code,
      'projectType', prj.data ->> 'projectType', 'client', prj.data ->> 'client', 'ngr', prj.data ->> 'ngr',
      'her', prj.data ->> 'her', 'startDate', prj.data ->> 'startDate', 'lookWidth', prj.data ->> 'lookWidth'),
    'layers', layers,
    'records', coalesce((select jsonb_agg(jsonb_build_object(
        'id', x.id, 'type', x.type, 'number', x.number, 'updated', x.updated_at,
        'data', x.data - hidden) order by x.type, x.number)
      from public.fw_records x
      where x.project_id = prj.id and not x.deleted and x.type = any (shown)), '[]'::jsonb));
end $$;
revoke all on function public.fw_portal_site(text) from public, anon;
grant execute on function public.fw_portal_site(text) to authenticated;

comment on function public.fw_portal_site(text) is 'One project for the web map''s client view: site plan layers and the main registers, read only, without staff names, change history or internal records.';
