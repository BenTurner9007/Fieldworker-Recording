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

## 2. Printed A4 sheets (one page per context)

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

The plan shows the layers that are switched on in the project, so turn on what you want
behind it: `excavated_slots`, `trench_location`, `limit_of_excavation`, a basemap. Keep
`context_sheets` above them.

## Changing the design

**Printed sheet:** open the layout and move or resize the boxes in the layout designer. Each
box is a group named after its caption (Items panel). The boxes for each context type (deposit,
cut, masonry, skeleton) sit on top of each other in the same space; only the one for the sheet's
context type prints. Or change `tools/make-sheet-layout.py` and rebuild the template with PyQGIS.
That also rewrites `supabase/context-sheets-style.sql`, the red-outline style, so run that in
Supabase too if you changed the style (`xvfb-run -a` on a machine with no screen):

```bash
python3 tools/make-sheet-layout.py --test /tmp/sheets
```

`--test` also exports a four-page sample PDF to check the layout. The sample uses made-up shapes, and its fourth sheet has no location.

**Form tab and matrix:** these are drawn in the database by `supabase/context-sheet-render.sql`
(`gis.fw_context_sheet_rich` for the form, `gis.fw_matrix_svg` for the matrix). Change it, run it
in Supabase, then run `select gis.fw_build_linked_views();` to rebuild the layers. The form uses
plain HTML tables only, because QGIS's Text widget shows Qt rich text, not a full web page.
