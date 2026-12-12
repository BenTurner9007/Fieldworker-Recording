# OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
"""Add OpenTrowel's print layouts to the open QGIS project, with the database layers they need:
context sheets, sample sheets and the registers (contexts, interventions, features, trenches,
small finds, bulk finds, samples, drawings, photos).

How to run it (QGIS 3.30+ or QGIS 4):
  1. Open your project. It must already have at least one layer from the Supabase connection
     (any layer in the gis schema), so this script knows how to connect.
  2. Plugins → Python Console → Show Editor (the notepad button) → Open Script → pick this file.
  3. Click Run Script (the green triangle).

It adds any missing layers (in a group called "OpenTrowel printing") and the layouts, which then
appear in Project → Layout Manager. Running it again replaces the layouts with fresh copies, so
any changes you made to them by hand are lost: rename a layout first to keep it.
Nothing in the database is changed: every layer it adds is read only.
"""
import os

from qgis.core import (QgsProject, QgsVectorLayer, QgsDataSourceUri, QgsPrintLayout, QgsReadWriteContext,
                       QgsLayoutItemAttributeTable)
from qgis.PyQt.QtXml import QDomDocument

# template file, layout name, atlas coverage layer, table layer (registers only)
LAYOUTS = [
    ('context-sheet-a4.qpt', 'Context sheets (A4)', 'context_sheets', None),
    ('sample-sheet-a4.qpt', 'Sample sheets (A4)', 'sample_sheets', None),
    ('register-contexts.qpt', 'Context register (A4)', 'register_sites', 'register_contexts'),
    ('register-interventions.qpt', 'Intervention register (A4)', 'register_sites', 'register_interventions'),
    ('register-features.qpt', 'Feature register (A4)', 'register_sites', 'register_features'),
    ('register-trenches.qpt', 'Trench register (A4)', 'register_sites', 'register_trenches'),
    ('register-small-finds.qpt', 'Small finds register (A4)', 'register_sites', 'register_small_finds'),
    ('register-bulk-finds.qpt', 'Bulk finds register (A4)', 'register_sites', 'register_bulk_finds'),
    ('register-samples.qpt', 'Sample register (A4)', 'register_sites', 'register_samples'),
    ('register-drawings.qpt', 'Drawing register (A4)', 'register_sites', 'register_drawings'),
    ('register-photos.qpt', 'Photo register (A4)', 'register_sites', 'register_photos'),
]
WITH_SHAPES = {'context_sheets', 'sample_sheets'}   # the rest are tables with no geometry
GROUP = 'OpenTrowel printing'


def say(text, level='info'):
    try:
        from qgis.utils import iface
        bar = iface.messageBar()
        (bar.pushWarning if level == 'warning' else bar.pushSuccess if level == 'success' else bar.pushInfo)('OpenTrowel', text)
    except Exception:
        pass
    print(text)


def connection_layer(project):
    """A layer already in the project from the Supabase gis schema: its connection is reused."""
    for lyr in project.mapLayers().values():
        if isinstance(lyr, QgsVectorLayer) and lyr.providerType() == 'postgres' and QgsDataSourceUri(lyr.source()).schema() == 'gis':
            return lyr
    return None


def find_layer(project, name):
    for lyr in project.mapLayersByName(name):
        if isinstance(lyr, QgsVectorLayer) and lyr.isValid():
            return lyr
    return None


def add_layer(project, base, name):
    b = QgsDataSourceUri(base.source())
    u = QgsDataSourceUri()
    if b.service():
        u.setConnection(b.service(), b.database(), b.username(), b.password(), b.sslMode(), b.authConfigId())
    else:
        u.setConnection(b.host(), b.port(), b.database(), b.username(), b.password(), b.sslMode(), b.authConfigId())
    u.setDataSource('gis', name, 'geom' if name in WITH_SHAPES else '', '', 'fid')
    lyr = QgsVectorLayer(u.uri(False), name, 'postgres')
    if not lyr.isValid():
        return None
    project.addMapLayer(lyr, False)
    root = project.layerTreeRoot()
    group = root.findGroup(GROUP) or root.insertGroup(0, GROUP)
    group.addLayer(lyr)
    return lyr


def main(folder):
    project = QgsProject.instance()
    needed = sorted({c for _, _, c, _ in LAYOUTS} | {t for _, _, _, t in LAYOUTS if t})
    layers, added, missing = {}, [], []
    base = None
    for name in needed:
        lyr = find_layer(project, name)
        if lyr is None:
            base = base or connection_layer(project)
            if base is None:
                say('Add any layer from the Supabase connection (gis schema) to the project first, then run this again.', 'warning')
                return
            lyr = add_layer(project, base, name)
            if lyr is None:
                missing.append(name)
                continue
            added.append(name)
        layers[name] = lyr

    made, skipped, no_file = [], [], []
    manager = project.layoutManager()
    for qpt, title, coverage, table in LAYOUTS:
        path = os.path.join(folder, qpt)
        if not os.path.exists(path):
            no_file.append(qpt)
            continue
        if coverage not in layers or (table and table not in layers):
            skipped.append(title)
            continue
        doc = QDomDocument()
        with open(path, encoding='utf-8') as f:
            doc.setContent(f.read())
        layout = QgsPrintLayout(project)
        layout.loadFromTemplate(doc, QgsReadWriteContext())
        layout.setName(title)
        layout.atlas().setCoverageLayer(layers[coverage])
        layout.atlas().setEnabled(True)
        if table:
            for frame in layout.multiFrames():
                if isinstance(frame, QgsLayoutItemAttributeTable):
                    cols, sort = frame.columns(), frame.sortColumns()   # keep them: a new layer resets the columns
                    frame.setVectorLayer(layers[table])
                    frame.setColumns(cols)
                    frame.setSortColumns(sort)
                    frame.refreshAttributes()
        old = manager.layoutByName(title)
        if old:
            manager.removeLayout(old)
        manager.addLayout(layout)
        made.append(title)

    text = 'Added %d layouts (Project → Layout Manager).' % len(made)
    if added:
        text += ' New layers: %s.' % ', '.join(added)
    if missing:
        text += ' Could not open %s: run supabase/print-views.sql in Supabase.' % ', '.join(missing)
    if skipped:
        text += ' Skipped (layer missing): %s.' % ', '.join(skipped)
    if no_file:
        text += (' %d template files are not in %s (e.g. %s): this copy of the qgis folder is out of date. '
                 'Download the repository again and run the script from the new qgis folder.') % (len(no_file), folder, no_file[0])
    say(text, 'warning' if (missing or skipped or no_file) else 'success')
    return made


def templates_folder():
    try:
        here = os.path.dirname(os.path.abspath(__file__))
        if os.path.exists(os.path.join(here, 'context-sheet-a4.qpt')):
            return here
    except NameError:   # the console's editor may run the script without __file__
        pass
    from qgis.PyQt.QtWidgets import QFileDialog
    return QFileDialog.getExistingDirectory(None, 'Pick the OpenTrowel "qgis" folder (it holds the .qpt templates)')


if not globals().get('OPENTROWEL_NO_RUN'):   # set by the test harness only
    folder = templates_folder()
    if folder:
        main(folder)
