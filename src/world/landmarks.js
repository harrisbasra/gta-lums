// Hand-modelled details that a facade tile cannot carry: the Masjid dome and minarets, the Academic
// Block porticos and courtyard fountain, the SSE colonnade, the Sports Complex octagonal roof,
// name boards, the main gate (boom barrier and the bridge over the drain) and the Khoka tea stall
// with its plastic chairs. Which building gets what comes from `features` in data/buildings.json.
//
// Everything is merged per material (a dozen draw calls in all) or instanced. Called from
// buildBuildings() so it lands in the 'buildings' group and gets chunked with it.
// Sources for every shape are listed in docs/REFERENCE.md.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { brickTexture, metalRoofTexture, courtTileTexture, canvasTexture, hedgeTexture, rng } from '../core/textures.js';
import { pointInRing, closestOnSegment, flatToRing, ringCentroid } from '../core/geom.js';
import { roadWidth, waterWidth } from './ground.js';

const WHITE = 0xe4e3dc; // masjid frame and minarets #cbcabf-#e6e6e0
const CONCRETE = 0xa9a59c; // fair-faced concrete
const STONE = 0xd9d1c3; // SSE cream stone

/** A plain colour: everything painted goes into ONE vertex-coloured mesh (one draw call). */
const paint = (hex) => ({ isPaint: true, color: new THREE.Color(hex) });
const PAINT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.05 });

/** Collects geometry per material (or into the shared paint mesh) and merges each into one mesh. */
class Merger {
  constructor() { this.buckets = new Map(); }
  add(mat, geo, m4) {
    const key = mat.isPaint ? PAINT : mat;
    if (!this.buckets.has(key)) this.buckets.set(key, []);
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((g.attributes.position.count) * 2), 2));
    if (mat.isPaint) {
      const c = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < c.length; i += 3) c.set([mat.color.r, mat.color.g, mat.color.b], i);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    }
    if (m4) g.applyMatrix4(m4);
    this.buckets.get(key).push(g);
  }
  meshes() {
    const out = [];
    for (const [mat, list] of this.buckets) {
      const g = mergeGeometries(list, false);
      if (!g) continue;
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      out.push(m);
    }
    return out;
  }
}

const Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
/** Matrix at world (x, y, z) turned so local +z faces heading (nx, nz). */
const mat4 = (x, y, z, nx = 0, nz = 1, s = [1, 1, 1]) => {
  Q.setFromAxisAngle(UP, Math.atan2(nx, nz));
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), Q, new THREE.Vector3(...s));
};
/** A local frame at (px, pz) whose +z is the outward normal (nx, nz) and +x runs along the wall. */
const frameAt = (px, pz, nx, nz) => (lx, ly, lz, s) => mat4(px + lx * nz + lz * nx, ly, pz - lx * nx + lz * nz, nx, nz, s);
const box = (w, h, d) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); return g; };

export function buildLandmarks({ data, group, solids, columns, roofs, quality = 'medium' }) {
  const lm = new THREE.Group();
  lm.name = 'landmarks';
  const brick = brickTexture(23);
  const mats = {
    white: paint(WHITE),
    concrete: paint(CONCRETE),
    stone: paint(STONE),
    brick: new THREE.MeshStandardMaterial({ map: brick.map, bumpMap: brick.bump, bumpScale: 1, roughness: 0.95 }),
    steel: paint(0x2f3438),
    metal: new THREE.MeshStandardMaterial({ map: metalRoofTexture(54).map, roughness: 0.5, metalness: 0.15, side: THREE.DoubleSide }),
    finial: paint(0xb8b2a0),
    water: paint(0x4a8aa0),
    hedge: new THREE.MeshStandardMaterial({ map: hedgeTexture(43).map, roughness: 0.95 }),
    board: paint(0xd2cfc8),
  };
  brick.map.repeat.set(1, 1);
  const M = new Merger();
  const ref = data.ref || { lat: 31.4704, lon: 74.41 };
  const MLAT = 111320, MLON = 111320 * Math.cos((ref.lat * Math.PI) / 180);
  const project = (lat, lon) => [(lon - ref.lon) * MLON, -(lat - ref.lat) * MLAT];
  const campusBuildings = data.buildings.filter((b) => b.campus).map((b) => ({ b, ring: flatToRing(b.outer) }));
  const insideBuilding = (x, z, pad = 0) => campusBuildings.some(({ ring }) => pointInRing(x, z, ring) || (pad > 0 && nearRing(x, z, ring) < pad));
  const campusRoads = data.roads.filter((r) => r.campus).map((r) => ({ r, pts: flatToRing(r.pts) }));
  const roadDist = (x, z) => {
    let d = Infinity;
    for (const { r, pts } of campusRoads) for (let i = 1; i < pts.length; i++) d = Math.min(d, closestOnSegment(x, z, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]).d - roadWidth(r) / 2);
    return d;
  };
  const atlas = signAtlas();
  const signs = [];

  for (const b of data.buildings) {
    const f = b.features;
    if (!b.campus || !f || typeof f !== 'object') continue;
    const R = roofs.get(b.id);
    if (!R) continue;
    if (f.dome) masjidDome(M, mats, f.dome, project, R);
    if (f.porticos) porticos(M, mats, R, columns, atlas);
    if (f.fountain) fountain(M, mats, R, columns);
    if (f.colonnade) colonnade(M, mats, R, columns, atlas, f.colonnade);
    if (f.octagon) octagonRoof(M, mats, R, solids, f.octagon);
    if (f.sign) signs.push({ b, R, text: f.sign });
  }
  for (const b of data.buildings) {
    if (b.style === 'minaret') minaret(M, mats, roofs.get(b.id));
    if (b.style === 'stall') khoka(M, mats, lm, roofs.get(b.id), { insideBuilding, roadDist, data, columns, quality });
    if (b.features && b.features.gate) gate(M, mats, roofs.get(b.id), data, columns);
  }
  for (const s of signs) nameBoard(M, mats, s, atlas, { insideBuilding, roadDist, columns });

  for (const m of M.meshes()) lm.add(m);
  // the sign faces share one atlas texture
  if (atlas.geos.length) {
    const sm = new THREE.Mesh(mergeGeometries(atlas.geos, false), new THREE.MeshStandardMaterial({ map: atlas.tex, roughness: 0.8, transparent: false, alphaTest: 0.5, side: THREE.DoubleSide }));
    sm.receiveShadow = true;
    lm.add(sm);
  }
  group.add(lm);
}

function nearRing(x, z, ring) {
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    d = Math.min(d, closestOnSegment(x, z, a[0], a[1], b[0], b[1]).d);
  }
  return d;
}

/** Outward-facing edges of a footprint with length, midpoint and outward normal. */
function edges(outer, holes = []) {
  const out = [];
  const solid = (x, z) => pointInRing(x, z, outer) && !holes.some((h) => pointInRing(x, z, h));
  for (let i = 0; i < outer.length; i++) {
    const p = outer[i], q = outer[(i + 1) % outer.length];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L < 0.5) continue;
    let nx = (q[1] - p[1]) / L, nz = -(q[0] - p[0]) / L;
    const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
    if (solid(mx + nx * 0.1, mz + nz * 0.1)) { nx = -nx; nz = -nz; }
    out.push({ i, p, q, L, mx, mz, nx, nz });
  }
  return out;
}

// ------------------------------------------------------------------ masjid
/** White faceted dome on a short drum, with a finial (masjid_01; position from the satellite crop). */
function masjidDome(M, mats, d, project, R) {
  const [x, z] = d.lat != null ? project(d.lat, d.lon) : [d.x, d.z];
  const r = d.r || 5.5, y = R.roofY;
  const drum = new THREE.CylinderGeometry(r * 0.98, r * 0.98, 1.6, 16, 1);
  drum.translate(0, 0.8, 0);
  M.add(mats.white, drum, mat4(x, y, z));
  // 16 flat facets and a slightly pointed crown, as in the photo
  const prof = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10, a = t * Math.PI / 2;
    prof.push(new THREE.Vector2(Math.max(0.02, r * Math.cos(a) * (1 - 0.08 * t)), r * 0.82 * Math.sin(a) + 0.35 * r * t * t * t));
  }
  const dome = new THREE.LatheGeometry(prof, 16);
  M.add(mats.white, dome, mat4(x, y + 1.6, z));
  addFinial(M, mats, x, y + 1.6 + r * 1.17, z, 0.35);
}

function addFinial(M, mats, x, y, z, s = 0.3) {
  const ball = new THREE.SphereGeometry(s, 10, 8);
  M.add(mats.finial, ball, mat4(x, y + s * 0.6, z));
  const spike = new THREE.ConeGeometry(s * 0.35, s * 5, 8);
  spike.translate(0, s * 2.5, 0);
  M.add(mats.finial, spike, mat4(x, y + s, z));
}

/** Fluted white minaret: octagonal shaft with bands, a balcony, a fluted lantern and a small dome. */
function minaret(M, mats, R) {
  if (!R) return;
  const [x, z] = ringCentroid(R.outer);
  let r = 0;
  for (const p of R.outer) r = Math.max(r, Math.hypot(p[0] - x, p[1] - z));
  r = Math.max(1, r * 0.92);
  const H = R.h;
  const plinth = box(r * 2.2, 1.2, r * 2.2);
  M.add(mats.white, plinth, mat4(x, 0, z));
  const shaftH = H * 0.74;
  const shaft = new THREE.CylinderGeometry(r * 0.9, r, shaftH, 8, 1);
  shaft.translate(0, shaftH / 2, 0);
  M.add(mats.white, shaft, mat4(x, 1.2, z));
  for (const t of [0.33, 0.62, 1]) {
    const band = new THREE.CylinderGeometry(r * 1.02, r * 1.02, 0.35, 8);
    M.add(mats.white, band, mat4(x, 1.2 + shaftH * t - 0.2, z));
  }
  const y1 = 1.2 + shaftH;
  const balcony = new THREE.CylinderGeometry(r * 1.35, r * 1.05, 0.6, 16);
  balcony.translate(0, 0.3, 0);
  M.add(mats.white, balcony, mat4(x, y1, z));
  // fluted lantern: 16 sides with every other vertex pulled in
  const lh = H * 0.14;
  const lantern = new THREE.CylinderGeometry(r * 0.85, r * 0.85, lh, 24, 1);
  const p = lantern.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const k = 1 - 0.12 * (0.5 + 0.5 * Math.cos(a * 12));
    p.setX(i, p.getX(i) * k);
    p.setZ(i, p.getZ(i) * k);
  }
  lantern.translate(0, lh / 2, 0);
  M.add(mats.white, lantern, mat4(x, y1 + 0.6, z));
  const cap = new THREE.CylinderGeometry(r * 1.0, r * 0.9, 0.3, 16);
  M.add(mats.white, cap, mat4(x, y1 + 0.6 + lh + 0.15, z));
  const dome = new THREE.SphereGeometry(r * 0.85, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  M.add(mats.white, dome, mat4(x, y1 + 0.9 + lh, z));
  addFinial(M, mats, x, y1 + 0.9 + lh + r * 0.8, z, 0.22);
}

// ------------------------------------------------------------------ Academic Block
/**
 * The four entrance gateways ("the four gates of the walled city", MIMAR 37): on the four short
 * re-entrant walls nearest the central court. Tall brick piers, a concrete door frame with a blue
 * calligraphy roundel, a concrete lattice (jaali) above, a concrete beam on top (academic-block_01).
 */
function porticos(M, mats, R, columns, atlas) {
  const court = R.holes.length ? ringCentroid(R.holes[0]) : ringCentroid(R.outer);
  const cands = edges(R.outer, R.holes)
    .filter((e) => e.L >= 6.5 && e.L <= 10.5)
    .map((e) => ({ ...e, d: Math.hypot(e.mx - court[0], e.mz - court[1]) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 4);
  const H = Math.max(R.h + 3.5, 14.5); // porticos read clearly taller than the wings (MIMAR p1); OSM height 15 m
  for (const e of cands) {
    const F = frameAt(e.mx, e.mz, e.nx, e.nz);
    const W = e.L, pw = 1.6, depth = 2.4;
    for (const s of [-1, 1]) {
      M.add(mats.brick, box(pw, H, depth), F(s * (W / 2 - pw / 2), 0, depth / 2 - 0.4));
      columns.push({ x: e.mx + e.nx * 1.2 + s * (W / 2 - pw / 2) * e.nz, z: e.mz + e.nz * 1.2 - s * (W / 2 - pw / 2) * e.nx, r: 0.9, h: H, hidden: true });
    }
    const inner = W - 2 * pw;
    // concrete door frame and lintel box
    for (const s of [-1, 1]) M.add(mats.concrete, box(0.45, 5.4, 0.6), F(s * (inner / 2 - 0.6), 0, 1.4));
    M.add(mats.concrete, box(inner - 0.6, 1.8, 0.7), F(0, 5.4, 1.4));
    // calligraphy roundel on the lintel box (blue and white tile, original drawing)
    atlas.quad(atlas.ROUNDEL, F(0, 5.55, 1.76), 1.5, 1.5);
    // jaali lattice between the piers above the door
    atlas.quad(atlas.JAALI, F(0, 7.2, 0.8), inner, H - 8.2);
    M.add(mats.concrete, box(W, 0.9, depth + 0.2), F(0, H - 0.9, depth / 2 - 0.4));
    // recessed dark door at the back of the portico
    M.add(mats.steel, box(inner - 1.6, 3.2, 0.1), F(0, 0, 0.05));
    // stone spheres on brick plinths flanking the steps (academic-block_01)
    for (const s of [-1, 1]) {
      M.add(mats.brick, box(0.7, 0.9, 0.7), F(s * (W / 2 + 0.2), 0, 3.4));
      M.add(mats.concrete, new THREE.SphereGeometry(0.38, 14, 10), F(s * (W / 2 + 0.2), 1.25, 3.4));
      columns.push({ x: e.mx + e.nx * 3.4 + s * (W / 2 + 0.2) * e.nz, z: e.mz + e.nz * 3.4 - s * (W / 2 + 0.2) * e.nx, r: 0.45, h: 1.6, hidden: true });
      // low brick planter beyond each sphere, hedge on top
      M.add(mats.brick, box(2.4, 0.55, 1.2), F(s * (W / 2 + 2.2), 0, 3.4));
      M.add(mats.hedge, box(2.2, 0.5, 1.0), F(s * (W / 2 + 2.2), 0.55, 3.4));
    }
    // two broad steps
    M.add(mats.concrete, box(inner, 0.15, 2.0), F(0, 0, 1.6));
    M.add(mats.concrete, box(inner, 0.15, 1.0), F(0, 0.15, 1.1));
  }
}

/** Square fountain pool in the octagonal court (added 2019) with planters at its corners. */
function fountain(M, mats, R, columns) {
  if (!R.holes.length) return;
  const hole = R.holes[0];
  const [x, z] = ringCentroid(hole);
  // court floor: grey/white tiles in red-brick bands
  const tile = courtTileTexture(52);
  tile.map.wrapS = tile.map.wrapT = THREE.RepeatWrapping;
  const shape = new THREE.Shape(hole.map(([px, pz]) => new THREE.Vector2(px, -pz)));
  const floor = new THREE.ShapeGeometry(shape);
  floor.rotateX(-Math.PI / 2);
  const uv = floor.attributes.uv, pos = floor.attributes.position;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 3, pos.getZ(i) / 3);
  floor.translate(0, 0.13, 0);
  M.add(new THREE.MeshStandardMaterial({ map: tile.map, bumpMap: tile.bump, bumpScale: 0.5, roughness: 0.85 }), floor);
  // the court lies on the building's diagonal grid
  const ang = longestAngle(R.outer);
  const nx = Math.sin(ang), nz = Math.cos(ang);
  const F = frameAt(x, z, nx, nz);
  const S = 4.6, rim = 0.35;
  for (const [lx, lz, w, d] of [[0, S / 2, S + rim, rim], [0, -S / 2, S + rim, rim], [S / 2, 0, rim, S], [-S / 2, 0, rim, S]])
    M.add(mats.white, box(w, 0.55, d), F(lx, 0, lz));
  M.add(mats.water, box(S - 0.1, 0.02, S - 0.1), F(0, 0.4, 0));
  // stepped centre bowl and a spout
  M.add(mats.white, new THREE.CylinderGeometry(0.35, 0.45, 0.9, 12).translate(0, 0.45, 0), F(0, 0, 0));
  M.add(mats.white, new THREE.CylinderGeometry(0.9, 0.5, 0.25, 16).translate(0, 0.12, 0), F(0, 0.9, 0));
  M.add(mats.water, new THREE.CylinderGeometry(0.05, 0.12, 0.9, 6).translate(0, 0.45, 0), F(0, 1.05, 0));
  columns.push({ x, z, r: S / 2 + 0.3, h: 0.6, hidden: true });
  // brick planters at the four corners
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const lx = sx * (S / 2 + 1.6), lz = sz * (S / 2 + 1.6);
    M.add(mats.brick, box(1.4, 0.6, 1.4), F(lx, 0, lz));
    M.add(mats.hedge, box(1.2, 0.5, 1.2), F(lx, 0.6, lz));
    columns.push({ x: x + lx * nz + lz * nx, z: z - lx * nx + lz * nz, r: 0.8, h: 1.1, hidden: true });
  }
}

function longestAngle(ring) {
  let best = 0, ang = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L > best) { best = L; ang = Math.atan2(q[0] - p[0], q[1] - p[1]); }
  }
  return ang;
}

// ------------------------------------------------------------------ SSE
/**
 * Double-height cream colonnade in front of the glazed lobby, with the school's name on the beam
 * (sse_03). Put on the long wall facing the campus centre that projects furthest.
 */
function colonnade(M, mats, R, columns, atlas, opts) {
  const c = ringCentroid(R.outer);
  const toC = [-c[0], -c[1]], l = Math.hypot(...toC) || 1;
  const facing = edges(R.outer, R.holes).filter((e) => e.L >= 20 && (e.nx * toC[0] + e.nz * toC[1]) / l > 0.6);
  if (!facing.length) return;
  facing.sort((a, b) => (b.mx * b.nx + b.mz * b.nz) - (a.mx * a.nx + a.mz * a.nz));
  const e = facing[0];
  const F = frameAt(e.mx, e.mz, e.nx, e.nz);
  const span = Math.min(e.L - 4, 28), n = Math.max(2, Math.round(span / 3.4)), out = 3.2, H = 9.2;
  for (let k = 0; k <= n; k++) {
    const lx = -span / 2 + (k * span) / n;
    M.add(mats.stone, box(0.8, H, 0.8), F(lx, 0, out));
    columns.push({ x: e.mx + e.nx * out + lx * e.nz, z: e.mz + e.nz * out - lx * e.nx, r: 0.45, h: H, hidden: true });
  }
  // beam and canopy slab back to the wall
  M.add(mats.stone, box(span + 1.6, 1.2, out + 0.9), F(0, H, (out + 0.9) / 2 - 0.2));
  // the lettering row is 8:1, so 7.6 x 0.95 m keeps the letters in proportion
  atlas.quad(atlas.wide(opts.text || 'SCHOOL OF SCIENCE & ENGINEERING'), F(0, H + 0.12, out + 0.71), 7.6, 0.95);
  // paved forecourt step
  M.add(mats.concrete, box(span + 2, 0.12, out + 2), F(0, 0, (out + 2) / 2));
}

// ------------------------------------------------------------------ Sports Complex
/**
 * Octagonal arena roof: the OSM outline is the octagon plus eight annexes, so fit the octagon to the
 * re-entrant corners, then raise a clerestory drum and a low eight-sided metal pyramid
 * (satellite crop sports-complex.jpg: very low pitch, light grey; interior shows clerestory windows).
 */
function octagonRoof(M, mats, R, solids, o) {
  const c = ringCentroid(R.outer);
  const pts = R.outer.map(([x, z]) => ({ d: Math.hypot(x - c[0], z - c[1]), a: Math.atan2(z - c[1], x - c[0]) })).sort((a, b) => a.d - b.d);
  const inner = pts.slice(0, Math.min(16, pts.length));
  // best rotation: the inner corners should sit on the octagon's sides
  let best = Infinity, phi = 0, apo = 20;
  for (let deg = 0; deg < 45; deg += 0.5) {
    const f = (deg * Math.PI) / 180;
    const ds = inner.map((p) => { const k = Math.round((p.a - f) / (Math.PI / 4)); return p.d * Math.cos(p.a - f - k * (Math.PI / 4)); });
    const mean = ds.reduce((s, v) => s + v, 0) / ds.length;
    const err = ds.reduce((s, v) => s + (v - mean) ** 2, 0);
    if (err < best) { best = err; phi = f; apo = mean; }
  }
  const Rc = apo / Math.cos(Math.PI / 8);
  const y0 = R.roofY - 0.2, y1 = y0 + (o.drum || 3.6), apex = y1 + (o.rise || 4.5);
  const corner = (k, rr) => { const a = phi + Math.PI / 8 + (k * Math.PI) / 4; return [c[0] + Math.cos(a) * rr, c[1] + Math.sin(a) * rr]; };
  // drum: concrete band with clerestory glazing, drawn once on a canvas
  const tex = canvasTexture(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#a9aaa5';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = '#2b3236';
      ctx.fillRect(i * 64 + 6, 30, 52, 62);
      ctx.fillStyle = '#9aa3a6';
      ctx.fillRect(i * 64 + 6, 30, 52, 4);
      ctx.fillStyle = '#555';
      for (let k = 1; k < 4; k++) ctx.fillRect(i * 64 + 6 + k * 13, 30, 2, 62);
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  const drumMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 });
  const pos = [], uv = [];
  for (let k = 0; k < 8; k++) {
    const a = corner(k, Rc), b = corner(k + 1, Rc);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = Math.round(L / 4);
    // outward-facing quad (corners run anticlockwise seen from above in x/z, so a->b, up)
    pos.push(b[0], y0, b[1], a[0], y0, a[1], a[0], y1, a[1], b[0], y0, b[1], a[0], y1, a[1], b[0], y1, b[1]);
    uv.push(u, 0, 0, 0, 0, 1, u, 0, 0, 1, u, 1);
  }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  dg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  dg.computeVertexNormals();
  fixOutward(dg, c);
  M.add(drumMat, dg);
  // roof: eight planes from an eave 1 m out to the apex
  const rp = [], ru = [];
  for (let k = 0; k < 8; k++) {
    const a = corner(k, Rc + 1.1), b = corner(k + 1, Rc + 1.1);
    rp.push(a[0], y1 - 0.15, a[1], b[0], y1 - 0.15, b[1], c[0], apex, c[1]);
    ru.push(0, 0, Rc / 4, 0, Rc / 8, Rc / 4);
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
  rg.setAttribute('uv', new THREE.Float32BufferAttribute(ru, 2));
  rg.computeVertexNormals();
  fixUp(rg);
  M.add(mats.metal, rg);
  // hip ridges catch the light as pale lines from the air
  for (let k = 0; k < 8; k++) {
    const a = corner(k, Rc + 1.1);
    const L = Math.hypot(a[0] - c[0], a[1] - c[1], apex - y1);
    const g = new THREE.BoxGeometry(0.25, 0.12, L);
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(a[0], y1 - 0.1, a[1]), new THREE.Vector3(c[0], apex, c[1]), UP);
    m.setPosition((a[0] + c[0]) / 2, (y1 + apex) / 2, (a[1] + c[1]) / 2);
    M.add(mats.white, g, m);
  }
  const ring = []; for (let k = 0; k < 8; k++) ring.push(corner(k, Rc));
  solids.push({ rings: [ring], h: apex, minH: 0, index: -1 });
}

/** Flip triangles whose normal faces towards c (x/z) so faces point outward. */
function fixOutward(g, c) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i += 3) {
    const ax = p.getX(i), az = p.getZ(i), bx = p.getX(i + 1), by = p.getY(i + 1), bz = p.getZ(i + 1), cx = p.getX(i + 2), cy = p.getY(i + 2), cz = p.getZ(i + 2);
    const ay = p.getY(i);
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3(bx - ax, by - ay, bz - az), new THREE.Vector3(cx - ax, cy - ay, cz - az));
    const mx = (ax + bx + cx) / 3 - c[0], mz = (az + bz + cz) / 3 - c[1];
    if (n.x * mx + n.z * mz < 0) swap(g, i);
  }
  g.computeVertexNormals();
}
function fixUp(g) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(p, i), b = new THREE.Vector3().fromBufferAttribute(p, i + 1), c = new THREE.Vector3().fromBufferAttribute(p, i + 2);
    if (new THREE.Vector3().crossVectors(b.sub(a), c.sub(a)).y < 0) swap(g, i);
  }
  g.computeVertexNormals();
}
function swap(g, i) {
  for (const name of ['position', 'uv']) {
    const at = g.attributes[name];
    if (!at) continue;
    const s = at.itemSize;
    for (let k = 0; k < s; k++) { const t = at.array[(i + 1) * s + k]; at.array[(i + 1) * s + k] = at.array[(i + 2) * s + k]; at.array[(i + 2) * s + k] = t; }
  }
}

// ------------------------------------------------------------------ name boards
/**
 * Concrete name board by the main approach to a building, black capitals on pale concrete
 * (law_02 and the Library and Three Sisters plinths). Placed off the wall that faces the nearest
 * campus road or footway, clear of other buildings.
 */
function nameBoard(M, mats, s, atlas, { insideBuilding, roadDist, columns }) {
  let best = null;
  for (const e of edges(s.R.outer, s.R.holes)) {
    if (e.L < 5) continue;
    const x = e.mx + e.nx * 5, z = e.mz + e.nz * 5;
    if (insideBuilding(x, z, 2.5)) continue;
    const rd = roadDist(x, z);
    if (rd < 1.2) continue;
    const score = rd - e.L * 0.05;
    if (!best || score < best.score) best = { e, x, z, score };
  }
  if (!best) return;
  const { e, x, z } = best;
  const lines = Array.isArray(s.text) ? s.text : [s.text];
  const W = 3.6, H = 1.9; // the face is 2:1 like its atlas cell
  // face the board along the wall's normal so it reads from the path
  const F = frameAt(x, z, e.nx, e.nz);
  M.add(mats.concrete, box(W + 0.3, 0.25, 0.7), F(0, 0, 0));
  M.add(mats.board, box(W, H, 0.4), F(0, 0.25, 0));
  const cell = atlas.cell(lines, { bg: '#d2cfc8', color: '#151515', size: 0.42 });
  atlas.quad(cell, F(0, 0.35, 0.205), 3.4, 1.7);
  atlas.quad(cell, mat4(x - e.nx * 0.205, 0.35, z - e.nz * 0.205, -e.nx, -e.nz), 3.4, 1.7);
  columns.push({ x: x - 0.9 * e.nz, z: z + 0.9 * e.nx, r: 0.45, h: 1.8, hidden: true });
  columns.push({ x: x + 0.9 * e.nz, z: z - 0.9 * e.nx, r: 0.45, h: 1.8, hidden: true });
}

/**
 * One 2048 x 1024 canvas holding every board's lettering in 512 x 256 cells, plus the roundel and
 * the jaali pattern, so all signs are one draw call. Lettering is plain bold sans-serif.
 */
function signAtlas() {
  const CW = 512, CH = 256, COLS = 4, ROWS = 4; // the last row is kept for 8:1 lettering strips
  const cv = document.createElement('canvas');
  cv.width = CW * COLS;
  cv.height = CH * ROWS;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, cv.width, cv.height);
  let next = 0, wideUsed = 0;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const rectOf = (i) => [(i % COLS) * CW, Math.floor(i / COLS) * CH, CW, CH];
  const write = (r, lines, { bg, color, size }) => {
    const [x, y, w, h] = r;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(x, y, w, h); }
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lh = (h * 0.9) / Math.max(2, lines.length);
    lines.forEach((t, k) => {
      let fs = Math.min(lh * 0.82, h * size);
      ctx.font = `bold ${fs}px "Helvetica Neue", Arial, sans-serif`;
      const wdt = ctx.measureText(t).width;
      if (wdt > w * 0.92) { fs *= (w * 0.92) / wdt; ctx.font = `bold ${fs}px "Helvetica Neue", Arial, sans-serif`; }
      ctx.fillText(t, x + w / 2, y + h / 2 + (lines.length > 1 ? (k - (lines.length - 1) / 2) * lh : 0));
    });
    ctx.restore();
    tex.needsUpdate = true;
    return r;
  };
  const atlas = {
    tex, geos: [],
    /** A 2:1 cell of text lines; returns its pixel rect. */
    cell(lines, { bg = '#d2cfc8', color = '#151515', size = 0.4 } = {}) {
      if (next >= COLS * (ROWS - 1)) return atlas.ROUNDEL;
      return write(rectOf(next++), Array.isArray(lines) ? lines : [lines], { bg, color, size });
    },
    /** A full-width 8:1 strip of one line of lettering on a transparent ground. */
    wide(text, { color = '#1d1d1d' } = {}) {
      if (wideUsed) return atlas.ROUNDEL;
      wideUsed = 1;
      return write([0, (ROWS - 1) * CH + CH / 4, CW * COLS, CH / 2], [text], { bg: null, color, size: 0.75 });
    },
    /** A double-sided quad of width w, height h (bottom edge at the frame origin) showing rect r. */
    quad(r, m4, w, h) {
      const g = new THREE.PlaneGeometry(w, h);
      g.translate(0, h / 2, 0);
      const [x, y, rw, rh] = r;
      const u0 = x / cv.width, u1 = (x + rw) / cv.width, v0 = 1 - (y + rh) / cv.height, v1 = 1 - y / cv.height;
      const uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), v0 + uv.getY(k) * (v1 - v0));
      g.applyMatrix4(m4);
      atlas.geos.push(g.toNonIndexed());
    },
  };
  // roundel: cobalt disc, white border and flowing strokes (an original pattern, not real script)
  atlas.ROUNDEL = rectOf(next++);
  {
    const [x, y] = atlas.ROUNDEL;
    const cx = x + CW / 2, cy = y + CH / 2, r = CH / 2 - 6;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(CW / CH, 1); // the quad is square, the cell is 2:1
    ctx.translate(-cx, -cy);
    ctx.fillStyle = '#f2f0ea';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
    ctx.fillStyle = '#23338a';
    ctx.beginPath(); ctx.arc(cx, cy, r - 9, 0, 7); ctx.fill();
    ctx.strokeStyle = '#f2f0ea';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    const rand = rng(5);
    for (let k = 0; k < 9; k++) {
      ctx.beginPath();
      const sx = cx - r * 0.65 + rand() * r * 1.3, sy = cy - r * 0.3 + rand() * r * 0.6;
      ctx.moveTo(sx, sy);
      ctx.bezierCurveTo(sx + (rand() - 0.5) * 60, sy - 40 * rand(), sx + (rand() - 0.5) * 60, sy + 30 * rand(), sx + (rand() - 0.5) * 70, sy + (rand() - 0.5) * 30);
      ctx.stroke();
    }
    ctx.restore();
  }
  // jaali: concrete lattice of diagonal squares with transparent holes
  atlas.JAALI = rectOf(next++);
  {
    const [x, y] = atlas.JAALI;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, CW, CH); ctx.clip();
    ctx.strokeStyle = '#9d998f';
    ctx.lineWidth = 6;
    for (let k = -CH; k < CW + CH; k += 26) {
      ctx.beginPath(); ctx.moveTo(x + k, y); ctx.lineTo(x + k + CH, y + CH); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + k, y + CH); ctx.lineTo(x + k + CH, y); ctx.stroke();
    }
    ctx.strokeRect(x + 3, y + 3, CW - 6, CH - 6);
    ctx.restore();
  }
  return atlas;
}

// ------------------------------------------------------------------ main gate
/**
 * North gate: the entry road crosses the drain on a short bridge, with a guard house just inside
 * (OSM "LUMS Entrance Gate", satellite crop gate-1-north.jpg). Adds the bridge parapets over the drain,
 * a boom barrier across the road at the gate, and a few concrete jersey barriers (walk2_004).
 */
function gate(M, mats, R, data, columns) {
  if (!R) return;
  const [hx, hz] = ringCentroid(R.outer);
  // the gate nearest the guard house
  let g = null;
  for (const gt of data.gates) if (!g || Math.hypot(gt.x - hx, gt.z - hz) < Math.hypot(g.x - hx, g.z - hz)) g = gt;
  if (!g || Math.hypot(g.x - hx, g.z - hz) > 40) return;
  // the road through that gate
  let road = null, seg = null, bd = Infinity;
  for (const r of data.roads) {
    if (['footway', 'path', 'steps', 'cycleway'].includes(r.kind)) continue;
    const pts = flatToRing(r.pts);
    for (let i = 1; i < pts.length; i++) {
      const c = closestOnSegment(g.x, g.z, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
      if (c.d < bd) { bd = c.d; road = r; seg = [pts[i - 1], pts[i]]; }
    }
  }
  if (!road || bd > 8) return;
  const roadW = roadWidth(road);
  let dx = seg[1][0] - seg[0][0], dz = seg[1][1] - seg[0][1];
  const L = Math.hypot(dx, dz); dx /= L; dz /= L;
  // boom barrier: post on the guard-house side, red and white arm across the road
  const side = Math.sign((hx - g.x) * -dz + (hz - g.z) * dx) || 1;
  const px = g.x + -dz * side * (roadW / 2 + 0.6), pz = g.z + dx * side * (roadW / 2 + 0.6);
  M.add(mats.concrete, box(0.5, 1.1, 0.5), mat4(px, 0, pz, dx, dz));
  const armL = roadW + 0.4;
  // arm along the road's normal, from the post across the carriageway, in red and white bands
  const ax = dz * side, az = -dx * side;
  const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(ax, 0, az), UP, new THREE.Vector3(-az, 0, ax));
  const bands = 8;
  for (let k = 0; k < bands; k++) {
    const seg = new THREE.BoxGeometry(armL / bands, 0.1, 0.1);
    seg.translate(armL * (k + 0.5) / bands, 0, 0);
    M.add(paint(k % 2 ? 0xf2f2ee : 0xc8202a), seg, basis.clone().setPosition(px, 1.0, pz));
  }
  columns.push({ x: px, z: pz, r: 0.35, h: 1.2, hidden: true });
  // bridge: where this road (or its continuation) crosses a waterway near the gate
  for (const w of data.waterways) {
    const wp = flatToRing(w.pts);
    for (const r of data.roads) {
      if (['footway', 'path', 'steps', 'cycleway'].includes(r.kind)) continue;
      const rp = flatToRing(r.pts);
      for (let i = 1; i < rp.length; i++)
        for (let j = 1; j < wp.length; j++) {
          const X = intersect(rp[i - 1], rp[i], wp[j - 1], wp[j]);
          if (!X || Math.hypot(X[0] - g.x, X[1] - g.z) > 60) continue;
          let ex = rp[i][0] - rp[i - 1][0], ez = rp[i][1] - rp[i - 1][1];
          const l = Math.hypot(ex, ez); ex /= l; ez /= l;
          const span = waterWidth(w) + 8; // channel plus its reed banks (ground.js draws the banks 6 m wider)
          const rw = roadWidth(r);
          for (const s of [-1, 1]) {
            const ox = X[0] - ez * s * (rw / 2 + 0.25), oz = X[1] + ex * s * (rw / 2 + 0.25);
            M.add(mats.concrete, box(0.3, 0.9, span), mat4(ox, 0, oz, ex, ez));
            for (const t of [-span / 2, span / 2]) columns.push({ x: ox + ex * t * 0.5, z: oz + ez * t * 0.5, r: 0.3, h: 0.9, hidden: true });
          }
          // deck under the carriageway so the channel does not show through at the edges
          M.add(mats.concrete, box(rw + 0.8, 0.5, span), mat4(X[0], -0.42, X[1], ex, ez));
        }
    }
  }
  // jersey barriers lined up along the verge of the inside approach (kept off the carriageway so
  // traffic is not blocked)
  const inward = Math.sign(dx * (hx - g.x) + dz * (hz - g.z)) || 1;
  for (let k = 0; k < 3; k++) {
    const t = 8 + k * 3.2, s = -side;
    const x = g.x + dx * t * inward + -dz * s * (roadW / 2 + 0.8);
    const z = g.z + dz * t * inward + dx * s * (roadW / 2 + 0.8);
    const jb = new THREE.CylinderGeometry(0.15, 0.3, 0.8, 4, 1);
    jb.rotateY(Math.PI / 4);
    jb.scale(1, 1, 6.5);
    jb.translate(0, 0.4, 0);
    M.add(mats.concrete, jb, mat4(x, 0, z, dx, dz));
    columns.push({ x, z, r: 0.5, h: 0.8, hidden: true });
  }
}

function intersect(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [a[0] + t * r[0], a[1] + t * r[1]];
}

// ------------------------------------------------------------------ Khoka
/**
 * The Khoka: a tea stall in the tree-shaded plaza north-west of PDC (OSM "Ejaz Bhai"). A small brick
 * room under a corrugated sheet awning on steel poles, a counter, and plastic chairs round plastic
 * tables scattered under the trees (facades.json; no photo of the stall itself, so a guess).
 */
function khoka(M, mats, lm, R, { insideBuilding, roadDist, data, columns, quality }) {
  if (!R) return;
  const [x, z] = ringCentroid(R.outer);
  const ang = longestAngle(R.outer);
  const nx = Math.sin(ang), nz = Math.cos(ang);
  const F = frameAt(x, z, nx, nz);
  const ext = Math.max(...R.outer.map((p) => Math.hypot(p[0] - x, p[1] - z)));
  const w = ext * 1.3, d = ext * 0.9;
  M.add(mats.brick, box(w, 2.6, d), F(0, 0, 0));
  // awning 6 x 5 m sloping forward, on four poles
  const sheet = new THREE.BoxGeometry(w + 3, 0.06, d + 4);
  const sm = F(0, 2.95, 1.6);
  sm.multiply(new THREE.Matrix4().makeRotationX(0.08));
  M.add(paint(0x8f9a9e), sheet, sm);
  for (const sx of [-1, 1]) {
    M.add(mats.steel, box(0.08, 2.8, 0.08), F(sx * (w / 2 + 1.3), 0, d / 2 + 3.3));
    columns.push({ x: x + sx * (w / 2 + 1.3) * nz + (d / 2 + 3.3) * nx, z: z - sx * (w / 2 + 1.3) * nx + (d / 2 + 3.3) * nz, r: 0.1, h: 2.8, hidden: true });
  }
  // counter, urns and a hand-painted board
  M.add(paint(0x3f6f8f), box(w * 0.9, 1.0, 0.6), F(0, 0, d / 2 + 0.4));
  for (const sx of [-0.25, 0.1]) M.add(mats.finial, new THREE.CylinderGeometry(0.18, 0.2, 0.45, 10).translate(0, 0.22, 0), F(sx * w, 1.0, d / 2 + 0.4));
  // plastic tables and chairs under the trees
  const rand = rng(77);
  const trees = data.trees;
  const tables = [];
  const n = quality === 'low' ? 6 : 12;
  for (let k = 0; k < 120 && tables.length < n; k++) {
    const a = rand() * Math.PI * 2, rr = 5 + rand() * 12;
    const tx = x + Math.cos(a) * rr, tz = z + Math.sin(a) * rr;
    if (insideBuilding(tx, tz, 2) || roadDist(tx, tz) < 1.2) continue;
    if (tables.some((t) => Math.hypot(t[0] - tx, t[1] - tz) < 2.6)) continue;
    let nearTrunk = false;
    for (let i = 0; i < trees.length; i += 3) if (Math.hypot(trees[i] - tx, trees[i + 1] - tz) < 1.4) { nearTrunk = true; break; }
    if (nearTrunk) continue;
    tables.push([tx, tz]);
  }
  const chairs = [];
  for (const [tx, tz] of tables) {
    const m = 2 + Math.floor(rand() * 3), a0 = rand() * 6;
    for (let k = 0; k < m; k++) {
      const a = a0 + (k * Math.PI * 2) / m + (rand() - 0.5) * 0.4;
      chairs.push([tx + Math.cos(a) * 0.85, tz + Math.sin(a) * 0.85, Math.atan2(-Math.cos(a), -Math.sin(a)) + (rand() - 0.5) * 0.5]);
    }
    columns.push({ x: tx, z: tz, r: 0.5, h: 0.75, hidden: true });
  }
  const plastic = new THREE.MeshStandardMaterial({ roughness: 0.45 });
  const table = mergeGeometries([
    new THREE.CylinderGeometry(0.45, 0.45, 0.04, 16).translate(0, 0.72, 0),
    new THREE.CylinderGeometry(0.06, 0.25, 0.7, 8).translate(0, 0.35, 0),
  ].map((g) => g.toNonIndexed()));
  const chair = mergeGeometries([
    new THREE.BoxGeometry(0.44, 0.05, 0.42).translate(0, 0.44, 0),
    new THREE.BoxGeometry(0.44, 0.42, 0.05).translate(0, 0.68, -0.2),
    ...[[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]].map(([lx, lz]) => new THREE.BoxGeometry(0.04, 0.44, 0.04).translate(lx, 0.22, lz)),
  ].map((g) => g.toNonIndexed()));
  const place = (geo, list, colours) => {
    const im = new THREE.InstancedMesh(geo, plastic, list.length);
    const c = new THREE.Color();
    list.forEach((p, i) => {
      im.setMatrixAt(i, mat4(p[0], 0, p[1], Math.sin(p[2] || 0), Math.cos(p[2] || 0)));
      im.setColorAt(i, c.set(colours[Math.floor(rand() * colours.length)]));
    });
    im.castShadow = true;
    im.receiveShadow = true;
    lm.add(im);
  };
  // white monobloc tables; chairs mostly white with the odd red, green and blue one
  if (tables.length) place(table, tables, ['#efeee8', '#efeee8', '#dcdad2']);
  if (chairs.length) place(chair, chairs, ['#efeee8', '#efeee8', '#efeee8', '#b8302a', '#2f6b3a', '#2d4f86']);
}
