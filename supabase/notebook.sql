-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- Notebook: one row per note, for reports and QGIS/ArcGIS attribute tables.
-- Paste into Supabase > SQL Editor and Run (after schema.sql). Safe to run again.
-- Notes are ordinary records (type 'note'): the app syncs them like any other record,
-- and their pictures (photos and site plan snapshots) are in fw_files / the photo bucket.
-- The drawing on each picture is kept in data -> 'pics' -> <file id> -> 'marks' (lines and
-- labels, 1000 units across the picture), so the picture itself is never changed.

create or replace view public.fw_notes with (security_invoker = true) as
select
  r.id,
  p.site_code,
  nullif(r.data ->> 'title', '') as title,
  nullif(r.data ->> 'date', '')::date as note_date,
  nullif(r.data ->> 'time', '') as note_time,
  nullif(r.data ->> 'recorder', '') as name,
  nullif(r.data ->> 'notes', '') as notes,
  (select count(*) from public.fw_files f where f.record_id = r.id and not f.deleted) as pictures,
  (select count(*) from jsonb_each(coalesce(r.data -> 'pics', '{}'::jsonb)) x
     where x.value ? 'plan'
       and exists (select 1 from public.fw_files f where f.id = x.key and not f.deleted)) as site_plan_snapshots,
  (select count(*) from jsonb_each(coalesce(r.data -> 'pics', '{}'::jsonb)) x
     where jsonb_array_length(coalesce(x.value -> 'marks' -> 's', '[]'::jsonb)) > 0
       and exists (select 1 from public.fw_files f where f.id = x.key and not f.deleted)) as pictures_drawn_on,
  r.updated_by,
  r.updated_at
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
where r.type = 'note' and not r.deleted and not p.deleted;
revoke all on public.fw_notes from anon;
grant select on public.fw_notes to authenticated;
