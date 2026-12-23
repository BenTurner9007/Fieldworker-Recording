-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- sketches.sql: show the hand-drawn context sketches in QGIS.
--
-- The app keeps each sketch as drawn lines in the record (see js/sketch.js).
-- fw_sketch_svg() turns those lines into an SVG picture; fw_sketch_image() wraps
-- it as a data: URL that QGIS can show in a map tip or an HTML widget:
--     <img src="[% "context_sketch_plan_image" %]" width="400">
-- fw_sketch_file() gives the file name the app's "Download sketches" ZIP uses
-- (e.g. LEI26_I3_plan.png), for an Attachment widget pointing at that folder.
--
-- Run this BEFORE views.sql (the interventions view uses these functions).
-- On an existing database: run this, then views.sql, then linked-views.sql
-- (or just `select gis.fw_build_linked_views();`) so QGIS gets the new columns.

create or replace function public.fw_sketch_svg(sk jsonb, px integer default 500)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  w numeric := coalesce(nullif(sk ->> 'w', '')::numeric, 1000);
  h numeric := coalesce(nullif(sk ->> 'h', '')::numeric, 750);
  it jsonb;
  p jsonb;
  n integer;
  d text;
  col text;
  t text;
  z numeric;
  out text;
begin
  if sk is null or jsonb_typeof(sk -> 's') is distinct from 'array' or jsonb_array_length(sk -> 's') = 0 then
    return null;
  end if;
  out := format('<svg xmlns="http://www.w3.org/2000/svg" version="1.1" viewBox="0 0 %s %s" width="%s" height="%s">', w, h, px, round(px * h / w))
      || format('<rect x="0" y="0" width="%s" height="%s" fill="#ffffff"/>', w, h);
  -- faint grid, like gridded drafting film (not to scale)
  d := '';
  for i in 1 .. floor((w - 1) / 50)::int loop d := d || format('M%s 0V%s', i * 50, h); end loop;
  for i in 1 .. floor((h - 1) / 50)::int loop d := d || format('M0 %sH%s', i * 50, w); end loop;
  out := out || format('<path d="%s" fill="none" stroke="#dfe6ee" stroke-width="1.5"/>', d);

  for it in select value from jsonb_array_elements(sk -> 's') loop
    col := coalesce(it ->> 'c', '');
    if col !~ '^#[0-9A-Fa-f]{3,8}$' then col := '#111111'; end if; -- only plain colours go into the picture
    if it ? 't' then
      t := replace(replace(replace(replace(it ->> 't', '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;');
      z := coalesce(nullif(it ->> 'z', '')::numeric, 34);
      -- white halo first, then the text (older SVG readers don't do paint-order)
      out := out
        || format('<text x="%s" y="%s" font-family="sans-serif" font-weight="bold" font-size="%s" text-anchor="middle" fill="none" stroke="#ffffff" stroke-width="8" stroke-linejoin="round">%s</text>',
                  (it ->> 'x')::numeric, (it ->> 'y')::numeric + z * 0.35, z, t)
        || format('<text x="%s" y="%s" font-family="sans-serif" font-weight="bold" font-size="%s" text-anchor="middle" fill="%s">%s</text>',
                  (it ->> 'x')::numeric, (it ->> 'y')::numeric + z * 0.35, z, col, t);
    else
      p := it -> 'p';
      n := coalesce(jsonb_array_length(p), 0);
      if n < 2 then continue; end if;
      if n < 4 then
        out := out || format('<circle cx="%s" cy="%s" r="%s" fill="%s"/>', (p ->> 0)::numeric, (p ->> 1)::numeric,
                             round(coalesce(nullif(it ->> 'w', '')::numeric, 3) / 2, 1), col);
        continue;
      end if;
      d := format('M%s %s', (p ->> 0)::numeric, (p ->> 1)::numeric);
      for i in 1 .. n / 2 - 1 loop
        d := d || format('L%s %s', (p ->> (2 * i))::numeric, (p ->> (2 * i + 1))::numeric);
      end loop;
      out := out || format('<path d="%s" fill="none" stroke="%s" stroke-width="%s" stroke-linecap="round" stroke-linejoin="round"/>',
                           d, col, coalesce(nullif(it ->> 'w', '')::numeric, 3));
    end if;
  end loop;
  return out || '</svg>';
end $$;

create or replace function public.fw_sketch_image(sk jsonb, px integer default 500)
returns text
language sql
immutable
set search_path = ''
as $$
  select 'data:image/svg+xml;base64,' || translate(encode(convert_to(public.fw_sketch_svg(sk, px), 'UTF8'), 'base64'), E'\n', '')
  where public.fw_sketch_svg(sk, px) is not null
$$;

-- Same name as the app's "Download sketches" ZIP (js/sketch.js sketchFileName): keep the two in step.
create or replace function public.fw_sketch_file(site_code text, number text, kind text, sk jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(coalesce(site_code, ''), '[^A-Za-z0-9_-]+', '_', 'g') || '_I'
      || regexp_replace(coalesce(number, ''), '[^A-Za-z0-9_-]+', '_', 'g') || '_' || kind || '.png'
  where coalesce(jsonb_array_length(sk -> 's'), 0) > 0
$$;

-- The same with the letter before the number: C for a context (LEI26_C1003_plan.png), I for an intervention.
create or replace function public.fw_sketch_file(site_code text, number text, kind text, sk jsonb, letter text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(coalesce(site_code, ''), '[^A-Za-z0-9_-]+', '_', 'g') || '_' || letter
      || regexp_replace(coalesce(number, ''), '[^A-Za-z0-9_-]+', '_', 'g') || '_' || kind || '.png'
  where coalesce(jsonb_array_length(sk -> 's'), 0) > 0
$$;

grant execute on function public.fw_sketch_svg(jsonb, integer), public.fw_sketch_image(jsonb, integer),
  public.fw_sketch_file(text, text, text, jsonb), public.fw_sketch_file(text, text, text, jsonb, text) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'qfield_editor') then
    grant execute on function public.fw_sketch_svg(jsonb, integer), public.fw_sketch_image(jsonb, integer),
      public.fw_sketch_file(text, text, text, jsonb), public.fw_sketch_file(text, text, text, jsonb, text) to qfield_editor;
  end if;
end $$;
