// Which QGIS shape attributes (gis schema columns) fill which app record fields.
// Used when the Site plan creates a record from a shape, and when a shape's
// attributes are edited so the linked app record stays the same.
import { TYPES } from './schema.js';

const bare = (v) => String(v ?? '').trim().replace(/^[A-Za-z]+\s*/, '');

// column → { field, types, kind }  (kind: ref = strip "SF"/"S" prefixes, number, pick = match a dropdown option)
const MAP = [
  { col: 'trench_no', field: 'trench' },
  { col: 'intervention_no', field: 'intervention', kind: 'ref' },
  { col: 'feature_no', field: 'feature', kind: 'ref' },
  { col: 'context_no', field: 'context', kind: 'ref', types: ['find', 'sample'] },
  { col: 'context_no', field: 'contexts', kind: 'ref', types: ['drawing'] },
  { col: 'height', field: 'levelZ', kind: 'number', types: ['find', 'sample'] },
  { col: 'finds_type', field: 'material', kind: 'pick', else: 'objectType', types: ['find'] },
  { col: 'sample_type', field: 'sampleType', kind: 'pick', else: 'purpose', types: ['sample'] },
  { col: 'bucket_count', field: 'containers', kind: 'number', types: ['sample'] },
  { col: 'sheet_no', field: 'sheet', types: ['drawing'] },
  { col: 'drawing_type', field: 'drawingType', kind: 'pick', types: ['drawing'] },
  { col: 'plan_type', field: 'featureType', kind: 'pick', types: ['feature'] },
  { col: 'phase', field: 'period', types: ['feature'] },
];

// "Lithic" → "Flint / Lithic", "bulk" → "Bulk (environmental)"
function pick(options, v) {
  const s = v.toLowerCase();
  return options.find((o) => o.toLowerCase() === s)
    || options.find((o) => o.toLowerCase().split(/[^a-z]+/).includes(s))
    || options.find((o) => s.length > 2 && o.toLowerCase().startsWith(s));
}

/**
 * App field values for a record of `type`, taken from a shape's attributes.
 * cols: only look at these columns (e.g. the ones just edited); null = all.
 * A cleared column gives '' so the record is cleared too.
 */
export function shapeFields(type, props, cols = null) {
  const def = TYPES[type];
  if (!def) return {};
  const out = {};
  for (const m of MAP) {
    if (m.types && !m.types.includes(type)) continue;
    if (m.field === type) continue; // a context's own number isn't a field
    if (cols && !cols.includes(m.col)) continue;
    if (!(m.col in props) && !cols) continue;
    const field = def.fields.find((f) => f.key === m.field);
    if (!field) continue;
    const raw = props[m.col] == null ? '' : String(props[m.col]).trim();
    if (!raw) { if (cols) out[m.field] = ''; continue; }
    if (m.kind === 'ref') out[m.field] = bare(raw);
    else if (m.kind === 'number') { if (!isNaN(Number(raw))) out[m.field] = Number(raw); }
    else if (m.kind === 'pick') {
      const hit = pick(field.options || [], raw);
      if (hit) out[m.field] = hit;
      else {
        if (cols) out[m.field] = ''; // the old dropdown choice no longer applies
        if (m.else && def.fields.some((f) => f.key === m.else)) out[m.else] = raw;
      }
    } else out[m.field] = raw;
  }
  return out;
}
