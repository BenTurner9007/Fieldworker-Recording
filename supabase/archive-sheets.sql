-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- ============================================================================
-- archive-sheets.sql: printable context sheets and Harris matrices for the web
-- map's "Download archive" (webgis.html). The sheets are the same paper-style
-- sheets QGIS shows (gis.fw_context_sheet_rich) and the matrices are drawn with
-- the same rules as the app's (gis.fw_matrix_svg), one per intervention.
--
--   public.fw_archive_sheets(p_project, p_numbers) → {
--     sheets:   [{ number, intervention, html, matrix }]   matrix: this context's
--               intervention matrix with the context in black (SVG text), or null
--     matrices: [{ intervention, contexts, svg }]          one per intervention;
--               contexts with no intervention share one ('')
--   }
-- Team members only. Needs context-sheet-render.sql. Safe to run more than once.
-- ============================================================================

-- The matrix SVG with its colour placeholders filled in: the context `me` in black
create or replace function gis.fw_matrix_plain(svg text, me text default null) returns text
language plpgsql immutable set search_path = gis, public, extensions as $fn$
declare tok text;
begin
  if svg is null then return null; end if;
  if me is not null then
    select q.m[1] into tok from regexp_matches(svg, '\{\{F( [^}]*)\}\}', 'g') q(m) where q.m[1] like '% ' || me || ' %' limit 1;
    if tok is not null then
      svg := replace(replace(svg, '{{F' || tok || '}}', '#111'), '{{T' || tok || '}}', '#fff');
    end if;
  end if;
  svg := regexp_replace(svg, '\{\{F[^}]*\}\}', '#fff', 'g');
  svg := regexp_replace(svg, '\{\{T[^}]*\}\}', '#111', 'g');
  return regexp_replace(svg, '\{\{O[^}]*\}\}', '#777', 'g');
end
$fn$;

-- p_numbers: only these contexts (the web map's context sheet downloads); left out = the whole project
drop function if exists public.fw_archive_sheets(text);
create or replace function public.fw_archive_sheets(p_project text, p_numbers text[] default null) returns jsonb
language plpgsql stable security definer set search_path = public, gis, extensions as $fn$
declare result jsonb;
begin
  if not public.fw_is_member() then
    raise exception 'Not on the team' using errcode = '42501';
  end if;
  if to_regprocedure('gis.fw_matrix_info(text)') is null then
    raise exception 'The database needs updating: run supabase/context-sheet-render.sql';
  end if;

  with ctx as (
    select c.*, coalesce(gis.fw_bare(nullif(trim(c.intervention), '')), '') as grp,
           coalesce(r.data -> 'relationships', '[]'::jsonb) as rels
      from public.fw_contexts c
      join public.fw_records r on r.id = c.id
     where r.project_id::text = p_project and not r.deleted
  ),
  want as (select * from ctx where p_numbers is null or number::text = any(p_numbers)),
  info as materialized (select gis.fw_matrix_info(p_project) as i), -- spot dates and intervention names
  mx as (
    select grp, count(*) as n,
           gis.fw_matrix_svg(jsonb_agg(jsonb_build_array(number::text, context_type, rels)
                             order by length(number::text), number::text),
                             jsonb_build_object('lane', grp) || (select i from info)) as svg
      from ctx
     where p_numbers is null or (grp <> '' and grp in (select w.grp from want w)) -- a matrix always has its whole intervention
     group by grp
  )
  select jsonb_build_object(
    'sheets', coalesce((
      select jsonb_agg(jsonb_build_object(
               'number', c.number::text,
               'intervention', c.intervention,
               'html', gis.fw_context_sheet_rich(to_jsonb(c) - 'grp' - 'rels'),
               'matrix', case when c.grp <> '' then gis.fw_matrix_plain(m.svg, c.number::text) end)
             order by gis.fw_num_key(c.number::text) nulls last, c.number::text)
        from want c left join mx m on m.grp = c.grp), '[]'::jsonb),
    'matrices', coalesce((
      select jsonb_agg(jsonb_build_object('intervention', m.grp, 'contexts', m.n, 'svg', gis.fw_matrix_plain(m.svg))
             order by m.grp = '', gis.fw_num_key(m.grp) nulls last, m.grp)
        from mx m), '[]'::jsonb))
  into result;
  return result;
end
$fn$;

revoke all on function public.fw_archive_sheets(text, text[]) from public, anon;
grant execute on function public.fw_archive_sheets(text, text[]) to authenticated;
comment on function public.fw_archive_sheets(text, text[]) is
  'Paper-style context sheets (HTML) and Harris matrices (SVG) of one project, for the web map''s archive and context sheet downloads. Team members only.';
