// One person on campus: a Character on a kinematic Rapier capsule, steered along the walking
// graph or freely (fleeing, chasing), with a small state machine for everyday life and for
// danger. Guards share this class; their combat brain is in cop.js.
import * as THREE from 'three';
import { Character } from '../player/character.js';
import { G, groups } from '../core/physics.js';
import { weaponModel } from './models.js';
import { rand, angDiff, headingOf, sfx } from './util.js';

const RADIUS = 0.3, HALF = 0.58;
// gaits (m/s): stroll 1.2-1.45 (Bohannon 1997 comfortable walking speed), hurry 2, run 5-6.5
export const WALK = [1.15, 1.45], RUN = [4.8, 6.4];

let SERIAL = 0;
const _v = new THREE.Vector3();

export class Ped {
  constructor(sys, look, role = 'civ') {
    this.isPed = true;
    this.id = SERIAL++;
    this.sys = sys;
    this.game = sys.game;
    this.role = role;
    this.look = look;
    this.char = new Character(look);
    this.root = this.char.root;
    this.root.visible = false;
    this.game.scene.add(this.root);
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.heading = 0;
    this.speed = 0;
    this.want = new THREE.Vector3(); // desired velocity
    this.height = look.height || 1.75;
    this.maxHealth = role === 'elite' ? 160 : role === 'guard' ? 120 : 100;
    this.health = this.maxHealth;
    this.brave = role !== 'civ' || Math.random() < 0.18; // fights back when punched
    this.walkSpeed = rand(WALK[0], WALK[1]) * (look.staff ? 0.9 : 1);
    this.runSpeed = rand(RUN[0], RUN[1]);
    const phys = this.game.physics, R = phys.R;
    this.body = phys.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -50, 0));
    // characters do not collide with vehicles in the solver (a kinematic body would stop a car
    // dead); peds.js detects car hits itself and turns them into ragdolls
    this.collider = phys.world.createCollider(
      R.ColliderDesc.capsule(HALF, RADIUS).setTranslation(0, HALF + RADIUS, 0).setCollisionGroups(groups(G.CHAR, G.STATIC | G.PROP | G.CHAR)),
      this.body,
    );
    phys.colliderOwner.set(this.collider.handle, this);
    this.active = false;
    this.reset();
  }

  reset() {
    this.health = this.maxHealth;
    this.dead = false;
    this.down = 0;
    this.ragdoll = null;
    this.state = 'idle';
    this.t = 0; // time in state
    this.dur = 3;
    this.fear = 0;
    this.threat = null; // Vector3 to run from
    this.target = null; // Object with pos to chase / fight
    this.edge = null; // { a, b } nav nodes when walking
    this.lane = rand(-0.6, 0.6);
    this.seat = null;
    this.group = null;
    this.burning = 0;
    this.dodge = 0;
    this.lastHit = 0;
    this.attacker = null;
    this.reported = false;
    this.anim = null;
    this.sawBody = false;
    this.accum = 0;
    this.collider.setEnabled(true);
  }

  /** Put the ped somewhere and make it live. */
  spawnAt(x, z, heading = rand(0, Math.PI * 2)) {
    this.pos.set(x, 0, z);
    this.vel.set(0, 0, 0);
    this.heading = heading;
    this.body.setTranslation({ x, y: 0, z }, true);
    this.body.setNextKinematicTranslation({ x, y: 0, z });
    this.active = true;
    this.root.visible = true;
    this.syncObj();
  }

  deactivate() {
    this.active = false;
    this.root.visible = false;
    if (this.ragdoll) { this.sys.releaseRagdoll(this.ragdoll); this.ragdoll = null; }
    this.char.setRagdoll?.(false);
    this.char.stop?.(0);
    this.char.hold?.(null);
    this.fireFx?.stop?.();
    this.body.setNextKinematicTranslation({ x: 0, y: -50, z: 0 });
    this.body.setTranslation({ x: 0, y: -50, z: 0 }, true);
    if (this.seat) { this.seat.taken--; this.seat = null; }
    this.group = null;
  }

  destroy() {
    this.deactivate();
    this.game.scene.remove(this.root);
    this.game.physics.remove(this.body);
  }

  syncObj() {
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.heading + Math.PI;
  }

  setState(s, dur = 3) {
    if (this.state === 'sit' && s !== 'sit' && this.seat) { this.seat.taken--; this.seat = null; }
    if (this.anim) { this.char.stop?.(0.25); this.anim = null; }
    this.state = s;
    this.t = 0;
    this.dur = dur;
  }

  /** Loop a clip while in a state (talk, phone, cower, sitTalk...). */
  loop(name) {
    if (this.anim === name) return;
    this.anim = name;
    this.char.play?.(name, { loop: true, fade: 0.3 });
  }

  /** Give a guard a gun in hand. */
  arm(id) {
    this.weapon = id;
    this.gun = weaponModel(id);
    this.char.hold?.(this.gun);
  }

  // ------------------------------------------------------------------ movement
  /** Steer towards a point at a speed; returns the distance left. */
  seek(x, z, speed) {
    const dx = x - this.pos.x, dz = z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) { this.want.set(0, 0, 0); return d; }
    const s = Math.min(speed, d * 2.5);
    this.want.set((dx / d) * s, 0, (dz / d) * s);
    return d;
  }

  /**
   * Integrate: blend velocity towards `want`, push away from neighbours, slide along walls with
   * the 2D collision grid, and move the kinematic capsule.
   */
  move(dt, neighbours) {
    const accel = this.speed > 3 ? 6 : 8; // ~0.6-0.8 g, people speed up fast
    // separation from other people (simple social-force term, Helbing & Molnar 1995)
    let sx = 0, sz = 0;
    if (neighbours) {
      for (const o of neighbours) {
        if (o === this) continue;
        const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 1.44 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const k = (1.2 - d) * 2.2;
        sx += (dx / d) * k;
        sz += (dz / d) * k;
        // walking towards each other: both step to their right
        if (this.want.lengthSq() > 0.5 && o.want && this.want.x * o.want.x + this.want.z * o.want.z < 0) {
          sx += this.want.z * 0.5 / (this.want.length() || 1);
          sz -= this.want.x * 0.5 / (this.want.length() || 1);
        }
      }
    }
    const wx = this.want.x + sx, wz = this.want.z + sz;
    const k = 1 - Math.exp(-accel * dt);
    this.vel.x += (wx - this.vel.x) * k;
    this.vel.z += (wz - this.vel.z) * k;
    let nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
    const r = this.game.world.collision.resolve(nx, nz, RADIUS, 0, 1.75);
    if (r.hit) {
      // blocked: kill the velocity into the wall
      const mx = r.x - this.pos.x, mz = r.z - this.pos.z;
      this.vel.x = mx / Math.max(dt, 1e-4);
      this.vel.z = mz / Math.max(dt, 1e-4);
      this.blocked = (this.blocked || 0) + dt;
    } else this.blocked = 0;
    nx = r.x; nz = r.z;
    if (!this.game.world.inCampus(nx, nz)) { nx = this.pos.x; nz = this.pos.z; this.vel.set(0, 0, 0); }
    const moved = Math.hypot(nx - this.pos.x, nz - this.pos.z);
    this.speed = moved / Math.max(dt, 1e-4);
    this.pos.x = nx;
    this.pos.z = nz;
    if (this.speed > 0.2) this.heading = turn(this.heading, headingOf(this.vel.x, this.vel.z), (this.speed > 3 ? 8 : 5) * dt);
    this.body.setNextKinematicTranslation({ x: nx, y: this.pos.y, z: nz });
  }

  face(x, z, dt, rate = 6) {
    this.heading = turn(this.heading, headingOf(x - this.pos.x, z - this.pos.z), rate * dt);
  }

  // ------------------------------------------------------------------ damage
  damage(amount, info = {}) {
    const game = this.game;
    if (!this.active) return;
    if (this.dead) {
      // shooting or blasting a body moves it
      if (this.ragdoll && info.impulse) this.ragdoll.push(info.impulse.clone().multiplyScalar(info.kind === 'explosion' ? 6 : 1.5), info.point);
      return;
    }
    let dmg = amount;
    // hit zones from the height of the hit on the capsule
    if (info.point && (info.kind === 'bullet' || info.kind === 'melee')) {
      const h = (info.point.y - this.pos.y) / this.height;
      if (h > 0.86) {
        dmg *= info.kind === 'bullet' ? info.head || 3 : 1.4;
        info.headshot = true;
      } else if (h < 0.48) dmg *= 0.65; // legs
    }
    if (info.kind === 'bullet' && this.role === 'elite' && !info.headshot) dmg *= 0.6; // plate carriers
    this.health -= dmg;
    this.lastHit = performance.now();
    const attacker = info.attacker || null;
    const byPlayer = attacker && attacker === game.player;
    if (byPlayer && !this.dead && this.health > 0) {
      game.wanted?.crime?.('assault', this.pos.clone(), attacker, this);
    }
    if (this.health <= 0) {
      this.die(info);
      return;
    }
    // flinch, then react
    if (!this.ragdoll) this.char.play?.(info.headshot ? 'hitHead' : 'hit', { fade: 0.08 });
    sfx(game, 'scream', this.pos, 0.6, this.look.female ? rand(1.15, 1.3) : rand(0.85, 1));
    const strong = info.kind === 'explosion' || info.kind === 'vehicle' || (info.impulse && info.impulse.length() > 3.5);
    if (strong) this.knockDown(info);
    this.attacker = attacker;
    if (this.role === 'civ') {
      if (info.kind === 'melee' && this.brave && attacker) {
        this.target = attacker;
        this.setState('fight', 15);
      } else this.panic(attacker?.pos || info.point || this.pos, attacker, true);
    } else this.sys.copHit?.(this, attacker);
  }

  ignite(attacker) {
    if (this.dead || this.burning > 0) return;
    this.burning = 6;
    this.attacker = attacker;
    this.fireFx = this.game.effects?.fire(this, 6, { size: 0.45, radius: 0.15, offset: new THREE.Vector3(0, 0.6, 0) });
    this.panic(this.pos.clone().add(_v.set(rand(-1, 1), 0, rand(-1, 1))), attacker, true);
  }

  /** Thrown to the ground (alive): ragdoll for a few seconds, then get up. */
  knockDown(info) {
    if (this.ragdoll) {
      if (info.impulse) this.ragdoll.push(info.impulse.clone().multiplyScalar(6), info.point);
      return;
    }
    const v = this.vel.clone();
    if (info.velocity) v.copy(info.velocity);
    this.ragdoll = this.sys.ragdollFromCharacter(this.char, v, { impulse: info.impulse ? info.impulse.clone().multiplyScalar(8) : null, point: info.point, owner: this, life: 0 });
    this.down = rand(2.5, 4);
    this.collider.setEnabled(false);
  }

  getUp() {
    const p = this.ragdoll.pos;
    this.sys.releaseRagdoll(this.ragdoll);
    this.ragdoll = null;
    this.collider.setEnabled(true);
    const r = this.game.world.collision.resolve(p.x, p.z, RADIUS);
    this.pos.set(r.x, 0, r.z);
    this.body.setTranslation({ x: r.x, y: 0, z: r.z }, true);
    this.char.setRagdoll?.(false);
    if (this.weapon) this.char.hold?.(this.gun);
    this.syncObj();
  }

  die(info = {}) {
    const game = this.game;
    this.dead = true;
    this.health = 0;
    this.setState('dead', 40);
    this.collider.setEnabled(false);
    this.fireFx?.stop?.();
    this.burning = 0;
    const attacker = info.attacker || this.attacker;
    if (attacker === game.player) {
      game.stats.kills++;
      game.wanted?.crime?.(this.role === 'civ' ? 'murder' : 'copKilled', this.pos.clone(), attacker, this);
    }
    if (!info.headshot) sfx(game, 'scream', this.pos, 0.8, this.look.female ? 1.25 : 0.9);
    // ragdoll: keep going the way we were moving, plus the hit
    const imp = info.impulse ? info.impulse.clone().multiplyScalar(info.kind === 'explosion' ? 9 : info.kind === 'vehicle' ? 5 : 4) : null;
    const vel = info.velocity ? info.velocity.clone() : this.vel.clone();
    if (this.ragdoll) {
      if (imp) this.ragdoll.push(imp, info.point);
      this.ragdoll.life = 0;
    } else this.ragdoll = this.sys.ragdollFromCharacter(this.char, vel, { impulse: imp, point: info.point, owner: this, life: 0 });
    // guards drop their gun
    if (this.weapon) game.weapons?.dropPickup?.(this.weapon, this.weapon === 'rifle' ? 30 : this.weapon === 'shotgun' ? 8 : 15, this.pos);
    this.bleedT = 1.5;
    game.peds?.alarm?.(this.pos, 18, 'death', attacker);
    this.sys.onDeath?.(this, attacker);
  }

  // ------------------------------------------------------------------ fear
  /** Something scary happened at `from`. near: it was aimed at us. */
  panic(from, source = null, near = false) {
    if (this.dead || this.role !== 'civ') return;
    if (this.state === 'fight' && !near) return;
    this.threat = (this.threat || new THREE.Vector3()).copy(from);
    this.fear = Math.min(1, this.fear + (near ? 1 : 0.6));
    const d = Math.hypot(from.x - this.pos.x, from.z - this.pos.z);
    if (this.state === 'flee' || this.state === 'cower' || this.state === 'phone') {
      if (this.state === 'flee') this.dur = Math.max(this.dur, this.t + 6);
      return;
    }
    const r = Math.random();
    if (!this.reported && d > 14 && r < 0.18 && source === this.game.player) {
      this.setState('phone', rand(4.5, 7));
      this.reportSource = source;
      this.reportPos = from.clone();
    } else if (d < 9 && r < 0.35) this.setState('cower', rand(4, 9));
    else this.setState('flee', rand(9, 16));
    if (Math.random() < 0.5) sfx(this.game, 'scream', this.pos, 0.7, this.look.female ? rand(1.15, 1.35) : rand(0.8, 1.0));
  }
}

export function turn(a, b, step) {
  const d = angDiff(a, b);
  if (Math.abs(d) < step) return b;
  return a + Math.sign(d) * step;
}

