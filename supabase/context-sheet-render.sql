-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- context-sheet-render.sql: the database draws the context sheet and the Harris
-- matrix, so QGIS only has to show them. Works in QGIS 3.30+ and QGIS 4, which
-- has no web browser engine for forms or print layouts:
--   gis.fw_context_sheet_rich(context)  the paper-style sheet as simple HTML
--        (tables, no script) for a Text widget on the QGIS form: the
--        context_sheet column of context_labels_linked and excavated_slots_linked
--   gis.fw_matrix_svg(contexts, info)   a Harris matrix as SVG, laid out with the
--        same rules as the app's matrix (js/matrix.js). info adds the intervention's
--        frame and title, and the spot dates
--   gis.fw_matrix_info(project)         those dates (as js/dating.js works them out, or the saved
--        modelled dates in their place: modelled-dates.sql),
--        the context types and the intervention names of one site
--   gis.fw_matrix_for(svg, context_no)  that matrix with one context's box in black,
--        as a 'base64:' picture source: the context_matrix_svg column of gis.context_sheets
-- Run before linked-views.sql and context-sheets.sql (both use these when present).

create or replace function gis.fw_h(v text) returns text
language sql immutable as $$
  select replace(replace(replace(replace(coalesce(v, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;')
$$;

-- Context numbers sort as numbers where they are numbers (1002 before 10001)
create or replace function gis.fw_num_key(v text) returns numeric
language sql immutable as $$
  select case when v ~ '^\s*-?\d{1,30}(\.\d{1,30})?\s*$' then trim(v)::numeric end
$$;

-- ---- The paper-style sheet (QGIS form, Text widget) ----------------------------
-- c = one row of the app's contexts view as JSON (to_jsonb), or null when the shape
-- names a context the app has not recorded. Plain HTML tables only: QGIS shows it
-- with Qt's rich text, which has no CSS layout, script or rounded corners.
create or replace function gis.fw_context_sheet_rich(c jsonb, no text default null) returns text
language plpgsql immutable as $fn$
declare
  t text; typ text; num text; hex text; n text; upd text; at text;
  bd constant text := 'border:1px solid #111;';
begin
  num := coalesce(c ->> 'number', no, '');
  if c is null then
    return '<table width="100%" cellpadding="8" style="background-color:#fff4dc;color:#6b4600"><tr><td>No app record for context '
      || gis.fw_h(num) || ' yet. Record it in the app and it will appear here after the next sync.</td></tr></table>';
  end if;
  typ := coalesce(c ->> 'context_type', '');

  t := '<table width="100%" cellspacing="0" cellpadding="4" style="border-collapse:collapse;border:2px solid #111;background-color:#fff;color:#111;font-family:Arial,Helvetica,sans-serif;font-size:9pt">';
  t := t || '<tr><td colspan="4" bgcolor="#111" style="color:#fff;' || bd || '"><b style="font-size:11pt">CONTEXT RECORD SHEET</b><br>'
         || '<span style="color:#ccc;font-size:7pt">OpenTrowel · from the app record, read only</span></td>'
         || gis.fw_sheet_cell('Site code', c ->> 'site_code', 1)
         || '<td style="' || bd || '"><span style="color:#555;font-size:6.5pt"><b>CONTEXT NO.</b></span><br><b style="font-size:18pt">'
         || gis.fw_h(case when num = '' then '' when typ = 'Cut' then '[' || num || ']' else '(' || num || ')' end) || '</b></td></tr>';
  t := t || '<tr>' || gis.fw_sheet_cell('Trench', c ->> 'trench', 1) || gis.fw_sheet_cell('Area', c ->> 'area', 1)
         || gis.fw_sheet_cell('Intervention', c ->> 'intervention', 1) || gis.fw_sheet_cell('Feature', c ->> 'feature', 1)
         || gis.fw_sheet_cell('Context type', gis.fw_sheet_ticks(array['Cut','Fill','Layer','Deposit','Masonry','Timber','Skeleton','Other'], typ), 2, true) || '</tr>';

  if typ in ('Fill', 'Layer', 'Deposit') then
    hex := coalesce(c ->> 'munsell_hex', '');
    t := t || gis.fw_sheet_sec('Deposit')
           || '<tr>' || gis.fw_sheet_cell('Colour', c ->> 'colour', 2)
           || gis.fw_sheet_cell('Munsell', case when hex ~ '^#[0-9A-Fa-f]{6}$' then '<span style="background-color:' || hex || ';color:' || hex || '">&#9608;&#9608;</span> ' else '' end
                || coalesce(nullif(gis.fw_h(c ->> 'munsell'), ''), '&ndash;'), 2, true)
           || gis.fw_sheet_cell('Second colour / mottles', c ->> 'munsell_2', 2) || '</tr>'
           || '<tr>' || gis.fw_sheet_cell('Composition', c ->> 'composition', 3) || gis.fw_sheet_cell('Compaction', c ->> 'compaction', 3) || '</tr>'
           || '<tr>' || gis.fw_sheet_cell('Inclusions', c ->> 'inclusions', 6) || '</tr>';
  elsif typ = 'Cut' then
    t := t || gis.fw_sheet_sec('Cut')
           || '<tr>' || gis.fw_sheet_cell('Shape in plan', c ->> 'shape_plan', 2) || gis.fw_sheet_cell('Sides', c ->> 'sides', 2) || gis.fw_sheet_cell('Base', c ->> 'base_shape', 2) || '</tr>'
           || '<tr>' || gis.fw_sheet_cell('Break of slope (top)', c ->> 'break_top', 2) || gis.fw_sheet_cell('Break of slope (base)', c ->> 'break_base', 2)
           || gis.fw_sheet_cell('Orientation', c ->> 'orientation', 2) || '</tr>';
  elsif typ = 'Masonry' then
    t := t || gis.fw_sheet_sec('Masonry')
           || '<tr>' || gis.fw_sheet_cell('Materials', c ->> 'materials', 2) || gis.fw_sheet_cell('Bond / coursing', c ->> 'bond', 2)
           || gis.fw_sheet_cell('Bonding material', c ->> 'bonding', 2) || '</tr>';
  elsif typ = 'Skeleton' then
    n := c ->> 'bones_count';
    t := t || gis.fw_sheet_sec('Skeleton')
           || '<tr>' || gis.fw_sheet_cell('Body position', c ->> 'body_position', 2) || gis.fw_sheet_cell('Head at', c ->> 'head_at', 1)
           || gis.fw_sheet_cell('Age (field estimate)', c ->> 'age_group', 1) || gis.fw_sheet_cell('Completeness', c ->> 'skel_completeness', 1)
           || gis.fw_sheet_cell('Preservation', c ->> 'skel_preservation', 1) || '</tr>'
           || '<tr>' || gis.fw_sheet_cell('Arms', c ->> 'arms', 3) || gis.fw_sheet_cell('Legs', c ->> 'legs', 3) || '</tr>'
           || '<tr>' || gis.fw_sheet_cell('Bones present' || coalesce(' (' || n || ' of 33 parts)', ''), c ->> 'bones_present', 6) || '</tr>'
           || '<tr>' || gis.fw_sheet_cell('Coffin / shroud evidence', c ->> 'burial_evidence', 6) || '</tr>';
  end if;

  t := t || gis.fw_sheet_sec('Dimensions')
         || '<tr>' || gis.fw_sheet_cell('Length (m)', c ->> 'length_m', 1) || gis.fw_sheet_cell('Width / diam. (m)', c ->> 'width', 1)
         || gis.fw_sheet_cell('Depth / thick. (m)', c ->> 'depth', 1) || gis.fw_sheet_cell('Level top (m OD)', c ->> 'level_top', 1)
         || gis.fw_sheet_cell('Method', c ->> 'excavation_method', 2) || '</tr>'
         || gis.fw_sheet_sec('Stratigraphic relationships')
         || '<tr>' || gis.fw_sheet_cell('', gis.fw_sheet_lines(c ->> 'relationships'), 6, true) || '</tr>'
         || gis.fw_sheet_sec('Description')
         || '<tr>' || gis.fw_sheet_cell('', c ->> 'description', 6) || '</tr>'
         || gis.fw_sheet_sec('Interpretation')
         || '<tr>' || gis.fw_sheet_cell('Interpretation', c ->> 'interpretation', 4)
         || gis.fw_sheet_cell('Confidence', gis.fw_sheet_ticks(array['Certain','Probable','Possible'], coalesce(c ->> 'confidence', '')), 2, true) || '</tr>'
         || '<tr>' || gis.fw_sheet_cell('Why? (the evidence)', c ->> 'confidence_basis', 3) || gis.fw_sheet_cell('What would change it?', c ->> 'reflection', 3) || '</tr>'
         || '<tr>' || gis.fw_sheet_cell('Dating evidence', c ->> 'dating_evidence', 6) || '</tr>';
  if coalesce(c ->> 'modelled_date', '') <> '' then -- the Bayesian dates, once saved (modelled-dates.sql)
    t := t || '<tr>' || gis.fw_sheet_cell('Modelled date (68%)', c ->> 'modelled_date', 2) || gis.fw_sheet_cell('Outer range (95%)', c ->> 'modelled_range', 2)
           || gis.fw_sheet_cell('Model', concat_ws('. ', c ->> 'modelled_basis', c ->> 'modelled_status'), 2) || '</tr>';
  end if;
  if coalesce(c ->> 'interpretation_history', '') <> '' then
    t := t || '<tr>' || gis.fw_sheet_cell('Earlier interpretations', gis.fw_sheet_lines(c ->> 'interpretation_history'), 6, true) || '</tr>';
  end if;
  t := t || gis.fw_sheet_sec('Finds & samples')
         || '<tr>' || gis.fw_sheet_cell('Small finds', gis.fw_sheet_lines(c ->> 'small_finds'), 2, true)
         || gis.fw_sheet_cell('Bulk finds', gis.fw_sheet_lines(c ->> 'bulk_finds'), 2, true)
         || gis.fw_sheet_cell('Samples', gis.fw_sheet_lines(c ->> 'samples'), 2, true) || '</tr>'
         || '<tr>' || gis.fw_sheet_cell('Notes', c ->> 'notes', 6) || '</tr>'
         || '<tr>' || gis.fw_sheet_cell('Recorded by', c ->> 'recorder', 3)
         || gis.fw_sheet_cell('Date recorded', to_char((c ->> 'record_date')::date, 'DD/MM/YYYY'), 3) || '</tr>';
  upd := nullif(c ->> 'updated_by', '');
  at := to_char((c ->> 'updated_at')::timestamptz at time zone 'Europe/London', 'DD/MM/YYYY HH24:MI');
  if upd is not null or at is not null then
    t := t || '<tr><td colspan="6" style="' || bd || 'color:#555;font-size:7pt">Last edited in the app' || coalesce(' by ' || gis.fw_h(upd), '')
           || coalesce(' on ' || at, '') || '. Edit the record in the app, not here.</td></tr>';
  end if;
  return t || '</table>';
end
$fn$;

create or replace function gis.fw_sheet_cell(label text, val text, span int, is_html boolean default false) returns text
language sql immutable as $$
  select '<td' || case when span > 1 then ' colspan="' || span || '"' else '' end || ' style="border:1px solid #111" valign="top">'
    || case when coalesce(label, '') = '' then '' else '<span style="color:#555;font-size:6.5pt"><b>' || gis.fw_h(upper(label)) || '</b></span><br>' end
    || '<span style="color:#14306e">'
    || case when coalesce(val, '') = '' then '<span style="color:#b0b4bb">&ndash;</span>'
            when is_html then val else replace(gis.fw_h(val), E'\n', '<br>') end
    || '</span></td>'
$$;

create or replace function gis.fw_sheet_sec(title text, is_html boolean default false) returns text
language sql immutable as $$
  select '<tr><td colspan="6" bgcolor="#e9ebef" style="border:1px solid #111;font-size:7pt"><b>'
    || case when is_html then title else gis.fw_h(upper(title)) end || '</b></td></tr>'
$$;

-- "■ Cut  □ Fill  □ Layer…": the paper sheet's tick boxes
create or replace function gis.fw_sheet_ticks(opts text[], val text) returns text
language sql immutable as $$
  select string_agg(case when lower(o) = lower(coalesce(val, '')) then '<b>&#9632;&nbsp;' || gis.fw_h(o) || '</b>'
                         else '<span style="color:#555">&#9633;&nbsp;' || gis.fw_h(o) || '</span>' end, ' ' order by i)
  from unnest(opts) with ordinality u(o, i)
$$;

-- "a; b; c" → one per line
create or replace function gis.fw_sheet_lines(v text) returns text
language sql immutable as $$
  select case when coalesce(v, '') = '' then '' else array_to_string(array(select gis.fw_h(x) from regexp_split_to_table(v, '\s*;\s*') x), '<br>') end
$$;

-- ---- The Harris matrix (SVG) ------------------------------------------------------
-- ctxs = [[number, type, relationships], …], relationships as the app stores them
-- ([{rel, target, certainty}]). Returns an SVG with {{F …}} {{T …}} {{O …}} colour
-- tokens on each box, filled in by gis.fw_matrix_for() for the context being printed.
-- A warning sign, drawn (not every machine has the character), its foot at y
create or replace function gis.fw_matrix_warn(x numeric, y numeric, colour text) returns text
language sql immutable set search_path = pg_catalog, public, gis, extensions as $$
  select '<path d="M' || round(x + 5.5, 1) || ' ' || round(y - 9, 1) || 'L' || round(x + 11, 1) || ' ' || round(y + 0.5, 1) || 'H' || round(x, 1) || 'Z" fill="none" stroke="' || colour || '" stroke-width="1.2" stroke-linejoin="round"/>'
    || '<path d="M' || round(x + 5.5, 1) || ' ' || round(y - 6, 1) || 'V' || round(y - 2.8, 1) || 'M' || round(x + 5.5, 1) || ' ' || round(y - 1.8, 1) || 'V' || round(y - 0.8, 1) || '" fill="none" stroke="' || colour || '" stroke-width="1.2"/>'
$$;

create or replace function gis.fw_matrix_note(msg text) returns text
language sql immutable as $$
  select '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="260" viewBox="0 0 420 260">'
    || '<text x="210" y="130" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="15" fill="#555">'
    || gis.fw_h(msg) || '</text></svg>'
$$;

-- info (or null): { lane, types: {no: type}, dates: {no: [[period, start, end] …]}, old: {no: [period …]},
--   lanes: {bare intervention no: {t: title, s: feature type}} }. lane = the intervention these contexts
--   are in: they get a titled frame, with contexts from outside it standing outside the frame.
create or replace function gis.fw_matrix_svg(ctxs jsonb, info jsonb) returns text
language plpgsql immutable set search_path = pg_catalog, public, gis, extensions as $fn$
#variable_conflict use_column
declare
  sep constant text := chr(31);
  ch constant numeric := 8.4; pad constant numeric := 9; bh constant numeric := 26;
  gapx constant numeric := 14; gapy numeric := 18; m constant numeric := 6;
  bhs numeric := 26; framed boolean; lane jsonb; head numeric := 0; inw numeric := 0; outw numeric := 0; inx numeric; ow numeric; iw numeric; n_in int;
  fr1 int; fr2 int; ftop numeric; fbot numeric; ty numeric; spot text; olds text[]; oldt text; flagged boolean := false; datew numeric; fx numeric; my numeric;
  known text[]; types jsonb; rep jsonb; groups jsonb;
  ea text[]; eb text[]; ecert boolean[];
  clos jsonb; has_loop boolean;
  la text[] := '{}'; lb text[] := '{}'; lunsure boolean[] := '{}';
  linked text[]; isolated text[];
  dep jsonb; changed boolean; x text; i int; j int; r int; k int; nm text;
  lv jsonb; nrows int; vias jsonb := '[]'; down jsonb := '{}'; up jsonb := '{}'; prev text; w text;
  pos jsonb; pass int; nb jsonb; row_new jsonb; ord int[];
  box jsonb := '{}'; rw numeric[]; maxw numeric := 0; bw numeric; bx numeric; parts text[]; lab text;
  svg text := ''; d text; y numeric; ym numeric; sx numeric; stp jsonb; mine_tok text; tx numeric; outside boolean;
  cw numeric; chh numeric; ox numeric; oy numeric; iso_text text := '';
begin
  if ctxs is null or jsonb_typeof(ctxs) <> 'array' or jsonb_array_length(ctxs) = 0 then
    return gis.fw_matrix_note('No context to draw.');
  end if;
  select array_agg(e ->> 0), jsonb_object_agg(e ->> 0, coalesce(e ->> 1, '')) into known, types from jsonb_array_elements(ctxs) e;
  types := coalesce(info -> 'types', '{}'::jsonb) || types; -- contexts from outside: [cut] or (deposit) too
  lane := case when coalesce(info ->> 'lane', '') <> '' then coalesce(info -> 'lanes' -> (info ->> 'lane'), jsonb_build_object('t', 'Int. ' || (info ->> 'lane'))) end;
  framed := lane is not null;

  -- "Same as": one box for the whole group, named by its lowest number
  with recursive rels as (
    select e ->> 0 as me, trim(r ->> 'target') as t, r ->> 'rel' as rel
    from jsonb_array_elements(ctxs) e, jsonb_array_elements(coalesce(e -> 2, '[]')) r
    where coalesce(trim(r ->> 'target'), '') <> ''),
  und(a, b) as (select me, t from rels where rel = 'sameAs' union select t, me from rels where rel = 'sameAs'),
  allnodes(n) as (select unnest(known) union select t from rels),
  reach(n, o) as (select n, n from allnodes union select reach.n, und.b from reach join und on und.a = reach.o)
  select jsonb_object_agg(n, rr) into rep
  from (select n, (array_agg(o order by gis.fw_num_key(o) nulls last, o))[1] as rr from reach group by n) q;
  select jsonb_object_agg(rr, mem) into groups
  from (select rr, jsonb_agg(n order by gis.fw_num_key(n) nulls last, n) as mem
        from (select key as n, value #>> '{}' as rr from jsonb_each(rep)) q group by rr) q2;

  -- Later → earlier links between boxes; dashed when every relationship behind one is probable/possible
  select array_agg(a order by o), array_agg(b order by o), array_agg(c order by o) into ea, eb, ecert
  from (select rep ->> later as a, rep ->> earlier as b, bool_or(coalesce(cert, '') = '') as c, min(o) as o
        from (select case when rel in ('above', 'cuts', 'fills') then me else t end as later,
                     case when rel in ('above', 'cuts', 'fills') then t else me end as earlier, cert, o
              from (select e ->> 0 as me, trim(r ->> 'target') as t, r ->> 'rel' as rel, r ->> 'certainty' as cert, eo * 10000 + ro as o
                    from jsonb_array_elements(ctxs) with ordinality e(e, eo),
                         jsonb_array_elements(coalesce(e -> 2, '[]')) with ordinality r(r, ro)) q
              where coalesce(t, '') <> '' and rel in ('above', 'cuts', 'fills', 'below', 'cutBy', 'filledBy')) q2
        where rep ->> later <> rep ->> earlier
        group by 1, 2) q3;
  if ea is null then return gis.fw_matrix_note('No stratigraphic relationships recorded yet.'); end if;

  -- Everything each box comes before (a loop makes a matrix impossible)
  with recursive e(a, b) as (select * from unnest(ea, eb)),
  cl(a, b) as (select a, b from e union select cl.a, e.b from cl join e on e.a = cl.b)
  select jsonb_object_agg(a || sep || b, true), bool_or(a = b) into clos, has_loop from cl;
  if has_loop then return gis.fw_matrix_note('The relationships loop, so no matrix can be drawn. Check them in the app.'); end if;

  -- Only direct links: drop a→b when b also lies below another of a's children
  for i in 1 .. array_length(ea, 1) loop
    if not exists (select 1 from unnest(ea, eb) u(a, b) where u.a = ea[i] and u.b <> eb[i] and clos ? (u.b || sep || eb[i])) then
      la := la || ea[i]; lb := lb || eb[i]; lunsure := lunsure || (not ecert[i]);
    end if;
  end loop;
  select array_agg(distinct v) into linked from unnest(ea || eb) v;
  select array_agg(v order by gis.fw_num_key(v) nulls last, v) into isolated
  from (select distinct rep ->> k2 as v from unnest(known) k2) q where not v = any(linked);

  -- Row = longest chain of later boxes above it…
  select jsonb_object_agg(v, 0) into dep from unnest(linked) v;
  loop
    changed := false;
    for i in 1 .. array_length(ea, 1) loop
      if (dep ->> eb[i])::int < (dep ->> ea[i])::int + 1 then
        dep := jsonb_set(dep, array[eb[i]], to_jsonb((dep ->> ea[i])::int + 1)); changed := true;
      end if;
    end loop;
    exit when not changed;
  end loop;
  -- …then each box sits just above the highest thing it seals
  for nm in select v from unnest(linked) v order by (dep ->> v)::int desc loop
    select min((dep ->> b)::int) - 1 into r from unnest(la, lb) u(a, b) where u.a = nm;
    if r is not null then dep := jsonb_set(dep, array[nm], to_jsonb(r)); end if;
  end loop;
  select jsonb_object_agg(v, rk - 1) into dep
  from (select key as v, dense_rank() over (order by value::int) as rk from jsonb_each(dep)) q;
  select max(value::int) + 1 into nrows from jsonb_each(dep);
  select jsonb_agg(coalesce(rowv, '[]'::jsonb) order by g) into lv
  from generate_series(0, nrows - 1) g
  left join lateral (select jsonb_agg(key order by gis.fw_num_key(key) nulls last, key) as rowv from jsonb_each(dep) where value::int = g) q on true;

  -- A link that skips rows gets a waypoint in each row it passes
  for i in 1 .. array_length(la, 1) loop
    prev := la[i]; w := null;
    vias := vias || jsonb_build_array('[]'::jsonb);
    for r in (dep ->> la[i])::int + 1 .. (dep ->> lb[i])::int - 1 loop
      w := '~' || i || '~' || r;
      lv := jsonb_set(lv, array[r::text], (lv -> r) || to_jsonb(w));
      vias := jsonb_set(vias, array[(i - 1)::text], (vias -> (i - 1)) || to_jsonb(w));
      down := jsonb_set(down, array[prev], coalesce(down -> prev, '[]') || to_jsonb(w));
      up := jsonb_set(up, array[w], coalesce(up -> w, '[]') || to_jsonb(prev));
      prev := w;
    end loop;
    down := jsonb_set(down, array[prev], coalesce(down -> prev, '[]') || to_jsonb(lb[i]));
    up := jsonb_set(up, array[lb[i]], coalesce(up -> lb[i], '[]') || to_jsonb(prev));
  end loop;

  -- Order each row by the average position of its neighbours, to keep lines short and uncrossed
  for pass in 0 .. 8 loop
    select jsonb_object_agg(v, (i2 - 1 + 0.5) / jsonb_array_length(rowv)) into pos
    from jsonb_array_elements(lv) with ordinality rr(rowv, ri), jsonb_array_elements_text(rowv) with ordinality e(v, i2);
    exit when pass = 8;
    nb := case when pass % 2 = 0 then up else down end;
    for r in select g from generate_series(1, nrows - 1) g loop
      k := case when pass % 2 = 0 then r else nrows - 1 - r end;
      select jsonb_agg(v order by coalesce((select avg((pos ->> p)::float8) from jsonb_array_elements_text(nb -> v) p), (pos ->> v)::float8),
                       gis.fw_num_key(v) nulls last, v) into row_new
      from jsonb_array_elements_text(lv -> k) v;
      lv := jsonb_set(lv, array[k::text], row_new);
      select jsonb_object_agg(v, (i2 - 1 + 0.5) / jsonb_array_length(rowv)) into pos
      from jsonb_array_elements(lv) with ordinality rr(rowv, ri), jsonb_array_elements_text(rowv) with ordinality e(v, i2);
    end loop;
  end loop;

  -- Box sizes and places: rows centred under each other
  rw := '{}';
  for r in 0 .. nrows - 1 loop
    bw := 0;
    for x in select jsonb_array_elements_text(lv -> r) loop
      if left(x, 1) = '~' then
        box := box || jsonb_build_object(x, jsonb_build_object('w', 4));
      else
        select array_agg(p) into parts from jsonb_array_elements_text(coalesce(groups -> x, jsonb_build_array(x))) p;
        select sum(length(case when types ->> p = 'Cut' then '[' || p || ']' else '(' || p || ')' end) * ch) + (count(*) - 1) * 3 * ch
          into cw from unnest(parts) p;
        -- under the numbers: the spot date (latest find period), and the periods that look redeposited
        select array_agg(l order by o) into olds from (select l, min(po * 100 + lo) as o from unnest(parts) with ordinality p(p, po), jsonb_array_elements_text(info -> 'old' -> p) with ordinality l(l, lo) group by l) q;
        select l ->> 0 into spot from unnest(parts) p, jsonb_array_elements(info -> 'dates' -> p) l order by (l ->> 1)::int desc, (l ->> 2)::int limit 1;
        if info ? 'model' then -- saved modelled dates take the spot date's place
          select min(info -> 'model' ->> p) into spot from unnest(parts) p;
        elsif spot = any(olds) then spot := null; end if;
        oldt := olds[1] || case when array_length(olds, 1) > 1 then ' +' || (array_length(olds, 1) - 1) else '' end;
        datew := coalesce(length(spot) * 6.2, 0) + coalesce(length(oldt) * 6.2 + 14, 0) + case when spot is not null and oldt is not null then 7 else 0 end;
        if datew > 0 then bhs := 41; end if;
        if oldt is not null then flagged := true; end if;
        box := box || jsonb_build_object(x, jsonb_strip_nulls(jsonb_build_object('w', pad * 2 + greatest(cw, datew), 'nw', cw, 'dw', datew,
          'h', case when datew > 0 then 41 else bh end, 'parts', to_jsonb(parts), 'out', not (parts && known), 'spot', spot, 'old', oldt)));
      end if;
      bw := bw + (box -> x ->> 'w')::numeric + gapx;
    end loop;
    rw := rw || (bw - gapx);
    maxw := greatest(maxw, bw - gapx);
  end loop;
  if framed then
    -- The intervention's own boxes (and the lines through them) in the frame; outside contexts that share
    -- a row with it to the right of the frame; rows of nothing but outside contexts centred over it
    for r in 0 .. nrows - 1 loop
      select coalesce(sum(w1) filter (where not o), 0) + greatest(count(*) filter (where not o) - 1, 0) * gapx, coalesce(sum(w1) filter (where o), 0) + count(*) filter (where o) * gapx, count(*) filter (where not o)
        into iw, ow, n_in
        from (select (box -> v ->> 'w')::numeric as w1, coalesce((box -> v ->> 'out')::boolean, false) as o from jsonb_array_elements_text(lv -> r) v) q;
      if n_in > 0 then inw := greatest(inw, iw); outw := greatest(outw, ow); else inw := greatest(inw, ow - gapx); end if;
      if exists (select 1 from jsonb_array_elements_text(lv -> r) v where not (v like '~%') and not (box -> v ->> 'out')::boolean) then fr1 := coalesce(fr1, r); fr2 := r; end if;
    end loop;
    head := 34; inw := greatest(inw, length(lane ->> 't') * 15, length(coalesce(lane ->> 's', '')) * 11.5); -- wide enough for the title to sit beside a line down the middle
    inx := m + 8; maxw := inw + 16 + outw; gapy := 22;
  end if;
  ty := m;
  for r in 0 .. nrows - 1 loop
    my := ty - gapy / 2; -- lines into this row run across here (above the frame's title)
    if framed then
      if r = fr1 then ftop := ty; ty := ty + head; end if;
      select coalesce(sum(w1) filter (where not o), 0) + greatest(count(*) filter (where not o) - 1, 0) * gapx, coalesce(sum(w1) filter (where o), 0) + greatest(count(*) filter (where o) - 1, 0) * gapx, count(*) filter (where not o)
        into iw, ow, n_in
        from (select (box -> v ->> 'w')::numeric as w1, coalesce((box -> v ->> 'out')::boolean, false) as o from jsonb_array_elements_text(lv -> r) v) q;
      bx := inx + (inw - case when n_in > 0 then iw else ow end) / 2;
      fx := case when n_in > 0 then inx + inw + 8 + gapx else bx end; -- where outside contexts start
    else
      bx := m + (maxw - rw[r + 1]) / 2;
    end if;
    for x in select jsonb_array_elements_text(lv -> r) loop
      if framed and coalesce((box -> x ->> 'out')::boolean, false) then
        box := jsonb_set(box, array[x], (box -> x) || jsonb_build_object('x', fx, 'y', ty, 'my', my));
        fx := fx + (box -> x ->> 'w')::numeric + gapx;
      else
        box := jsonb_set(box, array[x], (box -> x) || jsonb_build_object('x', bx, 'y', ty, 'my', my));
        bx := bx + (box -> x ->> 'w')::numeric + gapx;
      end if;
    end loop;
    ty := ty + bhs;
    if framed and r = fr2 then ty := ty + 8; fbot := ty; end if;
    if r < nrows - 1 then ty := ty + gapy; end if;
  end loop;
  cw := maxw + m * 2; chh := ty + m;
  if framed then
    svg := '<rect x="' || m || '" y="' || round(ftop, 1) || '" width="' || round(inw + 16, 1) || '" height="' || round(fbot - ftop, 1) || '" rx="6" fill="#f0f3f7" stroke="#8a97a8" stroke-width="1"/>';
  end if;

  -- Lines: down from the later box, across, down into the earlier one (through each waypoint)
  for i in 1 .. array_length(la, 1) loop
    y := (box -> la[i] ->> 'y')::numeric + (box -> la[i] ->> 'h')::numeric;
    d := 'M' || round((box -> la[i] ->> 'x')::numeric + (box -> la[i] ->> 'w')::numeric / 2, 1) || ' ' || round(y, 1);
    for stp in select jsonb_build_object('my', box -> v -> 'my', 'x', (box -> v ->> 'x')::numeric + (box -> v ->> 'w')::numeric / 2, 'top', (box -> v ->> 'y')::numeric, 'bot', (box -> v ->> 'y')::numeric + bhs) as s
               from jsonb_array_elements_text(vias -> (i - 1)) with ordinality q(v, o) order by o loop
      ym := (stp ->> 'my')::numeric;
      d := d || 'V' || round(ym, 1) || 'H' || round((stp ->> 'x')::numeric, 1) || 'V' || round((stp ->> 'top')::numeric, 1) || 'V' || round((stp ->> 'bot')::numeric, 1);
      y := (stp ->> 'bot')::numeric;
    end loop;
    sx := (box -> lb[i] ->> 'x')::numeric + (box -> lb[i] ->> 'w')::numeric / 2;
    ym := (box -> lb[i] ->> 'my')::numeric;
    d := d || 'V' || round(ym, 1) || 'H' || round(sx, 1) || 'V' || round((box -> lb[i] ->> 'y')::numeric, 1);
    svg := svg || '<path d="' || d || '" fill="none" stroke="#111" stroke-width="1.4"' || case when lunsure[i] then ' stroke-dasharray="4 3"' else '' end || '/>';
  end loop;

  if framed then -- the frame's title, over the lines
    svg := svg || '<g font-family="Arial, Helvetica, sans-serif"><text x="' || (m + 7) || '" y="' || round(ftop + 14, 1) || '" font-size="12" font-weight="bold" fill="#111">' || gis.fw_h(lane ->> 't') || '</text>'
      || '<text x="' || (m + 7) || '" y="' || round(ftop + 26, 1) || '" font-size="10.5" fill="#555">' || gis.fw_h(lane ->> 's') || '</text></g>';
  end if;

  -- Boxes: [cuts] and (deposits), "=" between same-as numbers; dashed when outside this intervention
  for x in select key from jsonb_each(box) where left(key, 1) <> '~' order by key loop
    select array_agg(p) into parts from jsonb_array_elements_text(box -> x -> 'parts') p;
    outside := not (parts && known);
    mine_tok := ' ' || array_to_string(parts, ' ') || ' ';
    svg := svg || '<rect x="' || round((box -> x ->> 'x')::numeric, 1) || '" y="' || round((box -> x ->> 'y')::numeric, 1)
         || '" width="' || round((box -> x ->> 'w')::numeric, 1) || '" height="' || (box -> x ->> 'h') || '" fill="{{F' || mine_tok || '}}" stroke="'
         || case when outside then '#888" stroke-dasharray="3 2"' else '#111"' end || ' stroke-width="1.2"/>'
         || '<g fill="{{' || case when outside then 'O' else 'T' end || mine_tok || '}}" font-family="Courier New, Courier, monospace" font-size="14" font-weight="bold">';
    tx := (box -> x ->> 'x')::numeric + ((box -> x ->> 'w')::numeric - (box -> x ->> 'nw')::numeric) / 2;
    for j in 1 .. array_length(parts, 1) loop
      lab := case when types ->> parts[j] = 'Cut' then '[' || parts[j] || ']' else '(' || parts[j] || ')' end;
      if j > 1 then
        svg := svg || '<text x="' || round(tx + ch * 1.5, 1) || '" y="' || round((box -> x ->> 'y')::numeric + 17.5, 1) || '" text-anchor="middle">=</text>';
        tx := tx + 3 * ch;
      end if;
      svg := svg || '<text x="' || round(tx, 1) || '" y="' || round((box -> x ->> 'y')::numeric + 17.5, 1) || '">' || gis.fw_h(lab) || '</text>';
      tx := tx + length(lab) * ch;
    end loop;
    svg := svg || '</g>';
    if (box -> x ->> 'dw')::numeric > 0 then
      tx := (box -> x ->> 'x')::numeric + ((box -> x ->> 'w')::numeric - (box -> x ->> 'dw')::numeric) / 2;
      y := (box -> x ->> 'y')::numeric + 34;
      svg := svg || '<g fill="{{T' || mine_tok || '}}" font-family="Arial, Helvetica, sans-serif" font-size="10.5" font-weight="bold">';
      if box -> x ? 'spot' then
        svg := svg || case when box -> x ? 'old' then '<text x="' || round(tx, 1) || '"' else '<text x="' || round((box -> x ->> 'x')::numeric + (box -> x ->> 'w')::numeric / 2, 1) || '" text-anchor="middle"' end || ' y="' || round(y, 1) || '">' || gis.fw_h(box -> x ->> 'spot') || '</text>';
        tx := tx + length(box -> x ->> 'spot') * 6.2 + 7;
      end if;
      if box -> x ? 'old' then
        svg := svg || gis.fw_matrix_warn(tx, y, '{{T' || mine_tok || '}}') || '<text x="' || round(tx + 14, 1) || '" y="' || round(y, 1) || '">' || gis.fw_h(box -> x ->> 'old') || '</text>';
      end if;
      svg := svg || '</g>';
    end if;
  end loop;

  -- Contexts with no order to anything yet, listed under the matrix
  if isolated is not null then
    select string_agg(case when types ->> v = 'Cut' then '[' || v || ']' else '(' || v || ')' end, ' ') into iso_text from unnest(isolated) v;
    svg := svg || '<text x="' || m || '" y="' || round(chh + 14, 1) || '" font-family="Arial, Helvetica, sans-serif" font-size="12" fill="#555">No relationships yet: '
         || gis.fw_h(iso_text) || '</text>';
    chh := chh + 22;
  end if;

  -- What the warning sign means, when there is one
  if flagged then
    svg := svg || '<g fill="#555" font-family="Arial, Helvetica, sans-serif" font-size="10.5">' || gis.fw_matrix_warn(m, chh + 12, '#555')
         || '<text x="' || (m + 14) || '" y="' || round(chh + 12, 1) || '">Finds likely to be redeposited</text></g>';
    chh := chh + 20; cw := greatest(cw, 190);
  end if;

  -- Whose dates these are, when they aren't spot dates
  if coalesce(info ->> 'model_note', '') <> '' then
    svg := svg || '<text x="' || m || '" y="' || round(chh + 12, 1) || '" font-family="Arial, Helvetica, sans-serif" font-size="10.5" fill="#555">' || gis.fw_h(info ->> 'model_note') || '</text>';
    chh := chh + 20; cw := greatest(cw, length(info ->> 'model_note') * 5.6 + m * 2);
  end if;

  -- A small matrix is not blown up to fill the box: at least 420 × 260, centred
  ox := greatest(0, (420 - cw) / 2); oy := greatest(0, (260 - chh) / 2);
  cw := greatest(cw, 420); chh := greatest(chh, 260);
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' || round(cw) || '" height="' || round(chh) || '" viewBox="0 0 ' || round(cw) || ' ' || round(chh) || '">'
    || '<g transform="translate(' || round(ox, 1) || ' ' || round(oy, 1) || ')">' || svg || '</g></svg>';
end
$fn$;

-- Without the frame or dates
create or replace function gis.fw_matrix_svg(ctxs jsonb) returns text
language sql immutable set search_path = pg_catalog, public, gis, extensions as $$ select gis.fw_matrix_svg(ctxs, null::jsonb) $$;

-- One context's copy of its matrix: its own box black, as a picture source for print layouts
create or replace function gis.fw_matrix_for(svg text, me text) returns text
language plpgsql immutable as $fn$
declare tok text;
begin
  if svg is null then return null; end if;
  select q.m[1] into tok from regexp_matches(svg, '\{\{F( [^}]*)\}\}', 'g') q(m) where q.m[1] like '% ' || me || ' %' limit 1;
  if tok is not null then
    svg := replace(replace(svg, '{{F' || tok || '}}', '#111'), '{{T' || tok || '}}', '#fff');
  end if;
  svg := regexp_replace(svg, '\{\{F[^}]*\}\}', '#fff', 'g');
  svg := regexp_replace(svg, '\{\{T[^}]*\}\}', '#111', 'g');
  svg := regexp_replace(svg, '\{\{O[^}]*\}\}', '#777', 'g');
  return 'base64:' || translate(encode(convert_to(svg, 'UTF8'), 'base64'), E'\n', '');
end
$fn$;

-- ---- Spot dates, context types and intervention names of one site ------------------------
-- The same rules as the app (js/dating.js): a context's spot date is the period of its latest
-- dateable find; a find is likely redeposited when its period ended before the spot date of a
-- stratigraphically earlier context, or of its own. Contexts ticked "Possibly intrusive finds"
-- date nothing above them, and nothing is marked while the site's relationships loop.
create or replace function gis.fw_matrix_info(p_project text) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public, gis, extensions as $fn$
declare dates jsonb; model jsonb := '{}'; olds jsonb := '{}'; rep jsonb; ea text[]; eb text[]; ra text[]; rb text[]; n int;
begin
  with ctx as (select number::text as no, gis.fw_bare(number::text) as b from public.fw_records where project_id = p_project and type = 'context' and not deleted),
  f as (select distinct c.no, coalesce(nullif(v.synonym_of, ''), v.term) as label, v.start_year as s, v.end_year as e
        from public.fw_records r
        join ctx c on c.b = gis.fw_bare(r.data ->> 'context')
        join lateral (select * from public.fw_vocab_terms v where v.list = 'period-list' and v.start_year is not null
          and lower(regexp_replace(v.term, '[^A-Za-z0-9]', '', 'g')) = lower(regexp_replace(r.data ->> 'period', '[^A-Za-z0-9]', '', 'g')) limit 1) v on true
        where r.project_id = p_project and r.type in ('find', 'bulk') and not r.deleted and coalesce(trim(r.data ->> 'period'), '') <> '')
  select jsonb_object_agg(no, l) into dates from (select no, jsonb_agg(jsonb_build_array(label, s, coalesce(e, 9999)) order by s desc, e) as l from f group by no) q;

  if dates is not null then
    -- "Same as" numbers are one deposit
    with recursive rels as (
      select r.number::text as me, trim(x ->> 'target') as t, x ->> 'rel' as rel
      from public.fw_records r, jsonb_array_elements(case when jsonb_typeof(r.data -> 'relationships') = 'array' then r.data -> 'relationships' else '[]' end) x
      where r.project_id = p_project and r.type = 'context' and not r.deleted and coalesce(trim(x ->> 'target'), '') <> ''),
    und(a, b) as (select me, t from rels where rel = 'sameAs' union select t, me from rels where rel = 'sameAs'),
    reach(n, o) as (select a, a from und union select reach.n, und.b from reach join und on und.a = reach.o),
    reps as (select r.n, min(r.o) as rr from reach r group by r.n),
    e as (select distinct coalesce(p.rr, later) as a, coalesce(q.rr, earlier) as b
          from (select case when rel in ('above', 'cuts', 'fills') then me else t end as later, case when rel in ('above', 'cuts', 'fills') then t else me end as earlier
                from rels where rel in ('above', 'cuts', 'fills', 'below', 'cutBy', 'filledBy')) z
          left join reps p on p.n = later left join reps q on q.n = earlier)
    select (select jsonb_object_agg(reps.n, reps.rr) from reps), (select array_agg(a) from e where a <> b), (select array_agg(b) from e where a <> b) into rep, ea, eb;
    rep := coalesce(rep, '{}');

    -- A loop: links are left once every box with nothing above it has been taken away, again and again
    ra := ea; rb := eb;
    loop
      n := coalesce(array_length(ra, 1), 0);
      exit when n = 0;
      select array_agg(a), array_agg(b) into ra, rb from unnest(ra, rb) u(a, b) where a in (select unnest(rb));
      exit when coalesce(array_length(ra, 1), 0) = n;
    end loop;
    if n = 0 then
      with recursive own as (select key as no, coalesce(rep ->> key, key) as g, l ->> 0 as label, (l ->> 1)::int as s, (l ->> 2)::int as e from jsonb_each(dates), jsonb_array_elements(value) l),
      spot as (select o.g, max(o.s) as s from own o
               where not exists (select 1 from public.fw_records r where r.project_id = p_project and r.type = 'context' and not r.deleted and r.number::text = o.no
                                 and jsonb_typeof(r.data -> 'observations') = 'array' and r.data -> 'observations' ? 'Possibly intrusive finds')
               group by o.g),
      -- every date found below (or in) each deposit, carried up the matrix
      up(g, s) as (select g, s from spot union select u.a, up.s from up join unnest(ea, eb) u(a, b) on u.b = up.g),
      below as (select g, max(s) as s from up group by g)
      select coalesce(jsonb_object_agg(no, l), '{}') into olds
      from (select o.no, jsonb_agg(o.label order by o.s desc, o.e) as l from own o join below b on b.g = o.g where b.s >= o.e group by o.no) q;
    end if;
  end if;

  -- Modelled dates, if a supervisor has saved them (modelled-dates.sql)
  if to_regclass('public.fw_model_runs') is not null then
    select jsonb_build_object('model', coalesce((select jsonb_object_agg(d.context_no, d.likely) from public.fw_modelled_dates d where d.project_id = p_project), '{}'::jsonb),
        'model_note', 'Modelled dates (68%), ' || to_char(mr.made_at at time zone 'Europe/London', 'DD/MM/YYYY')
          || case when mr.settled then '' else '. Did not settle' end || case when mr.stale then '. OUT OF DATE: records changed since' else '' end)
      into model from public.fw_model_runs mr where mr.project_id = p_project;
  end if;

  return coalesce(model, '{}'::jsonb) || jsonb_build_object('dates', coalesce(dates, '{}'::jsonb), 'old', olds,
    'types', coalesce((select jsonb_object_agg(number::text, coalesce(data ->> 'contextType', '')) from public.fw_records where project_id = p_project and type = 'context' and not deleted), '{}'::jsonb),
    'lanes', coalesce((select jsonb_object_agg(gis.fw_bare(number::text), jsonb_build_object('t', 'Int. ' || number, 's', left(trim(split_part(coalesce(data ->> 'monumentType', ''), ';', 1)), 24)))
      from public.fw_records where project_id = p_project and type = 'intervention' and not deleted and gis.fw_bare(number::text) <> ''), '{}'::jsonb));
end
$fn$;
-- It reads the records, so only the QGIS login (through gis.context_sheets) may run it
revoke all on function gis.fw_matrix_info(text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'qfield_editor') then grant execute on function gis.fw_matrix_info(text) to qfield_editor; end if;
end $$;

-- Pure functions of their arguments (they read no tables), so anyone who can see the
-- views may run them, as views need: QGIS logs in as qfield_editor.
grant execute on function gis.fw_context_sheet_rich(jsonb, text), gis.fw_matrix_svg(jsonb), gis.fw_matrix_svg(jsonb, jsonb), gis.fw_matrix_warn(numeric, numeric, text), gis.fw_matrix_for(text, text) to public;
