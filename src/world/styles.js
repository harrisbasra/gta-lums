// How each kind of building looks. A style is a recipe for a facade tile (one storey high,
// `bays` window bays wide) plus a few extras. Buildings pick a style in data/buildings.json.
// Window sizes are metres; colours are sampled from campus photos (see docs/REFERENCE.md).
//
// To make a building look more like the real thing, tune its style here, or add a new style and
// point the building at it in data/buildings.json.

const CAMPUS_BRICK = ['#a65530', '#b25f37', '#9b4c2b', '#ba6a40', '#8f462b', '#a95a36'];
const MORTAR = '#cdbda3';

export const STYLES = {
  // Teaching blocks: exposed brick, deep-set openings in a regular rhythm, concrete bands at
  // each floor, an arcade of arches on the ground floor (Habib Fida Ali's campus language).
  'brick-block': {
    wall: 'brick', brick: CAMPUS_BRICK, mortar: MORTAR,
    storeyHeight: 4.2, bayWidth: 3.6, bays: 2,
    window: { shape: 'rect', w: 1.4, h: 2.0, sill: 1.0, panes: 2, transom: 0.3, frame: '#3a3634', glass: '#2c3a42', depth: 0.35 },
    groundWindow: { shape: 'arch', w: 2.4, h: 3.2, sill: 0.0, panes: 1, frame: '#2b2724', glass: '#1d2326', depth: 0.8 },
    band: '#bfb39f', sill: '#c2b6a2', lintel: null,
    parapet: 1.2, roof: 'roof',
  },
  // Hostels: brick, smaller windows in pairs, AC units, solar arrays on the roof.
  hostel: {
    wall: 'brick', brick: CAMPUS_BRICK, mortar: MORTAR,
    storeyHeight: 3.4, bayWidth: 3.2, bays: 2,
    window: { shape: 'rect', w: 1.2, h: 1.4, sill: 0.95, panes: 2, frame: '#5a5550', glass: '#33424a', depth: 0.25, chajja: '#b9ae9c' },
    band: '#bcb09c', sill: '#c2b6a2', acUnits: 0.35,
    parapet: 1.1, roof: 'roof',
  },
  // Faculty apartments and the VC house: brick, balconies suggested by deep openings.
  apartment: {
    wall: 'brick', brick: CAMPUS_BRICK, mortar: MORTAR,
    storeyHeight: 3.3, bayWidth: 3.4, bays: 2,
    window: { shape: 'rect', w: 1.6, h: 1.5, sill: 0.9, panes: 3, frame: '#4b4540', glass: '#32404a', depth: 0.3, chajja: '#b4a996' },
    band: '#bdb19d', sill: '#c2b6a2',
    parapet: 1.0, roof: 'roof',
  },
  masjid: {
    wall: 'brick', brick: CAMPUS_BRICK, mortar: MORTAR,
    storeyHeight: 4.5, bayWidth: 3.0, bays: 1,
    window: { shape: 'pointed', w: 1.5, h: 2.8, sill: 0.6, panes: 1, frame: '#3a332e', glass: '#202628', depth: 0.45 },
    sill: '#c8bca8',
    parapet: 0.9, roof: 'roof',
  },
  sports: {
    wall: 'brick', brick: CAMPUS_BRICK, mortar: MORTAR,
    storeyHeight: 4.0, bayWidth: 4.0, bays: 1,
    window: { shape: 'rect', w: 2.6, h: 0.9, sill: 2.6, panes: 3, frame: '#5a5a5a', glass: '#3a464c', depth: 0.2 },
    parapet: 0, roof: 'metal',
  },
  utility: {
    wall: 'brick', brick: CAMPUS_BRICK, mortar: MORTAR,
    storeyHeight: 3.2, bayWidth: 5.0, bays: 1,
    window: { shape: 'rect', w: 1.2, h: 0.8, sill: 2.0, panes: 2, frame: '#555', glass: '#3b3f40', depth: 0.15 },
    parapet: 0.6, roof: 'roof',
  },
  // Small cafes and kiosks: painted plaster, a big serving window.
  kiosk: {
    wall: 'plaster', plaster: '#e4d9c3',
    storeyHeight: 3.2, bayWidth: 3.0, bays: 1,
    window: { shape: 'rect', w: 2.0, h: 1.3, sill: 0.9, panes: 3, frame: '#2e5e3a', glass: '#2f3b3f', depth: 0.1, chajja: '#6b7a5a' },
    parapet: 0.4, roof: 'roof',
  },
  // Anything on campus without its own style yet.
  campus: {
    wall: 'brick', brick: CAMPUS_BRICK, mortar: MORTAR,
    storeyHeight: 3.6, bayWidth: 3.6, bays: 2,
    window: { shape: 'rect', w: 1.3, h: 1.6, sill: 0.95, panes: 2, frame: '#4a4440', glass: '#2f3c44', depth: 0.25 },
    band: '#bdb19d', sill: '#c2b6a2',
    parapet: 0.9, roof: 'roof',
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

export const styleOf = (name) => STYLES[name] || STYLES.campus;
