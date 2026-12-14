// Vehicles system: the fleet parked around campus, light traffic on the service roads, getting in
// and out (F), driving input, collisions and damage (dents, glass, bumpers, fire, explosions), lights,
// sound hooks. The dynamics live in src/vehicles/ (vehicle.js, tyre.js, drivetrain.js).
//
// API: list, nearest(pos, maxDist), spawn(specId, x, z, heading, opts) | spawn(specId, opts) |
// spawn({x, z, heading, kind|spec, ...}), enter(player, vehicle), exit(player, forced).
// Helicopters (spec 'heli', src/vehicles/heli.js) go through the same API; the helipad is on the
// cricket ground's outfield, and the security helicopter (5 stars) is flown by heli-ai.js.
import * as THREE from 'three';
import { DT, G, groups } from '../core/physics.js';
import { pointInRing, flatToRing } from '../core/geom.js';
import { Character } from '../player/character.js';
import { SPECS, PAINT, BIKE_PAINT, pickWeighted, lahorePlate } from '../vehicles/specs.js';
import { buildModel, deformAt, vehicleMaterials } from '../vehicles/models.js';
import { updateVehicleEnv } from '../vehicles/look.js';
import { Vehicle } from '../vehicles/vehicle.js';
import { SurfaceMap } from '../vehicles/surface.js';
import { Heli, HELI_SPECS } from '../vehicles/heli.js';
import { buildHeliModel } from '../vehicles/heli-model.js';
import { SecurityHeli, buildHelipad, helipadSpot } from '../vehicles/heli-ai.js';
import { RoadGraph, TrafficDriver } from '../vehicles/traffic.js';

// budget per quality setting (the owner's laptop runs hot: sleeping bodies cost nothing per step)
const BUDGET = { low: { parked: 12, traffic: 2 }, medium: { parked: 25, traffic: 4 }, high: { parked: 40, traffic: 6 } };
const SHADOW_DIST = 60;
// a parked, undamaged car beyond this swaps its detailed model (~18 draw calls) for its two-call LOD
// (game.cullVehicles hides vehicles beyond ~150 m altogether)
const LOD_DIST = { low: 25, medium: 40, high: 60 };
// feet-to-hip height of the seated 'drive' pose: the character root goes this far below the seat's
// hip point (tune if the rig's seated clip changes)
const SEAT_DROP = 0.6;
const ENTER_DIST = 3;
const ALIAS = {
  car: () => pickWeighted([['mehran', 18], ['alto', 16], ['corolla', 14], ['civic', 10], ['fortuner', 4]]),
  bike: () => pickWeighted([['cd70', 3], ['ybr125', 1]]),
  motorbike: () => pickWeighted([['cd70', 3], ['ybr125', 1]]),
  pickup: () => 'hilux', police: () => 'hilux', truck: () => 'hilux', suv: () => 'fortuner', sedan: () => 'corolla',
  hatch: () => 'alto', rickshaw: () => 'rickshaw', cart: () => 'cart',
};
const DRIVER_LOOKS = [
  { shirt: '#e8e4da', pants: '#e8e4da', kameez: true, beard: true, bag: null },
  { shirt: '#2f3d55', pants: '#2b2b30', bag: null },
  { shirt: '#6b6f58', pants: '#2e2e33', beard: true, bag: null },
  { shirt: '#f1f1ee', pants: '#1f2330', bag: null },
  { shirt: '#6a2b34', pants: '#262a35', hairStyle: 'long', dupatta: '#d9b26a', bag: null, height: 1.64, build: 0.9 },
];
const HELI_IDS = new Set(['heli', 'helicopter', 'chopper', 'jetrunner']);
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();
const clamp = THREE.MathUtils.clamp;

export default class Vehicles {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.traffic = [];
    this.byHandle = new Map();
    this.flash = 0;
    this.trans = null; // enter/exit animation in progress
    this.debris = [];
    this.engines = new Map(); // vehicle -> audio handle
    this.spinDown = []; // helicopters whistling down after shutdown
    this.hintT = 0;
  }

  get quality() { return (typeof window !== 'undefined' && window.__lumsQuality) || this.game.settings?.quality || 'medium'; }

  async init(game) {
    const data = game.world.data;
    this.surface = new SurfaceMap(data);
    this.graph = new RoadGraph(data);
    this.ctx = { physics: game.physics, surface: this.surface };
    this.events = {
      shift: (v) => { if (v.driver === game.player) game.audio?.play?.('gear', { volume: 0.4 }); },
      damage: (v, amount, info) => this.onDamage(v, amount, info),
      explode: (v, info) => this.onExplode(v, info),
    };
    this.stepFn = (dt) => { for (const v of this.list) if (v.body) v.step(dt); };
    game.physics.beforeStep.add(this.stepFn);
    this.contactFn = (e) => this.onContact(e);
    game.physics.contactHandlers.add(this.contactFn);
    // one headlamp spotlight, created now so the scene's light count never changes (no shader recompiles)
    this.lamp = new THREE.SpotLight(0xfff1d8, 0, 55, 0.5, 0.45, 1.3);
    this.lamp.castShadow = false;
    game.scene.add(this.lamp, this.lamp.target);
    // the vehicles' reflection map (sky, sun, horizon), before any vehicle material is made
    updateVehicleEnv(game.renderer, game.atmosphere, true);
    vehicleMaterials();
    this.spawnFleet();
    // helicopters: their own context (campus edge, tree crowns, the invisible barrier to ignore)
    this.hctx = { physics: game.physics, barrier: game.physics.barrier, trees: (x, z, r) => this.treesNear(x, z, r) };
    this.heliEvents = {
      damage: (v, amount, info) => this.onDamage(v, amount, info),
      explode: (v, info) => this.onExplode(v, info),
      touchdown: (v, sink) => this.heliTouchdown(v, sink),
      rotorStrike: (v, pt) => this.heliStrike(v, pt),
      engineOut: (v) => { if (v.driver === game.player) game.notify?.('<b>Engine failure.</b> The rotor is freewheeling: keep some forward speed and hold <kbd>W</kbd> to flare just before the ground.', 7000); },
    };
    this.securityHeli = new SecurityHeli(this);
    const pad = helipadSpot(game.world);
    if (pad) {
      game.scene.add(buildHelipad(pad));
      this.pad = pad;
      this.spawn('heli', pad.x, pad.z, pad.h, { parked: true, owner: 'everyone' }); // the helipad heli is free to fly: not theft
    }
  }

  // =================================================================== spawning
  /** spawn(specId, x, z, heading, opts) | spawn(specId, {x, z, heading, ...}) | spawn({x, z, heading, kind|spec, ...}) */
  spawn(a, b, c, d, e) {
    let id, opts;
    if (a && typeof a === 'object') { opts = { ...a }; id = a.spec || a.specId || a.kind || 'car'; }
    else if (b && typeof b === 'object') { opts = { ...b }; id = a; }
    else { opts = { ...(e || {}), x: b, z: c, heading: d }; id = a; }
    // a NaN position or heading would poison the rigid body and throw every physics step: refuse it
    for (const k of ['x', 'z', 'heading', 'y']) if (opts[k] != null && !Number.isFinite(opts[k])) opts[k] = undefined;
    if (HELI_IDS.has(id) || opts.heli) return this.spawnHeli(opts);
    if (opts.police && !SPECS[id]) id = 'hilux';
    if (!SPECS[id]) id = (ALIAS[id] || ALIAS.car)();
    const spec = SPECS[id];
    const bike = spec.kind === 'bike';
    const color = opts.color || (opts.police ? '#1c2a44' : opts.security ? '#f2f2ef' : spec.kind === 'rickshaw' ? pickWeighted([['#1f6b3a', 3], ['#d6b21f', 2], ['#1d4f9a', 1]]) : spec.kind === 'cart' ? '#ecebe6' : pickWeighted(bike ? BIKE_PAINT : PAINT));
    const plate = opts.plate || lahorePlate(Math.random, bike);
    const model = buildModel(spec, { color, plate, security: opts.security || opts.police });
    const parked = opts.parked ?? !(opts.ai || opts.police || opts.driver);
    const v = new Vehicle(this.ctx, id, spec, model, opts.x ?? 0, opts.z ?? 0, opts.heading ?? 0, { parked, plate, owner: opts.owner, y: opts.y || 0 });
    v.events = this.events;
    v.sys = this;
    v.mission = !!opts.mission;
    v.police = !!opts.police;
    v.security = !!(opts.security || opts.police);
    this.prepareModel(v);
    this.game.scene.add(v.obj);
    this.list.push(v);
    if (opts.police) this.addSirenBar(v, opts.siren);
    if (opts.siren) this.siren(v, true);
    return v;
  }

  /** A helicopter (civil scheme, or the security one with opts.security / opts.police). opts.flying: height. */
  spawnHeli(opts) {
    const sec = !!(opts.security || opts.police);
    const model = buildHeliModel({ livery: sec ? 'security' : 'civil' });
    const v = new Heli(this.hctx, 'jetrunner', HELI_SPECS.jetrunner, model, opts.x ?? 0, opts.z ?? 0, opts.heading ?? 0, { y: opts.y || 0, owner: opts.owner, flying: opts.flying });
    v.events = this.heliEvents;
    v.sys = this;
    v.mission = !!opts.mission;
    v.police = !!opts.police;
    v.security = sec;
    this.prepareModel(v);
    this.game.scene.add(v.obj);
    this.list.push(v);
    return v;
  }

  prepareModel(v) {
    const m = v.model;
    // pane centres in model space, for cracking the glass nearest a hit
    for (const g of m.glass) {
      const geo = g.mesh.geometry, pos = geo.attributes.position, idx = geo.index;
      const c = new THREE.Vector3();
      let n = 0;
      if (idx) for (let i = 0; i < idx.count; i += 3) { c.x += pos.getX(idx.getX(i)); c.y += pos.getY(idx.getX(i)); c.z += pos.getZ(idx.getX(i)); n++; }
      else for (let i = 0; i < pos.count; i += 3) { c.x += pos.getX(i); c.y += pos.getY(i); c.z += pos.getZ(i); n++; }
      g.center = c.multiplyScalar(1 / Math.max(1, n));
      g.mesh.updateMatrix();
      if (g.mesh.parent !== m.root) g.center.applyMatrix4(g.mesh.parent.matrix);
    }
    v.lightsBroken = { head: false, tail: false };
    v.doorTarget = 0;
    v.fire = null;
    v.smokeT = 0;
    v.lastPos = v.pos.clone();
  }

  addSirenBar(v, on) {
    const d = v.spec.dims;
    const g = new THREE.Group();
    const red = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1010, emissiveIntensity: 0 });
    const blue = new THREE.MeshStandardMaterial({ color: 0x000055, emissive: 0x1040ff, emissiveIntensity: 0 });
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.22), red);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.22), blue);
    r.position.x = -0.27; b.position.x = 0.27;
    g.add(r, b);
    g.position.set(0, d.height + 0.06, v.model.lightbar ? v.model.lightbar.position.z : -0.2);
    if (v.model.lightbar) v.model.lightbar.visible = false;
    v.obj.add(g);
    v.sirenBar = { red, blue };
    v.sirenOn = !!on;
  }

  /** Siren lights + sound on a vehicle. */
  siren(v, on) {
    v.sirenOn = on;
    if (!v.sirenBar) this.addSirenBar(v, on);
    if (on && !v.sirenSnd) v.sirenSnd = this.game.audio?.loop?.('siren', { follow: v.obj }) || null;
    if (!on && v.sirenSnd) { v.sirenSnd.stop?.(); v.sirenSnd = null; }
  }

  spawnFleet() {
    const game = this.game, W = game.world, data = W.data;
    const B = BUDGET[this.quality] || BUDGET.medium;
    let budget = B.parked;
    const taken = [];
    const free = (x, z, r = 1.4) => {
      if (!W.inCampus(x, z) || W.collision.inside(x, 1, z)) return false;
      if (W.collision.resolve(x, z, r).hit) return false;
      return !taken.some((t) => Math.hypot(t[0] - x, t[1] - z) < t[2] + r);
    };
    const put = (id, x, z, h, opts = {}) => {
      if (budget <= 0) return null;
      const v = this.spawn(id, x, z, h, { parked: true, ...opts });
      taken.push([x, z, v.spec.kind === 'bike' ? 0.6 : v.spec.dims.length / 2]);
      budget--;
      return v;
    };
    const near = (cx, cz, r0 = 3, rr = 1.6) => {
      for (let r = r0; r < 60; r += 1.5) for (let k = 0; k < 20; k++) {
        const a = (k / 20) * Math.PI * 2 + r;
        const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        if (free(x, z, rr)) return { x, z };
      }
      return null;
    };
    const place = (name) => W.places.find((p) => p.name.toLowerCase().includes(name.toLowerCase()));
    const headTo = (dx, dz) => Math.atan2(-dx, -dz);
    // other gates ranked by width and campus parking within 120 m (a guess)
    const lots = data.areas.filter((a) => a.kind === 'parking' && a.campus);
    const centroid = (a) => { const r = flatToRing(a.outer); return r.reduce((s, p) => [s[0] + p[0] / r.length, s[1] + p[1] / r.length], [0, 0]); };
    const score = (g) => g.w * 100 + lots.filter((a) => { const c = centroid(a); return Math.hypot(c[0] - g.x, c[1] - g.z) < 120; }).length;
    // the main gate is marked in campus.json (gates[].main); the rest by the heuristic
    const gates = [...(data.gates || [])].sort((a, b) => (b.main ? 1e9 : score(b)) - (a.main ? 1e9 : score(a)));
    const inward = (g, d) => {
      // step along the gate's road into campus (gates[].in), else towards the campus centre of mass
      const c = W.campusRing.reduce((s, p) => [s[0] + p[0], s[1] + p[1]], [0, 0]).map((s) => s / W.campusRing.length);
      const [dx, dz] = g.in || [c[0] - g.x, c[1] - g.z], L = Math.hypot(dx, dz) || 1;
      return { x: g.x + (dx / L) * d, z: g.z + (dz / L) * d, h: headTo(dx, dz) }; // facing into campus
    };
    // campus security pickup at the main gate
    if (gates[0]) {
      const p = inward(gates[0], 14), s = near(p.x, p.z, 0, 3);
      if (s) put('hilux', s.x, s.z, p.h, { security: true, owner: 'security' });
    }
    // rickshaws waiting just inside the gates
    for (const g of gates.slice(0, 3)) {
      const p = inward(g, 10), s = near(p.x + 4, p.z, 0, 1.6);
      if (s) put('rickshaw', s.x, s.z, p.h + (Math.random() - 0.5) * 0.4);
    }
    // the cast's own rides: Zuri's car near SDSB, the new student's bike near M7
    const sdsb = place('SDSB');
    if (sdsb) { const s = near(sdsb.c[0], sdsb.c[1], 20, 2.6); if (s) put('civic', s.x, s.z, Math.random() * 6.28, { owner: 'zuri', color: '#5e1622' }); }
    // bikes outside the boys' hostels, in short rows
    const hostels = W.places.filter((p) => /male hostel/i.test(p.name) && !/female/i.test(p.name));
    const perHostel = this.quality === 'high' ? 2 : 1;
    let bikes = Math.round(budget * 0.25); // a quarter of the parked budget
    for (const hp of hostels) {
      if (bikes <= 0) break;
      const s = near(hp.c[0], hp.c[1], 14, 1.8);
      if (!s) continue;
      const h = headTo(hp.c[0] - s.x, hp.c[1] - s.z);
      for (let i = 0; i < perHostel && bikes-- > 0; i++) {
        const x = s.x + Math.cos(h) * i * 0.95, z = s.z - Math.sin(h) * i * 0.95;
        const own = /7/.test(hp.name) && i === 0 ? { owner: 'player' } : {};
        put(i === 0 && Math.random() < 0.3 ? 'ybr125' : 'cd70', x, z, h + 0.2, own);
      }
    }
    // utility carts by the sports complex and academic block
    for (const n of ['Sports Complex', 'Academic Block']) {
      const pl = place(n);
      if (!pl) continue;
      const s = near(pl.c[0], pl.c[1], 25, 1.6);
      if (s) put('cart', s.x, s.z, Math.random() * 6.28, { owner: 'lums' });
    }
    // cars in the parking bays
    const bays = [];
    for (const a of lots) bays.push(...this.bays(flatToRing(a.outer)));
    for (let i = bays.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bays[i], bays[j]] = [bays[j], bays[i]]; }
    for (const bay of bays) {
      if (budget <= 0) break;
      if (!free(bay.x, bay.z, 1.2)) continue;
      put(ALIAS.car(), bay.x, bay.z, bay.h + (Math.random() - 0.5) * 0.06);
    }
    // traffic
    const core = this.graph.core;
    const used = [];
    for (let i = 0; i < B.traffic && core.length > 4; i++) {
      for (let tries = 0; tries < 40; tries++) {
        const n = core[Math.floor(Math.random() * core.length)];
        if (used.some((u) => Math.hypot(u.x - n.x, u.z - n.z) < 60)) continue;
        const m = this.graph.pick(null, n);
        if (!m || m === n) continue;
        const h = headTo(m.x - n.x, m.z - n.z);
        const dx = m.x - n.x, dz = m.z - n.z, L = Math.hypot(dx, dz) || 1;
        const x = n.x + (dz / L) * 1.1, z = n.z - (dx / L) * 1.1;
        const v = this.spawn(pickWeighted([['mehran', 4], ['alto', 4], ['corolla', 4], ['civic', 2], ['cart', 1]]), x, z, h, { ai: true, parked: false });
        v.ai = new TrafficDriver(this.graph, v, n, m);
        this.seatAIDriver(v);
        this.traffic.push(v);
        used.push(n);
        break;
      }
    }
  }

  /**
   * Parking bays in a lot: the minimum-area rectangle of the outline gives the long axis; rows of
   * 2.5 x 5.0 m bays (a common standard) nose-in along both long edges with a 6 m aisle when it is
   * wide enough, one central row when narrower, or parallel spaces (6 m) in a strip.
   */
  bays(ring) {
    let best = null;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 1) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L;
      let u0 = Infinity, u1 = -Infinity, n0 = Infinity, n1 = -Infinity;
      for (const [x, z] of ring) {
        const u = x * ux + z * uz, n = -x * uz + z * ux;
        u0 = Math.min(u0, u); u1 = Math.max(u1, u); n0 = Math.min(n0, n); n1 = Math.max(n1, n);
      }
      const area = (u1 - u0) * (n1 - n0);
      if (!best || area < best.area) best = { area, ux, uz, u0, u1, n0, n1 };
    }
    if (!best) return [];
    let { ux, uz, u0, u1, n0, n1 } = best;
    if (u1 - u0 < n1 - n0) { [ux, uz] = [-uz, ux]; [u0, u1, n0, n1] = [n0, n1, -u1, -u0]; }
    const out = [];
    const world = (u, n) => [u * ux - n * uz, u * uz + n * ux];
    const inRing = (u, n, hu, hn) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => { const [x, z] = world(u + a * hu, n + b * hn); return pointInRing(x, z, ring); });
    const wide = n1 - n0;
    const addRow = (n, faceSign) => {
      for (let u = u0 + 1.4; u < u1 - 1.2; u += 2.5) {
        if (!inRing(u, n, 1.0, 2.3)) continue;
        const [x, z] = world(u, n);
        // nose towards faceSign * n
        const dx = -uz * faceSign, dz = ux * faceSign;
        out.push({ x, z, h: Math.atan2(-dx, -dz) });
      }
    };
    if (wide >= 16) { addRow(n0 + 2.6, -1); addRow(n1 - 2.6, 1); }
    else if (wide >= 5.2) addRow((n0 + n1) / 2, Math.random() < 0.5 ? 1 : -1);
    else if (wide >= 2.3) {
      for (let u = u0 + 3.2; u < u1 - 3; u += 6.2) {
        if (!inRing(u, (n0 + n1) / 2, 2.2, 0.8)) continue;
        const [x, z] = world(u, (n0 + n1) / 2);
        out.push({ x, z, h: Math.atan2(-ux, -uz) });
      }
    }
    return out;
  }

  seatAIDriver(v) {
    const look = DRIVER_LOOKS[Math.floor(Math.random() * DRIVER_LOOKS.length)];
    let ch;
    try { ch = new Character(look); } catch { return; } // rig not loaded (headless): drive unseen
    this.seat(v, ch.root);
    ch.animate(0, { driving: true });
    v.aiChar = ch;
  }

  /** Parent a character root to the vehicle's driver seat (hip point; the seated pose drops hips 0.35). */
  seat(v, root) {
    v.obj.add(root);
    const s = v.model.seat;
    root.position.set(s.x, s.y - SEAT_DROP, s.z);
    root.rotation.set(0, Math.PI, 0);
  }

  // =================================================================== queries
  nearest(pos, maxDist = 6, filter = null) {
    let best = null, bd = maxDist;
    for (const v of this.list) {
      if (filter && !filter(v)) continue;
      const d = Math.hypot(v.pos.x - pos.x, v.pos.z - pos.z);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  doorWorld(v, out = new THREE.Vector3()) {
    return out.copy(v.model.doorLocal).applyQuaternion(v.obj.quaternion).add(v.obj.position).setY(v.pos.y);
  }

  // =================================================================== enter / exit
  enter(player, v) {
    const game = this.game;
    if (!v || v.dead || player.vehicle || this.trans) return false;
    if (v.driver === player) return false;
    // carjack: drag the driver out
    if (v.aiChar || v.ai) this.ejectAI(v);
    if (v.driver && v.driver.def && v.driver !== player) return false; // another playable character
    const door = this.doorWorld(v);
    const side = Math.sign(v.model.doorLocal.x) || 1;
    player.place(door.x, door.z, v.heading + (side > 0 ? Math.PI / 2 : -Math.PI / 2), 0);
    player.vehicle = v;
    player.setEnabled(false);
    // a bike lying on its side: the rider picks it up (GTA does the same)
    if (v.bike && Math.abs(v.lean) > 0.5) this.rightBike(v);
    v.driver = player;
    v.raw = null;
    v.ctl.x = 0; v.ctl.y = 0; v.ctl.handbrake = false;
    v.setRider(true);
    v.body.wakeUp();
    if (v.owner !== player.def?.id && v.owner !== 'everyone') {
      v.stolenBy ||= new Set();
      if (!v.stolenBy.has(player)) {
        v.stolenBy.add(player);
        game.stats.carsStolen++;
        game.wanted?.crime?.('carTheft', v.pos.clone(), player); // the wanted system decides who saw it
      }
    }
    this.trans = { kind: 'enter', v, p: player, t: 0, dur: v.model.door ? 0.85 : 0.35 };
    if (v.model.door) { v.doorTarget = 1; game.audio?.play?.('door', { pos: door, volume: 0.6 }); }
    return true;
  }

  exit(player, forced = false) {
    const v = player.vehicle;
    if (!v) return false;
    if (this.trans && !forced) return false;
    this.trans = null;
    const spot = this.exitSpot(v);
    const game = this.game;
    game.scene.add(player.obj); // un-parent from the vehicle
    player.obj.rotation.set(0, 0, 0);
    player.place(spot.x, spot.z, spot.h, spot.y);
    player.setEnabled(true);
    player.vehicle = null;
    v.driver = null;
    v.setRider(false);
    v.ctl.y = 0; v.ctl.x = 0;
    v.ctl.handbrake = Math.abs(v.speed) < 3;
    this.stopEngine(v);
    // bailing out of a moving vehicle hurts
    const sp = Math.abs(v.speed);
    if (!forced && sp > 5) player.hurt(Math.round((sp - 5) * 3));
    if (v.model.door && !forced) {
      v.doorTarget = 1;
      v.doorClose = 0.6;
      game.audio?.play?.('door', { pos: v.pos, volume: 0.6 });
    }
    return true;
  }

  /** A free spot beside the driver's door (then the other side, behind, in front, the roof). */
  exitSpot(v) {
    const W = this.game.world, P = this.game.physics;
    const d = v.spec.dims, dl = v.model.doorLocal;
    const side = Math.sign(dl.x) || 1;
    const hw = d.width / 2 + 0.55;
    const cands = [[side * hw, dl.z], [-side * hw, dl.z], [side * hw, dl.z + 1], [0, d.length / 2 + 0.7], [0, -d.length / 2 - 0.7]];
    const ball = this.exitBall || (this.exitBall = new P.R.Ball(0.33));
    for (const [lx, lz] of cands) {
      _v.set(lx, 0, lz).applyQuaternion(v.obj.quaternion).add(v.obj.position);
      if (!W.inCampus(_v.x, _v.z) || W.collision.inside(_v.x, 1, _v.z) || W.collision.resolve(_v.x, _v.z, 0.33).hit) continue;
      let blocked = false;
      P.world.intersectionsWithShape({ x: _v.x, y: v.pos.y + 0.95, z: _v.z }, { x: 0, y: 0, z: 0, w: 1 }, ball, () => { blocked = true; return false; }, undefined, groups(0xffff, G.STATIC | G.VEHICLE | G.PROP), undefined, v.body);
      if (!blocked) return { x: _v.x, z: _v.z, h: v.heading + (lx > 0 ? -Math.PI / 2 : lx < 0 ? Math.PI / 2 : 0), y: Math.max(0, v.pos.y) };
    }
    return { x: v.pos.x, z: v.pos.z, h: v.heading, y: v.pos.y + d.height + 0.05 }; // climb out onto the roof
  }

  /** Stand a fallen bike back up where it lies, keeping its heading. */
  rightBike(v) {
    const t = v.body.translation();
    _q.setFromAxisAngle(_v.set(0, 1, 0), v.heading);
    v.body.setTranslation({ x: t.x, y: Math.max(t.y, 0) + 0.05, z: t.z }, true);
    v.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true);
    v.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    v.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    v.lean = 0;
    v.leanT = null;
  }

  ejectAI(v) {
    const game = this.game;
    if (v.aiChar) { v.aiChar.root.removeFromParent(); v.aiChar = null; }
    if (v.ai) {
      this.traffic = this.traffic.filter((t) => t !== v);
      v.ai = null;
    }
    v.driver = null;
    v.raw = null;
    // a fleeing ped on the far side, if the peds system can lend one
    const door = this.doorWorld(v);
    const peds = game.peds;
    const ped = peds?.list?.find?.((p) => !p.active && p.role === 'civ');
    if (ped?.spawnAt) {
      ped.reset?.();
      ped.spawnAt(door.x, door.z, v.heading);
      ped.setState?.('flee', 12);
    }
    game.audio?.play?.('scream', { pos: door, volume: 0.5 });
  }

  /** Bike crash: throw the rider (ragdoll if the peds system has one), leave the bike sliding. */
  throwRider(v) {
    const game = this.game, p = v.driver;
    if (!p || !p.def) return;
    const lv = v.body.linvel();
    const vel = new THREE.Vector3(lv.x, lv.y + 2.5, lv.z);
    this.exit(p, true);
    p.hurt(Math.round(8 + vel.length() * 2.2));
    if (game.peds?.ragdollFromCharacter) {
      game.peds.ragdollFromCharacter(p.char, vel, { impulse: vel.clone().multiplyScalar(0.5), point: p.pos.clone().setY(p.pos.y + 1), owner: p, life: 2.5 });
    }
    game.cam.shake = Math.max(game.cam.shake, 0.6);
  }

  // =================================================================== frame
  update(dt, game) {
    const p = game.player, input = game.input;
    const playing = game.state === 'play';
    this.flash += dt;
    // enter / exit
    if (playing && input.hit('enter') && !this.trans && !p.dead) {
      if (p.vehicle) this.exit(p);
      else {
        let best = null, bd = ENTER_DIST;
        for (const v of this.list) {
          if (v.dead || v.ap || Math.hypot(v.pos.x - p.pos.x, v.pos.z - p.pos.z) > 8) continue;
          const dd = this.doorWorld(v, _w).distanceTo(_v.set(p.pos.x, v.pos.y, p.pos.z));
          const dc = Math.hypot(v.pos.x - p.pos.x, v.pos.z - p.pos.z) - v.spec.dims.width / 2;
          const d = Math.min(dd, dc + 0.8);
          if (d < bd) { bd = d; best = v; }
        }
        if (best) this.enter(p, best);
      }
    }
    // driving input
    const v = p.vehicle;
    if (v?.heli && !this.trans) this.heliInput(v, playing && !v.dead ? input : null, dt);
    else if (v && !this.trans) {
      if (playing && !v.dead) {
        const m = input.move();
        v.ctl.x = m.x;
        v.ctl.y = m.y;
        v.ctl.handbrake = input.is('handbrake');
        if (input.hit('horn')) this.honk(v);
      } else { v.ctl.x = 0; v.ctl.y = 0; }
    }
    // traffic drivers
    for (const t of this.traffic) {
      if (!t.ai || t.dead) continue;
      t.ai.update(dt, this);
      if (t.ai.lost > 6 || t.lean > 1.2 || Math.abs(t.pitch) > 1.2) this.recycleTraffic(t);
    }
    // impacts, fire, bike crashes
    for (const veh of this.list) {
      if (veh.impact > 0) this.processImpact(veh);
      if (veh.dead) continue;
      if (veh.heli && (veh.omega > 0.5 || veh.driver || veh.ap)) this.heliFrame(veh, dt);
      if (veh.health < 250) this.burn(veh, dt);
      if (veh.bike && veh.driver?.def && (Math.abs(veh.lean) > 1.05 || Math.abs(veh.pitch) > 0.95) && Math.abs(veh.speed) > 1.2) this.throwRider(veh);
    }
    this.cleanDebris(dt);
    this.securityHeli.frame(dt);
  }

  honk(v) {
    this.game.audio?.play?.('horn', { pos: v.pos, volume: 0.9, pitch: v.bike ? 1.4 : v.spec.kind === 'rickshaw' ? 1.25 : 1 });
    this.game.peds?.alarm?.(v.pos, 10, 'horn', v.driver);
  }

  recycleTraffic(v) {
    // move a lost or flipped traffic car to a road node well away from the player
    const pp = this.game.player.pos;
    const core = this.graph.core;
    for (let tries = 0; tries < 30; tries++) {
      const n = core[Math.floor(Math.random() * core.length)];
      if (Math.hypot(n.x - pp.x, n.z - pp.z) < 90) continue;
      const m = this.graph.pick(null, n);
      const h = Math.atan2(-(m.x - n.x), -(m.z - n.z));
      _q.setFromAxisAngle(_v.set(0, 1, 0), h);
      v.body.setTranslation({ x: n.x, y: 0.05, z: n.z }, true);
      v.body.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }, true);
      v.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      v.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      v.ai = new TrafficDriver(this.graph, v, n, m);
      return;
    }
  }

  lateUpdate(dt, game) {
    const p = game.player;
    updateVehicleEnv(game.renderer, game.atmosphere); // re-rendered only when the hour moves on
    const night = game.atmosphere?.night ?? 0;
    const cam = game.camera.position;
    const lodDist = LOD_DIST[this.quality] || LOD_DIST.medium;
    for (const v of this.list) {
      if (!v.body) continue;
      const t = v.body.translation(), r = v.body.rotation();
      v.pos.set(t.x, t.y, t.z);
      _q.set(r.x, r.y, r.z, r.w);
      _v.set(0, 0, -1).applyQuaternion(_q);
      v.heading = Math.atan2(-_v.x, -_v.z);
      const sleeping = v.body.isSleeping();
      const distCam = v.pos.distanceTo(cam);
      if (!sleeping && distCam < 120) this.extrapolate(v, game.physics.acc || 0);
      // visuals: wheels, steering, suspension, lights, door
      if (v.heli) { if (!sleeping || v.visualDirty || v.driver) v.updateVisual(dt, night, this.flash); }
      else if (!sleeping || v.visualDirty || v.driver) this.updateVisual(v, dt, night);
      v.visualDirty = !sleeping;
      const shadows = distCam < SHADOW_DIST;
      if (v.shadowOn !== shadows) { v.shadowOn = shadows; for (const m of v.model.shadow) m.castShadow = shadows; }
      if (!v.heli) {
        const lod = v.model.lod;
        if (lod) {
          const far = distCam > lodDist && !v.driver && !v.ai && !v.dead && v.health >= 1000 && !this.trans;
          if (lod.visible !== far) { lod.visible = far; v.model.detail.visible = !far; }
        }
      }
      if (v.ai && v.aiChar && distCam < 80) v.aiChar.animate(dt, { driving: true });
    }
    // the player in the seat
    this.updateTransition(dt);
    const v = p.vehicle;
    if (v && (!this.trans || this.trans.seated)) {
      p.char.animate(dt, { driving: true });
      if (v.heli) { this.heliCockpit(v, dt); this.engineSound(v); }
      game.stats.distanceDriven += Math.hypot(v.pos.x - v.lastPos.x, v.pos.z - v.lastPos.z);
      p.pos.set(v.pos.x, Math.max(0, v.pos.y), v.pos.z);
      p.heading = v.heading;
      p.speed = 0;
      if (!v.heli) this.engineSound(v);
      // skid sound
      v.skidT = (v.skidT || 0) - dt;
      if (v.skid > 0.25 && Math.abs(v.speed) > 3 && v.skidT <= 0) { v.skidT = 0.25; game.audio?.play?.('skid', { pos: v.pos, volume: Math.min(1, v.skid) }); }
    }
    for (const veh of this.list) veh.lastPos.copy(veh.pos);
    this.updateLamp(v, night);
    this.trafficEngines();
    this.spinDowns();
    this.securityHeli.lateFrame(dt, night);
  }

  /**
   * Draw a moving vehicle where it is now, not where the last 120 Hz step left it: carry the body
   * forward by the time left in the physics accumulator (at most a step). Without this a car the
   * camera follows judders whenever the frame rate and the step rate beat.
   */
  extrapolate(v, acc) {
    const a = Math.min(acc, 1 / 120);
    if (a <= 0) return;
    const b = v.body, lv = b.linvel(), av = b.angvel(), o = v.obj;
    o.position.x += lv.x * a; o.position.y += lv.y * a; o.position.z += lv.z * a;
    // q += 0.5 (0, w) q dt
    const q = o.quaternion, h = 0.5 * a;
    const x = q.x, y = q.y, z = q.z, w = q.w;
    q.set(x + h * (av.x * w + av.y * z - av.z * y), y + h * (av.y * w + av.z * x - av.x * z), z + h * (av.z * w + av.x * y - av.y * x), w - h * (av.x * x + av.y * y + av.z * z)).normalize();
  }

  updateTransition(dt) {
    const T = this.trans;
    if (!T) return;
    T.t += dt;
    const { v, p } = T;
    if (!T.seated) {
      p.char.animate(dt, { speed: 0 });
      if (T.t > T.dur * 0.5 || !v.model.door) {
        T.seated = true;
        this.seat(v, p.obj);
        this.startEngine(v);
      }
    }
    if (T.t > T.dur * 0.6) v.doorTarget = 0;
    if (T.t >= T.dur) {
      this.trans = null;
      if (v.model.door) this.game.audio?.play?.('door', { pos: v.pos, volume: 0.5 });
    }
  }

  updateVisual(v, dt, night) {
    const m = v.model;
    for (let i = 0; i < v.wheels.length; i++) {
      const w = v.wheels[i], o = m.wheels[i];
      if (!o) continue;
      o.pivot.position.y = w.mountY - Math.min(w.s, w.sMax);
      o.pivot.rotation.y = -w.steer;
      o.spin.rotation.x -= w.omega * dt;
    }
    if (m.steerInner) m.steerInner.rotation.y = -(v.steerAngle || 0);
    if (m.steeringWheel) m.steeringWheel.rotation.z = (v.steerAngle || 0) * 14; // ~14:1 steering ratio
    // lights: on when someone drives, brighter at night; brake lights; broken stay dark
    const on = (v.driver || v.ai) && !v.dead;
    const hi = v.lightsBroken.head ? 0 : on ? 0.35 + night * 2.8 : 0.02;
    m.head.material.emissiveIntensity = hi;
    const brake = v.braking > 0.05 || (v.ai && v.speed < 0.3 && on);
    m.tail.material.emissiveIntensity = v.lightsBroken.tail ? 0 : brake && on ? 2.6 + night : on ? 0.25 + night * 1.0 : 0.02;
    if (v.sirenBar) {
      const ph = Math.floor(this.flash * 6) % 2;
      v.sirenBar.red.emissiveIntensity = v.sirenOn && ph ? 4 : 0;
      v.sirenBar.blue.emissiveIntensity = v.sirenOn && !ph ? 4 : 0;
    }
    if (m.lightbar && v.security && v.driver) m.lightbar.material.emissiveIntensity = Math.floor(this.flash * 2.5) % 2 ? 2 : 0.3;
    // door: swing open on the hinge
    if (m.door) {
      if (v.doorClose > 0) { v.doorClose -= dt; if (v.doorClose <= 0) { v.doorTarget = 0; this.game.audio?.play?.('door', { pos: v.pos, volume: 0.5 }); } }
      m.door.angle += clamp((v.doorTarget ? m.door.max : 0) - m.door.angle, -dt * 4, dt * 4);
      m.door.pivot.rotation.y = m.door.angle;
    }
  }

  updateLamp(v, night) {
    const L = this.lamp;
    if (v?.heli && !v.dead && night > 0.2) {
      // the helicopter's searchlight under the nose, aimed ahead and down
      if (L.parent !== v.obj) { v.obj.add(L, L.target); }
      L.position.copy(v.model.searchLocal);
      L.target.position.set(0, -40, -45);
      L.distance = 140;
      L.intensity = 400 * night;
    } else if (v && !v.dead && !v.lightsBroken.head && night > 0.2) {
      L.distance = 55;
      if (L.parent !== v.obj) { v.obj.add(L, L.target); }
      L.position.set(0, 0.75, v.model.headZ - 0.1);
      L.target.position.set(0, 0, v.model.headZ - 25);
      L.intensity = 60 * night; // candela-ish: two ~1000 lm low beams, aimed
    } else {
      L.intensity = 0;
      if (L.parent !== this.game.scene) this.game.scene.add(L, L.target);
    }
  }

  // =================================================================== sound
  startEngine(v) {
    if (v.heli) v.startEngine();
    if (this.engines.has(v)) return;
    const h = this.game.audio?.engine?.({ bike: v.bike, heli: !!v.heli });
    if (h) this.engines.set(v, h);
  }
  stopEngine(v) {
    if (v.heli && v.driver !== this.game.player) {
      v.stopEngine();
      // a helicopter keeps whistling down after shutdown: keep its sound, panned, until the rotor stops
      const h0 = this.engines.get(v);
      if (h0 && v.omega > 2) { this.engines.delete(v); this.spinDown.push({ v, h: h0 }); return; }
    }
    const h = this.engines.get(v);
    if (h) { h.stop?.(); this.engines.delete(v); }
  }
  engineSound(v) {
    const h = this.engines.get(v);
    h?.set?.(v.rpm, v.load, Math.abs(v.speed));
  }
  /** Rotors winding down after their pilot got out (sound only). */
  spinDowns() {
    for (let i = this.spinDown.length - 1; i >= 0; i--) {
      const { v, h } = this.spinDown[i];
      if (v.driver === this.game.player || v.omega < 2 || v.dead || !v.body) { h.stop?.(); this.spinDown.splice(i, 1); continue; }
      h.set?.(v.rpm, v.load, 0);
    }
  }
  trafficEngines() {
    // the two nearest traffic cars within 40 m get a panned engine
    const pp = this.game.player.pos;
    const near = this.traffic.filter((v) => !v.dead && v.ai && v.pos.distanceTo(pp) < 40).sort((a, b) => a.pos.distanceTo(pp) - b.pos.distanceTo(pp)).slice(0, 2);
    for (const [v, h] of this.engines) {
      if (v === this.game.player.vehicle) continue;
      if (!near.includes(v)) { h.stop?.(); this.engines.delete(v); }
    }
    for (const v of near) {
      let h = this.engines.get(v);
      if (!h) { h = this.game.audio?.engine?.({ bike: v.bike, follow: v.obj }); if (h) this.engines.set(v, h); }
      h?.set?.(v.rpm, v.load, Math.abs(v.speed));
    }
  }

  // =================================================================== helicopters
  /**
   * Flying controls (raw keys, so they do not depend on the on-foot bindings):
   *   W / S collective (climb / descend; released = hold the height), A / D pedals (yaw),
   *   arrows or I J K L cyclic, or the mouse as a spring-centred stick (hold the right button to
   *   look around instead); gamepad: left stick cyclic, triggers collective, bumpers pedals.
   */
  heliInput(v, input, dt) {
    const c = v.ctl;
    if (!input) { c.roll = c.pitch = c.coll = c.yaw = 0; v.mouse = null; return; }
    const k = (code) => (input.down.has(code) ? 1 : 0);
    const kr = k('ArrowRight') + k('KeyL') - k('ArrowLeft') - k('KeyJ');
    const kp = k('ArrowUp') + k('KeyI') - k('ArrowDown') - k('KeyK');
    // keys ramp like a hand moving a stick (~0.25 s to full)
    v.keyStick ||= { x: 0, y: 0 };
    const ks = v.keyStick, r = 4 * dt;
    ks.x += clamp(kr - ks.x, -r, r);
    ks.y += clamp(kp - ks.y, -r, r);
    // mouse: movement deflects the stick, which springs back to centre in about half a second
    v.mouse ||= { x: 0, y: 0 };
    const ms = v.mouse;
    if (!input.aim()) {
      const inv = this.game.settings?.invertY ? -1 : 1;
      ms.x = clamp(ms.x + input.mouse.dx * 0.006, -1, 1);
      ms.y = clamp(ms.y - input.mouse.dy * 0.006 * inv, -1, 1);
    }
    const decay = Math.exp(-3.5 * dt);
    ms.x *= decay; ms.y *= decay;
    let px = 0, py = 0, coll = 0, yaw = 0;
    const pad = input.pad;
    if (pad) {
      const [ax, ay] = [pad.axes[0] || 0, pad.axes[1] || 0];
      if (Math.hypot(ax, ay) > 0.15) { px = ax; py = -ay; }
      coll = (pad.buttons[7]?.value || 0) - (pad.buttons[6]?.value || 0);
      yaw = (pad.buttons[5]?.pressed ? 1 : 0) - (pad.buttons[4]?.pressed ? 1 : 0);
    }
    c.roll = clamp(ks.x + ms.x + px, -1, 1);
    c.pitch = clamp(ks.y + ms.y + py, -1, 1);
    c.coll = clamp(k('KeyW') - k('KeyS') + coll, -1, 1);
    c.yaw = clamp(k('KeyD') - k('KeyA') + yaw, -1, 1);
  }

  /** Per frame for a flying helicopter: distance to the campus edge, warnings. */
  heliFrame(v, dt) {
    const game = this.game;
    v.edge = this.edgeOf(v.pos.x, v.pos.z, v.edge || {});
    if (v.driver !== game.player) return;
    this.hintT -= dt;
    if (v.pushed > 0 && this.hintT <= 0) {
      this.hintT = 4;
      game.notify?.("<b>You can't leave campus.</b> The LUMS airspace ends at the boundary wall.", 2600);
    } else if (v.pos.y > 140 && v.ctl.coll > 0 && this.hintT <= 0) {
      this.hintT = 6;
      game.notify?.("<b>You can't climb any higher.</b> The campus airspace ends at about 150 m.", 2600);
    }
    // low rotor rpm horn (the real one sounds below ~95 %)
    v.hornT = (v.hornT || 0) - dt;
    if (v.rpmWarn && v.hornT <= 0) { v.hornT = 0.5; game.audio?.play?.('lowrpm', { volume: 0.45 }); }
  }

  /** In the seat: the warning flags the HUD reads. */
  heliCockpit(v) {
    v.rpmWarn = !v.dead && (v.engine === 'running' || v.engine === 'dead') && !v.grounded && (v.rpm < 0.9 || v.rpm > 1.08);
  }

  /** Distance (m, + inside) and outward normal from a point to the campus outline. */
  edgeOf(x, z, out) {
    const ring = this.game.world.campusRing;
    let best = Infinity, bx = 0, bz = 0;
    for (let i = 0, n = ring.length; i < n; i++) {
      const [ax, az] = ring[i], [cx, cz] = ring[(i + 1) % n];
      const dx = cx - ax, dz = cz - az, L2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1);
      const px = ax + dx * t, pz = az + dz * t, d = (px - x) ** 2 + (pz - z) ** 2;
      if (d < best) { best = d; bx = px; bz = pz; }
    }
    const d = Math.sqrt(best) || 1e-3, inside = this.game.world.inCampus(x, z);
    out.dist = inside ? d : -d;
    out.nx = ((bx - x) / d) * (inside ? 1 : -1);
    out.nz = ((bz - z) / d) * (inside ? 1 : -1);
    return out;
  }

  /** Tree crowns near a point (for rotor strikes): [{x, z, y (crown centre), h (half height), r}]. */
  treesNear(x, z, r) {
    if (!this.treeGrid) {
      // same crown sizing as world/trees.js (traced radius x 0.7, 1.6-4.8 m), crown centre ~1.85 R up
      const T = this.game.world.data.trees || [];
      this.treeGrid = new Map();
      for (let i = 0; i < T.length; i += 3) {
        const R = clamp(T[i + 2] * 0.7, 1.6, 4.8);
        const key = `${Math.floor(T[i] / 20)},${Math.floor(T[i + 1] / 20)}`;
        if (!this.treeGrid.has(key)) this.treeGrid.set(key, []);
        this.treeGrid.get(key).push({ x: T[i], z: T[i + 1], y: 1.85 * R, h: 0.85 * R, r: R });
      }
      this.treeOut = [];
    }
    const out = this.treeOut;
    out.length = 0;
    const x0 = Math.floor((x - r) / 20), x1 = Math.floor((x + r) / 20), z0 = Math.floor((z - r) / 20), z1 = Math.floor((z + r) / 20);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const c = this.treeGrid.get(`${i},${j}`); if (c) out.push(...c); }
    return out;
  }

  /** Skids meet the ground: past the gear's limit sink rate (~2.6 m/s) it costs damage. */
  heliTouchdown(v, sink) {
    const game = this.game, lim = v.spec.limitSink;
    if (sink > 1.2) game.audio?.play?.('door', { pos: v.pos, volume: Math.min(1, sink / 4), pitch: 0.6 });
    if (sink <= lim) return;
    const mine = v.driver === game.player;
    game.audio?.play?.('crash', { pos: v.pos, volume: Math.min(1, sink / 8) });
    if (mine) {
      game.cam.shake = Math.max(game.cam.shake || 0, Math.min(0.7, sink * 0.07));
      if (sink > 6) game.player.hurt(Math.round((sink - 6) * 8));
      game.notify?.(sink > 6 ? '<b>Crash landing.</b>' : '<b>Hard landing.</b> Ease off <kbd>S</kbd> near the ground.', 2500);
    }
    // the skid gear yields past the limit; much past it the airframe goes (a guess at the curve)
    v.damage(sink > 8 ? 1200 : 70 * (sink - lim) ** 2, { kind: 'vehicle', point: v.pos.clone() });
  }

  heliStrike(v, pt) {
    const game = this.game;
    game.audio?.play?.('crash', { pos: pt, volume: 1 });
    game.audio?.play?.('ricochet', { pos: pt, volume: 0.8, pitch: 0.6 });
    for (let i = 0; i < 3; i++) game.effects?.impact?.(pt, _w.set(0, 1, 0), 'metal', { decal: false });
    if (v.driver === game.player) game.cam.shake = Math.max(game.cam.shake || 0, 0.8);
  }

  heliExplode(v, info) {
    const game = this.game, m = v.model;
    const pos = v.pos.clone().setY(v.pos.y + 1.2);
    game.stats.explosions = (game.stats.explosions || 0) + 1;
    v.fire?.stop?.();
    v.fire = game.effects?.fire?.(v.obj, 25, { size: 1.2, radius: 1.3, dps: 10 }) || null;
    for (const pl of game.players) if (pl.vehicle === v) { this.exit(pl, true); pl.hurt(250); }
    v.driver = null;
    // ~280 l of Jet A: a big fireball (power ~2.5 grenades, approx)
    if (game.effects?.explosion) game.effects.explosion(pos, 2.5, { attacker: info.attacker || v.lastAttacker });
    else game.audio?.play?.('explosion', { pos, volume: 1 });
    v.body.wakeUp();
    const M = v.mass;
    v.body.applyImpulseAtPoint({ x: (Math.random() - 0.5) * M, y: M * 3, z: (Math.random() - 0.5) * M }, { x: pos.x + (Math.random() - 0.5), y: pos.y, z: pos.z + (Math.random() - 0.5) }, true);
    const ch = vehicleMaterials().charred;
    m.body.material = ch;
    m.rotor.material = ch;
    m.tailRotor.material = ch;
    m.glassMesh.visible = false;
    m.disc.visible = false;
    m.setLights(false, false, false, 0);
    this.stopEngine(v);
    this.engines.get(v)?.stop?.();
    this.engines.delete(v);
    v.wreckT = 0;
  }

  // =================================================================== damage
  onContact(e) {
    const P = this.game.physics;
    const h1 = e.collider1(), h2 = e.collider2();
    const F = e.totalForceMagnitude();
    for (const [h, other] of [[h1, h2], [h2, h1]]) {
      const v = P.colliderOwner.get(h);
      if (!(v instanceof Vehicle || v?.heli) || !v.body) continue;
      const dv = (F * DT) / v.mass; // delta-v this step from the contact
      v.impact += dv;
      if (dv > 2 && !v.impactPoint) {
        const c1 = P.world.getCollider(h), c2 = P.world.getCollider(other);
        if (c1 && c2) {
          P.world.contactPair(c1, c2, (manifold) => {
            if (!v.impactPoint && manifold.numSolverContacts() > 0) {
              const pt = manifold.solverContactPoint(0);
              if (pt) v.impactPoint = new THREE.Vector3(pt.x, pt.y, pt.z);
            }
          });
        }
      }
    }
  }

  processImpact(v) {
    const game = this.game;
    const dv = v.impact;
    v.impact = 0;
    const pt = v.impactPoint;
    v.impactPoint = null;
    if (dv < 2.2) return;
    const mine = v.driver === game.player;
    if (v.heli) {
      // no crumple zones to speak of: a thin aluminium skin on a tub
      const dmg = 16 * (dv - 2.2) ** 1.5;
      game.audio?.play?.('crash', { pos: pt || v.pos, volume: Math.min(1, dv / 10) });
      if (mine) {
        if (dv > 5) game.stats.crashes++;
        game.cam.shake = Math.max(game.cam.shake || 0, Math.min(0.8, dv * 0.05));
        if (dv > 9) game.player.hurt(Math.round((dv - 9) * 3));
      }
      if (pt && dv > 4) game.effects?.impact?.(pt, _w.set(0, 1, 0), 'metal', { decal: false });
      v.damage(dmg, { kind: 'vehicle', point: pt, impulse: null });
      return;
    }
    // damage grows faster than linearly with impact speed (energy ~ dv^2); a ~50 km/h wall hit
    // (dv ~ 14 m/s) takes about half the health
    const dmg = 12 * (dv - 2.2) ** 1.5;
    if (pt) {
      // dent towards the body centre, a little downwards
      _w.set(v.pos.x, v.pos.y + v.spec.dims.height * 0.45, v.pos.z).sub(pt).normalize();
      deformAt(v.model, pt, _w, Math.min(0.3, (dv - 2) * 0.03));
      this.glassNear(v, pt, dv > 8 ? 2 : dv > 4 ? 1 : 0, 1.1);
      this.partsNear(v, pt, dv);
    }
    game.audio?.play?.('crash', { pos: pt || v.pos, volume: Math.min(1, dv / 12) });
    if (mine) {
      if (dv > 5) game.stats.crashes++;
      game.cam.shake = Math.max(game.cam.shake || 0, Math.min(1.2, dv * 0.07));
      if (dv > 9 && !v.bike) game.player.hurt(Math.round((dv - 9) * 3)); // belted occupant
    }
    if (v.bike && v.driver?.def && dv > 5.5) this.throwRider(v);
    v.damage(dmg, { kind: 'vehicle', point: pt, impulse: null });
  }

  /** Crack (level 1) or shatter (level 2) the panes near a point. */
  glassNear(v, pt, level, radius) {
    if (!level) return;
    const local = v.obj.worldToLocal(_v.copy(pt));
    const m = vehicleMaterials();
    for (const g of v.model.glass) {
      if (g.state >= 2 || g.center.distanceTo(local) > radius) continue;
      this.splitGlass(v);
      const lv = Math.min(2, Math.max(level, g.state + (level ? 1 : 0)));
      if (lv >= 2) {
        g.mesh.visible = false;
        g.state = 2;
        this.game.audio?.play?.('glass', { pos: pt, volume: 0.7 });
        this.game.effects?.impact?.(pt, _w.set(0, 1, 0), 'glass', { decal: false });
      } else if (g.state < 1) {
        g.mesh.material = m.cracked;
        g.state = 1;
      }
    }
  }

  /** Intact glass draws as one mesh; the first crack hands over to the per-pane meshes. */
  splitGlass(v) {
    const m = v.model;
    if (!m.glassAll?.visible) return;
    m.glassAll.visible = false;
    for (const g of m.glass) if (g.mesh.parent !== m.door?.pivot) g.mesh.visible = g.state < 2;
  }

  /** Lights break and bumpers fall off on hard hits near them. */
  partsNear(v, pt, dv) {
    const local = v.obj.worldToLocal(_v.copy(pt));
    const m = v.model;
    if (local.z < m.headZ + 0.5 && dv > 4) v.lightsBroken.head = true;
    if (local.z > m.tailZ - 0.5 && dv > 4) v.lightsBroken.tail = true;
    if (dv < 8) return;
    for (const b of m.bumpers) {
      if (!b.parent || b.userData.loose) continue;
      if (b.position.distanceTo(local) > 1.3) continue;
      this.detach(v, b);
    }
  }

  /** Turn a mesh into a loose piece of debris with its own small rigid body. */
  detach(v, mesh) {
    const P = this.game.physics, R = P.R;
    mesh.userData.loose = true;
    mesh.updateWorldMatrix(true, false);
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    mesh.matrixWorld.decompose(pos, q, s);
    mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox, size = bb.getSize(new THREE.Vector3());
    const holder = new THREE.Group();
    this.game.scene.add(holder);
    holder.add(mesh);
    mesh.position.copy(bb.getCenter(new THREE.Vector3())).negate();
    mesh.quaternion.identity();
    const body = P.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setCcdEnabled(true));
    P.world.createCollider(R.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2).setDensity(120).setCollisionGroups(groups(G.PROP, G.STATIC | G.VEHICLE | G.PROP)), body);
    const lv = v.body.linvel();
    body.setLinvel({ x: lv.x * 0.8, y: lv.y + 1.5, z: lv.z * 0.8 }, true);
    body.setAngvel({ x: Math.random() * 4 - 2, y: Math.random() * 4 - 2, z: Math.random() * 4 - 2 }, true);
    P.sync(body, holder);
    this.debris.push({ body, holder, t: 0 });
    if (this.debris.length > 12) this.dropDebris(0);
  }
  dropDebris(i) {
    const d = this.debris[i];
    this.game.physics.remove(d.body);
    d.holder.removeFromParent();
    this.debris.splice(i, 1);
  }
  cleanDebris(dt) {
    for (let i = this.debris.length - 1; i >= 0; i--) if ((this.debris[i].t += dt) > 45) this.dropDebris(i);
  }

  onDamage(v, amount, info) {
    // bullets crack the pane they hit
    if (info.kind === 'bullet' && info.point) this.glassNear(v, info.point, 1, 0.45);
    if (info.kind === 'explosion' && info.point) {
      _w.copy(v.pos).sub(info.point).normalize();
      deformAt(v.model, _v.copy(v.pos).addScaledVector(_w, -1).setY(v.pos.y + 0.6), _w, 0.15, 1.2);
      this.glassNear(v, v.pos, 2, 5);
    }
    if (info.attacker === this.game.player && v.ai) v.ai.blocked = 0;
  }

  /** Low health: smoke from the engine bay, then fire, then the tank goes. */
  burn(v, dt) {
    const game = this.game;
    v.smokeT -= dt;
    const front = (v.heli ? _v.copy(v.model.engineLocal) : _v.set(0, v.spec.dims.height * 0.6, v.bike ? 0 : v.model.headZ + 0.7)).applyQuaternion(v.obj.quaternion).add(v.obj.position);
    if (v.smokeT <= 0) {
      v.smokeT = 0.12;
      game.effects?.smoke?.(front, v.health < 120 ? 1 : 0.5, { dark: v.health < 120 ? 0.9 : 0.4 });
    }
    if (v.health < 120) {
      if (!v.fire) v.fire = game.effects?.fire?.(v.obj, 30, { size: 0.8, radius: 0.8, dps: 8 }) || { stop() {} };
      v.health -= (v.heli ? 5 : 22) * dt; // burns through in ~5 s, GTA-style (a helicopter gets ~20 s to autorotate down)
      if (v.health <= 0) v.explode({ kind: 'fire', attacker: v.lastAttacker });
    }
  }

  onExplode(v, info) {
    if (v.heli) return this.heliExplode(v, info);
    const game = this.game, m = v.model, P = game.physics;
    const pos = v.pos.clone().setY(v.pos.y + 0.6);
    game.stats.explosions = (game.stats.explosions || 0) + 1;
    v.fire?.stop?.();
    v.fire = game.effects?.fire?.(v.obj, 25, { size: 1.1, radius: 1.2, dps: 10 }) || null;
    if (v.driver === game.player) { const pl = game.player; this.exit(pl, true); pl.hurt(250); }
    else if (v.driver?.def) { const pl = v.driver; this.exit(pl, true); pl.hurt(250); }
    if (v.aiChar || v.ai) { if (v.aiChar) v.aiChar.root.removeFromParent(); v.aiChar = null; v.ai = null; this.traffic = this.traffic.filter((t) => t !== v); }
    v.driver = null;
    // a petrol tank (~35-50 l) is a big fireball, not a big blast: power ~2 grenades (approx)
    if (game.effects?.explosion) game.effects.explosion(pos, 2, { attacker: info.attacker || v.lastAttacker });
    else {
      P.blast(pos, 8, 6, (o) => { if (o !== v) o.damage?.(300, { kind: 'explosion', point: pos, attacker: info.attacker }); });
      game.audio?.play?.('explosion', { pos, volume: 1 });
    }
    // lift the wreck and give it a tumble
    const M = v.mass;
    v.body.wakeUp();
    v.body.applyImpulseAtPoint({ x: (Math.random() - 0.5) * M, y: M * 5.5, z: (Math.random() - 0.5) * M }, { x: pos.x + (Math.random() - 0.5) * 0.8, y: pos.y, z: pos.z + (Math.random() - 0.5) * 0.8 }, true);
    // charred shell
    const ch = vehicleMaterials().charred;
    m.body.material = ch;
    if (m.door) m.door.mesh.material = ch;
    for (const b of m.bumpers) if (!b.userData.loose) b.material = ch;
    if (m.glassAll) m.glassAll.visible = false;
    for (const g of m.glass) { g.mesh.visible = false; g.state = 2; }
    m.head.material.emissiveIntensity = 0;
    m.tail.material.emissiveIntensity = 0;
    v.lightsBroken.head = v.lightsBroken.tail = true;
    for (const w of m.wheels) w.mesh.material = [ch, ch];
    deformAt(m, pos, _w.set(0, -1, 0), 0.2, 1.6);
    this.stopEngine(v);
    if (v.sirenOn) this.siren(v, false);
    v.wreckT = 0;
  }

  /** Remove a vehicle entirely (missions, cleanup). */
  remove(v) {
    if (v.driver === this.game.player) this.exit(this.game.player, true);
    this.stopEngine(v);
    this.spinDown = this.spinDown.filter((s) => { if (s.v === v) s.h.stop?.(); return s.v !== v; });
    this.engines.get(v)?.stop?.();
    this.engines.delete(v);
    if (v.sirenSnd) v.sirenSnd.stop?.();
    v.fire?.stop?.();
    v.dispose();
    this.list = this.list.filter((x) => x !== v);
    this.traffic = this.traffic.filter((x) => x !== v);
  }
}
