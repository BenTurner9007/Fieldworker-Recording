// OpenTrowel · Copyright (C) 2026 Ben Turner · SPDX-License-Identifier: GPL-3.0-or-later (see LICENSE)
// The ⓘ button beside each field on the phone forms: short prompts on how to fill it in.
//
// To change the wording, edit the lists below. Each entry is
//   key: ['What to put here, in a sentence', 'prompt', 'prompt'…]
// COMMON covers fields that mean the same on every form. BY_TYPE is for one register and wins
// over COMMON. An entry can be a function of the record as it stands on the form, so the
// prompts can follow the context type. A field with no entry (custom forms) shows its own
// hint, and what its kind of box takes.
// Special keys: _number (the record's number), _strat (the stratigraphy panel).

const YESNO = (what, ...more) => [what, ...more, 'No: say what was done about it further down the form.', 'N/A: only if it really doesn’t apply today.'];

const COMMON = {
  _number: ['The record’s own number. The app gives you the next free one.', 'Never use a number twice.'],
  recorder: ['Who made this record, so questions can go back to the right person.', 'Use the same initials or name every time.'],
  date: ['The day the work was done, not the day it was typed up.'],
  time: ['When it happened, to the nearest few minutes. 24-hour clock.'],
  notes: ['Anything useful that has no box of its own.', 'Doubts, problems, and links to other records.', 'Write it so someone who wasn’t there can follow it.'],
  orientation: ['The direction of the long axis, as two compass points.', 'e.g. N–S, NE–SW, ENE–WSW.', 'Leave empty if it is round.'],
  length: ['The longest side, in metres, e.g. 1.25.', 'Measure what you can see. If it runs beyond the edge of excavation, say so in the description.'],
  width: ['Across the long axis at the widest point, in metres.'],
  location: ['The phone’s GPS position.', 'Stand on the spot with a clear view of the sky.', 'Wait for the ± figure to stop falling, then hold the position.'],
  levelZ: ['Height above Ordnance Datum, in metres.', 'Usually comes from the survey: leave it empty if it will be surveyed.'],
  count: ['How many pieces are in the bag.', 'Count fresh breaks that join as one.'],
  period: ['Your best guess on site. The specialist will check it.', 'Pick from the list as you type.', 'Not sure? Use a broad period, or leave it empty.'],
  bagged: ['Tick once it is in a bag with the label written.', 'The label needs site code, context and find or sample number.'],
  description: ['Say what you can see, in plain words.', 'Size, shape, colour, condition.', 'Keep what you think it means for the interpretation.'],
  contexts: ['Every context you can see in it, separated by commas.', 'Tap them in the list below, or type the numbers.'],
  intervention: ['The number of the slot or section it belongs to.', 'Leave it empty if it isn’t in one.'],
  survey: ['Which survey or pass this belongs to, if the field is being walked more than once.'],
  walkId: ['The walk this find was picked up on. The app fills it in while a walk is running.'],
  weather: ['The weather for most of the time you were working.'],
  sketch: ['A quick drawing with your finger or a pen. It doesn’t need to be to scale.', 'Add a north arrow and label what matters.'],
  stage: ['Where the item is now.'],
};

// Contexts: what to look for depends on what kind of context it is
const contextDescription = (r) => ({
  Cut: ['Describe the shape from the top down.', 'Shape in plan, corners, sides, base.', 'Is it the full extent, or does it run under the section?', 'Is it cut or truncated by anything?', 'How clear were the edges?'],
  Fill: ['Describe the deposit in the ground.', 'Is it the same all through, or are there lenses and tip lines?', 'How clear is the boundary with the fill below?', 'Where in the cut does it sit: base, edge, top?', 'Finds, charcoal, burning, roots or animal holes?'],
  Masonry: ['Describe how it was built.', 'Size and shape of the stones or bricks, and any tooling.', 'Faces, courses and core. How many courses survive?', 'Any openings, repairs, reused pieces or butt joints?'],
  Timber: ['Describe the piece and how it sits.', 'Upright or lying flat? Post, plank, stake?', 'Joints, pegs, tool marks, bark edge.', 'Keep it wet and covered. Ask about sampling before lifting.'],
  Skeleton: ['Describe how the body lies and what is missing.', 'Disturbed or cut by anything?', 'Grave goods, and exactly where they lay.', 'Don’t lift any bone until the supervisor confirms the licence is in place.'],
}[r.contextType] || ['Describe the deposit in the ground.', 'Extent, and how thick it is across the area.', 'Is it the same all through?', 'How clear are its edges and its base?', 'Finds, charcoal, burning, roots or animal holes?']);

const contextInterpretation = (r) => ({
  Cut: ['What was it dug for?', 'e.g. enclosure ditch, storage pit, posthole.', 'Not sure? Say so: “pit, function unknown”.'],
  Fill: ['How did it get there?', 'e.g. primary silting, deliberate backfill, dump of hearth waste.', 'Not sure? Say so.'],
  Masonry: ['What was it part of?', 'e.g. north wall of building 2, well lining.', 'Not sure? Say so.'],
  Skeleton: ['What kind of burial is it?', 'e.g. single inhumation in a grave, redeposited bone.', 'Not sure? Say so.'],
}[r.contextType] || ['What is it, and how did it form?', 'e.g. buried soil, demolition spread, colluvium.', 'Not sure? Say so.']);

const BY_TYPE = {
  trench: {
    _number: ['The trench number from the WSI or trench plan.', 'It must match the number the surveyor uses.'],
    trenchType: ['What kind of excavation area it is, as named in the WSI.'],
    purpose: ['Why the trench is here.', 'e.g. to test a geophysical anomaly, or a blank area.', 'The WSI trench table usually says.'],
    length: ['Length as dug, in metres. It may differ from the plan.'],
    width: ['Width at the base as dug, in metres.'],
    area: ['Area as dug, in square metres. For a plain trench, length × width.'],
    depthMax: ['The deepest point below the ground surface, in metres.', 'Over 1.2 m? Stop and check the support or stepping first.'],
    topsoilDepth: ['Thickness of the topsoil, in metres, e.g. 0.30.', 'If it varies, give the usual figure here and the range in the description.'],
    subsoilDepth: ['Thickness of the subsoil only, in metres. Don’t include the topsoil.', 'No subsoil? Put 0.'],
    levelTop: ['Height of the ground surface before digging, in m OD.', 'From the GPS or level.'],
    levelNatural: ['Height of the top of the natural, in m OD.', 'If it slopes, use one end and give the other in the description.'],
    natural: ['The undisturbed geology at the base.', 'Colour and make-up, e.g. orange-brown sandy clay with gravel patches.'],
    machine: ['The machine size and bucket used.', 'Archaeological stripping needs a toothless ditching bucket.'],
    dateOpened: ['The day machining started.'],
    archaeologyPresent: ['Were any features, deposits or finds seen?', 'Unsure: a possible feature that hasn’t been tested yet.'],
    archaeologyRecorded: ['Yes once everything is planned, drawn, photographed and written up.'],
    backfilled: ['Yes once it is filled in.', 'Check the recording is finished and backfilling has been agreed first.'],
    description: ['Sum up the trench in a few sentences.', 'The layers, from the top down.', 'Features seen, and where.', 'Finds, truncation, modern disturbance.', 'If it was blank, say so.'],
    servicePlans: ['Have the utility plans been looked at for this trench?', 'Check this before any digging.'],
    catScan: ['Has the trench line been scanned with a cable locator?', 'Scan before digging, and again as you go down.', 'A clear scan doesn’t prove nothing is there.'],
    catBy: ['The trained person who did the scan.'],
    catDate: ['The day of the scan. Scan again if the ground or the plan has changed.'],
    catKit: ['Make, model and serial number of the locator.', 'Say if a signal generator (Genny) was used.'],
    servicesFound: ['What was found, where, and how deep.', 'How it is marked on the ground.', 'None found? Write “none found”.'],
  },
  context: {
    _number: ['One number for each single event: one cut, one fill, one layer.', 'The app gives you the next free number.', 'Never use a number twice.'],
    _strat: ['How this context relates to the ones it touches.', 'Read it as a sentence: “Context 1001 is ABOVE context 1000”.', 'Add only the contexts it directly touches.', 'A fill FILLS its cut. A later cut CUTS what it goes through.', 'Not certain? Mark it probable or possible.'],
    contextType: ['What kind of context it is. The rest of the form changes to suit.', 'Cut: a hole dug in the past.', 'Fill: what is inside a cut.', 'Layer or deposit: spread out, not in a cut.', 'Masonry, timber, skeleton: built or buried remains.'],
    testPit: ['The number of the test pit it was found in.'],
    trench: ['The trench it lies in.', 'Leave it empty if it has been surveyed: it’s filled in from the map.'],
    area: ['The excavation area it lies in, for open-area sites.', 'Leave it empty if it has been surveyed.'],
    feature: ['The number for the whole feature, e.g. a ditch dug in several slots.', 'It comes from the site plan.'],
    intervention: ['The slot or section you are digging.', 'Leave it empty if it isn’t in one.'],
    fillOf: ['The number of the cut this fill sits in.'],
    filledBy: ['Every fill in this cut, separated by commas.', 'Only numbers already given out.'],
    colour: ['Three parts: tone, shade, main colour.', 'e.g. mid greyish brown, dark reddish brown.', 'Look at a freshly cleaned, damp surface, out of direct sun.'],
    munsell: ['The code of the closest chip on the Munsell chart.', 'Hue, value/chroma, e.g. 10YR 4/3.', 'Use daylight and take off sunglasses.', 'Say if the soil was moist or dry.'],
    munsell2: ['Only if there is a clear second colour, such as mottling or iron staining.'],
    composition: ['Rub a damp bit between your fingers.', 'Gritty: sand. Silky, like flour: silt. Sticky, and rolls into a sausage: clay.', 'The last word is the main part: sandy silt is mostly silt.'],
    compaction: ['How it feels when you trowel it.', 'Loose: falls apart. Friable: crumbles easily.', 'Compact, firm, hard: takes more and more effort.', 'Plastic: moulds in your fingers.'],
    inclusions: ['Things in the soil that aren’t soil. Give each one four parts.', 'How much: rare, occasional, moderate, frequent.', 'Size: usual range in mm.', 'Shape: angular, sub-angular, rounded.', 'What: flint, chalk, charcoal, CBM.'],
    shapePlan: ['The outline seen from above, before digging.', 'e.g. circular, oval, sub-rectangular, linear, curvilinear, irregular.', 'Only part of it seen? Say so in the description.'],
    sides: ['How steep they are, and their shape.', 'Steepness: vertical, steep, moderate, gentle.', 'Shape: straight, concave, convex, stepped, undercut.', 'If the two sides differ, give both with their compass side.'],
    base: ['The shape of the bottom.', 'e.g. flat, rounded, pointed, V-shaped, uneven.', 'Not reached? Write “not reached”.'],
    breakTop: ['How the ground surface turns into the side.', 'Sharp, gradual, or barely visible.'],
    breakBase: ['How the side turns into the base.', 'Sharp, gradual, or barely visible.'],
    materials: ['What it is built from, most common first.', 'e.g. limestone, brick, reused Roman tile.'],
    bond: ['The pattern of the bricks or stones.', 'Brick: English, Flemish, stretcher, header.', 'Stone: random, coursed, herringbone, dry-stone.'],
    bonding: ['What holds it together.', 'Mortar: give its colour, hardness and what’s in it.', 'Clay, earth, or none (dry-stone).'],
    bodyPosition: ['How the body was laid.', 'Supine: on its back. Prone: face down.', 'Crouched: knees drawn right up. Flexed: knees bent.', 'Left and right are the skeleton’s own.'],
    headAt: ['Which end of the grave the head is at.', 'Head to the west, feet to the east: choose W.'],
    arms: ['Where each arm and hand lies.', 'Take the skeleton’s own left and right.', 'e.g. left by side, right hand over pelvis.'],
    legs: ['Extended, bent or crossed?', 'If crossed, which one is on top?', 'Take the skeleton’s own left and right.'],
    bonesPresent: ['Tap each part you can see on the skeleton picture.', 'Leave out what is missing or still buried.'],
    skelCompleteness: ['Roughly how much of the skeleton is there, before lifting.'],
    skelPreservation: ['How well the bone itself survives.', 'Excellent: hard, with a clean surface.', 'Very poor: crumbling, or only a stain.'],
    ageGroup: ['A rough estimate only. The specialist will decide.', 'Choose Unknown rather than guess.'],
    burialEvidence: ['Signs of a coffin or wrapping.', 'Nails, wood stain, fittings, shroud pins, bones held tightly together.', 'Record where each nail or pin lay before lifting.'],
    observations: ['Tick everything you can see. More than one is fine.', 'Nothing fits? Leave it empty.'],
    observationsOther: ['Anything you noticed that isn’t in the tick list.', 'Keep each one short, with semicolons between.'],
    length: ['Longest dimension in metres, e.g. 1.25.', 'Runs beyond the trench? Give the length you can see, and say so in the description.'],
    width: ['Widest point across it, in metres. For a round feature, the diameter.'],
    depth: ['Cut: how deep, from where it was first seen to the base.', 'Fill or layer: how thick, at the thickest point.', 'In metres, e.g. 0.35.'],
    description: contextDescription,
    interpretation: contextInterpretation,
    monumentType: ['The standard term for the feature, so sites can be compared.', 'Start typing and pick from the list.', 'Nothing fits? Leave it empty.'],
    confidence: ['How sure you are of the interpretation.', 'Certain: clear evidence.', 'Probable: the best fit.', 'Possible: one idea among others.'],
    confidenceBasis: ['What you saw that makes you think so.', 'e.g. clear edge in section; sealed by 1003.'],
    reflection: ['What could prove you wrong, or settle it?', 'e.g. a dated find from the lower fill, or the next slot.'],
    sketchPlan: ['The context from above. It doesn’t need to be to scale.', 'What is around it, with context numbers.', 'A north arrow.', 'A line where the section is.'],
    sketchSection: ['The section face. It doesn’t need to be to scale.', 'The cut and every fill, with context numbers.', 'Which way it faces, and the compass point at each end.'],
    excavationMethod: ['How it was dug, and how much of it.', 'Hand — slot: part of a linear feature.', 'Unexcavated: only planned.'],
    datingEvidence: ['What might date it.', 'e.g. Roman pottery, a coin, a radiocarbon sample, or its place in the sequence.', 'Say if the finds could have been disturbed.'],
    recorder: ['The initials of the person who dug and recorded it.'],
    notes: ['Anything with no box of its own.', 'Weather or light that made it hard to see.', 'What is left to do.'],
  },
  intervention: {
    _number: ['One number for each slot, section or quadrant you dig.', 'The app gives you the next free number.'],
    feature: ['The number of the feature this slot is dug through, from the site plan.'],
    monumentType: ['What kind of feature it goes through, e.g. Ditch.', 'Cutting two features? Add both, the main one first.'],
    interventionType: ['Why and how it was dug.', 'Profile slot: to see the shape and fills.', 'Relationship slot: only to see which feature is later.', 'Half-section or quadrant: for pits and other round features.'],
    trench: ['The trench or area it is in.', 'Leave it empty if it has been surveyed.'],
    percentExcavated: ['How much of the whole feature this slot dug, as a percentage.', 'e.g. a half-sectioned pit is 50.'],
    description: ['Where it is and what it showed.', 'Its size, and which way the section faces.', 'The contexts in it, from the top down.', 'Which feature cuts which, if you can tell.'],
  },
  find: {
    _number: ['One number for each small find.', 'The app gives you the next one. Write the same number on the bag.'],
    context: ['The context it came from. The most important thing on this form.', 'Not certain? Use the later (upper) context and say so in the description.'],
    material: ['What it is mainly made of.', 'Green corrosion: copper alloy. Orange-brown lumps: iron.', 'Don’t clean it to find out.'],
    objectType: ['What it is, in a word or two. Pick from the list if it’s there.', 'Not sure? “Object” or “fragment” is fine.'],
    count: ['How many pieces. A whole object is 1.'],
    description: ['Describe it so it could be picked out of a tray.', 'Size in mm, shape, condition.', 'Decoration, marks or lettering.', 'Exactly where it lay, if that matters.'],
  },
  bulk: {
    context: ['The context the bag came from. Never mix two contexts in one bag.'],
    intervention: ['The slot it came from. It’s taken from the context: to change it, change it there.'],
    material: ['One material to a bag and to an entry.', 'Human bone? Stop and tell the supervisor.'],
    weight: ['Total weight in grams, without the bag.', 'Usually done after washing and drying: leave it empty until then.'],
    bags: ['How many bags of this material from this context.'],
    description: ['Anything that stands out.', 'e.g. joining sherds, burnt bone, a rim or a stamp.'],
  },
  sample: {
    _number: ['One number for each sample, however many buckets it fills.', 'Write it on every bucket label.'],
    context: ['The one context it was taken from. Never mix contexts.'],
    sampleType: ['Bulk: buckets of soil for sieving and flotation.', 'Monolith or Kubiena: a tin pushed into the section.', 'Spot: a small amount from one place.', 'Radiocarbon, OSL, archaeomagnetic: for dating. OSL must not see light.'],
    purpose: ['The question it should answer.', 'e.g. charred plant remains, small bones, dating the primary fill.'],
    volume: ['Total litres across all the buckets.', 'Often 40 litres, or all of a smaller deposit. Check the WSI.'],
    containers: ['How many buckets or tubs. Number them 1/4, 2/4 and so on.'],
    percentOfDeposit: ['Roughly how much of the whole deposit you took, as a percentage.', 'All of it is 100.'],
    description: ['Where in the deposit it came from.', 'What you can see in it: charcoal, seeds, bone.', 'Any risk of contamination, such as roots or a wet section.'],
  },
  photo: {
    _number: ['The number on the camera’s screen, so the picture can be matched later.'],
    camera: ['Which camera, as each one has its own numbers.'],
    subject: ['What the photo shows, in one line.', 'e.g. N-facing section of pit [1003].'],
    facing: ['The way you were facing as you took it.', 'A south-facing section is photographed looking N.', 'Vertical: straight down.'],
    scales: ['The scales in the shot, e.g. 1 × 1 m.', 'Put them level, or upright, beside the subject.'],
  },
  sheet: {
    _number: ['The number written on the drawing sheet itself.'],
    sheetDrawings: ['Every drawing on this sheet, separated by commas.', 'A new number makes a new drawing record for you.'],
    sheetSize: ['The paper size of the sheet.'],
    description: ['What is on the sheet, in a line.', 'e.g. Sections, Trench 2.'],
  },
  drawing: {
    _number: ['The number written beside the drawing. The app gives you the next one.'],
    drawingType: ['Plan: from above. Section: a cut face with its layers.', 'Profile: only the outline of a cut.', 'Elevation: the face of a wall.'],
    scale: ['The scale it was drawn at.', 'Sections are usually 1:10, plans 1:20.'],
    sheet: ['The number of the sheet it is drawn on.'],
    description: ['What it shows, in one line.', 'For a section, say which way it faces.', 'e.g. SW-facing section of ditch [1005].'],
  },
  photomodel: {
    _number: ['The app gives you the next one.', 'Its control points are numbered from it: 1.1, 1.2, 1.3 on model 1.'],
    subject: ['What the model is of. Choose the closest.'],
    contexts: ['Every context you can see in the photos.', 'Pick them from the list below, or type the numbers.'],
    description: ['What it shows and when, in one line.', 'e.g. Pit [1003] fully excavated, looking from the south.'],
    gcps: ['One for each target on the ground. Use four or more, spread round the edges and at different heights.', 'Write the number on the target so it shows in the photos.', 'The surveyor uses the same number as the point no. The position then fills itself in here.'],
    scaleBars: ['What scales are in the photos, and how long they are.', 'They are a check on the size of the model.'],
    camera: ['What took the photos. Use one camera for the whole model.'],
    lighting: ['Overcast is best. Hard shadows make a model patchy.'],
    stage: ['Set it to Ready to process when all the photos and points are done.'],
  },
  fieldwalk: {
    findType: ['What it is. Choose the closest.', 'Not sure? Pick the general type and describe it.'],
    quantity: ['How many of the same thing at this spot. Usually 1.'],
    area: ['The field being walked.', 'Leave it empty if the survey areas are on the map.'],
    description: ['A few words to help the specialist.', 'Colour, fabric, burnt or patinated, fresh or worn.'],
  },
  detect: {
    findType: ['What it is. Choose the closest, and describe it below.'],
    material: ['The main metal. Don’t clean it to find out.'],
    quantity: ['How many at this spot. Usually 1.', 'Several together could be a hoard: stop digging and tell the supervisor.'],
    description: ['What you can see without cleaning it.', 'Shape, size in mm, decoration.', 'For a coin: ruler, denomination and mint, if clear.'],
    area: ['The field being surveyed.', 'Leave it empty if the survey areas are on the map.'],
    depth: ['Depth below the surface in centimetres, not metres.'],
    horizon: ['The soil it came from.', 'Below the ploughsoil? Stop and tell the supervisor before digging further.'],
    signal: ['What the detector showed before digging.', 'The number, and whether it was steady or broken.'],
    completeness: ['How much of the object is there.'],
    condition: ['The state it is in now.', 'Fresh damage counts as damaged by cultivation if the plough did it.'],
    kept: ['What you did with it after recording it.'],
    treasure: ['Tick if it might be Treasure, and tell the supervisor today.', 'e.g. gold or silver over 300 years old, coins found together, or a group of prehistoric metalwork.', 'By law it must be reported within 14 days.'],
    flo: ['Tick once the Finds Liaison Officer has been told.'],
    pasId: ['The number from the Portable Antiquities Scheme database, once it has one.'],
    recorder: ['The person who found it.'],
  },
  walk: {
    recorder: ['The person who walked it.'],
    startTime: ['Filled in when the walk was started.'],
    endTime: ['Filled in when the walk was finished.'],
    track: ['The route your phone logged. It can’t be changed here.'],
    detector: ['Make and model of the detector.'],
    coil: ['Size and shape of the search coil.'],
    settings: ['The settings that affect what you would find.', 'Mode, discrimination and sensitivity.'],
    notes: ['Anything that affected what was found.', 'Gaps in the route, weather, places that couldn’t be walked.'],
  },
  conditions: {
    area: ['The field these conditions apply to.'],
    surface: ['What the ground looks like now. Choose what covers most of the field.'],
    weathering: ['How much rain and frost have washed the surface since it was worked.', 'Well-weathered soil shows finds best.'],
    moisture: ['How the surface soil is now.'],
    light: ['How easy it is to see finds.', 'Bright overcast is usually best. Low sun throws shadows.'],
    visibility: ['Roughly how much bare soil you can see, out of 100.', 'Look straight down in a few places and take the average.'],
    interference: ['What was upsetting the detector, and where.', 'e.g. power lines, wire fences, other detectors.'],
    notes: ['Anything that would make finds easier or harder to spot.', 'Fill in a new entry if conditions change.'],
  },
  borehole: {
    _number: ['The number from the borehole plan. It must match the surveyor’s.'],
    method: ['The kit used to make the hole.'],
    transect: ['The line of boreholes this one belongs to, e.g. T1. Leave it empty if it isn’t on one.'],
    recorder: ['The person who described the core.'],
    groundLevel: ['Height of the ground at the hole, in m OD.', 'Leave it empty if it will be surveyed.'],
    diameter: ['Width of the auger head or core, in millimetres.'],
    finalDepth: ['The bottom of the hole, in metres below ground, e.g. 3.45.'],
    termination: ['Why you stopped. Refusal means it wouldn’t go any deeper.', 'This tells the reader if deeper deposits may exist.'],
    waterStrike: ['Depth where water first came in, in metres.', 'Dry hole? Leave it empty.'],
    waterRest: ['Depth to the water after 20 minutes, in metres. It often rises.'],
    log: ['One entry for each change of soil, from the top down.', 'Top and base depths in metres. Each unit starts where the last one ended.', 'Colour, make-up, inclusions.', 'Is the boundary sharp or gradual?', 'Use the same unit name for the same deposit in every hole.'],
    samples: ['One entry for each sample, with its depth in metres.', 'Spot sample: fill in the top depth only.', 'Mark the top end on the core or bag.'],
    notes: ['Anything that affects the log.', 'Lost or squashed core, smearing, a hole that was moved and why.'],
  },
  testpit: {
    _number: ['The test pit’s number from the plan, e.g. 3 for TP3.'],
    recorder: ['Everyone who dug and recorded it, as initials.'],
    location: ['Stand in the middle of the pit and wait for the ± figure to settle.', 'No GPS? Place it on the site plan.'],
    length: ['The pit’s length in metres. Often 1.'],
    width: ['The pit’s width in metres. Often 1.'],
    groundLevel: ['Height of the ground at the pit, in m OD, if you have it.'],
    finalDepth: ['How deep it was at the end, in centimetres.', 'Measure from the ground surface.'],
    stopped: ['Why you stopped.', 'Don’t go deeper than 1.2 m.'],
    sieving: ['How the spoil was checked for finds. It affects how pits compare.'],
    mesh: ['Size of the sieve holes in millimetres, e.g. 10.'],
    log: ['One row for each layer or spit, from the top down.', 'Depths in centimetres from the ground surface.', 'Same soil, next 10 cm? Add a spit.', 'The soil changed? Add a layer.', 'Count and weigh the finds for each row.'],
    backfilled: ['Tick once it is filled in, trodden down and the turf is back.'],
    notes: ['Anything else about the pit.', 'Garden features, services, what the owner told you.'],
  },
  note: {
    title: ['A few words, so you can find it again.'],
    notes: ['Jot it down however it comes. Short is fine.', 'What to check, who to ask, what to do next.'],
  },
  diary: {
    recorder: ['Your name.'],
    site: ['The site this entry is about.'],
    area: ['The trench or area you were in. Leave it empty for the whole site.'],
    notes: ['What happened today? Short points are fine.', 'What got done, and where.', 'What was found or worked out.', 'Decisions, and who made them.', 'Problems, and what is next.'],
    ground: ['What the ground was like to work on.'],
    visitors: ['Who came, from where, and when.', 'What was agreed or asked for.'],
    healthSafety: ['Anything unsafe, and what was done.', 'An accident or near miss needs its own incident form too.'],
    delays: ['What held work up, and for how long.', 'e.g. 2 h lost to rain.'],
    followUp: ['Tick if the project manager needs to act on this.', 'Say what you need from them in the notes.'],
    story: ['Tick if this would interest the public.', 'It goes in a web page with a map and photos, made in the office on the web map.', 'Your notes, names and visitors above are never published.'],
    storyTitle: ['A few words that make someone want to read on.', 'e.g. A Roman ditch comes to light.'],
    storyText: ['Write it as you’d tell a visitor at the fence. Two or three sentences is plenty.', 'What did you find? What might it mean? Why does it matter?', 'Leave out jargon, names, and anything the client wouldn’t want published.', 'Human remains, treasure or metalwork: check with the project manager first.'],
    storyChapter: ['Which part of the story this is. It shows as a small label above the heading.'],
    storyTrench: ['The map on the page moves to this trench.'],
    storyContext: ['The map on the page moves to this context, if it’s on the site plan.', 'Used instead of the trench if you fill in both.'],
    location: ['Only needed if there’s no trench or context to point at.', 'Stand where it happened and tap Take position.'],
    storyCaption: ['One line on what the photos show.'],
    storyPeople: ['Can anyone be recognised? Ask them first, and a parent or guardian for a child.', 'Photos stay out of the story until this says Yes.'],
    storyHold: ['The entry stays out of the story until this date.', 'Use it when publishing early could put the site at risk, e.g. from nighthawks.'],
  },
  staff: {
    site: ['The site this log is for.'],
    recorder: ['The supervisor in charge today.'],
    dayStart: ['When the site opened. People who came later have their own times below.'],
    dayEnd: ['When the site closed. People who left early have their own times below.'],
    breakMins: ['Total unpaid break in minutes. It’s taken off everyone’s hours.'],
    staff: ['Everyone who worked on site today.', 'Same team as last time? Tap Copy last attendance, then change what’s different.', 'Check each person’s times.'],
    visitors: ['Name, organisation, time in and time out.', 'Visitors need a site induction.'],
    briefing: ['What this morning’s talk was about.'],
    plant: ['Each machine on site, and who drove it.'],
    notes: ['Anything about today’s staffing: absences, lateness, agency staff.'],
    chkWelfare: YESNO('Go and look: toilet, hand washing, drinking water, somewhere to sit.'),
    chkFirstAid: YESNO('Is the kit full and in date, and is a first aider here today?'),
    chkFire: YESNO('Is the extinguisher there, charged and easy to reach?'),
    chkEmergency: YESNO('Could everyone find the assembly point and the nearest A&E?', 'Is there phone signal?'),
    chkEdges: YESNO('Walk round every open edge. Are the barriers and signs still up?'),
    chkSpoil: YESNO('Is spoil at least 1 m back from the edges, and not slipping?'),
    chkAccess: YESNO('Is there a ladder or steps, fixed and in good order, near where people work?'),
    chkSupport: YESNO('Are the sides stepped, sloped or supported?', 'Look again after rain or frost.'),
    chkServices: YESNO('Has every place being dug today been checked against the plans and scanned?'),
    chkPlant: YESNO('Is there a plant check for each machine, and a named banksman?'),
    chkWeather: YESNO('Have you looked at today’s forecast and planned for it?'),
    chkPPE: YESNO('Look at each person: boots, hi-vis, gloves, and a hard hat where needed.'),
    chkActions: ['For each No: what was done, by whom, and when.', 'If it isn’t fixed yet, say what is stopped or fenced off.'],
  },
  incident: {
    kind: ['Choose the closest.', 'Near miss: nobody was hurt, but they could have been.', 'Report near misses too: they stop the next accident.'],
    date: ['The day it happened.'],
    recorder: ['The person filling this in.'],
    area: ['Close enough that someone else could find the spot.'],
    people: ['Everyone involved, and anyone who saw it.', 'Name and role for each.'],
    description: ['Just the facts, in order.', 'What was being done?', 'What went wrong?', 'What happened next?', 'Don’t guess at blame here.'],
    injury: ['What was hurt, which side, and how.', 'e.g. cut to left palm.'],
    firstAid: ['What was done, and when.'],
    firstAider: ['The person who gave first aid.'],
    treatment: ['The furthest it went. Change it later if they go to hospital.'],
    timeOff: ['Time off so far. Come back and update it: over 7 days has to be reported.'],
    riddorSpecified: ['Tick if the injury is any of these. It has to be reported to HSE.', 'Not sure? Tell the project manager straight away.'],
    riddorOver7: ['Tick if they can’t do their normal work for more than 7 days in a row.', 'Weekends and days off count. The day it happened doesn’t.'],
    riddorPublic: ['Tick if someone who wasn’t at work went straight from site to hospital for treatment.'],
    riddorDangerous: ['Tick even if nobody was hurt.', 'Not sure? Tell the project manager straight away.'],
    riddorDisease: ['Tick if a doctor has said they have a work-related disease of this kind.'],
    riddorReported: ['Tick once the report has been sent to HSE.'],
    riddorRef: ['The reference number HSE gives for the report.'],
    immediateAction: ['What was done straight away to make it safe.'],
    cause: ['Keep asking why.', 'e.g. not “tripped”, but “the walkway wasn’t cleared because nobody had that job”.'],
    actions: ['What will change so it doesn’t happen again.', 'One clear action per line.'],
    actionOwner: ['One named person for each action.'],
    actionDue: ['The date the actions should be done by.'],
    closed: ['Tick when every action is done and someone has checked it.'],
    closedBy: ['The person who checked.'],
  },
  briefing: {
    kind: ['Induction: a person’s first time on this site.', 'Toolbox talk: a short talk on one topic.'],
    topic: ['The main thing the talk was about.'],
    topicOther: ['The topic in a few words.'],
    givenBy: ['The person who gave the talk.'],
    recorder: ['The person filling this in.'],
    attendees: ['Tick everyone who was there for the talk.'],
    attendeesOther: ['Anyone not in the list, one name per line.'],
    content: ['The main points, briefly.', 'What the hazards are, and how to stay safe.', 'Any questions people raised.'],
    signedSheet: ['Tick if people signed a paper sheet, and it has been kept.'],
  },
  dra: {
    recorder: ['The person doing the assessment.'],
    reason: ['What made you stop and look again?'],
    task: ['The job about to be done.'],
    taskOther: ['The job in a few words.'],
    area: ['The exact spot this covers.'],
    conditions: ['What it is like right now.', 'Weather, ground, light, who else is close by.'],
    hazards: ['Look around you. Tick everything that could hurt someone.'],
    hazardsOther: ['Anything not in the list, one per line.'],
    riskBefore: ['How likely is harm, and how bad, if nothing were done?'],
    controls: ['Tick only what is in place now, not what is planned.'],
    controlsOther: ['Anything else you have done to make it safer.'],
    riskAfter: ['The risk with those controls in place.', 'Still High? Stop and tell the supervisor.'],
    decision: ['Is it safe to carry on? If in doubt, stop.'],
    supervisorTold: ['Who you told, and when.'],
    restart: ['What changed to make it safe.', 'Who agreed work could start again.'],
    briefed: ['Tick everyone doing the task, once you have told them.'],
    briefedOther: ['Anyone not in the list, one name per line.'],
    review: ['When you will check this again.'],
  },
  plantcheck: {
    machine: ['Size and kind of machine.'],
    plantId: ['The number on the machine’s plate or sticker.'],
    operator: ['The person driving it today.'],
    cardSeen: ['Have you seen the card yourself? Check the category and the expiry date.'],
    banksman: ['The person watching and guiding the machine today.'],
    recorder: ['The person who did this check.'],
    pcTracks: YESNO('Look for cuts, loose tracks or nuts, and low tyres.'),
    pcHydraulics: YESNO('Look for drips and worn hoses. Never feel for a leak with your hand.'),
    pcFluids: YESNO('Check the levels with the engine off, on flat ground.'),
    pcLights: YESNO('Switch each one on and look. Sound the horn.'),
    pcAlarms: YESNO('Ask the operator to move and slew. Can you hear them?'),
    pcVision: YESNO('Can the operator see all round? Clean, not cracked, set right.'),
    pcHitch: YESNO('See the pin in place yourself. Check again after every bucket change.'),
    pcBucket: YESNO('Look for cracks, worn pins and loose teeth.'),
    pcSeatbelt: YESNO('Does it click, hold and run freely?'),
    pcExtinguisher: YESNO('Is it there, charged and in date?'),
    pcSpillKit: YESNO('Is it close to the machine, and full?'),
    defects: ['What is wrong, and who you told.', 'None? Leave it empty.'],
    safe: ['Your decision overall.', 'Not safe: nobody uses it until it is fixed.'],
  },
  vehiclecheck: {
    reg: ['The number plate, e.g. AB12 CDE.'],
    vehicle: ['Colour, make and model.'],
    owner: ['Own vehicle: check the insurance covers business use.'],
    driver: ['The person who will drive it, and did this check.'],
    odometer: ['The total miles on the dashboard, before you set off.'],
    vcTyres: YESNO('Walk round all four. At least 1.6 mm of tread, no cuts or bulges.'),
    vcLights: YESNO('Switch each one on and walk round, or ask someone to look.'),
    vcVision: YESNO('Clean, no cracks in view, washers spray, mirrors set for you.'),
    vcBrakes: YESNO('Try them gently as you set off. Does the handbrake hold?'),
    vcFluids: YESNO('Check on flat ground with the engine cold.'),
    vcWarnings: YESNO('Do all the warning lights go out once the engine is running?'),
    vcSeatbelts: YESNO('Try every seat that will be used.'),
    vcBody: YESNO('Doors shut properly, nothing loose or sharp.'),
    vcLoad: YESNO('Would anything fly forward if you braked hard? Tie it down.'),
    vcKit: YESNO('Are they in the vehicle, full and in date?'),
    vcDocs: YESNO('Check the dates. MOT and tax can be looked up on GOV.UK.'),
    defects: ['What is wrong, and who you told.', 'None? Leave it empty.'],
    safe: ['Your decision overall.', 'Not safe: don’t drive it.'],
  },
  drive: {
    driver: ['The person driving. Shared the driving? Make an entry for each.'],
    reg: ['The number plate, the same as on the vehicle check.'],
    purpose: ['What the journey was for.'],
    from: ['Where you set off from.'],
    to: ['Where you ended up.'],
    departed: ['When you set off.'],
    arrived: ['When you got there.'],
    breakMins: ['Total minutes stopped on the way.', 'Plan at least 15 minutes in every 2 hours.'],
    miles: ['Miles for this journey only.'],
    passengers: ['Tick everyone who travelled with you.'],
    fit: ['Be honest: tired counts.', 'No? Don’t drive. Tell the supervisor.'],
    conditions: ['What it was like for most of the journey.'],
    notes: ['Delays, near misses, or anything about the route.'],
  },
  equipment: {
    kind: ['What sort of equipment it is.'],
    item: ['A name people will recognise.', 'e.g. Site first-aid kit (large).'],
    serial: ['The number on the item, so it isn’t mixed up with another.'],
    keptAt: ['Where someone would go to get it in a hurry.'],
    lastCheck: ['The last time someone looked it over.'],
    nextDue: ['When it next needs a check, service or calibration.', 'For a first-aid kit, the earliest use-by date inside.'],
    status: ['Out of use: put a label on it so nobody picks it up.'],
    recorder: ['The person who last checked it.'],
    notes: ['What is missing, damaged or on order.'],
  },
  hazard: {
    hazardType: ['What kind of hazard it is. Choose the closest.'],
    title: ['A short name to show on the plan.'],
    status: ['Active: still a danger.', 'Controlled: still there, but made safe.', 'Removed: gone.'],
    shape: ['Point: one spot. Line: such as a cable. Area: such as soft ground.'],
    area: ['Close enough that someone else could find it.'],
    location: ['Stay at a safe distance.', 'If you can’t stand there, place it on the site plan.'],
    description: ['What it is, and how it could hurt someone.', 'How big it is, or how far it reaches.'],
    controls: ['What is in place to keep people safe.', 'e.g. fencing, signs, a no-go distance.'],
    date: ['The day it was spotted.'],
  },
  // The project's own form
  project: {
    siteCode: ['The short code for the site. It goes on every label and drawing.', 'Everyone must use exactly the same one.'],
    name: ['The full site name, as it will be in the report title.'],
    client: ['Who the work is for.'],
    projectType: ['The kind of fieldwork. It decides which registers show up.'],
    ngr: ['Grid reference for the middle of the site.', 'Two letters, then the numbers, e.g. SP 12345 67890.'],
    her: ['The HER event number, the planning application number, or both.'],
    topsoilContext: ['The one number used for topsoil across the whole site.'],
    subsoilContext: ['The one number used for subsoil across the whole site.'],
    naturalContext: ['The number used for the natural.', 'More than one geology? Give each its own number, separated by commas.'],
    supervisor: ['The person running the site day to day.'],
    startDate: ['The first day of fieldwork.'],
    lookWidth: ['How far you can search on each side as you walk, in metres.', 'It’s used to work out how much ground was covered.'],
    oasisId: ['The ID from the OASIS website, once the project is registered there.'],
    rightsHolder: ['Who owns the copyright in the records. Usually your company.'],
    licence: ['How others may reuse the data.', 'Check what the archive and the contract allow.'],
    archive: ['Where the records will go in the end.'],
    accession: ['The number the museum or archive gives you. Ask early: some want it before you start.'],
  },
};

// Custom forms and anything new: what the box takes
const BY_KIND = {
  text: 'Type a few words.', textarea: 'Type as much as you need.', number: 'Type a number only. The unit is in the field’s name, if it has one.',
  select: 'Choose one.', tags: 'Tick all that apply.', checkbox: 'Tick for yes. Leave it empty for no.',
  ref: 'Type a number that is already in the register.',
};

/** The prompts for a field: [what to put, prompt, prompt…], or null. record: the form as it stands. */
export function helpFor(type, f, record = {}) {
  const h = BY_TYPE[type]?.[f.key] ?? (f.custom && f.hint ? null : COMMON[f.key]);
  if (h) return typeof h === 'function' ? h(record) : h;
  const out = [f.hint, BY_KIND[f.type]].filter(Boolean);
  return out.length ? out : null;
}

let ids = 0;

/** Put an ⓘ button on each field of a form. Tapping it opens the prompts under the field's name; one at a time. */
export function attachFieldHelp(form, type, fields, { custom = false } = {}) {
  let open = null; // { btn, box, f }
  const value = (k) => form.querySelector(`[name="${k}"]`)?.value ?? '';
  const fill = ({ box, f }) => {
    const [what, ...prompts] = helpFor(type, f, { contextType: value('contextType') });
    const p = document.createElement('p');
    p.textContent = what;
    box.replaceChildren(p);
    if (!prompts.length) return;
    const ul = document.createElement('ul');
    for (const t of prompts) ul.append(Object.assign(document.createElement('li'), { textContent: t }));
    box.append(ul);
  };
  const close = () => {
    if (!open) return;
    open.box.hidden = true;
    open.btn.setAttribute('aria-expanded', 'false');
    open = null;
  };
  const add = (wrap, f) => {
    if (!wrap || wrap.classList.contains('has-tip') || !helpFor(type, f)) return;
    const head = wrap.querySelector(':scope > legend, :scope > label, :scope > .label');
    const check = wrap.matches('label'); // a tick box: the whole row is its label
    if (!head && !check) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tip-btn';
    btn.innerHTML = '<span aria-hidden="true">i</span>';
    btn.setAttribute('aria-label', `How to fill in: ${f.label}`);
    btn.setAttribute('aria-expanded', 'false');
    const box = document.createElement('div');
    box.className = 'field-tip';
    box.id = `tip-${++ids}`;
    box.hidden = true;
    btn.setAttribute('aria-controls', box.id);
    wrap.classList.add('has-tip');
    if (check) {
      wrap.querySelector('input').setAttribute('aria-label', f.label);
      wrap.append(btn);
      wrap.after(box); // outside the label, so tapping the prompts doesn't tick the box
    } else if (head.matches('legend')) { // a boxed group: the button sits in its title
      wrap.setAttribute('aria-label', f.label);
      head.append(btn);
      head.after(box);
    } else head.after(btn, box);
    const mine = { btn, box, f };
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const was = open === mine;
      close();
      if (was) return;
      fill(mine);
      box.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      open = mine;
    });
  };
  for (const f of fields) {
    if (f.hidden || f.office) continue;
    add(form.querySelector(`.field[data-key="${f.key}"]`) || form.querySelector(`[name="${f.key}"]`)?.closest('.field'), { ...f, custom });
  }
  add(form.querySelector('#f-number')?.closest('.field'), { key: '_number', label: 'Number' });
  add(form.querySelector('#strat'), { key: '_strat', label: 'Stratigraphy' });
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !open) return;
    const { btn, box } = open;
    if (box.contains(document.activeElement) || document.activeElement === btn) btn.focus();
    close();
  });
  // The prompts follow the context type
  form.addEventListener('change', (e) => { if (open && e.target.name === 'contextType') fill(open); });
}
