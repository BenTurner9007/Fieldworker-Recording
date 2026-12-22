// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// fw-scheduled-monuments: fetch Historic England's scheduled monument boundaries around a site
// into gis.scheduled_monuments (supabase/scheduled-monuments.sql), so the app can show them on the
// Site plan and warn anyone walking or detecting inside one.
//
// Who can ask: anyone on the team (fw_team). POST { siteCode, e?, n? }: e/n (British National Grid)
// is used only when nothing has been recorded for the site yet, e.g. the project's central NGR.
// The search area is everything recorded for the site plus 1 km (fw_scheduled_monument_area).
// Gives back { count, monuments: [{ list_entry, name }], layer }.
//
// Where the data comes from: Historic England's open National Heritage List for England,
// "Scheduled Monuments" layer, published on ArcGIS Online under the Open Government Licence.
// Its address is found by searching ArcGIS Online for it (and kept while the function is warm),
// so a renamed or moved service doesn't break the app. To pin it, set the function secret
// SM_LAYER_URL to the layer's REST URL (…/FeatureServer/<n>).
//
// Deploy: supabase functions deploy fw-scheduled-monuments --no-verify-jwt (it checks the
// caller itself; it uses SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY, which
// Supabase provides to every function).
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });

const SOURCE = 'Historic England, National Heritage List for England: Scheduled Monuments. Contains Historic England data © Historic England. Contains Ordnance Survey data © Crown copyright and database right. Open Government Licence v3.0.';
const MAX_FEATURES = 3000;

async function getJSON(url: string) {
  const r = await fetch(url, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`Historic England's service answered ${r.status}`);
  const j = await r.json();
  if (j?.error) throw new Error(`Historic England's service: ${j.error.message || JSON.stringify(j.error)}`);
  return j;
}

// ---- Find the Scheduled Monuments polygon layer --------------------------------------------
let layerUrl = '';
const isHE = (r: Record<string, unknown>) =>
  /historic\s*england|historicengland/i.test([r.owner, r.accessInformation, r.licenseInfo, r.snippet, r.title].join(' '));

async function polygonLayerIn(serviceUrl: string): Promise<string> {
  const base = serviceUrl.replace(/\/+$/, '');
  const info = await getJSON(`${base}?f=json`);
  if (info.geometryType) return info.geometryType === 'esriGeometryPolygon' && /schedul/i.test(info.name || '') ? base : '';
  for (const l of info.layers || []) {
    if (!/schedul/i.test(l.name || '')) continue;
    if (l.geometryType && l.geometryType !== 'esriGeometryPolygon') continue;
    const li = await getJSON(`${base}/${l.id}?f=json`);
    if (li.geometryType === 'esriGeometryPolygon') return `${base}/${l.id}`;
  }
  return '';
}

async function findLayer(): Promise<string> {
  const pinned = Deno.env.get('SM_LAYER_URL');
  if (pinned) return pinned.replace(/\/+$/, '');
  if (layerUrl) return layerUrl;
  const queries = [
    'title:"Scheduled Monuments" AND type:"Feature Service"',
    '"National Heritage List for England" AND type:"Feature Service"',
  ];
  for (const q of queries) {
    const s = await getJSON(`https://www.arcgis.com/sharing/rest/search?q=${encodeURIComponent(q)}&num=50&sortField=numviews&sortOrder=desc&f=json`);
    for (const r of (s.results || []).filter((x: Record<string, unknown>) => x.url && isHE(x))) {
      try {
        const u = await polygonLayerIn(String(r.url));
        if (u) return (layerUrl = u);
      } catch { /* try the next one */ }
    }
  }
  throw new Error('Couldn\'t find Historic England\'s Scheduled Monuments service. An admin can set SM_LAYER_URL on the fw-scheduled-monuments function.');
}

// ---- Fields: match Historic England's names loosely -------------------------------------------
type Field = { name: string; type: string };
const pick = (fields: Field[], ...res: RegExp[]) => {
  for (const re of res) { const f = fields.find((x) => re.test(x.name)); if (f) return f; }
  return undefined;
};
const asDate = (v: unknown, f?: Field) => {
  if (v == null || v === '') return null;
  const d = f?.type === 'esriFieldTypeDate' || typeof v === 'number' ? new Date(Number(v)) : new Date(String(v));
  return isNaN(+d) ? null : d.toISOString().slice(0, 10);
};
// Esri rings (outer rings and holes) as WKT line work: PostGIS's ST_BuildArea makes the polygons
const ringsWKT = (rings: number[][][]) =>
  rings?.length ? `MULTILINESTRING(${rings.map((r) => `(${r.map((p) => `${p[0]} ${p[1]}`).join(',')})`).join(',')})` : null;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const auth = req.headers.get('authorization') || '';
    if (!/^Bearer\s+\S+/i.test(auth)) return json({ error: 'Sign in first.' }, 401);
    const url = Deno.env.get('SUPABASE_URL')!;
    const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const body = await req.json().catch(() => ({}));
    const siteCode = String(body.siteCode || '').trim();
    if (!siteCode) return json({ error: 'Which site?' }, 400);
    const num = (v: unknown) => (v == null || v === '' || !isFinite(Number(v)) ? null : Number(v));

    // The search area: also checks the caller is on the team
    const { data: box, error: boxErr } = await asUser.rpc('fw_scheduled_monument_area', { p_site_code: siteCode, p_e: num(body.e), p_n: num(body.n) });
    if (boxErr) return json({ error: /team/i.test(boxErr.message) ? 'Only team members can fetch scheduled monuments.' : boxErr.message }, /team/i.test(boxErr.message) ? 403 : 400);
    if (!box) return json({ error: 'Nothing recorded for this site yet: add a central NGR to the project, or record something first, so we know where to look.' }, 400);

    const layer = await findLayer();
    const info = await getJSON(`${layer}?f=json`);
    const fields: Field[] = info.fields || [];
    const fEntry = pick(fields, /^list_?entry$/i, /list_?entry/i, /^listentry/i);
    const fName = pick(fields, /^name$/i, /^sm_?name$/i, /name/i);
    const fList = pick(fields, /^list_?date$/i, /sched.*date/i);
    const fAmend = pick(fields, /^amend_?date$/i, /amend/i);
    const fLink = pick(fields, /^hyperlink$/i, /hyperlink/i, /^url$/i);

    const geometry = JSON.stringify({ xmin: box.xmin, ymin: box.ymin, xmax: box.xmax, ymax: box.ymax, spatialReference: { wkid: 27700 } });
    const pageSize = Math.min(Number(info.maxRecordCount) || 1000, 1000);
    const feats: Record<string, unknown>[] = [];
    for (let offset = 0; offset < MAX_FEATURES; offset += pageSize) {
      const q = new URLSearchParams({
        where: '1=1', geometry, geometryType: 'esriGeometryEnvelope', inSR: '27700', spatialRel: 'esriSpatialRelIntersects',
        outFields: '*', returnGeometry: 'true', outSR: '27700', resultOffset: String(offset), resultRecordCount: String(pageSize), f: 'json',
      });
      const page = await getJSON(`${layer}/query?${q}`);
      for (const f of page.features || []) {
        const a = f.attributes || {};
        const entry = fEntry ? a[fEntry.name] : null;
        feats.push({
          wkt: ringsWKT(f.geometry?.rings),
          list_entry: entry == null ? null : String(entry),
          name: fName ? a[fName.name] : null,
          list_date: asDate(fList && a[fList.name], fList),
          amend_date: asDate(fAmend && a[fAmend.name], fAmend),
          link: (fLink && a[fLink.name]) || (entry ? `https://historicengland.org.uk/listing/the-list/list-entry/${entry}` : null),
        });
      }
      if (!page.exceededTransferLimit || !(page.features || []).length) break;
    }

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: count, error: saveErr } = await admin.rpc('fw_save_scheduled_monuments', { p_site_code: siteCode, p_features: feats, p_source: SOURCE });
    if (saveErr) return json({ error: saveErr.message }, 500);
    const seen = new Set<string>();
    const monuments = feats.filter((f) => { const k = String(f.list_entry ?? f.name); if (seen.has(k)) return false; seen.add(k); return true; })
      .map((f) => ({ list_entry: f.list_entry, name: f.name }));
    return json({ count, monuments, layer });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 502);
  }
});
