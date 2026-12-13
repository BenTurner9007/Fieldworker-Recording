# OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
"""Download the drawing sheet scans attached in the app into a "drawing_scans" folder next to your
QGIS project, and add the "drawing_scans" layer so you can click a drawing and see its scan.

Use it before georeferencing a drawing or running it through a section clipper: the scans are
ordinary image files (full size), so any plugin or the Georeferencer can open them from the folder.

How to run it (QGIS 3.30+ or QGIS 4):
  1. Save your project first (the folder is made next to the .qgz file).
     It needs at least one layer from the Supabase connection (any layer in the gis schema)
     to add the drawing_scans layer. Without one, the files are still downloaded.
  2. Plugins → Python Console → Show Editor (the notepad button) → Open Script → pick this file.
  3. Click Run Script (the green triangle).
  4. Sign in with your OpenTrowel app email and password (the same as on the phone).
     The password is only used for this download: it is never saved.

Run it again whenever new scans have been added: files already in the folder are skipped.
"""
import json
import os
import urllib.error
import urllib.parse
import urllib.request

# The app's Supabase project (the same as config.js). The publishable key is meant to be
# public: the data is protected by the sign-in and the team list.
SUPABASE_URL = 'https://dafzpkpjriaqhcbxgnnp.supabase.co'
PUBLISHABLE_KEY = 'sb_publishable_2LAWvbmbfWfjvqRMx4HBCg_zEPU3Zdr'
BUCKET = 'fieldwork-photos'
FOLDER = 'drawing_scans'
LAYER = 'drawing_scans'
GROUP = 'OpenTrowel'


class ScanError(Exception):
    pass


def _request(url, data=None, token=None, method=None):
    headers = {'apikey': PUBLISHABLE_KEY, 'Authorization': 'Bearer ' + (token or PUBLISHABLE_KEY)}
    body = None
    if data is not None:
        body = json.dumps(data).encode('utf-8')
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            return res.read()
    except urllib.error.HTTPError as e:
        detail = e.read().decode('utf-8', 'replace')
        try:
            j = json.loads(detail)
            detail = j.get('error_description') or j.get('msg') or j.get('message') or detail
        except ValueError:
            pass
        raise ScanError(f'{e.code}: {detail}')
    except urllib.error.URLError as e:
        raise ScanError(f"Can't reach the server ({e.reason}). Check your internet connection.")


def sign_in(base, email, password):
    """Returns an access token for the app user."""
    try:
        res = _request(f'{base}/auth/v1/token?grant_type=password', {'email': email, 'password': password})
    except ScanError as e:
        if str(e).startswith('400'):
            raise ScanError('Wrong email or password (use your OpenTrowel app sign-in).')
        raise
    return json.loads(res)['access_token']


def list_scans(base, token, site_code=''):
    q = 'select=file_name,storage_path,site_code,drawing_no&order=site_code,file_name'
    if site_code:
        q += '&site_code=eq.' + urllib.parse.quote(site_code)
    return json.loads(_request(f'{base}/rest/v1/fw_drawing_files?{q}', token=token))


def download_scans(base, token, scans, folder, progress=lambda i, n, name: None):
    """Saves each scan into folder. Returns (saved, skipped, failed list)."""
    os.makedirs(folder, exist_ok=True)
    saved, skipped, failed = 0, 0, []
    for i, s in enumerate(scans, 1):
        name = os.path.basename(s['file_name'])  # never write outside the folder
        progress(i, len(scans), name)
        dest = os.path.join(folder, name)
        if os.path.exists(dest) and os.path.getsize(dest) > 0:
            skipped += 1
            continue
        path = '/'.join(urllib.parse.quote(p) for p in s['storage_path'].split('/'))
        try:
            data = _request(f'{base}/storage/v1/object/authenticated/{BUCKET}/{path}', token=token)
        except ScanError as e:
            failed.append(f'{name} ({e})')
            continue
        tmp = dest + '.part'
        with open(tmp, 'wb') as fh:
            fh.write(data)
        os.replace(tmp, dest)
        saved += 1
    return saved, skipped, failed


# ---------------------------------------------------------------- QGIS part

def say(text, level='info'):
    try:
        from qgis.utils import iface
        bar = iface.messageBar()
        (bar.pushWarning if level == 'warning' else bar.pushSuccess if level == 'success' else bar.pushInfo)('OpenTrowel', text)
    except Exception:
        pass
    print(text)


def add_scans_layer(project):
    """Adds gis.drawing_scans (if missing) with an Attachment widget showing each scan."""
    from qgis.core import (QgsVectorLayer, QgsDataSourceUri, QgsEditorWidgetSetup)
    lyr = next((l for l in project.mapLayersByName(LAYER) if isinstance(l, QgsVectorLayer) and l.isValid()), None)
    if lyr is None:
        base = next((l for l in project.mapLayers().values() if isinstance(l, QgsVectorLayer)
                     and l.providerType() == 'postgres' and QgsDataSourceUri(l.source()).schema() == 'gis'), None)
        if base is None:
            return None
        b = QgsDataSourceUri(base.source())
        u = QgsDataSourceUri()
        if b.service():
            u.setConnection(b.service(), b.database(), b.username(), b.password(), b.sslMode(), b.authConfigId())
        else:
            u.setConnection(b.host(), b.port(), b.database(), b.username(), b.password(), b.sslMode(), b.authConfigId())
        u.setDataSource('gis', LAYER, 'geom', '', 'fid')
        lyr = QgsVectorLayer(u.uri(False), LAYER, 'postgres')
        if not lyr.isValid():
            return None
        project.addMapLayer(lyr, False)
        root = project.layerTreeRoot()
        (root.findGroup(GROUP) or root.insertGroup(0, GROUP)).addLayer(lyr)
    idx = lyr.fields().indexOf('project_file')
    if idx >= 0:
        # Attachment widget: path relative to the project folder, shown as an image
        lyr.setEditorWidgetSetup(idx, QgsEditorWidgetSetup('ExternalResource', {
            'RelativeStorage': 1, 'StorageMode': 0, 'DocumentViewer': 1,
            'DocumentViewerHeight': 400, 'DocumentViewerWidth': 0, 'FileWidget': True, 'FileWidgetButton': False,
            'UseLink': True, 'FullUrl': True}))
    lyr.setDisplayExpression("'D' || \"drawing_no\" || ' · ' || coalesce(\"drawing_type\", '') || ' ' || coalesce(\"scale\", '')")
    lyr.setMapTipTemplate('<b>Drawing [% "drawing_no" %]</b> [% "drawing_type" %] [% "scale" %]<br>'
                          '<img src="file:///[% @project_folder || \'/\' || "project_file" %]" width="300">')
    return lyr


def run():
    from qgis.core import QgsProject
    from qgis.PyQt.QtWidgets import QInputDialog, QLineEdit, QApplication
    project = QgsProject.instance()
    home = project.homePath()
    if not project.fileName() or not home:
        say('Save your QGIS project first: the scans go in a "drawing_scans" folder next to it.', 'warning')
        return
    email, ok = QInputDialog.getText(None, 'OpenTrowel drawing scans', 'App sign-in email:')
    if not ok or not email.strip():
        return
    password, ok = QInputDialog.getText(None, 'OpenTrowel drawing scans', 'App password (not saved):', QLineEdit.Password)
    if not ok or not password:
        return
    site, ok = QInputDialog.getText(None, 'OpenTrowel drawing scans', 'Site code (leave empty for every site):')
    if not ok:
        return
    folder = os.path.join(home, FOLDER)
    try:
        token = sign_in(SUPABASE_URL, email.strip(), password)
        password = None
        scans = list_scans(SUPABASE_URL, token, site.strip())
        if not scans:
            say('No drawing scans found' + (f' for {site.strip()}' if site.strip() else '') +
                '. Attach them on the drawing records in the app, and let the phone sync.', 'warning')
            return

        def progress(i, n, name):
            print(f'{i}/{n} {name}')
            QApplication.processEvents()
        saved, skipped, failed = download_scans(SUPABASE_URL, token, scans, folder, progress)
    except ScanError as e:
        say(str(e), 'warning')
        return
    lyr = add_scans_layer(project)
    msg = f'{saved} scan(s) downloaded, {skipped} already there, into {folder}.'
    if lyr is None:
        msg += ' (Add any layer from the Supabase gis schema, then run this again to get the drawing_scans layer.)'
    if failed:
        say(msg + ' Could not download: ' + '; '.join(failed[:5]), 'warning')
    else:
        say(msg, 'success')


if not os.environ.get('OPENTROWEL_NO_RUN'):
    run()
