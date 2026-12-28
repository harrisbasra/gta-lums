// Random looks for people on campus: students and staff in jeans and tees, shirts, shalwar
// kameez and kurtas; women in kurtis with jeans, shalwar kameez with dupattas, tops and jeans,
// many in hijabs; campus security in a navy uniform and cap; Punjab Police Elite Force in black.
// Outfits and hair cuts are the parts baked into public/models/people_*.glb (see
// src/player/character.js). Skin tones span the range seen across Punjab, light wheatish to deep
// brown (guesses from photos of students, sampled in daylight, not in shade).
import { pick, rand } from './util.js';

const SKIN = ['#dcb89c', '#d4ad8f', '#cba283', '#c19677', '#b88c6d', '#ad8163', '#a27659', '#956b50', '#875f46', '#77533e'];
// most students sit in the middle of that range
const skinTone = () => SKIN[Math.min(SKIN.length - 1, Math.max(0, Math.round(3.6 + (Math.random() + Math.random() + Math.random() - 1.5) * 3.2)))];
const HAIR = ['#0f0c0a', '#16110d', '#1c1612', '#241a12', '#2e2118', '#3a2a1c'];
const WATCH = ['#1b1b1d', '#c9c9cc', '#6b4a2f', '#c9a66b', '#2a3a55'];
const DENIM = ['#2d3f5c', '#39455a', '#1f2a3a', '#4a5a75', '#28303d', '#5a6a80'];
const CHINO = ['#b9a888', '#6b6150', '#3c3f44', '#8a7d68', '#2b2f36'];
const TEE = ['#e8e4dc', '#1f1f22', '#8b1e2b', '#2f5f8a', '#3d6b45', '#d9a441', '#6a4c93', '#c5532f', '#7a8794', '#f0c8c8', '#204060', '#9a2f5f'];
const SHIRT = ['#e9ecef', '#cfdbe6', '#a9c4d8', '#f1ede3', '#d9d2c4', '#8aa0b5', '#5c6b7a', '#c8b8d8'];
const KAMEEZ_M = ['#ece8df', '#d8c7a3', '#a9c4d8', '#9a9ea3', '#2a2a2a', '#5b6650', '#c9b79c', '#7a4a3a', '#3b4a63'];
const KAMEEZ_F = ['#c23b62', '#e3a33b', '#2f7d6d', '#7b3f8c', '#e8d9c4', '#b5413b', '#3c5aa6', '#d9809a', '#4f7a3a', '#f0e6d2', '#5b3a8c', '#1f5f7a'];
const PRINT = ['#f4e6c4', '#ffffff', '#e3b34c', '#1d1d1f', '#c23b62', '#2f4a6b'];
const HIJAB = ['#1d1d1f', '#e8e2d6', '#6b4a5a', '#2f4a6b', '#b48a7a', '#3c5a4a', '#8a7a6a', '#c9a9b9'];
const SHOES = ['#e9e9e9', '#2a2a2a', '#6b4a2f', '#4a3524', '#c8c0b0', '#1a1a1a', '#3a4a6a'];
const SANDAL = ['#4a3524', '#6b4a2f', '#2a2a2a', '#c9a66b', '#8a5a3a'];
const BAGS = ['#2b2b2b', '#3a4a5a', '#5a3a2a', '#1f3a2a', '#6a1f2a', '#3a3f4a', null, null];

export function civilianLook() {
  const female = Math.random() < 0.45;
  const staff = Math.random() < 0.15; // faculty, admin, cleaners, the chai wala
  const L = { female, staff, skin: skinTone(), hair: pick(HAIR), shoes: pick(SHOES), bag: staff ? null : pick(BAGS) };
  if (Math.random() < (staff ? 0.6 : 0.35)) L.watch = pick(WATCH);
  L.brows = Math.random() < 0.5 ? 0 : 1;
  if (female) {
    L.height = rand(1.52, 1.7);
    L.build = rand(0.92, 1.0);
    const r = Math.random();
    if (r < 0.4) {
      // shalwar kameez, usually with a dupatta
      L.outfit = 'kameez';
      L.shirt = pick(KAMEEZ_F);
      L.pants = Math.random() < 0.5 ? L.shirt : pick(['#f0e6d2', '#1d1d1f', '#e8e2d6', '#d9c8a8']);
      if (Math.random() < 0.7) L.dupatta = pick(KAMEEZ_F.concat(PRINT));
      L.shoes = pick(SANDAL);
    } else if (r < 0.75) {
      // kurti over jeans or slim trousers
      L.outfit = 'kurti';
      L.shirt = pick(KAMEEZ_F);
      L.pants = Math.random() < 0.6 ? pick(DENIM) : pick(['#1d1d1f', '#f0e6d2', '#2b2f36']);
      if (Math.random() < 0.3) L.dupatta = pick(KAMEEZ_F.concat(PRINT));
      L.shoes = pick(SANDAL);
    } else {
      L.outfit = 'top';
      L.shirt = pick(TEE);
      L.pants = pick(DENIM);
    }
    // prints on most kameez and kurtis: dots, stripes, checks or a border
    if (L.outfit !== 'top' && Math.random() < 0.6) { L.pattern = pick(['dots', 'stripes', 'check', 'block', 'paisley', 'paisley']); L.print = pick(PRINT); }
    L.hairCut = pick(['long01', 'long01', 'ponytail01', 'ponytail01', 'braid01', 'bob01']);
    if (Math.random() < 0.38) L.hijab = pick(HIJAB);
    L.glasses = Math.random() < 0.18;
  } else {
    L.height = rand(1.64, 1.86);
    L.build = rand(0.94, 1.06);
    const r = Math.random();
    if (r < (staff ? 0.6 : 0.25)) {
      L.outfit = 'kameez';
      L.shirt = pick(KAMEEZ_M);
      L.pants = L.shirt;
      L.shoes = pick(SANDAL);
    } else if (r < (staff ? 0.75 : 0.42)) {
      L.outfit = 'kurta'; // kurta and jeans
      L.shirt = pick(KAMEEZ_M);
      L.pants = pick(DENIM);
    } else if (r < (staff ? 0.95 : 0.6)) {
      L.outfit = 'shirt';
      L.shirt = pick(SHIRT);
      L.pants = Math.random() < 0.5 ? pick(DENIM) : pick(CHINO);
      L.shoes = pick(['#2a2a2a', '#4a3524', '#1a1a1a', '#6b4a2f']);
    } else {
      L.outfit = 'tee';
      L.shirt = pick(TEE);
      L.pants = Math.random() < 0.75 ? pick(DENIM) : pick(CHINO);
      if (Math.random() < 0.25) { L.pattern = 'stripes'; L.print = pick(PRINT); }
    }
    // beards: full or short, or stubble (most students), clean shaven
    const b = Math.random();
    L.beard = b < (staff ? 0.45 : 0.25) ? 'full' : b < (staff ? 0.6 : 0.5) ? 'short' : b < 0.8 ? 'stubble' : false;
    L.glasses = Math.random() < 0.2;
    L.hairCut = pick(['short02', 'short02', 'short04', 'short01', 'short03']);
    if (Math.random() < (staff ? 0.12 : 0.03)) { L.hairStyle = 'bald'; L.hairCut = null; }
    if (Math.random() < 0.07) { L.cap = true; L.capColor = pick(['#1f1f1f', '#8b1e2b', '#2f5f8a', '#e8e4dc']); L.hairCut = 'short04'; }
  }
  return L;
}

/** Campus security: navy short-sleeved shirt, trousers, boots and a peaked cap (a guess from photos). */
export function guardLook() {
  return {
    sex: 'm', outfit: 'guard', skin: skinTone(), hair: pick(HAIR), shirt: '#2f3d55', pants: '#262d3b', shoes: '#151515', sole: '#101010',
    hairCut: 'short04', cap: true, capColor: '#1d2433', beard: Math.random() < 0.55 ? 'full' : 'stubble', bag: null, watch: '#1b1b1d', height: rand(1.68, 1.84), build: rand(1.0, 1.08),
  };
}

/** Punjab Police Elite Force: black fatigues and cap. */
export function eliteLook() {
  return {
    sex: 'm', outfit: 'guard', skin: skinTone(), hair: pick(HAIR), shirt: '#161616', pants: '#141414', shoes: '#0e0e0e', sole: '#0a0a0a',
    hairCut: 'short04', cap: true, capColor: '#0d0d0d', beard: Math.random() < 0.5 ? 'short' : 'stubble', bag: null, height: rand(1.72, 1.86), build: rand(1.02, 1.1),
  };
}
