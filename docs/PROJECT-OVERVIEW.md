# OpenTrowel: project overview and technical reference

*OpenTrowel was called Fieldworker Recording until December 2026. The repository, the GitHub Pages address, the on-phone storage (`fieldworker-recording`) and the backup-file marker keep the old name, so installed apps and old backups carry on working.*

> Copyright © 2026 Ben Turner. Free and open-source software under the GNU GPL v3.0 or later (see `LICENSE` and `NOTICE`).
> This document describes the system as of service-worker release **v46** (December 2026).
> For day-to-day setup steps, see `README.md`. This file explains **what the system is, how it fits together and why it is built the way it is**.

---

## Contents

1. [What it is](#1-what-it-is)
2. [The four parts of the system](#2-the-four-parts-of-the-system)
3. [Design principles](#3-design-principles)
4. [The app: architecture](#4-the-app-architecture)
5. [Record types and the schema](#5-record-types-and-the-schema)
6. [Recording features in detail](#6-recording-features-in-detail)
7. [Numbering: registers, blocks and renumbering](#7-numbering-registers-blocks-and-renumbering)
8. [Stratigraphy and the Harris matrix](#8-stratigraphy-and-the-harris-matrix)
9. [Offline storage and sync](#9-offline-storage-and-sync)
10. [The database (Supabase / PostgreSQL)](#10-the-database-supabase--postgresql)
11. [The GIS side (`gis` schema)](#11-the-gis-side-gis-schema)
12. [The Site plan tab](#12-the-site-plan-tab)
13. [Two-way links between records and shapes](#13-two-way-links-between-records-and-shapes)
14. [QGIS, QField and QFieldCloud](#14-qgis-qfield-and-qfieldcloud)
15. [Security model](#15-security-model)
16. [Exports and getting data out](#16-exports-and-getting-data-out)
17. [Accessibility and field usability](#17-accessibility-and-field-usability)
18. [Deployment, updates and testing](#18-deployment-updates-and-testing)
19. [File map](#19-file-map)
20. [History of the build](#20-history-of-the-build)
21. [Known limits and possible next steps](#21-known-limits-and-possible-next-steps)

---

## 1. What it is

**OpenTrowel** is an offline-first Progressive Web App (PWA) for recording archaeological excavations on a phone or tablet. It is built around **UK single-context recording** and replaces the paper context sheet, the registers (contexts, interventions, small finds, bulk finds, samples, photos, drawings, trenches), the site diary and the staff timesheet.

It is joined to a **PostGIS database on Supabase**. That database also holds the **survey layers** that the surveyor draws in **QGIS** and **QField**. The result is one system where:

- **Field staff** record contexts, finds and samples on a phone, with or without signal.
- **The surveyor** draws slots, levels, finds points, trenches and sections in QField or QGIS.
- **Both sides see each other.** QGIS can label and style shapes by any field on the app's forms, and the app shows the site plan with every survey layer and lets staff check and correct it.

The headline: **the app owns the records, QGIS and QField own the shapes, and Supabase is where they meet.**

---

## 2. The four parts of the system

| Part | Runs on | Owns | Talks to |
|---|---|---|---|
| **Recording app** | Phone/tablet browser, installed to the home screen (PWA), hosted on GitHub Pages | Records: contexts, registers, diary, staff log, relationships, number blocks, matrix layout | Supabase over HTTPS (supabase-js): REST tables, Storage, RPC functions |
| **Supabase** | Hosted PostgreSQL 15+ with PostGIS, Auth, Storage | Shared copy of everything: `public` schema (app records), `gis` schema (survey layers), `public.layer_styles` (QGIS styles), storage bucket `fieldwork-photos` | Everyone |
| **QGIS** | Office PC | Shapes and styles | PostGIS directly through the Session pooler, via a `pg_service` entry |
| **QField + QFieldCloud** | Field tablet + cloud sync service | Shapes drawn in the field | QFieldCloud syncs the tablet's offline edits into PostGIS |

### Data flows (numbered as in the infographic)

1. **Records sync up** (app → `public`): contexts, finds, samples, registers, diary, staff log and photo files. They queue on the phone and go when there is signal.
2. **Site plan comes down** (`gis` → app): layers, styles and forms through `fw_site_layers`, `fw_site_styles` and `fw_gis_forms`. They are cached on the phone for offline use.
3. **Edits from the phone** (app → `gis`): attribute edits (`fw_update_gis_feature`) and context labels (`fw_context_label`). These need signal. Saving or renumbering a record also updates the shapes that carry its number.
4. **Joined inside the database** (`public` ↔ `gis`): `*_linked` views join every app field onto each survey layer. Triggers fill `fid`, `site_code` and the edit stamps.
5. **QGIS edits the GIS**: shapes are drawn live as `qfield_editor`, and styles are saved to `layer_styles`.
6. **QGIS reads the records**: through the `_linked` views (as `qfield_editor`), or through the `fw_*` export views (with the admin connection in the office).
7. **Packaged for the field**: QFieldSync uploads the project to QFieldCloud. The `pg_service` text is stored as a cloud secret.
8. **Tablet syncs**: QField works offline and syncs with QFieldCloud.
9. **Cloud writes to the GIS**: QFieldCloud applies field edits to `gis`, stamped `QField (qfield_editor)`.

A visual version is the **Fieldwork Data Flow** infographic (a claude.ai artifact).

---

## 3. Design principles

- **Offline first.** Every save goes to the phone's IndexedDB first. The network is an optimisation, not a requirement. The only exceptions are direct GIS writes from the app (attribute edits and labels), which must be live because the GIS has its own offline copy in QField.
- **One source of truth for each thing.**
  - Records live in `fw_records`. Shapes live in `gis.*`.
  - Location comes **only** from the survey (GPS logging was removed from the app in v39). Levels come from the survey too, which is why the context sheet has no "top level" field.
  - Features are numbered on the site plan (`site_plan.feature_no`), not in the app (the feature register was removed in v45).
- **Schema-driven forms.** Every form, list, CSV column and database view is generated from `js/schema.js`, so adding a field is a one-line change.
- **No build step.** Vanilla JavaScript ES modules, one vendored library (`supabase-js`), and static hosting. The app can be audited and changed without a toolchain.
- **Guide, don't block.** Quality prompts list what is worth a second look, but "OK" saves anyway. Typing over a helper's output is always allowed.
- **Least privilege.** The `gis` schema is never exposed to the app's REST API. The app reaches it only through `SECURITY DEFINER` functions that check team membership. QGIS and QField use a restricted login.
- **Keep history.** Deletes are soft (`deleted = true`). Interpretation changes keep the earlier versions. Every write is stamped with who made it and when.
- **Plain language and low cognitive load.** Short labels, sentence-style stratigraphy, picture helpers, big touch targets and colour-vision modes.

---

## 4. The app: architecture

### Technology

| Concern | Choice |
|---|---|
| Language | Vanilla JavaScript (ES modules), HTML, CSS. No framework |
| Routing | Hash router in `js/app.js` (`#/project/<id>/context/<recordId>` style) |
| Local storage | IndexedDB (`fieldworker-recording`, version 2) through a small wrapper (`js/db.js`) |
| Offline shell | Service worker `sw.js`, cache-first, versioned cache `fieldworker-<VERSION>` |
| Backend client | `supabase-js` (vendored at `js/vendor/supabase.js`, MIT) |
| Map rendering | Hand-written SVG renderer in `js/plan.js` with a QGIS QML style interpreter (`js/qgis-style.js`) |
| Coordinates | British National Grid (EPSG:27700) throughout. `js/osgb.js` holds a WGS84 → OSGB36 Helmert transform plus Transverse Mercator (kept for grid references) |
| Hosting | GitHub Pages (static) |

### Module responsibilities

- **`app.js`** (about 1,760 lines): screens, forms, lists, the context sheet, registers, the matrix screen, team screens, exports, the update prompt and "Save & new".
- **`schema.js`**: record types, fields, word lists (`VOCAB`), relationship reciprocals (`RECIPROCAL`), and which relationships mean "later than" (`LATER_THAN = ['above','cuts','fills']`).
- **`db.js`**: IndexedDB stores and bookkeeping (`dirty`, `deleted`, `updated`, `updatedBy`).
- **`sync.js`**: authentication, the push/pull sync loop, Storage uploads, GIS RPC calls, and the queue of pending GIS edits.
- **`plan.js`** (about 1,000 lines): the Site plan and trench plan (pan/zoom, layers, selection, attribute editing, context-label placing).
- **`qgis-style.js`**: draws symbols and labels from a saved QGIS style (parsed to JSON by `fw_site_styles`). It handles fills, lines, dashes, markers, categorised renderers and label expressions.
- **`shape-fields.js`**: the field mapping between shape attributes and app records, in both directions, plus geometry measures.
- **`matrix.js`**: stratigraphic checks and the Harris matrix layout.
- **`numbers.js`**: number blocks and next-number logic.
- **`helpers.js`**: the recording helpers (colour, inclusions, cut profile pictures), the context picker and the photo board.
- **`export.js`**: CSV, a ZIP writer (with its own CRC32), JSON backup and restore.

### Form field options (schema)

Each field is `{ key, label, type, ... }` with these options:

| Option | Meaning |
|---|---|
| `type` | `text`, `textarea`, `number`, `select`, `date`, `checkbox`, `ref` (a number that must come from another register), `contextRef` |
| `refType` | For `ref`: which register (e.g. `'intervention'`, `'trench'`) |
| `options` | Choices for `select` |
| `list` | A `<datalist>` id for suggestions (e.g. `period-list`, `object-list`, `area-list`, `camera-list`) |
| `wide` | Takes the full form width |
| `hint` | Placeholder / helper text |
| `showIf` | A predicate, e.g. `isCut`, `isDeposit`, `isMasonry`, so the sheet changes with the context type |
| `hidden` | Kept in the data and exports but not shown (e.g. `context.feature`) |
| `required` | Must be filled to save |
| `section` | Starts a new fieldset heading |

Type-level options: `label`, `plural`, `prefix` (e.g. `SF`, `D`), `startNumber`, `blockSize` (0 = no blocks), `runField` (numbers run per value of this field, e.g. photos per camera), `numberLabel`, `uniqueKey`, `summary(r)` and `name(r)`.

---

## 5. Record types and the schema

| Type | Number | Purpose | Notable fields |
|---|---|---|---|
| **Trench** | Trench no. (block 10) | Evaluation trench form | Type, purpose, length/width/area/max depth, orientation, topsoil/subsoil depth, ground level and top of natural (m OD), natural geology, machine, date opened, archaeology present/recorded, backfilled, description |
| **Context** | e.g. 1001 (block 100) | The single-context sheet | Type (cut / fill / layer / deposit / masonry…), trench, area, intervention, hidden feature, colour, composition, compaction, inclusions (deposits); shape in plan, sides, base, breaks of slope, orientation (cuts); materials, bond, bonding (masonry); dimensions; description; interpretation; confidence, basis and reflection; method; dating evidence; relationships; recorder/date/notes |
| **Intervention** | Register (block 20) | A slot or excavation through a feature | Feature no. (plain text matching QGIS `feature_no`), type, trench/area, % excavated, orientation, description |
| **Small find** | `SF` + n (block 50) | Individually numbered and surveyed finds | Context (required), material, object (FISH list), fragment count, field period, bagged & labelled, description |
| **Bulk find** | None of its own | Bulk finds by context and finds type | Context, finds type/material, count, weight. Keyed as "Context 1001 · Pottery" |
| **Sample** | Register (block 20) | Environmental and other samples | Type, context, tubs, volume, purpose… |
| **Photo** | Camera's **JPEG number** (no blocks) | DSLR photo register | Camera, subject, contexts shown, facing (optional, not on the board), scales, recorder, date |
| **Drawing sheet** | n (block 10) | Drawing sheet register | Size, what's on it, drawings on the sheet (picked, or typed to create them), recorder, date, notes. Drawings point to it with their sheet number |
| **Drawing** | `D` + n (block 20) | Drawing register | Type (plan/section/elevation/profile), scale, sheet, contexts shown, intervention (taken from the contexts), description; **drawing sheet scans** (camera or upload, kept full size up to 6000 px, for georeferencing in QGIS via `qgis/download-drawing-scans.py` and `gis.drawing_scans`) |
| **Photogrammetry model** | `M` + n (block 10) | Photos and control points for one 3D model | What it shows, contexts, intervention, trench, description, control points (1.1, 1.2…), scale bars, camera, light, stage, and the full-size photo set. Downloaded as a ZIP from the web map |
| **Diary** | None | Site diary (several a day) | Name, date, time, area, notes, weather, ground conditions, visitors, H&S, delays, ⚑ follow-up for the PM |
| **Staff log** | None, one per day | Supervisor/admin-only timesheet | Supervisor, site hours, unpaid break, staff present (name, role, in/out, notes), hours totalled. **Copy attendance** from the last log |

The **Feature** register was removed in v45. Old feature records are hidden, not deleted (they remain in `fw_records` with `type = 'feature'`).

---

## 6. Recording features in detail

### The context sheet

- **Type-aware.** Cut fields only show for cuts, deposit fields for deposits, and masonry fields for masonry (`showIf`).
- **Trench / Area / Intervention.**
  - **Trench** is a register reference: a new number offers to check it out of the register.
  - **Area** suggests the open areas, and matches `limit_of_excavation.area_no` in QGIS.
  - **Intervention** picks from the register, and typing an unissued number offers to check it out.
- **Feature no.** is hidden on the context and filled from the intervention, so it still reaches QGIS as `context_feature`.
- **Finds and samples come from their own forms.** The sheet lists its small finds, bulk finds and samples, with **+ Small find / + Bulk find / + Sample** buttons. These open a prefilled form and return to the context on save. The database and QGIS also get `small_finds`, `bulk_finds` and `samples` lists on the context.
- **Photos.** The sheet lists the shot IDs that show it (e.g. `4512 · cam 1`) with a **+ Photo** button.
- **Interpretive confidence.** Certain / Probable / Possible, plus *why* (the evidence) and *what would change it*.
- **Interpretation history.** When the interpretation, confidence or reasoning changes, the earlier version is kept with date and recorder, shown under *Earlier interpretations*, and exported as `interpretation_history`.
- **Quality prompts.** On save, a thin record is listed for a second look. Examples:
  - a deposit with no colour or inclusions;
  - a cut without shape, sides or base;
  - a very short description;
  - no interpretation, confidence or relationships.

  *OK* saves anyway, and the same list isn't asked again.
- **Word lists.** Periods suggest Historic England FISH periods, and *Object* suggests FISH object terms. Free text is still allowed, and the form says whether a value is a listed term (`VOCAB` in `schema.js`).

### Recording helpers (v42, `js/helpers.js`)

Each helper opens in a `<details class="builder">` under its box. It fills the box, which can still be typed over.

- **Colour.** Shade (`light / mid / dark`), tone (`greyish, brownish, reddish, yellowish, orangey, greenish, bluish, blackish`) and base colour, with a rough RGB preview swatch. Example result: "mid greyish brown".
- **Inclusions.** Frequency (`rare … abundant`), size (`flecks, <20 mm, 20–60 mm, >60 mm`), shape (`rounded … angular`) and material, then **＋ Add** for each kind. Example result: "occasional sub-angular flint <20 mm, rare charcoal flecks". **None** writes "none", and **Clear box** empties it.
- **Cut profile pictures.** Small SVG drawings for shape in plan, sides (angle + form), base, and the top and bottom breaks of slope.

### Photo register and photo board (v43–v44)

- **The register logs the shots, and the pictures stay on the camera.** The record number is the camera's **JPEG number**.
  - **Numbering.** Numbers run per camera (`runField: 'camera'`). Leading zeros are kept (0101 → 0102), and 9999 rolls over to 0001.
  - **Duplicates.** `uniqueKey` treats 0101 and 101 as the same shot on a camera, and blocks duplicates.
- **Contexts shown.** Tick contexts off the register (`contextPicker`), with a filter by number, type or interpretation.
  - The chosen ones show as chips in **[cut] / (deposit)** brackets, with × to remove. `ctxLabel` returns `[n]` for cuts and `(n)` otherwise.
  - The box stores a sorted list (`"1003, 1004"`), and typing still works.
- **Photo board.** A live drawing of the whiteboard as it should be written: site code, trench/area, contexts in bracket format, date and scales. A checklist sits under it:
  - **Two shots:** the 1st with the board, the 2nd the same view without it.
  - **North arrow out, pointing north.**
  - The scale is in shot, with no tools or clutter.
  - The JPEG number matches.
- **Save & new** keeps the subject, contexts, facing, scales and recorder, and moves the camera to its next number, so the board-less second shot takes one tap.

### Bag and tub labels

Pictures show exactly how to label each container:

- **Small finds bags:** the SF number in a triangle; find type then count on the bottom strip.
- **Bulk finds bags:** the context in round brackets, e.g. `(1000)`; fragment count as `X1, X2…`; and the date.
- **Surveyor’s label (interventions):** a Tyvek tag for the slot's peg listing the intervention number, drawings, bulk and small finds and samples from its contexts, so the surveyor knows what to pick up.
- **Sample tubs:** Tyvek bucket labels with the sample type (Bulk (environmental) shown as "Bulk").

### Fieldwalking (v54, `js/gps.js`, `supabase/fieldwalking.sql`)

- **Register:** `fieldwalk` (prefix FW, sequential, block size 100). The type option `projectTypes: ['Fieldwalking']` hides it unless the project's type is Fieldwalking. In the other direction, `PROJECT_REGISTERS` limits a Fieldwalking project to `fieldwalk`, `diary` and `staff`, and hides the Matrix tab (`hasMatrix()`). `canSee()` checks the current project, so the tiles, CSV, import and direct links all follow.
- **Fields:**
  - `findType`: a select with optgroups. The new `groups` select option lists the controlled FISH terms in `FIELDWALK_GROUPS`; each group has a colour and a marker shape.
  - `quantity` and `description`.
  - `location`: the new `gps` field type.
- **GPS (`js/gps.js`):**
  - `watchPosition` with high accuracy starts as soon as a new form opens. Each reading replaces the last, unless it's more than twice as bad within 15 s.
  - Stored as `{lat, lon, easting, northing, gridRef, accuracy, at}`. OSGB36 eastings and northings come from `osgb.js`.
  - Sync already copies `location` to `fw_records.latitude/longitude/easting/northing`, and the generated `geom` column (EPSG:27700) gives the point.
  - Quality prompts: no position, or worse than ± 10 m.
- **CSV:** the gps field expands to `easting, northing, grid_ref, gps_accuracy_m, latitude, longitude, gps_time`. It isn't imported.
- **Site plan:** `state.points` now holds fieldwalking finds with a position, drawn in their group colour and shape with a dashed accuracy ring. "Fit" includes the rings. Other record types still take their positions from the QGIS layers.
- **Database (`supabase/fieldwalking.sql`, generated by `tools/make-fieldwalking.mjs` from `FIELDWALK_GROUPS`):**
  - `fw_fieldwalk_group()`
  - the `public.fw_fieldwalking_finds` export view (security_invoker)
  - **`gis.fieldwalking_finds`**: an owner-rights view like the `*_linked` views, so `qfield_editor` can read it without table access. It is read-only. `fid` is a stable bigint hashed from the record id.
  - `gis.fw_fieldwalk_qml()`: builds the default style in `layer_styles`. It is categorised on `find_type`, and each symbol is a GeometryGenerator fill (`buffer($geometry, coalesce("gps_accuracy_m", 0))`, map units, so metres in EPSG:27700; dashed outline, faint fill) plus a SimpleMarker. It is labelled with `find_no` through `gis.fw_set_label`.
  - The setup scripts that loop over the `gis` layers only touch base tables, so the view is left alone.
- **FISH terms:** written from memory, because the thesaurus sites aren't reachable from the build environment. They need checking against the published FISH Archaeological Objects Thesaurus.

### Walked routes, walk conditions and fieldwalking areas (v56, `js/walk.js`)

- **Registers:** `PROJECT_REGISTERS.Fieldwalking` is now `fieldwalk, walk, conditions, diary, staff`.
  - `walk`: noNumber, with the new `noNew` type option (no ＋ tile, no "New" button or Save & new; `#/…/walk/new` redirects). Walks are started from the panel on the Records page and the Walked routes list.
  - `conditions`: a diary-like dated form (group 'site'): `area`, `surface`, `weathering`, `moisture`, `light`, `visibility` (%), `weather`, `notes`.
  - `fieldwalk` gains `area` (text, area-list) and a hidden `walkId`.
- **Project setting:** `lookWidth` ("Look width each side (m)") in `PROJECT_FIELDS`, with `showIf` (Fieldwalking only). `viewProjectEdit` now applies `showIf`.
- **Tracking (`js/walk.js`):** a module singleton, so it survives route changes.
  - `watchPosition` (high accuracy). It skips fixes worse than 15 m and moves under 2 m.
  - Points are `[e, n, acc, seconds]` in `track.segs`; a new segment starts each time tracking (re)starts.
  - It saves to IndexedDB every 5 s, merging onto the latest copy of the record, and on hide/pagehide. It syncs every 60 s.
  - A screen Wake Lock is re-acquired on visibilitychange.
  - The active walk id is kept in localStorage `fr:walk`; `resumeWalk()` runs at boot.
  - The sticky `#walk-bar` under the header shows on every page.
  - Saving the walk form keeps the tracker's latest `track` and `active`. The `track` field type has no `name`, so `readForm` skips it.
- **Area detection:** `fieldwalkAreaAt()` does a point-in-polygon test on the cached `layers.fieldwalking_areas` (the smallest containing area). It fills `area` when the find's GPS changes, and on a new conditions form (from the walk's last fix, or one `getCurrentPosition`), unless the recorder has typed in it. `areaOptions()` lists the fieldwalking areas too.
- **Site plan:** `state.walks` holds every walk record. They are drawn as strips in one `<g opacity>` group, `stroke-width = 2 × lookWidth × k` with butt caps, so overlaps don't darken and gaps show. A centre line sits on top (dashed while live). Tapping a line opens the walk. The live track comes from `walk.onWalk()`. Walks have a "Walked routes" chip; `fieldwalking_areas` has a LOOK entry.
- **Bag label (v57):** `fieldwalk` is in `BAG_TYPES`. The strips are: site code | area; the FW number (full width, `.bag-strip.one`); `E … N …` from `location`, rounded to the metre. Missing values show in red.
- **GPS field:** transient errors (no fix / timeout) no longer stop the watch; only "blocked" does.
- **CSV:** walks export `walk, length_m, sections, look_width_m`; finds export `walk` (the walk number) instead of the id. Walks can't be imported.
- **Database (same generator / `supabase/fieldwalking.sql`):**
  - The `gis.fieldwalking_areas` base table (MultiPolygon). The site-boundary trigger, edit stamps and qfield_editor grants come from the existing helpers.
  - `public.fw_fieldwalk_area(site_code, geom)`: security definer, the smallest containing area. The finds views take `area_no` from it, falling back to the app's typed area.
  - `public.fw_walk_line(track)`: MultiLineString, one part per segment.
  - The `public.fw_walks` and `public.fw_walk_conditions` export views.
  - `gis.walked_routes`, `gis.walked_coverage` (`st_buffer(line, look_width, 'endcap=flat join=round')`) and `gis.fieldwalking_area_coverage`.
  - Default styles via `gis.fw_simple_qml()`.
  - Tested in a rolled-back transaction: two 80 m passes at 1 m each side in a 1 ha field gave 0.032 ha (3.2%), and the find got area F1 and its walk number.

### Munsell soil colours (v53, `js/munsell.js`, `supabase/munsell.sql`)

- **Optional fields:** on deposits (Fill, Layer, Deposit), `munsell` and `munsell2` sit alongside the free-text `colour`. They are plain text fields, so CSV export and import, backups and sync need no special handling.
- **The picker:** "Pick from the chart" shows the soil pages (10R, 2.5YR, 5YR, 7.5YR, 10YR, 2.5Y, 5Y) as value (8 to 2) × chroma (/1 to /8) grids, and the two gley pages as value × hue.
  - Tapping a chip writes e.g. `10YR 4/3 (moist)`. A moist/dry toggle changes the suffix.
  - Typed codes are parsed (`parseMunsell`) and tidied on blur when the box holds only a code.
- **Screen colours:** 387 chips, computed with the `colour-science` Python package from the Munsell renotation data (illuminant C → sRGB, Bradford adaptation). Chips outside sRGB are left out.
  - Codes only: the chart books' colour names are not used.
  - The same table is in `fw_munsell_hex()` in the database, a jsonb literal in an immutable SQL function, so there is no table or RLS to manage.
- **Views:** `fw_contexts` adds `munsell`, `munsell_2` and `munsell_hex`, which reach the linked layers as `context_munsell*`.
- **Quality prompt:** "No colour recorded" is satisfied by either `colour` or `munsell`.
- **To remove it:** revert the commit (app side). In the database, re-run `views.sql` without the three munsell columns (this needs `drop view … cascade` and a rebuild of the linked views, since columns can't be dropped with `create or replace`), then drop `fw_munsell_hex` and `fw_munsell_key`. Saved readings stay in the records' `data` and are simply no longer shown.

### Hand-drawn sketches (v51–v52, `js/sketch.js`, `supabase/sketches.sql`)

- Contexts have a **plan sketch** and a **section sketch** (field type `sketch`). They were on interventions until v148: the intervention fields remain but only show where something was already drawn. The pad is full-screen with pens, labels, eraser and undo.
- Stored in the record as drawn lines, not pixels: `{v:1, w:1000, h:750|500, s:[{c, w, p:[x0,y0,…]} | {c, t, x, y, z}]}`. Typically 1–5 KB, so it syncs and backs up like any other field.
- **⤓ Save as image** and **Export → Download sketches** render PNGs (1600 px wide, with a heading). The ZIP names are `SITE_C<number>_plan.png` / `_section.png` (`I` for older intervention sketches), plus `sketch_files.csv`.
- In the database, `fw_sketch_svg()` / `fw_sketch_image()` draw the same lines as an SVG `data:` URL. `fw_sketch_file()` gives the matching ZIP file name. `fw_contexts` (and `fw_interventions`, for older ones) exposes `sketch_plan_drawn`, `sketch_plan_image`, `sketch_plan_file` (and the section equivalents). They reach every `gis.*_linked` view as `context_sketch_*` (and `intervention_sketch_*`).
- **In QGIS:** use the image column in an HTML map tip or form widget (live; depends on the QGIS/QField build showing SVG data URLs). Or use the file column with an Attachment widget pointing at the unzipped folder (works in QField too).

### Site diary and staff log

- **Diary.** Open to everyone, several entries a day. The **⚑ follow-up** flag is for the project manager.
- **Site story.** `story*` fields on `diary` (shown once `story` is ticked) hold the public version of an entry; `location` is a `manual` gps field, so the GPS doesn't start by itself. The web map's `storyDialog()` keeps its title, intro, order and unticked entries in `fw_projects.data.story`, and `js/story.js` builds one self-contained page. `storyMap()` draws in metres from the site's own corner, so no coordinates are published. `storyScript()` is written into the page, and run from the web map for the preview, where the content security policy blocks inline scripts.
- **Staff log.** Supervisors and admins only, enforced in the database (`fw_is_supervisor()` in the RLS policy on `fw_records`). Exported as `fw_staff_log`, `fw_staff_attendance` (one row per person per day) and a Staff log CSV.

---

## 7. Numbering: registers, blocks and renumbering

- **Registers issue numbers in order.** `numbers.js` finds the first number after everything used and after every block, and it never picks a number inside someone else's block.
- **Number blocks** (`project.blocks = [{ id, type, from, to, who, issued }]`) work like handing a supervisor a block of the paper register.
  - **Issuing.** **More → Number blocks** issues one person a block in **every register at once**: contexts 100, small finds 50, trenches 10, the rest 20. Photos are excluded, because the camera numbers them.
  - **How phones use them.** Blocks sync with the project, and each phone numbers from its own person's block. That means two people working offline cannot collide.
  - **In the number box.** It shows which block a number comes from and how many are left. It warns, and asks again at save, if a number comes from another person's block.
- **Duplicates** from two offline phones are flagged in the list.
- **Renumbering:** change the number and save. Everything pointing at the old number is listed to carry across:
  - finds, samples, bulk finds and drawings;
  - other contexts' relationships;
  - **survey shapes in `gis`** carrying that number (including `context_labels`).

  If the old number is a duplicate, nothing is pre-ticked, so you choose what belongs to this record.

---

## 8. Stratigraphy and the Harris matrix

### Relationships

- **Read as a sentence:** *Context 1001* **is ABOVE** *context 1000*, **is BELOW** *1002*. The other types are CUTS, CUT BY, FILLS, FILLED BY, ABUTS and SAME AS.
- **Two-way.** Saving "1001 fills 1000" gives 1000 "filled by 1001" automatically (`RECIPROCAL`).
- **Certainty.** Each relationship can be marked **probable** or **possible** (tap the chip). Both ends carry the same certainty.

### The matrix (`js/matrix.js` + drawing in `app.js`)

1. **"Same as" groups.** Contexts recorded as the same are merged with union-find (path compression; the lowest number is kept as the root). They draw as one box, e.g. `[1006] = [1010]`, so relationships on either number place them together.
2. **Edges.** "Later than" edges come from `LATER_THAN` (above, cuts, fills) and their reciprocals.
3. **Checks.**
   - **Loops**, found by DFS (including those created through "same as").
   - **Missing contexts**: referenced but not recorded.
   - **Relationships still to confirm** (probable or possible).
4. **Transitive reduction.** Only direct links are drawn. If A > B > C, the A–C line is dropped.
5. **Layering.** Latest is at the top.
   - **Pull-down layering** (v41): each node sits one row above its highest child (min child depth − 1), and empty rows are removed. Short chains don't float at the top.
   - **Waypoints for long lines** (v41): an edge spanning several rows gets invisible dummy nodes (`~line~row`) in each row between. The line is routed through them, so it never passes behind an unrelated box. Without this, a long 1003 → 1002 line once crossed 1013's row and looked like a false link.
   - **Ordering:** barycentric ordering (several sweeps down and up, using up/down adjacency maps) reduces crossings.
6. **Drawing.**
   - **Symbols.** Cuts show in `[ ]`, deposits in `( )`, and probable or possible links are dashed.
   - **Draggable boxes** (v38). Lines follow a dragged box. The layout is saved on the project (`matrixLayout`) and syncs to the team. **Reset layout** returns to automatic.

     A saved drag can hold an old layout in place (this is what kept the 1003/1013 problem visible until reset).
7. **Group by intervention** (`groupByLane`, v149). A column and frame per intervention, sharing the site-wide rows. "Same as" groups split into one box per intervention. Links that share neither end run at different heights between rows. Dragged positions are in `matrixLayoutGrouped`.
8. **Spot dates** (`js/dating.js`, v149). A context's date is its latest find period. A find is flagged as likely redeposited when its period ends on or before the start of the spot date of a stratigraphically earlier deposit (or of its own context). Nothing is flagged while there are loops.
9. **Shared drawing** (`js/matrix-view.js`, v153). The app and the web map draw with the same code. The database has its own version for QGIS and the archive: `gis.fw_matrix_info(project)` works out the dates by the same rules, and `gis.fw_matrix_svg(contexts, info)` draws one intervention in its frame. **Change the dating rules in both places.**
10. **Modelled dates** (`js/chronology.js`, v166). One date for each deposit, constrained by the matrix, sampled by Gibbs with joint redraws of linked pairs; three runs are compared (R below 1.05) and lengthened if they disagree. Each find's date range is most likely, with a slow tail later (residual finds) and a short one earlier (intrusive finds): the chances are in `WEIGHTS` and are judgements, so agree any change with a specialist. Undated deposits stay out of the sampling and are read off from their neighbours. Random numbers are seeded and the order fixed, so the same records give the same dates everywhere. Specialist fields (`dateFrom`, `dateTo`, `dateUse`, and `labCode`, `c14Age`, `c14Error` on samples) are office-only and live in the record's `data`.
11. **Modelled dates in the database** (`supabase/modelled-dates.sql`, v167). The database can't run the model, so a supervisor saves its results from the web map: `fw_model_runs` (one row per project) and `fw_modelled_dates`. Saving works the dates out again from fresh records and is refused if any changed meanwhile (`fw_dating_key`). A trigger on `fw_records` marks the run `stale` when a change could alter the dates: `fw_dating_part()` decides which fields count, so **keep it in step with `gatherEvidence()`**. `fw_contexts` has the `modelled_...` columns, which every linked layer and sheet picks up; `gis.fw_matrix_info()` adds them to the drawn matrices.

---

## 9. Offline storage and sync

### IndexedDB stores (`db.js`)

| Store | Key | Contents |
|---|---|---|
| `projects` | `id` | `{ id, siteCode, name, blocks, matrixLayout, ... }` |
| `records` | `id` (indexes `projectId`, `[projectId,type]`) | `{ id, projectId, type, number, ...fields }` |
| `files` | `id` (index `recordId`) | Photo blobs: `{ id, recordId, projectId, blob, name, mime, path }` |
| `layers` | `siteCode` | Cached GIS layers for the Site plan: `{ siteCode, layers, fetched }` |

Every item carries `updated` (ISO time), `updatedBy` (email), `dirty` (not yet uploaded) and `deleted` (soft delete waiting to sync).

### The sync loop (`sync.js`)

- **Triggers.**
  - `syncSoon()` runs 1.5 s after an edit, which batches quick saves.
  - `syncNow()` runs on demand, on coming online and when the app becomes visible.
  - Auto-sync also runs on a timer while open.
  - Only one sync runs at a time; a request made during a run queues one more.
- **Push.**
  - Dirty `projects` and `records` are upserted in chunks of 200 to `fw_projects` and `fw_records`.
  - Then dirty files are uploaded to Storage at `fieldwork-photos/<projectId>/<recordId>/<fileId>.<ext>`, and their `fw_files` row is upserted.
  - An item is marked clean only if it wasn't edited again during upload.
- **Pull.**
  - For each table, rows with `synced_at > cursor − 2 min` are fetched in pages of 1,000, ordered by `synced_at`. The 2-minute overlap catches slow commits.
  - Rows are applied unless the local copy is dirty and newer.
  - Deleted rows are removed locally.
  - The cursor is stored per table.
- **Then, in the same run:**
  1. pending GIS value edits are flushed (`flushGisPending`);
  2. the site layers of every project are refreshed (at most every 10 minutes unless forced).
- **Conflict rule: last edit wins.** The database trigger `fw_on_write` refuses an update whose `updated_at` is older than the stored one. That way, a phone that was offline all day can't overwrite newer work. It also stamps `synced_at` and `synced_by` (from the JWT email).
- **Status chip** (top right): **✓ Synced**, **↑ 3 to sync**, **Offline · 3** or an error.

### Single-device mode

If `config.js` is empty, there is no sign-in and no sync. Data stays on the device until exported.

---

## 10. The database (Supabase / PostgreSQL)

### Core tables (`supabase/schema.sql`)

| Table | Columns |
|---|---|
| `fw_team` | `email`, name, initials, role (`admin` / `supervisor` / member) |
| `fw_projects` | `id`, `site_code`, `name`, `data jsonb`, `deleted`, `updated_at`, `updated_by`, `synced_by`, `synced_at` |
| `fw_records` | `id`, `project_id`, `type`, `number`, `data jsonb`, legacy `latitude/longitude/easting/northing`, generated `geom Point 27700`, `deleted`, stamps |
| `fw_files` | `id`, `record_id`, `project_id`, `path` (in the `fieldwork-photos` bucket), `name`, `mime`, `deleted`, stamps |

- **Record storage.** Each record keeps all its fields in `data` (JSON). The `fw_*` views flatten them into ordinary columns.
- **Indexes:** `(project_id, type)`, `synced_at` on each table, `record_id`, and GiST on `geom`.
- **Helper functions:** `fw_is_member()`, `fw_is_admin()`, `fw_is_supervisor()`, all based on `auth.jwt() ->> 'email'` and `fw_team`.
- **Row-level security** is on every table:
  - the team reads the team, and admins manage it;
  - the team can do everything on projects, records and files;
  - except that staff-log records are visible only to supervisors and admins.
- **Storage policies:** team members can read, add, change and remove objects in `fieldwork-photos`. The bucket is private.

### Export views (`supabase/views.sql`, generated)

`views.sql` is **generated by `tools/make-views.mjs` from `schema.js`**. It flattens `data` into one typed column per form field. All views are `security_invoker = true`, so RLS still applies.

- `fw_trenches`, `fw_contexts`, `fw_interventions`, `fw_finds`, `fw_bulk_finds`, `fw_samples`, `fw_photos`, `fw_drawings`
- `fw_features` (legacy)
- `fw_relationships`: one row per relationship, for matrix tools
- `fw_photo_files`: one point per stored image, for older in-app photos
- `fw_site_diary`, `fw_staff_log` and `fw_staff_attendance` (`site-diary.sql`)

After changing `schema.js`, run `node tools/make-views.mjs`, then run the new `views.sql`. It ends by rebuilding the linked views.

---

## 11. The GIS side (`gis` schema)

### Layers

These are the survey layers, drawn in QGIS/QField. All are in EPSG:27700, and each has `fid`, `geom`, `site_code`, `edited_by` and `edited_at`.

| Layer | Geometry | Key attribute(s) |
|---|---|---|
| `excavated_slots` | Polygon | `intervention_no`, `context_no` |
| `limit_of_excavation` | Polygon | `area_no` (= context **Area**) |
| `trench_location` | Polygon | `trench_no` |
| `watching_brief_area_monitored` | Polygon | — |
| `site_plan` | Polygon/line | `feature_no` |
| `plan_digitisation_template` | Line | Plan lines |
| `section_drawing_template` | Line | Section lines |
| `break_of_slope` | Line | — |
| `levels` | Point | `height`, `context_no` |
| `context_labels` | Point | `context_no`, `notes` (new in v40) |
| `drawing_points` | Point | `drawing_no` |
| `small_finds` | Point | `find_no` |
| `bulk_finds` | Point | `context_no`, finds type |
| `enviro_samples` | Point | `sample_no` |
| `ground_control_points` | Point | `point_no` (`1.1` = point 1 of photogrammetry model 1; without a dot, site control) |
| `site_boundary` | Polygon | `site_code` (the red line) |

New tables with a `site_code` column are picked up automatically by the app (`fw_site_layers` is generic).

### Triggers on every layer

| Trigger | Set up by | What it does |
|---|---|---|
| `fw_fill_fid` | `gis-fid.sql` (`gis.fw_autonumber_fids()`) | Fills `fid` from a sequence when the client leaves it empty. QFieldCloud needs this to add shapes |
| `fw_gis_stamp` | `gis-edit.sql` | Sets `edited_at = now()` and `edited_by` (see below) |
| `fw_site_code_from_boundary` | `site-boundary.sql` | A shape inside a `site_boundary` polygon takes its site code (the smallest boundary wins). Moving a boundary re-codes its shapes (`fw_boundary_recode`) |

**Edit stamp logic** (`public.fw_gis_stamp`). A name set by the client is kept: for example, the QGIS default value `@user_full_name` with "apply on update". Otherwise the stamp is chosen in this order:

1. the app editor's name, from the session setting `fw.editor` (set by the RPCs);
2. **"QGIS / database"** if the user is `postgres`;
3. **"QGIS desktop (qfield_editor)"** if `application_name` contains "desktop";
4. **"QField (qfield_editor)"** otherwise.

### Styles

- **Storage.** QGIS saves styles to `public.layer_styles` (*Save as Default → Datasource Database*). The QML XML is stored there.
- **Reading them.** `fw_site_styles()` parses each layer's renderer and symbols into JSON (via `fw_qgis_symbol`) for the app.
- **Helper functions** keep QML edits scriptable and repeatable:
  - `gis.fw_set_label(qml, expr, is_expr)` and `gis.fw_label_xml`;
  - `gis.fw_form_field`, `gis.fw_drop_form_field` and `gis.fw_set_alias`.
- **The context-labels style** is a small grey dot with a bold `context_no` label and a white halo. The dot is there so the point can be tapped and moved.

### Linked views (`supabase/linked-views.sql`)

`gis.fw_build_linked_views()` builds a `gis.<layer>_linked` view for every layer that carries a record number. Each view has **every field of every app form** joined on, with column names prefixed by type: `context_colour`, `find_material`, `intervention_percent_excavated`, `trench_depth_max`…

- **Whole chain.** A small find carries its find record, its context, and that context's intervention, feature and trench.
- **`<type>_recorded`** is a boolean that is true when the app has the record. Style "surveyed but not recorded yet" from it.
- **Measures:** polygons get `area_m2` and lines get `length_m`.
- **Slots repeat once per context.** `excavated_slots_linked` gives one row per context dug in the slot: its own `context_no` plus every app context with that intervention. `fid = slot fid × 1000 + n`, so it stays unique (QGIS and QField require that), and `slot_fid` keeps the original.
- **Heights for 3D blocks** (`gis.fw_slot_heights()`, `supabase/slot-heights.sql`): `z_base`, `z_top`, `z_thickness`, `rel_base`, `rel_top`, `z_from`, `z_check` on `excavated_slots_linked`.
  - Deposits are stacked by relationship inside the first cut beneath them; a skeleton doesn't lift the fill round it; a recut starts from the top of what it cuts.
  - The stack is hung from a `Base of cut` level, else a `Top of context` level. With neither, only the `rel_` columns are filled.
  - Nothing is stored. The function works out every slot once per read of the view (about 0.2 s for 5,000 contexts).
- **Slots in 3D on the web map** (`js/slots3d.js`, on the shared `js/stage3d.js`): the same heights through `public.fw_slot_heights(project)` (team, and clients of that project).
  - Sides are vertical unless one cut's slot has both a top and a base of slope line; then the cut's side is a straight slope between them and the fills are cut off where they meet it.
  - It exports a PNG or a GLB.
- **Other layers:**
  - `site_plan_linked.slot_contexts` and `slot_interventions` list the contexts and interventions in slots crossing each feature.
  - `limit_of_excavation_linked` gives `contexts_in_area` and `contexts_recorded`.
  - `drawing_points_linked.drawing_contexts` comes from the drawing record. Points surveyed as `3.1`, `3.2`… all link to drawing 3 (`drawing_point` = 1, 2…).
  - `bulk_finds_linked` totals bulk finds (`bulk_recorded`, `bulk_materials`, `bulk_count`, `bulk_weight_g`).
- **Bulk finds type mapping** (`gis.fw_bulk_survey_type`): Animal / Human / Burnt bone → **Bone**; Flint / Burnt flint → **Lithic**; Iron → **Metal**; Slag → **Industrial Residue**; anything else → **Unsure**.
- **How the views read app data.** They read through **private copies** of the export views in schema `fw_private`. That lets `qfield_editor` read the linked views without access to the app's own tables.
- **Styles follow.** `gis.fw_copy_linked_styles()` copies each base layer's default style to its `_linked` view. The trigger `fw_layer_style_follow` on `layer_styles` re-copies whenever a base style is saved.
- **Rebuild:** `select gis.fw_build_linked_views();`

### Context labels (`supabase/context-labels.sql`, v40 + v46)

- **Table** `gis.context_labels`:
  - `fid` (identity), `geom Point 27700`, `context_no varchar(20)`, `notes`, `site_code`, `edited_by`, `edited_at`;
  - GiST index, the three standard triggers, and grants to `qfield_editor`;
  - a default style and form in `layer_styles`, and a `context_labels_linked` view.
- **RPC** `public.fw_context_label(p_site_code, p_action, p_fid, p_context_no, p_x, p_y)`:
  - `SECURITY DEFINER`, and requires `fw_is_member()`;
  - sets `fw.editor` to the team member's name;
  - checks the point is inside the British National Grid range;
  - actions are `add`, `move` and `delete`;
  - returns `{ props, geom }`, or null for delete;
  - `EXECUTE` is granted to `authenticated` only.
- **Renumbering** a context in the app renumbers its labels.

---

## 12. The Site plan tab

`js/plan.js` is a self-contained SVG map.

- **Data.** `fw_site_layers(site_code)` returns GeoJSON-like features per layer (`SECURITY DEFINER`, members only, filtered by `site_code`).
  - Layers are cached in IndexedDB (`layers` store) and refreshed at most every 10 minutes, or by **↻ Update layers**.
  - The plan works fully offline from the cache.
- **View.** Pan, pinch, wheel zoom, **＋ / －** and **Fit all**.
  - **Scale range:** `K_MIN = 0.0002` px/m (the whole of Britain) to `K_MAX = 400` px/m.
  - **Small features** become dots when too small to see, so far-away layers are easy to find.
  - **Scale bar** uses "nice" lengths.
- **Layer look.** `LOOK` gives each known layer a label, fallback colour, tag attribute and the zoom at which tags appear (`tagZoom`). The **QGIS styles** toggle draws with the saved QGIS style instead.
- **Chips and finding.**
  - **Chips** toggle layers, and **Zoom to…** jumps to one layer.
  - **Find a feature:** pick a layer, then a feature (e.g. *Intervention 1*), and the map zooms to it with its card above the map.
- **Tapping a feature.** Hit-testing uses point-in-ring, segment distance and point radius. The tapped feature opens a card with:
  - its attributes, minus hidden ones like `fid`, `site_code` and the stamps;
  - **link buttons** to the app record (context, find, sample, drawing, intervention, trench), returning to the same map view after saving;
  - **＋ Create …** when the shape carries a number the app hasn't recorded;
  - **Check out intervention** for an unissued intervention number;
  - **✏️ Edit attributes**, which uses the same dropdowns as the QGIS form (`fw_gis_forms`) and saves via `fw_update_gis_feature`. Read-only fields include `easting`, `northing` and `area_m2`.
- **Context labels from the app** (v46):
  1. Tap the **tag button** (shown when sharing is on). A banner reads "Tap where the label goes" and the cursor becomes a crosshair.
  2. Tap the map. A pending marker appears, and a small form asks for the **context number**, with a datalist of the app's contexts.
  3. Use **Save to GIS**, **Pick another spot** or **Cancel**.
  4. Tap an existing label for **✥ Move** (tap the new spot) or **Delete label** (asks to confirm).

  `sync.contextLabel()` calls the RPC and patches the cached `layers.context_labels`, so the change shows at once. It needs signal.
- **Trench plan.** The same renderer, embedded at the bottom of each trench form and zoomed to the trench.
  - It lists what's inside the trench.
  - **📐 Fill dimensions from the outline** uses the minimum rotated rectangle to give length, width, area and orientation.
- **Timeline** (v151–152, `js/timeline.js`, shared with the web map). `shapeDater()` dates a shape from `date_added`, which `supabase/date-added.sql` fills on every gis layer (trigger `fw_zz_date_added`; records get theirs from `fw_records_a_date`). A phone's older cached layers fall back to `excavated_date`, `survey_date` or `located_on`, then the linked record, then the first step on or after `edited_at`, or the last step. `site_boundary` and `scheduled_monuments` are on the first step. `buildTimeline()` groups shapes and records into the days that added something, and `openTimeline()` is the player. The Site plan skips later shapes when drawing and hit-testing; the web map tags each Leaflet layer with `tlDay` and hides later ones with CSS, which keeps the drawing order.
- **Colour-vision palettes** (`CVD_LOOK`, Okabe–Ito) with marker shapes and dashed lines.

---

## 13. Two-way links between records and shapes

The mapping lives in `js/shape-fields.js`.

### Shape → record

These shape values are copied into the matching app record when it is created and on every later edit:

| Shape | App record |
|---|---|
| `trench_no` | Trench |
| `intervention_no`, `feature_no`, `context_no` | The same fields |
| `height` | Level (m OD) for finds and samples |
| Finds type | Material (or Object if it isn't a material) |
| Sample type | Type |
| Bucket count | No. of tubs |
| Drawing sheet and type | Sheet and type |

Some columns are never copied: `fid`, `id`, `site_code`, the stamps, `easting`, `northing`, `source_layer`, `import_note`, `last_user`, `area_m2` and `survey_date`.

### Record → shape

`recordToShapes(type, before, after, cache)` works out which shapes carry the record's number and what to change.

- Edits go through `setGisValues`, and are **queued offline** and flushed at the next sync.
- **Identity columns** (`find_no`, `sample_no`, `drawing_no`, `intervention_no`, `feature_no`) are only renumbered on shapes that *are* that record. Moving context 1000 to another intervention won't renumber the slot.
- **Dropdown values QGIS doesn't list** are left alone.

### Creation from shapes

Typing a number into a shape's attributes that the app has no record for creates the record. It is prefilled with the shape's trench, intervention, feature and context.

---

## 14. QGIS, QField and QFieldCloud

### Login: `qfield_editor` (`supabase/qfield-login.sql`)

- A `LOGIN NOINHERIT` role. It can select, insert, update and delete on `gis` layers, and select on `_linked` views and `layer_styles`.
- It **cannot** see the app tables, the team, or change structure or styles.
- It is created **without a password**. The owner sets one in the Supabase SQL editor (`alter role qfield_editor password '…'`). The password is never shared in chat or committed.

### Connection

QFieldCloud needs IPv4, so connections go through the **Supabase Session pooler** (port 5432). The direct `db.<ref>.supabase.co` host is IPv6 only. A `pg_service.conf` entry looks like this:

```
[fieldwork]
host=aws-1-eu-west-1.pooler.supabase.com
port=5432
dbname=postgres
user=qfield_editor.<project-ref>
password=…
sslmode=require
```

- **QGIS:** a PostGIS connection with *Service* = `fieldwork` and no saved credentials, so no password is stored in the `.qgz`.
- **QFieldSync:** editable layers are set to **Offline editing**; `_linked` views are set to **Copy** or left out.
- **QFieldCloud:** **Secrets → pg_service** holds the same text. Then package.

### Practical notes

- **Loading styles.** QGIS loads a database style only when a layer is *added*. For a layer already in a project, use *Load Style → From database*.
- **Edit names.** For QGIS/QField edits to carry a person's name, set the `edited_by` default to `@user_full_name` with *Apply default value on update*.
- **`site_code`.** `tools/qgis-site-code-defaults.py` sets the `site_code` default from the site boundary on every layer in a project.
- **ArcGIS Pro** can connect with the same details (*Insert → Connections → New Database Connection → PostgreSQL*).

---

## 15. Security model

| Who | How they authenticate | What they can reach |
|---|---|---|
| Field staff (app) | Supabase Auth, email + password. Public sign-up is **off**; admins add people to `fw_team` and Auth | `public` app tables via RLS (team members only); staff logs only if supervisor or admin; `gis` **only through** `fw_site_layers`, `fw_site_styles`, `fw_gis_forms`, `fw_update_gis_feature` and `fw_context_label` |
| QGIS / QField / QFieldCloud | `qfield_editor` via `pg_service` (password held in the service file and the QFieldCloud secret) | `gis` layers (edit), `_linked` views and styles (read) |
| Office admin | `postgres` | Everything. **Never** used in a field project |

Other points:

- **What the app holds.** It contains only the Supabase URL and the **anon/publishable** key (`config.js`). That is safe to publish, because RLS and membership checks do the protecting. The service-role key is never used.
- **The `gis` schema is not in the REST-exposed schemas.** Every RPC that touches it is `SECURITY DEFINER` with a fixed `search_path`, checks `fw_is_member()`, and is granted to `authenticated` only.
- **Every write is attributed:** `synced_by` / `updated_by` on records, and `edited_by` / `edited_at` on shapes.
- **Deletes are soft** for records. GIS deletes, such as a label, are real deletes, but they are stamped up to the point of deletion.

---

## 16. Exports and getting data out

| Want | How |
|---|---|
| Register spreadsheets | App **Export** tab → CSV per record type (works offline), or the Supabase Table Editor on a `fw_*` view → Export CSV |
| Full backup | App **Export → Full backup** (JSON including photos as data URLs), which can be imported on another device. **Do this daily**: browser storage can be cleared by the device |
| Photos (older in-app images) | **Export → Download photos**: a ZIP named `SITE_P12_<id>.jpg`. In QGIS, add `fw_photo_files` with an Attachment widget pointing at the folder |
| Matrix data | `fw_relationships` view |
| Live GIS | `gis.*` and `gis.*_linked` in QGIS / ArcGIS Pro |
| Staff hours | Staff log CSV, or `fw_staff_attendance` |
| Raw | `fw_projects`, `fw_records`, `fw_files` and the `fieldwork-photos` bucket |

### Import (CSV)

`js/import.js`, from **More → Export → Import (CSV)**, reads a register CSV back into the app:

- **Columns:** the same columns as the export, or the form labels (e.g. *Context no.*). Unknown columns are ignored and listed. Read-only columns (`updated`, `interpretation_history`) are skipped. The parser handles quotes, the UTF-8 BOM and Excel's semicolon CSVs.
- **Matching:**
  - by number, with the prefix stripped (`SF7` → 7);
  - photos by camera + JPEG number (0101 = 101);
  - bulk finds by context + material;
  - diary entries by date, time, name and notes.
- **Values:**
  - yes/no cells (Y, yes, x, 1…);
  - numbers (thousands commas allowed);
  - dates (25/03/2026 or ISO);
  - choices are matched case-insensitively; anything else is kept and flagged.
- **Preview:** shows new records, existing records that differ, unchanged rows, and skipped rows (no number or a duplicate within the file), with a reason for each. Existing records are only updated if you tick the box. Filled-in cells replace values and blank cells never wipe anything. Relationships are added, not replaced.
- **Saving:** works like the forms:
  - `db.save` marks records for sync;
  - a changed interpretation goes into `interpretationHistory`;
  - a context's feature is filled from its intervention, and a bulk find's, drawing's or model's intervention from its context;
  - stratigraphic relationships get their reciprocals.

  GIS shapes are not changed by an import.
- **Not supported:** the staff log, whose export has one row per person per day.

---

## 17. Accessibility and field usability

- **Field layout** (v25 redesign):
  - bottom navigation;
  - full-screen plan;
  - large touch targets;
  - **sun mode**, a high-contrast theme for bright light;
  - quicker forms with "Save & new".
- **Personal app colours** (More → App colours): each person picks a ready-made **colour scheme** (Estuary, Oxford blue, Moss, Heather, Terracotta, Graphite: a main colour plus three matching greys for the background, lines and header bar, each checked for contrast) and/or single header, button and highlight colours from a Munsell-style chart (hue pages, value rows, chroma columns, like a soil chart). The choice stays on that phone and follows the signed-in account to other phones. The app nudges a colour lighter or darker on the same hue page if it would be hard to read, and sun mode ignores the chosen colours.
- **Colour vision modes** (More → Colour vision): red–green or blue–yellow safe palettes (Okabe–Ito) for warnings and the site plan. Marker shapes and dashed lines mean colour is never the only clue.
- **Plain-language prompts.** Stratigraphy reads as sentences, helpers use pictures, and quality prompts suggest rather than block.
- **Update prompt.** The app always checks the server for a new version and offers a reload, so phones don't stay on stale code.

---

## 18. Deployment, updates and testing

- **Hosting:** GitHub Pages, deployed from the working branch, served as-is (`.nojekyll`).
- **Releases.** Bump `const VERSION` in `sw.js` on every change (now **v46**). New JS files must be added to the service worker's `FILES` list (e.g. `helpers.js`). Installed apps pick up the new cache on the next launch, and the update prompt offers a reload.
- **Local run:** `python3 -m http.server 8000`. There is no build step.
- **Database changes** are kept as idempotent SQL files in `supabase/` and applied in the Supabase SQL editor or as migrations.
  - **Order for a new database:** `schema.sql` → `views.sql` → `linked-views.sql` → `site-plan.sql` → `gis-edit.sql` → `gis-fid.sql` → `site-boundary.sql` → `qfield-login.sql` → `site-diary.sql` → `context-labels.sql` → `context-sheet-render.sql` → `context-sheets.sql` → `context-sheets-style.sql` → `print-views.sql` → `sample-sheets-style.sql` → `drawing-scans.sql` → `level-contexts.sql` → `security-hardening.sql` (plus `gis-tidy.sql` / `gis-forms-dec26.sql` for an existing survey).
- **Testing.**
  - **Browser:** headless Chromium (Playwright) against a local server with a **fake Supabase** client. Each feature is tested end-to-end with no page errors. Examples:
    - matrix layout;
    - helpers producing "mid greyish brown";
    - the context picker giving "1003, 1004";
    - Save & new carrying 0101 → 0102;
    - adding, moving and deleting labels.
  - **Database:** functions are tested inside transactions that are **rolled back**, with JWT claims set to a team member. Live data is never changed by tests.

---

## 19. File map

| File | Purpose |
|---|---|
| `index.html`, `manifest.webmanifest`, `icons/` | App shell and PWA install metadata |
| `config.js` | Supabase URL and anon key (empty = single-device mode) |
| `sw.js` | Service worker: versioned offline cache |
| `css/styles.css` | All styles, including sun mode, CVD, builders, whiteboard and plan banner |
| `js/app.js` | Screens, forms, registers, matrix, team and exports UI |
| `js/schema.js` | Record types, fields and word lists: **the place to customise** |
| `js/db.js` | IndexedDB wrapper |
| `js/sync.js` | Auth, sync, Storage and GIS RPCs |
| `js/plan.js` | Site plan and trench plan |
| `js/qgis-style.js` | QGIS style interpreter |
| `js/shape-fields.js` | Shape ↔ record field mapping and geometry measures |
| `js/matrix.js` | Stratigraphic checks and Harris matrix layout |
| `js/matrix-view.js` | Draws the matrix for the app and the web map (styles in `css/matrix.css`) |
| `js/dating.js` | Spot dates and likely redeposited finds for the matrix |
| `js/chronology.js`, `js/chronology-view.js`, `js/intcal20.json` | Bayesian dates for the matrix, their panel, and the radiocarbon curve |
| `js/numbers.js` | Number blocks |
| `js/helpers.js` | Colour, inclusions and profile helpers; context picker; photo board |
| `js/export.js` | CSV, ZIP and backup |
| `js/import.js` | CSV import: parse, match, preview plan |
| `js/osgb.js` | WGS84 → BNG and grid references |
| `js/vendor/supabase.js` | supabase-js (MIT) |
| `supabase/schema.sql` | Tables, team, RLS and storage policies |
| `supabase/views.sql` | Generated export views |
| `supabase/sketches.sql` | Sketch → SVG picture and file-name functions for QGIS (run before views.sql) |
| `supabase/modelled-dates.sql` | Modelled (Bayesian) dates saved for QGIS and the printed sheets (run before views.sql) |
| `supabase/munsell.sql` | Munsell code → approximate hex colour for QGIS (run before views.sql) |
| `supabase/fieldwalking.sql` | Fieldwalking: export views, `gis.fieldwalking_areas`, finds, walked routes, coverage and area-coverage layers and styles (generated) |
| `js/walk.js` | Walked-route tracking: GPS track, wake lock, walking bar, resume after reload |
| `supabase/site-diary.sql` | Diary/staff-log views and supervisor policy |
| `supabase/site-plan.sql` | `fw_site_layers`, `fw_site_styles`, `fw_qgis_symbol` |
| `supabase/gis-edit.sql` | Edit stamps, `fw_gis_forms`, `fw_update_gis_feature` |
| `supabase/gis-fid.sql` | `fid` autonumbering |
| `supabase/site-boundary.sql` | Red-line boundary and site-code triggers |
| `supabase/scheduled-monuments.sql` | Historic England scheduled monuments layer (read-only), fetched by the `fw-scheduled-monuments` Edge Function; the app alerts anyone whose GPS puts them inside one |
| `supabase/linked-views.sql` | `_linked` views and style copying |
| `supabase/qfield-login.sql` | `qfield_editor` role |
| `supabase/gis-tidy.sql`, `gis-forms-dec26.sql` | One-off tidy of the survey layers, forms and labels |
| `supabase/context-labels.sql` | Context labels layer, style and `fw_context_label` RPC |
| `tools/make-views.mjs` | Generates `views.sql` from `schema.js` |
| `tools/qgis-site-code-defaults.py` | QGIS script: `site_code` defaults from the boundary |

---

## 20. History of the build

57 commits, 25 November – 10 December 2026.

| Date | Milestone |
|---|---|
| 25 Nov | Offline-first recording app; team sharing with Supabase sign-in and sync |
| 28 Nov | GitHub Pages hosting; feature and intervention registers |
| 29 Nov | Photo ZIP export; `fw_photo_files` for QGIS |
| 7–8 Dec | **Site plan tab** with every QGIS layer and saved QGIS styles; attribute editing with edit stamps; find a feature; records ↔ shapes in both directions; create records from shapes; trench forms linked to `trench_location` with a trench plan; `_linked` views; `qfield_editor`; `fid` autonumbering; site boundary; **field usability redesign** (bottom nav, sun mode) |
| 9 Dec | Bulk finds by context and type; interpretive confidence, quality prompts, interpretation history and FISH word lists; removal of top level; bag, tub and bucket label pictures; instant updates; **number blocks** and renumbering; DSLR photo register; licence and colour-vision modes |
| 10 Dec | Site diary and staff log; QGIS desktop vs QField stamp; slot-per-context linked views; LOE areas; **Harris matrix** with same-as groups (v37) and draggable boxes (v38); **GPS removed** (v39); **context label layer** (v40); matrix long-line routing (v41); **recording helpers and photo board** (v42); photo register context picker (v43); two-shot instruction and Save & new (v44); **feature register removed** (v45); **context labels placed from the app** (v46) |

---

## 21. Known limits and possible next steps

### Limits

- **GIS writes from the app need signal.** They are not queued like records, because QField has its own offline copy and conflicts would be hard to resolve. Value changes caused by *record* edits **are** queued.
- **Last edit wins** for records edited by two people at once. There is no field-level merge.
- **Supabase free plan:**
  - The project pauses after 7 days unused (open the dashboard to wake it). Phones keep everything meanwhile.
  - Storage is about 1 GB (roughly 2,500 shrunk photos).
- **Browser storage can be cleared** by the device, so a daily full backup is essential.
- **QGIS styles in the app** cover the common renderers and symbols, not every QGIS feature (e.g. geometry generators).
- **Legacy data.** Old feature records are hidden, not deleted. `fw_records` still has legacy lat/long/easting/northing columns, and `fw_features` remains as a view.

### Possible next steps

- A "with board / without board" field on photos.
- Delete old feature records and drop the `fw_features` view.
- Route matrix lines around manually dragged boxes.
- Update the *Features list* document (context sheet field guide) for the v42–v46 changes.
- Queue context-label edits offline, with a conflict check against QField edits.

### Metal detecting survey (v80, `detect` register)

- **Project type:** `Metal detecting` is a new option. `PROJECT_REGISTERS['Metal detecting']` is `detect, walk, conditions, diary, staff`, and `walk` and `conditions` use `projectTypes: WALKED_PROJECTS` (Fieldwalking and Metal detecting). `lookWidth` shows for both project types, labelled "Look / sweep width each side (m)".
- **Register:** `detect` (prefix MD, block size 100, `hasImages`).
  - Its fields are `findType` (a select grouped by `DETECT_GROUPS`, each group with a colour and marker shape), `material`, `quantity`, `period`, `description` and `location` (gps).
  - Also `area`, `depth` (cm), `horizon` (found in), `signal`, `completeness`, `condition`, `kept`, `treasure`, `flo`, `pasId`, `recorder` ("Found by"), `date` and a hidden `walkId`.
  - `check()` warns on a missing or poor GPS position, on "Other" with no description, on a find from the subsoil (stop and tell the supervisor), on possible Treasure not yet reported to the FLO (14-day coroner rule), and on a find deeper than 30 cm with no layer given.
- **Walks:** `walk.startWalk()` sets `survey: 'detecting'` on walks in metal detecting projects. The walk form then shows `detector`, `coil` and `settings` (`showIf: r.survey === 'detecting'`). New walk conditions in those projects get `survey: 'detecting'` and show `interference`.
- **App:** the fieldwalking code paths now also cover `detect`: walk tagging, area fill from `fieldwalking_areas`, the bag label (`BAG_TYPES`), Site plan points (`findGroup()` colours by `DETECT_GROUPS`), the CSV `walk` column, the FISH object list and the CRM mapping.
- **Database:**
  - `supabase/metal-detecting.sql` (generated by `tools/make-metal-detecting.mjs`) adds `fw_detect_group()`, `public.fw_metal_detecting_finds`, `gis.metal_detecting_finds` and `gis.fw_detect_qml()`.
  - `fieldwalking.sql` (regenerated) appends `survey`, `detector`, `search_coil` and `detector_settings` to `fw_walks`, and `survey` and `detector` to `gis.walked_routes`. It appends `detector_interference` to `fw_walk_conditions`, and counts `detect` finds in `walked_routes.finds` and the area coverage.
  - The generator was first brought back in line with the hand-made security-hardening edit to `fw_fieldwalk_area()`.
  - Tested on a local PostGIS database: it upgrades from the previous `fieldwalking.sql`, re-runs cleanly, and the views return the expected rows.

### OpenStreetMap background (v81, `js/basemap.js`)

- **Maps covered:** both maps are `renderPlan()` (the Site plan and the trench map). `basemapSVG()` converts the screen corners to WGS84 with `bngToWgs84()`, a Newton inverse of `wgs84ToBNG`.
- **Tiles:** it picks the zoom where a tile pixel is about a screen pixel (at most z19), with a cap of 64 tiles. Each tile is an `<image>` with `matrix()` mapping the unit square onto where three of its corners land in BNG, which takes care of grid convergence. The worst error tested is 0.001 px.
- **Toggle:** localStorage `fr:basemap` (on unless `off`), set from the Layers & find chip or the More switch.
- **Snapshots:** an SVG drawn as an image can't load external tiles, so `drawBasemapOnCanvas()` draws them onto the canvas (`crossOrigin = anonymous`). The attribution is printed on.
- **CSP and caching:** `img-src` allows `https://tile.openstreetmap.org`. The service worker ignores cross-origin requests, so tiles are never kept for offline use.
- **Accuracy:** the Helmert WGS84 → BNG conversion (about 5 m) and OSM's own accuracy mean the background can sit a few metres off surveyed layers.

### Drafts (v157, `js/drafts.js`)

- **Storage:** a separate IndexedDB database, `opentrowel-drafts` (stores `drafts` and `photos`), so `fieldworker-recording` keeps its version. On this phone only: never synced or backed up. `sync.signOut()` wipes it.
- **What is kept:** only the fields that differ from when the form opened (`values`), with what they held before (`base`), so a team edit to another field isn't overwritten. Relationships are merged (`mergeRels`). "~" keys are parts of the form that aren't record fields.
- **When:** 0.4 s after a change, on leaving the form, and when the app goes to the background. Only after the person has done something: a GPS fix or an auto-filled field alone doesn't make a draft.
- **Addresses:** a new record's page changes from `/new` to `/<id>` once it has a draft, so reopening the app brings it back.
- **For new form parts:** anything not in a named input must be added to `snapshot()` in `viewRecord`, and read from the form, not the page (the page has already changed when the form is left).

### Make it work for me (v159, `js/comfort.js`, `css/comfort.css`)

- **How:** each setting is a `data-` attribute on `<html>`, kept in `localStorage` (`fr:comfort`). Add a setting to `SETTINGS` and style its attribute.
- **Light or dark:** colours stay in ordinary `@media (prefers-color-scheme: …)` rules. Choosing one by hand switches those rules on or off (`applyScheme`), so write that media query on its own, not combined with others.
- **Text size** scales the root font size: use rem or em for text, not px (map and matrix labels are px on purpose).
- **Movement:** use `glide()` for scrolling and `still()` before anything that plays by itself.

### Focus mode and landscape (v162, `js/focus.js`, `css/landscape.css`)
- **On by default since v170** for every record form. **Whole form** and **◎ Focus** change only the form in view; More → Display (`focus: 'off'`) switches it off on that phone. The project details form, the form builder and the web map's edit forms are not stepped.
- **What:** a record form one step at a time (Back, Next, Save on every step), with an optional **Just the essentials**; and a layout for phones held sideways.
- **Steps** are worked out from the form each time: every `details.sect` or plain `.grid`, then panels matching `OWN_STEP`; all other panels, To finish and the history make up "Check and save". A step with no visible field is skipped. Nothing leaves the form: other steps get `.focus-hide`, so saving, `showIf`, drafts and validation work as on the whole form. Code that focuses a field must call `focus.reveal(el)` first.
- **Essentials:** the `ESSENTIALS` lists in `js/focus.js`, by record type. Required, filled-in and To finish fields always show. No list means no switch (health and safety, diary and staff forms); custom forms with a required field use their required fields. Add a new field's key to the list if it matters on site.
- **Landscape:** phones only (`orientation: landscape`, up to 500 px high, 560 px wide or more, so an upright phone with its keyboard open doesn't count). `--bar` and `--nav` are the header and tab heights: use them, not 56 and 64 px. `--rail` and `--rail-r` are the side columns.
- **Not tested** on a real phone yet, only in an emulated browser.

### Kit tracker (v161, changed in v163: `js/kit.js`, `js/kit-store.js`, `supabase/kit.sql`)

- **Company-wide, not per project,** so it is not a record type. It has its own IndexedDB database, `opentrowel-kit` (stores `items` and `moves`), wiped by `sync.signOut()`. Not in project backups.
- **What happens to an item is only ever added** (`fw_kit_moves`: out, in, damaged, fixed). A trigger sets where it is and its condition on `fw_kit` from the latest of each; one arriving late goes in the history only. Column grants stop anyone setting those by hand, and the person's name and email come from the login, not the phone. `applyMove()` in `kit-store.js` must match the trigger.
- **Offline:** `kitItems()` lays the waiting changes over the downloaded list. `syncKit()` pushes them, then pulls rows changed since its cursor. Changing the list, dates or pictures needs signal.
- **Pictures** are 480 px square JPEGs kept as text in `fw_kit_pictures`, apart from `fw_kit` so that moving an item doesn't send its picture again. A trigger sets `fw_kit.picture_at`; phones fetch a picture when that differs from the one they have.
- **IDs** (`fw_kit.code`) always contain a number, so they can't clash with the page names (`#/kit/out`), and are never reused.
- **On the web map (v165, `js/kit-web.js`):** the same `viewKit()` pages in a dialog. `kit.js` moves between pages only through links (`#/kit/…`) and `ctx.go()`, which the dialog handles itself. `keepInMemory()` swaps the IndexedDB stores for ones in the page, so it never touches a phone app open in the same browser.
- **QR codes** were tried in v161 and taken out in v163: staff type the ID instead. The scanner is in the git history (`js/qr-scan.js`).

### Record locks (v172–v173, `js/locks.js`, `supabase/record-locks.sql`)

- **First in has it.** Opening a saved record's form in the app, or pressing Edit on the web map, takes a row in `fw_locks` through `fw_lock()`. Anyone else gets the form greyed out (`freeze()`), with the holder's name and the time. Reading a record on the web map only looks (`peek`).
- **Theirs until they save or close the form.** Nobody can take it over, supervisors included. A sleeping or offline phone keeps it. (v172 had a take-over button and a 2-minute lapse; both were taken out.)
- **Letting go:** on leaving the form, after its changes have uploaded, so the next person gets the saved version.
- **Shut without closing the form, or closed offline:** the locks a device holds are listed in its `localStorage`. `sweepLocks()` lets go of those with no open form after each sync (app), or on opening or reconnecting (web map). The web map also lets go as its tab closes.
- **Safety net:** a lock not heard from for 12 hours clears, for a lost or broken phone.
- **Waiting:** a locked form looks again every 10 seconds. When it is free it syncs and is drawn again, on the same step.
- **Same login on another device:** the newest opening takes it, and what was typed on the older one is kept.
- **Saves are never refused** by a lock, so an offline phone can always send its work. Then the last edit wins, as before.
- **Not covered:** new records, project details, custom form design, kit, and shapes edited on the map.

### Intervention from the context (v171, `contextIvn` in `js/shape-fields.js`, `supabase/intervention-from-context.sql`)

- The intervention is only typed on the context. Bulk finds, drawings and models store the one their context(s) have, so views, exports and QGIS still read it from the record itself.
- On those forms it is a line of text (`followContexts` in `js/helpers.js`). The box only shows while no context is listed.
- One intervention among the contexts: stored. More than one: left empty. None, or a context not recorded yet: what was there is kept.
- When a context's intervention or number changes, triggers on `fw_records` update every record that lists it. They stamp those records one millisecond later than before, not with the current time, so an edit waiting on an offline phone still wins.
- **Show on map** goes to the context label, then the slot, then anything else (`mapLayers`).

### Photogrammetry models (v168, `js/photogrammetry.js`, `js/model-pack.js`, `supabase/photogrammetry.sql`)

- **Record type** `photomodel` (view `fw_photogrammetry_models`), with `photoSet: true`: originals kept as picked, never shrunk, so EXIF survives. `photoCount` on the record lets the web map say how many are still on a phone.
- **Control points** in `gcps: [{ p, note, e, n, z }]`. The label is worked out as model number + `.` + `p`, so renumbering the model renumbers them (and the surveyed shapes, as for drawings). A saved point that is taken off stays as `{ p, gone: true }`, so its number isn't given out again.
- **Positions** come from `gis.ground_control_points` by `point_no` (`1.1`, `M1.1` or `GCP 1.1`), else those typed. Surveyed more than once: the latest is used, and a difference over 3 cm is flagged. Height 0 counts as no height. `resolveGcps()` and the `fw_photogrammetry_gcps` view must agree.
- **Sync:** `pushSets()` runs last, one photo at a time, and gives way when a record is waiting or after a minute. A failed photo upload (e.g. storage full) doesn't stop records going up or coming down.
- **Not downloaded** to other phones automatically; a tap opens one.
- **ZIP:** `makeZip` takes blobs from `zipBlob()`, so photos aren't all held in memory. Limit 4 GB. `gcps.csv` holds only points with all three coordinates; the rest are listed in `README.txt`.
- **Left out of** the deposit pack, the client report and, once uploaded, the backup file.

### Change history (v82, `js/history.js`, `supabase/record-history.sql`)

- **On the phone:**
  - `logChanges()` runs in the form's `save()` (with the number as it will be saved) and in the CSV import.
  - It appends `{ at, by, created?, changes: [[key, from, to]] }` to `record.changeLog`, keeping at most 200 entries.
  - Values are compared as short text via `valueText()`. `SKIP` leaves out housekeeping, `interpretationHistory`, `track`, `active` and `pics`.
  - A save with no differences adds nothing.
- **On the form:** `historyHTML()` sits above the save bar. Opening it with cloud on loads `sync.recordChanges(id)` into `#db-history` (`dbHistoryHTML()`, which flags not-applied edits and replaced versions).
- **Database:**
  - `fw_record_changes` is filled by the security-definer BEFORE trigger `fw_records_audit`. It sorts before `fw_records_write`, so an older edit that `fw_on_write` drops is still logged as `not applied`.
  - The upsert's BEFORE INSERT is skipped for ids already present.
  - It compares top-level `data` keys by their text (`fw_change_text`) and the number column. Identical re-uploads are not logged.
  - RLS allows select for members (the staff log for supervisors only). There are no write rights for app roles.
  - `fw_change_history` is the per-field export view.
  - Tested on local PostGIS: create, re-upload, another user's edit, a late older edit (`not applied`, newer data kept), delete, a re-run, RLS.
- **Exports:** More → Export → Change history (CSV), and `data/change_history.csv` plus its dictionary rows in the deposit pack (with the email domain removed).

### Web map (v83, `webgis.html`, `js/webgis.js`, `supabase/webgis.sql`)

- **Page:** desktop only. Leaflet 1.9.4 (vendored in `js/vendor/leaflet/`) on OSM tiles; its own CSP in `webgis.html`. Shares the app's Supabase session (same origin) and reuses `schema.js`, `history.js`, `qgis-style.js`, `shape-fields.js`, `custom-forms.js`, `basemap.js` (BNG → WGS84 by `bngToWgs84`) and `munsell.js`.
- **Team data:** `fw_records` and `fw_files` with the app's RLS, `fw_site_layers`, `fw_site_styles`, `fw_gis_forms`. Photos come from signed storage URLs.
- **Record edits:** a form built from `TYPES` (read-only for gps, sketch, staff and track; no renumbering or relationships). Save mirrors `app.js`: interpretation history, `logChanges(…, '<name> (web map)')`, `derive()`, then `update … where id and updated_at = <loaded>`, so a stale save is refused rather than overwriting. Shapes follow via `recordToShapes()` and `fw_update_gis_feature`. Phones pull the row by `synced_at` at their next sync.
- **Shape edits:** `fw_gis_forms` columns with `edit`, saved by `fw_update_gis_feature`.
- **Clients:** `fw_clients (email, project_id, …)`, managed by supervisors and admins (RLS). `fw_portal_projects()` lists the projects a person can open (all, for the team). `fw_portal_site(project)` returns the gis layers without `edited_by`, `edited_at`, `last_user` and `import_note`, plus records of the main registers only (no staff, diary, note, conditions or custom forms) with `recorder`, `updatedBy`, `createdBy`, `changeLog`, `interpretationHistory`, `reflection` and `pics` removed. Clients get no photos. `fw_site_styles` and `fw_gis_forms` also allow `fw_is_client()`.
- **Tested:** on local PostGIS (a stranger is refused; a client sees only their project, can't read tables or add clients; an admin can), against the live database (portal functions, no recorder names), and in Chromium with mocked Supabase (layers, search, links, record and shape edits, stale-save refusal, the clients dialog, client view).

