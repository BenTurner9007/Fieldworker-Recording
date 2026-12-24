-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- Hachures worked out from the break_of_slope lines. Built by tools/make-hachures.py from
-- tools/slope-hachures.in.sql (change that, not supabase/slope-hachures.sql).
-- Run after gis-edit.sql, survey-attributes.sql and hachures.sql. Safe to run again.
--
-- Draw or survey a Top of Slope and a Base of Slope line, and gis.slope_hachures gets one shape for the
-- slope: a hachure at intervals along the top, each running to the nearest point on the base.
--   length    the gap between the two lines there
--   spacing   closer the steeper it is, from the heights (Z) of the lines; an even spacing without heights
--   triangle  its top edge is a piece of the top line itself, so it follows the outline round bends and corners
--   type      Steep (45° or more), Moderate (20° to 45°), Gentle (under 20°), or Slope (no heights)
-- Lines without heights (traced, or drawn in the app) can have the depth typed in instead: depth_m.
-- It is worked out again for the site whenever a line is added, changed or deleted.
--
-- Which base goes with which top:
--   1. the same slope_no on both lines, if the top has one
--   2. else the nearest base with no slope_no, within 15 m, that is lower than the top (if both have heights)
--      and is not on the far side of another top of slope
-- Where a base stops short of its top, the hachures past its end go straight down at the usual length.
-- A top with no base gets no hachures: draw a row by hand on gis.hachures.
--
-- To remove: drop function public.fw_slope(text, text, jsonb, jsonb, numeric, text, bigint); drop table
-- gis.slope_hachures; drop function gis.fw_slope_changed() cascade; drop function
-- gis.fw_slope_hachures(text), gis.fw_slope_guard(), gis.fw_line_has_z(extensions.geometry); and the
-- layer_styles row for slope_hachures.

alter table gis.break_of_slope add column if not exists slope_no text;
comment on column gis.break_of_slope.slope_no is 'Only needed where slopes are close together: give the top and the base of one slope the same number, so the hachures join the right two lines.';
alter table gis.break_of_slope add column if not exists depth_m numeric check (depth_m > 0);
comment on column gis.break_of_slope.depth_m is 'Height from the base of the slope up to the top, in metres, measured with a tape or level. Used for the hachures when the lines have no heights of their own.';
create index if not exists break_of_slope_geom_idx on gis.break_of_slope using gist (geom);

create table if not exists gis.slope_hachures (
  fid bigint primary key,
  site_code text,
  hachure_type text,
  slope_deg double precision,
  height_m double precision,
  width_m double precision,
  slope_no text,
  notes text,
  date_added date,
  geom extensions.geometry(MultiLineString, 27700)
);
comment on column gis.slope_hachures.geom is 'A line for each hachure: along the top of the slope for the triangle''s top edge, then the triangle''s tip, then the end of its tail (a steep hachure has no tail).';
create index if not exists slope_hachures_geom on gis.slope_hachures using gist (geom);
create index if not exists slope_hachures_site_code_idx on gis.slope_hachures (site_code);
comment on table gis.slope_hachures is 'Hachures worked out from the top and base of slope lines (break_of_slope): one shape per slope. Read only: change the lines and it is redrawn.';
comment on column gis.slope_hachures.fid is 'The fid of the Top of Slope line it was worked out from.';
comment on column gis.slope_hachures.hachure_type is 'Steep (45° or more), Moderate (20° to 45°), Gentle (under 20°), or no heights to tell.';
comment on column gis.slope_hachures.slope_deg is 'Average angle of the slope in degrees, from the heights of the two lines or the depth typed in. Empty without either.';
comment on column gis.slope_hachures.height_m is 'Average height from base to top, in metres. Empty without heights or a depth.';
comment on column gis.slope_hachures.width_m is 'Average distance between the top and base lines on plan, in metres.';
comment on column gis.slope_hachures.date_added is 'The day the later of the two lines joined the site plan, for the timeline.';

-- Does every point of a line have a height? (0 means none: what QField and traced plans leave)
create or replace function gis.fw_line_has_z(g extensions.geometry) returns boolean
language sql immutable set search_path = '' as $$
  select extensions.st_zmflag(g) in (2, 3) and not exists (
    select 1 from extensions.st_dumppoints(g) d where coalesce(extensions.st_z(d.geom), 0) in (0, 'NaN'))
$$;

create or replace function gis.fw_slope_hachures(p_site text) returns integer
language plpgsql security definer set search_path = gis, public, extensions, pg_temp as $$
declare
  t record;
  bases geometry[];
  base_day date;
  heights boolean;
  depth float8;               -- typed in, for lines with no heights
  len float8; usual float8;   -- the top's length; the usual gap to the base
  side float8;                -- which side of the top the slope is: +1 right, -1 left, looking along it
  az float8; past boolean;    -- the way the top runs here; are we past the end of the base?
  d float8; w float8; z float8; ratio float8; step float8;
  p geometry; q geometry; b geometry; seg geometry; f float8;
  segs geometry[]; ds float8[];  -- each hachure's middle line, and how far along the top it starts
  kind text; head float8; wide float8;  -- the triangle's length and half its width, as shares of the hachure's length
  shape geometry;
  sum_w float8; sum_z float8; m integer;  -- over the hachures that reach the base
  deg float8;
  note text;
  done bigint[] := '{}';
begin
  perform set_config('fw.slopes', 'on', true);
  for t in
    select fid, st_force4d(geom) as geom, nullif(trim(slope_no), '') as no, depth_m, date_added, st_length(geom) as len
      from break_of_slope
     where site_code = p_site and slope_type = 'Top of Slope' and geom is not null and st_length(geom) > 0.02
  loop
    len := t.len;
    bases := null; note := null;
    if t.no is not null then
      select array_agg(b.geom), max(b.date_added), max(b.depth_m) into bases, base_day, depth from break_of_slope b
       where b.site_code = p_site and b.slope_type = 'Base of Slope' and lower(trim(b.slope_no)) = lower(t.no) and st_length(b.geom) > 0;
    else
      select array[c.geom], c.date_added, c.depth_m into bases, base_day, depth from (
        select b.geom, b.date_added, b.depth_m, avg(st_distance(s.pt, b.geom)) as gap,
               avg(st_z(s.pt) - st_z(st_lineinterpolatepoint(b.geom, st_linelocatepoint(b.geom, s.pt)))) as fall,
               -- how many of the lines across are cut by another top of slope
               count(*) filter (where exists (select 1 from break_of_slope o
                 where o.site_code = p_site and o.slope_type = 'Top of Slope' and o.fid <> t.fid
                   and st_intersects(o.geom, st_shortestline(st_force2d(s.pt), st_force2d(b.geom))))) as cut
          from break_of_slope b
          cross join (select st_lineinterpolatepoint(t.geom, i / 10.0) as pt from generate_series(1, 9) i) s
         where b.site_code = p_site and b.slope_type = 'Base of Slope' and nullif(trim(b.slope_no), '') is null
           and st_length(b.geom) > 0 and st_dwithin(b.geom, t.geom, 15)
         group by b.fid, b.geom, b.date_added, b.depth_m) c
       where c.cut < 5 and c.gap <= 15 and not (fw_line_has_z(t.geom) and fw_line_has_z(c.geom) and c.fall <= 0) order by c.gap limit 1;
    end if;
    continue when bases is null;

    heights := fw_line_has_z(t.geom) and (select bool_and(fw_line_has_z(x)) from unnest(bases) x);
    depth := case when not heights then coalesce(t.depth_m, depth) end;
    select percentile_cont(0.5) within group (order by st_length(x.l)) filter (where abs(x.s) > 0.7),
           case when sum(x.s) < 0 then -1 else 1 end into usual, side
      from (select y.l, sin(st_azimuth(st_startpoint(y.l), st_endpoint(y.l)) - y.az) as s from (
        select (select st_shortestline(st_lineinterpolatepoint(t.geom, i / 20.0), x) from unnest(bases) x
                 order by st_distance(st_lineinterpolatepoint(t.geom, i / 20.0), x) limit 1) as l,
               st_azimuth(st_lineinterpolatepoint(t.geom, greatest(0, i / 20.0 - 0.005)), st_lineinterpolatepoint(t.geom, least(1, i / 20.0 + 0.005))) as az
          from generate_series(0, 20) i) y) x;
    continue when usual is null;  -- the two lines never face each other

    segs := '{}'; ds := '{}'; sum_w := 0; sum_z := 0; m := 0; d := null; step := 0;
    for n in 1..2000 loop
      exit when d > len;
      f := least(1, coalesce(d, 0) / len);  -- how far along the top
      p := st_lineinterpolatepoint(t.geom, f);
      select x into b from unnest(bases) x order by st_distance(x, p) limit 1;
      q := st_lineinterpolatepoint(b, st_linelocatepoint(b, p));
      w := st_distance(p, q);
      az := st_azimuth(st_lineinterpolatepoint(t.geom, greatest(0, f - 0.005)), st_lineinterpolatepoint(t.geom, least(1, f + 0.005)));
      past := not st_isclosed(b) and st_linelocatepoint(b, p) in (0, 1) and coalesce(abs(sin(st_azimuth(p, q) - az)), 0) < 0.7;
      if past then
        w := usual;
        q := st_translate(p, usual * sin(az + side * pi() / 2), usual * cos(az + side * pi() / 2));
      end if;
      z := case when past then null when heights then st_z(p) - st_z(q) else depth end;
      -- a gap of 0.3 of the hachure's length at 60° or more, up to 0.75 of it at 10° or less
      deg := case when z > 0 and w > 0 then degrees(atan2(z, w)) end;
      ratio := case when deg is null then 0.45 else 0.75 - 0.45 * greatest(0, least(1, (deg - 10) / 50)) end;
      step := greatest(ratio * w, 0.03, len / 1000);
      if d is null then d := step / 2; continue; end if;  -- half a gap in from the end
      if w > 0.02 then
        seg := st_makeline(st_force2d(p), st_force2d(q));
        -- not back across its own top line
        if not st_intersects(st_linesubstring(seg, 0.05, 1), t.geom) then
          segs := segs || seg; ds := ds || d;
          if not past then sum_w := sum_w + w; sum_z := sum_z + coalesce(z, 0); m := m + 1; end if;
        end if;
      end if;
      d := d + step;
    end loop;
    continue when m = 0;

    deg := null;
    if sum_z > 0 then deg := degrees(atan2(sum_z, sum_w));
    elsif heights then heights := false; note := 'Check the heights: the base is not lower than the top.';
    end if;
    kind := case when deg is null then 'Slope (no heights)' when deg >= 45 then 'Steep slope' when deg >= 20 then 'Moderate slope' else 'Gentle slope' end;
    head := case kind when 'Steep slope' then 1 when 'Gentle slope' then 0.22 else 0.3 end;
    wide := case kind when 'Steep slope' then 0.12 when 'Gentle slope' then 0.08 else 0.1 end;
    select st_multi(st_collect(st_snaptogrid(case when head < 1 then st_makeline(y.g, st_endpoint(y.s)) else y.g end, 0.001) order by y.at)) into shape
      from (select x.s, x.at, st_makeline(
              st_linesubstring(st_force2d(t.geom), greatest(0, (x.at - wide * st_length(x.s)) / len), least(1, (x.at + wide * st_length(x.s)) / len)),
              st_lineinterpolatepoint(x.s, head)) as g
              from unnest(segs, ds) x(s, at)) y;
    done := done || t.fid;
    insert into slope_hachures as h (fid, site_code, hachure_type, slope_deg, height_m, width_m, slope_no, notes, date_added, geom)
    values (t.fid, p_site, kind,
      round(deg::numeric), case when deg is not null then round((sum_z / m)::numeric, 2) end,
      round((sum_w / m)::numeric, 2), t.no, note, greatest(t.date_added, base_day), shape)
    on conflict (fid) do update set (site_code, hachure_type, slope_deg, height_m, width_m, slope_no, notes, date_added, geom) =
      (excluded.site_code, excluded.hachure_type, excluded.slope_deg, excluded.height_m, excluded.width_m, excluded.slope_no, excluded.notes, excluded.date_added, excluded.geom)
      where (h.*) is distinct from (excluded.*);
  end loop;
  delete from slope_hachures where site_code = p_site and not (fid = any (done));
  perform set_config('fw.slopes', '', true);
  return cardinality(done);
end $$;
revoke all on function gis.fw_slope_hachures(text) from public, anon, authenticated;

-- Worked out again when the lines change. A problem here never stops the lines being saved.
create or replace function gis.fw_slope_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s text; sites text[];
begin
  if tg_op = 'INSERT' then select array_agg(distinct site_code) into sites from new_rows;
  elsif tg_op = 'DELETE' then select array_agg(distinct site_code) into sites from old_rows;
  else select array_agg(distinct x.site_code) into sites from (select site_code from new_rows union all select site_code from old_rows) x;
  end if;
  foreach s in array coalesce(sites, '{}') loop
    continue when s is null;
    begin
      perform gis.fw_slope_hachures(s);
    exception when others then
      raise warning 'Hachures for site % not redrawn: %', s, sqlerrm;
    end;
  end loop;
  return null;
end $$;
revoke all on function gis.fw_slope_changed() from public, anon, authenticated;
drop trigger if exists fw_slope_added on gis.break_of_slope;
create trigger fw_slope_added after insert on gis.break_of_slope referencing new table as new_rows for each statement execute function gis.fw_slope_changed();
drop trigger if exists fw_slope_edited on gis.break_of_slope;
create trigger fw_slope_edited after update on gis.break_of_slope referencing old table as old_rows new table as new_rows for each statement execute function gis.fw_slope_changed();
drop trigger if exists fw_slope_deleted on gis.break_of_slope;
create trigger fw_slope_deleted after delete on gis.break_of_slope referencing old table as old_rows for each statement execute function gis.fw_slope_changed();

-- Read only: a change made by hand would be lost the next time the lines change
create or replace function gis.fw_slope_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- a site boundary was moved (gis.fw_boundary_recode): these follow their lines, so nothing to do
  if tg_op = 'UPDATE' and to_jsonb(new) - 'site_code' = to_jsonb(old) - 'site_code'
     and coalesce(current_setting('fw.slopes', true), '') <> 'on' then return null; end if;
  if coalesce(current_setting('fw.slopes', true), '') <> 'on' then
    raise exception 'These hachures are worked out from the break of slope lines: change those instead';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists fw_aa_read_only on gis.slope_hachures;
create trigger fw_aa_read_only before insert or update or delete on gis.slope_hachures for each row execute function gis.fw_slope_guard();
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'qfield_editor') then
    grant select, update (site_code) on gis.slope_hachures to qfield_editor;  -- site_code: moving a site boundary touches every layer
  end if;
end $$;

-- Slope number on the break of slope form
select gis.fw_style_field('break_of_slope', 'slope_no',
  '<editWidget type="TextEdit"><config><Option type="Map"><Option name="IsMultiline" type="bool" value="false"/><Option name="UseHtml" type="bool" value="false"/></Option></config></editWidget>',
  'Slope number (same on its top and base; only if slopes are close together)');

select gis.fw_style_field('break_of_slope', 'depth_m',
  '<editWidget type="TextEdit"><config><Option type="Map"><Option name="IsMultiline" type="bool" value="false"/><Option name="UseHtml" type="bool" value="false"/></Option></config></editWidget>',
  'Depth, top to base (m): only for lines without heights');

-- Draw slope on the phones' Site plan: a top and its base saved together, or a slope drawn there taken away.
-- Anyone on the team. The two lines share a new slope_no, so they always go with each other.
-- Returns the site's slope lines and worked-out hachures, for the phone's copy.
create or replace function public.fw_slope(p_site_code text, p_action text, p_top jsonb default null, p_base jsonb default null,
  p_depth numeric default null, p_method text default null, p_fid bigint default null)
returns jsonb language plpgsql security definer set search_path = public, extensions, gis as $$
declare
  editor text;
  no text;
  top_line gis.break_of_slope;
  lines geometry[] := '{}';
  c jsonb;
begin
  if not public.fw_is_member() then raise exception 'Not on the team' using errcode = '42501'; end if;
  if not exists (select 1 from public.fw_projects where site_code = p_site_code and not deleted) then raise exception 'Unknown site %', p_site_code; end if;
  select coalesce(nullif(trim(name), ''), email) into editor from public.fw_team where lower(email) = lower(auth.jwt() ->> 'email');
  perform set_config('fw.editor', coalesce(editor, 'app') || ' (app)', true);
  if p_action = 'add' then
    if p_depth <= 0 or p_depth > 100 then raise exception 'The depth must be more than 0 and no more than 100 m'; end if;
    foreach c in array array[p_top, p_base] loop
      if jsonb_typeof(c) is distinct from 'array' or jsonb_array_length(c) not between 2 and 2000 then raise exception 'Each line needs at least 2 points'; end if;
      if exists (select 1 from jsonb_array_elements(c) x where coalesce((x ->> 0)::float8 not between 0 and 700000 or (x ->> 1)::float8 not between 0 and 1300000, true)) then
        raise exception 'That position is not on the British National Grid';
      end if;
      lines := lines || (select st_setsrid(st_makeline(st_makepoint((x ->> 0)::float8, (x ->> 1)::float8) order by i), 27700) from jsonb_array_elements(c) with ordinality e(x, i));
    end loop;
    -- the next free number: App 1, App 2...
    perform pg_advisory_xact_lock(hashtext('fw_slope'), hashtext(p_site_code));
    select 'App ' || coalesce(max(substring(slope_no from '^App ([0-9]{1,9})$')::bigint), 0) + 1 into no from gis.break_of_slope where site_code = p_site_code;
    insert into gis.break_of_slope (site_code, slope_type, slope_no, depth_m, survey_method, survey_date, source_layer, geom)
    select p_site_code, v.t, no, case when v.t = 'Top of Slope' then p_depth end, p_method, localtimestamp, 'Drawn in the app', st_force4d(lines[v.i])
      from (values (1, 'Top of Slope'), (2, 'Base of Slope')) v(i, t);
    select * into top_line from gis.break_of_slope where slope_no = no and slope_type = 'Top of Slope' and source_layer = 'Drawn in the app' order by fid desc limit 1;
    if not exists (select 1 from gis.slope_hachures where fid = top_line.fid) then
      raise exception 'No hachures fit between those two lines. Draw the base alongside the top';
    end if;
  elsif p_action = 'delete' then
    select * into top_line from gis.break_of_slope where fid = p_fid and site_code = p_site_code and source_layer = 'Drawn in the app';
    if top_line.fid is null then raise exception 'That slope was not found, or was not drawn in the app'; end if;
    delete from gis.break_of_slope where site_code = p_site_code and source_layer = 'Drawn in the app' and (fid = p_fid or slope_no = top_line.slope_no);
  else
    raise exception 'Unknown action %', p_action;
  end if;
  return jsonb_build_object(
    'fid', case when p_action = 'add' then top_line.fid end,
    'break_of_slope', (select coalesce(jsonb_agg(jsonb_build_object('props', jsonb_strip_nulls(to_jsonb(s) - 'geom'), 'geom', st_asgeojson(s.geom, 2)::jsonb)), '[]') from gis.break_of_slope s where s.site_code = p_site_code and s.geom is not null),
    'slope_hachures', (select coalesce(jsonb_agg(jsonb_build_object('props', jsonb_strip_nulls(to_jsonb(s) - 'geom'), 'geom', st_asgeojson(s.geom, 2)::jsonb)), '[]') from gis.slope_hachures s where s.site_code = p_site_code));
end $$;
revoke all on function public.fw_slope(text, text, jsonb, jsonb, numeric, text, bigint) from public, anon;
grant execute on function public.fw_slope(text, text, jsonb, jsonb, numeric, text, bigint) to authenticated;

-- The QGIS style
delete from public.layer_styles where f_table_schema = 'gis' and f_table_name = 'slope_hachures';
insert into public.layer_styles (f_table_catalog, f_table_schema, f_table_name, f_geometry_column, stylename, styleqml, stylesld, useasdefault, description, owner, update_time, type)
values (current_database(), 'gis', 'slope_hachures', 'geom', 'slope_hachures_style', $qml$<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>
<qgis version="3.34.0" styleCategories="AllStyleCategories" labelsEnabled="0" readOnly="1">
 <renderer-v2 type="categorizedSymbol" attr="hachure_type" symbollevels="0" enableorderby="0" forceraster="0" referencescale="-1">
  <categories><category render="true" symbol="0" value="Steep slope" label="Steep slope"/><category render="true" symbol="1" value="Moderate slope" label="Moderate slope"/><category render="true" symbol="2" value="Gentle slope" label="Gentle slope"/><category render="true" symbol="3" value="Slope (no heights)" label="Slope (no heights)"/></categories>
  <symbols><symbol type="line" name="0" clip_to_extent="0"><layer class="GeometryGenerator" enabled="1"><Option type="Map"><Option type="QString" name="SymbolType" value="Fill"/><Option type="QString" name="geometryModifier" value="collect_geometries(array_foreach(generate_series(1, num_geometries($geometry)), with_variable('hg', geometry_n($geometry, @element), with_variable('hn', num_points(@hg), make_polygon(make_line(array_append(array_foreach(generate_series(1, @hn), point_n(@hg, @element)), start_point(@hg))))))))"/><Option type="QString" name="units" value="MapUnit"/></Option><symbol type="fill" name="@0@2"><layer class="SimpleFill" enabled="1"><Option type="Map"><Option type="QString" name="color" value="17,24,39,255"/><Option type="QString" name="style" value="solid"/><Option type="QString" name="joinstyle" value="round"/><Option type="QString" name="outline_color" value="17,24,39,255"/><Option type="QString" name="outline_style" value="solid"/><Option type="QString" name="outline_width" value="0.18"/><Option type="QString" name="outline_width_unit" value="MM"/></Option></layer></symbol></layer></symbol><symbol type="line" name="1" clip_to_extent="0"><layer class="GeometryGenerator" enabled="1"><Option type="Map"><Option type="QString" name="SymbolType" value="Line"/><Option type="QString" name="geometryModifier" value="collect_geometries(array_foreach(generate_series(1, num_geometries($geometry)), with_variable('hg', geometry_n($geometry, @element), with_variable('hn', num_points(@hg), make_line(point_n(@hg, @hn - 1), point_n(@hg, @hn))))))"/><Option type="QString" name="units" value="MapUnit"/></Option><symbol type="line" name="@1@1"><layer class="SimpleLine" enabled="1"><Option type="Map"><Option type="QString" name="capstyle" value="round"/><Option type="QString" name="joinstyle" value="round"/><Option type="QString" name="line_color" value="17,24,39,255"/><Option type="QString" name="line_style" value="solid"/><Option type="QString" name="line_width" value="0.18"/><Option type="QString" name="line_width_unit" value="MM"/></Option></layer></symbol></layer><layer class="GeometryGenerator" enabled="1"><Option type="Map"><Option type="QString" name="SymbolType" value="Fill"/><Option type="QString" name="geometryModifier" value="collect_geometries(array_foreach(generate_series(1, num_geometries($geometry)), with_variable('hg', geometry_n($geometry, @element), with_variable('hn', num_points(@hg), make_polygon(make_line(array_append(array_foreach(generate_series(1, @hn - 1), point_n(@hg, @element)), start_point(@hg))))))))"/><Option type="QString" name="units" value="MapUnit"/></Option><symbol type="fill" name="@1@2"><layer class="SimpleFill" enabled="1"><Option type="Map"><Option type="QString" name="color" value="17,24,39,255"/><Option type="QString" name="style" value="solid"/><Option type="QString" name="joinstyle" value="round"/><Option type="QString" name="outline_color" value="17,24,39,255"/><Option type="QString" name="outline_style" value="solid"/><Option type="QString" name="outline_width" value="0.18"/><Option type="QString" name="outline_width_unit" value="MM"/></Option></layer></symbol></layer></symbol><symbol type="line" name="2" clip_to_extent="0"><layer class="GeometryGenerator" enabled="1"><Option type="Map"><Option type="QString" name="SymbolType" value="Line"/><Option type="QString" name="geometryModifier" value="collect_geometries(array_foreach(generate_series(1, num_geometries($geometry)), with_variable('hg', geometry_n($geometry, @element), with_variable('hn', num_points(@hg), make_line(point_n(@hg, @hn - 1), point_n(@hg, @hn))))))"/><Option type="QString" name="units" value="MapUnit"/></Option><symbol type="line" name="@2@1"><layer class="SimpleLine" enabled="1"><Option type="Map"><Option type="QString" name="capstyle" value="round"/><Option type="QString" name="joinstyle" value="round"/><Option type="QString" name="line_color" value="17,24,39,255"/><Option type="QString" name="line_style" value="solid"/><Option type="QString" name="line_width" value="0.18"/><Option type="QString" name="line_width_unit" value="MM"/></Option></layer></symbol></layer><layer class="GeometryGenerator" enabled="1"><Option type="Map"><Option type="QString" name="SymbolType" value="Fill"/><Option type="QString" name="geometryModifier" value="collect_geometries(array_foreach(generate_series(1, num_geometries($geometry)), with_variable('hg', geometry_n($geometry, @element), with_variable('hn', num_points(@hg), make_polygon(make_line(array_append(array_foreach(generate_series(1, @hn - 1), point_n(@hg, @element)), start_point(@hg))))))))"/><Option type="QString" name="units" value="MapUnit"/></Option><symbol type="fill" name="@2@2"><layer class="SimpleFill" enabled="1"><Option type="Map"><Option type="QString" name="color" value="17,24,39,255"/><Option type="QString" name="style" value="solid"/><Option type="QString" name="joinstyle" value="round"/><Option type="QString" name="outline_color" value="17,24,39,255"/><Option type="QString" name="outline_style" value="solid"/><Option type="QString" name="outline_width" value="0.18"/><Option type="QString" name="outline_width_unit" value="MM"/></Option></layer></symbol></layer></symbol><symbol type="line" name="3" clip_to_extent="0"><layer class="GeometryGenerator" enabled="1"><Option type="Map"><Option type="QString" name="SymbolType" value="Line"/><Option type="QString" name="geometryModifier" value="collect_geometries(array_foreach(generate_series(1, num_geometries($geometry)), with_variable('hg', geometry_n($geometry, @element), with_variable('hn', num_points(@hg), make_line(point_n(@hg, @hn - 1), point_n(@hg, @hn))))))"/><Option type="QString" name="units" value="MapUnit"/></Option><symbol type="line" name="@3@1"><layer class="SimpleLine" enabled="1"><Option type="Map"><Option type="QString" name="capstyle" value="round"/><Option type="QString" name="joinstyle" value="round"/><Option type="QString" name="line_color" value="17,24,39,255"/><Option type="QString" name="line_style" value="solid"/><Option type="QString" name="line_width" value="0.18"/><Option type="QString" name="line_width_unit" value="MM"/><Option type="QString" name="use_custom_dash" value="1"/><Option type="QString" name="customdash" value="1;0.7"/><Option type="QString" name="customdash_unit" value="MM"/></Option></layer></symbol></layer><layer class="GeometryGenerator" enabled="1"><Option type="Map"><Option type="QString" name="SymbolType" value="Fill"/><Option type="QString" name="geometryModifier" value="collect_geometries(array_foreach(generate_series(1, num_geometries($geometry)), with_variable('hg', geometry_n($geometry, @element), with_variable('hn', num_points(@hg), make_polygon(make_line(array_append(array_foreach(generate_series(1, @hn - 1), point_n(@hg, @element)), start_point(@hg))))))))"/><Option type="QString" name="units" value="MapUnit"/></Option><symbol type="fill" name="@3@2"><layer class="SimpleFill" enabled="1"><Option type="Map"><Option type="QString" name="color" value="17,24,39,255"/><Option type="QString" name="style" value="no"/><Option type="QString" name="joinstyle" value="round"/><Option type="QString" name="outline_color" value="17,24,39,255"/><Option type="QString" name="outline_style" value="solid"/><Option type="QString" name="outline_width" value="0.18"/><Option type="QString" name="outline_width_unit" value="MM"/></Option></layer></symbol></layer></symbol></symbols>
 </renderer-v2>
 <aliases><alias field="hachure_type" name="Slope"/><alias field="slope_deg" name="Angle (degrees)"/><alias field="height_m" name="Height, base to top (m)"/><alias field="width_m" name="Width on plan (m)"/><alias field="slope_no" name="Slope number"/><alias field="notes" name="Notes"/></aliases>
 <layerGeometryType>1</layerGeometryType>
</qgis>$qml$,
  null, true, 'Hachures worked out from the break of slope lines', current_user, now(), 'Line');

-- Lines already on the plan
select site_code, gis.fw_slope_hachures(site_code) as slopes from (select distinct site_code from gis.break_of_slope where site_code is not null) s;
