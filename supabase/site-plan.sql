-- Site plan: lets the app show your QGIS layers (gis schema) on its Site plan tab.
-- Paste into Supabase > SQL Editor and click Run. Safe to run again.
--
-- Needs gis.excavated_slots to have a site_code column (text) matching the
-- app's site codes, and an intervention_no column. All other columns are
-- passed through to the app as they are.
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
begin
  if not public.fw_is_member() then
    raise exception 'Not on the team' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'excavated_slots', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'props', to_jsonb(s) - 'geom',
               'geom', extensions.st_asgeojson(s.geom, 2)::jsonb)), '[]'::jsonb)
      from gis.excavated_slots s
      where s.site_code = p_site_code and s.geom is not null
    )
  );
end $$;

revoke all on function public.fw_site_layers(text) from public, anon;
grant execute on function public.fw_site_layers(text) to authenticated;
