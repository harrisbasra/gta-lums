// The helipad on the cricket ground, and the campus security helicopter that joins a 5-star chase:
// it circles the player at ~42 m (clear of every campus roof, the tallest is ~28 m), holds a
// searchlight on them after dark, and its door gunner fires short bursts when he has a clear line.
// It is flown through the same flight model as the player's (heli.js autopilot: target point,
// height and heading in, attitude / climb-rate / yaw-rate commands out).
import * as THREE from 'three';
import { flatToRing, pointInRing, ringCentroid } from '../core/geom.js';
import { fireBullet } from '../combat/ballistics.js';
import { DEFS } from '../combat/defs.js';
import { rand, gauss, posOf, sfx } from '../combat/util.js';

const ORBIT_R = 38, ORBIT_H = 42;
const _t = new THREE.Vector3(), _d = new THREE.Vector3(), _o = new THREE.Vector3(), _p = new THREE.Vector3();

/**
 * Where the pad goes: on the cricket ground's outfield, off the 20 m clay strip in the middle
 * (which runs north-south through the centroid), clear of trees and buildings by a rotor radius
 * plus a margin. Returns { x, z, h } or null.
 */
export function helipadSpot(world) {
  const a = world.data.areas.find((x) => x.kind === 'pitch' && /cricket/.test(x.sport || ''));
  if (!a) return null;
  const ring = flatToRing(a.outer);
  const [cx, cz] = ringCentroid(ring);
  for (const r of [42, 36, 48, 30, 54]) {
    for (const ang of [Math.PI, 0, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 0.25, Math.PI * 1.75]) {
      const x = cx + Math.cos(ang) * r, z = cz + Math.sin(ang) * r;
      // the whole pad and the disc inside the ground, nothing standing within 9 m
      let ok = true;
      for (let k = 0; k < 8 && ok; k++) ok = pointInRing(x + Math.cos(k * 0.785) * 9, z + Math.sin(k * 0.785) * 9, ring);
      if (!ok || world.collision.resolve(x, z, 9).hit) continue;
      const trees = world.data.trees || [];
      let clear = true;
      for (let i = 0; i < trees.length && clear; i += 3) if (Math.hypot(trees[i] - x, trees[i + 1] - z) < 11) clear = false;
      if (!clear) continue;
      // face the centre of the ground (the approach is over the outfield)
      return { x, z, h: Math.atan2(-(cx - x), -(cz - z)) };
    }
  }
  return null;
}

/** A 13 m concrete pad with the H and touchdown circle painted on (one mesh, two materials). */
export function buildHelipad(spot) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#9c9a94';
  g.beginPath(); g.arc(256, 256, 254, 0, Math.PI * 2); g.fill();
  // weathering
  for (let i = 0; i < 1600; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '40,38,34' : '230,228,220'},${Math.random() * 0.06})`; g.fillRect(Math.random() * 512, Math.random() * 512, 3 + Math.random() * 8, 3 + Math.random() * 8); }
  g.strokeStyle = '#f0efe8'; g.lineWidth = 12;
  g.beginPath(); g.arc(256, 256, 236, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = '#e6c23a'; g.lineWidth = 16; // touchdown/positioning circle (ICAO Annex 14, yellow)
  g.beginPath(); g.arc(256, 256, 165, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#f0efe8';
  g.fillRect(186, 150, 34, 212); g.fillRect(292, 150, 34, 212); g.fillRect(186, 240, 140, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // a low concrete slab (top 17 cm up, clear of the lawn layers and their polygon offsets)
  const geo = new THREE.CylinderGeometry(6.5, 6.7, 0.17, 48, 1);
  const side = new THREE.MeshStandardMaterial({ color: 0x8f8d87, roughness: 0.95 });
  // the lawns use slope-scaled polygon offsets up to -9 (world/ground.js): the pad must out-offset them
  const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 });
  const mesh = new THREE.Mesh(geo, [side, top, side]);
  mesh.position.set(spot.x, 0.085, spot.z);
  mesh.rotation.y = spot.h;
  mesh.receiveShadow = true;
  mesh.name = 'helipad';
  return mesh;
}

function searchMeshes() {
  // a soft cone and a pool of light on the ground (additive; no real light, so no shader changes)
  const cone = new THREE.CylinderGeometry(0.2, 1, 1, 20, 1, true).translate(0, -0.5, 0).rotateX(-Math.PI / 2); // apex at 0, opens along +z
  const cm = new THREE.MeshBasicMaterial({ color: 0xfff2d0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true });
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,245,215,1)'); grd.addColorStop(0.6, 'rgba(255,240,200,0.5)'); grd.addColorStop(1, 'rgba(255,240,200,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const pm = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const beam = new THREE.Mesh(cone, cm);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(4.5, 28).rotateX(-Math.PI / 2), pm);
  beam.frustumCulled = pool.frustumCulled = false;
  beam.visible = pool.visible = false;
  return { beam, pool };
}

export class SecurityHeli {
  constructor(sys) {
    this.sys = sys;
    this.game = sys.game;
    this.v = null;
    this.mode = 'none'; // none | chase | leave
    this.t = 0;
    this.ang = 0;
    this.fireT = 4;
    this.burst = 0;
    this.shotT = 0;
    this.cool = 0;
    this.snd = null;
    this.light = null;
  }

  /** Called by the wanted system every frame: on = 5 stars. */
  want(on) { this.on = on; }

  player() {
    const p = this.game.player;
    return (p.vehicle && posOf(p.vehicle, _p)) || _p.copy(p.pos);
  }

  spawn() {
    const g = this.game, pp = this.player();
    // come in from ~170 m away, inside the campus, from behind the camera if possible
    const fwd = g.camera.getWorldDirection(_d);
    let best = null;
    for (let k = 0; k < 16; k++) {
      const a = Math.atan2(-fwd.z, -fwd.x) + (k % 2 ? 1 : -1) * Math.floor((k + 1) / 2) * 0.4;
      const x = pp.x + Math.cos(a) * 170, z = pp.z + Math.sin(a) * 170;
      if (g.world.inCampus(x, z) && this.sys.edgeOf(x, z, {}).dist > 20) { best = { x, z }; break; }
    }
    if (!best) best = { x: pp.x + 60, z: pp.z };
    const v = this.sys.spawn('heli', { x: best.x, z: best.z, heading: Math.atan2(-(pp.x - best.x), -(pp.z - best.z)), security: true, owner: 'security', flying: 55 });
    v.ap = { target: new THREE.Vector3(pp.x, 0, pp.z), look: new THREE.Vector3(pp.x, 0, pp.z), alt: ORBIT_H, speed: 26 };
    v.driver = null;
    this.v = v;
    this.mode = 'chase';
    this.t = 0;
    this.ang = Math.atan2(best.z - pp.z, best.x - pp.x);
    this.snd = g.audio?.engine?.({ heli: true, follow: v.obj }) || null;
    if (!this.light) { this.light = searchMeshes(); g.scene.add(this.light.beam, this.light.pool); }
  }

  /** update() */
  frame(dt) {
    this.cool = Math.max(0, this.cool - dt);
    if (!this.v && this.on && this.cool <= 0 && this.game.state === 'play') this.spawn();
    const v = this.v;
    if (!v) return;
    this.t += dt;
    const pp = this.player();
    if (v.dead || !v.body) { this.release(false); this.cool = 60; return; }
    if (!this.on && this.mode === 'chase') { this.mode = 'leave'; this.t = 0; }
    const ap = v.ap;
    if (!ap) return;
    if (this.mode === 'chase') {
      // circle the player, nose towards them, a little faster when far
      const d = Math.hypot(v.pos.x - pp.x, v.pos.z - pp.z);
      this.ang += dt * (d < ORBIT_R * 1.6 ? 0.16 : 0.05);
      ap.target.set(pp.x + Math.cos(this.ang) * ORBIT_R, 0, pp.z + Math.sin(this.ang) * ORBIT_R);
      ap.look.set(pp.x, 0, pp.z);
      ap.alt = Math.min(140, Math.max(ORBIT_H, pp.y + 14)); // above the player if he is flying too
      ap.speed = d > 90 ? 30 : 18;
      this.gunner(dt, v, pp, d);
    } else {
      // climb away towards the far side of the campus, then go
      ap.alt = 120;
      ap.speed = 30;
      ap.target.set(v.pos.x + (v.pos.x - pp.x), 0, v.pos.z + (v.pos.z - pp.z));
      ap.look.copy(ap.target);
      if (this.t > 14 || Math.hypot(v.pos.x - pp.x, v.pos.z - pp.z) > 240) this.release(true);
    }
    this.snd?.set?.(v.rpm, v.load, v.airspeed);
  }

  /** The door gunner: a short aimed burst every few seconds when he can see the player. */
  gunner(dt, v, pp, d) {
    const g = this.game, pl = g.player;
    if (pl.dead || g.state !== 'play' || d > 110 || this.t < 4) return;
    this.fireT -= dt;
    if (this.burst > 0) {
      this.shotT -= dt;
      if (this.shotT > 0) return;
      this.shotT = 0.13;
      this.burst--;
      // from the left door, at the player's chest (or the vehicle he is in)
      _o.set(-0.9, 1.25, -0.6).applyQuaternion(v.obj.quaternion).add(v.obj.position);
      _t.set(pp.x, pp.y + (pl.vehicle ? 0.8 : 1.2), pp.z);
      _d.subVectors(_t, _o).normalize();
      const s = 0.03; // ~1.7 deg cone from a moving platform (guess)
      _d.x += gauss() * s; _d.y += gauss() * s; _d.z += gauss() * s;
      _d.normalize();
      const origin = _o.clone().addScaledVector(_d, 1.6); // clear of the skids
      g.effects?.muzzleFlash?.(origin, _d.clone(), 1.1);
      sfx(g, 'rifle', origin, 0.9);
      fireBullet(g, { origin, dir: _d.clone(), def: DEFS.rifle, attacker: v, exclude: v.collider, tracer: true, muzzlePos: origin });
      return;
    }
    if (this.fireT > 0) return;
    this.fireT = rand(2.5, 4.5);
    // line of sight from the door
    _o.set(-0.9, 1.25, -0.6).applyQuaternion(v.obj.quaternion).add(v.obj.position);
    _t.set(pp.x, pp.y + 1.2, pp.z);
    _d.subVectors(_t, _o);
    const L = _d.length();
    _d.normalize();
    const hit = g.physics.ray(_o.clone().addScaledVector(_d, 1.6), _d, L, { exclude: v.collider });
    const o = hit?.owner;
    if (hit && o !== pl && o !== pl.vehicle) return;
    this.burst = 3;
    this.shotT = 0;
  }

  /** lateUpdate(): the searchlight follows the player after dark. */
  lateFrame(dt, night) {
    const L = this.light, v = this.v;
    if (!L) return;
    const on = !!v && !v.dead && night > 0.15 && this.mode === 'chase';
    L.beam.visible = L.pool.visible = on;
    if (!on) return;
    const pp = this.player();
    _o.copy(v.model.searchLocal).applyQuaternion(v.obj.quaternion).add(v.obj.position);
    _t.set(pp.x, pp.y + 0.05, pp.z);
    const len = _o.distanceTo(_t);
    L.beam.position.copy(_o);
    L.beam.lookAt(_t);
    L.beam.scale.set(3.2, 3.2, len);
    L.beam.material.opacity = 0.09 * night;
    L.pool.position.set(pp.x, 0.08 + Math.max(0, pp.y - 0.05), pp.z);
    L.pool.material.opacity = 0.65 * night;
  }

  release(remove) {
    const v = this.v;
    this.snd?.stop?.();
    this.snd = null;
    this.v = null;
    this.mode = 'none';
    if (this.light) this.light.beam.visible = this.light.pool.visible = false;
    if (v && remove) this.sys.remove(v);
    else if (v) v.ap = null;
  }
}
