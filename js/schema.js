// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Record types and their fields. Edit this file to change what gets recorded —
// the forms, lists and exports are all generated from it.
//
// Field options:
//   key, label, type (text|textarea|number|select|date|time|checkbox|ref)
//   refType (for ref: which register the number must come from, e.g. 'intervention')
//   options (for select; groups: [[heading, options]…] shows them in headed groups), hint, required, wide (span full width), showIf(record)
//   manual (gps: only taken when the button is tapped, not by itself on a new record)
//   hidden (kept on the record and in the database/QGIS, but not shown on the form)
//   list (text: suggestions from a datalist the form builds, e.g. 'area-list';
//         a VOCAB list also shows whether the value is a listed term)
//
// Type options: view (database view name, default fw_<plural>), projectTypes (only shown for these project types), hasImages (imagesLabel, imageMax: longest side kept, default 2000 px), check(r) (quality prompts at save: a list
// of things worth a second look), history (fields whose earlier values are
// kept in interpretationHistory when they change), runField (numbers run
// separately per value of this field, e.g. per camera), uniqueKey(r) (what
// must be unique, default the number), numberLabel / numberHint, blockSize (default size
// of a number block for this register; 0 = no blocks), noNumber (no register number of its own: the
// record is known by name(r) instead, and keeps a hidden internal number), noNew (records
// aren't made from a blank form, e.g. walks, which are started from the Records page), photoSet (a set of
// full-size photos handed over together: js/photogrammetry.js. Kept out of the deposit pack and client report).

import { parseInclusions, parseMunsell, OBSERVATIONS, observationsFor } from './research.js';
import { LISTS } from './fish-vocab.js';
import { METHODS as BH_METHODS, TERMINATIONS as BH_TERMINATIONS, logIssues, logSummary } from './boreholes.js';
import { TP_STOPS, TP_SIEVING, logIssues as tpIssues, logSummary as tpSummary } from './testpits.js';
import { modelIssues, gcpsOf } from './photogrammetry.js';
import { YES_NO, INCIDENT_KINDS, TREATMENT, TIME_OFF, RIDDOR, riddorReportable, riddorDeadline, DAILY_CHECKS, PLANT_CHECKS, TALK_TOPICS,
  EQUIPMENT_KINDS, HAZARDS, equipmentDue, attendeesOf, peopleOptions, noes, daysUntil,
  DRA_REASONS, DRA_TASKS, DRA_HAZARDS, DRA_CONTROLS, DRA_DECISIONS, RISK, draStopped,
  VEHICLE_CHECKS, VEHICLE_OWNERS, VEHICLE_RESULTS, DRIVE_PURPOSES, DRIVE_CONDITIONS, DRIVE_LIMITS, driveMinutes, longStint, hm } from './safety.js';

export const CONTEXT_TYPES = ['Cut', 'Fill', 'Layer', 'Deposit', 'Masonry', 'Timber', 'Skeleton', 'Other'];

// Test pitting projects have no trenches, areas or interventions: those fields only show if already filled in
const notTestPit = (key) => (r, p) => p?.projectType !== 'Test pitting' || !!r[key];
const isDeposit = (r) => ['Fill', 'Layer', 'Deposit'].includes(r.contextType);
const isCut = (r) => r.contextType === 'Cut';
const isMasonry = (r) => r.contextType === 'Masonry';
const isSkeleton = (r) => r.contextType === 'Skeleton';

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
// The site story fields on a diary entry
export const STORY_CHAPTERS = ['Setting the scene', 'The dig', 'Discovery', 'How we work', 'People and visits', 'What we learned'];
export const STORY_PEOPLE = ['Yes: nobody in them', 'Yes: everyone in them agreed', 'No, or not asked yet'];
const inStory = (r) => !!r.story;
// A field that points at a register the project type doesn't use only shows if already filled in
const usesRegister = (p, type, value) => !!value || !PROJECT_REGISTERS[p?.projectType] || PROJECT_REGISTERS[p.projectType].includes(type);
const storyIssues = (r) => (!r.story ? [] : [
  [!String(r.storyTitle || '').trim(), 'No story heading', 'story heading', 'storyTitle'],
  [!String(r.storyText || '').trim(), 'No story text for the public', 'story text', 'storyText'],
].filter(([when]) => when).map(([, text, short, key]) => ({ text, short, key })));

const HISTORY = ['interpretation', 'confidence', 'confidenceBasis'];

const common = {
  recorder: { key: 'recorder', label: 'Recorded by', type: 'text', hint: 'Initials' },
  date: { key: 'date', label: 'Date', type: 'date' },
  notes: { key: 'notes', label: 'Notes', type: 'textarea', wide: true },
};

// After site: where a find or sample has got to (Project progress → Finds & samples, js/progress.js)
// Post-excavation: office-only (office: true), so they show on the web map, not the phone forms
const POSTEX = [
  { key: 'stage', label: 'Stage', type: 'select', section: 'Post-excavation', office: true,
    options: ['On site', 'Processed', 'With specialist', 'Results back', 'Ready for archive'],
    hint: 'Processed: washed, marked or floated' },
  { key: 'specialist', office: true, label: 'Specialist', type: 'text', list: 'specialist-list', hint: 'Who has it, e.g. J. Smith (pottery)' },
  { key: 'sentDate', office: true, label: 'Date sent', type: 'date' },
  { key: 'dueDate', office: true, label: 'Results due', type: 'date' },
  { key: 'resultsDate', office: true, label: 'Results back', type: 'date' },
];
// Specialist dates, for the Bayesian dates on the matrix (js/chronology.js, which reads DATE_USE's
// options as they are here). Years are text: "50 BC", "270"
const DATE_USE = { key: 'dateUse', office: true, label: 'Compared with its context', type: 'select',
  options: ['Same age as the deposit', 'Older than the deposit', 'Younger than the deposit', 'Don’t use for dating'],
  hint: 'Older: residual, or old wood. Younger: intrusive. Blank: the same age' };
const DATED = [
  { key: 'dateFrom', office: true, label: 'Dated from', type: 'text', section: 'Specialist date', hint: 'Year, e.g. 50 BC or 270. Replaces the field period in the modelled dates' },
  { key: 'dateTo', office: true, label: 'Dated to', type: 'text', hint: 'Year, e.g. 120 or AD 350' },
];
const SAMPLE_DATED = [
  { key: 'labCode', office: true, label: 'Laboratory code', type: 'text', section: 'Scientific date', hint: 'e.g. SUERC-12345. One date for each sample record' },
  { key: 'c14Age', office: true, label: 'Radiocarbon age (BP)', type: 'number', hint: 'As the laboratory gave it, not calibrated' },
  { key: 'c14Error', office: true, label: 'Radiocarbon error (±)', type: 'number', hint: 'Years, at one sigma' },
  { key: 'dateFrom', office: true, label: 'Or dated from', type: 'text', hint: 'For OSL, archaeomagnetic or tree-ring dates: a year, e.g. 50 BC or 270' },
  { key: 'dateTo', office: true, label: 'Or dated to', type: 'text', hint: 'Year, e.g. 120 or AD 350' },
];

// Fieldwalking find types (FISH thesaurus preferred terms, in sentence case),
// grouped by material class. The groups set each type's colour and marker shape
// in the QGIS style (tools/make-fieldwalking.mjs → supabase/fieldwalking.sql).
// CHECK against the current FISH Archaeological Objects Thesaurus
// (heritage-standards.org.uk) before relying on them; edit here to add or rename,
// then re-run the tool so QGIS gets matching categories.
export const FIELDWALK_GROUPS = [
  { group: 'Worked flint', colour: '#0072b2', shape: 'triangle',
    types: ['Flake', 'Blade', 'Bladelet', 'Core', 'Scraper', 'Arrowhead', 'Microlith', 'Axehead', 'Hammerstone'] },
  { group: 'Burnt flint', colour: '#56b4e9', shape: 'triangle', types: ['Burnt flint'] },
  { group: 'Pottery', colour: '#d55e00', shape: 'circle', types: ['Sherd'] },
  { group: 'Ceramic building material', colour: '#e69f00', shape: 'square', types: ['Brick', 'Roof tile', 'Floor tile'] },
  { group: 'Clay tobacco pipe', colour: '#cc79a7', shape: 'pentagon', types: ['Tobacco pipe'] },
  { group: 'Metalwork', colour: '#555555', shape: 'diamond', types: ['Coin', 'Token', 'Jetton', 'Buckle', 'Brooch', 'Button', 'Nail', 'Horseshoe'] },
  { group: 'Glass', colour: '#009e73', shape: 'star', types: ['Bottle'] },
  { group: 'Worked stone', colour: '#8c6d46', shape: 'hexagon', types: ['Quern', 'Whetstone'] },
  { group: 'Industrial', colour: '#111111', shape: 'cross_fill', types: ['Slag'] },
  { group: 'Other', colour: '#999999', shape: 'circle', types: ['Spindle whorl', 'Loomweight', 'Other (describe)'] },
];
export const FIELDWALK_TYPES = FIELDWALK_GROUPS.flatMap((g) => g.types);
export const fieldwalkGroup = (t) => FIELDWALK_GROUPS.find((g) => g.types.includes(t));

// Metal detecting find types (FISH Archaeological Objects Thesaurus terms, in sentence
// case), grouped by what they were for. The groups set each type's colour and marker
// shape on the Site plan and in the QGIS style (tools/make-fieldwalking.mjs →
// supabase/metal-detecting.sql). CHECK against the current FISH thesaurus before relying
// on them; edit here, then re-run the tool so QGIS gets matching categories.
export const DETECT_GROUPS = [
  { group: 'Coins & tokens', colour: '#e69f00', shape: 'circle', types: ['Coin', 'Token', 'Jetton', 'Coin weight'] },
  { group: 'Dress & personal', colour: '#cc79a7', shape: 'diamond',
    types: ['Brooch', 'Buckle', 'Buckle plate', 'Strap end', 'Belt fitting', 'Button', 'Hooked tag', 'Dress pin', 'Aglet', 'Finger ring', 'Bracelet', 'Cufflink', 'Thimble'] },
  { group: 'Trade & seals', colour: '#0072b2', shape: 'square', types: ['Weight', 'Steelyard weight', 'Seal matrix', 'Bale seal', 'Spindle whorl'] },
  { group: 'Horse equipment', colour: '#8c6d46', shape: 'pentagon', types: ['Horseshoe', 'Harness fitting', 'Harness pendant', 'Stirrup', 'Spur', 'Bit'] },
  { group: 'Weapons & ammunition', colour: '#d55e00', shape: 'triangle', types: ['Musket ball', 'Pistol ball', 'Bullet', 'Cartridge case', 'Arrowhead', 'Spearhead'] },
  { group: 'Tools & household', colour: '#009e73', shape: 'hexagon', types: ['Knife', 'Key', 'Padlock', 'Vessel', 'Spoon', 'Axehead'] },
  { group: 'Fittings', colour: '#56b4e9', shape: 'star', types: ['Mount', 'Stud', 'Book clasp', 'Hinge', 'Nail'] },
  { group: 'Casting waste & scrap', colour: '#111111', shape: 'cross_fill', types: ['Casting waste', 'Lead waste', 'Scrap'] },
  { group: 'Other', colour: '#999999', shape: 'circle', types: ['Toy', 'Unidentified object', 'Other (describe)'] },
];
export const DETECT_TYPES = DETECT_GROUPS.flatMap((g) => g.types);
export const detectGroup = (t) => DETECT_GROUPS.find((g) => g.types.includes(t));
/** Find types coloured on the Site plan by group: fieldwalking and metal detecting finds */
export const findGroup = (type, t) => (type === 'detect' ? detectGroup(t) : type === 'fieldwalk' ? fieldwalkGroup(t) : null);
/** Project types that walk the ground logging a GPS route (fieldwalking, metal detecting) */
export const WALKED_PROJECTS = ['Fieldwalking', 'Metal detecting'];

// A hazard can be a spot, a line (e.g. an overhead cable) or an area (e.g. soft ground), drawn on the site plan.
// r.outline = { coords: [[e, n], …], accuracy: worst GPS accuracy in metres of the points walked, or null if all placed by hand }
export const HAZARD_SHAPES = ['Point', 'Line', 'Area'];
export const hazardShape = (r) => (HAZARD_SHAPES.includes(r?.shape) ? r.shape : 'Point');

export const TYPES = {
  trench: {
    label: 'Trench',
    plural: 'Trenches',
    prefix: '',
    startNumber: 1,
    blockSize: 10,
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
      // Health and safety before digging (HSG47 Avoiding danger from underground services)
      { key: 'servicePlans', label: 'Service plans checked', type: 'select', options: YES_NO, section: 'Underground services' },
      { key: 'catScan', label: 'Cable avoidance scan (CAT) done', type: 'select', options: ['Yes', 'No'] },
      { key: 'catBy', label: 'Scanned by', type: 'text', showIf: (r) => r.catScan === 'Yes' },
      { key: 'catDate', label: 'Scan date', type: 'date', showIf: (r) => r.catScan === 'Yes' },
      { key: 'catKit', label: 'Locator and serial no.', type: 'text', hint: 'e.g. C.Scope CXL 12345, with Genny', showIf: (r) => r.catScan === 'Yes' },
      { key: 'servicesFound', label: 'Services found', type: 'textarea', wide: true, hint: 'What, where, how deep; marked on the ground how. Draw them on the buried services layer in QGIS or QField' },
      { ...common.notes, section: 'Notes & recorder' }, common.recorder, common.date,
    ],
    check: (r) => [
      [r.catScan !== 'Yes', 'No cable avoidance scan recorded before digging', 'CAT scan', 'catScan'],
    ].filter(([when]) => when).map(([, text, short, key]) => ({ text, short, key })),
  },

  context: {
    label: 'Context',
    plural: 'Contexts',
    prefix: '',
    startNumber: 1000,
    blockSize: 100,
    summary: (r) => [r.testPit && `TP${String(r.testPit).replace(/^tp/i, '')}`, r.contextType, r.interpretation && r.interpretation + (r.confidence && r.confidence !== 'Certain' ? ` (${r.confidence.toLowerCase()})` : '')].filter(Boolean).join(' — '),
    history: HISTORY,
    // Machine-readable copies, worked out at save (for the database, QGIS and research)
    derive: (r) => {
      const parts = isDeposit(r) ? parseInclusions(r.inclusions) : null;
      if (parts) r.inclusionParts = parts; else delete r.inclusionParts;
      // Fill of / filled by: read from the relationships, so they stay right when the other context changes them
      for (const [key, rel] of [['fillOf', 'fills'], ['filledBy', 'filledBy']]) {
        const nos = (r.relationships || []).filter((x) => x.rel === rel).map((x) => x.target);
        if (nos.length) r[key] = nos.join(', '); else delete r[key];
      }
    },
    // Prompts, not rules: asked once per set of issues, then the recorder decides
    // Each: [when, what's missing, short name for the list, field to jump to]
    check: (r) => [
      [isDeposit(r) && !r.colour && !r.munsell, 'No colour recorded', 'colour', 'colour'],
      [isDeposit(r) && r.colour && !r.munsell, 'No Munsell reading (optional, but it makes colours comparable between sites and recorders)', 'Munsell', 'munsell'],
      [isDeposit(r) && r.munsell && !parseMunsell(r.munsell), 'Munsell code not in the usual form (e.g. 10YR 4/3)', 'Munsell code', 'munsell'],
      [isDeposit(r) && !r.composition, 'No composition (clay, silt, sand…)', 'composition', 'composition'],
      [isDeposit(r) && !r.inclusions, 'No inclusions recorded (write “none” if there are none)', 'inclusions', 'inclusions'],
      [isCut(r) && !(r.shapePlan && r.sides && r.base), 'Cut not fully described (shape in plan, sides, base)', 'cut shape', !r.shapePlan ? 'shapePlan' : !r.sides ? 'sides' : 'base'],
      [isMasonry(r) && !(r.materials && r.bonding), 'Masonry not fully described (materials, bonding material)', 'materials', !r.materials ? 'materials' : 'bonding'],
      [isSkeleton(r) && !(r.bodyPosition && r.headAt), 'Body position or head direction not recorded', 'body position', !r.bodyPosition ? 'bodyPosition' : 'headAt'],
      [isSkeleton(r) && !r.bonesPresent, 'No bones marked as present (skeleton)', 'bones present', 'bonesPresent'],
      [!(r.length || r.width || r.depth), 'No dimensions recorded', 'dimensions', 'length'],
      [String(r.description || '').trim().length < 25, 'Description is very short', 'description', 'description'],
      [!r.interpretation, 'No interpretation yet (even a provisional one helps)', 'interpretation', 'interpretation'],
      [r.interpretation && !r.confidence, 'How sure are you of the interpretation? (confidence)', 'confidence', 'confidence'],
      [!(r.relationships || []).length, 'No stratigraphic relationships yet', 'relationships', 'rels'],
    ].filter(([when]) => when).map(([, text, short, key]) => ({ text, short, key })),
    fields: [
      { key: 'contextType', label: 'Type', type: 'select', options: CONTEXT_TYPES, required: true, section: 'Context' },
      // Test pitting: the pit the context was dug in (filled in when the sheet is made from the pit's log)
      { key: 'testPit', label: 'Test pit no.', type: 'text', hint: 'e.g. 3 for TP3', showIf: (r, p) => !!r.testPit || p?.projectType === 'Test pitting' },
      { key: 'trench', label: 'Trench no.', type: 'ref', refType: 'trench', hint: 'Filled in from the map if left empty', showIf: notTestPit('trench') },
      { key: 'area', label: 'Area', type: 'text', list: 'area-list', hint: 'Filled in from the limit of excavation if left empty', showIf: notTestPit('area') },
      // Filled in from the intervention; not on the form but kept for QGIS
      { key: 'feature', label: 'Feature no.', type: 'text', hidden: true },
      { key: 'intervention', label: 'Intervention no.', type: 'ref', refType: 'intervention', showIf: notTestPit('intervention') },
      // Shortcuts for the commonest relationships: kept in step with the Stratigraphy list (js/app.js)
      { key: 'fillOf', label: 'Fill of (cut no.)', type: 'text', list: 'context-list', hint: 'e.g. 1000. Added to the stratigraphy as FILLS',
        showIf: (r) => ['Fill', 'Deposit'].includes(r.contextType) || !!r.fillOf },
      { key: 'filledBy', label: 'Filled by (fill nos.)', type: 'text', list: 'context-list', hint: 'e.g. 1001, 1002. Added to the stratigraphy as is FILLED BY',
        showIf: (r) => isCut(r) || !!r.filledBy },

      // Deposit description
      { key: 'colour', label: 'Colour', type: 'text', wide: true, hint: 'e.g. mid greyish brown', showIf: isDeposit, section: 'Description' },
      // Optional Munsell readings alongside the words (picker: js/munsell.js)
      { key: 'munsell', label: 'Munsell (optional)', type: 'text', wide: true, hint: 'e.g. 10YR 4/3 (moist)', showIf: isDeposit },
      { key: 'munsell2', label: 'Munsell, second colour or mottles (optional)', type: 'text', wide: true, hint: 'e.g. 7.5YR 5/6 (moist)', showIf: isDeposit },
      { key: 'composition', label: 'Composition', type: 'select', showIf: isDeposit,
        options: ['Clay', 'Silty clay', 'Clayey silt', 'Silt', 'Sandy silt', 'Silty sand', 'Sand', 'Gravel', 'Loam', 'Peat', 'Other'] },
      { key: 'compaction', label: 'Compaction', type: 'select', showIf: isDeposit,
        options: ['Loose', 'Friable', 'Moderately compact', 'Compact', 'Firm', 'Hard', 'Plastic'] },
      { key: 'inclusions', label: 'Inclusions', type: 'textarea', wide: true, showIf: isDeposit,
        hint: 'Frequency, size, type — e.g. occasional sub-angular flint pebbles <20 mm, rare charcoal flecks' },

      // Cut description
      { key: 'shapePlan', label: 'Shape in plan', type: 'text', wide: true, showIf: isCut, hint: 'e.g. sub-circular, linear' },
      { key: 'sides', label: 'Sides', type: 'text', wide: true, showIf: isCut, hint: 'e.g. steep, concave' },
      { key: 'base', label: 'Base', type: 'text', wide: true, showIf: isCut, hint: 'e.g. flat, rounded' },
      { key: 'breakTop', label: 'Break of slope (top)', type: 'text', wide: true, showIf: isCut },
      { key: 'breakBase', label: 'Break of slope (base)', type: 'text', wide: true, showIf: isCut },
      { key: 'orientation', label: 'Orientation', type: 'text', showIf: isCut, hint: 'e.g. NE–SW' },

      // Masonry
      { key: 'materials', label: 'Materials', type: 'text', list: 'material-list', hint: 'e.g. Limestone, Brick', showIf: isMasonry },
      { key: 'bond', label: 'Bond / Coursing', type: 'text', showIf: isMasonry },
      { key: 'bonding', label: 'Bonding material', type: 'text', showIf: isMasonry },

      // Skeleton (bones picked on a diagram: js/helpers.js)
      { key: 'bodyPosition', label: 'Body position', type: 'select', showIf: isSkeleton,
        options: ['Supine extended', 'Prone extended', 'Crouched on left side', 'Crouched on right side', 'Flexed', 'Semi-flexed', 'Seated', 'Disarticulated', 'Other'] },
      { key: 'headAt', label: 'Head at', type: 'select', showIf: isSkeleton, options: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] },
      { key: 'arms', label: 'Arms', type: 'text', wide: true, showIf: isSkeleton, hint: 'e.g. both by sides; right hand over pelvis' },
      { key: 'legs', label: 'Legs', type: 'text', wide: true, showIf: isSkeleton, hint: 'e.g. extended, ankles crossed' },
      { key: 'bonesPresent', label: 'Bones present', type: 'textarea', wide: true, showIf: isSkeleton, hint: 'Tap the bones on the skeleton below' },
      { key: 'skelCompleteness', label: 'Completeness', type: 'select', showIf: isSkeleton, options: ['<25%', '25–50%', '50–75%', '>75%'] },
      { key: 'skelPreservation', label: 'Bone preservation', type: 'select', showIf: isSkeleton, options: ['Excellent', 'Good', 'Moderate', 'Poor', 'Very poor'] },
      { key: 'ageGroup', label: 'Age (field estimate)', type: 'select', showIf: isSkeleton, options: ['Adult', 'Adolescent', 'Juvenile', 'Infant', 'Perinate', 'Unknown'] },
      { key: 'burialEvidence', label: 'Coffin / shroud evidence', type: 'text', wide: true, showIf: isSkeleton, hint: 'e.g. coffin nails, wood stain, shroud pin' },

      // Searchable traits (one tap each), alongside the description
      { key: 'observations', label: 'Key observations', type: 'tags', wide: true, options: OBSERVATIONS,
        optionsFor: (r) => observationsFor(r.contextType), hint: 'Tick any that apply. The list changes with the context type.' },
      { key: 'observationsOther', label: 'Other observations', type: 'text', wide: true,
        hint: 'Anything not on the list, separated by semicolons (e.g. waterlogged; lined with clay). These are reviewed to grow the list.' },

      { key: 'length', label: 'Length (m)', type: 'number', section: 'Dimensions' },
      { key: 'width', label: 'Width / Diam. (m)', type: 'number' },
      { key: 'depth', label: 'Depth / Thick. (m)', type: 'number' },

      { key: 'description', label: 'Description', type: 'textarea', wide: true, section: 'Interpretation' },
      { key: 'interpretation', label: 'Interpretation', type: 'text', wide: true },
      { key: 'monumentType', label: 'Monument type (FISH)', type: 'text', list: 'monument-list', hint: 'What the feature is, e.g. Ditch, Pit, Posthole' },
      ...interpretive,
      { key: 'excavationMethod', label: 'Method', type: 'select',
        options: ['Hand — 50%', 'Hand — 100%', 'Hand — slot', 'Machine', 'Unexcavated'] },
      { key: 'datingEvidence', label: 'Dating evidence', type: 'text', wide: true },
      { key: 'sketchPlan', label: 'Plan sketch', type: 'sketch', aspect: 0.75, section: 'Sketches',
        hint: 'Not to scale. The context from above and what is round it, with context numbers, a north arrow and where the section is.' },
      { key: 'sketchSection', label: 'Section sketch', type: 'sketch', aspect: 0.5,
        hint: 'Not to scale. The section face: cut, fills and layers with context numbers, and which way it faces.' },
      { ...common.recorder, section: 'Recorder & notes' }, { ...common.date, label: 'Date recorded' }, common.notes,
    ],
  },

  intervention: {
    label: 'Intervention',
    plural: 'Interventions',
    prefix: '',
    startNumber: 1,
    blockSize: 20,
    summary: (r) => [r.interventionType === 'Slot' ? 'Profile slot' : r.interventionType, r.feature && `feature ${r.feature}`].filter(Boolean).join(' — '),
    fields: [
      { key: 'feature', label: 'Feature no.', type: 'text', hint: 'From the site plan (QGIS feature_no)' },
      { key: 'monumentType', label: 'Feature types (FISH)', type: 'text', list: 'monument-list', terms: true, wide: true, // "Ditch; Pit": js/terms.js
        hint: 'Add as many as the intervention covers. The first is the main one, used for the excavation targets; tap another to make it the main one' },
      { key: 'interventionType', label: 'Type', type: 'select',
        options: ['Profile slot', 'Relationship slot', 'Profile and relationship slot', 'Box section', 'Segment', 'Terminus', 'Half-section', 'Quadrant', 'Full excavation', 'Sondage', 'Test pit', 'Other'],
        renamed: { Slot: 'Profile slot' }, // records saved before Dec 2026
        hint: 'Relationship slot: only to see how features relate, so it doesn’t count towards the excavation targets. The other types do' },
      { key: 'trench', label: 'Trench / Area', type: 'text', hint: 'Trench filled in from the map if left empty' },
      { key: 'percentExcavated', label: '% of feature excavated', type: 'number' },
      { key: 'orientation', label: 'Orientation', type: 'text', hint: 'e.g. NE–SW' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      common.recorder, common.date, common.notes,
      // Sketches moved to the context sheet (Dec 2026). Ones already drawn here still show, so nothing is lost
      { key: 'sketchPlan', label: 'Plan sketch', type: 'sketch', aspect: 0.75,
        hint: 'Drawn here before sketches moved to the context sheet.', showIf: (r) => !!r.sketchPlan?.s?.length },
      { key: 'sketchSection', label: 'Section sketch', type: 'sketch', aspect: 0.5, showIf: (r) => !!r.sketchSection?.s?.length },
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
    summary: (r) => [r.material, r.objectType, r.context && `context ${r.context}`].filter(Boolean).join(' — '),
    fields: [
      { key: 'context', label: 'Context', type: 'ref', refType: 'context', required: true },
      { key: 'material', label: 'Material', type: 'select',
        options: ['Pottery', 'CBM', 'Animal bone', 'Human bone', 'Flint / Lithic', 'Glass', 'Copper alloy', 'Iron', 'Lead', 'Silver', 'Gold', 'Worked stone', 'Wood', 'Leather', 'Shell', 'Other'] },
      { key: 'objectType', label: 'Object', type: 'text', hint: 'e.g. brooch, coin, sherd', list: 'object-list' },
      { key: 'count', label: 'Fragment count', type: 'number' },
      { key: 'period', label: 'Period (field ID)', type: 'text', list: 'period-list' },
      { key: 'bagged', label: 'Bagged & labelled', type: 'checkbox' },
      { key: 'levelZ', label: 'Level (m OD)', type: 'number', hint: 'Filled in from the survey point' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      common.recorder, common.date,
      ...POSTEX,
      ...DATED, DATE_USE,
    ],
  },

  // Fieldwalking: one point per find (or cluster), position from the phone's GPS.
  // Only shown when the project type is Fieldwalking.
  fieldwalk: {
    label: 'Fieldwalking find',
    plural: 'Fieldwalking finds',
    view: 'fw_fieldwalking_finds',
    prefix: 'FW',
    startNumber: 1,
    blockSize: 100,
    projectTypes: ['Fieldwalking'],
    summary: (r) => [r.findType, r.quantity > 1 && `× ${r.quantity}`, r.location?.accuracy != null && `± ${Math.round(r.location.accuracy)} m`].filter(Boolean).join(' — '),
    check: (r) => [
      !r.location && 'No GPS position: tap “Take position” at the find',
      r.location?.accuracy > 10 && `GPS accuracy is only ± ${Math.round(r.location.accuracy)} m (try again standing still in the open)`,
      r.findType === 'Other (describe)' && !(r.description || '').trim() && 'Find type is “Other”: say what it is in the description',
    ].filter(Boolean),
    fields: [
      { key: 'findType', label: 'Find type', type: 'select', required: true, options: FIELDWALK_TYPES,
        groups: FIELDWALK_GROUPS.map((g) => [g.group, g.types]) },
      { key: 'quantity', label: 'Quantity', type: 'number', required: true, hint: '1' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true, hint: 'e.g. secondary flake, patinated; rim sherd, shelly fabric' },
      { key: 'location', label: 'Position (GPS)', type: 'gps', hint: 'Taken automatically. Stand at the find until it settles, ideally ± 5 m or better.' },
      { key: 'area', label: 'Field / area', type: 'text', list: 'area-list', hint: 'Filled in from the fieldwalking areas in QGIS' },
      common.recorder, common.date,
      { key: 'walkId', label: 'Walk', type: 'text', hidden: true },
    ],
  },

  // Metal detecting: one point per find, position from the phone's GPS, tagged with the
  // walk (detecting route) in progress. Only shown when the project type is Metal detecting.
  // Geoarchaeological borehole survey: one record per borehole, with its log (js/boreholes.js).
  // Linked to the surveyed point in gis.boreholes by the number; deposit models along gis.borehole_transects.
  borehole: {
    label: 'Borehole',
    plural: 'Boreholes',
    view: 'fw_boreholes',
    prefix: 'BH',
    startNumber: 1,
    blockSize: 50,
    projectTypes: ['Geoarchaeological borehole survey'],
    hasImages: true,
    imagesLabel: 'Photos (cores, the borehole and where it is)',
    placeable: true, // its point can be placed by hand on the site plan (＋BH, or Place on the site plan on the form)
    summary: (r) => logSummary(r),
    check: (r) => logIssues(r),
    fields: [
      { key: 'method', label: 'Method', type: 'select', options: BH_METHODS, section: 'Borehole' },
      { key: 'transect', label: 'Transect', type: 'text', list: 'transect-list', hint: 'e.g. T1. Optional: a borehole within 25 m of a transect line is on it anyway' },
      { key: 'date', label: 'Date', type: 'date' },
      { key: 'recorder', label: 'Logged by', type: 'text', hint: 'Initials' },
      { key: 'groundLevel', label: 'Ground level (m OD)', type: 'number', hint: 'Taken from the survey point once the borehole is surveyed. Type one only if it won’t be' },
      { key: 'location', label: 'Rough position (GPS or placed by hand)', type: 'gps', hint: 'Until the surveyor records the borehole: the survey point is used once there is one. No GPS? Place it on the site plan' },
      { key: 'diameter', label: 'Diameter (mm)', type: 'number' },
      { key: 'finalDepth', label: 'Final depth (m below ground)', type: 'number' },
      { key: 'termination', label: 'Why it stopped', type: 'select', options: BH_TERMINATIONS },
      { key: 'waterStrike', label: 'Groundwater struck at (m below ground)', type: 'number' },
      { key: 'waterRest', label: 'Groundwater after 20 minutes (m below ground)', type: 'number' },
      { key: 'log', label: 'Borehole log', type: 'boreholeLog', section: 'Log', sectionOpen: true },
      { key: 'samples', label: 'Samples', type: 'boreholeSamples' },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true, section: 'Notes', hint: 'e.g. backfilled with arisings; turf replaced' },
    ],
  },
  // Test pitting: one record per pit, with its log of layers (optionally dug in spits) and the
  // finds counted and weighed on each row (js/testpits.js). Only shown when the project type is Test pitting.
  testpit: {
    label: 'Test pit',
    plural: 'Test pits',
    view: 'fw_test_pits',
    prefix: 'TP',
    startNumber: 1,
    blockSize: 50,
    projectTypes: ['Test pitting'],
    hasImages: true,
    imagesLabel: 'Photos (the pit before and after, its sections)',
    placeable: true, // placed by hand on the site plan (＋TP) when there is no GPS
    summary: (r) => tpSummary(r),
    check: (r) => tpIssues(r),
    fields: [
      { key: 'date', label: 'Date', type: 'date', section: 'Test pit' },
      { key: 'recorder', label: 'Dug and recorded by', type: 'text', hint: 'Initials', list: 'people-list', people: true },
      { key: 'location', label: 'Position (GPS or placed by hand)', type: 'gps', hint: 'Stand at the middle of the pit. No GPS? Place it on the site plan' },
      { key: 'length', label: 'Length (m)', type: 'number', hint: 'e.g. 1' },
      { key: 'width', label: 'Width (m)', type: 'number', hint: 'e.g. 1' },
      { key: 'orientation', label: 'Orientation', type: 'text', hint: 'e.g. N–S. Optional' },
      { key: 'groundLevel', label: 'Ground level (m OD)', type: 'number', hint: 'Optional: from the surveyor or a level. With levels, the sections between pits are drawn in m OD' },
      { key: 'finalDepth', label: 'Final depth (cm below ground)', type: 'number' },
      { key: 'stopped', label: 'Why it stopped', type: 'select', options: TP_STOPS },
      { key: 'sieving', label: 'Sieving', type: 'select', options: TP_SIEVING },
      { key: 'mesh', label: 'Sieve mesh (mm)', type: 'number', hint: 'e.g. 10', showIf: (r) => r.sieving && r.sieving !== 'Hand-sorted, not sieved' },
      { key: 'log', label: 'Test pit log', type: 'testpitLog', section: 'Log', sectionOpen: true },
      { key: 'backfilled', label: 'Backfilled and turf replaced', type: 'checkbox', section: 'Notes' },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true, hint: 'e.g. garden of no. 12; services avoided; owner kept the finds bag' },
    ],
  },
  detect: {
    label: 'Metal detecting find',
    plural: 'Metal detecting finds',
    view: 'fw_metal_detecting_finds',
    prefix: 'MD',
    startNumber: 1,
    blockSize: 100,
    projectTypes: ['Metal detecting'],
    hasImages: true,
    imagesLabel: 'Photos (in situ and the find)',
    summary: (r) => [r.findType, r.material, r.period, r.quantity > 1 && `× ${r.quantity}`, r.treasure && '⚑ possible Treasure',
      r.location?.accuracy != null && `± ${Math.round(r.location.accuracy)} m`].filter(Boolean).join(' — '),
    check: (r) => [
      !r.location && 'No GPS position: tap “Take position” at the find spot',
      r.location?.accuracy > 10 && `GPS accuracy is only ± ${Math.round(r.location.accuracy)} m (try again standing still over the hole)`,
      r.findType === 'Other (describe)' && !(r.description || '').trim() && 'Find type is “Other”: say what it is in the description',
      r.horizon === 'Subsoil / below topsoil' && 'Found below the topsoil: this may be in situ archaeology. Stop digging there and tell the supervisor',
      r.treasure && !r.flo && 'Possible Treasure: it must be reported to the coroner within 14 days, usually through the Finds Liaison Officer',
      r.depth > 30 && !r.horizon && 'Found deeper than 30 cm: say which layer it came from',
    ].filter(Boolean),
    fields: [
      { key: 'findType', label: 'Find type', type: 'select', required: true, options: DETECT_TYPES,
        groups: DETECT_GROUPS.map((g) => [g.group, g.types]) },
      { key: 'material', label: 'Material', type: 'select', required: true,
        options: ['Copper alloy', 'Lead / lead alloy', 'Iron', 'Silver', 'Gold', 'Pewter / tin alloy', 'Zinc', 'Aluminium', 'Mixed metals', 'Other'] },
      { key: 'quantity', label: 'Quantity', type: 'number', required: true, hint: '1' },
      { key: 'period', label: 'Period (field ID)', type: 'text', list: 'period-list' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true, hint: 'e.g. cut halfpenny, Edward I; D-shaped buckle frame, cast' },
      { key: 'location', label: 'Position (GPS)', type: 'gps', hint: 'Taken automatically. Stand over the hole until it settles, ideally ± 5 m or better.' },
      { key: 'area', label: 'Field / area', type: 'text', list: 'area-list', hint: 'Filled in from the survey areas in QGIS' },
      { key: 'depth', label: 'Depth (cm)', type: 'number', hint: 'Below the ground surface', section: 'Find spot' },
      { key: 'horizon', label: 'Found in', type: 'select', options: ['On the surface', 'Topsoil / ploughsoil', 'Subsoil / below topsoil', 'Spoil heap', 'Unknown'] },
      { key: 'signal', label: 'Detector signal', type: 'text', hint: 'e.g. VDI 78, strong and repeatable' },
      { key: 'completeness', label: 'Completeness', type: 'select', options: ['Complete', 'Nearly complete', 'Fragment'] },
      { key: 'condition', label: 'Condition', type: 'select', options: ['Good', 'Worn', 'Corroded', 'Heavily corroded', 'Damaged by cultivation'] },
      { key: 'kept', label: 'What happened to it', type: 'select', wide: true,
        options: ['Kept, bagged and labelled', 'Recorded and discarded (modern)', 'Left in situ', 'Returned to the landowner'] },
      { key: 'treasure', label: '⚑ Possible Treasure (Treasure Act 1996)', type: 'checkbox', wide: true, section: 'Reporting' },
      { key: 'flo', label: 'Reported to the Finds Liaison Officer', type: 'checkbox' },
      { key: 'pasId', label: 'PAS record ID', type: 'text', hint: 'e.g. LEIC-123ABC' },
      { key: 'recorder', label: 'Found by', type: 'text', hint: 'Initials' },
      common.date,
      { key: 'walkId', label: 'Walk', type: 'text', hidden: true },
    ],
  },

  // Walked routes: logged by the phone's GPS (js/walk.js). Started from the Records
  // page, not from a form; the form shows the route and takes notes.
  walk: {
    label: 'Walk',
    plural: 'Walked routes',
    view: 'fw_walks',
    prefix: '',
    startNumber: 1,
    noNumber: true,
    noNew: true, // started with "Start walk", not a blank form
    blockSize: 0,
    projectTypes: WALKED_PROJECTS,
    name: (r) => `${r.number} · ${niceDate(r.date)}`,
    sort: (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.startTime || '').localeCompare(String(a.startTime || '')),
    summary: (r) => [r.active && '● in progress', r.recorder, r.startTime && `${r.startTime}${r.endTime ? `–${r.endTime}` : ''}`, walkLength(r.track)].filter(Boolean).join(' — '),
    fields: [
      { key: 'track', label: 'Route', type: 'track', wide: true },
      { key: 'recorder', label: 'Walker', type: 'text', required: true },
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'startTime', label: 'Started', type: 'time' },
      { key: 'endTime', label: 'Finished', type: 'time' },
      // Metal detecting walks: the detector and how it was set up (set by js/walk.js from the project type)
      { key: 'survey', label: 'Survey', type: 'text', hidden: true },
      { key: 'detector', label: 'Detector (make and model)', type: 'text', hint: 'e.g. XP Deus II', showIf: (r) => r.survey === 'detecting' },
      { key: 'coil', label: 'Search coil', type: 'text', hint: 'e.g. 28 cm round', showIf: (r) => r.survey === 'detecting' },
      { key: 'settings', label: 'Mode / discrimination', type: 'text', wide: true, hint: 'e.g. all metal; iron discriminated out', showIf: (r) => r.survey === 'detecting' },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true, hint: 'e.g. stopped early for rain; skirted the wet corner' },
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
    summary: (r) => [r.count && `× ${r.count}`, r.weight && `${r.weight} g`, r.period, r.bagged && 'bagged'].filter(Boolean).join(' — '),
    fields: [
      { key: 'context', label: 'Context', type: 'ref', refType: 'context', required: true },
      { key: 'intervention', label: 'Intervention no.', type: 'ref', refType: 'intervention', hint: 'Only needed if there is no context', showIf: notTestPit('intervention') },
      { key: 'material', label: 'Material', type: 'select', required: true,
        options: ['Pottery', 'CBM', 'Animal bone', 'Human bone', 'Burnt bone', 'Flint / Lithic', 'Burnt flint', 'Glass', 'Clay pipe', 'Iron', 'Slag', 'Fired clay', 'Stone', 'Shell', 'Other'] },
      { key: 'count', label: 'Fragment count', type: 'number' },
      { key: 'weight', label: 'Weight (g)', type: 'number' },
      { key: 'bags', label: 'Bags', type: 'number', hint: 'Filled in from the survey point' },
      { key: 'period', label: 'Period (field ID)', type: 'text', list: 'period-list' },
      { key: 'bagged', label: 'Bagged & labelled', type: 'checkbox' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      common.recorder, common.date,
      ...POSTEX,
      ...DATED, DATE_USE,
    ],
  },

  sample: {
    label: 'Sample',
    plural: 'Samples',
    prefix: 'S',
    startNumber: 1,
    blockSize: 20,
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
      ...POSTEX,
      ...SAMPLE_DATED, DATE_USE,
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
      { key: 'contexts', label: 'Contexts shown', type: 'text', wide: true, hint: 'e.g. 1001, 1002 — or pick below' },
      { key: 'facing', label: 'Facing', type: 'select', options: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'Vertical'] },
      { key: 'scales', label: 'Scales', type: 'text', hint: 'e.g. 1 × 1 m, 1 × 0.5 m' },
      common.recorder, common.date,
    ],
  },

  // Drawing sheets (the permatrace): numbered from their own register. A drawing gives the sheet
  // it is on (Sheet no.), so several drawings can share one sheet. The sheet's form lists its drawings
  // (saveSheetDrawings in app.js), but the link is only kept on the drawings.
  sheet: {
    label: 'Drawing sheet',
    plural: 'Drawing sheets',
    view: 'fw_drawing_sheets',
    prefix: '',
    startNumber: 1,
    blockSize: 10,
    summary: (r) => [r.sheetSize, r.description].filter(Boolean).join(' — '),
    fields: [
      { key: 'sheetSize', label: 'Size', type: 'select', options: ['A4', 'A3', 'A2', 'A1', 'A0', 'Other'] },
      { key: 'description', label: 'What’s on it', type: 'textarea', wide: true, hint: 'e.g. Sections, Trench 2' },
      common.recorder, common.date, common.notes,
    ],
  },

  drawing: {
    label: 'Drawing',
    plural: 'Drawings',
    prefix: 'D',
    startNumber: 1,
    blockSize: 20,
    // Photo or scan of the drawing sheet: kept full size (up to 6000 px) so it can be
    // georeferenced or run through a section clipper in QGIS
    hasImages: true,
    imagesLabel: 'Drawing sheet scans',
    imageMax: 6000,
    summary: (r) => [r.drawingType, r.scale, r.intervention && `intervention ${r.intervention}`, r.contexts].filter(Boolean).join(' — '),
    fields: [
      { key: 'drawingType', label: 'Type', type: 'select', options: ['Plan', 'Section', 'Elevation', 'Profile', 'Other'] },
      { key: 'scale', label: 'Scale', type: 'select', options: ['1:5', '1:10', '1:20', '1:50', '1:100', 'Other'] },
      { key: 'sheet', label: 'Sheet no.', type: 'ref', refType: 'sheet', hint: 'From the Drawing sheets register' },
      { key: 'contexts', label: 'Contexts shown', type: 'text', wide: true, hint: 'e.g. 1001, 1002 — or pick below' },
      { key: 'intervention', label: 'Intervention no.', type: 'ref', refType: 'intervention', hint: 'Only needed if no contexts are shown', showIf: notTestPit('intervention') },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      common.recorder, common.date,
    ],
  },

  // Photogrammetry: the photos for one 3D model and its ground control points, numbered 1.1, 1.2… on
  // model 1 (js/photogrammetry.js). Handed over as a ZIP from the web map (js/model-pack.js).
  photomodel: {
    label: 'Photogrammetry model',
    plural: 'Photogrammetry',
    view: 'fw_photogrammetry_models',
    prefix: 'M',
    startNumber: 1,
    blockSize: 10,
    photoSet: true,
    numberLabel: 'Model number',
    check: modelIssues,
    summary: (r) => [r.subject, r.contexts && `contexts ${r.contexts}`, r.photoCount && `${r.photoCount} photos`, gcpsOf(r).length && `${gcpsOf(r).length} GCPs`, r.stage].filter(Boolean).join(' — '),
    fields: [
      { key: 'subject', label: 'What it shows', type: 'select', required: true, options: ['Feature', 'Section', 'Skeleton', 'Structure', 'Trench', 'Open area', 'Find', 'Other'] },
      { key: 'contexts', label: 'Contexts shown', type: 'text', wide: true, hint: 'e.g. 1001, 1002 — or pick below' },
      { key: 'intervention', label: 'Intervention no.', type: 'ref', refType: 'intervention', hint: 'Only needed if no contexts are shown', showIf: notTestPit('intervention') },
      { key: 'trench', label: 'Trench no.', type: 'ref', refType: 'trench', showIf: notTestPit('trench') },
      { key: 'description', label: 'Description', type: 'textarea', wide: true, hint: 'e.g. Fully excavated pit [1003], before the baulk came out' },
      { key: 'gcps', label: 'Ground control points', type: 'gcps' },
      { key: 'scaleBars', label: 'Scale bars', type: 'text', hint: 'e.g. 2 × 1 m' },
      { key: 'camera', label: 'Camera', type: 'text', list: 'camera-list', hint: 'e.g. Phone, or DSLR 1' },
      { key: 'lighting', label: 'Light', type: 'select', options: ['Overcast', 'Shaded', 'Bright sun', 'Mixed'] },
      { key: 'stage', label: 'Stage', type: 'select', options: ['Taking photos', 'Ready to process', 'Processed'] },
      { key: 'photoCount', label: 'Photos', type: 'number', hidden: true },
      common.recorder, common.date, common.notes,
    ],
  },

  // ---------- Site management (forms only: no numbers, no map) ----------
  // Notebook: free notes for the project (thoughts, to-dos, sketches over site plan snapshots).
  // Its own tab in the bottom menu, not a register tile. Shared with the team like everything else.
  note: {
    label: 'Note',
    plural: 'Notebook',
    view: 'fw_notes',
    email: true, // ✉️ Email this note (share sheet with the pictures, or the email app)
    group: 'notebook',
    prefix: '',
    startNumber: 1,
    noNumber: true,
    blockSize: 0,
    hasImages: true,
    imagesLabel: 'Pictures and site plan snapshots',
    annotate: true, // pictures can be drawn on (marks kept as lines in the record, the picture untouched)
    name: (r) => r.title || `Note ${niceDate(r.date)}`,
    sort: (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.time || '').localeCompare(String(a.time || '')),
    summary: (r) => [niceDate(r.date), r.recorder, clip(r.notes, 80)].filter(Boolean).join(' — '),
    fields: [
      { key: 'title', label: 'Title', type: 'text', required: true, wide: true, hint: 'e.g. Ditch terminus: questions for tomorrow' },
      { key: 'recorder', label: 'Name', type: 'text', required: true, hint: 'Your name' },
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'time', label: 'Time', type: 'time' },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true, rows: 10, hint: 'Anything worth jotting down: ideas, to-dos, questions, what to check next' },
    ],
  },

  diary: {
    label: 'Diary entry',
    plural: 'Site diary',
    view: 'fw_site_diary',
    group: 'site',
    prefix: '',
    startNumber: 1,
    noNumber: true,
    blockSize: 0,
    name: (r) => `${niceDate(r.date)}${r.time ? ` ${r.time}` : ''} · ${r.recorder || '?'}`,
    sort: (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.time || '').localeCompare(String(a.time || '')),
    hasImages: true,
    imagesLabel: 'Photos (not kept in the archive: log those in the Photos register)',
    check: storyIssues,
    summary: (r) => [r.weather, r.followUp && '⚑ follow-up', r.sketch?.s?.length && '✎ sketch', r.story && '★ story', clip(r.notes, 90)].filter(Boolean).join(' — '),
    fields: [
      { key: 'recorder', label: 'Name', type: 'text', required: true, hint: 'Your name' },
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'time', label: 'Time', type: 'time' },
      { key: 'site', label: 'Site', type: 'text', readonly: true, wide: true },
      { key: 'area', label: 'Area / trench', type: 'text', hint: 'Optional' },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true, required: true, rows: 8, hint: 'What happened on site: progress, decisions, problems, anything worth remembering' },
      { key: 'sketch', label: 'Sketch', type: 'sketch', aspect: 0.75, wide: true,
        hint: 'Optional, not to scale: a quick sketch of what the note is about, e.g. where spoil is going, a problem area, the day\'s layout.' },
      { key: 'weather', label: 'Weather', type: 'select', options: ['Dry', 'Sunny', 'Overcast', 'Showers', 'Heavy rain', 'Windy', 'Frost / snow'], section: 'Conditions & issues' },
      { key: 'ground', label: 'Ground conditions', type: 'select', options: ['Good', 'Wet', 'Waterlogged', 'Frozen', 'Dry / dusty'] },
      { key: 'visitors', label: 'Visitors', type: 'textarea', wide: true, hint: 'Client, curator / monitor, public: who, when, what was discussed' },
      { key: 'healthSafety', label: 'Health & safety', type: 'textarea', wide: true, hint: 'Incidents, near misses, new hazards' },
      { key: 'delays', label: 'Delays or downtime', type: 'text', wide: true, hint: 'e.g. 2 h lost to rain, plant broke down' },
      { key: 'followUp', label: '⚑ Needs follow-up by the project manager', type: 'checkbox', wide: true },
      // The site story: a public web page made on the web map (js/story.js). Only these boxes and the
      // photos go on it, never the notes, names, visitors or H&S above.
      { key: 'story', label: '★ Use this entry in the site story (a public web page)', type: 'checkbox', wide: true, section: 'Site story' },
      { key: 'storyTitle', label: 'Story heading', type: 'text', wide: true, hint: 'e.g. A Roman ditch comes to light', showIf: inStory },
      { key: 'storyText', label: 'Story text (for the public)', type: 'textarea', wide: true, rows: 6, showIf: inStory,
        hint: 'What you would tell a visitor: what was found, what it might mean, why it matters. Only this text is published, not the notes above.' },
      { key: 'storyChapter', label: 'Part of the story', type: 'select', options: STORY_CHAPTERS, showIf: inStory },
      { key: 'storyTrench', label: 'Show on the map: trench', type: 'ref', refType: 'trench', hint: 'Trench number', showIf: (r, p) => inStory(r) && usesRegister(p, 'trench', r.storyTrench) },
      { key: 'storyContext', label: 'Show on the map: context', type: 'ref', refType: 'context', hint: 'Context number', showIf: (r, p) => inStory(r) && usesRegister(p, 'context', r.storyContext) },
      { key: 'location', label: 'Or a position (GPS)', type: 'gps', manual: true, hint: 'Optional: used if no trench or context is given', showIf: inStory },
      { key: 'storyCaption', label: 'Photo caption', type: 'text', wide: true, hint: 'What the photos show. Add them under Photos, below', showIf: inStory },
      { key: 'storyPeople', label: 'Can the photos be published?', type: 'select', options: STORY_PEOPLE, wide: true, showIf: inStory },
      { key: 'storyHold', label: 'Don’t publish before', type: 'date', hint: 'Optional: e.g. until a sensitive find is off site', showIf: inStory },
    ],
  },

  // Walk conditions: what the ground and light were like, per field per day
  // (what affects how many finds are seen). Like the site diary.
  conditions: {
    label: 'Walk conditions',
    plural: 'Walk conditions',
    view: 'fw_walk_conditions',
    group: 'site',
    projectTypes: WALKED_PROJECTS,
    prefix: '',
    startNumber: 1,
    noNumber: true,
    blockSize: 0,
    name: (r) => `${niceDate(r.date)}${r.area ? ` · ${r.area}` : ''}`,
    sort: (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.time || '').localeCompare(String(a.time || '')),
    summary: (r) => [r.surface, r.weathering, r.light, r.visibility !== '' && r.visibility != null && `${r.visibility}% visible`, r.recorder].filter(Boolean).join(' — '),
    fields: [
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'time', label: 'Time', type: 'time' },
      { key: 'area', label: 'Field / area', type: 'text', list: 'area-list', hint: 'Filled in from where you are' },
      { key: 'recorder', label: 'Recorded by', type: 'text', required: true },
      { key: 'surface', label: 'Ground surface', type: 'select', wide: true,
        options: ['Freshly ploughed', 'Ploughed and weathered', 'Harrowed / drilled', 'Rolled', 'Emerging crop', 'Stubble', 'Grass / pasture', 'Other'] },
      { key: 'weathering', label: 'Weathering since cultivation', type: 'select', wide: true,
        options: ['Not weathered', 'Lightly weathered', 'Well weathered', 'Crusted / capped'] },
      { key: 'moisture', label: 'Soil moisture', type: 'select', options: ['Dry', 'Damp', 'Wet', 'Waterlogged', 'Frozen'] },
      { key: 'light', label: 'Light', type: 'select', wide: true, options: ['Bright sun', 'Bright overcast', 'Dull overcast', 'Low sun', 'Poor / dusk'] },
      { key: 'visibility', label: 'Surface visible (%)', type: 'number', hint: 'e.g. 80' },
      { key: 'weather', label: 'Weather', type: 'select', options: ['Dry', 'Sunny', 'Overcast', 'Showers', 'Heavy rain', 'Windy', 'Frost / snow'] },
      { key: 'interference', label: 'Detector interference', type: 'text', wide: true, hint: 'Metal detecting: e.g. power line along the north edge; scrap near the gate',
        showIf: (r) => r.survey === 'detecting' },
      { key: 'survey', label: 'Survey', type: 'text', hidden: true },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true, hint: 'e.g. rain overnight washed the surface; low sun from the south-west; headland not walked' },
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
      // The supervisor's start-of-day check: Yes, No or N/A for each, and what was done about any No
      ...DAILY_CHECKS.map(([key, label], i) => ({ key, label, type: 'select', options: YES_NO, wide: true, ...(i ? {} : { section: 'Daily safety check' }) })),
      { key: 'chkActions', label: 'What was done about any No', type: 'textarea', wide: true, hint: 'e.g. barrier added on the south edge of Tr 3; spoil moved back' },
    ],
    check: (r) => [
      [noes(r, DAILY_CHECKS).length && !String(r.chkActions || '').trim(), `Safety check: ${noes(r, DAILY_CHECKS).length} answered No, with nothing written about what was done`, 'safety check actions', 'chkActions'],
    ].filter(([when]) => when).map(([, text, short, key]) => ({ text, short, key })),
  },

  // ---------- Health and safety (js/safety.js: lists, RIDDOR prompts and the summary) ----------
  // Incidents and near misses. Seen only by supervisors, admins and the person who reported it
  // (supabase/health-safety.sql), as they can hold personal and medical details.
  incident: {
    label: 'Incident or near miss',
    plural: 'Incidents & near misses',
    view: 'fw_incidents',
    group: 'safety',
    prefix: '',
    startNumber: 1,
    noNumber: true,
    blockSize: 0,
    hasImages: true,
    imagesLabel: 'Photos (the scene, damage, the hazard)',
    name: (r) => `${r.kind || 'Incident'} · ${niceDate(r.date)}`,
    sort: (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.time || '').localeCompare(String(a.time || '')),
    summary: (r) => [riddorReportable(r) && (r.riddorReported ? 'RIDDOR reported' : '⚠ RIDDOR: report to HSE'), r.closed ? 'closed' : 'open',
      r.area, clip(r.description, 70)].filter(Boolean).join(' — '),
    check: (r) => [
      [riddorReportable(r) && !r.riddorReported, `RIDDOR reportable: ${riddorDeadline(r)} (hse.gov.uk/riddor), then tick Reported to HSE`, 'RIDDOR report', 'riddorReported'],
      [r.riddorReported && !r.riddorRef, 'No HSE reference number for the RIDDOR report', 'HSE reference', 'riddorRef'],
      [String(r.description || '').trim().length < 25, 'Description is very short: what happened, step by step', 'description', 'description'],
      [!String(r.immediateAction || '').trim(), 'Nothing recorded about what was done straight away', 'immediate action', 'immediateAction'],
      [String(r.actions || '').trim() && !r.actionOwner, 'Follow-up actions with no one named to do them', 'action owner', 'actionOwner'],
      [!r.closed && daysUntil(r.actionDue) != null && daysUntil(r.actionDue) < 0, 'Follow-up actions overdue', 'actions overdue', 'actionDue'],
    ].filter(([when]) => when).map(([, text, short, key]) => ({ text, short, key })),
    fields: [
      { key: 'kind', label: 'What kind', type: 'select', required: true, options: INCIDENT_KINDS, wide: true },
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'time', label: 'Time', type: 'time' },
      { key: 'recorder', label: 'Reported by', type: 'text', required: true },
      { key: 'area', label: 'Where on site', type: 'text', hint: 'e.g. Tr 4, spoil heap; site compound' },
      { key: 'location', label: 'Position (GPS)', type: 'gps', hint: 'Optional: where it happened' },
      { key: 'people', label: 'People involved', type: 'textarea', wide: true, hint: 'Name and role, or “member of the public”. Witnesses too' },
      { key: 'description', label: 'What happened', type: 'textarea', wide: true, required: true, rows: 6, hint: 'Step by step: what was being done, what went wrong, what could have happened' },
      { key: 'injury', label: 'Injury or illness', type: 'text', wide: true, hint: 'e.g. cut to left palm; twisted right ankle', section: 'Injury & first aid',
        showIf: (r) => ['Injury', 'Ill health'].includes(r.kind) },
      { key: 'firstAid', label: 'First aid given', type: 'textarea', wide: true, showIf: (r) => ['Injury', 'Ill health'].includes(r.kind) },
      { key: 'firstAider', label: 'First aider', type: 'text', showIf: (r) => ['Injury', 'Ill health'].includes(r.kind) },
      { key: 'treatment', label: 'Further treatment', type: 'select', options: TREATMENT, wide: true, showIf: (r) => ['Injury', 'Ill health'].includes(r.kind) },
      { key: 'timeOff', label: 'Time off work', type: 'select', options: TIME_OFF, wide: true, showIf: (r) => ['Injury', 'Ill health'].includes(r.kind) },
      ...RIDDOR.map(([key, label], i) => ({ key, label, type: 'checkbox', wide: true, ...(i ? {} : { section: 'RIDDOR: report to HSE?' }) })),
      { key: 'riddorReported', label: 'Reported to HSE', type: 'checkbox' },
      { key: 'riddorRef', label: 'HSE reference no.', type: 'text', showIf: (r) => r.riddorReported },
      { key: 'immediateAction', label: 'What was done straight away', type: 'textarea', wide: true, section: 'Follow-up', hint: 'e.g. area fenced off, work stopped, services owner called' },
      { key: 'cause', label: 'Why it happened', type: 'textarea', wide: true, hint: 'The underlying cause, not just what happened' },
      { key: 'actions', label: 'Actions to stop it happening again', type: 'textarea', wide: true },
      { key: 'actionOwner', label: 'Who will do them', type: 'text' },
      { key: 'actionDue', label: 'By when', type: 'date' },
      { key: 'closed', label: 'Closed: actions done and checked', type: 'checkbox', wide: true },
      { key: 'closedBy', label: 'Closed by', type: 'text', showIf: (r) => r.closed },
    ],
  },

  // Toolbox talks and inductions: who was there. A site induction marks a person as inducted (js/safety.js).
  briefing: {
    label: 'Toolbox talk or induction',
    plural: 'Toolbox talks & inductions',
    view: 'fw_briefings',
    group: 'safety',
    prefix: '',
    startNumber: 1,
    noNumber: true,
    blockSize: 0,
    hasImages: true,
    imagesLabel: 'Signed attendance sheet (photo)',
    name: (r) => `${r.kind === 'Toolbox talk' || !r.kind ? (r.topic === 'Other (describe)' ? r.topicOther || 'Toolbox talk' : r.topic || 'Toolbox talk') : r.kind} · ${niceDate(r.date)}`,
    sort: (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.time || '').localeCompare(String(a.time || '')),
    summary: (r) => { const n = attendeesOf(r).length; return [r.kind, `${n} ${n === 1 ? 'person' : 'people'}`, r.givenBy && `by ${r.givenBy}`].filter(Boolean).join(' — '); },
    check: (r) => [
      [!attendeesOf(r).length, 'No one listed as attending', 'attendees', 'attendees'],
      [!r.givenBy, 'Not recorded who gave it', 'given by', 'givenBy'],
    ].filter(([when]) => when).map(([, text, short, key]) => ({ text, short, key })),
    fields: [
      { key: 'kind', label: 'What', type: 'select', required: true, options: ['Site induction', 'Toolbox talk', 'Refresher', 'Visitor induction'], wide: true },
      { key: 'topic', label: 'Topic', type: 'select', options: TALK_TOPICS, wide: true, showIf: (r) => r.kind !== 'Site induction' && r.kind !== 'Visitor induction' },
      { key: 'topicOther', label: 'Topic (describe)', type: 'text', wide: true, showIf: (r) => r.topic === 'Other (describe)' && r.kind !== 'Site induction' && r.kind !== 'Visitor induction' },
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'time', label: 'Time', type: 'time' },
      { key: 'givenBy', label: 'Given by', type: 'text' },
      { key: 'recorder', label: 'Recorded by', type: 'text' },
      { key: 'attendees', label: 'Who was there', type: 'tags', wide: true, people: true, optionsFor: () => peopleOptions(), hint: 'Tick the names (from the staff logs and the team), and type anyone else below' },
      { key: 'attendeesOther', label: 'Others (one per line)', type: 'textarea', wide: true, hint: 'e.g. visitors, plant operators, new starters' },
      { key: 'content', label: 'What was covered', type: 'textarea', wide: true, rows: 5, hint: 'Key points, site rules, hazards, emergency arrangements' },
      { key: 'signedSheet', label: 'Signed attendance sheet kept', type: 'checkbox', wide: true },
    ],
  },

  // Dynamic risk assessment: the check at the point of work, before a task starts or when things
  // change (the RAMS are written and signed outside the app). Stop, look, assess, control, proceed.
  dra: {
    label: 'Dynamic risk assessment',
    plural: 'Dynamic risk assessments',
    view: 'fw_risk_assessments',
    group: 'safety',
    prefix: '',
    startNumber: 1,
    noNumber: true,
    blockSize: 0,
    hasImages: true,
    imagesLabel: 'Photos (the work area, the hazard, the controls in place)',
    intro: 'Stop, look, assess, control, proceed. Do this before a task starts, and again when anything changes. It sits alongside the RAMS, not in place of them.',
    name: (r) => `${r.task === 'Other (describe)' ? r.taskOther || 'Task' : r.task || 'Risk assessment'}${r.area ? ` · ${r.area}` : ''} · ${niceDate(r.date)}`,
    sort: (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.time || '').localeCompare(String(a.time || '')),
    summary: (r) => [draStopped(r) ? '⚠ Work stopped' : r.decision, r.riskAfter && `${r.riskAfter} risk after controls`, r.recorder].filter(Boolean).join(' — '),
    check: (r) => [
      [!(r.hazards || []).length && !String(r.hazardsOther || '').trim(), 'No hazards recorded', 'hazards', 'hazards'],
      [!(r.controls || []).length && !String(r.controlsOther || '').trim(), 'No controls recorded', 'controls', 'controls'],
      [!r.riskAfter, 'No risk rating after the controls', 'risk after', 'riskAfter'],
      [!r.decision, 'No decision: proceed or stop', 'decision', 'decision'],
      [r.riskAfter === 'High' && r.decision && r.decision !== 'Stop: tell the supervisor', 'Still high risk after the controls: stop and tell the supervisor', 'high risk', 'decision'],
      [r.decision === 'Stop: tell the supervisor' && !r.supervisorTold, 'Work stopped: not recorded which supervisor was told', 'supervisor told', 'supervisorTold'],
      [draStopped(r), 'Work stopped: record how it was made safe before restarting', 'restart', 'restart'],
      [!(r.briefed || []).length && !String(r.briefedOther || '').trim(), 'Not recorded who was told about it', 'who was told', 'briefed'],
    ].filter(([when]) => when).map(([, text, short, key]) => ({ text, short, key })),
    fields: [
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'time', label: 'Time', type: 'time' },
      { key: 'recorder', label: 'Assessed by', type: 'text', required: true },
      { key: 'reason', label: 'Why now', type: 'select', options: DRA_REASONS, wide: true },
      { key: 'task', label: 'Task', type: 'select', required: true, options: DRA_TASKS, wide: true },
      { key: 'taskOther', label: 'Task (describe)', type: 'text', wide: true, showIf: (r) => r.task === 'Other (describe)' },
      { key: 'area', label: 'Where on site', type: 'text', hint: 'e.g. Tr 4; north end of Area A' },
      { key: 'location', label: 'Position (GPS)', type: 'gps', hint: 'Optional' },
      { key: 'conditions', label: 'Conditions now', type: 'text', wide: true, hint: 'e.g. heavy rain overnight, sides wet; 28 °C' },
      { key: 'hazards', label: 'Hazards here', type: 'tags', options: DRA_HAZARDS, wide: true, section: 'Hazards' },
      { key: 'hazardsOther', label: 'Other hazards', type: 'textarea', wide: true, rows: 2 },
      { key: 'riskBefore', label: 'Risk before controls', type: 'select', options: RISK },
      { key: 'controls', label: 'Controls in place', type: 'tags', options: DRA_CONTROLS, wide: true, section: 'Controls' },
      { key: 'controlsOther', label: 'Other controls', type: 'textarea', wide: true, rows: 2 },
      { key: 'riskAfter', label: 'Risk after controls', type: 'select', options: RISK, required: true },
      { key: 'decision', label: 'Decision', type: 'select', options: DRA_DECISIONS, required: true, wide: true, section: 'Decision',
        hint: 'High risk after the controls: stop and tell the supervisor' },
      { key: 'supervisorTold', label: 'Supervisor told', type: 'text', showIf: (r) => r.decision === 'Stop: tell the supervisor' },
      { key: 'restart', label: 'Made safe to restart: how, and by whom', type: 'textarea', wide: true, showIf: (r) => r.decision === 'Stop: tell the supervisor' },
      { key: 'briefed', label: 'Who was told', type: 'tags', wide: true, people: true, optionsFor: () => peopleOptions(), hint: 'Tick the names of the people doing the task' },
      { key: 'briefedOther', label: 'Others told (one per line)', type: 'textarea', wide: true, rows: 2 },
      { key: 'review', label: 'Look again', type: 'select', options: ['When conditions change', 'After the break', 'Before the next task', 'End of the day'], wide: true },
    ],
  },

  // Plant pre-use check, each day before a machine is used
  plantcheck: {
    label: 'Plant check',
    plural: 'Plant checks',
    view: 'fw_plant_checks',
    group: 'safety',
    prefix: '',
    startNumber: 1,
    noNumber: true,
    blockSize: 0,
    hasImages: true,
    imagesLabel: 'Photos (defects, the operator’s card)',
    name: (r) => `${r.machine || 'Plant'}${r.plantId ? ` ${r.plantId}` : ''} · ${niceDate(r.date)}`,
    sort: (a, b) => String(b.date || '').localeCompare(String(a.date || '')),
    summary: (r) => [r.safe === 'Not safe to use' ? '⚠ Not safe to use' : r.safe, r.operator, noes(r, PLANT_CHECKS).length && `${noes(r, PLANT_CHECKS).length} defect${noes(r, PLANT_CHECKS).length === 1 ? '' : 's'}`].filter(Boolean).join(' — '),
    check: (r) => [
      [!r.safe, 'Not marked safe or not safe to use', 'safe to use', 'safe'],
      [noes(r, PLANT_CHECKS).length && !String(r.defects || '').trim(), 'An item failed with no defect described', 'defects', 'defects'],
      [r.cardSeen !== 'Yes', 'Operator’s competence card (e.g. CPCS or NPORS) not seen', 'operator’s card', 'cardSeen'],
    ].filter(([when]) => when).map(([, text, short, key]) => ({ text, short, key })),
    fields: [
      { key: 'machine', label: 'Machine', type: 'text', required: true, hint: 'e.g. 13 t 360° excavator' },
      { key: 'plantId', label: 'Fleet / serial no.', type: 'text' },
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'operator', label: 'Operator', type: 'text' },
      { key: 'cardSeen', label: 'Operator’s card seen (CPCS / NPORS)', type: 'select', options: ['Yes', 'No'] },
      { key: 'banksman', label: 'Banksman / plant marshal', type: 'text' },
      { key: 'recorder', label: 'Checked by', type: 'text' },
      ...PLANT_CHECKS.map(([key, label], i) => ({ key, label, type: 'select', options: YES_NO, wide: true, ...(i ? {} : { section: 'Pre-use checks' }) })),
      { key: 'defects', label: 'Defects found', type: 'textarea', wide: true, section: 'Result' },
      { key: 'safe', label: 'Result', type: 'select', options: ['Safe to use', 'Safe: minor defect reported', 'Not safe to use'], wide: true },
    ],
  },

  // Vehicle walk-round check, before a vehicle is driven for work
  vehiclecheck: {
    label: 'Vehicle check',
    plural: 'Vehicle checks',
    view: 'fw_vehicle_checks',
    group: 'safety',
    prefix: '',
    startNumber: 1,
    noNumber: true,
    blockSize: 0,
    hasImages: true,
    imagesLabel: 'Photos (defects, damage, the dashboard)',
    name: (r) => `${r.reg ? String(r.reg).toUpperCase() : (r.vehicle || 'Vehicle')} · ${niceDate(r.date)}`,
    sort: (a, b) => String(b.date || '').localeCompare(String(a.date || '')),
    summary: (r) => [r.safe === 'Not safe to drive' ? '⚠ Not safe to drive' : r.safe, r.vehicle, r.driver,
      noes(r, VEHICLE_CHECKS).length && `${noes(r, VEHICLE_CHECKS).length} defect${noes(r, VEHICLE_CHECKS).length === 1 ? '' : 's'}`].filter(Boolean).join(' — '),
    check: (r) => [
      [!r.safe, 'Not marked safe or not safe to drive', 'safe to drive', 'safe'],
      [noes(r, VEHICLE_CHECKS).length && !String(r.defects || '').trim(), 'An item failed with no defect described', 'defects', 'defects'],
      [r.owner === 'Own vehicle (business use)' && r.vcDocs !== 'Yes', 'Own vehicle: MOT, tax and business insurance not confirmed', 'business insurance', 'vcDocs'],
    ].filter(([when]) => when).map(([, text, short, key]) => ({ text, short, key })),
    fields: [
      { key: 'reg', label: 'Registration', type: 'text', required: true, list: 'vehicle-list', hint: 'e.g. AB12 CDE' },
      { key: 'vehicle', label: 'Vehicle', type: 'text', hint: 'e.g. white Ford Transit' },
      { key: 'owner', label: 'Whose vehicle', type: 'select', options: VEHICLE_OWNERS },
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'driver', label: 'Driver (checked by)', type: 'text', required: true, list: 'people-list' },
      { key: 'odometer', label: 'Mileage on the clock', type: 'number' },
      ...VEHICLE_CHECKS.map(([key, label], i) => ({ key, label, type: 'select', options: YES_NO, wide: true, ...(i ? {} : { section: 'Walk-round check' }) })),
      { key: 'defects', label: 'Defects found', type: 'textarea', wide: true, section: 'Result', hint: 'and who they were reported to' },
      { key: 'safe', label: 'Result', type: 'select', options: VEHICLE_RESULTS, wide: true },
    ],
  },

  // Drive log: one journey for work (to and from site, between sites, collecting kit)
  drive: {
    label: 'Journey',
    plural: 'Drive log',
    view: 'fw_drive_log',
    group: 'safety',
    prefix: '',
    startNumber: 1,
    noNumber: true,
    blockSize: 0,
    intro: `One journey for work, to or from site or between sites. The H&S summary adds up each driver's time at the wheel and, with the staff log, the length of their working day.`,
    name: (r) => `${r.driver || 'Driver'} · ${niceDate(r.date)}${r.departed ? ` ${r.departed}` : ''}`,
    sort: (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.departed || '').localeCompare(String(a.departed || '')),
    summary: (r) => [[r.from, r.to].filter(Boolean).join(' → ') || r.purpose, driveMinutes(r) && hm(driveMinutes(r)), Number(r.miles) && `${r.miles} miles`,
      longStint(r) && '⚠ no break', r.fit === 'No' && '⚠ not fit to drive'].filter(Boolean).join(' — '),
    check: (r) => [
      [!r.departed || !r.arrived, 'Times not filled in: the drive time can’t be added up', 'times', r.departed ? 'arrived' : 'departed'],
      [!r.fit, 'Fit to drive not answered', 'fit to drive', 'fit'],
      [r.fit === 'No' && !String(r.notes || '').trim(), 'Not fit to drive: write what was done (someone else drove, rested first)', 'what was done', 'notes'],
      [longStint(r), `Over ${DRIVE_LIMITS.stintMins / 60} hours at the wheel with under ${DRIVE_LIMITS.breakMins} minutes’ break`, 'break', 'breakMins'],
    ].filter(([when]) => when).map(([, text, short, key]) => ({ text, short, key })),
    fields: [
      { key: 'date', label: 'Date', type: 'date', required: true },
      { key: 'driver', label: 'Driver', type: 'text', required: true, list: 'people-list' },
      { key: 'reg', label: 'Vehicle registration', type: 'text', list: 'vehicle-list', hint: 'matched to that day’s vehicle check' },
      { key: 'purpose', label: 'Journey', type: 'select', options: DRIVE_PURPOSES },
      { key: 'from', label: 'From', type: 'text', hint: 'e.g. office, home, Site A' },
      { key: 'to', label: 'To', type: 'text' },
      { key: 'departed', label: 'Set off', type: 'time', required: true },
      { key: 'arrived', label: 'Arrived', type: 'time', required: true },
      { key: 'breakMins', label: 'Breaks on the way (minutes)', type: 'number', hint: `at least ${DRIVE_LIMITS.breakMins} min every ${DRIVE_LIMITS.stintMins / 60} hours` },
      { key: 'miles', label: 'Miles', type: 'number' },
      { key: 'passengers', label: 'Passengers', type: 'tags', wide: true, people: true, optionsFor: () => peopleOptions() },
      { key: 'fit', label: 'Fit to drive: rested, well, nothing (medicine, alcohol) affecting driving', type: 'select', options: ['Yes', 'No'], wide: true },
      { key: 'conditions', label: 'Conditions', type: 'select', options: DRIVE_CONDITIONS },
      { key: 'notes', label: 'Notes', type: 'textarea', wide: true, hint: 'e.g. delays, near misses on the road' },
    ],
  },

  // Safety equipment register: what is on site and when each item is next checked
  equipment: {
    label: 'Safety equipment',
    plural: 'Safety equipment',
    view: 'fw_safety_equipment',
    group: 'safety',
    prefix: '',
    startNumber: 1,
    noNumber: true,
    blockSize: 0,
    hasImages: true,
    name: (r) => `${r.item || r.kind || 'Item'}${r.serial ? ` (${r.serial})` : ''}`,
    sort: (a, b) => (equipmentDue(a).n ?? 9e9) - (equipmentDue(b).n ?? 9e9),
    summary: (r) => [r.kind, r.keptAt, equipmentDue(r).text].filter(Boolean).join(' — '),
    check: (r) => [
      [equipmentDue(r).level === 'over', `Check overdue (${niceDate(r.nextDue)})`, 'check overdue', 'nextDue'],
      [!r.nextDue && !['Out of use', 'Gone'].includes(r.status), 'No date for the next check', 'next check', 'nextDue'],
    ].filter(([when]) => when).map(([, text, short, key]) => ({ text, short, key })),
    fields: [
      { key: 'kind', label: 'Kind', type: 'select', required: true, options: EQUIPMENT_KINDS, wide: true },
      { key: 'item', label: 'Item', type: 'text', hint: 'e.g. Site first-aid kit (large)' },
      { key: 'serial', label: 'Serial / asset no.', type: 'text' },
      { key: 'keptAt', label: 'Where it is kept', type: 'text', hint: 'e.g. welfare cabin' },
      { key: 'lastCheck', label: 'Last checked', type: 'date' },
      { key: 'nextDue', label: 'Next check due', type: 'date', hint: 'e.g. calibration or service date' },
      { key: 'status', label: 'Status', type: 'select', options: ['In use', 'Needs attention', 'Out of use', 'Gone'] },
      { key: 'recorder', label: 'Checked by', type: 'text' },
      common.notes,
    ],
  },

  // Hazards: on the site plan as warning markers, so everyone can see them
  hazard: {
    label: 'Hazard',
    plural: 'Hazards',
    view: 'fw_hazards',
    placeable: true,
    group: 'safety',
    prefix: '',
    startNumber: 1,
    noNumber: true,
    blockSize: 0,
    hasImages: true,
    name: (r) => `${r.hazardType === 'Other' ? r.title || 'Hazard' : r.hazardType || r.title || 'Hazard'}${r.area ? ` · ${r.area}` : ''}`,
    sort: (a, b) => ((a.status === 'Removed') - (b.status === 'Removed')) || String(b.date || '').localeCompare(String(a.date || '')),
    summary: (r) => [r.status || 'Active', hazardShape(r) !== 'Point' && `${hazardShape(r) === 'Line' ? 'Line' : 'Area'}${r.outline?.coords?.length ? '' : ' (not drawn yet)'}`, clip(r.description, 80)].filter(Boolean).join(' — '),
    check: (r) => [
      [hazardShape(r) === 'Point' && !(r.location && (r.location.easting || r.location.lat)), 'No position: it won’t show on the site plan', 'position', 'location'],
      [hazardShape(r) !== 'Point' && !(r.outline?.coords?.length >= (hazardShape(r) === 'Line' ? 2 : 3)), `The ${hazardShape(r) === 'Line' ? 'line' : 'area'} isn’t drawn yet: tap Draw on the site plan`, 'shape', 'shape'],
      [(r.status || 'Active') === 'Active' && !String(r.controls || '').trim(), 'No controls recorded (what keeps people safe from it)', 'controls', 'controls'],
    ].filter(([when]) => when).map(([, text, short, key]) => ({ text, short, key })),
    fields: [
      { key: 'hazardType', label: 'Hazard', type: 'select', required: true, options: HAZARDS, wide: true },
      { key: 'title', label: 'Short name', type: 'text', hint: 'e.g. Wasp nest in hedge', showIf: (r) => r.hazardType === 'Other' },
      { key: 'status', label: 'Status', type: 'select', options: ['Active', 'Controlled', 'Removed'] },
      { key: 'shape', label: 'Shape on the plan', type: 'select', options: HAZARD_SHAPES, hint: 'Line or Area for a hazard too big for one spot, e.g. an overhead line or a soft area' },
      { key: 'area', label: 'Where on site', type: 'text', hint: 'e.g. north end of Tr 2' },
      { key: 'location', label: 'Position (GPS)', type: 'gps', hint: 'Or tap ⚠ on the site plan, then tap where the hazard is. For a line or area, this is its middle: draw the shape on the site plan' },
      { key: 'description', label: 'Description', type: 'textarea', wide: true },
      { key: 'controls', label: 'Controls', type: 'textarea', wide: true, hint: 'e.g. Heras fencing and signs; no plant within 6 m' },
      { key: 'date', label: 'Date', type: 'date' },
      { key: 'recorder', label: 'Recorded by', type: 'text' },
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
const walkLength = (t) => {
  let m = 0;
  for (const s of t?.segs || []) for (let i = 1; i < s.length; i++) m += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
  return m ? (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`) : '';
};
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

// Project types that only use some registers: everything else is hidden on those
// projects (records already made stay in the project and its exports' backup).
export const PROJECT_REGISTERS = {
  Fieldwalking: ['fieldwalk', 'walk', 'conditions', 'diary', 'staff'],
  'Metal detecting': ['detect', 'walk', 'conditions', 'diary', 'staff'],
  'Geoarchaeological borehole survey': ['borehole', 'photo', 'note', 'diary', 'staff'],
  'Test pitting': ['testpit', 'context', 'find', 'sample', 'photo', 'sheet', 'drawing', 'photomodel', 'note', 'diary', 'staff'],
};

// Licences offered for a project's data. The URI goes into the deposit pack's metadata.
export const LICENCES = {
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC BY-NC 4.0': 'https://creativecommons.org/licenses/by-nc/4.0/',
  'CC0 1.0 (public domain)': 'https://creativecommons.org/publicdomain/zero/1.0/',
  'All rights reserved': '',
};

export const PROJECT_FIELDS = [
  { key: 'siteCode', label: 'Site code', type: 'text', required: true, hint: 'e.g. ABC26' },
  { key: 'name', label: 'Site name', type: 'text', required: true, wide: true },
  { key: 'client', label: 'Client', type: 'text' },
  { key: 'projectType', label: 'Project type', type: 'select',
    options: ['Evaluation', 'Excavation', 'Strip, map & sample', 'Watching brief', 'Test pitting', 'Fieldwalking', 'Metal detecting', 'Geoarchaeological borehole survey', 'Building recording', 'Other'] },
  { key: 'ngr', label: 'Central NGR', type: 'text', hint: 'e.g. SP 12345 67890' },
  { key: 'her', label: 'HER / Planning ref.', type: 'text' },
  { key: 'topsoilContext', label: 'Topsoil context no.', type: 'text', hint: 'e.g. 1000' },
  { key: 'subsoilContext', label: 'Subsoil context no.', type: 'text', hint: 'e.g. 1001' },
  { key: 'naturalContext', label: 'Natural substrate context no(s).', type: 'text', hint: 'e.g. 1002, 1010 (one per geology)' },
  { key: 'supervisor', label: 'Site supervisor', type: 'text' },
  { key: 'startDate', label: 'Start date', type: 'date' },
  // Project progress (js/progress.js, on the web map only): the programme, the budget and the
  // excavation targets. office: true keeps them off the phone's project form
  { key: 'endDate', office: true, label: 'Planned finish date', type: 'date' },
  { key: 'budgetDays', office: true, label: 'Person-days allowance', type: 'number', hint: 'From the quote, e.g. 60 (5 people × 12 days). Tracked against the staff log' },
  { key: 'targetLinear', office: true, label: 'Target: % of each linear feature', type: 'number', hint: '10 if left empty (from the WSI)',
    showIf: (p) => !WALKED_PROJECTS.includes(p.projectType) && !['Geoarchaeological borehole survey', 'Test pitting'].includes(p.projectType) },
  { key: 'targetDiscrete', office: true, label: 'Target: % of each discrete feature', type: 'number', hint: '50 if left empty (from the WSI)',
    showIf: (p) => !WALKED_PROJECTS.includes(p.projectType) && !['Geoarchaeological borehole survey', 'Test pitting'].includes(p.projectType) },
  { key: 'targetCoverage', office: true, label: 'Target: % of the site trenched or dug', type: 'number', hint: 'From the brief, e.g. 3 (evaluations are often 2–5%). Measured inside the site boundary',
    showIf: (p) => !WALKED_PROJECTS.includes(p.projectType) && !['Geoarchaeological borehole survey', 'Test pitting'].includes(p.projectType) },
  { key: 'lookWidth', label: 'Look / sweep width each side (m)', type: 'number', hint: '1 (metal detecting: half the width of a sweep)',
    showIf: (p) => WALKED_PROJECTS.includes(p.projectType) },
  // Archive and reuse (FAIR): carried into the ADS deposit pack and the ZIP exports
  { key: 'oasisId', label: 'OASIS ID', type: 'text', hint: 'e.g. yourorg1-123456' },
  { key: 'rightsHolder', label: 'Rights holder', type: 'text', hint: 'Organisation that owns the copyright' },
  { key: 'licence', label: 'Data licence', type: 'select', options: Object.keys(LICENCES),
    hint: 'Check what your archive accepts' },
  { key: 'archive', label: 'Archive / repository', type: 'text', hint: 'e.g. Archaeology Data Service, or the county museum' },
  { key: 'accession', label: 'Archive accession no.', type: 'text' },
];

/** How a record is named on screen: "SF12", "Context 1001 · Pottery"… */
/**
 * A record's "to finish" prompts (the type's check), each as { text, short, key }: key is the
 * form field to jump to, if there is one. Types whose check gives plain strings work too.
 */
export const checkList = (type, r) => (TYPES[type]?.check ? TYPES[type].check(r) : [])
  .map((x) => (typeof x === 'string' ? { text: x, short: x, key: null } : x));

export const recName = (type, r) => (TYPES[type].name ? TYPES[type].name(r) : TYPES[type].prefix + r.number);

// Bulk finds on the QGIS bulk_finds survey layer: its finds_type list is the app's materials
// (supabase/bulk-finds-types.sql: keep the two in step). Points recorded on the earlier, broader
// list (Bone, Lithic, Metal…) still link through these. Keep in step with gis.fw_bulk_survey_type.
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
// Built by tools/fish-import.py from the FISH thesauri and the Historic England
// Periods List (edit the picks in tools/fish-lists.json, not here).
export const VOCAB = LISTS;
