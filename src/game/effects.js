// Visual effects used by every system: explosions, muzzle flashes, tracers, bullet impacts per
// surface, decals, smoke, fire and blood. Everything is pooled: two instanced particle pools
// (additive and alpha), ring-buffer decals, a fixed set of point lights (adding lights at run time
// would recompile every shader), and a capped set of debris bodies in Rapier.
import * as THREE from 'three';
import { ParticlePool, F } from '../combat/particles.js';
import { Decals } from '../combat/decals.js';
import { Surfaces } from '../combat/surfaces.js';
import { applyDamage } from '../combat/damage.js';
import { G, groups } from '../core/physics.js';
import { rand, posOf, quality, sfx } from '../combat/util.js';

const MAX_DEBRIS = 60;
const MAX_EMITTERS = 24;
const N_LIGHTS = 4;

// colours (linear-ish, multiplied by the atlas)
const FIRE = [1.0, 0.55, 0.18], FIRE_HOT = [1.0, 0.85, 0.55], SPARK = [1.0, 0.75, 0.35];
const DUST = { brick: [0.62, 0.36, 0.26], concrete: [0.66, 0.64, 0.6], ground: [0.55, 0.46, 0.35], grass: [0.42, 0.45, 0.3], wood: [0.5, 0.38, 0.25], metal: [0.6, 0.6, 0.6], glass: [0.85, 0.9, 0.95] };

export default class Effects {
  constructor(game) {
    this.game = game;
    this.t = 0;
  }

  init(game) {
    const scene = game.scene;
    const q = quality(game);
    this.scale = q === 'low' ? 0.5 : q === 'high' || q === 'ultra' ? 1.2 : 1; // particle counts
    this.add = new ParticlePool(scene, { capacity: q === 'low' ? 800 : 1800, additive: true, renderOrder: 12 });
    this.alpha = new ParticlePool(scene, { capacity: q === 'low' ? 900 : 2000, additive: false, renderOrder: 11 });
    this.decals = new Decals(scene);
    this.surfaces = new Surfaces(game.world);
    // light pool
    this.lights = [];
    for (let i = 0; i < N_LIGHTS; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 20, 2);
      l.castShadow = false;
      l.userData = { t: 0, dur: 0, base: 0, flicker: 0, follow: null, prio: 0 };
      scene.add(l);
      this.lights.push(l);
    }
    // shockwave rings
    this.rings = [];
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xfff0d8, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const ringGeo = new THREE.RingGeometry(0.85, 1, 48, 1);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(ringGeo, ringMat.clone());
      m.visible = false;
      m.userData.t = 1;
      scene.add(m);
      this.rings.push(m);
    }
    // debris: one instanced box mesh, bodies in Rapier
    this.debris = [];
    const dm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
    this.debrisMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), dm, MAX_DEBRIS);
    this.debrisMesh.count = 0;
    this.debrisMesh.castShadow = true;
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DEBRIS * 3), 3);
    scene.add(this.debrisMesh);
    this.emitters = [];
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._c = new THREE.Color();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  // ------------------------------------------------------------------ helpers
  light(pos, color, intensity, distance, dur, { flicker = 0, follow = null, prio = 1 } = {}) {
    // reuse the light with the least time left (or lowest priority)
    let best = this.lights[0], bs = Infinity;
    for (const l of this.lights) {
      const u = l.userData;
      const left = u.dur - u.t;
      const score = left <= 0 ? -1 : left * u.prio;
      if (score < bs) { bs = score; best = l; }
    }
    const u = best.userData;
    if (bs > 0 && u.prio > prio) return null;
    best.position.copy(pos);
    best.color.setRGB(color[0], color[1], color[2]);
    best.distance = distance;
    best.intensity = intensity;
    Object.assign(u, { t: 0, dur, base: intensity, flicker, follow, prio });
    return best;
  }

  /** Burst of n particles around p in a cone along dir (or a sphere if dir is null). */
  burst(pool, p, dir, n, spread, speed, o) {
    n = Math.max(1, Math.round(n * this.scale));
    for (let i = 0; i < n; i++) {
      let dx, dy, dz;
      if (dir) {
        dx = dir.x + rand(-spread, spread); dy = dir.y + rand(-spread, spread); dz = dir.z + rand(-spread, spread);
      } else {
        dx = rand(-1, 1); dy = rand(-1, 1); dz = rand(-1, 1);
      }
      const l = Math.hypot(dx, dy, dz) || 1;
      const s = speed * rand(0.4, 1);
      pool.spawn({ x: p.x, y: p.y, z: p.z, vx: (dx / l) * s, vy: (dy / l) * s, vz: (dz / l) * s, ...o, life: o.life * rand(0.6, 1.2), size: o.size * rand(0.7, 1.3) });
    }
  }

  // ------------------------------------------------------------------ public API
  /** Muzzle flash at the barrel tip, pointing along dir. scale ~1 for a rifle. */
  muzzleFlash(pos, dir, scale = 1) {
    const a = this.add;
    // star-shaped flash: a long streak forward plus two short side petals and a core
    a.spawn({ x: pos.x, y: pos.y, z: pos.z, vx: dir.x * 25 * scale, vy: dir.y * 25 * scale, vz: dir.z * 25 * scale, life: 0.045, size: 0.13 * scale, stretch: 0.018, frame: F.FLAME, r: FIRE_HOT[0], g: FIRE_HOT[1], b: FIRE_HOT[2], a: 1.4 });
    a.spawn({ x: pos.x + dir.x * 0.05, y: pos.y + dir.y * 0.05, z: pos.z + dir.z * 0.05, life: 0.05, size: 0.22 * scale, size1: 0.3 * scale, frame: F.GLOW, r: 1, g: 0.75, b: 0.4, a: 1.2 });
    for (let i = 0; i < 2; i++) a.spawn({ x: pos.x, y: pos.y, z: pos.z, life: 0.04, size: 0.16 * scale, frame: F.FLAME, r: 1, g: 0.6, b: 0.25, a: 0.9 });
    // a breath of gas smoke
    this.alpha.spawn({ x: pos.x, y: pos.y, z: pos.z, vx: dir.x * 1.5, vy: 0.3, vz: dir.z * 1.5, life: 0.9, size: 0.12 * scale, size1: 0.6 * scale, frame: F.SMOKE, r: 0.8, g: 0.8, b: 0.8, a: 0.25, drag: 2, grav: -0.3, fadeIn: 0.1 });
    this.light(pos, [1, 0.7, 0.4], 25 * scale, 9, 0.05, { prio: 0.5 });
  }

  /** A bullet tracer from -> to (a short glowing streak travelling at bullet speed). */
  tracer(from, to, speed = 700) {
    const d = this._v.subVectors(to, from);
    const L = d.length();
    if (L < 1) return;
    d.divideScalar(L);
    // visual speed capped so the streak is visible at 60 fps (real rounds are 350-900 m/s)
    const v = Math.min(speed, 450);
    this.add.spawn({ x: from.x + d.x * 1.5, y: from.y + d.y * 1.5, z: from.z + d.z * 1.5, vx: d.x * v, vy: d.y * v, vz: d.z * v, life: Math.max(0.02, (L - 1.5) / v), size: 0.025, stretch: Math.min(0.012, L / v), frame: F.STREAK, r: 1, g: 0.85, b: 0.55, a: 0.9 });
  }

  /** Bullet impact by surface: sparks, dust, chips, blood, splashes, and a decal for static hits. */
  impact(point, normal, kind = 'concrete', { decal = true, dir = null } = {}) {
    const n = normal;
    const A = this.add, B = this.alpha;
    const dust = DUST[kind] || DUST.concrete;
    switch (kind) {
      case 'flesh':
        this.blood(point, dir || n.clone().negate());
        return;
      case 'water':
        this.burst(B, point, this._up, 14, 0.35, 5, { life: 0.7, size: 0.06, frame: F.DROP, r: 0.75, g: 0.82, b: 0.88, a: 0.8, grav: 9.8 });
        B.spawn({ x: point.x, y: point.y + 0.05, z: point.z, life: 0.6, size: 0.2, size1: 0.9, frame: F.RING, r: 0.85, g: 0.9, b: 0.95, a: 0.6, rot: 0 });
        return;
      case 'metal':
        this.burst(A, point, n, 10, 0.7, 9, { life: 0.35, size: 0.012, stretch: 0.02, frame: F.STREAK, r: SPARK[0], g: SPARK[1], b: SPARK[2], a: 1.5, grav: 9.8, drag: 1 });
        A.spawn({ x: point.x, y: point.y, z: point.z, life: 0.06, size: 0.15, frame: F.GLOW, r: 1, g: 0.8, b: 0.5, a: 1 });
        if (Math.random() < 0.4) sfx(this.game, 'ricochet', point, 0.7, rand(0.85, 1.2));
        break;
      case 'glass':
        this.burst(B, point, n, 12, 0.8, 3.5, { life: 0.9, size: 0.03, frame: F.CHUNK, r: 0.8, g: 0.9, b: 0.95, a: 0.85, grav: 9.8, spin: 12 });
        this.burst(A, point, n, 6, 0.8, 3, { life: 0.5, size: 0.01, stretch: 0.01, frame: F.STREAK, r: 0.9, g: 0.95, b: 1, a: 0.8, grav: 9.8 });
        sfx(this.game, 'glass', point, 0.8);
        break;
      case 'grass':
      case 'ground':
        // a spurt of earth thrown back along the normal, then a dust plume
        this.burst(B, point, n, 8, 0.5, 4, { life: 0.6, size: 0.035, frame: F.CHUNK, r: dust[0] * 0.7, g: dust[1] * 0.7, b: dust[2] * 0.7, a: 1, grav: 9.8, spin: 8 });
        this.burst(B, point, n, 3, 0.4, 1.2, { life: 1.6, size: 0.15, size1: 0.8, frame: F.DUST, r: dust[0], g: dust[1], b: dust[2], a: 0.5, drag: 2.5, grav: -0.1, fadeIn: 0.1 });
        break;
      default:
        // brick / concrete / wood: chips, a puff of masonry dust, a couple of sparks for concrete
        this.burst(B, point, n, 7, 0.6, 5, { life: 0.7, size: 0.025, frame: F.CHUNK, r: dust[0] * 0.8, g: dust[1] * 0.8, b: dust[2] * 0.8, a: 1, grav: 9.8, spin: 10 });
        this.burst(B, point, n, 3, 0.35, 1.5, { life: 1.4, size: 0.12, size1: 0.7, frame: F.DUST, r: dust[0], g: dust[1], b: dust[2], a: 0.55, drag: 3, grav: -0.05, fadeIn: 0.08 });
        if (kind === 'concrete' && Math.random() < 0.5) this.burst(A, point, n, 3, 0.8, 6, { life: 0.15, size: 0.01, stretch: 0.015, frame: F.STREAK, r: SPARK[0], g: SPARK[1], b: SPARK[2], a: 1.2, grav: 9.8 });
    }
    if (decal) this.decal(point, n, kind);
  }

  /** Bullet hole / mark (static surfaces only). */
  decal(point, normal, kind) {
    const map = { metal: 'metal', glass: 'glass', wood: 'wood', blood: 'blood', scorch: 'scorch', water: null, flesh: null };
    const d = kind in map ? map[kind] : 'hole';
    if (!d) return;
    this.decals.add(d, point, normal);
  }

  /** Blood mist and droplets; a splat on the ground under the hit point. */
  blood(point, dir = null) {
    const p = point;
    const d = dir ? this._v2.copy(dir).normalize() : null;
    this.burst(this.alpha, p, d, 6, 0.5, 2.2, { life: 0.5, size: 0.1, size1: 0.35, frame: F.DUST, r: 0.45, g: 0.03, b: 0.03, a: 0.55, drag: 4 });
    this.burst(this.alpha, p, d, 8, 0.7, 3.5, { life: 0.7, size: 0.025, frame: F.DROP, r: 0.4, g: 0.02, b: 0.02, a: 0.95, grav: 9.8 });
    if (p.y < 2.2 && Math.random() < 0.6) {
      this._v.set(p.x + (d ? d.x * 0.6 : 0) + rand(-0.3, 0.3), 0.012, p.z + (d ? d.z * 0.6 : 0) + rand(-0.3, 0.3));
      this.decals.add('blood', this._v, this._up, rand(0.3, 0.6));
    }
  }

  /** A pool of blood that spreads under a body. */
  bloodPool(pos, size = 1.4) {
    this._v.set(pos.x, 0.015, pos.z);
    this.decals.add('blood', this._v, this._up, size);
  }

  /** Smoke: a few puffs (call once per frame for a damaged engine; intensity 0..1+). */
  smoke(pos, intensity = 1, { dark = 0.5, rise = 1 } = {}) {
    let n = intensity;
    while (n > 0) {
      if (n < 1 && Math.random() > n) break;
      n -= 1;
      const g = 0.75 - dark * 0.6;
      this.alpha.spawn({
        x: pos.x + rand(-0.15, 0.15), y: pos.y, z: pos.z + rand(-0.15, 0.15), vx: rand(-0.3, 0.3), vy: rand(0.8, 1.6) * rise, vz: rand(-0.3, 0.3),
        life: rand(2.5, 4.5), size: 0.3, size1: rand(1.8, 3), frame: F.SMOKE, r: g, g, b: g * 0.97, a: 0.35 + 0.15 * dark, drag: 0.6, grav: -0.15, spin: rand(-0.4, 0.4), fadeIn: 0.15,
      });
    }
  }

  /**
   * Fire on an object (follows it) or at a position, for `duration` seconds.
   * opts: { radius (m, flames spread), dps (damage per second to things standing in it), attacker, size }
   * Returns a handle with stop().
   */
  fire(objectOrPos, duration = 8, opts = {}) {
    if (this.emitters.length >= MAX_EMITTERS) this.emitters.shift();
    const follow = objectOrPos && !objectOrPos.isVector3 ? objectOrPos : null;
    const pos = follow ? posOf(follow, new THREE.Vector3()) || new THREE.Vector3() : objectOrPos.clone();
    const e = { kind: 'fire', pos, follow, t: 0, dur: duration, acc: 0, dmgT: 0, radius: opts.radius ?? 0.6, dps: opts.dps ?? 0, attacker: opts.attacker || null, size: opts.size ?? 1, offset: opts.offset || null, stop() { this.t = this.dur; } };
    e.light = this.light(pos, FIRE, 40 * e.size, 10 + 4 * e.size, duration, { flicker: 0.45, follow: e, prio: 2 });
    this.emitters.push(e);
    return e;
  }

  /** A column of smoke that lingers (after explosions, burning wrecks). */
  smokeColumn(pos, duration = 12, intensity = 1) {
    if (this.emitters.length >= MAX_EMITTERS) this.emitters.shift();
    const e = { kind: 'smoke', pos: pos.clone(), t: 0, dur: duration, acc: 0, intensity, stop() { this.t = this.dur; } };
    this.emitters.push(e);
    return e;
  }

  /**
   * Explosion: fireball, flash, shockwave, debris, scorch, smoke column, camera shake, physics blast
   * and damage. power 1 = hand grenade (M67: 180 g Comp B; ~5 m lethal, ~15 m casualty radius).
   * opts: { attacker, weapon, noDamage }
   */
  explosion(pos, power = 1, opts = {}) {
    const game = this.game;
    const p = new THREE.Vector3(pos.x, Math.max(pos.y, 0.05), pos.z);
    const k = Math.cbrt(power); // blast radii scale with the cube root of charge mass (Hopkinson-Cranz)
    const lethal = 5 * k, reach = 15 * k * 0.75;
    game.stats && game.stats.explosions++;
    sfx(game, 'explosion', p, 1, rand(0.85, 1.05) / Math.max(0.8, k * 0.9));

    // ------------------------------------------------ visuals
    const A = this.add, B = this.alpha;
    A.spawn({ x: p.x, y: p.y + 0.5, z: p.z, life: 0.18, size: 6 * k, size1: 9 * k, frame: F.GLOW, r: 1, g: 0.85, b: 0.6, a: 1.6 });
    // fireball: hot core blobs expanding and rising
    this.burst(A, this._v.set(p.x, p.y + 0.4 * k, p.z), null, 30 * k, 0, 7 * k, { life: 0.7, size: 1.2 * k, size1: 3.2 * k, frame: F.FLAME, r: FIRE[0], g: FIRE[1], b: FIRE[2], a: 1.3, drag: 4, grav: -2.5, spin: 1.5 });
    this.burst(A, this._v.set(p.x, p.y + 0.3 * k, p.z), null, 14 * k, 0, 4 * k, { life: 0.35, size: 1.4 * k, size1: 2.4 * k, frame: F.FLAME, r: FIRE_HOT[0], g: FIRE_HOT[1], b: FIRE_HOT[2], a: 1.5, drag: 5, grav: -2 });
    // sparks and burning fragments
    this.burst(A, p, this._up, 45 * k, 1.1, 22 * k, { life: 0.9, size: 0.03, stretch: 0.03, frame: F.STREAK, r: SPARK[0], g: SPARK[1], b: SPARK[2], a: 1.6, grav: 9.8, drag: 0.6 });
    // black smoke billowing from the fireball
    this.burst(B, this._v.set(p.x, p.y + 0.8 * k, p.z), null, 26 * k, 0, 3.5 * k, { life: 5, size: 1.5 * k, size1: 6 * k, frame: F.SMOKE, r: 0.16, g: 0.15, b: 0.14, a: 0.7, drag: 1.2, grav: -0.8, spin: 0.5, fadeIn: 0.08 });
    // dust skirt along the ground
    for (let i = 0; i < Math.round(18 * k * this.scale); i++) {
      const a = (i / 18) * Math.PI * 2 + rand(-0.1, 0.1), s = rand(6, 11) * k;
      B.spawn({ x: p.x, y: 0.3, z: p.z, vx: Math.cos(a) * s, vy: rand(0, 0.6), vz: Math.sin(a) * s, life: rand(1.8, 3), size: 0.8 * k, size1: 3.2 * k, frame: F.DUST, r: 0.55, g: 0.5, b: 0.42, a: 0.5, drag: 2.2, grav: -0.1, fadeIn: 0.05 });
    }
    // shockwave ring
    const ring = this.rings.find((r) => r.userData.t >= 1) || this.rings[0];
    ring.position.set(p.x, p.y + 0.08, p.z);
    ring.userData.t = 0;
    ring.userData.R = reach * 1.1;
    ring.visible = true;
    // light flash
    this.light(this._v.set(p.x, p.y + 1.5, p.z), [1, 0.6, 0.3], 900 * k, 60 * k, 0.45, { prio: 5, flicker: 0.2 });
    // scorch mark if near the ground
    if (p.y < 1.5) this.decals.add('scorch', this._v.set(p.x, 0.02, p.z), this._up, rand(3.5, 5) * k);
    this.smokeColumn(p, 14 * k, k);
    if (p.y < 1) this.fire(p.clone(), 3 + 3 * k, { radius: 1.2 * k, dps: 8, attacker: opts.attacker, size: 0.8 * k });
    // debris chunks: real rigid bodies that bounce off everything
    const nDebris = Math.round(10 * k * this.scale);
    for (let i = 0; i < nDebris; i++) this.spawnDebris(p, k);

    // camera shake by distance
    const cam = game.camera.position;
    const d = cam.distanceTo(p);
    if (game.cam) game.cam.shake = Math.max(game.cam.shake, Math.min(1.6, (1.8 * k) / (1 + (d / (12 * k)) ** 2)));

    // ------------------------------------------------ physics and damage
    // everyone nearby hears it
    game.peds?.alarm?.(p, 120 * k, 'explosion', opts.attacker || null);
    if (opts.noDamage) return;
    const phys = game.physics;
    const hitOwners = [];
    phys.blast(p, reach, 9 * k, (owner) => hitOwners.push(owner));
    // the player's capsule is kinematic: blast() still finds it through the owner map
    const tp = this._v2;
    for (const owner of hitOwners) {
      if (!posOf(owner, tp)) continue;
      const chest = tp.y + (owner.pos ? 1.1 : 0.5);
      const dx = tp.x - p.x, dy = chest - p.y, dz = tp.z - p.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > reach) continue;
      let f = Math.max(0, 1 - dist / reach) ** 1.6;
      // walls shelter: check line of sight to the target's chest
      if (dist > 1) {
        const dir = { x: dx / dist, y: dy / dist, z: dz / dist };
        const h = phys.ray(p, dir, dist - 0.4, { filter: groups(0xffff, G.STATIC) });
        if (h) f *= 0.2;
      }
      if (f <= 0) continue;
      const dmg = (dist < lethal * 0.5 ? 400 : 260) * k * f;
      const imp = new THREE.Vector3(dx, Math.abs(dy) + dist * 0.6, dz).normalize().multiplyScalar(14 * k * f + 2);
      applyDamage(game, owner, dmg, { point: tp.clone(), dir: imp.clone().normalize(), impulse: imp, attacker: opts.attacker || null, weapon: opts.weapon || 'explosion', kind: 'explosion' });
    }
  }

  spawnDebris(p, k) {
    const phys = this.game.physics, R = phys.R;
    if (this.debris.length >= MAX_DEBRIS) this.removeDebris(0);
    const s = rand(0.06, 0.22) * Math.min(1.5, k);
    const body = phys.world.createRigidBody(
      R.RigidBodyDesc.dynamic().setTranslation(p.x + rand(-0.4, 0.4), p.y + rand(0.2, 0.8), p.z + rand(-0.4, 0.4))
        .setLinvel(rand(-8, 8) * k, rand(6, 15) * k, rand(-8, 8) * k).setAngvel({ x: rand(-15, 15), y: rand(-15, 15), z: rand(-15, 15) })
        .setLinearDamping(0.05).setAngularDamping(0.3).setCcdEnabled(true),
    );
    // density of brick/concrete rubble ~2000 kg/m^3
    phys.world.createCollider(R.ColliderDesc.cuboid(s / 2, (s * 0.6) / 2, s / 2).setDensity(2000).setFriction(0.8).setRestitution(0.25).setCollisionGroups(groups(G.PROP, G.STATIC | G.VEHICLE | G.PROP | G.RAGDOLL)), body);
    const shade = rand(0.15, 0.45);
    const burning = Math.random() < 0.35;
    this.debris.push({ body, s, t: 0, life: rand(6, 10), burning, col: [shade * 1.1, shade * 0.95, shade * 0.85] });
  }

  removeDebris(i) {
    const d = this.debris[i];
    this.game.physics.world.removeRigidBody(d.body);
    this.debris.splice(i, 1);
  }

  // ------------------------------------------------------------------ per frame
  update(dt, game) {
    this.t += dt;
    // smoke is lit by the sky: darker at night
    const night = game.atmosphere?.night ?? 0;
    this.alpha.mat.uniforms.light.value = 1 - night * 0.8;
    // emitters
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i];
      e.t += dt;
      if (e.t >= e.dur) {
        if (e.light && e.light.userData.follow === e) e.light.userData.dur = 0;
        this.emitters.splice(i, 1);
        continue;
      }
      if (e.follow) {
        posOf(e.follow, e.pos);
        if (e.offset) e.pos.add(e.offset);
      }
      const fade = Math.min(1, (e.dur - e.t) / 2); // last 2 s die down
      if (e.kind === 'fire') this.emitFire(e, dt, fade, game);
      else if (e.kind === 'smoke') {
        e.acc += dt * 9 * e.intensity * fade * this.scale;
        while (e.acc > 1) {
          e.acc -= 1;
          this.alpha.spawn({
            x: e.pos.x + rand(-0.6, 0.6), y: e.pos.y + 0.5, z: e.pos.z + rand(-0.6, 0.6), vx: rand(-0.4, 0.4) + 0.4, vy: rand(1.5, 3), vz: rand(-0.4, 0.4),
            life: rand(5, 8), size: 1, size1: rand(5, 8) * e.intensity, frame: F.SMOKE, r: 0.22, g: 0.21, b: 0.2, a: 0.42, drag: 0.25, grav: -0.12, spin: rand(-0.3, 0.3), fadeIn: 0.12,
          });
        }
      }
    }
    // lights
    for (const l of this.lights) {
      const u = l.userData;
      if (u.dur <= 0) { l.intensity = 0; continue; }
      u.t += dt;
      if (u.t >= u.dur) { l.intensity = 0; u.dur = 0; continue; }
      if (u.follow?.pos) l.position.set(u.follow.pos.x, u.follow.pos.y + 0.8, u.follow.pos.z);
      const fadeOut = u.dur > 1 ? Math.min(1, (u.dur - u.t) / 1.5) : 1 - u.t / u.dur;
      const fl = u.flicker ? 1 - u.flicker * (0.5 + 0.5 * Math.sin(this.t * 37 + Math.sin(this.t * 13) * 3)) * Math.random() : 1;
      l.intensity = u.base * fadeOut * fl;
    }
    // shockwave rings
    for (const r of this.rings) {
      const u = r.userData;
      if (u.t >= 1) { r.visible = false; continue; }
      u.t = Math.min(1, u.t + dt / 0.35);
      const s = 0.5 + u.R * Math.sqrt(u.t);
      r.scale.set(s, 1, s);
      r.material.opacity = 0.65 * (1 - u.t) ** 1.5;
    }
    // debris
    const m = this._m, im = this.debrisMesh;
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.t += dt;
      if (d.t > d.life) { this.removeDebris(i); continue; }
      if (d.burning && d.t < 2.5 && Math.random() < 0.5) {
        const t = d.body.translation();
        this.alpha.spawn({ x: t.x, y: t.y, z: t.z, vy: 0.5, life: 1.2, size: 0.1, size1: 0.6, frame: F.SMOKE, r: 0.2, g: 0.2, b: 0.2, a: 0.45, drag: 1, grav: -0.3, fadeIn: 0.1 });
        if (d.t < 1.2) this.add.spawn({ x: t.x, y: t.y, z: t.z, life: 0.15, size: 0.18, frame: F.FLAME, r: FIRE[0], g: FIRE[1], b: FIRE[2], a: 1 });
      }
    }
    for (let i = 0; i < this.debris.length; i++) {
      const d = this.debris[i];
      const t = d.body.translation(), r = d.body.rotation();
      const shrink = Math.min(1, (d.life - d.t) / 0.5);
      m.compose(this._v.set(t.x, t.y, t.z), this._q.set(r.x, r.y, r.z, r.w), this._s.set(d.s * shrink, d.s * 0.6 * shrink, d.s * shrink));
      im.setMatrixAt(i, m);
      im.setColorAt(i, this._c.setRGB(d.col[0], d.col[1], d.col[2]));
    }
    im.count = this.debris.length;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }

  emitFire(e, dt, fade, game) {
    const s = e.size;
    e.acc += dt * 34 * s * fade * this.scale;
    const R = e.radius;
    while (e.acc > 1) {
      e.acc -= 1;
      const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * R;
      const x = e.pos.x + Math.cos(a) * rr, z = e.pos.z + Math.sin(a) * rr, y = e.pos.y + 0.05;
      this.add.spawn({ x, y, z, vx: rand(-0.2, 0.2), vy: rand(1.2, 2.6), vz: rand(-0.2, 0.2), life: rand(0.45, 0.8), size: rand(0.35, 0.6) * s, size1: 0.1 * s, frame: F.FLAME, r: FIRE[0], g: FIRE[1] * rand(0.85, 1.1), b: FIRE[2], a: 1.2, drag: 1, grav: -1.5, spin: rand(-1, 1), rot: rand(-0.3, 0.3) });
      if (Math.random() < 0.22) this.alpha.spawn({ x, y: y + 1.2 * s, z, vx: rand(-0.2, 0.2) + 0.2, vy: rand(1, 2), vz: rand(-0.2, 0.2), life: rand(2.5, 4), size: 0.4 * s, size1: 2.5 * s, frame: F.SMOKE, r: 0.18, g: 0.17, b: 0.16, a: 0.4, drag: 0.4, grav: -0.15, spin: rand(-0.4, 0.4), fadeIn: 0.15 });
      if (Math.random() < 0.08) this.add.spawn({ x, y: y + 0.6, z, vx: rand(-0.6, 0.6), vy: rand(2, 4), vz: rand(-0.6, 0.6), life: 1.2, size: 0.02, stretch: 0.02, frame: F.STREAK, r: 1, g: 0.6, b: 0.2, a: 1.2, grav: -0.5 });
    }
    // burn whatever stands in the flames
    if (e.dps > 0) {
      e.dmgT -= dt;
      if (e.dmgT <= 0) {
        e.dmgT = 0.25;
        const phys = game.physics;
        const shape = new phys.R.Ball(R + 0.3);
        const seen = new Set();
        phys.world.intersectionsWithShape({ x: e.pos.x, y: e.pos.y + 0.6, z: e.pos.z }, { x: 0, y: 0, z: 0, w: 1 }, shape, (col) => {
          const o = phys.colliderOwner.get(col.handle);
          if (o && !seen.has(o)) seen.add(o);
          return true;
        });
        for (const o of seen) {
          applyDamage(game, o, e.dps * 0.25 * fade, { point: e.pos, kind: 'fire', attacker: e.attacker, weapon: 'fire' });
          o.ignite?.(e.attacker);
        }
      }
    }
  }
}
