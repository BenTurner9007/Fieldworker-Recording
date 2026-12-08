-- Trench records from the app, joined onto the surveyed trench outlines.
-- Run after views.sql (which creates public.fw_trenches) and gis-tidy.sql.
-- In QGIS, add gis.trench_location_linked to see each trench's dimensions,
-- description and record count alongside its outline. Edit outlines in
-- gis.trench_location as usual; the view updates itself.

create or replace view gis.trench_location_linked as
select t.*,
       a.trench_type, a.purpose,
       a.length_m as trench_length_m, a.width as trench_width_m, a.area as trench_area_m2,
       a.depth_max as trench_depth_max_m, a.orientation, a.topsoil_depth, a.subsoil_depth,
       a.level_top as ground_level_od, a.level_natural as natural_level_od,
       a.natural as natural_geology, a.machine, a.date_opened,
       a.description as trench_description, a.recorder,
       (select count(*) from public.fw_contexts c
         where c.site_code = t.site_code
           and regexp_replace(c.trench, '^[A-Za-z]+\s*', '') = regexp_replace(t.trench_no, '^[A-Za-z]+\s*', '')) as contexts_recorded
from gis.trench_location t
left join public.fw_trenches a
  on a.site_code = t.site_code
 and a.number::text = regexp_replace(t.trench_no, '^[A-Za-z]+\s*', '');
