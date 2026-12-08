// One vehicle: a Rapier dynamic rigid body plus a raycast wheel model, run in physics.beforeStep at
// 120 Hz. Per step:
//   1. suspension: one ray per wheel (along the strut; straight down for bikes with a torus tyre),
//      spring + bump/rebound damper + progressive bump stop, anti-roll bars from the roll gradient;
//   2. tyres and drivetrain in 10 substeps (1200 Hz): transient slip with relaxation lengths, magic
//      formula with combined slip and load sensitivity, wheel spin with inertia, the engine coupled
//      through clutch / torque converter, gearbox and open differential, brakes with ABS, rolling
//      resistance; low-speed damping so it holds still at a standstill;
//   3. forces go into the body as impulses at the contact points; aero drag at the CG;
//   4. bikes: rider balance torque that tracks the lean a real rider would hold (v^2 / (g R)),
//      steering follows the lean (counter-steering emulated), side stand when parked.
//
// Everything is plain physics with published inputs: masses, CG, wheelbase, tracks, spring rates
// from ride frequency, damping from damping ratio, bar rates from the roll gradient, brake torque
// from the deceleration the system can deliver, steering lock from the published turning circle.
import * as THREE from 'three';
import { G, groups } from '../core/physics.js';
import { Drivetrain, RPM } from './drivetrain.js';
import { tyreParams, tyreForce, relax } from './tyre.js';
import { ACC_G, RHO } from './specs.js';
import { FLAT_ASPHALT } from './surface.js';

const SUB = 10; // tyre/drivetrain substeps per physics step
const DRIVER = 75; // kg, one adult (published 0-100 tests are with a driver)
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

// scratch
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _r = new THREE.Vector3();
const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _com = new THREE.Vector3(), _lv = new THREE.Vector3(), _av = new THREE.Vector3();
const _fw = new THREE.Vector3(), _lat = new THREE.Vector3(), _p = new THREE.Vector3(), _n = new THREE.Vector3(), _imp = new THREE.Vector3();
const _tyre = { fx: 0, fy: 0, mu: 0, sat: 0 };
const WHEEL_RAY = groups(G.WHEELRAY, G.STATIC | G.VEHICLE | G.PROP);

export class Vehicle {
  /**
   * ctx: { physics, surface?, scene? }. model: from models.js buildModel (or null for headless).
   * opts: { y, parked, color, plate, owner }
   */
  constructor(ctx, specId, spec, model, x, z, heading, opts = {}) {
    this.ctx = ctx;
    this.physics = ctx.physics;
    this.surface = ctx.surface || FLAT_ASPHALT;
    this.specId = specId;
    this.spec = spec;
    this.kind = spec.kind;
    this.bike = spec.kind === 'bike';
    this.isVehicle = true;
    this.name = spec.name;
    this.model = model;
    this.obj = model ? model.root : new THREE.Group();
    this.obj.userData.vehicle = this;
    this.health = 1000;
    this.dead = false;
    this.wrecked = false;
    this.driver = null; // Player or AI driver record
    this.ai = null;
    this.owner = opts.owner || null;
    this.plate = opts.plate || '';
    this.pos = new THREE.Vector3(x, opts.y || 0, z);
    this.heading = heading;
    this.speed = 0;
    this.ctl = { x: 0, y: 0, handbrake: false, clutch: false };
    this.braking = 0;
    this.throttle = 0;
    this.reverseHold = 0;
    this.skid = 0; // 0..1 worst tyre saturation past the peak, for audio / marks
    this.lean = 0;
    this.pitch = 0;
    this.airborne = false;
    this.impact = 0; // accumulated delta-v this frame from contacts
    this.impactPoint = null;
    this.lastImpactT = 0;
    this.onFire = 0;
    this.time = 0;
    this.setup();
    this.createBody(x, z, heading, opts.y || 0);
    this.drive = new Drivetrain(spec);
    this.drive.onShift = (g) => this.events?.shift?.(this, g);
    if (opts.parked) {
      this.ctl.handbrake = true;
      if (this.drive.t.coupling !== 'tc') this.drive.select(1);
    }
  }

  // ------------------------------------------------------------------ derived parameters
  setup() {
    const s = this.spec, d = s.dims;
    this.riderMass = this.bike ? 0 : DRIVER; // bikes add the rider when mounted
    this.mass = s.mass + this.riderMass;
    const WB = d.wheelbase;
    this.WB = WB;
    // wheel layout
    const W = [];
    const add = (x, z, front, R) => W.push({ x, z, front, R, left: x < -0.01, right: x > 0.01 });
    if (this.bike) { add(0, -WB / 2, true, s.tyres.rF); add(0, WB / 2, false, s.tyres.rR); }
    else if (s.kind === 'rickshaw') { add(0, -WB / 2, true, s.tyres.rF); add(-d.trackR / 2, WB / 2, false, s.tyres.rR); add(d.trackR / 2, WB / 2, false, s.tyres.rR); }
    else { add(-d.trackF / 2, -WB / 2, true, s.tyres.rF); add(d.trackF / 2, -WB / 2, true, s.tyres.rF); add(-d.trackR / 2, WB / 2, false, s.tyres.rR); add(d.trackR / 2, WB / 2, false, s.tyres.rR); }
    this.wheels = W;
    const drive = s.drive;
    for (const w of W) {
      w.driven = drive === 'fwd' ? w.front : !w.front; // rwd, rear (bike), electric rear axle
      w.steers = w.front;
    }
    this.driven = W.filter((w) => w.driven);
    this.tp = tyreParams(s);
    this.computeMass();
    // relaxation lengths: lateral ~1.5 R, longitudinal ~0.8 R (Pacejka ch. 7 ranges, approx)
    for (const w of W) {
      w.sigX = 0.8 * w.R;
      w.sigY = (this.bike ? 1.0 : 1.5) * w.R;
      // wheel + tyre + brake rotor inertia, ~70 % of the mass at the tyre radius (approx)
      w.I = 0.7 * s.tyres.wheelMass * w.R * w.R + (w.driven ? 0.05 : 0.02);
      w.omega = 0; w.ux = 0; w.uy = 0; w.fx = 0; w.fy = 0; w.Fz = 0; w.Fs = 0;
      w.contact = false; w.steer = 0; w.spin = 0; w.abs = 1; w.sat = 0;
      w.point = new THREE.Vector3(); w.normal = new THREE.Vector3(0, 1, 0);
      w.surface = this.surface.at(0, 0);
      w.otherBody = null;
    }
    // steering lock from the published minimum turning radius (outer front wheel): sin(d_o) = WB/R
    const st = s.steer;
    if (st.lock) this.lock = st.lock;
    else {
      const t = d.trackF || 0;
      const dOut = Math.asin(Math.min(0.95, WB / st.turnRadius));
      // equivalent bicycle angle at the axle centre
      this.lock = Math.atan(WB / (WB / Math.tan(dOut) - t / 2));
    }
    // aero: frontal area ~0.82 x width x height for cars (common estimate), given for bikes
    this.CdA = s.aero.cd * (s.aero.area || 0.82 * d.width * d.height);
  }

  /** Mass properties, suspension rates and brakes; re-run when a rider gets on or off a bike. */
  computeMass() {
    const s = this.spec, d = s.dims, g = ACC_G, WB = this.WB, W = this.wheels;
    const m = (this.mass = s.mass + this.riderMass);
    // CG: a = distance behind the front axle. Rider on a bike: ~75 kg with CG ~1.0 m up, near mid.
    let a = (1 - s.frontWeight) * WB, h = s.cgHeight;
    if (this.bike && this.riderMass) {
      const ar = WB * 0.6, hr = 1.0;
      a = (s.mass * a + this.riderMass * ar) / m;
      h = (s.mass * h + this.riderMass * hr) / m;
    }
    this.cgA = a; this.cgH = h;
    const b = WB - a;
    this.com = new THREE.Vector3(0, h, -WB / 2 + a);
    // inertia: yaw from the dynamic index k^2 = 0.95 a b (Milliken, RCVD ch. 5), pitch ~0.9 of yaw,
    // roll with radius of gyration ~0.36 x width for cars; slender bodies for bikes.
    let Iyaw, Ipitch, Iroll;
    if (this.bike) {
      Iyaw = m * (0.32 * d.length) ** 2;
      Ipitch = Iyaw * 1.05;
      Iroll = m * 0.22 ** 2;
    } else {
      Iyaw = 0.95 * m * a * b;
      Ipitch = 0.9 * Iyaw;
      Iroll = m * (0.36 * d.width) ** 2;
    }
    this.Iroll = Iroll;
    if (this.body) {
      this.body.setAdditionalMassProperties(m, { x: this.com.x, y: this.com.y, z: this.com.z }, { x: Ipitch, y: Iyaw, z: Iroll }, { x: 0, y: 0, z: 0, w: 1 }, true);
    }
    this.massProps = { m, com: this.com.clone(), I: { x: Ipitch, y: Iyaw, z: Iroll } };
    // suspension per axle: k from ride frequency, static sag, damping from the damping ratio
    const front = W.filter((w) => w.front), rear = W.filter((w) => !w.front);
    const axleLoad = { f: (m * g * b) / WB, r: (m * g * a) / WB };
    const sp = s.susp;
    for (const w of W) {
      const n = w.front ? front.length : rear.length;
      const corner = (w.front ? axleLoad.f : axleLoad.r) / n;
      const mc = corner / g;
      const f = w.front ? sp.fF : sp.fR;
      w.k = mc * (2 * Math.PI * f) ** 2;
      w.sag = corner / w.k;
      const cc = 2 * Math.sqrt(w.k * mc);
      w.cBump = 0.75 * sp.zeta * cc;
      w.cReb = 1.3 * sp.zeta * cc;
      w.sStatic = this.bike ? 0.3 : 0.25; // strut length at ride height (geometry, arbitrary)
      w.mountY = w.R + w.sStatic;
      w.sFree = w.sStatic + w.sag;
      w.sMin = w.sStatic - sp.bump;
      w.sMax = w.sStatic + sp.droop;
      if (w.s == null) { w.s = w.sStatic; w.sPrev = w.sStatic; }
      w.Fz0 = corner;
      w.mq = mc;
      w.kBump = w.k * 6; // progressive rubber bump stop
    }
    // anti-roll bars from the target roll gradient: K_total = m g h' / (phi per g), h' ~ CG height
    // above a 0.1 m roll axis. Springs give k t^2 / 2 per axle; bars make up the rest, 65 % front.
    this.arb = [];
    if (!this.bike && sp.rollGradient) {
      const phi = (sp.rollGradient * Math.PI) / 180;
      const Kt = (m * g * Math.max(0.1, h - 0.1)) / phi;
      const tf = d.trackF, tr = d.trackR;
      const Ks = front.length === 2 ? (front[0].k * tf * tf) / 2 : 0;
      const Kr = rear.length === 2 ? (rear[0].k * tr * tr) / 2 : 0;
      const need = Math.max(0, Kt - Ks - Kr);
      const fShare = front.length === 2 ? (rear.length === 2 ? 0.65 : 1) : 0;
      if (front.length === 2) this.arb.push({ l: front[0], r: front[1], k: (need * fShare) / (tf * tf) });
      if (rear.length === 2) this.arb.push({ l: rear[0], r: rear[1], k: (need * (1 - fShare)) / (tr * tr) });
      this.rollStiffness = Kt;
    }
    // brakes: total torque = deliverable deceleration x weight x radius, split by bias
    const br = s.brakes;
    const Ravg = (s.tyres.rF + s.tyres.rR) / 2;
    const Tb = br.maxG * m * g * Ravg;
    for (const w of W) {
      const n = w.front ? front.length : rear.length;
      w.Tb = ((w.front ? br.bias : 1 - br.bias) * Tb) / n;
      // handbrake / parking brake on the rear: enough to lock them (1.5 x mu x static load x R)
      w.Thb = w.front ? 0 : 1.5 * s.tyre.mu * w.Fz0 * w.R;
    }
    // bike rider balance: PD gains on lean about the contact line, omega_n ~ 5 rad/s
    if (this.bike) {
      const Ic = this.Iroll + m * h * h;
      const wn = 5;
      this.balance = { kp: Ic * wn * wn + m * g * h, kd: 2 * 0.9 * wn * Ic, max: 1.6 * m * g * h };
    }
  }

  createBody(x, z, heading, y) {
    const P = this.physics, R = P.R;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
    const mp = this.massProps;
    const desc = R.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setCcdEnabled(true)
      .setAngularDamping(0.05)
      .setAdditionalMassProperties(mp.m, { x: mp.com.x, y: mp.com.y, z: mp.com.z }, mp.I, { x: 0, y: 0, z: 0, w: 1 });
    this.body = P.world.createRigidBody(desc);
    let cd = this.model?.hull ? R.ColliderDesc.convexHull(this.model.hull) : null;
    if (!cd) {
      const d = this.spec.dims;
      cd = R.ColliderDesc.cuboid(d.width / 2, (d.height - d.clearance) / 2, d.length / 2).setTranslation(0, (d.height + d.clearance) / 2, 0);
    }
    // body panels slide along walls and other cars (painted steel on concrete ~0.3, less once it is
    // scraping): the lower of the two frictions, so a glancing blow scrapes instead of hooking the
    // nose into the wall; a little restitution so a hit is a thud, not a bounce
    cd.setDensity(0).setFriction(0.22).setFrictionCombineRule(P.R.CoefficientCombineRule.Min).setRestitution(0.1)
      .setCollisionGroups(groups(G.VEHICLE, 0xffff & ~G.CHAR))
      .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(mp.m * 1.2 * 120); // ~1.2 m/s of delta-v in one step
    this.collider = P.world.createCollider(cd, this.body);
    P.colliderOwner.set(this.collider.handle, this);
    this.obj.position.set(x, y, z);
    this.obj.quaternion.copy(q);
    this.synced = P.sync(this.body, this.obj);
  }

  setRider(on) {
    if (!this.bike) return;
    this.riderMass = on ? DRIVER : 0;
    this.computeMass();
  }

  get rpm() { return this.drive.rpm; }
  get gear() { return this.drive.gear; }
  get gearLabel() { return this.drive.gearLabel; }
  get load() { return this.throttle; }

  /**
   * Point the chase camera looks at: a little above the chassis centre, carried forward by the time
   * the physics accumulator holds (so the camera does not judder when frames and 120 Hz steps beat).
   * out.veh is this vehicle, for the camera's size and velocity.
   */
  cameraTarget(out = this._camT || (this._camT = new THREE.Vector3())) {
    const h = this.spec.dims.height;
    const b = this.body, ahead = Math.min(this.physics.acc || 0, 1 / 60);
    const t = b ? b.translation() : this.pos, lv = b ? b.linvel() : { x: 0, y: 0, z: 0 };
    out.set(t.x + lv.x * ahead, t.y + lv.y * ahead + h * 0.55 - 0.9, t.z + lv.z * ahead);
    out.veh = this;
    return out;
  }

  wantsAwake() {
    return !!this.driver || (this.ai && !this.ai.parked) || Math.abs(this.ctl.y) > 0.01;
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
    this.speed = _lv.dot(fwd);
    this.lean = Math.asin(clamp(-right.y, -1, 1));
    this.pitch = Math.asin(clamp(fwd.y, -1, 1));
    const v = this.speed, av = Math.abs(v);

    // ---------------------------------------------------------------- driver inputs
    this.controls(dt);

    // ---------------------------------------------------------------- steering
    const human = !!this.driver?.def; // a player (keyboard: -1 / 0 / +1)
    // body slip angle at the CG: + when the car is travelling to the right of where it points
    const vLat = _lv.dot(right);
    this.slip = av > 3 ? Math.atan2(vLat, av) : 0;
    this.hbT = this.handbrake ? 0 : (this.hbT ?? 9) + dt; // time since the handbrake was let go
    let steerIn = clamp(this.ctl.x, -1, 1);
    if (human) {
      // keys go through a speed-sensitive ramp, like a driver feeding in lock: full lock in ~0.2 s
      // parking, ~0.5 s at 100 km/h; letting go self-centres faster than turning in
      const cur = this.steerIn || 0;
      const back = steerIn * cur <= 0 || Math.abs(steerIn) < Math.abs(cur);
      const rate = (back ? 7 : 5.5 - 3.5 * smooth(av / 30)) * dt;
      steerIn = this.steerIn = cur + clamp(steerIn - cur, -rate, rate);
    } else this.steerIn = steerIn;
    let delta;
    if (this.bike) delta = this.bikeSteer(dt, steerIn, v);
    else {
      const mu = this.wheels[0].surface.mu * this.tp.mu;
      let target;
      if (human) {
        // speed-sensitive lock: full lock only asks for ~0.85 of the grip plus most of the peak slip
        // angle, so holding a key at speed carves a fast, stable arc instead of scrubbing or spinning
        const lim = Math.min(this.lock, Math.atan((this.WB * 0.85 * mu * ACC_G) / Math.max(1, v * v)) + 0.7 * Math.atan(this.tp.tap));
        target = steerIn * lim;
        // counter-steer assist: steer into a rear-end slide (a driver catching it), off on the handbrake
        if (v > 3 && this.hbT > 0.6 && Math.abs(this.slip) > 0.03) {
          const cs = 0.9 * (this.slip - Math.sign(this.slip) * 0.03);
          target = clamp(target + cs, -this.lock, this.lock);
        }
      } else {
        // AI / scripted: same limit the traffic driver was tuned with (curvature for ~1.1 g + peak slip)
        const lim = Math.min(this.lock, Math.atan((this.WB * 1.1 * mu * ACC_G) / Math.max(1, v * v)) + Math.atan(this.tp.tap));
        target = steerIn * lim;
      }
      // the rack's own speed (approx: ~2-3 steering-wheel turns per second at 14:1)
      const rate = this.spec.steer.rate * (human ? 2.2 : 1) * dt * (Math.abs(target) < Math.abs(this.steerAngle || 0) ? 1.6 : 1);
      delta = (this.steerAngle || 0) + clamp(target - (this.steerAngle || 0), -rate, rate);
    }
    this.steerAngle = delta;
    // Ackermann: each front wheel points at the common turn centre
    const Rt = Math.abs(delta) > 1e-4 ? this.WB / Math.tan(delta) : Infinity;
    for (const w of this.wheels) {
      if (!w.steers) { w.steer = 0; continue; }
      w.steer = Rt === Infinity || w.x === 0 ? delta : Math.atan(this.WB / (Rt - w.x));
    }

    // ---------------------------------------------------------------- suspension rays
    const world = this.physics.world;
    const ray = this.ray || (this.ray = new this.physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }));
    const cosL = Math.max(0.05, up.y);
    for (const w of this.wheels) {
      // mount point in world
      _p.set(w.x, w.mountY, w.z).applyQuaternion(_q).add(t);
      w.mount = w.mount || new THREE.Vector3();
      w.mount.copy(_p);
      ray.origin.x = _p.x; ray.origin.y = _p.y; ray.origin.z = _p.z;
      if (this.bike) { ray.dir.x = 0; ray.dir.y = -1; ray.dir.z = 0; }
      else { ray.dir.x = -up.x; ray.dir.y = -up.y; ray.dir.z = -up.z; }
      const maxToi = this.bike ? (w.sMax + w.R) * 1.4 + 0.2 : w.sMax + w.R;
      const hit = this.wrecked ? null : world.castRayAndGetNormal(ray, maxToi, true, undefined, WHEEL_RAY, undefined, b);
      w.contact = false;
      w.otherBody = null;
      if (hit) {
        const toi = hit.timeOfImpact ?? hit.toi;
        let s;
        if (this.bike) {
          // torus tyre on flat ground: centre height = (R - rc) cos(lean) + rc
          if (up.y < 0.35) s = Infinity;
          else {
            const rc = this.spec.tyres.crown || 0.035;
            s = (toi - rc - (w.R - rc) * cosL) / cosL;
          }
        } else s = toi - w.R;
        if (s <= w.sMax) {
          w.contact = true;
          w.normal.set(hit.normal.x, hit.normal.y, hit.normal.z);
          if (this.bike) {
            // contact patch: lowest point of the leaned tyre crown
            const rc = this.spec.tyres.crown || 0.035;
            _v.set(0, -1, 0).addScaledVector(right, right.y).normalize(); // down within the wheel plane
            w.point.copy(_p).addScaledVector(up, -s).addScaledVector(_v, w.R - rc).addScaledVector(w.normal, -rc);
          } else w.point.set(ray.origin.x + ray.dir.x * toi, ray.origin.y + ray.dir.y * toi, ray.origin.z + ray.dir.z * toi);
          const col = hit.collider;
          const pb = col.parent();
          if (pb && pb.isFixed()) w.surface = this.surface.at(w.point.x, w.point.z, w.point.y);
          else { w.surface = this.surface.at(1e9, 1e9, 1); if (pb && pb.isDynamic()) w.otherBody = pb; }
        }
        w.sRaw = s;
      }
      const sNew = w.contact ? Math.max(w.sRaw, w.sMin - 0.08) : w.sMax;
      w.sPrev = w.s;
      w.s = sNew;
      if (!w.contact) { w.Fs = 0; continue; }
      const sDot = (w.s - w.sPrev) / dt; // + extending
      const comp = w.sFree - Math.max(w.s, w.sMin);
      let F = w.k * comp - (sDot < 0 ? w.cBump : w.cReb) * sDot;
      if (w.s < w.sMin) F += w.kBump * (w.sMin - w.s) + w.cBump * 2 * Math.max(0, -sDot);
      // road roughness on grass/dirt: a little noise in the load
      if (w.surface.rough && av > 1) F += w.k * w.surface.rough * Math.sin(this.time * (13 + w.x * 7) + w.z * 5) * Math.min(1, av / 8);
      w.Fs = Math.max(0, F);
    }
    // anti-roll bars move load from the extended to the compressed side
    for (const a of this.arb) {
      if (!a.l.contact && !a.r.contact) continue;
      const dF = a.k * (a.r.s - a.l.s);
      if (a.l.contact) a.l.Fs = Math.max(0, a.l.Fs + dF);
      if (a.r.contact) a.r.Fs = Math.max(0, a.r.Fs - dF);
    }
    this.airborne = !this.wheels.some((w) => w.contact);

    // ---------------------------------------------------------------- contact kinematics
    for (const w of this.wheels) {
      if (!w.contact) { w.Fz = 0; w.vx = w.vy = 0; continue; }
      // the load the tyre sees is the strut force resolved onto the ground normal
      const dirS = this.bike ? w.normal : up;
      w.Fz = w.Fs * Math.max(0, dirS.dot(w.normal));
      // wheel heading: body forward rotated about the body up by the steer angle (+ = right)
      _fw.copy(fwd).multiplyScalar(Math.cos(w.steer)).addScaledVector(right, Math.sin(w.steer));
      _fw.addScaledVector(w.normal, -_fw.dot(w.normal)).normalize();
      _lat.crossVectors(_fw, w.normal).normalize(); // right
      w.fwd = (w.fwd || new THREE.Vector3()).copy(_fw);
      w.lat = (w.lat || new THREE.Vector3()).copy(_lat);
      // contact point velocity
      _v.subVectors(w.point, _com);
      _v2.crossVectors(_av, _v).add(_lv);
      if (w.otherBody) {
        const ov = w.otherBody.linvel();
        _v2.x -= ov.x; _v2.y -= ov.y; _v2.z -= ov.z;
      }
      w.vx = _v2.dot(_fw);
      w.vy = _v2.dot(_lat);
      w.gamma = this.bike ? this.lean : 0;
      w.Fz0n = w.Fz0;
    }

    // ---------------------------------------------------------------- tyres + drivetrain substeps
    this.solveWheels(dt);

    // ---------------------------------------------------------------- forces into the body
    for (const w of this.wheels) {
      if (!w.contact) continue;
      const dirS = this.bike ? w.normal : up;
      _imp.copy(dirS).multiplyScalar(w.Fs).addScaledVector(w.fwd, w.fx).addScaledVector(w.lat, w.fy).multiplyScalar(dt);
      b.applyImpulseAtPoint(_imp, w.point, true);
      if (w.otherBody) w.otherBody.applyImpulseAtPoint({ x: -_imp.x, y: -_imp.y, z: -_imp.z }, w.point, true);
    }
    // aerodynamic drag 0.5 rho Cd A v^2 against the air velocity
    const v2 = _lv.lengthSq();
    if (v2 > 0.01) {
      const k = 0.5 * RHO * this.CdA * Math.sqrt(v2) * dt;
      b.applyImpulse({ x: -_lv.x * k, y: -_lv.y * k, z: -_lv.z * k }, true);
    }
    if (!this.bike && (this.driver || this.ai) && !this.dead) this.assists(dt, v, delta, up, fwd, right);
    if (this.bike) this.bikeBalance(dt, v, fwd, up);
    // bikes have no reverse gear: the rider paddles it back with his feet
    if (this.bike && this.paddle) {
      const want = -1.0;
      if (v > want) b.applyImpulse({ x: -fwd.x * this.mass * 1.2 * dt, y: 0, z: -fwd.z * this.mass * 1.2 * dt }, true);
    }
    // put far, unattended vehicles to sleep so they cost nothing
    if (!this.driver && !this.ai && av < 0.25 && this.time > 3 && Math.abs(_av.y) < 0.2 && this.quietFor(dt)) b.sleep();
  }

  /**
   * Driver aids for cars (bikes balance in bikeBalance):
   *  - stability control: a yaw moment against yaw rate beyond what the steering asks for (capped
   *    at the steady-state yaw rate ~0.9 mu g / v) and against body slip past ~6 degrees. ESC makes
   *    the same moment by braking single wheels; it is applied directly here and capped at ~0.25 g
   *    times the track, well inside what one braked wheel can give. Off with the handbrake held and
   *    for 0.8 s after, so a handbrake turn can finish.
   *  - on its roof or side and nearly still: A / D rock the body until it goes over (GTA-style; the
   *    occupants throwing their weight about).
   *  - in the air: a little pitch (W / S) and roll (A / D), ~1.5 rad/s^2.
   */
  assists(dt, v, delta, up, fwd, right) {
    const b = this.body, m = this.mass, I = this.massProps.I, av = Math.abs(v);
    const human = !!this.driver?.def;
    const s = clamp(this.ctl.x, -1, 1);
    if (up.y < 0.55) {
      if (!human || !s || _lv.lengthSq() > 9) return;
      // on the roof A / D pick the way; once on its side either key rolls it back onto its wheels
      const dir = up.y > -0.45 ? Math.sign(right.y) || 1 : Math.sign(s);
      const rate = _av.dot(fwd);
      if (rate * dir > 2.5) return; // already rolling that way fast enough
      const tau = dir * 1.4 * m * ACC_G * this.spec.dims.width * 0.5;
      b.applyTorqueImpulse({ x: fwd.x * tau * dt, y: fwd.y * tau * dt, z: fwd.z * tau * dt }, true);
      return;
    }
    if (this.airborne) {
      if (!human) return;
      const p = clamp(this.ctl.y, -1, 1);
      let tx = 0, tz = 0;
      const ac = this.airControl || 1.5; // rad/s^2 (the flying-cars cheat raises it)
      if (p && Math.abs(_av.dot(right)) < 2) tx = -p * ac * I.x; // W: nose down
      if (s && Math.abs(_av.dot(fwd)) < 2) tz = s * ac * I.z; // D: roll right
      if (tx || tz) b.applyTorqueImpulse({ x: (right.x * tx + fwd.x * tz) * dt, y: (right.y * tx + fwd.y * tz) * dt, z: (right.z * tx + fwd.z * tz) * dt }, true);
      return;
    }
    if (av < 3 || v < 0 || this.hbT < 0.8) return;
    const mu = this.wheels[0].surface.mu * this.tp.mu;
    const rMax = (0.9 * mu * ACC_G) / av;
    const rRef = clamp((-v * Math.tan(delta)) / this.WB, -rMax, rMax); // + = turning left
    const r = _av.dot(up);
    let M = 0;
    if (Math.abs(r) > Math.abs(rRef) || r * rRef < 0) M -= 5 * I.y * (r - rRef);
    const sl = this.slip, sl0 = 0.1;
    if (Math.abs(sl) > sl0) M -= 6 * I.y * (sl - Math.sign(sl) * sl0);
    const cap = 0.25 * m * ACC_G * (this.spec.dims.trackF || this.spec.dims.trackR || 1);
    M = clamp(M, -cap, cap) * dt;
    if (M) b.applyTorqueImpulse({ x: up.x * M, y: up.y * M, z: up.z * M }, true);
  }

  quietFor(dt) {
    this._quiet = (this._quiet || 0) + dt;
    if (Math.abs(this.speed) > 0.3) this._quiet = 0;
    return this._quiet > 2.5;
  }

  /** Throttle / brake / reverse logic from ctl (player or AI): S brakes, then reverses when stopped. */
  controls(dt) {
    const c = this.ctl, D = this.drive, v = this.speed;
    let thr = 0, brk = 0;
    this.paddle = false;
    const y = this.dead ? 0 : c.y;
    const raw = this.raw && !this.driver?.def ? this.raw : null; // setInput() (not while a player drives)
    if (raw && !this.dead) {
      // direct pedals for scripted / AI drivers: throttle and brake 0..1, reverse on request
      if (raw.reverse && D.gear >= 0 && v < 0.8) D.select(-1);
      else if (!raw.reverse && D.gear < 0 && v > -0.8) D.select(1);
      else if (D.gear === 0) D.select(1);
      thr = clamp(raw.throttle || 0, 0, 1);
      brk = clamp(raw.brake || 0, 0, 1);
    } else if (!this.driver && !this.ai) {
      brk = 0; // parked: handbrake set
    } else if (D.gear >= 0) {
      // W while rolling backwards in a forward gear (after a spin, a handbrake turn): brake first
      if (y > 0.02) { if (v < -1) brk = y; else thr = y; }
      else if (y < -0.02) {
        if (v > 0.8) brk = -y;
        else {
          brk = -y * 0.6;
          this.reverseHold += dt;
          if (this.reverseHold > 0.25) {
            if (this.bike) { this.paddle = true; brk = 0; }
            else D.select(-1);
          }
        }
      }
      if (y >= -0.02) this.reverseHold = 0;
    } else {
      if (y < -0.02) thr = -y;
      else if (y > 0.02) {
        if (v < -0.8) brk = y;
        else D.select(1);
      }
    }
    if (D.gear === 0 && this.driver) D.select(1);
    this.handbrake = c.handbrake && !this.dead ? 1 : 0;
    // handbrake on a rear-driven car: the driver dips the clutch, so the rears lock and slide
    if (this.handbrake && !this.bike && !this.driven[0].front) thr = 0;
    // a wrecked or burning-out engine makes less power
    const health = this.health / 1000;
    if (health < 0.3) thr *= 0.4 + health * 2;
    // a rider rolls off the throttle as the front climbs past ~30 degrees (keeps wheelies, not loops)
    if (this.bike && this.pitch > 0.5) thr *= clamp(1 - (this.pitch - 0.5) / 0.25, 0, 1);
    this.throttle = thr;
    this.braking = brk;
    // bike with a hand clutch: Space holds the clutch at walking pace (rev it, let go: clutch-dump wheelie)
    D.clutchIn = this.bike && D.t.coupling === 'clutch' && c.handbrake && Math.abs(v) < 3;
    let omegaC = 0;
    for (const w of this.driven) omegaC += w.omega;
    omegaC /= this.driven.length;
    D.control(dt, { thr, speed: v, omegaC, braking: brk });
  }

  bikeSteer(dt, s, v) {
    const av = Math.abs(v);
    const lock = this.lock;
    // low speed: steer directly; at speed the bars follow the lean: tan(delta) = WB g tan(phi) / v^2
    const bal = Math.atan((this.WB * ACC_G * Math.tan(this.lean)) / Math.max(v * v, 1));
    const k = smooth((av - 1.5) / 3);
    const want = (1 - k) * s * lock + k * clamp(bal, -lock * 0.6, lock * 0.6);
    const cur = this.steerAngle || 0;
    const rate = 3 * dt;
    return cur + clamp(want - cur, -rate, rate);
  }

  bikeBalance(dt, v, fwd, up) {
    const b = this.body, B = this.balance;
    const av = Math.abs(v);
    const rollRate = _av.dot(fwd);
    let target, kp = B.kp, kd = B.kd, max = B.max;
    if (this.driver && !this.dead) {
      // lean the rider asks for: the steady-turn lean for the commanded curvature, capped by grip
      const mu = (this.wheels[1].surface.mu || 1) * this.tp.mu;
      const kmax = Math.tan(this.lock) / this.WB;
      const lat = Math.min(v * v * kmax, 0.75 * mu * ACC_G);
      const s = this.steerIn ?? clamp(this.ctl.x, -1, 1);
      const k = smooth((av - 1.5) / 3);
      // a rider swaps lean at ~2 rad/s (a quick flick); faster than that the load on the tyres
      // swings wildly (the CG has to rise and fall) and grip goes with it
      const want = k * Math.atan((s * lat) / ACC_G);
      const cur = this.leanT ?? this.lean;
      target = this.leanT = cur + clamp(want - cur, -2 * dt, 2 * dt);
      if (av < 1.5) { kp *= 1.5; max *= 1.5; } // feet down
    } else {
      // side stand (left) when parked; once it is past the stand the bike falls over
      target = -0.16;
      this.leanT = null;
      if (Math.abs(this.lean - target) > 0.35 || av > 2) { kp = kd = 0; }
    }
    let tau = kp * (target - this.lean) - kd * rollRate;
    tau = clamp(tau, -max, max);
    b.applyTorqueImpulse({ x: fwd.x * tau * dt, y: fwd.y * tau * dt, z: fwd.z * tau * dt }, true);
    // a little yaw damping from the rider's arms at walking pace
    if (av < 2 && this.driver) b.applyTorqueImpulse({ x: 0, y: -_av.y * this.mass * 0.4 * dt, z: 0 }, true);
  }

  /** Tyres, wheel spin, drivetrain: SUB substeps with the chassis velocity frozen. */
  solveWheels(dt) {
    const h = dt / SUB, W = this.wheels, D = this.drive, tp = this.tp;
    const thr = this.throttle;
    for (const w of W) {
      w.afx = w.afy = 0;
      // brake torque for this step: pedal x bias x ABS, plus handbrake; rolling resistance
      w.brake = this.braking * w.Tb + (w.front ? 0 : this.handbrake * w.Thb);
      if (!this.driver && !this.ai) w.brake = w.front ? 0 : w.Thb; // parked: handbrake on
      if (this.wrecked) w.brake = w.Tb * 3;
      const crr = w.surface.crr * (1 + (w.vx * w.vx) / 1600); // rises ~v^2 (SAE J2452 shape, approx)
      w.rr = w.contact ? crr * w.Fz * w.R : 0;
      // low-speed damping (Pacejka 7.2.4), bounded for stability of the explicit wheel/chassis steps
      if (w.contact) {
        const mu = tp.mu * w.surface.mu;
        const kx = (mu * w.Fz * 1.5 * 1.732) / tp.kp / w.sigX;
        const ky = (mu * w.Fz * 1.4 * 1.7) / tp.tap / w.sigY;
        const mq = w.Fz / ACC_G;
        w.cx = Math.min(2 * 0.7 * Math.sqrt(kx * mq), (0.4 * w.I) / (w.R * w.R * h), (0.35 * mq) / dt);
        w.cy = Math.min(2 * 0.7 * Math.sqrt(ky * mq), (0.35 * mq) / dt);
      }
    }
    const driven = this.driven;
    // cars without ABS still stop straight with someone driving: a game driver threshold-brakes
    // (modulates the pedal at the lock-up point), which is what the controller below does
    const absOn = this.spec.brakes.abs || !!this.driver || !!this.ai;
    const tcsOn = thr > 0 && (!!this.driver || !!this.ai) && !this.bike;
    let maxSat = 0;
    for (let k = 0; k < SUB; k++) {
      let tcMax = 0;
      for (const w of W) {
        if (!w.contact || w.Fz <= 0) { w.fx = w.fy = 0; w.sat = 0; continue; }
        const kappa = clamp(w.ux / w.sigX, -3, 3);
        const ta = clamp(w.uy / w.sigY, -4, 4);
        tyreForce(tp, kappa, ta, w.gamma, w.Fz, w.Fz0, w.surface.mu, _tyre);
        let fx = _tyre.fx, fy = _tyre.fy;
        const wl = clamp(1 - Math.abs(w.vx) / 3, 0, 1);
        if (wl > 0) {
          fx += wl * w.cx * (w.omega * w.R - w.vx);
          fy -= wl * w.cy * w.vy;
          const lim = _tyre.mu * w.Fz, mag = Math.hypot(fx, fy);
          if (mag > lim) { fx *= lim / mag; fy *= lim / mag; }
        }
        w.fx = fx; w.fy = fy; w.sat = _tyre.sat;
      }
      for (const w of W) {
        // ABS-lite: modulate each wheel's pressure to hold slip just under the peak (integral
        // controller on slip error; real systems cycle at ~10 Hz around the same target)
        if (absOn && this.braking > 0 && w.contact && Math.abs(w.vx) > 1.5) {
          const kap = (w.ux / w.sigX) * Math.sign(w.vx);
          const e = kap + this.tp.kp * 0.9;
          w.abs = clamp(w.abs + e * 120 * h, 0.05, 1);
        } else w.abs = 1;
        w.Tbr = w.brake * (w.front || !this.handbrake ? w.abs : 1) + w.rr; // friction torque now
        // traction control: brake a driven wheel that spins past the peak slip (what a brake-based
        // "electronic LSD" does on a lifted inside wheel) and trim the engine with the worst one
        if (tcsOn && w.driven) {
          // wheel speed against ground speed, as the real thing measures it (forward spin only)
          const kap = w.omega > 0 ? (w.omega * w.R - w.vx) / Math.max(Math.abs(w.vx), 2) : 0;
          w.tc = clamp((w.tc || 0) + (kap - this.tp.kp * 1.5) * 40 * h, 0, 1);
          w.Tbr += w.tc * w.Tb * 0.25;
          if (w.tc > tcMax) tcMax = w.tc;
        } else w.tc = 0;
      }
      // drivetrain through the open differential. Brake and rolling-resistance torques on driven
      // wheels go into the coupled equations (they also have to slow the engine's reflected inertia).
      for (const w of driven) {
        w.w0 = w.omega;
        w.tau = -w.fx * w.R - (Math.abs(w.omega) > 1e-3 ? Math.sign(w.omega) * w.Tbr : 0);
      }
      D.integrate(h, driven, thr * (1 - 0.7 * tcMax));
      for (const w of W) {
        if (w.driven) {
          // friction cannot reverse the wheel: stop it at zero, and hold it there if it can
          if (w.w0 !== 0 && Math.sign(w.omega) !== Math.sign(w.w0)) w.omega = 0;
          else if (Math.abs(w.omega) <= (w.Tbr * h) / w.I && w.Tbr > 2 * w.rr) w.omega = 0;
        } else {
          w.omega += ((-w.fx * w.R) / w.I) * h;
          const dw = (w.Tbr * h) / w.I;
          if (Math.abs(w.omega) <= dw) w.omega = 0;
          else w.omega -= Math.sign(w.omega) * dw;
        }
        if (w.contact) {
          w.ux = relax(w.ux, w.omega * w.R - w.vx, w.vx, w.sigX, h);
          w.uy = relax(w.uy, w.vy, w.vx, w.sigY, h);
          w.ux = clamp(w.ux, -3 * w.sigX, 3 * w.sigX);
          w.uy = clamp(w.uy, -4 * w.sigY, 4 * w.sigY);
        } else { w.ux = 0; w.uy = 0; }
        w.afx += w.fx; w.afy += w.fy;
      }
    }
    for (const w of W) {
      w.fx = w.afx / SUB; w.fy = w.afy / SUB;
      if (w.contact && w.sat > maxSat) maxSat = w.sat;
    }
    this.skid = clamp((maxSat - 1.2) / 2, 0, 1);
  }

  /**
   * Scripted / AI pedals: { throttle 0..1, brake 0..1, steer -1..1 (+ = right, like input.move().x),
   * handbrake, reverse }. Pass null to hand control back to ctl (player / traffic driver).
   */
  setInput(inp) {
    if (!inp) { this.raw = null; return; }
    this.raw = { throttle: inp.throttle || 0, brake: inp.brake || 0, reverse: !!inp.reverse };
    this.ctl.x = clamp(inp.steer || 0, -1, 1);
    this.ctl.handbrake = !!inp.handbrake;
    if (!this.driver) this.driver = this.driver || { scripted: true };
    if (this.body?.isSleeping()) this.body.wakeUp();
  }

  /** Damage from weapons, blasts, fire and collisions. info: { point, dir, impulse, attacker, kind }. */
  damage(amount, info = {}) {
    if (this.dead || !(amount > 0)) return;
    // bullets do less to a car body than to a person: most rounds go through sheet metal without
    // hitting anything vital (game balance; GTA-like ~30-60 pistol rounds to kill an engine)
    const k = info.kind === 'bullet' ? 1.6 : 1;
    this.health = Math.max(0, this.health - amount * k);
    if (info.attacker) this.lastAttacker = info.attacker;
    this.events?.damage?.(this, amount * k, info);
    if (this.health <= 0) this.explode(info);
  }

  /** Blow up: the system does the effects; here the body becomes a wreck. */
  explode(info = {}) {
    if (this.dead) return;
    this.dead = true;
    this.wrecked = true;
    this.health = 0;
    this.raw = null;
    this.throttle = 0;
    this.events?.explode?.(this, info);
  }

  /** Remove from the world. */
  dispose() {
    this.physics.remove(this.body);
    this.body = null;
    this.obj.parent?.remove(this.obj);
  }
}

export { RPM };
