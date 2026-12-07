// Light campus traffic. A road graph from the campus service roads (OSM polylines, endpoints and
// shared vertices snapped within 2 m), pruned to its 2-core so no car is ever sent into a dead end,
// and a simple driver: pure-pursuit steering on a lane 1.1 m left of the centreline (Pakistan drives
// on the left), a speed controller with the campus limit of ~20 km/h, slowing for bends, and rays
// ahead that stop it for anything in the way. The cars use exactly the same physics as yours.
import * as THREE from 'three';
import { G, groups } from '../core/physics.js';

const SNAP = 2.0;
export const CAMPUS_LIMIT = 20 / 3.6; // m/s
const LANE = 1.1;
const LOOK = groups(G.VEHICLE | G.CHAR, G.STATIC | G.VEHICLE | G.CHAR | G.RAGDOLL | G.PROP);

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
    for (const r of data.roads) {
      if (!r.campus || !(r.kind === 'service' || r.kind === 'living_street')) continue;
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
}

const wrap = (a) => ((((a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
const _a = new THREE.Vector3(), _b = new THREE.Vector3();

/** The AI behind the wheel of one traffic car. Writes v.ctl every frame. */
export class TrafficDriver {
  constructor(graph, vehicle, from, to) {
    this.g = graph;
    this.v = vehicle;
    this.route = [from, to];
    while (this.route.length < 6) this.extend();
    this.stuck = 0;
    this.reverseT = 0;
    this.lost = 0;
    this.hornT = 0;
    this.blocked = 0;
  }
  extend() {
    const n = this.route.length;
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
    let t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (L * L)));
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
    // target speed: limit, bends ahead (lateral accel <= 1.8 m/s^2), obstacles
    let vt = CAMPUS_LIMIT;
    let dist = (1 - t) * L;
    for (let k = 1; k + 1 < R.length && dist < 25; k++) {
      const p0 = R[k - 1], p1 = R[k], p2 = R[k + 1];
      const turn = Math.abs(wrap(Math.atan2(p2.x - p1.x, p2.z - p1.z) - Math.atan2(p1.x - p0.x, p1.z - p0.z)));
      if (turn > 0.25) {
        const rad = Math.max(3, 6 / Math.max(0.05, Math.tan(turn / 2))); // a ~6 m fillet radius
        const vb = Math.sqrt(1.8 * rad);
        vt = Math.min(vt, Math.sqrt(vb * vb + 2 * 1.5 * dist)); // brake gently (1.5 m/s^2) into it
      }
      dist += Math.hypot(p2.x - p1.x, p2.z - p1.z);
    }
    if (lz < 0) vt = Math.min(vt, 2.5); // target behind: turn around slowly
    // obstacles: three rays from the front bumper at chest height, along the pursuit direction
    const look = 3 + speed * 1.2 + (speed * speed) / 6;
    const hit = this.probe(sys, look, steer);
    if (hit < Infinity) {
      vt = Math.min(vt, Math.max(0, (hit - 2.5) * 0.7));
      this.blocked += dt;
    } else this.blocked = 0;
    // stuck: honk, then back out
    if (this.reverseT > 0) {
      this.reverseT -= dt;
      v.ctl.y = -0.5;
      v.ctl.x = -Math.sign(steer || 1);
      v.ctl.handbrake = false;
      return;
    }
    if (vt > 1 && speed < 0.4) this.stuck += dt; else this.stuck = 0;
    if (this.blocked > 4 && (this.hornT -= dt) <= 0) { this.hornT = 4 + Math.random() * 3; sys.honk(v); }
    if (this.stuck > 6 || (this.blocked > 14 && hit < 6)) { this.reverseT = 2; this.stuck = 0; this.blocked = 0; }
    // speed controller (P + feed-forward), brakes when well over
    const err = vt - v.speed;
    let y = err > -0.3 ? Math.max(0, Math.min(1, 0.2 + err * 0.45)) : 0;
    if (err < -0.8) y = -Math.min(1, -err * 0.35);
    if (vt < 0.3 && speed < 1.0) y = -0.15; // hold on the brake (gentle, so it does not select reverse)
    if (v.gear < 0) y = Math.abs(y);
    v.ctl.y = y;
    v.ctl.x = Math.max(-1, Math.min(1, steer));
    v.ctl.handbrake = false;
  }

  probe(sys, look, steer) {
    const v = this.v, world = sys.game.physics.world, R = sys.game.physics.R;
    const ray = this.ray || (this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }));
    const h = v.heading + -steer * v.lock * 0.5;
    const dxF = -Math.sin(h), dzF = -Math.cos(h);
    const rx = Math.cos(v.heading), rz = -Math.sin(v.heading);
    const front = -v.model.headZ - 0.1;
    let best = Infinity;
    for (const s of [-0.75, 0, 0.75]) {
      ray.origin.x = v.pos.x - Math.sin(v.heading) * front + rx * s;
      ray.origin.y = v.pos.y + 0.75;
      ray.origin.z = v.pos.z - Math.cos(v.heading) * front + rz * s;
      ray.dir.x = dxF; ray.dir.y = 0; ray.dir.z = dzF;
      const hit = world.castRay(ray, look, true, undefined, LOOK, undefined, v.body);
      if (hit) best = Math.min(best, (hit.timeOfImpact ?? hit.toi) + 0);
    }
    _b.set(0, 0, 0);
    return best;
  }
}
