-- Site plan: lets the app show your QGIS layers (gis schema) on its Site plan tab.
-- Paste into Supabase > SQL Editor and click Run. Safe to run again.
--
-- Every table in the gis schema that has a geometry column and a site_code
-- column is sent to the app, filtered to the site being viewed. New layers
-- appear in the app automatically once they have a site_code column.
-- Views (e.g. *_linked) are skipped: the app does its own linking.
--
-- The gis schema stays private: this function is the only way in, it only
-- answers signed-in team members, and only for the site they ask for.

create or replace function public.fw_site_layers(p_site_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions, gis
as $$
declare
  r record;
  part jsonb;
  result jsonb := '{}'::jsonb;
begin
  if not public.fw_is_member() then
    raise exception 'Not on the team' using errcode = '42501';
  end if;

  for r in
    select g.f_table_name as t, g.f_geometry_column as c
    from geometry_columns g
    join information_schema.tables it
      on it.table_schema = g.f_table_schema and it.table_name = g.f_table_name
     and it.table_type = 'BASE TABLE'
    where g.f_table_schema = 'gis'
      and exists (select 1 from information_schema.columns col
                  where col.table_schema = 'gis' and col.table_name = g.f_table_name
                    and col.column_name = 'site_code')
    order by 1
  loop
    execute format(
      'select coalesce(jsonb_agg(jsonb_build_object(
                ''props'', jsonb_strip_nulls(to_jsonb(s) - %L),
                ''geom'', extensions.st_asgeojson(s.%I, 2)::jsonb)), ''[]''::jsonb)
         from gis.%I s
        where s.site_code = $1 and s.%I is not null',
      r.c, r.c, r.t, r.c)
    into part using p_site_code;
    result := result || jsonb_build_object(r.t, part);
  end loop;

  return result;
end $$;

revoke all on function public.fw_site_layers(text) from public, anon;
grant execute on function public.fw_site_layers(text) to authenticated;
