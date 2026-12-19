// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Health and safety: the lists and rules behind the H&S records (incidents and near misses, toolbox
// talks and inductions, dynamic risk assessments, plant checks, safety equipment, hazards), the daily safety
// check on the staff log and the permit to dig on a trench, and the H&S summary for a project.
// The record types themselves are in js/schema.js. Nothing here is legal advice: the RIDDOR prompts
// follow HSE's guidance (hse.gov.uk/riddor) as a reminder, and the company's own procedures come first.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const YES_NO = ['Yes', 'No', 'N/A'];

export const INCIDENT_KINDS = ['Near miss', 'Injury', 'Ill health', 'Dangerous occurrence', 'Unsafe act or condition', 'Damage to property or plant', 'Environmental (spill, pollution)'];
export const TREATMENT = ['None', 'First aid on site', 'Went to a GP or walk-in centre', 'Taken to hospital (A&E)', 'Ambulance called'];
export const TIME_OFF = ['No time off', 'Went home for the day', 'Off work 1–3 days', 'Off work 4–7 days', 'Off work over 7 days', 'Not known yet'];

// RIDDOR: what makes an incident reportable to HSE, worded for the form (each a tick box)
export const RIDDOR = [
  ['riddorSpecified', 'A specified injury: a fracture (not fingers, thumbs or toes), amputation, loss of sight, a crush injury to the head or torso, a serious burn, scalping, loss of consciousness, or hypothermia, heat illness or resuscitation after work in an enclosed space'],
  ['riddorOver7', 'Off work, or unable to do their normal work, for more than 7 days in a row (not counting the day it happened)'],
  ['riddorPublic', 'A member of the public taken straight from site to hospital for treatment'],
  ['riddorDangerous', 'A dangerous occurrence, e.g. striking a live underground cable, collapse of an excavation, plant overturning or contact with an overhead power line'],
  ['riddorDisease', 'A reportable work-related disease, e.g. leptospirosis (Weil’s disease), hand-arm vibration syndrome or occupational dermatitis'],
];
export const riddorReportable = (r) => RIDDOR.some(([k]) => r?.[k]);
/** When HSE needs the report, from HSE's RIDDOR guidance */
export const riddorDeadline = (r) => (r.riddorSpecified || r.riddorDangerous || r.riddorPublic
  ? 'Tell HSE without delay, and send the report within 10 days'
  : r.riddorOver7 ? 'Report within 15 days of the incident'
  : r.riddorDisease ? 'Report as soon as a doctor confirms the diagnosis in writing' : '');

// The daily safety check on the staff log: [field, question]
export const DAILY_CHECKS = [
  ['chkWelfare', 'Welfare open, clean and stocked (toilet, hand washing, drinking water)'],
  ['chkFirstAid', 'First-aid kit checked and a first aider on site'],
  ['chkFire', 'Fire point and extinguisher in place'],
  ['chkEmergency', 'Emergency plan known: assembly point, nearest A&E, phone signal'],
  ['chkEdges', 'Excavation edges protected: barriers and signs in place'],
  ['chkSpoil', 'Spoil heaps set back from edges (at least 1 m) and stable'],
  ['chkAccess', 'Safe ways in and out of deep excavations (ladders or steps)'],
  ['chkSupport', 'Excavations over 1.2 m deep stepped, battered or supported'],
  ['chkServices', 'Cable avoidance done and permits in place where digging today'],
  ['chkPlant', 'Plant pre-use checks done and a banksman named'],
  ['chkWeather', 'Weather checked (heat, cold, lightning, high wind)'],
  ['chkPPE', 'Everyone has their PPE (boots, hi-vis, gloves, hard hat where needed)'],
];

// Dynamic risk assessment: done at the point of work, before a task starts or when things change.
// The RAMS themselves are written and signed outside the app; this records the check on the day.
export const DRA_REASONS = ['Start of the day', 'Starting a new task', 'Conditions changed (weather, ground, people)', 'New plant or people on site', 'After an incident or near miss'];
export const DRA_TASKS = ['Machine stripping or trenching', 'Hand excavation', 'Excavation over 1.2 m deep', 'Working near plant', 'Spoil heaps and backfilling',
  'Sampling and finds processing', 'Survey', 'Metal detecting or fieldwalking', 'Borehole or auger survey', 'Human remains', 'Setting up or clearing site', 'Other (describe)'];
export const DRA_HAZARDS = ['Falls into excavations', 'Collapse of excavation sides', 'Plant and vehicles moving', 'Buried services', 'Overhead power lines',
  'Spoil heaps', 'Water in the excavation or flooding', 'Weather (heat, cold, lightning, wind)', 'Slips, trips and uneven ground', 'Manual handling',
  'Hand tools', 'Contaminated ground', 'Unexploded ordnance (UXO)', 'Animals, ticks or Weil’s disease', 'Members of the public on or near site', 'Livestock'];
export const DRA_CONTROLS = ['Barriers and signs at edges', 'Sides stepped or battered', 'Shoring or trench box', 'Spoil set back at least 1 m',
  'Exclusion zone around plant', 'Banksman / plant marshal named', 'Cable avoidance scan (CAT and Genny) done', 'Permit to dig in place',
  'Ladder or steps for access', 'Pumping or drainage', 'Water, shade and breaks', 'Gloves and hand washing', 'PPE checked',
  'Area fenced from the public', 'Toolbox talk given', 'Work stopped until made safe'];
export const RISK = ['Low', 'Medium', 'High'];
export const DRA_DECISIONS = ['Safe to proceed', 'Proceed with the extra controls', 'Stop: tell the supervisor'];
/** A dynamic risk assessment that stopped work and has not yet been made safe to restart */
export const draStopped = (r) => r.decision === 'Stop: tell the supervisor' && !String(r.restart || '').trim();

// Plant pre-use check: [field, item]
export const PLANT_CHECKS = [
  ['pcTracks', 'Tracks, tyres and wheels'],
  ['pcHydraulics', 'Hydraulics: no leaks, hoses sound'],
  ['pcFluids', 'Fuel, oil and coolant levels'],
  ['pcLights', 'Lights, beacon and horn'],
  ['pcAlarms', 'Travel and slew alarms work'],
  ['pcVision', 'Mirrors, cameras and windows clean'],
  ['pcHitch', 'Quick hitch locked (safety pin in, check done)'],
  ['pcBucket', 'Bucket, teeth and attachments sound'],
  ['pcSeatbelt', 'Seat belt works'],
  ['pcExtinguisher', 'Fire extinguisher in the cab'],
  ['pcSpillKit', 'Spill kit on site'],
];

export const TALK_TOPICS = ['Site induction', 'Working near excavations and trench edges', 'Spoil heaps', 'Working with plant and banksmen', 'Underground services and cable avoidance',
  'Overhead power lines', 'Manual handling', 'Slips, trips and falls', 'Hand tools and mattocks', 'Hot weather and sun', 'Cold weather', 'Lightning and storms',
  'Leptospirosis (Weil’s disease) and hygiene', 'Ticks and Lyme disease', 'Contaminated ground', 'Asbestos', 'Unexploded ordnance (UXO)', 'Human remains',
  'Lone working', 'Emergency procedures and first aid', 'PPE', 'Noise and vibration', 'Working near water', 'Public and site security', 'Other (describe)'];

export const EQUIPMENT_KINDS = ['First-aid kit', 'Fire extinguisher', 'Eye wash', 'Defibrillator (AED)', 'Gas monitor', 'Cable locator (CAT)', 'Signal generator (Genny)',
  'Ladder', 'Trench support', 'Harness or lanyard', 'Lifejacket', 'Spill kit', 'Other'];

export const HAZARDS = ['Deep excavation', 'Unstable section or edge', 'Soft or waterlogged ground', 'Live underground service', 'Overhead power line', 'Plant working area',
  'Spoil heap', 'Contaminated ground', 'Asbestos', 'Unexploded ordnance (UXO) risk', 'Human remains', 'Wasps, animals or plants', 'Sharps or needles', 'Slip or trip', 'Water', 'Other'];

const day = (s) => (s ? new Date(`${s}T12:00:00`) : null);
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Days until a date (negative: past), or null */
export const daysUntil = (s, from = todayStr()) => (s && day(s) && !isNaN(day(s)) ? Math.round((day(s) - day(from)) / 86400000) : null);
/** An equipment item's check status: { n (days to go), text, level: 'over' | 'soon' | 'ok' | 'none' } */
export function equipmentDue(r) {
  if (r.status === 'Out of use' || r.status === 'Gone') return { n: null, text: r.status, level: 'none' };
  const n = daysUntil(r.nextDue);
  if (n == null) return { n, text: 'No check date', level: 'soon' };
  if (n < 0) return { n, text: `⚠ Overdue by ${-n} day${n === -1 ? '' : 's'}`, level: 'over' };
  if (n <= 30) return { n, text: n === 0 ? '⚠ Due today' : `Due in ${n} day${n === 1 ? '' : 's'}`, level: 'soon' };
  return { n, text: `Next check in ${n} days`, level: 'ok' };
}

/** Names of the people who were at a toolbox talk or induction: the ticked names and the typed ones */
export const attendeesOf = (r) => [...new Set([...(Array.isArray(r.attendees) ? r.attendees : []),
  ...String(r.attendeesOther || '').split(/\n|;|,/)].map((s) => String(s).trim()).filter(Boolean))];
const keyName = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
/** Everyone inducted on this project (site inductions and visitor inductions), by name */
export function inductedNames(records) {
  const out = new Map();
  for (const r of records) {
    if (r.deleted || r.type !== 'briefing' || !/induction/i.test(r.kind || '')) continue;
    for (const n of attendeesOf(r)) if (!out.has(keyName(n)) || String(r.date) < String(out.get(keyName(n)).date)) out.set(keyName(n), { name: n, date: r.date });
  }
  return out;
}
export const isInducted = (inducted, name) => inducted.has(keyName(name));

// Names to tick on a toolbox talk: set by the app from the project's staff logs and the team list
let PEOPLE = [];
export const setPeople = (names) => { PEOPLE = [...new Set(names.map((s) => String(s || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)); };
export const peopleOptions = () => PEOPLE;

/** Answers that are "No" on a Yes / No / N/A checklist */
export const noes = (r, list) => list.filter(([k]) => r?.[k] === 'No');
export const answered = (r, list) => list.filter(([k]) => r?.[k]).length;

// ---- The H&S summary for a project --------------------------------------------------------------

/** The figures for a project's H&S summary, from the records this person can see. */
export function safetyFigures(records) {
  const live = records.filter((r) => !r.deleted);
  const of = (t) => live.filter((r) => r.type === t);
  const inc = of('incident');
  const kinds = new Map();
  for (const r of inc) kinds.set(r.kind || 'Not set', (kinds.get(r.kind || 'Not set') || 0) + 1);
  const staff = of('staff');
  let hours = 0;
  for (const s of staff) for (const p of s.staff || []) {
    const [a, b] = [p.in || s.dayStart, p.out || s.dayEnd].map((t) => (/^\d\d?:\d\d$/.test(t || '') ? Number(t.split(':')[0]) * 60 + Number(t.split(':')[1]) : null));
    if (a != null && b != null && b > a) hours += Math.max(0, (b - a - (Number(s.breakMins) || 0)) / 60);
  }
  const reportable = inc.filter(riddorReportable);
  const checks = staff.filter((s) => answered(s, DAILY_CHECKS));
  return {
    incidents: inc.length, nearMisses: inc.filter((r) => r.kind === 'Near miss').length, kinds: [...kinds].sort((a, b) => b[1] - a[1]),
    riddor: reportable.length, riddorUnreported: reportable.filter((r) => !r.riddorReported).length,
    openIncidents: inc.filter((r) => !r.closed).length,
    hours: Math.round(hours), staffDays: staff.length,
    // accident frequency rate: RIDDOR-reportable incidents per 100,000 hours worked
    afr: hours > 0 ? (reportable.length * 100000) / hours : null,
    checkDays: checks.length, checkNoes: checks.filter((s) => noes(s, DAILY_CHECKS).length).length,
    talks: of('briefing').filter((r) => !/induction/i.test(r.kind || '')).length, inductions: inductedNames(live).size,
    dras: of('dra').length, draStops: of('dra').filter(draStopped).length,
    plantChecks: of('plantcheck').length, plantUnsafe: of('plantcheck').filter((r) => r.safe && r.safe !== 'Safe to use').length,
    equipOver: of('equipment').filter((r) => equipmentDue(r).level === 'over').length,
    equipSoon: of('equipment').filter((r) => equipmentDue(r).level === 'soon').length,
    hazards: of('hazard').filter((r) => (r.status || 'Active') !== 'Removed').length,
    permitsMissing: of('trench').filter((r) => !(r.catScan && r.permit)).length,
    seesStaff: staff.length > 0,
  };
}

/** The H&S summary as HTML: a row of figures and the things that need doing. href(type) links a register. */
export function safetySummaryHTML(records, { href = () => null, staffHidden = false } = {}) {
  const f = safetyFigures(records);
  const a = (t, text) => { const h = href(t); return h ? `<a href="${esc(h)}">${text}</a>` : text; };
  const fig = (n, label, t, warn = false) => `<div class="hs-fig${warn ? ' warn' : ''}"><b>${n}</b><span>${a(t, esc(label))}</span></div>`;
  const todo = [
    f.riddorUnreported && `${f.riddorUnreported} RIDDOR-reportable incident${f.riddorUnreported === 1 ? '' : 's'} not marked as reported to HSE`,
    f.openIncidents && `${f.openIncidents} incident${f.openIncidents === 1 ? '' : 's'} not closed yet`,
    f.equipOver && `${f.equipOver} equipment check${f.equipOver === 1 ? '' : 's'} overdue`,
    f.equipSoon && `${f.equipSoon} equipment check${f.equipSoon === 1 ? '' : 's'} due within 30 days`,
    f.draStops && `${f.draStops} risk assessment${f.draStops === 1 ? '' : 's'} stopped work and not yet made safe to restart`,
    f.plantUnsafe && `${f.plantUnsafe} plant check${f.plantUnsafe === 1 ? '' : 's'} found a machine not safe to use`,
    f.permitsMissing && `${f.permitsMissing} trench${f.permitsMissing === 1 ? '' : 'es'} without a CAT scan and permit to dig recorded`,
  ].filter(Boolean);
  return `<div class="hs-summary">
    <div class="hs-figs">
      ${fig(f.incidents, f.incidents === 1 ? 'incident or near miss' : 'incidents and near misses', 'incident', f.riddor > 0)}
      ${fig(f.nearMisses, `near miss${f.nearMisses === 1 ? '' : 'es'}`, 'incident')}
      ${fig(f.riddor, 'RIDDOR reportable', 'incident', f.riddor > 0)}
      ${staffHidden ? '' : fig(f.hours.toLocaleString('en-GB'), 'person-hours (staff log)', 'staff')}
      ${staffHidden || f.afr == null ? '' : fig(f.afr.toFixed(2), 'accident frequency rate (RIDDOR per 100,000 h)', 'staff')}
      ${fig(f.inductions, `${f.inductions === 1 ? 'person' : 'people'} inducted`, 'briefing')}
      ${fig(f.talks, `toolbox talk${f.talks === 1 ? '' : 's'}`, 'briefing')}
      ${staffHidden ? '' : fig(`${f.checkDays}`, `daily safety check${f.checkDays === 1 ? '' : 's'}${f.checkNoes ? ` (${f.checkNoes} with a No)` : ''}`, 'staff', f.checkNoes > 0)}
      ${fig(f.plantChecks, `plant check${f.plantChecks === 1 ? '' : 's'}`, 'plantcheck', f.plantUnsafe > 0)}
      ${fig(f.dras, `dynamic risk assessment${f.dras === 1 ? '' : 's'}`, 'dra', f.draStops > 0)}
      ${fig(f.hazards, `active hazard${f.hazards === 1 ? '' : 's'}`, 'hazard', f.hazards > 0)}
    </div>
    ${todo.length ? `<ul class="hs-todo">${todo.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p class="muted small">Nothing outstanding.</p>'}
    ${f.kinds.length ? `<p class="muted small">Incidents by kind: ${f.kinds.map(([k, n]) => `${esc(k)} ${n}`).join(' · ')}</p>` : ''}
  </div>`;
}
