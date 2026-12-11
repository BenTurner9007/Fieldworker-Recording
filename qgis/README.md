# Paper-style context sheets in QGIS

Two ways to see an app context record laid out like a traditional paper context sheet.
Both are read only: edit records in the app.

## 1. On the feature form

`context_labels_linked` and `excavated_slots_linked` open on a **Context sheet** tab.
If you don't see it, re-add the layer or use Layer Properties → Style → Load Style → From database.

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

A long record carries on onto a second page.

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

Both use one design, `context-sheet-form.html`; the matrix box is `context-matrix.html`.
After editing either:

```bash
node tools/make-sheet-form.mjs
```

Then run `supabase/context-sheet-form.sql` in Supabase for the form tab, and rebuild the
A4 template with PyQGIS. That also rewrites `supabase/context-sheets-style.sql`, the red-outline style, so
run that in Supabase too if you changed the style (`xvfb-run -a` on a machine with no screen):

```bash
python3 tools/make-sheet-layout.py --test /tmp/sheets
```

`--test` also exports a four-page sample PDF to check the layout. The sample uses made-up shapes, and its fourth sheet has no location.
