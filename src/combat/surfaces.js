// What a bullet hit: classify a ray hit into an impact kind for effects and sound
// ('brick' | 'concrete' | 'metal' | 'glass' | 'flesh' | 'ground' | 'grass' | 'water' | 'wood').
// Buildings use their facade style (wall material, storey height, window band) from styles.js,
// so a round through a window band has a fair chance of being glass, like on the real facades.
import { STYLES } from '../world/styles.js';
import { flatToRing, pointInRing } from '../core/geom.js';
import { ownerKind } from './util.js';

const GRASSY = new Set(['grass', 'pitch', 'field', 'park', 'garden', 'meadow']);

export class Surfaces {
  constructor(world) {
    this.world = world;
    // 2D grid of lawn / water polygons for ground hits
    this.cell = 24;
    this.grid = new Map();
    for (const a of world.data.areas || []) {
      const kind = a.kind === 'water' ? 'water' : GRASSY.has(a.kind) ? 'grass' : a.kind === 'parking' ? 'concrete' : null;
      if (!kind) continue;
      const ring = flatToRing(a.outer);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      const item = { ring, kind, x0, x1, z0, z1 };
      for (let i = Math.floor(x0 / this.cell); i <= Math.floor(x1 / this.cell); i++)
        for (let j = Math.floor(z0 / this.cell); j <= Math.floor(z1 / this.cell); j++) {
          const k = i * 7919 + j;
          if (!this.grid.has(k)) this.grid.set(k, []);
          this.grid.get(k).push(item);
        }
    }
    // roads are paved: a thin grid of segments (roads + footways)
    this.roads = [];
    for (const r of world.data.roads || []) {
      for (let i = 2; i < r.pts.length; i += 2) this.roads.push([r.pts[i - 2], r.pts[i - 1], r.pts[i], r.pts[i + 1], (r.w || 3) / 2]);
    }
  }

  groundKind(x, z) {
    const list = this.grid.get(Math.floor(x / this.cell) * 7919 + Math.floor(z / this.cell));
    if (list) for (const a of list) if (x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1 && pointInRing(x, z, a.ring)) return a.kind;
    // off the lawns: bare earth unless on a mapped road or path
    for (const [ax, az, bx, bz, hw] of this.roads) {
      if (Math.min(ax, bx) - hw > x || Math.max(ax, bx) + hw < x || Math.min(az, bz) - hw > z || Math.max(az, bz) + hw < z) continue;
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) < hw) return 'concrete';
    }
    return 'ground';
  }

  /** hit: physics.ray result. Returns an impact kind. */
  classify(hit) {
    const k = ownerKind(hit.owner);
    if (k === 'player' || k === 'ped' || k === 'ragdoll') return 'flesh';
    if (k === 'vehicle') return hit.point.y > 1.05 && Math.random() < 0.45 ? 'glass' : 'metal';
    if (hit.owner?.surface) return hit.owner.surface;
    const p = hit.point, n = hit.normal;
    if (p.y < 0.06 && n.y > 0.8) return this.groundKind(p.x, p.z);
    // a building? test a point just inside the surface
    const solid = this.world.collision.inside(p.x - n.x * 0.15, p.y - n.y * 0.15, p.z - n.z * 0.15);
    if (solid) {
      const b = this.world.data.buildings[solid.index];
      const st = STYLES[b?.style] || STYLES.campus;
      if (!st) return 'brick';
      if (n.y > 0.7) return 'concrete'; // flat roofs: concrete slab
      const sh = st.storeyHeight || 3.5;
      const win = st.window || (st.pattern && st.pattern.find((x) => x)) || null;
      const yl = (p.y - (solid.minH || 0)) % sh;
      if (win && yl > win.sill && yl < win.sill + win.h && Math.random() < Math.min(0.85, (win.w * (st.bays || 1)) / ((st.bayWidth || 3) * (st.bays || 1)))) return 'glass';
      return st.wall === 'plaster' ? 'concrete' : 'brick';
    }
    // tree trunks, lamp posts, bins, benches: thin things
    if (n.y > 0.8) return 'concrete';
    const trunk = this.world.trunks?.some((t) => Math.abs(t.x - p.x) < t.r + 0.1 && Math.abs(t.z - p.z) < t.r + 0.1);
    if (trunk) return 'wood';
    return p.y > 0.95 ? 'metal' : 'concrete';
  }
}
