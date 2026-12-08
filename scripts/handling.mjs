// Scripted driving manoeuvres on a test pad, run headless on the real game code (Rapier at 120 Hz,
// src/vehicles/vehicle.js). The inputs are what a keyboard sends (steer -1/0/+1, W/S, Space), driven
// by a simple "player" that taps keys to follow a line, so the numbers say how the game feels on a
// keyboard, not how a perfect analogue robot would do.
//   node scripts/sim-vehicles.mjs --handling [specId ...] [--only accel,stop,...]
import { Physics, G, groups } from '../src/core/physics.js';
import { Vehicle } from '../src/vehicles/vehicle.js';
import { SPECS } from '../src/vehicles/specs.js';
import { buildModel } from '../src/vehicles/models.js';

const DT = 1 / 120;
const D2R = Math.PI / 180;
const wrap = (a) => ((a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;

/** A flat pad plus optional boxes: { x, y, z, hx, hy, hz } (kerbs, steps, walls). */
async function pad(boxes = []) {
  const P = await Physics.create();
  const R = P.R;
  const fixed = P.world.createRigidBody(R.RigidBodyDesc.fixed());
  const sg = groups(G.STATIC, 0xffff);
  P.world.createCollider(R.ColliderDesc.cuboid(2000, 1, 2000).setTranslation(0, -1, 0).setFriction(1).setCollisionGroups(sg), fixed);
  for (const b of boxes) P.world.createCollider(R.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z).setFriction(b.f ?? 0.7).setCollisionGroups(sg), fixed);
  return P;
}

let stepCost = 0, stepN = 0;
async function car(id, { boxes = [], x = 0, z = 0, h = 0, y = 0, settle = 120, flip = false } = {}) {
  const P = await pad(boxes);
  const spec = SPECS[id];
  const model = buildModel(spec, { color: '#ffffff', plate: 'LEA-1234' });
  const v = new Vehicle({ physics: P }, id, spec, model, x, z, h, { y, parked: true });
  v.driver = { def: { id: 'test' }, sim: true }; // looks like a player to the vehicle
  v.setRider?.(true);
  v.ctl.handbrake = false;
  if (flip) {
    const q = v.body.rotation();
    // roll it onto its roof
    const s = Math.sin(Math.PI / 2), c = Math.cos(Math.PI / 2);
    v.body.setRotation({ x: q.x * c + q.w * 0, y: q.y * c - q.x * 0, z: q.z * c + q.w * s, w: q.w * c - q.z * s }, true);
    v.body.setTranslation({ x, y: 1.6, z }, true);
  }
  const log = [];
  const S = {
    P, v, t: 0, log,
    step(n = 1) {
      for (let i = 0; i < n; i++) {
        for (const f of P.beforeStep) f(DT);
        const t0 = performance.now();
        v.step(DT);
        stepCost += performance.now() - t0; stepN++;
        P.world.step(P.events);
        S.t += DT;
        S.sample();
      }
    },
    sample() {
      const b = v.body, t = b.translation(), r = b.rotation(), lv = b.linvel(), av = b.angvel();
      const fx = -2 * (r.x * r.z + r.w * r.y), fz = -(1 - 2 * (r.x * r.x + r.y * r.y));
      const heading = Math.atan2(-fx, -fz);
      v.heading = heading;
      v.pos.set(t.x, t.y, t.z);
      const rx = Math.cos(heading), rz = -Math.sin(heading);
      const vlong = lv.x * -Math.sin(heading) + lv.z * -Math.cos(heading);
      const vlat = lv.x * rx + lv.z * rz;
      const sp = Math.hypot(lv.x, lv.z);
      const beta = sp > 2 ? Math.atan2(vlat, Math.abs(vlong)) : 0;
      const upY = 1 - 2 * (r.x * r.x + r.z * r.z);
      S.cur = { t: S.t, x: t.x, y: t.y, z: t.z, heading, yawRate: av.y, beta, speed: vlong, sp, lean: v.lean, pitch: v.pitch, upY, steer: v.steerAngle || 0, ctlx: v.ctl.x, ctly: v.ctl.y, hb: v.ctl.handbrake ? 1 : 0, lock: v.wheels.some((w) => w.contact && Math.abs(w.vx) > 3 && Math.abs(w.omega * w.R) < 0.3 * Math.abs(w.vx)) ? 1 : 0 };
      if ((Math.round(S.t * 120) % 3) === 0) log.push(S.cur);
    },
    key(x, y, hb = false) { v.ctl.x = x; v.ctl.y = y; v.ctl.handbrake = hb; },
  };
  S.step(settle);
  S.t = 0;
  log.length = 0;
  return S;
}

/** Keyboard speed control: W below target, coast inside the band, S well over. */
const pedal = (S, vt) => (S.cur.speed < vt - 0.4 ? 1 : S.cur.speed > vt + 2.5 ? -1 : 0);

/**
 * Keyboard steering towards a look-ahead point on a polyline: press A or D when the bearing error
 * leaves a dead band (a player tapping keys).
 */
function follower(raw) {
  const pts = raw.filter((p, i) => i === 0 || Math.hypot(p[0] - raw[i - 1][0], p[1] - raw[i - 1][1]) > 0.01);
  let seg = 0;
  return (S, look = 8, db = 0.04) => {
    const { x, z, heading } = S.cur;
    // advance the segment pointer
    while (seg < pts.length - 2) {
      const [ax, az] = pts[seg], [bx, bz] = pts[seg + 1];
      const dx = bx - ax, dz = bz - az;
      const t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
      if (t > 1) seg++; else break;
    }
    // project and walk ahead
    let [ax, az] = pts[seg], [bx, bz] = pts[seg + 1];
    let dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    let t = Math.max(0, ((x - ax) * dx + (z - az) * dz) / (L * L));
    const cross = ((x - ax) * dz - (z - az) * dx) / L; // + = right of the line
    let need = look, i = seg;
    let px, pz;
    for (;;) {
      const rem = (1 - t) * L;
      if (rem >= need || i >= pts.length - 2) { const u = Math.min(1, t + need / L); px = ax + dx * u; pz = az + dz * u; break; }
      need -= rem; i++; [ax, az] = pts[i]; [bx, bz] = pts[i + 1]; dx = bx - ax; dz = bz - az; L = Math.hypot(dx, dz); t = 0;
    }
    const want = Math.atan2(-(px - x), -(pz - z));
    const e = wrap(want - heading); // + = target is to the left
    return { steer: e > db ? -1 : e < -db ? 1 : 0, cross, done: seg >= pts.length - 2 && t >= 1, seg };
  };
}

const stats = (log, f) => log.reduce((m, s) => Math.max(m, Math.abs(f(s))), 0);
const deg = (r) => (r / D2R).toFixed(1);

// ------------------------------------------------------------------ manoeuvres
const M = {};

M.accel = async (id) => {
  const S = await car(id);
  let t50 = null, t100 = null;
  while (S.t < 25) {
    S.key(0, 1);
    S.step();
    const k = S.cur.speed * 3.6;
    if (t50 == null && k >= 50) t50 = S.t;
    if (t100 == null && k >= 100) { t100 = S.t; break; }
  }
  return { t50: t50?.toFixed(1), t100: t100?.toFixed(1), drift: (S.cur.x).toFixed(2), maxYawDeg: deg(stats(S.log, (s) => s.heading)) };
};

M.stop = async (id) => {
  const S = await car(id);
  const vmax = { cd70: 70, ybr125: 90, rickshaw: 55, cart: 18 }[id] || 100;
  while (S.cur.speed * 3.6 < vmax && S.t < 30) { S.key(0, 1); S.step(); }
  const z0 = S.cur.z, h0 = S.cur.heading, v0 = S.cur.speed;
  S.log.length = 0;
  let t = 0, lockT = 0;
  while (S.cur.speed > 0.2 && t < 15) { S.key(0, -1); S.step(); t += DT; if (S.cur.lock) lockT += DT; }
  return { from: Math.round(v0 * 3.6), dist: Math.abs(S.cur.z - z0).toFixed(1), time: t.toFixed(2), lockT: lockT.toFixed(2), yawDev: deg(wrap(S.cur.heading - h0)), maxPitch: deg(stats(S.log, (s) => s.pitch)) };
};

M.reverse = async (id) => {
  const S = await car(id);
  let t = 0, vmin = 0;
  while (t < 4) { S.key(0, -1); S.step(); t += DT; vmin = Math.min(vmin, S.cur.speed); }
  // W while reversing: brakes, then goes forward
  let tFwd = null;
  for (let k = 0; k < 600; k++) { S.key(0, 1); S.step(); if (S.cur.speed > 1 && tFwd == null) tFwd = k * DT; }
  return { revKmh: (-vmin * 3.6).toFixed(1), tToForward: tFwd?.toFixed(2) ?? 'never' };
};

/** 90-degree left turn at a junction, entered at 40 km/h on a 14 m radius (a wide campus junction). */
M.junction = async (id) => {
  const S = await car(id);
  const Rr = 14, pts = [[0, 0], [0, -80]];
  for (let a = 0; a <= 90; a += 5) pts.push([-Rr + Rr * Math.cos(a * D2R), -80 - Rr * Math.sin(a * D2R)]);
  pts.push([-Rr - 80, -80 - Rr]);
  const f = follower(pts);
  const vt = { cart: 5, rickshaw: 9 }[id] || 40 / 3.6;
  let maxErr = 0, entry = 0;
  while (S.t < 30) {
    const r = f(S, 7);
    // brake to ~32 km/h for the corner, as a player would, then back on it
    const inTurn = S.cur.z < -66 && S.cur.x > -Rr - 4;
    S.key(r.steer, pedal(S, inTurn ? Math.min(vt, 32 / 3.6) : vt));
    S.step();
    if (S.cur.z < -70 && S.cur.z > -80 - Rr) { maxErr = Math.max(maxErr, Math.abs(r.cross)); if (!entry) entry = S.cur.speed; }
    if (S.cur.x < -Rr - 30) break;
  }
  const spun = S.log.some((s) => Math.abs(s.beta) > 25 * D2R);
  return { entryKmh: (entry * 3.6).toFixed(0), maxCrossErr: maxErr.toFixed(2), maxBeta: deg(stats(S.log, (s) => s.beta)), maxYawRate: deg(stats(S.log, (s) => s.yawRate)), maxRoll: deg(stats(S.log, (s) => s.lean)), spun, finishedHeading: deg(S.cur.heading), t: S.t.toFixed(1) };
};

/** Slalom: cones every 24 m on the centreline, weave 2.2 m either side at 45 km/h. */
M.slalom = async (id) => {
  const S = await car(id);
  const z0 = -40, gap = 24, n = 7, A = 2.2;
  const pts = [[0, 0], [0, z0 + gap / 2]];
  for (let k = 0; k <= n * 8; k++) {
    const z = z0 + gap / 2 - (k * gap) / 8;
    pts.push([A * Math.sin((k / 8) * Math.PI), z]);
  }
  pts.push([0, z0 - n * gap - 60]);
  const f = follower(pts);
  const bike = SPECS[id].kind === 'bike';
  const vt = { cart: 5, rickshaw: 9 }[id] || (bike ? 32 : 45) / 3.6;
  let hit = 0, prevZ = S.cur.z;
  while (S.t < 40 && S.cur.z > z0 - n * gap - 30) {
    const r = f(S, bike ? 8 : 6);
    S.key(r.steer, pedal(S, vt));
    S.step();
    // cone k at (0, z0 + gap/2 - (k + 0.5) * gap): we must be on the side the path is on
    for (let k = 0; k < n; k++) {
      const cz = z0 - k * gap;
      if (prevZ > cz && S.cur.z <= cz) {
        const side = Math.sin(((k + 0.5) * Math.PI)) * A; // path x at the cone
        if (Math.sign(S.cur.x) !== Math.sign(side) || Math.abs(S.cur.x) < 0.9) hit++;
      }
    }
    prevZ = S.cur.z;
  }
  const spun = S.log.some((s) => Math.abs(s.beta) > 25 * D2R);
  return { cones: `${n - hit}/${n}`, maxBeta: deg(stats(S.log, (s) => s.beta)), maxYawRate: deg(stats(S.log, (s) => s.yawRate)), maxRoll: deg(stats(S.log, (s) => s.lean)), minKmh: (Math.min(...S.log.filter((s) => s.t > 4).map((s) => s.speed)) * 3.6).toFixed(0), spun };
};

/** Stability at speed: at 120 km/h tap D for 0.25 s, then A for 0.25 s (a quick lane change). */
M.lanechange = async (id) => {
  const S = await car(id);
  const vt = 120 / 3.6;
  while (S.cur.speed < vt && S.t < 40) { S.key(0, 1); S.step(); }
  if (S.cur.speed < vt) return { skipped: `max ${Math.round(S.cur.speed * 3.6)} km/h` };
  const x0 = S.cur.x;
  S.log.length = 0;
  const seq = [[0.25, 1], [0.25, -1], [3, 0]];
  for (const [dur, k] of seq) for (let t = 0; t < dur; t += DT) { S.key(k, pedal(S, vt)); S.step(); }
  const tail = S.log.filter((s) => s.t > S.t - 1);
  return { shift: (S.cur.x - x0).toFixed(2), maxBeta: deg(stats(S.log, (s) => s.beta)), maxYawRate: deg(stats(S.log, (s) => s.yawRate)), settledYaw: deg(stats(tail, (s) => s.yawRate)), headingAfter: deg(S.cur.heading), spun: S.log.some((s) => Math.abs(s.beta) > 25 * D2R) };
};

/** Full lock held at 100 km/h for 1.5 s, then released: does it spin? */
M.fulllock = async (id) => {
  const S = await car(id);
  const vt = 100 / 3.6;
  while (S.cur.speed < vt && S.t < 40) { S.key(0, 1); S.step(); }
  if (S.cur.speed < vt) return { skipped: true };
  S.log.length = 0;
  for (let t = 0; t < 1.5; t += DT) { S.key(-1, 1); S.step(); }
  for (let t = 0; t < 2.5; t += DT) { S.key(0, 1); S.step(); }
  return { maxBeta: deg(stats(S.log, (s) => s.beta)), maxYawRate: deg(stats(S.log, (s) => s.yawRate)), maxLatG: (stats(S.log, (s) => s.yawRate * s.sp) / 9.81).toFixed(2), maxRoll: deg(stats(S.log, (s) => s.lean)), endKmh: (S.cur.speed * 3.6).toFixed(0), spun: S.log.some((s) => Math.abs(s.beta) > 25 * D2R) };
};

/**
 * Handbrake U-turn from 50 km/h, the way it is done on a keyboard: hold A, pull Space for 0.7 s, get
 * back on W once the car has come round ~100 degrees, let go of A at 160 (t180 is the time to 160).
 */
M.uturn = async (id, W = false) => {
  const S = await car(id);
  const vt = Math.min({ cart: 18, rickshaw: 45 }[id] || 50, 50) / 3.6;
  while (S.cur.speed < vt && S.t < 30) { S.key(0, 1); S.step(); }
  const x0 = S.cur.x, z0 = S.cur.z;
  S.log.length = 0;
  let t = 0, turned = 0, last = S.cur.heading, t180 = null, maxBeta = 0, width = 0, over = 0;
  while (t < 8) {
    turned += wrap(S.cur.heading - last); last = S.cur.heading;
    if (t180 == null && turned > 160 * D2R) t180 = t;
    S.key(t180 == null ? -1 : 0, W || turned > 100 * D2R ? 1 : 0, t < 0.7);
    S.step();
    t += DT;
    maxBeta = Math.max(maxBeta, Math.abs(S.cur.beta));
    width = Math.max(width, Math.abs(S.cur.x - x0));
    over = Math.max(over, turned);
    if (t180 != null && t - t180 > 2) break;
  }
  return { t180: t180?.toFixed(2) ?? 'no', maxTurned: deg(over), endTurned: deg(turned), width: width.toFixed(1), depth: Math.abs(S.cur.z - z0).toFixed(1), maxBeta: deg(maxBeta), kmh2sAfter: (S.cur.speed * 3.6).toFixed(0) };
};

/** The same holding W all the way through (GTA players do). */
M.uturnW = (id) => M.uturn(id, true);

/** Kerbs: a campus kerb (0.2 x 0.15 m), a 15 cm step up to a pavement, the 9 cm lawn edging. */
M.kerb = async (id) => {
  const out = {};
  const runs = [
    ['bump10', [{ x: 0, y: 0.075, z: -12, hx: 20, hy: 0.075, hz: 0.1 }], 10, 0],
    ['bump25', [{ x: 0, y: 0.075, z: -12, hx: 20, hy: 0.075, hz: 0.1 }], 25, 0],
    ['step8', [{ x: 0, y: 0.075, z: -16, hx: 20, hy: 0.075, hz: 4 }], 8, 0],
    ['step20@30', [{ x: 0, y: 0.075, z: -16, hx: 20, hy: 0.075, hz: 4 }], 20, 30],
    ['edge9', [{ x: 0, y: 0.045, z: -12, hx: 20, hy: 0.045, hz: 0.07 }], 12, 0],
  ];
  for (const [name, boxes, kmh, ang] of runs) {
    const S = await car(id, { boxes, h: ang * D2R });
    let t = 0, ok = false, maxV = 0;
    const zPast = boxes[0].z - boxes[0].hz - 3;
    while (t < 20) {
      S.key(0, pedal(S, kmh / 3.6));
      S.step();
      t += DT;
      maxV = Math.max(maxV, Math.abs(S.cur.pitch));
      if (S.cur.z < zPast) { ok = true; break; }
    }
    out[name] = ok ? `${t.toFixed(1)}s` : 'STUCK';
  }
  // parked nose-up against a 15 cm step: drive on from rest
  {
    const R = SPECS[id].tyres.rF, a = SPECS[id].dims.wheelbase / 2;
    const S = await car(id, { boxes: [{ x: 0, y: 0.075, z: -a - R - 0.05 - 4, hx: 20, hy: 0.075, hz: 4 }] });
    let t = 0, ok = false;
    while (t < 6) { S.key(0, 1); S.step(); t += DT; if (S.cur.z < -a - R - 4) { ok = true; break; } }
    out.fromRest = ok ? `${t.toFixed(1)}s` : 'STUCK';
    // and reverse back off it
  }
  // parked with the front wheels already up on the pavement: reverse off it
  {
    const S = await car(id, { boxes: [{ x: 0, y: 0.075, z: -4.0, hx: 20, hy: 0.075, hz: 4 }], y: 0.2 });
    let t = 0, ok = false;
    while (t < 8) { S.key(0, -1); S.step(); t += DT; if (S.cur.z > 4) { ok = true; break; } }
    out.reverseOff = ok ? `${t.toFixed(1)}s` : 'STUCK';
  }
  return out;
};

/** Into a 0.6 m wall at top speed: no tunnelling, small rebound. */
M.wall = async (id) => {
  const S = await car(id, { boxes: [{ x: 0, y: 2, z: -620, hx: 30, hy: 2, hz: 0.3 }] });
  let vmax = 0, t = 0;
  while (S.cur.z > -600 && t < 60) { S.key(0, 1); S.step(); t += DT; vmax = Math.max(vmax, S.cur.speed); }
  const vin = S.cur.speed;
  let minZ = 0, rebound = 0;
  for (let k = 0; k < 240; k++) { S.key(0, 1); S.step(); minZ = Math.min(minZ, S.cur.z); }
  for (let k = 0; k < 120; k++) { S.key(0, 0); S.step(); rebound = Math.max(rebound, -S.cur.speed); }
  const through = minZ < -620.3;
  return { inKmh: Math.round(vin * 3.6), tunnelled: through, reboundKmh: (rebound * 3.6).toFixed(1), upright: S.cur.upY > 0.7 };
};

/** Glancing blow: run into a long wall at 20 degrees and 60 km/h. It should scrape along it, not stick or bounce off. */
M.scrape = async (id) => {
  const S = await car(id, { boxes: [{ x: 8.3, y: 2, z: -150, hx: 0.3, hy: 2, hz: 150 }] });
  const vt = Math.min(60, { rickshaw: 50, cart: 18 }[id] || 60) / 3.6;
  while (S.cur.speed < vt && S.t < 30) { S.key(0, 1); S.step(); }
  // swing it at the wall: 20 degrees to the right, held by the key-tapping player
  const h0 = -20 * D2R;
  let t = 0, hitT = null, vHit = 0, maxBeta = 0, out = 0;
  while (t < 6) {
    const e = wrap(h0 - S.cur.heading);
    S.key(hitT == null ? (e > 0.03 ? -1 : e < -0.03 ? 1 : 0) : 0, 1);
    S.step();
    t += DT;
    if (hitT == null && S.cur.x > 8.3 - 0.3 - SPECS[id].dims.width * 0.6) { hitT = t; vHit = S.cur.sp; }
    if (hitT != null) { maxBeta = Math.max(maxBeta, Math.abs(S.cur.beta)); out = Math.max(out, S.cur.x); if (t - hitT > 1.5) break; }
  }
  return { hitKmh: Math.round(vHit * 3.6), kmh1500ms: Math.round(S.cur.sp * 3.6), headingAfter: deg(S.cur.heading), maxBeta: deg(maxBeta), through: out > 8.3, upright: S.cur.upY > 0.8 };
};

/** On its roof: rock it with A/D until it rolls back onto its wheels. */
M.flip = async (id) => {
  const S = await car(id, { flip: true, settle: 240 });
  const before = S.cur.upY;
  let t = 0, ok = false;
  while (t < 8) {
    // rock: hold one way, switch when the roll rate dies (what a player does)
    const k = Math.floor(t / 0.9) % 2 ? 1 : -1;
    S.key(k, 0);
    S.step();
    t += DT;
    if (S.cur.upY > 0.9 && t > 0.5) { ok = true; break; }
  }
  for (let k = 0; k < 240; k++) { S.key(0, 0); S.step(); }
  return { startUp: before.toFixed(2), righted: ok, t: ok ? t.toFixed(1) : '-', finalUp: S.cur.upY.toFixed(2) };
};

/** Bike: ride a lap (two straights, two 20 m bends), a slow crawl, stop and set off again. */
M.bike = async (id) => {
  const S = await car(id);
  const Rr = 20, L = 60, pts = [[0, 0], [0, -L]];
  for (let a = 0; a <= 180; a += 10) pts.push([-Rr + Rr * Math.cos(a * D2R), -L - Rr * Math.sin(a * D2R)]);
  pts.push([-2 * Rr, 0]);
  for (let a = 0; a <= 180; a += 10) pts.push([-Rr - Rr * Math.cos(a * D2R), Rr * Math.sin(a * D2R)]);
  pts.push([0, -L]);
  const f = follower(pts);
  let fell = false, maxLean = 0;
  while (S.t < 60) {
    const r = f(S, 9);
    S.key(r.steer, pedal(S, 32 / 3.6));
    S.step();
    maxLean = Math.max(maxLean, Math.abs(S.cur.lean));
    if (Math.abs(S.cur.lean) > 1.05) { fell = true; break; }
    if (r.done) break;
  }
  const lapT = S.t;
  // crawl at walking pace weaving, then stop, sit 3 s, go
  let fellSlow = false;
  while (S.cur.speed > 1.5) { S.key(0, -1); S.step(); }
  for (let t = 0; t < 6; t += DT) { S.key(Math.sin(t * 1.5) > 0 ? 1 : -1, pedal(S, 1.5)); S.step(); if (Math.abs(S.cur.lean) > 0.6) fellSlow = true; }
  for (let t = 0; t < 4; t += DT) { S.key(0, S.cur.speed > 0.3 ? -1 : 0); S.step(); if (Math.abs(S.cur.lean) > 0.6) fellSlow = true; }
  for (let t = 0; t < 3; t += DT) { S.key(0, 1); S.step(); if (Math.abs(S.cur.lean) > 0.6) fellSlow = true; }
  return { lap: fell ? 'FELL' : `${lapT.toFixed(1)}s`, maxLean: deg(maxLean), slow: fellSlow ? 'FELL' : 'ok', kmhAfter: (S.cur.speed * 3.6).toFixed(0) };
};

// ------------------------------------------------------------------ run
export async function handling(ids, { only = null } = {}) {
  const cars = ids.filter((i) => SPECS[i].kind !== 'bike');
  const bikes = ids.filter((i) => SPECS[i].kind === 'bike');
  const plan = {
    accel: cars.concat(bikes), stop: cars.concat(bikes), reverse: cars, junction: cars, slalom: cars.concat(bikes), lanechange: cars,
    fulllock: cars, uturn: cars, uturnW: cars, kerb: cars, wall: cars, scrape: cars, flip: cars, bike: bikes,
  };
  for (const [name, list] of Object.entries(plan)) {
    if (only && !only.includes(name)) continue;
    const rows = {};
    for (const id of list) {
      stepCost = 0; stepN = 0;
      rows[id] = await M[name](id);
    }
    console.log(`\n== ${name}`);
    console.table(rows);
  }
  // per-step cost of one driven vehicle
  const S = await car(cars[0] || ids[0]);
  stepCost = 0; stepN = 0;
  for (let t = 0; t < 5; t += DT) { S.key(Math.sin(t) > 0 ? 1 : -1, 1); S.step(); }
  console.log(`\nvehicle.step: ${((stepCost / stepN) * 1000).toFixed(1)} us per 120 Hz step (${cars[0] || ids[0]}, driven)`);
}

export { car, follower, pedal };
