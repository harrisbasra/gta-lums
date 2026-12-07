// Campus Security / Elite Force brain: chase the player (straight line, or an A* route over the
// walking graph when a wall is in the way), engage from range with imperfect aim, sometimes
// duck behind cover and pop up to shoot, and close in to arrest at low wanted levels.
import * as THREE from 'three';
import { DEFS } from './defs.js';
import { fireBullet } from './ballistics.js';
import { gauss, rand, sfx, posOf, ownerKind } from './util.js';

// engagement ranges (m): roughly where a trained shooter would open fire with each weapon
const RANGE = { pistol: 28, shotgun: 16, rifle: 70, smg: 30, revolver: 28 };

const _t = new THREE.Vector3(), _e = new THREE.Vector3(), _d = new THREE.Vector3(), _m = new THREE.Vector3(), _up = new THREE.Vector3(), _r = new THREE.Vector3();

export function copThink(p, dt, game, sys) {
  const W = game.wanted;
  const pl = game.player;
  const tgt = pl.vehicle ? posOf(pl.vehicle, _t) || _t.copy(pl.pos) : _t.copy(pl.pos);
  const dx = tgt.x - p.pos.x, dz = tgt.z - p.pos.z;
  const d = Math.hypot(dx, dz);
  p.aiming = false;
  if (!W || W.level === 0 || pl.dead || game.state === 'dead') {
    // stand down: walk off and let wanted.js despawn us
    if (p.state !== 'leave') p.setState('leave', 30);
    if (!p.leaveTo) p.leaveTo = new THREE.Vector3(p.pos.x - dx, 0, p.pos.z - dz);
    p.seek(p.leaveTo.x, p.leaveTo.z, p.walkSpeed);
    return;
  }
  p.leaveTo = null;
  // line of sight, a few times a second
  p.losT = (p.losT || 0) - dt;
  if (p.losT <= 0) {
    p.losT = rand(0.2, 0.35);
    _e.set(p.pos.x, p.pos.y + 1.6, p.pos.z);
    _d.set(tgt.x - _e.x, tgt.y + 1.2 - _e.y, tgt.z - _e.z);
    const L = _d.length();
    _d.divideScalar(L);
    const hit = L < 160 ? game.physics.ray(_e, _d, L, { exclude: p.collider }) : { owner: null };
    const k = ownerKind(hit?.owner);
    p.sees = !hit || hit.owner === pl || hit.owner === pl.vehicle || k === 'ped' || k === 'ragdoll';
    if (p.sees) W.spotted?.(tgt, p);
  }
  const def = DEFS[p.weapon] || DEFS.pistol;
  const range = RANGE[p.weapon] || 28;
  const arrestMode = W.canArrest?.() && !pl.vehicle;
  p.shootCool = Math.max(0, (p.shootCool || 0) - dt);

  switch (p.state) {
    case 'engage': {
      p.want.set(0, 0, 0);
      p.face(tgt.x, tgt.z, dt, 9);
      p.aiming = true;
      if (!p.sees) {
        p.lostT = (p.lostT || 0) + dt;
        if (p.lostT > 1.2) p.setState('chase', 20);
      } else p.lostT = 0;
      if (arrestMode) { p.setState('arrest', 30); break; }
      if (d > range * 1.3) { p.setState('chase', 20); break; }
      // creep closer with a shotgun, keep distance with a rifle
      if (p.weapon === 'shotgun' && d > 9) p.seek(tgt.x, tgt.z, p.walkSpeed * 1.3);
      if (p.sees && p.t > (p.react ?? 0.5)) shoot(p, game, def, tgt, d, dt);
      // now and then look for cover
      if (p.t > 2 && Math.random() < dt * 0.15 && findCover(p, game, tgt)) p.setState('cover', rand(8, 14));
      break;
    }
    case 'cover': {
      const c = p.cover;
      if (!c) { p.setState('engage', 10); break; }
      const left = p.seek(c.x, c.z, p.runSpeed * 0.9);
      if (left < 0.4) {
        p.want.set(0, 0, 0);
        p.face(tgt.x, tgt.z, dt, 8);
        // crouch, then pop up to shoot for a moment
        p.peekT = (p.peekT ?? rand(1.5, 3)) - dt;
        if (p.peekT > 0) p.loop('crouch');
        else {
          if (p.anim) { p.char.stop?.(0.2); p.anim = null; }
          p.aiming = true;
          if (p.sees) shoot(p, game, def, tgt, d, dt);
          if (p.peekT < -1.6) p.peekT = rand(1.5, 3);
        }
      }
      if (p.t > p.dur || d < 4 || d > range * 1.5) { p.cover = null; p.setState('chase', 20); }
      break;
    }
    case 'arrest': {
      if (!arrestMode) { p.setState('chase', 20); break; }
      if (d > 1.2) p.seek(tgt.x, tgt.z, d > 8 ? p.runSpeed : 2.2);
      else {
        p.want.set(0, 0, 0);
        p.face(tgt.x, tgt.z, dt, 8);
        W.arrest?.(p, dt);
      }
      // hold the gun on the suspect while closing in
      p.aiming = d < 10;
      break;
    }
    case 'chase':
    default: {
      if (p.state !== 'chase') p.setState('chase', 20);
      const goal = p.sees ? tgt : W.lastSeen || W.searchCentre || tgt;
      if (arrestMode && p.sees) { p.setState('arrest', 30); break; }
      if (p.sees && d < range) { p.setState('engage', 12); p.react = rand(0.35, 0.9) * (p.role === 'elite' ? 0.6 : 1); break; }
      // searching: wander around the search area
      if (!p.sees && W.searching) {
        if (!p.searchPt || Math.hypot(p.searchPt.x - p.pos.x, p.searchPt.z - p.pos.z) < 2 || p.t > 15) {
          const c = W.searchCentre || tgt, r = (W.searchRadius || 40) * 0.6;
          p.searchPt = new THREE.Vector3(c.x + rand(-r, r), 0, c.z + rand(-r, r));
          p.t = 0;
        }
        steer(p, game, sys, p.searchPt, p.runSpeed * 0.6);
      } else steer(p, game, sys, goal, p.runSpeed);
    }
  }
}

/** Run towards a goal; if a wall keeps blocking us, follow an A* route over the walking graph. */
function steer(p, game, sys, goal, speed) {
  if (p.route && p.route.length) {
    const n = p.route[0];
    if (p.seek(n.x, n.z, speed) < 1.5) p.route.shift();
    // replan if the goal moved a lot
    if (p.routeGoal && Math.hypot(p.routeGoal.x - goal.x, p.routeGoal.z - goal.z) > 15) p.route = null;
    return;
  }
  p.seek(goal.x, goal.z, speed);
  if (p.blocked > 0.6 && sys.nav) {
    const a = sys.nav.nearest(p.pos.x, p.pos.z, 30), b = sys.nav.nearest(goal.x, goal.z, 40);
    const path = a && b ? sys.nav.path(a, b) : null;
    p.route = path ? path.slice(1) : null;
    p.routeGoal = { x: goal.x, z: goal.z };
    p.blocked = 0;
  }
}

/** Pick a nearby spot a wall or tree hides from the target. */
function findCover(p, game, tgt) {
  const phys = game.physics;
  for (let i = 0; i < 8; i++) {
    const a = Math.random() * Math.PI * 2, r = rand(2, 7);
    const x = p.pos.x + Math.cos(a) * r, z = p.pos.z + Math.sin(a) * r;
    const res = game.world.collision.resolve(x, z, 0.35);
    if (game.world.collision.inside(res.x, 1, res.z)) continue;
    // hidden when crouched (0.9 m) but able to see when standing (1.6 m)
    _e.set(tgt.x, tgt.y + 1.3, tgt.z);
    _d.set(res.x - _e.x, 0.9 - _e.y, res.z - _e.z);
    const L = _d.length();
    _d.divideScalar(L);
    const low = phys.ray(_e, _d, L - 0.3, { exclude: game.player.collider });
    if (!low || low.owner) continue;
    p.cover = new THREE.Vector3(res.x, 0, res.z);
    p.peekT = rand(1, 2);
    return true;
  }
  return false;
}

function shoot(p, game, def, tgt, d, dt) {
  if (p.shootCool > 0) return;
  const pl = game.player;
  // bursts: pistols 2-3 aimed shots, rifles 3-5 rounds, shotguns one at a time
  if (!p.burst) p.burst = def.auto ? Math.round(rand(3, 5)) : def.id === 'shotgun' ? 1 : Math.round(rand(2, 3));
  const muzzle = p.gun?.userData.muzzle ? p.gun.userData.muzzle.getWorldPosition(_m) : _m.set(p.pos.x, p.pos.y + 1.45, p.pos.z);
  // aim at the chest (or the car) with human error: worse at range, against a moving target,
  // and for the first shots after acquiring (Campus Security are not marksmen; Elite Force better)
  const tv = pl.vehicle ? Math.abs(pl.vehicle.speed || 0) : pl.speed;
  const skill = p.role === 'elite' ? 0.012 : 0.026;
  const sigma = skill * (1 + tv * 0.25) * (1 + d / 45) * (p.t < 1.5 ? 1.8 : 1);
  _d.set(tgt.x - muzzle.x, tgt.y + (pl.vehicle ? 0.8 : 1.15) - muzzle.y, tgt.z - muzzle.z).normalize();
  _r.set(_d.z, 0, -_d.x).normalize();
  _up.crossVectors(_r, _d);
  _d.addScaledVector(_r, gauss() * sigma).addScaledVector(_up, gauss() * sigma).normalize();
  for (let i = 0; i < (def.pellets || 1); i++) {
    const dir = _d.clone();
    if (def.pellets > 1) dir.x += gauss() * def.spread, dir.y += gauss() * def.spread, dir.z += gauss() * def.spread;
    fireBullet(game, { origin: muzzle, dir: dir.normalize(), def, attacker: p, exclude: p.collider, tracer: def.pellets > 1 || Math.random() < 0.35, muzzlePos: muzzle.clone() });
  }
  game.effects?.muzzleFlash(muzzle, _d, def.flash || 1);
  sfx(game, def.sound, muzzle, 1, rand(0.95, 1.05));
  game.peds?.alarm?.(muzzle, 60, 'shots', p);
  p.burst--;
  p.shootCool = p.burst > 0 ? Math.max(60 / def.rpm, def.auto ? 0.1 : 0.35) * rand(1, 1.4) : rand(0.9, 1.8) * (p.role === 'elite' ? 0.7 : 1);
  if (p.burst <= 0) p.burst = 0;
}
