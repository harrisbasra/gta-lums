// Cricket numbers and ball physics in the pitch frame: origin at the middle of the strip, ball
// travelling +z from the bowler's end (north) to the striker (south), y up, x to the striker's
// off side for a right-hander (+x is the batsman's right as he faces the bowler).
// Pitch geometry from the MCC Laws of Cricket (Laws 7-8): 22 yd (20.12 m) between the wickets,
// popping crease 4 ft (1.22 m) in front of the stumps, return creases 4 ft 4 in (1.32 m) either side
// of middle, wicket 9 in (228.6 mm) wide and 28 in (711 mm) tall, wide guideline 35.5 in (0.9 m)
// from middle stump in limited-overs cricket.
import * as THREE from 'three';
import { Ball } from './ballphys.js';

export const HALF = 10.06;
export const POP = HALF - 1.22; // popping crease distance from the middle
export const STUMP_H = 0.711;
export const STUMP_HALF = 0.1143;
export const WIDE = 0.9;
export const H = 1 / 240; // physics step (s)

/** Pitch bounce: vertical restitution and friction (dry Lahore clay strip, a guess within 0.45-0.6 published). */
export const PITCH = { e: 0.6, mu: 0.24 };
/** Outfield grass: softer, more grip; the ball also rolls against grass resistance. */
export const GRASS = { e: 0.42, mu: 0.5, roll: 2.6 }; // roll: m/s^2 of rolling resistance (guess, tuned so a 30 m/s drive just reaches a 60 m rope)

/** Delivery kinds the bowler (or you) can bowl. pace in km/h ranges, spin rev/s. */
export const KINDS = {
  outswing: { name: 'Outswinger', pace: [128, 145], swing: 1, seam: 0.35, spin: 0 },
  inswing: { name: 'Inswinger', pace: [126, 142], swing: -1, seam: 0.35, spin: 0 },
  seam: { name: 'Seamer', pace: [130, 145], swing: 0, seam: 0.8, spin: 0 },
  cutter: { name: 'Off-cutter', pace: [118, 132], swing: 0, seam: 0.5, spin: 0, cut: -1 },
  bouncer: { name: 'Bouncer', pace: [135, 148], swing: 0, seam: 0.3, spin: 0, short: true },
  yorker: { name: 'Yorker', pace: [132, 146], swing: -0.4, seam: 0.2, spin: 0, full: true },
  offspin: { name: 'Off-spin', pace: [80, 92], swing: 0, seam: 0, spin: 1 },
  legspin: { name: 'Leg-spin', pace: [76, 90], swing: 0, seam: 0, spin: -1 },
  slower: { name: 'Slower ball', pace: [108, 118], swing: 0, seam: 0.3, spin: 0 },
};

/** Length names by where the ball pitches, measured from the striker's stumps (m). */
export function lengthName(L) {
  if (L < 1.4) return 'yorker';
  if (L < 4) return 'full';
  if (L < 7) return 'good length';
  if (L < 9.5) return 'back of a length';
  return 'short';
}

/**
 * A delivery: release point, speed and the spot it should pitch on, solved by shooting through the
 * real flight model (drag, swing, Magnus) so the ball lands where it was aimed.
 * spec: { kind, kmh, line (x at the pitch), length (m from the striker's stumps), arm: 1 right / -1 left }
 */
export function makeDelivery(spec) {
  const K = KINDS[spec.kind] || KINDS.seam;
  const spinner = !!K.spin;
  const v = spec.kmh / 3.6;
  const release = new THREE.Vector3(spinner ? 0.3 : 0.25, spinner ? 2.0 : 2.22, -HALF + 1.6);
  const target = new THREE.Vector3(spec.line, 0, HALF - spec.length);
  const ball = new Ball('cricket');
  // spin: pace bowlers release with backspin on an upright seam (~10-15 rev/s); spinners impart
  // 25-35 rev/s about an axis close to the line of flight (side spin with some top spin and tilt)
  const spin = new THREE.Vector3();
  if (spinner) {
    const w = (spec.revs || 28) * Math.PI * 2;
    spin.set(w * 0.25, w * 0.18 * K.spin, w * 0.92 * K.spin); // topspin, drift, side spin
  } else {
    spin.set(-(spec.revs || 12) * Math.PI * 2, 0, (K.cut || 0) * 40); // backspin; cutters roll a finger down the side
  }
  const swing = (spec.swing ?? K.swing) * (spec.swingAmount ?? 0.22);
  const setup = (dirYaw, elev) => {
    ball.pos.copy(release);
    ball.vel.set(Math.sin(dirYaw) * Math.cos(elev), Math.sin(elev), Math.cos(dirYaw) * Math.cos(elev)).multiplyScalar(v);
    ball.spin.copy(spin);
    ball.swingDir.set(1, 0, 0);
    ball.swing = swing;
    ball.magnus = spinner ? 0.45 : 0.5;
    ball.t = 0;
  };
  const land = (yaw, el) => {
    setup(yaw, el);
    for (let i = 0; i < 2000 && ball.pos.y > ball.r; i++) ball.step(H);
    return { x: ball.pos.x, z: ball.pos.z, t: ball.t };
  };
  // bisection on elevation for the length (further with a higher launch), then correct the line
  let yaw = Math.atan2(target.x - release.x, target.z - release.z);
  let el = 0;
  for (let outer = 0; outer < 3; outer++) {
    let lo = -0.6, hi = 0.5;
    for (let it = 0; it < 22; it++) {
      el = (lo + hi) / 2;
      if (land(yaw, el).z < target.z) lo = el; else hi = el;
    }
    const L = land(yaw, el);
    yaw += Math.atan2(target.x - L.x, L.z - release.z);
  }
  setup(yaw, el);
  return {
    kind: spec.kind, kindName: K.name, kmh: spec.kmh, line: spec.line, length: spec.length, lengthName: lengthName(spec.length),
    release: release.clone(), vel: ball.vel.clone(), spin: spin.clone(), swing, magnus: ball.magnus, seam: K.seam * (spec.seamLuck ?? 1), spinner,
  };
}

/** Launch a delivery into a Ball. */
export function launch(ball, d) {
  ball.pos.copy(d.release);
  ball.vel.copy(d.vel);
  ball.spin.copy(d.spin);
  ball.swingDir.set(1, 0, 0);
  ball.swing = d.swing;
  ball.magnus = d.magnus;
  ball.t = 0;
}

/**
 * Bat on ball. A cricket bat's effective mass at the middle is ~0.5-0.7 kg (Brooks et al. 2006),
 * the bat-ball coefficient of restitution ~0.45-0.55, and bat speed at the middle 20-30 m/s for
 * drives and up to ~35 m/s for big hits. Exit speed of a 1D collision:
 *   v = ((1 + e) M vBat + (M e - m) vIn) / (M + m)
 * Off the middle the effective mass and restitution both fall, so mistimed shots die.
 */
export function exitSpeed(vIn, vBat, quality) {
  const m = 0.16;
  const M = 0.62 * (0.35 + 0.65 * quality);
  const e = 0.5 * (0.55 + 0.45 * quality);
  return ((1 + e) * M * vBat + (M * e - m) * vIn) / (M + m);
}

/**
 * Does the ball hit the stumps (within the stump frame, plus the ball's radius) as it crosses the
 * line of the striker's stumps? Uses the current position and velocity (straight-line projection
 * across a few cm, good enough at the crease).
 */
export function hittingStumps(pos, vel, r = 0.036) {
  if (vel.z <= 0) return false;
  const t = (HALF - pos.z) / vel.z;
  if (t < 0) return false;
  const x = pos.x + vel.x * t, y = pos.y + vel.y * t - 0.5 * 9.81 * t * t;
  return Math.abs(x) < STUMP_HALF + r && y < STUMP_H + r && y > -r;
}

/** Predicted path of a ball from now (for LBW): simulate on a copy with bounces until it reaches the stumps. */
export function wouldHitStumps(src) {
  const b = _probe;
  b.pos.copy(src.pos); b.vel.copy(src.vel); b.spin.copy(src.spin); b.swing = 0; b.magnus = src.magnus;
  for (let i = 0; i < 600; i++) {
    if (b.pos.z >= HALF) return Math.abs(b.pos.x) < STUMP_HALF + b.r && b.pos.y < STUMP_H + b.r;
    b.step(H);
    if (b.pos.y < b.r && b.vel.y < 0) b.bounce(0, PITCH.e, PITCH.mu);
  }
  return false;
}
const _probe = new Ball('cricket');
