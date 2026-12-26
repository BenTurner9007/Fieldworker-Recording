# OpenTrowel: ideas to do later

Ideas waiting to be built. Not started yet. When one is built, move it to the cost doc
and remove it from here.

## 1. Spatial layer creator

Like the custom forms (built Dec 2026), but for GIS: users make their own survey layers in the app (name, point/line/polygon,
attribute fields), and they appear on the Site plan and in QGIS.

## 2. Earthwork survey

Points recorded automatically along the walked path, building up a grid of points
to make a DEM or TIN of the earthworks.

To think about when this is planned:
- A phone's GPS height is only good to several metres, so this needs an RTK / GNSS receiver
  (as used with QField) to be useful for earthworks.
- It could build on the fieldwalking route tracking, which already records the walked path.

## 3. QR code labels for finds and samples

Print labels for finds, bulk finds and samples with a QR code beside the usual written details.
Tap **Scan** in the app and point the phone at a bag or tub to open its record.

- **First version:** labels on A4 sticker sheets, and Scan to open. Try it on a real batch of samples.
- **Then batch mode:** pick a status (e.g. "With specialist"), scan every bag going in the box,
  and they all update, with a list of what was sent.

To think about when this is planned:
- Scan inside the app, not with the phone's camera: on iPhones the camera opens Safari, which
  doesn't share offline records with the installed app.
- Making and reading the codes both need to work offline.
- The code holds only an ID, no find details or locations, so a lost bag gives nothing away.
- Keep the written label too: codes fade and tear, and archives need readable text.
- Waterproof labels from a small thermal printer may suit wet sieving and tubs better than A4 sheets.

The kit tracker had an offline QR scanner for one version (v161, Dec 2026) before it was taken out in favour of typed IDs.
Its code is in the git history (`js/qr-scan.js`) to build on; the label sheets are still in `js/kit.js`.

Smaller QR ideas: a site gate poster (toolbox talk sign-in, RAMS), stickers on vehicles that
open their checks, a code on the photo board to match camera photos to contexts, and a
link to the web map in client reports.

## 4. Permit to dig

A permit to dig for each trench or area, signed off before any ground is broken. Three simple boxes
(issued, by whom, permit no.) were on the trench sheet and were taken off in Dec 2026, to be done
properly as its own feature. The trench sheet still records the service plans, CAT scan and services found.

To think about when this is planned:
- Its own form in the H&S tab, linked to the trenches it covers, rather than boxes on the trench sheet.
- What it might hold: who issued and accepted it, the area and depth it covers, start and expiry,
  the service plans and CAT scan it relies on, and signatures.
- Whether trenches without a current permit should be flagged, and on which projects.

## 5. Neurodivergent-friendly OpenTrowel

Making the app easier for people with ADHD, autism or dyslexia, and for anyone tired, cold or interrupted.
Built so far (Dec 2026): drafts and **Carry on where you left off**, then the **Make it work for me** panel
(More → Display: text size, spacing, font, light or dark, background tint, calm mode), then **focus mode**
(one step of a form at a time, with Just the essentials) and a **landscape layout**.
Still to do, in order of value:

1. **Fade finished sections** on a form, so the next thing to do stands out. They have a ✓ now but look
   just as strong. A setting of its own, for the whole form (focus mode shows one section at a time anyway).
2. **My list for today:** one short list of your own unfinished records, with the next one suggested.
3. **Park a thought:** a button on every screen that saves a quick note without leaving the form.
4. **Read aloud** on the help prompts. (Voice typing already works through the phone's own keyboard.)
5. **Messages that stay until tapped.** They vanish after 2.8 seconds now, including errors.
6. **Undo after deleting** a record, rather than relying on the warning beforehand.
7. **Choose your tiles:** hide the Records tiles you don't use, and keep the rest in a fixed order.
8. **Examples of a good answer** beside open questions such as Interpretation.
9. **Quieter scheduled monument warning:** it buzzes and sounds a loud tone. Offer a gentler one, or
    vibration only, but always keep the warning on the screen: it is there to stop damage to a monument.

To think about when this is planned:
- Everything optional and saved per phone, in the "Make it work for me" panel. Needs can conflict:
  high contrast helps some people and hurts others.
- Don't label settings by diagnosis ("Focus mode", not "ADHD mode"): nobody should have to disclose anything.
- No streaks, badges or nagging reminders: they add pressure and can feed burnout.
- Ask two or three neurodivergent fieldworkers to try each step on site. This list comes from the code
  and general good practice, not from testing with users.
- Ideas 1 and 9 were prompted by search summaries of Tiimo's page on sensory-friendly design (a planner app;
  the full page hasn't been read): https://www.tiimoapp.com/resource-hub/sensory-design-neurodivergent-accessibility

## 6. Photogrammetry

Take a guided set of photos of a feature, section or burial in the app, process it on an office computer,
then attach the finished orthophoto and 3D model to the record. Very feasible that way round: building
the models on the phone isn't realistic yet.

**Test before building anything:** photograph one feature with 40–50 normal phone photos and four surveyed
targets, and process it. If the result is good enough for reports, the module is worth building.

- **First version (capture and handover, no server or running costs):**
  1. Start a photo set from a context, section or trench.
  2. A short checklist: overlap, oblique shots, targets, scale and lighting.
  3. Record the target numbers, matched to the survey points (`gis.drawing_points` is a pattern to copy).
  4. Export a ZIP: full-size photos, a ground control file and the record details.
  5. Process it on an office PC in Metashape or WebODM (free to self-host).
  6. Attach the finished orthophoto and model to the record.
- **Then viewing:** the orthophoto in QGIS and the web map, and the model in the app's 3D viewer.
- **Maybe later:** processing in the cloud at the press of a button. It needs a rented server with plenty
  of memory; Supabase functions can't do it.

To think about when this is planned:
- **To decide:** which software to process in (Metashape, WebODM or other). It sets the control file format.
- Photos are shrunk to 2000 px now (`shrink()` in `js/app.js`), which also strips the camera data (EXIF) that
  processing software uses. Photogrammetry sets need to skip that.
- Storage: 50 full-size photos are roughly 200 MB, and the Supabase free plan holds 1 GB. Keep the originals on
  the phone or office drive, and upload only the finished results.
- Phone GPS is only good to a few metres, so each set needs surveyed targets: ideally four or more, plus a
  scale bar as a check.
- The 3D viewer uses a trimmed three.js (`tools/three-entry.js`) with no loader for textured models, so one would
  need adding. Large orthophotos need tiling for the web map.
- Best for single features, sections and burials. For whole trenches a drone or proper camera is still better,
  but those photos could use the same control file and record link.
- OpenDroneMap's guide is about 4 GB of memory for 40 images and 16 GB for 250 (from a search summary, Dec 2026):
  https://docs.opendronemap.org/id/installation/
