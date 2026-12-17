-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- Research search: query contexts and finds across every project with the machine-readable
-- fields (FISH thesaurus links, period years, observations, inclusions). Used by the web map's
-- Research panel, which only team members see.
-- Run after research-fields.sql (it uses fw_vocab_terms). Safe to run again.
--
--   fw_research_options()   the values in use across all projects, with counts, for the filters
--   fw_research_query(p)    the matching records (see below for p)
--
-- Both run with the caller's rights (security invoker), so the row-level security on fw_records
-- applies, and both refuse anyone who isn't on the team (clients see only their own projects,
-- through the portal functions, and never this).

-- Words are matched the way the research views match them: a monument or object term by its
-- thesaurus concept (so Posthole finds Post hole), a period by its name without spaces or
-- punctuation (Post-medieval = Post Medieval).

create or replace function public.fw_research_options()
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare out jsonb;
begin
  if not fw_is_member() then raise exception 'Only team members can search across projects'; end if;
  with vt as materialized (select * from fw_vocab_terms),
  r as materialized (
    select r.* from fw_records r join fw_projects p on p.id = r.project_id
    where not r.deleted and not p.deleted and r.type in ('context', 'intervention', 'find', 'bulk', 'detect')
  ),
  mon as (
    select coalesce(v.synonym_of, v.term, trim(r.data ->> 'monumentType')) as label, v.concept_uri as uri, count(*) as n
    from r left join vt v on v.list = 'monument-list' and lower(v.term) = lower(trim(r.data ->> 'monumentType'))
    where r.type = 'context' and coalesce(trim(r.data ->> 'monumentType'), '') <> ''
    group by 1, 2
  ),
  obj as (
    select coalesce(v.synonym_of, v.term, trim(r.data ->> 'objectType')) as label, v.concept_uri as uri, count(*) as n
    from r left join vt v on v.list = 'object-list' and lower(v.term) = lower(trim(r.data ->> 'objectType'))
    where r.type = 'find' and coalesce(trim(r.data ->> 'objectType'), '') <> ''
    group by 1, 2
  ),
  obs as (
    select o as label, count(*) as n from r, jsonb_array_elements_text(case when jsonb_typeof(r.data -> 'observations') = 'array' then r.data -> 'observations' else '[]' end) o
    where r.type = 'context' group by 1
  ),
  inc as (
    select i ->> 'material' as label, count(distinct r.id) as n
    from r, jsonb_array_elements(case when jsonb_typeof(r.data -> 'inclusionParts') = 'array' then r.data -> 'inclusionParts' else '[]' end) i
    where r.type = 'context' and coalesce(i ->> 'material', '') <> '' group by 1
  ),
  ctype as (select r.data ->> 'contextType' as label, count(*) as n from r where r.type = 'context' and coalesce(r.data ->> 'contextType', '') <> '' group by 1),
  mat as (select r.data ->> 'material' as label, count(*) as n from r where r.type in ('find', 'bulk', 'detect') and coalesce(r.data ->> 'material', '') <> '' group by 1),
  per as (
    select coalesce(v.synonym_of, v.term, trim(r.data ->> 'period')) as label, min(v.start_year) as start_year, max(v.end_year) as end_year, count(*) as n
    from r left join vt v on v.list = 'period-list'
      and lower(regexp_replace(v.term, '[^A-Za-z0-9]', '', 'g')) = lower(regexp_replace(r.data ->> 'period', '[^A-Za-z0-9]', '', 'g'))
    where r.type in ('find', 'bulk', 'detect') and coalesce(trim(r.data ->> 'period'), '') <> ''
    group by 1
  )
  select jsonb_build_object(
    'projects', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'siteCode', p.site_code, 'name', coalesce(p.name, p.data ->> 'name')) order by p.site_code), '[]')
                 from fw_projects p where not p.deleted),
    'monumentTypes', (select coalesce(jsonb_agg(to_jsonb(mon) order by n desc, label), '[]') from mon),
    'objectTypes', (select coalesce(jsonb_agg(to_jsonb(obj) order by n desc, label), '[]') from obj),
    'observations', (select coalesce(jsonb_agg(to_jsonb(obs) order by n desc, label), '[]') from obs),
    'inclusions', (select coalesce(jsonb_agg(to_jsonb(inc) order by n desc, label), '[]') from inc),
    'contextTypes', (select coalesce(jsonb_agg(to_jsonb(ctype) order by n desc, label), '[]') from ctype),
    'materials', (select coalesce(jsonb_agg(to_jsonb(mat) order by n desc, label), '[]') from mat),
    'periods', (select coalesce(jsonb_agg(to_jsonb(per) order by start_year nulls last, label), '[]') from per)
  ) into out;
  return out;
end $$;

/*
 p (all optional):
   kind          'context' (default) or 'find' (small finds, bulk finds and metal-detecting finds)
   projects      [project id, …]; empty or missing = every project
   text          words to look for in the description, interpretation, notes, other observations, monument or object type
   year_from, year_to   a date range (BC negative). Finds: their period overlaps it.
                 Contexts: a small or bulk find from the context has a period that overlaps it.
   date_mode     'overlap' (default: could date to the range) or 'within' (the period lies
                 wholly inside it, so "Prehistoric" doesn't count for the 1st century AD)
   limit         at most this many rows (default 2000, at most 5000)
 contexts:
   monument_uris [concept URI, …]  (or labels, for words that aren't thesaurus terms)
   context_types [Cut, Fill, …]
   observations  [Charcoal-rich, …], with obs_all true to need every one (default: any of them)
   inclusions    [charcoal, flint, …] (any of them)
 finds:
   types         [find, bulk, detect]
   materials     [Pottery, Animal bone, …]
   object_uris   [concept URI or label, …]
*/
create or replace function public.fw_research_query(p jsonb)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  kind text := coalesce(nullif(p ->> 'kind', ''), 'context');
  projs text[] := array(select jsonb_array_elements_text(coalesce(p -> 'projects', '[]')));
  q text := nullif(trim(coalesce(p ->> 'text', '')), '');
  y0 int := nullif(p ->> 'year_from', '')::int;
  y1 int := nullif(p ->> 'year_to', '')::int;
  lim int := least(greatest(coalesce(nullif(p ->> 'limit', '')::int, 2000), 1), 5000);
  mons text[] := array(select jsonb_array_elements_text(coalesce(p -> 'monument_uris', '[]')));
  ctypes text[] := array(select jsonb_array_elements_text(coalesce(p -> 'context_types', '[]')));
  obs text[] := array(select jsonb_array_elements_text(coalesce(p -> 'observations', '[]')));
  obs_all boolean := coalesce((p ->> 'obs_all')::boolean, false);
  incs text[] := array(select lower(x) from jsonb_array_elements_text(coalesce(p -> 'inclusions', '[]')) x);
  ftypes text[] := array(select jsonb_array_elements_text(coalesce(p -> 'types', '["find","bulk","detect"]')));
  mats text[] := array(select jsonb_array_elements_text(coalesce(p -> 'materials', '[]')));
  objs text[] := array(select jsonb_array_elements_text(coalesce(p -> 'object_uris', '[]')));
  dated boolean := y0 is not null or y1 is not null;
  within boolean := coalesce(p ->> 'date_mode', '') = 'within';
  out jsonb;
begin
  if not fw_is_member() then raise exception 'Only team members can search across projects'; end if;
  if kind not in ('context', 'find') then raise exception 'kind must be context or find'; end if;
  y0 := coalesce(y0, -10000000); y1 := coalesce(y1, 10000000);
  if y0 > y1 then raise exception 'The date range starts after it ends'; end if;

  with vt as materialized (select * from fw_vocab_terms),
  pv as materialized (  -- period name (normalised) → years and concept
    select distinct on (k) lower(regexp_replace(term, '[^A-Za-z0-9]', '', 'g')) as k, start_year, end_year, concept_uri, coalesce(synonym_of, term) as label
    from vt where list = 'period-list' order by k, synonym_of nulls first
  ),
  base as materialized (
    select r.id, r.project_id, pr.site_code, coalesce(pr.name, pr.data ->> 'name') as project_name, r.type, r.number, r.data, r.easting, r.northing
    from fw_records r join fw_projects pr on pr.id = r.project_id
    where not r.deleted and not pr.deleted
      and (cardinality(projs) = 0 or r.project_id = any(projs))
      and (q is null or concat_ws(' ', r.data ->> 'description', r.data ->> 'interpretation', r.data ->> 'notes',
            r.data ->> 'monumentType', r.data ->> 'objectType', r.data ->> 'purpose', r.data ->> 'observationsOther') ilike '%' || q || '%')
      and ((kind = 'context' and r.type = 'context') or (kind = 'find' and r.type = any(ftypes)))
  ),
  ctx as (
    select b.*, mv.concept_uri as monument_uri, coalesce(mv.synonym_of, mv.term) as monument_term,
      array(select jsonb_array_elements_text(case when jsonb_typeof(b.data -> 'observations') = 'array' then b.data -> 'observations' else '[]' end)) as obs_list,
      array(select distinct lower(i ->> 'material') from jsonb_array_elements(case when jsonb_typeof(b.data -> 'inclusionParts') = 'array' then b.data -> 'inclusionParts' else '[]' end) i
            where coalesce(i ->> 'material', '') <> '') as inc_list,
      fd.n_finds, fd.periods, fd.start_year, fd.end_year, fd.in_range
    from base b
    left join vt mv on mv.list = 'monument-list' and lower(mv.term) = lower(trim(b.data ->> 'monumentType'))
    left join lateral (
      select count(*) as n_finds,
        array_agg(distinct coalesce(x.label, f.data ->> 'period')) filter (where coalesce(f.data ->> 'period', '') <> '') as periods,
        min(x.start_year) as start_year, max(x.end_year) as end_year,
        coalesce(bool_or(case when within then x.start_year >= y0 and x.end_year <= y1
                              else x.start_year <= y1 and x.end_year >= y0 end), false) as in_range
      from fw_records f
      left join pv x on x.k = lower(regexp_replace(f.data ->> 'period', '[^A-Za-z0-9]', '', 'g'))
      where f.project_id = b.project_id and not f.deleted and f.type in ('find', 'bulk')
        and lower(trim(f.data ->> 'context')) = lower(trim(b.number))
    ) fd on true
    where kind = 'context'
  ),
  ctx_hit as (
    select * from ctx
    where (cardinality(mons) = 0 or monument_uri = any(mons) or monument_term = any(mons) or trim(data ->> 'monumentType') = any(mons))
      and (cardinality(ctypes) = 0 or data ->> 'contextType' = any(ctypes))
      and (cardinality(obs) = 0 or (case when obs_all then obs_list @> obs else obs_list && obs end))
      and (cardinality(incs) = 0 or inc_list && incs)
      and (not dated or in_range)
  ),
  fnd as (
    select b.*, ov.concept_uri as object_uri, coalesce(ov.synonym_of, ov.term) as object_term,
      x.start_year, x.end_year, x.concept_uri as period_uri
    from base b
    left join vt ov on ov.list = 'object-list' and lower(ov.term) = lower(trim(b.data ->> 'objectType'))
    left join pv x on x.k = lower(regexp_replace(b.data ->> 'period', '[^A-Za-z0-9]', '', 'g'))
    where kind = 'find'
  ),
  fnd_hit as (
    select * from fnd
    where (cardinality(mats) = 0 or data ->> 'material' = any(mats))
      and (cardinality(objs) = 0 or object_uri = any(objs) or object_term = any(objs) or trim(data ->> 'objectType') = any(objs))
      and (not dated or (case when within then start_year >= y0 and end_year <= y1
                              else start_year <= y1 and end_year >= y0 end))
  ),
  rows as (
    select site_code, type, number, jsonb_build_object(
      'id', id, 'projectId', project_id, 'siteCode', site_code, 'project', project_name, 'type', type, 'number', number,
      'contextType', data ->> 'contextType', 'monumentType', data ->> 'monumentType', 'monumentTerm', monument_term, 'monumentUri', monument_uri,
      'interpretation', data ->> 'interpretation', 'description', left(data ->> 'description', 300),
      'observations', to_jsonb(obs_list), 'inclusions', to_jsonb(inc_list),
      'findCount', n_finds, 'findPeriods', to_jsonb(periods), 'startYear', start_year, 'endYear', end_year,
      'easting', easting, 'northing', northing) as j
    from ctx_hit
    union all
    select site_code, type, number, jsonb_build_object(
      'id', id, 'projectId', project_id, 'siteCode', site_code, 'project', project_name, 'type', type, 'number', number,
      'context', data ->> 'context', 'material', data ->> 'material', 'objectType', data ->> 'objectType', 'objectTerm', object_term, 'objectUri', object_uri,
      'period', data ->> 'period', 'startYear', start_year, 'endYear', end_year, 'periodUri', period_uri,
      'count', data ->> 'count', 'weight', data ->> 'weight', 'description', left(data ->> 'description', 300),
      'easting', easting, 'northing', northing) as j
    from fnd_hit
  ),
  numbered as (
    select j, count(*) over () as total,
      row_number() over (order by site_code, type, nullif(regexp_replace(number, '\D', '', 'g'), '')::numeric nulls last, number) as rn
    from rows
  )
  select jsonb_build_object(
    'total', coalesce(max(total), 0),
    'truncated', coalesce(max(total), 0) > lim,
    'rows', coalesce(jsonb_agg(j order by rn) filter (where rn <= lim), '[]'))
  into out from numbered;
  return out;
end $$;

revoke all on function public.fw_research_options() from public, anon;
revoke all on function public.fw_research_query(jsonb) from public, anon;
grant execute on function public.fw_research_options() to authenticated;
grant execute on function public.fw_research_query(jsonb) to authenticated;
