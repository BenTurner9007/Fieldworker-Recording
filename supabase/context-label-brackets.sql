-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- context-label-brackets.sql: context labels take their brackets from the context sheet.
-- Run after context-labels.sql and linked-views.sql (it uses gis.fw_bare). Safe to run again.
--
-- A label's context_no is written as [1025] when the context sheet says Cut, or (1026) for any
-- other type (fill, layer, masonry…), so QGIS, QField, the app and the web map all show the same.
--   * when a label is added or its number changed (from the app, QGIS or QField);
--   * when a context sheet is saved: its labels on that site follow its type (a fill changed to a
--     cut becomes [ ]). Those edits are stamped "OpenTrowel (from the context sheet)".
-- No sheet yet, or no type on it: the number is left as it was typed. Matching ignores brackets,
-- so everything that links labels to contexts works either way.
--
-- To remove: drop trigger fw_zz_context_brackets on gis.context_labels;
--   drop trigger fw_records_label_brackets on public.fw_records;
--   drop function gis.fw_ctx_bracketed(text, text), gis.fw_ctx_brackets_label(), public.fw_ctx_brackets_sheet();

-- The number in its sheet's brackets, or as given when there is no typed sheet.
-- Runs with the owner's rights: QField users can't read the app's records themselves.
create or replace function gis.fw_ctx_bracketed(p_site text, v text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when r.data ->> 'contextType' = 'Cut' then '[' || n || ']' else '(' || n || ')' end
    from public.fw_records r join public.fw_projects p on p.id = r.project_id
    where p.site_code = p_site and not p.deleted and r.type = 'context' and not r.deleted
      and coalesce(r.data ->> 'contextType', '') <> '' and gis.fw_bare(r.number::text) = gis.fw_bare(v)
    order by r.updated_at desc limit 1), v)
  from (select regexp_replace(trim(v), '^[\[(]\s*|\s*[\])]$', '', 'g') as n) x
  where coalesce(trim(v), '') <> ''
$$;
revoke all on function gis.fw_ctx_bracketed(text, text) from public, anon;
grant execute on function gis.fw_ctx_bracketed(text, text) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'qfield_editor') then
    grant execute on function gis.fw_ctx_bracketed(text, text) to qfield_editor;
  end if;
end $$;

-- A label added or renumbered: bracket it. Named to run after fw_site_code_from_boundary,
-- which fills in the site code it needs.
create or replace function gis.fw_ctx_brackets_label() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.site_code is not null and new.context_no is not null then
    new.context_no := coalesce(gis.fw_ctx_bracketed(new.site_code, new.context_no), new.context_no);
  end if;
  return new;
end $$;
drop trigger if exists fw_zz_context_brackets on gis.context_labels;
create trigger fw_zz_context_brackets before insert or update of context_no, site_code, geom on gis.context_labels
  for each row execute function gis.fw_ctx_brackets_label();

-- A context sheet saved: its labels follow its type
create or replace function public.fw_ctx_brackets_sheet() returns trigger
language plpgsql security definer set search_path = '' as $$
declare site text;
begin
  if new.type <> 'context' or new.deleted or coalesce(new.data ->> 'contextType', '') = '' then return null; end if;
  if tg_op = 'UPDATE' and old.number is not distinct from new.number
     and old.data ->> 'contextType' is not distinct from new.data ->> 'contextType' and not old.deleted then return null; end if;
  select p.site_code into site from public.fw_projects p where p.id = new.project_id;
  if site is null then return null; end if;
  perform set_config('fw.editor', 'OpenTrowel (from the context sheet)', true);
  update gis.context_labels l set context_no = gis.fw_ctx_bracketed(site, l.context_no)
   where l.site_code = site and gis.fw_bare(l.context_no) = gis.fw_bare(new.number::text)
     and l.context_no is distinct from gis.fw_ctx_bracketed(site, l.context_no);
  perform set_config('fw.editor', '', true);
  return null;
end $$;
drop trigger if exists fw_records_label_brackets on public.fw_records;
create trigger fw_records_label_brackets after insert or update on public.fw_records
  for each row when (new.type = 'context') execute function public.fw_ctx_brackets_sheet();

-- Bring the labels already placed into line
do $$ begin
  perform set_config('fw.editor', 'OpenTrowel (from the context sheet)', true);
  update gis.context_labels l set context_no = gis.fw_ctx_bracketed(l.site_code, l.context_no)
   where l.site_code is not null and l.context_no is distinct from gis.fw_ctx_bracketed(l.site_code, l.context_no);
  perform set_config('fw.editor', '', true);
end $$;
