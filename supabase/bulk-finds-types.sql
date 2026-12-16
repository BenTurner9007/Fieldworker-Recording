-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- bulk-finds-types.sql: the bulk_finds survey layer's "Finds type" list = the app's bulk find
-- materials, so a point surveyed in QField links to its bulk find in the app on an exact match.
-- Paste into Supabase > SQL Editor and click Run. Safe to run again. Run after linked-views.sql.
--
-- A bulk find has no number: a bulk_finds point links to the app's bulk finds for its context
-- whose material is its finds type. The list (in the layer's default QGIS style, which QGIS,
-- QField, the app and the web map read) is now the app's materials, in the app's order. The
-- earlier, broader types stay at the end, marked "old list", so points that already use them
-- still show and still link: Bone (any bone), Lithic (flint, burnt flint), Metal (iron),
-- Industrial Residue (slag), Unsure (anything else). Keep in step with the bulk find
-- materials in js/schema.js (TYPES.bulk) and SURVEY_TYPE there.
--
-- QGIS and QField keep their own copy of a layer's form in the project file: after running
-- this, in QGIS open the bulk_finds layer's Properties → Style (bottom left) → Load Style →
-- From database → the default style, then save the project (and sync it to QFieldCloud).

-- (The matching rule, gis.fw_bulk_type_match, is in linked-views.sql.)

-- The finds type dropdown in the bulk_finds default style
do $$
declare
  w text;
  s text;
  f int; a int; b int;
begin
  select '<editWidget type="ValueMap">' || chr(10) || '    <config>' || chr(10) || '     <Option type="Map">' || chr(10)
         || '      <Option type="List" name="map">' || chr(10)
         || string_agg(format('       <Option type="Map">%s        <Option value="%s" type="QString" name="%s"/>%s       </Option>%s',
                              chr(10), v, l, chr(10), chr(10)), '' order by o)
         || '      </Option>' || chr(10) || '     </Option>' || chr(10) || '    </config>' || chr(10) || '   </editWidget>'
    into w
    from (values
      (1, 'Pottery', 'Pottery'), (2, 'CBM', 'CBM'), (3, 'Animal bone', 'Animal bone'), (4, 'Human bone', 'Human bone'),
      (5, 'Burnt bone', 'Burnt bone'), (6, 'Flint / Lithic', 'Flint / Lithic'), (7, 'Burnt flint', 'Burnt flint'),
      (8, 'Glass', 'Glass'), (9, 'Clay pipe', 'Clay pipe'), (10, 'Iron', 'Iron'), (11, 'Slag', 'Slag'),
      (12, 'Fired clay', 'Fired clay'), (13, 'Stone', 'Stone'), (14, 'Shell', 'Shell'), (15, 'Other', 'Other'),
      (21, 'Bone', 'Bone (old list: any bone)'), (22, 'Lithic', 'Lithic (old list: flint or burnt flint)'),
      (23, 'Metal', 'Metal (old list)'), (24, 'Industrial Residue', 'Industrial Residue (old list)'),
      (25, 'Unsure', 'Unsure (old list)')) t(o, v, l);

  for s, f in select ls.styleqml::text, ls.id from public.layer_styles ls
               where ls.f_table_schema = 'gis' and ls.f_table_name = 'bulk_finds' loop
    a := strpos(s, '<field name="finds_type"');
    if a = 0 then continue; end if;
    a := a + strpos(substr(s, a), '<editWidget') - 1;
    b := a + strpos(substr(s, a), '</editWidget>') - 1 + length('</editWidget>');
    if strpos(substr(s, a), '<editWidget') <> 1 or b <= a then continue; end if;
    update public.layer_styles set styleqml = (substr(s, 1, a - 1) || w || substr(s, b))::xml, update_time = now() where id = f;
  end loop;
end $$;

-- "Fired Clay" on the old list is the app's "Fired clay": same thing, the app's spelling
do $$ begin
  perform set_config('fw.editor', 'OpenTrowel (finds type list)', true);
  update gis.bulk_finds set finds_type = 'Fired clay' where finds_type = 'Fired Clay';
end $$;
