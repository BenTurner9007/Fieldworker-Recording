-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- custom-forms.sql: the forms people design in the app (More → Custom forms), in the database.
-- Safe to run again. Run after schema.sql (and after security-hardening.sql's rules).
--
-- A form is kept as a 'formdef' record (its fields are in data->'fields'); each of its records
-- is an ordinary fw_records row whose type is the form's code ("cf" + 8 letters).
--
--   fw_custom_forms       one row per form: name, code, fields, the view it gets
--   fw_custom_records     one row per record from any custom form (fields still in "data")
--   fw_custom_values      one row per field value, with number / date / yes-no columns filled
--                         where the value is one: good for searching across every form
--   fw_make_form_views()  gives each form its own view, one typed column per field
--                         (fw_form_<plural>), for QGIS, ArcGIS Pro and the Table Editor.
--                         Run in the SQL editor after making or changing a form:
--                           select public.fw_make_form_views();               -- every form
--                           select public.fw_make_form_views('cfabcdefgh');   -- one form
--                         Forms with the same view name in different projects (a form copied
--                         between projects) share one view, with a site_code column.
--
-- Only the database owner (the SQL editor) can run fw_make_form_views(): the app's keys can't
-- create views. Every view reads the tables with the reader's own rights (security_invoker),
-- so the team rules still apply, and signed-out (anon) users can't read them.

-- Only supervisors and admins can make or change forms (everyone in the team can read them,
-- so their phones can show the forms). The staff log stays supervisor-only, as before.
drop policy if exists "team can add" on public.fw_records;
drop policy if exists "team can change" on public.fw_records;
create policy "team can add" on public.fw_records for insert to authenticated
  with check (public.fw_is_member() and (type not in ('staff', 'formdef') or public.fw_is_supervisor()));
create policy "team can change" on public.fw_records for update to authenticated
  using (public.fw_is_member() and (type not in ('staff', 'formdef') or public.fw_is_supervisor()))
  with check (public.fw_is_member() and (type not in ('staff', 'formdef') or public.fw_is_supervisor()));

-- The latest version of each form (one row per project + code)
create or replace view public.fw_custom_forms with (security_invoker = true) as
select distinct on (f.project_id, f.data->>'code')
  f.id,
  f.project_id,
  p.site_code,
  f.data->>'code'                         as form_code,
  f.data->>'name'                         as form_name,
  f.data->>'plural'                       as register_name,
  case when f.data->>'viewName' ~ '^fw_form_[a-z0-9_]{1,40}$' then f.data->>'viewName' end as view_name,
  nullif(f.data->>'prefix', '')           as number_prefix,
  coalesce((f.data->>'numbered')::boolean, true) as numbered,
  coalesce((f.data->>'gps')::boolean, false)     as gps,
  coalesce((f.data->>'pictures')::boolean, false) as pictures,
  jsonb_array_length(coalesce(f.data->'fields', '[]'::jsonb)) as field_count,
  f.data->'fields'                        as fields,
  nullif(f.data->>'instructions', '')     as instructions,
  f.updated_at,
  f.updated_by
from public.fw_records f
join public.fw_projects p on p.id = f.project_id and not p.deleted
where f.type = 'formdef' and not f.deleted and f.data->>'code' ~ '^cf[a-z]{8}$'
order by f.project_id, f.data->>'code', f.updated_at desc;

create or replace view public.fw_custom_records with (security_invoker = true) as
select
  r.id,
  r.project_id,
  f.site_code,
  f.form_name,
  f.form_code,
  f.view_name,
  r.number,
  case when f.numbered then coalesce(f.number_prefix, '') || r.number end as record_no,
  nullif(r.data->>'recorder', '')         as recorder,
  case when r.data->>'date' ~ '^\d{4}-\d{2}-\d{2}$' then (r.data->>'date')::date end as record_date,
  r.data,
  r.latitude, r.longitude, r.easting, r.northing, r.geom,
  r.updated_at, r.updated_by
from public.fw_records r
join public.fw_custom_forms f on f.project_id = r.project_id and f.form_code = r.type
where r.type ~ '^cf[a-z]{8}$' and not r.deleted;

-- QGIS uses a view's first column as its row ID and refuses the layer if it repeats, so each
-- view that has several rows per record starts with a unique fid.
drop view if exists public.fw_custom_values;
create view public.fw_custom_values with (security_invoker = true) as
select
  (row_number() over (order by r.id, fld.pos))::int as fid,
  r.id                                    as record_id,
  r.project_id,
  r.site_code,
  r.form_name,
  r.record_no,
  fld.pos::int                            as field_order,
  fld.def->>'key'                         as column_name,
  fld.def->>'label'                       as field_name,
  fld.def->>'dataType'                    as data_type,
  case when jsonb_typeof(r.data->(fld.def->>'key')) = 'array'
       then (select string_agg(x, '; ') from jsonb_array_elements_text(r.data->(fld.def->>'key')) x)
       else nullif(r.data->>(fld.def->>'key'), '') end as value_text,
  case when fld.def->>'dataType' in ('integer', 'decimal') and r.data->>(fld.def->>'key') ~ '^-?\d+(\.\d+)?$'
       then (r.data->>(fld.def->>'key'))::numeric end as value_number,
  case when fld.def->>'dataType' = 'date' and r.data->>(fld.def->>'key') ~ '^\d{4}-\d{2}-\d{2}$'
       then (r.data->>(fld.def->>'key'))::date end as value_date,
  case when fld.def->>'dataType' = 'yesno' and r.data->>(fld.def->>'key') in ('true', 'false')
       then (r.data->>(fld.def->>'key'))::boolean end as value_yes_no
from public.fw_custom_records r
join public.fw_custom_forms f on f.project_id = r.project_id and f.form_code = r.form_code
cross join lateral jsonb_array_elements(coalesce(f.fields, '[]'::jsonb)) with ordinality as fld(def, pos)
where fld.def->>'key' ~ '^[a-z][a-z0-9_]{0,39}$';

revoke all on public.fw_custom_forms, public.fw_custom_records, public.fw_custom_values from anon, public;
grant select on public.fw_custom_forms, public.fw_custom_records, public.fw_custom_values to authenticated;

-- One typed view per form (per view name). Column types follow the field's data type;
-- a value that doesn't fit (e.g. "about 3" in a number field) is left empty, never an error.
create or replace function public.fw_make_form_views(p_code text default null)
returns text
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v record;
  fld record;
  cols text;
  expr text;
  done text[] := '{}';
  made int := 0;
begin
  if p_code is not null and p_code !~ '^cf[a-z]{8}$' then
    raise exception 'Not a form code: % (it looks like cfabcdefgh)', p_code;
  end if;
  for v in
    select distinct view_name from public.fw_custom_forms
    where view_name is not null
      and (p_code is null or view_name in (select view_name from public.fw_custom_forms where form_code = p_code))
  loop
    cols := '';
    -- every field in any form with this view name; the most recently changed form sets the type
    for fld in
      select distinct on (d.def->>'key') d.def->>'key' as k, d.def->>'dataType' as t
      from public.fw_custom_forms f
      cross join lateral jsonb_array_elements(coalesce(f.fields, '[]'::jsonb)) with ordinality as d(def, pos)
      where f.view_name = v.view_name and d.def->>'key' ~ '^[a-z][a-z0-9_]{0,39}$'
        and d.def->>'key' not in ('id', 'project_id', 'site_code', 'form_name', 'number', 'record_no', 'recorder',
                                  'record_date', 'latitude', 'longitude', 'easting', 'northing', 'geom', 'updated_at', 'updated_by')
      order by d.def->>'key', f.updated_at desc
    loop
      expr := case fld.t
        when 'integer' then format('case when r.data->>%L ~ ''^-?\d+$'' then (r.data->>%L)::bigint end', fld.k, fld.k)
        when 'decimal' then format('case when r.data->>%L ~ ''^-?\d+(\.\d+)?$'' then (r.data->>%L)::numeric end', fld.k, fld.k)
        when 'date'    then format('case when r.data->>%L ~ ''^\d{4}-\d{2}-\d{2}$'' then (r.data->>%L)::date end', fld.k, fld.k)
        when 'time'    then format('case when r.data->>%L ~ ''^\d{2}:\d{2}(:\d{2})?$'' then (r.data->>%L)::time end', fld.k, fld.k)
        when 'yesno'   then format('case r.data->>%L when ''true'' then true when ''false'' then false end', fld.k)
        when 'multi'   then format('(select string_agg(x, ''; '') from jsonb_array_elements_text(case when jsonb_typeof(r.data->%L) = ''array'' then r.data->%L else ''[]''::jsonb end) x)', fld.k, fld.k)
        else format('nullif(r.data->>%L, '''')', fld.k)
      end;
      cols := cols || format(E',\n  %s as %I', expr, fld.k);
    end loop;
    execute format('drop view if exists public.%I', v.view_name);
    execute format(E'create view public.%I with (security_invoker = true) as\nselect r.id, r.project_id, r.site_code, r.form_name, r.number, r.record_no, r.recorder, r.record_date%s,\n  r.latitude, r.longitude, r.easting, r.northing, r.geom, r.updated_at, r.updated_by\nfrom public.fw_custom_records r where r.view_name = %L',
      v.view_name, cols, v.view_name);
    execute format('revoke all on public.%I from anon, public', v.view_name);
    execute format('grant select on public.%I to authenticated', v.view_name);
    done := done || v.view_name::text;
    made := made + 1;
  end loop;
  if made = 0 then
    return case when p_code is null then 'No custom forms yet' else 'No form with code ' || p_code end;
  end if;
  return 'Made ' || array_to_string(done, ', ');
end $$;

revoke execute on function public.fw_make_form_views(text) from public, anon, authenticated;
