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

Smaller QR ideas: a site gate poster (toolbox talk sign-in, RAMS), stickers on vehicles and kit that
open their checks or records, a code on the photo board to match camera photos to contexts, and a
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
