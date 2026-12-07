// Walking graph for pedestrians and guards, built from the campus footways, paths and service
// roads in campus.json. OSM ways often stop a metre short of the way they meet, so endpoints are
// snapped to nearby nodes (and onto the middle of nearby segments) within SNAP metres.
// Pure logic (no three.js), so it can be tested in node: see scripts in the report.

export const WALK_KINDS = new Set(['footway', 'path', 'service', 'living_street', 'pedestrian', 'steps', 'track']);
const SNAP = 2.0; // m: typical gap between mapped ways that really join

export class NavGraph {
  constructor() {
    this.nodes = []; // { id, x, z, links: [id], w (path width), kind }
    this.cell = 12;
    this.grid = new Map();
  }

  key(cx, cz) { return cx * 92821 + cz; }

  /** Add a node or return the one already within `snap` metres. */
  node(x, z, w = 2, kind = 'footway', snap = SNAP) {
    const near = this.nearest(x, z, snap);
    if (near) {
      near.w = Math.max(near.w, w);
      return near;
    }
    const n = { id: this.nodes.length, x, z, links: [], w, kind };
    this.nodes.push(n);
    const k = this.key(Math.floor(x / this.cell), Math.floor(z / this.cell));
    if (!this.grid.has(k)) this.grid.set(k, []);
    this.grid.get(k).push(n);
    return n;
  }

  link(a, b) {
    if (a === b) return;
    if (!a.links.includes(b.id)) a.links.push(b.id);
    if (!b.links.includes(a.id)) b.links.push(a.id);
  }
  unlink(a, b) {
    a.links = a.links.filter((i) => i !== b.id);
    b.links = b.links.filter((i) => i !== a.id);
  }

  /** Nearest node within maxDist (or null). */
  nearest(x, z, maxDist = 40, filter = null) {
    const r = Math.ceil(maxDist / this.cell);
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    let best = null, bd = maxDist * maxDist;
    for (let i = -r; i <= r; i++)
      for (let j = -r; j <= r; j++) {
        const list = this.grid.get(this.key(cx + i, cz + j));
        if (!list) continue;
        for (const n of list) {
          const d = (n.x - x) ** 2 + (n.z - z) ** 2;
          if (d <= bd && (!filter || filter(n))) { bd = d; best = n; }
        }
      }
    return best;
  }

  /** Nodes within r metres. */
  within(x, z, r, out = []) {
    out.length = 0;
    const rr = Math.ceil(r / this.cell);
    const cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    for (let i = -rr; i <= rr; i++)
      for (let j = -rr; j <= rr; j++) {
        const list = this.grid.get(this.key(cx + i, cz + j));
        if (!list) continue;
        for (const n of list) if ((n.x - x) ** 2 + (n.z - z) ** 2 <= r * r) out.push(n);
      }
    return out;
  }

  /** A* over the graph; returns an array of nodes from a to b (inclusive) or null. */
  path(a, b, maxIter = 4000) {
    if (!a || !b) return null;
    if (a === b) return [a];
    const N = this.nodes;
    const g = new Map([[a.id, 0]]), came = new Map();
    const open = [[Math.hypot(a.x - b.x, a.z - b.z), a.id]];
    const closed = new Set();
    let it = 0;
    while (open.length && it++ < maxIter) {
      // small graphs (a few hundred nodes): a sorted array is fine
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
      const [, id] = open.splice(bi, 1)[0];
      if (id === b.id) {
        const out = [N[id]];
        let c = id;
        while (came.has(c)) { c = came.get(c); out.push(N[c]); }
        return out.reverse();
      }
      if (closed.has(id)) continue;
      closed.add(id);
      const n = N[id];
      for (const l of n.links) {
        if (closed.has(l)) continue;
        const m = N[l];
        const cost = g.get(id) + Math.hypot(m.x - n.x, m.z - n.z);
        if (cost < (g.get(l) ?? Infinity)) {
          g.set(l, cost);
          came.set(l, id);
          open.push([cost + Math.hypot(m.x - b.x, m.z - b.z), l]);
        }
      }
    }
    return null;
  }

  /** Label connected components; returns the size of the largest. */
  components() {
    let comp = 0, best = 0;
    for (const n of this.nodes) n.comp = -1;
    for (const n of this.nodes) {
      if (n.comp >= 0) continue;
      const stack = [n];
      n.comp = comp;
      let size = 0;
      while (stack.length) {
        const c = stack.pop();
        size++;
        for (const l of c.links) {
          const m = this.nodes[l];
          if (m.comp < 0) { m.comp = comp; stack.push(m); }
        }
      }
      best = Math.max(best, size);
      comp++;
    }
    this.ncomp = comp;
    return best;
  }
}

function closestOnSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return { t, x: ax + t * dx, z: az + t * dz, d: Math.hypot(px - ax - t * dx, pz - az - t * dz) };
}

/**
 * Build the graph from campus.json roads. Long segments are split every `maxSeg` metres so
 * peds can join and leave a path part way along it, and so T-junction snapping has nodes to hit.
 */
export function buildNav(roads, { snap = SNAP, maxSeg = 12, campusOnly = true, kinds = WALK_KINDS } = {}) {
  const nav = new NavGraph();
  const ways = [];
  for (const r of roads) {
    if (campusOnly && !r.campus) continue;
    if (!kinds.has(r.kind)) continue;
    const pts = [];
    for (let i = 0; i < r.pts.length; i += 2) pts.push([r.pts[i], r.pts[i + 1]]);
    if (pts.length < 2) continue;
    // densify
    const dense = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const L = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.ceil(L / maxSeg));
      for (let k = 1; k <= n; k++) dense.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
    }
    ways.push({ pts: dense, w: r.w || (r.kind === 'service' ? 5 : 2), kind: r.kind });
  }
  // nodes and links along each way (points within `snap` merge into one node)
  const wayNodes = [];
  for (const w of ways) {
    const ns = [];
    for (const [x, z] of w.pts) {
      const n = nav.node(x, z, w.w, w.kind, Math.min(snap, 0.8));
      if (ns[ns.length - 1] !== n) ns.push(n);
    }
    for (let i = 1; i < ns.length; i++) nav.link(ns[i - 1], ns[i]);
    wayNodes.push(ns);
  }
  // snap dangling ends (degree 1) to any node or segment within `snap`
  const ends = nav.nodes.filter((n) => n.links.length <= 1);
  for (const e of ends) {
    // other node close by?
    const near = nav.nearest(e.x, e.z, snap, (n) => n !== e && !e.links.includes(n.id));
    if (near) { nav.link(e, near); continue; }
    // otherwise the middle of a segment
    let best = null;
    for (const n of nav.within(e.x, e.z, snap + 12, [])) {
      if (n === e) continue;
      for (const l of n.links) {
        const m = nav.nodes[l];
        if (m === e || m.id < n.id) continue;
        const c = closestOnSeg(e.x, e.z, n.x, n.z, m.x, m.z);
        if (c.d < snap && c.t > 0.02 && c.t < 0.98 && (!best || c.d < best.c.d)) best = { n, m, c };
      }
    }
    if (best) {
      const mid = { id: nav.nodes.length, x: best.c.x, z: best.c.z, links: [], w: best.n.w, kind: best.n.kind };
      nav.nodes.push(mid);
      const k = nav.key(Math.floor(mid.x / nav.cell), Math.floor(mid.z / nav.cell));
      if (!nav.grid.has(k)) nav.grid.set(k, []);
      nav.grid.get(k).push(mid);
      nav.unlink(best.n, best.m);
      nav.link(best.n, mid);
      nav.link(mid, best.m);
      nav.link(mid, e);
    }
  }
  nav.largest = nav.components();
  // total length of edges, for picking random spots weighted by length
  let total = 0;
  nav.edges = [];
  for (const n of nav.nodes)
    for (const l of n.links)
      if (l > n.id) {
        const m = nav.nodes[l];
        const L = Math.hypot(m.x - n.x, m.z - n.z);
        if (L < 0.01) continue;
        nav.edges.push({ a: n, b: m, L, w: Math.min(n.w, m.w) });
        total += L;
      }
  nav.totalLength = total;
  return nav;
}
