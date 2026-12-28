-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- The intervention of a bulk find, drawing or photogrammetry model is its context's.
--
-- It is only typed on the context. The app and the web map work it out as the form is filled in; the
-- database makes sure of it, whichever phone or app version the record came from:
--   * a bulk find, drawing or model saved: its intervention is set from the context(s) it lists;
--   * a context's intervention or number changes: every record that lists it is brought into step.
-- Contexts in more than one intervention: left empty. No context listed, one not recorded yet, or one
-- with no intervention: what was sent is kept (a drawing of a whole slot is given its intervention by hand).
-- The same rule as contextIvn in js/shape-fields.js. Safe to run again.

-- The intervention the listed contexts give: null = they don't say (keep what's there), '' = more than one
create or replace function public.fw_ivn_from_contexts(p_project text, p_type text, p_data jsonb)
returns text language sql stable security definer set search_path = '' as $$
  with refs as (
    select distinct gis.fw_bare(x) as n
      from regexp_split_to_table(coalesce(case p_type when 'bulk' then p_data ->> 'context'
        when 'drawing' then p_data ->> 'contexts' when 'photomodel' then p_data ->> 'contexts' end, ''), '[\s,;]+') x
     where gis.fw_bare(x) <> ''),
  ivns as (
    select gis.fw_bare(c.data ->> 'intervention') as b, min(trim(c.data ->> 'intervention')) as v
      from public.fw_records c join refs on refs.n = gis.fw_bare(c.number::text)
     where c.project_id = p_project and c.type = 'context' and not c.deleted
       and coalesce(gis.fw_bare(c.data ->> 'intervention'), '') <> ''
     group by 1)
  select case count(*) when 0 then null when 1 then min(v) else '' end from ivns
$$;

-- A bulk find, drawing or model is saved
create or replace function public.fw_record_ivn()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  if new.deleted or new.type not in ('bulk', 'drawing', 'photomodel') then return new; end if;
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then return new; end if;
  v := public.fw_ivn_from_contexts(new.project_id, new.type, new.data);
  if v is not null and gis.fw_bare(v) is distinct from coalesce(gis.fw_bare(new.data ->> 'intervention'), '') then
    new.data := new.data || jsonb_build_object('intervention', v);
    new.updated_at := new.updated_at + interval '1 millisecond'; -- so the phone that sent it fetches it back
  end if;
  return new;
end $$;

-- A context's intervention or number changes. The records are stamped only a moment later than they
-- were, not with the time now: an edit waiting on a phone with no signal must still count as newer.
create or replace function public.fw_context_ivn()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r record; v text; was text; nos text[];
begin
  if tg_op = 'UPDATE' then
    if new.deleted = old.deleted and new.number is not distinct from old.number
       and new.data -> 'intervention' is not distinct from old.data -> 'intervention' then return null; end if;
    if not old.deleted then was := nullif(gis.fw_bare(old.data ->> 'intervention'), ''); end if;
    nos := array[gis.fw_bare(old.number::text)];
  end if;
  if new.deleted then return null; end if;
  nos := nos || gis.fw_bare(new.number::text);
  for r in
    select x.id, x.type, x.data from public.fw_records x
     where x.project_id = new.project_id and x.type in ('bulk', 'drawing', 'photomodel') and not x.deleted
       and exists (select 1 from regexp_split_to_table(coalesce(case x.type when 'bulk' then x.data ->> 'context' else x.data ->> 'contexts' end, ''), '[\s,;]+') t
                    where gis.fw_bare(t) = any (nos))
  loop
    v := public.fw_ivn_from_contexts(new.project_id, r.type, r.data);
    -- The context has none now: take off the one that came from it, but not one typed by hand
    if v is null and gis.fw_bare(r.data ->> 'intervention') = was then v := ''; end if;
    if v is not null and gis.fw_bare(v) is distinct from coalesce(gis.fw_bare(r.data ->> 'intervention'), '') then
      update public.fw_records set data = data || jsonb_build_object('intervention', v),
        updated_at = updated_at + interval '1 millisecond', updated_by = coalesce(new.updated_by, updated_by) where id = r.id;
    end if;
  end loop;
  return null;
end $$;

revoke all on function public.fw_ivn_from_contexts(text, text, jsonb), public.fw_record_ivn(), public.fw_context_ivn() from public, anon, authenticated;

drop trigger if exists fw_records_a_ivn on public.fw_records;
create trigger fw_records_a_ivn before insert or update on public.fw_records
  for each row execute function public.fw_record_ivn();
drop trigger if exists fw_records_context_ivn on public.fw_records;
create trigger fw_records_context_ivn after insert or update on public.fw_records
  for each row when (new.type = 'context') execute function public.fw_context_ivn();

-- Records already there that are out of step
update public.fw_records r set
  data = r.data || jsonb_build_object('intervention', public.fw_ivn_from_contexts(r.project_id, r.type, r.data)),
  updated_at = r.updated_at + interval '1 millisecond'
where r.type in ('bulk', 'drawing', 'photomodel') and not r.deleted
  and gis.fw_bare(public.fw_ivn_from_contexts(r.project_id, r.type, r.data)) is distinct from coalesce(gis.fw_bare(r.data ->> 'intervention'), '')
  and public.fw_ivn_from_contexts(r.project_id, r.type, r.data) is not null;
