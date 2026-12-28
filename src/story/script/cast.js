// Who speaks in the story: subtitle name, colour, voice (rendered offline by
// scripts/voice/generate.py with Kokoro-82M) and, for people who appear on screen, a look for
// src/player/character.js. Every character is fictional. Invented roles are generic on purpose
// (a "convener of a fictional committee", "a contractor"): no real LUMS official, member of
// faculty, student or alumnus is named or depicted.
//
// Pure data: imported by the game and by scripts/voice/export-lines.mjs (Node), so no three.js here.

/** Colours: the three playable characters match CHAR_COLORS in src/ui/mapdata.js. */
export const SPEAKERS = {
  harris: { name: 'Harris', color: '#5aa6e6', voice: 'hm_omega', speed: 1.02 },
  zuri: { name: 'Zuri', color: '#e0607e', voice: 'hf_beta', speed: 1.02 },
  // the third student takes the player's first name in subtitles ({player}); the audio never says it
  player: { name: '{player}', color: '#f0a030', voice: 'hm_psi', speed: 1.0 },
  dani: { name: 'Dani', color: '#9fd27a', voice: 'am_puck*0.7+hm_psi*0.3', speed: 1.04 },
  jugnu: { name: 'Jugnu', color: '#c9b6ff', voice: 'bm_fable*0.6+hm_omega*0.4', speed: 0.92 },
  dogar: { name: 'Dogar', color: '#e8574a', voice: 'am_onyx*0.55+hm_omega*0.45', speed: 0.9 },
  billa: { name: 'Billa', color: '#d88a4a', voice: 'am_fenrir*0.6+hm_psi*0.4', speed: 1.0 },
  saad: { name: 'Saad', color: '#e6d36a', voice: 'am_liam', speed: 1.05 },
  akhtar: { name: 'Akhtar', color: '#b8c4cc', voice: 'bm_daniel*0.6+hm_omega*0.4', speed: 0.94 },
  mehr: { name: 'Mehr', color: '#6ad6c8', voice: 'hf_alpha', speed: 1.06 },
  chacha: { name: 'Chacha Noor', color: '#d9c79c', voice: 'bm_lewis*0.5+hm_psi*0.5', speed: 0.93 },
  guard: { name: 'Guard', color: '#9aa6b8', voice: 'am_michael*0.5+hm_omega*0.5', speed: 1.0 },
  goon: { name: 'Goon', color: '#c86a5a', voice: 'am_michael*0.6+hm_psi*0.4', speed: 1.02 },
  shani: { name: 'Shani', color: '#a7c95a', voice: 'am_echo*0.5+hm_psi*0.5', speed: 1.08 },
  news: { name: 'Anchor', color: '#cfcfcf', voice: 'bf_emma', speed: 1.0 },
};

/** Looks for the people the story puts on screen (same fields as CAST looks). */
export const LOOKS = {
  dani: { hd: true, sex: 'm', outfit: 'tee', shirt: '#6b2a2a', pants: '#2a3a55', shoes: '#e9e9e9', hair: '#120d0a', hairCut: 'parted', glasses: false, skin: '#b5865f', bag: '#2b2b2b', height: 1.72, build: 0.95 },
  jugnu: { hd: true, sex: 'm', outfit: 'shirt', shirt: '#1b1b1f', pants: '#1a1a1c', shoes: '#1a1a1a', hair: '#2a2622', hairCut: 'buzzed', beard: true, glasses: true, skin: '#9c7152', bag: null, height: 1.8, build: 1.0 },
  dogar: { hd: true, sex: 'm', outfit: 'kameez', shirt: '#e9e4d6', pants: '#e9e4d6', shoes: '#3a2a1e', hair: '#1a1410', hairCut: 'buzzed', beard: true, skin: '#a06e4c', bag: null, height: 1.77, build: 1.12 },
  billa: { hd: true, sex: 'm', outfit: 'kurta', shirt: '#2b2b2b', pants: '#1f2a3a', shoes: '#151515', hair: '#0e0b09', hairCut: 'buzzed', beard: true, skin: '#94664a', bag: null, height: 1.86, build: 1.12 },
  saad: { hd: true, sex: 'm', outfit: 'shirt', shirt: '#f2efe8', pants: '#c9b58f', shoes: '#4a3524', hair: '#1a120c', hairCut: 'parted', skin: '#c49a78', bag: null, height: 1.79, build: 1.0 },
  akhtar: { hd: true, sex: 'm', outfit: 'shirt', shirt: '#8fa3b8', pants: '#2b2f36', shoes: '#1a1a1a', hair: '#5a5550', hairCut: 'parted', glasses: true, skin: '#a87b5a', bag: null, height: 1.7, build: 1.08 },
  mehr: { hd: true, female: true, outfit: 'top', shirt: '#2a6a66', pants: '#2a3a55', shoes: '#e9e9e9', hair: '#1a110c', hairCut: 'buns', glasses: true, skin: '#c49a78', bag: '#3a3a3a', height: 1.6 },
  chacha: { hd: true, sex: 'm', outfit: 'kameez', shirt: '#7a6a52', pants: '#7a6a52', shoes: '#3a2a1e', hair: '#9a9590', hairCut: 'buzzed', beard: true, cap: true, capColor: '#e8e4dc', skin: '#8f6446', bag: null, height: 1.68, build: 1.0 },
  goon: { sex: 'm', outfit: 'kurta', shirt: '#3a3530', pants: '#22262e', shoes: '#151515', hair: '#0e0b09', hairCut: 'buzzed', beard: true, skin: '#94664a', bag: null, height: 1.8, build: 1.08 },
  goon2: { sex: 'm', outfit: 'tee', shirt: '#1d1d1f', pants: '#2b3443', shoes: '#151515', hair: '#0e0b09', hairCut: 'buzzed', skin: '#a07050', bag: null, height: 1.78, build: 1.06, cap: true, capColor: '#1f1f1f' },
  shani: { sex: 'm', outfit: 'tee', shirt: '#b8d04a', pants: '#2a3a55', shoes: '#e9e9e9', hair: '#120d0a', hairCut: 'parted', skin: '#b5865f', bag: '#2b2b2b', height: 1.74 },
  guard: { sex: 'm', outfit: 'guard', shirt: '#2f3d55', pants: '#262d3b', shoes: '#151515', sole: '#101010', hairCut: 'buzzed', cap: true, capColor: '#1d2433', beard: true, skin: '#9c7152', bag: null, height: 1.76, build: 1.04 },
};
