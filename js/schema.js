// Record types and their fields. Edit this file to change what gets recorded —
// the forms, lists and exports are all generated from it.
//
// Field options:
//   key, label, type (text|textarea|number|select|date|time|checkbox|ref)
//   refType (for ref: which register the number must come from, e.g. 'feature')
//   options (for select), hint, required, wide (span full width), showIf(record)
//   hidden (kept on the record and in the database/QGIS, but not shown on the form)
//   list (text: suggestions from a datalist the form builds, e.g. 'area-list')
//
// Type options: view (database view name, default fw_<plural>), location (GPS
// capture on the form), hasImages, noNumber (no register number of its own: the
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
    location: false, // located by the surveyor
    summary: (r) => [r.contextType, r.interpretation].filter(Boolean).join(' — '),
    fields: [
      { key: 'contextType', label: 'Type', type: 'select', options: CONTEXT_TYPES, required: true, section: 'Context' },
      { key: 'trench', label: 'Trench no.', type: 'ref', refType: 'trench', hint: 'Evaluations: the trench it lies in' },
      { key: 'area', label: 'Area', type: 'text', list: 'area-list', hint: 'Strip, map & sample: the open area' },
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

      { key: 'length', label: 'Length (m)', type: 'number', section: 'Dimensions & levels' },
      { key: 'width', label: 'Width / Diam. (m)', type: 'number' },
      { key: 'depth', label: 'Depth / Thick. (m)', type: 'number' },
      { key: 'levelTop', label: 'Top level (m OD)', type: 'number' },

      { key: 'description', label: 'Description', type: 'textarea', wide: true, section: 'Interpretation' },
      { key: 'interpretation', label: 'Interpretation', type: 'text', wide: true },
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
    location: true,
    summary: (r) => [r.featureType, r.interpretation].filter(Boolean).join(' — '),
    fields: [
      { key: 'featureType', label: 'Type', type: 'select',
        options: ['Pit', 'Posthole', 'Stakehole', 'Ditch', 'Gully', 'Linear', 'Ring ditch', 'Enclosure ditch', 'Hearth', 'Oven / Kiln', 'Grave', 'Cremation', 'Wall', 'Structure', 'Surface', 'Natural feature', 'Other'] },
      { key: 'trench', label: 'Trench / Area', type: 'text' },
      { key: 'period', label: 'Period (provisional)', type: 'text' },
      { key: 'interpretation', label: 'Interpretation', type: 'text', wide: true },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      common.recorder, common.date, common.notes,
    ],
  },

  intervention: {
    label: 'Intervention',
    plural: 'Interventions',
    prefix: '',
    startNumber: 1,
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
    location: false,
    summary: (r) => [r.material, r.objectType, r.context && `context ${r.context}`].filter(Boolean).join(' — '),
    fields: [
      { key: 'context', label: 'Context', type: 'ref', refType: 'context', required: true },
      { key: 'material', label: 'Material', type: 'select',
        options: ['Pottery', 'CBM', 'Animal bone', 'Human bone', 'Flint / Lithic', 'Glass', 'Copper alloy', 'Iron', 'Lead', 'Silver', 'Gold', 'Worked stone', 'Wood', 'Leather', 'Shell', 'Other'] },
      { key: 'objectType', label: 'Object', type: 'text', hint: 'e.g. brooch, coin, sherd' },
      { key: 'count', label: 'Count', type: 'number' },
      { key: 'period', label: 'Period (field ID)', type: 'text' },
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
      { key: 'count', label: 'Count', type: 'number' },
      { key: 'weight', label: 'Weight (g)', type: 'number' },
      { key: 'period', label: 'Period (field ID)', type: 'text' },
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
    location: true,
    summary: (r) => [r.sampleType, r.context && `context ${r.context}`, r.volume && `${r.volume} L`].filter(Boolean).join(' — '),
    fields: [
      { key: 'context', label: 'Context', type: 'ref', refType: 'context', required: true },
      { key: 'sampleType', label: 'Type', type: 'select',
        options: ['Bulk (environmental)', 'Monolith', 'Kubiena', 'Spot', 'Radiocarbon', 'OSL', 'Archaeomagnetic', 'Other'] },
      { key: 'purpose', label: 'Purpose', type: 'text', hint: 'e.g. charred plant remains' },
      { key: 'volume', label: 'Volume (litres)', type: 'number' },
      { key: 'containers', label: 'No. of tubs / bags', type: 'number' },
      { key: 'percentOfDeposit', label: '% of deposit', type: 'number' },
      { key: 'levelZ', label: 'Level (m OD)', type: 'number' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      common.recorder, common.date,
    ],
  },

  photo: {
    label: 'Photo',
    plural: 'Photos',
    prefix: 'P',
    startNumber: 1,
    location: true,
    hasImages: true,
    summary: (r) => [r.subject, r.facing && `facing ${r.facing}`].filter(Boolean).join(' — '),
    fields: [
      { key: 'subject', label: 'Subject', type: 'text', wide: true, required: true },
      { key: 'contexts', label: 'Contexts shown', type: 'text', hint: 'e.g. 1001, 1002' },
      { key: 'facing', label: 'Facing', type: 'select', options: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'Vertical'] },
      { key: 'scales', label: 'Scales', type: 'text', hint: 'e.g. 1 × 1 m, 1 × 0.5 m' },
      { key: 'cameraRef', label: 'Camera file no.', type: 'text', hint: 'If taken on a separate camera' },
      common.recorder, common.date,
    ],
  },

  drawing: {
    label: 'Drawing',
    plural: 'Drawings',
    prefix: 'D',
    startNumber: 1,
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
};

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
