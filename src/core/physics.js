// Rigid-body physics (Rapier, compiled to WASM), stepped at a fixed 120 Hz.
// Static world: ground, every campus building as a triangle mesh, the boundary wall (plus an
// invisible barrier so nothing leaves campus), tree trunks, lamp posts, benches and tables.
// Dynamic: vehicles, ragdolls, loose props, debris. Everything that moves syncs to a three.js object.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { flatToRing, pointInRing } from './geom.js';

export const HZ = 120;
export const DT = 1 / HZ;

/** Collision groups: membership in the high 16 bits, filter in the low 16. */
export const G = { STATIC: 1, VEHICLE: 2, CHAR: 4, RAGDOLL: 8, PROP: 16, BULLET_ONLY: 32, WHEELRAY: 64 };
export const groups = (member, filter) => (member << 16) | filter;
export const ALL = 0xffff;

export class Physics {
  static async create() {
    await RAPIER.init();
    return new Physics();
  }
  constructor() {
    this.R = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = DT;
    this.world.integrationParameters.numSolverIterations = 6;
    this.events = new RAPIER.EventQueue(true);
    this.acc = 0;
    this.synced = []; // { body, obj, offset? }
    this.beforeStep = new Set(); // callbacks (dt) run every fixed step: vehicle forces, ragdoll drives
    this.afterStep = new Set();
    this.colliderOwner = new Map(); // collider handle -> game object (vehicle, ped, prop...)
    this.contactHandlers = new Set();
    this.time = 0;
  }

  /** Advance by a frame's worth of time, in fixed steps. timeScale for slow motion. */
  step(frameDt, timeScale = 1) {
    this.acc += Math.min(frameDt, 0.1) * timeScale;
    let n = 0;
    while (this.acc >= DT && n < 12) {
      for (const f of this.beforeStep) f(DT);
      this.world.step(this.events);
      this.time += DT;
      this.events.drainContactForceEvents((e) => {
        for (const h of this.contactHandlers) h(e);
      });
      for (const f of this.afterStep) f(DT);
      this.acc -= DT;
      n++;
    }
    if (n === 12) this.acc = 0;
    // interpolation would go here; 120 Hz is smooth enough at 60 fps
    for (const s of this.synced) {
      const t = s.body.translation(), r = s.body.rotation();
      s.obj.position.set(t.x, t.y, t.z);
      s.obj.quaternion.set(r.x, r.y, r.z, r.w);
    }
  }

  sync(body, obj) {
    const s = { body, obj };
    this.synced.push(s);
    return s;
  }
  unsync(body) {
    this.synced = this.synced.filter((s) => s.body !== body);
  }
  remove(body) {
    this.unsync(body);
    for (let i = 0; i < body.numColliders(); i++) this.colliderOwner.delete(body.collider(i).handle);
    this.world.removeRigidBody(body);
  }

  /** Cast a ray; returns { point, normal, toi, collider, owner } or null. */
  ray(origin, dir, maxDist, { exclude = null, filter = null, solid = true } = {}) {
    const r = new RAPIER.Ray(origin, dir);
    // argument order: ray, maxToi, solid, filterFlags, filterGroups, excludeCollider, excludeRigidBody.
    // `exclude` is a collider (the shooter's own capsule), so it goes in the collider slot; passing it
    // as the rigid body silently excluded nothing and every shot hit the shooter first.
    const hit = this.world.castRayAndGetNormal(r, maxDist, solid, undefined, filter ?? undefined, exclude ?? undefined, undefined);
    if (!hit) return null;
    const toi = hit.timeOfImpact ?? hit.toi;
    return {
      toi,
      point: new THREE.Vector3(origin.x + dir.x * toi, origin.y + dir.y * toi, origin.z + dir.z * toi),
      normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
      collider: hit.collider,
      owner: this.colliderOwner.get(hit.collider.handle) || null,
    };
  }

  /** Push every dynamic body in range away from a point (explosions). */
  blast(center, radius, impulse, onOwner) {
    const shape = new RAPIER.Ball(radius);
    const seen = new Set();
    this.world.intersectionsWithShape(center, { x: 0, y: 0, z: 0, w: 1 }, shape, (col) => {
      const owner = this.colliderOwner.get(col.handle);
      if (owner && onOwner && !seen.has(owner)) { seen.add(owner); onOwner(owner); }
      const body = col.parent();
      if (!body || !body.isDynamic()) return true;
      const p = body.translation();
      const d = new THREE.Vector3(p.x - center.x, p.y - center.y + 0.6, p.z - center.z);
      const dist = Math.max(0.5, d.length());
      const k = (impulse * body.mass() * Math.max(0, 1 - dist / radius)) / dist;
      body.applyImpulseAtPoint({ x: d.x * k, y: d.y * k + k * 0.4, z: d.z * k }, { x: p.x + (Math.random() - 0.5), y: p.y + 0.3, z: p.z + (Math.random() - 0.5) }, true);
      return true;
    });
  }

  // ------------------------------------------------------------------ the static campus
  buildStatic(world) {
    const R = RAPIER, W = this.world;
    const fixed = W.createRigidBody(R.RigidBodyDesc.fixed());
    const sg = groups(G.STATIC, ALL);
    // ground slab, top at y = 0
    W.createCollider(R.ColliderDesc.cuboid(1500, 1, 1500).setTranslation(0, -1, 0).setFriction(1).setCollisionGroups(sg), fixed);
    // buildings as closed prisms (walls + roof + floor), one trimesh each
    for (const b of world.data.buildings) {
      if (!b.campus) continue;
      const rings = [flatToRing(b.outer), ...b.holes.map(flatToRing)];
      const minH = b.minH || 0;
      if (b.style === 'canopy') {
        // roof slab only; the columns are separate cylinders
        const ring = rings[0];
        const verts = [], idx = [];
        const tris = THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), []);
        for (const [x, z] of ring) verts.push(x, b.h - 0.2, z);
        for (const [x, z] of ring) verts.push(x, b.h, z);
        const n = ring.length;
        for (const t of tris) idx.push(t[0], t[1], t[2], t[0] + n, t[2] + n, t[1] + n);
        for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(i, j, j + n, i, j + n, i + n); }
        W.createCollider(R.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(idx)).setCollisionGroups(sg), fixed);
        continue;
      }
      const verts = [], idx = [];
      const top = b.h + (b.roof === 'pyramid' ? 0 : 0);
      for (const ring of rings) {
        const base = verts.length / 3, n = ring.length;
        for (const [x, z] of ring) verts.push(x, minH, z);
        for (const [x, z] of ring) verts.push(x, top, z);
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          idx.push(base + i, base + j, base + j + n, base + i, base + j + n, base + i + n);
        }
      }
      // roof and floor caps
      const shape = rings[0].map(([x, z]) => new THREE.Vector2(x, z));
      const holes = rings.slice(1).map((r) => r.map(([x, z]) => new THREE.Vector2(x, z)));
      const tris = THREE.ShapeUtils.triangulateShape(shape, holes);
      const capBase = verts.length / 3;
      const all = shape.concat(...holes);
      for (const v of all) verts.push(v.x, top, v.y);
      for (const v of all) verts.push(v.x, minH, v.y);
      const m = all.length;
      for (const t of tris) idx.push(capBase + t[0], capBase + t[1], capBase + t[2], capBase + m + t[0], capBase + m + t[2], capBase + m + t[1]);
      if (b.roof === 'pyramid' && b.roofHeight) {
        // the roof itself as a convex hull, so things can bounce off it
        const pts = [];
        for (const [x, z] of rings[0]) pts.push(x, top, z);
        const c = rings[0].reduce((a, p) => [a[0] + p[0] / rings[0].length, a[1] + p[1] / rings[0].length], [0, 0]);
        pts.push(c[0], top + b.roofHeight, c[1]);
        const hull = R.ColliderDesc.convexHull(new Float32Array(pts));
        if (hull) W.createCollider(hull.setCollisionGroups(sg), fixed);
      }
      const desc = R.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(idx), R.TriMeshFlags.FIX_INTERNAL_EDGES);
      W.createCollider(desc.setCollisionGroups(sg).setFriction(0.7), fixed);
    }
    // boundary wall: real brick wall, plus a tall invisible barrier so cars cannot jump out
    // (its handles are kept so a helicopter's rotor-strike rays can ignore it)
    this.barrier = new Set();
    const ring = world.campusRing;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const ang = Math.atan2(bz - az, bx - ax);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -ang);
      // push the barrier slightly outward so the inside face matches the drawn wall
      this.barrier.add(W.createCollider(R.ColliderDesc.cuboid(L / 2 + 0.2, 30, 0.3).setTranslation((ax + bx) / 2, 30, (az + bz) / 2).setRotation(q).setCollisionGroups(sg).setFriction(0.4), fixed).handle);
    }
    // trunks, lamp posts, benches, tables
    for (const t of world.trunks || []) W.createCollider(R.ColliderDesc.cylinder(3, t.r).setTranslation(t.x, 3, t.z).setCollisionGroups(sg), fixed);
    const P = world.props;
    if (P) {
      for (const l of P.lamps) W.createCollider(R.ColliderDesc.cylinder(2.3, 0.09).setTranslation(l.x, 2.3, l.z).setCollisionGroups(sg), fixed);
      for (const b of P.benches) W.createCollider(R.ColliderDesc.cuboid(0.9, 0.45, 0.25).setTranslation(b.x, 0.45, b.z).setRotation(yawQ(b.heading)).setCollisionGroups(sg), fixed);
      for (const b of P.bins) W.createCollider(R.ColliderDesc.cylinder(0.4, 0.24).setTranslation(b.x, 0.4, b.z).setCollisionGroups(sg), fixed);
      for (const b of P.bollards || []) W.createCollider(R.ColliderDesc.cylinder(0.45, 0.11).setTranslation(b.x, 0.45, b.z).setCollisionGroups(sg), fixed);
      for (const t of P.tables) W.createCollider(R.ColliderDesc.cuboid(0.9, 0.4, 0.8).setTranslation(t.x, 0.4, t.z).setRotation(yawQ(t.heading)).setCollisionGroups(sg), fixed);
    }
    for (const c of world.columns || []) W.createCollider(R.ColliderDesc.cylinder(c.h / 2, 0.14).setTranslation(c.x, c.h / 2, c.z).setCollisionGroups(sg), fixed);
    this.fixed = fixed;
  }
}

export const yawQ = (h) => {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), h || 0);
  return { x: q.x, y: q.y, z: q.z, w: q.w };
};

export { RAPIER, pointInRing };
