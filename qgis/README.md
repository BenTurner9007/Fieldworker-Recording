# Paper-style context sheets in QGIS

Two ways to see an app context record laid out like a traditional paper context sheet.
Both are read only: edit records in the app.

## 1. On the feature form

`context_labels_linked` and `excavated_slots_linked` open on a **Context sheet** tab.
If you don't see it, re-add the layer or use Layer Properties → Style → Load Style → From database.

## 2. Printed A4 sheets (one page per context)

1. In QGIS, add the table **gis.context_sheets** from the Supabase connection. It has no
   geometry and lists every context recorded in the app. When asked for a key, choose `fid`.
2. Project → Layout Manager → *Create from template* → **Specific** → pick
   `qgis/context-sheet-a4.qpt` → Create. Name it e.g. "Context sheets (A4)".
3. In the layout's **Atlas** panel, check the coverage layer is `context_sheets`
   (set it if it's blank). To print one site only, tick *Filter with* and enter e.g.
   `"site_code" = 'ABC24'`.
4. Atlas → Preview Atlas to page through the sheets, then Atlas → Export Atlas as PDF.
   Untick *Export as single file* to get one PDF per context, named
   `context_sheet_<site>_<context>.pdf`.

A long record carries on onto a second page.

## Changing the design

Both use one design, `context-sheet-form.html`. After editing it:

```bash
node tools/make-sheet-form.mjs
```

Then run `supabase/context-sheet-form.sql` in Supabase for the form tab, and rebuild the
A4 template with PyQGIS (`xvfb-run -a` on a machine with no screen):

```bash
python3 tools/make-sheet-layout.py --test /tmp/sheets
```

`--test` also exports a three-page sample PDF to check the layout.
