// Pickups placed around campus: weapons (spinning, glowing), health packs and body armour.
// One wants climbing: the RPG waits on the Offside Cafe roof, reached by a stack of wooden
// crates built here as real static colliders (0.32 m risers, under the 0.42 m autostep).
import * as THREE from 'three';
import { weaponModel, healthModel, armourModel } from './models.js';
import { DEFS } from './defs.js';
import { flatToRing } from '../core/geom.js';
import { G, groups } from '../core/physics.js';
import { canvas2d, sfx } from './util.js';

const RESPAWN = 90; // s

// where things are (place name, what, ammo)
const SPOTS = [
  ['Sports Complex', 'rifle', 90],
  ['Sports Complex', 'health'],
  ['Hockey Ground', 'hockey'],
  ['Cricket Ground', 'bat'],
  ['Cricket Ground', 'sniper', 20],
  ['Khoka', 'smg', 96],
  ['Law School', 'revolver', 24],
  ['M6 (Male', 'shotgun', 24],
  ['Power House', 'grenade', 5],
  ['PDC', 'molotov', 5],
  ['Library', 'health'],
  ['SDSB (Suleman', 'armour'],
  ['Male Hostel 7', 'health'],
  ['Academic Block', 'pistol', 45],
  ['REDC', 'armour'],
  ['F6', 'grenade', 4],
];

let GLOW = null;
function glowTex() {
  if (GLOW) return GLOW;
  const [c, g] = canvas2d(64, 64);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)');
  gr.addColorStop(0.3, 'rgba(255,255,255,0.35)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  GLOW = new THREE.CanvasTexture(c);
  return GLOW;
}

export class Pickups {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.t = 0;
  }

  build() {
    const game = this.game;
    SPOTS.forEach(([place, what, ammo], i) => {
      const s = game.spawnNear(place, 1.3 + i * 0.7);
      if (!s || (s.x === 0 && s.z === 0)) return;
      this.add(what, ammo, new THREE.Vector3(s.x, 0, s.z), { respawn: true });
    });
    const roof = this.roofStairs('Offside Cafe');
    if (roof) this.add('rpg', 4, roof, { respawn: true });
    else {
      const s = game.spawnNear('Aquatic Centre', 2);
      this.add('rpg', 4, new THREE.Vector3(s.x, 0, s.z), { respawn: true });
    }
  }

  /** what: weapon id | 'health' | 'armour'. */
  add(what, ammo, pos, { respawn = false, life = 0 } = {}) {
    const isWeapon = !!DEFS[what];
    const model = isWeapon ? weaponModel(what) : what === 'health' ? healthModel() : armourModel();
    if (!model) return null;
    const group = new THREE.Group();
    const spin = new THREE.Group();
    spin.add(model);
    // lay guns on their side, centred
    if (isWeapon) {
      const box = new THREE.Box3().setFromObject(model);
      const c = box.getCenter(new THREE.Vector3());
      model.position.sub(c);
      spin.scale.setScalar(1.4);
    }
    group.add(spin);
    const color = what === 'health' ? 0x6fe07a : what === 'armour' ? 0x6fa8ff : DEFS[what]?.kind === 'throw' ? 0xffb050 : 0x9dff7a;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }));
    glow.scale.setScalar(1.4);
    group.add(glow);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.55, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
    ring.position.y = 0.03;
    group.add(ring);
    group.position.copy(pos);
    this.game.scene.add(group);
    const p = { what, ammo: ammo ?? DEFS[what]?.start ?? 0, pos: pos.clone(), group, spin, glow, taken: false, respawn, life, t: 0, phase: Math.random() * 6 };
    this.list.push(p);
    return p;
  }

  /** Build a crate staircase against a low building; returns a point on its roof or null. */
  roofStairs(name) {
    const game = this.game, world = game.world;
    const b = world.data.buildings.find((x) => x.campus && x.name && x.name.toLowerCase().includes(name.toLowerCase()));
    if (!b || b.h > 6) return null;
    const ring = flatToRing(b.outer);
    const rise = b.h / Math.ceil(b.h / 0.32), steps = Math.round(b.h / rise), tread = 0.42, width = 1.3;
    const run = steps * tread;
    // pick the longest edge whose outside is free for the whole run
    let best = null;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < width + 1) continue;
      const ex = (bx - ax) / L, ez = (bz - az) / L;
      // outward normal: test both sides
      for (const sgn of [1, -1]) {
        const nx = -ez * sgn, nz = ex * sgn;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        if (world.collision.inside(mx + nx * 0.5, 1, mz + nz * 0.5)) continue; // that's the inside
        // the stair runs along the wall (parallel), starting 0.1 m off the wall
        let ok = L > run + 1;
        for (let s = 0; ok && s <= run + 1.2; s += 0.4) {
          const x = mx + ex * (s - run / 2) + nx * (0.15 + width / 2), z = mz + ez * (s - run / 2) + nz * (0.15 + width / 2);
          if (world.collision.inside(x, 0.5, z) || world.collision.resolve(x, z, width / 2).hit) ok = false;
        }
        if (ok && (!best || L > best.L)) best = { L, mx, mz, ex, ez, nx, nz };
      }
    }
    if (!best) return null;
    const phys = game.physics, R = phys.R;
    const fixed = phys.fixed || phys.world.createRigidBody(R.RigidBodyDesc.fixed());
    const crate = new THREE.MeshStandardMaterial({ color: 0x8b6a43, roughness: 0.9 });
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), crate, steps);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-best.ez, best.ex));
    const off = 0.15 + width / 2;
    for (let i = 0; i < steps; i++) {
      const top = (i + 1) * rise;
      const s = -run / 2 + (i + 0.5) * tread;
      const x = best.mx + best.ex * s + best.nx * off, z = best.mz + best.ez * s + best.nz * off;
      m.compose(new THREE.Vector3(x, top / 2, z), q, new THREE.Vector3(tread, top, width));
      im.setMatrixAt(i, m);
      phys.world.createCollider(R.ColliderDesc.cuboid(tread / 2, top / 2, width / 2).setTranslation(x, top / 2, z).setRotation(q).setCollisionGroups(groups(G.STATIC, 0xffff)).setFriction(1), fixed);
      world.collision.addCircle(x, z, 0.3, top);
    }
    im.castShadow = im.receiveShadow = true;
    game.scene.add(im);
    // the roof spot: 2 m in from the top of the stairs
    const topS = run / 2;
    return new THREE.Vector3(best.mx + best.ex * (topS - 1) - best.nx * 2, b.h, best.mz + best.ez * (topS - 1) - best.nz * 2);
  }

  update(dt, onTake) {
    this.t += dt;
    const pl = this.game.player;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      if (p.taken) {
        if (p.respawn) {
          p.t -= dt;
          if (p.t <= 0) { p.taken = false; p.group.visible = true; }
        }
        continue;
      }
      if (p.life) {
        p.life -= dt;
        if (p.life <= 0) { this.remove(i); continue; }
      }
      // spin and bob (only if near enough to see)
      const dx = pl.pos.x - p.pos.x, dz = pl.pos.z - p.pos.z, dy = pl.pos.y - p.pos.y;
      const d2 = dx * dx + dz * dz;
      if (d2 < 150 * 150) {
        p.spin.rotation.y = this.t * 1.8 + p.phase;
        p.spin.position.y = 0.75 + Math.sin(this.t * 2.2 + p.phase) * 0.08;
        p.glow.position.y = p.spin.position.y;
        p.glow.material.opacity = 0.55 + Math.sin(this.t * 4 + p.phase) * 0.2;
      }
      if (d2 < 1.3 * 1.3 && Math.abs(dy) < 1.6 && !pl.vehicle && !pl.dead && this.game.state === 'play') {
        if (onTake(p) === false) continue;
        sfx(this.game, 'pickup', p.pos, 1);
        if (p.respawn) {
          p.taken = true;
          p.t = RESPAWN;
          p.group.visible = false;
        } else this.remove(i);
      }
    }
  }

  remove(i) {
    const p = this.list[i];
    this.game.scene.remove(p.group);
    this.list.splice(i, 1);
  }
}
