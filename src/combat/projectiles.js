// Things that fly: RPG rockets (integrated here, ray-tested each frame because they move ~5 m per
// frame), and grenades / molotovs as Rapier dynamic bodies that bounce off the real world.
import * as THREE from 'three';
import { rocketModel, weaponModel } from './models.js';
import { G, groups } from '../core/physics.js';
import { applyDamage } from './damage.js';
import { rand, sfx } from './util.js';
import { F } from './particles.js';

const GRAV = 9.81;
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _z = new THREE.Vector3(0, 0, 1);

export class Projectiles {
  constructor(game) {
    this.game = game;
    this.list = [];
  }

  /** RPG rocket from pos along dir. def: the rpg def. */
  rocket(pos, dir, def, attacker, exclude) {
    const game = this.game;
    const mesh = rocketModel();
    mesh.position.copy(pos);
    game.scene.add(mesh);
    const r = {
      type: 'rocket', mesh, pos: pos.clone(), vel: dir.clone().normalize().multiplyScalar(def.muzzle), t: 0, dist: 0, def, attacker, exclude,
      light: game.effects?.light?.(pos, [1, 0.7, 0.4], 60, 14, 5, { prio: 3 }),
    };
    this.list.push(r);
    return r;
  }

  /** Throw a grenade or molotov. cook: seconds already burnt off the fuse. */
  throwable(pos, vel, def, attacker, cook = 0) {
    const game = this.game, phys = game.physics, R = phys.R;
    const body = phys.world.createRigidBody(
      R.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setLinvel(vel.x, vel.y, vel.z)
        .setAngvel({ x: rand(-8, 8), y: rand(-8, 8), z: rand(-8, 8) }).setCcdEnabled(true).setAngularDamping(0.8).setLinearDamping(0.02),
    );
    const vol = (4 / 3) * Math.PI * def.radius ** 3;
    phys.world.createCollider(
      R.ColliderDesc.ball(def.radius).setDensity(def.mass / vol).setRestitution(def.id === 'grenade' ? 0.35 : 0.1).setFriction(0.7)
        .setCollisionGroups(groups(G.PROP, G.STATIC | G.VEHICLE | G.PROP | G.RAGDOLL | G.CHAR)),
      body,
    );
    const mesh = weaponModel(def.id);
    game.scene.add(mesh);
    const p = { type: def.id, body, mesh, def, attacker, fuse: def.fuse - cook, t: 0, lastVel: vel.clone() };
    this.list.push(p);
    return p;
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.t += dt;
      const done = p.type === 'rocket' ? this.stepRocket(p, dt) : this.stepThrown(p, dt);
      if (done) {
        this.game.scene.remove(p.mesh);
        if (p.body) this.game.physics.world.removeRigidBody(p.body);
        if (p.light) p.light.userData.dur = 0;
        this.list.splice(i, 1);
      }
    }
  }

  stepRocket(r, dt) {
    const game = this.game, fx = game.effects;
    const def = r.def;
    const speed = r.vel.length();
    // sustainer: ignites ~11 m out, burns to ~295 m/s (about 0.4 s at ~450 m/s^2)
    const burning = r.dist > 11 && speed < def.boost && r.t < 1.2;
    if (burning) r.vel.addScaledVector(_d.copy(r.vel).normalize(), 450 * dt);
    r.vel.y -= GRAV * dt;
    const step = r.vel.length() * dt;
    _d.copy(r.vel).normalize();
    const hit = game.physics.ray(r.pos, _d, step + 0.1, { exclude: r.exclude });
    // smoke trail: dense puffs along the path, flame at the motor while it burns
    if (fx) {
      const n = Math.ceil(step / 0.5);
      for (let k = 0; k < n; k++) {
        const f = k / n;
        fx.alpha.spawn({ x: r.pos.x + _d.x * step * f, y: r.pos.y + _d.y * step * f, z: r.pos.z + _d.z * step * f, vx: rand(-0.3, 0.3), vy: rand(0.1, 0.4), vz: rand(-0.3, 0.3), life: rand(2.5, 4), size: 0.25, size1: 1.6, frame: F.SMOKE, r: 0.82, g: 0.8, b: 0.78, a: 0.45, drag: 1.2, grav: -0.1, spin: rand(-0.5, 0.5), fadeIn: 0.05 });
      }
      if (burning || r.dist < 11) fx.add.spawn({ x: r.pos.x - _d.x * 0.35, y: r.pos.y - _d.y * 0.35, z: r.pos.z - _d.z * 0.35, vx: -r.vel.x * 0.1, vy: -r.vel.y * 0.1, vz: -r.vel.z * 0.1, life: 0.08, size: 0.35, frame: F.FLAME, r: 1, g: 0.75, b: 0.4, a: 1.5 });
    }
    if (r.light) r.light.position.copy(r.pos);
    if (hit) {
      r.pos.copy(hit.point).addScaledVector(hit.normal, 0.15);
      fx?.explosion(r.pos, def.power, { attacker: r.attacker, weapon: 'rpg' });
      if (hit.owner) applyDamage(game, hit.owner, 120, { point: hit.point, dir: _d.clone(), impulse: _d.clone().multiplyScalar(8), attacker: r.attacker, weapon: 'rpg', kind: 'explosion' });
      game.wanted?.crime?.('explosion', r.pos, r.attacker);
      return true;
    }
    r.pos.addScaledVector(_d, step);
    r.dist += step;
    r.mesh.position.copy(r.pos);
    r.mesh.quaternion.setFromUnitVectors(_z, _d);
    // PG-7V self-destructs at ~920 m
    if (r.dist > 920 || r.t > 6) {
      fx?.explosion(r.pos, def.power * 0.7, { attacker: r.attacker, weapon: 'rpg' });
      return true;
    }
    return false;
  }

  stepThrown(p, dt) {
    const game = this.game, fx = game.effects;
    const t = p.body.translation(), r = p.body.rotation(), lv = p.body.linvel();
    p.mesh.position.set(t.x, t.y, t.z);
    p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    _v.set(lv.x, lv.y, lv.z);
    const dv = _v.distanceTo(p.lastVel);
    // a sharp change in velocity between frames = it hit something
    const bumped = dv > 2.5 && p.t > 0.04;
    p.lastVel.copy(_v);
    if (p.type === 'molotov') {
      // burning rag
      if (fx && Math.random() < 0.8) fx.add.spawn({ x: t.x, y: t.y + 0.2, z: t.z, vy: 0.6, life: 0.2, size: 0.12, frame: F.FLAME, r: 1, g: 0.6, b: 0.2, a: 1.2 });
      if (bumped || t.y < 0.06 || p.t > 8) {
        this.shatter(p, t);
        return true;
      }
      return false;
    }
    // grenade
    if (bumped) sfx(game, 'grenade-bounce', _v.set(t.x, t.y, t.z), Math.min(1, dv / 10));
    p.fuse -= dt;
    if (p.fuse <= 0) {
      fx?.explosion(_v.set(t.x, t.y, t.z), p.def.power, { attacker: p.attacker, weapon: 'grenade' });
      game.wanted?.crime?.('explosion', _v.clone(), p.attacker);
      return true;
    }
    return false;
  }

  shatter(p, t) {
    const game = this.game, fx = game.effects;
    const pos = new THREE.Vector3(t.x, t.y, t.z);
    sfx(game, 'glass', pos, 1);
    // fuel runs down to whatever is below (ground or a roof)
    const down = game.physics.ray({ x: pos.x, y: pos.y + 0.2, z: pos.z }, { x: 0, y: -1, z: 0 }, 40, { exclude: p.body.collider(0) });
    if (down) pos.y = down.point.y;
    else pos.y = 0;
    if (fx) {
      fx.impact(pos, new THREE.Vector3(0, 1, 0), 'glass', { decal: false });
      fx.fire(pos, p.def.fire, { radius: p.def.fireRadius, dps: 22, attacker: p.attacker, size: 1.2 });
      fx.light(pos, [1, 0.6, 0.25], 300, 25, 0.3, { prio: 4 });
      // whoosh of fuel vapour igniting
      fx.burst(fx.add, pos, new THREE.Vector3(0, 1, 0), 18, 1, 4, { life: 0.5, size: 0.8, size1: 1.6, frame: F.FLAME, r: 1, g: 0.55, b: 0.18, a: 1.2, drag: 3, grav: -2 });
    }
    game.wanted?.crime?.('arson', pos, p.attacker);
  }

  clear() {
    for (const p of this.list) {
      this.game.scene.remove(p.mesh);
      if (p.body) this.game.physics.world.removeRigidBody(p.body);
    }
    this.list.length = 0;
  }
}

/**
 * Positions along a throw arc (for the preview line), stopping at the first thing it would hit.
 * Writes into out (Float32Array of 3 * n) and returns the number of points used.
 */
export function throwArc(physics, pos, vel, out, n, exclude) {
  const dt = 0.05;
  let x = pos.x, y = pos.y, z = pos.z, vx = vel.x, vy = vel.y, vz = vel.z;
  out[0] = x; out[1] = y; out[2] = z;
  for (let i = 1; i < n; i++) {
    const nx = x + vx * dt, ny = y + vy * dt - 0.5 * GRAV * dt * dt, nz = z + vz * dt;
    vy -= GRAV * dt;
    const dx = nx - x, dy = ny - y, dz = nz - z, L = Math.hypot(dx, dy, dz);
    const hit = physics.ray({ x, y, z }, { x: dx / L, y: dy / L, z: dz / L }, L, { exclude });
    if (hit) {
      out[i * 3] = hit.point.x; out[i * 3 + 1] = hit.point.y; out[i * 3 + 2] = hit.point.z;
      return i + 1;
    }
    x = nx; y = ny; z = nz;
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
  }
  return n;
}
