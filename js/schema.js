// Fieldworker Recording · Copyright (c) 2026 Ben Turner. All rights reserved. See LICENSE.
// Record types and their fields. Edit this file to change what gets recorded —
// the forms, lists and exports are all generated from it.
//
// Field options:
//   key, label, type (text|textarea|number|select|date|time|checkbox|ref)
//   refType (for ref: which register the number must come from, e.g. 'feature')
//   options (for select), hint, required, wide (span full width), showIf(record)
//   hidden (kept on the record and in the database/QGIS, but not shown on the form)
//   list (text: suggestions from a datalist the form builds, e.g. 'area-list';
//         a VOCAB list also shows whether the value is a listed term)
//
// Type options: view (database view name, default fw_<plural>), location (GPS
// capture on the form), hasImages, check(r) (quality prompts at save: a list
// of things worth a second look), history (fields whose earlier values are
// kept in interpretationHistory when they change), runField (numbers run
// separately per value of this field, e.g. per camera), uniqueKey(r) (what
// must be unique, default the number), numberLabel / numberHint, blockSize (default size
// of a number block for this register; 0 = no blocks), noNumber (no register number of its own: the
// record is known by name(r) instead, and keeps a hidden internal number).

export const CONTEXT_TYPES = ['Cut', 'Fill', 'Layer', 'Deposit', 'Masonry', 'Timber', 'Skeleton', 'Other'];

const isDeposit = (r) => ['Fill', 'Layer', 'Deposit'].includes(r.contextType);
const isCut = (r) => r.contextType === 'Cut';
const isMasonry = (r) => r.contextType === 'Masonry';

// Worded to read as a sentence: "Context 1001 is ABOVE context 1002"
export const RELATIONSHIPS = {
  above: 'is ABOVE',
  below: 'is BELOW',
  cuts: 'CUTS',
  cutBy: 'is CUT BY',
  fills: 'FILLS',
  filledBy: 'is FILLED BY',
  abuts: 'ABUTS',
  abuttedBy: 'is ABUTTED BY',
  sameAs: 'is the SAME AS',
};

// Each relationship and what it means from the other context's point of view.
export const RECIPROCAL = {
  above: 'below', below: 'above',
  cuts: 'cutBy', cutBy: 'cuts',
  fills: 'filledBy', filledBy: 'fills',
  abuts: 'abuttedBy', abuttedBy: 'abuts',
  sameAs: 'sameAs',
};

// Which relationships imply "this context is later than the other" (for the matrix check).
export const LATER_THAN = ['above', 'cuts', 'fills'];

// How sure the recorder is: on interpretations and on stratigraphic relationships.
export const CONFIDENCE = ['Certain', 'Probable', 'Possible'];

// Interpretation, how sure, why, and what would change it (contexts and features)
const interpretive = [
  { key: 'confidence', label: 'Confidence', type: 'select', options: CONFIDENCE },
  { key: 'confidenceBasis', label: 'Why? (the evidence)', type: 'text', wide: true, hint: 'e.g. clear edge in section; sealed by 1003' },
  { key: 'reflection', label: 'What would change this interpretation?', type: 'textarea', wide: true,
    hint: 'e.g. finds from the lower fill; seeing the base in the next slot' },
];
const HISTORY = ['interpretation', 'confidence', 'confidenceBasis'];

const common = {
  recorder: { key: 'recorder', label: 'Recorded by', type: 'text', hint: 'Initials' },
  date: { key: 'date', label: 'Date', type: 'date' },
  notes: { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
};

export const TYPES = {
  trench: {
    label: 'Trench',
    plural: 'Trenches',
    prefix: '',
    startNumber: 1,
    blockSize: 10,
    location: false, // the trench outline is the trench_location shape in QGIS
    hasImages: true,
    summary: (r) => [r.trenchType, r.length && r.width ? `${r.length} × ${r.width} m` : '',
      r.archaeologyPresent === 'Yes' ? 'archaeology present' : r.archaeologyPresent === 'No' ? 'no archaeology' : ''].filter(Boolean).join(' — '),
    fields: [
      { key: 'trenchType', label: 'Type', type: 'select', section: 'Trench',
        options: ['Evaluation trench', 'Open area', 'Test pit', 'Strip, map & sample', 'Watching brief area', 'Other'] },
      { key: 'purpose', label: 'Purpose / target', type: 'text', wide: true, hint: 'e.g. geophysical anomaly, blank area' },
      { key: 'length', label: 'Length (m)', type: 'number', section: 'Dimensions' },
      { key: 'width', label: 'Width (m)', type: 'number' },
      { key: 'area', label: 'Area (m²)', type: 'number' },
      { key: 'depthMax', label: 'Max depth (m)', type: 'number' },
      { key: 'orientation', label: 'Orientation', type: 'text', hint: 'e.g. NE–SW' },
      { key: 'topsoilDepth', label: 'Topsoil depth (m)', type: 'number', section: 'Soils & levels' },
      { key: 'subsoilDepth', label: 'Subsoil depth (m)', type: 'number' },
      { key: 'levelTop', label: 'Ground level (m OD)', type: 'number' },
      { key: 'levelNatural', label: 'Top of natural (m OD)', type: 'number' },
      { key: 'natural', label: 'Natural geology', type: 'text', wide: true, hint: 'e.g. orange-brown sandy clay' },
      { key: 'machine', label: 'Machine / bucket', type: 'text', hint: 'e.g. 13 t 360°, 1.8 m ditching bucket' },
      { key: 'dateOpened', label: 'Date opened', type: 'date' },
      { key: 'archaeologyPresent', label: 'Archaeology present', type: 'select', section: 'Archaeology', options: ['Yes', 'No', 'Unsure'] },
      { key: 'archaeologyRecorded', label: 'Archaeology recorded', type: 'select', options: ['Yes', 'No'] },
      { key: 'backfilled', label: 'Backfilled', type: 'select', options: ['Yes', 'No'] },
      { key: 'description', label: 'Description', type: 'textarea', wide: true, section: 'Description', hint: 'Sequence, deposits, features seen, truncation, finds' },
      { ...common.notes, section: 'Notes & recorder' }, common.recorder, common.date,
    ],
  },

  context: {
    label: 'Context',
    plural: 'Contexts',
    prefix: '',
    startNumber: 1000,
    blockSize: 100,
    location: false, // located by the surveyor
    summary: (r) => [r.contextType, r.interpretation && r.interpretation + (r.confidence && r.confidence !== 'Certain' ? ` (${r.confidence.toLowerCase()})` : '')].filter(Boolean).join(' — '),
    history: HISTORY,
    // Prompts, not rules: asked once per set of issues, then the recorder decides
    check: (r) => [
      isDeposit(r) && !r.colour && 'No colour recorded',
      isDeposit(r) && !r.inclusions && 'No inclusions recorded (write “none” if there are none)',
      isCut(r) && !(r.shapePlan && r.sides && r.base) && 'Cut not fully described (shape in plan, sides, base)',
      String(r.description || '').trim().length < 25 && 'Description is very short',
      !r.interpretation && 'No interpretation yet (even a provisional one helps)',
      r.interpretation && !r.confidence && 'How sure are you of the interpretation? (confidence)',
      !(r.relationships || []).length && 'No stratigraphic relationships yet',
    ].filter(Boolean),
    fields: [
      { key: 'contextType', label: 'Type', type: 'select', options: CONTEXT_TYPES, required: true, section: 'Context' },
      { key: 'trench', label: 'Trench no.', type: 'ref', refType: 'trench', hint: 'Evaluations: the trench it lies in' },
      { key: 'area', label: 'Area', type: 'text', list: 'area-list', hint: 'Area no. from the limit of excavation' },
      // Filled in from the intervention; not on the form but kept for QGIS
      { key: 'feature', label: 'Feature no.', type: 'ref', refType: 'feature', hidden: true },
      { key: 'intervention', label: 'Intervention no.', type: 'ref', refType: 'intervention' },

      // Deposit description
      { key: 'colour', label: 'Colour', type: 'text', hint: 'e.g. mid greyish brown', showIf: isDeposit, section: 'Description' },
      { key: 'composition', label: 'Composition', type: 'select', showIf: isDeposit,
        options: ['Clay', 'Silty clay', 'Clayey silt', 'Silt', 'Sandy silt', 'Silty sand', 'Sand', 'Gravel', 'Loam', 'Peat', 'Other'] },
      { key: 'compaction', label: 'Compaction', type: 'select', showIf: isDeposit,
        options: ['Loose', 'Friable', 'Moderately compact', 'Compact', 'Firm', 'Hard', 'Plastic'] },
      { key: 'inclusions', label: 'Inclusions', type: 'textarea', wide: true, showIf: isDeposit,
        hint: 'Frequency, size, type — e.g. occasional sub-angular flint pebbles <20 mm, rare charcoal flecks' },

      // Cut description
      { key: 'shapePlan', label: 'Shape in plan', type: 'text', showIf: isCut, hint: 'e.g. sub-circular, linear' },
      { key: 'sides', label: 'Sides', type: 'text', showIf: isCut, hint: 'e.g. steep, concave' },
      { key: 'base', label: 'Base', type: 'text', showIf: isCut, hint: 'e.g. flat, rounded' },
      { key: 'breakTop', label: 'Break of slope (top)', type: 'text', showIf: isCut },
      { key: 'breakBase', label: 'Break of slope (base)', type: 'text', showIf: isCut },
      { key: 'orientation', label: 'Orientation', type: 'text', showIf: isCut, hint: 'e.g. NE–SW' },

      // Masonry
      { key: 'materials', label: 'Materials', type: 'text', showIf: isMasonry },
      { key: 'bond', label: 'Bond / Coursing', type: 'text', showIf: isMasonry },
      { key: 'bonding', label: 'Bonding material', type: 'text', showIf: isMasonry },

      { key: 'length', label: 'Length (m)', type: 'number', section: 'Dimensions' },
      { key: 'width', label: 'Width / Diam. (m)', type: 'number' },
      { key: 'depth', label: 'Depth / Thick. (m)', type: 'number' },

      { key: 'description', label: 'Description', type: 'textarea', wide: true, section: 'Interpretation' },
      { key: 'interpretation', label: 'Interpretation', type: 'text', wide: true },
      ...interpretive,
      { key: 'excavationMethod', label: 'Method', type: 'select',
        options: ['Hand — 50%', 'Hand — 100%', 'Hand — slot', 'Machine', 'Unexcavated'] },
      { key: 'datingEvidence', label: 'Dating evidence', type: 'text', wide: true },
      { ...common.recorder, section: 'Recorder & notes' }, { ...common.date, label: 'Date recorded' }, common.notes,
    ],
  },

  feature: {
    label: 'Feature',
    plural: 'Features',
    prefix: '',
    startNumber: 1,
    blockSize: 20,
    location: true,
    summary: (r) => [r.featureType, r.interpretation].filter(Boolean).join(' — '),
    history: HISTORY,
    check: (r) => [r.interpretation && !r.confidence && 'How sure are you of the interpretation? (confidence)'].filter(Boolean),
    fields: [
      { key: 'featureType', label: 'Type', type: 'select',
        options: ['Pit', 'Posthole', 'Stakehole', 'Ditch', 'Gully', 'Linear', 'Ring ditch', 'Enclosure ditch', 'Hearth', 'Oven / Kiln', 'Grave', 'Cremation', 'Wall', 'Structure', 'Surface', 'Natural feature', 'Other'] },
      { key: 'trench', label: 'Trench / Area', type: 'text' },
      { key: 'period', label: 'Period (provisional)', type: 'text', list: 'period-list' },
      { key: 'interpretation', label: 'Interpretation', type: 'text', wide: true },
      ...interpretive,
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      common.recorder, common.date, common.notes,
    ],
  },

  intervention: {
    label: 'Intervention',
    plural: 'Interventions',
    prefix: '',
    startNumber: 1,
    blockSize: 20,
    location: true,
    summary: (r) => [r.interventionType, r.feature && `feature ${r.feature}`].filter(Boolean).join(' — '),
    fields: [
      { key: 'feature', label: 'Feature no.', type: 'ref', refType: 'feature' },
      { key: 'interventionType', label: 'Type', type: 'select',
        options: ['Slot', 'Box section', 'Segment', 'Terminus', 'Half-section', 'Quadrant', 'Full excavation', 'Sondage', 'Test pit', 'Other'] },
      { key: 'trench', label: 'Trench / Area', type: 'text' },
      { key: 'percentExcavated', label: '% of feature excavated', type: 'number' },
      { key: 'orientation', label: 'Orientation', type: 'text', hint: 'e.g. NE–SW' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      common.recorder, common.date, common.notes,
    ],
  },

  // Small finds: numbered from the register and surveyed in (shape in gis.small_finds)
  find: {
    label: 'Small find',
    plural: 'Small finds',
    view: 'fw_finds',
    prefix: 'SF',
    startNumber: 1,
    blockSize: 50,
    location: false,
    summary: (r) => [r.material, r.objectType, r.context && `context ${r.context}`].filter(Boolean).join(' — '),
    fields: [
      { key: 'context', label: 'Context', type: 'ref', refType: 'context', required: true },
      { key: 'material', label: 'Material', type: 'select',
        options: ['Pottery', 'CBM', 'Animal bone', 'Human bone', 'Flint / Lithic', 'Glass', 'Copper alloy', 'Iron', 'Lead', 'Silver', 'Gold', 'Worked stone', 'Wood', 'Leather', 'Shell', 'Other'] },
      { key: 'objectType', label: 'Object', type: 'text', hint: 'e.g. brooch, coin, sherd', list: 'object-list' },
      { key: 'count', label: 'Fragment count', type: 'number' },
      { key: 'period', label: 'Period (field ID)', type: 'text', list: 'period-list' },
      { key: 'bagged', label: 'Bagged & labelled', type: 'checkbox' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      common.recorder, common.date,
    ],
  },

  // Bulk finds: recorded by context number, one entry per finds type — no BF number
  bulk: {
    label: 'Bulk find',
    plural: 'Bulk finds',
    view: 'fw_bulk_finds',
    prefix: '',
    startNumber: 1,
    noNumber: true,
    name: (r) => `Context ${r.context || '?'} · ${r.material || '?'}`,
    location: false,
    summary: (r) => [r.count && `× ${r.count}`, r.weight && `${r.weight} g`, r.period, r.bagged && 'bagged'].filter(Boolean).join(' — '),
    fields: [
      { key: 'context', label: 'Context', type: 'ref', refType: 'context', required: true },
      { key: 'intervention', label: 'Intervention no.', type: 'ref', refType: 'intervention', hint: 'Filled in from the context' },
      { key: 'material', label: 'Material', type: 'select', required: true,
        options: ['Pottery', 'CBM', 'Animal bone', 'Human bone', 'Burnt bone', 'Flint / Lithic', 'Burnt flint', 'Glass', 'Clay pipe', 'Iron', 'Slag', 'Fired clay', 'Stone', 'Shell', 'Other'] },
      { key: 'count', label: 'Fragment count', type: 'number' },
      { key: 'weight', label: 'Weight (g)', type: 'number' },
      { key: 'period', label: 'Period (field ID)', type: 'text', list: 'period-list' },
      { key: 'bagged', label: 'Bagged & labelled', type: 'checkbox' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      common.recorder, common.date,
    ],
  },

  sample: {
    label: 'Sample',
    plural: 'Samples',
    prefix: 'S',
    startNumber: 1,
    blockSize: 20,
    location: true,
    summary: (r) => [r.sampleType, r.context && `context ${r.context}`, r.volume && `${r.volume} L`].filter(Boolean).join(' — '),
    fields: [
      { key: 'context', label: 'Context', type: 'ref', refType: 'context', required: true },
      { key: 'sampleType', label: 'Type', type: 'select',
        options: ['Bulk (environmental)', 'Monolith', 'Kubiena', 'Spot', 'Radiocarbon', 'OSL', 'Archaeomagnetic', 'Other'] },
      { key: 'purpose', label: 'Purpose', type: 'text', hint: 'e.g. charred plant remains' },
      { key: 'volume', label: 'Volume (litres)', type: 'number' },
      { key: 'containers', label: 'No. of buckets / tubs', type: 'number' },
      { key: 'percentOfDeposit', label: '% of deposit', type: 'number' },
      { key: 'levelZ', label: 'Level (m OD)', type: 'number' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      common.recorder, common.date,
    ],
  },

  // Photo register: site photographs are taken on the site DSLR; this is the
  // register of shots. The number is the camera's JPEG number, and each camera
  // has its own run, so a shot is "4512 · cam 1".
  photo: {
    label: 'Photo',
    plural: 'Photos',
    prefix: '',
    startNumber: 1,
    blockSize: 0, // no number blocks: the camera numbers its shots
    location: false,
    runField: 'camera', // numbers run per camera: the next shot follows that camera's last one
    numberLabel: 'JPEG no.',
    numberHint: 'from the camera screen',
    name: (r) => `${r.number}${r.camera ? ` · cam ${r.camera}` : ''}`,
    // 0101 and 101 are the same shot
    uniqueKey: (r) => `${String(r.camera ?? '').trim().toLowerCase()}|${/^\d+$/.test(String(r.number).trim()) ? Number(r.number) : String(r.number).trim()}`,
    summary: (r) => [r.subject, r.facing && `facing ${r.facing}`, r.contexts && `(${String(r.contexts).split(/[,;]\s*/).join(') (')})`].filter(Boolean).join(' — '),
    fields: [
      { key: 'camera', label: 'Camera', type: 'text', list: 'camera-list', hint: 'e.g. 1', required: true },
      { key: 'subject', label: 'Subject', type: 'text', wide: true, required: true, hint: 'e.g. N-facing section of pit [1003]' },
      { key: 'contexts', label: 'Contexts shown', type: 'text', hint: 'e.g. 1001, 1002' },
      { key: 'facing', label: 'Facing', type: 'select', options: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'Vertical'] },
      { key: 'scales', label: 'Scales', type: 'text', hint: 'e.g. 1 × 1 m, 1 × 0.5 m' },
      common.recorder, common.date,
    ],
  },

  drawing: {
    label: 'Drawing',
    plural: 'Drawings',
    prefix: 'D',
    startNumber: 1,
    blockSize: 20,
    location: false,
    summary: (r) => [r.drawingType, r.scale, r.contexts].filter(Boolean).join(' — '),
    fields: [
      { key: 'drawingType', label: 'Type', type: 'select', options: ['Plan', 'Section', 'Elevation', 'Profile', 'Other'] },
      { key: 'scale', label: 'Scale', type: 'select', options: ['1:5', '1:10', '1:20', '1:50', '1:100', 'Other'] },
      { key: 'sheet', label: 'Sheet no.', type: 'text' },
      { key: 'contexts', label: 'Contexts shown', type: 'text', hint: 'e.g. 1001, 1002' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      common.recorder, common.date,
    ],
  },

  // ---------- Site management (forms only: no numbers, no map) ----------
  diary: {
    label: 'Diary entry',
    plural: 'Site diary',
    view: 'fw_site_diary',
    group: 'site',
    prefix: '',
    startNumber: 1,
    noNumber: true,
    blockSize: 0,
    location: false,
    name: (r) => `${niceDate(r.date)}${r.time ? ` ${r.time}` : ''} · ${r.recorder || '?'}`,
    sort: (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.time || '').localeCompare(String(a.time || '')),
    summary: (r) => [r.weather, r.followUp && '⚑ follow-up', clip(r.notes, 90)].filter(Boolean).join(' — '),
    fields: [
      { key: 'recorder', label: 'Name', type: 'text', required: true, hint: 'Your name' },
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'time', label: 'Time', type: 'time' },
      { key: 'site', label: 'Site', type: 'text', readonly: true, wide: true },
      { key: 'area', label: 'Area / trench', type: 'text', hint: 'Optional' },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true, required: true, rows: 8, hint: 'What happened on site: progress, decisions, problems, anything worth remembering' },
      { key: 'weather', label: 'Weather', type: 'select', options: ['Dry', 'Sunny', 'Overcast', 'Showers', 'Heavy rain', 'Windy', 'Frost / snow'], section: 'Conditions & issues' },
      { key: 'ground', label: 'Ground conditions', type: 'select', options: ['Good', 'Wet', 'Waterlogged', 'Frozen', 'Dry / dusty'] },
      { key: 'visitors', label: 'Visitors', type: 'textarea', wide: true, hint: 'Client, curator / monitor, public: who, when, what was discussed' },
      { key: 'healthSafety', label: 'Health & safety', type: 'textarea', wide: true, hint: 'Incidents, near misses, new hazards' },
      { key: 'delays', label: 'Delays or downtime', type: 'text', wide: true, hint: 'e.g. 2 h lost to rain, plant broke down' },
      { key: 'followUp', label: '⚑ Needs follow-up by the project manager', type: 'checkbox', wide: true },
    ],
  },

  staff: {
    label: 'Staff log',
    plural: 'Staff log',
    view: 'fw_staff_log',
    group: 'site',
    supervisorOnly: true, // supervisors and admins only (also enforced in the database)
    prefix: '',
    startNumber: 1,
    noNumber: true,
    blockSize: 0,
    location: false,
    name: (r) => niceDate(r.date),
    uniqueKey: (r) => String(r.date || ''), // one log per site per day
    sort: (a, b) => String(b.date || '').localeCompare(String(a.date || '')),
    summary: (r) => { const t = staffTotals(r); return [`${t.people} on site`, t.hours && `${t.hours} person-hours`].filter(Boolean).join(' — '); },
    fields: [
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'site', label: 'Site', type: 'text', readonly: true },
      { key: 'recorder', label: 'Supervisor', type: 'text', required: true },
      { key: 'dayStart', label: 'Site day start', type: 'time', hint: '08:00' },
      { key: 'dayEnd', label: 'Site day finish', type: 'time', hint: '16:30' },
      { key: 'breakMins', label: 'Unpaid break (minutes)', type: 'number', hint: 'e.g. 30' },
      { key: 'staff', label: 'Staff present', type: 'staff', wide: true },
      { key: 'visitors', label: 'Visitors signed in', type: 'textarea', wide: true, hint: 'Name, organisation, time in / out', section: 'Visitors, briefing & notes' },
      { key: 'briefing', label: 'Toolbox talk / briefing', type: 'text', wide: true, hint: 'e.g. Working near spoil heaps' },
      { key: 'plant', label: 'Plant & operators', type: 'text', wide: true, hint: 'e.g. 13 t excavator, J. Smith' },
      common.notes,
    ],
  },
};

export const STAFF_ROLES = ['Project officer', 'Supervisor', 'Archaeologist', 'Assistant archaeologist', 'Trainee', 'Specialist', 'Surveyor', 'Plant operator', 'Volunteer', 'Other'];

/** "2026-12-09" → "Wed 9 Dec 2026" */
export function niceDate(d) {
  if (!d) return 'No date';
  const t = new Date(`${d}T12:00:00`);
  return isNaN(t) ? String(d) : t.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}
const clip = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');

/** Hours worked by one person: out − in − the log's unpaid break. */
export function staffHours(p, breakMins) {
  const m = (t) => { const x = /^(\d{1,2}):(\d{2})/.exec(t || ''); return x ? +x[1] * 60 + +x[2] : null; };
  const a = m(p.in), b = m(p.out);
  if (a == null || b == null || b <= a) return 0;
  return Math.max(0, (b - a - (Number(breakMins) || 0)) / 60);
}
export function staffTotals(r) {
  const staff = (r.staff || []).filter((p) => p.name);
  const hours = staff.reduce((t, p) => t + staffHours(p, r.breakMins), 0);
  return { people: staff.length, hours: Math.round(hours * 4) / 4 };
}

export const PROJECT_FIELDS = [
  { key: 'siteCode', label: 'Site code', type: 'text', required: true, hint: 'e.g. ABC26' },
  { key: 'name', label: 'Site name', type: 'text', required: true, wide: true },
  { key: 'client', label: 'Client', type: 'text' },
  { key: 'projectType', label: 'Project type', type: 'select',
    options: ['Evaluation', 'Excavation', 'Strip, map & sample', 'Watching brief', 'Test pitting', 'Building recording', 'Other'] },
  { key: 'ngr', label: 'Central NGR', type: 'text', hint: 'e.g. SP 12345 67890' },
  { key: 'her', label: 'HER / Planning ref.', type: 'text' },
  { key: 'supervisor', label: 'Site supervisor', type: 'text' },
  { key: 'startDate', label: 'Start date', type: 'date' },
];

/** How a record is named on screen: "SF12", "Context 1001 · Pottery"… */
export const recName = (type, r) => (TYPES[type].name ? TYPES[type].name(r) : TYPES[type].prefix + r.number);

// Bulk finds on the QGIS bulk_finds survey layer: its finds_type list is broader
// than the app's materials. Keep in step with gis.fw_bulk_survey_type (linked-views.sql).
const SURVEY_TYPE = {
  Pottery: 'Pottery', CBM: 'CBM', Glass: 'Glass',
  'Animal bone': 'Bone', 'Human bone': 'Bone', 'Burnt bone': 'Bone',
  'Flint / Lithic': 'Lithic', 'Burnt flint': 'Lithic',
  Iron: 'Metal', Slag: 'Industrial Residue', 'Fired clay': 'Fired Clay',
};
/** The survey finds_type a bulk find's material falls under ("Animal bone" → "Bone"). */
export const bulkSurveyType = (material) => SURVEY_TYPE[material] || 'Unsure';
/** The app material to start with for a survey finds_type ("Bone" → "Animal bone"). */
export const bulkMaterialFor = (findsType) => {
  const t = String(findsType || '').trim().toLowerCase();
  if (!t) return '';
  return TYPES.bulk.fields.find((f) => f.key === 'material').options.find((o) => o.toLowerCase() === t)
    || Object.keys(SURVEY_TYPE).find((m) => SURVEY_TYPE[m].toLowerCase() === t) || 'Other';
};

// Controlled vocabularies: suggestions on the form (any value is still allowed).
// Periods follow the Historic England FISH Periods List; objects are a starter
// set of FISH Archaeological Objects Thesaurus terms. Check and extend against
// https://www.heritage-data.org.uk before relying on them for archive deposition.
export const VOCAB = {
  'period-list': [
    ['Prehistoric', '500000 BC – AD 42'], ['Palaeolithic', '500000 – 10001 BC'], ['Mesolithic', '10000 – 4001 BC'],
    ['Neolithic', '4000 – 2201 BC'], ['Early Neolithic'], ['Middle Neolithic'], ['Late Neolithic'],
    ['Bronze Age', '2600 – 701 BC'], ['Early Bronze Age'], ['Middle Bronze Age'], ['Late Bronze Age'],
    ['Iron Age', '800 BC – AD 42'], ['Early Iron Age'], ['Middle Iron Age'], ['Late Iron Age'],
    ['Roman', 'AD 43 – 409'], ['Early Medieval', 'AD 410 – 1065'], ['Medieval', 'AD 1066 – 1539'],
    ['Post Medieval', 'AD 1540 – 1900'], ['Modern', 'AD 1901 – present'], ['Unknown'],
  ],
  'object-list': [
    'Arrowhead', 'Awl', 'Bead', 'Blade', 'Bracelet', 'Brooch', 'Buckle', 'Button', 'Coin', 'Comb', 'Core',
    'Crucible', 'Finger ring', 'Flake', 'Hairpin', 'Hone', 'Horseshoe', 'Jetton', 'Key', 'Knife', 'Loomweight',
    'Mount', 'Nail', 'Needle', 'Pin', 'Quern', 'Scraper', 'Sherd', 'Spindle whorl', 'Spur', 'Strap end', 'Stud',
    'Token', 'Vessel', 'Weight', 'Whetstone',
  ].map((t) => [t]),
};
