-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- survey-attributes.sql: more on the survey layers, and the app records that use them.
-- Paste into Supabase > SQL Editor and click Run. Safe to run again. Run after views.sql,
-- linked-views.sql, level-contexts.sql and auto-trench-area.sql.
--
--   1. Survey accuracy and method. Point layers get horiz_accuracy and vert_accuracy (m);
--      every surveyed layer gets survey_method. In QField they fill themselves in from the
--      GNSS receiver when the point is taken at the receiver's position (empty when the
--      crosshair is placed by hand); "GNSS RTK" when the receiver reports an RTK fix.
--   2. Trench and area status. trench_location.status (Planned, Open, Recorded, Backfilled)
--      and limit_of_excavation.status (Stripped, Cleaned, Excavated, Signed off), each with
--      status_date, set to the day the status last changed. The web map's progress panel and
--      progress layer use them.
--   3. Level types. levels.level_type becomes a list: Ground surface, Top of context, Base of
--      cut, Top of natural, Spot height. A chosen type steers which context the level gets
--      (level-contexts.sql): ground surface → the topsoil context, top of natural → the natural,
--      top of context / base of cut → the top or lowest context of the intervention it is in.
--      Spot heights, empty types and the old imported "Natural" keep the location rules.
--   4. Bags and small-find levels. A bulk find's Bags box fills from its survey point's
--      bag_count, and a small find's Level (m OD) from its point's height, when the box is empty.
--
-- The new fields are added to each layer's default QGIS style (dropdowns, aliases, defaults and
-- the form). QGIS and QField keep their own copy in the project: reload the styles (qgis/
-- reload-styles.py, or each layer's Properties → Style → Load Style → From database), save the
-- project and sync it to QFieldCloud.

-- ============================================================================
-- Columns
-- ============================================================================
do $$
declare t text;
begin
  foreach t in array array['bulk_finds', 'small_finds', 'enviro_samples', 'levels', 'drawing_points', 'ground_control_points'] loop
    if to_regclass('gis.' || t) is not null then
      execute format('alter table gis.%I add column if not exists horiz_accuracy double precision', t);
      execute format('alter table gis.%I add column if not exists vert_accuracy double precision', t);
    end if;
  end loop;
  foreach t in array array['bulk_finds', 'small_finds', 'enviro_samples', 'levels', 'drawing_points', 'ground_control_points',
                           'trench_location', 'limit_of_excavation', 'excavated_slots', 'site_plan', 'break_of_slope',
                           'watching_brief_area_monitored'] loop
    if to_regclass('gis.' || t) is not null then
      execute format('alter table gis.%I add column if not exists survey_method text', t);
    end if;
  end loop;
  foreach t in array array['trench_location', 'limit_of_excavation'] loop
    execute format('alter table gis.%I add column if not exists status text', t);
    execute format('alter table gis.%I add column if not exists status_date date', t);
  end loop;
end $$;

-- status_date: the day the status last changed (unless the date was changed by hand as well)
create or replace function gis.fw_status_date() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status is not null and new.status_date is null then new.status_date := current_date; end if;
  elsif new.status is distinct from old.status and new.status_date is not distinct from old.status_date then
    new.status_date := case when new.status is null then null else current_date end;
  end if;
  return new;
end
$$;
drop trigger if exists fw_status_date on gis.trench_location;
create trigger fw_status_date before insert or update on gis.trench_location for each row execute function gis.fw_status_date();
drop trigger if exists fw_status_date on gis.limit_of_excavation;
create trigger fw_status_date before insert or update on gis.limit_of_excavation for each row execute function gis.fw_status_date();

-- Trenches already marked backfilled start as Backfilled
do $$ begin
  perform set_config('fw.editor', 'OpenTrowel (trench status)', true);
  update gis.trench_location set status = 'Backfilled' where status is null and backfilled ilike 'y%';
end $$;

-- ============================================================================
-- QGIS styles: add or change a field's dropdown, alias, default and place on the form
-- ============================================================================
create or replace function gis.fw_xml_attr(v text) returns text
language sql immutable as $$
  select replace(replace(replace(replace(coalesce(v, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;')
$$;

-- A Value map dropdown: values, and the labels shown for them
create or replace function gis.fw_valuemap_widget(vals text[], labels text[]) returns text
language sql immutable as $$
  select '<editWidget type="ValueMap"><config><Option type="Map"><Option type="List" name="map">'
      || string_agg(format('<Option type="Map"><Option value="%s" type="QString" name="%s"/></Option>',
                           gis.fw_xml_attr(v), gis.fw_xml_attr(coalesce(labels[i], v))), '' order by i)
      || '</Option></Option></config></editWidget>'
    from unnest(vals) with ordinality u(v, i)
$$;

create or replace function gis.fw_style_field(p_layer text, p_field text, p_widget text, p_alias text,
                                              p_default text default null, p_on_update boolean default false)
returns integer
language plpgsql set search_path = public, extensions, pg_temp as $$
declare st record; s text; a int; b int; sec text; idx int; n int := 0;
begin
  select count(*) into idx from information_schema.columns c
   where c.table_schema = 'gis' and c.table_name = p_layer
     and c.ordinal_position < (select ordinal_position from information_schema.columns
                                where table_schema = 'gis' and table_name = p_layer and column_name = p_field)
     and c.column_name not in (select f_geometry_column from geometry_columns where f_table_schema = 'gis' and f_table_name = p_layer);
  for st in select id, styleqml::text as q from public.layer_styles
             where f_table_schema = 'gis' and f_table_name = p_layer and styleqml is not null loop
    s := st.q;
    -- the dropdown / widget
    a := strpos(s, '<fieldConfiguration>'); b := strpos(s, '</fieldConfiguration>');
    if a > 0 and b > a then
      sec := substr(s, a, b - a);
      if strpos(sec, format('<field name="%s"', p_field)) > 0 then
        a := a + strpos(sec, format('<field name="%s"', p_field)) - 1;
        b := a + strpos(substr(s, a), '</field>') - 1 + length('</field>');
        -- a field with no widget of its own is written <field … />: replace just that
        if strpos(substr(s, a + 1, b - a - 1), '<field ') > 0 then b := a + strpos(substr(s, a), '/>') + 1; end if;
        s := substr(s, 1, a - 1) || format('<field name="%s" configurationFlags="NoFlag">%s</field>', p_field, p_widget) || substr(s, b);
      else
        s := substr(s, 1, b - 1) || format('<field name="%s" configurationFlags="NoFlag">%s</field>', p_field, p_widget) || substr(s, b);
      end if;
    end if;
    -- the alias
    s := regexp_replace(s, format('\s*<alias [^>]*field="%s"[^>]*/>', p_field), '', 'g');
    if strpos(s, '</aliases>') > 0 then
      s := replace(s, '</aliases>', format('<alias field="%s" index="%s" name="%s"/></aliases>', p_field, idx, gis.fw_xml_attr(p_alias)));
    end if;
    -- the default value
    s := regexp_replace(s, format('\s*<default [^>]*field="%s"[^>]*/>', p_field), '', 'g');
    if p_default is not null and strpos(s, '</defaults>') > 0 then
      s := replace(s, '</defaults>', format('<default field="%s" expression="%s" applyOnUpdate="%s"/></defaults>',
                                            p_field, gis.fw_xml_attr(p_default), case when p_on_update then 1 else 0 end));
    end if;
    -- on the form (drag-and-drop layout), at the end
    a := strpos(s, '<attributeEditorForm>'); b := strpos(s, '</attributeEditorForm>');
    if a > 0 and b > a and strpos(substr(s, a, b - a), format('name="%s"', p_field)) = 0 then
      s := substr(s, 1, b - 1) || format('<attributeEditorField showLabel="1" name="%s" index="%s" horizontalStretch="0" verticalStretch="0"/>', p_field, idx) || substr(s, b);
    end if;
    if s is distinct from st.q then
      update public.layer_styles set styleqml = s::xml, update_time = now() where id = st.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end
$$;

do $$
declare
  t text;
  txt constant text := '<editWidget type="TextEdit"><config><Option type="Map"><Option name="IsMultiline" type="bool" value="false"/><Option name="UseHtml" type="bool" value="false"/></Option></config></editWidget>';
  dt constant text := '<editWidget type="DateTime"><config><Option type="Map"><Option name="allow_null" type="bool" value="true"/><Option name="calendar_popup" type="bool" value="true"/><Option name="display_format" type="QString" value="dd/MM/yyyy"/><Option name="field_format" type="QString" value="yyyy-MM-dd"/><Option name="field_iso_format" type="bool" value="false"/></Option></config></editWidget>';
  methods constant text[] := array['GNSS RTK', 'GNSS (handheld)', 'Total station', 'Tape and offset', 'Digitised from a plan', 'Imported (CAD)'];
  -- QField: the receiver's figures when the point is taken at its position; nothing when placed by hand
  by_gnss constant text := 'coalesce(@position_source_name, ''manual'') <> ''manual''';
begin
  foreach t in array array['bulk_finds', 'small_finds', 'enviro_samples', 'levels', 'drawing_points', 'ground_control_points'] loop
    perform gis.fw_style_field(t, 'horiz_accuracy', txt, 'Horizontal accuracy (m)',
      format('CASE WHEN %s THEN round(@position_horizontal_accuracy, 3) END', by_gnss));
    perform gis.fw_style_field(t, 'vert_accuracy', txt, 'Vertical accuracy (m)',
      format('CASE WHEN %s THEN round(@position_vertical_accuracy, 3) END', by_gnss));
  end loop;
  foreach t in array array['bulk_finds', 'small_finds', 'enviro_samples', 'levels', 'drawing_points', 'ground_control_points',
                           'trench_location', 'limit_of_excavation', 'excavated_slots', 'site_plan', 'break_of_slope',
                           'watching_brief_area_monitored'] loop
    if to_regclass('gis.' || t) is not null then
      perform gis.fw_style_field(t, 'survey_method', gis.fw_valuemap_widget(methods, methods), 'Survey method',
        format('CASE WHEN %s THEN CASE WHEN coalesce(@position_quality_description, '''') ILIKE ''%%RTK%%'' THEN ''GNSS RTK'' ELSE ''GNSS (handheld)'' END END', by_gnss));
    end if;
  end loop;
  perform gis.fw_style_field('trench_location', 'status',
    gis.fw_valuemap_widget(array['Planned', 'Open', 'Recorded', 'Backfilled'], null), 'Status');
  perform gis.fw_style_field('trench_location', 'status_date', dt, 'Status since');
  perform gis.fw_style_field('limit_of_excavation', 'status',
    gis.fw_valuemap_widget(array['Stripped', 'Cleaned', 'Excavated', 'Signed off'], null), 'Status');
  perform gis.fw_style_field('limit_of_excavation', 'status_date', dt, 'Status since');
  perform gis.fw_style_field('levels', 'level_type',
    gis.fw_valuemap_widget(array['Ground surface', 'Top of context', 'Base of cut', 'Top of natural', 'Spot height', 'Natural'],
                           array['Ground surface', 'Top of context', 'Base of cut', 'Top of natural', 'Spot height', 'Natural (old import: placed by location)']),
    'Level type');
end $$;

-- (Level types steer the level's context in level-contexts.sql: gis.fw_level_pick_typed.)

-- ============================================================================
-- Bags and small-find levels from the survey points
-- ============================================================================
-- The record's data with empty boxes filled from its survey point(s), or null if nothing to fill
create or replace function gis.fw_fill_survey(p_project text, p_type text, p_number text, p_data jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare site text; v numeric;
begin
  select p.site_code into site from public.fw_projects p where p.id = p_project;
  if site is null then return null; end if;
  if p_type = 'find' and coalesce(trim(p_data ->> 'levelZ'), '') = '' then
    -- the height box, else the point's Z; 0 means "no height" (what QField saves without one)
    select coalesce(nullif(x.height, 0), nullif(extensions.st_z(x.geom), 0)::numeric) into v from gis.small_finds x
     where x.site_code = site and gis.fw_bare(x.find_no) = gis.fw_bare(p_number)
       and coalesce(nullif(x.height, 0), nullif(extensions.st_z(x.geom), 0)) is not null
     order by x.survey_date desc nulls last limit 1;
    if v is not null then return p_data || jsonb_build_object('levelZ', round(v, 3)); end if;
  elsif p_type = 'bulk' and coalesce(trim(p_data ->> 'bags'), '') = '' and coalesce(trim(p_data ->> 'material'), '') <> '' then
    select sum(nullif(regexp_replace(x.bag_count, '[^0-9.]', '', 'g'), '')::numeric) into v from gis.bulk_finds x
     where x.site_code = site and gis.fw_bare(x.context_no) = gis.fw_bare(p_data ->> 'context')
       and gis.fw_bulk_type_match(p_data ->> 'material', x.finds_type);
    if v is not null then return p_data || jsonb_build_object('bags', v); end if;
  end if;
  return null;
end
$$;

-- As a record is saved from a phone or the web map ("a_s…": after the trench / area fill, before the audit)
create or replace function gis.fw_record_survey_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d jsonb;
begin
  if new.deleted or new.type not in ('find', 'bulk') then return new; end if;
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then return new; end if;
  begin
    d := gis.fw_fill_survey(new.project_id, new.type, new.number, new.data);
  exception when others then
    raise warning 'OpenTrowel survey values not filled in: %', sqlerrm;
    return new;
  end;
  if d is not null then
    new.data := d;
    new.updated_at := greatest(new.updated_at + interval '1 millisecond', now());
  end if;
  return new;
end
$$;
drop trigger if exists fw_records_a_survey on public.fw_records;
create trigger fw_records_a_survey before insert or update on public.fw_records
  for each row execute function gis.fw_record_survey_row();

-- Every find and bulk find with an empty box (all sites, or one)
create or replace function gis.fw_fill_surveys(p_site text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare k integer;
begin
  update public.fw_records r
     set data = f.d, updated_at = greatest(r.updated_at + interval '1 millisecond', now()),
         updated_by = 'OpenTrowel (from the map)'
    from (select r2.id, gis.fw_fill_survey(r2.project_id, r2.type, r2.number, r2.data) as d
            from public.fw_records r2 join public.fw_projects p on p.id = r2.project_id
           where not r2.deleted and not p.deleted and r2.type in ('find', 'bulk')
             and (p_site is null or p.site_code = p_site)
             and ((r2.type = 'find' and coalesce(trim(r2.data ->> 'levelZ'), '') = '')
                  or (r2.type = 'bulk' and coalesce(trim(r2.data ->> 'bags'), '') = ''))) f
   where r.id = f.id and f.d is not null;
  get diagnostics k = row_count;
  return k;
end
$$;
revoke all on function gis.fw_fill_survey(text, text, text, jsonb), gis.fw_fill_surveys(text) from public;

create or replace function gis.fw_refill_surveys() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform gis.fw_fill_surveys(null);
  return null;
exception when others then
  raise warning 'OpenTrowel survey values not filled in: %', sqlerrm;   -- never stop a QGIS / QField save
  return null;
end
$$;
drop trigger if exists fw_refill_surveys on gis.small_finds;
create trigger fw_refill_surveys after insert or update or delete on gis.small_finds for each statement execute function gis.fw_refill_surveys();
drop trigger if exists fw_refill_surveys on gis.bulk_finds;
create trigger fw_refill_surveys after insert or update or delete on gis.bulk_finds for each statement execute function gis.fw_refill_surveys();

-- The *_linked layers pick up the new columns; descriptions; fill what can be filled now
select gis.fw_build_linked_views();
select gis.fw_fill_surveys();
select gis.fw_assign_level_contexts();
