// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// Builds supabase/demo-excavation.sql: a DEMO excavation (made-up data) with 50 contexts in
// 20 interventions and shapes in every excavation survey layer.
import { writeFileSync } from 'node:fs';
const { TYPES, RECIPROCAL } = await import(new URL('../js/schema.js', import.meta.url));
const { checkMatrix } = await import(new URL('../js/matrix.js', import.meta.url));

const PID = 'demo-excavation', SITE = 'DEMOEX', NAME = 'DEMO: Iron Age and Roman farmstead excavation';
const E0 = 445000, N0 = 335000;
const X = (x) => +(E0 + x).toFixed(3), Y = (y) => +(N0 + y).toFixed(3);
const GL = (x, y) => +(52.2 - 0.008 * x + 0.004 * y).toFixed(2); // ground level, m OD
const NAT = (x, y) => +(GL(x, y) - 0.55).toFixed(2);              // top of natural

// ---------------------------------------------------------------- shapes (local metres)
const env = (x0, y0, x1, y1) => `POLYGON((${X(x0)} ${Y(y0)},${X(x1)} ${Y(y0)},${X(x1)} ${Y(y1)},${X(x0)} ${Y(y1)},${X(x0)} ${Y(y0)}))`;
const circle = (cx, cy, rx, ry = rx, n = 24) => {
  const p = []; for (let i = 0; i <= n; i++) { const a = (2 * Math.PI * i) / n; p.push(`${X(cx + rx * Math.cos(a))} ${Y(cy + ry * Math.sin(a))}`); }
  return `POLYGON((${p.join(',')}))`;
};
const arc = (cx, cy, r, w, a0, a1, n = 40) => { // a band (ring gully) from angle a0 to a1, degrees
  const o = [], i = [];
  for (let k = 0; k <= n; k++) { const a = ((a0 + ((a1 - a0) * k) / n) * Math.PI) / 180;
    o.push(`${X(cx + (r + w / 2) * Math.cos(a))} ${Y(cy + (r + w / 2) * Math.sin(a))}`);
    i.unshift(`${X(cx + (r - w / 2) * Math.cos(a))} ${Y(cy + (r - w / 2) * Math.sin(a))}`); }
  return `POLYGON((${[...o, ...i, o[0]].join(',')}))`;
};
const line = (...pts) => `LINESTRING(${pts.map(([x, y]) => `${X(x)} ${Y(y)}`).join(',')})`;
const g = (wkt) => `pg_temp.g('${wkt}')`;
// SQL expressions
const P = (wkt) => `pg_temp.p('${wkt}')`; // a polygon / line, ZM
const buf = (wkt, w, cap = 'round') => `pg_temp.b('${wkt}', ${w / 2}, '${cap}')`;
const clip = (a, b) => `pg_temp.c(${a}, ${b})`;
const pt4 = (x, y, z) => `pg_temp.z(${X(x)}, ${Y(y)}, ${z})`;
const pt2 = (x, y) => `pg_temp.xy(${X(x)}, ${Y(y)})`;
const multi = (...ls) => `pg_temp.m(${g(`MULTILINESTRING(${ls.map((l) => `(${l.map(([x, y]) => `${X(x)} ${Y(y)}`).join(',')})`).join(',')})`)})`;

const TR = { 1: [20, 110, 50, 112], 2: [20, 20, 50, 22], 3: [90, 40, 150, 100] };
const trench = (n) => g(env(...TR[n]));
const DITCH100 = buf(line([95, 103], [95, 55], [140, 55]), 2.4);
const DITCH113 = buf(line([30, 0], [45, 140]), 1.8, 'flat');
const GULLY = g(arc(110, 82, 6, 0.55, 35, 325));
const FURROW = buf(line([25, 104], [25, 118]), 1.6, 'flat');
const DRAIN = buf(line([31, 104], [36, 118]), 0.35, 'flat');

// ---------------------------------------------------------------- records
const records = [];
const byNo = {};
const rec = (type, number, data) => {
  const id = `demo-ex-${type}-${number}`;
  const d = { id, projectId: PID, type, number, ...data, createdBy: 'demo', updatedBy: 'demo', relationships: data.relationships || [] };
  records.push(d); if (type === 'context') byNo[number] = d; return d;
};
const rels = (a, r, b) => { // both sides of a relationship
  byNo[a].relationships.push({ rel: r, target: String(b) });
  byNo[b].relationships.push({ rel: RECIPROCAL[r], target: String(a) });
};
const day = (n) => `2026-12-${String(n).padStart(2, '0')}`;

// Project-wide layers
const blank = { trench: '', area: '', intervention: '', feature: '', notes: '', observations: [] };
rec('context', 1000, { ...blank, contextType: 'Layer', colour: 'Dark greyish brown', munsell: '10YR 3/2 (moist)', composition: 'Clayey silt', compaction: 'Friable',
  inclusions: 'Occasional sub-rounded flint pebbles <40 mm, rare post-medieval CBM flecks', depth: 0.3,
  description: 'Ploughsoil across the whole site, mid to dark greyish brown, with frequent roots. Removed by machine under archaeological supervision.',
  interpretation: 'Topsoil (modern ploughsoil)', monumentType: '', confidence: 'Certain', confidenceBasis: 'Seen in every trench; seals everything',
  excavationMethod: 'Machine', datingEvidence: 'Modern and post-medieval pottery', observations: ['Root disturbance', 'Plough-disturbed'], recorder: 'AB', date: day(1) });
rec('context', 1001, { ...blank, contextType: 'Layer', colour: 'Mid orangey brown', munsell: '7.5YR 4/4 (moist)', composition: 'Sandy silt', compaction: 'Firm',
  inclusions: 'Occasional sub-angular flint <20 mm, rare charcoal flecks', depth: 0.25,
  description: 'Subsoil below topsoil (1000), mid orangey brown sandy silt. All features seen at its base, cut into natural.',
  interpretation: 'Subsoil', confidence: 'Certain', confidenceBasis: 'Continuous layer between topsoil and natural in every trench',
  excavationMethod: 'Machine', datingEvidence: 'Abraded Roman sherds (residual)', recorder: 'AB', date: day(1) });
rec('context', 1002, { ...blank, contextType: 'Layer', colour: 'Light yellowish orange', munsell: '10YR 7/6 (moist)', composition: 'Sand', compaction: 'Compact',
  inclusions: 'Frequent rounded quartzite and flint gravel 20–60 mm', description: 'Natural sand and gravel (river terrace). Patches of orange iron panning.',
  interpretation: 'Natural geology (terrace sand and gravel)', confidence: 'Certain', confidenceBasis: 'Sterile, sorted, continuous; all features cut it',
  excavationMethod: 'Unexcavated', observations: ['Mineralised / iron-panned'], recorder: 'AB', date: day(1) });
rels(1000, 'above', 1001);

// Interventions: [no, feature, monument type, intervention type, trench, % dug, orientation, where (x,y), date, recorder, description, cut, fills]
// cut: [no, plan, sides, base, breakTop, breakBase, length, width, depth, interpretation, confidence, basis, method, dating, obs]
// fill: [no, colour, munsell, composition, compaction, inclusions, depth, description, interpretation, dating, obs]
const fill = (no, colour, munsell, composition, compaction, inclusions, depth, description, interpretation, dating = '', obs = []) =>
  ({ no, colour, munsell, composition, compaction, inclusions, depth, description, interpretation, dating, obs });
const cut = (no, shapePlan, sides, base, breakTop, breakBase, length, width, depth, interpretation, confidence, basis, dating = '', obs = [], orientation = '') =>
  ({ no, shapePlan, sides, base, breakTop, breakBase, length, width, depth, interpretation, confidence, basis, dating, obs, orientation });
const INTS = [
  [1, '100', 'Enclosure ditch', 'Profile slot', 3, 10, 'N–S', [95, 85], 2, 'AB', 'Slot 1.5 m wide across the west arm of the enclosure ditch.',
    cut(1003, 'Linear', 'Steep, straight', 'Narrow, concave', 'Sharp', 'Gradual', 1.5, 2.4, 1.1, 'Enclosure ditch, west arm', 'Certain', 'Clear edges, traced across the area', 'Late Iron Age to early Roman', [], 'N–S'),
    [fill(1004, 'Light greyish yellow', '10YR 6/4 (moist)', 'Silty sand', 'Loose', 'Frequent rounded gravel', 0.25, 'Primary fill: slumped natural sand and gravel against the sides and base.', 'Primary fill: weathering of the ditch sides', '', ['Primary fill (slump / weathering)']),
     fill(1005, 'Mid greyish brown', '10YR 4/2 (moist)', 'Sandy silt', 'Moderately compact', 'Occasional flint pebbles, moderate charcoal flecks', 0.5, 'Secondary fill: mid greyish brown sandy silt with charcoal and pottery.', 'Secondary fill: slow silting with dumped domestic waste', 'Late Iron Age pottery', ['Finds-rich', 'Charcoal-rich']),
     fill(1006, 'Dark greyish brown', '10YR 3/2 (moist)', 'Clayey silt', 'Firm', 'Rare flint pebbles, occasional CBM fragments', 0.35, 'Upper fill: dark greyish brown clayey silt, levelling the ditch.', 'Upper fill: deliberate levelling of the ditch', 'Early Roman pottery and CBM', ['Deliberate backfill'])]],
  [2, '100', 'Enclosure ditch', 'Profile slot', 3, 10, 'E–W', [110, 55], 3, 'CD', 'Slot across the south arm of the enclosure ditch.',
    cut(1007, 'Linear', 'Steep, concave', 'Concave', 'Sharp', 'Gradual', 1.5, 2.3, 1.0, 'Enclosure ditch, south arm', 'Certain', 'Same profile and fills as slot 1', 'Late Iron Age to early Roman', [], 'E–W'),
    [fill(1008, 'Light greyish brown', '10YR 6/2 (moist)', 'Silty sand', 'Loose', 'Frequent gravel', 0.45, 'Lower fill: pale silty sand with lenses of gravel; tip lines from the north.', 'Lower fill: natural silting, mainly from the inside (bank?)', '', ['Natural silting', 'Tip lines']),
     fill(1009, 'Mid brown', '10YR 4/3 (moist)', 'Sandy silt', 'Moderately compact', 'Moderate charcoal flecks, occasional burnt flint', 0.55, 'Upper fill: mid brown sandy silt with charcoal, pottery and a coin (SF2).', 'Upper fill: deliberate backfill after the enclosure went out of use', 'Early Roman coin (SF2) and pottery', ['Deliberate backfill', 'Finds-rich'])]],
  [3, '100', 'Enclosure ditch', 'Terminus', 3, 100, 'E–W', [139.5, 55], 4, 'CD', 'East terminus of the enclosure ditch, fully excavated.',
    cut(1010, 'Linear, rounded terminus', 'Steep', 'Flat', 'Sharp', 'Sharp', 3.0, 2.4, 0.9, 'Enclosure ditch, east terminus (entrance)', 'Probable', 'Rounded end; ditch not seen further east, but the east edge of the area is close', 'Late Iron Age', ['Terminus']),
    [fill(1011, 'Light yellowish brown', '10YR 6/4 (moist)', 'Silty sand', 'Loose', 'Frequent gravel', 0.3, 'Primary fill of the terminus.', 'Primary fill: weathering', ''),
     fill(1012, 'Dark grey', '10YR 3/1 (moist)', 'Clayey silt', 'Friable', 'Frequent charcoal, moderate burnt flint, animal bone', 0.6, 'Dark charcoal-rich fill with much animal bone and pottery: a placed deposit in the terminus?', 'Placed deposit of burnt material and bone at the entrance', 'Late Iron Age pottery', ['Placed deposit', 'Charcoal-rich', 'Finds-rich'])]],
  [4, '101', 'Eaves drip gully', 'Profile slot', 3, 5, 'N–S', [104, 82], 5, 'EF', 'Slot through the west side of the ring gully.',
    cut(1013, 'Curvilinear', 'Moderate, concave', 'Rounded', 'Clear', 'Gradual', 1.2, 0.55, 0.3, 'Ring gully of a roundhouse (eaves drip)', 'Probable', 'Curving plan, about 12 m across, around hearth [1033]', 'Iron Age'),
    [fill(1014, 'Mid greyish brown', '10YR 5/2 (moist)', 'Sandy silt', 'Friable', 'Occasional charcoal flecks', 0.3, 'Single fill of the ring gully, mid greyish brown sandy silt. Flint arrowhead SF7 (residual).', 'Natural silting of the gully', 'Middle Iron Age pottery', ['Natural silting'])]],
  [5, '101', 'Eaves drip gully', 'Terminus', 3, 5, 'E–W', [114.9, 85.4], 5, 'EF', 'Slot through the north terminus of the ring gully, at the east-facing entrance.',
    cut(1015, 'Curvilinear, rounded terminus', 'Moderate', 'Rounded', 'Clear', 'Gradual', 1.0, 0.55, 0.35, 'Ring gully, north terminus of the east entrance', 'Probable', 'Rounded end facing a matching south terminus', 'Iron Age', ['Terminus']),
    [fill(1016, 'Mid greyish brown', '10YR 5/2 (moist)', 'Sandy silt', 'Friable', 'Moderate charcoal flecks', 0.35, 'Single fill of the gully terminus.', 'Natural silting of the gully', 'Middle Iron Age pottery', ['Natural silting'])]],
  [6, '102', 'Storage pit', 'Half-section', 3, 50, '', [132, 90], 6, 'AB', 'Half-section through a large pit, then the second half dug for finds and samples.',
    cut(1017, 'Circular', 'Vertical, slightly undercut', 'Flat', 'Sharp', 'Sharp', 1.6, 1.6, 1.2, 'Beehive storage pit', 'Probable', 'Undercut sides and flat base; reused for rubbish', 'Middle to Late Iron Age', ['Undercut sides']),
    [fill(1018, 'Dark brownish grey', '10YR 4/1 (moist)', 'Clayey silt', 'Firm', 'Frequent charcoal, occasional animal bone', 0.3, 'Basal fill: dark organic silt with charred grain.', 'Basal fill: residue from the pit\'s use for storage', 'Iron Age pottery', ['Charcoal-rich']),
     fill(1019, 'Mid yellowish brown', '10YR 5/4 (moist)', 'Silty sand', 'Loose', 'Frequent gravel lenses', 0.4, 'Middle fill: redeposited sand and gravel tips.', 'Collapse of the pit sides after use', '', ['Redeposited', 'Tip lines']),
     fill(1020, 'Dark greyish brown', '10YR 3/2 (moist)', 'Sandy silt', 'Moderately compact', 'Frequent burnt flint, quern fragment (SF6)', 0.5, 'Upper fill: dark sandy silt with burnt flint, pottery and a broken quern.', 'Deliberate backfill with domestic waste', 'Late Iron Age pottery', ['Deliberate backfill', 'Finds-rich'])]],
  [7, '103', 'Pit', 'Half-section', 3, 50, '', [105, 68], 6, 'CD', 'Half-section through a small pit inside the enclosure.',
    cut(1021, 'Sub-circular', 'Moderate', 'Concave', 'Clear', 'Gradual', 1.0, 0.9, 0.35, 'Small pit', 'Possible', 'No clear purpose; may be a tree-throw', '', ['Edges unclear']),
    [fill(1022, 'Mid brown', '10YR 4/3 (moist)', 'Sandy silt', 'Friable', 'Rare charcoal flecks', 0.35, 'Single fill, mid brown sandy silt, few finds.', 'Gradual infilling', '')]],
  [8, '104', 'Pit', 'Half-section', 3, 50, '', [95.8, 64], 7, 'CD', 'Pit cutting the upper fill of the enclosure ditch.',
    cut(1023, 'Circular', 'Steep', 'Flat', 'Sharp', 'Sharp', 1.2, 1.2, 0.6, 'Rubbish pit, later than the ditch', 'Certain', 'Clearly cuts ditch fill (1006) in plan and section', 'Roman', ['Cut by a later feature']),
    [fill(1024, 'Dark grey', '10YR 3/1 (moist)', 'Clayey silt', 'Firm', 'Frequent oyster shell, CBM, animal bone', 0.6, 'Dark grey clayey silt full of oyster shell, tile and bone.', 'Rubbish disposal', 'Roman pottery (2nd century AD)', ['Finds-rich'])]],
  ...[[9, '105', [135, 68]], [10, '106', [137.5, 68]], [11, '107', [135, 70.5]], [12, '108', [137.5, 70.5]]].map(([n, f, at], i) =>
    [n, f, 'Posthole', 'Half-section', 3, 50, '', at, 8, i % 2 ? 'EF' : 'AB', `Half-section through posthole ${i + 1} of a four-post structure.`,
      cut(1025 + i * 2, 'Circular', 'Vertical', 'Flat', 'Sharp', 'Sharp', 0.4, 0.4, +(0.3 + i * 0.04).toFixed(2), 'Posthole of a four-post structure (granary?)', i === 3 ? 'Possible' : 'Probable', 'Four postholes in a square, 2.5 m apart', 'Iron Age', i === 0 ? ['Packing stones'] : i === 1 ? ['Post-pipe / ghost'] : []),
      [fill(1026 + i * 2, i === 1 ? 'Dark brown' : 'Mid brown', i === 1 ? '10YR 3/3 (moist)' : '10YR 4/3 (moist)', 'Sandy silt', 'Friable', i === 0 ? 'Frequent flint packing stones 60–120 mm' : 'Occasional charcoal flecks', +(0.3 + i * 0.04).toFixed(2),
        i === 1 ? 'Dark post-pipe with packing around it.' : 'Single fill of the posthole.', i === 1 ? 'Post-pipe: the post rotted in place' : 'Post packing and backfill', '', i === 3 ? [] : ['Natural silting'])]]),
  [13, '109', 'Hearth', 'Half-section', 3, 50, '', [110, 82], 9, 'AB', 'Half-section through the hearth in the middle of the roundhouse.',
    cut(1033, 'Oval', 'Shallow', 'Flat', 'Clear', 'Sharp', 1.0, 0.8, 0.12, 'Hearth', 'Certain', 'Burnt red base and charcoal fill', 'Iron Age', ['Scorched sides (burnt in situ)']),
    [fill(1034, 'Black', '10YR 2/1 (moist)', 'Silt', 'Loose', 'Frequent charcoal, burnt flint', 0.12, 'Black charcoal-rich silt over a scorched red base.', 'Hearth waste left in place', '', ['Burnt / heat-affected', 'Charcoal-rich'])]],
  [14, '110', 'Inhumation', 'Full excavation', 3, 100, 'W–E', [101, 93], 9, 'EF', 'Grave fully excavated: one adult burial.',
    cut(1035, 'Sub-rectangular', 'Vertical', 'Flat', 'Sharp', 'Sharp', 1.9, 0.65, 0.45, 'Grave', 'Certain', 'Grave cut with articulated skeleton', 'Roman', [], 'W–E'),
    [{ no: 1036, skeleton: true },
     fill(1037, 'Mid greyish brown', '10YR 5/2 (moist)', 'Sandy silt', 'Friable', 'Occasional gravel; iron knife (SF5) by the left hip', 0.45, 'Grave backfill, redeposited subsoil and natural.', 'Grave backfill', 'Roman (iron knife SF5)', ['Redeposited'])]],
  [15, '111', 'Furrow', 'Profile slot', 1, 5, 'N–S', [25, 110.5], 10, 'CD', 'Slot across a N–S furrow in Trench 1.',
    cut(1038, 'Linear', 'Shallow, concave', 'Concave', 'Diffuse', 'Diffuse', 1.0, 1.6, 0.2, 'Plough furrow (ridge and furrow)', 'Probable', 'Wide, shallow, parallel to the field boundary', 'Medieval', ['Edges unclear'], 'N–S'),
    [fill(1039, 'Mid brown', '10YR 4/3 (moist)', 'Sandy silt', 'Friable', 'Occasional flint pebbles', 0.2, 'Single fill, mixed subsoil.', 'Plough-disturbed infill', 'Medieval pottery; lead weight SF8', ['Plough-disturbed'])]],
  [16, '112', 'Field drain', 'Full excavation', 1, 100, 'NNE–SSW', [33.5, 111], 10, 'CD', 'Land drain crossing Trench 1, emptied within the trench.',
    cut(1040, 'Linear', 'Vertical', 'Flat', 'Sharp', 'Sharp', 2.0, 0.35, 0.5, 'Modern land drain', 'Certain', 'Ceramic pipe in the base', 'Modern', [], 'NNE–SSW'),
    [fill(1041, 'Mid brown', '10YR 4/3 (moist)', 'Sandy silt', 'Loose', 'Ceramic drain pipe, gravel', 0.5, 'Backfill over a ceramic field drain pipe.', 'Land drain backfill', '19th–20th century drain pipe', ['Modern contamination'])]],
  [17, '113', 'Ditch', 'Profile slot', 2, 5, 'NNE–SSW', [32.25, 21], 11, 'AB', 'Slot across a boundary ditch in Trench 2.',
    cut(1042, 'Linear', 'Steep', 'V-shaped', 'Sharp', 'Sharp', 2.0, 1.8, 0.9, 'Field boundary ditch', 'Probable', 'Straight, crosses Trenches 1 and 2 on the same line', 'Roman', [], 'NNE–SSW'),
    [fill(1043, 'Light brown', '10YR 6/3 (moist)', 'Silty sand', 'Loose', 'Frequent gravel', 0.3, 'Primary silting in the V of the ditch.', 'Primary fill: weathering', ''),
     fill(1044, 'Mid greyish brown', '10YR 5/2 (moist)', 'Sandy silt', 'Moderately compact', 'Occasional charcoal flecks, Roman greyware', 0.6, 'Upper fill, mid greyish brown sandy silt.', 'Slow silting', 'Roman greyware')]],
  [18, '113', 'Ditch', 'Profile slot', 1, 5, 'NNE–SSW', [41.9, 111], 10, 'AB', 'Second slot across ditch 113, in Trench 1.',
    cut(1045, 'Linear', 'Steep', 'V-shaped', 'Sharp', 'Sharp', 2.0, 1.8, 0.85, 'Field boundary ditch (same as [1042])', 'Probable', 'Same line, profile and fill as slot 17', 'Roman', [], 'NNE–SSW'),
    [fill(1046, 'Mid greyish brown', '10YR 5/2 (moist)', 'Sandy silt', 'Moderately compact', 'Occasional charcoal flecks', 0.85, 'Single fill of the ditch here.', 'Slow silting', 'Roman')]],
  [19, '114', 'Pit', 'Half-section', 2, 50, '', [45, 21], 11, 'EF', 'Half-section through a pit in Trench 2.',
    cut(1047, 'Circular', 'Moderate', 'Concave', 'Clear', 'Gradual', 1.2, 1.1, 0.4, 'Pit', 'Possible', 'Few finds and no clear function', ''),
    [fill(1048, 'Mid brown', '10YR 4/3 (moist)', 'Sandy silt', 'Friable', 'Occasional burnt flint', 0.4, 'Single fill, mid brown sandy silt with burnt flint.', 'Gradual infilling', 'Prehistoric (burnt flint)')]],
  [20, '', '', 'Sondage', 2, 100, '', [23.75, 21], 11, 'EF', 'Hand-dug sondage, 1.5 m square, through a colluvial layer at the west end of Trench 2.',
    null,
    [{ no: 1049, layer: true }]],
];

// Interventions and their contexts
const PLAN = { 'Enclosure ditch': 'Ditch', 'Eaves drip gully': 'Gully', 'Storage pit': 'Pit', Pit: 'Pit', Posthole: 'Posthole', Hearth: 'Hearth',
  Inhumation: 'Burial', Furrow: 'Furrow', 'Field drain': 'Land Drain', Ditch: 'Ditch' };
for (const [n, feature, mon, itype, tr, pct, orient, , date, who, desc, c, fills] of INTS) {
  rec('intervention', n, { feature, monumentType: mon, interventionType: itype, trench: '', percentExcavated: pct, orientation: orient,
    description: desc, recorder: who, date: day(date), notes: '', sketchPlan: null, sketchSection: null });
  const base = { ...blank, intervention: String(n), feature, recorder: who, date: day(date) };
  if (c) rec('context', c.no, { ...base, contextType: 'Cut', shapePlan: c.shapePlan, sides: c.sides, base: c.base, breakTop: c.breakTop, breakBase: c.breakBase,
    orientation: c.orientation, length: c.length, width: c.width, depth: c.depth,
    description: `Cut of ${mon.toLowerCase()} ${feature ? `(feature ${feature})` : ''}: ${c.shapePlan.toLowerCase()} in plan, ${c.sides.toLowerCase()} sides, ${c.base.toLowerCase()} base. ${c.length} × ${c.width} m, ${c.depth} m deep.`,
    interpretation: c.interpretation, monumentType: mon, confidence: c.confidence, confidenceBasis: c.basis,
    reflection: c.confidence === 'Certain' ? '' : 'More of the feature exposed, or dating from the fills',
    excavationMethod: pct === 100 ? 'Hand — 100%' : pct === 50 ? 'Hand — 50%' : 'Hand — slot', datingEvidence: c.dating, observations: c.obs });
  let below = c ? c.no : 1002;
  for (const f of fills) {
    if (f.skeleton) {
      rec('context', f.no, { ...base, contextType: 'Skeleton', bodyPosition: 'Supine extended', headAt: 'W', arms: 'Both by the sides', legs: 'Extended, parallel',
        bonesPresent: 'skull, mandible, cervical vertebrae, thoracic vertebrae, lumbar vertebrae, sacrum, L humerus, R humerus, L radius, R radius, L ulna, R ulna, pelvis, L femur, R femur, L tibia, R tibia',
        skelCompleteness: '>75%', skelPreservation: 'Good', ageGroup: 'Adult', burialEvidence: 'No coffin nails seen', length: 1.65, width: 0.45, depth: 0.2,
        description: 'Adult skeleton, supine and extended, head to the west. Good bone survival; hands and feet partly lost.',
        interpretation: 'Inhumation burial', monumentType: 'Inhumation', confidence: 'Certain', confidenceBasis: 'Articulated skeleton in a grave cut',
        excavationMethod: 'Hand — 100%', datingEvidence: 'Roman (from the grave fill)', observations: ['Articulated bone', 'Grave goods'] });
      rels(f.no, 'above', below); below = f.no; continue;
    }
    if (f.layer) {
      rec('context', f.no, { ...base, contextType: 'Layer', colour: 'Mid yellowish brown', munsell: '', composition: 'Clayey silt', compaction: 'Firm',
        inclusions: 'Rare flint pebbles', depth: 0.3, length: 1.5, width: 1.5,
        description: 'Colluvial layer between subsoil and natural, only at the west end of Trench 2.', interpretation: 'Colluvium (hillwash)',
        confidence: 'Probable', confidenceBasis: 'Fine, sorted, thickens downslope', reflection: 'Its extent beyond the trench', excavationMethod: 'Hand — 100%',
        observations: ['Colluvium'] });
      rels(f.no, 'above', 1002); below = f.no; continue;
    }
    rec('context', f.no, { ...base, contextType: 'Fill', colour: f.colour, munsell: f.munsell, composition: f.composition, compaction: f.compaction,
      inclusions: f.inclusions, length: c.length, width: c.width, depth: f.depth, description: f.description, interpretation: f.interpretation,
      confidence: 'Probable', confidenceBasis: 'Seen in section', reflection: '', excavationMethod: base.excavationMethod || (pct === 100 ? 'Hand — 100%' : pct === 50 ? 'Hand — 50%' : 'Hand — slot'),
      datingEvidence: f.dating, observations: f.obs });
    rels(f.no, below === c?.no ? 'fills' : 'above', below); below = f.no;
  }
  if (c) rels(c.no, 'cuts', 1002);
  rels(1001, 'above', below); // the subsoil seals each feature's top fill
}
// Things that cut each other, and the "same as"
byNo[1001].relationships = byNo[1001].relationships.filter((r) => !['1039', '1041'].includes(r.target)); // furrow and drain are later than the subsoil
byNo[1039].relationships = byNo[1039].relationships.filter((r) => r.target !== '1001');
byNo[1041].relationships = byNo[1041].relationships.filter((r) => r.target !== '1001');
rels(1038, 'cuts', 1001); rels(1000, 'above', 1039);
rels(1040, 'cuts', 1001); rels(1000, 'above', 1041);
for (const c of [1038, 1040]) byNo[c].relationships = byNo[c].relationships.filter((r) => r.target !== '1002');
byNo[1002].relationships = byNo[1002].relationships.filter((r) => !['1038', '1040'].includes(r.target));
// pit 1023 cuts the ditch's upper fill 1006, so it doesn't cut natural here
byNo[1023].relationships = byNo[1023].relationships.filter((r) => r.target !== '1002');
byNo[1002].relationships = byNo[1002].relationships.filter((r) => r.target !== '1023');
rels(1023, 'cuts', 1006);
byNo[1001].relationships = byNo[1001].relationships.filter((r) => r.target !== '1006');
byNo[1006].relationships = byNo[1006].relationships.filter((r) => r.target !== '1001');
rels(1003, 'sameAs', 1007); rels(1007, 'sameAs', 1010); rels(1013, 'sameAs', 1015); rels(1042, 'sameAs', 1045);
// The colluvium is cut by nothing; the subsoil seals it (added above). Burial cut 1035 cuts natural.
// Deliberately left for "To finish": 1049 has no Munsell; posthole fill 1032 has no interpretation.
byNo[1032].interpretation = ''; byNo[1032].confidence = ''; byNo[1032].confidenceBasis = '';
// Interpretation history: the ring gully was first thought to be a drainage gully
byNo[1013].interpretationHistory = [{ at: '2026-12-05T10:12:00.000Z', by: 'EF', interpretation: 'Drainage gully', confidence: 'Possible', confidenceBasis: 'Only one slot seen' }];
for (const d of Object.values(byNo)) TYPES.context.derive?.(d);

// Small finds, bulk finds, samples, photos, drawings, diary
const SF = [[1, 1005, 'Copper alloy', 'Brooch', 'Late Iron Age', 'Nauheim-derivative brooch, pin missing', 'Metal', [95.6, 85.3]],
  [2, 1009, 'Copper alloy', 'Coin', 'Roman', 'Worn as of Claudius I', 'Coin', [110.4, 55.6]],
  [3, 1018, 'Animal bone', 'Weaving comb', 'Iron Age', 'Antler weaving comb, ring-and-dot decoration', 'Worked Bone', [131.8, 89.9]],
  [4, 1012, 'Glass', 'Bead', 'Iron Age', 'Blue glass bead with white wave decoration', 'Glass', [139.2, 54.8]],
  [5, 1037, 'Iron', 'Knife', 'Roman', 'Whittle-tang knife by the left hip', 'Metal', [101.3, 92.9]],
  [6, 1020, 'Worked stone', 'Quern', 'Iron Age', 'Fragment of a beehive quern (upper stone)', 'Worked Stone', [132.3, 90.2]],
  [7, 1014, 'Flint / Lithic', 'Arrowhead', 'Neolithic', 'Leaf-shaped arrowhead (residual)', 'Lithic', [104.1, 81.8]],
  [8, 1039, 'Lead', 'Weight', 'Medieval', 'Lead spindle whorl or weight', 'Metal', [25.2, 110.7]]];
const ctxOf = (no) => byNo[no];
for (const [n, c, mat, obj, per, desc, , at] of SF) rec('find', n, { context: String(c), material: mat, objectType: obj, count: 1, period: per, bagged: true, levelZ: '', description: desc, recorder: ctxOf(c).recorder, date: ctxOf(c).date });
const BULK = [[1004, 'Pottery', 3, 24, 'Late Iron Age'], [1005, 'Pottery', 18, 210, 'Late Iron Age'], [1005, 'Animal bone', 12, 340, ''], [1006, 'CBM', 4, 520, 'Roman'],
  [1009, 'Pottery', 9, 95, 'Roman'], [1012, 'Animal bone', 46, 1850, ''], [1012, 'Burnt flint', 30, 900, 'Prehistoric'], [1012, 'Pottery', 22, 260, 'Late Iron Age'],
  [1018, 'Pottery', 5, 60, 'Iron Age'], [1020, 'Burnt flint', 40, 2200, 'Prehistoric'], [1024, 'Shell', 60, 1400, 'Roman'], [1024, 'CBM', 7, 880, 'Roman'],
  [1037, 'Human bone', 0, 0, 'Roman'], [1039, 'Pottery', 2, 18, 'Medieval'], [1041, 'CBM', 1, 120, 'Modern'], [1044, 'Pottery', 3, 40, 'Roman'], [1048, 'Burnt flint', 11, 300, 'Prehistoric']];
BULK.forEach(([c, mat, count, weight, per], i) => rec('bulk', i + 1, { context: String(c), intervention: ctxOf(c).intervention, material: mat, count: count || '', weight: weight || '',
  bags: 1, period: per, bagged: true, description: mat === 'Human bone' ? 'Loose hand and foot bones from the grave fill' : '', recorder: ctxOf(c).recorder, date: ctxOf(c).date }));
const SMP = [[1, 1005, 'Bulk (environmental)', 'Charred plant remains', 40, 4], [2, 1012, 'Bulk (environmental)', 'Charred plant remains, small bone', 40, 4],
  [3, 1018, 'Bulk (environmental)', 'Charred grain from storage', 30, 3], [4, 1018, 'Radiocarbon', 'Date the pit\'s use (charred grain)', 1, 1],
  [5, 1034, 'Bulk (environmental)', 'Fuel waste', 10, 1], [6, 1034, 'Archaeomagnetic', 'Date the last firing', 0, 1],
  [7, 1003, 'Monolith', 'Ditch fill sequence (1004–1006)', 0, 1], [8, 1037, 'Bulk (environmental)', 'Grave fill: small bones, beads', 20, 2]];
for (const [n, c, t, purpose, vol, cont] of SMP) rec('sample', n, { context: String(c), sampleType: t, purpose, volume: vol || '', containers: cont, percentOfDeposit: vol ? 40 : '',
  levelZ: '', description: '', recorder: ctxOf(c).recorder, date: ctxOf(c).date });
const PH = [['Pre-excavation view of the open area after stripping', '', 'NE', '2 × 2 m'], ['S-facing section of slot 1, enclosure ditch [1003]', '1003, 1004, 1005, 1006', 'N', '1 m, 0.5 m'],
  ['W-facing section of slot 2 [1007]', '1007, 1008, 1009', 'E', '1 m'], ['Ditch terminus [1010] fully excavated', '1010, 1011, 1012', 'W', '2 × 1 m'],
  ['Ring gully slot [1013]', '1013, 1014', 'N', '0.5 m'], ['Storage pit [1017] half-sectioned', '1017, 1018, 1019, 1020', 'S', '1 m'],
  ['Four-post structure, all four postholes half-sectioned', '1025, 1027, 1029, 1031', 'SW', '1 m'], ['Hearth [1033] half-sectioned', '1033, 1034', 'N', '0.5 m'],
  ['Burial [1036] fully exposed', '1035, 1036', 'Vertical', '1 m, north arrow'], ['Pit [1023] cutting the ditch fill (1006)', '1023, 1024, 1006', 'E', '1 m'],
  ['Trench 1 general view', '', 'W', '2 × 2 m'], ['Ditch slot [1042] in Trench 2', '1042, 1043, 1044', 'E', '1 m']];
PH.forEach(([subject, contexts, facing, scales], i) => rec('photo', 4501 + i, { camera: '1', subject, contexts, facing, scales, recorder: 'AB', date: day(2 + Math.floor(i * 9 / PH.length)) }));
const DR = [[1, 'Section', '1:10', '1', '1003, 1004, 1005, 1006', 'S-facing section of slot 1', [93.5, 84.25], [96.5, 84.25]],
  [2, 'Section', '1:10', '1', '1007, 1008, 1009', 'W-facing section of slot 2', [109.25, 53.6], [109.25, 56.4]],
  [3, 'Section', '1:10', '2', '1010, 1011, 1012', 'Long section of the terminus', [137.5, 55], [141.3, 55]],
  [4, 'Section', '1:10', '2', '1017, 1018, 1019, 1020', 'S-facing section of storage pit', [131.1, 90], [132.9, 90]],
  [5, 'Plan', '1:10', '3', '1035, 1036, 1037', 'Plan of burial', [100, 92.6], [102, 93.4]],
  [6, 'Section', '1:10', '3', '1042, 1043, 1044', 'N-facing section of ditch 113', [31.2, 20.1], [33.4, 20.1]],
  [7, 'Section', '1:10', '3', '1013, 1014', 'N-facing section of the ring gully', [103.6, 81.6], [104.4, 81.6]]];
const SH = [[1, 'Sections, enclosure ditch slots 1 and 2', 1], [2, 'Sections, terminus and storage pit', 3], [3, 'Burial plan; sections of ditch 113 and the ring gully', 5]];
const DRI = { 1: '1', 2: '2', 3: '3', 4: '6', 5: '14', 6: '17', 7: '4' }; // the intervention each drawing is of
for (const [n, description, d] of SH) rec('sheet', n, { sheetSize: 'A3', description, recorder: 'CD', date: day(2 + d) });
for (const [n, t, scale, sheet, contexts, description] of DR) rec('drawing', n, { drawingType: t, scale, sheet, intervention: DRI[n], contexts, description, recorder: 'CD', date: day(2 + n) });
rec('trench', 1, { trenchType: 'Evaluation trench', purpose: 'Linear anomaly on the geophysics', length: 30, width: 2, area: 60, depthMax: 1.4, orientation: 'E–W',
  topsoilDepth: 0.3, subsoilDepth: 0.25, levelTop: GL(35, 111), levelNatural: NAT(35, 111), natural: 'Yellowish orange sand and gravel', machine: '13 t 360°, 1.8 m ditching bucket',
  dateOpened: day(1), archaeologyPresent: 'Yes', archaeologyRecorded: 'Yes', backfilled: 'Yes', description: 'Furrow, land drain and boundary ditch 113.', notes: '', recorder: 'CD', date: day(10) });
rec('trench', 2, { trenchType: 'Evaluation trench', purpose: 'Blank area on the geophysics', length: 30, width: 2, area: 60, depthMax: 1.5, orientation: 'E–W',
  topsoilDepth: 0.3, subsoilDepth: 0.25, levelTop: GL(35, 21), levelNatural: NAT(35, 21), natural: 'Yellowish orange sand and gravel', machine: '13 t 360°, 1.8 m ditching bucket',
  dateOpened: day(1), archaeologyPresent: 'Yes', archaeologyRecorded: 'Yes', backfilled: 'No', description: 'Boundary ditch 113, a pit and colluvium at the west end.', notes: '', recorder: 'AB', date: day(11) });
rec('trench', 3, { trenchType: 'Open area', purpose: 'Enclosure seen on the geophysics', length: 60, width: 60, area: 3600, depthMax: 1.7, orientation: 'N–S',
  topsoilDepth: 0.3, subsoilDepth: 0.25, levelTop: GL(120, 70), levelNatural: NAT(120, 70), natural: 'Yellowish orange sand and gravel', machine: '21 t 360°, 2 m ditching bucket',
  dateOpened: day(1), archaeologyPresent: 'Yes', archaeologyRecorded: 'Yes', backfilled: 'No',
  description: 'Late Iron Age to Roman enclosure with a roundhouse, pits, a four-post structure and one burial.', notes: 'Area 1 (west) signed off; Area 2 (east) still being dug.', recorder: 'AB', date: day(9) });
[[2, 'AB', 'Overcast', 'Good', 'Stripping of the open area finished. Enclosure ditch, ring gully and pits all visible. Started slot 1 on the west arm of the ditch.', 'County archaeologist (monitoring visit)'],
 [6, 'CD', 'Showers', 'Wet', 'Storage pit half-sectioned: charred grain at the base, sampled (S3, S4). Pit [1023] clearly cuts the ditch.', ''],
 [9, 'EF', 'Sunny', 'Good', 'Burial [1036] exposed, recorded and lifted under licence. Hearth sampled for archaeomagnetic dating.', 'Client project manager'],
 [11, 'AB', 'Dry', 'Good', 'Trenches 1 and 2 finished. Area 1 signed off by the county archaeologist. Area 2 continues.', '']].forEach(([d, who, weather, ground, notes, visitors]) =>
  rec('diary', d, { recorder: who, date: day(d), time: '16:30', site: NAME, area: '', notes, weather, ground, visitors, healthSafety: 'Toolbox talk on working near the open ditch slots.', delays: d === 6 ? '2 h lost to heavy rain' : '', followUp: d === 9 }));
rec('note', 1, { title: 'Questions for the post-ex team', recorder: 'AB', date: day(9), time: '12:10',
  notes: 'Is the ring gully earlier than the enclosure? No direct relationship seen. Radiocarbon on S4 (pit 1017) and the archaeomag on the hearth should help.\nCheck whether ditch 113 lines up with the enclosure\'s south arm.' });

// Matrix check (no loops or missing contexts)
const issues = checkMatrix(Object.values(byNo));
const nCtx = Object.keys(byNo).length, nInt = records.filter((r) => r.type === 'intervention').length;

// ---------------------------------------------------------------- SQL
const DROP = ['id', 'projectId', 'type', 'number', 'createdBy', 'updatedBy'];
const lean = (o) => Object.fromEntries(Object.entries(o).filter(([k, v]) => !DROP.includes(k) && (k === 'relationships' || !(v === '' || v == null || (Array.isArray(v) && !v.length)))));
const q = (o) => `'${JSON.stringify(lean(o)).replace(/'/g, "''")}'::jsonb`;
const s = (v) => (v == null || v === '' ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const T = (d) => `'${d} 10:00:00'`;
const sql = [];
sql.push(`-- OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
-- demo-excavation.sql: a DEMO excavation (made-up data) to try the app, the web map and QGIS.
-- Site code ${SITE}: a Late Iron Age to Roman farmstead on a river terrace.
--   3 trenches (1 and 2 evaluation trenches; 3 an open area in two areas), ${nInt} interventions,
--   ${nCtx} contexts (1000–1049) with a full matrix, ${SF.length} small finds, ${BULK.length} bulk finds,
--   ${SMP.length} samples, ${PH.length} photos, ${DR.length} drawings on ${SH.length} sheets, a site diary and a note.
--   Shapes in every excavation survey layer: site boundary, trenches, limits of excavation, site plan,
--   excavated slots, levels, small finds, bulk finds, samples, drawing points, context labels, ground
--   control points, breaks of slope, plan and section digitising, and a watching brief area.
--   Trench and area numbers are left empty on the records: the database fills them in from the map.
--   Left for "To finish": layer 1049 has no Munsell; posthole fill 1032 has no interpretation.
-- Safe to re-run: it resets the demo to this state. Run after the other supabase/*.sql files.
-- To remove the demo: run the gis "delete" lines below, then
--   update public.fw_projects set deleted = true, updated_at = now() where id = '${PID}';
--   update public.fw_records set deleted = true, updated_at = now() where project_id = '${PID}';
begin;
-- Short helpers for this script only (gone when the session ends)
create function pg_temp.g(w text) returns extensions.geometry language sql as $$ select extensions.st_geomfromtext(w, 27700) $$;
create function pg_temp.p(w text) returns extensions.geometry language sql as $$ select extensions.st_force4d(extensions.st_geomfromtext(w, 27700)) $$;
create function pg_temp.b(w text, r float8, cap text) returns extensions.geometry language sql as
  $$ select extensions.st_buffer(extensions.st_geomfromtext(w, 27700), r, 'endcap=' || cap || ' join=round') $$;
create function pg_temp.c(a extensions.geometry, b extensions.geometry) returns extensions.geometry language sql as
  $$ select extensions.st_force4d(extensions.st_geometryn(extensions.st_collectionextract(extensions.st_intersection(a, b), 3), 1)) $$;
create function pg_temp.z(x float8, y float8, z float8) returns extensions.geometry language sql as
  $$ select extensions.st_force4d(extensions.st_setsrid(extensions.st_makepoint(x, y, z), 27700)) $$;
create function pg_temp.xy(x float8, y float8) returns extensions.geometry language sql as
  $$ select extensions.st_setsrid(extensions.st_makepoint(x, y), 27700) $$;
create function pg_temp.m(g extensions.geometry) returns extensions.geometry language sql as $$ select extensions.st_multi(g) $$;
`);
const LAYERS = ['site_plan', 'excavated_slots', 'levels', 'small_finds', 'bulk_finds', 'enviro_samples', 'drawing_points', 'context_labels', 'ground_control_points',
  'break_of_slope', 'hachures', 'plan_digitisation_template', 'section_drawing_template', 'watching_brief_area_monitored', 'limit_of_excavation', 'trench_location', 'site_boundary'];
for (const l of LAYERS) sql.push(`delete from gis.${l} where site_code = '${SITE}';\n`);
sql.push(`delete from public.fw_records where project_id = '${PID}';\n`);
const proj = { id: PID, name: NAME, siteCode: SITE, projectType: 'Excavation', client: 'Demo data (made up)', supervisor: 'Demo', startDate: day(1),
  ngr: `${E0 + 100}E, ${N0 + 70}N`, her: '', archive: '', licence: '', oasisId: '', accession: '', rightsHolder: '', lookWidth: '',
  naturalContext: '1002', subsoilContext: '1001', topsoilContext: '1000', createdBy: 'demo', updatedBy: 'demo' };
const stamp = `jsonb_build_object('updated', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))`;
sql.push(`insert into public.fw_projects (id, site_code, name, data, deleted, updated_at, updated_by)
values ('${PID}', '${SITE}', ${s(NAME)}, '${JSON.stringify(proj).replace(/'/g, "''")}'::jsonb || ${stamp}, false, now(), 'demo')
on conflict (id) do update set site_code = excluded.site_code, name = excluded.name, data = excluded.data, deleted = false, updated_at = now(), updated_by = 'demo';
insert into public.fw_records (id, project_id, type, number, data, deleted, updated_at, updated_by)
select v.id, v.pid, v.type, v.num, v.data || jsonb_build_object('id', v.id, 'projectId', v.pid, 'type', v.type, 'number', v.num::int,
  'createdBy', 'demo', 'updatedBy', 'demo') || ${stamp}, false, now(), 'demo'
from (values
${records.map((r) => `  ('${r.id}', '${PID}', '${r.type}', '${r.number}', ${q(r)})`).join(',\n')}
) v(id, pid, type, num, data)
on conflict (id) do update set data = excluded.data, number = excluded.number, deleted = false, updated_at = now(), updated_by = 'demo';
`);
const ins = (table, cols, rows) => sql.push(`insert into gis.${table} (site_code, ${cols}) values\n${rows.map((r) => `  ('${SITE}', ${r.join(', ')})`).join(',\n')};\n`);
const RTK = "'GNSS RTK'";
// Site boundary first, so every other shape takes its site code from it
sql.push(`insert into gis.site_boundary (site_code, site_name, notes, geom) values ('${SITE}', ${s(NAME)}, 'Demo data', pg_temp.m(${g(env(0, 0, 200, 150))}));\n`);
ins('trench_location', 'trench_no, archaeology_present, archaeology_recorded, backfilled, notes, survey_date, survey_method, status, geom', [
  [`'1'`, `'Yes'`, `'Yes'`, `'Yes'`, `'Evaluation trench'`, T(day(1)), RTK, `'Backfilled'`, P(env(...TR[1]))],
  [`'2'`, `'Yes'`, `'Yes'`, `'No'`, `'Evaluation trench'`, T(day(1)), RTK, `'Recorded'`, P(env(...TR[2]))],
  [`'3'`, `'Yes'`, `'Yes'`, `'No'`, `'Open area'`, T(day(1)), RTK, `'Open'`, P(env(...TR[3]))]]);
ins('limit_of_excavation', 'area_no, area_m2, survey_date, survey_method, status, geom', [
  [`'1'`, 1800, T(day(2)), RTK, `'Signed off'`, P(env(90, 40, 120, 100))],
  [`'2'`, 1800, T(day(2)), RTK, `'Excavated'`, P(env(120, 40, 150, 100))]]);
ins('watching_brief_area_monitored', 'survey_date, archaeology_present, survey_method, geom', [[T(day(1)), `'No'`, RTK, g(env(150, 60, 200, 66))]]);
// Site plan: one shape per feature (cut number on single-intervention features)
const CIRC = { 102: circle(132, 90, 0.8), 103: circle(105, 68, 0.5, 0.45), 104: circle(95.8, 64, 0.6), 105: circle(135, 68, 0.2), 106: circle(137.5, 68, 0.2),
  107: circle(135, 70.5, 0.2), 108: circle(137.5, 70.5, 0.2), 109: circle(110, 82, 0.5, 0.4), 114: circle(45, 21, 0.6, 0.55) };
const SHAPE = { 100: clip(DITCH100, trench(3)), 101: `extensions.st_force4d(${GULLY})`, 110: P(env(100.05, 92.675, 101.95, 93.325)), 111: clip(FURROW, trench(1)),
  112: clip(DRAIN, trench(1)), 113: clip(DITCH113, `extensions.st_union(${trench(1)}, ${trench(2)})`) };
const featureRows = [];
const seen = new Set();
for (const [n, feature, mon, , tr, , , , date] of INTS) {
  if (!feature || seen.has(feature)) continue; seen.add(feature);
  const cuts = INTS.filter((i) => i[1] === feature).map((i) => i[11].no);
  if (feature === '113') { // two separate pieces: one row per trench
    featureRows.push([`'Ditch'`, `'Roman'`, `'113'`, `'1042'`, T(day(date)), RTK, clip(DITCH113, trench(2))]);
    featureRows.push([`'Ditch'`, `'Roman'`, `'113'`, `'1045'`, T(day(date)), RTK, clip(DITCH113, trench(1))]);
    continue;
  }
  const phase = { 100: 'Late Iron Age', 101: 'Iron Age', 102: 'Iron Age', 104: 'Roman', 105: 'Iron Age', 106: 'Iron Age', 107: 'Iron Age', 108: 'Iron Age',
    109: 'Iron Age', 110: 'Roman', 111: 'Medieval', 112: 'Modern' }[feature] || '';
  featureRows.push([`'${PLAN[mon]}'`, s(phase), `'${feature}'`, cuts.length === 1 ? `'${cuts[0]}'` : 'null', T(day(date)), RTK, SHAPE[feature] || P(CIRC[feature])]);
}
featureRows.push([`'Geology'`, 'null', 'null', `'1049'`, T(day(11)), RTK, P(env(20, 20, 27, 22))]); // the colluvium's extent
ins('site_plan', 'plan_type, phase, feature_no, context_no, survey_date, survey_method, geom', featureRows);
// Excavated slots: one per intervention
const SLOT = {
  1: clip(DITCH100, g(env(93, 84.25, 97, 85.75))), 2: clip(DITCH100, g(env(109.25, 53, 110.75, 57))), 3: clip(DITCH100, g(env(137.5, 53, 142, 57))),
  4: clip(GULLY, g(env(103.4, 81.4, 104.6, 82.6))), 5: clip(GULLY, g(env(114.2, 84.6, 115.6, 86.3))),
  6: clip(g(CIRC[102]), g(env(130, 88, 132, 92))), 7: clip(g(CIRC[103]), g(env(104, 67, 105, 69))), 8: clip(g(CIRC[104]), g(env(94, 62, 95.8, 66))),
  9: clip(g(CIRC[105]), g(env(134, 67, 135, 69))), 10: clip(g(CIRC[106]), g(env(136, 67, 137.5, 69))), 11: clip(g(CIRC[107]), g(env(134, 69, 135, 72))),
  12: clip(g(CIRC[108]), g(env(136, 69, 137.5, 72))), 13: clip(g(CIRC[109]), g(env(109, 81, 110, 83))), 14: P(env(100.05, 92.675, 101.95, 93.325)),
  15: clip(FURROW, g(env(20, 110, 50, 111))), 16: clip(DRAIN, trench(1)), 17: clip(DITCH113, g(env(30, 20, 35, 21.5))), 18: clip(DITCH113, g(env(40, 110, 44, 111.5))),
  19: clip(g(CIRC[114]), g(env(44, 20, 45, 22))), 20: P(env(23, 20.25, 24.5, 21.75)) };
ins('excavated_slots', 'intervention_no, context_no, excavated_date, survey_method, geom',
  INTS.map(([n, , , , , , , , date, , , c, fills]) => [`'${n}'`, `'${c ? c.no : fills[0].no}'`, `'${day(date)}'`, RTK, SLOT[n]]));
// Levels: ground surface, top of natural on a 10 m grid, base of each cut, top of each top fill
const lv = [];
const L = (x, y, z0, type, ctx = null, d = 2) => { const z = +z0.toFixed(2); lv.push([X(x), Y(y), z, `'${type}'`, s(ctx), T(day(d)), RTK, pt4(x, y, z)]); };
for (const [x, y] of [[22, 111], [48, 111], [22, 21], [48, 21], [92, 42], [148, 42], [92, 98], [148, 98], [120, 70]]) L(x, y, GL(x, y), 'Ground surface', null, 1);
for (let x = 95; x <= 145; x += 10) for (let y = 45; y <= 95; y += 10) L(x, y, NAT(x, y), 'Top of natural', null, 1);
for (const x of [25, 35, 45]) { L(x, 110.6, NAT(x, 110.6), 'Top of natural', null, 1); L(x, 21.4, NAT(x, 21.4), 'Top of natural', null, 1); }
for (const [n, , , , , , , [x, y], date, , , c, fills] of INTS) {
  const top = fills[fills.length - 1].no;
  if (c) L(x, y, +(NAT(x, y) - c.depth).toFixed(2), 'Base of cut', c.no, date);
  L(x + 0.3, y + 0.2, NAT(x, y) - (n === 8 ? 0 : 0.02), 'Top of context', top, date);
}
ins('levels', 'easting, northing, height, level_type, context_no, survey_date, survey_method, geom', lv.map(([e, n, z, ...r]) => [e, n, z, ...r]));
// Small finds (surveyed in)
const zIn = (no, x, y) => { const c = byNo[no]; const i = INTS.find((k) => k[0] === +c.intervention); const cutD = i?.[11]?.depth || 0.3; return +(NAT(x, y) - cutD / 2).toFixed(2); };
ins('small_finds', 'find_no, context_no, finds_type, easting, northing, height, survey_date, survey_method, geom',
  SF.map(([n, c, , , , , ft, [x, y]]) => [`'SF${n}'`, `'${c}'`, `'${ft}'`, X(x), Y(y), zIn(c, x, y), T(byNo[c].date), RTK, pt4(x, y, zIn(c, x, y))]));
// Bulk finds and samples are placed by their context, so only some have survey points (older QField habit)
const atInt = (c) => INTS.find((k) => k[0] === +byNo[c].intervention)[7];
ins('bulk_finds', 'context_no, bag_count, finds_type, easting, northing, height, survey_date, survey_method, geom',
  [[1005, 'Pottery'], [1012, 'Animal bone'], [1020, 'Burnt flint'], [1024, 'Shell'], [1044, 'Pottery']].map(([c, ft], i) => {
    const [x, y] = atInt(c); const z = zIn(c, x, y);
    return [`'${c}'`, `'1'`, `'${ft}'`, X(x + 0.2 * i), Y(y - 0.2), z, T(byNo[c].date), RTK, pt4(x + 0.2 * i, y - 0.2, z)]; }));
ins('enviro_samples', 'sample_no, context_no, sample_type, bucket_count, easting, northing, height, survey_date, survey_method, geom',
  [[3, 1018, 'Bulk', '3'], [4, 1018, 'Dating/Spot', '1'], [7, 1003, 'Monolith', '1']].map(([n, c, t, b]) => {
    const [x, y] = atInt(c); const z = zIn(c, x, y);
    return [`'S${n}'`, `'${c}'`, `'${t}'`, `'${b}'`, X(x - 0.3), Y(y + 0.1 * n), z, T(byNo[c].date), RTK, pt4(x - 0.3, y + 0.1 * n, z)]; }));
// Drawing points: the two ends of each section line / plan datum ("drawing.point")
const dp = [];
for (const [n, t, , sheet, , , a, b] of DR) [a, b].forEach(([x, y], i) => { const z = +(GL(x, y) - 0.6).toFixed(2);
  dp.push([`'${n}.${i + 1}'`, `'${sheet}'`, `'${t}'`, X(x), Y(y), z, T(day(2 + n)), RTK, pt4(x, y, z)]); });
ins('drawing_points', 'drawing_no, sheet_no, drawing_type, easting, northing, height, survey_date, survey_method, geom', dp);
// Context labels: one per fill / layer, at its intervention
const lab = [];
for (const [n, , , , , , , [x, y], , , , c, fills] of INTS) fills.forEach((f, i) => lab.push([`'${f.no}'`, 'null', pt2(x + 0.5 + i * 0.6, y + 0.6)]));
lab.push([`'1000'`, `'Topsoil'`, pt2(125, 45)], [`'1001'`, `'Subsoil'`, pt2(127, 45)], [`'1002'`, `'Natural'`, pt2(129, 45)]);
ins('context_labels', 'context_no, notes, geom', lab);
ins('ground_control_points', 'point_no, easting, northing, height, survey_date, survey_method, geom',
  [['GCP1', 5, 5], ['GCP2', 195, 5], ['GCP3', 195, 145], ['GCP4', 5, 145]].map(([p, x, y]) => [`'${p}'`, X(x), Y(y), GL(x, y), T(day(1)), RTK, pt4(x, y, GL(x, y))]));
// Breaks of slope round the ditch terminus (top and base)
const bos = (r, z, type) => { const p = []; for (let a = -90; a <= 90; a += 15) { const t = (a * Math.PI) / 180;
  p.push(`${X(140 + r * Math.cos(t))} ${Y(55 + r * Math.sin(t))} ${z} 0`); } return [`'${type}'`, T(day(4)), RTK, g(`LINESTRING ZM(${p.join(',')})`)]; };
ins('break_of_slope', 'slope_type, survey_date, survey_method, geom', [bos(1.2, NAT(140, 55), 'Top of Slope'), bos(0.5, +(NAT(140, 55) - 0.9).toFixed(2), 'Base of Slope')]);
// Hachures (js/hachures.js): a row round pit 102's edge (drawn clockwise, so they point in), and pit 104's drawn one by one
const rim = (cx, cy, r, n, r1 = r) => [...Array(n)].map((_, i) => { const a = (-2 * Math.PI * i) / n, at = (d) => [cx + d * Math.cos(a), cy + d * Math.sin(a)]; return [at(r), at(r1)]; });
const loop = rim(132, 90, 0.8, 24).map(([p]) => p);
ins('hachures', 'hachure_type, length_m, date_added, geom', [
  ["'Row: moderate slope'", 0.35, `'${day(6)}'`, g(line(...loop, loop[0]))],
  ...rim(95.8, 64, 0.6, 14, 0.3).map((p) => ["'Single hachure'", 'null', `'${day(7)}'`, g(line(...p))])]);
// Plan digitising: the burial plan (drawing 5) traced in QGIS
ins('plan_digitisation_template', 'line_type, last_user, geom', [
  [`'Excavated Cut'`, `'demo'`, multi([[100.05, 92.675], [101.95, 92.675], [101.95, 93.325], [100.05, 93.325], [100.05, 92.675]])],
  [`'Hachures'`, `'demo'`, multi([[100.1, 92.7], [100.2, 92.8]], [[100.5, 92.7], [100.6, 92.8]], [[100.9, 92.7], [101.0, 92.8]], [[101.3, 92.7], [101.4, 92.8]])],
  [`'Section Line'`, `'demo'`, multi([[100, 93.4], [102, 93.4]])],
  [`'Stone'`, `'demo'`, multi([[101.6, 93.1], [101.7, 93.2], [101.8, 93.1], [101.7, 93.0], [101.6, 93.1]])]]);
// Section digitising: drawing 1 (slot 1) drawn at 1:1 in a blank corner of the site, 1 m = 1 m
const S0 = [160, 120];
const sp = (pts) => pts.map(([x, y]) => [S0[0] + x, S0[1] + y]);
ins('section_drawing_template', 'line_type, last_user, cut_label, fill_label, drawing_info, scale, height, geom', [
  [`'Top of Section'`, `'demo'`, 'null', 'null', `'Drawing 1, slot 1, S-facing'`, `'1:10'`, `'${(NAT(95, 85) + 0.55).toFixed(2)}'`, multi(sp([[0, 1.6], [4, 1.6]]))],
  [`'Excavated Cut'`, `'demo'`, `'1003'`, 'null', 'null', `'1:10'`, 'null', multi(sp([[0.8, 1.05], [1.4, 0.5], [1.8, 0], [2.2, 0], [2.6, 0.5], [3.2, 1.05]]))],
  [`'Deposit Interface'`, `'demo'`, 'null', `'1004'`, 'null', `'1:10'`, 'null', multi(sp([[1.2, 0.6], [1.6, 0.25], [2.4, 0.25], [2.8, 0.6]]))],
  [`'Deposit Interface'`, `'demo'`, 'null', `'1005'`, 'null', `'1:10'`, 'null', multi(sp([[1.0, 0.8], [1.5, 0.7], [2.5, 0.7], [3.0, 0.8]]))],
  [`'Deposit Interface'`, `'demo'`, 'null', `'1006'`, 'null', `'1:10'`, 'null', multi(sp([[0.8, 1.05], [3.2, 1.05]]))],
  [`'Edge of Section'`, `'demo'`, 'null', 'null', 'null', `'1:10'`, 'null', multi(sp([[0, 0], [0, 1.6]]), sp([[4, 0], [4, 1.6]]))],
  [`'Section Line'`, `'demo'`, 'null', 'null', 'null', `'1:10'`, 'null', multi(sp([[0, 1.3], [4, 1.3]]))]]);
sql.push(`select gis.fw_fill_places('${SITE}');\nselect gis.fw_assign_level_contexts('${SITE}');\ncommit;\n`);
writeFileSync(new URL('../supabase/demo-excavation.sql', import.meta.url), sql.join(''));
console.log({ records: records.length, contexts: nCtx, interventions: nInt, matrixIssues: JSON.stringify(issues).slice(0, 600) });
