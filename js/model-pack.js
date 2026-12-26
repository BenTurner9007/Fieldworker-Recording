// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// The ZIP that hands a photogrammetry model over for processing (web map → the model's record):
//   README.txt    what the model is, what is missing, and how to bring it into the software
//   gcps.csv      the ground control points, British National Grid (EPSG:27700), heights in m OD
//   model.csv     the form's details
//   photos.csv    each photo's file name, camera, focal length and time
//   photos/       the photos, full size and untouched
import { TYPES, recName } from './schema.js';
import { csvCell, makeZip, zipBlob, flatten, columns, imageExt, licenceText } from './export.js';
import { resolveGcps, gcpReady, gcpProblem, exifOf } from './photogrammetry.js';

const enc = new TextEncoder();
const safe = (s) => String(s || 'SITE').replace(/[^A-Za-z0-9_-]+/g, '_');
const csv = (cols, rows) => [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\r\n') + '\r\n';
const f3 = (v) => (v == null ? '' : Number(v).toFixed(3));

export const packName = (project, r) => `${safe(project.siteCode)}_M${safe(r.number)}_photogrammetry`;

/** Names in the photos folder: the camera's own, with a number added where two are the same. */
export function photoNames(files) {
  const used = new Set();
  return files.map((f) => {
    const raw = String(f.name || '').trim();
    const ext = (/\.([a-z0-9]{2,5})$/i.exec(raw)?.[1]) || (/hei[cf]/i.test(f.mime || '') ? 'heic' : imageExt(f.mime));
    const stem = raw.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[^A-Za-z0-9_-]+/g, '_') || 'photo';
    let name = `${stem}.${ext}`;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${stem}_${i}.${ext}`;
    used.add(name.toLowerCase());
    return name;
  });
}

/**
 * files: the record's photos; layers: the site's GIS layers; blob(f) → a photo's contents.
 * Returns { blob, name, photos, missing: [names], waiting, gcps, ready }.
 */
export async function modelPack(project, r, { files, layers, blob, onProgress = () => {} }) {
  const def = TYPES.photomodel;
  const gcps = resolveGcps(r, layers?.ground_control_points);
  const ready = gcps.filter(gcpReady), not = gcps.filter((g) => !gcpReady(g));
  const names = photoNames(files);
  const entries = [], photos = [], missing = [];
  for (const [i, f] of files.entries()) {
    onProgress(i + 1, files.length);
    const b = await blob(f).catch(() => null);
    if (!b) { missing.push(names[i]); continue; }
    const { entry, head } = await zipBlob(`photos/${names[i]}`, b);
    const x = exifOf(head);
    photos.push({ file_name: names[i], original_name: f.name || '', camera: x?.camera || '', focal_length_mm: x?.focal || '', focal_length_35mm: x?.focal35 || '', taken: x?.taken || '' });
    entries.push(entry);
  }
  const waiting = Math.max(0, (Number(r.photoCount) || 0) - files.length);
  const plain = photos.filter((p) => !p.focal_length_mm).length;
  const typed = ready.filter((g) => g.source === 'typed').length;

  // Only points with all three coordinates: a blank one would stop some software reading the file
  const gcpCols = ['label', 'easting', 'northing', 'height', 'horiz_accuracy_m', 'vert_accuracy_m', 'source', 'survey_date', 'where'];
  const gcpRows = ready.map((g) => ({ label: g.no, easting: f3(g.e), northing: f3(g.n), height: f3(g.z), horiz_accuracy_m: f3(g.hAcc), vert_accuracy_m: f3(g.vAcc),
    source: g.source === 'survey' ? g.method || 'Survey' : 'Typed on the form', survey_date: g.date, where: g.note }));

  const check = [
    waiting && `${waiting} photo${waiting === 1 ? ' is' : 's are'} not here: still on a phone, waiting to upload. Download again once ${waiting === 1 ? 'it has' : 'they have'}.`,
    missing.length && `${missing.length} photo${missing.length === 1 ? '' : 's'} couldn't be downloaded: ${missing.join(', ')}.`,
    ready.length < 3 && `Only ${ready.length} control point${ready.length === 1 ? ' has' : 's have'} coordinates. A model needs at least 3 to be placed on the grid, and 4 or more to check it.`,
    ...not.map((g) => `GCP ${g.no}: ${gcpProblem(g).toLowerCase()}, so it is not in gcps.csv.`),
    ...ready.filter((g) => g.apart).map((g) => `GCP ${g.no}: ${gcpProblem(g).toLowerCase()}.`),
    typed && `${typed} control point${typed === 1 ? ' was' : 's were'} typed on the form, not taken from the survey: check ${typed === 1 ? 'it' : 'them'}.`,
    plain && `${plain} photo${plain === 1 ? ' has' : 's have'} no focal length in ${plain === 1 ? 'its' : 'their'} camera details, which can make processing less reliable.`,
  ].filter(Boolean);

  const readme = [
    `${project.siteCode || ''} ${project.name || ''}`.trim(),
    `Photogrammetry model ${recName('photomodel', r)}: photos and ground control points`,
    '',
    ...[['Shows', r.subject], ['Contexts', r.contexts], ['Intervention', r.intervention], ['Trench', r.trench], ['Description', r.description], ['Scale bars', r.scaleBars],
      ['Camera', r.camera], ['Recorded by', [r.recorder, r.date].filter(Boolean).join(', ')], ['Notes', r.notes]].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`),
    '',
    `Photos: ${photos.length}`,
    `Ground control points with coordinates: ${ready.length}${ready.length ? ` (${ready.map((g) => g.no).join(', ')})` : ''}`,
    '',
    'CHECK FIRST',
    ...(check.length ? check.map((t) => `- ${t}`) : ['- Nothing missing.']),
    '',
    'COORDINATES',
    'gcps.csv is in British National Grid (EPSG:27700), with heights in metres above Ordnance Datum.',
    'Columns 1 to 4 are label, easting, northing and height. The first row is headings.',
    'Don\'t open gcps.csv in Excel and save it: Excel turns point 1.10 into 1.1.',
    '',
    'AGISOFT METASHAPE',
    '1. Add the photos folder, then align the photos.',
    '2. In the Reference pane, set the marker reference to OSGB36 / British National Grid (EPSG:27700).',
    '3. Import gcps.csv: comma separated, starting at row 2, with columns label, easting, northing, altitude. Say yes to creating markers.',
    '4. Place each marker on its target in the photos, untick the photos\' own GPS positions, and update.',
    '',
    'WEBODM / OPENDRONEMAP',
    'These need to know where each point falls in the photos. Use WebODM\'s ground control point tool to mark each target',
    'in at least three photos, with the coordinates from gcps.csv and EPSG:27700, then give the file it makes to the task.',
    '',
    `Made by OpenTrowel on ${new Date().toLocaleString('en-GB')}.`,
    '',
  ].join('\r\n');

  const row = flatten(r, 'photomodel');
  const cols = columns('photomodel').filter((c) => c !== 'photoCount');
  const top = `${packName(project, r)}/`;
  const text = (name, t) => ({ name: top + name, data: enc.encode(t) });
  const lic = licenceText(project);
  const all = [
    text('README.txt', '\ufeff' + readme),
    text('gcps.csv', csv(gcpCols, gcpRows)), // no byte-order mark: some software reads it as part of "label"
    text('model.csv', '\ufeff' + csv(cols, [row])),
    text('photos.csv', '\ufeff' + csv(['file_name', 'original_name', 'camera', 'focal_length_mm', 'focal_length_35mm', 'taken'], photos)),
    ...(lic ? [text('LICENCE.txt', lic)] : []),
    ...entries.map((e) => ({ ...e, name: top + e.name })),
  ];
  return { blob: makeZip(all), name: `${packName(project, r)}.zip`, photos: photos.length, missing, waiting, gcps, ready: ready.length, label: def.label };
}
