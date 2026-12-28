// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
import { db, uid, numericSort } from './db.js';
import { icon } from './icons.js';
import { TYPES, PROJECT_FIELDS, PROJECT_REGISTERS, RELATIONSHIPS, RECIPROCAL, CONFIDENCE, VOCAB, recName, checkList, STAFF_ROLES, niceDate, staffHours, staffTotals } from './schema.js';
import { conceptFor } from './fish-terms.js';
import { shapeFields, recordToShapes, measure, surveyMatches, surveyMatcher, surveyCheck, surveyKey, recordNo, OWN_COLUMN, PLACED_BY_CONTEXT, IVN_FROM, contextIvn, ivnFollowers } from './shape-fields.js';
import { attachBuilders, contextPicker, ctxLabel, photoBoardHTML, followContexts, isPicture } from './helpers.js';
import { sketchFieldHTML, attachSketches, annotateImage, composeImage } from './sketch.js';
import { attachMunsell } from './munsell.js';
import { gcpFieldHTML, attachGcps, photoSetHTML, attachPhotoSet, GCP_LAYER } from './photogrammetry.js';
import { renderColours, headColour } from './theme.js';
import { gpsFieldHTML, attachGPS } from './gps.js';
import * as walk from './walk.js';
import * as monuments from './monuments.js';
import { wgs84ToBNG } from './osgb.js';
import { registerCSV, projectBackup, importBackup, download, photosZip, sketchesZip, drawingScansZip, csvCell } from './export.js';
import { checkMatrix } from './matrix.js';
import { drawMatrix, laneOfContext, redepositedHTML } from './matrix-view.js';
import { spotDates } from './dating.js';
import { chronologyPanel } from './chronology-view.js';
import { IMPORTABLE, csvTemplate, planImport, mergeRow } from './import.js';
import * as blocks from './numbers.js';
import { renderPlan, layerLabel } from './plan.js';
import { basemapOn, setBasemap } from './basemap.js';
import { logChanges, historyHTML, dbHistoryHTML, changeRows } from './history.js';
import { depositPack, archiveTypes } from './archive.js';
import * as sync from './sync.js';
import { readingCard, renderReading } from './reading.js';
import { kitCard, viewKit, refreshKit } from './kit.js';
import { kitPending } from './kit-store.js';
import { startCombos } from './combo.js';
import { termsFieldHTML } from './terms.js';
import { attachFieldHelp } from './field-help.js';
import { watchLock, sweepLocks, lockText, freeze } from './locks.js';
import { drafts, attachDraft, sameValue, mergeRels } from './drafts.js';
import * as cforms from './custom-forms.js';
import * as bh from './boreholes.js';
import * as tp from './testpits.js';
import { matchPanel } from './unitmatch.js';
import { safetySummaryHTML, inductedNames, isInducted, setPeople, peopleOptions } from './safety.js';
import { SETTINGS, applyComfort, setComfort, renderComfort, glide } from './comfort.js';
import { attachFocus } from './focus.js';
import { showWeather } from './weather.js';

const { cloud } = sync;
const $app = document.getElementById('app');
const $title = document.getElementById('title');
const $back = document.getElementById('back');
const $sync = document.getElementById('sync');

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// "Small find" → "small find", but acronyms stay as they are ("CAT", "PPE")
const lowerLabel = (s) => String(s || '').replace(/\b[A-Z][a-z]+\b/g, (w) => w.toLowerCase());
const today = () => new Date().toISOString().slice(0, 10);
const pref = {
  get: (k, d = '') => { try { return localStorage.getItem('fr:' + k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('fr:' + k, v); } catch { /* ignore */ } },
};

function toast(msg, kind = 'ok') {
  document.querySelectorAll('.toast').forEach((x) => x.remove());
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2800);
}

function setHeader(title, backHref) {
  $title.textContent = title;
  document.title = title === 'OpenTrowel' ? 'OpenTrowel' : `${title} · OpenTrowel`;
  $back.hidden = !backHref;
  $back.onclick = () => (location.hash = backHref);
}

/**
 * A question in the app's own panel (easier to read in sun than the phone's grey pop-up).
 * Resolves true for the main button, false for Cancel / Esc / tapping outside.
 */
function ask(title, { body = '', items = [], ok = 'OK', cancel = 'Cancel', danger = false } = {}) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'pick ask';
    d.innerHTML = `<h3>${esc(title)}</h3>${body ? `<p>${body}</p>` : ''}
      ${items.length ? `<ul class="ask-list">${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      <div class="row wrap end">
        <button type="button" class="btn" data-a="0">${esc(cancel)}</button>
        <button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-a="1">${esc(ok)}</button>
      </div>`;
    document.body.append(d);
    let answer = false;
    d.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]');
      if (b) { answer = b.dataset.a === '1'; d.close(); } else if (e.target === d) d.close();
    });
    d.addEventListener('close', () => { d.remove(); resolve(answer); });
    d.showModal();
    d.querySelector('[data-a="1"]').focus();
  });
}

function fieldHTML(f, value, record = {}) {
  const id = `f-${f.key}`;
  if (f.hidden) return `<input type="hidden" id="${id}" name="${f.key}" value="${esc(value)}">`;
  const req = f.required ? ' required' : '';
  // A short example ("e.g. 1000", "Initials") sits inside the box; anything longer is shown
  // under it, so it isn't cut off and doesn't vanish once you start typing.
  const inBox = f.hint && (f.type === 'textarea' || f.hint.length <= 32);
  const help = f.hint && !inBox ? `<small class="help" id="${id}-help">${esc(f.hint)}</small>` : '';
  const hint = (inBox ? ` placeholder="${esc(f.hint)}"` : '') + (help ? ` aria-describedby="${id}-help"` : '');
  let input;
  switch (f.type) {
    case 'textarea':
      input = `<textarea id="${id}" name="${f.key}" rows="${f.rows || 3}"${hint}${req}>${esc(value)}</textarea>`;
      break;
    case 'sketch': // hand-drawn plan or section: js/sketch.js
      return sketchFieldHTML(f, value);
    case 'gps': // the phone's position and accuracy: js/gps.js
      return gpsFieldHTML(f, value);
    case 'track': // a walked route (js/walk.js): shown, not edited (no name, so it isn't read back)
      return `<div class="field wide track-field" data-key="${f.key}"><span class="label">${esc(f.label)}</span>
        <p class="track-sum">${esc(walk.trackSummary(value))}</p></div>`;
    case 'boreholeLog': // a borehole's units, top down: js/boreholes.js
      return bh.logFieldHTML(f, value);
    case 'boreholeSamples': // the samples taken from it, with depths
      return bh.samplesFieldHTML(f, value);
    case 'testpitLog': // a test pit's layers and spits, with finds counts: js/testpits.js
      return tp.logFieldHTML(f, value);
    case 'gcps': // a photogrammetry model's ground control points: js/photogrammetry.js
      return gcpFieldHTML(f, value);
    case 'staff': // list of people on site: drawn and kept in step by staffList()
      return `<fieldset class="field wide staff-field" data-key="${f.key}"><legend>${esc(f.label)}</legend>
        <input type="hidden" id="${id}" name="${f.key}" value="${esc(JSON.stringify(value || []))}">
        <div class="row wrap staff-tools">
          <button type="button" class="btn" id="staff-copy">⧉ Copy last attendance</button>
          <button type="button" class="btn" id="staff-add">＋ Add person</button>
        </div>
        <ul class="staff-list" id="staff-list"></ul>
        <p class="staff-total" id="staff-total"></p></fieldset>`;
    case 'select': {
      const opts = (list) => list.map((o) => `<option${o === value ? ' selected' : ''}>${esc(o)}</option>`).join('');
      const sel = (cls = '') => `<select id="${id}" name="${f.key}"${cls}${req}${hint}><option value="">Choose…</option>${f.groups
        ? f.groups.map(([g, list]) => `<optgroup label="${esc(g)}">${opts(list)}</optgroup>`).join('')
        : opts(f.options)}</select>`;
      // A short list becomes big tap buttons (the select stays underneath as the value)
      if (f.options.length <= 8 && f.options.every((o) => o.length <= 16)) {
        return `<div class="field wide" data-key="${f.key}"><label for="${id}">${esc(f.label)}${f.required ? ' *' : ''}</label>${sel(' class="seg-src" tabindex="-1"')}
          <div class="seg" data-for="${id}" role="group" aria-label="${esc(f.label)}">${f.options.map((o) =>
            `<button type="button" data-v="${esc(o)}" aria-pressed="${o === value}">${esc(o)}</button>`).join('')}</div></div>`;
      }
      input = sel();
      break;
    }
    case 'tags': // tick any that apply (stored as a list)
      return `<fieldset class="field wide tags" data-key="${f.key}"><legend>${esc(f.label)}</legend>${f.hint ? `<small class="help">${esc(f.hint)}</small>` : ''}<div class="tag-list">${tagChips(f, Array.isArray(value) ? value : [], record)}</div></fieldset>`;
    case 'checkbox':
      return `<label class="field check${f.wide ? ' wide' : ''}"><input type="checkbox" id="${id}" name="${f.key}"${value ? ' checked' : ''}> ${esc(f.label)}</label>`;
    case 'number':
      input = `<input id="${id}" name="${f.key}" type="number" step="${f.step || 'any'}" inputmode="${f.step === 1 ? 'numeric' : 'decimal'}" value="${esc(value)}"${hint}${req}>`;
      break;
    case 'ref': // a number that must come from another register (context, feature, intervention)
      input = `<input id="${id}" name="${f.key}" type="text" inputmode="numeric" list="${f.refType}-list" autocomplete="off" value="${esc(value)}"${hint}${req}>`;
      break;
    default:
      input = f.terms ? termsFieldHTML(f, value, id) : `<input id="${id}" name="${f.key}" type="${f.type}" value="${esc(value)}"${f.list ? ` list="${f.list}" autocomplete="off"` : ''}${f.readonly ? ' readonly tabindex="-1" class="ro"' : ''}${hint}${req}>`;
  }
  return `<div class="field${f.wide ? ' wide' : ''}${f.type === 'number' ? ' num' : ''}" data-key="${f.key}"><label for="${id}">${esc(f.label)}${f.required ? ' *' : ''}</label>${input}${help}</div>`;
}

// The chips of a tags field: its options for this record (e.g. the context type's
// observations), plus anything already ticked that isn't on that list, so nothing is lost
function tagChips(f, ticked, record) {
  const on = new Set(ticked);
  const opts = f.optionsFor ? f.optionsFor(record) : f.options;
  return [...opts, ...ticked.filter((t) => !opts.includes(t))].map((o) =>
    `<label class="tick-chip"><input type="checkbox" name="${f.key}" value="${esc(o)}"${on.has(o) ? ' checked' : ''}><span>${esc(o)}</span></label>`).join('');
}

// Fields in collapsible sections (a field with `section` starts a new one)
function fieldsHTML(fields, record, first = '') {
  fields = fields.filter((f) => !f.office); // office-only fields (post-ex, targets, budget) are kept for the web map
  if (!fields.some((f) => f.section)) return `<div class="grid">${first}${fields.map((f) => fieldHTML(f, record[f.key], record)).join('')}</div>`;
  // Only the first section starts open, so the form is short; the jump bar and the ticks
  // (enhanceSections) show what is further down and what has been filled in.
  let out = '', open = false, n = 0;
  const start = (title, keepOpen = false) => {
    out += `${open ? '</div></details>' : ''}<details class="sect" id="sect-${n}"${n === 0 || keepOpen ? ' open' : ''}><summary>${esc(title)}<span class="sect-done" hidden>✓</span></summary><div class="grid">`;
    open = true; n++;
  };
  if (!fields[0].section) start('Details');
  fields.forEach((f, i) => {
    if (f.section) start(f.section, f.sectionOpen); // sectionOpen: the heart of the form (a borehole's log)
    if (i === 0) out += first;
    out += fieldHTML(f, record[f.key], record);
  });
  return out + '</div></details>';
}

/**
 * Long forms: a jump bar to each section (and the panels below, e.g. Stratigraphy), and a
 * tick on each section with something filled in. A section opens when you jump to it.
 */
function enhanceSections(form) {
  const sects = [...form.querySelectorAll('details.sect')];
  if (sects.length < 3) return;
  const done = (d) => [...d.querySelectorAll('input, select, textarea')].some((el) =>
    el.type === 'checkbox' ? el.checked : el.closest('.sketch-field') ? /"s":\[\{/.test(el.value) : el.type !== 'hidden' && el.type !== 'file' && String(el.value).trim() !== '');
  const mark = () => sects.forEach((d) => { d.querySelector('.sect-done').hidden = !done(d); });
  mark();
  form.addEventListener('input', mark);
  form.addEventListener('change', mark);
  const panels = [...form.querySelectorAll('fieldset.panel > legend')].map((l) => l.parentElement)
    .filter((f) => ['Stratigraphy', 'Finds & samples', 'Photos'].includes(f.querySelector('legend').textContent.trim()));
  panels.forEach((f, i) => { f.id ||= `panel-${i}`; });
  const targets = [...sects.map((d) => [d.id, d.querySelector('summary').firstChild.textContent]),
    ...panels.map((f) => [f.id, f.querySelector('legend').textContent.trim()])];
  form.insertAdjacentHTML('afterbegin', `<nav class="jump" aria-label="Jump to">${targets.map(([id, t]) =>
    `<button type="button" data-jump="${id}">${esc(t)}</button>`).join('')}</nav>`);
  form.querySelector('.jump').onclick = (e) => {
    const b = e.target.closest('[data-jump]');
    if (!b) return;
    const el = document.getElementById(b.dataset.jump);
    if (el.tagName === 'DETAILS') el.open = true;
    el.scrollIntoView({ behavior: glide(), block: 'start' });
  };
}

// Tap buttons for short lists: they set the select underneath, so the rest of
// the form (show/hide, saving) works as before.
document.addEventListener('click', (e) => {
  const b = e.target.closest('.seg[data-for] button');
  if (!b) return;
  const sel = document.getElementById(b.parentElement.dataset.for);
  sel.value = sel.value === b.dataset.v && !sel.required ? '' : b.dataset.v;
  sel.dispatchEvent(new Event('change', { bubbles: true }));
});
document.addEventListener('change', (e) => {
  const seg = e.target.id && document.querySelector(`.seg[data-for="${e.target.id}"]`);
  if (seg) for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.v === e.target.value));
});

// Look inputs up by name (form.elements["length"] would return the element count!)
const field = (form, name) => form.querySelector(`[name="${name}"]`);
const isPdf = (f) => f?.mime === 'application/pdf' || f?.type === 'application/pdf' || /\.pdf$/i.test(f?.name || '');
const jsonOf = (el) => { try { return JSON.parse(el?.value || '[]'); } catch { return []; } };

function readForm(form, fields, target) {
  for (const f of fields) {
    const el = field(form, f.key);
    if (!el) continue;
    if (f.type === 'staff' || f.type === 'boreholeLog' || f.type === 'boreholeSamples' || f.type === 'testpitLog' || f.type === 'gcps') { try { target[f.key] = JSON.parse(el.value || '[]'); } catch { target[f.key] = []; } }
    else if (f.type === 'gps') { try { target[f.key] = el.value ? JSON.parse(el.value) : null; } catch { /* keep what was there */ } }
    else if (f.type === 'sketch') { try { target[f.key] = el.value ? JSON.parse(el.value) : null; } catch { /* keep what was there */ } }
    else if (f.type === 'tags') target[f.key] = [...form.querySelectorAll(`[name="${f.key}"]:checked`)].map((c) => c.value);
    else if (f.type === 'checkbox') target[f.key] = el.checked;
    else if (f.type === 'number') target[f.key] = el.value === '' ? '' : Number(el.value);
    else target[f.key] = el.value.trim();
  }
  return target;
}

// Supervisor-only registers (the staff log): supervisors and admins. With no
// cloud sync there is only one user, so everything shows. The database enforces it too.
const isSupervisor = () => !cloud.enabled || ['supervisor', 'admin'].includes(cloud.member?.role);
// The project being viewed: some registers only appear for some project types (e.g. fieldwalking)
let curProject = null;
const forProject = (type, project = curProject) => TYPES[type]?.custom ? TYPES[type].projectId === project?.id : // custom forms: their own project
  (!TYPES[type]?.projectTypes || TYPES[type].projectTypes.includes(project?.projectType))
  && (TYPES[type]?.group === 'safety' || !PROJECT_REGISTERS[project?.projectType] || PROJECT_REGISTERS[project.projectType].includes(type));
// The Harris matrix is for excavated contexts: not on projects that don't record them
const hasMatrix = (project = curProject) => forProject('context', project);
const canSee = (type) => !!TYPES[type] && (!TYPES[type].supervisorOnly || isSupervisor()) && forProject(type);

// Who is using this phone (initials): number blocks are issued to initials
const me = () => cloud.member?.initials || pref.get('recorder') || '';
// Who is editing, for the change history: the signed-in email, else the recorder's initials
const editor = () => cloud.user?.email || me() || 'this phone';

/** Records whose numbers are taken in a register. Sheet numbers already written on drawings count
 *  too, so a new sheet never reuses one that hasn't been put in the sheet register yet. */
async function takenIn(pid, type) {
  const list = await db.records(pid, type);
  if (type !== 'sheet') return list;
  return [...list, ...(await db.records(pid, 'drawing')).filter((d) => bareNo(d.sheet)).map((d) => ({ number: d.sheet }))];
}

/** The next number for a new record: from this person's block if they have one. */
async function nextNumber(project, type, run, ownId) {
  const def = TYPES[type];
  // Numbers on unsaved drafts are spoken for as well
  const pending = (await drafts.list(project.id).catch(() => [])).filter((d) => d.isNew && d.type === type && d.id !== ownId)
    .map((d) => ({ ...d.record, ...d.values })).filter((r) => String(r.number ?? '').trim());
  if (def.runField) {
    // Each camera keeps its own run of JPEG numbers: the next shot follows that camera's last one
    const k = String(run ?? '').trim().toLowerCase();
    const shots = [...await db.records(project.id, type), ...pending].filter((r) => String(r[def.runField] ?? '').trim().toLowerCase() === k)
      .map((r) => String(r.number ?? '').trim()).filter((v) => /^\d+$/.test(v));
    if (!shots.length) return { n: '' };
    // Counter rolled over (9999 → 0001)? Then carry on from the new low run
    const wrapped = shots.some((v) => Number(v) >= 9000) && shots.some((v) => Number(v) < 1000);
    const pool = wrapped ? shots.filter((v) => Number(v) < 5000) : shots;
    const last = pool.reduce((a, b) => (Number(b) > Number(a) || (Number(b) === Number(a) && b.length > a.length) ? b : a));
    // Keep the camera's zero padding (0101 → 0102); a 4-digit counter rolls 9999 → 0001
    let next = String(Number(last) + 1).padStart(last.length, '0');
    if (next.length > last.length && last.length === 4) next = '0001';
    return { n: next, last };
  }
  return blocks.nextNumber(project, type, [...await takenIn(project.id, type), ...pending], me(), TYPES[type].startNumber);
}

// A reference to a number inside a field: "1050", "C1050" or a list "1049, 1050"
const prefixOf = (v) => (String(v ?? '').trim().match(/^[A-Za-z]+\s*/) || [''])[0];
const hasRef = (value, n) => String(value ?? '').split(/[,;]/).some((t) => t.trim() && bareNo(t) === bareNo(n));
// Keeps how it was written: "[1000]" → "[1001]", "SF12" → "SF13"
const reNo = (t, to) => { const o = t.trim(), open = /^[[(]/.test(o) ? o[0] : '', close = /[\])]$/.test(o) ? o.slice(-1) : '';
  return open + prefixOf(o.replace(/^[[(]\s*|\s*[\])]$/g, '')) + to + close; };
const swapRef = (value, from, to) => String(value).split(/([,;]\s*)/).map((t) => (t.trim() && !/^[,;]/.test(t) && bareNo(t) === bareNo(from) ? reNo(t, to) : t)).join('');

/** Fields in other records that hold a number of this type. */
function refKeys(t, type) {
  return TYPES[t].fields.filter((f) => (f.type === 'ref' && f.refType === type)
    || (type === 'trench' && f.key === 'area' && f.list === 'area-list')
    || (type === 'context' && f.key === 'contexts')).map((f) => f);
}

/** Tick-list dialog; resolves to the set of ticked indexes, or null if cancelled. */
function pickDialog({ title, intro, items, checked, ok }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'pick';
    d.innerHTML = `<form method="dialog">
      <h3>${esc(title)}</h3><p>${intro}</p>
      <div class="row wrap"><button type="button" class="btn small" data-all="1">Tick all</button><button type="button" class="btn small" data-all="0">Untick all</button></div>
      <ul>${items.map((it, i) => `<li><label class="check"><input type="checkbox" value="${i}"${checked ? ' checked' : ''}> ${esc(it.label)}</label></li>`).join('')}</ul>
      <div class="row wrap end"><button class="btn" value="cancel">Cancel</button><button class="btn primary" value="ok">${esc(ok)}</button></div></form>`;
    document.body.append(d);
    d.querySelectorAll('[data-all]').forEach((b) => (b.onclick = () => d.querySelectorAll('input[type=checkbox]').forEach((c) => (c.checked = b.dataset.all === '1'))));
    d.addEventListener('close', () => {
      const set = new Set([...d.querySelectorAll('input:checked')].map((c) => +c.value));
      const yes = d.returnValue === 'ok';
      d.remove();
      resolve(yes ? set : null);
    });
    d.showModal();
  });
}

// ---------- views ----------

async function viewProjects() {
  setHeader('OpenTrowel');
  const projects = (await db.projects()).sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')));
  const siteOf = (d) => projects.find((p) => p.id === d.projectId)?.siteCode;
  const unfinished = (await drafts.list().catch(() => [])).filter((d) => TYPES[d.type] && siteOf(d) !== undefined && (!TYPES[d.type].supervisorOnly || isSupervisor()));
  $app.innerHTML = `
    <section class="stack">
      ${draftsHTML(unfinished, siteOf)}
      <div class="row wrap">
        <a class="btn primary" href="#/project/new">+ New project</a>
        <label class="btn">Import backup<input type="file" accept=".json,application/json" id="import" hidden></label>
        ${cloud.enabled ? `<a class="btn" href="#/kit">${icon('box')} Kit</a>` : ''}
        ${cloud.enabled ? `<a class="btn" href="#/team">${icon('users')} Team &amp; account</a>` : ''}
      </div>
      ${projects.length ? '' : `<div class="empty">
        <h2>No projects yet</h2>
        <p>${cloud.enabled
          ? 'Create a project for each site. Records save on this phone first and share with the team whenever there’s signal.'
          : 'Create a project for each site. Everything is stored on this device and works offline — export a backup regularly.'}</p>
      </div>`}
      <ul class="cards">
        ${projects.map((p) => `
          <li><a class="card" href="#/p/${p.id}">
            <strong>${esc(p.siteCode)}</strong> <span>${esc(p.name)}</span>
            <small>${esc([p.projectType, p.client].filter(Boolean).join(' · '))}</small>
          </a></li>`).join('')}
      </ul>
    </section>`;
  document.getElementById('import').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const p = await importBackup(await file.text());
      if (p) { await cforms.loadForms(db); toast(`Imported ${p.siteCode}`); sync.syncSoon(); location.hash = `#/p/${p.id}`; }
    } catch (err) {
      toast(err.message, 'err');
    }
  };
}

async function viewProjectEdit(id) {
  const project = id === 'new' ? { id: uid(), startDate: today() } : await db.get('projects', id);
  if (!project) return notFound();
  const isNew = id === 'new';
  setHeader(isNew ? 'New project' : `Edit ${project.siteCode}`, isNew ? '#/' : `#/p/${id}`);
  $app.innerHTML = `
    <form class="form" id="form">
      <div class="grid">${PROJECT_FIELDS.filter((f) => !f.office).map((f) => fieldHTML(f, project[f.key])).join('')}</div>
      <div class="actions">
        ${isNew ? '' : '<button type="button" class="btn danger" id="del">Delete project</button>'}
        <button class="btn primary">Save project</button>
      </div>
    </form>`;
  const form = document.getElementById('form');
  attachFieldHelp(form, 'project', PROJECT_FIELDS);
  // Fields for some project types only (e.g. the fieldwalking look width)
  const applyShowIf = () => {
    const current = readForm(form, PROJECT_FIELDS, { ...project });
    for (const f of PROJECT_FIELDS.filter((x) => x.showIf)) {
      const el = form.querySelector(`[data-key="${f.key}"]`);
      if (el) el.hidden = !f.showIf(current);
    }
  };
  form.addEventListener('change', applyShowIf);
  applyShowIf();
  form.onsubmit = async (e) => {
    e.preventDefault();
    readForm(form, PROJECT_FIELDS, project);
    await db.save('projects', project);
    sync.syncSoon();
    toast('Project saved');
    location.hash = `#/p/${project.id}`;
  };
  const del = document.getElementById('del');
  if (del) del.onclick = async () => {
    const where = cloud.enabled ? 'for the WHOLE TEAM' : 'from this device';
    const typed = prompt(`This deletes ${project.siteCode} and ALL its records and photos ${where}.\n\nType the site code to confirm:`);
    if (typed !== project.siteCode) return;
    await db.deleteProject(project.id);
    for (const d of await drafts.list(project.id).catch(() => [])) await drafts.remove(d.id);
    sync.syncSoon();
    toast('Project deleted');
    location.hash = '#/';
  };
}

async function viewProject(pid, tab) {
  const project = await db.get('projects', pid);
  if (!project || project.deleted) return notFound();
  curProject = project;
  if (tab === 'export') { tab = 'more'; pref.set('moreTab', 'backup'); }
  if (TYPES[tab] && !canSee(tab)) tab = 'records';
  const PAGES = ['records', 'more', 'matrix', 'plan', 'safety', 'reading'];
  tab = TYPES[tab] || PAGES.includes(tab) ? tab : pref.get('tab', 'records');
  if (TYPES[tab] && !canSee(tab)) tab = 'records';
  if (!TYPES[tab] && !PAGES.includes(tab)) tab = 'records';
  if (tab === 'matrix' && !hasMatrix()) tab = 'records';
  if (tab === 'safety' && !hasSafety()) tab = 'records';
  if (tab !== 'reading') pref.set('tab', tab);
  // A register list goes back to its tiles (the H&S ones to the H&S tab); the tiles go back to the projects
  const isHS = TYPES[tab]?.group === 'safety';
  setHeader(TYPES[tab] ? `${project.siteCode} · ${TYPES[tab].plural}` : tab === 'safety' ? `${project.siteCode} · Health & safety` : tab === 'reading' ? `${project.siteCode} · Project reading` : project.siteCode,
    (TYPES[tab] && tab !== 'note') || tab === 'reading' ? `#/p/${pid}/${isHS ? 'safety' : 'records'}` : '#/');
  try { sessionStorage.removeItem('fw:back'); sessionStorage.removeItem('fw:link'); } catch {} // records opened from here go back to their list

  const all = await db.records(pid);
  const counts = Object.fromEntries(Object.keys(TYPES).map((t) => [t, all.filter((r) => r.type === t).length]));

  // Bottom navigation: big thumb-reach buttons (Health & safety has its own, so the record tiles stay short)
  const section = tab === 'note' ? 'note' : isHS ? 'safety' : TYPES[tab] || tab === 'reading' ? 'records' : tab;
  const nav = [['records', '▦', 'Records'], ['plan', '◩', 'Site plan'], ['note', '✎', 'Notebook'], ['matrix', '⋮⋮', 'Matrix'], ['safety', '⚠', 'H&S'], ['more', '•••', 'More']]
    .filter(([t]) => (t !== 'matrix' || hasMatrix()) && (t !== 'safety' || hasSafety()));
  document.body.classList.add('has-nav');
  document.body.classList.toggle('fullmap', tab === 'plan');
  document.getElementById('bottom-nav')?.remove();
  document.body.insertAdjacentHTML('beforeend', `<nav class="bottom-nav" id="bottom-nav" aria-label="Project">${nav.map(([t, i, l]) =>
    `<a href="#/p/${pid}/${t}"${t === section ? ' class="active" aria-current="page"' : ''}><span class="ico" aria-hidden="true">${i}</span>${l}</a>`).join('')}</nav>`);

  $app.innerHTML = `<section id="tab"></section>`;
  const $tab = document.getElementById('tab');
  if (tab === 'records') return renderTiles($tab, project, counts, all, (await drafts.list(pid).catch(() => [])).filter((d) => canSee(d.type)));
  if (tab === 'safety') return renderSafety($tab, project, counts, all);
  if (tab === 'reading') return renderReading($tab, project, { client: cloud.client, toast, ask });
  if (tab === 'more') return renderMore($tab, project, counts, all);
  if (tab === 'matrix') return renderMatrix($tab, project, all.filter((r) => r.type === 'context'), all.filter((r) => ['find', 'bulk', 'sample', 'intervention'].includes(r.type)));
  if (tab === 'plan') return renderPlan($tab, planCtx(project, all, { full: true, focus: await takeMapFocus(project), ...snapCtx(project, all) }));
  renderList($tab, project, tab, all.filter((r) => r.type === tab));
  if (tab === 'walk') { $tab.insertAdjacentHTML('afterbegin', walkPanel(project)); attachWalkPanel($tab, project); }
}

// ---------- Notebook: site plan snapshots ----------
// "🗺️ Site plan snapshot" on a note sets SNAP_NOTE and opens the plan; the 📷 button
// there saves the picture into that note (or asks which note) and opens it for drawing on.
const SNAP_NOTE = 'fw:snap-note', ANNOTATE = 'fw:annotate';
const ss = { get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} }, del: (k) => { try { sessionStorage.removeItem(k); } catch {} } };
const stamp = () => { const d = new Date(); return `${d.toISOString().slice(0, 10)} ${d.toTimeString().slice(0, 5)}`; };

function snapCtx(project, all) {
  const pid = project.id;
  const target = all.find((r) => r.id === ss.get(SNAP_NOTE) && r.type === 'note' && !r.deleted);
  if (!target) ss.del(SNAP_NOTE);
  return {
    snapFor: target ? recName('note', target) : '',
    snapCancel: () => { ss.del(SNAP_NOTE); location.hash = `#/p/${pid}/note/${target.id}`; },
    snapshot: async (blob, meta) => {
      let note = target || await chooseNote(project, all);
      if (note === null) return;
      if (!note) {
        note = { id: uid(), projectId: pid, type: 'note', number: Math.max(0, ...all.filter((r) => r.type === 'note').map((r) => parseInt(r.number, 10) || 0)) + 1,
          title: `Site plan snapshot ${stamp()}`, recorder: pref.get('recorder') || cloud.member?.initials || '', date: today(),
          time: new Date().toTimeString().slice(0, 5), relationships: [] };
      }
      const fileId = uid();
      await db.save('files', { id: fileId, recordId: note.id, projectId: pid, name: `${project.siteCode || 'site'}-plan-${stamp().replace(/[: ]/g, '-')}.png`, mime: 'image/png', blob });
      note.pics = { ...note.pics, [fileId]: { plan: meta } };
      await db.save('records', note);
      sync.syncSoon();
      ss.del(SNAP_NOTE);
      ss.set(ANNOTATE, fileId);
      location.hash = `#/p/${pid}/note/${note.id}`;
    },
  };
}

// Which note does a snapshot go in? undefined = a new note, null = cancelled
function chooseNote(project, all) {
  const notes = all.filter((r) => r.type === 'note' && !r.deleted).sort(TYPES.note.sort).slice(0, 8);
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'pick';
    d.innerHTML = `<form method="dialog"><h3>Snapshot to the notebook</h3>
      <p>Put this view of the site plan in a note, then draw on it.</p>
      <ul class="choose">
        <li><button class="btn primary wide" value="new">＋ New note</button></li>
        ${notes.map((n, i) => `<li><button class="btn wide" value="${i}">${esc(recName('note', n))}<small class="muted"> · ${esc(niceDate(n.date))}</small></button></li>`).join('')}
      </ul>
      <div class="row wrap end"><button class="btn" value="cancel">Cancel</button></div></form>`;
    document.body.append(d);
    d.addEventListener('close', () => {
      const v = d.returnValue;
      d.remove();
      resolve(v === 'new' ? undefined : /^\d+$/.test(v) ? notes[+v] : null);
    });
    d.showModal();
  });
}

// ---------- Notebook: email a note ----------
// The share sheet (phones, Safari, Chrome on Windows/ChromeOS) can attach the pictures, with their drawings on.
// Elsewhere the email app opens with the text and the pictures are saved, ready to attach.
// Two steps (prepare, then Send) because browsers only allow sharing straight from a tap.
async function emailNote(project, type, record, pics) {
  toast('Getting the note ready…');
  const files = [], missing = [];
  const base = (s) => String(s || 'picture').replace(/\.[a-z0-9]+$/i, '').replace(/[^\w.-]+/g, '-').slice(0, 60);
  for (const f of pics) {
    if (!f.blob) f.blob = await sync.downloadFile(f).catch(() => null);
    if (!f.blob) { missing.push(f.name || 'picture'); continue; }
    const marks = record.pics?.[f.id]?.marks;
    const out = await composeImage(f.blob, marks);
    let name = `${base(f.name)}${marks ? '-annotated' : ''}`;
    for (let n = 2; files.some((x) => x.name.startsWith(name + '.')); n++) name = `${base(f.name)}${marks ? '-annotated' : ''}-${n}`;
    files.push(new File([out], `${name}.${out.type === 'image/png' ? 'png' : 'jpg'}`, { type: out.type }));
  }
  const site = [project.siteCode, project.name].filter(Boolean).join(' — ');
  const subject = `${site ? project.siteCode + ' · ' : ''}${recName(type, record)}`;
  const plans = Object.values(record.pics || {}).filter((p) => p.plan?.extent).length;
  const body = [
    recName(type, record),
    [niceDate(record.date), record.time, record.recorder].filter(Boolean).join(' · '),
    site && `Site: ${site}`,
    '',
    record.notes || '',
    '',
    files.length ? `Pictures attached: ${files.length}${plans ? ` (including ${plans} site plan snapshot${plans === 1 ? '' : 's'}, British National Grid)` : ''}` : '',
    missing.length ? `Not attached (not downloaded to this device yet): ${missing.join(', ')}` : '',
    '',
    'Sent from OpenTrowel',
  ].filter((l) => l !== false).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const canShareFiles = files.length && navigator.canShare?.({ files });
  const mail = (withFiles) => {
    // Email links can't carry attachments, and long ones get cut off
    const text = body.length > 1800 ? body.slice(0, 1800) + '…\n(cut short: the full note is in OpenTrowel)' : body;
    location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
    if (withFiles && files.length) {
      files.forEach((f, i) => setTimeout(() => download(f.name, f), 400 + i * 300));
      toast(`${files.length} picture${files.length === 1 ? '' : 's'} saved to Downloads: attach ${files.length === 1 ? 'it' : 'them'} to the email`);
    }
  };

  const d = document.createElement('dialog');
  d.className = 'pick';
  d.innerHTML = `<form method="dialog"><h3>Email this note</h3>
    <p><strong>${esc(subject)}</strong><br>${files.length ? `${files.length} picture${files.length === 1 ? '' : 's'}, with drawings on` : 'No pictures'}${missing.length ? ` · ${missing.length} not on this device yet, so left out` : ''}</p>
    <p class="muted">${canShareFiles || (!files.length && navigator.share) ? 'Send opens your phone’s share menu: pick your email app (Gmail, Outlook, Mail…) and who to send it to.'
      : files.length ? 'Send opens your email app with the note, and saves the pictures to Downloads for you to attach.' : 'Send opens your email app with the note.'}</p>
    <div class="row wrap end"><button class="btn" value="cancel">Cancel</button>
      ${files.length ? '<button type="button" class="btn" id="em-text">Text only</button>' : ''}
      <button type="button" class="btn primary" id="em-send">${icon('mail')} Send</button></div></form>`;
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.querySelector('#em-send').onclick = async () => {
    if (canShareFiles || (!files.length && navigator.share)) {
      try { await navigator.share({ title: subject, text: body, ...(files.length ? { files } : {}) }); d.close(); return; }
      catch (e) { if (e.name === 'AbortError') return; } // cancelled: leave the dialog open
    }
    d.close();
    mail(true);
  };
  const t = d.querySelector('#em-text');
  if (t) t.onclick = () => { d.close(); mail(false); };
  d.showModal();
}

// ---------- Walked routes (fieldwalking and metal detecting) ----------
function walkPanel(project) {
  const w = walk.activeWalk();
  const here = w && w.projectId === project.id;
  return `<div class="panel walk-panel" id="walk-panel">
    ${here ? `<p><strong>Walking ${esc(w.number)}</strong>: your route is being logged. Finds you record now are tagged with this walk.</p>
      <button type="button" class="btn danger" id="walk-go" data-act="stop">■ Stop walk</button>`
    : w ? `<p class="muted">A walk is being logged on another project (${esc(w.number)}). Stop it first.</p>`
    : `<p>Log the route you walk: it shows on the Site plan with everyone else’s, ${esc(project.lookWidth || 1)} m each side, so gaps are easy to spot.</p>
      <button type="button" class="btn primary" id="walk-go" data-act="start">▶ Start walk</button>`}
    <small class="muted">Keep the app open with the screen on while walking: phones stop the GPS for pages in the background.</small>
  </div>`;
}
function attachWalkPanel($el, project) {
  const btn = $el.querySelector('#walk-go');
  if (!btn) return;
  btn.onclick = async () => {
    try {
      if (btn.dataset.act === 'stop') {
        if (!(await ask('Stop logging this walk?', { ok: 'Stop the walk' }))) return;
        const r = await walk.stopWalk();
        toast(`Walk ${r?.number || ''} saved`);
      } else {
        const r = await walk.startWalk(project, { recorder: pref.get('recorder') || cloud.member?.initials || '', initials: me() });
        toast(`Walk ${r.number} started`);
      }
    } catch (err) { toast(err.message, 'err'); }
    route({ keepScroll: true });
  };
}
window.addEventListener('fw:walk-stopped', (e) => { toast(`Walk ${e.detail?.number || ''} saved`); if (/^#\/p\/[^/]+(\/(records|walk|plan))?$/.test(location.hash)) route({ keepScroll: true }); });

/** The fieldwalking area (area_no) a point lies in: the smallest one containing it. */
async function fieldwalkAreaAt(project, e, n) {
  const cache = await db.get('layers', project.siteCode);
  const pt = { type: 'Point', coordinates: [e, n] };
  let best = null, bestA = Infinity;
  for (const f of cache?.layers?.fieldwalking_areas || []) {
    if (!f.geom || !insideShape(pt, f.geom)) continue;
    const m = measure(f.geom);
    const a = Number(m?.area) || 0;
    if (a < bestA || best == null) { best = f; bestA = a; }
  }
  return best ? String(best.props?.area_no ?? best.props?.name ?? '').trim() : '';
}

// ---------- Backup reminder ----------
// The phone remembers when it last saved a backup file of each project. A backup is
// due when records have changed since then (new, edited, or synced from the team).
function backupState(project, records) {
  const t = Date.parse(pref.get(`backup:${project.id}`, '')) || 0;
  const changed = records.filter((r) => (Date.parse(r.updated || '') || 0) > t).length;
  const sameDay = !!t && new Date(t).toDateString() === new Date().toDateString();
  return {
    last: t,
    changed,
    warn: changed > 0 && !sameDay, // Export panel: not backed up yet today
    nudge: changed > 0 && (!t || Date.now() - t > 24 * 3600e3), // Records tab: over a day old
  };
}

function whenText(t) {
  if (!t) return 'never on this phone';
  const d = new Date(t);
  const days = Math.round((new Date(new Date().toDateString()) - new Date(d.toDateString())) / 864e5);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (days <= 0) return `today at ${time}`;
  if (days === 1) return `yesterday at ${time}`;
  if (days < 7) return `${d.toLocaleDateString([], { weekday: 'long' })} (${days} days ago)`;
  return `${d.toLocaleDateString()} (${days} days ago)`;
}

// "10 minutes ago", for something you were just doing
function agoText(t) {
  const mins = Math.floor((Date.now() - Date.parse(t)) / 60000);
  return mins < 1 ? 'just now' : mins < 60 ? `${plural(mins, 'minute')} ago` : whenText(t);
}

// ---------- Drafts: "Carry on where you left off" ----------
const DRAFT_KEPT = '✓ Draft kept on this phone';
const draftName = (d) => {
  const t = TYPES[d.type], r = { ...d.record, ...d.values };
  if (!t) return 'Record';
  return t.noNumber || t.name ? `${d.isNew ? 'New ' + lowerLabel(t.label) : `${t.label} ${recName(d.type, d.record)}`}` : `${d.isNew ? 'New ' : ''}${d.isNew ? lowerLabel(t.label) : t.label} ${t.prefix || ''}${r.number ?? ''}`.trim();
};
/** The records left part-way through: the latest one large, any others folded away. site: show which project. */
function draftsHTML(list, site) {
  if (!list.length) return '';
  const row = (d) => {
    const sum = TYPES[d.type].summary?.({ ...d.record, ...d.values });
    return `<a class="draft-row" href="#/p/${d.projectId}/${d.type}/${d.id}"><span><strong>${esc(draftName(d))}</strong>${sum ? ` <span class="muted">· ${esc(sum)}</span>` : ''}
      <small class="muted">${site ? esc(site(d)) + ' · ' : ''}Not saved yet · ${esc(agoText(d.at))}</small></span><span class="btn small primary" aria-hidden="true">Carry on</span></a>`;
  };
  return `<div class="carry-on drafts"><span class="muted">Carry on where you left off</span>${row(list[0])}
    ${list.length > 1 ? `<details><summary>${plural(list.length - 1, 'other unfinished record')}</summary>${list.slice(1).map(row).join('')}</details>` : ''}</div>`;
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

async function saveBackup(project, includePhotos = true) {
  const safe = project.siteCode.replace(/[^\w-]+/g, '_');
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  let left = 0;
  download(`${safe}_backup_${stamp}.json`, await projectBackup(project, { includePhotos, leftOut: (n) => { left = n; } }), 'application/json');
  pref.set(`backup:${project.id}`, new Date().toISOString());
  if (left) await ask('Backup saved, without some photos', { body: `${left} photogrammetry photo${left === 1 ? ' hasn’t' : 's haven’t'} uploaded yet and ${left === 1 ? 'is' : 'are'} too big for the backup file. Keep the originals, and leave the app open on Wi-Fi until they’ve gone.`, ok: 'OK', cancel: 'Close' });
  toast('Backup saved: keep the file somewhere safe (not just this phone)');
}

// Records: one big tile per register, with its count and a quick "+ New"
function renderTiles($el, project, counts, records = [], unfinished = []) {
  const pid = project.id;
  const bk = backupState(project, records);
  let snoozed = false;
  try { snoozed = sessionStorage.getItem(`fw:nobackup:${pid}`) === '1'; } catch {}
  const nudge = bk.nudge && !snoozed ? `
    <div class="panel warn backup-nudge" id="backup-nudge">
      <p><strong>Time for a backup.</strong> ${bk.last ? `Last backup: ${esc(whenText(bk.last))}. ${plural(bk.changed, 'record')} new or changed since.` : `This project hasn’t been backed up on this phone yet (${plural(bk.changed, 'record')}).`}</p>
      <div class="row wrap"><button class="btn primary" id="nudge-backup">Full backup now</button><button class="btn" id="nudge-later">Later</button></div>
    </div>` : '';
  $el.innerHTML = `${nudge}
    <div class="project-head">
      <div><strong>${esc(project.name)}</strong><small>${esc([project.ngr, project.projectType].filter(Boolean).join(' · '))}</small></div>
      <a class="btn" href="#/project/${pid}">Edit</a>
    </div>
    <div id="reading-slot"></div>
    <div id="kit-slot"></div>
    ${canSee('walk') ? walkPanel(project) : ''}
    ${monuments.applies(project) ? '<div id="sm-slot"></div>' : ''}
    ${draftsHTML(unfinished)}
    ${carryOn()}
    ${tiles(Object.entries(TYPES).filter(([t, d]) => !d.group && canSee(t)))}
    ${Object.entries(TYPES).some(([t, d]) => d.group === 'custom' && canSee(t)) ? `<h2 class="sect-title">Custom forms</h2>
    ${tiles(Object.entries(TYPES).filter(([t, d]) => d.group === 'custom' && canSee(t)))}` : ''}
    <h2 class="sect-title">Site diary &amp; staff</h2>
    ${tiles(Object.entries(TYPES).filter(([t, d]) => d.group === 'site' && canSee(t)))}
`;
  // Where you left off: the record last edited on this phone, and a new one of the same kind
  function carryOn() {
    const last = records.filter((r) => !r.deleted && TYPES[r.type] && canSee(r.type) && r.type !== 'walk')
      .sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')))[0];
    if (!last) return '';
    const d = TYPES[last.type];
    const sum = d.summary?.(last);
    return `<div class="carry-on">
      <span class="muted">Last saved</span>
      <a class="carry-last" href="#/p/${pid}/${last.type}/${last.id}"><strong>${esc(recName(last.type, last))}</strong>${sum ? ` <span class="muted">· ${esc(sum)}</span>` : ''}</a>
      ${d.noNew ? '' : `<a class="btn small primary" href="#/p/${pid}/${last.type}/new">＋ New ${esc(lowerLabel(d.label))}</a>`}
    </div>`;
  }
  function tiles(list) { return tilesHTML(pid, counts, list); }
  readingCard(pid).then((html) => { const slot = $el.querySelector('#reading-slot'); if (slot) slot.innerHTML = html; }).catch(() => {});
  kitCard(pid).then((html) => { const slot = $el.querySelector('#kit-slot'); if (slot) slot.innerHTML = html; }).catch(() => {});
  attachWalkPanel($el, project);
  if (monuments.applies(project)) {
    monuments.panelHTML(project).then((html) => {
      const slot = $el.querySelector('#sm-slot');
      if (!slot) return;
      slot.innerHTML = html;
      monuments.attachPanel(slot, project, toast, () => route({ keepScroll: true }));
    }).catch(() => {});
  }
  if (nudge) {
    document.getElementById('nudge-backup').onclick = async () => { await saveBackup(project); document.getElementById('backup-nudge')?.remove(); };
    document.getElementById('nudge-later').onclick = () => {
      try { sessionStorage.setItem(`fw:nobackup:${pid}`, '1'); } catch {}
      document.getElementById('backup-nudge')?.remove();
    };
  }
}

// One big tile per register, with its count and a quick "+ New"
function tilesHTML(pid, counts, list) {
  return `<ul class="tiles">${list.map(([t, d]) => `
    <li class="tile${counts[t] ? '' : ' zero'}">
      <a class="tile-main" href="#/p/${pid}/${t}"><span class="tile-n">${counts[t]}</span><span class="tile-l">${esc(d.plural)}</span></a>
      ${d.noNew ? '' : `<a class="tile-add" href="#/p/${pid}/${t}/new" aria-label="New ${esc(lowerLabel(d.label))}">＋</a>`}
    </li>`).join('')}
  </ul>`;
}

/** Health and safety forms this user can see (none: no H&S tab). */
const hasSafety = () => Object.entries(TYPES).some(([t, d]) => d.group === 'safety' && canSee(t));

// The H&S tab (bottom bar): the H&S forms and the project's H&S summary
function renderSafety($el, project, counts, records = []) {
  const pid = project.id;
  $el.innerHTML = `
    <div class="project-head">
      <div><strong>Health &amp; safety</strong><small>${esc([project.name, project.siteCode].filter(Boolean).join(' · '))}</small></div>
    </div>
    ${tilesHTML(pid, counts, Object.entries(TYPES).filter(([t, d]) => d.group === 'safety' && canSee(t)))}
    <details class="panel wx-panel" open><summary>Weather at the site</summary>
      <div id="wx"></div>
      <button type="button" class="btn small" id="wx-refresh">Refresh the forecast</button>
    </details>
    <details class="panel hs-panel" open><summary>H&amp;S summary for this project</summary>
      ${safetySummaryHTML(records, { href: (t) => (canSee(t) ? `#/p/${pid}/${t}` : null), staffHidden: !canSee('staff') })}
      ${cloud.enabled && !isSupervisor() ? '<p class="muted small">Incidents reported by others, and the staff log, are seen by supervisors only.</p>' : ''}
    </details>`;
  const $wx = $el.querySelector('#wx');
  showWeather($wx, project, records);
  $el.querySelector('#wx-refresh').onclick = async (e) => {
    e.target.disabled = true;
    await showWeather($wx, project, records, { force: true });
    e.target.disabled = false;
  };
}

// More: project settings, sun mode, team and the exports
function renderMore($el, project, counts, records = []) {
  // Three short pages instead of one long one: everyday jobs first, settings out of the way
  const tabs = [['backup', 'save', 'Backup'], ['setup', 'settings', 'Setup'], ['display', 'palette', 'Display']];
  let cur = pref.get('moreTab', 'backup');
  if (!tabs.some(([k]) => k === cur)) cur = 'backup';
  $el.innerHTML = `
    <div class="subtabs" role="tablist" aria-label="More">${tabs.map(([k, i, l]) =>
      `<button type="button" role="tab" data-more="${k}" aria-selected="${k === cur}">${icon(i)} ${l}</button>`).join('')}</div>

    <section data-pane="backup">
      <div id="export"></div>
    </section>

    <section data-pane="setup">
      <div class="panel more-list">
        <a class="btn" href="#/project/${project.id}">${icon('pencil')} Edit project details</a>
        ${cloud.enabled ? `<a class="btn" href="#/team">${icon('users')} Team &amp; account</a>` : ''}
        ${cloud.enabled ? `<a class="btn" href="webgis.html#p=${encodeURIComponent(project.id)}" target="_blank" rel="noopener">${icon('monitor')} Web map (desktop): this project for the office and clients</a>` : ''}
        <a class="btn" href="machine-readable.html" target="_blank" rel="noopener">${icon('link')} How OpenTrowel records are machine-readable</a>
        <a class="btn" href="#/">${icon('home')} All projects</a>
      </div>
      ${isSupervisor() ? `<h2 class="sect-title">${icon('pin')} Survey check</h2>
      <div class="panel" id="survey-check"></div>` : ''}
      <h2 class="sect-title">${icon('hash')} Number blocks</h2>
      <div class="panel" id="blocks"></div>
      <h2 class="sect-title">${icon('clipboard')} Custom forms</h2>
      <div class="panel" id="custom-forms"></div>
    </section>

    <section data-pane="display">
      <h2 class="sect-title">${icon('settings')} Make it work for me</h2>
      <p class="muted">Change whatever helps, and leave the rest. This phone only.</p>
      <div class="panel more-list" id="comfort-panel">
        <div id="comfort"></div>
        <label class="field check sun-switch"><input type="checkbox" id="sun-mode" ${sunMode() ? 'checked' : ''}> <span>${icon('sun')} Sun mode: extra contrast for bright light</span></label>
        <div class="field"><label for="cvd-mode">${icon('eye')} Colour vision</label>
          <select id="cvd-mode">
            ${[['', 'Standard colours'], ['rg', 'Red–green colour blind (deuteranopia / protanopia)'], ['by', 'Blue–yellow colour blind (tritanopia)']]
              .map(([v, l]) => `<option value="${v}"${cvdMode() === v ? ' selected' : ''}>${l}</option>`).join('')}
          </select>
          <small class="muted">Safer colours for warnings and the Site plan, with shapes and line patterns so colour isn’t the only clue.</small></div>
        <div class="row wrap"><button type="button" class="btn small" id="comfort-reset">Back to standard for all of these</button></div>
      </div>
      <h2 class="sect-title">${icon('map')} Maps</h2>
      <div class="panel more-list">
        <label class="field check"><input type="checkbox" id="osm-base" ${basemapOn() ? 'checked' : ''}> <span>${icon('map')} OpenStreetMap background on the maps</span>
          <small class="muted">Streets, fields and buildings under the Site plan and trench maps. Needs signal; map data © OpenStreetMap contributors. This phone only.</small></label>
      </div>
      <h2 class="sect-title">${icon('palette')} App colours</h2>
      <div class="panel" id="colours"></div>
    </section>
    <p class="muted copyright">OpenTrowel · © 2026 Ben Turner · Free software under the <a href="https://www.gnu.org/licenses/gpl-3.0.html" target="_blank" rel="noopener">GNU GPL v3</a> or later · <a href="https://github.com/BenTurner9007/Fieldworker-Recording" target="_blank" rel="noopener">Source code</a></p>`;
  const show = (k) => {
    cur = k; pref.set('moreTab', k);
    $el.querySelectorAll('[data-more]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.more === k)));
    $el.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== k; });
  };
  $el.querySelectorAll('[data-more]').forEach((b) => (b.onclick = () => show(b.dataset.more)));
  show(cur);
  const $comfort = document.getElementById('comfort');
  renderComfort($comfort);
  document.getElementById('comfort-reset').onclick = async () => {
    if (!(await ask('Back to the standard look?', { body: 'This puts every setting in this panel back, including sun mode and colour vision. Your app colours stay.', ok: 'Back to standard' }))) return;
    setComfort(Object.fromEntries(SETTINGS.map((x) => [x.key, ''])));
    if (sunMode()) setSunMode(false);
    if (cvdMode()) setCvdMode('');
    document.getElementById('sun-mode').checked = false;
    document.getElementById('cvd-mode').value = '';
    renderComfort($comfort);
    toast('Standard look');
  };
  document.getElementById('sun-mode').onchange = (e) => setSunMode(e.target.checked);
  document.getElementById('cvd-mode').onchange = (e) => setCvdMode(e.target.value);
  document.getElementById('osm-base').onchange = (e) => { setBasemap(e.target.checked); toast(e.target.checked ? 'Map background on' : 'Map background off'); };
  renderColours(document.getElementById('colours'));
  renderBlocks(document.getElementById('blocks'), project);
  renderFormsPanel(document.getElementById('custom-forms'), project, counts);
  if (isSupervisor()) renderSurveyCheck(document.getElementById('survey-check'), project, records);
  renderExport(document.getElementById('export'), project, counts, records);
  // The daily backup is the most important thing on this page: put it first
  const $bk = document.getElementById('backup-panel');
  $bk?.parentElement.prepend($bk);
}

// Two numbers one keystroke apart (one digit wrong, missing, extra, or two swapped): a likely typo
// Short numbers (SF7 / SF8) are always one slip apart, so only numbers of 3+ characters count.
function oneSlip(a, b) {
  if (a === b || Math.max(a.length, b.length) < 3) return false;
  if (a.length === b.length) {
    const d = [...a].map((c, i) => (c !== b[i] ? i : -1)).filter((i) => i >= 0);
    return d.length === 1 || (d.length === 2 && d[1] === d[0] + 1 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]]);
  }
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  if (l.length - s.length !== 1) return false;
  for (let i = 0; i < l.length; i++) if (l.slice(0, i) + l.slice(i + 1) === s) return true;
  return false;
}

/**
 * Supervisors' survey check (More tab): which app records aren't on the survey yet, and which
 * numbers on the survey have no app record (often a typo), with a likely match for each.
 */
async function renderSurveyCheck($el, project, records) {
  if (!project.siteCode) { $el.innerHTML = '<p class="muted">Give the project a site code to check it against the survey.</p>'; return; }
  const cache = await db.get('layers', project.siteCode);
  const res = surveyCheck(records, cache);
  if (!res || !res.types.length) {
    $el.innerHTML = `<p class="muted">No survey layers on this phone yet. Open the <a href="#/p/${project.id}/plan">Site plan</a> with signal and tap <strong>↻ Update layers</strong>, then come back.</p>`;
    return;
  }
  const pid = project.id;
  const recLabel = (type, r) => (TYPES[type].noNumber ? `${TYPES[type].label}: ${recName(type, r)}` : `${TYPES[type].label} ${TYPES[type].prefix}${r.number}`);
  const unlinked = res.types.flatMap((t) => t.unlinked.map((r) => ({ type: t.type, r })))
    .sort((a, b) => a.type.localeCompare(b.type) || numericSort(a.r.number, b.r.number));
  const orphans = [...res.orphans].sort((a, b) => a.type.localeCompare(b.type) || numericSort(a.number, b.number));
  // likely matches between the two lists, same record type, one slip apart
  const matchFor = (type, n, list) => list.filter((x) => x.type === type && oneSlip(n, x.n)).map((x) => x.label);
  const orphanNs = orphans.map((o) => ({ type: o.type, n: o.key, label: `${TYPES[o.type].prefix}${o.number} on ${[...new Set(o.shapes.map((s) => layerLabel(s.layer)))].join(', ')}` }));
  const unlinkedNs = unlinked.map(({ type, r }) => ({ type, n: surveyKey(type, r), label: recLabel(type, r) }));
  const rowsU = unlinked.map(({ type, r }) => ({ type, r, match: matchFor(type, surveyKey(type, r), orphanNs) }));
  const rowsO = orphans.map((o) => ({ ...o, match: matchFor(o.type, o.key, unlinkedNs) }));
  const by = (o) => [...new Set(o.shapes.map((s) => s.props.edited_by).filter(Boolean))].join(', ');

  $el.innerHTML = `
    <p>How the app’s records line up with the survey. Site plan on this phone updated ${esc(whenText(cache.fetched))}.</p>
    <div class="table-wrap"><table class="check-table">
      <thead><tr><th scope="col">Records</th><th scope="col">On the survey</th><th scope="col">Not yet</th><th scope="col">Layers checked</th></tr></thead>
      <tbody>${res.types.map((t) => `<tr><th scope="row">${esc(TYPES[t.type].plural)}</th><td>${t.linked} of ${t.total}</td>
        <td>${t.unlinked.length ? `<strong>${t.unlinked.length}</strong>` : '0'}</td><td>${esc(t.layers.map(layerLabel).join(', '))}</td></tr>`).join('')}</tbody>
    </table></div>

    <h3>Records not on the survey (${rowsU.length})</h3>
    ${rowsU.length ? `<p class="muted">Usually just not surveyed yet. A <em>possible match</em> is a number on the survey one keystroke away, so one of the two may be a typo.</p>
    <div class="table-wrap"><table class="check-table">
      <thead><tr><th scope="col">Record</th><th scope="col">What it is</th><th scope="col">Recorded</th><th scope="col">Possible match on the survey</th></tr></thead>
      <tbody>${rowsU.map(({ type, r, match }) => `<tr><th scope="row"><a href="#/p/${pid}/${type}/${r.id}">${esc(recLabel(type, r))}</a></th>
        <td>${esc(TYPES[type].summary(r) || '')}</td><td>${esc([r.recorder, r.date ? niceDate(r.date) : ''].filter(Boolean).join(', '))}</td>
        <td>${match.length ? `<span class="warn-text">${esc(match.join('; '))}</span>` : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody>
    </table></div>` : '<p class="muted">Every record is on the survey.</p>'}

    <h3>On the survey, but no app record (${rowsO.length})</h3>
    ${rowsO.length ? `<p class="muted">A number on a surveyed shape that no app record has. Either the record hasn’t been made yet (the Site plan’s <strong>＋ Create</strong> button makes it), or the number went in differently on the survey.</p>
    <div class="table-wrap"><table class="check-table">
      <thead><tr><th scope="col">Number on the survey</th><th scope="col">Layer</th><th scope="col">Surveyed / edited by</th><th scope="col">Possible match in the app</th></tr></thead>
      <tbody>${rowsO.map((o) => `<tr><th scope="row">${esc(TYPES[o.type].label)} ${esc(TYPES[o.type].prefix + o.number)}</th>
        <td>${esc([...new Set(o.shapes.map((s) => layerLabel(s.layer)))].join(', '))}${o.shapes.length > 1 ? ` (${o.shapes.length} shapes)` : ''}</td>
        <td>${esc(by(o)) || '<span class="muted">—</span>'}</td>
        <td>${o.match.length ? `<span class="warn-text">${esc(o.match.join('; '))}</span>` : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody>
    </table></div>` : '<p class="muted">Every numbered shape has an app record.</p>'}
    ${rowsU.length || rowsO.length ? '<button type="button" class="btn small" id="survey-csv">Download as CSV</button>' : ''}`;

  const btn = document.getElementById('survey-csv');
  if (btn) btn.onclick = () => {
    const lines = ['problem,record_type,number,detail,recorded_or_edited_by,date,layers,possible_match'];
    for (const { type, r, match } of rowsU) lines.push(['Not on the survey', TYPES[type].label, TYPES[type].prefix + r.number, TYPES[type].summary(r) || '', r.recorder || '', r.date || '',
      res.types.find((t) => t.type === type).layers.join('; '), match.join('; ')].map(csvCell).join(','));
    for (const o of rowsO) lines.push(['No app record', TYPES[o.type].label, TYPES[o.type].prefix + o.number, `${o.shapes.length} shape(s)`, by(o), '',
      [...new Set(o.shapes.map((s) => s.layer))].join('; '), o.match.join('; ')].map(csvCell).join(','));
    download(`${String(project.siteCode).replace(/[^A-Za-z0-9_-]+/g, '_')}_survey_check.csv`, '\ufeff' + lines.join('\r\n'), 'text/csv');
  };
}

// Number blocks: issue each person a range of register numbers (like handing a
// supervisor a block of the paper register), so phones offline never clash.
async function renderBlocks($el, project) {
  // Every numbered register except photos (the camera numbers those)
  const numbered = Object.entries(TYPES).filter(([, d]) => !d.noNumber && d.blockSize !== 0);
  const records = Object.fromEntries(await Promise.all(numbered.map(async ([t]) => [t, await takenIn(project.id, t)])));
  const team = cloud.enabled ? await sync.listTeam().catch(() => []) : [];
  const people = [...new Set([...team.map((m) => m.initials), me(), ...Object.values(records).flat().map((r) => r.recorder)]
    .map((x) => String(x || '').trim().toUpperCase()).filter(Boolean))].sort();
  const all = project.blocks || [];
  const typeSel = pref.get('block-type') || '*';
  $el.innerHTML = `
    <p class="muted">Give each person a block of numbers before they go out. Their phone then numbers new records from their own block,
      so two people working offline can’t use the same number. Everyone gets the blocks when they next sync.</p>
    ${numbered.filter(([t]) => blocks.blocksFor(project, t).length).map(([t, d]) => `
      <h3 class="blocks-h">${esc(d.plural)}</h3>
      <ul class="blocks">${blocks.blocksFor(project, t).map((b) => {
        const used = blocks.usedIn(b, records[t]);
        return `<li><strong>${esc(b.who)}</strong> <span>${esc(d.prefix + b.from)}–${esc(d.prefix + b.to)}</span>
          <span class="muted">${used} of ${b.to - b.from + 1} used</span>${blocks.sameWho(b.who, me()) ? ' <span class="tag">you</span>' : ''}
          <button type="button" class="x" data-del="${esc(b.id)}" aria-label="Remove block">✕</button></li>`;
      }).join('')}</ul>`).join('') || '<p class="muted"><em>No blocks issued yet: numbers just follow on from the highest used.</em></p>'}
    <div class="grid block-form">
      <div class="field"><label for="blk-type">Register</label><select id="blk-type">
        <option value="*"${typeSel === '*' ? ' selected' : ''}>All registers (not photos)</option>
        ${numbered.map(([t, d]) => `<option value="${t}"${t === typeSel ? ' selected' : ''}>${esc(d.plural)} only</option>`).join('')}</select></div>
      <div class="field"><label for="blk-who">Issued to (initials)</label><input id="blk-who" list="blk-people" autocomplete="off" autocapitalize="characters">
        <datalist id="blk-people">${people.map((x) => `<option value="${esc(x)}">`).join('')}</datalist></div>
      <div class="field one"><label for="blk-size">Block size</label><select id="blk-size">${[10, 20, 25, 50, 100, 200].map((n) => `<option>${n}</option>`).join('')}</select></div>
      <div class="field num one"><label for="blk-from">From</label><input id="blk-from" type="number" inputmode="numeric"></div>
      <div class="field num one"><label for="blk-to">To</label><input id="blk-to" type="number" inputmode="numeric"></div>
      <div class="field wide many"><span class="muted">Issues the next free block in each register:</span><ul class="blk-plan" id="blk-plan"></ul></div>
    </div>
    <button type="button" class="btn primary" id="blk-add">Issue block</button>`;

  const $ = (id) => document.getElementById(id);
  // All registers: the next free block of each register's usual size
  const plan = () => numbered.map(([t, d]) => ({ t, d, ...blocks.suggestRange(project, t, records[t], d.blockSize || 20, d.startNumber) }));
  const suggest = (sizeToo) => {
    const t = $('blk-type').value, many = t === '*';
    $el.querySelectorAll('.block-form .one').forEach((x) => (x.hidden = many));
    $el.querySelector('.block-form .many').hidden = !many;
    if (many) {
      $('blk-plan').innerHTML = plan().map(({ d, from, to }) => `<li><strong>${esc(d.plural)}</strong> ${esc(d.prefix + from)}–${esc(d.prefix + to)}</li>`).join('');
      return;
    }
    if (sizeToo) $('blk-size').value = String(TYPES[t].blockSize || 20);
    const r = blocks.suggestRange(project, t, records[t], Number($('blk-size').value), TYPES[t].startNumber);
    $('blk-from').value = r.from; $('blk-to').value = r.to;
  };
  $('blk-type').onchange = () => { pref.set('block-type', $('blk-type').value); suggest(true); };
  $('blk-size').onchange = () => suggest();
  $('blk-from').oninput = () => { const f = Number($('blk-from').value); if (f) $('blk-to').value = f + Number($('blk-size').value) - 1; };
  suggest(true);

  const saveBlocks = async (list, msg) => {
    project.blocks = list;
    await db.save('projects', project);
    sync.syncSoon();
    toast(msg);
    renderBlocks($el, project);
  };
  $('blk-add').onclick = async () => {
    const t = $('blk-type').value, d = TYPES[t];
    const who = $('blk-who').value.trim().toUpperCase();
    if (t === '*') {
      if (!who) { toast('Who are the blocks for? (initials)', 'err'); return $('blk-who').focus(); }
      const p = plan();
      if (!confirm(`Issue ${who} a block in every register?\n\n${p.map(({ d: x, from, to }) => `${x.plural}: ${x.prefix}${from}–${x.prefix}${to}`).join('\n')}`)) return;
      return saveBlocks([...all, ...p.map(({ t: x, from, to }) => ({ id: uid(), type: x, from, to, who, issued: today() }))], `${p.length} blocks issued to ${who}`);
    }
    const from = parseInt($('blk-from').value, 10), to = parseInt($('blk-to').value, 10);
    if (!who) { toast('Who is the block for? (initials)', 'err'); return $('blk-who').focus(); }
    if (!(from > 0) || !(to >= from)) { toast('Check the From and To numbers', 'err'); return $('blk-from').focus(); }
    const clash = blocks.overlaps(project, t, from, to);
    if (clash.length) return toast(`Overlaps ${clash.map((b) => `${b.who} ${b.from}–${b.to}`).join(', ')}`, 'err');
    const taken = records[t].filter((r) => { const n = parseInt(bareNo(r.number), 10); return n >= from && n <= to; }).length;
    if (taken && !confirm(`${taken} ${d.plural.toLowerCase()} in ${from}–${to} already exist. ${who}’s phone will skip those numbers.\n\nIssue the block anyway?`)) return;
    await saveBlocks([...all, { id: uid(), type: t, from, to, who, issued: today() }], `${d.plural} ${d.prefix}${from}–${d.prefix}${to} issued to ${who}`);
  };
  $el.querySelectorAll('[data-del]').forEach((btn) => (btn.onclick = async () => {
    const b = all.find((x) => x.id === btn.dataset.del);
    if (!b || !confirm(`Remove ${b.who}’s ${lowerLabel(TYPES[b.type].label)} block ${b.from}–${b.to}?\n\nRecords already numbered keep their numbers.`)) return;
    await saveBlocks(all.filter((x) => x.id !== b.id), 'Block removed');
  }));
}

applyComfort();

// Sun mode: high contrast for bright daylight, remembered on this phone
const sunMode = () => pref.get('sun') === '1';
function setSunMode(on) {
  pref.set('sun', on ? '1' : '0');
  document.documentElement.toggleAttribute('data-sun', on);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', headColour());
  toast(on ? 'Sun mode on' : 'Sun mode off');
}
if (sunMode()) {
  document.documentElement.setAttribute('data-sun', '');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', headColour());
}

// Colour vision mode: '' (standard), 'rg' (red–green) or 'by' (blue–yellow), remembered on this phone
const cvdMode = () => pref.get('cvd') || '';
function setCvdMode(v) {
  pref.set('cvd', v);
  if (v) document.documentElement.dataset.cvd = v; else delete document.documentElement.dataset.cvd;
  toast(v ? 'Colourblind colours on' : 'Standard colours');
}
if (cvdMode()) document.documentElement.dataset.cvd = cvdMode();

// What the Site plan needs from the app (also used by the plan inside a trench form)
function planCtx(project, all, extra = {}) {
  const pid = project.id;
  return {
    project, records: all, cloud: cloud.enabled && !!cloud.user,
    href: (t, id) => `#/p/${pid}/${t}/${id}`,
    toast,
    canAdd: (t) => canSee(t) && !TYPES[t].noNew,
    // A position placed by hand on the plan (boreholes, hazards): kept in the change history like any edit
    moveRecord: async (rec, loc, extra = {}) => {
      const before = structuredClone(rec);
      rec.location = loc;
      Object.assign(rec, extra); // a hazard's drawn line or area
      logChanges(rec.type, before, rec, editor());
      await db.save('records', rec);
      sync.syncSoon();
      return true;
    },
    // Create a missing app record for a number typed or found on a QGIS shape,
    // filling in what the shape already knows (trench, intervention, feature, context…)
    createRecord: async (type, n, props = {}, from = '') => {
      // Bulk finds have no number of their own: just the next internal one
      if (TYPES[type].noNumber) n = Math.max(0, ...all.filter((r) => r.type === type).map((r) => parseInt(r.number, 10) || 0)) + 1;
      const num = String(n).trim().replace(/^[[(]\s*|\s*[\])]$/g, '').replace(/^[A-Za-z]+\s*/, '');
      const rec = {
        id: uid(), projectId: pid, type, number: /^\d+$/.test(num) ? Number(num) : num,
        recorder: pref.get('recorder') || cloud.member?.initials || '', date: today(), relationships: [],
        notes: `Created from the site plan${from ? ` (${from})` : ''}`,
      };
      Object.assign(rec, shapeFields(type, props));
      if (IVN_FROM[type]) setIvn(rec, all.filter((r) => r.type === 'context'));
      await db.save('records', rec);
      all.push(rec);
      sync.syncSoon();
      return rec;
    },
    // A shape's attributes were edited: copy the changes into its app record
    updateRecord: async (rec, fields) => {
      const changed = Object.keys(fields).filter((k) => String(rec[k] ?? '') !== String(fields[k] ?? ''));
      if (!changed.length) return false;
      const was = { ...rec };
      for (const k of changed) { if (fields[k] === '') delete rec[k]; else rec[k] = fields[k]; }
      if (IVN_FROM[rec.type]) setIvn(rec, all.filter((r) => r.type === 'context'));
      await db.save('records', rec);
      if (rec.type === 'context') await ivnFollows(pid, was, rec);
      sync.syncSoon();
      return true;
    },
    ...extra,
  };
}

function renderList($el, project, type, records) {
  const def = TYPES[type];
  // Two people on different phones can give out the same number while offline.
  // (Bulk finds have no number: a repeat is the same context and finds type twice.)
  // Diary entries can repeat (several people, several times a day): no duplicate check
  const noDupes = def.noNumber && !def.uniqueKey && type !== 'bulk';
  const key = (r) => (noDupes ? r.id : def.uniqueKey ? recName(type, { ...r, number: /^\d+$/.test(String(r.number).trim()) ? Number(r.number) : r.number }) : def.noNumber ? recName(type, r) : r.number);
  if (def.runField) records = [...records].sort((a, b) => String(a[def.runField] ?? '').localeCompare(String(b[def.runField] ?? ''), undefined, { numeric: true }) || numericSort(a.number, b.number));
  if (def.sort) records = [...records].sort(def.sort);
  else if (def.noNumber) records = [...records].sort((a, b) => numericSort(bareNo(a.context), bareNo(b.context)) || String(a.material).localeCompare(String(b.material)));
  const seen = {};
  for (const r of records) seen[key(r)] = (seen[key(r)] || 0) + 1;
  const dupes = Object.keys(seen).filter((n) => seen[n] > 1);
  // Records still missing things worth recording (the form's own "second look" checks)
  const todo = new Map(records.map((r) => [r.id, checkList(type, r)]).filter(([, l]) => l.length));
  $el.innerHTML = `
    ${dupes.length ? (def.noNumber || def.uniqueKey ? `<div class="panel warn"><h3>Recorded twice</h3>
      <p>${dupes.map((n) => `<strong>${esc(n)}</strong>`).join(', ')} ${dupes.length === 1 ? 'has' : 'have'} more than one entry
      (probably from two phones while offline). ${type === 'bulk' ? 'Combine the counts and weights into one' : 'Combine them into one'} and delete the other.</p></div>`
      : `<div class="panel warn"><h3>Duplicate numbers</h3>
      <p>${dupes.map((n) => `<strong>${esc(def.prefix + n)}</strong>`).join(', ')} ${dupes.length === 1 ? 'has' : 'have'} been used more than once
      (probably on two phones while offline). Open each one and renumber one of them.</p></div>`) : ''}
    <div class="row">
      ${def.noNew ? '' : `<a class="btn primary" href="#/p/${project.id}/${type}/new">+ New ${lowerLabel(def.label)}</a>`}
      <input type="search" id="q" placeholder="Search ${def.plural.toLowerCase()}…" aria-label="Search">
    </div>
    ${records.length ? '' : `<div class="empty"><p>No ${def.plural.toLowerCase()} recorded yet.</p></div>`}
    ${todo.size ? `<div class="row wrap list-filter"><button type="button" class="btn small" id="todo-only" aria-pressed="false">
      <span class="todo" aria-hidden="true">●</span> ${plural(todo.size, lowerLabel(def.label))} to finish</button></div>` : ''}
    <ul class="list" id="list">
      ${records.map((r) => `
        <li data-id="${r.id}" data-search="${esc(JSON.stringify(r).toLowerCase())}">
          <a href="#/p/${project.id}/${type}/${r.id}"${seen[key(r)] > 1 ? ' class="dupe"' : ''}>
            <span class="num">${esc(recName(type, r))}</span>
            <span class="sum">${esc(def.summary(r) || '—')}${cloud.enabled && r.recorder ? ` <small>· ${esc(r.recorder)}</small>` : ''}</span>
            ${todo.has(r.id) ? `<span class="todo" title="${esc(todo.get(r.id).map((x) => x.text).join('; '))}" aria-hidden="true">●</span>
              <span class="todo-what">To finish: ${esc(todo.get(r.id).map((x) => x.short).join(', '))}</span>` : ''}
            ${cloud.enabled && r.dirty ? '<span class="pending" title="Not uploaded yet" aria-label="Not uploaded yet">↑</span>' : ''}
          </a>
        </li>`).join('')}
    </ul>`;
  let todoOnly = false;
  const filter = () => {
    const q = document.getElementById('q').value.toLowerCase().trim();
    for (const li of document.querySelectorAll('#list li')) li.hidden = (q && !li.dataset.search.includes(q)) || (todoOnly && !todo.has(li.dataset.id));
  };
  document.getElementById('q').oninput = filter;
  const $todo = document.getElementById('todo-only');
  if ($todo) $todo.onclick = () => { todoOnly = !todoOnly; $todo.setAttribute('aria-pressed', String(todoOnly)); filter(); };
  if (type === 'borehole' && records.length) depositModels($el, project, records).then(() => unitMatching($el, project, records));
  if (type === 'sheet' && records.length) sheetDrawings($el, project, records);
  if (type === 'testpit' && records.length) { testPitSummary($el, project, records); testPitModels($el, project, records); }
}

/** The Drawing sheets register: the drawings on each sheet, under its line (and found by the search box). */
async function sheetDrawings($el, project, records) {
  const drawings = await db.records(project.id, 'drawing');
  for (const r of records) {
    const on = drawings.filter((d) => bareNo(d.sheet) === bareNo(r.number)).sort((a, b) => numericSort(a.number, b.number)).map((d) => recName('drawing', d));
    const $li = $el.querySelector(`#list li[data-id="${CSS.escape(r.id)}"]`);
    if (!$li) continue;
    $li.querySelector('.sum').insertAdjacentHTML('beforeend', ` <small>· ${on.length ? esc(on.join(', ')) : 'no drawings yet'}</small>`);
    $li.dataset.search += ` ${on.join(' ').toLowerCase()}`;
  }
}

/** The Test pits register: sections between the pits along transects (a deposit model) and a 3D fence diagram (js/boreholes.js). */
async function testPitModels($el, project, records) {
  const $p = document.createElement('details');
  $p.className = 'panel dm-panel tp-models';
  $p.innerHTML = '<summary><h3>Sections &amp; fence diagram</h3></summary><div class="dm-body"></div>';
  ($el.querySelector('.tp-summary') || $el.querySelector('.row'))?.after($p);
  let started = false; // drawn when first opened: it needs the panel's width
  const start = async () => {
    if (started || !$p.open) return;
    started = true;
    const { columns, depthOnly } = tp.columnsOf(records);
    bh.depositModelPanel($p.querySelector('.dm-body'), {
      records, columns, depthOnly, noun: tp.NOUN, modes: ['section', 'fence'],
      cache: project.siteCode ? await db.get('layers', project.siteCode) : null, name: project.siteCode,
      open: (id) => { try { sessionStorage.setItem('fw:back', location.hash); } catch {} location.hash = `#/p/${project.id}/testpit/${id}`; },
      download: (name, svg) => download(name, svg, 'image/svg+xml'),
      saveTransect: project.siteCode ? (action, d) => sync.boreholeTransect(project, action, d) : null,
    });
  };
  $p.addEventListener('toggle', start);
}

/** The Test pits register: every pit's depth, natural and finds counts, with the totals and a CSV of finds by layer. */
function testPitSummary($el, project, records) {
  const html = tp.summaryHTML(records);
  if (!html) return;
  const $p = document.createElement('div');
  $p.innerHTML = html;
  $el.querySelector('.row')?.after($p.firstElementChild);
  const $s = $el.querySelector('.tp-summary');
  $s.addEventListener('click', (e) => {
    const a = e.target.closest('[data-open]');
    if (a) { e.preventDefault(); try { sessionStorage.setItem('fw:back', location.hash); } catch {} location.hash = `#/p/${project.id}/testpit/${a.dataset.open}`; }
    if (e.target.closest('[data-tp-labels]')) {
      const w = window.open('', '_blank');
      if (!w) { toast('Allow pop-ups to print the labels'); return; }
      w.document.write(tp.labelsPrintHTML(records, project.siteCode || '')); w.document.close();
      w.document.querySelector('.print')?.addEventListener('click', () => w.print());
    }
    if (e.target.closest('[data-tp-csv]')) download(`${project.siteCode || 'site'}-test-pit-finds.csv`, tp.layersCSV(records, project.siteCode || ''), 'text/csv');
  });
}

/** The Boreholes register: a deposit model along each transect drawn in the borehole_transects layer. */
async function depositModels($el, project, records) {
  const $p = document.createElement('details');
  $p.className = 'panel dm-panel';
  $p.open = true;
  $p.innerHTML = '<summary><h3>Deposit models</h3></summary><div class="dm-body"></div>';
  $el.querySelector('.row')?.after($p);
  bh.depositModelPanel($p.querySelector('.dm-body'), {
    records, cache: project.siteCode ? await db.get('layers', project.siteCode) : null, name: project.siteCode,
    open: (id) => { try { sessionStorage.setItem('fw:back', location.hash); } catch {} location.hash = `#/p/${project.id}/borehole/${id}`; },
    download: (name, svg) => download(name, svg, 'image/svg+xml'),
    // transects drawn on the plan go straight into the borehole_transects layer (needs signal)
    saveTransect: project.siteCode ? (action, d) => sync.boreholeTransect(project, action, d) : null,
  });
}

/** The Boreholes register: context numbers, and suggested matches of units between boreholes (js/unitmatch.js). */
async function unitMatching($el, project, records) {
  const $p = document.createElement('details');
  $p.className = 'panel um-panel';
  $p.innerHTML = '<summary><h3>Matching units across boreholes</h3></summary><div class="um-body"></div>';
  ($el.querySelector('.dm-panel') || $el.querySelector('.row'))?.after($p);
  const cache = project.siteCode ? await db.get('layers', project.siteCode) : null;
  const panel = matchPanel($p.querySelector('.um-body'), {
    records, cache, storeKey: `fw:bh-notsame:${project.id}`,
    open: (id) => { try { sessionStorage.setItem('fw:back', location.hash); } catch {} location.hash = `#/p/${project.id}/borehole/${id}`; },
    // write the context numbers or unit names into each borehole's log, kept in its change history
    saveUnits: async (changes) => {
      const by = new Map();
      for (const c of changes) { if (!by.has(c.id)) by.set(c.id, []); by.get(c.id).push(c); }
      for (const [id, list] of by) {
        const rec = records.find((r) => r.id === id);
        if (!rec) continue;
        const before = structuredClone(rec);
        rec.log = (Array.isArray(rec.log) ? rec.log : []).map((u) => ({ ...u }));
        for (const c of list) if (rec.log[c.idx]) Object.assign(rec.log[c.idx], c.set);
        logChanges(rec.type, before, rec, editor());
        await db.save('records', rec);
      }
      sync.syncSoon();
      toast(changes.some((c) => 'unit' in c.set) ? `Matched ${changes.length} units` : `${changes.length} context number${changes.length === 1 ? '' : 's'} given`);
    },
  });
  // open it when there is something to do
  $p.open = !!$p.querySelector('.um-group, [data-number-all], .notice.err');
  return panel;
}

function renderExport($el, project, counts, records = []) {
  const safe = project.siteCode.replace(/[^\w-]+/g, '_');
  $el.innerHTML = `
    <div class="stack">
      <div class="panel">
        <h3>Registers (CSV)</h3>
        <p>Opens in Excel, or join to features in QGIS / ArcGIS Pro.</p>
        <div class="row wrap">${Object.entries(TYPES).filter(([t]) => canSee(t)).map(([t, d]) =>
          `<button class="btn" data-csv="${t}" ${counts[t] ? '' : 'disabled'}>${d.plural} (${counts[t]})</button>`).join('')}</div>
      </div>
      <div class="panel">
        <h3>Change history (CSV)</h3>
        <p>Every change saved on the phones to this project’s records, one row per field: when, who, the field, and its value before and after.${cloud.enabled ? ' The database keeps its own fuller copy, including edits that were overwritten or arrived too late to apply (the <code>fw_change_history</code> view).' : ''}</p>
        <button class="btn" id="history-csv">Download change history</button>
      </div>
      <div class="panel">
        <h3>Photos (ZIP)</h3>
        <p>Every photo image, named like <code>${esc(safe)}_P12_3f9a1c2e.jpg</code>, plus the photo register. Unzip into a folder and QGIS can show each photo when you click its point (see the README).${cloud.enabled ? ' Photos taken on other phones are downloaded, so you need signal.' : ''}</p>
        <button class="btn" id="photos-zip" ${counts.photo ? '' : 'disabled'}>Download photos</button>
      </div>
      <div class="panel">
        <h3>Sketches (ZIP)</h3>
        <p>Every plan and section sketch as a picture, named like <code>${esc(safe)}_C1003_plan.png</code>. Unzip into a folder next to your QGIS project and the sketch shows when you click the slot or context (see the README).</p>
        <button class="btn" id="sketches-zip" ${counts.context || counts.intervention ? '' : 'disabled'}>Download sketches</button>
      </div>
      <div class="panel">
        <h3>Drawing sheet scans (ZIP)</h3>
        <p>Every scan or photo attached to a drawing, full size, named like <code>${esc(safe)}_D4_3f9a1c2e.jpg</code>. Unzip into a <code>drawing_scans</code> folder next to your QGIS project to georeference them (see the README), or use <code>qgis/download-drawing-scans.py</code> in QGIS.${cloud.enabled ? ' Scans from other phones are downloaded, so you need signal.' : ''}</p>
        <button class="btn" id="scans-zip" ${counts.drawing ? '' : 'disabled'}>Download drawing scans</button>
      </div>
      <div class="panel">
        <h3>Archive deposit pack (ZIP)</h3>
        <p>Everything an archive such as the ADS needs in one ZIP: every register as CSV, the stratigraphic relationships, the GIS layers (GeoJSON, British National Grid), all pictures and sketches, a <strong>data dictionary</strong>, project metadata (DataCite-style and Dublin Core), the licence, a CIDOC CRM / CRMarchaeo mapping and a file list with checksums.
          Staff timesheets, the site diary and the notebook are left out.
          <a href="machine-readable.html" target="_blank" rel="noopener">How the records are machine-readable</a>.</p>
        ${project.licence && project.rightsHolder ? '' : `<p class="warn-text">Fill in the <a href="#/project/${project.id}">project details</a> first: ${[!project.rightsHolder && 'rights holder', !project.licence && 'data licence', !project.oasisId && 'OASIS ID'].filter(Boolean).join(', ')}.</p>`}
        ${cloud.enabled ? '<p class="muted">Pictures from other phones are downloaded, so you need signal. Open the Site plan once first so the GIS layers are up to date.</p>' : ''}
        <button class="btn" id="deposit-zip">Make deposit pack</button>
      </div>
      <div class="panel" id="backup-panel">
        <h3>Backup</h3>
        <p>A single file containing the whole project, including photos. Use it to move a project between devices or to archive it. <strong>Back up at the end of every day</strong>, and copy the file off the phone (email it to yourself, or save it to OneDrive or Google Drive).${counts.photomodel ? ' Photogrammetry photos that have uploaded are left out, as they’re very big and already safe in the photo store.' : ''}</p>
        <p id="backup-status"></p>
        <div class="row wrap">
          <button class="btn primary" id="backup">Full backup</button>
          <button class="btn" id="backup-lite">Backup without photos</button>
        </div>
      </div>
      <div class="panel" id="import-panel">
        <h3>Import (CSV)</h3>
        <p>Add records from a spreadsheet, e.g. a register typed up in Excel. Use the same columns as the CSV export: get the blank template (or export the register), fill it in, and save it as <strong>CSV</strong>. You’ll see what will change before anything is saved.</p>
        <div class="row wrap">
          <select id="imp-type" aria-label="Register to import into">${Object.entries(TYPES).filter(([t]) => canSee(t) && IMPORTABLE(t))
            .map(([t, d]) => `<option value="${t}">${esc(d.plural)}</option>`).join('')}</select>
          <button class="btn" id="imp-template">Blank template</button>
          <label class="btn primary">Choose CSV file<input type="file" accept=".csv,text/csv,text/plain" id="imp-file" hidden></label>
        </div>
        <div id="imp-preview"></div>
      </div>
    </div>`;
  document.getElementById('history-csv').onclick = async () => {
    const { cols, rows } = changeRows((await db.records(project.id)).filter((r) => canSee(r.type)));
    if (!rows.length) { toast('No changes logged yet', 'err'); return; }
    download(`${safe}_change_history.csv`, '﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\r\n'), 'text/csv');
  };
  $el.querySelectorAll('[data-csv]').forEach((b) => (b.onclick = async () => {
    const t = b.dataset.csv;
    download(`${safe}_${TYPES[t].plural.toLowerCase()}.csv`, '﻿' + (await registerCSV(project, t)), 'text/csv');
  }));
  const showStatus = () => {
    const bk = backupState(project, records);
    const $s = document.getElementById('backup-status');
    $s.className = bk.warn ? 'warn-text' : 'muted';
    $s.textContent = `Last backup: ${whenText(bk.last)}.` + (bk.changed ? ` ${plural(bk.changed, 'record')} new or changed since.` : ' Nothing has changed since.');
    document.getElementById('backup-panel').classList.toggle('warn', bk.warn);
  };
  showStatus();
  const backup = async (includePhotos) => { await saveBackup(project, includePhotos); showStatus(); };
  document.getElementById('photos-zip').onclick = async (e) => {
    const btn = e.target;
    btn.disabled = true;
    try {
      const { blob, count, missing } = await photosZip(project, (i, n) => (btn.textContent = `Preparing ${i} of ${n}…`));
      download(`${safe}_photos.zip`, blob);
      toast(missing ? `${count} photos saved — ${missing} couldn’t be downloaded (no signal?)` : `${count} photos saved`, missing ? 'err' : 'ok');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Download photos';
    }
  };
  document.getElementById('sketches-zip').onclick = async (e) => {
    const btn = e.target;
    btn.disabled = true;
    try {
      const { blob, count } = await sketchesZip(project, (i, n) => (btn.textContent = `Drawing ${i} of ${n}…`));
      if (!count) { toast('No sketches drawn yet — add them on the context sheets', 'err'); return; }
      download(`${safe}_sketches.zip`, blob);
      toast(`${count} sketch${count === 1 ? '' : 'es'} saved`, 'ok');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Download sketches';
    }
  };
  document.getElementById('scans-zip').onclick = async (e) => {
    const btn = e.target;
    btn.disabled = true;
    try {
      const { blob, count, missing } = await drawingScansZip(project, (i, n) => (btn.textContent = `Preparing ${i} of ${n}…`));
      if (!count && !missing) { toast('No scans attached yet — add them on the drawing records', 'err'); return; }
      download(`${safe}_drawing_scans.zip`, blob);
      toast(missing ? `${count} scans saved — ${missing} couldn’t be downloaded (no signal?)` : `${count} scan${count === 1 ? '' : 's'} saved`, missing ? 'err' : 'ok');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Download drawing scans';
    }
  };
  document.getElementById('deposit-zip').onclick = async (e) => {
    const btn = e.target;
    btn.disabled = true;
    try {
      const { blob, files, missing } = await depositPack(project, { types: archiveTypes(project, canSee),
        onProgress: (i, n) => (btn.textContent = `Adding picture ${i} of ${n}…`) });
      download(`${safe}_archive.zip`, blob);
      toast(missing ? `Deposit pack saved (${files} files) — ${missing} picture${missing === 1 ? '' : 's'} couldn’t be downloaded (no signal?)` : `Deposit pack saved (${files} files)`, missing ? 'err' : 'ok');
    } catch (err) {
      toast(`Couldn’t make the pack: ${err.message || err}`, 'err');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Make deposit pack';
    }
  };
  document.getElementById('backup').onclick = () => backup(true);
  document.getElementById('backup-lite').onclick = () => backup(false);

  // ----- Import -----
  const $type = document.getElementById('imp-type');
  const $prev = document.getElementById('imp-preview');
  $type.onchange = () => ($prev.innerHTML = '');
  document.getElementById('imp-template').onclick = () =>
    download(`${safe}_${TYPES[$type.value].plural.toLowerCase().replace(/\s+/g, '_')}_template.csv`, '\uFEFF' + csvTemplate($type.value), 'text/csv');
  document.getElementById('imp-file').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const type = $type.value, def = TYPES[type];
    const plan = planImport(type, await file.text(), await db.records(project.id, type));
    if (plan.error) { $prev.innerHTML = `<div class="panel bad"><p>${esc(file.name)}: ${esc(plan.error)}</p></div>`; return; }
    const n = (a) => plan.rows.filter((r) => r.action === a).length;
    const [nNew, nUpd, nSame, nSkip] = ['new', 'update', 'same', 'skip'].map(n);
    const flagged = plan.rows.filter((r) => r.problems.length);
    const what = (r) => (def.noNumber ? recName(type, { ...r.match, ...r.values }) : `${def.prefix}${r.values.number ?? '?'}`);
    $prev.innerHTML = `
      <div class="panel ${nSkip || flagged.length ? 'warn' : 'good'}">
        <h3>${esc(file.name)} → ${esc(def.plural)}</h3>
        <ul>
          <li><strong>${plural(nNew, 'new record')}</strong></li>
          ${nUpd ? `<li>${plural(nUpd, 'existing record')} with different values</li>` : ''}
          ${nSame ? `<li>${plural(nSame, 'row')} already in the app (no change)</li>` : ''}
          ${nSkip ? `<li class="warn-text">${plural(nSkip, 'row')} can’t be imported</li>` : ''}
          ${plan.ignored.length ? `<li class="muted">Columns not used: ${esc(plan.ignored.join(', '))}</li>` : ''}
        </ul>
        ${flagged.length ? `<details ${flagged.length <= 8 ? 'open' : ''}><summary>Check ${plural(flagged.length, 'row')}</summary><ul>${flagged.slice(0, 60).map((r) =>
          `<li>Row ${r.line} (${esc(what(r))}): ${esc(r.problems.join('; '))}${r.action === 'skip' ? ' — <strong>not imported</strong>' : ''}</li>`).join('')}${flagged.length > 60 ? `<li>…and ${flagged.length - 60} more</li>` : ''}</ul></details>` : ''}
        ${nUpd ? `<label class="field check"><input type="checkbox" id="imp-update"> Also update the ${plural(nUpd, 'existing record')}: filled-in cells replace what’s there; blank cells change nothing</label>` : ''}
        <div class="row wrap"><button class="btn primary" id="imp-go"></button><button class="btn" id="imp-cancel">Cancel</button></div>
      </div>`;
    const $go = document.getElementById('imp-go'), $upd = document.getElementById('imp-update');
    const label = () => {
      const u = $upd?.checked ? nUpd : 0;
      $go.textContent = nNew + u ? `Import: ${[nNew && `add ${nNew}`, u && `update ${u}`].filter(Boolean).join(', ')}` : 'Nothing to import';
      $go.disabled = !(nNew + u);
    };
    label();
    if ($upd) $upd.onchange = label;
    document.getElementById('imp-cancel').onclick = () => ($prev.innerHTML = '');
    $go.onclick = async () => {
      $go.disabled = true;
      $go.textContent = 'Importing…';
      const done = await applyImport(project, type, plan, !!$upd?.checked);
      sync.syncSoon();
      toast(`${def.plural}: ${done.added} added${done.updated ? `, ${done.updated} updated` : ''}`);
      route({ keepScroll: true });
    };
  };
}

/** Save the rows of a checked import plan as records, the same way the forms would. */
async function applyImport(project, type, plan, doUpdate) {
  const pid = project.id, def = TYPES[type];
  const rows = plan.rows.filter((r) => r.action === 'new' || (doUpdate && r.action === 'update'));
  let next = Math.max(0, ...(await db.records(pid, type)).map((r) => parseInt(r.number, 10) || 0)) + 1;
  const saved = [];
  let added = 0, updated = 0;
  for (const row of rows) {
    const original = row.match ? JSON.parse(JSON.stringify(row.match)) : null;
    const base = original ? { ...original } : {
      id: uid(), projectId: pid, type, relationships: [],
      number: def.noNumber ? next++ : def.runField ? String(row.values.number) : (/^\d+$/.test(String(row.values.number)) ? Number(row.values.number) : row.values.number),
      ...(def.fields.some((f) => f.key === 'site') ? { site: [project.siteCode, project.name].filter(Boolean).join(' — ') } : {}),
    };
    const rec = mergeRow({ values: { ...row.values, ...(def.noNumber || !original ? { number: base.number } : {}) } }, base);
    if (original) rec.number = original.number; // matching never renumbers
    // A changed interpretation keeps the earlier one, as the form does
    if (def.history && original && def.history.some((k) => original[k])
      && def.history.some((k) => String(original[k] ?? '') !== String(rec[k] ?? ''))) {
      rec.interpretationHistory = [...(original.interpretationHistory || []), {
        ...Object.fromEntries(def.history.map((k) => [k, original[k] ?? ''])),
        by: original.recorder || original.updatedBy || '', at: original.updated || original.date || '',
      }];
    }
    logChanges(type, original, rec, `${editor()} (CSV import)`); // writes rec.changeLog
    await db.save('records', rec);
    saved.push([original, rec]);
    original ? updated++ : added++;
  }
  // Fill-ins the forms do: a context's feature from its intervention; a bulk find's, drawing's or model's intervention from its context
  const ints = await db.records(pid, 'intervention'), ctxs = await db.records(pid, 'context');
  for (const [, rec] of saved) {
    let changed = false;
    if (type === 'context' && rec.intervention && !rec.feature) {
      const i = ints.find((r) => String(r.number) === String(rec.intervention));
      if (i?.feature) { rec.feature = i.feature; changed = true; }
    }
    if (IVN_FROM[type] && setIvn(rec, ctxs)) changed = true;
    if (changed) await db.save('records', rec);
  }
  if (type === 'context') for (const [original, rec] of saved) await ivnFollows(pid, original, rec);
  // Two-way stratigraphy: "1001 fills 1000" gives 1000 "filled by 1001"
  if (type === 'context') {
    for (const [original, rec] of saved) {
      if (!(rec.relationships || []).length) continue;
      await syncReciprocals(pid, original, await db.get('records', rec.id), await db.records(pid, 'context'));
    }
  }
  return { added, updated };
}

function renderMatrix($el, project, contexts, others) {
  const matrix = checkMatrix(contexts);
  const { missing, cycles, conflicts, levels, lines, groups, isolated, uncertain } = matrix;
  const dating = spotDates(matrix, contexts, others.filter((r) => r.type === 'find' || r.type === 'bulk'));
  const interventions = new Map(others.filter((r) => r.type === 'intervention').map((r) => [bareNo(r.number), r]));
  const byNo = new Map(contexts.map((c) => [String(c.number), c]));
  const link = (n) => {
    const c = byNo.get(n);
    return c ? `<a class="ctx" href="#/p/${project.id}/context/${c.id}">${esc(n)}</a>` : `<span class="ctx missing">${esc(n)}</span>`;
  };
  const laneOf = laneOfContext(contexts);
  const canGroup = levels.some((row) => row.some((n) => (groups.get(n) || []).some(laneOf)));
  const grouped = canGroup && pref.get('mx:group') !== 'off';
  const layoutKey = grouped ? 'matrixLayoutGrouped' : 'matrixLayout'; // each view keeps its own dragged boxes
  // A deposit and the numbers it's the same as: 1006 = 1010
  const deposit = (n) => (groups.get(n) || [n]).map(link).join(' = ');
  $el.innerHTML = `
    <div class="stack">
      ${cycles.length || conflicts.length ? `<div class="panel bad"><h3>Stratigraphic loops (${cycles.length + conflicts.length})</h3>
        <p>These are recorded as both earlier and later than each other. Check the relationships.</p>
        <ul>${cycles.map((c) => `<li>${c.map(deposit).join(' → ')}</li>`).join('')}
        ${conflicts.map((x) => `<li>${link(x.from)} is the SAME AS ${link(x.to)}, but also ${esc(RELATIONSHIPS[x.rel] || x.rel)} it</li>`).join('')}</ul></div>` : ''}
      ${missing.length ? `<div class="panel warn"><h3>Referenced but not recorded (${missing.length})</h3>
        <p>${missing.map(link).join(' ')}</p></div>` : ''}
      ${uncertain.length ? `<div class="panel warn"><h3>Relationships to check (${uncertain.length})</h3>
        <p>Marked probable or possible. Confirm them as excavation goes on.</p>
        <ul>${uncertain.map((u) => `<li>${link(u.from)} ${esc(RELATIONSHIPS[u.rel] || u.rel)} ${link(u.to)} <span class="tag">${esc(u.certainty)}</span></li>`).join('')}</ul></div>` : ''}
      ${redepositedHTML(dating, link)}
      ${contexts.length && !levels.length ? `<div class="panel"><h3>No matrix yet</h3>
        <p>Add relationships on the context sheets (<em>Stratigraphy</em>: “1001 is ABOVE 1000”) and the matrix builds itself here.</p></div>` : ''}
      ${!cycles.length && !conflicts.length && !missing.length && levels.length ? '<div class="panel good"><h3>✓ No problems with the relationships</h3></div>' : ''}
      ${levels.length ? `<div class="panel"><h3>Harris matrix (latest at top)</h3>
        <p class="muted">Built from the relationships: only direct links are drawn. [Cuts] in square brackets, (deposits) in round; “=” joins contexts recorded as the same; dashed lines are probable or possible. <strong>Drag a box</strong> to rearrange (the links follow); tap a number to open it.</p>
        ${dating.dates.size ? `<p class="muted">Under a number is its <strong>spot date</strong>: the period of the latest dateable find from that context (small finds and bulk finds with a Period). ⚠ marks finds that look redeposited.</p>`
          : '<p class="muted">No spot dates yet: they come from the <strong>Period</strong> on small finds and bulk finds.</p>'}
        ${dating.unknown.length ? `<p class="warn-text">Not on the period list, so not used: ${dating.unknown.map(esc).join(', ')}</p>` : ''}
        ${canGroup ? `<label class="mx-toggle"><input type="checkbox" id="mx-group"${grouped ? ' checked' : ''}> Group by intervention</label>` : ''}
        <div class="row wrap"><button type="button" class="btn small" id="mx-reset"${Object.keys(project[layoutKey] || {}).length ? '' : ' hidden'}>↺ Reset layout</button>
          <span class="muted" id="mx-saved"></span></div>
        <div id="mx-model"></div>
        <div class="matrix-wrap" id="mx-wrap"></div></div>` : ''}
      ${isolated.length ? `<div class="panel"><h3>No relationships yet (${isolated.length})</h3>
        <p>${isolated.map(deposit).join(' ')}</p></div>` : ''}
      ${contexts.length ? '' : '<div class="empty"><p>Record some contexts with relationships to see the matrix.</p></div>'}
    </div>`;
  if (levels.length) {
    const draw = (model) => drawMatrix(document.getElementById('mx-wrap'), { matrix, dating, contexts, interventions, grouped, saved: project[layoutKey],
      link: (type, rec) => `href="#/p/${project.id}/${type}/${rec.id}"`, onMove: saveLayout, model });
    draw();
    chronologyPanel(document.getElementById('mx-model'), { matrix, contexts, finds: others.filter((r) => r.type === 'find' || r.type === 'bulk'),
      samples: others.filter((r) => r.type === 'sample'), link, onModel: draw,
      save: (name, text) => download(`${project.siteCode || 'site'}_${name}`.replace(/[^\w.-]+/g, '_'), text, 'text/csv') });
    document.getElementById('mx-reset').onclick = async () => {
      if (!confirm('Put every box back where the app places it automatically?')) return;
      await saveLayout(null);
      renderMatrix($el, project, contexts, others);
    };
  }
  const $group = document.getElementById('mx-group');
  if ($group) $group.onchange = () => { pref.set('mx:group', $group.checked ? 'on' : 'off'); renderMatrix($el, project, contexts, others); };

  // Positions are stored on the project (so they sync to the team), merged with a fresh copy
  async function saveLayout(changes) {
    const fresh = (await db.get('projects', project.id)) || project;
    fresh[layoutKey] = changes ? { ...(fresh[layoutKey] || {}), ...changes } : {};
    await db.save('projects', fresh);
    project[layoutKey] = fresh[layoutKey];
    sync.syncSoon();
    const $r = document.getElementById('mx-reset');
    if ($r) $r.hidden = !Object.keys(fresh[layoutKey]).length;
    const $s = document.getElementById('mx-saved');
    if ($s) $s.textContent = changes ? 'Layout saved' : '';
  }
}

let formLock = null;   // the lock on the record form that's open (js/locks.js)
let resumeStep = null; // drawing a form again: { id, step } it was on

async function viewRecord(pid, type, rid) {
  const project = await db.get('projects', pid);
  const def = TYPES[type];
  if (!project || project.deleted || !def) return notFound();
  curProject = project;
  if (!canSee(type)) {
    toast(forProject(type) ? `The ${lowerLabel(def.label)} is for supervisors only`
      : def.projectTypes && !def.projectTypes.includes(project.projectType) ? `${def.plural} are for ${def.projectTypes.join(' / ').toLowerCase()} projects (set the project type)`
      : `${def.plural} aren't used on ${String(project.projectType).toLowerCase()} projects`, 'err');
    location.hash = `#/p/${pid}/records`; return;
  }
  // Left part-way through? The draft goes back on the form. A new record that was never saved is only a draft.
  let draft = rid === 'new' ? null : await drafts.get(rid).catch(() => null);
  if (draft && (draft.type !== type || draft.projectId !== pid)) draft = null;
  const saved = rid === 'new' ? null : await db.get('records', rid);
  const gone = !saved || saved.deleted;
  const isNew = rid === 'new' || (!!draft && gone);
  // Deleted by the team while this phone had unsaved changes: they come back as a new record
  const wasDeleted = !!draft && gone && !draft.isNew;
  if (isNew && def.noNew) { location.hash = `#/p/${pid}/${type}`; return; }
  const recorder = pref.get('recorder') || cloud.member?.initials || '';
  const run = def.runField ? (pref.get('run:' + type) || '1') : undefined;
  const issue = isNew && !draft ? await nextNumber(project, type, run) : null;
  const record = isNew && draft ? { ...draft.record, id: wasDeleted ? uid() : draft.id }
    : isNew ? { id: uid(), projectId: pid, type, number: issue.n, recorder, date: today(), relationships: [], ...(def.runField ? { [def.runField]: run } : {}),
        ...(type === 'note' ? { time: new Date().toTimeString().slice(0, 5) } : {}),
        ...(type === 'conditions' && project.projectType === 'Metal detecting' ? { survey: 'detecting' } : {}),
        ...(def.fields.some((f) => f.key === 'site') ? { site: [project.siteCode, project.name].filter(Boolean).join(' — ') } : {}) }
    : saved;
  if (!record || record.deleted) return notFound();
  record.relationships ||= [];
  // "+ Small find" etc. from a context sheet: start filled in
  if (isNew && !draft) {
    try {
      const pre = JSON.parse(sessionStorage.getItem('fw:prefill') || 'null');
      if (pre?.type === type) Object.assign(record, pre.fields);
      sessionStorage.removeItem('fw:prefill');
    } catch {}
  }
  if (record.sondage && !record.intervention) record.intervention = record.sondage; // renamed field
  for (const f of def.fields) if (f.renamed?.[record[f.key]]) record[f.key] = f.renamed[record[f.key]]; // renamed choice
  const original = isNew ? null : structuredClone(record);
  const clashes = []; // fields on the draft that someone else has changed since
  if (draft) for (const [k, v] of Object.entries(draft.values)) {
    if (k.startsWith('~') || k === 'sheetDrawings') continue; // put back on the form itself, below
    if (k === 'relationships') { record.relationships = isNew ? v || [] : mergeRels(record.relationships, draft.base[k] || [], v || []); continue; }
    if (original && !sameValue(original[k], draft.base[k]) && !sameValue(original[k], v)) clashes.push(k === 'number' ? 'Number' : def.fields.find((f) => f.key === k)?.label || k);
    if (k !== 'number' || isNew) record[k] = v;
  }

  // Opened from the Site plan? Back and Save return there.
  let backTo = `#/p/${pid}/${type}`;
  try { const b = sessionStorage.getItem('fw:back'); if (b && b.startsWith(`#/p/${pid}/`) && b !== location.hash) backTo = b; } catch {}
  setHeader(def.noNumber || def.name ? (isNew ? `New ${lowerLabel(def.label)}` : `${def.label} ${recName(type, record)}`)
    : `${isNew ? 'New ' : ''}${def.label} ${def.prefix}${record.number}`, backTo);

  // Registers this form can pick numbers from (always contexts, for relationships).
  const refTypes = [...new Set(['context', ...def.fields.filter((f) => f.type === 'ref').map((f) => f.refType)])];
  const registers = {};
  for (const t of refTypes) registers[t] = await db.records(pid, t);
  const contexts = registers.context;
  const linked = (await linkedRecords(pid, type, record)).filter(([t]) => !(type === 'context' && ['find', 'bulk', 'sample'].includes(t)));
  const fromContext = type === 'context' && !isNew ? await contextFinds(pid, record) : null;
  // A drawing sheet: every drawing, and the ones on it when the form opened
  const allDrawings = type === 'sheet' ? await db.records(pid, 'drawing') : [];
  const sheetHas = isNew ? [] : allDrawings.filter((d) => bareNo(d.sheet) && bareNo(d.sheet) === bareNo(record.number)).sort((a, b) => numericSort(a.number, b.number));
  // images added before save
  const pendingImages = draft ? (await drafts.photos(draft.id).catch(() => [])).map((f) => ({ ...f, recordId: record.id })) : [];
  const removedImages = [...(draft?.values['~removed'] || [])];
  if (draft?.values['~pics']) record.pics = { ...record.pics, ...draft.values['~pics'] };
  const existingImages = isNew ? [] : await db.filesFor(record.id);
  // A record made on this phone stays quiet the first time it's reopened (it won't be surveyed yet)
  const quiet = !isNew && surveyFresh.take(record.id);
  // A sample's intervention is its context's (bulk finds and models carry their own)
  const ctxIvn = PLACED_BY_CONTEXT.includes(type) ? contexts.find((c) => !c.deleted && bareNo(c.number) === bareNo(record.context))?.intervention || '' : '';
  const surveyNote = isNew || !project.siteCode ? '' : surveyNoteHTML(type, def, record, await db.get('layers', project.siteCode), quiet, ctxIvn);
  // Toolbox talks: names to tick, from the staff logs (supervisors), earlier talks and the team list
  // (also the names offered on the drive log and vehicle checks)
  const wantsPeople = def.fields.some((f) => f.people || f.list === 'people-list');
  if (wantsPeople) {
    let team = [];
    try { team = JSON.parse(pref.get('teamNames', '[]')); } catch {}
    const logs = canSee('staff') ? await db.records(pid, 'staff') : [];
    const talks = await db.records(pid, 'briefing');
    const drives = [...await db.records(pid, 'drive'), ...await db.records(pid, 'vehiclecheck')];
    setPeople([...team, ...logs.flatMap((r) => (r.staff || []).map((p) => p.name)), ...talks.flatMap((r) => r.attendees || []),
      ...drives.flatMap((r) => [r.driver, ...(r.passengers || [])])]);
  }
  const regs = def.fields.some((f) => f.list === 'vehicle-list')
    ? [...new Map([...await db.records(pid, 'vehiclecheck'), ...await db.records(pid, 'drive')].filter((r) => !r.deleted && String(r.reg || '').trim())
      .map((r) => [String(r.reg).toUpperCase().replace(/\s+/g, ' ').trim(), r.vehicle || ''])).entries()] : [];

  $app.innerHTML = `
    ${refTypes.map((t) => `<datalist id="${t}-list">${registers[t].map((c) =>
      `<option value="${esc(c.number)}">${esc(TYPES[t].summary(c))}</option>`).join('')}</datalist>`).join('')}
    ${[...new Set(def.fields.map((f) => f.list).filter((l) => VOCAB[l]))].map((l) => `<datalist id="${l}">${VOCAB[l].map(([v, d]) =>
      `<option value="${esc(v)}">${d ? esc(d) : ''}</option>`).join('')}</datalist>`).join('')}
    ${def.fields.some((f) => f.list === 'area-list') ? `<datalist id="area-list">${await areaOptions(project)}</datalist>` : ''}
    ${def.fields.some((f) => f.list === 'transect-list') ? `<datalist id="transect-list">${bh.transectsIn(project.siteCode ? await db.get('layers', project.siteCode) : null)
      .map((t) => `<option value="${esc(t.label)}"></option>`).join('')}</datalist>` : ''}
    ${def.fields.some((f) => f.list === 'camera-list') ? `<datalist id="camera-list">${[...new Set((await db.records(pid, type))
      .map((r) => String(r.camera ?? '').trim()).filter(Boolean))].map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist>` : ''}
    ${wantsPeople ? `<datalist id="people-list">${peopleOptions().map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>` : ''}
    ${regs.length ? `<datalist id="vehicle-list">${regs.map(([reg, v]) => `<option value="${esc(reg)}">${esc(v)}</option>`).join('')}</datalist>` : ''}
    <form class="form" id="form" novalidate>
      ${draft ? `<div class="panel draft-panel"><p><strong>Back where you left off.</strong> This has what you typed ${esc(agoText(draft.at))}. It isn’t saved until you tap <strong>Save</strong>.</p>
        ${wasDeleted ? '<p class="warn-text">This record was deleted by the team in the meantime. Saving makes it again as a new record.</p>' : ''}
        ${clashes.length ? `<p class="warn-text">Also changed by someone else since: ${esc(clashes.join(', '))}. Yours is shown here: check before saving.</p>` : ''}
        <button type="button" class="btn small" id="draft-discard">Discard these changes</button></div>` : ''}
      ${def.intro ? `<p class="form-intro">${esc(def.intro)}</p>` : ''}
      ${surveyNote}
      ${def.check && !isNew ? '<div class="panel todo-panel" id="todo-panel" aria-live="polite" hidden></div>' : ''}
      ${fieldsHTML(def.fields, record, def.noNumber
        ? `<input id="f-number" name="number" type="hidden" value="${esc(record.number)}">`
        : `<div class="field"><label for="f-number">${def.numberLabel || def.label + ' number'} *</label>
          <input id="f-number" name="number" type="text" inputmode="numeric" value="${esc(record.number)}"${def.numberHint ? ` placeholder="${esc(def.numberHint)}"` : ''} required>
          <small class="num-note" id="num-note"></small></div>`)}

      ${type === 'context' ? `
        <fieldset class="panel" id="strat"><legend>Stratigraphy</legend>
          <ul class="rels" id="rels"></ul>
          <div class="row wrap rel-row">
            <span class="rel-me">Context <strong id="rel-me">${esc(record.number)}</strong></span>
            <select id="rel-type" aria-label="Relationship">${Object.entries(RELATIONSHIPS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
            <span>context</span>
            <input id="rel-target" type="text" inputmode="numeric" list="context-list" placeholder="no." aria-label="Other context number">
            <select id="rel-cert" aria-label="How sure">${CONFIDENCE.map((c) => `<option>${c}</option>`).join('')}</select>
            <button type="button" class="btn" id="rel-add">Add</button>
          </div>
          <p class="muted">e.g. <em>Context 1001 is ABOVE context 1000</em> and <em>is BELOW context 1002</em>. The other context gets the matching entry when you save.
            Not sure? Mark it <em>probable</em> or <em>possible</em> (tap it in the list to change), so the matrix shows which links need checking.</p>
        </fieldset>` : ''}

      ${linked.length ? `
        <fieldset class="panel"><legend>Linked records</legend>
          ${linked.map(([t, list]) => `<p><span class="muted">${esc(TYPES[t].plural)}:</span> ${list.map((r) =>
            `<a class="ctx" href="#/p/${pid}/${t}/${r.id}">${esc(recName(t, r))}</a>`).join('')}</p>`).join('')}
        </fieldset>` : ''}

      ${type === 'sheet' ? `
        <fieldset class="panel"><legend>Drawings on this sheet</legend>
          <div class="field wide"><label for="f-sheetDrawings">Drawing numbers</label>
            <input id="f-sheetDrawings" name="sheetDrawings" type="text" autocomplete="off" value="${esc(sheetHas.map((d) => d.number).join(', '))}" placeholder="e.g. 1, 2, or pick below"></div>
          <p class="muted" id="sheet-note" aria-live="polite"></p>
        </fieldset>` : ''}

      ${type === 'sheet' && !isNew ? `
        <div class="row wrap"><button type="button" class="btn small" data-add="drawing">+ Drawing on this sheet</button></div>` : ''}

      ${BAG_TYPES.includes(type) ? `
        <fieldset class="panel"><legend>${type === 'sample' ? 'Label the buckets' : 'Label the bag'}</legend>
          <div class="${type === 'sample' ? 'tyveks' : 'bag'}" id="bag" aria-live="polite"></div>
          <p class="muted">${type === 'sample'
            ? 'One Tyvek label per bucket, written in permanent marker exactly as shown and tied on through the hole: 1/4, 2/4, 3/4, 4/4. Set the number of buckets above.'
            : 'Write on the white strips in permanent marker, exactly as shown, before anything goes in.'}</p>
        </fieldset>` : ''}

      ${type === 'intervention' ? `
        <fieldset class="panel"><legend>Surveyor’s label</legend>
          <div class="tyveks one" id="survey-tag" aria-live="polite"></div>
          <p class="muted">One Tyvek label tied to the peg at the slot, written in permanent marker exactly as shown. It tells the surveyor what to pick up here: drawing points and small finds. Bulk finds and samples don’t need surveying: they’re placed by their context and intervention. It fills in as contexts, drawings and small finds are recorded.</p>
        </fieldset>` : ''}

      ${type === 'photo' ? `
        <fieldset class="panel"><legend>Photo board</legend>
          <div id="board" aria-live="polite"></div>
          <p class="muted">Write the board exactly as shown before taking the shot.</p>
        </fieldset>` : ''}

      ${type === 'context' ? `
        <fieldset class="panel"><legend>Finds &amp; samples</legend>
          ${fromContext ? `
            ${[['find', 'Small finds'], ['bulk', 'Bulk finds'], ['sample', 'Samples']].map(([t, l]) => `<p><span class="muted">${l}:</span> ${
              fromContext[t].length ? fromContext[t].map((r) => `<a class="ctx" href="#/p/${pid}/${t}/${r.id}" title="${esc(TYPES[t].summary(r))}">${esc(t === 'bulk' ? r.material || '?' : TYPES[t].prefix + r.number)}</a>`).join('') : '<span class="muted">none</span>'}</p>`).join('')}
            <div class="row wrap">
              <button type="button" class="btn small" data-add="find">+ Small find</button>
              <button type="button" class="btn small" data-add="bulk">+ Bulk find</button>
              <button type="button" class="btn small" data-add="sample">+ Sample</button>
            </div>`
          : '<p class="muted">Save the context, then add its small finds, bulk finds and samples here.</p>'}
        </fieldset>

        <fieldset class="panel"><legend>Photos</legend>
          ${fromContext ? `
            <p>${fromContext.photo.length ? fromContext.photo.map((r) => `<a class="ctx" href="#/p/${pid}/photo/${r.id}" title="${esc(TYPES.photo.summary(r))}">${esc(recName('photo', r))}</a>`).join('') : '<span class="muted">No shots logged yet</span>'}</p>
            <div class="row wrap"><button type="button" class="btn small" data-add="photo">+ Photo</button>${canSee('photomodel') ? '<button type="button" class="btn small" data-add="photomodel">+ Photogrammetry</button>' : ''}</div>`
          : '<p class="muted">Save the context, then log its photos (JPEG numbers) here.</p>'}
        </fieldset>` : ''}

      ${def.photoSet ? photoSetHTML() : ''}
      ${def.hasImages ? `
        <fieldset class="panel"><legend>${esc(def.imagesLabel || 'Images')}</legend>
          <div class="thumbs" id="thumbs"></div>
          <div class="row wrap">
            <label class="btn">${icon('camera')} Take photo<input type="file" accept="image/*" capture="environment" id="img" hidden></label>
            <label class="btn">${icon('image')} Upload file<input type="file" accept="image/*${def.docs ? ',application/pdf' : ''}" id="img-file" multiple hidden></label>
            ${def.annotate ? `<button type="button" class="btn" id="img-snap">${icon('map')} Site plan snapshot</button>` : ''}
          </div>
          ${def.annotate ? '<p class="muted">Tap ✎ on a picture to draw on it. The picture itself is kept as it was, so you can change the drawing later.</p>' : ''}
          ${def.imageMax ? '<p class="muted">Kept at full size, so you can georeference it in QGIS. Lay the sheet flat and photograph it square-on, or upload a scan.</p>' : ''}
        </fieldset>` : ''}

      ${def.email ? `<div class="row wrap"><button type="button" class="btn" id="note-email">${icon('mail')} Email this note</button></div>` : ''}

      ${isNew ? '' : historyHTML(type, record)}

      <div class="actions sticky">
        <span class="draft-note" id="draft-note" role="status">${draft ? DRAFT_KEPT : ''}</span>
        ${isNew ? '' : '<button type="button" class="btn danger" id="del">Delete</button>'}
        ${def.noNew ? '' : '<button type="button" class="btn" id="save-new">Save &amp; new</button>'}
        <button class="btn primary">Save</button>
      </div>
    </form>`;

  const form = document.getElementById('form');
  if (draft) {
    if ('number' in draft.values) field(form, 'number').value = draft.values.number ?? '';
    if ('sheetDrawings' in draft.values && field(form, 'sheetDrawings')) field(form, 'sheetDrawings').value = draft.values.sheetDrawings ?? '';
    const rel = draft.values['~rel'];
    if (rel && document.getElementById('rel-target')) ['rel-target', 'rel-type', 'rel-cert'].forEach((id, i) => { document.getElementById(id).value = rel[i]; });
  }
  // Keep a draft as the form is filled in (js/drafts.js). "~" keys are the parts that aren't record fields.
  const draftId = draft?.id || record.id;
  const startHash = location.hash;
  let lock = null;  // js/locks.js, once the form is drawn
  let focus = null; // focus mode (js/focus.js), once the sections are ready
  const keep = attachDraft(form, {
    draft,
    snapshot: () => {
      // Looked up in the form, not the page: when leaving, the page may already have moved on
      const target = form.querySelector('#rel-target')?.value.trim() || '';
      const pics = Object.fromEntries(pendingImages.filter((f) => record.pics?.[f.id]).map((f) => [f.id, record.pics[f.id]]));
      return { ...readForm(form, def.fields, {}), number: field(form, 'number').value.trim(),
        ...(type === 'context' ? { relationships: record.relationships, '~rel': target ? [target, form.querySelector('#rel-type').value, form.querySelector('#rel-cert').value] : null } : {}),
        ...(type === 'sheet' ? { sheetDrawings: field(form, 'sheetDrawings').value } : {}),
        '~photos': pendingImages.map((f) => f.id), '~removed': [...removedImages], '~pics': Object.keys(pics).length ? pics : null };
    },
    details: () => ({ id: draftId, projectId: pid, type, isNew: isNew && !wasDeleted, step: focus?.current() || null, record: original || record }),
    files: () => pendingImages,
    onState: (state) => {
      const $n = form.querySelector('#draft-note');
      const text = state === 'kept' ? DRAFT_KEPT : state === 'failed' ? '⚠ Couldn’t keep a draft: save soon' : '';
      if ($n.textContent !== text) $n.textContent = text;
      $n.classList.toggle('warn-text', state === 'failed');
      // From now on the page's address is the draft, so reopening the app here brings it back
      if (state === 'kept' && rid === 'new' && location.hash === startHash) history.replaceState(history.state, '', `#/p/${pid}/${type}/${draftId}`);
    },
    onLeave: () => toast('Draft kept. Carry on with it from the Records page'),
  });
  if (draft) document.getElementById('draft-discard').onclick = async () => {
    if (!(await ask('Discard these changes?', { body: isNew ? 'This record was never saved, so all of it goes.' : 'The record goes back to how it was last saved.', ok: 'Discard', danger: true }))) return;
    await keep.done();
    if (isNew) location.hash = backTo; else route();
  };
  enhanceSections(form);
  focus = attachFocus(form, { type, def, start: (resumeStep?.id === rid && resumeStep.step) || draft?.step,
    values: () => readForm(form, def.fields, {}),
    flagged: () => (def.check ? checkList(type, readForm(form, def.fields, { ...record, relationships: record.relationships })).map((x) => x.key) : []) });
  attachFieldHelp(form, type, [...def.fields, { key: 'sheetDrawings', label: 'Drawing numbers' }], { custom: !!def.custom });
  form.querySelectorAll('[data-survey]').forEach((b) => (b.onclick = () => {
    const hide = b.dataset.survey === 'close';
    surveyHidden.set(record.id, hide);
    document.getElementById('survey-note').hidden = hide;
    document.getElementById('survey-mini').hidden = !hide;
    document.querySelector(hide ? '[data-survey="open"]' : '[data-survey="close"]')?.focus();
  }));
  // "Show on the map": the link goes to the Site plan, which zooms to this record's shapes
  form.querySelector('[data-survey-map]')?.addEventListener('click', () => setMapFocus(type, record, ctxIvn));
  if (type === 'trench') await trenchPlan(form, project, record, isNew);
  // Opened from a shape on the Site plan: the shape follows this record if its number changes
  let shapeLink = null;
  try { shapeLink = JSON.parse(sessionStorage.getItem('fw:link') || 'null'); } catch {}
  if (shapeLink?.recordId !== record.id) shapeLink = null;
  if (shapeLink) form.insertAdjacentHTML('beforebegin', `<p class="link-note">${icon('link')} Linked to <strong>${esc(shapeLink.label)}</strong> on the site plan. Changes here update this record and that shape (number, context, trench, type…).</p>`);

  // Under the number: which block it comes from, or a warning
  const $numNote = document.getElementById('num-note');
  if ($numNote && def.runField) {
    // Photos: the next JPEG number on this camera, until the archaeologist types their own
    const $run = field(form, def.runField);
    let touched = !isNew || !!draft;
    const showRun = async (renumber) => {
      const cam = $run.value.trim();
      const next = await nextNumber(project, type, cam, record.id);
      if (renumber && !touched) field(form, 'number').value = next.n;
      $numNote.textContent = !isNew ? '' : !cam ? 'Pick the camera first'
        : next.last === undefined ? `First shot on camera ${cam}: type the JPEG number from the camera screen`
        : `Next after ${next.last} on camera ${cam}: check it matches the camera screen`;
    };
    field(form, 'number').addEventListener('input', () => { touched = true; });
    $run.addEventListener('input', () => showRun(true));
    showRun(false);
  } else if ($numNote) {
    const own = await db.records(pid, type);
    const showNum = () => {
      const v = field(form, 'number').value.trim();
      const b = blocks.blockOf(project, type, v);
      const changed = isNew || String(original?.number) !== v;
      let msg = '', warn = false;
      if (b && changed && !blocks.sameWho(b.who, me())) { msg = `⚠ ${v} is in ${b.who}’s block (${b.from}–${b.to})`; warn = true; }
      else if (isNew && issue?.full && !b) { msg = `⚠ Your ${lowerLabel(def.label)} block is used up: ask for a new one (More → Setup → Number blocks)`; warn = true; }
      else if (b && changed) {
        const left = b.to - b.from + 1 - blocks.usedIn(b, own) - (own.some((r) => String(r.number) === v) ? 0 : 1);
        msg = `From your block ${b.from}–${b.to} · ${left} left after this`;
      } else if (b) msg = `${b.who}’s block ${b.from}–${b.to}`;
      $numNote.textContent = msg;
      $numNote.classList.toggle('warn', warn);
    };
    field(form, 'number').addEventListener('input', showNum);
    showNum();
  }

  // Change history: the database's copy (every version that reached it) loads when opened, if there's signal
  const $hist = document.getElementById('change-history');
  if ($hist && cloud.enabled) $hist.addEventListener('toggle', async () => {
    const $db = document.getElementById('db-history');
    if (!$hist.open || $db.dataset.loaded) return;
    $db.innerHTML = '<p class="muted">Loading the database history…</p>';
    try {
      const rows = await sync.recordChanges(record.id);
      $db.innerHTML = rows ? dbHistoryHTML(type, rows) : '<p class="muted">Sign in to see the database history.</p>';
      $db.dataset.loaded = '1';
    } catch (err) {
      $db.innerHTML = /fw_record_changes|schema cache|does not exist/i.test(err.message || '')
        ? '<p class="muted">The database history isn’t set up yet: run supabase/record-history.sql.</p>'
        : `<p class="muted">Couldn’t load the database history (${esc(err.message || err)}). It needs signal.</p>`;
    }
  });

  // Earlier interpretations, newest first, under the current one
  const hist = record.interpretationHistory || [];
  if (def.history && hist.length) {
    const when = (t) => { const d = new Date(t); return isNaN(d) ? String(t || '') : d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }); };
    form.querySelector('[data-key="reflection"]')?.insertAdjacentHTML('afterend', `<details class="field wide history">
      <summary>Earlier interpretations (${hist.length})</summary>
      <ol>${[...hist].reverse().map((h) => `<li><span class="muted">${esc(when(h.at))}${h.by ? ' · ' + esc(String(h.by).split('@')[0]) : ''}</span>
        <strong>${esc(h.interpretation || '—')}</strong>${h.confidence ? ` <span class="tag">${esc(h.confidence)}</span>` : ''}
        ${h.confidenceBasis ? `<br><span class="muted">${esc(h.confidenceBasis)}</span>` : ''}</li>`).join('')}</ol></details>`);
  }

  // Word lists (periods, objects …): say whether the value is a listed term, and offer the
  // thesaurus's own term for a synonym ("Posthole" → "Post hole")
  for (const f of def.fields.filter((x) => VOCAB[x.list] && !x.terms)) {
    const el = field(form, f.key);
    if (!el) continue;
    const terms = new Set(VOCAB[f.list].map(([v]) => v.toLowerCase()));
    const note = document.createElement('small');
    note.className = 'vocab-note';
    (el.closest('.combo') || el).after(note);
    const show = () => {
      const v = el.value.trim();
      const listed = terms.has(v.toLowerCase());
      const syn = !listed && v && conceptFor(f.list, v);
      note.classList.toggle('off', !!v && !listed && !syn);
      if (syn) {
        if (note.dataset.syn === syn.label) return; // don't swap the button under a finger
        note.dataset.syn = syn.label;
        note.innerHTML = `The thesaurus term is <strong>${esc(syn.label)}</strong> <button type="button" class="link vocab-use">Use it</button>`;
        note.querySelector('button').onclick = () => {
          el.value = syn.label;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        };
      } else {
        delete note.dataset.syn;
        note.textContent = !v ? '' : listed ? '✓ Listed term' : 'Not on the list: fine, but a listed term is easier to search and archive';
      }
    };
    el.addEventListener('input', show);
    el.addEventListener('change', show);
    show();
  }

  // Show/hide fields depending on other values (e.g. context type)
  const applyShowIf = () => {
    const current = readForm(form, def.fields, { ...record });
    for (const f of def.fields) {
      if (!f.showIf) continue;
      const el = form.querySelector(`[data-key="${f.key}"]`);
      if (el) el.hidden = !f.showIf(current, curProject);
    }
    // Tag lists that depend on other values (key observations follow the context type)
    for (const f of def.fields.filter((x) => x.type === 'tags' && x.optionsFor)) {
      const box = form.querySelector(`[data-key="${f.key}"] .tag-list`);
      const want = JSON.stringify(f.optionsFor(current));
      if (box && box.dataset.for !== want) { box.innerHTML = tagChips(f, current[f.key] || [], current); box.dataset.for = want; }
    }
  };
  form.addEventListener('change', applyShowIf);
  applyShowIf();

  // To finish: what this record still lacks (the same prompts as at save), live as you fill
  // it in. Tap one to jump to its box.
  const $todo = document.getElementById('todo-panel');
  if ($todo) {
    const drawTodo = () => {
      const items = checkList(type, readForm(form, def.fields, { ...record, relationships: record.relationships }));
      $todo.hidden = !items.length;
      const open = $todo.querySelector('details')?.open;
      $todo.innerHTML = items.length ? `<details${open ? ' open' : ''}><summary><span class="todo" aria-hidden="true">●</span>
          <strong>To finish (${items.length}):</strong> ${esc(items.map((x) => x.short).join(', '))}</summary>
        <ul>${items.map((x) => `<li>${x.key ? `<button type="button" class="link" data-jump="${esc(x.key)}">${esc(x.text)} ›</button>` : esc(x.text)}</li>`).join('')}</ul>
        <p class="muted small">Prompts, not rules: leave any that don’t apply. Tap one to go to it.</p></details>` : '';
      $todo.querySelectorAll('[data-jump]').forEach((b) => (b.onclick = () => {
        const k = b.dataset.jump;
        const el = k === 'rels' ? document.getElementById('rel-target') : form.querySelector(`[name="${k}"]`) || form.querySelector(`[data-key="${k}"]`);
        if (!el) return;
        focus.reveal(el);
        el.closest('details')?.setAttribute('open', '');
        el.scrollIntoView({ behavior: glide(), block: 'center' });
        if (el.focus) el.focus({ preventScroll: true });
      }));
    };
    let t;
    const later = () => { clearTimeout(t); t = setTimeout(drawTodo, 250); };
    form.addEventListener('input', later);
    form.addEventListener('change', later);
    form.addEventListener('rels-changed', later);
    drawTodo();
  }

  // Tap-to-build descriptions: colour, inclusions, cut profile pictures
  if (type === 'context') { attachBuilders(form); attachMunsell(form); }
  // Photos and drawings: tick contexts off the register, shown as [cut] / (fill)
  if (type === 'photo' || type === 'drawing' || type === 'photomodel') contextPicker(form, contexts);
  if (type === 'sheet') {
    contextPicker(form, allDrawings, 'sheetDrawings', {
      what: 'drawings', register: 'drawing', filter: 'Filter: number, type, context or description',
      label: (n) => 'D' + (bareNo(n) || n), small: (d) => d.description || d.drawingType, title: (d) => TYPES.drawing.summary(d),
      find: (d) => `D${d.number} ${d.drawingType || ''} ${d.contexts || ''} ${d.description || ''}`,
    });
    // What saving will do: make records for new numbers, and move drawings off other sheets
    const note = () => {
      const p = sheetPlan(field(form, 'sheetDrawings').value, allDrawings, sheetHas, record.number);
      document.getElementById('sheet-note').textContent = [
        p.bad.length && `Not a drawing number: ${p.bad.join(', ')}.`,
        p.make.length && `Not registered yet, so saving adds ${p.make.length === 1 ? 'it' : 'them'} to the drawing register: ${p.make.map((n) => 'D' + n).join(', ')}.`,
        p.move.length && `On another sheet now: ${p.move.map((d) => `D${d.number} (sheet ${d.sheet})`).join(', ')}.`,
      ].filter(Boolean).join(' ') || 'Pick registered drawings, or type a new number to add it to the drawing register.';
    };
    field(form, 'sheetDrawings').addEventListener('input', note);
    field(form, 'sheetDrawings').addEventListener('change', note);
    form.addEventListener('click', () => setTimeout(note)); // the picker's buttons
    note();
  }
  // GPS position (fieldwalking finds): starts by itself on a new record
  if (def.fields.some((f) => f.type === 'gps')) attachGPS(form, def.fields, isNew);
  // Boreholes and hazards: put the point on the site plan by hand (no GPS, or GPS not good enough)
  if (def.placeable) {
    const gf = def.fields.find((f) => f.type === 'gps');
    const box = gf && form.querySelector(`.gps-field[data-key="${gf.key}"]`);
    if (box) {
      box.insertAdjacentHTML('beforeend', `<button type="button" class="btn place-on-plan" id="place-on-plan">${icon('map')} <span>Place on the site plan</span></button>`);
      const $place = document.getElementById('place-on-plan');
      // Hazards drawn as a line or an area: the button draws the shape instead
      const shapeSel = field(form, 'shape');
      const drawShape = () => (shapeSel && ['Line', 'Area'].includes(shapeSel.value) ? shapeSel.value : null);
      const relabel = () => {
        const sh = drawShape();
        $place.querySelector('span').textContent = sh ? `${record.outline?.coords?.length ? 'Redraw' : 'Draw'} the ${sh.toLowerCase()} on the site plan` : 'Place on the site plan';
      };
      shapeSel?.addEventListener('change', relabel);
      relabel();
      $place.onclick = async () => {
        if (!(await save())) return;
        try { sessionStorage.setItem('fw:place', JSON.stringify({ id: record.id, back: `#/p/${pid}/${type}/${record.id}`, draw: drawShape() })); } catch {}
        location.hash = `#/p/${pid}/plan`;
      };
    }
  }
  // Fieldwalking and metal detecting: tag a new find with the walk in progress, and fill in
  // the field / area from the fieldwalking areas drawn in QGIS (until the recorder types their own)
  const walkedFind = type === 'fieldwalk' || type === 'detect';
  if (walkedFind || type === 'conditions') {
    const w = walk.activeWalk();
    if (isNew && !draft && walkedFind && w?.projectId === pid && field(form, 'walkId')) field(form, 'walkId').value = w.id;
    const $area = field(form, 'area');
    let typed = !isNew || !!$area?.value;
    $area?.addEventListener('input', () => { typed = true; });
    const fill = async (e, n) => {
      if (typed || !$area || !Number.isFinite(e)) return;
      const a = await fieldwalkAreaAt(project, e, n);
      if (a && !typed) $area.value = a;
    };
    if (walkedFind) form.addEventListener('change', (ev) => {
      if (ev.target.name !== 'location') return;
      try { const p = JSON.parse(ev.target.value || 'null'); if (p) fill(p.easting, p.northing); } catch {}
    });
    else if (isNew) {
      const fix = walk.lastFix();
      if (fix && Number.isFinite(fix.e)) fill(fix.e, fix.n);
      else navigator.geolocation?.getCurrentPosition((p) => {
        const { easting, northing } = wgs84ToBNG(p.coords.latitude, p.coords.longitude);
        fill(easting, northing);
      }, () => {}, { enableHighAccuracy: true, maximumAge: 120000, timeout: 30000 });
    }
  }
  // Hand-drawn plan and section sketches (contexts), and the diary sketch
  if (def.fields.some((f) => f.type === 'sketch')) {
    const which = () => (def.noNumber ? [field(form, 'date')?.value && niceDate(field(form, 'date').value), field(form, 'time')?.value].filter(Boolean).join(' ')
      : field(form, 'number')?.value || record.number || '');
    attachSketches(form, def.fields, (f) => `${project.siteCode} · ${def.label} ${which()} · ${f.label}`);
  }

  // Photos: the whiteboard as it should be written, filled in live
  if (type === 'photo') {
    const $board = document.getElementById('board');
    const drawBoard = () => {
      const v = (k) => String(field(form, k)?.value ?? '').trim();
      const nos = v('contexts').split(/[\s,;]+/).filter(Boolean);
      const ctxs = nos.map((n) => contexts.find((x) => bareNo(x.number) === bareNo(n)));
      const first = ctxs.find(Boolean);
      $board.innerHTML = photoBoardHTML({
        siteCode: project.siteCode,
        where: first?.trench ? `TR ${first.trench}` : first?.area ? `AREA ${first.area}` : '',
        contexts: nos.map((n, i) => ctxLabel(n, ctxs[i])).join(' '),
        date: v('date'), scales: v('scales'),
      });
    };
    form.addEventListener('input', drawBoard);
    form.addEventListener('change', drawBoard);
    drawBoard();
  }

  // Interventions: the surveyor's Tyvek label, from the records in its contexts
  if (type === 'intervention') {
    const $tag = document.getElementById('survey-tag');
    const [allCtx, drawings, finds] = await Promise.all(['context', 'drawing', 'find'].map((t) => db.records(pid, t)));
    const live = (list) => list.filter((r) => !r.deleted);
    const drawTag = () => {
      const n = bareNo(field(form, 'number')?.value);
      const ctxNos = n ? live(allCtx).filter((c) => bareNo(c.intervention) === n).map((c) => bareNo(c.number)) : [];
      const inInt = (r) => ctxNos.includes(bareNo(r.context));
      const byNo = (a, b) => numericSort(bareNo(a.number), bareNo(b.number));
      const dwg = live(drawings).filter((d) => (n && bareNo(d.intervention) === n) || String(d.contexts ?? '').split(/[\s,;]+/).some((c) => c && ctxNos.includes(bareNo(c)))).sort(byNo);
      const sf = live(finds).filter(inInt).sort(byNo);
      const miss = (what) => `<span class="missing">${esc(what)}</span>`;
      const line = (label, items, none) => `<div class="tyvek-line"><span class="tyvek-key">${label}</span><span class="tyvek-items">${items.length ? items.join(' ') : miss(none)}</span></div>`;
      $tag.innerHTML = `<div class="tyvek tall" role="img" aria-label="Surveyor’s label for intervention ${esc(n)}">
        <span class="tyvek-hole"></span>
        <div class="tyvek-site">${project.siteCode ? esc(project.siteCode) : miss('site code?')}</div>
        <div class="tyvek-site">${n ? `INT ${esc(n)}` : miss('intervention no.?')}</div>
        ${line('DWG', dwg.map((d) => `<span class="tyvek-item">D${esc(bareNo(d.number))}</span>`), 'no drawings yet')}
        ${line('SF', sf.map((f) => `<span class="tyvek-item">SF${esc(bareNo(f.number))}</span>`), 'no small finds yet')}
      </div>`;
    };
    form.addEventListener('input', drawTag);
    drawTag();
  }

  // Picking an intervention fills in its feature (if the feature box is empty).
  const $int = field(form, 'intervention'), $feat = field(form, 'feature');
  const featureHidden = def.fields.some((f) => f.key === 'feature' && f.hidden);

  // Finds bags and sample tubs: what to write on each white strip, filled in live
  if (BAG_TYPES.includes(type)) {
    const $bag = document.getElementById('bag');
    // [value, what it is]; a required value that's missing shows in red ("context?")
    // A small find number goes in a triangle: just the number, no "SF"
    const tri = (n) => ({ html: `<span class="bag-v"><span class="tri"><svg viewBox="0 0 60 52" aria-hidden="true"><polygon points="30,3 57,49 3,49" /></svg><span>${esc(n)}</span></span></span>` });
    const cell = ([v, what]) => v?.html ? v.html : v ? `<span class="bag-v">${esc(v)}</span>` : what ? `<span class="bag-v missing">${esc(what)}?</span>` : '<span></span>';
    const drawBag = () => {
      const v = (k) => String(field(form, k)?.value ?? '').trim();
      const c = bareNo(v('context'));
      const ctx = c ? contexts.find((x) => bareNo(x.number) === c) : null;
      const where = ctx?.trench ? `Tr ${ctx.trench}` : ctx?.area || '';
      const own = v('number') ? def.prefix + v('number') : '';
      const n = Number(v('containers'));
      const cno = c ? `(${v('context').trim().replace(/^[[(]\s*|\s*[\])]$/g, '').replace(/^[A-Za-z]+\s*/, '')})` : ''; // contexts go in round brackets: (1000)
      const rows = [[[project.siteCode, 'site code'], [where, 'trench / area']]];
      // Fragment count and the date it was recorded, as written on site: x14 · 09/12/2026
      const frags = v('count') ? `x${v('count')}` : '';
      const day = /^\d{4}-\d{2}-\d{2}$/.test(v('date')) ? v('date').split('-').reverse().join('/') : v('date');
      if (type === 'bulk') rows.push([[cno, 'context'], [v('material'), 'finds type']], [[frags, 'count'], [day, 'date']]);
      if (type === 'fieldwalk' || type === 'detect') {
        // Site code and field; the find number; the grid position (backup if the record and bag get parted)
        let pos = null;
        try { pos = JSON.parse(v('location') || 'null'); } catch {}
        const grid = Number.isFinite(pos?.easting) ? `E ${Math.round(pos.easting)} N ${Math.round(pos.northing)}` : '';
        const one = (val, what) => `<div class="bag-strip one">${cell([val, what])}</div>`;
        $bag.innerHTML = '<div class="bag-seal"></div>'
          + `<div class="bag-strip">${cell([project.siteCode, 'site code'])}${cell([v('area'), 'field'])}</div>`
          + one(own, 'find no.') + one(grid, 'GPS position');
        return;
      }
      if (type === 'find') rows.push([[cno, 'context'], [v('number') ? tri(v('number')) : '', 'find no.']], [[v('material'), 'find type'], [frags, 'count']]);
      if (type === 'sample') {
        // Tyvek labels, one per bucket: site code; (context) and the sample number in a diamond; 1/4, 2/4…
        const total = n >= 1 ? Math.floor(n) : 0;
        const shown = Math.min(Math.max(total, 1), 12);
        const kind = v('sampleType').replace(/\s*\(.*\)\s*$/, ''); // "Bulk (environmental)" is written just "Bulk"
        const miss = (what) => `<span class="missing">${esc(what)}?</span>`;
        const label = (i) => `<div class="tyvek" role="img" aria-label="Label ${total ? `${i} of ${total}` : ''}">
          <span class="tyvek-hole"></span>
          <div class="tyvek-site">${project.siteCode ? esc(project.siteCode) : miss('site code')}</div>
          <div class="tyvek-row">${cno ? `<span class="tyvek-ctx">${esc(cno)}</span>` : miss('context')}
            ${v('number') ? `<span class="tyvek-diamond"><span>${esc(v('number'))}</span></span>` : miss('sample no.')}</div>
          <div class="tyvek-foot"><span>${esc(kind)}</span><span class="tyvek-count">${total ? `${i}/${total}` : miss('buckets')}</span></div></div>`;
        $bag.innerHTML = Array.from({ length: shown }, (_, k) => label(k + 1)).join('')
          + (total > shown ? `<p class="muted">…and ${total - shown} more, up to ${total}/${total}</p>` : '');
        return;
      }
      $bag.innerHTML = '<div class="bag-seal"></div>' + rows.map((r) => `<div class="bag-strip">${r.map(cell).join('')}</div>`).join('');
    };
    form.addEventListener('input', drawBag);
    form.addEventListener('change', drawBag);
    drawBag();
  }
  if ($int && $feat && registers.intervention) {
    $int.addEventListener('change', () => {
      const i = registers.intervention.find((r) => String(r.number) === $int.value.trim());
      if (i?.feature && (featureHidden || !$feat.value.trim())) $feat.value = i.feature;
    });
  }
  // Bulk finds, drawings and photogrammetry models: the intervention is the context's
  followContexts(form, type, contexts);
  document.getElementById('rel-me') && field(form, 'number').addEventListener('input', (e) => { document.getElementById('rel-me').textContent = e.target.value; });
  // + Small find / Bulk find / Sample from a context sheet: filled in, and back here after saving
  for (const b of document.querySelectorAll('[data-add]')) b.onclick = () => {
    const fields = b.dataset.add === 'photo' || b.dataset.add === 'photomodel' ? { contexts: String(record.number) } : b.dataset.add === 'drawing' ? { sheet: String(record.number) } : { context: String(record.number) };
    try {
      sessionStorage.setItem('fw:prefill', JSON.stringify({ type: b.dataset.add, fields }));
      sessionStorage.setItem('fw:back', location.hash);
    } catch {}
    location.hash = `#/p/${pid}/${b.dataset.add}/new`;
  };

  if (def.fields.some((f) => f.type === 'staff')) await staffList(form, pid, type, record);
  if (def.fields.some((f) => f.type === 'boreholeLog')) {
    const others = await db.records(pid, type);
    bh.logEditor(form, {
      unitNames: others.flatMap((r) => (Array.isArray(r.log) ? r.log : []).map((u) => String(u.unit || '').trim())).filter(Boolean),
      taken: bh.contextNumbersIn(others, record?.id), sameAs: bh.sameAsIn(others, record?.id),
      get: () => ({ groundLevel: field(form, 'groundLevel')?.value, finalDepth: field(form, 'finalDepth')?.value, waterStrike: field(form, 'waterStrike')?.value, samples: jsonOf(field(form, 'samples')) }),
    });
    bh.samplesEditor(form, { log: () => jsonOf(field(form, 'log')), taken: bh.sampleNumbersIn(others, record?.id) });
  }
  if (def.fields.some((f) => f.type === 'testpitLog')) {
    const others = await db.records(pid, type);
    const pitNo = () => String(field(form, 'number')?.value || record?.number || '').replace(/^tp/i, '').trim();
    // Context sheets on the project: the pit's own (made from its log) and any others with the same number
    let ctxs = (await db.records(pid, 'context')).filter((c) => !c.deleted);
    const taken = tp.contextNumbersIn(others, record?.id);
    for (const c of ctxs) {
      const n = bareNo(c.number).toLowerCase();
      if (n && !taken.has(n) && String(c.testPit ?? '').replace(/^tp/i, '') !== pitNo()) taken.set(n, c.testPit ? `TP${String(c.testPit).replace(/^tp/i, '')}` : 'a context sheet');
    }
    // Finds bag labels: a panel under the log, kept up to date as the log changes
    const $logSec = form.querySelector('.tp-log')?.closest('details');
    if ($logSec) $logSec.insertAdjacentHTML('afterend', '<details class="sect tp-bags-panel"><summary>Finds bag labels</summary><div class="tp-bags"></div></details>');
    tp.logEditor(form, {
      taken, pitNo, site: project.siteCode || '',
      get: () => ({ finalDepth: field(form, 'finalDepth')?.value, date: field(form, 'date')?.value, recorder: field(form, 'recorder')?.value,
        length: field(form, 'length')?.value, width: field(form, 'width')?.value }),
      sheets: () => new Map(ctxs.filter((c) => !String(c.testPit ?? '') || String(c.testPit).replace(/^tp/i, '') === pitNo())
        .map((c) => [bareNo(c.number).toLowerCase(), { id: c.id }])),
      makeSheets: async (list) => {
        for (const d of list) {
          const rec = { id: uid(), projectId: pid, type: 'context', ...d, relationships: d.relationships || [] };
          if (!rec.recorder) rec.recorder = pref.get('recorder') || cloud.member?.initials || '';
          if (!rec.date) rec.date = today();
          await db.save('records', rec);
          ctxs.push(rec);
        }
        sync.syncSoon();
        toast(`${list.length} context sheet${list.length === 1 ? '' : 's'} made from the log. Check them: composition and inclusions are still to fill in.`);
      },
      openSheet: (id) => { try { sessionStorage.setItem('fw:back', location.hash); } catch {} location.hash = `#/p/${pid}/context/${id}`; },
    });
  }

  // Relationships
  if (type === 'context') {
    const $rels = document.getElementById('rels');
    // "Fill of" and "Filled by" on the sheet are the FILLS / is FILLED BY entries in the list
    const fillFields = [['fillOf', 'fills'], ['filledBy', 'filledBy']].map(([key, rel]) => [field(form, key), rel]).filter(([el]) => el);
    const draw = () => {
      form.dispatchEvent(new CustomEvent('rels-changed'));
      for (const [el, rel] of fillFields) if (document.activeElement !== el) el.value = record.relationships.filter((r) => r.rel === rel).map((r) => r.target).join(', ');
      $rels.innerHTML = record.relationships.length
        ? record.relationships.map((r, i) => `<li>${esc(field(form, 'number').value.trim() || record.number)} ${esc(RELATIONSHIPS[r.rel] || r.rel)} <strong>${esc(r.target)}</strong>
            <button type="button" class="cert${r.certainty ? ' unsure' : ''}" data-i="${i}" title="How sure — tap to change">${esc(r.certainty || 'Certain')}</button>
            <button type="button" class="x" data-i="${i}" aria-label="Remove">✕</button></li>`).join('')
        : '<li class="muted">None yet</li>';
      $rels.querySelectorAll('.x').forEach((b) => (b.onclick = () => { record.relationships.splice(+b.dataset.i, 1); draw(); }));
      $rels.querySelectorAll('.cert').forEach((b) => (b.onclick = () => {
        const r = record.relationships[+b.dataset.i];
        const next = CONFIDENCE[(CONFIDENCE.indexOf(r.certainty || 'Certain') + 1) % CONFIDENCE.length];
        if (next === 'Certain') delete r.certainty; else r.certainty = next;
        draw();
      }));
    };
    for (const [el, rel] of fillFields) el.addEventListener('change', () => {
      const me = String(field(form, 'number').value).trim();
      const want = [...new Set(el.value.split(/[\s,;&/+]+|\band\b/i).map((x) => x.replace(/[()[\]]/g, '').trim()).filter((x) => x && x !== me))];
      record.relationships = [...record.relationships.filter((r) => r.rel !== rel || want.includes(r.target)),
        ...want.filter((t) => !record.relationships.some((r) => r.rel === rel && r.target === t)).map((target) => ({ rel, target }))];
      el.value = want.join(', ');
      draw();
    });
    draw();
    const add = () => {
      const rel = document.getElementById('rel-type').value;
      const $t = document.getElementById('rel-target');
      const target = $t.value.trim();
      if (!target) return;
      if (target === String(field(form, "number").value).trim()) return toast('A context can’t relate to itself', 'err');
      const cert = document.getElementById('rel-cert').value;
      if (!record.relationships.some((r) => r.rel === rel && r.target === target)) record.relationships.push({ rel, target, ...(cert !== 'Certain' ? { certainty: cert } : {}) });
      $t.value = '';
      $t.focus();
      draw();
    };
    document.getElementById('rel-add').onclick = add;
    document.getElementById('rel-target').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
  }

  // Photogrammetry: the control points, and the set of full-size photos
  if (def.fields.some((f) => f.type === 'gcps')) {
    const cache = project.siteCode ? await db.get('layers', project.siteCode) : null;
    attachGcps(form, { number: () => field(form, 'number').value, feats: cache?.layers?.[GCP_LAYER] || [], saved: original });
  }
  if (def.photoSet) attachPhotoSet(form, {
    saved: existingImages, pending: pendingImages, removed: removedImages, toast, touch: () => keep.touch(),
    count: (n) => { const el = field(form, 'photoCount'); el.value = n; el.dispatchEvent(new Event('change', { bubbles: true })); },
    make: (file) => ({ id: uid(), recordId: record.id, projectId: pid, name: file.name, mime: file.type, blob: file }),
    fetchFile: (f) => sync.downloadFile(f),
    storeThumb: async (f) => { const cur = await db.get('files', f.id); if (cur) await db.put('files', { ...cur, thumb: f.thumb }); },
  });

  // Images
  if (def.hasImages) {
    const $thumbs = document.getElementById('thumbs');
    const drawThumbs = () => {
      const items = [...existingImages.filter((f) => !removedImages.includes(f.id)), ...pendingImages];
      $thumbs.innerHTML = '';
      for (const f of items) {
        const fig = document.createElement('figure');
        if (isPdf(f)) { // a document (e.g. the RAMS): a tile that opens it
          const tile = document.createElement('button');
          tile.type = 'button';
          tile.className = 'pdf-tile';
          tile.innerHTML = `<b>PDF</b><span>${esc(f.name || 'document.pdf')}</span>`;
          tile.onclick = async () => {
            const blob = f.blob || (await sync.downloadFile(f).catch(() => null));
            if (!blob) return toast('Not downloaded yet: try again with signal', 'err');
            f.blob = blob;
            window.open(URL.createObjectURL(blob), '_blank');
          };
          const x = document.createElement('button');
          x.type = 'button';
          x.className = 'x';
          x.textContent = '✕';
          x.setAttribute('aria-label', 'Remove document');
          x.onclick = () => { const i = pendingImages.indexOf(f); if (i >= 0) pendingImages.splice(i, 1); else removedImages.push(f.id); drawThumbs(); };
          fig.classList.add('doc');
          fig.append(tile, x);
          $thumbs.append(fig);
          continue;
        }
        const img = document.createElement('img');
        img.alt = f.name || 'Photo';
        // Notebook pictures show with their drawing on
        const show = async (blob) => {
          const marks = def.annotate ? record.pics?.[f.id]?.marks : null;
          img.src = URL.createObjectURL(marks ? await composeImage(blob, marks) : blob);
        };
        if (f.blob) {
          show(f.blob);
        } else {
          // Taken on another phone: download it now (and keep it for offline).
          fig.classList.add('loading');
          sync.downloadFile(f).then((blob) => {
            fig.classList.remove('loading');
            if (blob) { f.blob = blob; show(blob); } else fig.classList.add('offline');
          });
        }
        img.onclick = () => img.src && window.open(img.src, '_blank');
        if (def.annotate) {
          const pen = document.createElement('button');
          pen.type = 'button';
          pen.className = 'pen';
          pen.textContent = '✎';
          pen.title = pen.ariaLabel = 'Draw on this picture';
          pen.onclick = () => annotate(f);
          const dl = document.createElement('button');
          dl.type = 'button';
          dl.className = 'dl';
          dl.textContent = '⤓';
          dl.title = dl.ariaLabel = 'Save the picture with its drawing';
          dl.onclick = async () => {
            if (!f.blob) return toast('Not downloaded yet', 'err');
            const out = await composeImage(f.blob, record.pics?.[f.id]?.marks);
            const ext = out.type === 'image/png' ? 'png' : 'jpg';
            download(`${(f.name || 'picture').replace(/\.[a-z0-9]+$/i, '')}${record.pics?.[f.id]?.marks ? '-annotated' : ''}.${ext}`, out);
          };
          fig.append(pen, dl);
        }
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'x';
        x.textContent = '✕';
        x.setAttribute('aria-label', 'Remove image');
        x.onclick = () => {
          const i = pendingImages.indexOf(f);
          if (i >= 0) pendingImages.splice(i, 1);
          else removedImages.push(f.id);
          drawThumbs();
        };
        fig.append(img, x);
        $thumbs.append(fig);
      }
    };
    // Draw on a notebook picture. The lines are kept in the note (pics[file id].marks), not in the picture.
    const annotate = async (f) => {
      if (!f.blob) return toast('Not downloaded yet', 'err');
      const marks = await annotateImage(f.blob, record.pics?.[f.id]?.marks, recName(type, record) || 'Draw on the picture');
      const pic = { ...record.pics?.[f.id] };
      if (marks) pic.marks = marks; else delete pic.marks;
      record.pics = { ...record.pics, [f.id]: pic };
      if (pendingImages.includes(f)) keep.touch();
      // Already saved: keep the drawing straight away (the rest of the form still waits for Save)
      if (!isNew && !pendingImages.includes(f)) {
        const stored = await db.get('records', record.id);
        if (stored) { stored.pics = { ...stored.pics, [f.id]: pic }; await db.save('records', stored); sync.syncSoon(); if (original) original.pics = structuredClone(stored.pics); }
      }
      drawThumbs();
    };
    drawThumbs();
    if (def.annotate) {
      const want = ss.get(ANNOTATE);
      ss.del(ANNOTATE);
      const f = want && existingImages.find((x) => x.id === want);
      if (f) setTimeout(() => annotate(f), 50);
      document.getElementById('img-snap').onclick = async () => {
        if (!(await save())) return;
        ss.set(SNAP_NOTE, record.id);
        location.hash = `#/p/${pid}/plan`;
      };
    }
    const addImages = async (e) => {
      for (const file of e.target.files) {
        if (isPdf(file)) {
          if (!def.docs) { toast('Only pictures here', 'err'); continue; }
          if (file.size > 25 * 1024 * 1024) { toast(`${file.name} is over 25 MB`, 'err'); continue; }
          pendingImages.push({ id: uid(), recordId: record.id, projectId: pid, name: file.name, mime: 'application/pdf', blob: file });
          continue;
        }
        if (!isPicture(file)) { toast(`${file.name} isn’t a photo the app can keep`, 'err'); continue; }
        const blob = await shrink(file, def.imageMax || 2000, def.imageMax ? 0.92 : 0.85);
        pendingImages.push({ id: uid(), recordId: record.id, projectId: pid, name: file.name, mime: blob.type || file.type, blob });
      }
      e.target.value = '';
      drawThumbs();
      keep.touch();
    };
    document.getElementById('img').onchange = addImages;
    document.getElementById('img-file').onchange = addImages;
  }

  // Save
  const save = async () => {
    // A relationship typed but not added yet: add it, rather than lose it
    const $rt = document.getElementById('rel-target');
    if ($rt?.value.trim()) {
      const typed = `${document.getElementById('rel-type').selectedOptions[0]?.text || ''} ${$rt.value.trim()}`;
      document.getElementById('rel-add').click();
      if ($rt.value.trim()) return false;          // it couldn't be added (e.g. its own number)
      toast(`Relationship added: ${typed}`);
    }
    const number = String(field(form, "number").value).trim();
    if (!number) { toast('Number is required', 'err'); focus.reveal(field(form, 'number')); field(form, "number").focus(); return false; }
    for (const f of def.fields) {
      const el = field(form, f.key);
      const hidden = el && el.closest('.field')?.hidden;
      if (f.required && el && !hidden && !el.value.trim()) {
        toast(`${f.label} is required`, 'err');
        focus.reveal(el);
        el.closest('details')?.setAttribute('open', '');
        el.focus();
        return false;
      }
    }
    // Quality prompts: things worth a second look. Asked once per set of issues
    // (not a gate: the recorder knows the deposit, the app doesn't).
    if (def.check) {
      const issues = checkList(type, readForm(form, def.fields, { ...record, relationships: record.relationships })).map((x) => x.text);
      const ack = issues.join('|');
      if (issues.length && ack !== record.qualityAck
        && !(await ask('Worth a second look before saving', { items: issues,
          body: 'Not a problem if you’ve thought about it: <strong>Save anyway</strong> won’t ask about these again.',
          ok: 'Save anyway', cancel: 'Back to the form' }))) return false;
      if (issues.length) record.qualityAck = ack; else delete record.qualityAck;
    }
    if (type === 'walk') {
      // The route belongs to the tracker: keep the latest one, not the copy from when the form opened
      const live = walk.activeWalk();
      const latest = live?.id === record.id ? live : await db.get('records', record.id);
      if (latest) { record.track = latest.track; record.active = latest.active; if (!record.endTime && latest.endTime) record.endTime = latest.endTime; }
    }
    const siblings = await db.records(pid, type);
    if (type === 'bulk') {
      // One entry per context and finds type: add to the existing bag instead
      const ctxNo = bareNo(field(form, 'context')?.value), mat = field(form, 'material')?.value;
      const same = siblings.find((r) => r.id !== record.id && bareNo(r.context) === ctxNo && r.material === mat);
      if (same) {
        if (await ask(`${recName(type, same)} is already recorded`, { body: 'Open it to add to its count and weight?', ok: 'Open it' })) location.hash = `#/p/${pid}/${type}/${same.id}`;
        return false;
      }
    } else if (def.uniqueKey) {
      const draft = { ...readForm(form, def.fields, {}), number };
      const same = siblings.find((r) => r.id !== record.id && def.uniqueKey(r) === def.uniqueKey(draft));
      if (same && def.noNumber) {
        // e.g. one staff log per day: open the one already there
        if (await ask(`There is already a ${lowerLabel(def.label)} for ${recName(type, same)}`, { ok: 'Open it' })) location.hash = `#/p/${pid}/${type}/${same.id}`;
        return false;
      }
      if (same) { toast(`${def.label} ${recName(type, same)} is already logged`, 'err'); return false; }
    } else if (siblings.some((r) => r.id !== record.id && String(r.number) === number)) {
      toast(`${def.label} ${def.prefix}${number} already exists`, 'err');
      return false;
    }
    const renumbered = !!original && !def.noNumber && String(original.number) !== number;
    // A number from someone else's block: only if they've agreed
    if (!def.noNumber && (isNew || renumbered)) {
      const b = blocks.blockOf(project, type, number);
      if (b && !blocks.sameWho(b.who, me()) && !(await ask(`${def.label} ${def.prefix}${number} is in ${b.who}’s block (${b.from}–${b.to})`, {
        body: `Use it anyway? Only if ${esc(b.who)} has agreed, or two people could record the same number.`, ok: 'Use it anyway' }))) return false;
    }

    // Renumbering: carry the records and shapes that point at the old number across.
    // If the old number is a duplicate (two phones offline), the recorder picks which are this one's.
    const carry = [];
    let skipShapes = new Set();
    if (renumbered) {
      const old = String(original.number);
      for (const t of Object.keys(TYPES)) {
        const keys = refKeys(t, type);
        if (!keys.length) continue;
        const list = t === type ? siblings : await db.records(pid, t);
        for (const r of list) if (r.id !== record.id) for (const f of keys) {
          if (hasRef(r[f.key], old)) {
            const about = String(TYPES[t].summary(r) || '').replace(/\s*—?\s*context \S+/i, '').slice(0, 40);
            carry.push({ kind: 'field', rec: r, key: f.key, label: `${TYPES[t].label} ${recName(t, r)}${about ? ' · ' + about : ''} (${lowerLabel(f.label)})` });
          }
        }
      }
      if (type === 'context') {
        // Other contexts' relationships to it (the reciprocals of its own relationships always follow)
        const own = new Set((original.relationships || []).map((x) => `${RECIPROCAL[x.rel]}|${bareNo(x.target)}`));
        for (const c of siblings) if (c.id !== record.id) (c.relationships || []).forEach((x, i) => {
          if (bareNo(x.target) === bareNo(old) && !own.has(`${x.rel}|${bareNo(c.number)}`)) {
            carry.push({ kind: 'rel', rec: c, i, label: `Context ${c.number} ${RELATIONSHIPS[x.rel] || x.rel} ${old}` });
          }
        });
      }
      const cache = project.siteCode ? await db.get('layers', project.siteCode) : null;
      for (const e of recordToShapes(type, original, { ...original, number }, cache)) {
        carry.push({ kind: 'shape', id: `${e.layer}|${e.key}`, label: `Site plan: ${layerLabel(e.layer)} (feature ${e.key})` });
      }
      if (carry.length) {
        const dupe = siblings.some((r) => r.id !== record.id && String(r.number) === old);
        const ticked = await pickDialog({
          title: `Renumber ${lowerLabel(def.label)} ${def.prefix}${old} → ${def.prefix}${number}`,
          intro: dupe
            ? `<strong>There are two ${esc(def.plural.toLowerCase())} numbered ${esc(old)}</strong> (probably from two phones offline). Tick only the records and shapes that belong to <em>this</em> one; the rest stay with the other ${esc(old)}.`
            : `These point at ${esc(def.prefix + old)}. Ticked ones change to ${esc(def.prefix + number)}.`,
          items: carry, checked: !dupe, ok: 'Renumber',
        });
        if (!ticked) return false;
        carry.forEach((c, i) => { c.on = ticked.has(i); });
        skipShapes = new Set(carry.filter((c) => c.kind === 'shape' && !c.on).map((c) => c.id));
      }
    }

    // Numbers from other registers must have been issued (checked out) first.
    const checkOut = [];
    for (const f of def.fields.filter((x) => x.type === 'ref' && !x.hidden)) {
      const el = field(form, f.key);
      const n = el?.value.trim();
      if (!n || el.closest('.field')?.hidden) continue;
      const reg = await db.records(pid, f.refType);
      if (reg.some((r) => String(r.number) === n)) continue;
      const t = TYPES[f.refType];
      if (!(await ask(`${t.label} ${t.prefix}${n} hasn’t been issued yet`, {
        body: `Check it out of the ${lowerLabel(t.label)} register now? You can fill in its details later.`, ok: 'Check it out' }))) {
        focus.reveal(el);
        el.focus();
        return false;
      }
      checkOut.push([f.refType, n]);
    }

    // The drawings listed on a sheet: check the numbers, and ask before taking any off another sheet
    let onSheet = null;
    if (type === 'sheet') {
      onSheet = sheetPlan(field(form, 'sheetDrawings').value, await db.records(pid, 'drawing'), sheetHas, original?.number ?? number, number);
      if (onSheet.bad.length) { toast(`Not a drawing number: ${onSheet.bad.join(', ')}`, 'err'); focus.reveal(field(form, 'sheetDrawings')); field(form, 'sheetDrawings').focus(); return false; }
      if (onSheet.move.length && !(await ask(`Move to sheet ${number}?`, {
        items: onSheet.move.map((d) => `D${d.number} is on sheet ${d.sheet}`), body: 'A drawing can only be on one sheet.', ok: 'Move' }))) return false;
    }

    if (lockedOut()) return false;
    readForm(form, def.fields, record);
    if (IVN_FROM[type]) setIvn(record, contexts);
    // A changed interpretation keeps the earlier one, so the record shows how thinking developed
    if (def.history && original && def.history.some((k) => original[k])
      && def.history.some((k) => String(original[k] ?? '') !== String(record[k] ?? ''))) {
      record.interpretationHistory = [...(original.interpretationHistory || []), {
        ...Object.fromEntries(def.history.map((k) => [k, original[k] ?? ''])),
        by: original.recorder || original.updatedBy || '', at: original.updated || original.date || '',
      }];
    }
    // Change history: who changed which fields, and what they were (js/history.js)
    const after = { ...record, number: /^\d+$/.test(number) && !def.runField ? Number(number) : number };
    if (logChanges(type, original, after, editor())) record.changeLog = after.changeLog;
    if (featureHidden && record.intervention) {
      const i = (await db.records(pid, 'intervention')).find((r) => String(r.number) === String(record.intervention));
      if (i?.feature) record.feature = i.feature;
    }
    // JPEG numbers stay as typed, so 0101 keeps its leading zero
    record.number = /^\d+$/.test(number) && !def.runField ? Number(number) : number;
    if (record.recorder) pref.set('recorder', record.recorder);
    if (def.runField && record[def.runField]) pref.set('run:' + type, String(record[def.runField]).trim());

    const moved = new Set();
    for (const c of carry.filter((x) => x.on && x.kind !== 'shape')) {
      if (c.kind === 'field') c.rec[c.key] = swapRef(c.rec[c.key], original.number, number);
      else c.rec.relationships[c.i].target = number;
      moved.add(c.rec);
    }
    for (const r of moved) await db.save('records', r);

    for (const [t, n] of checkOut) {
      const id = uid();
      surveyFresh.add(id);
      await db.save('records', {
        id, projectId: pid, type: t, number: /^\d+$/.test(n) ? Number(n) : n,
        recorder: record.recorder || '', date: today(), relationships: [],
        notes: `Number issued from ${lowerLabel(def.label)} ${def.noNumber ? recName(type, record) : def.prefix + number}`,
        ...(t === 'intervention' && record.feature ? { feature: record.feature } : {}),
      });
    }

    def.derive?.(record);
    if (isNew) surveyFresh.add(record.id);
    if (record.pics) for (const id of removedImages) delete record.pics[id];
    await db.save('records', record);
    for (const f of pendingImages) await db.save('files', f);
    for (const id of removedImages) await db.removeFile(id);
    await keep.done();
    if (type === 'context') { await syncReciprocals(pid, original, record, siblings); await ivnFollows(pid, original, record); }

    const madeDrawings = onSheet ? await saveSheetDrawings(project, record, onSheet) : [];

    // Shapes on the site plan that are this record follow the edit (number, context, trench…)
    let shapeMsg = '';
    if (original && project.siteCode) {
      const cache = await db.get('layers', project.siteCode);
      const edits = recordToShapes(type, original, record, cache).filter((e) => !skipShapes.has(`${e.layer}|${e.key}`));
      if (edits.length) {
        const ok = await sync.setGisValues(project.siteCode, edits);
        const n = edits.length === 1 ? 'shape' : `${edits.length} shapes`;
        shapeMsg = ok ? ` · ${n} updated` : ` · ${n} update at the next sync`;
      }
    }

    // local only: sorts recently-used projects to the top (fresh copy, so blocks
    // or details that arrived by sync while the form was open aren't overwritten)
    const fresh = await db.get('projects', pid);
    if (fresh) { fresh.updated = record.updated; await db.put('projects', fresh); }
    sync.syncSoon();
    const issued = [...checkOut.map(([t, n]) => `${lowerLabel(TYPES[t].label)} ${n}`), ...madeDrawings.map((n) => `D${n}`)].join(', ');
    const carried = moved.size ? ` · ${moved.size} linked record${moved.size === 1 ? '' : 's'} renumbered` : '';
    toast(`${def.noNumber || def.name ? def.label + ' ' + recName(type, record) : `${def.label} ${def.prefix}${record.number}`} saved${issued ? ` · issued ${issued}` : ''}${carried}${shapeMsg}`);
    return true;
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    if (await save()) location.hash = backTo;
  };
  if (def.email) document.getElementById('note-email').onclick = async () => {
    if (!(await save())) return;
    const pics = def.hasImages ? [...existingImages.filter((f) => !removedImages.includes(f.id)), ...pendingImages] : [];
    emailNote(project, type, record, pics);
  };
  if (document.getElementById('save-new')) document.getElementById('save-new').onclick = async () => {
    if (!(await save())) return;
    // Next bulk find from the same context: keep the context filled in
    if (type === 'bulk') try { sessionStorage.setItem('fw:prefill', JSON.stringify({ type, fields: { context: record.context } })); } catch {}
    // Next shot (e.g. the same view without the board) keeps everything but the JPEG number
    if (type === 'photo') try { sessionStorage.setItem('fw:prefill', JSON.stringify({ type, fields: { subject: record.subject, contexts: record.contexts, facing: record.facing, scales: record.scales, recorder: record.recorder } })); } catch {}
    const next = `#/p/${pid}/${type}/new`;
    if (location.hash === next) route(); else location.hash = next;
  };
  const del = document.getElementById('del');
  if (del) del.onclick = async () => {
    if (!(await ask(`Delete ${lowerLabel(def.label)} ${def.noNumber || def.name ? recName(type, record) : def.prefix + record.number}${cloud.enabled ? ' for the whole team' : ''}?`, { ok: 'Delete', danger: true })) || lockedOut()) return;
    await db.deleteRecord(record.id);
    await keep.done();
    sync.syncSoon();
    toast('Deleted');
    location.hash = backTo;
  };
  keep.ready();
  resumeStep = null;
  if (!isNew && cloud.enabled && cloud.user && form.isConnected && location.hash === startHash) lockForm();

  function lockedOut() {
    if (!lock?.blocked) return false;
    toast('Not saved: this record is locked. What you typed is kept.', 'err');
    return true;
  }
  /** First to open the record has it; for anyone else the form is greyed out until they finish. */
  function lockForm() {
    let $note = null;
    // Someone may have saved it since this phone last synced: fetch that, and draw the form again
    const reload = async (s, always) => {
      const behind = async () => { const r = await db.get('records', record.id); return !!r && !r.dirty && Date.parse(s.updated) > Date.parse(r.updated); };
      for (let i = 0; i < 2 && await behind(); i++) await sync.syncNow();
      if (!form.isConnected || location.hash !== startHash) return false;
      if (!always && (await db.get('records', record.id))?.updated === original.updated) return false;
      resumeStep = { id: rid, step: focus?.current() || null };
      mine.handOver();
      await keep.close();
      await route({ keepScroll: true });
      return true;
    };
    const mine = lock = formLock = watchLock(cloud.client, record.id, { app: true,
      onLocked: (s) => {
        const unsaved = keep.keepNow();
        if (!$note) {
          $note = document.createElement('div');
          $note.className = 'panel warn lock-note';
          $note.setAttribute('role', 'alert');
          form.before($note);
          freeze(form);
          if (window.scrollY > 100) toast(`Locked: ${s.self ? 'open on your other device' : `${s.name} is editing this record`}`, 'err');
        }
        $note.innerHTML = lockText(s, { unsaved });
        const $b = $note.querySelector('[data-lock-mine]'); // only from your own other device
        if ($b) $b.onclick = async () => {
          $b.disabled = true;
          if (!(await mine.takeMine())) { $b.disabled = false; toast('Couldn’t move it here: check your signal', 'err'); }
        };
      },
      onFree: async (s) => { if (await reload(s, true)) toast('Unlocked: you can edit this record now'); },
      onMine: async (s) => { if (s.updated && await reload(s, false)) toast('Updated with the latest saved version'); },
    });
  }
}

// Record types that go in a labelled finds bag or sample tub
const BAG_TYPES = ['bulk', 'find', 'sample', 'fieldwalk', 'detect'];
// "SF12", "12", "[1000]" and "(1001)" match 12, 1000 and 1001: brackets are the [cut] / (deposit) convention
const bareNo = (v) => String(v ?? '').trim().replace(/^[[(]\s*|\s*[\])]$/g, '').replace(/^[A-Za-z]+\s*/, '').toLowerCase();

/**
 * What the "Drawings on this sheet" box asks for. text: the box; drawings: the project's drawings;
 * had: those on the sheet when the form opened; from / to: the sheet's number before and after.
 * { bad: not numbers, make: numbers with no record, add: records to put on it, move: those of them on
 * another sheet now, remove: records to take off it }.
 */
function sheetPlan(text, drawings, had, from, to = from) {
  const words = String(text || '').split(/[\s,;]+/).filter((w) => w && !/^d$/i.test(w)); // "D 5" is D5
  const bad = words.filter((w) => !/^\d+[a-z]?$/.test(bareNo(w)));
  const want = [...new Set(words.filter((w) => !bad.includes(w)).map((w) => bareNo(w).replace(/^0+(?=\d)/, '')))];
  const no = (d) => bareNo(d.number).replace(/^0+(?=\d)/, '');
  const hadIds = new Set(had.map((d) => d.id)), here = [from, to].map(bareNo);
  const kept = new Set(had.map(no));
  const add = [], make = [];
  for (const n of want) {
    if (kept.has(n)) continue;
    const d = drawings.find((x) => no(x) === n);
    if (d) add.push(d); else make.push(n);
  }
  return { bad, make, add, move: add.filter((d) => bareNo(d.sheet) && !here.includes(bareNo(d.sheet))),
    remove: drawings.filter((d) => hadIds.has(d.id) && !want.includes(no(d)) && here.includes(bareNo(d.sheet))) };
}

/** Put the drawings on (or take them off) a saved sheet, and make records for new numbers. Returns the numbers made. */
async function saveSheetDrawings(project, sheet, plan) {
  const cache = project.siteCode ? await db.get('layers', project.siteCode) : null;
  const edits = [];
  for (const [list, to] of [[plan.add, String(sheet.number)], [plan.remove, '']]) for (const { id } of list) {
    const d = await db.get('records', id); // as it is now (a renumbered sheet has already carried its drawings)
    if (!d || d.deleted || String(d.sheet ?? '') === to) continue;
    const before = { ...d };
    d.sheet = to;
    logChanges('drawing', before, d, editor());
    await db.save('records', d);
    edits.push(...recordToShapes('drawing', before, d, cache));
  }
  for (const n of plan.make) {
    const id = uid();
    surveyFresh.add(id);
    await db.save('records', { id, projectId: project.id, type: 'drawing', number: /^\d+$/.test(n) ? Number(n) : n, sheet: String(sheet.number),
      recorder: sheet.recorder || '', date: sheet.date || today(), relationships: [] });
  }
  if (edits.length) await sync.setGisValues(project.siteCode, edits);
  return plan.make;
}

/** Records in other registers that point at this one (e.g. contexts in a feature). */
async function linkedRecords(pid, type, record) {
  if (record.number === undefined || record.number === '') return [];
  const out = [];
  for (const [t, d] of Object.entries(TYPES)) {
    const keys = d.fields.filter((f) => (f.type === 'ref' && f.refType === type) || (type === 'trench' && ['trench', 'area'].includes(f.key))).map((f) => f.key);
    const byCtx = type === 'context' && t === 'photomodel'; // the contexts a model shows
    if (!keys.length && !byCtx) continue;
    const list = (await db.records(pid, t)).filter((r) => r.id !== record.id && (keys.some((k) => bareNo(r[k]) === bareNo(record.number)) || (byCtx && hasRef(r.contexts, bareNo(record.number)))));
    if (list.length) out.push([t, list]);
  }
  return out;
}

/**
 * Staff log: the list of people on site. Kept as JSON in a hidden input so the
 * form saves it like any other field. "Copy last attendance" brings in everyone
 * from the most recent earlier log (e.g. Friday's on a Monday).
 */
async function staffList(form, pid, type, record) {
  const $in = field(form, 'staff'), $list = document.getElementById('staff-list'), $total = document.getElementById('staff-total');
  let staff = (record.staff || []).map((p) => ({ ...p }));
  const logs = (await db.records(pid, type)).filter((r) => r.id !== record.id);
  // Name suggestions: everyone in earlier logs, plus the team
  const names = new Set(logs.flatMap((r) => (r.staff || []).map((p) => p.name)).filter(Boolean));
  // The team list when there's signal (remembered for offline days)
  let team = [];
  try { team = JSON.parse(pref.get('teamNames', '[]')); } catch {}
  if (cloud.enabled && navigator.onLine) {
    try {
      const rows = await Promise.race([sync.listTeam(), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 2500))]);
      team = rows.map((m) => m.name).filter(Boolean);
      pref.set('teamNames', JSON.stringify(team));
    } catch {}
  }
  for (const n of team) names.add(n);
  // Who has had a site induction (toolbox talks & inductions): flag anyone who hasn't, once inductions are being recorded
  const inducted = inductedNames(await db.records(pid, 'briefing'));
  const noInduction = (n) => inducted.size && String(n || '').trim() && !isInducted(inducted, n);
  form.insertAdjacentHTML('beforeend', `<datalist id="staff-names">${[...names].sort().map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
    <datalist id="staff-roles">${STAFF_ROLES.map((r) => `<option value="${esc(r)}"></option>`).join('')}</datalist>`);
  const val = (k) => field(form, k)?.value || '';
  const store = () => { $in.value = JSON.stringify(staff.filter((p) => p.name || p.role || p.notes)); totals(); };
  const totals = () => {
    const t = staffTotals({ staff, breakMins: val('breakMins') });
    $total.textContent = staff.length ? `${t.people} ${t.people === 1 ? 'person' : 'people'} on site${t.hours ? ` · ${t.hours} person-hours` : ''}` : 'Nobody added yet.';
  };
  const draw = () => {
    $list.innerHTML = staff.map((p, i) => `<li class="staff-row" data-i="${i}">
      <div class="staff-main">
        <input aria-label="Name" placeholder="Name" list="staff-names" autocomplete="off" data-k="name" value="${esc(p.name || '')}">
        <input aria-label="Role" placeholder="Role" list="staff-roles" autocomplete="off" data-k="role" value="${esc(p.role || '')}">
        <button type="button" class="x" data-rm="${i}" aria-label="Remove ${esc(p.name || 'person')}">✕</button>
      </div>
      <div class="staff-times">
        <label>In <input type="time" data-k="in" value="${esc(p.in || '')}"></label>
        <label>Out <input type="time" data-k="out" value="${esc(p.out || '')}"></label>
        <span class="muted staff-h">${staffHours(p, val('breakMins')) ? `${Math.round(staffHours(p, val('breakMins')) * 4) / 4} h` : ''}</span>
      </div>
      <input class="staff-notes" aria-label="Notes" placeholder="Notes (e.g. left 14:00 for dentist, first aider)" data-k="notes" value="${esc(p.notes || '')}">
      <p class="warn-text staff-induct"${noInduction(p.name) ? '' : ' hidden'}>⚠ No site induction recorded for ${esc(p.name || '')}</p>
    </li>`).join('');
    store();
  };
  $list.addEventListener('input', (e) => {
    const k = e.target.dataset.k, row = e.target.closest('.staff-row');
    if (!k || !row) return;
    staff[row.dataset.i][k] = e.target.value;
    if (k === 'name') { const w = row.querySelector('.staff-induct'); w.hidden = !noInduction(e.target.value); w.textContent = `⚠ No site induction recorded for ${e.target.value.trim()}`; }
    if (k === 'in' || k === 'out') { const h = staffHours(staff[row.dataset.i], val('breakMins')); row.querySelector('.staff-h').textContent = h ? `${Math.round(h * 4) / 4} h` : ''; }
    store();
  });
  $list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm]');
    if (b) { staff.splice(Number(b.dataset.rm), 1); draw(); }
  });
  field(form, 'breakMins')?.addEventListener('input', draw);
  document.getElementById('staff-add').onclick = () => {
    staff.push({ name: '', role: '', in: val('dayStart'), out: val('dayEnd'), notes: '' });
    draw();
    $list.querySelector('.staff-row:last-child input')?.focus();
  };
  // The most recent log before this one's date
  const prevLog = () => {
    const d = val('date');
    return logs.filter((r) => r.date && (!d || r.date < d) && (r.staff || []).length).sort((a, b) => b.date.localeCompare(a.date))[0];
  };
  const $copy = document.getElementById('staff-copy');
  const label = () => { const p = prevLog(); $copy.disabled = !p; $copy.textContent = p ? `⧉ Copy attendance from ${niceDate(p.date)}` : '⧉ Copy last attendance (no earlier log)'; };
  field(form, 'date')?.addEventListener('change', label);
  $copy.onclick = () => {
    const p = prevLog();
    if (!p) return;
    const have = new Set(staff.map((x) => (x.name || '').trim().toLowerCase()).filter(Boolean));
    const add = p.staff.filter((x) => x.name && !have.has(x.name.trim().toLowerCase()));
    // Site day and break as last time (unless already filled in)
    if (!val('dayStart') && p.dayStart) field(form, 'dayStart').value = p.dayStart;
    if (!val('dayEnd') && p.dayEnd) field(form, 'dayEnd').value = p.dayEnd;
    if (field(form, 'breakMins') && !val('breakMins') && p.breakMins !== undefined && p.breakMins !== '') field(form, 'breakMins').value = p.breakMins;
    // Same people and roles, on today's site hours; notes start blank
    staff.push(...add.map((x) => ({ name: x.name, role: x.role || '', in: val('dayStart') || x.in || '', out: val('dayEnd') || x.out || '', notes: '' })));
    draw();
    toast(add.length ? `Added ${add.length} from ${niceDate(p.date)}: remove anyone not here today` : 'Everyone from that day is already listed');
  };
  label();
  draw();
}

// Records made on this phone and not reopened yet: no "Not on the survey yet" note the first time
const surveyFresh = {
  list: () => { try { return JSON.parse(pref.get('survey-fresh', '[]')); } catch { return []; } },
  add: (id) => pref.set('survey-fresh', JSON.stringify([...surveyFresh.list().filter((x) => x !== id), id].slice(-500))),
  take: (id) => {
    const l = surveyFresh.list();
    if (!l.includes(id)) return false;
    pref.set('survey-fresh', JSON.stringify(l.filter((x) => x !== id)));
    return true;
  },
};

// Records whose "Not on the survey yet" note was closed on this phone (newest last, capped)
const surveyHidden = {
  list: () => { try { return JSON.parse(pref.get('survey-hidden', '[]')); } catch { return []; } },
  has: (id) => surveyHidden.list().includes(id),
  set: (id, hide) => {
    const l = surveyHidden.list().filter((x) => x !== id);
    if (hide) l.push(id);
    pref.set('survey-hidden', JSON.stringify(l.slice(-500)));
  },
};

/**
 * Survey status at the top of forms for records that should be on the survey (contexts, interventions,
 * features, trenches, small finds, samples, drawings):
 *  - linked: a small line saying which GIS layers carry its number;
 *  - not linked: a friendly note (closeable; once closed it shrinks to a one-line reminder that reopens it).
 * Says nothing if the phone has no copy of the site's layers, or the site surveys nothing of that kind.
 */
// "Show on the map" from a record: the record goes in sessionStorage, the Site plan tab picks it up once
// and zooms to its shapes (the same ones the "On the survey" line counts).
const MAP_FOCUS = 'fw:map-focus';
function setMapFocus(type, record, ivn = '') {
  try { sessionStorage.setItem(MAP_FOCUS, JSON.stringify({ type, number: String(record.number ?? ''), context: record.context, contexts: record.contexts, intervention: record.intervention, ivn, material: record.material, projectId: record.projectId })); } catch {}
}
async function takeMapFocus(project) {
  let f = null;
  try { f = JSON.parse(sessionStorage.getItem(MAP_FOCUS) || 'null'); sessionStorage.removeItem(MAP_FOCUS); } catch {}
  if (!f || f.projectId !== project.id || !TYPES[f.type]) return undefined;
  const match = surveyMatcher(f.type, f, await db.get('layers', project.siteCode), f.ivn || '');
  return match ? { match, fresh: true } : undefined;
}

function surveyNoteHTML(type, def, record, cache, quiet = false, ctxIvn = '') {
  const m = surveyMatches(type, record, cache, ctxIvn);
  const placedBy = PLACED_BY_CONTEXT.includes(type);
  if (!m || (quiet && !m.hits.length && !m.placed?.length)) return '';
  // Bulk finds, samples and models don't need surveying: they're placed by their context and intervention
  const them = type === 'photomodel' ? 'Models' : def.plural;
  if (placedBy && !m.hits.length) {
    const by = [m.ctx && `context ${m.ctx}`, m.ivn && `intervention ${m.ivn}`].filter(Boolean).join(' and ');
    if (m.placed.length) {
      const where = [...new Set(m.placed.map((h) => layerLabel(h.layer)))].join(', ');
      return `<p class="survey-status on" role="note">${icon('pin')} <strong>On the survey</strong> through its ${esc([...new Set(m.placed.map((h) => `${h.via} ${h.number}`))].join(' and '))} (${esc(where)}). ${esc(them)} don’t need surveying themselves.
        <a class="survey-map" href="#/p/${record.projectId}/plan" data-survey-map>Show on the map ›</a></p>`;
    }
    return `<p class="survey-status" role="note">${icon('pin')} ${esc(them)} don’t need surveying: they’re placed by their context and intervention. ${by
      ? `${esc(by.charAt(0).toUpperCase() + by.slice(1))} ${m.ctx && m.ivn ? 'aren’t' : 'isn’t'} on the survey yet; this follows once ${m.ctx && m.ivn ? 'they are' : 'it is'}.`
      : 'Give it a context to place it.'}</p>`;
  }
  if (m.hits.length) {
    const total = m.hits.reduce((a, h) => a + h.n, 0);
    const where = m.hits.map((h) => `${layerLabel(h.layer)}${h.n > 1 ? ` (${h.n})` : ''}`).join(', ');
    return `<p class="survey-status on" role="note">${icon('pin')} <strong>On the survey</strong>: linked to ${total} GIS shape${total === 1 ? '' : 's'} in ${esc(where)}.
      ${OWN_COLUMN[type] ? `Changes saved here update ${total === 1 ? 'that shape' : 'those shapes'} too.` : ''}
      <a class="survey-map" href="#/p/${record.projectId}/plan" data-survey-map>Show on the map ›</a></p>`;
  }
  const name = `${lowerLabel(def.label)} ${def.prefix}${record.number}`;
  const hidden = surveyHidden.has(record.id);
  const what = type === 'bulk'
    ? `No bulk finds point on the survey has context ${esc(record.context || '?')} with a finds type that covers ${esc((record.material || '?').toLowerCase())} yet.`
    : `No shape on the site plan is numbered as ${esc(name)} yet.`;
  return `<p class="survey-status off" id="survey-mini"${hidden ? '' : ' hidden'}>
      <button type="button" class="survey-open" data-survey="open" aria-label="Not on the survey yet: show the note">${icon('pin')} Not on the survey yet <span aria-hidden="true">›</span></button></p>
    <div class="panel survey-note" id="survey-note" role="note"${hidden ? ' hidden' : ''}>
      <button type="button" class="info-close" data-survey="close" aria-label="Close this note">✕</button>
      <p><strong>${icon('pin')} Not on the survey yet</strong></p>
      <p>${what} Usually that just means it hasn’t been surveyed yet, so nothing to worry about.</p>
      <p>If it has been surveyed, the number may have gone in a little differently on the survey (a slip of the finger happens to everyone). It’s worth a quick check with the surveyor.</p>
      <p class="muted">Looked in: ${esc(m.layers.map(layerLabel).join(', '))}. Site plan on this phone updated ${esc(whenText(cache.fetched))}. If this ${esc(lowerLabel(def.label))} doesn’t need surveying, close this note.</p>
    </div>`;
}

/** Area suggestions for the context sheet: area numbers on the QGIS limit of excavation, plus open-area trenches. */
async function areaOptions(project) {
  const opts = new Map();
  const cache = await db.get('layers', project.siteCode);
  for (const f of cache?.layers?.fieldwalking_areas || []) {
    const a = String(f.props?.area_no ?? '').trim();
    if (a && !opts.has(a)) opts.set(a, `${a}${f.props?.name ? ` ${f.props.name}` : ''} (fieldwalking area)`);
  }
  for (const f of cache?.layers?.limit_of_excavation || []) {
    const a = String(f.props?.area_no ?? '').trim();
    if (a && !opts.has(a)) opts.set(a, `Area ${a} (limit of excavation${f.props?.area_m2 ? `, ${Math.round(f.props.area_m2)} m²` : ''})`);
  }
  for (const t of await db.records(project.id, 'trench')) {
    if (/open area|strip|watching/i.test(t.trenchType || '') && !opts.has(String(t.number))) opts.set(String(t.number), TYPES.trench.summary(t));
  }
  return [...opts].sort((a, b) => numericSort(a[0], b[0])).map(([v, d]) => `<option value="${esc(v)}">${esc(d)}</option>`).join('');
}

/** Small finds, bulk finds and samples recorded against a context (from their own forms). */
async function contextFinds(pid, record) {
  const n = bareNo(record.number);
  const out = {};
  for (const t of ['find', 'bulk', 'sample']) out[t] = (await db.records(pid, t)).filter((r) => bareNo(r.context) === n).sort((a, b) => numericSort(a.number, b.number));
  out.photo = (await db.records(pid, 'photo')).filter((r) => hasRef(r.contexts, n))
    .sort((a, b) => String(a.camera ?? '').localeCompare(String(b.camera ?? ''), undefined, { numeric: true }) || numericSort(a.number, b.number));
  return out;
}

/** Trench form: what's in the trench, dimensions from its outline, and its plan with every layer. */
async function trenchPlan(form, project, record, isNew) {
  const cache = await db.get('layers', project.siteCode);
  const n = bareNo(record.number);
  const outline = cache?.layers?.trench_location?.find((f) => bareNo(f.props?.trench_no) === n);
  const m = outline && measure(outline.geom);
  // Shapes in this trench: tagged with its number, or lying inside its outline
  const inside = [];
  for (const [layer, feats] of Object.entries(cache?.layers || {})) {
    if (layer === 'trench_location' || !Array.isArray(feats)) continue;
    const k = feats.filter((f) => bareNo(f.props?.trench_no) === n || (outline && insideShape(f.geom, outline.geom))).length;
    if (k) inside.push(`${k} ${layerLabel(layer)}`);
  }
  form.insertAdjacentHTML('afterend', `<section class="panel trench-plan">
      <h3>Trench plan</h3>
      ${isNew ? '<p class="muted">Save the trench to see its plan.</p>' : `
      <p>${outline ? `Outline from QGIS${m ? `: <strong>${m.length} × ${m.width} m</strong>, ${m.area} m², ${esc(m.orientation)}` : ''}.`
        : `No trench outline in QGIS yet. When the surveyor’s <code>trench_location</code> shape has trench number ${esc(record.number)}, it appears here.`}</p>
      ${inside.length ? `<p class="muted">In this trench: ${esc(inside.join(' · '))}</p>` : ''}
      ${m ? `<button type="button" class="btn small" id="trench-measure">${icon('ruler')} Fill dimensions from the outline</button>` : ''}
      <div id="trench-map"></div>`}
    </section>`);
  if (isNew) return;
  const btn = document.getElementById('trench-measure');
  if (btn) btn.onclick = () => {
    for (const k of ['length', 'width', 'area', 'orientation']) { const el = field(form, k); if (el) el.value = m[k]; }
    form.dispatchEvent(new CustomEvent('filled'));
    toast('Dimensions filled from the outline: check them, then Save');
  };
  const all = await db.records(project.id);
  await renderPlan(document.getElementById('trench-map'), planCtx(project, all, {
    focus: { layer: 'trench_location', column: 'trench_no', value: String(record.number) },
    backHash: location.hash,
  }));
}

// Is a shape (its first point, or its middle) inside a (Multi)Polygon outline?
function insideShape(geom, outline) {
  const c = geom?.coordinates;
  if (!c) return false;
  const positions = (a) => (typeof a[0] === 'number' ? [a] : a.flatMap(positions));
  const ps = positions(c);
  // average of the vertices: good enough to say "in this trench"
  const pt = [ps.reduce((a, p) => a + p[0], 0) / ps.length, ps.reduce((a, p) => a + p[1], 0) / ps.length];
  const polys = outline.type === 'Polygon' ? [outline.coordinates] : outline.coordinates;
  const inRing = (r) => { let ins = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > pt[1]) !== (r[j][1] > pt[1]) && pt[0] < ((r[j][0] - r[i][0]) * (pt[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) ins = !ins; } return ins; };
  return polys.some((rings) => inRing(rings[0]) && !rings.slice(1).some(inRing));
}

/** Keep relationships two-way: "1001 cuts 1002" also records "1002 cut by 1001". */
/** A bulk find's, drawing's or model's intervention, from its contexts. true if that changed it. */
function setIvn(rec, contexts) {
  const v = contextIvn(rec.type, rec, contexts).value;
  if (String(rec.intervention ?? '') === String(v)) return false;
  rec.intervention = v;
  return true;
}

/**
 * A context's intervention changed: the bulk finds, drawings and models that list it follow. With team
 * sharing the database does the same for everyone (intervention-from-context.sql), so this phone's
 * copies aren't sent up: that could put an old copy over someone else's newer edit.
 */
async function ivnFollows(pid, before, after) {
  for (const { rec, value } of ivnFollowers(before, after, await db.records(pid))) {
    rec.intervention = value;
    await (cloud.enabled ? db.put('records', rec) : db.save('records', rec));
  }
}

async function syncReciprocals(pid, before, after, contexts) {
  const key = (r) => `${r.rel}|${r.target}`;
  const oldSet = new Map((before?.relationships || []).map((r) => [key(r), r]));
  const newSet = new Map((after.relationships || []).map((r) => [key(r), r]));
  const me = String(after.number);
  const oldMe = before ? String(before.number) : me;
  const byNumber = (n) => contexts.find((c) => String(c.number) === String(n) && c.id !== after.id);

  const changed = new Map();
  const touch = (c) => { changed.set(c.id, c); c.relationships ||= []; return c; };

  // Removed relationships -> remove reciprocal
  for (const [k, r] of oldSet) {
    if (newSet.has(k) && oldMe === me) continue;
    const other = byNumber(r.target);
    if (!other) continue;
    touch(other).relationships = other.relationships.filter((x) => !(x.rel === RECIPROCAL[r.rel] && x.target === oldMe));
  }
  // Added relationships -> add reciprocal
  for (const r of newSet.values()) {
    const other = byNumber(r.target);
    if (!other) continue;
    const inv = { rel: RECIPROCAL[r.rel], target: me, ...(r.certainty ? { certainty: r.certainty } : {}) };
    const have = other.relationships?.find((x) => x.rel === inv.rel && x.target === inv.target);
    if (!have) touch(other).relationships.push(inv);
    else if ((have.certainty || '') !== (inv.certainty || '')) { // how sure is the same from both sides
      touch(other);
      if (inv.certainty) have.certainty = inv.certainty; else delete have.certainty;
    }
  }
  for (const c of changed.values()) { TYPES.context.derive?.(c); await db.save('records', c); }
}

/** Resize photos to max 2000 px so a day's work doesn't fill the device. */
async function shrink(file, max = 2000, quality = 0.85) {
  try {
    const bmp = await createImageBitmap(file);
    if (Math.max(bmp.width, bmp.height) <= max) return file;
    const scale = max / Math.max(bmp.width, bmp.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality));
  } catch {
    return file;
  }
}

// ---------- custom forms (More → Custom forms; js/custom-forms.js) ----------

const formByName = (a, b) => String(a.name).localeCompare(String(b.name));

/** The More tab's list of this project's custom forms, with new / copy / load. */
async function renderFormsPanel($el, project, counts) {
  const pid = project.id;
  const mine = (await db.records(pid, 'formdef')).sort(formByName);
  const sup = isSupervisor();
  const others = sup ? (await Promise.all((await db.projects()).filter((p) => p.id !== pid)
    .map(async (p) => (await db.records(p.id, 'formdef')).map((f) => ({ f, p }))))).flat() : [];
  $el.innerHTML = `
    <p class="muted">Design your own recording forms: name each field and choose what kind of data it holds. Each form becomes
      a register on the Records page, works offline, and syncs to the database (Supabase) like the others.</p>
    ${mine.length ? `<ul class="form-list">${mine.map((f) => `<li>
      <div><strong>${esc(f.name)}</strong><small class="muted">${plural(counts[f.code] || 0, 'record')} · ${plural((f.fields || []).length, 'field')}</small></div>
      <div class="row wrap">${TYPES[f.code] ? `<a class="btn small" href="#/p/${pid}/${f.code}">Open</a>` : ''}
        ${sup ? `<a class="btn small" href="#/p/${pid}/forms/${f.id}">Edit form</a>` : ''}
        <button type="button" class="btn small" data-dl="${esc(f.id)}">Download form file</button></div></li>`).join('')}</ul>`
    : '<p>No custom forms in this project yet.</p>'}
    ${sup ? `<div class="row wrap"><a class="btn primary" href="#/p/${pid}/forms/new">＋ New form</a>
      <label class="btn">Load a form file<input type="file" id="form-file" accept=".json,application/json" hidden></label></div>
      ${others.length ? `<div class="field"><label for="form-copy">Copy a form from another project</label>
        <select id="form-copy"><option value="">Choose a form…</option>${others.map(({ f, p }, i) =>
          `<option value="${i}">${esc(f.name)} (${esc(p.siteCode || p.name)})</option>`).join('')}</select></div>` : ''}`
    : '<p class="muted">Supervisors design and change the forms.</p>'}`;

  $el.querySelectorAll('[data-dl]').forEach((b) => { b.onclick = () => {
    const f = mine.find((x) => x.id === b.dataset.dl);
    download(`${String(f.name).replace(/[^A-Za-z0-9_-]+/g, '_')}_form.json`, cforms.formFile(f), 'application/json');
  }; });
  const addCopy = async (src) => {
    const form = { id: uid(), ...cforms.formFromCopy(src, pid, mine) };
    form.number = form.code;
    await db.save('records', form);
    sync.syncSoon();
    await cforms.loadForms(db);
    toast(`Added “${form.name}”: check it, then save`);
    location.hash = `#/p/${pid}/forms/${form.id}`;
  };
  const copy = document.getElementById('form-copy');
  if (copy) copy.onchange = () => { const o = others[copy.value]; if (o) addCopy(o.f); };
  const file = document.getElementById('form-file');
  if (file) file.onchange = async () => {
    const f = file.files[0];
    if (!f) return;
    try {
      if (f.size > 500000) throw new Error('too big for a form file');
      const src = JSON.parse(await f.text());
      if (src?.opentrowelForm !== 1 || !Array.isArray(src.fields)) throw new Error('not an OpenTrowel form file');
      await addCopy(src);
    } catch (err) { toast(`Couldn’t load ${f.name}: ${err.message}`, 'err'); }
    file.value = '';
  };
}

/** Design or change a custom form: its name, numbering and fields (name + data type each). */
async function viewFormBuilder(pid, fid) {
  const project = await db.get('projects', pid);
  if (!project || project.deleted) return notFound();
  curProject = project;
  if (!isSupervisor()) { toast('Only supervisors can change forms', 'err'); location.hash = `#/p/${pid}/more`; return; }
  pref.set('moreTab', 'setup');   // back to the More page lands on the forms
  const all = await db.records(pid, 'formdef');
  const isNew = fid === 'new';
  const saved = isNew ? null : all.find((f) => f.id === fid);
  if (!isNew && !saved) return notFound();
  const D = cforms.DATA_TYPES;
  const form = isNew
    ? { id: uid(), projectId: pid, type: 'formdef', code: cforms.newCode(), name: '', plural: '', viewName: '', prefix: '',
        numbered: true, pictures: true, gps: false, instructions: '', fields: [] }
    : structuredClone(saved);
  form.fields = (form.fields || []).map((f) => ({ ...f, _keyAuto: false }));
  const lockedKeys = new Set((saved?.fields || []).map((f) => f.key)); // columns in use keep their names
  const viewLocked = !!saved?.viewName;
  const nRecords = isNew ? 0 : (await db.records(pid, form.code)).length;
  let pluralAuto = !saved || saved.plural === cforms.pluralOf(saved.name);
  let dirty = false;
  setHeader(isNew ? 'New form' : `Form: ${form.name}`, `#/p/${pid}/more`);
  $back.onclick = () => { if (!dirty || confirm('Leave without saving the form?')) location.hash = `#/p/${pid}/more`; };

  const typeOpts = (v) => `${v ? '' : '<option value="">Choose…</option>'}${Object.entries(D).map(([k, d]) =>
    `<option value="${k}"${k === v ? ' selected' : ''}>${esc(d.label)}</option>`).join('')}`;
  const card = (f, i) => {
    const locked = lockedKeys.has(f.key);
    return `<fieldset class="panel fb-field" data-i="${i}"><legend>Field ${i + 1}${f.label ? `: ${esc(f.label)}` : ''}</legend>
      <div class="grid">
        <div class="field wide"><label for="fb-label-${i}">Field name *</label>
          <input id="fb-label-${i}" data-k="label" value="${esc(f.label)}" maxlength="80" placeholder="e.g. Depth to natural (m)"></div>
        <div class="field"><label for="fb-type-${i}">Data type *</label><select id="fb-type-${i}" data-k="dataType">${typeOpts(f.dataType)}</select></div>
        <div class="field"><label for="fb-key-${i}">Column name in the database</label>
          <input id="fb-key-${i}" data-k="key" value="${esc(f.key)}" maxlength="40" autocapitalize="off" autocomplete="off" spellcheck="false"${locked ? ' readonly class="ro"' : ''}>
          <small class="muted">${locked ? 'Fixed once saved, so the data already recorded stays in step.' : 'Made from the field name. Letters a–z, numbers and _ only.'}</small></div>
        ${D[f.dataType]?.options ? `<div class="field wide"><label for="fb-opt-${i}">Choices, one per line *</label>
          <textarea id="fb-opt-${i}" data-k="options" rows="4">${esc((f.options || []).join('\n'))}</textarea></div>` : ''}
        <div class="field wide"><label for="fb-hint-${i}">Hint (example text shown in the empty box)</label>
          <input id="fb-hint-${i}" data-k="hint" value="${esc(f.hint || '')}" maxlength="120"></div>
        <label class="field check"><input type="checkbox" data-k="required"${f.required ? ' checked' : ''}> Must be filled in</label>
      </div>
      <div class="row wrap">
        <button type="button" class="btn small" data-move="-1"${i === 0 ? ' disabled' : ''}>↑ Up</button>
        <button type="button" class="btn small" data-move="1"${i === form.fields.length - 1 ? ' disabled' : ''}>↓ Down</button>
        <button type="button" class="btn small danger" data-remove>Remove field</button>
      </div></fieldset>`;
  };
  const dbPanel = () => `<h3>In the database (Supabase)</h3>
    <p>Records from this form sync with the others. They are in the table <code>fw_records</code> (type <code>${esc(form.code)}</code>),
      and in the views <code>fw_custom_records</code> (one row per record) and <code>fw_custom_values</code> (one row per field value) straight away.</p>
    <p>For a table with <strong>one column per field</strong> (for QGIS, ArcGIS Pro or the Table Editor), run this in the Supabase
      <strong>SQL editor</strong> after saving, and again whenever you change the fields:</p>
    <div class="row wrap"><code class="sql-line" id="fb-sql">${esc(cforms.makeViewSQL(form))}</code>
      <button type="button" class="btn small" id="fb-copy">Copy</button></div>
    <p>It makes the view <code id="fb-view">${esc(form.viewName || cforms.viewNameFor(form.plural || form.name || 'records'))}</code>${form.gps
      ? ', with a <code>geom</code> point for each record (British National Grid), ready to add to QGIS as a layer' : ''}.
      Forms with the same plural name in other projects share the view, with a <code>site_code</code> column.</p>
    ${form.fields.length ? `<div class="table-wrap"><table class="check-table"><thead><tr><th scope="col">Column</th><th scope="col">Field</th><th scope="col">Database type</th></tr></thead>
      <tbody>${form.fields.map((f) => `<tr><td><code>${esc(f.key)}</code></td><td>${esc(f.label)}</td><td>${esc(D[f.dataType]?.sql || '')}</td></tr>`).join('')}</tbody></table></div>` : ''}`;

  function draw() {
    $app.innerHTML = `<form class="form" id="fb" novalidate>
      <div class="panel"><div class="grid">
        <div class="field wide"><label for="fb-name">Form name *</label><input id="fb-name" value="${esc(form.name)}" maxlength="60" placeholder="e.g. Test pit"></div>
        <div class="field"><label for="fb-plural">Register name (plural)</label><input id="fb-plural" value="${esc(form.plural)}" maxlength="60" placeholder="e.g. Test pits"></div>
        <label class="field check"><input type="checkbox" id="fb-numbered"${form.numbered ? ' checked' : ''}> Give each record a number</label>
        <div class="field"${form.numbered ? '' : ' hidden'}><label for="fb-prefix">Number prefix</label><input id="fb-prefix" value="${esc(form.prefix)}" maxlength="8" placeholder="e.g. TP"></div>
        <label class="field check"><input type="checkbox" id="fb-pictures"${form.pictures ? ' checked' : ''}> Pictures (camera or upload)</label>
        <label class="field check"><input type="checkbox" id="fb-gps"${form.gps ? ' checked' : ''}> GPS position (a point in QGIS)</label>
        <div class="field wide"><label for="fb-intro">Instructions shown at the top of the form</label>
          <textarea id="fb-intro" rows="2" maxlength="2000" placeholder="Optional, e.g. One record per test pit. Sieve 10% of the topsoil.">${esc(form.instructions)}</textarea></div>
      </div></div>
      <h2 class="sect-title">Fields</h2>
      <p class="muted">Every form also gets <strong>Recorded by</strong> and <strong>Date</strong>${form.numbered ? ', and a number' : ''}.${nRecords
        ? ` ${plural(nRecords, 'record')} already ${nRecords === 1 ? 'uses' : 'use'} this form: removing a field hides it on the form, but what was recorded stays in the database.` : ''}</p>
      <div id="fb-fields">${form.fields.map(card).join('')}</div>
      <button type="button" class="btn" id="fb-add">＋ Add a field</button>
      <div id="fb-problems"></div>
      <div class="panel" id="fb-db">${dbPanel()}</div>
      <div class="actions sticky">
        ${isNew ? '' : '<button type="button" class="btn danger" id="fb-del">Delete form</button>'}
        <button class="btn primary">Save form</button>
      </div>
    </form>`;
    attach();
  }

  const redraw = (focusSel) => { const y = window.scrollY; draw(); window.scrollTo(0, y); if (focusSel) document.querySelector(focusSel)?.focus(); };
  const refreshDb = () => { const el = document.getElementById('fb-db'); if (el) { el.innerHTML = dbPanel(); attachCopy(); } };
  const attachCopy = () => {
    document.getElementById('fb-copy').onclick = async () => {
      const text = cforms.makeViewSQL(form);
      try { await navigator.clipboard.writeText(text); toast('Copied: paste it into the Supabase SQL editor'); }
      catch { const r = document.createRange(); r.selectNodeContents(document.getElementById('fb-sql')); getSelection().removeAllRanges(); getSelection().addRange(r); toast('Selected: copy it with your keyboard or long-press'); }
    };
  };

  function attach() {
    const $f = document.getElementById('fb');
    const val = (id) => document.getElementById(id);
    $f.addEventListener('input', () => { dirty = true; });
    $f.addEventListener('change', () => { dirty = true; });
    val('fb-name').oninput = (e) => {
      form.name = e.target.value;
      if (pluralAuto) { form.plural = cforms.pluralOf(form.name.trim()); val('fb-plural').value = form.plural; }
      if (!viewLocked) form.viewName = cforms.viewNameFor(form.plural || form.name);
      refreshDb();
    };
    val('fb-plural').oninput = (e) => {
      form.plural = e.target.value; pluralAuto = !form.plural;
      if (!viewLocked) form.viewName = cforms.viewNameFor(form.plural || form.name);
      refreshDb();
    };
    val('fb-prefix').oninput = (e) => { form.prefix = e.target.value.trim(); };
    val('fb-intro').oninput = (e) => { form.instructions = e.target.value; };
    val('fb-numbered').onchange = (e) => { form.numbered = e.target.checked; redraw(); };
    val('fb-pictures').onchange = (e) => { form.pictures = e.target.checked; };
    val('fb-gps').onchange = (e) => { form.gps = e.target.checked; refreshDb(); };
    val('fb-add').onclick = () => {
      form.fields.push({ key: '', label: '', dataType: 'text', required: false, options: [], hint: '', _keyAuto: true });
      dirty = true;
      redraw(`#fb-label-${form.fields.length - 1}`);
    };
    document.querySelectorAll('.fb-field').forEach((box) => {
      const i = Number(box.dataset.i), f = form.fields[i];
      box.querySelectorAll('[data-k]').forEach((el) => {
        const k = el.dataset.k;
        el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', () => {
          if (k === 'required') f.required = el.checked;
          else if (k === 'options') f.options = el.value.split('\n').map((s) => s.trim()).filter(Boolean);
          else if (k === 'key') { f._keyAuto = false; f.key = el.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'); if (el.value !== f.key) el.value = f.key; refreshDb(); }
          else if (k === 'label') {
            f.label = el.value;
            box.querySelector('legend').textContent = `Field ${i + 1}${f.label ? `: ${f.label}` : ''}`;
            if (f._keyAuto && !lockedKeys.has(f.key)) {
              f.key = cforms.keyFor(f.label, new Set(form.fields.filter((x) => x !== f).map((x) => x.key)));
              box.querySelector('[data-k="key"]').value = f.key;
            }
            refreshDb();
          } else if (k === 'dataType') {
            const was = f.dataType; f.dataType = el.value;
            if (!!D[was]?.options !== !!D[f.dataType]?.options) redraw(`#fb-type-${i}`); else refreshDb();
          } else f[k] = el.value;
        });
      });
      box.querySelector('[data-remove]').onclick = () => {
        if ((f.label || f.key) && !confirm(`Remove the field “${f.label || f.key}”?`)) return;
        form.fields.splice(i, 1); dirty = true; redraw();
      };
      box.querySelectorAll('[data-move]').forEach((b) => { b.onclick = () => {
        const j = i + Number(b.dataset.move);
        [form.fields[i], form.fields[j]] = [form.fields[j], form.fields[i]];
        dirty = true; redraw(`.fb-field[data-i="${j}"] [data-move="${b.dataset.move}"]`);
      }; });
    });
    attachCopy();
    const del = document.getElementById('fb-del');
    if (del) del.onclick = async () => {
      if (nRecords) { alert(`${plural(nRecords, 'record')} ${nRecords === 1 ? 'uses' : 'use'} this form, so it can’t be deleted. Delete those records first, or keep the form.`); return; }
      if (!confirm(`Delete the form “${saved.name}”?`)) return;
      await db.deleteRecord(saved.id);
      sync.syncSoon();
      await cforms.loadForms(db);
      dirty = false;
      toast('Form deleted');
      location.hash = `#/p/${pid}/more`;
    };
    $f.onsubmit = async (e) => {
      e.preventDefault();
      form.name = form.name.trim();
      form.plural = (form.plural || '').trim() || cforms.pluralOf(form.name);
      if (!viewLocked) form.viewName = cforms.viewNameFor(form.plural);
      const fields = form.fields.map(({ _keyAuto, ...f }) => ({ ...f, label: String(f.label || '').trim(), hint: String(f.hint || '').trim(),
        options: D[f.dataType]?.options ? (f.options || []).filter(Boolean) : [] }));
      const problems = cforms.checkForm({ ...form, fields }, all);
      const $p = document.getElementById('fb-problems');
      if (problems.length) {
        $p.innerHTML = `<div class="panel warn" role="alert"><h3>Before saving</h3><ul>${problems.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
        $p.scrollIntoView({ block: 'center' });
        return;
      }
      $p.innerHTML = '';
      if (nRecords) {
        const changed = fields.filter((f) => { const o = saved.fields.find((x) => x.key === f.key); return o && o.dataType !== f.dataType; });
        const gone = saved.fields.filter((o) => !fields.some((f) => f.key === o.key));
        if ((changed.length || gone.length) && !confirm([`${plural(nRecords, 'record')} already ${nRecords === 1 ? 'uses' : 'use'} this form.`,
          changed.length ? `Data type changed: ${changed.map((f) => f.label).join(', ')}. What was recorded is kept as it was typed.` : '',
          gone.length ? `Removed: ${gone.map((f) => f.label).join(', ')}. It won’t show on the form, but what was recorded stays in the database.` : '',
          'Save the form?'].filter(Boolean).join('\n\n'))) return;
      }
      const rec = Object.assign(saved || {}, form, { fields, number: form.code, type: 'formdef', projectId: pid });
      await db.save('records', rec);
      sync.syncSoon();
      await cforms.loadForms(db);
      dirty = false;
      toast(`Form “${rec.name}” saved. It’s on the Records page.`);
      location.hash = `#/p/${pid}/more`;
    };
  }
  draw();
}

function notFound() {
  setHeader('Not found', '#/');
  $app.innerHTML = '<div class="empty"><p>That page or record doesn’t exist.</p><a class="btn" href="#/">Back to projects</a></div>';
}

// ---------- sharing: sign-in, team, sync status ----------

function viewSignIn() {
  setHeader('Sign in');
  $app.innerHTML = `
    <form class="form narrow" id="login">
      <p>Sign in to see and share your team’s records. You only need to do this once on each phone — after that it works offline.</p>
      <div class="field"><label for="email">Email</label><input id="email" type="email" autocomplete="username" required></div>
      <div class="field"><label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required></div>
      <div class="actions"><button class="btn primary">Sign in</button></div>
      <p class="muted">No login yet? Ask whoever manages the team to add you.</p>
    </form>`;
  document.getElementById('login').onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    try {
      await sync.signIn(document.getElementById('email').value.trim(), document.getElementById('pw').value);
      toast('Signed in');
      location.hash = '#/';
      route();
    } catch (err) {
      const unreachable = err instanceof TypeError || /fetch|network/i.test(err.message || '');
      toast(!navigator.onLine ? 'You need signal to sign in the first time'
        : unreachable ? 'Can’t reach the server. Check your signal and try again.' : err.message, 'err');
      btn.disabled = false;
      btn.textContent = 'Sign in';
    }
  };
}

// ---------- Sign out ----------
// Signing out removes all OpenTrowel data from the phone, so a lost or shared phone can't
// show site data to anyone else. Anything that hasn't uploaded would be lost, so the
// dialog says so plainly and offers to upload it, or save it to a backup file, first.

/** What on this phone hasn't uploaded: a list of plain descriptions, and a total. */
async function unsyncedList() {
  const u = await db.unsynced();
  const projects = Object.fromEntries((await db.all('projects')).map((p) => [p.id, p]));
  const items = [];
  for (const p of u.projects) items.push(`${p.deleted ? 'Deleted project' : 'Project'} ${p.siteCode || p.name || ''} (its details)`);
  for (const r of u.records) {
    const t = TYPES[r.type];
    const site = projects[r.projectId]?.siteCode;
    items.push(`${r.deleted ? 'Deletion of ' : ''}${t ? `${t.label} ${t.prefix || ''}${r.number ?? ''}` : 'Record'}${site ? ` · ${site}` : ''}`);
  }
  const photos = u.files.filter((f) => !f.deleted).length;
  const photoDeletes = u.files.length - photos;
  if (photos) items.push(plural(photos, 'photo') + ' (taken or added on this phone)');
  if (photoDeletes) items.push(plural(photoDeletes, 'photo deletion'));
  const gis = sync.gisPendingCount();
  if (gis) items.push(plural(gis, 'change') + ' to map shapes (cannot go in a backup file)');
  const kit = await kitPending().catch(() => 0);
  if (kit) items.push(plural(kit, 'kit change') + ' (cannot go in a backup file)');
  const unfinished = await drafts.list().catch(() => []);
  for (const x of unfinished) items.push(`Unfinished draft: ${draftName(x)}${projects[x.projectId]?.siteCode ? ` · ${projects[x.projectId].siteCode}` : ''} (doesn’t upload: open it and Save first)`);
  const total = u.projects.length + u.records.length + u.files.length + gis + kit + unfinished.length;
  // Projects that have something not uploaded: these get a backup file each
  const ids = new Set([...u.projects, ...u.records, ...u.files].map((x) => x.projectId || x.id));
  const backupProjects = Object.values(projects).filter((p) => !p.deleted && ids.has(p.id));
  return { items, total, backupProjects };
}

async function signOutDialog() {
  if (walk.activeWalk()) return toast('A walk is being recorded. Stop the walk first, then sign out.', 'err');
  const d = document.createElement('dialog');
  d.className = 'pick signout';
  document.body.append(d);
  let backedUp = false;

  const render = async (note = '') => {
    const { items, total, backupProjects } = await unsyncedList();
    const online = navigator.onLine;
    d.innerHTML = total ? `
      <h3>${icon('warning')} ${plural(total, 'change')} not uploaded</h3>
      <div class="panel bad signout-warn">
        <p><strong>If you sign out now, these changes will be deleted from this phone and lost for good.</strong>
        They are only on this phone: nobody else has a copy, and they can’t be got back later.</p>
      </div>
      <ul class="signout-list">${items.slice(0, 30).map((t) => `<li>${esc(t)}</li>`).join('')}${items.length > 30 ? `<li>…and ${items.length - 30} more</li>` : ''}</ul>
      <p><strong>What to do:</strong></p>
      <ol class="signout-steps">
        <li><strong>Upload them</strong> (best). ${online ? 'You have signal now.' : 'You have no signal: move somewhere with signal, then try again.'}</li>
        <li>No signal? <strong>Save a backup file</strong>${backupProjects.length > 1 ? ` (one per project: ${backupProjects.length} files)` : ''} and keep it safe (email it to yourself, or copy it off the phone).
          To get the changes back: sign in, choose <em>Import backup</em> on the Projects page, and they upload then.</li>
      </ol>
      ${note ? `<p class="muted">${esc(note)}</p>` : ''}
      <div class="row wrap">
        <button type="button" class="btn primary" id="so-up" ${online ? '' : 'disabled'}>${icon('upload')} Upload now</button>
        ${backupProjects.length ? '<button type="button" class="btn" id="so-bk">' + icon('save') + ' Save backup file' + (backupProjects.length > 1 ? 's' : '') + '</button>' : ''}
        <button type="button" class="btn" id="so-cancel">Cancel: stay signed in</button>
      </div>
      <div class="panel signout-danger">
        <label class="check"><input type="checkbox" id="so-ok"> I understand: ${backedUp ? 'I have saved the backup file. ' : ''}the ${plural(total, 'change')} above will be deleted from this phone${backedUp ? '' : ' and lost'}.</label>
        <button type="button" class="btn danger" id="so-go" disabled>Delete them and sign out</button>
      </div>`
      : `
      <h3>Sign out?</h3>
      <p>Everything on this phone has uploaded and is safe in the shared database.</p>
      <p>Signing out <strong>removes all OpenTrowel projects, records and photos from this phone</strong>, so nobody else who picks it up can see them.
        They come back when you sign in again (with signal). Photos download again when you open them.</p>
      <div class="row wrap end">
        <button type="button" class="btn" id="so-cancel">Cancel</button>
        <button type="button" class="btn danger" id="so-go">Sign out and clear this phone</button>
      </div>`;
    if (!d.open) d.showModal();
    const $ = (id) => d.querySelector('#' + id);
    $('so-cancel').onclick = () => d.close();
    if ($('so-ok')) $('so-ok').onchange = (e) => ($('so-go').disabled = !e.target.checked);
    if ($('so-up')) $('so-up').onclick = async (e) => {
      e.target.disabled = true;
      e.target.textContent = 'Uploading…';
      await sync.syncNow();
      const left = (await unsyncedList()).total;
      render(left ? `${plural(left, 'change')} still didn’t upload${sync.status.error ? ` (${sync.status.error})` : ''}. Try again, or save a backup file.` : '');
    };
    if ($('so-bk')) $('so-bk').onclick = async () => {
      for (const p of backupProjects) await saveBackup(p);
      backedUp = true;
      render('Backup file saved (look in Downloads or Files). Signing out does not delete it, but copy it off the phone too in case the phone is lost.');
    };
    $('so-go').onclick = async (e) => {
      e.target.disabled = true;
      e.target.textContent = 'Signing out…';
      await sync.signOut();
      d.close();
      location.hash = '#/';
      location.reload();
    };
  };
  d.addEventListener('close', () => d.remove());
  await render();
}

async function viewTeam() {
  setHeader('Team & account', '#/');
  const me = cloud.member;
  const isAdmin = me?.role === 'admin';
  $app.innerHTML = `
    <div class="stack">
      <div class="panel">
        <h3>You</h3>
        <p>${esc(me?.name || '')} <span class="muted">${esc(cloud.user.email)}${me ? ` · ${esc(me.role)}` : ''}</span></p>
        <div class="row wrap">
          <button class="btn" id="pw">Change password</button>
          <button class="btn danger" id="out">Sign out</button>
        </div>
      </div>
      <div class="panel" id="team"><h3>Team</h3><p class="muted">${navigator.onLine ? 'Loading…' : 'Connect to the internet to see the team list.'}</p></div>
    </div>`;

  document.getElementById('pw').onclick = async () => {
    const pw = prompt('New password (at least 8 characters):');
    if (!pw) return;
    if (pw.length < 8) return toast('Too short — use at least 8 characters', 'err');
    try { await sync.changePassword(pw); toast('Password changed'); } catch (err) { toast(err.message, 'err'); }
  };
  document.getElementById('out').onclick = () => signOutDialog();

  if (!navigator.onLine) return;
  const $team = document.getElementById('team');
  let team;
  try { team = await sync.listTeam(); } catch (err) { $team.innerHTML = `<h3>Team</h3><p>${esc(err.message)}</p>`; return; }

  $team.innerHTML = `
    <h3>Team (${team.length})</h3>
    <ul class="list team">${team.map((m) => `
      <li><div class="member">
        <span class="num">${esc(m.initials || '—')}</span>
        <span class="sum">${esc(m.name || m.email)} <small>${esc(m.email)}${m.role && m.role !== 'recorder' ? ' · ' + esc(m.role) : ''}</small></span>
        ${isAdmin && m.email !== me.email ? `<button class="x" data-rm="${esc(m.email)}" aria-label="Remove ${esc(m.email)}">✕</button>` : ''}
      </div></li>`).join('')}
    </ul>
    ${isAdmin ? `
      <form id="add" class="form" style="margin-top:1rem">
        <h3>Add someone</h3>
        <div class="grid">
          <div class="field"><label for="m-name">Name</label><input id="m-name" required></div>
          <div class="field"><label for="m-ini">Initials</label><input id="m-ini" maxlength="4"></div>
          <div class="field wide"><label for="m-email">Email</label><input id="m-email" type="email" required></div>
          <div class="field"><label for="m-role">Role</label><select id="m-role"><option value="recorder">Recorder</option><option value="supervisor">Supervisor (sees the staff log)</option><option value="admin">Admin (can manage team)</option></select></div>
        </div>
        <div class="actions"><button class="btn primary">Add to team</button></div>
        <p class="muted"><strong>Then create their login:</strong> Supabase → Authentication → Users → Add user → Create new user, with the same email and a temporary password, and tick <em>Auto confirm user</em>. They can change the password in this screen once signed in.</p>
      </form>` : '<p class="muted">Only admins can add or remove people.</p>'}`;

  $team.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = async () => {
    if (!confirm(`Remove ${b.dataset.rm} from the team? They’ll lose access straight away. Their records stay.`)) return;
    try { await sync.removeMember(b.dataset.rm); toast('Removed'); viewTeam(); } catch (err) { toast(err.message, 'err'); }
  }));
  const add = document.getElementById('add');
  if (add) add.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await sync.saveMember({
        email: document.getElementById('m-email').value,
        name: document.getElementById('m-name').value.trim(),
        initials: document.getElementById('m-ini').value.trim().toUpperCase(),
        role: document.getElementById('m-role').value,
      });
      toast('Added to the team');
      viewTeam();
    } catch (err) { toast(err.message, 'err'); }
  };
}

function drawSyncStatus() {
  if (!cloud.enabled || !cloud.user) { $sync.hidden = true; return; }
  const s = sync.status;
  const n = s.pending;
  const [icon, text, cls] =
    s.state === 'syncing' ? ['↻', 'Syncing', 'busy'] :
    s.state === 'offline' || !navigator.onLine ? ['○', n ? `Offline · ${n}` : 'Offline', 'off'] :
    s.state === 'error' ? ['!', 'Sync problem', 'err'] :
    n ? ['↑', `${n} to sync`, 'busy'] :
    ['✓', 'Synced', 'ok'];
  $sync.hidden = false;
  $sync.className = `sync ${cls}`;
  $sync.innerHTML = `<span aria-hidden="true">${icon}</span> ${text}`;
  $sync.title = s.error || (s.last ? `Last synced ${new Date(s.last).toLocaleTimeString()}` : '');
}
$sync.onclick = () => {
  if (sync.status.state === 'error') toast(`Sync problem: ${sync.status.error}`, 'err');
  else if (!navigator.onLine) toast('No signal — your records are safe on this phone and will upload later');
  sync.syncNow();
};
window.addEventListener('fw:status', drawSyncStatus);
window.addEventListener('online', drawSyncStatus);
window.addEventListener('offline', drawSyncStatus);

// When other people's changes arrive, refresh the screen — but never under someone mid-edit.
window.addEventListener('fw:changed', async () => {
  await cforms.loadForms(db).catch(() => {}); // a form someone else made or changed
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'kit') return refreshKit(); // the kit pages redraw themselves
  const editing = parts[0] === 'project' || (parts[0] === 'p' && parts.length === 4) || (parts[0] === 'p' && parts[2] === 'plan');
  if (!editing && parts[0] !== 'team') route({ keepScroll: true });
});
window.addEventListener('fw:member', () => { if (location.hash === '#/team') viewTeam(); });

// ---------- router ----------
const allUp = async () => !(await db.all('records')).some((r) => r.dirty);
// After each sync: let go of locks left by a form closed with no signal, or by the app being shut
window.addEventListener('fw:status', (e) => { if (e.detail.state === 'ok') sweepLocks(cloud.client, { app: true, ready: allUp }).catch(() => {}); });

async function route(opts = {}) {
  if (formLock) {
    // Left the form: the next person can have it once this phone's changes have gone up
    formLock.stop(async () => { if (await allUp()) return true; await sync.syncNow(); return allUp(); });
    formLock = null;
  }
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (!opts.keepScroll) window.scrollTo(0, 0);
  drawSyncStatus();
  // The bottom navigation belongs to the project pages; forms keep the bottom for Save
  if (!(parts[0] === 'p' && parts.length <= 3)) {
    document.getElementById('bottom-nav')?.remove();
    document.body.classList.remove('has-nav', 'fullmap');
  }
  try {
    if (cloud.enabled && !cloud.user) return viewSignIn();
    if (parts[0] === 'team' && cloud.enabled) return await viewTeam();
    if (parts[0] === 'kit' && cloud.enabled) {
      $app.innerHTML = '<section></section>';
      return await viewKit($app.firstElementChild, parts.slice(1), { client: cloud.client, isSupervisor: isSupervisor(), toast, ask, setHeader,
        me: { email: cloud.user.email, name: cloud.member?.name || '' }, syncSoon: sync.syncSoon, go: (to) => { location.hash = to; } });
    }
    if (!parts.length) return await viewProjects();
    if (parts[0] === 'project') return await viewProjectEdit(parts[1] || 'new');
    if (parts[0] === 'p' && parts.length <= 3) return await viewProject(parts[1], parts[2]);
    if (parts[0] === 'p' && parts[2] === 'forms' && parts.length === 4) return await viewFormBuilder(parts[1], parts[3]);
    if (parts[0] === 'p' && parts.length === 4) return await viewRecord(parts[1], parts[2], parts[3]);
    notFound();
  } catch (err) {
    console.error(err);
    $app.innerHTML = `<div class="empty"><h2>Something went wrong</h2><p>${esc(err.message)}</p><a class="btn" href="#/">Home</a></div>`;
  }
}

// Never fail silently in the field: surface any unexpected error.
window.addEventListener('unhandledrejection', (e) => toast(`Error: ${e.reason?.message || e.reason}`, 'err'));
window.addEventListener('error', (e) => {
  // A browser notice, not a fault: something changed size while sizes were being read, and is dealt with next frame
  if (/^ResizeObserver loop/.test(e.message)) return;
  toast(`Error: ${e.message}`, 'err');
});

startCombos();
window.addEventListener('hashchange', () => route());
sync.initCloud().finally(async () => { await cforms.loadForms(db).catch((e) => console.error(e)); route(); });
walk.resumeWalk().catch(() => {});

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadWorker = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
    // An app left open on a phone: look for a new version whenever it comes back to the front
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  // A new version has taken over: offer a reload (not automatic, so a half-filled form isn't lost)
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadWorker || document.getElementById('update-ready')) return;
    const b = document.createElement('button');
    b.id = 'update-ready';
    b.className = 'update-ready';
    b.textContent = '↻ App updated: tap to reload';
    b.onclick = () => location.reload();
    document.body.appendChild(b);
  });
}
if (navigator.storage?.persist) navigator.storage.persist();
