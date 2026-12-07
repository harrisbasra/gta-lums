// What the tyres are standing on. The campus is flat, so a 1 m grid rasterised once from
// campus.json (lawns, pitches, parking, roads, paths) answers "asphalt or grass?" in O(1).
//
// Friction is the peak tyre-road coefficient relative to dry asphalt (1.0); rolling resistance
// coefficients are the usual passenger-tyre figures (J.Y. Wong, "Theory of Ground Vehicles", 4th ed.,
// table 1.2-1.3: 0.010-0.015 on asphalt/concrete, ~0.05-0.08 on grass / medium-hard soil).
import { flatToRing } from '../core/geom.js';

export const SURFACES = [
  { name: 'dirt', mu: 0.68, crr: 0.04, rough: 0.012 }, // DHA dust outside, bare ground
  { name: 'grass', mu: 0.58, crr: 0.06, rough: 0.015 }, // campus lawns: ~0.58 of asphalt
  { name: 'asphalt', mu: 1.0, crr: 0.012, rough: 0 },
  { name: 'paving', mu: 0.85, crr: 0.015, rough: 0.004 }, // brick / concrete pavers
  { name: 'turf', mu: 0.62, crr: 0.05, rough: 0.008 }, // pitches
  { name: 'water', mu: 0.3, crr: 0.25, rough: 0.02 },
  { name: 'concrete', mu: 0.95, crr: 0.012, rough: 0 }, // roofs, kerbs, anything raised
];
const S = { dirt: 0, grass: 1, asphalt: 2, paving: 3, turf: 4, water: 5, concrete: 6 };
const AREA = { grass: S.grass, field: S.grass, wood: S.grass, pitch: S.turf, parking: S.asphalt, water: S.water, plaza: S.paving };
const PATHS = new Set(['footway', 'path', 'cycleway', 'steps', 'pedestrian']);

export class SurfaceMap {
  constructor(data, cell = 1) {
    this.cell = cell;
    const ring = flatToRing(data.campus);
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    this.x0 = Math.floor(Math.min(...xs) - 40);
    this.z0 = Math.floor(Math.min(...zs) - 40);
    this.nx = Math.ceil((Math.max(...xs) + 40 - this.x0) / cell);
    this.nz = Math.ceil((Math.max(...zs) + 40 - this.z0) / cell);
    this.g = new Uint8Array(this.nx * this.nz); // 0 = dirt outside
    this.fill([ring], S.grass); // campus default: lawn
    for (const a of data.areas) {
      const code = AREA[a.kind];
      if (code == null) continue;
      this.fill([flatToRing(a.outer), ...(a.holes || []).map(flatToRing)], code);
    }
    for (const r of data.roads) {
      const path = PATHS.has(r.kind);
      const code = path ? (r.surface === 'dirt' || r.surface === 'ground' || r.surface === 'gravel' ? S.dirt : S.paving) : S.asphalt;
      this.stroke(r.pts, r.w / 2 + (path ? 0 : 0.3), code);
    }
  }

  /** Scanline fill of a polygon with holes (even-odd), at cell centres. */
  fill(rings, code) {
    let zmin = Infinity, zmax = -Infinity;
    for (const p of rings[0]) { zmin = Math.min(zmin, p[1]); zmax = Math.max(zmax, p[1]); }
    const c = this.cell;
    const j0 = Math.max(0, Math.floor((zmin - this.z0) / c)), j1 = Math.min(this.nz - 1, Math.ceil((zmax - this.z0) / c));
    const xs = [];
    for (let j = j0; j <= j1; j++) {
      const z = this.z0 + (j + 0.5) * c;
      xs.length = 0;
      for (const ring of rings) {
        for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
          const [ax, az] = ring[k], [bx, bz] = ring[i];
          if ((az > z) !== (bz > z)) xs.push(ax + ((z - az) * (bx - ax)) / (bz - az));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const i0 = Math.max(0, Math.ceil((xs[k] - this.x0) / c - 0.5)), i1 = Math.min(this.nx - 1, Math.floor((xs[k + 1] - this.x0) / c - 0.5));
        for (let i = i0; i <= i1; i++) this.g[j * this.nx + i] = code;
      }
    }
  }

  /** Mark cells within half-width hw of a polyline. */
  stroke(flat, hw, code) {
    const c = this.cell;
    for (let s = 0; s + 3 < flat.length; s += 2) {
      const ax = flat[s], az = flat[s + 1], bx = flat[s + 2], bz = flat[s + 3];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - hw - this.x0) / c)), i1 = Math.min(this.nx - 1, Math.ceil((Math.max(ax, bx) + hw - this.x0) / c));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - hw - this.z0) / c)), j1 = Math.min(this.nz - 1, Math.ceil((Math.max(az, bz) + hw - this.z0) / c));
      for (let j = j0; j <= j1; j++) {
        const z = this.z0 + (j + 0.5) * c;
        for (let i = i0; i <= i1; i++) {
          const x = this.x0 + (i + 0.5) * c;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
          const ex = ax + t * dx - x, ez = az + t * dz - z;
          if (ex * ex + ez * ez <= hw * hw) this.g[j * this.nx + i] = code;
        }
      }
    }
  }

  /** Surface at a ground point. y: height of the contact (raised contacts are concrete). */
  at(x, z, y = 0) {
    if (y > 0.25) return SURFACES[S.concrete];
    const i = Math.floor((x - this.x0) / this.cell), j = Math.floor((z - this.z0) / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return SURFACES[S.dirt];
    return SURFACES[this.g[j * this.nx + i]];
  }
}

/** Flat asphalt everywhere (for the headless sim). */
export const FLAT_ASPHALT = { at: () => SURFACES[S.asphalt] };
export { S as SURFACE_CODE };
