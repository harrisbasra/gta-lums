// A light utility helicopter (the Bell 206B-3 JetRanger III class) on a Rapier dynamic body, run in
// physics.beforeStep at 120 Hz. Per step:
//   1. engine and rotor speed: a turboshaft whose power lapses with density (P ~ delta sqrt(theta)),
//      capped by the transmission rating, an N2 governor holding 100 % rotor rpm, the rotor's own
//      inertia (I dOmega/dt = (P_engine - P_rotor) / Omega) and a freewheel, so an engine failure
//      leaves the rotor to be driven by the air (autorotation);
//   2. main rotor thrust from blade-element theory with uniform inflow, coupled to momentum theory
//      (Glauert induced velocity in forward flight, so translational lift appears by itself), an
//      empirical induced-velocity curve through the vortex ring state, ground effect (Cheeseman and
//      Bennett) within about a rotor diameter, and a soft airspace ceiling. Rotor power is
//      T (V_c + kappa v_i) + profile power (1 + 4.65 mu^2): climbing, induced, parasite (the
//      tilted disc pulls the fuselage through the air) and profile power all come out of it;
//   3. the disc tilts with cyclic, blows back with airspeed and lags the fuselage's rotation; the
//      thrust acts at the hub, so tilt makes the pitch and roll moments (a teetering rotor has no
//      hub moment);
//   4. tail rotor anti-torque against the engine's shaft torque, plus pedals;
//   5. fuselage drag (flat-plate areas per axis), fin and stabiliser as lifting surfaces (yaw and
//      pitch stiffness: weathercocking), skids on four raycast springs with friction;
//   6. rotor strikes: rays in the disc plane against buildings, vehicles and props, and a check
//      against tree crowns.
// GTA-style assists sit in front of the physics, not in place of it: the stick commands an attitude
// (released = level, holding a hover), W / S command a climb or descent rate (released = hold the
// height), the pedals command a yaw rate; the assist moves the real cyclic, collective and pedals.
//
// Units: metres, kilograms, newtons, watts, radians. Local axes: x right, y up, -z forward; the body
// origin is on the ground under the mast with the skids resting at y = 0.
import * as THREE from 'three';
import { G, groups } from '../core/physics.js';

const G0 = 9.81;
const KT = 0.514444; // m/s per knot
const SHP = 745.7; // W per shaft horsepower
const FT = 0.3048;
// Field elevation: Lahore, Allama Iqbal International is 217 m (712 ft); LUMS (DHA) is about level.
export const ELEV = 217;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap = (a) => ((((a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;

/** ISA at a pressure altitude h (m): { rho, delta (p/p0), theta (T/T0) }. */
export function isa(h) {
  const theta = 1 - 2.25577e-5 * h;
  const delta = theta ** 5.25588;
  return { rho: (1.225 * delta) / theta, delta, theta };
}

// ------------------------------------------------------------------------------- the spec
// Bell 206B-3 JetRanger III. Bell Helicopter 206B-3 product data and Jane's All the World's Aircraft:
// main rotor 2 blades, diameter 10.16 m (33 ft 4 in), chord 0.33 m (13 in), 394 rpm (tip 210 m/s);
// tail rotor diameter 1.65 m (5 ft 5 in), ~2,550 rpm; Allison (Rolls-Royce) 250-C20J, 420 shp
// takeoff, transmission rated 317 shp takeoff / 270 shp continuous; max gross 1,451 kg (3,200 lb),
// empty ~742 kg (1,635 lb), fuel 76 US gal (288 l of Jet A, ~230 kg); Vne 130 kt at sea level, max
// cruise ~115 kt; hover ceiling OGE ~8,800 ft and IGE ~12,800 ft (ISA, max gross: approx); max rate
// of climb ~1,280 ft/min. Overall length rotors turning 11.82 m, fuselage 9.50 m, height 2.91 m,
// skid track 1.92 m, cabin ~1.27 m wide. Approx: blade twist -10 deg, lift slope 5.73/rad, profile
// drag 0.010, Lock number ~5, rotor polar inertia ~700 kg m^2 (two ~40 kg blades, hub). Inertias
// scaled from the OH-58A (the military 206A): Ixx 572, Iyy 1,773, Izz 1,441 slug ft^2 at ~3,000 lb.
export const HELI_SPECS = {
  jetrunner: {
    name: 'Belle 206 JetRunner', kind: 'heli', reg: 'AP-BLM',
    mtow: 1451, empty: 742, fuelKg: 150, crewKg: 80, // a pilot and ~2/3 tanks (game load)
    rotor: { R: 5.08, blades: 2, chord: 0.33, rpm: 394, twist: -10, a: 5.73, cd0: 0.010, kappa: 1.15, I: 700, lock: 5, hub: [0, 2.88, 0] },
    tail: { R: 0.825, rpm: 2550, arm: 5.95, hub: [-0.24, 1.62, 5.95], maxT: 1900 }, // max thrust: guess (~3x hover anti-torque)
    engine: { shp: 420, trans: 317, mcp: 270, tau: 0.35, start: 3.4 },
    perf: { vneKt: 130, cruiseKt: 115, hogeFt: 8800, higeFt: 12800, rocFpm: 1280 },
    collective: [-2, 15], // blade pitch at 0.75 R, lever down to lever up (deg, approx)
    cyclic: 15, // max disc tilt from cyclic (deg, approx: the 206's cyclic travel is about +-13-16 deg)
    // equivalent flat-plate drag areas, m^2: front ~10 ft^2 (Prouty's figure for light helicopters,
    // approx), side and top from the projected areas x ~0.8 (guess)
    drag: { front: 0.95, side: 5.5, top: 8 },
    fin: { area: 0.9, at: [0, 1.95, 6.0], cla: 3.0 }, // upper + lower fin, approx
    stab: { area: 0.85, at: [0, 1.6, 4.55], cla: 3.5 }, // 1.97 m span x ~0.43 m chord
    skids: { track: 1.92, front: -1.25, back: 1.05, mount: 0.45, sag: 0.04, zeta: 0.6, mu: [0.35, 0.6] },
    // 14 CFR 27.725: limit drop test of 13 in (0.33 m) free fall ~ 2.56 m/s at touchdown
    limitSink: 2.56,
    com: [0, 1.25, -0.08],
    inertia: { roll: 776, pitch: 2404, yaw: 1954, atMass: 1361 }, // kg m^2 at kg (OH-58A, approx)
    dims: { length: 11.82, fuselage: 9.5, width: 1.92, height: 2.91, cabin: 1.27, clearance: 0.6 },
  },
};

/** Coefficients from the published figures (run once per spec). */
export function prepHeli(s) {
  if (s.prepped) return s;
  const r = s.rotor;
  s.mass = s.empty + s.fuelKg + s.crewKg;
  s.A = Math.PI * r.R * r.R;
  s.Om0 = (r.rpm * 2 * Math.PI) / 60;
  s.Vtip = s.Om0 * r.R;
  s.sigma = (r.blades * r.chord) / (Math.PI * r.R);
  s.twist = (r.twist * Math.PI) / 180;
  s.k1 = (s.sigma * r.a) / 2; // CT = k1 [theta0/3 (1 + 1.5 mu^2) + twist/4 (1 + mu^2) - lambda/2]
  s.cp0 = (s.sigma * r.cd0) / 8; // profile power coefficient
  s.tiltMax = (s.cyclic * Math.PI) / 180;
  s.th75 = s.collective.map((d) => (d * Math.PI) / 180);
  // Engine power available at the published OGE hover ceiling (max gross) must equal the power the
  // hover needs there: that fixes the losses between the engine and the main rotor (tail rotor,
  // gearbox, accessories), the one number not published.
  const P = (h) => Math.min(s.engine.trans, s.engine.shp * isa(h).delta * Math.sqrt(isa(h).theta)) * SHP;
  s.Pavail = P;
  const h = s.perf.hogeFt * FT, rho = isa(h).rho, T = s.mtow * G0;
  const vh = Math.sqrt(T / (2 * rho * s.A));
  const Pmr = r.kappa * T * vh + s.cp0 * rho * s.A * s.Vtip ** 3;
  s.kLoss = P(h) / Pmr; // ~1.12
  // OH-58A inertias scaled to our mass
  const k = s.mass / s.inertia.atMass;
  s.I = { x: s.inertia.pitch * k, y: s.inertia.yaw * k, z: s.inertia.roll * k };
  s.hubH = r.hub[1] - s.com[1];
  s.vne = s.perf.vneKt * KT;
  s.prepped = true;
  return s;
}

/** Hover power (W, at the engine) for a mass at a pressure altitude, out of ground effect. */
export function hoverPower(s, mass, h) {
  const rho = isa(h).rho, T = mass * G0;
  const vh = Math.sqrt(T / (2 * rho * s.A));
  return (s.rotor.kappa * T * vh + s.cp0 * rho * s.A * s.Vtip ** 3) * s.kLoss;
}

// scratch
const _q = new THREE.Quaternion(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3();
const _lv = new THREE.Vector3(), _av = new THREE.Vector3(), _com = new THREE.Vector3(), _p = new THREE.Vector3();
const _n = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _hub = new THREE.Vector3(), _vh = new THREE.Vector3();
const _imp = new THREE.Vector3(), _fh = new THREE.Vector3(), _rh = new THREE.Vector3(), _d = new THREE.Vector3();
const SKID_RAY = groups(G.WHEELRAY, G.STATIC | G.VEHICLE | G.PROP);
const STRIKE_RAY = groups(G.WHEELRAY, G.STATIC | G.VEHICLE | G.PROP);

export class Heli {
  /**
   * ctx: { physics, world? (for the campus edge and trees), barrier? (Set of collider handles the
   * rotor ignores) }. model: from heli-model.js (or null headless). opts: { y, parked, owner, flying }
   */
  constructor(ctx, specId, spec, model, x, z, heading, opts = {}) {
    this.ctx = ctx;
    this.physics = ctx.physics;
    this.specId = specId;
    this.spec = prepHeli(spec);
    this.kind = 'heli';
    this.heli = true;
    this.isVehicle = true;
    this.bike = false;
    this.name = spec.name;
    this.model = model;
    this.obj = model ? model.root : new THREE.Group();
    this.obj.userData.vehicle = this;
    this.health = 1000;
    this.dead = false;
    this.wrecked = false;
    this.driver = null;
    this.ai = null;
    this.ap = null; // autopilot: { target: Vector3, look: Vector3, alt } (the security helicopter)
    this.owner = opts.owner || null;
    this.plate = spec.reg;
    this.pos = new THREE.Vector3(x, opts.y || 0, z);
    this.heading = heading;
    this.speed = 0; // forward ground speed, m/s (HUD, camera)
    this.airspeed = 0;
    this.vs = 0;
    this.agl = 0;
    this.lean = 0;
    this.pitch = 0;
    this.ctl = { x: 0, y: 0, handbrake: false, roll: 0, pitch: 0, coll: 0, yaw: 0 };
    this.impact = 0;
    this.impactPoint = null;
    this.mass = this.spec.mass;
    this.time = 0;
    // engine and rotor
    this.engine = 'off'; // off | starting | running | dead
    this.startT = 0;
    this.omega = 0;
    this.Peng = 0;
    this.Pmain = 0;
    this.Pint = 0; // governor integral
    this.lever = 0;
    this.vi = 0;
    this.T = 0;
    this.tilt = { f: 0, r: 0 };
    this.Ttr = 0;
    this.vrs = 0;
    this.ge = 1;
    this.ceil = 1;
    this.hold = null; // held height (m) when no collective key is pressed
    this.grounded = true;
    this.contacts = 0;
    this.touchV = 0;
    this.edge = null; // { dist, nx, nz } to the campus outline, refreshed by the system each frame
    this.pushed = 0; // > 0 while the boundary pushes back (HUD hint)
    this.strikePhase = 0;
    this.skids = [];
    const k = this.spec.skids;
    for (const [sx, sz] of [[-1, k.front], [1, k.front], [-1, k.back], [1, k.back]]) this.skids.push({ x: (sx * k.track) / 2, z: sz, contact: false, s: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0) });
    this.createBody(x, z, heading, opts.y || 0);
    if (opts.flying) this.setFlying(opts.flying);
  }

  createBody(x, z, heading, y) {
    const P = this.physics, R = P.R, s = this.spec;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
    const com = { x: s.com[0], y: s.com[1], z: s.com[2] };
    const desc = R.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setCcdEnabled(true)
      .setLinearDamping(0)
      .setAngularDamping(0.02)
      .setAdditionalMassProperties(this.mass, com, s.I, { x: 0, y: 0, z: 0, w: 1 });
    this.body = P.world.createRigidBody(desc);
    // cabin, engine deck, tail boom, fin and a skid-level slab (the springs carry the weight; the slab
    // only touches on a very hard landing or when the aircraft is on its side)
    const boxes = [
      [0.65, 0.68, 1.75, 0, 1.3, -0.85],
      [0.45, 0.4, 1.1, 0, 2.0, 0.7],
      [0.18, 0.2, 2.2, 0, 1.58, 4.1],
      [0.05, 0.7, 0.35, 0, 1.8, 6.0],
      [1.0, 0.05, 1.4, 0, 0.22, -0.1],
    ];
    this.colliders = [];
    for (const [hx, hy, hz, cx, cy, cz] of boxes) {
      const cd = R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(cx, cy, cz)
        .setDensity(0).setFriction(0.35).setRestitution(0.05)
        .setCollisionGroups(groups(G.VEHICLE, 0xffff & ~G.CHAR))
        .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(this.mass * 1.2 * 120);
      const c = P.world.createCollider(cd, this.body);
      P.colliderOwner.set(c.handle, this);
      this.colliders.push(c);
    }
    this.collider = this.colliders[0];
    this.obj.position.set(x, y, z);
    this.obj.quaternion.copy(q);
    this.synced = P.sync(this.body, this.obj);
  }

  /** Put it in the air at height y, engine running, rotor at speed, collective near the hover. */
  setFlying(y) {
    const t = this.body.translation();
    this.body.setTranslation({ x: t.x, y, z: t.z }, true);
    this.engine = 'running';
    this.omega = this.spec.Om0;
    const rho = isa(ELEV + y).rho;
    this.vi = Math.sqrt((this.mass * G0) / (2 * rho * this.spec.A));
    this.Peng = hoverPower(this.spec, this.mass, ELEV + y);
    this.lever = 0.55;
    this.hold = y;
    this.grounded = false;
  }

  setRider() {}
  get rpm() { return this.omega / this.spec.Om0; } // rotor speed as a fraction of 100 %
  get load() { return this.Peng / (this.spec.engine.trans * SHP); }
  get running() { return this.engine === 'running' || this.engine === 'starting'; }

  startEngine() {
    if (this.dead || this.engine === 'dead' || this.running) return;
    this.engine = 'starting';
    this.startT = 0;
  }
  stopEngine() {
    if (this.engine === 'dead') return;
    this.engine = 'off';
  }
  /** The turbine is gone (damage): no more power, the rotor freewheels. */
  failEngine() {
    if (this.engine === 'dead') return;
    this.engine = 'dead';
    // the assist does what the pilot must within a second or two: lever down to keep the rotor turning
    if (this.driver?.def || this.ap) this.lever = Math.min(this.lever, 0.25);
    this.events?.engineOut?.(this);
  }

  cameraTarget(out = this._camT || (this._camT = new THREE.Vector3())) {
    const b = this.body, ahead = Math.min(this.physics.acc || 0, 1 / 60);
    const t = b ? b.translation() : this.pos, lv = b ? b.linvel() : { x: 0, y: 0, z: 0 };
    out.set(t.x + lv.x * ahead, t.y + lv.y * ahead + 1.4, t.z + lv.z * ahead);
    out.veh = this;
    return out;
  }

  wantsAwake() {
    return !!this.driver || !!this.ap || this.omega > 0.5 || this.running;
  }

  // ------------------------------------------------------------------ the physics step
  step(dt) {
    const b = this.body;
    if (!b) return;
    if (b.isSleeping()) {
      if (!this.wantsAwake()) return;
      b.wakeUp();
    }
    this.time += dt;
    const s = this.spec, Rr = s.rotor.R;
    const t = b.translation(), r = b.rotation();
    _q.set(r.x, r.y, r.z, r.w);
    const right = _r.set(1, 0, 0).applyQuaternion(_q);
    const up = _u.set(0, 1, 0).applyQuaternion(_q);
    const fwd = _f.set(0, 0, -1).applyQuaternion(_q);
    const lvR = b.linvel(), avR = b.angvel();
    _lv.set(lvR.x, lvR.y, lvR.z);
    _av.set(avR.x, avR.y, avR.z);
    const c = b.worldCom();
    _com.set(c.x, c.y, c.z);
    // attitude and air data (still air: airspeed = ground speed)
    this.lean = Math.asin(clamp(-right.y, -1, 1)); // bank, + right
    if (fwd.x * fwd.x + fwd.z * fwd.z > 1e-4) this.heading = Math.atan2(-fwd.x, -fwd.z);
    this.pitch = Math.asin(clamp(fwd.y, -1, 1)); // + nose up
    _fh.set(fwd.x, 0, fwd.z);
    if (_fh.lengthSq() < 1e-6) _fh.set(-Math.sin(this.heading), 0, -Math.cos(this.heading));
    _fh.normalize();
    _rh.set(-_fh.z, 0, _fh.x);
    this.speed = _lv.dot(_fh);
    this.airspeed = _lv.length();
    this.vs = _lv.y;
    const alt = Math.max(0, t.y);
    const rho = isa(ELEV + alt).rho;
    this.rho = rho;

    // ---------------------------------------------------------------- skids (contact first: the assists want to know)
    this.skidStep(dt, t, up, right, fwd);

    // ---------------------------------------------------------------- engine
    const Pmax = this.dead ? 0 : s.Pavail(ELEV + alt) * (this.health < 300 ? 0.6 : 1);
    if (this.engine === 'starting') {
      this.startT += dt;
      // light-off and spool: the gas generator comes up over the first second, then the rotor follows
      if (this.startT > s.engine.start + 2 || this.omega > 0.97 * s.Om0) this.engine = 'running';
    }
    const om = Math.max(this.omega, 2);
    let Pcmd = 0;
    if (this.running) {
      const avail = this.engine === 'starting' ? Pmax * smooth(0, 1, this.startT) : Pmax;
      // N2 governor: feed-forward of the rotor's demand plus PI on rotor speed
      const e = (s.Om0 - this.omega) / s.Om0;
      this.Pint = clamp(this.Pint + e * 0.8 * dt * avail, -0.3 * avail, 0.3 * avail);
      Pcmd = clamp(this.Pmain * s.kLoss + e * 6 * avail + this.Pint, 0, avail);
    } else this.Pint = 0;
    this.Pavail = this.running ? Pmax : 0;
    // the gearbox's torque limit (110 % transient; the start is compressed to ~4 s, a real one takes ~40 s)
    const Qlim = this.engine === 'starting' ? (s.rotor.I * s.Om0) / (s.engine.start - 0.6) : (1.1 * s.engine.trans * SHP) / s.Om0;
    Pcmd = Math.min(Pcmd, Qlim * s.kLoss * Math.max(this.omega, 4));
    this.Peng += (Pcmd - this.Peng) * Math.min(1, dt / s.engine.tau);

    // ---------------------------------------------------------------- hub airspeed and disc axis
    _hub.set(s.rotor.hub[0], s.rotor.hub[1], s.rotor.hub[2]).applyQuaternion(_q).add(t);
    _d.subVectors(_hub, _com);
    _vh.crossVectors(_av, _d).add(_lv); // hub velocity
    // height of the hub over whatever is below (ground effect, AGL), every fourth step
    if ((this.gdN = (this.gdN || 0) + 1) % 4 === 1 || this.groundDist == null) {
      const gr = this.gray || (this.gray = new this.physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }));
      gr.origin.x = _hub.x; gr.origin.y = _hub.y; gr.origin.z = _hub.z;
      const hit = this.physics.world.castRay(gr, 300, true, undefined, SKID_RAY, undefined, b);
      this.groundDist = hit ? (hit.timeOfImpact ?? hit.toi) : _hub.y;
      this.agl = Math.max(0, this.groundDist - s.rotor.hub[1]);
    }
    // inputs -> lever, cyclic tilt, tail rotor thrust (assist or autopilot)
    this.controlStep(dt, up, right, fwd);
    // disc normal: shaft up, tilted by cyclic, blown back by the in-plane airflow and lagging the
    // fuselage's pitch and roll rate by 16 / (Lock number x Omega)
    _n.copy(up).addScaledVector(fwd, Math.tan(this.tilt.f)).addScaledVector(right, Math.tan(this.tilt.r));
    const Vc0 = _vh.dot(up);
    _v.copy(_vh).addScaledVector(up, -Vc0); // in-plane velocity
    const Vt0 = _v.length();
    const OR = om * Rr;
    const mu0 = Vt0 / OR;
    const th0 = this.collectivePitch() - 0.75 * s.twist; // root pitch
    const lam0 = (Vc0 + this.vi) / OR;
    if (Vt0 > 0.5) {
      // longitudinal flapping 2 mu (4/3 theta0 - lambda) / (1 + 1.5 mu^2), tilting away from the wind
      const a1 = clamp((2 * mu0 * ((4 / 3) * th0 - lam0)) / (1 + 1.5 * mu0 * mu0), -0.1, 0.1);
      _n.addScaledVector(_v, -a1 / Vt0);
      this.bbF = (a1 * _v.dot(fwd)) / Vt0; // what the assist trims out next step
      this.bbR = (a1 * _v.dot(right)) / Vt0;
    } else this.bbF = this.bbR = 0;
    const lag = 16 / (s.rotor.lock * om);
    _w.copy(_av).addScaledVector(up, -_av.dot(up)); // pitch / roll rate
    _p.crossVectors(_w, up).multiplyScalar(-lag); // rotate the disc against the body's rotation
    _n.add(_p).normalize();

    // ---------------------------------------------------------------- inflow, thrust (BEMT + momentum)
    const Vc = _vh.dot(_n);
    _v.copy(_vh).addScaledVector(_n, -Vc);
    const Vt = _v.length();
    const mu = Vt / OR;
    const A = s.A;
    // ground effect: hub height over whatever is below (Cheeseman & Bennett, capped at +25 %)
    const z = this.groundDist ?? 50;
    const geK = (Rr / (4 * Math.max(z, Rr * 0.3))) ** 2;
    // airspace ceiling: thrust fades away from 140 m (a game rule: the campus airspace ends at ~150 m)
    this.ceil = 1 - 0.7 * smooth(140, 175, alt);
    let vi = this.vi, T = this.T, fGE = 1, vrs = 0;
    for (let k = 0; k < 3; k++) {
      fGE = Math.max(0.8, 1 - geK / (1 + (Vt / Math.max(Math.abs(vi), 0.5)) ** 2));
      const lam = (Vc + vi * fGE) / OR;
      let CT = s.k1 * ((th0 / 3) * (1 + 1.5 * mu * mu) + (s.twist / 4) * (1 + mu * mu) - lam / 2);
      CT = clamp(CT, -0.003, (0.14 - 0.25 * mu * mu) * s.sigma); // blade stall at CT / sigma ~0.14, retreating-blade stall at speed
      T = rho * A * OR * OR * CT;
      const vh = Math.sqrt(Math.abs(T) / (2 * rho * A)) || 0.1;
      // Glauert: vi = T / (2 rho A |V'|), with a floor so it stays defined at zero net inflow
      let vNew = T / (2 * rho * A * Math.sqrt(Vt * Vt + (Vc + vi) ** 2 + 0.04 * vh * vh));
      // vortex ring state, -2 < Vc / vh < 0 at low edgewise speed: Leishman's empirical curve
      // (Principles of Helicopter Aerodynamics, eq. 2.130), faded out by ~1.2 vh of airspeed
      const x = Vc / vh;
      if (x < 0 && x > -2 && T > 0) {
        const w = 1 - smooth(0.4, 1.2, Vt / vh);
        const ve = vh * (1 - 1.125 * x - 1.372 * x * x - 1.718 * x ** 3 - 0.655 * x ** 4);
        vNew += (ve - vNew) * w;
        vrs = w * Math.exp(-(((x + 0.9) / 0.45) ** 2));
      }
      vi += (vNew - vi) * 0.6;
    }
    this.vi = vi;
    this.nY = _n.y; this.VcN = Vc; this.muN = mu; this.fGE = fGE; // for the collective assist
    this.ge = 1 / fGE;
    this.vrs = vrs;
    // vortex ring: rough, unsteady thrust loss (gentle: up to ~20 %)
    const buffet = vrs > 0.05 ? vrs * (0.75 + 0.25 * Math.sin(this.time * 9.1) * Math.sin(this.time * 3.7)) : 0;
    T *= this.ceil * (1 - 0.2 * buffet);
    if (this.dead) T = 0;
    this.T = T;
    // rotor power: climb + induced + profile (parasite power is in Vc: the disc is tilted into the wind)
    const P0 = s.cp0 * rho * A * OR ** 3 * (1 + 4.65 * mu * mu);
    this.Pmain = T * (Vc + s.rotor.kappa * vi * fGE) + P0;
    // rotor speed: engine power less losses, against the rotor's demand; a freewheel unit
    const Pin = this.Peng / s.kLoss;
    this.omega = Math.max(0, this.omega + ((Pin - this.Pmain) / (s.rotor.I * om)) * dt);
    if (this.omega < 1 && Pin <= 0) this.omega = Math.max(0, this.omega - dt * 0.5);
    if (this.dead) this.omega = Math.max(0, this.omega - dt * 8);
    // thrust at the hub
    _imp.copy(_n).multiplyScalar(T * dt);
    b.applyImpulseAtPoint(_imp, _hub, true);
    // vortex ring buffet: a little random pitch and roll
    if (buffet > 0.05) {
      const m = buffet * 0.04 * T * s.hubH * dt;
      b.applyTorqueImpulse({ x: right.x * m * Math.sin(this.time * 7.3) + fwd.x * m * Math.sin(this.time * 5.9), y: 0, z: right.z * m * Math.sin(this.time * 7.3) + fwd.z * m * Math.sin(this.time * 5.9) }, true);
    }

    // ---------------------------------------------------------------- torque and the tail rotor
    // the fuselage feels the engine's shaft torque (the rotor turns anticlockwise seen from above, so
    // it yaws the nose right); the tail rotor pushes right at the tail to hold it
    const Qshaft = Pin / om;
    _imp.copy(up).multiplyScalar(-Qshaft * dt);
    b.applyTorqueImpulse(_imp, true);
    _p.set(s.tail.hub[0], s.tail.hub[1], s.tail.hub[2]).applyQuaternion(_q).add(t);
    _imp.copy(right).multiplyScalar(this.Ttr * dt);
    b.applyImpulseAtPoint(_imp, _p, true);

    // ---------------------------------------------------------------- fuselage aerodynamics
    const V = _lv.length();
    if (V > 0.05) {
      // per axis, 0.5 rho f |v_i| v_i (cross-flow drag; the front area is the classic flat-plate figure)
      const vx = _lv.dot(right), vy = _lv.dot(up), vz = _lv.dot(fwd), h = 0.5 * rho;
      _imp.set(0, 0, 0).addScaledVector(right, -h * s.drag.side * Math.abs(vx) * vx).addScaledVector(up, -h * s.drag.top * Math.abs(vy) * vy).addScaledVector(fwd, -h * s.drag.front * Math.abs(vz) * vz).multiplyScalar(dt);
      b.applyImpulse(_imp, true);
    }
    this.surface(s.fin, right, rho, dt);
    this.surface(s.stab, up, rho, dt);

    // ---------------------------------------------------------------- campus boundary
    this.boundary(dt, t);

    // ---------------------------------------------------------------- rotor strikes
    if (this.omega > 0.3 * s.Om0 && !this.dead && (this.strikePhase = (this.strikePhase + 1) % 2) === 0) this.strikeCheck(up, right, fwd);

    // park: asleep once still with the rotor stopped
    if (!this.driver && !this.ap && this.omega < 0.5 && !this.running && this.grounded && V < 0.2 && _av.length() < 0.1) {
      this._quiet = (this._quiet || 0) + dt;
      if (this._quiet > 2) b.sleep();
    } else this._quiet = 0;
  }

  collectivePitch() {
    const [a, b] = this.spec.th75;
    return a + (b - a) * this.lever;
  }

  /** Lever position for a thrust, from the current inflow (the inverse of the CT equation). */
  leverFor(T, rho, mu, lam, OR) {
    const s = this.spec;
    const CT = T / (rho * s.A * OR * OR);
    const th0 = (3 * (CT / s.k1 - (s.twist / 4) * (1 + mu * mu) + lam / 2)) / (1 + 1.5 * mu * mu);
    const th75 = th0 + 0.75 * s.twist;
    const [a, b] = s.th75;
    return (th75 - a) / (b - a);
  }

  /** Fin or stabiliser: a flat lifting surface with normal n (body), stalling at ~0.6 of |v|. */
  surface(sf, n, rho, dt) {
    const b = this.body;
    _p.copy(b.translation()).add(_w.set(sf.at[0], sf.at[1], sf.at[2]).applyQuaternion(_q));
    _d.subVectors(_p, _com);
    _v.crossVectors(_av, _d).add(_lv);
    const V = _v.length();
    if (V < 1) return;
    const vn = clamp(_v.dot(n), -0.6 * V, 0.6 * V);
    const F = -0.5 * rho * sf.area * sf.cla * V * vn;
    _imp.copy(n).multiplyScalar(F * dt);
    b.applyImpulseAtPoint(_imp, _p, true);
  }

  /**
   * Assists (or the autopilot) turn the inputs into lever, cyclic tilt and tail rotor thrust.
   * Player ctl: roll, pitch (-1..1, + right / + forward), coll (+1 W climb, -1 S descend), yaw (+ right).
   */
  controlStep(dt, up, right, fwd) {
    const s = this.spec, c = this.ctl;
    const om = Math.max(this.omega, 2), OR = om * s.rotor.R;
    const rho = this.rho, m = this.mass;
    const human = !!this.driver?.def;
    let pitchT, bankT, vsCmd, rCmd;
    const gs = Math.hypot(_lv.x, _lv.z);
    const vF = _lv.dot(_fh), vR = _lv.dot(_rh);
    if (this.ap) {
      // autopilot: fly towards ap.target at up to ap.speed, hold ap.alt, face ap.look
      const ap = this.ap, t = this.body.translation();
      const dx = ap.target.x - t.x, dz = ap.target.z - t.z, d = Math.hypot(dx, dz) || 1;
      const vmax = Math.min(ap.speed || 22, 0.45 * d + 1);
      const wx = (dx / d) * vmax, wz = (dz / d) * vmax;
      const ax = clamp(0.7 * (wx - _lv.x), -4, 4), az = clamp(0.7 * (wz - _lv.z), -4, 4);
      const aF = ax * _fh.x + az * _fh.z, aR = ax * _rh.x + az * _rh.z;
      pitchT = -Math.atan(aF / G0);
      bankT = Math.atan(aR / G0);
      vsCmd = clamp(0.5 * (ap.alt - t.y), -4, 5);
      const lx = (ap.look || ap.target).x - t.x, lz = (ap.look || ap.target).z - t.z;
      const want = Math.atan2(-lx, -lz);
      rCmd = clamp(1.4 * wrap(want - this.heading), -0.6, 0.6);
    } else if (human) {
      const sx = clamp(c.roll, -1, 1), sy = clamp(c.pitch, -1, 1);
      pitchT = -sy * 0.3; // ~17 deg nose down at full forward stick
      // out of power at speed (or the rotor drooping): ease the nose up rather than sink (assist)
      const short = this.engine === 'running' && (this.Peng > 0.97 * this.Pavail || this.omega < 0.975 * s.Om0) && this.vs < 0.5;
      this.pTrim = clamp((this.pTrim || 0) + (short ? 0.12 : -0.2) * dt, 0, 0.25);
      pitchT = Math.min(0, pitchT + this.pTrim) + Math.max(0, pitchT);
      bankT = sx * 0.6; // ~35 deg of bank
      // stick released at low speed: hold a hover (lean against any drift)
      const free = 1 - Math.min(1, Math.hypot(sx, sy) * 3);
      const lo = free * (1 - smooth(8, 16, gs));
      pitchT += lo * clamp(0.035 * vF, -0.14, 0.14);
      bankT -= lo * clamp(0.035 * vR, -0.14, 0.14);
      // ...with a slow trim for what that leaves (the tail rotor's push, anything else), and the bank
      // that cancels the tail rotor's sideways push, fed forward (left skid low, like the real thing)
      this.trimF = clamp((this.trimF || 0) + lo * 0.02 * vF * dt, -0.08, 0.08);
      this.trimR = clamp((this.trimR || 0) - lo * 0.02 * vR * dt, -0.08, 0.08);
      pitchT += lo * this.trimF;
      bankT += lo * this.trimR - (1 - smooth(10, 22, gs)) * Math.atan(this.Ttr / (m * G0));
      if (c.coll > 0.05) { vsCmd = 7.5 * c.coll; this.hold = null; }
      else if (c.coll < -0.05) { vsCmd = Math.max(6 * c.coll, -0.5 - 0.3 * Math.max(0, this.agl)); this.hold = null; } // eases the sink near the ground
      else {
        // hold the height once the climb or descent has stopped
        if (this.hold == null && Math.abs(this.vs) < 1.2) this.hold = this.body.translation().y;
        vsCmd = this.hold == null ? 0 : clamp(0.8 * (this.hold - this.body.translation().y), -2.5, 2.5);
      }
      // the campus airspace ends at ~150 m: the assist will not climb through it
      const y = this.body.translation().y;
      if (y > 136) vsCmd = Math.min(vsCmd, 0.6 * (148 - y));
      // pedals: yaw rate, plus the turn rate that goes with the bank in forward flight (coordination)
      const coord = smooth(10, 22, gs);
      rCmd = -clamp(c.yaw, -1, 1) * (1.1 - 0.5 * coord) - coord * (G0 * Math.tan(this.lean)) / Math.max(gs, 10);
    } else {
      pitchT = 0; bankT = 0; vsCmd = null; rCmd = 0;
    }

    // collective
    const T = Math.max(this.T, 1);
    const ny = Math.max(0.5, this.nY ?? up.y);
    if (this.engine === 'dead' && (human || this.ap)) {
      // autorotation: the lever keeps the rotor in the green unless W pulls it up (the flare)
      if (c.coll > 0.05 || (this.agl < 9 && this.vs < -1.5 && !this.grounded)) {
        // the flare: W (or, as an assist, the last few metres) spends the rotor's stored energy on
        // thrust to arrest the sink; rotor speed sags while it lasts
        const aCmd = clamp(1.6 * (-0.8 - this.vs), -4, 12);
        const Treq = (m * (G0 + aCmd)) / ny / this.ge;
        const want = this.leverFor(Treq, rho, this.muN || 0, ((this.VcN || 0) + this.vi * (this.fGE || 1)) / OR, OR);
        this.lever = clamp(this.lever + clamp(want - this.lever, -2.5 * dt, 2.5 * dt), 0, 1);
      } else if (c.coll < -0.05) this.lever = Math.max(0, this.lever - 1.2 * dt);
      else {
        // ask for about the weight in thrust, more when the rotor runs fast, less when it sags (with
        // rate damping): steady autorotation settles near 100 % rotor speed
        const e = this.omega / s.Om0 - 1.01, ed = (this.omega - (this.omPrev ?? this.omega)) / dt / s.Om0;
        const Treq = ((m * G0) / ny) * clamp(1 + 3 * e + 1.2 * ed, 0.3, 1.5);
        const want = this.leverFor(Treq, rho, this.muN || 0, ((this.VcN || 0) + this.vi * (this.fGE || 1)) / OR, OR);
        this.lever = clamp(this.lever + clamp(want - this.lever, -1.5 * dt, 1.5 * dt), 0, 1);
      }
    } else if (vsCmd != null && this.running) {
      if (this.grounded && vsCmd <= 0.05 && (c.coll <= 0 || !human) && !this.ap) {
        this.lever = Math.max(0, this.lever - 0.8 * dt); // sitting on the skids: lever down
        this.hold = null;
      } else {
        const aCmd = clamp(1.6 * (vsCmd - this.vs), -4, 6);
        const Treq = (m * (G0 + aCmd)) / ny / this.ge;
        let want = this.leverFor(Treq, rho, this.muN || 0, ((this.VcN || 0) + this.vi * (this.fGE || 1)) / OR, OR);
        // keep the rotor speed: no more lever than the engine can turn (a GTA assist; real pilots watch it)
        if (this.omega < 0.97 * s.Om0 && this.engine === 'running') want = Math.min(want, this.lever - 0.6 * dt);
        this.lever += clamp(want - this.lever, -1.2 * dt, 1.2 * dt);
        this.lever = clamp(this.lever, 0, 1);
      }
    } else if (!this.running && this.engine !== 'dead') {
      this.lever = Math.max(0, this.lever - 0.5 * dt);
    }

    this.omPrev = this.omega;
    // cyclic: attitude command -> disc tilt for the moment it needs (thrust x hub height)
    const I = s.I;
    const q = _av.dot(right), p = _av.dot(fwd);
    const wp = this.ap ? 2.2 : 2.6, wr = this.ap ? 2.6 : 3.2;
    // PID on attitude; the integral trims out steady moments (the stabiliser's download at speed)
    const flying = !this.grounded && (human || this.ap);
    const eP = pitchT - this.pitch, eR = bankT - this.lean;
    this.iP = flying ? clamp((this.iP || 0) + eP * dt, -0.25, 0.25) : 0;
    this.iR = flying ? clamp((this.iR || 0) + eR * dt, -0.15, 0.15) : 0;
    const Mp = I.x * (wp * wp * (eP + 0.6 * this.iP) - 2 * 0.95 * wp * q);
    const Mr = I.z * (wr * wr * (eR + 0.6 * this.iR) - 2 * 0.95 * wr * p);
    const arm = Math.max(T, 0.25 * m * G0) * s.hubH;
    // blowback is trimmed out with cyclic, as a pilot does
    let tf = -Mp / arm + (this.bbF || 0), tr = Mr / arm + (this.bbR || 0);
    if (this.grounded && this.lever < 0.35) { tf *= 0.3; tr *= 0.3; } // light on the skids
    const tm = s.tiltMax;
    this.tilt.f += clamp(clamp(tf, -tm, tm) - this.tilt.f, -2 * dt, 2 * dt);
    this.tilt.r += clamp(clamp(tr, -tm, tm) - this.tilt.r, -2 * dt, 2 * dt);

    // tail rotor: cancel the shaft torque, plus the yaw-rate loop
    const Q = this.Peng / s.kLoss / Math.max(this.omega, 2);
    const yawRate = _av.dot(up);
    const kq = (this.omega / s.Om0) ** 2;
    const Mz = I.y * 3.5 * ((rCmd || 0) - yawRate);
    this.Ttr = clamp(Q / s.tail.arm + Mz / s.tail.arm, -s.tail.maxT * kq, s.tail.maxT * kq);
  }

  /** Four spring-damper skid contacts on rays along the body's down axis, with skid friction. */
  skidStep(dt, t, up, right, fwd) {
    const b = this.body, s = this.spec, k = s.skids, world = this.physics.world;
    const ray = this.ray || (this.ray = new this.physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }));
    const m4 = this.mass / 4;
    const kS = (this.mass * G0) / (4 * k.sag);
    const cS = 2 * k.zeta * Math.sqrt(kS * m4);
    const L0 = k.mount + k.sag;
    let n = 0, wasGrounded = this.grounded;
    for (const sk of this.skids) {
      _p.set(sk.x, k.mount, sk.z).applyQuaternion(_q).add(t);
      ray.origin.x = _p.x; ray.origin.y = _p.y; ray.origin.z = _p.z;
      ray.dir.x = -up.x; ray.dir.y = -up.y; ray.dir.z = -up.z;
      const hit = up.y > 0.3 ? world.castRayAndGetNormal(ray, L0 + 0.05, true, undefined, SKID_RAY, undefined, b) : null;
      const was = sk.contact;
      sk.contact = false;
      if (!hit) { sk.s = L0; continue; }
      const toi = hit.timeOfImpact ?? hit.toi;
      if (toi > L0) { sk.s = L0; continue; }
      sk.contact = true;
      n++;
      sk.point.set(_p.x - up.x * toi, _p.y - up.y * toi, _p.z - up.z * toi);
      sk.normal.set(hit.normal.x, hit.normal.y, hit.normal.z);
      const sPrev = sk.s;
      sk.s = toi;
      // contact point velocity
      _d.subVectors(sk.point, _com);
      _v.crossVectors(_av, _d).add(_lv);
      const vn = _v.dot(sk.normal);
      if (!was) this.touchV = Math.max(this.touchV, -vn);
      const comp = L0 - toi;
      const sDot = was ? (sPrev - toi) / dt : -vn; // + compressing
      let F = kS * comp + cS * sDot;
      if (comp > 0.15) F += kS * 10 * (comp - 0.15);
      F = Math.max(0, F);
      _imp.copy(up).multiplyScalar(F * dt);
      // friction along and across the skid, capped by mu N
      const vt = _w.copy(_v).addScaledVector(sk.normal, -vn);
      const along = vt.dot(fwd), across = vt.dot(right);
      const N = F * Math.max(0, up.dot(sk.normal));
      const jA = clamp(-along * m4 * 0.5, -k.mu[0] * N * dt, k.mu[0] * N * dt);
      const jX = clamp(-across * m4 * 0.5, -k.mu[1] * N * dt, k.mu[1] * N * dt);
      _imp.addScaledVector(fwd, jA).addScaledVector(right, jX);
      b.applyImpulseAtPoint(_imp, sk.point, true);
    }
    this.contacts = n;
    this.grounded = n >= 2;
    if (this.grounded && !wasGrounded) {
      // touchdown: the sink rate decides
      if (this.touchV > 0.5) this.events?.touchdown?.(this, this.touchV);
    }
    if (!n) this.touchV = 0;
    else if (this.grounded) this.touchV = 0;
  }

  /** Push back gently from the campus outline, so it can cross the wall line but not leave. */
  boundary(dt, t) {
    const e = this.edge;
    this.pushed = Math.max(0, this.pushed - dt);
    if (!e || this.dead) return;
    const margin = this.spec.rotor.R + 3;
    const d = e.dist - margin; // m inside the allowed area (negative = beyond)
    const vOut = _lv.x * e.nx + _lv.z * e.nz;
    const amax = 9;
    const vAllow = Math.sqrt(2 * amax * Math.max(0, d));
    let a = 0;
    if (vOut > vAllow) a += (vOut - vAllow) * 4;
    if (d < 0) a += -d * 1.5 + Math.max(0, vOut) * 2;
    if (a <= 0) return;
    a = Math.min(a, 2.5 * G0);
    this.pushed = 1.5;
    const J = this.mass * a * dt;
    this.body.applyImpulse({ x: -e.nx * J, y: 0, z: -e.nz * J }, true);
  }

  /** Rays in the disc plane against the world; the tree crowns are checked by the system. */
  strikeCheck(up, right, fwd) {
    const s = this.spec, R = s.rotor.R, world = this.physics.world;
    const ray = this.sray || (this.sray = new this.physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }));
    ray.origin.x = _hub.x + up.x * 0.08; ray.origin.y = _hub.y + up.y * 0.08; ray.origin.z = _hub.z + up.z * 0.08;
    const barrier = this.ctx.barrier;
    const pred = barrier ? (this.strikePred ||= (col) => !barrier.has(col.handle)) : undefined;
    this.strikeN = (this.strikeN || 0) + 1;
    for (let i = 0; i < 4; i++) {
      const a = ((this.strikeN * 0.37 + i / 4) % 1) * Math.PI * 2;
      const cx = Math.cos(a), sx = Math.sin(a);
      ray.dir.x = right.x * cx + fwd.x * sx; ray.dir.y = right.y * cx + fwd.y * sx; ray.dir.z = right.z * cx + fwd.z * sx;
      const hit = world.castRay(ray, R, true, undefined, STRIKE_RAY, undefined, this.body, pred);
      if (hit) {
        const toi = hit.timeOfImpact ?? hit.toi;
        const pt = new THREE.Vector3(ray.origin.x + ray.dir.x * toi, ray.origin.y + ray.dir.y * toi, ray.origin.z + ray.dir.z * toi);
        this.rotorStrike(pt, this.physics.colliderOwner.get(hit.collider.handle));
        return;
      }
    }
    // tree crowns (visual only in the physics world): a sphere-ish crown per tree
    const trees = this.ctx.trees?.(_hub.x, _hub.z, R + 6);
    if (trees) for (const tr of trees) {
      const dy = _hub.y - tr.y;
      if (Math.abs(dy) > tr.h) continue;
      const rc = tr.r * Math.sqrt(Math.max(0, 1 - (dy / tr.h) ** 2));
      if (Math.hypot(tr.x - _hub.x, tr.z - _hub.z) < R + rc * 0.8 && up.y > 0.5) {
        this.rotorStrike(new THREE.Vector3(tr.x, _hub.y, tr.z), null);
        return;
      }
    }
  }

  rotorStrike(point, other) {
    if (this.dead || this.struck) return;
    this.struck = true;
    this.events?.rotorStrike?.(this, point, other);
    // the blades let go: no lift, a hard yaw kick from the stopped rotor
    this.omega *= 0.1;
    this.body.applyTorqueImpulse({ x: 0, y: this.spec.rotor.I * this.spec.Om0 * 0.3, z: 0 }, true);
    this.damage(1200, { kind: 'vehicle', point });
  }

  /** Scripted control: { roll, pitch, coll, yaw } like the player (pass null to release). */
  setInput(inp) {
    if (!inp) return;
    Object.assign(this.ctl, inp);
    if (!this.driver) this.driver = { scripted: true, def: { id: 'script' } };
    if (this.body?.isSleeping()) this.body.wakeUp();
  }

  damage(amount, info = {}) {
    if (this.dead || !(amount > 0)) return;
    // an aircraft skin stops less than a car body (game balance)
    const k = info.kind === 'bullet' ? 1.8 : 1;
    this.health = Math.max(0, this.health - amount * k);
    if (info.attacker) this.lastAttacker = info.attacker;
    if (this.health < 250 && this.engine !== 'dead' && this.engine !== 'off') this.failEngine();
    this.events?.damage?.(this, amount * k, info);
    if (this.health <= 0) this.explode(info);
  }

  explode(info = {}) {
    if (this.dead) return;
    this.dead = true;
    this.wrecked = true;
    this.health = 0;
    this.engine = 'dead';
    this.ap = null;
    this.events?.explode?.(this, info);
  }

  dispose() {
    this.physics.remove(this.body);
    this.body = null;
    this.obj.parent?.remove(this.obj);
  }

  // ------------------------------------------------------------------ visuals (per frame)
  updateVisual(dt, night, flash) {
    const m = this.model;
    if (!m) return;
    const f = this.omega / this.spec.Om0;
    // the blades: shown turning at no more than ~4 rev/s, so a 60 Hz frame does not strobe them
    // backwards; the blur disc fades in above ~40 % rotor speed
    this.rotA = ((this.rotA || 0) + Math.min(this.omega, 25) * dt) % (Math.PI * 2);
    this.tailA = ((this.tailA || 0) + Math.min(this.omega * 6.5, 30) * dt) % (Math.PI * 2);
    m.rotor.rotation.y = this.rotA;
    m.tailRotor.rotation.x = this.tailA;
    const blur = smooth(0.35, 0.85, f);
    m.disc.material.opacity = 0.32 * blur;
    m.disc.visible = blur > 0.01 && !this.dead;
    // nav lights: steady red / green / white with the avionics on, red beacon at ~1 Hz, white strobe double-flash
    const on = !this.dead && (this.running || this.omega > 1 || !!this.driver || !!this.ap);
    const beacon = on && (flash % 1) < 0.12;
    const ph = flash % 1.2;
    const strobe = on && (ph < 0.05 || (ph > 0.16 && ph < 0.21));
    m.setLights(on, beacon, strobe, night);
  }
}
