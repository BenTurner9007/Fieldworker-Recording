-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- The base and top height of every context in every slot, so QGIS and ArcGIS Pro can draw each one as a
-- 3D block (gis.excavated_slots_linked: z_base, z_top, z_thickness, rel_base, rel_top, z_from, z_check).
--
-- How the heights are worked out, for each intervention:
--   * Order: the relationships on the context sheets. A fill belongs to the first cut beneath it, and sits on
--     top of the deposits it is above. A recut inside the slot starts from the top of what it cuts.
--   * Thickness: the context's depth. One fill with no depth gets what the others leave of the cut's depth.
--     A skeleton doesn't lift the fill above it: the fill lies around it.
--   * Height (m OD), from the first of these there is: the lowest 'Base of cut' level on the cut, a 'Top of
--     context' level on the cut, one on the highest fill that has one, or a level on another cut in the slot.
--   * rel_base and rel_top need no level: metres from the top of the slot (0), downwards negative.
-- Whatever was worked out or doesn't agree (by more than 5 cm) is said in z_check. Nothing is stored: it follows
-- the records and levels. Run before linked-views.sql, which joins it on. Safe to run again.

create or replace function gis.fw_slot_heights()
returns table (site text, ivn text, ctx text, z_base numeric, z_top numeric, z_thickness numeric,
  rel_base numeric, rel_top numeric, z_from text, z_check text)
language plpgsql stable security definer set search_path = '' as $fn$
#variable_conflict use_variable
declare
  tol constant numeric := 0.05;
  g record; e record;
  n int; i int; j int; c int; k int; hits int; hit int;
  above boolean[];                 -- above[(i-1)*n+j]: i lies directly on, fills or cuts j
  iscut boolean[]; isbody boolean[]; loose boolean[]; worked boolean[]; seen boolean[];
  cof int[];                       -- the cut each deposit belongs to (0 = none in this slot)
  th numeric[]; rb numeric[]; rt numeric[];   -- thickness; base and top above the bottom of its cut
  dep numeric; stack numeric; miss int; nb numeric; changed boolean; loops boolean;
  cd numeric[]; ctop numeric[]; cbase numeric[]; h numeric[]; missing int[]; guess boolean[];  -- by cut, 0 last (n+1)
  off numeric[]; src text[]; best int; anyoff numeric; anysrc text;
  notes text[]; v numeric; w numeric;
begin
  for g in
    with recs as (
      select distinct on (p.site_code, gis.fw_bare(r.number)) p.site_code as s, gis.fw_bare(r.number) as b, r.number as num,
             coalesce(r.data ->> 'contextType', '') as typ, gis.fw_bare(r.data ->> 'intervention') as i,
             case when trim(r.data ->> 'depth') ~ '^\d+(\.\d+)?$|^\.\d+$' then nullif(trim(r.data ->> 'depth')::numeric, 0) end as d,
             case when trim(r.data ->> 'levelTop') ~ '^-?\d+(\.\d+)?$' then trim(r.data ->> 'levelTop')::numeric end as lt,
             case when jsonb_typeof(r.data -> 'relationships') = 'array' then r.data -> 'relationships' else '[]'::jsonb end as rels
        from public.fw_records r join public.fw_projects p on p.id = r.project_id
       where r.type = 'context' and not r.deleted and not p.deleted and coalesce(gis.fw_bare(r.number), '') <> ''
       order by p.site_code, gis.fw_bare(r.number), r.updated_at desc),
    slots as (
      select distinct x.site_code as s, coalesce(gis.fw_bare(x.intervention_no::text), '') as i, coalesce(gis.fw_bare(x.context_no::text), '') as c
        from gis.excavated_slots x where x.site_code is not null),
    mem as ( -- a slot with no intervention number is worked out on its own context alone
      select sl.s, sl.i, r.b from slots sl join recs r on r.s = sl.s and r.i = sl.i where sl.i <> ''
      union
      select sl.s, case when sl.i = '' then '~' || sl.c else sl.i end, sl.c from slots sl join recs r on r.s = sl.s and r.b = sl.c where sl.c <> ''),
    lev as (
      select l.site_code as s, gis.fw_bare(l.context_no::text) as b,
             max(l.height) filter (where l.level_type = 'Top of context') as t, min(l.height) filter (where l.level_type = 'Base of cut') as lo
        from gis.levels l where nullif(trim(l.context_no::text), '') is not null group by 1, 2)
    select m.s, m.i, array_agg(m.b order by gis.fw_sort_no(r.num), m.b) as nums, array_agg(r.num order by gis.fw_sort_no(r.num), m.b) as names,
           array_agg(r.typ order by gis.fw_sort_no(r.num), m.b) as typs, array_agg(r.d order by gis.fw_sort_no(r.num), m.b) as deps,
           array_agg(coalesce(l.t::numeric, r.lt) order by gis.fw_sort_no(r.num), m.b) as tops,
           array_agg(l.lo::numeric order by gis.fw_sort_no(r.num), m.b) as lows,
           jsonb_agg(r.rels order by gis.fw_sort_no(r.num), m.b) as rels
      from mem m join recs r on r.s = m.s and r.b = m.b left join lev l on l.s = m.s and l.b = m.b
     group by m.s, m.i
  loop
    n := cardinality(g.nums);
    above := array_fill(false, array[n * n]);
    iscut := '{}'; isbody := '{}'; th := '{}';
    for i in 1 .. n loop
      iscut := iscut || (g.typs[i] = 'Cut'); isbody := isbody || (g.typs[i] = 'Skeleton');
      th := th || case when g.typs[i] = 'Cut' then null else g.deps[i] end;
      for e in select x.rel, gis.fw_bare(x.target) as t from jsonb_to_recordset(g.rels -> (i - 1)) as x(rel text, target text) loop
        j := array_position(g.nums, e.t);
        if j is null or j = i then continue; end if;
        if e.rel in ('above', 'cuts', 'fills') then above[(i - 1) * n + j] := true;
        elsif e.rel in ('below', 'cutBy', 'filledBy') then above[(j - 1) * n + i] := true; end if;
      end loop;
    end loop;

    -- Which cut each deposit is in: the first one met going down
    cof := array_fill(0, array[n]); loose := array_fill(false, array[n]); worked := loose;
    for i in 1 .. n loop
      if iscut[i] then continue; end if;
      seen := array_fill(false, array[n]); seen[i] := true;
      declare front int[] := array[i]; nxt int[]; begin
        while cardinality(front) > 0 and cof[i] = 0 loop
          nxt := '{}';
          foreach k in array front loop
            for j in 1 .. n loop
              if above[(k - 1) * n + j] and not seen[j] then
                seen[j] := true;
                if iscut[j] then if cof[i] = 0 then cof[i] := j; end if; else nxt := nxt || j; end if;
              end if;
            end loop;
          end loop;
          front := nxt;
        end loop;
      end;
    end loop;
    -- The slot has one cut, and nothing says what this deposit lies on: it is in that cut, order unknown
    hits := 0; hit := 0; k := 0;
    for i in 1 .. n loop if iscut[i] then hits := hits + 1; hit := i; elsif not isbody[i] then k := k + 1; end if; end loop;
    if hits = 1 then
      for i in 1 .. n loop
        if not iscut[i] and cof[i] = 0 and not above[(hit - 1) * n + i]
           and not exists (select 1 from generate_series(1, n) x where above[(i - 1) * n + x]) then
          cof[i] := hit; loose[i] := k > 1 and not isbody[i] and not exists (select 1 from generate_series(1, n) x where above[(x - 1) * n + i]);
        end if;
      end loop;
    end if;

    -- Stack the deposits in each cut. First with gaps as nothing, to see what one missing depth must be; then for good.
    loops := false;
    for k in 1 .. 2 loop
      rb := array_fill(0::numeric, array[n]);
      rt := '{}'; for i in 1 .. n loop rt := rt || case when k = 1 then coalesce(th[i], 0) else th[i] end; end loop;
      for c in 1 .. n + 1 loop
        changed := false;
        for i in 1 .. n loop
          if iscut[i] then continue; end if;
          nb := 0;
          for j in 1 .. n loop
            if above[(i - 1) * n + j] and not iscut[j] and cof[j] = cof[i] then
              nb := case when nb is null then null when isbody[j] then case when rb[j] is null then null else greatest(nb, rb[j]) end
                         when rt[j] is null then null else greatest(nb, rt[j]) end;
            end if;
          end loop;
          if nb is distinct from rb[i] then
            changed := true; rb[i] := nb; rt[i] := nb + case when k = 1 then coalesce(th[i], 0) else th[i] end;
          end if;
        end loop;
        exit when not changed;
      end loop;
      loops := loops or changed;
      h := array_fill(null::numeric, array[n + 1]); missing := array_fill(0, array[n + 1]);
      for i in 1 .. n loop
        if iscut[i] then continue; end if;
        c := case when cof[i] = 0 then n + 1 else cof[i] end;
        h[c] := greatest(h[c], rt[i]);
        if th[i] is null and not isbody[i] then missing[c] := missing[c] + 1; end if;
      end loop;
      if k = 1 then
        for i in 1 .. n loop
          c := cof[i];
          if not iscut[i] and not isbody[i] and th[i] is null and c > 0 and missing[c] = 1 and g.deps[c] - coalesce(h[c], 0) > 0.005 then
            th[i] := g.deps[c] - coalesce(h[c], 0); worked[i] := true;
          end if;
        end loop;
      end if;
    end loop;

    -- Each cut's depth, and its top and base from the top of the slot
    cd := array_fill(null::numeric, array[n + 1]); guess := array_fill(false, array[n + 1]);
    for c in 1 .. n + 1 loop
      if c <= n and not iscut[c] then continue; end if;
      if c <= n then cd[c] := g.deps[c]; end if;
      if cd[c] is null and missing[c] = 0 then cd[c] := h[c]; guess[c] := c <= n and h[c] is not null; end if;
    end loop;
    ctop := array_fill(0::numeric, array[n + 1]);
    for k in 1 .. n loop -- a recut can be into a recut
      changed := false;
      for c in 1 .. n loop
        if not iscut[c] then continue; end if;
        v := null;
        for j in 1 .. n loop
          if above[(c - 1) * n + j] then
            i := case when cof[j] = 0 then n + 1 else cof[j] end;
            v := greatest(v, case when iscut[j] then ctop[j] else ctop[i] - cd[i] + rt[j] end);
          end if;
        end loop;
        if coalesce(v, 0) is distinct from ctop[c] then ctop[c] := coalesce(v, 0); changed := true; end if;
      end loop;
      exit when not changed;
    end loop;
    loops := loops or (changed and n > 1);
    cbase := '{}'; for c in 1 .. n + 1 loop cbase := cbase || (ctop[c] - cd[c]); end loop;

    -- From "below the top of the slot" to m OD
    off := array_fill(null::numeric, array[n + 1]); src := array_fill(null::text, array[n + 1]); anyoff := null; anysrc := null;
    for c in 1 .. n + 1 loop
      if cbase[c] is null then continue; end if;
      if c <= n and g.lows[c] is not null then off[c] := g.lows[c] - cbase[c]; src[c] := 'Level on the base of ' || g.names[c];
      elsif c <= n and g.tops[c] is not null then off[c] := g.tops[c] - ctop[c]; src[c] := 'Level on the top of ' || g.names[c];
      else
        best := null;
        for i in 1 .. n loop
          if not iscut[i] and (cof[i] = c or (cof[i] = 0 and c = n + 1)) and g.tops[i] is not null and rt[i] is not null
             and (best is null or rt[i] > rt[best]) then best := i; end if;
        end loop;
        if best is not null then off[c] := g.tops[best] - cbase[c] - rt[best]; src[c] := 'Level on the top of ' || g.names[best]; end if;
      end if;
      if anyoff is null and off[c] is not null then anyoff := off[c]; anysrc := src[c]; end if;
    end loop;

    for i in 1 .. n loop
      c := case when iscut[i] then i when cof[i] = 0 then n + 1 else cof[i] end;
      site := g.s; ivn := g.i; ctx := g.nums[i]; notes := '{}';
      if loops then
        z_base := null; z_top := null; z_thickness := null; rel_base := null; rel_top := null; z_from := null;
        z_check := 'The relationships go round in a circle: check the matrix';
        return next; continue;
      end if;
      if iscut[i] then rel_base := cbase[i]; rel_top := case when cbase[i] is null then null else ctop[i] end;
      else rel_base := cbase[c] + rb[i]; rel_top := cbase[c] + rt[i]; end if;
      if rel_top is null then rel_base := null; end if; -- no thickness, no block
      z_thickness := round(rel_top - rel_base, 2);
      z_base := round(rel_base + coalesce(off[c], anyoff), 2); z_top := round(rel_top + coalesce(off[c], anyoff), 2);
      rel_base := round(rel_base, 2); rel_top := round(rel_top, 2);
      z_from := case when rel_top is null then null else coalesce(src[c], anysrc, 'No level: use rel_base and rel_top') end;

      if iscut[i] and guess[i] then notes := notes || format('No depth recorded: taken from its fills (%s m)', round(cd[i], 2)); 
      elsif worked[i] then notes := notes || format('No depth recorded: worked out from the cut (%s m)', round(th[i], 2));
      elsif g.deps[i] is null then notes := notes || 'No depth recorded'::text;
      elsif rel_top is null then notes := notes || 'A depth is missing below it or on its cut'::text; end if;
      if loose[i] then notes := notes || 'Not linked to the other fills: its place in the order isn''t known'::text; end if;
      if c <= n and g.deps[c] is not null and h[c] is not null and missing[c] = 0 and abs(h[c] - g.deps[c]) > tol
         and not exists (select 1 from generate_series(1, n) x where loose[x] and cof[x] = c) then
        notes := notes || format('The fills add up to %s m but cut %s is %s m deep', round(h[c], 2), g.names[c], round(g.deps[c], 2));
      end if;
      if c <= n and g.lows[c] is not null then -- levels at both ends: do they agree with the depths?
        best := null;
        for j in 1 .. n loop
          if not iscut[j] and cof[j] = c and g.tops[j] is not null and rt[j] is not null and (best is null or rt[j] > rt[best]) then best := j; end if;
        end loop;
        if best is not null then
          v := g.tops[best] - g.lows[c]; w := rt[best];
          if abs(v - w) > tol then notes := notes || format('The levels make it %s m from the base of %s to the top of %s, the depths %s m', round(v, 2), g.names[c], g.names[best], round(w, 2)); end if;
        end if;
      end if;
      if not iscut[i] then
        for j in 1 .. n loop
          if iscut[j] and above[(j - 1) * n + i] then notes := notes || format('Cut by %s in the same slot: the blocks overlap', g.names[j]); end if;
        end loop;
      end if;
      z_check := nullif(array_to_string(notes, '. '), '');
      return next;
    end loop;
  end loop;
end
$fn$;
comment on function gis.fw_slot_heights() is 'Base and top height of every context in every excavated slot, from its depth, relationships and levels. Joined onto gis.excavated_slots_linked.';
revoke all on function gis.fw_slot_heights() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'qfield_editor') then grant execute on function gis.fw_slot_heights() to qfield_editor; end if;
end $$;

-- The same heights for the web map's "Slots in 3D" (js/slots3d.js): one project's, for the team and for the
-- project's own clients (as fw_portal_site in webgis.sql, so run after that).
create or replace function public.fw_slot_heights(p_project text)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare
  code text := (select p.site_code from public.fw_projects p where p.id = p_project and not p.deleted);
begin
  if code is null or not (public.fw_is_member()
      or exists (select 1 from public.fw_clients c where c.project_id = p_project and c.email = lower(auth.jwt() ->> 'email'))) then
    raise exception 'You don''t have access to this project' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(h) - 'site'), '[]'::jsonb) from gis.fw_slot_heights() h where h.site = code);
end
$fn$;
comment on function public.fw_slot_heights(text) is 'Base and top height of every context in a project''s excavated slots, for the web map''s 3D view.';
revoke all on function public.fw_slot_heights(text) from public, anon;
grant execute on function public.fw_slot_heights(text) to authenticated;
