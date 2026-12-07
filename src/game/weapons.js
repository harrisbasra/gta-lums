// The player's weapons: inventory and ammo, selecting, aiming (over the shoulder, scoped for the
// sniper), firing with real ballistics (combat/ballistics.js), recoil and spread, melee swings,
// grenades / molotovs with a cooked fuse and an arc preview, the RPG, reloads, and the pickups
// around campus. Guards use the same defs and ballistics through combat/.
//
// API: defs, list, inventory ({id: {clip, ammo}}), current (id), select(id), give(id, ammo),
// has(id), reset(), aiming, twoHanded, scoped, reticle {visible, hit, spread (px), scoped, zoom},
// pickups (list for the minimap), dropPickup(id, ammo, pos), next(dir).
import * as THREE from 'three';
import { WEAPONS, DEFS, ORDER, interval } from '../combat/defs.js';
import { weaponModel } from '../combat/models.js';
import { fireBullet } from '../combat/ballistics.js';
import { Projectiles, throwArc } from '../combat/projectiles.js';
import { Pickups } from '../combat/pickups.js';
import { applyDamage } from '../combat/damage.js';
import { F } from '../combat/particles.js';
import { gauss, rand, sfx, ownerKind, clamp } from '../combat/util.js';

const ARC_N = 64;
const BASE_FOV = 48; // the follow camera's aim fov
const DIGITS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'];
const SLOT = { melee: 1, pistols: 2, smgs: 3, rifles: 4, shotguns: 5, snipers: 6, heavy: 7, throwables: 8 };

export default class Weapons {
  constructor(game) {
    this.game = game;
    this.defs = DEFS;
    this.list = WEAPONS;
    this.inventory = {};
    this.current = 'fists';
    this.aiming = false;
    this.twoHanded = false;
    this.scoped = false;
    this.zoom = 6;
    this.reticle = { visible: false, hit: false, spread: 0, scoped: false, zoom: 1 };
    this.cool = 0; // s until the next shot
    this.reloading = 0;
    this.bloom = 0; // extra spread from recent shots (rad)
    this.hipT = 0; // keeps the gun up briefly after hip fire
    this.hitT = 0;
    this.swing = null; // melee swing in progress
    this.cook = -1; // grenade cook time (s), -1 = not cooking
    this.shotCount = 0;
    this.recoil = { pitch: 0, yaw: 0 }; // pending recoil to apply over a few frames
    this.sway = { x: 0, y: 0 };
    this.model = null;
    this.holder = null;
    this.kick = 0; // visual kick of the held model
    this._v = new THREE.Vector3();
    this._d = new THREE.Vector3();
    this._o = new THREE.Vector3();
    this._t = new THREE.Vector3();
    this._r = new THREE.Vector3();
    this._u = new THREE.Vector3();
    this._up2 = new THREE.Vector3();
  }

  get def() { return DEFS[this.current]; }
  get pickups() { return this.pickupSys?.list || []; }

  init(game) {
    this.projectiles = new Projectiles(game);
    this.pickupSys = new Pickups(game);
    this.pickupSys.build();
    // starting kit: fists, a cricket bat and a pistol with 60 rounds
    this.reset();
    // arc preview for throwables
    const g = new THREE.BufferGeometry();
    this.arcPos = new Float32Array(ARC_N * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.arcPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.arc = new THREE.Line(g, new THREE.LineDashedMaterial({ color: 0xffe9a8, dashSize: 0.25, gapSize: 0.18, transparent: true, opacity: 0.85, depthTest: false }));
    this.arc.frustumCulled = false;
    this.arc.visible = false;
    this.arc.renderOrder = 20;
    game.scene.add(this.arc);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.45, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd070, transparent: true, opacity: 0.7, depthTest: false }));
    ring.visible = false;
    ring.renderOrder = 20;
    game.scene.add(ring);
    this.arcRing = ring;
    this.buildScope();
    this.wrapCamera(game);
  }

  // ------------------------------------------------------------------ inventory
  reset() {
    this.inventory = { fists: { clip: 0, ammo: 0 } };
    this.give('bat', 0, false);
    this.give('pistol', 60, false);
    this.select('pistol');
  }
  has(id) { return !!this.inventory[id]; }

  /** Add a weapon and/or ammo. Returns true if anything changed. */
  give(id, ammo = null, announce = true) {
    const d = DEFS[id];
    if (!d) return false;
    const n = ammo ?? d.start ?? 0;
    const inv = this.inventory[id];
    if (!inv) {
      const clip = d.mag ? Math.min(d.mag, n) : 0;
      this.inventory[id] = d.kind === 'throw' ? { clip: 0, ammo: Math.min(d.max, n) } : { clip, ammo: Math.min(d.max ?? 0, n - clip) };
      if (announce) {
        this.game.hudApi?.feed?.(`Picked up ${d.name}`);
        // like GTA: switch to a new gun unless something is in progress
        if (!this.aiming && d.kind !== 'melee') this.select(id);
      }
      return true;
    }
    const before = inv.ammo;
    inv.ammo = Math.min(d.max ?? 0, inv.ammo + n);
    if (announce && inv.ammo > before) this.game.hudApi?.feed?.(`${d.name} ammo +${inv.ammo - before}`);
    return inv.ammo > before || d.kind === 'melee';
  }

  select(id) {
    if (!this.inventory[id]) return false;
    if (this.current === id && this.model) return true;
    this.current = id;
    this.cool = 0.25; // time to bring it up
    this.reloading = 0;
    this.cook = -1;
    this.swing = null;
    this.scoped = false;
    this.attachModel(true);
    return true;
  }

  /** Cycle to the next (dir 1) or previous (-1) owned weapon. */
  next(dir = 1) {
    const owned = ORDER.filter((id) => this.inventory[id] && (DEFS[id].kind === 'melee' || this.inventory[id].clip + this.inventory[id].ammo > 0 || id === 'fists'));
    if (!owned.length) return;
    const i = owned.indexOf(this.current);
    this.select(owned[(i + dir + owned.length) % owned.length]);
  }

  attachModel(force = false) {
    const p = this.game.player;
    const char = p.vehicle || p.dead ? null : p.char;
    if (!force && this.holder === char && (this.model?.userData.id ?? 'fists') === this.current) return;
    if (this.holder) this.holder.hold(null);
    this.model = weaponModel(this.current);
    this.holder = char;
    if (char) char.hold(this.model);
  }

  dropPickup(id, ammo, pos) {
    return this.pickupSys?.add(id, ammo, new THREE.Vector3(pos.x, Math.max(0, pos.y), pos.z), { life: 45 });
  }

  takePickup(p) {
    const pl = this.game.player;
    if (p.what === 'health') {
      if (pl.health >= 100) return false;
      pl.health = Math.min(100, pl.health + 60);
      this.game.hudApi?.feed?.('Health');
      return true;
    }
    if (p.what === 'armour') {
      if (pl.armour >= 100) return false;
      pl.armour = 100;
      this.game.hudApi?.feed?.('Body armour');
      return true;
    }
    const d = DEFS[p.what];
    if (!d) return false;
    const inv = this.inventory[p.what];
    if (inv && d.kind !== 'melee' && inv.ammo >= d.max) return false;
    if (inv && d.kind === 'melee') return false;
    this.give(p.what, p.ammo);
    return true;
  }

  // ------------------------------------------------------------------ frame
  update(dt, game) {
    const p = game.player, input = game.input;
    this.projectiles.update(dt);
    this.pickupSys.update(dt, (pk) => this.takePickup(pk));
    this.hitT = Math.max(0, this.hitT - dt);
    this.cool = Math.max(0, this.cool - dt);
    this.hipT = Math.max(0, this.hipT - dt);
    this.bloom = Math.max(0, this.bloom - dt * (this.def.auto ? 0.12 : 0.18));
    this.kick = Math.max(0, this.kick - dt * 10);
    this.attachModel();

    const d = this.def;
    const canAct = game.state === 'play' && !p.vehicle && !p.dead && p.health > 0;
    // selection: number keys by category, mouse wheel cycles (zooms when scoped)
    if (canAct) {
      for (let i = 0; i < DIGITS.length; i++) {
        if (!input.pressed.has(DIGITS[i])) continue;
        const inSlot = ORDER.filter((id) => SLOT[DEFS[id].category] === i + 1 && this.inventory[id]);
        if (inSlot.length) {
          const j = inSlot.indexOf(this.current);
          this.select(inSlot[(j + 1) % inSlot.length]);
        }
      }
      if (input.mouse.wheel && !this.scoped) this.next(input.mouse.wheel > 0 ? 1 : -1);
    }
    const ranged = d.kind === 'gun' || d.kind === 'launcher';
    this.aiming = canAct && (((ranged || d.kind === 'throw') && input.aim()) || (ranged && this.hipT > 0));
    this.twoHanded = !!d.twoHanded && this.aiming;
    const wantScope = canAct && d.id === 'sniper' && input.aim() && this.reloading <= 0;
    if (wantScope && this.scoped && input.mouse.wheel) this.zoom = clamp(this.zoom - input.mouse.wheel * 1.5, d.zoom[0], d.zoom[1]);
    this.scoped = wantScope;
    this.scopeEl.style.display = this.scoped ? 'block' : 'none';

    if (!canAct) {
      this.cook = -1;
      this.arc.visible = this.arcRing.visible = false;
      this.reticle.visible = false;
      this.reticle.hit = false;
      return;
    }

    // reloading
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) this.finishReload();
    }
    const inv = this.inventory[this.current];
    if (ranged && input.hit('reload') && inv.clip < d.mag && inv.ammo > 0 && this.reloading <= 0) this.startReload();

    // melee
    if (d.kind === 'melee') this.updateMelee(dt, game);
    else if (d.kind === 'throw') this.updateThrow(dt, game);
    else if (this.reloading <= 0 && this.cool <= 0) {
      const trigger = d.auto ? input.fire() : input.mouse.leftPressed || (input.fire() && !this.lastFire);
      if (trigger) {
        if (inv.clip > 0) this.shoot(game);
        else if (inv.ammo > 0) this.startReload();
        else if (input.mouse.leftPressed) { sfx(game, 'empty', p.pos, 0.8); this.cool = 0.25; }
      }
    }
    // empty magazine: reload on its own once the last shot has cycled
    if (ranged && inv.clip === 0 && inv.ammo > 0 && this.reloading <= 0 && this.cool <= 0) this.startReload();
    // shotgun shells can be interrupted by firing
    if (d.perShell && this.reloading > 0 && input.mouse.leftPressed && inv.clip > 0) this.reloading = 0;
    this.lastFire = input.fire();

    // scope sway: a resting heart and breathing move the reticle (~1-2 mrad at the shoulder);
    // sprint key = hold breath, steadier for a few seconds
    if (this.scoped) {
      const t = performance.now() / 1000;
      this.breath = clamp((this.breath ?? 1) + (input.is('sprint') ? -dt / 4 : dt / 6), 0, 1);
      const amp = (input.is('sprint') && this.breath > 0 ? 0.15 : 1) * 0.0022 * (1 + p.speed);
      const sx = Math.sin(t * 0.9) * amp + Math.sin(t * 2.3) * amp * 0.35, sy = Math.sin(t * 1.3 + 1) * amp * 0.8;
      game.cam.yaw += sx - this.sway.x;
      game.cam.pitch += sy - this.sway.y;
      this.sway.x = sx;
      this.sway.y = sy;
    } else this.sway.x = this.sway.y = 0;

    // recoil: kicks spread over ~60 ms, then half of it settles back (muscle recovery)
    if (this.recoil.pitch || this.recoil.yaw) {
      const k = Math.min(1, dt * 18);
      const dp = this.recoil.pitch * k, dy = this.recoil.yaw * k;
      game.cam.pitch = clamp(game.cam.pitch + dp, -1.2, 0.9);
      game.cam.yaw += dy;
      this.recoil.pitch -= dp;
      this.recoil.yaw -= dy;
      if (Math.abs(this.recoil.pitch) < 1e-5) this.recoil.pitch = 0;
      if (Math.abs(this.recoil.yaw) < 1e-5) this.recoil.yaw = 0;
      this.settle = (this.settle || 0) + dp * 0.5;
    } else if (this.settle > 0) {
      const back = Math.min(this.settle, dt * 0.25);
      game.cam.pitch -= back;
      this.settle -= back;
    }

    // reticle for the HUD: spread as a pixel radius at screen centre
    const spread = this.currentSpread(p);
    const fov = THREE.MathUtils.degToRad(game.camera.fov);
    this.reticle.visible = (this.aiming || d.kind === 'throw') && !this.scoped && d.kind !== 'melee';
    this.reticle.hit = this.hitT > 0;
    this.reticle.spread = Math.min(40, (Math.tan(spread) / Math.tan(fov / 2)) * (innerHeight / 2));
    this.reticle.scoped = this.scoped;
    this.reticle.zoom = this.scoped ? this.zoom : 1;
  }

  lateUpdate(dt) {
    // visual kick of the held model (slide back and muzzle climb), in its own +z-forward frame
    if (this.model) {
      const rx0 = this.model.userData.rx0 || 0;
      this.model.position.z = -this.kick * 0.06;
      this.model.rotation.x = rx0 - this.kick * 0.25;
      // swing the melee weapon by rotating the held item if the character has no swing clip
      if (this.swing && !this.swing.clip) {
        const t = this.swing.t / this.def.swing;
        this.model.rotation.x = rx0 - Math.sin(Math.min(1, t) * Math.PI) * 1.6;
      }
    }
  }

  currentSpread(p) {
    const d = this.def;
    if (d.kind !== 'gun') return 0.02;
    const base = this.scoped ? d.aimSpread : this.aiming && this.hipT <= 0 ? d.aimSpread : d.spread;
    // moving and jumping open the cone (a walking shooter is ~3x worse, sprinting much more)
    const move = 1 + p.speed * 0.35 + (p.grounded ? 0 : 2);
    return base * move + this.bloom;
  }

  /** Point the camera is looking at (first thing hit along the centre ray). */
  aimPoint(game, out) {
    const cam = game.camera;
    cam.getWorldDirection(this._d);
    // start past the player so the ray does not hit things between camera and shoulder
    const skip = this.scoped ? 0.3 : game.cam.curDist + 0.3;
    this._o.copy(cam.position).addScaledVector(this._d, skip);
    const hit = game.physics.ray(this._o, this._d, 1500, { exclude: game.player.collider });
    if (hit) return out.copy(hit.point);
    return out.copy(this._o).addScaledVector(this._d, 1500);
  }

  muzzlePos(out) {
    const m = this.model?.userData.muzzle;
    if (m) return m.getWorldPosition(out);
    const p = this.game.player;
    return out.set(p.pos.x, p.pos.y + 1.45, p.pos.z);
  }

  shoot(game) {
    const d = this.def, p = game.player, inv = this.inventory[this.current];
    inv.clip--;
    this.cool = interval(d);
    if (!this.aiming || !game.input.aim()) this.hipT = 0.8;
    this.shotCount++;
    game.stats.shots++;
    p.char.updateMatrixWorld?.(true);
    const muzzle = this.muzzlePos(this._v);
    const target = this.aimPoint(game, this._t);
    // in scope the bullet leaves from the eye line (the scope sits ~5 cm over the bore)
    const origin = this.scoped ? this._o.copy(game.camera.position) : this._o.copy(muzzle);
    if (!this.scoped) {
      // if the muzzle is inside a wall (hugging it), shoot from the chest instead
      this._u.set(p.pos.x, p.pos.y + 1.4, p.pos.z);
      this._r.subVectors(origin, this._u);
      const L = this._r.length();
      if (L > 0.01 && game.physics.ray(this._u, this._r.divideScalar(L), L, { exclude: p.collider })) origin.copy(this._u);
    }
    const dir = this._d.subVectors(target, origin).normalize();
    if (d.kind === 'launcher') {
      this.fireRocket(game, origin, dir, muzzle);
    } else {
      const spread = this.currentSpread(p);
      let anyHit = false;
      for (let i = 0; i < d.pellets; i++) {
        const pd = this._r.copy(dir);
        // random point in the cone: perpendicular offsets scaled by the spread angle
        this._u.set(dir.z, 0, -dir.x).normalize();
        const up = this._up2.crossVectors(this._u, dir);
        const a = gauss() * spread, b = gauss() * spread;
        pd.addScaledVector(this._u, a).addScaledVector(up, b).normalize();
        const tracer = d.tracerEvery ? this.shotCount % d.tracerEvery === 0 : Math.random() < 0.3;
        const res = fireBullet(game, { origin, dir: pd.clone(), def: d, attacker: p, exclude: p.collider, tracer: tracer || d.pellets > 1, muzzlePos: muzzle.clone() });
        if (res?.owner && ['ped', 'vehicle', 'player', 'ragdoll'].includes(ownerKind(res.owner))) anyHit = true;
      }
      if (anyHit) { game.stats.hits++; this.hitT = 0.15; }
    }
    // effects, sound, recoil
    game.effects?.muzzleFlash(muzzle, dir, d.flash || 1);
    this.ejectShell(game, muzzle, d);
    sfx(game, d.sound, muzzle, 1, rand(0.96, 1.04));
    this.bloom = Math.min(0.08, this.bloom + d.recoil * (d.auto ? 0.35 : 0.25));
    const kick = d.recoil * (this.aiming && game.input.aim() ? 0.8 : 1) * (p.char.aim > 0.5 && d.twoHanded ? 0.8 : 1);
    this.recoil.pitch += kick * rand(0.8, 1.2);
    this.recoil.yaw += kick * gauss() * 0.4;
    this.kick = 1;
    game.cam.shake = Math.max(game.cam.shake, d.recoil * (d.kind === 'launcher' ? 6 : 1.4));
    // the shot is heard (peds panic) and seen (wanted)
    game.peds?.alarm?.(muzzle, d.id === 'pistol' || d.id === 'smg' ? 80 : 130, 'shots', p);
    game.wanted?.crime?.('shots', p.pos.clone(), p);
    if (d.id === 'sniper' && inv.clip > 0) this.cool = Math.max(this.cool, 1.2); // working the bolt
  }

  fireRocket(game, origin, dir, muzzle) {
    const d = this.def, p = game.player;
    const start = muzzle.clone().addScaledVector(dir, 0.3);
    this.projectiles.rocket(start, dir.clone(), d, p, p.collider);
    // backblast: a cone of hot gas ~30 m behind the RPG-7 (danger zone in the manual), lethal close up
    const back = this._u.copy(dir).negate();
    const fx = game.effects;
    if (fx) {
      const bp = muzzle.clone().addScaledVector(back, 1.1);
      fx.burst(fx.alpha, bp, back, 22, 0.35, 9, { life: 2.2, size: 0.4, size1: 2.4, frame: F.SMOKE, r: 0.85, g: 0.83, b: 0.8, a: 0.5, drag: 2.5, grav: -0.2, fadeIn: 0.05 });
      fx.burst(fx.add, bp, back, 10, 0.25, 12, { life: 0.12, size: 0.5, size1: 1.2, frame: F.FLAME, r: 1, g: 0.7, b: 0.35, a: 1.3, drag: 4 });
      fx.smoke(muzzle, 3);
    }
    const phys = game.physics;
    const shape = new phys.R.Ball(3);
    const c = muzzle.clone().addScaledVector(back, 2.5);
    const seen = new Set();
    phys.world.intersectionsWithShape(c, { x: 0, y: 0, z: 0, w: 1 }, shape, (col) => {
      const o = phys.colliderOwner.get(col.handle);
      if (o && o !== p && !seen.has(o)) {
        seen.add(o);
        applyDamage(game, o, 45, { point: c, dir: back.clone(), impulse: back.clone().multiplyScalar(5), attacker: p, weapon: 'rpg', kind: 'explosion' });
      }
      return true;
    });
    // the warhead has left the tube (the last three parts before the muzzle marker)
    this.model?.children?.slice(-4, -1).forEach((m) => (m.visible = false));
  }

  ejectShell(game, muzzle, d) {
    if (!d.shell || !game.effects) return;
    const yaw = game.cam.yaw;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw); // right of the shooter
    const col = d.shell === 'shell' ? [0.75, 0.12, 0.1] : [0.85, 0.65, 0.25];
    game.effects.alpha.spawn({ x: muzzle.x - Math.sin(yaw) * -0.25, y: muzzle.y + 0.02, z: muzzle.z - Math.cos(yaw) * -0.25, vx: rx * rand(2, 3), vy: rand(1.5, 2.5), vz: rz * rand(2, 3), life: 1.1, size: d.shell === 'small' ? 0.018 : 0.03, frame: F.CHUNK, r: col[0], g: col[1], b: col[2], a: 1, grav: 9.81, spin: 25 });
  }

  startReload() {
    const d = this.def, inv = this.inventory[this.current];
    if (!d.mag || inv.ammo <= 0 || inv.clip >= d.mag) return;
    this.reloading = d.perShell || d.reload;
    this.hipT = 0;
    sfx(this.game, 'reload', this.game.player.pos, 0.8);
    const p = this.game.player;
    if (p.speed < 0.4 && !d.perShell) p.char.play?.('reload');
  }

  finishReload() {
    const d = this.def, inv = this.inventory[this.current];
    if (d.perShell) {
      // one shell at a time
      if (inv.ammo > 0 && inv.clip < d.mag) { inv.clip++; inv.ammo--; }
      if (inv.ammo > 0 && inv.clip < d.mag) { this.reloading = d.perShell; sfx(this.game, 'reload', this.game.player.pos, 0.5, 1.2); }
      return;
    }
    const n = Math.min(d.mag - inv.clip, inv.ammo);
    inv.clip += n;
    inv.ammo -= n;
    if (d.kind === 'launcher' && this.model) for (const m of this.model.children) m.visible = true;
  }

  // ------------------------------------------------------------------ melee
  updateMelee(dt, game) {
    const d = this.def, p = game.player, input = game.input;
    if (!this.swing && input.mouse.leftPressed && this.cool <= 0) {
      const clip = d.clips[this.swingN = ((this.swingN || 0) + 1) % d.clips.length];
      const a = p.char.play?.(clip);
      this.swing = { t: 0, done: false, clip: !!a };
      p.heading = game.cam.yaw; // swing where the camera looks
      this.cool = d.swing;
    }
    if (!this.swing) return;
    this.swing.t += dt;
    if (!this.swing.done && this.swing.t >= d.hitAt) {
      this.swing.done = true;
      this.meleeHit(game);
    }
    if (this.swing.t >= d.swing) this.swing = null;
  }

  meleeHit(game) {
    const d = this.def, p = game.player, phys = game.physics;
    const fx = -Math.sin(p.heading), fz = -Math.cos(p.heading);
    const c = { x: p.pos.x + fx * d.reach * 0.65, y: p.pos.y + 1.15, z: p.pos.z + fz * d.reach * 0.65 };
    const shape = new phys.R.Ball(d.reach * 0.5);
    const seen = new Set();
    phys.world.intersectionsWithShape(c, { x: 0, y: 0, z: 0, w: 1 }, shape, (col) => {
      const o = phys.colliderOwner.get(col.handle);
      if (o && o !== p) seen.add(o);
      return true;
    }, undefined, undefined, p.collider);
    let hit = false;
    const pt = new THREE.Vector3(c.x, c.y, c.z);
    for (const o of seen) {
      const k = ownerKind(o);
      const imp = new THREE.Vector3(fx, 0.25, fz).multiplyScalar(d.knock);
      applyDamage(game, o, d.damage * rand(0.85, 1.15), { point: pt.clone(), dir: new THREE.Vector3(fx, 0, fz), impulse: imp, attacker: p, weapon: d.id, kind: 'melee' });
      hit = true;
      if (k === 'ped' || k === 'player') {
        game.wanted?.crime?.('assault', p.pos.clone(), p);
        if (d.id !== 'fists') game.effects?.blood(pt, imp);
      } else if (k === 'vehicle') game.effects?.impact(pt, new THREE.Vector3(-fx, 0, -fz), 'metal', { decal: false });
    }
    // swung into a wall?
    if (!hit) {
      const h = phys.ray({ x: p.pos.x, y: p.pos.y + 1.2, z: p.pos.z }, { x: fx, y: 0, z: fz }, d.reach, { exclude: p.collider });
      if (h) {
        hit = true;
        game.effects?.impact(h.point, h.normal, game.effects.surfaces.classify(h), { decal: false });
      }
    }
    if (hit) {
      sfx(game, d.sound, pt, 1, rand(0.9, 1.1));
      game.stats.hits++;
      this.hitT = 0.12;
      game.cam.shake = Math.max(game.cam.shake, d.id === 'fists' ? 0.04 : 0.1);
    } else sfx(game, 'swing', pt, 0.5);
  }

  // ------------------------------------------------------------------ throwables
  updateThrow(dt, game) {
    const d = this.def, p = game.player, input = game.input, inv = this.inventory[this.current];
    const has = inv.ammo > 0;
    if (this.model) this.model.visible = has && this.cool <= 0;
    // throw velocity: camera direction lifted ~12 degrees, plus the thrower's own velocity
    const cam = game.camera;
    cam.getWorldDirection(this._d);
    this._d.y += 0.22;
    this._d.normalize();
    const speed = d.throwSpeed * (this.aiming ? 1 : 0.85);
    const vel = this._r.copy(this._d).multiplyScalar(speed).add(this._u.set(p.vel.x, 0, p.vel.z));
    const hand = this._o.set(p.pos.x - Math.sin(p.heading) * 0.35 + Math.cos(p.heading) * 0.25, p.pos.y + 1.7, p.pos.z - Math.cos(p.heading) * 0.35 - Math.sin(p.heading) * 0.25);
    // arc preview while aiming
    const show = this.aiming && has && this.cool <= 0;
    this.arc.visible = this.arcRing.visible = show;
    if (show) {
      const n = throwArc(game.physics, hand, vel, this.arcPos, ARC_N, p.collider);
      for (let i = n; i < ARC_N; i++) { this.arcPos[i * 3] = this.arcPos[(n - 1) * 3]; this.arcPos[i * 3 + 1] = this.arcPos[(n - 1) * 3 + 1]; this.arcPos[i * 3 + 2] = this.arcPos[(n - 1) * 3 + 2]; }
      this.arc.geometry.attributes.position.needsUpdate = true;
      this.arc.geometry.setDrawRange(0, n);
      this.arc.computeLineDistances();
      this.arcRing.position.set(this.arcPos[(n - 1) * 3], this.arcPos[(n - 1) * 3 + 1] + 0.05, this.arcPos[(n - 1) * 3 + 2]);
    }
    if (!has || this.cool > 0) return;
    // grenade: holding fire = pin out, fuse burning (cooking); release to throw
    if (input.fire() && this.cook < 0) {
      this.cook = 0;
      if (d.id === 'grenade') sfx(game, 'pin', p.pos, 0.7);
    }
    if (this.cook >= 0) {
      this.cook += dt;
      if (d.fuse && this.cook >= d.fuse) {
        // held it too long
        inv.ammo--;
        this.cook = -1;
        game.effects?.explosion(hand.clone(), d.power, { attacker: p, weapon: d.id });
        game.wanted?.crime?.('explosion', p.pos.clone(), p);
        return;
      }
      if (!input.fire()) {
        p.heading = game.cam.yaw;
        p.char.play?.('swing');
        this.projectiles.throwable(hand.clone(), vel.clone(), d, p, d.fuse ? this.cook : 0);
        inv.ammo--;
        this.cook = -1;
        this.cool = 0.7;
        game.stats.shots++;
        if (inv.ammo <= 0) setTimeout(() => this.current === d.id && this.next(-1), 700);
      }
    }
  }

  // ------------------------------------------------------------------ scope
  buildScope() {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;pointer-events:none;display:none;z-index:5;' +
      'background:radial-gradient(circle at 50% 50%, transparent 0, transparent 34vmin, rgba(0,0,0,.6) 35vmin, #000 36vmin);';
    // reticle: fine duplex crosshair with mil dots (1 mil apart at the lowest power is drawn as fixed spacing)
    el.innerHTML = `<svg viewBox="-100 -100 200 200" style="position:absolute;left:50%;top:50%;width:72vmin;height:72vmin;transform:translate(-50%,-50%)">
      <g stroke="#000" fill="none">
        <line x1="-100" y1="0" x2="-14" y2="0" stroke-width="2.2"/><line x1="14" y1="0" x2="100" y2="0" stroke-width="2.2"/>
        <line x1="0" y1="-100" x2="0" y2="-14" stroke-width="2.2"/><line x1="0" y1="14" x2="0" y2="100" stroke-width="2.2"/>
        <line x1="-14" y1="0" x2="14" y2="0" stroke-width="0.5"/><line x1="0" y1="-14" x2="0" y2="14" stroke-width="0.5"/>
      </g>
      <g fill="#000">${[-12, -8, -4, 4, 8, 12].map((v) => `<circle cx="${v}" cy="0" r="0.8"/><circle cx="0" cy="${v}" r="0.8"/>`).join('')}</g>
    </svg>`;
    document.body.appendChild(el);
    this.scopeEl = el;
  }

  /**
   * Scoped view without touching camera.js: after the follow camera positions itself, move the
   * camera to the shooter's eye and narrow the field of view (fov = 2 atan(tan(base/2) / zoom)).
   */
  wrapCamera(game) {
    const cam = game.cam;
    const orig = cam.update.bind(cam);
    const fwd = new THREE.Vector3();
    cam.update = (dt, target, mode, heading, speed) => {
      const r = orig(dt, target, mode, heading, speed);
      const p = game.player;
      const scoped = this.scoped && mode === 'aim' && !p.vehicle;
      if (scoped !== !!this.wasScoped) p.obj.visible = !scoped; // only on change: vehicles may hide the player too
      if (scoped) {
        fwd.set(-Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), -Math.cos(cam.yaw) * Math.cos(cam.pitch));
        game.camera.position.set(p.pos.x, p.pos.y + 1.62, p.pos.z).addScaledVector(fwd, 0.15);
        game.camera.lookAt(game.camera.position.x + fwd.x, game.camera.position.y + fwd.y, game.camera.position.z + fwd.z);
        game.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2)) / this.zoom));
        game.camera.updateProjectionMatrix();
        this.wasScoped = true;
      } else if (this.wasScoped) {
        game.camera.fov = BASE_FOV;
        game.camera.updateProjectionMatrix();
        this.wasScoped = false;
      }
      return r;
    };
  }
}
