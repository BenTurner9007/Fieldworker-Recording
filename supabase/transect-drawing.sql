-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- transect-drawing.sql: draw borehole transects in the app and on the web map.
--
-- Run after boreholes.sql. Safe to re-run. The line is saved in gis.borehole_transects, so it shows in
-- QGIS / QField straight away and can be edited there like any other transect.
--
-- fw_borehole_transect('DEMOBH', 'add',    null, 'T3', '[[481990.5, 362301.2], [482240.0, 362310.8]]') → the new transect
-- fw_borehole_transect('DEMOBH', 'update', 7,    'T3a', '[[…], […], […]]')                              → the changed transect
--     (leave the number or the line null to keep it)
-- fw_borehole_transect('DEMOBH', 'delete', 7)                                                          → null
-- Team members only; stamped with the editor's name like other app edits. Returns { props, geom } as
-- fw_site_layers does.

create or replace function public.fw_borehole_transect(p_site_code text, p_action text, p_fid bigint default null,
  p_transect_no text default null, p_coords jsonb default null)
returns jsonb language plpgsql security definer set search_path = public, extensions, gis as $$
declare
  editor text;
  g geometry;
  tno text := nullif(trim(p_transect_no), '');
  out_row gis.borehole_transects;
begin
  if not public.fw_is_member() then raise exception 'Not on the team' using errcode = '42501'; end if;
  if coalesce(trim(p_site_code), '') = '' then raise exception 'No site code'; end if;
  select coalesce(nullif(trim(name), ''), email) into editor from public.fw_team where lower(email) = lower(auth.jwt() ->> 'email');
  perform set_config('fw.editor', coalesce(editor, 'app') || ' (app)', true);

  if p_coords is not null then
    if jsonb_typeof(p_coords) <> 'array' or jsonb_array_length(p_coords) < 2 or jsonb_array_length(p_coords) > 200 then
      raise exception 'A transect needs between 2 and 200 points';
    end if;
    if exists (select 1 from jsonb_array_elements(p_coords) p
                where jsonb_typeof(p) <> 'array' or jsonb_typeof(p -> 0) <> 'number' or jsonb_typeof(p -> 1) <> 'number'
                   or (p ->> 0)::float8 not between 0 and 700000 or (p ->> 1)::float8 not between 0 and 1300000) then
      raise exception 'That line is not on the British National Grid';
    end if;
    g := st_setsrid(st_makeline(array(select st_makepoint((p ->> 0)::float8, (p ->> 1)::float8)
                                        from jsonb_array_elements(p_coords) with ordinality as e(p, i) order by i)), 27700);
    if st_length(g) < 1 then raise exception 'The line is too short: draw it at least 1 m long'; end if;
  end if;
  if tno is not null and length(tno) > 40 then raise exception 'Keep the transect number short (40 characters at most)'; end if;
  if tno is not null and exists (select 1 from gis.borehole_transects
       where site_code = p_site_code and lower(trim(transect_no)) = lower(tno) and fid is distinct from p_fid) then
    raise exception 'There is already a transect % on this site: pick another number', tno;
  end if;

  if p_action = 'add' then
    if tno is null then raise exception 'Give the transect a number, e.g. T1'; end if;
    if g is null then raise exception 'Draw the line first'; end if;
    insert into gis.borehole_transects (geom, transect_no, site_code) values (g, tno, p_site_code) returning * into out_row;
  elsif p_action = 'update' then
    update gis.borehole_transects set geom = coalesce(g, geom), transect_no = coalesce(tno, transect_no)
     where fid = p_fid and site_code = p_site_code returning * into out_row;
  elsif p_action = 'delete' then
    delete from gis.borehole_transects where fid = p_fid and site_code = p_site_code returning * into out_row;
    if out_row.fid is null then raise exception 'That transect was not found (it may have been deleted in QGIS)'; end if;
    return null;
  else
    raise exception 'Unknown action %', p_action;
  end if;
  if out_row.fid is null then raise exception 'That transect was not found (it may have been deleted in QGIS)'; end if;
  return jsonb_build_object('props', jsonb_strip_nulls(to_jsonb(out_row) - 'geom'), 'geom', st_asgeojson(out_row.geom, 2)::jsonb);
end $$;
revoke all on function public.fw_borehole_transect(text, text, bigint, text, jsonb) from public, anon;
grant execute on function public.fw_borehole_transect(text, text, bigint, text, jsonb) to authenticated;
