-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- drawing-sheets.sql: the drawing sheet register, for spreadsheets and QGIS.
--
-- Run after schema.sql. Safe to re-run. Makes the export view (team members, like the other fw_ views):
--   public.fw_drawing_sheets   one row per drawing sheet, with the drawings that are on it
-- A drawing is on a sheet when its Sheet no. (fw_drawings.sheet) is the sheet's number.
--
-- To remove: drop view public.fw_drawing_sheets.

drop view if exists public.fw_drawing_sheets;
create view public.fw_drawing_sheets with (security_invoker = true) as
select
  r.id,
  p.site_code,
  r.number as number,
  nullif(r.data ->> 'sheetSize', '') as sheet_size,
  nullif(r.data ->> 'material', '') as material,
  nullif(r.data ->> 'description', '') as description,
  d.drawings,
  coalesce(d.drawing_count, 0) as drawing_count,
  nullif(r.data ->> 'recorder', '') as recorder,
  nullif(r.data ->> 'date', '')::date as record_date,
  nullif(r.data ->> 'notes', '') as notes,
  r.updated_by,
  r.updated_at,
  r.synced_at
from public.fw_records r
join public.fw_projects p on p.id = r.project_id
left join lateral (
  select string_agg('D' || x.number, ', ' order by nullif(regexp_replace(x.number::text, '\D', '', 'g'), '')::numeric, x.number) as drawings,
    count(*)::int as drawing_count
  from public.fw_records x
  where x.project_id = r.project_id and x.type = 'drawing' and not x.deleted
    and lower(trim(x.data ->> 'sheet')) = lower(trim(r.number::text))
) d on true
where r.type = 'sheet' and not r.deleted and not p.deleted;
revoke all on public.fw_drawing_sheets from anon;
grant select on public.fw_drawing_sheets to authenticated;

comment on view public.fw_drawing_sheets is 'One row per drawing sheet recorded in the app, with the drawings on it.';
comment on column public.fw_drawing_sheets.id is 'The record''s ID in the app.';
comment on column public.fw_drawing_sheets.site_code is 'Site code of the project.';
comment on column public.fw_drawing_sheets.number is 'The drawing sheet number.';
comment on column public.fw_drawing_sheets.sheet_size is 'Paper size, e.g. A3.';
comment on column public.fw_drawing_sheets.material is 'What the sheet is, e.g. permatrace.';
comment on column public.fw_drawing_sheets.description is 'What is on the sheet.';
comment on column public.fw_drawing_sheets.drawings is 'The drawings on the sheet, from each drawing''s Sheet no.';
comment on column public.fw_drawing_sheets.drawing_count is 'How many drawings are on the sheet.';
comment on column public.fw_drawing_sheets.recorder is 'Initials of who recorded it.';
comment on column public.fw_drawing_sheets.record_date is 'Date recorded.';
comment on column public.fw_drawing_sheets.notes is 'Notes.';
comment on column public.fw_drawing_sheets.updated_by is 'Who last changed the record.';
comment on column public.fw_drawing_sheets.updated_at is 'When the record was last changed.';
comment on column public.fw_drawing_sheets.synced_at is 'When the record last reached the database.';
