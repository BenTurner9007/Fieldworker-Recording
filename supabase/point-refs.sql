-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- Small find and sample survey points take their context and intervention from the app.
--
-- The finds and samples are recorded in the app first, with their context; the context's
-- record carries the intervention. So the surveyor only needs the find or sample number:
-- the database copies the context number and intervention number onto the point
-- (gis.small_finds, gis.enviro_samples):
--   * when the point is added or changed in QGIS / QField, and
--   * when the app record (or its context's intervention) changes, so the point follows it.
-- The app record wins when it has a value. Where it has none (no app record yet, or no
-- context on it), whatever the surveyor typed stays. Edits are stamped
-- "OpenTrowel (from the app)" in edited_by.
--
-- Run after auto-trench-area.sql and survey-attributes.sql. Safe to run again.

alter table gis.small_finds add column if not exists intervention_no text;
alter table gis.enviro_samples add column if not exists intervention_no text;

-- The app's context and intervention for a find / sample number on a site
create or replace function gis.fw_point_refs(p_site text, p_type text, p_no text, out ctx text, out ivn text)
language sql stable security definer set search_path = '' as $$
  select nullif(trim(r.data ->> 'context'), ''),
         coalesce(nullif(trim(c.data ->> 'intervention'), ''), nullif(trim(r.data ->> 'intervention'), ''))
    from public.fw_records r
    join public.fw_projects p on p.id = r.project_id and not p.deleted
    left join lateral (
      select c.data from public.fw_records c
       where c.project_id = r.project_id and c.type = 'context' and not c.deleted
         and gis.fw_bare(c.number) = gis.fw_bare(r.data ->> 'context')
       order by c.updated_at desc limit 1) c on true
   where p.site_code = p_site and r.type = p_type and not r.deleted
     and nullif(gis.fw_bare(p_no), '') is not null and gis.fw_bare(r.number) = gis.fw_bare(p_no)
   order by r.updated_at desc limit 1
$$;

-- A point saved in QGIS / QField. Named fw_zz_… so it runs after the site code is filled in.
create or replace function gis.fw_point_refs_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(new); x record;
begin
  if new.site_code is null then return new; end if;
  select * into x from gis.fw_point_refs(new.site_code,
    case tg_table_name when 'small_finds' then 'find' else 'sample' end,
    j ->> case tg_table_name when 'small_finds' then 'find_no' else 'sample_no' end);
  if x.ctx is not null and gis.fw_bare(new.context_no) is distinct from gis.fw_bare(x.ctx) then new.context_no := x.ctx; end if;
  if x.ivn is not null and gis.fw_bare(new.intervention_no) is distinct from gis.fw_bare(x.ivn) then new.intervention_no := x.ivn; end if;
  return new;
exception when others then
  raise warning 'OpenTrowel context / intervention not filled in: %', sqlerrm;  -- never stop a QGIS / QField save
  return new;
end
$$;
drop trigger if exists fw_zz_point_refs on gis.small_finds;
create trigger fw_zz_point_refs before insert or update on gis.small_finds for each row execute function gis.fw_point_refs_row();
drop trigger if exists fw_zz_point_refs on gis.enviro_samples;
create trigger fw_zz_point_refs before insert or update on gis.enviro_samples for each row execute function gis.fw_point_refs_row();

-- Bring a site's points (or every site's) in line with the app. Returns the points changed.
create or replace function gis.fw_sync_point_refs(p_site text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare k integer; n integer := 0; was text := current_setting('fw.editor', true);
begin
  perform set_config('fw.editor', 'OpenTrowel (from the app)', true);
  update gis.small_finds s set context_no = coalesce(x.ctx, s.context_no), intervention_no = coalesce(x.ivn, s.intervention_no)
    from (select s2.fid, (gis.fw_point_refs(s2.site_code, 'find', s2.find_no)).* from gis.small_finds s2
           where s2.site_code is not null and (p_site is null or s2.site_code = p_site)) x
   where s.fid = x.fid
     and ((x.ctx is not null and gis.fw_bare(s.context_no) is distinct from gis.fw_bare(x.ctx))
       or (x.ivn is not null and gis.fw_bare(s.intervention_no) is distinct from gis.fw_bare(x.ivn)));
  get diagnostics k = row_count; n := n + k;
  update gis.enviro_samples s set context_no = coalesce(x.ctx, s.context_no), intervention_no = coalesce(x.ivn, s.intervention_no)
    from (select s2.fid, (gis.fw_point_refs(s2.site_code, 'sample', s2.sample_no)).* from gis.enviro_samples s2
           where s2.site_code is not null and (p_site is null or s2.site_code = p_site)) x
   where s.fid = x.fid
     and ((x.ctx is not null and gis.fw_bare(s.context_no) is distinct from gis.fw_bare(x.ctx))
       or (x.ivn is not null and gis.fw_bare(s.intervention_no) is distinct from gis.fw_bare(x.ivn)));
  get diagnostics k = row_count; n := n + k;
  perform set_config('fw.editor', coalesce(was, ''), true);
  return n;
end
$$;
revoke all on function gis.fw_point_refs(text, text, text), gis.fw_sync_point_refs(text) from public;

-- An app record saved: a find or sample (its number or context changed), or a context (its intervention changed)
create or replace function gis.fw_record_point_refs() returns trigger
language plpgsql security definer set search_path = '' as $$
declare site text;
begin
  if new.type not in ('find', 'sample', 'context') then return null; end if;
  if tg_op = 'UPDATE' and new.deleted = old.deleted and new.number is not distinct from old.number
     and new.data -> 'context' is not distinct from old.data -> 'context'
     and new.data -> 'intervention' is not distinct from old.data -> 'intervention' then return null; end if;
  select p.site_code into site from public.fw_projects p where p.id = new.project_id;
  if site is not null then perform gis.fw_sync_point_refs(site); end if;
  return null;
exception when others then
  raise warning 'OpenTrowel survey points not updated: %', sqlerrm;   -- never stop a phone's save
  return null;
end
$$;
drop trigger if exists fw_records_point_refs on public.fw_records;
create trigger fw_records_point_refs after insert or update on public.fw_records
  for each row execute function gis.fw_record_point_refs();

-- QGIS / QField forms: the intervention box, and both boxes say where they come from
do $$
declare
  t text;
  txt constant text := '<editWidget type="TextEdit"><config><Option type="Map"><Option name="IsMultiline" type="bool" value="false"/><Option name="UseHtml" type="bool" value="false"/></Option></config></editWidget>';
begin
  foreach t in array array['small_finds', 'enviro_samples'] loop
    perform gis.fw_style_field(t, 'intervention_no', txt, 'Intervention (filled in from the app)');
    update public.layer_styles
       set styleqml = regexp_replace(styleqml::text, '<alias ([^>]*)field="context_no"([^>]*)name="[^"]*"', '<alias \1field="context_no"\2name="Context (filled in from the app)"')::xml,
           update_time = now()
     where f_table_schema = 'gis' and f_table_name = t and styleqml is not null
       and styleqml::text ~ '<alias [^>]*field="context_no"';
  end loop;
end $$;

select gis.fw_build_linked_views();
select gis.fw_sync_point_refs();
