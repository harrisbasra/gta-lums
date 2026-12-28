// Shared map helpers for the minimap and the pause-menu map: a pre-rendered top-down canvas of
// the campus, the road/footway graph with A* routing for the GPS, place lookup, and blips.
import { flatToRing, pointInRing, closestOnSegment } from '../core/geom.js';

export const SCALE = 2; // pixels per metre in the base map canvas
const MARGIN = 320; // metres of DHA shown around the campus

// one colour per playable character (blips, portraits, switcher)
export const CHAR_COLORS = { harris: '#5aa6e6', zuri: '#e0607e', player: '#f0a030' };
export const charColor = (p) => CHAR_COLORS[p?.def?.id] || '#ffffff';

// building fills by style: campus brick tones, DHA dimmed greys
const BUILDING_FILL = {
  'brick-block': '#b3582f', hostel: '#9f4f2b', apartment: '#93563a', masjid: '#c79a48', sports: '#8c6447',
  utility: '#6f5a4c', kiosk: '#d6be92', campus: '#a85a36', canopy: '#7a726a',
  'dha-house': '#4b4a47', 'dha-commercial': '#57534c',
};
const AREA_FILL = { grass: '#4c6a37', field: '#587a3e', pitch: '#3f8a49', parking: '#55575c', water: '#3a6f8f' };
const ROAD_W = { secondary: 11, secondary_link: 7, tertiary: 9, residential: 6, unclassified: 6, service: 4.5, living_street: 5, footway: 2.4, path: 2 };
export const isFoot = (kind) => kind === 'footway' || kind === 'path';

/** Position of any game object: Vector3, {x,z}, or something with pos / obj / mesh / body. */
export function posOf(o) {
  if (!o) return null;
  if (typeof o.x === 'number' && typeof o.z === 'number') return o;
  if (o.pos) return o.pos;
  if (o.position) return o.position;
  if (o.obj?.position) return o.obj.position;
  if (o.mesh?.position) return o.mesh.position;
  if (o.group?.position) return o.group.position;
  if (o.body?.translation) return o.body.translation();
  return null;
}

let cached = null;
/** The base map: one big canvas, drawn once and shared by the minimap and the full map. */
export function mapCanvas(world) {
  if (cached) return cached;
  const d = world.data;
  const cr = world.campusRing;
  const xs = cr.map((p) => p[0]), zs = cr.map((p) => p[1]);
  const x0 = Math.min(...xs) - MARGIN, z0 = Math.min(...zs) - MARGIN;
  const x1 = Math.max(...xs) + MARGIN, z1 = Math.max(...zs) + MARGIN;
  const W = Math.ceil((x1 - x0) * SCALE), H = Math.ceil((z1 - z0) * SCALE);
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  const X = (x) => (x - x0) * SCALE, Z = (z) => (z - z0) * SCALE;
  const path = (flat) => {
    g.beginPath();
    for (let i = 0; i < flat.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, X(flat[i]), Z(flat[i + 1]));
    g.closePath();
  };
  const poly = (o) => {
    path(o.outer);
    for (const h of o.holes || []) {
      for (let i = 0; i < h.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, X(h[i]), Z(h[i + 1]));
      g.closePath();
    }
  };

  // ground: DHA dark, campus a muted olive
  g.fillStyle = '#25282b';
  g.fillRect(0, 0, W, H);
  path(d.campus);
  g.fillStyle = '#353b30';
  g.fill();

  // lawns, pitches, parking, water (outside the wall drawn dimmer)
  for (const a of d.areas) {
    g.globalAlpha = a.campus ? 1 : 0.45;
    poly(a);
    g.fillStyle = AREA_FILL[a.kind] || AREA_FILL.grass;
    g.fill('evenodd');
    if (a.kind === 'pitch' && a.campus) {
      g.strokeStyle = 'rgba(255,255,255,.35)';
      g.lineWidth = 1;
      g.stroke();
    }
  }
  g.globalAlpha = 1;

  // drains
  g.strokeStyle = '#2f5d78';
  g.lineCap = g.lineJoin = 'round';
  for (const w of d.waterways) {
    g.lineWidth = (w.w || 4) * SCALE;
    g.beginPath();
    for (let i = 0; i < w.pts.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, X(w.pts[i]), Z(w.pts[i + 1]));
    g.stroke();
  }

  // roads: casing then fill; footways as thin sandy lines on top
  const roadPath = (r) => {
    g.beginPath();
    for (let i = 0; i < r.pts.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, X(r.pts[i]), Z(r.pts[i + 1]));
  };
  const roads = d.roads.filter((r) => !isFoot(r.kind));
  for (const pass of [0, 1]) {
    for (const r of roads) {
      const w = (r.w || ROAD_W[r.kind] || 6) * SCALE;
      g.globalAlpha = r.campus ? 1 : 0.7;
      g.lineWidth = pass ? w : w + 3;
      g.strokeStyle = pass ? (r.kind.startsWith('secondary') || r.kind === 'tertiary' ? '#9a9890' : '#77766f') : '#1b1c1d';
      roadPath(r);
      g.stroke();
    }
  }
  g.globalAlpha = 1;
  for (const r of d.roads.filter((r) => isFoot(r.kind))) {
    g.globalAlpha = r.campus ? 0.9 : 0.4;
    g.lineWidth = Math.max(2, (r.w || ROAD_W[r.kind]) * SCALE * 0.8);
    g.strokeStyle = '#b8a582';
    roadPath(r);
    g.stroke();
  }
  g.globalAlpha = 1;

  // buildings
  for (const b of d.buildings) {
    poly(b);
    g.fillStyle = BUILDING_FILL[b.style] || (b.campus ? '#a85a36' : '#4b4a47');
    g.fill('evenodd');
    g.lineWidth = 1;
    g.strokeStyle = b.campus ? 'rgba(40,16,6,.8)' : 'rgba(20,20,20,.6)';
    g.stroke();
  }

  // the boundary wall, with gaps marked at the gates
  path(d.campus);
  g.lineWidth = 5;
  g.strokeStyle = '#141414';
  g.stroke();
  g.lineWidth = 2.5;
  g.strokeStyle = '#e6d6b0';
  g.stroke();
  for (const gt of d.gates) {
    g.fillStyle = '#f0c25a';
    g.beginPath();
    g.arc(X(gt.x), Z(gt.z), 4, 0, Math.PI * 2);
    g.fill();
  }

  cached = { canvas: cv, x0, z0, x1, z1, W, H, toPx: (x, z) => [X(x), Z(z)] };
  return cached;
}

/** Labels for the full map: named campus buildings and points of interest. */
export function mapLabels(world) {
  return world.places
    .filter((p) => p.kind === 'building' || p.kind === 'pitch' || p.kind === 'hostel' || p.kind === 'cafe' || p.kind === 'grass')
    .map((p) => ({ name: shortName(p.name), x: p.c[0], z: p.c[1], big: p.kind === 'building' }))
    .filter((l, i, a) => a.findIndex((o) => o.name === l.name) === i);
}
/** "SDSB (Suleman Dawood School of Business)" -> "SDSB" for tight spaces. */
export const shortName = (n) => (n.length > 18 && n.includes(' (') ? n.slice(0, n.indexOf(' (')) : n);

// ------------------------------------------------------------------ places

/** Named place at a point: inside a ring wins, otherwise the nearest centre within 30 m. */
export function placeAt(world, x, z) {
  let best = null, bd = 30;
  for (const p of world.places) {
    if (p.ring) {
      const [cx, cz] = p.c;
      if (Math.abs(cx - x) < 150 && Math.abs(cz - z) < 150 && pointInRing(x, z, p.ring)) return p;
    }
    const d = Math.hypot(p.c[0] - x, p.c[1] - z);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}
/** Second line of the location banner. */
export const areaName = (world, x, z) => (world.inCampus(x, z) ? 'LUMS, DHA Phase 5' : 'DHA Phase 5, Lahore');
/** One-line "where is this" for menus and the switcher. */
export function whereText(world, x, z) {
  const p = placeAt(world, x, z);
  if (p) return shortName(p.name);
  return world.inCampus(x, z) ? 'LUMS campus' : 'DHA Phase 5';
}

// ------------------------------------------------------------------ road graph + A*

/** Graph from data.roads; points within 2 m of each other are merged so roads join up. */
export function buildGraph(data) {
  const nodes = []; // {x, z, e: [[to, w]]}
  const grid = new Map();
  const key = (cx, cz) => cx * 100003 + cz;
  const nodeAt = (x, z) => {
    const cx = Math.floor(x / 2), cz = Math.floor(z / 2);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const cell = grid.get(key(cx + i, cz + j));
        if (!cell) continue;
        for (const n of cell) if (Math.hypot(nodes[n].x - x, nodes[n].z - z) < 2) return n;
      }
    const id = nodes.length;
    nodes.push({ x, z, e: [] });
    const k = key(cx, cz);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(id);
    return id;
  };
  for (const r of data.roads) {
    const foot = isFoot(r.kind);
    let prev = -1;
    for (let i = 0; i < r.pts.length; i += 2) {
      const n = nodeAt(r.pts[i], r.pts[i + 1]);
      if (prev >= 0 && prev !== n) {
        const w = Math.hypot(nodes[n].x - nodes[prev].x, nodes[n].z - nodes[prev].z);
        nodes[prev].e.push([n, w, foot]);
        nodes[n].e.push([prev, w, foot]);
      }
      prev = n;
    }
  }
  joinDangling(nodes, 6);
  // label connected components; routes prefer the big main network
  const comp = new Int32Array(nodes.length).fill(-1);
  const sizes = [];
  for (let i = 0; i < nodes.length; i++) {
    if (comp[i] >= 0) continue;
    const c = sizes.length, st = [i];
    let n = 0;
    comp[i] = c;
    while (st.length) {
      const k = st.pop();
      n++;
      for (const [m] of nodes[k].e) if (comp[m] < 0) { comp[m] = c; st.push(m); }
    }
    sizes.push(n);
  }
  const main = sizes.indexOf(Math.max(...sizes));
  return { nodes, comp, main };
}

/**
 * OSM ways are simplified before they reach campus.json, so T-junctions often lose their shared
 * node. Join every dead end to the nearest edge within `tol` metres (splitting that edge).
 */
function joinDangling(nodes, tol) {
  const link = (a, b, foot) => {
    const w = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z);
    nodes[a].e.push([b, w, foot]);
    nodes[b].e.push([a, w, foot]);
  };
  const unlink = (a, b) => {
    nodes[a].e = nodes[a].e.filter((e) => e[0] !== b);
    nodes[b].e = nodes[b].e.filter((e) => e[0] !== a);
  };
  const ends = [];
  for (let i = 0; i < nodes.length; i++) if (nodes[i].e.length === 1) ends.push(i);
  for (const i of ends) {
    const n = nodes[i];
    const nb = n.e[0]?.[0];
    let best = null;
    for (let a = 0; a < nodes.length; a++) {
      const A = nodes[a];
      if (Math.abs(A.x - n.x) > 400 || Math.abs(A.z - n.z) > 400) continue;
      for (const [b, , foot] of A.e) {
        if (b < a || a === i || b === i) continue;
        if (a === nb || b === nb) continue; // our own road
        const B = nodes[b];
        const c = closestOnSegment(n.x, n.z, A.x, A.z, B.x, B.z);
        if (c.d < tol && (!best || c.d < best.c.d)) best = { a, b, c, foot };
      }
    }
    if (!best) continue;
    const { a, b, c, foot } = best;
    const dA = Math.hypot(c.x - nodes[a].x, c.z - nodes[a].z), dB = Math.hypot(c.x - nodes[b].x, c.z - nodes[b].z);
    if (dA < 2) link(i, a, foot);
    else if (dB < 2) link(i, b, foot);
    else {
      const m = nodes.length;
      nodes.push({ x: c.x, z: c.z, e: [] });
      unlink(a, b);
      link(a, m, foot);
      link(m, b, foot);
      link(i, m, foot);
    }
  }
}

/** Nearest graph node; a node on the main network wins unless a side path is 25 m closer. */
function nearestNode(graph, x, z) {
  let best = -1, bd = Infinity, bestMain = -1, bdm = Infinity;
  const ns = graph.nodes;
  for (let i = 0; i < ns.length; i++) {
    if (!ns[i].e.length) continue;
    const d = Math.hypot(ns[i].x - x, ns[i].z - z);
    if (d < bd) { bd = d; best = i; }
    if (graph.comp[i] === graph.main && d < bdm) { bdm = d; bestMain = i; }
  }
  return bestMain >= 0 && bdm < bd + 25 ? bestMain : best;
}

/** A* from (ax,az) to (bx,bz). driving: footways cost 4x so cars keep to roads. Returns [[x,z]...]. */
export function route(graph, ax, az, bx, bz, driving = false) {
  const s = nearestNode(graph, ax, az), t = nearestNode(graph, bx, bz);
  if (s < 0 || t < 0) return [[ax, az], [bx, bz]];
  const ns = graph.nodes;
  const g = new Float64Array(ns.length).fill(Infinity);
  const from = new Int32Array(ns.length).fill(-1);
  const closed = new Uint8Array(ns.length);
  const h = (i) => Math.hypot(ns[i].x - ns[t].x, ns[i].z - ns[t].z);
  const heap = new MinHeap();
  g[s] = 0;
  heap.push(s, h(s));
  while (heap.size) {
    const c = heap.pop();
    if (c === t) break;
    if (closed[c]) continue;
    closed[c] = 1;
    for (const [n, w, foot] of ns[c].e) {
      const ng = g[c] + w * (driving && foot ? 4 : 1);
      if (ng < g[n]) {
        g[n] = ng;
        from[n] = c;
        heap.push(n, ng + h(n));
      }
    }
  }
  const out = [[bx, bz]];
  if (from[t] < 0 && s !== t) return [[ax, az], [bx, bz]]; // not connected: straight line
  for (let i = t; i >= 0; i = from[i]) out.push([ns[i].x, ns[i].z]);
  out.push([ax, az]);
  return out.reverse();
}

class MinHeap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(item, pri) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(pri);
    v.push(item);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop() {
    const k = this.k, v = this.v, top = v[0];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      k[0] = lk;
      v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}

/** Keeps a GPS route to game.waypoint fresh (recomputed when the player strays or every 2 s). */
export class Gps {
  constructor(world) {
    this.world = world;
    this.graph = null;
    this.path = null;
    this.t = 0;
    this.from = null;
    this.to = null;
  }
  update(dt, game) {
    const wp = game.waypoint;
    if (!wp) { this.path = null; this.to = null; return; }
    const p = game.player.vehicle ? posOf(game.player.vehicle) || game.player.pos : game.player.pos;
    this.t -= dt;
    const moved = !this.from || Math.hypot(p.x - this.from[0], p.z - this.from[1]) > 12;
    const changed = !this.to || this.to[0] !== wp.x || this.to[1] !== wp.z;
    if (!changed && !(moved && this.t <= 0)) return;
    if (!this.graph) this.graph = buildGraph(this.world.data);
    this.path = route(this.graph, p.x, p.z, wp.x, wp.z, !!game.player.vehicle);
    this.from = [p.x, p.z];
    this.to = [wp.x, wp.z];
    this.t = 2;
    // arrived: clear the waypoint
    if (Math.hypot(p.x - wp.x, p.z - wp.z) < 8) {
      game.waypoint = null;
      this.path = null;
      game.hudApi?.feed('Destination reached');
    }
  }
}

// ------------------------------------------------------------------ blips

/**
 * Everything worth a blip, in world coordinates. Used by both maps.
 * Returns [{x, z, kind, color, heading?, label?, edge?}] where edge = keep on the minimap edge when off-screen.
 */
export function collectBlips(game, near = null, range = Infinity) {
  const out = [];
  const inRange = (p) => !near || (Math.abs(p.x - near.x) < range && Math.abs(p.z - near.z) < range);
  game.players.forEach((pl, i) => {
    if (i === game.current || pl.def.locked) return; // the third student is hidden until sign-in
    const p = pl.vehicle ? posOf(pl.vehicle) || pl.pos : pl.pos;
    out.push({ x: p.x, z: p.z, kind: 'char', color: charColor(pl), label: pl.def.name, edge: true });
  });
  const vs = game.vehicles?.list;
  if (vs) {
    for (const v of vs) {
      if (v === game.player.vehicle || v.dead) continue;
      const p = posOf(v);
      if (p && inRange(p)) out.push({ x: p.x, z: p.z, kind: 'vehicle', color: '#d8d8d8', heading: v.heading || 0, bike: !!(v.bike || v.def?.bike || v.type === 'bike') });
    }
  }
  const pk = game.weapons?.pickups;
  if (pk) {
    for (const k of pk) {
      if (k.taken || k.collected) continue;
      const p = posOf(k);
      if (p && inRange(p)) out.push({ x: p.x, z: p.z, kind: 'pickup', color: '#93e27c' });
    }
  }
  for (const m of game.missions?.blips?.() || []) out.push({ ...m, edge: true });
  for (const m of game.minigames?.blips?.() || []) if (inRange(m)) out.push(m); // lettered rings where minigames start
  if (game.waypoint) out.push({ x: game.waypoint.x, z: game.waypoint.z, kind: 'waypoint', color: '#f0c25a', edge: true });
  return out;
}

/** Draw one blip centred at (sx, sy). rot: screen rotation for vehicles. */
export function drawBlip(g, b, sx, sy, s = 1, rot = 0) {
  g.save();
  g.translate(sx, sy);
  g.lineWidth = 1.5 * s;
  g.strokeStyle = '#000';
  if (b.kind === 'char') {
    g.fillStyle = b.color;
    g.beginPath();
    g.arc(0, 0, 6 * s, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = '#000';
    g.font = `bold ${8 * s}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(b.label?.[0] || '?', 0, 0.5 * s);
  } else if (b.kind === 'vehicle') {
    g.rotate(rot);
    g.fillStyle = b.color;
    if (b.bike) g.fillRect(-1.5 * s, -4 * s, 3 * s, 8 * s);
    else g.fillRect(-3 * s, -5 * s, 6 * s, 10 * s);
    g.strokeRect(b.bike ? -1.5 * s : -3 * s, -5 * s, b.bike ? 3 * s : 6 * s, 10 * s);
  } else if (b.kind === 'pickup') {
    g.fillStyle = b.color;
    g.beginPath();
    g.moveTo(0, -5 * s); g.lineTo(5 * s, 0); g.lineTo(0, 5 * s); g.lineTo(-5 * s, 0);
    g.closePath();
    g.fill();
    g.stroke();
  } else if (b.kind === 'waypoint') {
    g.fillStyle = b.color;
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(-6 * s, -9 * s); g.arc(0, -10 * s, 6 * s, Math.PI, 0); g.closePath();
    g.fill();
    g.stroke();
  } else {
    // mission markers: a ring with a letter
    g.fillStyle = b.color || '#f0c25a';
    g.beginPath();
    g.arc(0, 0, 7 * s, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = '#111';
    g.font = `bold ${9 * s}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(b.letter || 'M', 0, 0.5 * s);
  }
  g.restore();
}

/** The player arrow (pointing up before rotation). */
export function drawArrow(g, sx, sy, rot, s = 1, color = '#fff') {
  g.save();
  g.translate(sx, sy);
  g.rotate(rot);
  g.beginPath();
  g.moveTo(0, -8 * s);
  g.lineTo(6 * s, 7 * s);
  g.lineTo(0, 3.5 * s);
  g.lineTo(-6 * s, 7 * s);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.lineWidth = 1.5 * s;
  g.strokeStyle = '#000';
  g.stroke();
  g.restore();
}

export { flatToRing };
