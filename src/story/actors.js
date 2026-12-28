// Story people, cars and props.
//
// Actor: a fictional character on screen. Playable characters wrap game.players[i]; everyone else is
// a Ped from src/combat/ped.js (so bullets, cars, ragdolls and pickups treat them like anyone on
// campus), stepped by the story instead of src/game/peds.js, with a small brain:
//   idle    stand (optionally looping a clip: phone, foldArms, talk ...)
//   guard   idle until the player comes close, shoots, or hurts them, then attack
//   attack  close in and fight: guns from range with human error (as src/combat/cop.js), melee up close
//   flee    run from the player (chase objectives)
//   walk    follow a scripted path (cutscenes)
// Without the peds system (?core) actors are bare Characters: fine for cutscenes, nothing to shoot.
//
// StoryDriver: drives a mission car along the campus road graph to a destination (follow missions)
// or away from the player (flee), with the same pure-pursuit steering and obstacle rays as traffic.
import * as THREE from 'three';
import { Character } from '../player/character.js';
import { Ped } from '../combat/ped.js';
import { weaponModel } from '../combat/models.js';
import { DEFS } from '../combat/defs.js';
import { fireBullet } from '../combat/ballistics.js';
import { applyDamage } from '../combat/damage.js';
import { TrafficDriver } from '../vehicles/traffic.js';
import { LOOKS } from './script/index.js';

const _m = new THREE.Vector3(), _d = new THREE.Vector3(), _r = new THREE.Vector3(), _up = new THREE.Vector3(), _e = new THREE.Vector3();
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
const rand = (a, b) => a + Math.random() * (b - a);
const wrap = (a) => ((((a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
export const headingOf = (dx, dz) => Math.atan2(-dx, -dz);
// engagement ranges (m), as cop.js
const RANGE = { pistol: 26, revolver: 26, smg: 28, shotgun: 14, rifle: 55 };
const GUNS = new Set(['pistol', 'revolver', 'smg', 'shotgun', 'rifle', 'sniper']);

/** Small hand props for scenes and pickups. Items are modelled with +z forward. */
export function propMesh(kind) {
  if (kind === 'pistol' || kind === 'bat' || kind === 'smg' || kind === 'rifle' || kind === 'shotgun') return weaponModel(kind);
  const g = new THREE.Group();
  const mat = (c, r = 0.6, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  if (kind === 'phone') {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.01, 0.155), mat(0x111214, 0.3, 0.4));
    const s = new THREE.Mesh(new THREE.PlaneGeometry(0.066, 0.142), new THREE.MeshBasicMaterial({ color: 0x9fc4ff }));
    s.rotation.x = -Math.PI / 2;
    s.position.y = 0.0055;
    g.add(b, s);
  } else if (kind === 'parcel') {
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.24), mat(0xa77d4f, 0.9)));
    const tape = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.122, 0.04), mat(0xd9cfa8, 0.5));
    g.add(tape);
  } else if (kind === 'bag') {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.55, 14).rotateZ(Math.PI / 2), mat(0x1e1f24, 0.8)));
  } else if (kind === 'usb') {
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.008, 0.055), mat(0x2a6ab0, 0.4, 0.3)));
  } else {
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), mat(0x888888)));
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

export class Actor {
  /**
   * spec: { who: 'harris'|'zuri'|'player' } for a playable character, or { look: key|object } for an
   * NPC, plus brain, weapon, hp, anim, hold, name, protect, hostile.
   */
  constructor(story, spec) {
    this.story = story;
    this.game = story.game;
    this.spec = spec;
    this.ref = spec.ref || null;
    this.name = spec.name || null;
    this.brain = spec.brain || 'idle';
    this.hostile = spec.hostile ?? (spec.brain === 'attack' || spec.brain === 'guard');
    this.path = null;
    this.speedWanted = 0;
    this.anim = null;
    const g = this.game;
    if (spec.who) {
      const i = g.players.findIndex((p) => p.def.id === spec.who);
      this.player = g.players[i];
      this.kind = 'player';
      this.char = this.player.char;
      this.pos = this.player.pos;
    } else {
      const look = typeof spec.look === 'string' ? { ...(LOOKS[spec.look] || LOOKS.goon) } : { ...(spec.look || LOOKS.goon) };
      if (g.peds) {
        this.ped = new Ped(g.peds, look, 'civ');
        this.ped.storyActor = true;
        this.ped.brave = false;
        this.kind = 'ped';
        this.char = this.ped.char;
        this.pos = this.ped.pos;
        if (spec.hp) { this.ped.maxHealth = spec.hp; this.ped.health = spec.hp; }
        this.ped.runSpeed = spec.brain === 'flee' ? 5.6 : rand(4.9, 5.8);
      } else {
        this.kind = 'char';
        this.char = new Character(look);
        g.scene.add(this.char.root);
        this.pos = new THREE.Vector3();
        this.headingV = 0;
      }
    }
    this.weapon = spec.weapon || null;
    if (this.weapon) this.arm(this.weapon);
    else if (spec.hold) this.hold(spec.hold);
    this.shootCool = rand(0.6, 1.4);
    this.burst = 0;
    this.t = 0;
    this.alert = this.brain === 'attack';
  }

  get heading() {
    return this.kind === 'player' ? this.player.heading : this.kind === 'ped' ? this.ped.heading : this.headingV;
  }
  set heading(h) {
    if (this.kind === 'player') this.player.heading = h;
    else if (this.kind === 'ped') this.ped.heading = h;
    else this.headingV = h;
  }
  get dead() { return this.kind === 'ped' ? this.ped.dead : this.kind === 'player' ? this.player.dead : false; }
  get root() { return this.kind === 'player' ? this.player.obj : this.char.root; }

  place(x, z, h = this.heading, y = 0) {
    if (this.kind === 'player') {
      const p = this.player;
      if (p.vehicle) this.game.vehicles?.exit?.(p, true);
      p.place(x, z, h, y);
      return;
    }
    if (this.kind === 'ped') {
      const P = this.ped;
      if (!P.active) { P.reset(); if (this.spec.hp) { P.maxHealth = this.spec.hp; P.health = this.spec.hp; } }
      P.spawnAt(x, z, h);
      if (y) { P.pos.y = y; P.body.setTranslation({ x, y, z }, true); P.body.setNextKinematicTranslation({ x, y, z }); }
      P.syncObj();
      if (this.weapon && P.gun) P.char.hold(P.gun);
      return;
    }
    this.pos.set(x, y, z);
    this.headingV = h;
    this.sync();
  }

  sync() {
    if (this.kind === 'player') this.player.sync();
    else if (this.kind === 'ped') this.ped.syncObj();
    else { this.char.root.position.copy(this.pos); this.char.root.rotation.y = this.headingV + Math.PI; }
  }

  arm(id) {
    this.weapon = id;
    if (this.kind === 'ped' && GUNS.has(id)) { this.ped.arm(id); return; }
    this.hold(id);
  }

  hold(kind) {
    this.char.hold?.(kind ? propMesh(kind) : null);
  }

  /** Loop or play a clip ('phone', 'foldArms', 'talk', 'sit', 'kneel', 'cower', 'interact', 'nod' ...). */
  play(name, loop = null) {
    if (!name) { this.char.stop?.(0.25); this.anim = null; return; }
    if (name === 'aim') { this.aimPose = true; return; }
    const isLoop = loop ?? ['phone', 'foldArms', 'talk', 'sit', 'kneel', 'cower', 'dance', 'carry', 'torch', 'sitTalk', 'crouch', 'shake'].includes(name);
    this.anim = isLoop ? name : null;
    this.char.play?.(name, { loop: isLoop, fade: 0.3 });
  }

  /** Talk: lip sync to the voice element if the character supports it, and a conversation gesture. */
  talk(on, audioEl = null) {
    const C = this.char;
    if (on) {
      if (audioEl && C.say) C.say(audioEl)?.catch?.(() => {});
      else C.talk?.(true);
    } else C.talk?.(false);
    if (on && !this.anim && !this.path && C.state === 'loco' && Math.random() < 0.75) {
      const g = ['talkGesture1', 'talkGesture2', 'talkGesture3'].filter((k) => C.actions?.[k]);
      const clip = g.length ? g[Math.floor(Math.random() * g.length)] : 'talk';
      C.play?.(clip, { loop: true, fade: 0.35 });
      this.talking = true;
    } else if (!on && this.talking) {
      C.stop?.(0.4);
      this.talking = false;
    }
  }

  /** Walk (or run) through points [{x, z}...]. */
  walk(points, run = false) {
    this.path = points.slice();
    this.speedWanted = run ? (this.kind === 'ped' ? this.ped.runSpeed : 5.2) : 1.45;
    if (this.anim) { this.char.stop?.(0.2); this.anim = null; }
  }

  face(h, dt = 1, rate = 5) {
    const d = wrap(h - this.heading);
    this.heading += Math.abs(d) < rate * dt ? d : Math.sign(d) * rate * dt;
  }

  faceTowards(x, z, dt = 1, rate = 5) {
    this.face(headingOf(x - this.pos.x, z - this.pos.z), dt, rate);
  }

  /** Move along the path; returns the speed this frame. Cutscenes and the walk brain use it. */
  stepPath(dt) {
    if (!this.path?.length) return 0;
    const t = this.path[0];
    const dx = t.x - this.pos.x, dz = t.z - this.pos.z, d = Math.hypot(dx, dz);
    const sp = this.speedWanted;
    if (d < Math.max(0.25, sp * dt * 1.5)) {
      this.path.shift();
      if (!this.path.length) { this.path = null; return 0; }
      return sp;
    }
    const step = Math.min(d, sp * dt);
    const nx = this.pos.x + (dx / d) * step, nz = this.pos.z + (dz / d) * step;
    // indoors (interior pockets float far above campus) the campus collision grid does not apply
    const r = this.pos.y > 50 ? { x: nx, z: nz } : this.game.world.collision.resolve(nx, nz, 0.3, 0, 1.75);
    this.moveTo(r.x, r.z);
    this.face(headingOf(dx, dz), dt, 9);
    return sp;
  }

  moveTo(x, z) {
    this.pos.x = x;
    this.pos.z = z;
    if (this.kind === 'player') this.player.body.setNextKinematicTranslation({ x, y: this.pos.y, z });
    else if (this.kind === 'ped') this.ped.body.setNextKinematicTranslation({ x, y: this.pos.y, z });
  }

  /** Cutscene animation: path, then clips; speed drives the locomotion blend. */
  animateScene(dt) {
    if (this.dead || this.ped?.ragdoll) return;
    const sp = this.stepPath(dt);
    this.char.animate(dt, { speed: sp, aiming: !!this.aimPose, aimPitch: 0 });
    this.sync();
  }

  // ---------------------------------------------------------------- gameplay brains
  update(dt) {
    if (this.kind !== 'ped') return;
    const P = this.ped, g = this.game;
    if (!P.active) return;
    P.t += dt;
    this.t += dt;
    if (P.dead) {
      if (P.bleedT > 0) { P.bleedT -= dt; if (P.bleedT <= 0 && P.ragdoll) g.effects?.bloodPool?.(P.ragdoll.pos, rand(1.1, 1.7)); }
      return;
    }
    if (P.ragdoll) {
      P.down -= dt;
      if (P.down <= 0 && P.ragdoll.speed() < 0.5) P.getUp();
      return;
    }
    if (P.burning > 0) {
      P.burning -= dt;
      applyDamage(g, P, 9 * dt, { kind: 'fire', attacker: P.attacker, point: P.pos });
      if (P.dead) return;
    }
    // hurt by the player: wake up
    if (P.attacker === g.player && (this.brain === 'guard' || this.brain === 'idle') && this.hostile !== false) { this.brain = 'attack'; this.alert = true; }
    if (P.attacker === g.player && this.brain === 'idle' && this.spec.flees) this.brain = 'flee';
    const pl = g.player;
    const tgt = pl.vehicle ? pl.vehicle.pos : pl.pos;
    const dx = tgt.x - P.pos.x, dz = tgt.z - P.pos.z, d = Math.hypot(dx, dz);
    P.aiming = false;
    switch (this.brain) {
      case 'walk':
        if (!this.path) this.brain = 'idle';
        P.want.set(0, 0, 0);
        if (this.path) {
          const t = this.path[0];
          if (P.seek(t.x, t.z, this.speedWanted) < 0.5) this.path.shift();
          if (!this.path.length) this.path = null;
        }
        break;
      case 'guard':
        P.want.set(0, 0, 0);
        if (this.anim && P.anim !== this.anim) P.loop?.(this.anim);
        if (d < 16 || (g.story?.shotsAt && performance.now() - g.story.shotsAt < 1500 && d < 45)) { this.brain = 'attack'; this.alert = true; if (this.anim) { this.char.stop?.(0.2); this.anim = null; } }
        break;
      case 'flee': {
        this.fleeT = (this.fleeT || 0) - dt;
        if (!this.fleeTo || this.fleeT <= 0 || Math.hypot(this.fleeTo.x - P.pos.x, this.fleeTo.z - P.pos.z) < 3 || P.blocked > 0.6) {
          // away from the player, with some sideways wander, inside campus
          const a = Math.atan2(-dz, -dx) + rand(-0.9, 0.9);
          for (let k = 0; k < 8; k++) {
            const aa = a + (k % 2 ? 1 : -1) * k * 0.35;
            const x = P.pos.x + Math.cos(aa) * 25, z = P.pos.z + Math.sin(aa) * 25;
            if (g.world.inCampus(x, z) && !g.world.collision.inside(x, 1, z)) { this.fleeTo = { x, z }; break; }
          }
          this.fleeT = rand(2.5, 4);
        }
        if (this.fleeTo) P.seek(this.fleeTo.x, this.fleeTo.z, P.runSpeed * (d < 6 ? 1 : 0.92));
        break;
      }
      case 'attack':
        this.fight(dt, tgt, d);
        break;
      default:
        P.want.set(0, 0, 0);
        if (this.anim && P.anim !== this.anim) { P.anim = null; P.loop?.(this.anim); }
        if (d < 30 && !this.anim) P.face(tgt.x, tgt.z, dt, 2);
    }
    P.move(dt, null);
    P.syncObj();
    this.hitByCar(g, P);
    const aimPitch = P.aiming ? Math.atan2(1.2 - 1.45, Math.max(1, d)) : 0;
    P.char.animate(dt, { speed: P.speed, aiming: !!P.aiming, aimPitch });
  }

  /** Close in and fight. Guns: engage from range with imperfect aim; fists and bats: up close. */
  fight(dt, tgt, d) {
    const P = this.ped, g = this.game, pl = g.player;
    const gun = GUNS.has(this.weapon);
    this.losT = (this.losT || 0) - dt;
    if (this.losT <= 0) {
      this.losT = rand(0.2, 0.35);
      _e.set(P.pos.x, P.pos.y + 1.6, P.pos.z);
      _d.set(tgt.x - _e.x, tgt.y + 1.2 - _e.y, tgt.z - _e.z);
      const L = _d.length();
      _d.divideScalar(L || 1);
      const hit = L < 140 ? g.physics.ray(_e, _d, L, { exclude: P.collider }) : { owner: null };
      this.sees = !hit || hit.owner === pl || hit.owner === pl.vehicle || !!hit.owner?.isPed;
    }
    if (pl.dead || g.state === 'dead') { P.want.set(0, 0, 0); return; }
    if (gun) {
      const range = RANGE[this.weapon] || 26;
      this.shootCool -= dt;
      if (d > range || !this.sees) P.seek(tgt.x, tgt.z, P.runSpeed * 0.85);
      else if (d < range * 0.35) P.want.set(0, 0, 0);
      else P.seek(tgt.x, tgt.z, P.walkSpeed * 0.8); // advance while firing
      if (d < range * 1.15 && this.sees) {
        P.face(tgt.x, tgt.z, dt, 9);
        P.aiming = true;
        if (this.t > 0.8) this.shoot(tgt, d);
      }
    } else {
      // melee: run in, swing when in reach
      this.swingT = (this.swingT || 0) - dt;
      if (d > 1.3) P.seek(tgt.x, tgt.z, d > 3 ? P.runSpeed * 0.9 : 2);
      else {
        P.want.set(0, 0, 0);
        P.face(tgt.x, tgt.z, dt, 10);
        if (this.swingT <= 0 && !pl.vehicle) {
          this.swingT = rand(0.9, 1.5);
          const bat = this.weapon === 'bat';
          P.char.play?.(bat ? 'swing' : Math.random() < 0.5 ? 'jab' : 'cross', { fade: 0.08 });
          setTimeout(() => {
            if (P.dead || P.ragdoll || g.player.dead) return;
            if (Math.hypot(g.player.pos.x - P.pos.x, g.player.pos.z - P.pos.z) > 1.8) return;
            _d.set(g.player.pos.x - P.pos.x, 0.2, g.player.pos.z - P.pos.z).normalize();
            applyDamage(g, g.player, bat ? 18 : 7, { kind: 'melee', attacker: P, point: g.player.pos.clone().setY(1.3), dir: _d.clone(), impulse: _d.clone().multiplyScalar(bat ? 3 : 1.2), weapon: bat ? 'bat' : 'fists' });
            g.audio?.play?.(bat ? 'bat' : 'punch', { pos: g.player.pos, volume: 0.8 });
          }, bat ? 320 : 180);
        }
      }
    }
  }

  shoot(tgt, d) {
    if (this.shootCool > 0) return;
    const P = this.ped, g = this.game, pl = g.player;
    const def = DEFS[this.weapon] || DEFS.pistol;
    if (!this.burst) this.burst = def.auto ? Math.round(rand(3, 5)) : def.id === 'shotgun' ? 1 : Math.round(rand(2, 3));
    const muzzle = P.gun?.userData.muzzle ? P.gun.userData.muzzle.getWorldPosition(_m) : _m.set(P.pos.x, P.pos.y + 1.45, P.pos.z);
    // story thugs are worse shots than Campus Security (cop.js uses 0.026): the player is outnumbered
    const tv = pl.vehicle ? Math.abs(pl.vehicle.speed || 0) : pl.speed;
    const sigma = 0.034 * (1 + tv * 0.25) * (1 + d / 40) * (this.t < 2 ? 1.6 : 1);
    _d.set(tgt.x - muzzle.x, tgt.y + (pl.vehicle ? 0.8 : 1.15) - muzzle.y, tgt.z - muzzle.z).normalize();
    _r.set(_d.z, 0, -_d.x).normalize();
    _up.crossVectors(_r, _d);
    _d.addScaledVector(_r, gauss() * sigma).addScaledVector(_up, gauss() * sigma).normalize();
    for (let i = 0; i < (def.pellets || 1); i++) {
      const dir = _d.clone();
      if (def.pellets > 1) { dir.x += gauss() * def.spread; dir.y += gauss() * def.spread; dir.z += gauss() * def.spread; }
      fireBullet(g, { origin: muzzle, dir: dir.normalize(), def, attacker: P, exclude: P.collider, tracer: def.pellets > 1 || Math.random() < 0.35, muzzlePos: muzzle.clone() });
    }
    g.effects?.muzzleFlash?.(muzzle, _d, def.flash || 1);
    g.audio?.play?.(def.sound, { pos: muzzle, volume: 1, pitch: rand(0.95, 1.05) });
    g.peds?.alarm?.(muzzle, 60, 'shots', P);
    this.burst--;
    this.shootCool = this.burst > 0 ? Math.max(60 / def.rpm, def.auto ? 0.1 : 0.4) * rand(1, 1.4) : rand(1.1, 2.0);
    if (this.burst <= 0) this.burst = 0;
  }

  /** Run over by a car (story peds are not in peds.js's list, so check here). */
  hitByCar(g, P) {
    const v = g.player.vehicle;
    if (!v || v.heli || P.ragdoll) return;
    const sp = Math.abs(v.speed || 0);
    if (sp < 4) return;
    const dx = P.pos.x - v.pos.x, dz = P.pos.z - v.pos.z;
    const reach = (v.spec?.dims?.length || 4.4) * 0.5 + 0.5;
    if (dx * dx + dz * dz > reach * reach) return;
    const f = _d.set(-Math.sin(v.heading), 0.25, -Math.cos(v.heading));
    applyDamage(g, P, sp * 9, { kind: 'vehicle', attacker: g.player, point: P.pos.clone().setY(1), impulse: f.clone().multiplyScalar(sp * 0.6), velocity: f.clone().multiplyScalar(sp) });
  }

  dispose() {
    if (this.kind === 'ped') {
      this.ped.destroy();
      this.game.physics.colliderOwner.delete(this.ped.collider.handle);
    } else if (this.kind === 'char') this.char.root.removeFromParent();
    else {
      this.char.talk?.(false);
      if (this.anim || this.talking) this.char.stop?.(0.2);
      this.char.hold?.(null);
      this.game.weapons?.attachModel?.(true);
    }
  }
}

/** A mission car's driver: a route over the road graph to `dest`, or away from the player (flee). */
export class StoryDriver {
  constructor(story, v, { dest = null, speed = 7, flee = false, wait = 0 } = {}) {
    this.story = story;
    this.game = story.game;
    this.v = v;
    this.dest = dest;
    this.speed = speed;
    this.flee = flee;
    this.wait = wait;
    this.arrived = false;
    this.stuck = 0;
    this.reverseT = 0;
    this.route = [];
    this.plan();
  }

  /** Shortest route over the road graph (Dijkstra; a few hundred nodes) from the car to the goal. */
  plan() {
    const G = this.game.vehicles?.graph, p = this.v.pos;
    let goal = this.dest;
    if (this.flee) goal = this.fleeGoal();
    if (!goal) { this.route = []; return; }
    if (!G?.nodes?.length) { this.route = [{ x: goal.x, z: goal.z }]; return; }
    const nodes = G.nodes.filter((n) => n.next.size > 0);
    const near = (x, z) => { let b = null, bd = Infinity; for (const n of nodes) { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; b = n; } } return b; };
    const a = near(p.x, p.z), b = near(goal.x, goal.z);
    const dist = new Map([[a, 0]]), prev = new Map(), done = new Set();
    const open = [a];
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (dist.get(open[i]) < dist.get(open[bi])) bi = i;
      const n = open.splice(bi, 1)[0];
      if (n === b) break;
      if (done.has(n)) continue;
      done.add(n);
      for (const m of n.next) {
        const nd = dist.get(n) + Math.hypot(m.x - n.x, m.z - n.z);
        if (nd < (dist.get(m) ?? Infinity)) { dist.set(m, nd); prev.set(m, n); open.push(m); }
      }
    }
    const route = [];
    for (let n = b; n; n = prev.get(n)) route.unshift({ x: n.x, z: n.z });
    if (route[0] !== undefined && route.length > 1 && Math.hypot(route[0].x - p.x, route[0].z - p.z) < 6) route.shift();
    route.push({ x: goal.x, z: goal.z });
    this.route = route;
  }

  fleeGoal() {
    const G = this.game.vehicles?.graph, pl = this.game.player, p = this.v.pos;
    const pp = pl.vehicle ? pl.vehicle.pos : pl.pos;
    const cand = (G?.core || G?.nodes || []).filter((n) => {
      const dp = Math.hypot(n.x - pp.x, n.z - pp.z), dv = Math.hypot(n.x - p.x, n.z - p.z);
      return dv > 60 && dv < 260 && dp > dv * 0.9;
    });
    if (!cand.length) return null;
    const n = cand[Math.floor(Math.random() * cand.length)];
    return { x: n.x, z: n.z };
  }

  update(dt) {
    const v = this.v;
    if (v.dead || v.ai !== this) return;
    if (this.wait > 0) { this.wait -= dt; v.ctl.y = 0; v.ctl.handbrake = true; return; }
    const p = v.pos;
    while (this.route.length > 1 && Math.hypot(this.route[0].x - p.x, this.route[0].z - p.z) < 4.5) this.route.shift();
    const last = this.route[this.route.length - 1];
    if (!last || (this.route.length === 1 && Math.hypot(last.x - p.x, last.z - p.z) < 5)) {
      if (this.flee) { this.plan(); if (this.route.length) return; }
      this.arrived = true;
      v.ctl.y = Math.abs(v.speed) > 0.5 ? -0.6 : 0;
      v.ctl.x = 0;
      v.ctl.handbrake = Math.abs(v.speed) < 0.5;
      return;
    }
    // pure pursuit on a point ~look-ahead along the route
    const speed = Math.abs(v.speed);
    const tgt = this.route[0];
    let tx = tgt.x, tz = tgt.z;
    if (this.route.length > 1 && Math.hypot(tgt.x - p.x, tgt.z - p.z) < 3 + speed * 0.6) { tx = this.route[1].x; tz = this.route[1].z; }
    const h = v.heading;
    const fx = -Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
    const ex = tx - p.x, ez = tz - p.z;
    const lx = ex * rx + ez * rz, lz = ex * fx + ez * fz;
    const curv = (2 * lx) / Math.max(1, lx * lx + lz * lz);
    const steer = Math.atan((v.WB || 2.6) * curv) / (v.lock || 0.6);
    let vt = this.speed;
    // slow for the corner at the next node
    if (this.route.length > 1) {
      const a = Math.atan2(this.route[1].x - tgt.x, this.route[1].z - tgt.z) - Math.atan2(tgt.x - p.x, tgt.z - p.z);
      const turn = Math.abs(wrap(a));
      const dd = Math.hypot(tgt.x - p.x, tgt.z - p.z);
      if (turn > 0.35) vt = Math.min(vt, Math.sqrt((this.flee ? 3.2 : 2.2) * Math.max(3, 7 / Math.tan(turn / 2)) + 2 * 2.5 * dd));
    }
    if (lz < 0) vt = Math.min(vt, 3);
    // obstacles (the same rays as traffic)
    if (!this.flee || speed < 6) {
      const look = 3 + speed * 1.1 + (speed * speed) / 7;
      const hit = TrafficDriver.prototype.probe.call(this, this.game.vehicles, look, steer);
      if (hit < Infinity) vt = Math.min(vt, Math.max(0, (hit - 2.5) * 0.8));
    }
    if (this.reverseT > 0) {
      this.reverseT -= dt;
      v.ctl.y = -0.6;
      v.ctl.x = -Math.sign(steer || 1);
      v.ctl.handbrake = false;
      return;
    }
    if (vt > 1 && speed < 0.4) this.stuck += dt; else this.stuck = 0;
    if (this.stuck > 3) { this.reverseT = 1.6; this.stuck = 0; }
    const err = vt - v.speed;
    let y = err > -0.3 ? Math.max(0, Math.min(1, 0.25 + err * 0.5)) : 0;
    if (err < -0.8) y = -Math.min(1, -err * 0.35);
    if (v.gear < 0) y = Math.abs(y);
    v.ctl.y = y;
    v.ctl.x = Math.max(-1, Math.min(1, steer));
    v.ctl.handbrake = false;
  }
}
