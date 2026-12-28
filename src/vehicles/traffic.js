// Campus traffic. A road graph from the campus service roads (OSM polylines, endpoints and shared
// vertices snapped within 2 m), pruned to its 2-core so no car is ever sent into a dead end, and a
// driver that behaves like a campus driver:
//  - pure-pursuit steering on a lane 1.1 m left of the centreline (Pakistan drives on the left), a
//    speed controller held to the campus limit of ~20 km/h, slowing for bends;
//  - zebra crossings where the footways cross the roads: it stops for anyone on or stepping onto one;
//  - junctions (nodes where three or more roads meet): it gives way to whoever is already in the
//    junction or will get there first, and signals the turn it is about to make;
//  - rays ahead that stop it for anything in the way; honks when blocked, backs out when stuck;
//  - modes: cruising at random, a fixed loop with stops (the shuttle: stops, hazards on, people get on
//    and off), and parking (leaves the road for a free bay, parks nose in, the driver walks off);
//  - reactions to the player: swerves and honks at a car coming at it, gets out angry when rammed,
//    flees (fast, ignoring crossings) or bails out when shots go off nearby.
// The cars use exactly the same physics as yours.
import * as THREE from 'three';
import { G, groups } from '../core/physics.js';

const SNAP = 2.0;
export const CAMPUS_LIMIT = 20 / 3.6; // m/s, the campus speed limit (posted signs at LUMS: 20 km/h)
const FLEE_LIMIT = 50 / 3.6;
const LANE = 1.1;
const LOOK = groups(G.VEHICLE | G.CHAR, G.STATIC | G.VEHICLE | G.CHAR | G.RAGDOLL | G.PROP);
const JUNCTION_R = 6; // m: inside this a car is "in" the junction
const CROSS_R = 3.2; // m: a person this close to a crossing's centre is on it or about to step on

const wrap = (a) => ((((a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
const _a = new THREE.Vector3(), _c = new THREE.Vector3();

/** Segment intersection in the plane: parameter t on (a, b) or -1. */
function segHit(ax, az, bx, bz, cx, cz, dx, dz) {
  const rx = bx - ax, rz = bz - az, sx = dx - cx, sz = dz - cz;
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return -1;
  const t = ((cx - ax) * sz - (cz - az) * sx) / den, u = ((cx - ax) * rz - (cz - az) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
}

export class RoadGraph {
  constructor(data) {
    this.nodes = [];
    const cell = new Map();
    const key = (x, z) => `${Math.floor(x / SNAP)},${Math.floor(z / SNAP)}`;
    const nodeAt = (x, z) => {
      const cx = Math.floor(x / SNAP), cz = Math.floor(z / SNAP);
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          for (const n of cell.get(`${cx + i},${cz + j}`) || []) if (Math.hypot(n.x - x, n.z - z) < SNAP) return n;
        }
      const n = { id: this.nodes.length, x, z, next: new Set() };
      this.nodes.push(n);
      const k = key(x, z);
      if (!cell.has(k)) cell.set(k, []);
      cell.get(k).push(n);
      return n;
    };
    const roads = [];
    for (const r of data.roads) {
      if (!r.campus || !(r.kind === 'service' || r.kind === 'living_street')) continue;
      roads.push(r);
      let prev = null;
      for (let i = 0; i < r.pts.length; i += 2) {
        // split long straights so the graph has a node every ~25 m (finer route following)
        const x = r.pts[i], z = r.pts[i + 1];
        if (prev) {
          const L = Math.hypot(x - prev.x, z - prev.z);
          const n = Math.floor(L / 25);
          for (let k = 1; k <= n; k++) {
            const t = k / (n + 1);
            const m = nodeAt(prev.x + (x - prev.x) * t, prev.z + (z - prev.z) * t);
            if (m !== prev) { prev.next.add(m); m.next.add(prev); prev = m; }
          }
        }
        const nd = nodeAt(x, z);
        if (prev && nd !== prev) { prev.next.add(nd); nd.next.add(prev); }
        prev = nd;
      }
    }
    // 2-core: peel off dead ends repeatedly
    const alive = new Set(this.nodes);
    let changed = true;
    while (changed) {
      changed = false;
      for (const n of alive) {
        let deg = 0;
        for (const m of n.next) if (alive.has(m)) deg++;
        if (deg < 2) { alive.delete(n); changed = true; }
      }
    }
    this.core = alive.size > 6 ? [...alive] : this.nodes.filter((n) => n.next.size > 0);
    this.inCore = new Set(this.core);
    for (const n of this.nodes) {
      let deg = 0;
      for (const m of n.next) if (this.inCore.has(m)) deg++;
      n.junction = deg >= 3;
    }
    this.findCrossings(data, roads);
  }

  /**
   * Zebra crossings: where a campus footway or path crosses a service road (deduplicated within 8 m).
   * Each records the road direction and width, and is hung on the nearest graph edge so a driver can
   * look ahead along its route.
   */
  findCrossings(data, roads) {
    const out = [];
    const walks = data.roads.filter((r) => r.campus && (r.kind === 'footway' || r.kind === 'path' || r.kind === 'pedestrian'));
    for (const r of roads) {
      const p = r.pts;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
        for (const w of walks) {
          const q = w.pts;
          for (let k = 0; k + 3 < q.length; k += 2) {
            const t = segHit(ax, az, bx, bz, q[k], q[k + 1], q[k + 2], q[k + 3]);
            if (t < 0) continue;
            const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
            if (out.some((c) => Math.hypot(c.x - x, c.z - z) < 8)) continue;
            const L = Math.hypot(bx - ax, bz - az) || 1;
            out.push({ x, z, dx: (bx - ax) / L, dz: (bz - az) / L, w: Math.max(5, r.w || 6), busy: false });
          }
        }
      }
    }
    this.crossings = out;
    // hang them on edges (both directions share one list, keyed by the pair of node ids)
    this.edgeCross = new Map();
    for (const c of out) {
      let best = null, bd = 4;
      for (const n of this.core) {
        if (Math.abs(n.x - c.x) > 60 || Math.abs(n.z - c.z) > 60) continue;
        for (const m of n.next) {
          if (!this.inCore.has(m) || m.id < n.id) continue;
          const dx = m.x - n.x, dz = m.z - n.z, L2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((c.x - n.x) * dx + (c.z - n.z) * dz) / L2));
          const d = Math.hypot(n.x + dx * t - c.x, n.z + dz * t - c.z);
          if (d < bd) { bd = d; best = [n, m]; }
        }
      }
      if (best) {
        const k = best[0].id < best[1].id ? `${best[0].id}-${best[1].id}` : `${best[1].id}-${best[0].id}`;
        if (!this.edgeCross.has(k)) this.edgeCross.set(k, []);
        this.edgeCross.get(k).push(c);
      }
    }
  }

  crossingsOn(a, b) {
    return this.edgeCross.get(a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`);
  }

  /** The core node nearest a point (within maxD), or null. */
  nearest(x, z, maxD = 80) {
    let best = null, bd = maxD;
    for (const n of this.core) { const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = n; } }
    return best;
  }

  /** Shortest path (node list, inclusive) through the core, avoiding the U-turn back to `prev`. */
  path(from, to, prev = null) {
    if (from === to) return [from];
    const dist = new Map([[from, 0]]), back = new Map(), open = [from], done = new Set();
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (dist.get(open[i]) < dist.get(open[bi])) bi = i;
      const n = open.splice(bi, 1)[0];
      if (n === to) break;
      done.add(n);
      for (const m of n.next) {
        if (!this.inCore.has(m) || done.has(m) || (n === from && m === prev)) continue;
        const d = dist.get(n) + Math.hypot(m.x - n.x, m.z - n.z);
        if (d < (dist.get(m) ?? Infinity)) { dist.set(m, d); back.set(m, n); if (!open.includes(m)) open.push(m); }
      }
    }
    if (!back.has(to)) return null;
    const out = [to];
    for (let n = to; back.has(n); n = back.get(n)) out.push(back.get(n));
    return out.reverse();
  }

  /** A next node after (prev -> cur), avoiding U-turns, preferring gentle turns a little. */
  pick(prev, cur) {
    const opts = [...cur.next].filter((m) => m !== prev && this.inCore.has(m));
    if (!opts.length) return prev;
    if (!prev || opts.length === 1) return opts[Math.floor(Math.random() * opts.length)];
    const h0 = Math.atan2(cur.x - prev.x, cur.z - prev.z);
    const w = opts.map((m) => {
      const d = Math.abs(wrap(Math.atan2(m.x - cur.x, m.z - cur.z) - h0));
      return 1 + Math.cos(d);
    });
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < opts.length; i++) if ((r -= w[i]) <= 0) return opts[i];
    return opts[0];
  }

  /** One merged mesh of zebra stripes for every crossing (one draw call). */
  crossingMesh() {
    const pos = [];
    for (const c of this.crossings) {
      const ax = c.dx, az = c.dz, px = -az, pz = ax; // along the road, across it
      const half = c.w / 2 - 0.4;
      for (let s = -half; s < half - 0.2; s += 1.0) {
        // a stripe 0.5 m wide (across), 3 m long (along the road), as zebra crossings are painted
        const x0 = c.x + px * s, z0 = c.z + pz * s, x1 = c.x + px * (s + 0.5), z1 = c.z + pz * (s + 0.5);
        const q = [[x0 - ax * 1.5, z0 - az * 1.5], [x1 - ax * 1.5, z1 - az * 1.5], [x1 + ax * 1.5, z1 + az * 1.5], [x0 + ax * 1.5, z0 + az * 1.5]];
        for (const i of [0, 2, 1, 0, 3, 2]) pos.push(q[i][0], 0.03, q[i][1]);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    // fix winding so the stripes face up
    const n = g.attributes.normal;
    if (n.count && n.getY(0) < 0) {
      const p = g.attributes.position.array;
      for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; }
      g.computeVertexNormals();
    }
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xe8e6de, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    m.receiveShadow = true;
    m.name = 'zebra-crossings';
    return m;
  }
}

/** The AI behind the wheel of one traffic car. Writes v.ctl (and v.signal) every frame. */
export class TrafficDriver {
  /** opts: { loop: [nodes], stops: Set(nodes), park: bay } */
  constructor(graph, vehicle, from, to, opts = {}) {
    this.g = graph;
    this.v = vehicle;
    this.loop = opts.loop || null;
    this.stops = opts.stops || null;
    this.loopI = 0;
    this.route = [from, to];
    if (this.loop) this.loopI = Math.max(0, this.loop.indexOf(to));
    // heading for a bay: route to the road node nearest it first (then cruise on if it was taken)
    this.parkPath = null;
    if (opts.park) {
      const pn = graph.nearest(opts.park.x, opts.park.z, 40);
      const path = pn && graph.path(to, pn, from);
      if (path) this.parkPath = path.slice(1);
    }
    while (this.route.length < 7) this.extend();
    this.stuck = 0;
    this.reverseT = 0;
    this.lost = 0;
    this.hornT = 0;
    this.blocked = 0;
    this.waitT = 0; // at a shuttle stop
    this.lastStop = null;
    this.flee = 0;
    this.swerve = 0;
    this.swerveDir = 0;
    this.angry = 0;
    this.park = opts.park || null; // { x, z, h } bay to park in, once the route passes near it
    if (this.park && !this.parkPath) { this.park.claim = null; this.park = null; }
    this.parkPhase = 0; // 0 driving, 1 heading for the aisle, 2 nosing in, 3 parked
    this.parkT = 0;
    this.thinkT = Math.random() * 0.2;
    this.yieldT = 0;
    this.crossStop = Infinity;
    this.yieldStop = Infinity;
    this.cruise = CAMPUS_LIMIT * (0.85 + Math.random() * 0.2); // some drive a little under, some at the limit
  }

  extend() {
    const n = this.route.length;
    if (this.parkPath?.length) { const nx = this.parkPath.shift(); if (nx !== this.route[n - 1]) { this.route.push(nx); return; } }
    if (this.loop) {
      this.loopI = (this.loopI + 1) % this.loop.length;
      const nx = this.loop[this.loopI];
      if (nx !== this.route[n - 1]) this.route.push(nx);
      else this.route.push(this.g.pick(this.route[n - 2], this.route[n - 1]));
      return;
    }
    this.route.push(this.g.pick(this.route[n - 2], this.route[n - 1]));
  }

  /** Lane point: on segment a->b at parameter t, shifted LANE to the left of travel. */
  lanePoint(a, b, t, out) {
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
    // left of travel direction d is (d.z, -d.x) in this frame (x east, z south, seen from above)
    return out.set(a.x + dx * t + (dz / L) * LANE, 0, a.z + dz * t - (dx / L) * LANE);
  }

  update(dt, sys) {
    const v = this.v, p = v.pos;
    if (this.parkPhase) return this.parking(dt, sys);
    const R = this.route;
    // advance along the route: drop a segment once we are past its end
    for (let k = 0; k < 3; k++) {
      const a = R[0], b = R[1];
      const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1;
      const t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / L2;
      if (t > 1 || Math.hypot(p.x - b.x, p.z - b.z) < 2.5) { R.shift(); this.extend(); } else break;
    }
    const a = R[0], b = R[1];
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (L * L)));
    const off = Math.abs((p.x - a.x) * dz - (p.z - a.z) * dx) / L;
    this.lost = off > 10 ? this.lost + dt : 0;
    // look-ahead point along the route (pure pursuit)
    const speed = Math.abs(v.speed);
    let need = Math.max(4.5, Math.min(12, 3 + speed * 0.9));
    let i = 0, tt = t;
    const tgt = _a;
    for (;;) {
      const s0 = R[i], s1 = R[i + 1];
      const segL = Math.hypot(s1.x - s0.x, s1.z - s0.z) || 1;
      const rem = (1 - tt) * segL;
      if (rem >= need || i + 2 >= R.length) { this.lanePoint(s0, s1, Math.min(1, tt + need / segL), tgt); break; }
      need -= rem;
      i++;
      tt = 0;
    }
    // vehicle frame
    const h = v.heading;
    const fx = -Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
    const ex = tgt.x - p.x, ez = tgt.z - p.z;
    const lx = ex * rx + ez * rz, lz = ex * fx + ez * fz;
    const curv = (2 * lx) / Math.max(1, lx * lx + lz * lz);
    let steer = Math.atan(v.WB * curv) / v.lock;
    // target speed: limit (or fleeing), bends ahead (lateral accel <= 1.8 m/s^2), obstacles
    this.flee = Math.max(0, this.flee - dt);
    let vt = this.flee > 0 ? FLEE_LIMIT : this.cruise;
    let dist = (1 - t) * L;
    let signal = 0;
    for (let k = 1; k + 1 < R.length && dist < 28; k++) {
      const p0 = R[k - 1], p1 = R[k], p2 = R[k + 1];
      const h1 = Math.atan2(p1.x - p0.x, p1.z - p0.z), h2 = Math.atan2(p2.x - p1.x, p2.z - p1.z);
      const turn = Math.abs(wrap(h2 - h1));
      if (turn > 0.25) {
        const rad = Math.max(3, 6 / Math.max(0.05, Math.tan(turn / 2))); // a ~6 m fillet radius
        const vb = Math.sqrt(1.8 * rad);
        vt = Math.min(vt, Math.sqrt(vb * vb + 2 * 1.5 * dist)); // brake gently (1.5 m/s^2) into it
      }
      // indicate a real turn at a junction (or a sharp bend) in the next ~25 m: + left, - right
      if (!signal && turn > 0.5 && (p1.junction || turn > 1.0) && dist < 25) {
        const d1x = p1.x - p0.x, d1z = p1.z - p0.z, d2x = p2.x - p1.x, d2z = p2.z - p1.z;
        signal = d1z * d2x - d1x * d2z > 0 ? 1 : -1;
      }
      dist += Math.hypot(p2.x - p1.x, p2.z - p1.z);
    }
    v.signal = this.waitT > 0 ? 0 : signal;
    if (lz < 0) vt = Math.min(vt, 2.5); // target behind: turn around slowly
    // rules of the road, a few times a second: crossings, junctions, the shuttle's stops, parking
    if ((this.thinkT -= dt) <= 0) {
      this.thinkT = 0.15;
      this.crossStop = this.flee > 0 ? Infinity : this.crossingAhead(sys, t, L);
      this.yieldStop = this.flee > 0 ? Infinity : this.junctionAhead(sys, t, L);
      this.react(sys);
      if (this.park && !this.parkPhase) this.maybeStartParking(sys);
    }
    const stopAt = Math.min(this.crossStop, this.yieldStop);
    // brake to the line at ~1.6 m/s^2 (a gentle stop), creeping the last half metre
    this.brakeHard = 0;
    if (stopAt < Infinity) {
      vt = Math.min(vt, stopAt < 0.4 ? 0 : Math.sqrt(2 * 1.6 * stopAt) * 0.85);
      // the deceleration it now needs to stop on the line; past ~1 m/s^2 press the brake for it
      const need = (speed * speed) / (2 * Math.max(0.3, stopAt));
      if (need > 1.0) this.brakeHard = Math.min(1, need / 3.5);
    }
    // the shuttle: brake for its stop, wait there with the hazards on while people get on and off
    if (this.stops) {
      vt = this.stopsAhead(dt, sys, t, L, vt);
      if (this.stopDist < Infinity) {
        const need = (speed * speed) / (2 * Math.max(0.3, this.stopDist));
        if (need > 1.0) this.brakeHard = Math.max(this.brakeHard, Math.min(1, need / 3.5));
      }
    }
    // obstacles: three rays from the front bumper at chest height, along the pursuit direction
    const look = 3 + speed * 1.2 + (speed * speed) / 6;
    const hit = this.probe(sys, look, steer);
    if (hit < Infinity) {
      vt = Math.min(vt, Math.max(0, (hit - 2.5) * 0.7));
      this.blocked += dt;
    } else this.blocked = 0;
    // swerving away from a car coming at us
    if (this.swerve > 0) {
      this.swerve -= dt;
      steer = Math.max(-1, Math.min(1, steer + this.swerveDir * 0.9));
      vt = Math.min(vt, speed * 0.6);
    }
    // stuck: honk, then back out
    if (this.reverseT > 0) {
      this.reverseT -= dt;
      v.ctl.y = -0.5;
      v.ctl.x = -Math.sign(steer || 1);
      v.ctl.handbrake = false;
      return;
    }
    const waiting = stopAt < 8 || this.waitT > 0;
    if (vt > 1 && speed < 0.4 && !waiting) this.stuck += dt; else this.stuck = 0;
    if (this.blocked > (this.flee > 0 ? 0.8 : 4) && (this.hornT -= dt) <= 0) { this.hornT = (this.flee > 0 ? 1.5 : 4) + Math.random() * 3; sys.honk(v); }
    if (this.stuck > 6 || (this.blocked > 14 && hit < 6)) { this.reverseT = 2; this.stuck = 0; this.blocked = 0; }
    this.drive(vt, steer);
  }

  /** Speed controller (P + feed-forward), brakes when well over; held on the brake at a standstill. */
  drive(vt, steer) {
    const v = this.v, speed = Math.abs(v.speed);
    const err = vt - v.speed;
    let y = err > -0.3 ? Math.max(0, Math.min(1, 0.2 + err * 0.45)) : 0;
    if (err < -0.8) y = -Math.min(1, -err * 0.35);
    if (this.brakeHard && v.speed > 0.5) y = Math.min(y, -this.brakeHard);
    if (vt < 0.3 && speed < 1.0) y = -0.15; // hold on the brake (gentle, so it does not select reverse)
    if (v.gear < 0) y = Math.abs(y);
    v.ctl.y = y;
    v.ctl.x = Math.max(-1, Math.min(1, steer));
    v.ctl.handbrake = false;
  }

  /** Distance to stop short of the next zebra crossing someone is on or about to step onto (or Infinity). */
  crossingAhead(sys, t, L) {
    const R = this.route, game = sys.game, peds = game.peds?.list;
    const pl = game.player;
    // distances from the front bumper, not the centre of the car
    let dist = -t * L + this.v.model.headZ;
    for (let k = 0; k + 1 < R.length && dist < 26; k++) {
      const a = R[k], b = R[k + 1];
      const segL = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const list = this.g.crossingsOn(a, b);
      if (list) for (const c of list) {
        const along = ((c.x - a.x) * (b.x - a.x) + (c.z - a.z) * (b.z - a.z)) / segL;
        const d = dist + along - 2.5 - 1.5; // stop line ~1.5 m before the stripes (which are 3 m wide)
        if (d < -2.5 || d > 24) continue;
        let busy = false;
        if (peds) for (const p of peds) {
          if (!p.active || p.dead || p.ragdoll) continue;
          if (Math.abs(p.pos.x - c.x) < CROSS_R + 1 && Math.abs(p.pos.z - c.z) < CROSS_R + 1 && Math.hypot(p.pos.x - c.x, p.pos.z - c.z) < CROSS_R) { busy = true; break; }
        }
        if (!busy && pl && !pl.vehicle && !pl.dead && Math.hypot(pl.pos.x - c.x, pl.pos.z - c.z) < CROSS_R) busy = true;
        c.busy = busy;
        if (busy) return Math.max(0, d);
      }
      dist += segL;
    }
    return Infinity;
  }

  /**
   * Give way at the next junction: wait at a stop line ~6 m out if another car is in the junction, or
   * is closer to it and coming (ties: the lower id goes). Returns the distance to stop in, or Infinity.
   */
  junctionAhead(sys, t, L) {
    const R = this.route, v = this.v;
    let dist = (1 - t) * L + v.model.headZ;
    let J = null;
    for (let k = 1; k < R.length - 1 && dist < 18; k++) {
      if (R[k].junction) { J = R[k]; break; }
      dist += Math.hypot(R[k + 1].x - R[k].x, R[k + 1].z - R[k].z);
    }
    const myD = J ? Math.hypot(v.pos.x - J.x, v.pos.z - J.z) : Infinity;
    if (!J || myD < JUNCTION_R) { this.yieldT = 0; return Infinity; } // none ahead, or already in it: go
    const others = sys.traffic;
    const pv = sys.game.player.vehicle;
    let wait = false;
    const check = (o) => {
      if (o === v || o.dead || !o.body) return;
      const d = Math.hypot(o.pos.x - J.x, o.pos.z - J.z);
      if (d > 16) return;
      const sp = Math.abs(o.speed);
      if (d < JUNCTION_R && sp > 0.3) { wait = true; return; }
      // coming towards it?
      const toJx = J.x - o.pos.x, toJz = J.z - o.pos.z;
      const fx = -Math.sin(o.heading), fz = -Math.cos(o.heading);
      if ((toJx * fx + toJz * fz) / (d || 1) < 0.5 || sp < 1) return;
      if (o.ai?.yieldStop < Infinity) return; // it is giving way already
      if (d / Math.max(1, sp) < myD / Math.max(1, Math.abs(v.speed)) - 0.4 || (Math.abs(d - myD) < 1 && (o.id ?? 0) < (v.id ?? 0))) wait = true;
    };
    for (const o of others) { check(o); if (wait) break; }
    if (!wait && pv) check(pv);
    // never wait forever (a deadlock costs less than a frozen junction)
    if (wait) { this.yieldT += 0.15; if (this.yieldT > 7) wait = false; } else this.yieldT = 0;
    return wait ? Math.max(0, dist - JUNCTION_R) : Infinity;
  }

  /** The shuttle's stops: slow to the stop, wait ~10 s (hazards on), let people on and off. */
  stopsAhead(dt, sys, t, L, vt) {
    const R = this.route, v = this.v;
    if (this.waitT > 0) {
      this.waitT -= dt;
      v.hazard = true;
      if (this.waitT <= 0) { v.hazard = false; sys.shuttleDepart?.(v); }
      return 0;
    }
    this.stopDist = Infinity;
    let dist = (1 - t) * L;
    for (let k = 1; k < R.length && dist < 30; k++) {
      const n = R[k];
      if (this.stops.has(n) && n !== this.lastStop) {
        // pull up ~4 m short of the stop's node (the route moves on 2.5 m from a node)
        const d = dist - 4;
        if (d < 1.5 && Math.abs(v.speed) < 1.2) {
          this.lastStop = n;
          this.waitT = 9 + Math.random() * 4;
          sys.shuttleArrive?.(v, n);
          return 0;
        }
        this.stopDist = Math.max(0, d);
        return Math.min(vt, d < 0.5 ? 0 : Math.sqrt(2 * 1.2 * d) * 0.85);
      }
      if (k + 1 < R.length) dist += Math.hypot(R[k + 1].x - n.x, R[k + 1].z - n.z);
    }
    return vt;
  }

  /** The player: a car coming at us (swerve, honk), shots nearby (flee or bail out). */
  react(sys) {
    const v = this.v, game = sys.game, pl = game.player;
    const pv = pl.vehicle;
    if (pv && pv !== v && this.swerve <= 0) {
      const dx = pv.pos.x - v.pos.x, dz = pv.pos.z - v.pos.z, d = Math.hypot(dx, dz);
      if (d < 30 && d > 1) {
        const plv = pv.body.linvel(), mv = v.body.linvel();
        const ux = plv.x - mv.x, uz = plv.z - mv.z;
        const closing = -(dx * ux + dz * uz) / d;
        if (closing > 4 && d / closing < 1.8) {
          // miss distance of the straight-line paths
          const u2 = ux * ux + uz * uz || 1;
          const tc = -(dx * ux + dz * uz) / u2;
          const mx = dx + ux * tc, mz = dz + uz * tc;
          if (Math.hypot(mx, mz) < 2.6) {
            const rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
            const side = dx * rx + dz * rz; // + : the threat is to our right
            this.swerveDir = side > 0 ? -1 : 1; // steer away from it (ctl.x + is right)
            this.swerve = 0.9;
            if ((this.hornT -= 1) <= 0) { this.hornT = 2; sys.honk(v); }
          }
        }
      }
    }
    // gunfire: the player fired since we last looked, close enough to hear and see
    const shots = game.stats?.shots || 0;
    if (shots !== this.shots) {
      const fresh = this.shots != null && shots > this.shots;
      this.shots = shots;
      if (fresh && !pl.dead && Math.hypot(pl.pos.x - v.pos.x, pl.pos.z - v.pos.z) < 45) {
        if (Math.random() < 0.25 && Math.abs(v.speed) < 4 && !this.stops) { sys.bailOut?.(v); return; }
        this.flee = 12;
        sys.honk(v);
      }
    }
  }

  /** On the way past a free bay: leave the road for it. */
  maybeStartParking(sys) {
    const v = this.v, bay = this.park;
    const d = Math.hypot(bay.x - v.pos.x, bay.z - v.pos.z);
    if (d > 34) {
      // passed it without getting close (the bay is off a road it did not take): give it up
      if (!this.parkPath?.length && d > 120) { bay.claim = null; this.park = null; }
      return;
    }
    if (!sys.bayFree?.(bay, v)) { this.park = sys.claimBay?.(v) || null; return; }
    this.parkPhase = 1;
    this.parkT = 0;
    v.signal = 0;
    const fx = -Math.sin(bay.h), fz = -Math.cos(bay.h);
    // the aisle point: 7 m back from the bay along its axis, so the car noses straight in; while nosing
    // in it aims 2.5 m past the bay centre, which squares it up
    this.aisle = { x: bay.x - fx * 7, z: bay.z - fz * 7 };
    this.inBay = { x: bay.x + fx * 2.5, z: bay.z + fz * 2.5 };
  }

  /** Pull off into the bay: drive to the aisle point, then nose in slowly and stop. */
  parking(dt, sys) {
    const v = this.v, p = v.pos, bay = this.park;
    this.parkT += dt;
    if (this.parkPhase === 3) return;
    const T = this.parkPhase === 1 ? this.aisle : this.inBay;
    const h = v.heading;
    const fx = -Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
    const ex = T.x - p.x, ez = T.z - p.z, d = Math.hypot(ex, ez);
    const lx = ex * rx + ez * rz, lz = ex * fx + ez * fz;
    // aim a little past the point so the nose ends up square in the bay
    const curv = (2 * lx) / Math.max(1, lx * lx + lz * lz);
    const steer = Math.atan(v.WB * curv) / v.lock;
    const dBay = Math.hypot(bay.x - p.x, bay.z - p.z);
    let vt = this.parkPhase === 1 ? Math.min(3.5, 0.8 + d * 0.4) : Math.min(1.5, 0.3 + dBay * 0.5);
    if (lz < 0 && d > 1.5) vt = 1.2;
    if (this.parkPhase === 1 && d < 2.5) this.parkPhase = 2;
    v.signal = this.parkPhase === 1 ? (lx > 0 ? -1 : 1) : 0;
    if (this.parkPhase === 2) {
      const bfx = -Math.sin(bay.h), bfz = -Math.cos(bay.h);
      const past = (p.x - bay.x) * bfx + (p.z - bay.z) * bfz; // + once the centre is past the bay centre
      if (past > -0.2 || dBay < 0.6) {
        this.parkPhase = 3;
        v.ctl.y = -0.3; v.ctl.x = 0; v.ctl.handbrake = true;
        sys.parked?.(v);
        return;
      }
      // something in the bay after all (a person, a bike): wait, and give up after a while
      const hit = this.probe(sys, 2.2, steer);
      if (hit < 1.6) vt = 0;
    }
    if (this.parkT > 40) { this.parkPhase = 3; sys.parked?.(v); return; } // good enough: park where it is
    this.drive(vt, steer);
  }

  probe(sys, look, steer) {
    const v = this.v, world = sys.game.physics.world, R = sys.game.physics.R;
    const ray = this.ray || (this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }));
    const h = v.heading + -steer * v.lock * 0.5;
    const dxF = -Math.sin(h), dzF = -Math.cos(h);
    const rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
    const front = -v.model.headZ - 0.1;
    const hw = Math.min(0.75, v.spec.dims.width * 0.42);
    let best = Infinity;
    for (const s of [-hw, 0, hw]) {
      ray.origin.x = v.pos.x - Math.sin(v.heading) * front + rx * s;
      ray.origin.y = v.pos.y + 0.75;
      ray.origin.z = v.pos.z - Math.cos(v.heading) * front + rz * s;
      ray.dir.x = dxF; ray.dir.y = 0; ray.dir.z = dzF;
      const hit = world.castRay(ray, look, true, undefined, LOOK, undefined, v.body);
      if (hit) best = Math.min(best, (hit.timeOfImpact ?? hit.toi) + 0);
    }
    _c.set(0, 0, 0);
    return best;
  }
}
