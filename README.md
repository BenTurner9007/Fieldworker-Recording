# OpenTrowel

*Formerly Fieldworker Recording.*

An offline-first app for recording archaeological fieldwork on a phone or tablet. It's built around UK single-context recording.

- **Works with no signal.** Install it to the home screen and it runs fully offline.
- **Team sharing (optional).** Everyone signs in, and records sync to one shared database whenever there's signal. See [Team sharing setup](#team-sharing-setup). Without it, data stays on the device until you export it.
- **Intervention register:** numbers are issued in order. A context picks its intervention from the register, and typing a number that has not been issued offers to check it out on the spot. There is no feature register in the app: features are drawn and numbered on the site plan in QGIS (`site_plan.feature_no`), and an intervention records its **Feature no.** as plain text to match.
- **Demo excavation:** *DEMO: Iron Age and Roman farmstead excavation* (site code DEMOEX, made-up data) shows a full excavation: 50 contexts in 20 interventions across two evaluation trenches and an open area (an enclosure ditch, ring gully, pits, a four-post structure, hearth, burial, furrow and land drain), with small finds, bulk finds, samples, photos, drawings, trenches, site diary and a note, plus shapes in every excavation survey layer (site boundary, trenches, limit of excavation, site plan, slots, levels, find and sample points, drawing points, labels, break of slope, plan and section digitising, watching brief area). Context 1049 has no Munsell and 1032 no interpretation, so they show the To finish prompts. [`supabase/demo-excavation.sql`](supabase/demo-excavation.sql) resets it (or says how to remove it); it is built by `tools/make-demo-excavation.mjs`.
- **Contexts** have type-specific fields (cut, fill/layer/deposit, masonry), dimensions, levels and interpretation.
- **Stratigraphic relationships** are two-way: record "1001 fills 1000" and 1000 automatically gets "filled by 1001".
- **Harris matrix** drawn from the relationships (latest at top, only direct links, [cuts] and (deposits), dashed lines for probable/possible). Contexts recorded as **the same as** each other are one box (`[1006] = [1010]`), so relationships on either number place them together. It also flags stratigraphic loops (including "same as" but also above/below) and contexts referenced but not yet recorded. **Drag a box** to rearrange it (the lines follow); the layout is saved with the project and syncs to the team, and **Reset layout** goes back to the automatic one.
- **Registers** for finds (small finds), samples, photos and drawings.
- **Fieldwalking** (only on projects whose **Project type** is *Fieldwalking*; those projects show just **Fieldwalking finds**, **Walked routes**, **Walk conditions**, **Site diary** and **Staff log**, and no Matrix tab, set in `PROJECT_REGISTERS` in `js/schema.js`): a **Fieldwalking finds** register numbered in order (FW1, FW2…, in number blocks so several walkers don't clash). Each find has a **find type** from a controlled list of FISH thesaurus terms (grouped: worked flint, burnt flint, pottery, CBM, clay pipe, metalwork, glass, worked stone, industrial, other), a **quantity** and a **description**. The phone takes the **GPS position** as soon as the form opens and keeps refining it while you stand at the find, showing the accuracy (green ± 5 m or better, amber to ± 10 m, red worse); **Hold this position** fixes it. Saving warns (once) if there's no position or it's worse than ± 10 m. A **bag label** under the form shows what to write on the bag, filled in live: site code and field on the top strip, the find number (FW12) on the second, and the grid position (E 458756 N 304719, whole metres) on the third, as a backup if a bag and its record get parted. Works offline. The finds show on the app's **Site plan** with their accuracy rings, export to CSV with easting, northing, grid reference and accuracy, and appear in QGIS / QField as the point layer **`gis.fieldwalking_finds`** (see [Fieldwalking finds in QGIS](#fieldwalking-finds-in-qgis)).
  - **Walked routes:** tap **▶ Start walk** on the Records page and the phone logs the line you walk (a bar at the top shows the distance, time and GPS accuracy, with **■ Stop walk**). Fixes worse than ± 15 m are skipped. Keep the app open with the screen on: the app asks the phone to keep the screen awake, because phones stop the GPS for pages in the background. If the page is closed or reloaded, the walk carries on as a new section when the app opens again. Walks are numbered by the walker's initials (BT1, BT2…), so phones offline don't clash. Finds recorded during a walk are tagged with it. The **Site plan** shows everyone's routes as strips the project's **look width** each side (set on the project's Edit page as *Look width each side (m)*, default 1 m), so gaps that haven't been walked stand out.
  - **Walk conditions:** a dated form like the site diary for each field and day: ground surface, weathering, soil moisture, light, % of the surface visible, weather and notes. These are what affect how many finds are seen.
  - **Fields / areas:** draw the fields in QGIS on the **`gis.fieldwalking_areas`** layer with an `area_no` (e.g. F1). The app then fills in the **Field / area** on finds and walk conditions from where you are standing (you can type over it), and the Site plan shows the outlines.
- **Metal detecting survey** (only on projects whose **Project type** is *Metal detecting*; those projects show just **Metal detecting finds**, **Walked routes**, **Walk conditions**, **Site diary** and **Staff log**, and no Matrix tab): it works like fieldwalking.
  - **Metal detecting finds** are numbered in order (MD1, MD2…, in number blocks). The phone takes the **GPS position** as the form opens, with the same accuracy colours, **Hold this position** and save warnings.
  - Each find has a **find type** from a controlled list of FISH terms grouped as coins & tokens, dress & personal, trade & seals, horse equipment, weapons & ammunition, tools & household, fittings, casting waste & scrap and other. It also has a **material**, **quantity**, **period** and **description**.
  - **Find spot:** depth (cm), what it was **found in** (surface, topsoil, subsoil, spoil heap), the detector signal, completeness, condition, and what happened to it (kept, discarded as modern, left in situ, returned to the landowner).
  - **Reporting:** a **⚑ Possible Treasure** flag, **Reported to the FLO** and the **PAS record ID**.
  - **Photos:** in situ and of the find.
  - **Save prompts:** saving reminds you that possible Treasure must be reported to the coroner within 14 days. A find from **below the topsoil** prompts you to stop and tell the supervisor, as it may be in situ archaeology.
  - **Bag label:** the same as fieldwalking's: site code, field, MD number and grid position.
  - **Walked routes:** **▶ Start walk** logs the detecting route as for fieldwalking, and finds recorded during it are tagged with the walk. The project's *Look / sweep width each side* sets the strip drawn on the Site plan, so gaps that haven't been swept stand out. A detecting walk also records the **detector**, **search coil** and **mode / discrimination**.
  - **Walk conditions** add **detector interference** (power lines, fences, scrap).
  - **Fields / areas:** these come from the same `gis.fieldwalking_areas` layer.
  - **Export and QGIS:** finds export to CSV with easting, northing, grid reference and accuracy. They appear in QGIS / QField as **`gis.metal_detecting_finds`** (see [Metal detecting finds in QGIS](#metal-detecting-finds-in-qgis)).
- **Geoarchaeological borehole survey** (only on projects whose **Project type** is *Geoarchaeological borehole survey*; those projects show **Boreholes**, **Photos**, **Notebook**, **Site diary** and **Staff log**):
  - **Demo project:** *DEMO: floodplain borehole survey* (site code DEMOBH, made-up data) shows everything working: 9 logged boreholes with samples, 8 survey points, a site boundary and two transects (T1 west–east, T2 north–south, crossing at BH4). BH9 is not surveyed (phone position and a typed ground level) and has no termination, so it shows the To finish prompts. [`supabase/demo-boreholes.sql`](supabase/demo-boreholes.sql) resets it (or says how to remove it).
  - **The borehole log sheet:** method (hand auger, gouge, Russian corer, window sampler…), transect, date, who logged it, diameter, final depth, why it stopped, groundwater strike and rest level, and a rough phone position. The **Log** is the traditional sheet: one row per unit from the top down, with top and base (m below ground), **lithology** (topsoil, peat, clay, sand, gravel…), **unit name**, description, Munsell and lower contact. A **strip log** is drawn beside it as you type. **＋ Add unit** starts the next unit where the last one ended.
  - **Context numbers:** every unit has its own context number, shown as (12), running on through the whole project rather than starting again in each borehole. **＋ Add unit** fills in the next one; a number already used on another borehole (or twice in one) is flagged, and a unit without one is on the To finish list. Older logs get numbers with **Number them** (on the log, or for the whole project in **Matching units across boreholes**). The numbers show on the strip log, the web map's log table, the CSV export and the `context_no` column of `fw_borehole_units` (and `from_context` in `fw_borehole_samples`).
  - **Matching units across boreholes:** on the Boreholes register, a panel suggests units in different boreholes that look like the same deposit, from their lithology, level (m OD where the ground level is known), order down the hole, the words of the description, the Munsell colour and how far apart the boreholes are. Each suggestion says why and whether it is a *likely* or *possible* match. **Match** gives the ticked units the same unit name (untick any that don't belong, and change the name if you like), so the deposit models, surfaces and 3D views join them up; **Not the same** hides a suggestion on that phone. Units already given different unit names are never suggested together. **Matched deposits** lists each deposit with its context numbers, e.g. *Upper peat: (6) BH2, (11) BH3, (17) BH4*. On a borehole's log, each unit says which contexts it is the same as. Every change goes into the boreholes' change history.
  - **Samples:** under the log, one row per sample: number (S1, S2… numbered for you, running on through the whole project rather than starting again at S1 in each borehole; a number already used on another borehole is flagged), type (pollen, diatoms, plant macrofossils, radiocarbon, OSL, micromorphology, particle size, loss on ignition…), top and base depth (leave the base empty for a spot sample) and notes. Each row shows which unit the sample came from. Samples are drawn as red bars on the strip log and beside each borehole on the deposit model.
  - **To finish** prompts catch gaps and overlaps between units, a log that doesn't start at 0 m, a base above its top, missing lithologies or descriptions, and a final depth shallower than the last unit, and samples with no type, no depth, a depth below the bottom of the hole, or a number used twice.
  - **Placing a borehole by hand:** no GPS, or the phone's position is poor? On the **Site plan**, tap **＋BH**, then tap where the borehole is: a new borehole form opens with that position filled in (marked *Placed on the site plan*). On a new survey with nothing on the plan yet, the plan opens on the project's grid reference (or the phone's position). On a saved borehole, **Place on the site plan** (under its position) or **Move** on its card on the plan moves it; the change goes into its history. Boreholes are drawn on the plan as ⊕ until the surveyor's point comes in, which then takes over. A placed position is used by the deposit models, surfaces and 3D views in the same way as a GPS one. Hazards can be moved the same way.
  - **Survey layers (QGIS / QField):** **`gis.boreholes`** (PointZ): the surveyor's point for each bore, with **`borehole_no`** (e.g. BH3) and **`ground_level_m_od`**, the height at the top (filled from the point's Z if left blank). **`gis.borehole_transects`** (lines): draw each transect with a **`transect_no`** (e.g. T1). Both take the site code from the site boundary, as the other layers do.
  - **Deposit models:** the Boreholes register (and the web map: project summary, a borehole, or a transect line) draws a cross-section for each transect. Boreholes within the search width of the line (25 m by default), or whose record names the transect, are placed by their distance along it and hung from their surveyed ground level (else the level typed on the log, marked *). Units with the same **unit name** (or, if you choose, the same lithology) are joined from borehole to borehole. It has m OD and distance axes, an automatic vertical exaggeration, the ground surface, water strikes and a key. Tap a borehole to open its log; **⬇ SVG** saves the drawing for a report (it opens in Inkscape or Illustrator). **Water level:** tick it and slide it (m OD; it starts at the average groundwater strike) to draw a dashed water line across the section, with the ground below it shaded pale blue. The same level shows on sections drawn on the surface map and in the 3D viewer, and goes into the saved SVG.
  - **Draw your own transect:** in **Section along a transect**, tap **✎ Draw a transect** for a plan of the boreholes (and the transects already drawn), then tap points along the line from A to B; a tap on or near a borehole puts the line through it. The section follows the line as you draw it. Give it a number (the next T number is filled in) and tap **Save transect**: it goes straight into the **borehole_transects** layer, so it shows in QGIS and QField and in the 3D views too. **Redraw line** and **Delete transect** change a saved one (delete asks for a second tap). On a project with no transects yet, the panel opens ready to draw one. Saving needs signal and a team login (clients on the web map can draw a line to look at a section, but can't save it). [`supabase/transect-drawing.sql`](supabase/transect-drawing.sql) (already run on the live database) adds the saving.
  - **3D fence diagram:** in the same panel, **Show → 3D fence diagram** puts every borehole in its surveyed place and at its height (m OD), with each transect's deposit model standing between them as a panel, so crossing or parallel transects can be seen together. Drag to turn it, scroll or pinch to zoom (arrow keys turn it too); **Plan view** looks straight down and **Reset view** goes back. Vertical exaggeration is chosen for you or picked from the list. Units are joined only between neighbouring boreholes on a transect, as in the 2D model: nothing is guessed between transects. Boreholes off the transects still stand as columns. Tap a borehole to open its log; **⬇ SVG** saves the view as it is. Drawn by `js/fence3d.js` with no extra library, so it works offline.
  - **Modelled surfaces & contours:** **Show → Modelled surfaces & contours** models the ground surface and the **top, base, thickness and depth below ground** of each unit between the boreholes, as a shaded contour map (British National Grid, with the boreholes and transects). It uses straight lines between neighbouring boreholes (a TIN): honest for small surveys, and only inside the area the boreholes cover, never beyond them. The colour fades the further a point is from a borehole, so it's clear where the model is less sure. Units are matched by unit name (or lithology); where a unit is missing but a unit below it was reached (e.g. no peat, but the gravel was hit), its thickness counts as 0, so thickness maps show where a deposit thins out. Pick the contour interval or leave it on Auto. **✎ Draw a section:** tap points across the map (A to B), then **Finish**, for a section along that line through the modelled units, with the boreholes within the search width standing as columns as logged. **Downloads:** the map (SVG), the surface as a **GeoTIFF** (EPSG:27700, opens in QGIS / ArcGIS Pro), its **contours as GeoJSON**, the drawn section (SVG), and in the 3D view **⬇ 3D model (GLB)**: the boreholes, fence panels and modelled surfaces as a glTF file for Sketchfab, Blender, ArcGIS Pro or Windows 3D Viewer (each part named, so it can be hidden; local metres from the site centre, heights × the vertical exaggeration, both noted in the file). A model is only as good as the spread of boreholes: a surface needs at least 3 boreholes not all in one line. Drawn by `js/surfaces.js`, no extra library, works offline.
  - **3D model with surfaces (3D viewer):** **Show → 3D model with surfaces (3D viewer)** puts the boreholes (as logged), the transect panels and the modelled top of each unit into one 3D scene you can turn, zoom and move with a finger or mouse. Tick **Layers** on and off to strip the model back unit by unit; drag the **Water level** slider (m OD) to see what a flood or water table at that height would cover; change the vertical exaggeration; **Plan view** looks straight down with north up. Tap a borehole to open its log. Downloads: the view as a **PNG** and the model as a **GLB**. Uses three.js (MIT licence), bundled in the app so it works offline; it loads only when you open the 3D viewer. Needs a browser with WebGL (all current phones and computers have it). On the web map, **3D model** (on the project summary, a borehole or a transect line) opens it straight away, in a window over the map.
  - **Database:** [`supabase/boreholes.sql`](supabase/boreholes.sql) (already run on the live database) adds the two layers with their QGIS styles, the **`fw_boreholes`** register view (with the surveyed ground level and the base of each hole in m OD) **`fw_borehole_units`** (one row per unit, with tops and bases in m OD, ready for a deposit model in other software) and **`fw_borehole_samples`** (one row per sample, e.g. BH3/S2, with depths in m OD and the unit it came from: a ready-made list for the specialists).
- **Test pitting** (only on projects whose **Project type** is *Test pitting*; those projects show **Test pits**, **Contexts**, **Finds**, **Samples**, **Photos**, **Drawings**, **Notebook**, **Site diary** and **Staff log**, and leave out trenches, interventions and the excavation targets):
  - **The test pit sheet:** TP number (TP1, TP2…), date, who dug it, position (GPS, or placed by hand), length and width (m), orientation, final depth (cm), **why it stopped** (natural reached, natural reached and dug into, depth limit (1.2 m), obstruction, archaeology left in situ, water, out of time), **sieving** (all, part or hand-sorted) and mesh size, backfilled, notes and photos.
  - **The log:** one row per layer from the top down, depths in **cm below ground**, each with its own context number, deposit (turf / topsoil, ploughsoil, subsoil, made ground, layer, fill of a feature, natural), description, Munsell and % sieved. **＋ Add layer** starts where the last one ended and suggests the next context number from the pit's hundreds (TP3 → 301, 302…); a number already used on another pit is flagged. **Spits are optional:** **＋ Next spit** adds the next 10 cm spit of the last layer, with the same context number (shown as *(302) spit 2*). A **section drawing** of the pit is drawn beside the log as you type, with the spits dashed, the finds beside each row and where the natural starts.
  - **Context sheets:** each context in the log can have a full context sheet. A context's first row shows **Context sheet ›** (opens it) or *no context sheet yet*. **＋ Make the context sheets for (301), (302)…** makes the missing ones in one tap, filled in from the log: type (Layer, or Fill for a feature fill), interpretation (topsoil, subsoil, natural…), description with its depths and spits, Munsell, thickness, the pit's length and width, method *Hand — 100%*, the finds as dating evidence, and **ABOVE / BELOW** the contexts next to it in the pit (so the Harris matrix draws each pit's sequence). The sheet has a **Test pit no.** field, and on test pitting projects the trench, area and intervention fields are hidden. A context number already used for another sheet or pit is flagged. The site plan card of a context links through to its test pit. Changes to the log afterwards aren't copied to the sheet: edit the sheet itself.
  - **Finds bag labels:** under the log, a picture of each finds bag, one per context and one per spit, showing what to write on its strips: site code and TP number; (context) and spit; depths and date. Each says which finds were counted from it. On the Test pits register, **🖨 Finds bag labels** opens a printable A4 sheet of labels for every pit, by context and spit, to cut out and put in the bags.
  - **Finds counts per layer:** each row has a count and weight (g) for pottery, CBM, worked flint, burnt flint, animal bone, shell, glass, metal, clay pipe, slag and other, plus a finds note. Special finds can still go in the **Finds** register.
  - **To finish:** no position, rows without depths, context numbers, deposit or description, gaps or overlaps between rows, no reason for stopping, stopped at the natural without logging it, no sieving recorded.
  - **Test pits register:** a **summary table** of every pit: depth, depth of the natural, finds counts and weights by material, why it stopped, with totals; **⤓ Finds by pit and layer (.csv)** gives one row per layer or spit for a spreadsheet.
  - **Site plan:** test pits are drawn as white squares; **＋TP** places a new one where you tap (works on an empty plan too), and **Move** on its card moves it. The web map shows them as points, with the log table and section drawing on each pit, and supervisors can edit them there.
  - **Database:** [`supabase/test-pits.sql`](supabase/test-pits.sql) (already run on the live database) adds the views **`fw_test_pits`** (one row per pit, with finds totals) and **`fw_test_pit_layers`** (one row per layer or spit). Both are point layers (`geom`, EPSG:27700), so in QGIS you can map, for example, pottery counts by pit.
- **Project progress** (for the project manager, **on the web map only**, so the phone app stays uncluttered): **▤ Progress…** at the top of the web map (or **Project progress…** on the project summary) opens one window with nine sections, each with a jump button at the top, and **Client report…** (below). Team members only, never clients. Every number is worked out from the records and site plan layers the web map has loaded; **↻ Refresh** brings in the latest.
  - **Targets & budget:** the **planned finish date**, **person-days budgeted** and the **targets for linear and discrete features** (10% and 50% if left empty). Supervisors set them here; they are kept on the project and are not on the phone's project form. The **target % of the site trenched or dug** (from the brief) is here too.
  - **Forecast finish:** whether the job will finish on time, worked out two ways and compared with the planned finish: from the **work rate** over the last 10 site days (trenches signed off as Recorded or Backfilled, by their status date; and features still short of their excavation target, at the recent number of interventions a day, each needing at least one more) and from the **budget** (when the person-days run out at the recent number of people a day). The later of the two is the forecast: *on time* or *N working days late*.
  - **Coverage of the site** (excavation-type projects): the area of the trenches (or, with no trenches, the excavation areas) as a % of the area inside the **site boundary**, against the brief's target, with how much more is needed and how much has been opened so far (not Planned).
  - **Excavation targets** (excavation-type projects): how much of each feature on the Site plan has been dug, against the project's targets (set under **Targets & budget**). *Dug* is the area of the feature inside its intervention slots, over the feature's whole area (for a linear feature that is also the share of its length). **Only profile slots count:** a slot counts for the feature its intervention record names (or any feature it crosses, if it names none), so a pit's slot inside a ditch doesn't count for the ditch, and an intervention whose type is **Relationship slot** never counts. Areas are worked out exactly; only odd-shaped or overlapping slots fall back to a close estimate (marked ≈). Whether a feature is linear or discrete comes from its plan type or monument type (ditches and gullies are linear; pits, postholes and graves are discrete; tree throws, natural and modern features aren't counted), otherwise from its shape; a supervisor can change it in the **Counts as** list if it is wrong. In QGIS, **`gis.excavation_targets`** shows each feature with its kind, area, area dug, % dug and whether the target is met, ready to style.
  - **Records day by day:** records made each day (bars by record type), with the last 7 days against the 7 before, records still to finish and records not on the survey yet.
  - **Person-days against the budget** (supervisors only): one person on site for a day is one person-day, from the staff log. Shows the days used against the budget, and, at the recent rate of people a day, when the budget runs out against the planned finish date.
  - **Recording backlog:** contexts with no photo, not on a drawing, with no relationships (the topsoil, subsoil and natural contexts set in the project don't need them), records still to finish and finds not bagged, grouped by who recorded them, with links that open each record on the web map.
  - **Finds & samples after site:** finds, bulk finds and samples have a **Post-excavation** section (stage: *On site*, *Processed*, *With specialist*, *Results back*, *Ready for archive*; specialist; date sent; results due; results back), filled in on the web map (open the find, **Edit**); it isn't on the phone forms. The page counts them by stage and lists results overdue, and anything with a specialist for 8 weeks without a due date to chase. **`fw_finds_postex`** has the same for QGIS or a spreadsheet.
  - **Archive readiness:** a checklist for deposition: gaps in the context, find, sample, drawing and photo number runs; records still to finish (not counting H&S, the site diary and the staff log, which stay out of the archive); contexts not in the Harris matrix; photos and drawings not linked; drawing sheets without a scan; finds not bagged; finds and samples not ready for archive; and records not on the survey. When all are ticked, **⬇ Archive…** makes the deposit pack.
  - **Client report…:** a progress report for the client for any period (the last 7 days to start with): a summary you write (kept on the computer for next time), the forecast, trench statuses, coverage and targets, a **plan of the site** coloured by trench status, the period's records against the totals, **photos** from the period (up to 6, shrunk and kept inside the page) and the **H&S figures as counts** (no names, no staff log, no incident details). It opens in a new tab to **print or save as PDF**, or downloads as one .html file that works offline.
  - **Database:** [`supabase/project-progress.sql`](supabase/project-progress.sql) (already run on the live database) adds `gis.excavation_targets` and `fw_finds_postex`.
- **Sketches on the intervention:** a hand-drawn **plan sketch** (the slot and the features round it, north arrow, where the section is) and a **section sketch** (cut, fills and layers). Tap the box to draw full-screen with a finger or stylus: black, red and blue pens, thin or thick lines, **Aa** labels for context numbers, a rubber that removes a whole line, undo and clear. Sketches are not to scale. They're kept in the record as drawn lines, so they're small, sync with the team, work offline and can be added to later; **⤓ Save as image** makes a PNG (headed with site, intervention and sketch name) for reports. The CSV export says `drawn`, and QGIS gets `intervention_sketch_plan_drawn` / `intervention_sketch_section_drawn` on the linked layers, e.g. to colour slots that still need a sketch. You can also **see the sketches in QGIS and QField** (see [Seeing sketches in QGIS](#seeing-sketches-in-qgis)).
- **Recording helpers** on the context sheet, so everyone uses the same terms. Each opens under its box (tap to open) and fills the box, which can still be typed over:
  - **Pick the colour:** shade (light/mid/dark), tone (greyish, reddish…) and colour, with a rough preview swatch → "mid greyish brown".
  - **Munsell (optional):** two boxes under Colour (main colour, and a second colour or mottles). **Pick from the chart** shows the chart pages (10R to 5Y, Gley 1, Gley 2) as value × chroma grids; tap the chip you matched on the real chart and set moist or dry → "10YR 4/3 (moist)". Typed codes are tidied ("10yr4/3" → "10YR 4/3 (moist)"). Screen colours are approximate (from the public Munsell renotation data), so always match against the physical chart. A Munsell code also counts as "colour recorded" in the quality prompts.
  - **Inclusions:** how many, size, shape and what, then **＋ Add** for each kind → "occasional sub-angular flint <20 mm, rare charcoal flecks". **None** writes "none".
  - **Cut profile pictures:** small drawings for shape in plan, sides (angle and form), base and the breaks of slope.
- **Surveyor’s label:** the intervention form draws a Tyvek tag for the peg at the slot: site code, `INT 12`, its drawings (`D3`) and small finds (`SF23`). It fills in from every context with that intervention number, so the surveyor knows which drawing points and small finds to pick up there. Bulk finds and samples aren't on it: they don't need surveying (below).
- **Photo board:** the photo form draws the whiteboard as it should be written (site code and trench/area, contexts as [cut] / (deposit), date), live as the form is filled, with a short checklist (two shots: the first with the board, the second without; north arrow out pointing north, scale, nothing in shot, JPEG number matches).
- **Contexts shown** (photos and drawings): tick contexts off the context register (filter by number, type or interpretation); the chosen ones show as [cut] / (fill) chips, tap × to remove. Typing numbers in the box still works.
- **Site diary:** dated notes from anyone on site (name, date, time, area, free-text notes), plus an optional **sketch** (the same sketch pad as on interventions: pens, labels, rubber, undo, ⤓ Save as image; shown as ✎ sketch in the list, and as `sketch_drawn` / `sketch_image` on the `fw_site_diary` view for QGIS), weather, ground conditions, visitors, health & safety, delays and a ⚑ follow-up flag for the PM. Several entries a day are fine.
- **Notebook** (✎ Notebook in the bottom bar): notes for the project (title, name, date, time, free text) with pictures. Notes sync to the project team like other records, newest first.
  - **Site plan snapshots:** on the Site plan, tap **📷 Snapshot** (top, beside Layers & find) and pick ＋ New note or a recent note. Or, in a note, tap **🗺️ Site plan snapshot**, move the map, then tap **📷 Add this view** in the blue bar. The picture has the site code, date and time, and the British National Grid centre printed along the bottom, plus the north arrow and scale bar.
  - **Draw on pictures:** the pad opens straight after a snapshot; later, tap ✎ on any picture (snapshots or photos). Pens, labels, rubber and undo work as on the sketch pad. The drawing is kept as lines in the note, not burnt into the picture, so it can be changed later.
  - **⤓** on a picture saves it with its drawing on.
  - **✉️ Email this note:** saves the note, then opens the phone's share menu (Gmail, Outlook, Mail…) with the note as text and the pictures attached with their drawings on. Where a browser can't attach files, it opens the email app with the text and saves the pictures to Downloads to attach. **Text only** sends just the words.
  - Export: the `fw_notes` view (counts of pictures, snapshots and pictures drawn on). Database setup: run `supabase/notebook.sql`.
- **Health & safety** (⚠ **H&S** in the bottom bar, beside Records, Site plan, Notebook and Matrix, on every kind of project: the H&S forms and the project's H&S summary, kept off the Records page so it stays short). Prompts, not rules: the company's own procedures come first, and the RIDDOR wording follows HSE's guidance as a reminder, not legal advice.
  - **Incidents and near misses:** what kind (near miss, injury, ill health, dangerous occurrence, unsafe act or condition, damage, environmental), when, where (with an optional GPS point), who was involved, what happened, photos. Injuries add first aid, the first aider, further treatment and time off. **RIDDOR** tick boxes (specified injury, over 7 days off, member of the public to hospital, dangerous occurrence, reportable disease) bring up the reporting deadline (without delay and within 10 days, or 15 days for over-7-day injuries) until **Reported to HSE** and the HSE reference are filled in. **Follow-up:** what was done straight away, why it happened, actions, who and by when, and **Closed**. **Private:** an incident is seen only by supervisors, admins and the person who reported it (its photos and history too), as it can hold personal and medical details.
  - **Daily safety check** on the staff log: Yes / No / N/A for welfare, first aid, fire, emergency plan, excavation edges, spoil heaps, access, support over 1.2 m, services and permits, plant, weather and PPE. A **No** with nothing written under *What was done about any No* is flagged at save.
  - **Services & permit to dig** on each trench: service plans checked, CAT scan (by whom, when, which locator), services found, and the permit to dig (by whom, number). Trenches without a scan and permit are flagged. Services found are drawn on the new **`gis.buried_services`** layer in QGIS / QField (electric red, gas yellow, water blue, telecoms green, sewer brown, labelled with depth); it shows on the Site plan and the web map.
  - **Toolbox talks & inductions:** site induction, toolbox talk, refresher or visitor induction, with a list of 24 common topics (spoil heaps, plant and banksmen, services, Weil's disease, ticks, UXO, human remains, lone working and so on). Tick who was there from the names in the staff logs and the team, type anyone else, and photograph the signed sheet. On the **staff log**, anyone with no site induction recorded is flagged (once inductions are being recorded).
  - **Dynamic risk assessment:** the RAMS are written and signed outside the app; this is the check at the point of work, done before a task starts and again when anything changes. Task, why now, where (with GPS), conditions; hazards and controls ticked from lists (with Other boxes); risk before and after the controls (Low, Medium, High); the decision (safe to proceed, proceed with extra controls, or stop and tell the supervisor); who was told; photos. If work is stopped, the form asks which supervisor was told and how it was made safe to restart, and the H&S summary lists it until that is filled in. High risk after the controls with no stop is flagged.
  - **Plant checks:** the daily pre-use check (tracks, hydraulics, fluids, lights, alarms, mirrors, quick hitch, bucket, seat belt, extinguisher, spill kit), the operator and their CPCS / NPORS card, the banksman, defects and **Safe / Not safe to use**.
  - **Vehicle checks:** the walk-round check before a vehicle is driven for work (tyres, lights, windscreen and mirrors, brakes, fluids, warning lights, seat belts, bodywork, load, first aid kit / extinguisher / spill kit, MOT, tax and business insurance), whose vehicle it is (company, hire, own), the mileage, defects and **Safe / Not safe to drive**. An own vehicle without business insurance confirmed is flagged.
  - **Drive log:** one journey for work: driver, vehicle registration, where from and to, set off and arrived, breaks, miles, passengers, conditions, and whether the driver was fit to drive. Registrations and names are offered from earlier records. The H&S summary adds up the driving and lists **Drive time by driver** (trips, hours at the wheel, miles and, with the staff log, the longest working day). Prompts: more than 2 hours at the wheel without a 15-minute break; a working day over 12 hours counting the drive; a driver not fit to drive; a journey in a vehicle with no check that day, or one its check found not safe. The limits are common driving-at-work guidance, not law: change `DRIVE_LIMITS` in `js/safety.js` to match the company's driving policy.
  - **Safety equipment:** first-aid kits, extinguishers, gas monitors, the CAT and Genny, ladders and so on, with where each is kept and when its next check, service or calibration is due. The list is sorted by due date; overdue items are flagged.
  - **Hazards on the map:** a hazard (deep excavation, live service, overhead line, contaminated ground, UXO, wasps…) with its controls and status (Active, Controlled, Removed). On the **Site plan**, tap **⚠**, pick **Point**, **Line** or **Area**, then tap the spot, or tap along the line or round the edge and **Done** (a hazard too big for one spot, e.g. an overhead line or soft ground). Walking it instead? Tap **Here** at each point to add your GPS position. A line or area can also be drawn or redrawn from the hazard's form (**Shape on the plan**). The **GPS accuracy** shows as a faint buffer round the hazard (the worst accuracy of the points walked; none if drawn by hand). Active hazards show on the Site plan and the web map for everyone, and `fw_hazards` in QGIS has `outline_line`, `outline_area` and `gps_buffer` geometry columns alongside the point.
  - **Weather at the site** (under the tiles): today's weather, the next 12 hours (temperature and chance of rain by the hour) and the next three days (temperature, rain, gusts), with prompts when it matters: thunderstorms (stop work in the open), gusts of 40 mph or more (lifting, fencing, signs, spoil heaps), 10 mm of rain or more (water in trenches, unstable sides), 27°C or more (water, shade, sun cream) and frost. From [Open-Meteo](https://open-meteo.com/) (free, no key; the Met Office model in the UK) for the project's **Central NGR** (or, without one, the middle of its GPS points). Only that position, rounded to about 1 km, is sent. The forecast is fetched at most once an hour and kept on the phone, so with no signal the last one shows, with its age. It is a prompt, not a substitute for Met Office warnings.
  - **H&S summary** (under the tiles, and on the web map's project summary): incidents and near misses, RIDDOR count, person-hours from the staff log and the accident frequency rate (RIDDOR incidents per 100,000 hours), people inducted, toolbox talks, daily checks (and how many had a No), plant checks, dynamic risk assessments and active hazards, with a list of what needs doing (unreported RIDDOR, work stopped by a risk assessment and not yet made safe, open incidents, overdue equipment, unsafe plant, trenches without a permit).
  - **Database and QGIS:** [`supabase/health-safety.sql`](supabase/health-safety.sql) (already run on the live database) adds the privacy rules for incidents, the `gis.buried_services` layer with its QGIS style, the views **`fw_incidents`**, **`fw_briefings`**, **`fw_risk_assessments`**, **`fw_plant_checks`**, **`fw_vehicle_checks`**, **`fw_drive_log`** (with minutes at the wheel and whether the vehicle was checked that day), **`fw_safety_equipment`**, **`fw_hazards`** and **`fw_health_safety`** (the figures per project), the new columns on `fw_trenches` and `fw_staff_log`, and lets the photo store take PDFs. H&S records stay with the company: they are left out of the ADS deposit pack.
- **Staff log (supervisors and admins only):** one per day: supervisor, site hours, unpaid break, and the staff present (name, role, time in/out, notes) with hours totalled. **Copy attendance** brings in everyone from the last log (e.g. Friday's on a Monday) on today's site hours; remove anyone who isn't in. Give people the **Supervisor** role in Team. The database blocks other users from reading staff logs. Export: More → Staff log CSV (one row per person per day), or the `fw_staff_attendance` / `fw_staff_log` / `fw_site_diary` views. Database setup: run `supabase/site-diary.sql`.
- **App colours** (More → Display → App colours): pick a colour scheme (Estuary, Oxford blue, Moss, Heather, Terracotta or Graphite: a main colour and three matching greys), or single colours from a Munsell-style chart, or both. Personal: kept on the phone and on your account. Dark screens keep their dark background. **My themes:** save the colours you're using as a named theme (up to 12), each card showing its scheme and Munsell chips (e.g. *Moss · Header 5YR 7/14*); tap one to switch back to it, or rename or delete it. Saved themes go with your colours to other phones, and **Standard colours for everything** leaves them in place.
- **OpenStreetMap background** on every map (the Site plan and the trench map): streets, fields, hedges and buildings under your layers, so the site is easy to place. The tiles are fitted to the British National Grid, so they sit at a slight angle to the grid lines.
  - **Turning it off:** use **🗺 OpenStreetMap background** in **Layers & find**, or under **More**. The setting is per phone and covers every map.
  - **Signal:** it needs signal. Offline, the background is blank and the rest of the map works as normal.
  - **Credit:** "© OpenStreetMap contributors" shows in the corner, and is printed on Site plan snapshots.
  - **Alignment:** it's a background for finding your way, not a survey base. OpenStreetMap is mapped to a few metres, and the app's grid conversion is good to about 5 m. See [Map background: licence and copyright](#map-background-licence-and-copyright).
- **Change history** on every record: each save notes who, when, and every field's old → new value. It's in **Change history** at the bottom of the form, newest first.
  - **Two layers:**
    1. **On the phone:** the phone keeps its own log, which works offline and travels with the record.
    2. **In the database:** with team sharing, the database keeps a fuller history (`supabase/record-history.sql`). It holds every version that reached the database, including **edits that were not applied**, for example an offline phone's older edit that arrived after a newer one, which used to vanish without trace. It also says **whose version an edit replaced**. Nobody can change or delete this history from the app. The staff log's history is supervisors only, like the log itself.
  - **Exports:** More → Backup → **Change history (CSV)**, one row per changed field. The ADS deposit pack includes `data/change_history.csv`, with names but no email addresses. In the database, use the `fw_change_history` view.
  - **Not tracked:** the live walk track, drawings on photos, and housekeeping fields.
- **Finding your way:** the project page shows where you left off (**Carry on**: the last record edited, and a button for the next one). Long forms open folded up, with a **jump bar** along the top (Context · Description · … · Stratigraphy) and a ✓ on each section with something filled in. Record lists mark records **still to finish** with a dot and say what's left under the number (*To finish: Munsell, inclusions, relationships*), and a button shows just those. An open record shows the same as a folded **To finish** line at the top: tap it for the full list, and tap an item to jump to its box (it opens the section). It updates as you fill things in. The **More** page has three tabs: **Backup** (backup first, then the exports), **Setup** (project details, survey check, number blocks, custom forms) and **Display** (sun mode, colour vision, map background, app colours). A relationship typed on the context sheet is added even if **Add** wasn't tapped.
- **Colour vision modes** (More → Display → Colour vision): red–green or blue–yellow colourblind-safe colours (Okabe–Ito) for warnings and the Site plan, with marker shapes and dashed lines so colour is never the only clue. Set per phone; QGIS styles can still be switched on.
- **Photo register (site DSLR):** the app logs the shots; the pictures stay on the camera. Each entry's number is the camera's **JPEG number**. Pick the **camera** (1, 2… when a site has more than one, each with its own run of numbers): the next entry takes that camera's next number, and you can type over it to match the camera screen. The first shot on a camera is typed in. Leading zeros are kept (0101 → 0102), and a camera rolling over from 9999 carries on at 0001. No number blocks: JPEG numbers don't overlap. A JPEG number can't be logged twice on the same camera. Tag the **contexts shown**; each context sheet lists its shot IDs (e.g. `4512 · cam 1`) with a **+ Photo** button. **Save & new** keeps the subject, contexts, facing and scales for the next shot (the camera follows on), so the shot without the board is quick to log.
- **Exports**
  - CSV registers for each record type (opens in Excel)
  - A full JSON backup, including photos, to move or archive a project
- **Import (CSV)** (More → Backup → Import): add records from a spreadsheet, e.g. a register typed up in Excel. It reads the same columns as the CSV export, so you can export, edit and import back, or use **Blank template**. Column names can also be the form labels (e.g. *Context no.*, *Type*). A preview lists new records, existing ones with different values (only updated if you tick the box: filled-in cells replace what's there, blank cells change nothing), unchanged rows, and anything to check: no number, the same number twice, a choice that isn't on the list (kept as typed), a date it can't read (UK dates like 25/03/2026 and Excel's semicolon CSVs are fine). Relationships are read in the export's wording (`FILLS 1000; is BELOW 1002 (possible)`) and added two-way. Imported records sync to the team like any other; changed interpretations are kept in the history. Not for the staff log (its CSV is one row per person).

## Using it

1. Open the hosted app in Chrome (Android) or Safari (iPhone/iPad).
2. Use **Add to Home screen** so it works offline as an app.
3. Create a project, then record contexts, finds and so on.
4. **More → Backup → Full backup at the end of every day.** Browser storage can be cleared by the device, so the backup file is your safety net: copy it off the phone (email, OneDrive, Google Drive). The app reminds you: **More → Export** shows when this phone last backed up and how many records have changed since, and the Records screen shows a **Time for a backup** banner once the last backup is over a day old and something has changed (**Later** hides it until the app is next opened).

### The context sheet

- **Trench no.** links to the Trenches register (evaluations: the trench it lies in). A new number asks to check it out of the register. **Area** is for strip, map & sample projects: it suggests the open areas in the Trenches register.
- **Feature no.** isn't on the context form: it's filled in from the intervention, and still goes to the database and QGIS (`context_feature`).
- **No location:** contexts and small finds are located by the surveyor.
- **Finds & samples** come from their own forms, not tick boxes. The context sheet lists its small finds, bulk finds and samples, with **+ Small find / + Bulk find / + Sample** buttons that open a new form already filled in with the context (and intervention), and come back to the context when saved.
  - **Small finds** take the next SF number from the register and are surveyed in (`gis.small_finds`).
  - **Bulk finds** have no number of their own: each is recorded against its context number, one entry per finds type (e.g. "Context 1001 · Pottery"), with count and weight. The intervention is filled in from the context, and **Save & new** keeps the context for the next finds type. A `bulk_finds` survey point links to them by context number and finds type: its card on the Site plan opens them (or creates one); the bulk find's own form shows **On the survey** and zooms to its point; the supervisors' survey check counts bulk finds too; the web map links them both ways; and `gis.bulk_finds_linked` totals them (`bulk_recorded`, `bulk_materials`, `bulk_count`, `bulk_weight_g`…). The survey layer's **Finds type** list is the app's materials (Pottery, CBM, Animal bone… Other: `supabase/bulk-finds-types.sql`), so a point links on an exact match. Points on the earlier, broader list still link: **Bone** covers Animal / Human / Burnt bone, **Lithic** Flint and Burnt flint, **Metal** Iron, **Industrial Residue** Slag, and **Unsure** anything else; those stay at the end of the dropdown marked *old list*. After changing the list, reload the layer's style in QGIS (*Properties → Style → Load Style → From database*), save the project and sync it to QFieldCloud: QGIS and QField keep their own copy of the form.
  - **Number blocks:** under **More → Setup → Number blocks**, issue each person a block in **every register at once** (contexts, small finds, samples, interventions, drawings, trenches; not photos, which the camera numbers), or top up one register. Like handing a supervisor a block of the paper register. Default sizes: contexts 100, small finds 50, trenches 10, the rest 20. Their phone numbers new records from their own block, so two people working offline can't pick the same number. The number box says which block a number comes from and how many are left, and warns (and asks at save) if someone types a number from another person's block. Blocks are stored on the project, so every phone gets them at sync; issue them while people still have signal.
  - **Renumbering:** change a record's number and save. Everything that points at the old number (finds, samples, bulk finds, drawings, other contexts' relationships, and shapes on the site plan) is listed to carry across. If the old number is a duplicate from two phones offline, nothing is ticked: tick only what belongs to this record, and the rest stays with the other one.
  - **Interpretive confidence:** contexts record how sure the interpretation is (Certain / Probable / Possible), *why*, and *what would change it*. Stratigraphic relationships can be marked probable or possible too (tap the chip to change); both contexts carry the same certainty, and the **Matrix** lists the ones still to confirm.
  - **Quality prompts, not rules:** saving a context that looks thin lists what's worth a second look. It checks by context type: deposits (colour, Munsell, composition, inclusions), cuts (shape in plan, sides, base), masonry (materials, bonding), skeletons (body position, head direction, bones present), and for all: dimensions, a description of some length, interpretation and confidence, and relationships. The prompts are in `check` on the context type in `js/schema.js`. *OK* saves anyway, and the same list isn't asked again.
  - **Interpretation history:** when an interpretation, its confidence or its reasoning changes, the earlier version is kept (with date and recorder) and shown under *Earlier interpretations*. It's in the CSV export and in QGIS as `interpretation_history`.
  - **Research-ready fields:** a few fields are kept in forms that a computer can count and compare across sites, not just read:
    - **Inclusions** are still typed (or picked) as words, and are also saved split into parts: frequency, size, shape and material for each one (`occasional sub-angular flint <20 mm` → *occasional · <20 mm · sub-angular · flint*).
    - **Munsell** is optional, but the form reminds you when a deposit has a colour without one, and flags a code that isn't in the usual form (e.g. `10YR 4/3`). Exports split it into hue, value, chroma and moist/dry.
    - **Periods** carry their start and end years (Historic England Periods List; BC as negative years).
    - **Monument type (FISH):** contexts and interventions have a *Monument type* box beside the free-text interpretation. It suggests 134 FISH Thesaurus of Monument Types terms for excavated features (Ditch, Pit, Post hole, Beam slot, Corn drying oven…).
    - **Key observations:** a tick list on every context, which changes with the context type: e.g. a **cut** offers recut, undercut sides, tool marks, post-pipe, packing stones, scorched sides, terminus; a **fill** offers charcoal-rich, primary fill, natural silting, deliberate backfill, tip lines; a **layer** offers buried soil, occupation surface, made ground, colluvium; **masonry** offers mortar bonded, dry-stone, reused material, robbed; **timber** offers bark edge, joints / pegs, suitable for dendro; a **skeleton** offers grave goods, coffin fittings, intercutting burials, pathology. Truncated, root disturbance, animal burrowing and modern contamination are on every list, in the same words, so one search finds them. Anything already ticked stays ticked if the type changes. The lists are `OBSERVATIONS_BY_TYPE` in `js/research.js`. It's quick to fill in and easy to search. Anything not on the list goes in **Other observations** (free text; separate several with semicolons). The database view **`fw_observations_other`** counts these across every project, commonest first, with the context types and sites they were typed on, so the list can be reviewed as data grows and the common ones added to `OBSERVATIONS_BY_TYPE`. They're searched by the Research words box, and in the archive's `context_observations.csv` with `on_list` = no.
  - **Word lists (controlled vocabularies):** taken from Historic England's FISH thesauri (version 29, April 2026) and its Periods List, with each term's official URI:
    - **Periods:** 69 periods from the Historic England Periods List: the main periods and sub-periods (Early/Middle/Late Neolithic … Late Roman, Anglo-Saxon, High/Late Medieval, Tudor … Cold War), plus the 1st–21st centuries, with the list's own start and end years. *Modern* is kept for convenience.
    - **Monument / feature types:** 134 excavation terms from the Thesaurus of Monument Types.
    - **Objects:** 167 terms from the Archaeological Objects Thesaurus (pottery forms, lithics, dress fittings, tools, fixtures…).
    - **Building materials:** 51 terms from the Building Materials Thesaurus, in the masonry *Materials* box (limestone, Bath stone, brick, Roman tile, mortar…).
    - Any value is still allowed; the form says whether it's a listed term. If you type a synonym the thesaurus files under another word (Posthole, Hone, Loom weight, Romano-British), it names the proper term with a **Use it** button. Exports link synonyms to the proper term's URI too. Every box with a word list (periods, objects, monument types, contexts, areas, cameras) opens a proper drop-down under the box: tap ▾ to see the whole list, or type to narrow it (`js/combo.js`). Phones no longer show the list as a strip of chips above the keyboard. To change the lists, edit `tools/fish-lists.json` and run `python3 tools/fish-import.py` (see `docs/FAIR.md`).
- **Custom forms:** under **More → Setup → Custom forms**, supervisors design their own recording forms (e.g. a test pit sheet, a building recording checklist) without touching the code:
  - Give the form a name, then add fields. Each field has a **name** and a **data type**: short text, long text, whole number, decimal number, date, time, yes / no, pick one from a list, tick any from a list, context number, or period (Historic England list). Fields can be required and have a hint.
  - Choose whether records are numbered (with a prefix such as TP), and whether the form takes pictures and a GPS position.
  - The form appears on the Records page under **Custom forms**, works offline, and syncs like any other register. It's in the CSV export and the archive deposit pack (with its data dictionary).
  - Each field gets a database **column name** made from its name (e.g. *Depth to natural (m)* → `depth_to_natural_m`). It can be changed until the form is saved, then stays fixed so the data stays in step.
  - **Download form file** shares a form with another team; **Load a form file** or **Copy a form from another project** reuses one.
  - Only supervisors and admins can make or change forms (the database enforces it). A form with records can't be deleted.
- **Stratigraphy** reads as a sentence: *Context 1001* **is ABOVE** *context 1000*, **is BELOW** *context 1002* (also CUTS, FILLS, ABUTS…). The other context gets the matching entry on save.
- In the database/QGIS the context also carries `small_finds`, `bulk_finds` and `samples` lists, built from those forms.

## Team sharing setup

This uses the same free Supabase setup as the Harcourt Kanban. It takes about 15 minutes, once.

**How it behaves in the field:** every record saves on the phone first, so it works with no signal. The chip at the top right shows the state: **✓ Synced**, **↑ 3 to sync**, or **Offline · 3**. Changes upload as soon as there's a connection, and other people's records appear on your phone. If two people edit the same record, the most recent edit wins. If two phones give out the same context number while offline, the list flags it so someone can renumber one of them.

### 1. Create the database

1. At [supabase.com](https://supabase.com), click **New project** and choose the **London** region. You can also reuse the kanban's project: all the tables here start with `fw_`, so nothing clashes.
2. Open **SQL Editor**. Paste in all of [`supabase/schema.sql`](supabase/schema.sql), **change the email at the bottom to yours**, then click **Run**. That makes you the first admin.
3. Open a new query, paste in [`supabase/sketches.sql`](supabase/sketches.sql) and click **Run** (it turns sketches into pictures for QGIS). Do the same with [`supabase/munsell.sql`](supabase/munsell.sql) (Munsell colours for QGIS). Then do the same with [`supabase/views.sql`](supabase/views.sql). This adds the tidy export tables.

### 2. Create your login

1. Go to **Authentication → Users → Add user → Create new user**. Use the same email, set a password and tick **Auto confirm user**.
2. Go to **Authentication → Sign In / Providers** and turn **off** "Allow new users to sign up".

### 3. Connect the app

In Supabase, open **Project Settings → API**. Copy the **Project URL** and the **anon public** (or publishable) key into [`config.js`](config.js), then commit. The app asks everyone to sign in from then on.

### 4. Add your team

1. In the app, go to **👥 Team & account → Add someone**. Enter their name, initials and email. Choose *Admin* only if they should be able to manage the team.
2. In Supabase, go to **Authentication → Users → Add user** with the same email and a temporary password, and tick *Auto confirm user*.
3. Send them the app link and the temporary password. They can change it in **Team & account**.

To remove someone, tap ✕ next to their name. Their access stops straight away, but their records stay.

### Getting the data out

| Want | How |
|---|---|
| Spreadsheet of contexts, features, finds, etc. | Supabase **Table Editor** → pick a `fw_contexts` / `fw_interventions` / `fw_finds` / `fw_samples` / `fw_photos` / `fw_drawings` view → **Export → CSV** |
| Relationships for a Harris matrix | The `fw_relationships` view: one row per relationship |
| Live layer in **QGIS** | Layer → Add Layer → **PostgreSQL**. Details are in Supabase under **Connect → Session pooler**. Set SSL mode to *require* and add any `fw_` view. Each view has a `geom` point column in EPSG:27700. |
| **ArcGIS Pro** | Same connection details, via **Insert → Connections → New Database Connection** (PostgreSQL). |
| Photos in QGIS | See [Seeing photos in QGIS](#seeing-photos-in-qgis) below |
| Drawing sheet scans in QGIS (to georeference) | See [Drawing sheet scans in QGIS](#drawing-sheet-scans-in-qgis) below |
| One project from a phone | In the app: **Export** tab → CSV / photos / backup. This works offline. |
| **Custom forms** | Every custom form's records are in `fw_custom_records` (one row per record) and `fw_custom_values` (one row per field value) straight away. For a table with one typed column per field, run `select public.fw_make_form_views();` in the Supabase **SQL editor** (the form builder shows the line for each form). It makes a `fw_form_<name>` view per form, with a `geom` point if the form takes GPS. Re-run it after changing a form's fields. |
| Research tables (one row per inclusion, per observation, per dated find) | The `fw_context_research`, `fw_context_inclusions`, `fw_context_observations`, `fw_find_periods` and `fw_vocab_terms` views (`supabase/research-fields.sql`). See [docs/FAIR.md](docs/FAIR.md#research-ready-fields). |
| **Archive deposit (ADS)** | In the app: **More → Backup → Archive deposit pack**: registers, relationships, GIS layers, pictures, data dictionary, metadata, licence and checksums in one ZIP. Fill in the OASIS ID, rights holder and licence in the project details first. See [docs/FAIR.md](docs/FAIR.md). |
| Everything, raw | The `fw_projects`, `fw_records` and `fw_files` tables. Photos are in **Storage → fieldwork-photos**. |

Deleting in the app only flags a record (`deleted = true`), so it can be recovered from the database.

### Seeing photos in QGIS

_Only for photo records made before the register moved to DSLR JPEG numbers (images attached in the app)._

Photo images are stored privately, so QGIS can't fetch them directly. Download them into a folder instead, and point QGIS at it:

1. In the app: **Export → Download photos**. Unzip the file into a folder, e.g. `C:\Sites\LEI26\photos`. Every image is named like `LEI26_P12_3f9a1c2e.jpg`.
2. In QGIS, add **`fw_photo_files`** (one point per image, from the database).
3. Layer **Properties → Attributes Form** → click **`file_name`** (or `photo_file`) → Widget type **Attachment**:
   - **Default path:** your photos folder
   - **Store path as:** *Relative to default path*
   - **Integrated document viewer:** *Image*
4. Use the **Identify** tool (or open the attribute form) on a point to see the photo.

Optional map tip: in Layer **Properties → Display**, set HTML map tip to `<img src="file:///C:/Sites/LEI26/photos/[% "file_name" %]" width="300">` and turn on **View → Show Map Tips**.

Re-download the ZIP after new photos are taken.

### Drawing sheet scans in QGIS

On a **drawing** record in the app, the **Drawing sheet scans** box takes a picture of the paper
drawing sheet: **📷 Take photo** (the camera) or **🖼️ Upload file** (a scan or a photo already on the
phone or computer; you can pick several). Scans are kept **full size** (up to 6000 pixels on the long
side; smaller images are not touched), so they're good enough to georeference. Lay the sheet flat and
photograph it square-on, in good even light, with the whole sheet and its registration crosses in view.

To get them into QGIS (to georeference them, or run them through a section clipper plugin):

**A. Download script (easiest, keeps up to date).** Run once in [`supabase/drawing-scans.sql`](supabase/drawing-scans.sql) (already done on the live database).

1. Save your QGIS project. Open **Plugins → Python Console → Show Editor → Open Script**, pick
   [`qgis/download-drawing-scans.py`](qgis/download-drawing-scans.py) and click **Run Script**.
2. Sign in with your **app** email and password (not saved anywhere), and enter a site code or leave it empty for every site.
3. The scans are saved in a **`drawing_scans`** folder next to the project, named like `LEI26_D4_3f9a1c2e.jpg`
   (site code, drawing number, part of the file id). Files already there are skipped, so run it again whenever new scans are added.
4. It adds the **`drawing_scans`** layer (group *OpenTrowel*): one point per scan, placed in the middle of that
   drawing's surveyed points in `gis.drawing_points` (no position if the drawing isn't surveyed yet; it's still in the attribute table).
   Click a point with **Identify** to see the scan; the **`project_file`** field is set up as an Attachment, and the map tip shows it too.

**B. ZIP from the app.** **Export → Download drawing scans** gives the same files plus `drawing_files.csv`.
Unzip into a `drawing_scans` folder next to your QGIS project.

**Georeferencing:** **Layer → Georeferencer → Open Raster** → pick the scan from the `drawing_scans` folder.
Use the surveyed drawing points (`gis.drawing_points`, e.g. D4.1, D4.2…) as control points: in the
Georeferencer, add a point on the sheet's registration cross, then **From Map Canvas** and click the matching surveyed point.
A section clipper or other plugin can open the same file from the folder.

### Fieldwalking finds in QGIS

Run [`supabase/fieldwalking.sql`](supabase/fieldwalking.sql) once (already done on the live database). It adds these layers (all EPSG:27700, all with default styles):

| Layer | What it is |
|---|---|
| **`gis.fieldwalking_areas`** | The fields / collection areas. **You draw these** (editable in QGIS and QField): one polygon per area with `area_no` (e.g. F1) and an optional `name`. `site_code` fills in from the red-line boundary like the other layers. |
| **`gis.fieldwalking_finds`** | One point per find with a GPS position: `find_no`, `find_type`, `find_group`, `quantity`, `description`, `gps_accuracy_m`, `grid_ref`, `gps_time`, `recorder`, `record_date`, `area_no` (the area it lies in) and `walk_no`. |
| **`gis.walked_routes`** | One line per walk: `walk_no`, walker, date, start and end, `look_width_m`, `length_m`, `finds`, `in_progress`. |
| **`gis.walked_coverage`** | Each route buffered by the look width each side, flat ends: the ground notionally looked at. White gaps between strips haven't been walked. |
| **`gis.fieldwalking_area_coverage`** | Each area with `area_ha`, `covered_ha`, **`covered_pct`**, `finds`, `items`, **`items_per_walked_ha`** (density corrected for how much was actually walked), `walks` and the walk `conditions` recorded for it. Labelled "F1: 42% walked, 18.5 items/ha". |

Only `fieldwalking_areas` is editable; the rest are read-only views that update as the phones sync. In QField, add `fieldwalking_areas`, `walked_coverage` and `fieldwalking_finds` to see coverage while out in the field (the app shows the same on its Site plan).

- **Adding it:** in QGIS's Browser, under your Supabase connection → `gis`, drag in `fieldwalking_finds`. If QGIS asks for a feature id, choose **`fid`**. The style loads by itself:
  - categorised by **find type**
  - each group in its own colour and marker shape (flint ▲, pottery ●, CBM ■, metal ◆…)
  - each find labelled with its FW number
  - a **dashed ring round each point the size of its GPS accuracy**, drawn with a geometry generator: `buffer($geometry, "gps_accuracy_m")`, in metres. A big ring means a less certain position.
- **Read-only:** finds are recorded and corrected in the app; QGIS shows them live once the phones sync. For QField, add it to the project like the other layers.
- **Find types:** the list is in `js/schema.js` (`FIELDWALK_GROUPS`). To add, rename or recolour, edit it there and run `node tools/make-fieldwalking.mjs > supabase/fieldwalking.sql`, then run that file in Supabase. The app and the QGIS categories then match.
- **Check the terms:** the find types are FISH thesaurus preferred terms written in sentence case, from memory. Check them against the current FISH Archaeological Objects Thesaurus before relying on them.

### Metal detecting finds in QGIS

Run [`supabase/fieldwalking.sql`](supabase/fieldwalking.sql) (again, if it's already on the database), then [`supabase/metal-detecting.sql`](supabase/metal-detecting.sql). Both are safe to re-run.

- **`gis.metal_detecting_finds`:** one point per find with a GPS position. Its columns are:
  - `find_no` (MD1…), `find_type`, `find_group`, `material`, `quantity`, `period`, `description`
  - `depth_cm`, `found_in`, `detector_signal`, `completeness`, `condition`, `kept`
  - `possible_treasure`, `reported_to_flo`, `pas_id`, `found_by`, `record_date`
  - `gps_accuracy_m`, `grid_ref`, `area_no` and `walk_no`

  It is styled like the fieldwalking finds: categorised by find type, coloured and shaped by group, with a dashed GPS accuracy ring, and labelled with the MD number. It is read-only; edit the finds in the app.
- **Shared layers:** detecting routes are walks, so they appear in `gis.walked_routes` and `gis.walked_coverage` with `survey = 'detecting'` and the `detector`. `gis.fieldwalking_area_coverage` counts metal detecting finds too.
- **Find types:** the list is in `js/schema.js` (`DETECT_GROUPS`). To change it, edit it there, run `node tools/make-metal-detecting.mjs > supabase/metal-detecting.sql`, then run that file in Supabase. Check the terms against the current FISH Archaeological Objects Thesaurus.

### Shading contexts by soil colour in QGIS

Contexts with a Munsell reading get `context_munsell`, `context_munsell_2` and `context_munsell_hex` (an approximate screen colour such as `#735c41`) on every linked layer, e.g. `gis.excavated_slots_linked`.

To shade the plan by recorded soil colour: Layer **Properties → Symbology** → *Single symbol* → click the fill colour's **data-defined override** (the little ⊟ button) → **Edit…** → `coalesce("context_munsell_hex", '#d9d9d9')` (grey where no reading was taken). The colours are approximate: good for spotting patterns, not for matching.

### Seeing sketches in QGIS

Two ways. Try **A** first; **B** works everywhere, including QField.

**A. Live, straight from the database (no files).** Each linked layer (e.g. `gis.excavated_slots_linked`) has `intervention_sketch_plan_image` and `intervention_sketch_section_image`: the sketch drawn as a picture by the database, always up to date once the phone has synced.

- **Map tip:** Layer **Properties → Display** → HTML map tip:
  `<img src="[% "intervention_sketch_plan_image" %]" width="400"><br><img src="[% "intervention_sketch_section_image" %]" width="400">`
  Then turn on **View → Show Map Tips** and hover over a slot.
- **In the form:** Layer **Properties → Attributes Form** → *Drag and drop designer* → add an **HTML widget** with the same `<img>` line.
- If you see a blank box or the text `data:image/svg…`, your QGIS (or QField) build doesn't show this kind of picture: use **B**.

**B. As image files (works in QGIS and QField).**

1. In the app: **Export → Download sketches**. Unzip into a folder next to your QGIS project, e.g. `C:\Sites\LEI26\sketches`. Each sketch is named like `LEI26_I3_plan.png` / `LEI26_I3_section.png` (site code, intervention number, plan or section). `sketch_files.csv` lists them.
2. On a linked layer, Layer **Properties → Attributes Form** → click **`intervention_sketch_plan_file`** (and `intervention_sketch_section_file`) → Widget type **Attachment**:
   - **Default path:** your sketches folder (use a path relative to the project, e.g. `sketches`, so it travels with the project to QField)
   - **Store path as:** *Relative to default path*
   - **Integrated document viewer:** *Image*
3. Use **Identify** (or tap the shape in QField) to see the sketch. For QField / QFieldCloud, keep the `sketches` folder inside the project folder so it's packaged with it.

The file columns are empty until a sketch is drawn. Re-download the ZIP after new sketches are drawn or changed.

### Site plan (your QGIS layers)

Each project has a **Site plan** tab. It shows every layer in the `gis` schema (slots, levels, trenches, section lines, survey finds and samples…) and your own position, all in British National Grid. It works offline: layers download to the phone at each sync.

**Context labels** (`gis.context_labels`): a point layer for placing context numbers on the plan. In QGIS or QField, drop a point where the number should sit and type the context number; it shows as a bold label with a white halo over a small grey dot (the dot is there so the point can be tapped and moved). `context_labels_linked` adds the context's app fields (type, interpretation…) for styling. Renumbering a context in the app renumbers its labels. **From the app:** on the Site plan tap the tag button, tap where the number goes and type the context number → **Save to GIS** (needs signal); it appears in QGIS and QField straight away. The label takes its brackets from the context sheet: **[cut]** or **(fill, layer…)**. The database writes them into the label's `context_no` (whether it was placed from the app, QGIS or QField), so the app, web map, QGIS and QField all show the same; change a sheet's type and its labels follow. With no sheet yet (or no type chosen), the number stays as typed. Set up by [`supabase/context-label-brackets.sql`](supabase/context-label-brackets.sql) (already run on the live database). As you type the number the form shows the sheet (type and description), or says **there's no context sheet yet**, with **Save and create the context sheet** (saves the label, then opens a new context sheet with that number, ready to fill in) or **Save label only**. Tapping a label that has no sheet says so too, with **＋ Create context**. Tap a label for **✥ Move** (then tap the new spot) or **Delete label**; changes are stamped with your name. Database setup: run `supabase/context-labels.sql`, then `supabase/context-label-brackets.sql`; in QGIS add the layer from the PostgreSQL connection and the style loads automatically.

- **Chips** turn each layer on and off. **Zoom to…** jumps to one layer. **Fit all** shows everything.
- **＋ / －**, pinch or scroll to zoom. You can zoom out to the whole country; features too small to see become dots, so far-away layers are easy to find.
- **QGIS styles:** each layer is drawn with the style saved from QGIS (colours, line widths, dashes, categories, labels). Save styles in QGIS with *Layer Properties → Style → Save as Default → Datasource Database*, then tap **↻ Update layers**. Untick **QGIS styles** to use the app's simple colours.
- **Tap a feature** to see its attributes, with buttons to open the linked context, find, sample or drawing. Tap a slot for its intervention and contexts; if the intervention hasn't been recorded yet, **Check out intervention** issues the number.

- **Check and correct on site:** tap a feature → **✏️ Edit attributes** to fix its values (with the same dropdowns as the QGIS form). It saves straight to the GIS database (needs signal) and records who changed it in `edited_by` / `edited_at`. Buttons like **✏️ Context 1003** open the linked app record; saving it brings you back to the Site plan in the same place. Records linked **through the sheets** show too, marked ↳: tap a context label and you also get **↳ Intervention 3** (from the context sheet's Intervention) and **↳ Trench 1** (from the intervention's Trench); a small find or sample point leads to its context and on from there. So a shape only needs its own number surveyed on it.
- **Find a feature:** pick a layer in the **Find a feature** list, then pick a feature (e.g. *Intervention 1*, *61.3 · Natural*) to zoom straight to it. The feature's details and editor appear **above the map**.
- **Records stay tied to their shape:** a record opened from a shape shows *🔗 Linked to … on the site plan*. Editing it updates that same record — never a new one.
- **Not on the survey yet?** A saved context, intervention, feature, trench, small find, sample or drawing with no shape carrying its number shows a gentle **📍 Not on the survey yet** note at the top of its form: either it hasn't been surveyed yet, or the number went in differently on the survey (worth a check with the surveyor). It says which layers it looked in and when the phone last updated the site plan. Contexts only count slots, the site plan, levels and context labels (a small find point carries its context's number but isn't the context). No note if the phone has no copy of the site's layers, or the site has no layer for that kind of record (e.g. no samples layer). Tap ✕ to close the note: it shrinks to a small *📍 Not on the survey yet* button (tap it to open the note again), and stays closed for that record on that phone. When the record **is** on the survey, a green line says so instead: *📍 On the survey: linked to 2 GIS shapes in Slots, Levels*. Tap **Show on the map ›** on that line to open the Site plan zoomed to those shapes, with the first one selected (its layer is switched on if it was off; you're asked first if the form has unsaved changes). Use the shape's **✏️** button or Back to return to the record. A record made on this phone shows no note the first time it's reopened either (it won't have been surveyed yet); the note appears from the next time you go back in.
- **Bulk finds and samples don't need surveying:** they're placed by their **context** and **intervention**. Once the context's or intervention's shapes are on the survey (slot, site plan feature, context label…), the bulk find or sample counts as on the survey too: its form says *On the survey through its intervention 5 (Slots)*, **Show on the map** zooms there, the survey check counts it, and the web map shows the slot under *On the site plan (through its context / intervention)*. A sample's intervention is its context's. If one does get its own survey point, that point is used instead. Small finds still need surveying in. (The rule is `PLACED_BY_CONTEXT` in `js/shape-fields.js`.)
- **Survey check (supervisors and admins):** **More → Setup → Survey check** compares the whole site's records with the survey: a summary per register (e.g. *Contexts: 41 of 54 on the survey*), a table of **records not on the survey**, and a table of **numbers on the survey with no app record** (with who surveyed or last edited the shape). Where a number on one list is one keystroke away from a number on the other (one digit wrong, missing, extra or two swapped, e.g. 1003 / 1030), it shows as a **possible match**: one of the two is probably a typo. Numbers under 3 characters aren't matched (SF7 / SF8 would always match). **Download as CSV** saves both tables. It uses the phone's copy of the site plan, so update the Site plan first for the latest survey.
- **Missing records are created for you:** if you type a context, intervention, find, sample or drawing number into a shape's attributes and the app has no record for it, saving creates that record (filled in with the shape's trench, intervention, feature and context). Shapes that already carry a number with no record show a **＋ Create …** button.
- **Shape edits flow into the app record:** values entered in a shape's attributes are copied into the matching app record — when it's created and on every later edit. Trench → Trench; intervention / feature / context numbers → the same fields; height → Level (m OD) for finds and samples (0 = no height); bag count → Bags for bulk finds; finds type → Material (or Object if it isn't a material); sample type → Type; bucket count → No. of tubs; drawing sheet and type. The mapping is in `js/shape-fields.js`.
- **App edits flow back to the shapes:** saving a record in the app updates every shape on the site that carries its number — e.g. editing find SF7's context, level or material updates the SF7 survey point; changing context 1000's trench updates levels tagged with context 1000; renumbering a record renumbers it on its shapes. It never renumbers a shape that *is* something else (moving context 1000 to another intervention won't renumber the slot). Dropdown values QGIS doesn't list (e.g. a material with no matching finds type) are left alone. Without signal the changes wait and go at the next sync.

**Context numbers on survey levels (automatic):** a level in `gis.levels` with no context number typed in gets one worked out by the database, from where it sits:

1. **Inside an intervention** (a slot in `gis.excavated_slots`): the **lowest cut** in that intervention, from the app's stratigraphic relationships (a recut sits above the cut it cuts, so the first cut wins). No cut recorded yet → the lowest context in the intervention.
2. **On a site plan feature** (ditch, pit… in `gis.site_plan`) **but outside any slot**: the context at the **top** of the nearest intervention dug through that feature. No intervention in it yet → the feature's own context number.
3. **Outside every slot and feature:** the **natural substrate** number. Set it once per project in the app: **Edit project details → Natural substrate context no(s).** (otherwise the first context interpreted as *Natural…*). Where the geology changes across the site, enter several (e.g. *1002, 1010*): each level gets the one seen nearest to it — in a trench (matched by the context record's trench number), an intervention, or a level the surveyor numbered by hand. The project's **topsoil** and **subsoil** numbers are set on the same page.

**Level type steers it first** (the `level_type` dropdown in QGIS / QField): *Ground surface* → the project's topsoil context; *Top of natural* → the natural substrate (as in 3); *Top of context* / *Base of cut* → the top or lowest context of the intervention the level is in. *Spot height*, no type, or nothing found for the type → by location, as above. The old imported value *Natural* (on every level brought in before the list) counts as by location too.

- `context_from` on each level says where its number came from, e.g. *auto: lowest cut in intervention 5* or *surveyor*.
- **A number typed in QGIS or QField is never overwritten** (`context_from` = *surveyor*). Clear it to hand the level back to the automatic rules.
- Automatic numbers update themselves when slots, features, levels, app contexts or relationships change (stamped *OpenTrowel (level contexts)* in `edited_by`). To rerun by hand: `select gis.fw_assign_level_contexts();` in the Supabase SQL Editor.
- Automatic numbers don't count as "on the survey" for the note and Survey check above (they're a guess, not the surveyor's).
- Set up by [`supabase/level-contexts.sql`](supabase/level-contexts.sql) (already run on the live database).

**Survey details on the QGIS / QField layers** ([`supabase/survey-attributes.sql`](supabase/survey-attributes.sql), already run on the live database):

- **Accuracy and method:** survey points (small finds, bulk finds, samples, levels, drawing points, survey control) have **Horizontal / Vertical accuracy (m)**, and those plus the drawn layers (trenches, limit of excavation, slots, site plan, break of slope, watching brief areas) have **Survey method** (GNSS RTK, GNSS (handheld), Total station, Tape and offset, Digitised from a plan, Imported (CAD)). In QField they fill themselves in from the GNSS receiver when the point is taken at the GNSS position (*GNSS RTK* when the fix is RTK); placed by hand they stay empty, to pick from the list.
- **Trench and area status:** `trench_location` has **Status** (Planned, Open, Recorded, Backfilled) and `limit_of_excavation` has **Status** (Stripped, Cleaned, Excavated, Signed off), each with **Status since**, filled in with the day the status changed. Trenches already marked backfilled started as *Backfilled*. The web map's **Progress** panel counts them, and its **Progress** layers (in Map layers, off until ticked) colour trenches and areas by status, with a key.
- **Bags and find levels from the survey:** a bulk find's **Bags** is filled in from the `bag_count` on its survey point(s) (all the points for that context and finds type, added up), and a small find's **Level (m OD)** from its point's `height` (or the point's Z). Only empty boxes are filled, when the record is saved and whenever the survey points change; a height of 0 counts as none (QField saves 0 without one). Phones pick it up at the next sync; the change history shows *OpenTrowel (from the map)*. The export views carry them as `fw_bulk_finds.bags` and `fw_finds.level_z`.
- **Small finds and samples: the surveyor only needs the number.** Record the find or sample in the app first (with its context). When the surveyor takes the point with just the find or sample number (SF12, 7…), the database fills in the point's **context number** and **intervention number** (`intervention_no`, the intervention of that context) from the app. If the find is moved to another context in the app, or the context's intervention changes, its points follow. The app's value wins where it has one; where it has none (no record yet), what the surveyor typed stays. The form boxes read *Context (filled in from the app)* and *Intervention (filled in from the app)*; edits show as *OpenTrowel (from the app)* in `edited_by`. ([`supabase/point-refs.sql`](supabase/point-refs.sql))
- **After any style change:** QGIS and QField keep their own copy of each form, so run [`qgis/reload-styles.py`](qgis/reload-styles.py) in QGIS (reloads every layer's style from the database), save the project and sync it to QFieldCloud.

**Edit stamps from QGIS / QField:** every layer has `edited_by` and `edited_at`, filled automatically. App edits record the team member's name. For QGIS/QField edits to record a name too, set the `edited_by` field's default value to `@user_full_name` with *Apply default value on update* ticked (Layer Properties → Attributes Form); otherwise they show as "QGIS / database".

**Site boundary:** draw the red line in `gis.site_boundary` and give it the site code. Every shape inside it, in any layer, takes that site code automatically, now and whenever it's added or moved; shapes outside every boundary keep the code typed on them. Nested boundaries: the smallest wins. Set up by [`supabase/site-boundary.sql`](supabase/site-boundary.sql).

**Setup (once):**
1. Each QGIS layer in `gis` needs a `site_code` column matching the app's site code ([`supabase/gis-tidy.sql`](supabase/gis-tidy.sql) adds it). New layers appear automatically.
2. In the Supabase SQL Editor, run [`supabase/site-plan.sql`](supabase/site-plan.sql), then [`supabase/gis-edit.sql`](supabase/gis-edit.sql).
3. In the app, open **Site plan** and tap **↻ Update layers**.

The `gis` schema stays private. The phones can only read layers through that one function, only when signed in as a team member, and only for their site.

### Trenches

**Trench and Area filled in from the map.** Leave a context's **Trench** or **Area** (or an intervention's *Trench / Area*) empty and the database fills it in from where the record lies: its shapes in QGIS / QField (excavated slots, site plan, context labels, and the small finds, samples and bulk finds in that context) inside a **trench location** polygon give the trench, and inside a **limit of excavation** with an area number give the area. It happens when the record is saved and whenever those layers change; phones pick it up at the next sync. A number someone typed is never changed, and a filled-in number stays put — clear the box to have it worked out again. The change history shows these edits as *OpenTrowel (from the map)*. (`supabase/auto-trench-area.sql`)

The **Trenches** register holds a form per trench: type, purpose, dimensions (length, width, area, max depth, orientation), topsoil/subsoil depths, levels, natural geology, machine, date opened, archaeology present/recorded, backfilled, description, notes and photos.

- **Linked to `gis.trench_location` by trench number.** Tap a trench outline on the Site plan → **＋ Create trench 9** (or **✏️ Trench 9** once it exists). Archaeology present/recorded, backfilled and notes are kept the same in both directions.
- **Trench plan** at the bottom of each trench form: the site plan zoomed to that trench with every layer drawn (slots, levels, finds, sections…), what's inside it, and **📐 Fill dimensions from the outline** (length × width from the smallest rectangle round the outline, area, orientation). Tapping a feature there works as on the Site plan, and linked records come back to the trench form.
- **Linked records** lists contexts and interventions whose Trench is this trench.
- **In QGIS:** add `gis.trench_location_linked` to see each outline with its whole trench form and the number of contexts recorded (see *App fields in QGIS* below).

### App fields in QGIS (the `_linked` layers)

Every survey layer that carries a record number has a `gis.<layer>_linked` view with **every field of every app form** joined on — e.g. `small_finds_linked`, `levels_linked`, `excavated_slots_linked`, `trench_location_linked`. Add these in QGIS (Browser → your PostGIS connection → `gis`) for labelling, styling and attribute tables; keep editing shapes in the plain layers.

- **Column names** start with the record type: `find_material`, `context_colour`, `context_relationships`, `intervention_percent_excavated`, `feature_period`, `trench_depth_max`…
- **Whole chain:** a shape's own number links its record, and that record leads on to the rest — a small find carries its find, its context, and that context's intervention, feature and trench.
- **`<type>_recorded`** is true when the app has that record: style "surveyed but not recorded yet" in red, for example.
- Polygons get `area_m2`, lines `length_m`; slots list `contexts_in_slot`; trenches count `contexts_recorded`.
- **Slots: one shape per context.** `excavated_slots_linked` repeats a slot's shape once for each context dug in it (its own `context_no` plus every app context with that intervention), so each context labels, styles and joins on its own. `fid` stays unique (slot fid × 1000 + n) so QGIS and QField accept the view; `slot_fid` is the slot's own fid.
- **Site plan:** `site_plan_linked.slot_contexts` lists every context in the slots that cross each feature (e.g. `1000, 1001, 1002`), with `slot_interventions`.
- **Limit of excavation:** `area_no` is the area number, the same value as **Area** on the context sheet (the app suggests these). `limit_of_excavation_linked` gives `contexts_in_area` and `contexts_recorded`.
- **Numbers can be typed as on paper:** `[1000]` for a cut, `(1001)` for a deposit, `SF12` for a small find. Brackets and prefixes are ignored when linking shapes to app records, in QGIS and on the app's site plan, and kept when the app renumbers a shape.
- **Drawing points** have no context field: `drawing_points_linked.drawing_contexts` comes from the app's drawing record.
  - The surveyor records each point as **drawing.point** in `drawing_no` (`3.1`, `3.2`, `3.3`…). All of them link to drawing **3** in the app, so one drawing record covers every point. `drawing_point` gives the point part (`1`, `2`, `3`…) for labels. A plain `3` also links to drawing 3.
  - In QField, tick **Remember last value** on `drawing_no` so the surveyor only changes the point number.
- **Styles follow:** each `_linked` layer's default QGIS style (symbols, labels, form) is a copy of its base layer's, re-copied whenever the base style is saved to the database. QGIS only loads a database style when a layer is *added*; for a layer already in a project use Layer Properties → Style → **Load Style → From database**.
- **Always up to date:** values change live as people record. New app fields appear after you run `node tools/make-views.mjs` and re-run `supabase/views.sql`, which rebuilds the linked views at the end. To rebuild by hand: `select gis.fw_build_linked_views();`
- **First time on a new database:** run [`supabase/linked-views.sql`](supabase/linked-views.sql) once (after `views.sql`).

### QGIS, QField and QFieldCloud login

Don't use the `postgres` admin login in QGIS projects that go to the field. Use **`qfield_editor`** ([`supabase/qfield-login.sql`](supabase/qfield-login.sql)): it can read and edit the `gis` layers, read the `_linked` views and the saved styles, and nothing else. Edits through it are stamped *QField (qfield_editor)*.

1. **Set its password** in Supabase → SQL Editor (never in chat or in git): `alter role qfield_editor password '…';`
2. **Service file** on your PC (`%APPDATA%\postgresql\.pg_service.conf`, or point `PGSERVICEFILE` at it). Use the **Session pooler** host from Supabase → Connect — QFieldCloud connects over IPv4, and the direct `db.….supabase.co` host is IPv6 only:
   ```
   [fieldwork]
   host=aws-1-eu-west-1.pooler.supabase.com
   port=5432
   dbname=postgres
   user=qfield_editor.<project-ref>
   password=…
   sslmode=require
   ```
3. **QGIS:** new PostGIS connection with *Service* = `fieldwork` and no saved login; add or repoint the layers through it.
4. **QFieldSync:** editable layers → **Offline editing**; `_linked` views → **Copy** (or leave out).
5. **QFieldCloud:** project → **Secrets → pg_service**, paste the same text. Then package.

See the QField docs: [Working with PostgreSQL](https://docs.qfield.org/how-to/project-setup/pg-service/), [Secrets](https://docs.qfield.org/reference/qfieldcloud/secrets/).

### Web map for the office and clients (`webgis.html`)

A desktop page that shows a project's site plan and records on an OpenStreetMap background, laid out to be read by people who have never opened QGIS. Open it from the app (**More → Web map**) or go straight to `webgis.html` on the same address as the app. It uses the same sign-in.

- **Map:** the site plan layers (in their QGIS colours), records with a GPS position, and walked routes. Tick layers on and off; ⤢ zooms to a layer.
- **Reading records:** click a shape, search for a number (`1023`, `SF12`) or browse **Records**. Each record is laid out like its sheet, with links to the records it mentions and the ones that mention it (a context's finds and samples, a trench's contexts), its photos, and where it is on the site plan.
- **Team and project managers can edit:** a record's details (saved the way the phones save them, with the change history, so the phones get the edit at their next sync) and a shape's details. If someone else changed the record since you opened it, the save stops instead of overwriting their work. Shapes themselves, record numbers and relationships are still changed in QGIS/QField and on the phone.
- **Clients see progress, read only:** supervisors and admins click **Clients…** to give a client access to a project. A client sees only the projects they've been given: the site plan and the main registers, without staff names, the staff log, the site diary, notes, photos or the change history. Team members can tick **Client view** to see exactly what a client sees.
- **To finish:** for the team (not clients), the **Records** list marks records still to finish with a dot and says what's left (*To finish: cut shape, dimensions*), with a button to show only those. An open record has the same folded **To finish** line at the top; click an item to open the edit form at that box. Same prompts as the phones (`checkList` in `js/schema.js`).
- **↻ Refresh:** fetches the latest records, photos and map layers (from the phones, QGIS and QField) without reloading the page: the map stays where it is, layers you ticked off stay off, and the open record stays open. A note says what changed (e.g. *+1 map shapes*).
- **Finding your way round the map:** the grid reference (British National Grid) under the pointer shows at the bottom left; click it to copy. The ruler button measures a distance, or an area once you've clicked three points. The ◀ and ▶ buttons hide the side panels to give the map the whole screen. The layer list draws each layer's key the way the map draws it (outline, dashed, line or point), with **Zoom to** beside it.
- **Editing the map (✎ button):** any team member can draw a **hazard** as a point, line or area (it opens the hazard's form to say what it is and its controls), and redraw one from its record. **Supervisors and admins** can also draw new **site plan shapes** into any QGIS layer (pick the layer, draw, fill in its details), and on any shape use **✎ Change outline** (drag corners, add or remove them, or move the whole shape; heights are kept, and a new corner takes the height of the nearest) or **Delete**. Changes go straight into the gis layers, so QGIS and QField see them at once, stamped with the editor's name. Drawing snaps to nearby shapes and won't let an outline cross itself. Uses [Leaflet-Geoman](https://geoman.io) (MIT), loaded only when editing starts; the database side is [`supabase/gis-shape-edit.sql`](supabase/gis-shape-edit.sql) (already run on the live database).
- **Keys:** Esc closes the open record (or stops measuring); ↑ and ↓ step through the records list.
- **Unsaved changes are safe:** clicking elsewhere, changing project, signing out or closing the tab while you have unsaved changes asks first. If someone else saved the same record while you were editing, your changes stay in the form and **Get their version and keep my changes** loads theirs with yours on top, marked in yellow, and shows their wording under any box you both changed.
- **Progress for clients:** the project summary shows trenches opened and backfilled (of those on the site plan), trenches with archaeology, finds and samples so far, and the last day work was recorded.
- **▤ Progress… (team only):** the project manager's tools: targets and budget, excavation targets, records day by day, person-days against the budget, the recording backlog, finds and samples after site, and the archive checklist (described under **Project progress** near the top of this README). These are on the web map only, not the phone app.
- **Health & safety in its own section:** on the project summary, H&S records (incidents, toolbox talks, dynamic risk assessments, plant checks, equipment, hazards) are counted in a **Health & safety** section at the bottom, with the H&S summary under it, so the records list above stays short. In the **Records** list they're grouped under *Health & safety* at the end. Clients never see them.
- **Download the archive (team):** **⬇ Archive…** makes one ZIP of the project, laid out for an ADS deposit, from what is in the database now: one spreadsheet per register (with relationships, inclusions and the change history), **context sheets in the paper layout** (the same sheets QGIS shows, one per A4 page, each with its intervention's **Harris matrix**, this context in black), a printable sheet for every record of the other registers, the Harris matrices as SVG, the map layers as GeoJSON, photos, drawing scans and sketches (optional), and the metadata (data dictionary, Dublin Core, checksums, licence, README). **Open context sheets to print** opens them in a new tab to print or save as PDF. Email addresses are taken out; staff timesheets, the site diary and the notebook are left out, as on the phone. The sheets and matrices come from `fw_archive_sheets()` ([`supabase/archive-sheets.sql`](supabase/archive-sheets.sql)).
- **◐ Colours…:** your app colours and saved themes, the same ones as on the phone (they follow your account both ways): tap one of **My themes** or a colour scheme, save what you're using under a name, rename or delete themes, or go back to the standard colours. They colour the header bar, buttons, links and tabs; the map's own layer colours don't change. Single colours from the Munsell chart are picked in the app (`js/colours-ui.js`).
- **⌕ Research… (team only):** search contexts or finds across several projects at once, using the machine-readable fields. Tick the projects (all by default), type words to look for, and pick a period or a range of years (BC/AD), either *could date to this range* or *dates only within it*. For contexts, filter by FISH monument type (matched by thesaurus concept, so *Posthole* and *Post hole* are the same), context type, key observations (any or all) and inclusions; a context is dated by the finds and bulk finds recorded against it. For finds, filter by register (finds, bulk finds, detector finds), FISH object type and material. Results show counts by site and by monument type or period, a table whose numbers open the record on the map (switching project if needed), and **⬇ Download CSV** with the thesaurus links. Clients never see the button, and the database refuses the search for anyone not on the team: `fw_research_options()` and `fw_research_query()` in [`supabase/research-query.sql`](supabase/research-query.sql) (already run on the live database). [How the records are machine-readable](machine-readable.html) explains the fields behind it.
- **Setting up a client:** add them under **Clients…**, then click **Login link** next to their name and send them the link (**Email it** starts an email with it). The link lets them choose a password and sign in; it works once and runs out after a while, so make a new one if they're too late. For someone who already has a login, the same button makes a link to set a new password. The link comes from the `fw-invite` Edge Function (`supabase/functions/fw-invite`), which only supervisors and admins can use, and only for clients of the project (never for a team member).
- **Database:** [`supabase/webgis.sql`](supabase/webgis.sql) (already run on the live database).

### Security

- **Who can see what:** only people on the team list can read or write anything, through row-level security on every table, and only after signing in. The key in `config.js` is the public one and gives nothing on its own. Staff logs are supervisors and admins only. Nobody can permanently delete records through the app; deletions are flagged so they can be recovered.
- **Clients** (web map) can't read any table: they only get their own projects through `fw_portal_site()`, which leaves out staff names and internal records.
- **The `gis` schema is private:** phones only reach it through a few checked functions; QGIS and QField use their own `qfield_editor` login.
- **In the browser:** everything typed is escaped before it's shown, and a Content Security Policy (in `index.html`) stops the page running or loading anything that isn't the app's own code or Supabase.
- **Database hardening:** [`supabase/security-hardening.sql`](supabase/security-hardening.sql) and [`supabase/security-dec26.sql`](supabase/security-dec26.sql) (run last; already run on the live database). Only admins can replace or delete stored photos (a recorder's photo delete hides it but keeps the image); the photo store takes images only, up to 25 MB; every function has a fixed search_path.
- **Signing out clears the phone:** all projects, records, photos and map layers are removed from the phone, so a lost or shared phone shows nothing. Before that, the app lists anything not yet uploaded, warns in red that it will be lost, and offers to upload it or save a backup file; signing out with unsynced changes needs a tick to confirm.
- **Check in the Supabase dashboard:** *Authentication → Sign In / Providers → Allow new users to sign up* must be **off** (sign-in is by team list only, and an open sign-up would let someone register a teammate's email before they do). Set a minimum password length of 10 or more under *Authentication → Policies* or *Providers → Email*.
- **On site:** use a screen lock on every phone. Offline records are kept on the phone so they work without signal.

### Good to know (Supabase free plan)

- **A project pauses after 7 days with no use.** A daily GitHub Action (`.github/workflows/keep-alive.yml`) calls the do-nothing `fw_ping()` function ([`supabase/keep-alive.sql`](supabase/keep-alive.sql)) to stop that. If a run fails, GitHub emails the repo owner: open the Supabase dashboard and press **Restore**. GitHub switches scheduled workflows off after 60 days with no commits; re-enable it under **Actions → Keep Supabase awake**. Between jobs, the phones keep everything until it's back.
- **1 GB of photo storage** is roughly 2,500 photos, because they're shrunk on upload. Upgrade the plan or archive old projects when it fills.
- **Changing the fields:** after editing `js/schema.js`, run `node tools/make-views.mjs`, then run the new `supabase/views.sql` in Supabase.

## Hosting on GitHub Pages (free)

Repo **Settings → Pages → Deploy from a branch** → pick the branch and `/ (root)`. The app will be at `https://<user>.github.io/Fieldworker-Recording/`.

## Running locally

There's no build step. Any static web server works:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Changing what gets recorded

All forms, lists and exports are generated from **`js/schema.js`**. Add, remove or rename fields there. Field types available: `text`, `textarea`, `number`, `select`, `date`, `checkbox`, `contextRef`.

After changing any app file, bump `VERSION` in `sw.js` so installed devices pick up the update.

## Files

| File | Purpose |
|---|---|
| `js/schema.js` | Record types and fields — the place to customise |
| `js/app.js` | Screens, forms, photos |
| `config.js` | Supabase details: leave empty for single-device mode |
| `js/db.js` | On-device storage (IndexedDB) |
| `js/sync.js` | Sign-in and syncing with the shared database |
| `supabase/schema.sql` | Database tables, team list and access rules |
| `supabase/views.sql` | Export views (generated by `tools/make-views.mjs`) |
| `supabase/sketches.sql` | Turns intervention sketches into pictures (and file names) for QGIS: run before `views.sql` |
| `supabase/munsell.sql` | Munsell code → approximate screen colour for QGIS (`fw_munsell_hex`): run before `views.sql` |
| `supabase/record-history.sql` | Change history: the `fw_record_changes` audit table, filled by a trigger on every record version that reaches the database (including edits not applied because a newer one was already saved), and the `fw_change_history` export view |
| `webgis.html`, `js/webgis.js`, `css/webgis.css` | The web map for desktop browsers: site plan, readable records, editing for the team, read-only view for clients |
| `supabase/webgis.sql` | Web map: the `fw_clients` list and the functions that give clients a read-only view of their own projects |
| `js/link-forward.js` | Sends a client's login link on to the web map if it arrives at the app's home page |
| `js/vendor/leaflet/` | Leaflet 1.9.4, the map library the web map uses (BSD 2-Clause) |
| `supabase/layer-descriptions.sql` | Plain-English descriptions of every table and view, shown when you hover over a layer in the QGIS Browser. Kept in `gis.fw_describe_layers()`, which runs again whenever the linked views are rebuilt |
| `supabase/field-descriptions.sql` | Plain-English descriptions of every field, shown in QGIS (Layer Properties → Fields, and as tooltips on attribute table headers and form labels). Kept in `gis.fw_describe_fields()`, which `gis.fw_describe_layers()` runs |
| `supabase/metal-detecting.sql` | Metal detecting: the `fw_metal_detecting_finds` export view and the `gis.metal_detecting_finds` layer with its QGIS style (generated by `tools/make-metal-detecting.mjs`; run after `fieldwalking.sql`) |
| `supabase/fieldwalking.sql` | Fieldwalking: export views, the `gis.fieldwalking_areas` layer you draw, and the finds, walked routes, coverage and area-coverage layers with their QGIS styles (generated by `tools/make-fieldwalking.mjs`) |
| `supabase/site-plan.sql` | Lets the app read the QGIS layers for the Site plan |
| `js/plan.js` | The Site plan tab |
| `js/boreholes.js` | Borehole survey: the log sheet editor, strip logs, and the deposit model along each transect |
| `js/unitmatch.js` | Borehole survey: suggests which units in different boreholes are the same deposit, and the Matching units panel |
| `js/progress.js` | Project progress for the web map's **Progress…** window: forecast finish, coverage of the site, excavation targets (profile slots only), records day by day, person-days against the budget, recording backlog, finds and samples after site, archive checklist |
| `js/fence3d.js` | Borehole survey: the turnable 3D fence diagram of all the transects |
| `js/surfaces.js` | Borehole survey: modelled surfaces (TIN) as contour maps, sections drawn anywhere, and GeoTIFF / GeoJSON / GLB exports |
| `js/viewer3d.js` | Borehole survey: the 3D viewer (boreholes, panels, modelled surfaces, layer toggles, water level), loads three.js on demand |
| `js/vendor/three/` | A trimmed build of three.js (MIT licence, licence file alongside), made by `tools/three-entry.js` |
| `tools/three-entry.js` | The list of three.js parts the app uses, and how to rebuild `js/vendor/three/three.js` |
| `js/weather.js` | The weather forecast on the H&S tab (Open-Meteo), kept for offline use, with the safety prompts |
| `js/safety.js` | Health and safety: the lists behind the H&S forms, the RIDDOR prompts, induction checks, the dynamic risk assessment lists, and the H&S summary |
| `supabase/health-safety.sql` | Health and safety: incidents private to supervisors and the reporter, the `gis.buried_services` layer, the H&S views and `fw_health_safety` summary, PDFs in the photo store |
| `js/client-report.js` | The client report from the web map's **Progress…** window: one self-contained page with a plan of the site and photos |
| `js/webgis-edit.js` | Editing on the web map: hazards drawn by team members; site plan shapes drawn, reshaped and deleted by supervisors (Leaflet-Geoman, loaded only when editing starts) |
| `supabase/gis-shape-edit.sql` | `fw_edit_gis_shape()` and `fw_gis_shape_types()`: drawing, reshaping and deleting QGIS shapes from the web map (supervisors and admins) |
| `supabase/project-progress.sql` | Project progress: the `gis.excavation_targets` view (% of each feature dug by its profile slots, against the targets) for QGIS, and `fw_finds_postex` (finds and samples by post-excavation stage) |
| `supabase/transect-drawing.sql` | Borehole survey: `fw_borehole_transect()`, which saves a transect drawn in the app or on the web map into `gis.borehole_transects` (team members only) |
| `supabase/boreholes.sql` | Borehole survey: the `gis.boreholes` and `gis.borehole_transects` layers with QGIS styles, and the `fw_boreholes`, `fw_borehole_units` and `fw_borehole_samples` views |
| `supabase/demo-boreholes.sql` | The demo borehole project (made-up data): re-run to reset it |
| `supabase/demo-excavation.sql` | The demo excavation project (made-up data): re-run to reset it. Built by `tools/make-demo-excavation.mjs` |
| `supabase/qfield-login.sql` | Restricted `qfield_editor` login for QGIS / QField / QFieldCloud |
| `supabase/site-boundary.sql` | `gis.site_boundary` red-line layer: shapes inside a boundary take its site code (re-run after adding a layer) |
| `supabase/gis-fid.sql` | Auto-numbers `fid` on every `gis` layer so new shapes from QField / QFieldCloud save (re-run after adding a layer) |
| `supabase/linked-views.sql` | Builds the QGIS `gis.*_linked` views: every app field joined onto each survey layer |
| `js/shape-fields.js` | Which QGIS shape attributes fill which app record fields |
| `js/qgis-style.js` | Draws layers with their saved QGIS styles |
| `supabase/gis-edit.sql` | Edit stamps on GIS layers, and editing feature attributes from the app |
| `supabase/gis-tidy.sql` | Tidies the QGIS layer names and links them to the app records |
| `js/osgb.js` | WGS84 → British National Grid conversion |
| `js/matrix.js` | Stratigraphic checks and Harris matrix layout |
| `js/export.js` | CSV, photos ZIP, drawing scans ZIP and backup |
| `js/archive.js` | Archive deposit pack: data dictionary, metadata, licence, checksums, CIDOC CRM / CRMarchaeo mapping |
| `js/combo.js` | Drop-down lists for the word-list boxes (replaces the browser's own suggestion strip) |
| `js/fish-terms.js` | Which fields use which FISH word list, and the thesaurus concept for a value |
| `js/fish-vocab.js` | The word lists, their FISH URIs, synonyms and period years (generated: don't edit by hand) |
| `tools/fish-lists.json` | The terms picked for each word list (edit this) |
| `tools/fish-import.py` | Checks the picked terms against Historic England's thesaurus downloads and writes `js/fish-vocab.js` |
| `js/custom-forms.js` | Custom forms: the data types, turning a form design into a register, form files |
| `supabase/custom-forms.sql` | Custom forms in the database: `fw_custom_forms`, `fw_custom_records`, `fw_custom_values`, `fw_make_form_views()`, and the rule that only supervisors design forms |
| `js/colours-ui.js` | The web map's **Colours…** window: saved themes and colour schemes (the colours themselves are in `js/theme.js`) |
| `js/research-ui.js` | The web map's **Research…** search across projects (team only) |
| `supabase/research-query.sql` | `fw_research_options()` and `fw_research_query()`: the cross-project search behind it (team members only) |
| `machine-readable.html` | Explainer: how OpenTrowel records are machine-readable and why it helps (linked from More → Setup, the deposit pack and the Research search) |
| `js/research.js` | Splits inclusions into parts, reads Munsell codes, period start/end years and the key-observations list |
| `tools/make-research-sql.mjs` | Writes `supabase/research-fields.sql` (re-run after `fish-import.py`) |
| `supabase/research-fields.sql` | Research views: contexts with monument type, Munsell parts and observations; one row per inclusion, observation and dated find; the word lists with thesaurus links |
| `docs/FAIR.md` | How OpenTrowel supports FAIR data, the deposit pack, thesaurus links and the CRM mapping |
| `supabase/drawing-scans.sql` | Drawing sheet scans for QGIS: `fw_drawing_files` and the `gis.drawing_scans` layer |
| `supabase/functions/fw-invite/` | Edge Function: a one-off login link for a project's client (web map → Clients… → Login link); supervisors and admins only |
| `supabase/bulk-finds-types.sql` | The bulk_finds survey layer's Finds type dropdown = the app's bulk find materials (old broad types kept at the end) |
| `supabase/archive-sheets.sql` | `fw_archive_sheets()`: a project's paper-style context sheets and Harris matrices (one per intervention) for the web map's archive download; team only |
| `supabase/security-dec26.sql` | December 2026 security check: admin-only photo replace/delete, images-only 25 MB photo store, fixed search_path on all functions, leftover public rights removed |
| `supabase/security-hardening.sql` | Plain ids only, read/add/change rules (custom form designs: supervisors only), admin-only permanent deletes, no unused rights for the public roles |
| `supabase/notebook.sql` | Notebook export view (`fw_notes`) |
| `supabase/auto-trench-area.sql` | Fills empty Trench / Area boxes on contexts and interventions from the trench location and limit of excavation polygons |
| `supabase/level-contexts.sql` | Automatic context numbers on survey levels (level type first, then lowest cut / top of nearest intervention / natural) |
| `supabase/survey-attributes.sql` | Survey accuracy and method, trench / area status, level types on the QGIS / QField layers (columns, dropdowns, QField defaults); bulk find bags and small find levels filled from the survey points |
| `supabase/point-refs.sql` | Small find and sample survey points take their context and intervention numbers from the app records (by find / sample number) and follow later changes |
| `qgis/reload-styles.py` | QGIS script: reloads every database layer's style (form, dropdowns, defaults) after a style change |
| `qgis/download-drawing-scans.py` | QGIS script: downloads the drawing scans next to your project and adds the `drawing_scans` layer |
| `js/sketch.js` | Hand-drawn plan and section sketches: the drawing pad, preview and PNG; drawing on notebook pictures |
| `js/import.js` | CSV import: reads a register CSV and works out what each row would add or change |
| `js/helpers.js` | Recording helpers: colour, inclusions and cut profile pickers; photo board |
| `js/munsell.js` | Optional Munsell chart picker on the context sheet, with approximate screen colours |
| `js/gps.js` | GPS position field (fieldwalking finds): live position, accuracy and grid reference |
| `js/walk.js` | Walked routes (fieldwalking): logs the GPS track, keeps the screen awake, the walking bar |
| `sw.js` | Offline caching |

## Copyright and licence

Copyright © 2026 Ben Turner.

### Map background: licence and copyright

The background map is © OpenStreetMap contributors. The data is available under the Open Database Licence (ODbL 1.0): see [openstreetmap.org/copyright](https://www.openstreetmap.org/copyright).

- **Credit it wherever it shows.** The app does this on screen and on snapshots. If a screenshot or snapshot goes in a report or a figure, keep "© OpenStreetMap contributors" with it.
- **Your records stay yours.** Drawing your own records over the map doesn't put them under the ODbL.
- **Copying OSM data is different.** Tracing or copying OpenStreetMap features (roads, field boundaries) into your own layers makes a derived database, and the ODbL's share-alike terms apply to it. Digitise from OS data, imagery you're licensed for, or your own survey instead.
- **Tile server limits.** The tiles come from the OpenStreetMap Foundation's free tile server, under its tile usage policy: light, interactive use only. The app only fetches what's on screen and never downloads tiles in bulk for offline use. Heavy daily use by a team is where the policy expects a paid tile provider; the source is one line in `js/basemap.js`.
- **The app's own licence is unchanged.** The tiles are fetched while it runs, not included in it.

OpenTrowel is **free and open-source software** under the [GNU General Public License v3.0 or later](LICENSE) (`GPL-3.0-or-later`), the same family of licence as QGIS and QField. You may use, study, share and change it. If you distribute a changed version, you must share its source code under the same licence. It comes with no warranty. See [`NOTICE`](NOTICE) for the copyright notice and third-party components (supabase-js, MIT; FISH vocabularies).
