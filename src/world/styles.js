// How each kind of building looks. A style is a recipe for a facade tile (one storey high,
// `bays` slots of `bayWidth` metres) plus a few extras. Buildings pick a style in data/buildings.json.
// Window sizes are metres; colours are sampled from campus photos (see docs/REFERENCE.md).
//
// Slot specs (pattern / window / groundPattern / groundWindow), drawn by facadeTexture in
// src/core/textures.js: { shape: 'rect' | 'round', w, h, sill, count, gap, panes, transom, frame,
// glass, depth, chajja, surround, sillColor, panel, panelW }. null = blank brick.
// Other keys: courses (heights of projecting brick string courses), band / bandH (floor stripe),
// frame (exposed concrete frame), sillBand, ivy (share of walls under creeper), ivyMax (storeys),
// parapet (m), parapetTex ('stone' | 'white'), acUnits.
//
// Habib Fida Ali's campus (MIMAR 37, 1990) is an RC frame clad in brick with deep-set
// RECTANGULAR openings and flat parapet roofs: no arcades of arches, so none are drawn here.

// brick palettes (reference/campus-notes.md, sampled from photos)
const OLD = ['#844831', '#955238', '#a7552c', '#8e4c33', '#9a5436']; // 1990s blocks
const NEW = ['#9b572f', '#a95d33', '#a95d33', '#b4683a', '#9e5a32', '#c67832']; // SDSB and later, warmer
const PINK = ['#975f4e', '#a06754', '#a86b52', '#b07560', '#9a634f']; // Law School, SSE panels in flat light
const REDC = ['#8a5a4e', '#9c6a5c', '#a5664f', '#93604f'];
const HOSTEL = ['#7a4a33', '#8a5a42', '#94583a', '#83503a']; // M1-M4: older, darker
const HOSTEL_NEW = ['#7d4a3a', '#874f3d', '#8f5541', '#80503e']; // hostel_01 (M5-M7 type)
const FEMALE = ['#8d5048', '#9b5b4f', '#a4503c', '#94564a'];
const SISTERS = ['#a5483a', '#b0543f', '#9c4636', '#a85242']; // female-hostel_01
const SPORTS = ['#87503c', '#9a5d45', '#7f4a37'];
const MORTAR = '#bdb4a6';
const CONCRETE = '#a9a59c'; // fair-faced concrete sills/lintels (#8e8f8a-#a9aaa5)
const STONE = '#d9d1c3'; // SSE cream stone grid #cec4ba-#deddcd
const WHITE = '#d9d8d2'; // masjid frame #cbcabf-#e6e6e0
const DARK_FRAME = '#2a221d';
const GLASS = '#1f2528';

const rect = (w, h, sill, extra = {}) => ({ shape: 'rect', w, h, sill, panes: 2, frame: DARK_FRAME, glass: GLASS, depth: 0.35, ...extra });

export const STYLES = {
  // Academic Block (1985-92): two tall storeys, square-ish punched windows with thin concrete sills,
  // continuous sill band on the ground floor, heavy ivy (walk1_004, academic-block_01, MIMAR 37).
  'academic-block': {
    wall: 'brick', brick: OLD, mortar: MORTAR,
    storeyHeight: 4.5, bayWidth: 3.4, bays: 1,
    window: rect(1.9, 1.5, 1.2, { depth: 0.45, sillColor: CONCRETE }),
    groundWindow: rect(1.9, 1.4, 1.0, { depth: 0.45, sillColor: null }),
    sillBand: { at: 1.0, color: CONCRETE, where: 'ground' },
    ivy: 0.45, ivyMax: 2,
    courtStyle: 'court-white',
    parapet: 1.2, roof: 'roof',
  },
  // Academic Block central court: white plaster walls with deep cantilevered concrete galleries
  // (facades.json, MIMAR 37 court photos).
  'court-white': {
    wall: 'plaster', plaster: '#d6d4d3',
    storeyHeight: 4.5, bayWidth: 3.4, bays: 1,
    window: rect(2.6, 3.2, 0.3, { panes: 1, frame: '#8f8a80', glass: '#4a4a46', sillColor: null, depth: 1.4 }),
    band: '#8f8a80', bandH: 0.4,
    parapet: 1.2, roof: 'roof',
  },
  // Library: groups of three tall narrow windows, a column of round oculi, a projecting brick
  // course at each floor, ivy over the lower walls (library_01, library_04).
  library: {
    wall: 'brick', brick: OLD, mortar: MORTAR,
    storeyHeight: 4.0, bayWidth: 2.6, bays: 4,
    pattern: [
      rect(0.5, 1.8, 1.0, { count: 3, gap: 0.28, panes: 1, depth: 0.4 }),
      null,
      { shape: 'round', w: 1.4, sill: 1.2, frame: DARK_FRAME, glass: GLASS, depth: 0.4 },
      null,
    ],
    courses: [0.1],
    ivy: 0.55, ivyMax: 4,
    parapet: 1.4, roof: 'roof',
  },
  // SSE: cream stone columns carrying one window per floor, blank brick panels between, a tall
  // stone parapet band, a glazed double-height colonnade at the base (sse_03).
  sse: {
    wall: 'brick', brick: PINK, mortar: MORTAR,
    storeyHeight: 4.6, bayWidth: 2.4, bays: 3,
    pattern: [
      { panel: STONE, panelW: 2.4, ...rect(1.5, 1.9, 1.3, { frame: '#3a3d40', sillColor: null, depth: 0.25 }) },
      null,
      null,
    ],
    groundPattern: [
      { panel: STONE, panelW: 0.9 },
      rect(2.1, 3.8, 0.05, { panes: 3, transom: 0.7, frame: '#3a3d40', glass: '#273034', sillColor: null, depth: 0.9 }),
      rect(2.1, 3.8, 0.05, { panes: 3, transom: 0.7, frame: '#3a3d40', glass: '#273034', sillColor: null, depth: 0.9 }),
    ],
    parapet: 2.6, parapetTex: 'stone', roof: 'roof',
  },
  // SDSB: small deep punched windows, projecting brick courses, tall glazed slots (sdsb_01, sdsb_02).
  sdsb: {
    wall: 'brick', brick: NEW, mortar: MORTAR,
    storeyHeight: 4.2, bayWidth: 2.8, bays: 3,
    pattern: [
      rect(1.3, 1.5, 1.1, { panes: 1, depth: 0.7, sillColor: '#b8afa2' }),
      rect(1.3, 1.5, 1.1, { panes: 1, depth: 0.7, sillColor: '#b8afa2' }),
      rect(0.55, 4.2, 0.0, { panes: 1, depth: 0.5, sillColor: null, glass: '#1a1f22' }),
    ],
    courses: [0.15],
    ivy: 0.1, ivyMax: 1,
    parapet: 1.2, roof: 'roof',
  },
  // Law School: long bar of narrow vertical slits in runs, flat light-pink brick (law_02).
  law: {
    wall: 'brick', brick: PINK, mortar: MORTAR,
    storeyHeight: 4.3, bayWidth: 1.4, bays: 5,
    pattern: [
      rect(0.55, 1.9, 1.0, { panes: 1, depth: 0.35, sillColor: '#b9b2a6' }),
      rect(0.55, 1.9, 1.0, { panes: 1, depth: 0.35, sillColor: '#b9b2a6' }),
      rect(0.55, 1.9, 1.0, { panes: 1, depth: 0.35, sillColor: '#b9b2a6' }),
      rect(0.55, 1.9, 1.0, { panes: 1, depth: 0.35, sillColor: '#b9b2a6' }),
      null,
    ],
    parapet: 0.9, roof: 'roof',
  },
  // Masjid: white frame with brick infill and one tall slit window per bay; deep white fascia
  // (masjid_01). Dome and minarets are geometry (landmarks.js).
  masjid: {
    wall: 'brick', brick: ['#8d5848', '#986250', '#a16b59'], mortar: MORTAR,
    storeyHeight: 7.8, bayWidth: 3.1, bays: 1,
    window: rect(0.75, 6.2, 0.6, { panes: 1, frame: '#1c1f21', glass: '#181c1e', sillColor: null, depth: 0.3 }),
    frame: { color: WHITE, pier: 0.75, band: 0.0 },
    parapet: 1.7, parapetTex: 'white', roof: 'roof',
  },
  // PDC: deep loggia of rectangular openings between brick piers on the ground floor, punched
  // windows above (walk4_003/004, pdc_01).
  pdc: {
    wall: 'brick', brick: ['#7a4532', '#844831', '#8a5a42', '#8e4c33'], mortar: MORTAR,
    storeyHeight: 4.5, bayWidth: 3.6, bays: 1,
    window: rect(2.0, 1.6, 1.1, { sillColor: CONCRETE }),
    groundWindow: rect(2.8, 3.3, 0.0, { panes: 1, glass: '#1a1d1f', depth: 1.2, sillColor: null }),
    ivy: 0.3, ivyMax: 2,
    parapet: 1.2, roof: 'roof',
  },
  // REDC: no clear exterior photo; Academic Block language in a pinker brick (guess, redc_02).
  redc: {
    wall: 'brick', brick: REDC, mortar: MORTAR,
    storeyHeight: 4.2, bayWidth: 3.4, bays: 1,
    window: rect(1.7, 1.6, 1.0, { sillColor: CONCRETE }),
    ivy: 0.3, ivyMax: 2,
    parapet: 1.2, roof: 'roof',
  },
  // M1-M4: small square room windows on ~3.2 m centres, split ACs, ivy (aerial_01, MIMAR 37).
  'hostel-old': {
    wall: 'brick', brick: HOSTEL, mortar: MORTAR,
    storeyHeight: 3.3, bayWidth: 3.2, bays: 2,
    window: rect(1.1, 1.2, 0.95, { depth: 0.3, frame: '#3a3634', sillColor: CONCRETE }),
    acUnits: 0.3, ivy: 0.35, ivyMax: 3,
    parapet: 1.1, roof: 'roof',
  },
  // F1-F4: as above with cream bands at each floor (facades.json, aerial_01 striped blocks).
  'hostel-band': {
    wall: 'brick', brick: FEMALE, mortar: MORTAR,
    storeyHeight: 3.3, bayWidth: 3.2, bays: 2,
    window: rect(1.1, 1.2, 0.95, { depth: 0.3, frame: '#3a3634', sillColor: null }),
    band: '#d8c8a8', bandH: 0.45,
    acUnits: 0.25, ivy: 0.2, ivyMax: 2,
    parapet: 1.1, roof: 'roof',
  },
  // M5-M7: tall hostel with a tight grid of landscape windows and pale sills (hostel_01).
  'hostel-new': {
    wall: 'brick', brick: HOSTEL_NEW, mortar: MORTAR,
    storeyHeight: 3.2, bayWidth: 2.3, bays: 1,
    window: rect(1.4, 0.95, 1.1, { depth: 0.3, frame: '#262626', sillColor: '#c9c3b8' }),
    acUnits: 0.08,
    parapet: 1.2, roof: 'roof',
  },
  // F5/F6 ("Three Sisters"): red brick, windows in grey concrete surrounds, some wide (female-hostel_01).
  'hostel-f6': {
    wall: 'brick', brick: SISTERS, mortar: MORTAR,
    storeyHeight: 3.3, bayWidth: 3.0, bays: 2,
    pattern: [
      rect(1.2, 1.4, 0.9, { panes: 1, surround: '#a9a7a2', sillColor: null, depth: 0.5 }),
      rect(2.2, 1.2, 1.0, { panes: 3, surround: '#b3b0aa', sillColor: null, depth: 0.5 }),
    ],
    parapet: 1.2, roof: 'roof',
  },
  // Sports Complex: grey concrete frame with brick infill and a band of horizontal windows per bay
  // (walk2_013, interior sports-complex_01). The octagonal roof is geometry (landmarks.js).
  'sports-complex': {
    wall: 'brick', brick: SPORTS, mortar: MORTAR,
    storeyHeight: 4.0, bayWidth: 4.0, bays: 1,
    window: rect(3.0, 0.9, 2.4, { panes: 3, frame: '#555555', glass: '#2b3236', sillColor: null, depth: 0.2 }),
    frame: { color: '#a9aaa5', pier: 0.5, band: 0.45 },
    parapet: 0.8, roof: 'roof',
  },
  // Aquatic Centre: same frame, two rows of strip windows per storey (walk2_009).
  aquatic: {
    wall: 'brick', brick: SPORTS, mortar: MORTAR,
    storeyHeight: 4.0, bayWidth: 4.2, bays: 1,
    window: rect(3.2, 1.2, 2.0, { panes: 3, frame: '#4a4a4a', glass: '#283034', sillColor: null, depth: 0.2 }),
    frame: { color: '#a9aaa5', pier: 0.55, band: 0.5 },
    parapet: 0.6, roof: 'roof',
  },
  // Main gate guard house: small brick room with a sunshade (no photo; low confidence).
  gatehouse: {
    wall: 'brick', brick: OLD, mortar: MORTAR,
    storeyHeight: 3.2, bayWidth: 2.4, bays: 1,
    window: rect(1.3, 1.1, 1.0, { chajja: '#9a958c', sillColor: CONCRETE }),
    parapet: 0.5, roof: 'roof',
  },
  // Faculty apartments and the VC house: brick, deep openings with sunshades, ivy (aerial_01).
  apartment: {
    wall: 'brick', brick: ['#7a4a34', '#955238', '#a8603f', '#8b5036'], mortar: MORTAR,
    storeyHeight: 3.3, bayWidth: 3.4, bays: 2,
    window: rect(1.6, 1.4, 0.9, { panes: 3, chajja: '#9a958c', sillColor: CONCRETE }),
    ivy: 0.45, ivyMax: 3,
    parapet: 1.0, roof: 'roof',
  },
  // Newer brick buildings with cream trim (Shirazi Complex; no photo, guess).
  'campus-new': {
    wall: 'brick', brick: NEW, mortar: MORTAR,
    storeyHeight: 4.2, bayWidth: 3.0, bays: 2,
    pattern: [
      rect(1.5, 1.8, 1.0, { panes: 2, surround: STONE, sillColor: null }),
      null,
    ],
    band: STONE, bandH: 0.35,
    parapet: 1.4, parapetTex: 'stone', roof: 'roof',
  },
  utility: {
    wall: 'brick', brick: OLD, mortar: MORTAR,
    storeyHeight: 3.2, bayWidth: 5.0, bays: 1,
    window: rect(1.2, 0.8, 2.0, { frame: '#555555', glass: '#3b3f40', depth: 0.15 }),
    parapet: 0.6, roof: 'roof',
  },
  // Small cafes and kiosks: painted plaster, a big serving window.
  kiosk: {
    wall: 'plaster', plaster: '#e4d9c3',
    storeyHeight: 3.2, bayWidth: 3.0, bays: 1,
    window: { shape: 'rect', w: 2.0, h: 1.3, sill: 0.9, panes: 3, frame: '#2e5e3a', glass: '#2f3b3f', depth: 0.1, chajja: '#6b7a5a' },
    parapet: 0.4, roof: 'roof',
  },
  // Green Olive: brick cafe with green trim (facades.json, guess).
  cafe: {
    wall: 'brick', brick: OLD, mortar: MORTAR,
    storeyHeight: 3.6, bayWidth: 3.0, bays: 1,
    window: rect(2.2, 1.6, 0.8, { panes: 3, frame: '#2e4d2e', chajja: '#2e4d2e', sillColor: null }),
    parapet: 0.5, roof: 'roof',
  },
  // Anything on campus without its own style yet: 1990s brick with punched windows.
  campus: {
    wall: 'brick', brick: OLD, mortar: MORTAR,
    storeyHeight: 3.6, bayWidth: 3.4, bays: 1,
    window: rect(1.5, 1.5, 1.0, { sillColor: CONCRETE }),
    ivy: 0.25, ivyMax: 2,
    parapet: 1.0, roof: 'roof',
  },
  // DHA, over the wall: plastered houses in off-whites and sandstone tints.
  'dha-house': {
    wall: 'plaster', plaster: '#ece6da',
    storeyHeight: 3.4, bayWidth: 3.4, bays: 2,
    window: { shape: 'rect', w: 1.5, h: 1.5, sill: 0.9, panes: 2, frame: '#3d3a36', glass: '#3a4850', depth: 0.15, chajja: '#d8cfbf' },
    band: '#d9d0c0',
    parapet: 1.0, roof: 'roof', tints: ['#ffffff', '#f3e7d2', '#e8dcc8', '#dcd6cc', '#f0e3c6', '#d9cfc0', '#efe9e0'],
  },
  'dha-commercial': {
    wall: 'plaster', plaster: '#dcd6cc',
    storeyHeight: 3.6, bayWidth: 3.0, bays: 2,
    window: { shape: 'rect', w: 2.4, h: 2.0, sill: 0.7, panes: 3, frame: '#2a2a2a', glass: '#34444e', depth: 0.1 },
    band: '#c9c2b6',
    parapet: 1.0, roof: 'roof', tints: ['#ffffff', '#e8e2d8', '#d6d2cc', '#efe6d6'],
  },
};
// which photo texture (public/textures, src/world/surface.js) replaces the drawn wall above 'low'
for (const st of Object.values(STYLES)) {
  st.photo ||= st.wall === 'plaster' ? 'plaster' : st.brick === NEW || st.brick === SPORTS ? 'brick_b' : st.brick === HOSTEL || st.brick === HOSTEL_NEW ? 'brick_c' : 'brick_a';
}
// drawn as geometry by landmarks.js; listed so data checks know them (the footprint only collides)
STYLES.minaret = { ...STYLES.masjid, special: true };
STYLES.stall = { ...STYLES.kiosk, special: true };
// older names kept so stale data still renders
STYLES['brick-block'] = STYLES.campus;
STYLES.hostel = STYLES['hostel-old'];
STYLES.sports = STYLES['sports-complex'];

/** Does this style have a different ground-floor tile? */
export const hasGround = (st) => !!(st.groundWindow || st.groundPattern || (st.sillBand && st.sillBand.where === 'ground'));

export const styleOf = (name) => STYLES[name] || STYLES.campus;
