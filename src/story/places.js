// Where story things happen. A place spec resolves to a frame {x, z, h}: a point on the ground and a
// heading (0 = north, anticlockwise, the game's convention). For a building the point is a clear spot
// just outside its wall and h faces out of the building, so [name, right, forward] offsets put people
// in front of the facade and cameras further out see the building behind them.
//
// Specs:
//   'Library'                      a named building (world.places with an outline), by name prefix
//   'poi:Cricket Ground'           a point of interest (h = 0, north)
//   'here'                         the controlled player (h = their heading)
//   'gate'                         just inside the main gate, facing into campus
//   { int, spot, or }              an interior spot from game.interiors (if that system exists),
//                                  else the fallback spec `or`
//   { x, z, h }                    a raw frame
//   [spec, right, forward, faceDeg] an offset in the frame of spec (faceDeg turns h; 180 faces back)
import { closestOnSegment, ringCentroid } from '../core/geom.js';

const D2R = Math.PI / 180;

/** World point of an offset (right, forward) in a frame. */
export function inFrame(F, r = 0, f = 0) {
  const c = Math.cos(F.h), s = Math.sin(F.h);
  return { x: F.x + r * c - f * s, z: F.z - r * s - f * c };
}

/** Heading that looks from a to b. */
export const headingTo = (ax, az, bx, bz) => Math.atan2(-(bx - ax), -(bz - az));

export class Places {
  constructor(game) {
    this.game = game;
    this.cache = new Map();
  }

  /** Forget cached building frames (they depend on which side you approached from). */
  reset() { this.cache.clear(); }

  /** Resolve a spec to {x, z, h, interior?}. Returns null if nothing matches. */
  resolve(spec, from = null) {
    const g = this.game;
    if (spec == null) return null;
    if (Array.isArray(spec)) {
      const F = this.resolve(spec[0], from);
      if (!F) return null;
      const p = inFrame(F, spec[1] || 0, spec[2] || 0);
      const out = { x: p.x, z: p.z, h: F.h + (spec[3] || 0) * D2R, interior: F.interior };
      return F.interior ? out : this.clear(out);
    }
    if (typeof spec === 'object') {
      if ('int' in spec) {
        const s = g.interiors?.spot?.(spec.int, spec.spot);
        if (s && Number.isFinite(s.x) && Number.isFinite(s.z)) return { x: s.x, z: s.z, y: s.y || 0, h: s.heading ?? s.h ?? 0, interior: spec.int };
        return this.resolve(spec.or, from);
      }
      if (Number.isFinite(spec.x)) return { x: spec.x, z: spec.z, h: spec.h || 0 };
      return null;
    }
    if (spec === 'here') {
      const p = g.player;
      const v = p.vehicle;
      return { x: v ? v.pos.x : p.pos.x, z: v ? v.pos.z : p.pos.z, h: v ? v.heading : p.heading };
    }
    if (spec === 'gate') {
      const s = g.mainGateSpot?.() || { x: 0, z: 0, h: 0 };
      return { x: s.x, z: s.z, h: s.h };
    }
    const key = `${spec}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const F = spec.startsWith('poi:') ? this.poi(spec.slice(4)) : this.building(spec, from) || this.poi(spec);
    if (F) this.cache.set(key, F);
    return F;
  }

  poi(name) {
    const W = this.game.world;
    const n = name.toLowerCase();
    const p = (W.data.pois || []).find((q) => q.name?.toLowerCase() === n) || (W.data.pois || []).find((q) => q.name?.toLowerCase().startsWith(n));
    if (p) {
      const c = p.c || [p.x, p.z];
      return this.clear({ x: c[0], z: c[1], h: 0 });
    }
    const pl = W.places.find((q) => q.name.toLowerCase().startsWith(n)) || W.places.find((q) => q.name.toLowerCase().includes(n));
    return pl ? this.clear({ x: pl.c[0], z: pl.c[1], h: 0 }) : null;
  }

  /** A clear spot just outside a named building, on the side facing `from` (default: campus middle). */
  building(name, from) {
    const W = this.game.world;
    const n = name.toLowerCase();
    const pl = W.places.find((p) => p.ring && p.name.toLowerCase().startsWith(n)) || W.places.find((p) => p.ring && p.name.toLowerCase().includes(n));
    if (!pl) return null;
    const r = pl.ring;
    const [cx, cz] = ringCentroid(r);
    const fx = from ? from[0] : cx * 0.6, fz = from ? from[1] : cz * 0.6; // towards the middle of campus
    let best = null;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      const c = closestOnSegment(fx, fz, a[0], a[1], b[0], b[1]);
      if (!best || c.d < best.d) best = c;
    }
    // outward normal of the wall (away from the centroid)
    let dx = best.x - cx, dz = best.z - cz;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    for (let off = 3; off < 30; off += 1) {
      const x = best.x + dx * off, z = best.z + dz * off;
      if (!W.collision.resolve(x, z, 1.2).hit && !W.collision.inside(x, 1, z)) return { x, z, h: Math.atan2(-dx, -dz), name: pl.name };
    }
    return { x: best.x + dx * 4, z: best.z + dz * 4, h: Math.atan2(-dx, -dz), name: pl.name };
  }

  /** Nudge a point out of walls and back inside campus. */
  clear(p, radius = 0.45) {
    const W = this.game.world;
    let { x, z } = p;
    if (W.collision.inside(x, 1, z) || W.collision.resolve(x, z, radius).hit) {
      // spiral out to the nearest free spot
      outer: for (let rr = 0.5; rr < 14; rr += 0.5) {
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          const nx = x + Math.cos(a) * rr, nz = z + Math.sin(a) * rr;
          if (!W.collision.inside(nx, 1, nz) && !W.collision.resolve(nx, nz, radius).hit) { x = nx; z = nz; break outer; }
        }
      }
    }
    return { ...p, x, z };
  }
}
