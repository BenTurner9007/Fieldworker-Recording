-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- gis-edit.sql: let team members correct QGIS feature attributes from the app's
-- Site plan, and stamp every edit (app, QGIS or QField) with who and when.
-- Paste into Supabase > SQL Editor and click Run. Safe to run again.
--
--   * Adds edited_by / edited_at to every gis layer that has a site_code.
--   * A trigger fills them on every insert and update:
--       - app edits:   the editor's name from the team list
--       - QGIS/QField: whatever QGIS puts in edited_by (set its default value to
--                      @user_full_name, "apply on update"), otherwise worked out
--                      from the connection: 'QGIS desktop (…)' or 'QField (…)'
--   * fw_gis_forms(): column types, aliases and QGIS dropdowns for the app's edit form
--   * fw_update_gis_feature(): saves an attribute edit (team members only, own site only,
--     attributes only: never the geometry, key or site code)

-- ---- Edit stamp ---------------------------------------------------------------
create or replace function public.fw_gis_stamp()
returns trigger
language plpgsql
as $$
begin
  new.edited_at := now();
  -- keep a name the client set itself (e.g. QGIS default value @user_full_name)
  if tg_op = 'INSERT' and new.edited_by is not null then return new; end if;
  if tg_op = 'UPDATE' and new.edited_by is distinct from old.edited_by then return new; end if;
  -- Otherwise: the app's editor, else work out the program from the connection.
  -- QGIS on a PC says "QGIS… desktop"; QField/QFieldCloud log in as the same user,
  -- so the user name alone can't tell them apart.
  new.edited_by := coalesce(nullif(current_setting('fw.editor', true), ''),
    case
      when current_user = 'postgres' then 'QGIS / database'
      when current_setting('application_name', true) ilike '%desktop%' then 'QGIS desktop (' || current_user || ')'
      else 'QField (' || current_user || ')'
    end);
  return new;
end $$;

do $$
declare t text;
begin
  for t in
    select c.table_name from information_schema.columns c
    join information_schema.tables it on it.table_schema = c.table_schema and it.table_name = c.table_name
    where c.table_schema = 'gis' and c.column_name = 'site_code' and it.table_type = 'BASE TABLE'
  loop
    execute format('alter table gis.%I add column if not exists edited_by text', t);
    execute format('alter table gis.%I add column if not exists edited_at timestamptz', t);
    execute format('drop trigger if exists fw_gis_stamp on gis.%I', t);
    execute format('create trigger fw_gis_stamp before insert or update on gis.%I
                    for each row execute function public.fw_gis_stamp()', t);
  end loop;
end $$;

-- ---- Form definition for the app ----------------------------------------------
-- { layer: { key: "fid", columns: [ { name, type, edit, alias, widget, options: [{value, label}] } ] } }
-- Clients (webgis.sql) can read the styles and form layouts too. Until webgis.sql has
-- been run there are no clients: this stand-in says so.
do $$ begin
  if to_regprocedure('public.fw_is_client()') is null then
    create function public.fw_is_client() returns boolean language sql stable as 'select false';
  end if;
end $$;

create or replace function public.fw_gis_forms()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  result jsonb;
begin
  if not (public.fw_is_member() or public.fw_is_client()) then
    raise exception 'Not on the team' using errcode = '42501';
  end if;

  with t as (
    select it.table_name as t
      from information_schema.tables it
     where it.table_schema = 'gis' and it.table_type = 'BASE TABLE'
       and exists (select 1 from information_schema.columns c
                   where c.table_schema = 'gis' and c.table_name = it.table_name and c.column_name = 'site_code')
  ),
  style as (
    select distinct on (f_table_name) f_table_name as t, styleqml as q
      from public.layer_styles
     where f_table_schema = 'gis' and styleqml is not null
     order by f_table_name, useasdefault desc, update_time desc nulls last, id desc
  ),
  pk as (
    select c.relname as t, a.attname as key
      from pg_index i
      join pg_class c on c.oid = i.indrelid
      join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'gis'
      join pg_attribute a on a.attrelid = c.oid and a.attnum = i.indkey[0]
     where i.indisprimary and i.indnatts = 1
  ),
  geomcols as (
    select f_table_name as t, f_geometry_column as g from geometry_columns where f_table_schema = 'gis'
  ),
  cols as (
    select t.t, c.column_name as name, c.ordinal_position as pos,
           case when c.data_type in ('integer','bigint','smallint','numeric','double precision','real') then 'number'
                when c.data_type = 'date' then 'date'
                when c.data_type like 'timestamp%' then 'datetime'
                when c.data_type = 'boolean' then 'boolean'
                else 'text' end as type,
           c.column_name not in ('site_code','edited_by','edited_at')
             and c.column_name is distinct from pk.key
             and not exists (select 1 from geomcols g where g.t = t.t and g.g = c.column_name)
             and c.is_generated = 'NEVER' as edit,
           (select f from style s, unnest(xpath('/qgis/fieldConfiguration/field', s.q)) f
             where s.t = t.t and (xpath('/*/@name', f))[1]::text = c.column_name limit 1) as fx,
           (select (xpath('/*/@name', a))[1]::text from style s, unnest(xpath('/qgis/aliases/alias', s.q)) a
             where s.t = t.t and (xpath('/*/@field', a))[1]::text = c.column_name limit 1) as alias
      from t
      join information_schema.columns c on c.table_schema = 'gis' and c.table_name = t.t
      left join pk on pk.t = t.t
     where not exists (select 1 from geomcols g where g.t = t.t and g.g = c.column_name)
  )
  select coalesce(jsonb_object_agg(t.t, jsonb_build_object(
           'key', (select key from pk where pk.t = t.t),
           'columns', (
             select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                      'name', name, 'type', type, 'edit', edit,
                      'alias', nullif(alias, ''),
                      'widget', (xpath('/*/editWidget/@type', fx))[1]::text,
                      'options', (
                        select jsonb_agg(jsonb_build_object(
                                 'value', (xpath('/*/@value', o))[1]::text,
                                 'label', (xpath('/*/@name', o))[1]::text))
                          from unnest(xpath('/*/editWidget/config//Option[@name="map"]/Option/Option[@value]', fx)) o)
                    )) order by pos)
               from cols where cols.t = t.t))), '{}'::jsonb)
    into result
    from t;
  return result;
end $$;

-- ---- Save an attribute edit from the app ----------------------------------------
create or replace function public.fw_update_gis_feature(p_site_code text, p_layer text, p_key text, p_changes jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, gis
as $$
declare
  editor text;
  keycol text;
  geomcol text;
  allowed text[];
  bad text[];
  sets text;
  result jsonb;
begin
  if not public.fw_is_member() then
    raise exception 'Not on the team' using errcode = '42501';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'Nothing to save';
  end if;

  -- the layer must be a gis table with a site_code and a single-column primary key
  select a.attname into keycol
    from pg_index i
    join pg_class c on c.oid = i.indrelid and c.relname = p_layer and c.relkind = 'r'
    join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'gis'
    join pg_attribute a on a.attrelid = c.oid and a.attnum = i.indkey[0]
   where i.indisprimary and i.indnatts = 1;
  if keycol is null or not exists (select 1 from information_schema.columns
       where table_schema = 'gis' and table_name = p_layer and column_name = 'site_code') then
    raise exception 'Unknown layer %', p_layer;
  end if;
  select f_geometry_column into geomcol from geometry_columns
   where f_table_schema = 'gis' and f_table_name = p_layer limit 1;

  -- attributes only
  select array_agg(column_name) into allowed from information_schema.columns
   where table_schema = 'gis' and table_name = p_layer and is_generated = 'NEVER'
     and column_name not in ('site_code', 'edited_by', 'edited_at', keycol, coalesce(geomcol, ''));
  select array_agg(k) into bad from jsonb_object_keys(p_changes) k where not (k = any (allowed));
  if bad is not null then
    raise exception 'These fields can''t be changed from the app: %', array_to_string(bad, ', ');
  end if;

  select coalesce(nullif(trim(name), ''), email) into editor
    from public.fw_team where lower(email) = lower(auth.jwt() ->> 'email');
  perform set_config('fw.editor', editor || ' (app)', true);

  select string_agg(format('%I = r.%I', k, k), ', ') into sets from jsonb_object_keys(p_changes) k;
  execute format(
    'update gis.%I t set %s
       from jsonb_populate_record(null::gis.%I, $1) r
      where t.%I::text = $2 and t.site_code = $3
     returning jsonb_strip_nulls(to_jsonb(t) - %L)',
    p_layer, sets, p_layer, keycol, coalesce(geomcol, ''))
    into result using p_changes, p_key, p_site_code;

  if result is null then
    raise exception 'That feature was not found on site % (it may have been deleted in QGIS)', p_site_code;
  end if;
  return result;
end $$;

revoke all on function public.fw_gis_forms() from public, anon;
grant execute on function public.fw_gis_forms() to authenticated;
revoke all on function public.fw_update_gis_feature(text, text, text, jsonb) from public, anon;
grant execute on function public.fw_update_gis_feature(text, text, text, jsonb) to authenticated;
