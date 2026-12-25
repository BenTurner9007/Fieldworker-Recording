# Paper-style context sheets in QGIS

Two ways to see an app context record laid out like a traditional paper context sheet.
Both are read only: edit records in the app.

Works in **QGIS 3.30 or later, including QGIS 4**. Nothing needs a web browser engine
(QGIS 4.0 and 4.2 have none for forms or print layouts): the database draws the sheet and
the matrix, and QGIS shows them with a Text widget, labels and pictures.

## 1. On the feature form

`context_labels_linked` and `excavated_slots_linked` open on a **Context sheet** tab.
If you don't see it, re-add the layer or use Layer Properties → Style → Load Style → From database.
The sheet comes from the layer's `context_sheet` column, so it updates as soon as the app syncs.

**Opening sheets without the Identify tool:** right-click the layer → Open Attribute Table →
**form view** (button at the bottom right). The list on the left names each context, e.g.
`Context [1000] · Cut · Ditch terminus` (slots: `Int 12 · Context …`; `not in the app yet` when
the app has no record). Click one to open its sheet; the box above the list searches. The same
names show in the locator search (Ctrl+K, then `f 1000`) and in QField's search and lists.
Or, in the Identify Results panel settings, tick **Auto open form for single feature results**.

## Quick set-up: add every print layout at once

`qgis/add-print-layouts.py` adds the context sheets, sample sheets and all nine registers to
your project, with the database layers they need, in one go:

1. Open your project. It needs at least one layer from the Supabase connection (any `gis` layer).
2. **Plugins → Python Console**, click **Show Editor** (the notepad button), then **Open Script**
   and pick `qgis/add-print-layouts.py`.
3. Click **Run Script** (the green triangle).

The layouts appear in **Project → Layout Manager**. New layers go in a group called
*OpenTrowel printing*. Running it again replaces the layouts with fresh copies, so rename a layout
first if you changed it by hand and want to keep it. It changes nothing in the database.

The steps below do the same by hand, one layout at a time.

## 2. Printed A4 sheets (one page per context)

Each sheet is titled for its context type (**Deposit**, **Cut**, **Masonry**, **Skeleton** or
**Timber record sheet**; other types print as *Context record sheet*) and shows that type's boxes.

1. In QGIS, add the layer **gis.context_sheets** from the Supabase connection. It lists every
   context recorded in the app. When asked for a key, choose `fid`. It loads with a style that
   shows nothing on the main map, only the current context in red on each sheet's plan.
2. Project → Layout Manager → *Create from template* → **Specific** → pick
   `qgis/context-sheet-a4.qpt` → Create. Name it e.g. "Context sheets (A4)".
3. In the layout's **Atlas** panel, check the coverage layer is `context_sheets`
   (set it if it's blank). To print one site only, tick *Filter with* and enter e.g.
   `"site_code" = 'ABC24'`.
4. Atlas → Preview Atlas to page through the sheets, then Atlas → Export Atlas as PDF.
   Untick *Export as single file* to get one PDF per context, named
   `context_sheet_<site>_<context>.pdf`.

Long text gets a smaller font so it fits its box. Each sheet is one page.

### The location plan

The foot of each sheet has a small plan, zoomed to that context, with a scale bar, north arrow
and the British National Grid easting and northing of its centre. The context is outlined in red. It is placed by,
in order:

1. its excavated slot (matched on context number, or else on its intervention number)
2. else its context label point
3. else the GPS point taken in the app

If it has none of these, the plan is left blank and says so.

### The Harris matrix

Beside the plan is a Harris matrix of every context in the same intervention, drawn from the
relationships recorded in the app, with the same rules as the app's own matrix (latest at top,
only direct links, [cuts] in square brackets, same-as contexts in one box, dashed lines for
probable or possible relationships). This sheet's context is the black box. Contexts it refers
to that are outside the intervention have dashed boxes. With no intervention number, it shows the
context and its direct neighbours. If the relationships loop, it says so instead.

The intervention's contexts sit in a frame titled with its number and feature type; contexts from
outside it stand outside the frame. Under a number is its **spot date**: the period of the latest
dateable find from that context (**Period** on small finds and bulk finds). A warning sign marks
finds that are likely to be redeposited: older than finds from an earlier context anywhere on the
site, or than others from the same context.

**Modelled dates:** once a supervisor has pressed **Show these dates on them** (web map → **Matrix…** →
**Work out dates (Bayesian)**), the likely dates take the place of spot dates here, with a note of when they
were worked out and whether they are out of date. The sheet also has a *Modelled date* box beside *Dating
evidence*: a project that already has the layout needs the template loading again to get the box.
In your own styles and labels, use `context_modelled_date`, or `context_modelled_from` and
`context_modelled_to` (years, BC negative), on the `*_linked` layers. If the new columns don't show in a
project, close and reopen it.

**The whole site's matrix in a layout:** on the web map, open **Matrix…** and save **⬇ Picture (SVG)**,
then add it to the layout with *Add Item → Add Picture*. It is a snapshot, so save it again after changes.

The plan shows the layers that are switched on in the project, so turn on what you want
behind it: `excavated_slots`, `trench_location`, `limit_of_excavation`, a basemap. Keep
`context_sheets` above them.

## 3. Printed A4 sample sheets (one page per sample)

Add the layer **gis.sample_sheets** (key `fid`), then Layout Manager → *Create from template* →
**Specific** → `qgis/sample-sheet-a4.qpt`. Check the Atlas panel's coverage layer is
`sample_sheets`, then preview and export as for context sheets (one PDF per sample is named
`sample_sheet_<site>_<sample>.pdf`).

Each sheet has the sample (type, purpose, volume, buckets, % of deposit, description), where it
was taken (level, and the surveyed point from `enviro_samples`), the deposit it came from (copied
from its context record), and blank **Processing** boxes for the processing team to fill in by
hand. The location plan is placed by, in order: the surveyed sample point, its context's slot, its
context label, the app's GPS point.

## 4. Printed registers (A4 landscape, one run per site)

There is one template per register: `qgis/register-contexts.qpt`, `-interventions`, `-features`,
`-trenches`, `-small-finds`, `-bulk-finds`, `-samples`, `-drawings` and `-photos`. Each needs
two layers: **gis.register_sites** (the atlas: one run of pages per site) and its own table, e.g.
**gis.register_contexts** (key `fid` for both; they are tables, so they show in the Layers panel
but not on the map).

1. Add both layers, then create the layout from the template as above.
2. If the table shows no columns, select it, and in **Item Properties** set **Layer** to the
   register's table (e.g. `register_contexts`).
3. To print one site only, tick **Filter with** in the Atlas panel and enter `"site_code" = 'ABC24'`.
4. Atlas → Export Atlas as PDF. Long registers run onto more pages, with the column headings
   repeated at the top of each page.

The registers come from `supabase/print-views.sql`. They update as soon as the app syncs.

## Changing the design

**Printed sheet:** open the layout and move or resize the boxes in the layout designer. Each
box is a group named after its caption (Items panel). The boxes for each context type (deposit,
cut, masonry, skeleton) sit on top of each other in the same space; only the one for the sheet's
context type prints. Or change `tools/make-sheet-layout.py` (context sheets) or `tools/make-print-layouts.py`
(sample sheets and registers) and rebuild the templates with PyQGIS.
They also rewrite `supabase/context-sheets-style.sql` and `supabase/sample-sheets-style.sql`, the
red-outline styles, so run those in Supabase too if you changed a style (`xvfb-run -a` on a machine
with no screen):

```bash
python3 tools/make-sheet-layout.py --test /tmp/sheets
```

```bash
python3 tools/make-print-layouts.py --test /tmp/sheets
```

`--test` also exports sample PDFs to check the layouts. The samples use made-up records and shapes.

**Form tab and matrix:** these are drawn in the database by `supabase/context-sheet-render.sql`
(`gis.fw_context_sheet_rich` for the form, `gis.fw_matrix_svg` for the matrix). Change it, run it
in Supabase, then run `select gis.fw_build_linked_views();` to rebuild the layers. The form uses
plain HTML tables only, because QGIS's Text widget shows Qt rich text, not a full web page.
