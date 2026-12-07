// Bullets: hitscan in straight segments that bend under gravity and slow with drag, so a long
// shot drops and arrives with less energy. Each segment is one Rapier ray.
// Point-mass model: v(x) = v0 * exp(-drag * x) (drag fitted per cartridge in defs.js);
// time of flight over a segment = L / mean speed; vertical velocity loses g * t per segment.
// Sights are zeroed (the barrel is tilted up a hair) so the round crosses the line of sight at
// `zero` metres: 25 m for handguns, 100 m for long guns, like a typical battle-sight zero.
import * as THREE from 'three';
import { applyDamage } from './damage.js';
import { ownerKind } from './util.js';

export const GRAV = 9.81;
const SEG = 40; // m per ray segment

/** Upward angle (rad) that makes the bullet cross the sight line at `zero` m (flat-fire approx). */
export const zeroAngle = (muzzle, zero) => (GRAV * zero) / (2 * muzzle * muzzle);

/**
 * Pure tracer: ray(origin, dir, maxDist) -> { toi, point?, ... } | null.
 * Returns { hit, dist, speed, end:{x,y,z}, path:[{x,y,z}...], time }.
 */
export function traceBullet(ray, origin, dir, { muzzle = 400, drag = 0.001, range = 500, zero = 100 } = {}) {
  let px = origin.x, py = origin.y, pz = origin.z;
  let l = Math.hypot(dir.x, dir.y, dir.z) || 1;
  let dx = dir.x / l, dy = dir.y / l, dz = dir.z / l;
  // apply the zero: tilt up by the zeroing angle
  const za = zeroAngle(muzzle, zero);
  dy += za * Math.hypot(dx, dz);
  l = Math.hypot(dx, dy, dz);
  dx /= l; dy /= l; dz /= l;
  let v = muzzle, dist = 0, time = 0;
  const path = [{ x: px, y: py, z: pz }];
  while (dist < range) {
    const L = Math.min(SEG, range - dist);
    const hit = ray({ x: px, y: py, z: pz }, { x: dx, y: dy, z: dz }, L);
    if (hit) {
      const s = v * Math.exp(-drag * hit.toi);
      time += hit.toi / ((v + s) / 2);
      const end = { x: px + dx * hit.toi, y: py + dy * hit.toi, z: pz + dz * hit.toi };
      path.push(end);
      return { hit, dist: dist + hit.toi, speed: s, end, path, time };
    }
    const v1 = v * Math.exp(-drag * L);
    const t = L / ((v + v1) / 2);
    px += dx * L; py += dy * L; pz += dz * L;
    // velocity vector: horizontal and vertical parts slow together, gravity adds -g t
    const vx = dx * v1, vz = dz * v1, vy = dy * v1 - GRAV * t;
    v = Math.hypot(vx, vy, vz);
    dx = vx / v; dy = vy / v; dz = vz / v;
    dist += L;
    time += t;
    path.push({ x: px, y: py, z: pz });
    if (py < -1) break;
  }
  return { hit: null, dist, speed: v, end: { x: px, y: py, z: pz }, path, time };
}

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _imp = new THREE.Vector3();

/**
 * Fire one projectile (one pellet) through the world and apply its effects.
 * opts: { origin, dir, def, attacker, exclude (collider), tracer (bool), muzzlePos (for tracer start) }
 * Returns { owner, point, kind, damage, head } or null.
 */
export function fireBullet(game, { origin, dir, def, attacker = null, exclude = null, tracer = false, muzzlePos = null }) {
  const phys = game.physics;
  const fx = game.effects;
  const res = traceBullet(
    (o, d, L) => phys.ray(o, d, L, { exclude }),
    origin, dir,
    { muzzle: def.muzzle, drag: def.drag, range: def.range, zero: def.kind === 'gun' && def.category === 'pistols' ? 25 : 100 },
  );
  const end = _o.set(res.end.x, res.end.y, res.end.z);
  if (tracer && fx) fx.tracer(muzzlePos || origin, end, def.muzzle);
  if (!res.hit) return null;
  const hit = res.hit;
  const lastDir = _d.set(res.path[res.path.length - 1].x - res.path[res.path.length - 2].x, res.path[res.path.length - 1].y - res.path[res.path.length - 2].y, res.path[res.path.length - 1].z - res.path[res.path.length - 2].z).normalize();
  const kind = fx?.surfaces ? fx.surfaces.classify(hit) : 'concrete';
  const ok = ownerKind(hit.owner);
  // impact visuals: decals only on things that do not move
  fx?.impact(hit.point, hit.normal, kind, { decal: !hit.owner || ok === 'prop', dir: lastDir });
  // kinetic energy retained -> damage (E ~ v^2)
  const energy = (res.speed / def.muzzle) ** 2;
  let damage = def.damage * Math.max(0.15, energy);
  // push loose bodies: bullet momentum (e.g. 8 g x 715 m/s = 5.7 N s), doubled for readability
  const body = hit.collider.parent?.();
  if (body && body.isDynamic()) {
    const mass = def.pellets > 1 ? 0.0035 : def.muzzle > 600 ? 0.009 : 0.008;
    const J = mass * res.speed * 2;
    body.applyImpulseAtPoint({ x: lastDir.x * J, y: lastDir.y * J, z: lastDir.z * J }, hit.point, true);
  }
  let head = false;
  if (hit.owner) {
    _imp.copy(lastDir).multiplyScalar(def.pellets > 1 ? 0.6 : def.damage > 60 ? 3 : 1.2);
    const info = { point: hit.point.clone(), dir: lastDir.clone(), impulse: _imp.clone(), attacker, weapon: def.id, kind: 'bullet', head: def.head || 2, collider: hit.collider, normal: hit.normal };
    // a ped reports back whether it was a headshot through info.headshot
    applyDamage(game, hit.owner, damage, info);
    head = !!info.headshot;
  }
  return { owner: hit.owner, point: hit.point, kind, damage, head, dist: res.dist };
}
