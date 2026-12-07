// Procedural weapon models, in metres. Guns: grip at the origin, barrel along +z, +y up (the
// Character's hand socket points +z where the character aims). Bats and sticks stand along +y out
// of the fist. Dimensions follow the real thing (comments); geometry and materials are shared,
// each call returns a cheap clone. userData.muzzle is an Object3D at the barrel tip.
import * as THREE from 'three';
import { canvas2d } from './util.js';

let M = null;
function mats() {
  if (M) return M;
  const std = (color, roughness, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  // wood grain texture for AK furniture and cricket bats
  const [c, g] = canvas2d(64, 256);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 64, 256);
  for (let i = 0; i < 40; i++) {
    g.strokeStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.12})`;
    g.lineWidth = 1 + Math.random() * 2;
    g.beginPath();
    const x = Math.random() * 64;
    g.moveTo(x, 0);
    g.bezierCurveTo(x + 6, 80, x - 6, 170, x + 3, 256);
    g.stroke();
  }
  const grain = new THREE.CanvasTexture(c);
  grain.colorSpace = THREE.SRGBColorSpace;
  M = {
    steel: std(0x2a2c2f, 0.38, 0.85), // blued / parkerised steel
    polymer: std(0x1d1e20, 0.7, 0.05),
    wood: std(0x8a4a22, 0.55, 0, { map: grain }), // AK laminated birch, reddish lacquer
    willow: std(0xe2cc98, 0.6, 0, { map: grain }), // English willow
    grip: std(0x1a1a1a, 0.9),
    olive: std(0x4b5320, 0.75, 0.1),
    rpgTube: std(0x3b3f37, 0.6, 0.6),
    warhead: std(0x5c6142, 0.55, 0.35),
    brass: std(0xb5893a, 0.35, 0.9),
    chrome: std(0x9a9da1, 0.25, 1),
    glass: std(0x9fd2b0, 0.05, 0, { transparent: true, opacity: 0.55 }), // green glass bottle
    rag: std(0xd8cfb9, 0.95),
    tape: std(0x222222, 0.8),
    hockey: std(0x2f6b3a, 0.5, 0.1),
    lens: std(0x2a3a6a, 0.05, 0.6),
    cross: std(0x2aa24a, 0.6),
    box: std(0xf2f2ee, 0.5),
    vest: std(0x2e3a4f, 0.85),
  };
  return M;
}

const geoCache = new Map();
const G = (key, make) => {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
};
function part(group, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  group.add(m);
  return m;
}
const box = (w, h, d) => G(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
// cylinder along +z
const tube = (r, len, seg = 12, r2 = r) => G(`t${r},${len},${seg},${r2}`, () => new THREE.CylinderGeometry(r2, r, len, seg).rotateX(Math.PI / 2));
const cylY = (r, len, seg = 10, r2 = r) => G(`y${r},${len},${seg},${r2}`, () => new THREE.CylinderGeometry(r2, r, len, seg));

function muzzle(g, z, y) {
  const m = new THREE.Object3D();
  m.position.set(0, y, z);
  g.add(m);
  g.userData.muzzleIndex = g.children.length - 1;
}

const builders = {
  // Glock 19: 187 mm long, 128 mm tall, 30 mm wide; 102 mm barrel
  pistol() {
    const m = mats(), g = new THREE.Group();
    part(g, box(0.03, 0.032, 0.187), m.steel, 0, 0.085, 0.07); // slide
    part(g, box(0.028, 0.022, 0.15), m.polymer, 0, 0.06, 0.07); // frame / dust cover
    part(g, box(0.028, 0.1, 0.05), m.polymer, 0, 0.01, -0.005, 0.28); // grip, ~20 deg rake
    part(g, box(0.006, 0.025, 0.04), m.polymer, 0, 0.035, 0.035); // trigger guard
    part(g, box(0.006, 0.006, 0.006), m.steel, 0, 0.104, 0.155); // front sight
    part(g, box(0.02, 0.006, 0.006), m.steel, 0, 0.104, -0.015); // rear sight
    part(g, tube(0.0045, 0.01), m.grip, 0, 0.085, 0.165); // bore
    muzzle(g, 0.17, 0.085);
    return g;
  },
  // .357 revolver, 4 in barrel: ~240 mm long
  revolver() {
    const m = mats(), g = new THREE.Group();
    part(g, tube(0.009, 0.11), m.chrome, 0, 0.085, 0.13); // barrel
    part(g, box(0.012, 0.012, 0.11), m.chrome, 0, 0.098, 0.13); // rib
    part(g, G('cyl', () => new THREE.CylinderGeometry(0.019, 0.019, 0.04, 6).rotateX(Math.PI / 2)), m.chrome, 0, 0.076, 0.055); // cylinder
    part(g, box(0.026, 0.05, 0.07), m.chrome, 0, 0.075, 0.02); // frame
    part(g, box(0.03, 0.095, 0.042), m.wood, 0, 0.012, -0.015, 0.35); // wooden grip
    part(g, box(0.006, 0.02, 0.035), m.chrome, 0, 0.04, 0.035); // trigger guard
    part(g, box(0.005, 0.015, 0.012), m.chrome, 0, 0.11, 0.0); // hammer
    muzzle(g, 0.19, 0.085);
    return g;
  },
  // Uzi: 470 mm with stock folded, 260 mm barrel, magazine through the grip
  smg() {
    const m = mats(), g = new THREE.Group();
    part(g, box(0.05, 0.06, 0.3), m.steel, 0, 0.075, 0.06); // receiver
    part(g, tube(0.008, 0.06), m.steel, 0, 0.075, 0.235); // barrel stub
    part(g, box(0.035, 0.11, 0.045), m.polymer, 0, 0.0, 0.0, 0.1); // grip
    part(g, box(0.028, 0.16, 0.033), m.steel, 0, -0.06, -0.002, 0.1); // 32-round mag below the grip
    part(g, box(0.008, 0.03, 0.05), m.steel, 0, 0.03, 0.04); // trigger guard
    part(g, box(0.04, 0.04, 0.09), m.polymer, 0, 0.055, 0.15); // handguard
    part(g, box(0.008, 0.018, 0.008), m.steel, 0, 0.113, 0.19); // front sight
    part(g, box(0.03, 0.012, 0.16), m.steel, 0, 0.05, -0.16); // folded stock arm
    muzzle(g, 0.27, 0.075);
    return g;
  },
  // AKM: 880 mm long, 415 mm barrel, curved 30-round magazine, laminated wood furniture
  rifle() {
    const m = mats(), g = new THREE.Group();
    part(g, box(0.045, 0.06, 0.32), m.steel, 0, 0.07, 0.1); // receiver
    part(g, box(0.04, 0.012, 0.3), m.steel, 0, 0.105, 0.09); // dust cover
    part(g, tube(0.0085, 0.42), m.steel, 0, 0.075, 0.47); // barrel
    part(g, tube(0.009, 0.25), m.steel, 0, 0.1, 0.38); // gas tube
    part(g, box(0.05, 0.05, 0.2), m.wood, 0, 0.068, 0.33); // lower handguard
    part(g, box(0.042, 0.02, 0.17), m.wood, 0, 0.103, 0.36); // upper handguard
    part(g, tube(0.011, 0.04, 10), m.steel, 0, 0.075, 0.69); // slant brake
    part(g, box(0.006, 0.045, 0.012), m.steel, 0, 0.1, 0.63); // front sight post
    part(g, box(0.035, 0.012, 0.05), m.steel, 0, 0.11, 0.22); // rear sight
    part(g, box(0.032, 0.1, 0.045), m.wood, 0, 0.005, -0.01, 0.3); // pistol grip
    part(g, box(0.008, 0.03, 0.06), m.steel, 0, 0.03, 0.03); // trigger guard
    // curved magazine: three angled segments
    part(g, box(0.026, 0.08, 0.07), m.steel, 0, 0.0, 0.135, -0.15);
    part(g, box(0.026, 0.08, 0.07), m.steel, 0, -0.07, 0.155, -0.35);
    part(g, box(0.026, 0.06, 0.07), m.steel, 0, -0.13, 0.19, -0.55);
    // stock: tapering wooden butt
    part(g, box(0.04, 0.06, 0.18), m.wood, 0, 0.05, -0.13, -0.08);
    part(g, box(0.042, 0.11, 0.17), m.wood, 0, 0.02, -0.29, -0.12);
    part(g, box(0.044, 0.12, 0.01), m.steel, 0, 0.012, -0.38, -0.12); // butt plate
    muzzle(g, 0.71, 0.075);
    return g;
  },
  // Mossberg 500: 470 mm barrel, tube magazine underneath, pump fore-end, ~1 m overall
  shotgun() {
    const m = mats(), g = new THREE.Group();
    part(g, box(0.045, 0.06, 0.2), m.steel, 0, 0.07, 0.08); // receiver
    part(g, tube(0.011, 0.5), m.steel, 0, 0.088, 0.43); // barrel
    part(g, tube(0.011, 0.38), m.steel, 0, 0.062, 0.37); // mag tube
    part(g, box(0.05, 0.045, 0.16), m.polymer, 0, 0.065, 0.32); // pump
    part(g, box(0.034, 0.1, 0.045), m.polymer, 0, 0.005, -0.01, 0.35); // grip
    part(g, box(0.008, 0.03, 0.06), m.steel, 0, 0.03, 0.03); // trigger guard
    part(g, box(0.042, 0.08, 0.3), m.polymer, 0, 0.04, -0.2, -0.08); // stock
    part(g, box(0.004, 0.006, 0.006), m.brass, 0, 0.102, 0.67); // bead sight
    muzzle(g, 0.68, 0.088);
    return g;
  },
  // Remington 700: 1.05-1.1 m, 610 mm barrel, 3-9x scope (here 4-12x)
  sniper() {
    const m = mats(), g = new THREE.Group();
    part(g, tube(0.016, 0.2), m.steel, 0, 0.08, 0.08); // round receiver
    part(g, tube(0.009, 0.62, 12, 0.0075), m.steel, 0, 0.08, 0.49); // tapered barrel
    part(g, box(0.05, 0.065, 0.55), m.olive, 0, 0.045, 0.16); // synthetic stock fore-end
    part(g, box(0.034, 0.1, 0.045), m.olive, 0, 0.0, -0.01, 0.35); // grip
    part(g, box(0.046, 0.12, 0.3), m.olive, 0, 0.03, -0.22, -0.06); // butt
    part(g, box(0.048, 0.13, 0.015), m.grip, 0, 0.022, -0.375, -0.06); // recoil pad
    part(g, box(0.008, 0.03, 0.06), m.steel, 0, 0.03, 0.03); // trigger guard
    // bolt handle
    part(g, box(0.05, 0.006, 0.006), m.steel, 0.03, 0.08, 0.0);
    part(g, G('knob', () => new THREE.SphereGeometry(0.008, 8, 6)), m.steel, 0.055, 0.08, 0.0);
    // scope: 30 mm tube, 40 mm objective, rings
    part(g, tube(0.015, 0.25), m.polymer, 0, 0.13, 0.1);
    part(g, tube(0.02, 0.06, 14, 0.015), m.polymer, 0, 0.13, 0.25);
    part(g, tube(0.019, 0.05, 14, 0.015), m.polymer, 0, 0.13, -0.05);
    part(g, tube(0.019, 0.002, 14), m.lens, 0, 0.13, 0.282);
    for (const z of [0.03, 0.17]) part(g, box(0.02, 0.04, 0.012), m.steel, 0, 0.108, z);
    muzzle(g, 0.81, 0.08);
    return g;
  },
  // RPG-7: 950 mm tube, 40 mm bore; PG-7V warhead 85 mm across; two grips, optical sight
  rpg() {
    const m = mats(), g = new THREE.Group();
    part(g, tube(0.024, 0.95), m.rpgTube, 0, 0.1, 0.12); // tube
    part(g, tube(0.03, 0.22), m.wood, 0, 0.1, 0.0); // wooden heat guard
    part(g, tube(0.045, 0.12, 14, 0.026), m.rpgTube, 0, 0.1, -0.41); // rear venturi bell
    part(g, box(0.03, 0.1, 0.04), m.wood, 0, 0.02, 0.0, 0.15); // pistol grip
    part(g, box(0.03, 0.09, 0.04), m.wood, 0, 0.03, 0.2, 0.15); // fore grip
    part(g, box(0.02, 0.05, 0.08), m.polymer, -0.035, 0.14, 0.05); // optical sight
    rpgWarhead(g, m, 0.6);
    muzzle(g, 0.6, 0.1);
    return g;
  },
  bat() {
    const m = mats(), g = new THREE.Group();
    // handle ~30 cm, blade 56 cm x 10.8 cm x up to 6.7 cm (Law 5); held standing up out of the fist
    part(g, cylY(0.016, 0.3), m.tape, 0, 0.08, 0);
    part(g, box(0.105, 0.56, 0.045), m.willow, 0, 0.5, 0.012);
    part(g, box(0.06, 0.4, 0.025), m.willow, 0, 0.48, -0.02); // the spine on the back
    g.rotation.x = 0.25;
    return g;
  },
  hockey() {
    const m = mats(), g = new THREE.Group();
    part(g, box(0.03, 0.86, 0.024), m.hockey, 0, 0.3, 0);
    part(g, box(0.03, 0.12, 0.1), m.hockey, 0, 0.72, 0.045, 0.5); // the hook
    part(g, box(0.032, 0.22, 0.026), m.tape, 0, -0.02, 0);
    g.rotation.x = 0.25;
    return g;
  },
  grenade() {
    const m = mats(), g = new THREE.Group();
    // M67: 64 mm steel sphere, spoon and pin
    part(g, G('gren', () => new THREE.SphereGeometry(0.032, 12, 10)), m.olive, 0, 0.04, 0.02);
    part(g, box(0.012, 0.05, 0.012), m.steel, 0, 0.08, 0.02);
    part(g, box(0.01, 0.06, 0.004), m.steel, 0, 0.06, -0.012, 0.15);
    part(g, G('pin', () => new THREE.TorusGeometry(0.012, 0.002, 6, 12)), m.steel, 0.018, 0.09, 0.02, 0, Math.PI / 2);
    return g;
  },
  molotov() {
    const m = mats(), g = new THREE.Group();
    part(g, cylY(0.04, 0.16, 12), m.glass, 0, 0.08, 0.03);
    part(g, cylY(0.015, 0.06, 10, 0.012), m.glass, 0, 0.19, 0.03);
    part(g, cylY(0.012, 0.07, 6, 0.018), m.rag, 0, 0.245, 0.03, 0.2);
    return g;
  },
};

function rpgWarhead(g, m, z) {
  // PG-7V: 85 mm HEAT head, ogive nose, stand-off probe
  part(g, tube(0.0425, 0.14), m.warhead, 0, 0.1, z + 0.07);
  part(g, G('ogive', () => new THREE.ConeGeometry(0.0425, 0.16, 14).rotateX(Math.PI / 2)), m.warhead, 0, 0.1, z + 0.22);
  part(g, tube(0.008, 0.05), m.steel, 0, 0.1, z + 0.31);
}

/** The rocket in flight (warhead + motor + fins), nose along +z, centred on the motor. */
export function rocketModel() {
  const m = mats(), g = new THREE.Group();
  part(g, tube(0.02, 0.45), m.rpgTube, 0, 0, -0.1);
  for (let i = 0; i < 4; i++) part(g, box(0.002, 0.06, 0.08), m.steel, 0, 0, -0.3, 0, 0, (i * Math.PI) / 2).translateY(0.03);
  const h = new THREE.Group();
  rpgWarhead(h, m, 0);
  h.position.y = -0.1;
  h.position.z = 0.12;
  g.add(h);
  return g;
}

const cache = new Map();
/** A new instance of a weapon model (null for fists). */
export function weaponModel(id) {
  if (!builders[id]) return null;
  if (!cache.has(id)) cache.set(id, builders[id]());
  const src = cache.get(id);
  const g = src.clone(true);
  if (src.userData.muzzleIndex != null) g.userData.muzzle = g.children[src.userData.muzzleIndex];
  g.userData.id = id;
  g.userData.rx0 = g.rotation.x;
  return g;
}

/** Health pack: white box with a green cross. */
export function healthModel() {
  const m = mats(), g = new THREE.Group();
  part(g, box(0.36, 0.24, 0.16), m.box, 0, 0, 0);
  part(g, box(0.2, 0.06, 0.165), m.cross, 0, 0, 0);
  part(g, box(0.06, 0.2, 0.165), m.cross, 0, 0, 0);
  part(g, box(0.12, 0.03, 0.03), m.grip, 0, 0.13, 0);
  return g;
}

/** Body armour: a plate carrier vest. */
export function armourModel() {
  const m = mats(), g = new THREE.Group();
  part(g, box(0.36, 0.42, 0.06), m.vest, 0, 0, 0.09);
  part(g, box(0.36, 0.42, 0.06), m.vest, 0, 0, -0.09);
  for (const x of [-0.13, 0.13]) part(g, box(0.06, 0.06, 0.24), m.vest, x, 0.22, 0);
  part(g, box(0.3, 0.12, 0.02), m.olive, 0, -0.05, 0.125); // pouches
  return g;
}
