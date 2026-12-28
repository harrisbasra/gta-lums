// The fleet: vehicles you actually see around Lahore, with parody names and published figures.
// Sources are the makers' Pakistani brochures and spec sheets (Pak Suzuki, Indus Motor/Toyota, Honda
// Atlas, Atlas Honda, Yamaha Motor Pakistan) and road tests where stated. Figures marked "approx"
// are recalled or estimated from close relatives and should be treated as such; anything marked
// "guess" is a modelling estimate with no published source.
//
// Units: metres, kilograms, newtons, kW, rpm. Lengths are bumper to bumper.
// Tyre radius from the size code: R = rim(in) * 0.0127 + width(mm) * aspect / 100 000.

/** Unloaded tyre radius from an ISO size, e.g. tyre(205, 55, 16). */
export const tyre = (w, aspect, rim) => rim * 0.0127 + (w * aspect) / 100000;
/** Inch-sized bike/cart tyres, e.g. 2.50-17: section height ~ section width. */
export const tyreIn = (section, rim) => rim * 0.0127 + section * 0.0254 * 0.95;

// Lahore paint: white, silver, black, grey and maroon dominate any car park (eyeballed in DHA and
// at LUMS; a guess at the shares).
export const PAINT = [
  ['#f2f2ef', 30], ['#c9ccd0', 22], ['#16181b', 14], ['#6f7377', 12], ['#5e1622', 8],
  ['#2b3a55', 4], ['#8a8f85', 3], ['#b9a98d', 3], ['#7d1d1d', 2], ['#1f4a3a', 2],
];
export const BIKE_PAINT = [['#b3121b', 55], ['#16181b', 30], ['#1d3c8f', 10], ['#c9ccd0', 5]];

export const SPECS = {
  // ------------------------------------------------------------------------------------------
  // Suzuki Mehran VX (Pak Suzuki 1989-2019, the Maruti 800 / SS80 Alto). Brochure: 3300 x 1405 x
  // 1410 mm, wheelbase 2175, tracks 1215/1200, ground clearance 170, kerb 650 kg, F8B 796 cc 3-cyl
  // EFI 29 kW (39 hp) @ 5500, 59 Nm @ 3000 (approx), 4-speed manual, 145/70 R12, min turning radius
  // 4.4 m, drum rears, no ABS. Gear ratios are the Maruti 800 4-speed (approx).
  mehran: {
    name: 'Zuzuki Mehrban', kind: 'car', style: 'mehran', seats: 4,
    dims: { length: 3.30, width: 1.405, height: 1.41, wheelbase: 2.175, trackF: 1.215, trackR: 1.20, clearance: 0.17, overhangF: 0.55 },
    mass: 650, frontWeight: 0.60, cgHeight: 0.52, // 60/40 for a front-engined FWD micro (guess); CG approx
    tyres: { rF: tyre(145, 70, 12), rR: tyre(145, 70, 12), width: 0.145, wheelMass: 11 },
    engine: { fuel: 'petrol', idle: 850, redline: 6000, limiter: 6300, torque: [59, 3000, 3000], power: [29, 5500], inertia: 0.07, lowEnd: 0.7 },
    trans: { type: 'manual', coupling: 'clutch', ratios: [3.579, 2.094, 1.409, 0.971], reverse: 3.727, final: 4.353, eff: 0.92, shiftTime: 0.55 },
    drive: 'rwd', // the Mehran is front-engined, rear-wheel drive (like the SS80 Alto)
    brakes: { maxG: 1.0, bias: 0.68, abs: false }, // front disc / rear drum, no servo on early cars (approx)
    steer: { turnRadius: 4.4, rate: 1.4 },
    aero: { cd: 0.40 }, // guess for a 1979 box
    susp: { fF: 1.45, fR: 1.55, zeta: 0.32, bump: 0.08, droop: 0.10, rollGradient: 6.5 },
    tyre: { mu: 0.95, kappaPeak: 0.12, alphaPeak: 8.5 },
    published: { zeroTo100: 19.0, topSpeed: 125, note: '0-100 approx (Maruti 800 MPFI road tests 18-20 s); top ~125 km/h' },
    weight: 18, // spawn weight: Mehrans are everywhere
  },
  // Suzuki Alto VXR (Pak Suzuki 2019-, Japanese 8th gen). Brochure: 3395 x 1475 x 1475 mm,
  // wheelbase 2460, tracks 1295/1290, clearance 155, kerb 650 kg, R06A 658 cc 3-cyl 29 kW (39 hp)
  // @ 6000, 56 Nm @ 3500, 5-speed manual, 145/80 R13, turning radius 4.2 m. Ratios approx (Alto F 5MT).
  alto: {
    name: 'Zuzuki Aalto', kind: 'car', style: 'alto', seats: 4,
    dims: { length: 3.395, width: 1.475, height: 1.475, wheelbase: 2.46, trackF: 1.295, trackR: 1.29, clearance: 0.155, overhangF: 0.48 },
    mass: 650, frontWeight: 0.62, cgHeight: 0.53,
    tyres: { rF: tyre(145, 80, 13), rR: tyre(145, 80, 13), width: 0.145, wheelMass: 12 },
    engine: { fuel: 'petrol', idle: 800, redline: 6500, limiter: 6800, torque: [56, 3500, 3500], power: [29, 6000], inertia: 0.06, lowEnd: 0.72 },
    trans: { type: 'manual', coupling: 'clutch', ratios: [3.545, 1.904, 1.240, 0.914, 0.717], reverse: 3.272, final: 4.588, eff: 0.93, shiftTime: 0.45 },
    drive: 'fwd',
    brakes: { maxG: 1.1, bias: 0.70, abs: false },
    steer: { turnRadius: 4.2, rate: 1.4 },
    aero: { cd: 0.34 }, // approx
    susp: { fF: 1.4, fR: 1.5, zeta: 0.3, bump: 0.08, droop: 0.10, rollGradient: 6 },
    tyre: { mu: 0.95, kappaPeak: 0.12, alphaPeak: 8.5 },
    published: { zeroTo100: 15.5, topSpeed: 140, note: 'approx (owner/YouTube timings 15-16 s, ~140 km/h)' },
    weight: 16,
  },
  // Toyota Corolla E210 sedan, 1.8 CVT. Toyota spec sheet: 4630 x 1780 x 1435 mm, wheelbase 2700,
  // tracks 1531/1544, kerb ~1310 kg, 2ZR-FAE 1798 cc 103 kW (138 hp) @ 6400, 173 Nm @ 4000, CVT
  // (ratio spread 2.480-0.396, final 5.698, approx), 205/55 R16, turning radius 5.3 m, ABS, Cd 0.29
  // (approx). Car and Driver measured 0-60 mph in 9.6 s for the 1.8 CVT sedan (2020 Corolla LE).
  corolla: {
    name: 'Toyoka Karolla', kind: 'car', style: 'sedan', seats: 5,
    dims: { length: 4.63, width: 1.78, height: 1.435, wheelbase: 2.70, trackF: 1.531, trackR: 1.544, clearance: 0.135, overhangF: 0.93 },
    mass: 1310, frontWeight: 0.61, cgHeight: 0.54,
    tyres: { rF: tyre(205, 55, 16), rR: tyre(205, 55, 16), width: 0.205, wheelMass: 19 },
    engine: { fuel: 'petrol', idle: 700, redline: 6600, limiter: 6800, torque: [173, 4000, 4000], power: [103, 6400], inertia: 0.13, lowEnd: 0.74 },
    trans: { type: 'cvt', coupling: 'tc', cvt: [2.480, 0.396], reverse: 2.604, final: 5.698, eff: 0.88, stall: 2300 },
    drive: 'fwd',
    brakes: { maxG: 1.35, bias: 0.70, abs: true }, // maxG: hydraulic capacity at full pedal (beyond grip; ABS limits it)
    steer: { turnRadius: 5.3, rate: 1.2 },
    aero: { cd: 0.29 },
    susp: { fF: 1.25, fR: 1.4, zeta: 0.3, bump: 0.085, droop: 0.11, rollGradient: 5 },
    tyre: { mu: 1.1, kappaPeak: 0.11, alphaPeak: 7.5 }, // modern 205/55R16 touring tyre, dry,
    published: { zeroTo100: 10.2, topSpeed: 195, note: 'C&D 0-60 mph 9.6 s (=~10.2 s 0-100); Toyota EU 1.8 top ~ 195 km/h (approx)' },
    weight: 14,
  },
  // Honda Civic 11th gen (FE), 1.5 turbo CVT as sold in Pakistan (RS). Honda spec: 4678 x 1802 x
  // 1415 mm, wheelbase 2735, tracks 1547/1575, kerb ~1350 kg, L15B7 1498 cc turbo 131 kW (176 hp) @
  // 6000, 240 Nm @ 1700-4500, CVT (2.526-0.408, final 4.81, approx), 215/50 R17, turning radius 5.7 m,
  // ABS. Car and Driver: 2022 Civic 1.5T sedan 0-60 mph 6.9 s (=~7.4 s 0-100).
  civic: {
    name: 'Hondu Civvic', kind: 'car', style: 'fastback', seats: 5,
    dims: { length: 4.678, width: 1.802, height: 1.415, wheelbase: 2.735, trackF: 1.547, trackR: 1.575, clearance: 0.13, overhangF: 0.93 },
    mass: 1350, frontWeight: 0.61, cgHeight: 0.52,
    tyres: { rF: tyre(215, 50, 17), rR: tyre(215, 50, 17), width: 0.215, wheelMass: 21 },
    engine: { fuel: 'turbo', idle: 700, redline: 6500, limiter: 6700, torque: [240, 1700, 4500], power: [131, 6000], inertia: 0.13, lowEnd: 0.55 },
    trans: { type: 'cvt', coupling: 'tc', cvt: [2.526, 0.408], reverse: 1.833, final: 4.81, eff: 0.88, stall: 2500 },
    drive: 'fwd',
    brakes: { maxG: 1.4, bias: 0.70, abs: true },
    steer: { turnRadius: 5.7, rate: 1.25 },
    aero: { cd: 0.28 }, // approx
    susp: { fF: 1.35, fR: 1.5, zeta: 0.32, bump: 0.08, droop: 0.10, rollGradient: 4.5 },
    tyre: { mu: 1.12, kappaPeak: 0.11, alphaPeak: 7 },
    published: { zeroTo100: 7.4, topSpeed: 200, note: 'C&D 0-60 mph 6.9 s; top ~200 km/h (approx)' },
    weight: 10,
  },
  // Honda Civic Type R (FL5, 2023-). Honda press kit: 4594 x 1890 x 1407 mm, wheelbase 2735, tracks
  // 1625/1615, kerb 1429 kg (US), K20C1 1996 cc turbo 235 kW (315 hp) @ 6500, 420 Nm @ 2600-4000,
  // 6-speed manual (ratios 3.625/2.115/1.529/1.125/0.911/0.734, final 4.105: the FK8 box, approx),
  // 265/30 R19, Brembo fronts, ABS; Honda quotes 0-100 km/h 5.4 s and 275 km/h. Turning radius and
  // chassis rates approx. The real car has a helical LSD; here it gets the open diff plus traction
  // control. Not parked anywhere: the ROCKET cheat brings one.
  typer: {
    name: 'Hondu Civvic Type-Arr', kind: 'car', style: 'fastback', look: 'typer', seats: 4, // look: the hatchback body kit (models only)
    dims: { length: 4.594, width: 1.89, height: 1.407, wheelbase: 2.735, trackF: 1.625, trackR: 1.615, clearance: 0.125, overhangF: 0.93 },
    mass: 1429, frontWeight: 0.62, cgHeight: 0.5,
    tyres: { rF: tyre(265, 30, 19), rR: tyre(265, 30, 19), width: 0.265, wheelMass: 22 },
    engine: { fuel: 'turbo', idle: 800, redline: 7000, limiter: 7200, torque: [420, 2600, 4000], power: [235, 6500], inertia: 0.12, lowEnd: 0.5 },
    trans: { type: 'manual', coupling: 'clutch', ratios: [3.625, 2.115, 1.529, 1.125, 0.911, 0.734], reverse: 3.4, final: 4.105, eff: 0.92, shiftTime: 0.25 },
    drive: 'fwd',
    brakes: { maxG: 1.6, bias: 0.72, abs: true },
    steer: { turnRadius: 6.1, rate: 1.5 },
    aero: { cd: 0.3 }, // approx
    susp: { fF: 1.7, fR: 1.85, zeta: 0.38, bump: 0.06, droop: 0.08, rollGradient: 3 },
    tyre: { mu: 1.22, kappaPeak: 0.1, alphaPeak: 6.5 }, // Michelin Pilot Sport 4S class, dry
    published: { zeroTo100: 5.4, topSpeed: 275, note: 'Honda: 0-100 5.4 s, 275 km/h' },
    weight: 0,
  },
  // Toyota Hilux Revo (8th gen AN120) 2.8 double cab, automatic. Toyota spec: 5325 x 1855 x 1815 mm,
  // wheelbase 3085, tracks 1540/1550, clearance 279 (approx), kerb ~2085 kg, 1GD-FTV 2755 cc diesel
  // 130 kW (174 hp) @ 3400, 450 Nm @ 1600-2400 (auto), AC60 6-speed auto 3.600/2.090/1.488/1.000/
  // 0.687/0.580, R 3.732, final 3.909, 265/65 R17, turning radius 6.4 m, ABS. Leaf-sprung rear.
  hilux: {
    name: 'Toyoka Highlux Rewo', kind: 'car', style: 'pickup', seats: 5,
    dims: { length: 5.325, width: 1.855, height: 1.815, wheelbase: 3.085, trackF: 1.54, trackR: 1.55, clearance: 0.28, overhangF: 0.92 },
    mass: 2085, frontWeight: 0.58, cgHeight: 0.78,
    tyres: { rF: tyre(265, 65, 17), rR: tyre(265, 65, 17), width: 0.265, wheelMass: 34 },
    engine: { fuel: 'diesel', idle: 750, redline: 3800, limiter: 4000, torque: [450, 1600, 2400], power: [130, 3400], inertia: 0.30, lowEnd: 0.5 },
    trans: { type: 'auto', coupling: 'tc', ratios: [3.600, 2.090, 1.488, 1.000, 0.687, 0.580], reverse: 3.732, final: 3.909, eff: 0.87, shiftTime: 0.35, stall: 2100 },
    drive: 'rwd', // 4x4 in 2H for town driving
    brakes: { maxG: 1.3, bias: 0.72, abs: true },
    steer: { turnRadius: 6.4, rate: 1.0 },
    aero: { cd: 0.42 }, // approx for a double cab
    susp: { fF: 1.3, fR: 1.6, zeta: 0.3, bump: 0.10, droop: 0.14, rollGradient: 7 },
    tyre: { mu: 1.02, kappaPeak: 0.12, alphaPeak: 8 },
    published: { zeroTo100: 10.9, topSpeed: 175, note: 'approx (Australian road tests 10.5-11.5 s); ~175 km/h' },
    weight: 2,
  },
  // Toyota Fortuner (AN160) 2.8 diesel auto. Toyota spec: 4795 x 1855 x 1835 mm, wheelbase 2745,
  // tracks 1545/1555, kerb ~2135 kg, same 1GD-FTV 130 kW / 450 Nm and AC60 6AT (final 3.727,
  // approx), 265/60 R18, turning radius 5.8 m, ABS.
  fortuner: {
    name: 'Toyoka Fortunate', kind: 'car', style: 'suv', seats: 7,
    dims: { length: 4.795, width: 1.855, height: 1.835, wheelbase: 2.745, trackF: 1.545, trackR: 1.555, clearance: 0.225, overhangF: 0.92 },
    mass: 2135, frontWeight: 0.55, cgHeight: 0.76,
    tyres: { rF: tyre(265, 60, 18), rR: tyre(265, 60, 18), width: 0.265, wheelMass: 35 },
    engine: { fuel: 'diesel', idle: 750, redline: 3800, limiter: 4000, torque: [450, 1600, 2400], power: [130, 3400], inertia: 0.30, lowEnd: 0.5 },
    trans: { type: 'auto', coupling: 'tc', ratios: [3.600, 2.090, 1.488, 1.000, 0.687, 0.580], reverse: 3.732, final: 3.727, eff: 0.87, shiftTime: 0.35, stall: 2100 },
    drive: 'rwd',
    brakes: { maxG: 1.3, bias: 0.70, abs: true },
    steer: { turnRadius: 5.8, rate: 1.0 },
    aero: { cd: 0.38 }, // approx
    susp: { fF: 1.3, fR: 1.45, zeta: 0.3, bump: 0.10, droop: 0.13, rollGradient: 7 },
    tyre: { mu: 1.02, kappaPeak: 0.12, alphaPeak: 8 },
    published: { zeroTo100: 10.5, topSpeed: 180, note: 'approx (Indian/Thai road tests ~10.5 s); ~180 km/h' },
    weight: 6,
  },
  // Honda CD 70 (Atlas Honda). Brochure: 72 cc 4-stroke single, ~4.1 kW @ 7500 (approx), 4-speed
  // rotary box with automatic (centrifugal) clutch, 2.25-17 / 2.50-17 tyres, dry 82 kg, L 1897,
  // W 750, H 1022, wheelbase ~1193 (approx), drum brakes. Primary/gear/final ratios are the Honda
  // 70 cc horizontal-engine family (C70/CD70) as recalled, top gear chosen so ~8000 rpm gives the
  // published ~75 km/h: approx.
  cd70: {
    name: 'Hondu SD 70', kind: 'bike', style: 'cd70', seats: 2,
    dims: { length: 1.897, width: 0.75, height: 1.022, wheelbase: 1.193, trackF: 0, trackR: 0, clearance: 0.135, overhangF: 0.36 },
    mass: 82, frontWeight: 0.42, cgHeight: 0.48, // with rider the CG rises (handled at runtime)
    tyres: { rF: tyreIn(2.25, 17), rR: tyreIn(2.50, 17), width: 0.06, wheelMass: 5, crown: 0.03 },
    engine: { fuel: 'petrol', idle: 1400, redline: 8500, limiter: 9000, torque: [5.4, 5500, 5500], power: [4.1, 7500], inertia: 0.008, lowEnd: 0.65 },
    trans: { type: 'manual', coupling: 'centrifugal', primary: 4.058, ratios: [3.272, 1.937, 1.350, 0.956], reverse: 0, final: 2.928, eff: 0.9, shiftTime: 0.2 },
    drive: 'rear',
    brakes: { maxG: 0.6, bias: 0.6, abs: false }, // 110 mm drums
    steer: { turnRadius: 1.9, rate: 2.2, lock: 0.7 },
    aero: { cd: 0.9, area: 0.6 }, // upright rider, approx
    susp: { fF: 1.6, fR: 1.9, zeta: 0.3, bump: 0.07, droop: 0.06 },
    tyre: { mu: 0.9, kappaPeak: 0.12, alphaPeak: 6, camber: 0.85 },
    published: { zeroTo100: null, topSpeed: 75, note: 'Atlas Honda / owner tests: ~75 km/h top' },
    weight: 14,
  },
  // Yamaha YBR 125 (Yamaha Motor Pakistan). Brochure: 124 cc single, 7.3 kW (9.9 PS) @ 7800,
  // 10.1 Nm @ 6000 (approx), 5-speed with manual clutch, 2.75-18 / 90/90-18, ~113 kg wet,
  // L 1980, W 745, H 1080, wheelbase 1290, front disc. Ratios approx (YBR125 manual).
  ybr125: {
    name: 'Yamahaa YBX 125', kind: 'bike', style: 'ybr', seats: 2,
    dims: { length: 1.98, width: 0.745, height: 1.08, wheelbase: 1.29, trackF: 0, trackR: 0, clearance: 0.165, overhangF: 0.36 },
    mass: 113, frontWeight: 0.45, cgHeight: 0.5,
    tyres: { rF: tyreIn(2.75, 18), rR: 0.2286 + 0.081, width: 0.08, wheelMass: 6, crown: 0.04 },
    engine: { fuel: 'petrol', idle: 1400, redline: 9000, limiter: 9500, torque: [10.1, 6000, 6000], power: [7.3, 7800], inertia: 0.012, lowEnd: 0.6 },
    trans: { type: 'manual', coupling: 'clutch', primary: 3.4, ratios: [2.643, 1.778, 1.316, 1.045, 0.875], reverse: 0, final: 3.214, eff: 0.9, shiftTime: 0.15 },
    drive: 'rear',
    brakes: { maxG: 0.85, bias: 0.7, abs: false }, // 245 mm disc front, drum rear
    steer: { turnRadius: 2.1, rate: 2.2, lock: 0.65 },
    aero: { cd: 0.75, area: 0.58 }, // upright rider, approx
    susp: { fF: 1.6, fR: 1.9, zeta: 0.3, bump: 0.08, droop: 0.06 },
    tyre: { mu: 0.95, kappaPeak: 0.12, alphaPeak: 6, camber: 0.9 },
    published: { zeroTo100: null, topSpeed: 100, note: 'owner GPS runs ~100 km/h (speedometers read ~108)' },
    weight: 8,
  },
  // Auto-rickshaw (the Lahore three-wheeler, e.g. Sazgar / Bajaj RE-type 4-stroke ~200 cc).
  // Approx figures (Bajaj RE 4S class): ~7 kW @ 5000, ~16 Nm @ 3500, 4-speed, kerb ~370 kg,
  // L 2.63, W 1.30, H 1.70, wheelbase 2.0, rear track 1.15, 4.00-8 tyres, top ~60 km/h.
  rickshaw: {
    name: 'Chingchi Rickshaw', kind: 'rickshaw', style: 'rickshaw', seats: 4,
    dims: { length: 2.63, width: 1.30, height: 1.70, wheelbase: 2.0, trackF: 0, trackR: 1.15, clearance: 0.17, overhangF: 0.28 },
    mass: 370, frontWeight: 0.32, cgHeight: 0.62,
    tyres: { rF: tyreIn(4.0, 8), rR: tyreIn(4.0, 8), width: 0.1, wheelMass: 7 },
    engine: { fuel: 'petrol', idle: 1200, redline: 5600, limiter: 6000, torque: [16, 3500, 3500], power: [7, 5000], inertia: 0.03, lowEnd: 0.7 },
    trans: { type: 'manual', coupling: 'clutch', ratios: [4.6, 2.75, 1.75, 1.18], reverse: 4.0, final: 6.0, eff: 0.88, shiftTime: 0.5 },
    drive: 'rwd',
    brakes: { maxG: 0.55, bias: 0.4, abs: false }, // drums all round
    steer: { turnRadius: 2.9, rate: 1.8 },
    aero: { cd: 0.75 }, // open sides, guess
    susp: { fF: 1.7, fR: 1.8, zeta: 0.3, bump: 0.08, droop: 0.08, rollGradient: 6 },
    tyre: { mu: 0.85, kappaPeak: 0.12, alphaPeak: 8 },
    published: { zeroTo100: null, topSpeed: 60, note: 'approx ~60 km/h' },
    weight: 0,
  },
  // Campus utility cart (Club Car / E-Z-GO class, electric). Typical published figures: 48 V,
  // ~3.7 kW peak motor, governed to ~19.3 km/h (12 mph), rear axle 12.44:1, 18x8.50-8 tyres,
  // kerb ~ 330 kg (with batteries), L 2.39, W 1.20, H 1.76, wheelbase 1.65, tracks 0.88/0.98.
  cart: {
    name: 'Campus Kart', kind: 'cart', style: 'cart', seats: 2,
    dims: { length: 2.39, width: 1.20, height: 1.76, wheelbase: 1.65, trackF: 0.88, trackR: 0.98, clearance: 0.11, overhangF: 0.33 },
    mass: 330, frontWeight: 0.42, cgHeight: 0.5,
    tyres: { rF: 0.2286, rR: 0.2286, width: 0.2, wheelMass: 9 },
    engine: { fuel: 'electric', idle: 0, redline: 2750, limiter: 2750, torque: [18, 0, 1900], power: [3.6, 1900], inertia: 0.01, lowEnd: 1 },
    trans: { type: 'direct', coupling: 'none', ratios: [1], reverse: 1, final: 12.44, eff: 0.9 },
    drive: 'rwd',
    brakes: { maxG: 0.6, bias: 0.3, abs: false }, // rear drums only on many carts; front share small
    steer: { turnRadius: 3.0, rate: 1.6 },
    aero: { cd: 0.9 }, // guess
    susp: { fF: 1.8, fR: 1.9, zeta: 0.35, bump: 0.06, droop: 0.06, rollGradient: 6 },
    tyre: { mu: 0.85, kappaPeak: 0.13, alphaPeak: 9 },
    published: { zeroTo100: null, topSpeed: 19.3, note: 'governed 12 mph' },
    weight: 0,
  },
  // ------------------------------------------------------------------------------------------
  // Honda City (GM6, assembled by Honda Atlas 2021-, the Pakistani "6th generation"), 1.2 CVT. Honda
  // Atlas spec sheet (honda.com.pk): 4440 x 1694 x 1477 mm, wheelbase 2600, 1199 cc SOHC i-VTEC 4-cyl,
  // 88 hp (66 kW) @ 6000, 110 Nm @ 4800, CVT, 175/65 R15, ABS; kerb 1065-1178 kg depending on source
  // (gari.pk 1178, ProPakistani 1029-1165): 1100 used. Tracks, CVT spread, final drive and turning
  // radius approx (Jazz/City GM family). 0-100 approx (owner timings 13-14 s).
  city: {
    name: 'Hondu Citty', kind: 'car', style: 'city', seats: 5,
    dims: { length: 4.44, width: 1.694, height: 1.477, wheelbase: 2.60, trackF: 1.475, trackR: 1.465, clearance: 0.165, overhangF: 0.86 },
    mass: 1100, frontWeight: 0.62, cgHeight: 0.54,
    tyres: { rF: tyre(175, 65, 15), rR: tyre(175, 65, 15), width: 0.175, wheelMass: 16 },
    engine: { fuel: 'petrol', idle: 750, redline: 6500, limiter: 6800, torque: [110, 4800, 4800], power: [66, 6000], inertia: 0.1, lowEnd: 0.72 },
    trans: { type: 'cvt', coupling: 'tc', cvt: [2.526, 0.407], reverse: 1.9, final: 5.25, eff: 0.88, stall: 2300 },
    drive: 'fwd',
    brakes: { maxG: 1.25, bias: 0.7, abs: true },
    steer: { turnRadius: 5.3, rate: 1.25 },
    aero: { cd: 0.31 }, // approx
    susp: { fF: 1.3, fR: 1.45, zeta: 0.3, bump: 0.085, droop: 0.11, rollGradient: 5.5 },
    tyre: { mu: 1.0, kappaPeak: 0.12, alphaPeak: 8 },
    published: { zeroTo100: 13.5, topSpeed: 175, note: 'approx (owner timings 13-14 s; ~175 km/h)' },
    weight: 12,
  },
  // Suzuki Bolan (Carry ST308 van, Pak Suzuki). Pak Suzuki brochure (Bolan flyer, Apr 2022): 3255 x
  // 1395 x 1845 mm, wheelbase 1840, F8B 796 cc 3-cyl 27.5 kW (37 hp) @ 5000, 62 Nm, 4-speed manual,
  // rear-wheel drive, 5.00-10 tyres, ground clearance 140 (PakWheels). PakWheels lists kerb 550 kg,
  // which looks like a misprint (the Carry ST100 is ~780 kg): 760 kg used (approx). Gear ratios are
  // the Mehran's 4-speed (same F8B family) with a shorter final drive (approx).
  bolan: {
    name: 'Zuzuki Bolaan', kind: 'car', style: 'van', seats: 7,
    dims: { length: 3.255, width: 1.395, height: 1.845, wheelbase: 1.84, trackF: 1.205, trackR: 1.2, clearance: 0.14, overhangF: 0.5 },
    mass: 760, frontWeight: 0.52, cgHeight: 0.78,
    tyres: { rF: tyreIn(5.0, 10), rR: tyreIn(5.0, 10), width: 0.13, wheelMass: 9 },
    engine: { fuel: 'petrol', idle: 850, redline: 5800, limiter: 6100, torque: [62, 3000, 3000], power: [27.5, 5000], inertia: 0.07, lowEnd: 0.7 },
    trans: { type: 'manual', coupling: 'clutch', ratios: [3.579, 2.094, 1.409, 1.0], reverse: 3.727, final: 5.125, eff: 0.92, shiftTime: 0.6 },
    drive: 'rwd',
    brakes: { maxG: 0.9, bias: 0.65, abs: false },
    steer: { turnRadius: 4.1, rate: 1.3 },
    aero: { cd: 0.45 }, // guess for a one-box van
    susp: { fF: 1.5, fR: 1.7, zeta: 0.3, bump: 0.08, droop: 0.1, rollGradient: 7.5 },
    tyre: { mu: 0.9, kappaPeak: 0.12, alphaPeak: 9 },
    published: { zeroTo100: null, topSpeed: 100, note: 'approx ~100 km/h' },
    weight: 6,
  },
  // Toyota Hiace (H200) commuter, high roof, 2.7 petrol manual: the university shuttle. Toyota spec:
  // 5380 x 1880 x 2285 mm, wheelbase 3110, 2TR-FE 2694 cc 111 kW @ 5200, 241 Nm @ 3800, 5-speed
  // manual, 195/80 R15C, minimum turning radius 6.3 m (approx), 15 seats. Kerb ~2100 kg, tracks,
  // ratios and final drive approx (H200 5MT).
  hiace: {
    name: 'Toyoka Hiyace', kind: 'car', style: 'hiace', seats: 15,
    dims: { length: 5.38, width: 1.88, height: 2.285, wheelbase: 3.11, trackF: 1.655, trackR: 1.65, clearance: 0.185, overhangF: 0.95 },
    mass: 2100, frontWeight: 0.52, cgHeight: 0.95,
    tyres: { rF: tyre(195, 80, 15), rR: tyre(195, 80, 15), width: 0.195, wheelMass: 24 },
    engine: { fuel: 'petrol', idle: 700, redline: 5200, limiter: 5500, torque: [241, 3800, 3800], power: [111, 5200], inertia: 0.2, lowEnd: 0.7 },
    trans: { type: 'manual', coupling: 'clutch', ratios: [4.313, 2.33, 1.436, 1.0, 0.838], reverse: 4.22, final: 4.875, eff: 0.9, shiftTime: 0.55 },
    drive: 'rwd',
    brakes: { maxG: 1.1, bias: 0.68, abs: true },
    steer: { turnRadius: 6.3, rate: 1.0 },
    aero: { cd: 0.42 }, // approx
    susp: { fF: 1.25, fR: 1.55, zeta: 0.3, bump: 0.09, droop: 0.12, rollGradient: 7 },
    tyre: { mu: 0.95, kappaPeak: 0.12, alphaPeak: 8.5 },
    published: { zeroTo100: 15.5, topSpeed: 150, note: 'approx (road tests ~15 s; ~150 km/h)' },
    weight: 0,
  },
  // Toyota Coaster (B50 / B60), the LUMS bus. Toyota spec (approx; Pakistani buses vary): 6990 x 2025
  // x 2620 mm, wheelbase 3935, 1HZ 4164 cc diesel 96 kW @ 3800, 285 Nm @ 2200, 5-speed manual,
  // 7.50 R16 LT (dual rear), kerb ~3800 kg (approx), turning radius 6.5 m (approx), 29 seats. Ratios
  // and final drive approx.
  coaster: {
    name: 'Toyoka Koaster', kind: 'car', style: 'coaster', seats: 29,
    dims: { length: 6.99, width: 2.025, height: 2.62, wheelbase: 3.935, trackF: 1.69, trackR: 1.495, clearance: 0.2, overhangF: 1.05 },
    mass: 3800, frontWeight: 0.4, cgHeight: 1.05,
    tyres: { rF: tyreIn(7.5, 16), rR: tyreIn(7.5, 16), width: 0.215, wheelMass: 45 },
    engine: { fuel: 'diesel', idle: 650, redline: 3800, limiter: 4000, torque: [285, 2200, 2200], power: [96, 3800], inertia: 0.5, lowEnd: 0.6 },
    trans: { type: 'manual', coupling: 'clutch', ratios: [5.016, 2.672, 1.585, 1.0, 0.783], reverse: 5.0, final: 4.875, eff: 0.88, shiftTime: 0.8 },
    drive: 'rwd',
    brakes: { maxG: 0.85, bias: 0.6, abs: false },
    steer: { turnRadius: 6.5, rate: 0.9 },
    aero: { cd: 0.6 }, // guess for a flat-fronted bus
    susp: { fF: 1.25, fR: 1.45, zeta: 0.3, bump: 0.09, droop: 0.12, rollGradient: 6 },
    tyre: { mu: 0.9, kappaPeak: 0.12, alphaPeak: 9 },
    published: { zeroTo100: null, topSpeed: 115, note: 'approx ~115 km/h' },
    weight: 0,
  },
  // Honda CG 125 (Atlas Honda): 124 cc air-cooled OHV single, ~8 kW (10.7 hp) @ 9000, ~9.5 Nm @ 7000
  // (approx), 4-speed with a wet multi-plate clutch, 2.50-18 / 2.75-18 tyres, drums, dry ~104 kg,
  // L 1945, W 750, H 1060, wheelbase 1230 (approx). Ratios approx (CG125 family).
  cg125: {
    name: 'Hondu SG 125', kind: 'bike', style: 'cg125', seats: 2,
    dims: { length: 1.945, width: 0.75, height: 1.06, wheelbase: 1.23, trackF: 0, trackR: 0, clearance: 0.16, overhangF: 0.36 },
    mass: 108, frontWeight: 0.43, cgHeight: 0.5,
    tyres: { rF: tyreIn(2.5, 18), rR: tyreIn(2.75, 18), width: 0.07, wheelMass: 6, crown: 0.035 },
    engine: { fuel: 'petrol', idle: 1300, redline: 9000, limiter: 9500, torque: [9.5, 7000, 7000], power: [8, 9000], inertia: 0.011, lowEnd: 0.65 },
    trans: { type: 'manual', coupling: 'clutch', primary: 3.333, ratios: [2.769, 1.722, 1.272, 1.0], reverse: 0, final: 2.5, eff: 0.9, shiftTime: 0.18 },
    drive: 'rear',
    brakes: { maxG: 0.7, bias: 0.6, abs: false },
    steer: { turnRadius: 2.0, rate: 2.2, lock: 0.68 },
    aero: { cd: 0.85, area: 0.6 },
    susp: { fF: 1.6, fR: 1.9, zeta: 0.3, bump: 0.08, droop: 0.06 },
    tyre: { mu: 0.92, kappaPeak: 0.12, alphaPeak: 6, camber: 0.88 },
    published: { zeroTo100: null, topSpeed: 95, note: 'owner GPS runs ~90-100 km/h (approx)' },
    weight: 6,
  },
  // Loader rickshaw (the Qingqi / Sazgar-type motorcycle loader you see hauling everything in Lahore):
  // motorcycle front end with a bench cab, flat steel cargo bed over a live rear axle. All approx
  // (dealer listings for 150 cc loaders): 150 cc 4-stroke ~5.5 kW @ 7500, ~8.5 Nm @ 6000, 4-speed +
  // reverse, kerb ~320 kg, L 3.3, W 1.35, H 1.55, wheelbase 2.2, rear track 1.2, 4.00-12 tyres, ~55 km/h.
  loader: {
    name: 'Chingchi Loader', kind: 'rickshaw', style: 'loader', seats: 2,
    dims: { length: 3.3, width: 1.35, height: 1.55, wheelbase: 2.2, trackF: 0, trackR: 1.2, clearance: 0.18, overhangF: 0.3 },
    mass: 320, frontWeight: 0.3, cgHeight: 0.5, // empty, the mass is the low chassis and bed (guess)
    tyres: { rF: tyreIn(4.0, 12), rR: tyreIn(4.0, 12), width: 0.1, wheelMass: 8 },
    engine: { fuel: 'petrol', idle: 1300, redline: 8000, limiter: 8500, torque: [8.5, 6000, 6000], power: [5.5, 7500], inertia: 0.015, lowEnd: 0.65 },
    trans: { type: 'manual', coupling: 'clutch', primary: 3.0, ratios: [3.0, 1.85, 1.3, 0.96], reverse: 3.0, final: 4.1, eff: 0.88, shiftTime: 0.45 },
    drive: 'rwd',
    brakes: { maxG: 0.55, bias: 0.35, abs: false },
    steer: { turnRadius: 3.4, rate: 1.8 },
    aero: { cd: 0.8 }, // guess
    susp: { fF: 1.7, fR: 1.9, zeta: 0.3, bump: 0.08, droop: 0.08, rollGradient: 6.5 },
    tyre: { mu: 0.85, kappaPeak: 0.12, alphaPeak: 8 },
    published: { zeroTo100: null, topSpeed: 55, note: 'approx ~55 km/h' },
    weight: 0,
  },
  // Roadster bicycle (the black Sohrab-type "28-inch" every chowkidar and student rides). Frame and
  // wheels: 28 x 1-1/2 (ISO 40-635: R = 0.3175 + 0.038), ~18 kg, wheelbase ~1.12 m, 44/18 gearing.
  // The "engine" is the rider at the cranks: ~45 Nm at the crank up to 55 rpm, then constant power
  // ~0.25 kW (a fit adult's few-minute effort; Wilson, Bicycling Science, 3rd ed.), cadence cut at
  // 130 rpm; crank-to-wheel ratio 18/44. Rim brakes (~0.5 g). No reverse: you walk it back.
  bicycle: {
    name: 'Sohraab Roadster', kind: 'bike', style: 'bicycle', seats: 1,
    dims: { length: 1.85, width: 0.6, height: 1.1, wheelbase: 1.12, trackF: 0, trackR: 0, clearance: 0.25, overhangF: 0.38 },
    mass: 18, frontWeight: 0.45, cgHeight: 0.6,
    tyres: { rF: 0.355, rR: 0.355, width: 0.04, wheelMass: 1.8, crown: 0.02 },
    engine: { fuel: 'electric', idle: 0, redline: 130, limiter: 130, torque: [45, 0, 55], power: [0.25, 55], inertia: 0.004, lowEnd: 1 },
    trans: { type: 'direct', coupling: 'none', ratios: [1], reverse: 0, final: 18 / 44, eff: 0.95 },
    drive: 'rear',
    brakes: { maxG: 0.5, bias: 0.6, abs: false },
    steer: { turnRadius: 2.2, rate: 2.2, lock: 0.6 },
    aero: { cd: 1.0, area: 0.5 }, // upright rider (Bicycling Science: CdA ~0.5 m^2 upright)
    susp: { fF: 2.2, fR: 2.4, zeta: 0.35, bump: 0.03, droop: 0.02 },
    tyre: { mu: 0.85, kappaPeak: 0.12, alphaPeak: 6, camber: 0.9 },
    published: { zeroTo100: null, topSpeed: 27, note: 'approx: a roadster ridden hard tops out near 25-30 km/h' },
    weight: 0,
  },
};

export const ACC_G = 9.81;
/** Air density for Lahore: ~217 m above sea level, ~25 C annual mean: p/(R T) = 98.8 kPa / (287 * 298). */
export const RHO = 1.155;

/** Weighted random pick from [[value, weight], ...]. */
export function pickWeighted(list, rnd = Math.random) {
  const total = list.reduce((a, [, w]) => a + w, 0);
  let r = rnd() * total;
  for (const [v, w] of list) if ((r -= w) <= 0) return v;
  return list[0][0];
}

/** Lahore-style registration: LE + letter + number, e.g. LEA-1234 or LED-19-4471 style without the year. */
export function lahorePlate(rnd = Math.random, bike = false) {
  const L = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  const n = 1000 + Math.floor(rnd() * 9000);
  if (bike) return `LE${L[Math.floor(rnd() * L.length)]}-${n}`;
  return `LE${L[Math.floor(rnd() * L.length)]}-${n}`;
}
