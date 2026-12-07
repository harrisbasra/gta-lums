// Random looks for people on campus: students and staff in jeans and tees, shalwar kameez and
// kurtas, hijabs and dupattas; campus security in a navy uniform and cap; Punjab Police Elite
// Force in black. Skin tones span the range seen across Pakistan (guesses from photos).
import { pick, rand } from './util.js';

const SKIN = ['#7a4b31', '#8d5a3b', '#9c6b4a', '#a97a56', '#b07c58', '#b5865f', '#c49a74', '#d1a986', '#c79c7a'];
const HAIR = ['#0f0c0a', '#16110d', '#1c1612', '#241a12', '#2e2118', '#3a2a1c'];
const DENIM = ['#2d3f5c', '#39455a', '#1f2a3a', '#4a5a75', '#28303d', '#5a6a80'];
const CHINO = ['#b9a888', '#6b6150', '#3c3f44', '#8a7d68'];
const TEE = ['#e8e4dc', '#1f1f22', '#8b1e2b', '#2f5f8a', '#3d6b45', '#d9a441', '#6a4c93', '#c5532f', '#7a8794', '#f0c8c8', '#204060', '#9a2f5f'];
const KAMEEZ_M = ['#ece8df', '#d8c7a3', '#a9c4d8', '#9a9ea3', '#2a2a2a', '#5b6650', '#c9b79c', '#7a4a3a', '#3b4a63'];
const KAMEEZ_F = ['#c23b62', '#e3a33b', '#2f7d6d', '#7b3f8c', '#e8d9c4', '#b5413b', '#3c5aa6', '#d9809a', '#4f7a3a', '#f0e6d2', '#8a2be2'];
const HIJAB = ['#1d1d1f', '#e8e2d6', '#6b4a5a', '#2f4a6b', '#b48a7a', '#3c5a4a', '#8a7a6a', '#c9a9b9'];
const SHOES = ['#e9e9e9', '#2a2a2a', '#6b4a2f', '#4a3524', '#c8c0b0', '#1a1a1a'];
const BAGS = ['#2b2b2b', '#3a4a5a', '#5a3a2a', '#1f3a2a', '#6a1f2a', null, null];

export function civilianLook() {
  const female = Math.random() < 0.45;
  const staff = Math.random() < 0.15; // faculty, admin, cleaners, the chai wala
  const L = { skin: pick(SKIN), hair: pick(HAIR), shoes: pick(SHOES), bag: staff ? null : pick(BAGS) };
  if (female) {
    L.height = rand(1.52, 1.7);
    L.build = rand(0.84, 0.95);
    const r = Math.random();
    if (r < 0.55) {
      // shalwar kameez or kurta with jeans
      L.kameez = true;
      L.shirt = pick(KAMEEZ_F);
      L.pants = Math.random() < 0.4 ? pick(DENIM) : Math.random() < 0.5 ? L.shirt : pick(['#f0e6d2', '#1d1d1f', '#e8e2d6']);
      if (Math.random() < 0.6) L.dupatta = pick(KAMEEZ_F);
    } else {
      L.shirt = pick(TEE);
      L.pants = pick(DENIM);
      if (Math.random() < 0.3) L.dupatta = pick(KAMEEZ_F);
    }
    if (Math.random() < 0.38) { L.hijab = pick(HIJAB); L.hairStyle = 'long'; } else L.hairStyle = 'long';
    L.glasses = Math.random() < 0.18;
  } else {
    L.height = rand(1.64, 1.86);
    L.build = rand(0.92, 1.12);
    const r = Math.random();
    if (r < (staff ? 0.7 : 0.3)) {
      L.kameez = true;
      L.shirt = pick(KAMEEZ_M);
      L.pants = L.shirt;
    } else if (r < (staff ? 0.85 : 0.45)) {
      L.kameez = true; // kurta and jeans
      L.shirt = pick(KAMEEZ_M);
      L.pants = pick(DENIM);
    } else {
      L.shirt = pick(TEE);
      L.pants = Math.random() < 0.7 ? pick(DENIM) : pick(CHINO);
      if (Math.random() < 0.6) L.sleeves = 'short';
    }
    L.beard = Math.random() < (staff ? 0.6 : 0.38);
    L.glasses = Math.random() < 0.2;
    L.hairStyle = Math.random() < 0.07 ? 'cap' : Math.random() < (staff ? 0.2 : 0.04) ? 'bald' : 'short';
    if (L.hairStyle === 'cap') L.capColor = pick(['#1f1f1f', '#8b1e2b', '#2f5f8a', '#e8e4dc']);
  }
  L.female = female;
  L.staff = staff;
  return L;
}

/** Campus security: navy shirt and trousers, peaked cap (the uniform is a guess from photos). */
export function guardLook() {
  return {
    skin: pick(SKIN), hair: pick(HAIR), shirt: '#2f3d55', pants: '#262d3b', shoes: '#151515', hairStyle: 'cap', capColor: '#1d2433',
    beard: Math.random() < 0.55, bag: null, height: rand(1.68, 1.84), build: rand(1.0, 1.15), sleeves: Math.random() < 0.5 ? 'short' : undefined,
  };
}

/** Punjab Police Elite Force: black fatigues and cap. */
export function eliteLook() {
  return {
    skin: pick(SKIN), hair: pick(HAIR), shirt: '#161616', pants: '#141414', shoes: '#0e0e0e', hairStyle: 'cap', capColor: '#0d0d0d',
    beard: Math.random() < 0.5, bag: null, height: rand(1.72, 1.86), build: rand(1.05, 1.18),
  };
}
