// Weapon definitions. Parody names; ballistics follow the published figures for the real thing
// (sources in the comments). Damage is on the 100-HP scale used for people in the game and
// scales with the bullet's retained kinetic energy (see ballistics.js), so long shots hurt less.
//
// Fields: id, name, category (HUD), kind ('melee' | 'gun' | 'throw' | 'launcher'), auto, rpm,
// mag, reload (s, full reload), perShell (shotgun: s per shell), muzzle (m/s), drag (1/m: v(x) =
// v0 * exp(-drag * x), fitted to published velocity tables), pellets, spread (hip, rad half-angle),
// aimSpread, recoil (rad of pitch kick), damage, head (head multiplier), range (m), twoHanded,
// sound, shell (casing ejected), start (ammo in a pickup), max (carry limit), zoom (scope).

export const WEAPONS = [
  // ------------------------------------------------------------------ melee
  { id: 'fists', name: 'Fists', category: 'melee', kind: 'melee', damage: 7, reach: 1.0, swing: 0.45, hitAt: 0.18, knock: 1.5, sound: 'punch', clips: ['jab', 'cross'] },
  // cricket bat: English willow, ~1.2 kg, 96.5 cm long (MCC Law 5: max 38 in)
  { id: 'bat', name: 'Gully Willow Bat', category: 'melee', kind: 'melee', damage: 32, reach: 1.6, swing: 0.75, hitAt: 0.32, knock: 5, sound: 'bat', clips: ['swing'], twoHanded: false },
  // field hockey stick: ~0.55 kg, 93 cm (FIH rules: max 105 cm)
  { id: 'hockey', name: 'Green Shirt Hockey Stick', category: 'melee', kind: 'melee', damage: 26, reach: 1.5, swing: 0.6, hitAt: 0.26, knock: 4, sound: 'bat', clips: ['swing'] },

  // ------------------------------------------------------------------ handguns
  // Glock 19 type: 9x19 mm 124 gr, ~360-375 m/s from a 102 mm barrel, 15-round magazine
  { id: 'pistol', name: 'Klok 19', category: 'pistols', kind: 'gun', auto: false, rpm: 400, mag: 15, reload: 1.6, muzzle: 370, drag: 0.0016, pellets: 1, spread: 0.03, aimSpread: 0.007, recoil: 0.028, damage: 26, head: 4, range: 200, sound: 'pistol', shell: 'small', start: 60, max: 250, flash: 0.6 },
  // Darra Adam Khel-made .357 Magnum revolver: 125 gr at ~440 m/s from a 4 in barrel, 6 shots
  { id: 'revolver', name: 'Darra .357 Thunder', category: 'pistols', kind: 'gun', auto: false, rpm: 150, mag: 6, reload: 3.0, muzzle: 440, drag: 0.002, pellets: 1, spread: 0.035, aimSpread: 0.005, recoil: 0.075, damage: 52, head: 3, range: 220, sound: 'revolver', shell: null, start: 24, max: 120, flash: 0.9 },

  // ------------------------------------------------------------------ SMG
  // Uzi type: 9x19 mm, open bolt, ~600 rpm, 32-round box, ~400 m/s from a 260 mm barrel
  { id: 'smg', name: 'Oozy 9', category: 'smgs', kind: 'gun', auto: true, rpm: 600, mag: 32, reload: 2.2, muzzle: 400, drag: 0.0016, pellets: 1, spread: 0.045, aimSpread: 0.02, recoil: 0.016, damage: 19, head: 3, range: 200, sound: 'smg', shell: 'small', start: 96, max: 400, twoHanded: true, flash: 0.7 },

  // ------------------------------------------------------------------ rifles
  // AKM type ("Kalashnikov", the Khyber Pass classic): 7.62x39 mm M43 at 715 m/s, 600 rpm,
  // 30-round magazine; ~520 m/s left at 300 m -> drag ~ ln(715/520)/300
  { id: 'rifle', name: 'Klashinkov AK-47 (Darra pattern)', category: 'rifles', kind: 'gun', auto: true, rpm: 600, mag: 30, reload: 2.5, muzzle: 715, drag: 0.00106, pellets: 1, spread: 0.035, aimSpread: 0.009, recoil: 0.026, damage: 34, head: 3.5, range: 600, sound: 'rifle', shell: 'rifle', start: 90, max: 360, twoHanded: true, tracerEvery: 3, flash: 1.1 },

  // ------------------------------------------------------------------ shotgun
  // Mossberg 500 type pump: 12 ga 2 3/4" 00 buck, 9 x 8.4 mm pellets at ~400 m/s; tube 5+1;
  // pattern ~ 1 inch per yard from a cylinder bore -> ~0.028 rad half-angle
  { id: 'shotgun', name: 'Mossbird 500 Pump', category: 'shotguns', kind: 'gun', auto: false, rpm: 75, mag: 6, reload: 3.3, perShell: 0.55, muzzle: 400, drag: 0.0094, pellets: 9, spread: 0.034, aimSpread: 0.028, recoil: 0.09, damage: 13, head: 2, range: 90, sound: 'shotgun', shell: 'shell', start: 24, max: 120, twoHanded: true, flash: 1.3 },

  // ------------------------------------------------------------------ sniper
  // Remington 700 type bolt action: .308 Win 168 gr at ~820-850 m/s, 4+1, ~0.5 MOA
  // (1 MOA = 0.29 mrad); ~650 m/s at 400 m -> drag ~ 0.00065
  { id: 'sniper', name: 'Remingtoon 700 .308', category: 'snipers', kind: 'gun', auto: false, rpm: 45, mag: 5, reload: 3.2, muzzle: 840, drag: 0.00065, pellets: 1, spread: 0.06, aimSpread: 0.00015, recoil: 0.07, damage: 115, head: 4, range: 1000, sound: 'sniper', shell: 'rifle', start: 20, max: 80, twoHanded: true, zoom: [4, 12], tracerEvery: 1, flash: 1.2 },

  // ------------------------------------------------------------------ heavy
  // RPG-7 type with a PG-7V-like rocket: launched at 115 m/s, sustainer motor lights ~11 m out
  // and burns to ~295 m/s, self-destructs at ~920 m (about 4.5 s). Reload ~4 s for a trained crew.
  { id: 'rpg', name: 'Rocket-Wala 7', category: 'heavy', kind: 'launcher', auto: false, rpm: 15, mag: 1, reload: 4, muzzle: 115, boost: 295, recoil: 0.05, damage: 0, power: 1.8, sound: 'rpg', start: 4, max: 20, twoHanded: true, flash: 2 },
  // M67 type fragmentation grenade: 400 g, 4-5.5 s fuse; a soldier throws it ~35 m
  { id: 'grenade', name: 'Anaar Grenade', category: 'throwables', kind: 'throw', fuse: 4.5, throwSpeed: 17, mass: 0.4, radius: 0.032, power: 1, start: 5, max: 25 },
  // bottle of petrol with a rag: shatters on impact and spreads burning fuel (~3 m pool)
  { id: 'molotov', name: 'Rooh-e-Aag Bottle', category: 'throwables', kind: 'throw', fuse: 0, throwSpeed: 14, mass: 0.75, radius: 0.045, fire: 9, fireRadius: 2.6, start: 5, max: 25 },
];

export const DEFS = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));

/** Order for scrolling through owned weapons. */
export const ORDER = WEAPONS.map((w) => w.id);

/** Seconds between shots. */
export const interval = (d) => (d.rpm ? 60 / d.rpm : 0.5);
