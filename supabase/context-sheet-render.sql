-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- context-sheet-render.sql: the database draws the context sheet and the Harris
-- matrix, so QGIS only has to show them. Works in QGIS 3.30+ and QGIS 4, which
-- has no web browser engine for forms or print layouts:
--   gis.fw_context_sheet_rich(context)  the paper-style sheet as simple HTML
--        (tables, no script) for a Text widget on the QGIS form: the
--        context_sheet column of context_labels_linked and excavated_slots_linked
--   gis.fw_matrix_svg(contexts)         a Harris matrix as SVG, laid out with the
--        same rules as the app's matrix (js/matrix.js)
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
create or replace function gis.fw_matrix_note(msg text) returns text
language sql immutable as $$
  select '<svg xmlns="http://www.w3.org/2000/svg" width="420" height="260" viewBox="0 0 420 260">'
    || '<text x="210" y="130" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="15" fill="#555">'
    || gis.fw_h(msg) || '</text></svg>'
$$;

create or replace function gis.fw_matrix_svg(ctxs jsonb) returns text
language plpgsql immutable as $fn$
#variable_conflict use_column
declare
  sep constant text := chr(31);
  ch constant numeric := 8.4; pad constant numeric := 9; bh constant numeric := 26;
  gapx constant numeric := 14; gapy constant numeric := 18; m constant numeric := 6;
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
        select pad * 2 + sum(length(case when types ->> p = 'Cut' then '[' || p || ']' else '(' || p || ')' end) * ch) + (count(*) - 1) * 3 * ch
          into cw from unnest(parts) p;
        box := box || jsonb_build_object(x, jsonb_build_object('w', cw, 'parts', to_jsonb(parts)));
      end if;
      bw := bw + (box -> x ->> 'w')::numeric + gapx;
    end loop;
    rw := rw || (bw - gapx);
    maxw := greatest(maxw, bw - gapx);
  end loop;
  for r in 0 .. nrows - 1 loop
    bx := m + (maxw - rw[r + 1]) / 2;
    for x in select jsonb_array_elements_text(lv -> r) loop
      box := jsonb_set(box, array[x], (box -> x) || jsonb_build_object('x', bx, 'y', m + r * (bh + gapy)));
      bx := bx + (box -> x ->> 'w')::numeric + gapx;
    end loop;
  end loop;
  cw := maxw + m * 2; chh := m * 2 + nrows * bh + (nrows - 1) * gapy;

  -- Lines: down from the later box, across, down into the earlier one (through each waypoint)
  for i in 1 .. array_length(la, 1) loop
    y := (box -> la[i] ->> 'y')::numeric + bh;
    d := 'M' || round((box -> la[i] ->> 'x')::numeric + (box -> la[i] ->> 'w')::numeric / 2, 1) || ' ' || round(y, 1);
    for stp in select jsonb_build_object('x', (box -> v ->> 'x')::numeric + (box -> v ->> 'w')::numeric / 2, 'top', (box -> v ->> 'y')::numeric, 'bot', (box -> v ->> 'y')::numeric + bh) as s
               from jsonb_array_elements_text(vias -> (i - 1)) with ordinality q(v, o) order by o loop
      ym := (y + (stp ->> 'top')::numeric) / 2;
      d := d || 'V' || round(ym, 1) || 'H' || round((stp ->> 'x')::numeric, 1) || 'V' || round((stp ->> 'top')::numeric, 1) || 'V' || round((stp ->> 'bot')::numeric, 1);
      y := (stp ->> 'bot')::numeric;
    end loop;
    sx := (box -> lb[i] ->> 'x')::numeric + (box -> lb[i] ->> 'w')::numeric / 2;
    ym := (y + (box -> lb[i] ->> 'y')::numeric) / 2;
    d := d || 'V' || round(ym, 1) || 'H' || round(sx, 1) || 'V' || round((box -> lb[i] ->> 'y')::numeric, 1);
    svg := svg || '<path d="' || d || '" fill="none" stroke="#111" stroke-width="1.4"' || case when lunsure[i] then ' stroke-dasharray="4 3"' else '' end || '/>';
  end loop;

  -- Boxes: [cuts] and (deposits), "=" between same-as numbers; dashed when outside this intervention
  for x in select key from jsonb_each(box) where left(key, 1) <> '~' order by key loop
    select array_agg(p) into parts from jsonb_array_elements_text(box -> x -> 'parts') p;
    outside := not (parts && known);
    mine_tok := ' ' || array_to_string(parts, ' ') || ' ';
    svg := svg || '<rect x="' || round((box -> x ->> 'x')::numeric, 1) || '" y="' || round((box -> x ->> 'y')::numeric, 1)
         || '" width="' || round((box -> x ->> 'w')::numeric, 1) || '" height="' || bh || '" fill="{{F' || mine_tok || '}}" stroke="'
         || case when outside then '#888" stroke-dasharray="3 2"' else '#111"' end || ' stroke-width="1.2"/>'
         || '<g fill="{{' || case when outside then 'O' else 'T' end || mine_tok || '}}" font-family="Courier New, Courier, monospace" font-size="14" font-weight="bold">';
    tx := (box -> x ->> 'x')::numeric + pad;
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
  end loop;

  -- Contexts with no order to anything yet, listed under the matrix
  if isolated is not null then
    select string_agg(case when types ->> v = 'Cut' then '[' || v || ']' else '(' || v || ')' end, ' ') into iso_text from unnest(isolated) v;
    svg := svg || '<text x="' || m || '" y="' || round(chh + 14, 1) || '" font-family="Arial, Helvetica, sans-serif" font-size="12" fill="#555">No relationships yet: '
         || gis.fw_h(iso_text) || '</text>';
    chh := chh + 22;
  end if;

  -- A small matrix is not blown up to fill the box: at least 420 × 260, centred
  ox := greatest(0, (420 - cw) / 2); oy := greatest(0, (260 - chh) / 2);
  cw := greatest(cw, 420); chh := greatest(chh, 260);
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' || round(cw) || '" height="' || round(chh) || '" viewBox="0 0 ' || round(cw) || ' ' || round(chh) || '">'
    || '<g transform="translate(' || round(ox, 1) || ' ' || round(oy, 1) || ')">' || svg || '</g></svg>';
end
$fn$;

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

-- Pure functions of their arguments (they read no tables), so anyone who can see the
-- views may run them, as views need: QGIS logs in as qfield_editor.
grant execute on function gis.fw_context_sheet_rich(jsonb, text), gis.fw_matrix_svg(jsonb), gis.fw_matrix_for(text, text) to public;
