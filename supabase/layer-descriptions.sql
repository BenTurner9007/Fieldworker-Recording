-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- Plain-English descriptions of every table and view, shown when you hover over a layer
-- in the QGIS Browser panel (and in DBeaver, pgAdmin, ArcGIS Pro and so on).
--
-- The descriptions live in gis.fw_describe_layers(). gis.fw_build_linked_views() calls it at
-- the end, so views that are rebuilt get their descriptions back. Run this file again after
-- editing a description. Layers that don't exist yet are skipped. It also runs
-- gis.fw_describe_fields() (field-descriptions.sql), which describes each layer's fields.

create or replace function gis.fw_describe_layers() returns integer
language plpgsql set search_path = '' as $fn$
declare
  r record; kind char; n integer := 0;
begin
  for r in select * from (values
    -- ── Layers you draw in QGIS / QField (gis schema) ──────────────────────────
    ('gis', 'site_boundary', 'The red-line boundary of each site. Draw one shape per site: anything you draw inside it in the other layers is given that site''s code automatically.'),
    ('gis', 'trench_location', 'The outline of each evaluation trench. Draw one shape per trench and give it its trench number.'),
    ('gis', 'limit_of_excavation', 'The edge of the excavated area: how far the dig reached. Give each shape its area number to link it to the contexts recorded in that area.'),
    ('gis', 'watching_brief_area_monitored', 'The ground watched during a watching brief, and whether any archaeology was seen there.'),
    ('gis', 'site_plan', 'The main site plan: the outlines of features, cuts and other things seen in plan.'),
    ('gis', 'excavated_slots', 'The slots and sections dug through features. Give each one its intervention or context number to link it to the app''s records.'),
    ('gis', 'break_of_slope', 'Lines for the top and bottom of slopes, cuts and banks. A top and its base make hachures in slope_hachures.'),
    ('gis', 'hachures', 'Hachures showing slopes on the site plan: one line per hachure, or one line along the top of a slope with hachures added to it. The hachure_type dropdown sets how it is drawn.'),
    ('gis', 'slope_hachures', 'Hachures worked out from the top and base of slope lines (break_of_slope): one shape per slope. Read only: change the lines and it is redrawn.'),
    ('gis', 'levels', 'Spot heights taken with the level or GPS. Each point can carry a trench or context number.'),
    ('gis', 'small_finds', 'Where each small find was found: one point per find, with its find number.'),
    ('gis', 'bulk_finds', 'Where bulk finds (pottery, bone and so on, collected by context) were picked up.'),
    ('gis', 'enviro_samples', 'Where each environmental sample was taken: one point per sample, with its sample number.'),
    ('gis', 'drawing_points', 'The survey points that pin hand drawings (plans and sections) to the map, labelled with the drawing number.'),
    ('gis', 'ground_control_points', 'Fixed survey points used to set up and check the survey.'),
    ('gis', 'context_labels', 'Points where context numbers are shown on the plan. Put one inside each context you want labelled.'),
    ('gis', 'plan_digitisation_template', 'A scratch layer for tracing scanned plan drawings into lines.'),
    ('gis', 'section_drawing_template', 'A scratch layer for drawing sections, with labels for cuts and fills.'),
    ('gis', 'fieldwalking_areas', 'The fields or collection areas for fieldwalking and metal detecting. Draw one shape per area and give it an area number: finds and walks inside it are tagged with that number.'),

    -- ── Your drawn layers joined to the app''s records (read-only) ─────────────
    ('gis', 'trench_location_linked', 'Trench outlines with everything recorded about each trench in the app added on. Look only: edit the shapes in trench_location and the details in the app.'),
    ('gis', 'limit_of_excavation_linked', 'The limit of excavation with the area''s details from the app added on, including which contexts were recorded in each area. Look only: edit the shapes in limit_of_excavation.'),
    ('gis', 'site_plan_linked', 'The site plan with each shape''s feature and context details from the app added on. Look only: edit the shapes in site_plan.'),
    ('gis', 'excavated_slots_linked', 'Slots and sections with the details of their interventions and contexts from the app added on. Look only: edit the shapes in excavated_slots.'),
    ('gis', 'levels_linked', 'Spot heights with the trench and context details from the app added on. Look only: edit the points in levels.'),
    ('gis', 'small_finds_linked', 'Small find locations with each find''s description from the app added on. Look only: edit the points in small_finds.'),
    ('gis', 'bulk_finds_linked', 'Bulk find locations with what was recorded in the app (materials, counts, weights) added on. Look only: edit the points in bulk_finds.'),
    ('gis', 'enviro_samples_linked', 'Sample locations with each sample''s details from the app added on. Look only: edit the points in enviro_samples.'),
    ('gis', 'drawing_points_linked', 'Drawing survey points with each drawing''s details from the app added on. Look only: edit the points in drawing_points.'),
    ('gis', 'context_labels_linked', 'Context labels with each context''s full description from the app added on. Look only: edit the points in context_labels.'),
    ('gis', 'fieldwalking_areas_linked', 'Fieldwalking areas with the details from the app added on. Look only: edit the shapes in fieldwalking_areas.'),

    -- ── Made from the app''s records (read-only) ───────────────────────────────
    ('gis', 'fieldwalking_finds', 'Fieldwalking finds recorded on the phones, at the spot where each was picked up. Look only: edit them in the app.'),
    ('gis', 'metal_detecting_finds', 'Metal detecting finds recorded on the phones, at the spot where each was dug up. Look only: edit them in the app.'),
    ('gis', 'walked_routes', 'The routes people walked while fieldwalking or metal detecting, tracked by their phones. Look only.'),
    ('gis', 'walked_coverage', 'The strip of ground each walker looked at either side of their route. Gaps between strips were not looked at. Look only.'),
    ('gis', 'fieldwalking_area_coverage', 'For each fieldwalking area: how much of it was walked, how many finds came from it, and the conditions on the day. Look only.'),
    ('gis', 'drawing_scans', 'Scanned drawings uploaded in the app, placed on the map where their survey points are. Look only.'),
    ('gis', 'context_sheets', 'Every context from the app, laid out for printing A4 context sheets. Look only: edit contexts in the app.'),
    ('gis', 'sample_sheets', 'Every sample from the app, laid out for printing A4 sample sheets. Look only: edit samples in the app.'),
    ('gis', 'register_sites', 'One row per site, used to print the registers (a page per site). Look only.'),
    ('gis', 'register_trenches', 'The trench register, ready to print. Look only: edit trenches in the app.'),
    ('gis', 'register_interventions', 'The intervention (slot and section) register, ready to print. Look only.'),
    ('gis', 'register_features', 'The feature register, ready to print. Look only.'),
    ('gis', 'register_contexts', 'The context register, ready to print. Look only.'),
    ('gis', 'register_small_finds', 'The small finds register, ready to print. Look only.'),
    ('gis', 'register_bulk_finds', 'The bulk finds register, ready to print. Look only.'),
    ('gis', 'register_samples', 'The sample register, ready to print. Look only.'),
    ('gis', 'register_drawings', 'The drawing register, ready to print. Look only.'),
    ('gis', 'register_photos', 'The photo register, ready to print. Look only.'),

    -- ── The app''s own data (public schema) ───────────────────────────────────
    ('public', 'fw_projects', 'Every project (site) set up in the app, with its site code and settings. The app keeps this up to date: don''t edit it by hand.'),
    ('public', 'fw_records', 'Every record made in the app, of every kind, stored as it came from the phones. The tidier fw_ views below are easier to read. Don''t edit it by hand.'),
    ('public', 'fw_files', 'The list of photos, drawings and other files uploaded from the phones, and where each is stored.'),
    ('public', 'fw_clients', 'Clients who can view a project on the web map, read only. Supervisors and admins add them from the web map.'),
    ('public', 'fw_team', 'The people allowed to sign in to the app, and whether each is a supervisor.'),
    ('public', 'fw_record_changes', 'The change history: every saved version of every record, who saved it, when, and which fields changed. Nobody can edit or delete it.'),
    ('public', 'fw_change_history', 'The change history, one row per changed field: who changed what, when, and the old and new values.'),
    ('public', 'layer_styles', 'The saved QGIS styles (colours, labels, forms) for each layer, so they load automatically.'),
    ('public', 'fw_trenches', 'One row per trench recorded in the app.'),
    ('public', 'fw_interventions', 'One row per intervention (slot, section or excavated area) recorded in the app.'),
    ('public', 'fw_features', 'One row per feature recorded in the app.'),
    ('public', 'fw_contexts', 'One row per context recorded in the app, with its full description.'),
    ('public', 'fw_relationships', 'How the contexts relate to each other (cuts, fills, is cut by and so on): the information behind the Harris matrix.'),
    ('public', 'fw_context_inclusions', 'The inclusions in each context (stones, charcoal and so on), one row each, split out from the description.'),
    ('public', 'fw_context_observations', 'Key observations made about each context, one row each: ticked from the list, or typed under Other.'),
    ('public', 'fw_observations_other', 'The Other observations typed on contexts, counted across every project, commonest first: the list to review when adding new key observations to the app.'),
    ('public', 'fw_context_research', 'Each context''s interpretation, confidence and colour, set out for research and analysis.'),
    ('public', 'fw_finds', 'One row per small find recorded in the app.'),
    ('public', 'fw_bulk_finds', 'One row per bag of bulk finds recorded in the app (material, count and weight).'),
    ('public', 'fw_find_periods', 'The date range of each find, using standard period names and years.'),
    ('public', 'fw_samples', 'One row per environmental sample recorded in the app.'),
    ('public', 'fw_drawings', 'One row per drawing (plan or section) recorded in the app.'),
    ('public', 'fw_drawing_files', 'The scanned drawing files uploaded in the app.'),
    ('public', 'fw_photos', 'One row per photo recorded in the app.'),
    ('public', 'fw_site_diary', 'The daily site diary entries from the app.'),
    ('public', 'fw_notes', 'Notes made in the app''s notebook, with any pictures or plan snapshots.'),
    ('public', 'fw_staff_log', 'The daily staff log: who was on site, hours, visitors and plant. Supervisors only.'),
    ('public', 'fw_incidents', 'Incidents and near misses. You see only those you reported, unless you are a supervisor or admin.'),
    ('public', 'fw_briefings', 'Toolbox talks and inductions: what was covered and who was there.'),
    ('public', 'fw_risk_assessments', 'Dynamic risk assessments made at the point of work: the task, hazards, controls, risk before and after, and the decision to proceed or stop.'),
    ('public', 'fw_plant_checks', 'Plant pre-use checks: one row per machine per day.'),
    ('public', 'fw_vehicle_checks', 'Vehicle walk-round checks before a vehicle is driven for work: one row per vehicle per day.'),
    ('public', 'fw_drive_log', 'The drive log: one row per journey for work, with time at the wheel, breaks, miles and whether the driver was fit to drive.'),
    ('public', 'fw_test_pits', 'Test pits recorded in the app: one row per pit, with its depth, where the natural was reached, why it stopped, and the finds counted and weighed in it. Point layer.'),
    ('public', 'fw_test_pit_layers', 'Test pit logs: one row per layer or spit, with depths in cm and the finds counted and weighed from it. Point layer (the pit''s position).'),
    ('public', 'fw_safety_equipment', 'The safety equipment register: what is on site and when each item is next checked.'),
    ('public', 'fw_hazards', 'Hazards marked on site, with their controls. Shown on the app''s site plan as warning markers.'),
    ('public', 'fw_health_safety', 'Health and safety figures for each project: incidents, RIDDOR, inductions, plant checks, equipment, hazards, vehicle checks and driving.'),
    ('gis', 'buried_services', 'Buried services: one line per cable or pipe found by the cable avoidance scan, seen in a trench or taken from the utility plans.'),
    ('public', 'fw_staff_attendance', 'The staff log split into one row per person per day, with their hours. Supervisors only.'),
    ('public', 'fw_fieldwalking_finds', 'One row per fieldwalking find recorded in the app.'),
    ('public', 'fw_metal_detecting_finds', 'One row per metal detecting find recorded in the app.'),
    ('public', 'fw_walks', 'One row per walk (fieldwalking or metal detecting) tracked in the app.'),
    ('public', 'fw_walk_conditions', 'The ground and weather conditions recorded for fieldwalking or metal detecting.'),
    ('public', 'fw_custom_forms', 'The custom forms set up in the app, and the fields on each.'),
    ('public', 'fw_custom_records', 'One row per record made on a custom form.'),
    ('public', 'fw_custom_values', 'Custom form records split into one row per field, for easy filtering.'),
    ('public', 'fw_vocab_terms', 'The standard word lists the app uses (periods, object types and so on), with links to the national thesauri.')
  ) as d(sch, rel, txt) loop
    select c.relkind into kind from pg_class c join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = r.sch and c.relname = r.rel;
    if kind is null then continue; end if;
    execute format('comment on %s %I.%I is %L',
      case kind when 'v' then 'view' when 'm' then 'materialized view' else 'table' end, r.sch, r.rel, r.txt);
    n := n + 1;
  end loop;
  -- Field (column) descriptions too (field-descriptions.sql)
  if to_regprocedure('gis.fw_describe_fields()') is not null then perform gis.fw_describe_fields(); end if;
  return n;
end
$fn$;

revoke all on function gis.fw_describe_layers() from public;

select gis.fw_describe_layers();
