// 2D collision on the ground plane: building walls and the campus wall are segments, tree trunks
// and columns are circles. A uniform grid keeps lookups to a handful of shapes.
import { pointInRing, closestOnSegment } from './geom.js';

const CELL = 8;

export class CollisionWorld {
  constructor() {
    this.cells = new Map();
    this.solids = []; // building polygons, for "is this point inside a building" (camera)
  }
  key(cx, cz) { return cx * 73856093 ^ cz * 19349663; }
  insert(item, x0, z0, x1, z1) {
    const ax = Math.floor(Math.min(x0, x1) / CELL), bx = Math.floor(Math.max(x0, x1) / CELL);
    const az = Math.floor(Math.min(z0, z1) / CELL), bz = Math.floor(Math.max(z0, z1) / CELL);
    for (let i = ax; i <= bx; i++)
      for (let j = az; j <= bz; j++) {
        const k = this.key(i, j);
        if (!this.cells.has(k)) this.cells.set(k, []);
        this.cells.get(k).push(item);
      }
  }
  addRing(ring, h = 99, minH = 0) {
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
      this.insert({ t: 's', ax, az, bx, bz, h, minH }, ax, az, bx, bz);
    }
  }
  addSolid(s) {
    const xs = s.rings[0].map((p) => p[0]), zs = s.rings[0].map((p) => p[1]);
    const item = { t: 'p', ...s, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
    this.solids.push(item);
    this.insert(item, item.x0, item.z0, item.x1, item.z1);
    if (!s.canopy) for (const r of s.rings) this.addRing(r, s.h, s.minH);
  }
  addCircle(x, z, r, h = 99) {
    this.insert({ t: 'c', x, z, r, h }, x - r, z - r, x + r, z + r);
  }
  near(x, z, r) {
    const out = new Set();
    const ax = Math.floor((x - r) / CELL), bx = Math.floor((x + r) / CELL);
    const az = Math.floor((z - r) / CELL), bz = Math.floor((z + r) / CELL);
    for (let i = ax; i <= bx; i++)
      for (let j = az; j <= bz; j++) {
        const c = this.cells.get(this.key(i, j));
        if (c) for (const it of c) out.add(it);
      }
    return out;
  }

  /**
   * Push a circle (x, z, radius r) at feet height y out of everything it overlaps.
   * Returns the corrected position and whether anything was hit.
   */
  resolve(x, z, r, y = 0, height = 1.8) {
    let hit = false;
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      for (const it of this.near(x, z, r + 0.5)) {
        if (it.t === 'p') continue;
        if (y >= it.h - 0.05 || y + height <= (it.minH || 0)) continue; // jumped over / walked under
        if (it.t === 's') {
          const c = closestOnSegment(x, z, it.ax, it.az, it.bx, it.bz);
          if (c.d < r) {
            const d = c.d || 1e-6;
            const nx = c.d ? (x - c.x) / d : 0, nz = c.d ? (z - c.z) / d : 1;
            x = c.x + nx * r;
            z = c.z + nz * r;
            moved = hit = true;
          }
        } else if (it.t === 'c') {
          const dx = x - it.x, dz = z - it.z, d = Math.hypot(dx, dz);
          if (d < r + it.r) {
            const k = (r + it.r) / (d || 1e-6);
            x = it.x + (d ? dx : 1) * k;
            z = it.z + (d ? dz : 0) * k;
            moved = hit = true;
          }
        }
      }
      if (!moved) break;
    }
    return { x, z, hit };
  }

  /** Is (x, y, z) inside a building volume? Used to keep the camera out of walls. */
  inside(x, y, z) {
    for (const it of this.near(x, z, 0)) {
      if (it.t !== 'p' || it.canopy) continue;
      if (x < it.x0 || x > it.x1 || z < it.z0 || z > it.z1 || y > it.h + 0.3 || y < it.minH) continue;
      if (pointInRing(x, z, it.rings[0]) && !it.rings.slice(1).some((h) => pointInRing(x, z, h))) return it;
    }
    return null;
  }

  /** Height of the highest roof under (x, z), for landing on low roofs and canopies. */
  groundAt(x, z, y) {
    let g = 0;
    for (const it of this.near(x, z, 0)) {
      if (it.t !== 'p') continue;
      if (x < it.x0 || x > it.x1 || z < it.z0 || z > it.z1) continue;
      if (it.h <= y + 0.35 && it.h > g && pointInRing(x, z, it.rings[0]) && !it.rings.slice(1).some((h) => pointInRing(x, z, h))) g = it.h;
    }
    return g;
  }
}
