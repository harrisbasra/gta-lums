// The ground: DHA plots outside, a paved campus with OSM-mapped lawns on top, pitches, parking,
// roads with kerbs and markings, paver walkways, the drain, the campus boundary wall with its
// gates, and a cheap distant-city fill. All flat layers sit a few centimetres apart.
import * as THREE from 'three';
import { grassTexture, dirtTexture, pavingTexture, paverTexture, footwayTexture, courtTileTexture, asphaltTexture, turfTexture, waterTexture, brickTexture, cityTexture, makeTex, rng } from '../core/textures.js';
import { flatToRing, ringCentroid, closestOnSegment } from '../core/geom.js';
import { worldPBR, waterRipples } from './surface.js';

const LAYER = { base: 0, campus: 0.02, field: 0.03, wood: 0.035, grass: 0.04, plaza: 0.05, parking: 0.06, pitch: 0.07, track: 0.075, water: 0.08, pool: 0.085, road: 0.1, roadLine: 0.115, path: 0.12 };

function std(tex, repeatMetres, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ map: tex.map, bumpMap: tex.bump, bumpScale: opts.bump ?? 0.6, roughness: opts.rough ?? 0.95, color: opts.color ?? 0xffffff, polygonOffset: true, polygonOffsetFactor: -(opts.order || 1), polygonOffsetUnits: -(opts.order || 1) });
  m.userData.repeat = repeatMetres;
  // above 'low': a photo texture in world space (src/world/surface.js); the canvas stays the fallback
  if (opts.real) worldPBR(m, opts.real.key, { ground: true, ...opts.real });
  return m;
}

/** Flat polygon (with holes) at height y; UVs in world metres / repeat. */
function flatPoly(outerFlat, holesFlat, y, mat) {
  const shape = new THREE.Shape(flatToRing(outerFlat).map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const h of holesFlat || []) shape.holes.push(new THREE.Path(flatToRing(h).map(([x, z]) => new THREE.Vector2(x, -z))));
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position, uv = g.attributes.uv, r = mat.userData.repeat || 4;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / r, pos.getZ(i) / r);
  g.translate(0, y, 0);
  return g;
}

/** Merge geometries of one material into a mesh. */
function merged(geoms, mat, name) {
  if (!geoms.length) return null;
  let n = 0, ni = 0;
  for (const g of geoms) { n += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2), I = new Uint32Array(ni);
  let o = 0, oi = 0;
  for (const g of geoms) {
    const c = g.attributes.position.count;
    if (!g.attributes.normal) g.computeVertexNormals();
    P.set(g.attributes.position.array, o * 3);
    N.set(g.attributes.normal.array, o * 3);
    U.set(g.attributes.uv.array, o * 2);
    if (g.index) for (let k = 0; k < g.index.count; k++) I[oi++] = g.index.array[k] + o;
    else for (let k = 0; k < c; k++) I[oi++] = k + o;
    o += c;
  }
  const G = new THREE.BufferGeometry();
  G.setAttribute('position', new THREE.BufferAttribute(P, 3));
  G.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  G.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  G.setIndex(new THREE.BufferAttribute(I, 1));
  const m = new THREE.Mesh(G, mat);
  m.receiveShadow = true;
  m.name = name;
  return m;
}

/** A ribbon along a polyline with mitred joints; UV u across, v along (metres / repeat). */
function ribbon(flat, w, y, repeat, dash) {
  const pts = flatToRing(flat);
  const pos = [], uv = [], idx = [];
  let along = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], prev = pts[Math.max(i - 1, 0)], next = pts[Math.min(i + 1, pts.length - 1)];
    let dx = next[0] - prev[0], dz = next[1] - prev[1];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    // mitre length, capped so sharp bends do not spike
    let k = 1;
    if (i > 0 && i < pts.length - 1) {
      const ax = p[0] - prev[0], az = p[1] - prev[1], la = Math.hypot(ax, az) || 1;
      const cos = (ax / la) * dx + (az / la) * dz;
      k = Math.min(1 / Math.max(cos, 0.5), 2);
    }
    if (i > 0) along += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    const hw = (w / 2) * k;
    pos.push(p[0] - dz * hw, y, p[1] + dx * hw, p[0] + dz * hw, y, p[1] - dx * hw);
    uv.push(0, along / repeat, w / repeat, along / repeat);
    if (i < pts.length - 1 && !(dash && Math.floor(along / dash) % 2)) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** A round disc to cap road ends and fill joints. */
function disc(x, z, r, y, repeat) {
  const g = new THREE.CircleGeometry(r, 14);
  g.rotateX(-Math.PI / 2);
  g.translate(x, y, z);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / repeat, pos.getZ(i) / repeat);
  return g;
}

/** Campus walkways and lanes are wider than OSM's defaults (walk2_009, sdsb_01: footways 4-6 m). */
const MIN_W = { footway: 4.5, path: 3, pedestrian: 6, service: 6.5, living_street: 6 };
/** Width a road is drawn at; props.js uses the same so lamps stand beside, not on, the paving. */
export const roadWidth = (r) => (r.campus && MIN_W[r.kind] ? Math.max(r.w, MIN_W[r.kind]) : r.w);
/** The drain along the north boundary (Rohi Nala) is a ~12-15 m channel in the satellite crop, not OSM's 4 m. */
export const waterWidth = (w) => (w.kind === 'drain' || w.kind === 'canal' ? Math.max(w.w, 12) : w.w);
const PATHS = ['footway', 'path', 'cycleway', 'steps', 'pedestrian'];

export function buildGround(data) {
  const quality = (typeof window !== 'undefined' && window.__lumsQuality) || 'medium';
  const group = new THREE.Group();
  group.name = 'ground';
  const grass = grassTexture();
  const fw = footwayTexture();
  // photo textures (public/textures/LICENSE.md), tinted to the colours measured from campus photos
  // (reference/campus-notes.md): lawn #718239, pavers #9e9488, asphalt #4a4a48
  const M = {
    base: std(dirtTexture(12, '#a89880'), 12, { order: 1, real: { key: 'dust', tint: '#9c8c74', rough: [0.75, 1.0], macro: 0.9, normal: 0.8 } }),
    // campus is hard-paved by default: grey interlocking concrete pavers #9e9488 (campus-notes.md)
    campus: std(paverTexture(51), 2, { order: 2, bump: 0.8, real: { key: 'pavers', tint: '#948a7e', rough: [0.55, 0.95], macro: 0.6 } }),
    grass: std(grass, 7, { order: 3, real: { key: 'grass', tint: '#58702c', rough: [0.75, 1.0], macro: 0.9, normal: 0.8, ground: false } }),
    field: std(dirtTexture(22, '#8e8a5c'), 10, { order: 3, real: { key: 'grass_leafy', tint: '#7d7a4e', rough: [0.75, 1.0], macro: 1.0, ground: false } }),
    wood: std(grass, 7, { order: 3, color: 0xb4b8a0, real: { key: 'grass_leafy', tint: '#5f6638', rough: [0.75, 1.0], macro: 1.0, ground: false } }),
    // mapped plazas: grey/white tiles in red-brick bands (Academic Block court, PDC terrace)
    plaza: std(courtTileTexture(52), 3, { order: 4, bump: 0.6, real: { key: 'concrete', mode: 'detail', rough: [0.45, 0.9], macro: 0.4, normal: 0.6 } }),
    parking: std(asphaltTexture(41), 6, { order: 5, color: 0xd5d2cc, real: { key: 'asphalt', tint: '#58575a', rough: [0.55, 1.0], macro: 0.6 } }),
    pitch: std(turfTexture(), 12, { order: 6, real: { key: 'grass', tint: '#4e702a', rough: [0.75, 1.0], macro: 0.7, normal: 0.6, ground: false } }),
    track: std(dirtTexture(23, '#a0583c'), 6, { order: 6, real: { key: 'dirt', tint: '#9a5a3e', rough: [0.7, 1.0], macro: 0.5 } }),
    water: new THREE.MeshStandardMaterial({ map: waterTexture().map, roughness: 0.15, metalness: 0.1, color: 0x9fb2a4, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 }),
    pool: new THREE.MeshStandardMaterial({ color: 0x3fa7c9, roughness: 0.1, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }),
    road: std(asphaltTexture(14), 8, { order: 8, real: { key: 'asphalt', tint: '#404042', rough: [0.5, 1.0], macro: 0.7 } }),
    // paint worn by tyres: the asphalt photo shows through as grime and grain
    roadLine: worldPBR(new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -9, polygonOffsetUnits: -9 }), 'asphalt', { mode: 'detail', tintMul: 0.9, rough: [0.45, 0.85], macro: 0.5, normal: 0.5, ground: true }),
    // walkways: buff-grey pavers with red edge bands, u across the path
    path: std(fw, 2, { order: 10, bump: 1.0, real: { key: 'pavers', mode: 'detail', rough: [0.5, 0.95], macro: 0.4 } }),
    // brick-paved lanes (older hostel and faculty paths)
    brick: std(pavingTexture(13), 2, { order: 10, bump: 1.2, real: { key: 'brickpave', tint: '#8f5038', rough: [0.6, 1.0], macro: 0.5 } }),
    dirtpath: std(dirtTexture(24, '#a58d6c'), 4, { order: 10, real: { key: 'dirt', tint: '#a08a6a', rough: [0.75, 1.0], macro: 0.6 } }),
    court: new THREE.MeshStandardMaterial({ color: 0x3b6f8f, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 }),
    clay: std(dirtTexture(25, '#b49a72'), 4, { order: 8, real: { key: 'dirt', tint: '#b09670', rough: [0.7, 1.0], macro: 0.3 } }),
    kerb: worldPBR(new THREE.MeshStandardMaterial({ color: 0xb3ada2, roughness: 0.9 }), 'concrete', { mode: 'detail', rough: [0.6, 0.95], macro: 0.3, normal: 0.8 }),
  };
  worldPBR(M.court, 'concrete', { mode: 'detail', rough: [0.6, 0.9], macro: 0.2, normal: 0.4, ground: true });
  M.water.map.repeat.set(1, 1);
  waterRipples(M.water);

  // the base plane: DHA dust and plots out to the horizon
  const base = new THREE.PlaneGeometry(16000, 16000);
  base.rotateX(-Math.PI / 2);
  const bu = base.attributes.uv, bp = base.attributes.position;
  for (let i = 0; i < bp.count; i++) bu.setXY(i, bp.getX(i) / 12, bp.getZ(i) / 12);
  const baseMesh = new THREE.Mesh(base, M.base);
  baseMesh.receiveShadow = true;
  baseMesh.userData.noChunk = true;
  group.add(baseMesh);

  // campus is paved by default; lawns (OSM leisure=park/garden, landuse=grass) and the rest go on top
  const buckets = { campus: [flatPoly(data.campus, [], LAYER.campus, M.campus)] };
  const add = (k, g) => (buckets[k] ||= []).push(g);
  const kerbs = [];
  const roadIndex = new SegIndex();
  for (const r of data.roads) roadIndex.addLine(flatToRing(r.pts), roadWidth(r) / 2, r);
  for (const a of data.areas) {
    let k = a.kind;
    if (k === 'pitch') {
      const sport = a.sport || '';
      if (/tennis|basketball|volleyball|badminton|futsal/.test(sport) || a.surface === 'acrylic' || a.surface === 'hard') k = 'court';
    }
    if (!M[k]) continue;
    add(k, flatPoly(a.outer, a.holes, LAYER[k === 'court' ? 'pitch' : k] + (a.campus ? 0 : -0.005), M[k]));
    if (a.kind === 'pitch') pitchMarkings(a, add, M);
    // low concrete edging between lawn and paving, broken where a path or road runs through
    if (a.campus && (k === 'grass' || k === 'wood')) for (const ring of [a.outer, ...(a.holes || [])]) kerbs.push(...kerbRuns(closeRing(flatToRing(ring)), 0, 0.14, 0.09, roadIndex, null));
  }

  // roads and paths
  const crossings = [];
  for (const r of data.roads) {
    const w = roadWidth(r);
    const pts = flatToRing(r.pts);
    if (PATHS.includes(r.kind)) {
      const dirt = r.surface === 'dirt' || r.surface === 'ground' || r.surface === 'gravel' || (!r.campus && r.kind === 'path');
      // campus lanes mapped as highway=path get brick paving, footways get pavers (photos)
      const k = dirt ? 'dirtpath' : r.campus && r.kind === 'path' ? 'brick' : 'path';
      add(k, k === 'path' ? ribbonAcross(r.pts, w, LAYER.path, 2) : ribbon(r.pts, w, LAYER.path, 2));
      for (const p of [pts[0], pts.at(-1)]) add(k === 'path' ? 'campus' : k, disc(p[0], p[1], w / 2, LAYER.path - 0.002, 2));
    } else {
      add('road', ribbon(r.pts, w, LAYER.road, 8));
      for (const p of [pts[0], pts.at(-1)]) add('road', disc(p[0], p[1], w / 2, LAYER.road - 0.002, 8));
      if (['secondary', 'tertiary', 'primary'].includes(r.kind) && !r.oneway) add('roadLine', ribbon(r.pts, 0.15, LAYER.roadLine, 1, 3));
      // dashed centre line on the campus loop roads (two-lane with kerbs, campus-notes.md)
      if (r.campus && r.kind === 'service' && w >= 6) add('roadLine', ribbon(r.pts, 0.12, LAYER.roadLine, 1, 2.5));
      if (['secondary', 'primary'].includes(r.kind)) {
        // white edge lines
        add('roadLine', offsetRibbon(r.pts, w / 2 - 0.4, 0.12, LAYER.roadLine));
        add('roadLine', offsetRibbon(r.pts, -(w / 2 - 0.4), 0.12, LAYER.roadLine));
      }
      // raised kerbs along campus roads, 15 cm, skipped where another road or path joins
      if (r.campus) for (const s of [-1, 1]) kerbs.push(...kerbRuns(pts, s * (w / 2 + 0.1), 0.2, 0.15, roadIndex, r));
      if (r.campus) crossings.push({ r, pts, w });
    }
  }
  // zebra crossings where a campus footway crosses a campus road
  for (const f of data.roads) {
    if (!f.campus || f.kind !== 'footway') continue;
    const fp = flatToRing(f.pts);
    for (const c of crossings)
      for (let i = 1; i < fp.length; i++)
        for (let j = 1; j < c.pts.length; j++) {
          const X = segX(fp[i - 1], fp[i], c.pts[j - 1], c.pts[j]);
          if (X) add('roadLine', zebra(X, c.pts[j - 1], c.pts[j], c.w, Math.min(roadWidth(f), 4)));
        }
  }
  // drains and canals: a reed bank and a dark water strip, at ground level so the base does not hide them
  for (const w of data.waterways) {
    const ww = waterWidth(w);
    add('wood', ribbon(w.pts, ww + 6, LAYER.water - 0.01, 7)); // reedy banks, drawn with the tree-shade grass
    add('water', ribbon(w.pts, ww * 0.55, LAYER.water, 6));
  }

  for (const [k, list] of Object.entries(buckets)) {
    const m = merged(list, M[k], k);
    if (m) group.add(m);
  }
  if (kerbs.length) {
    const m = merged(kerbs, M.kerb, 'kerbs');
    m.castShadow = false;
    group.add(m);
  }
  group.add(boundaryWall(data));
  if (quality !== 'low') group.add(distantCity(data, quality));
  return group;
}

const closeRing = (r) => r.concat([r[0]]);

/** Uniform-grid index of road centre lines, to ask "is this point on a road or path?". */
export class SegIndex {
  constructor(cell = 20) { this.cell = cell; this.map = new Map(); }
  addLine(pts, hw, r) {
    for (let i = 1; i < pts.length; i++) {
      const s = { a: pts[i - 1], b: pts[i], hw, r };
      const x0 = Math.floor((Math.min(s.a[0], s.b[0]) - hw) / this.cell), x1 = Math.floor((Math.max(s.a[0], s.b[0]) + hw) / this.cell);
      const z0 = Math.floor((Math.min(s.a[1], s.b[1]) - hw) / this.cell), z1 = Math.floor((Math.max(s.a[1], s.b[1]) + hw) / this.cell);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const k = `${x},${z}`;
        if (!this.map.has(k)) this.map.set(k, []);
        this.map.get(k).push(s);
      }
    }
  }
  /** On any road other than `skip` (within its half-width + pad)? */
  on(x, z, skip, pad = 0.3) {
    const l = this.map.get(`${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`);
    if (!l) return false;
    for (const s of l) if (s.r !== skip && closestOnSegment(x, z, s.a[0], s.a[1], s.b[0], s.b[1]).d < s.hw + pad) return true;
    return false;
  }
}

/**
 * Kerb or edging along a polyline, offset sideways by `off`, as runs of a small box section
 * (width w, height h). Breaks wherever the kerb would cross another road or path.
 */
function kerbRuns(pts, off, w, h, index, self) {
  const out = [];
  let run = [];
  const flush = () => { if (run.length >= 2) out.push(kerbGeo(run, w, h)); run = []; };
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.01) continue;
    const dx = (bx - ax) / L, dz = (bz - az) / L;
    const n = Math.max(1, Math.ceil(L / 1.5));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const t = (k / n) * L;
      const x = ax + dx * t - dz * off, z = az + dz * t + dx * off;
      if (index.on(x, z, self, 0.2)) flush();
      else run.push([x, z]);
    }
  }
  flush();
  return out;
}

function kerbGeo(pts, w, h) {
  const pos = [], idx = [], uv = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
    let dx = q[0] - o[0], dz = q[1] - o[1];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    const nx = -dz * w / 2, nz = dx * w / 2;
    // four corners of the section: left-bottom, left-top, right-top, right-bottom
    pos.push(p[0] + nx, 0, p[1] + nz, p[0] + nx, h, p[1] + nz, p[0] - nx, h, p[1] - nz, p[0] - nx, 0, p[1] - nz);
    uv.push(0, i, 0, i, 1, i, 1, i);
    if (i) {
      const a = (i - 1) * 4, b = i * 4;
      for (const [s, t] of [[0, 1], [1, 2], [2, 3]]) idx.push(a + s, b + s, b + t, a + s, b + t, a + t);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Ribbon with u running 0..1 across the width (for the banded walkway texture). */
function ribbonAcross(flat, w, y, repeat) {
  const g = ribbon(flat, w, y, repeat);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, i % 2);
  return g;
}

function segX(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [a[0] + t * r[0], a[1] + t * r[1]];
}

/** Zebra stripes across a road at X: stripes 0.5 m wide, 0.5 m apart, running along the road. */
function zebra(X, a, b, roadW, crossW) {
  let dx = b[0] - a[0], dz = b[1] - a[1];
  const l = Math.hypot(dx, dz) || 1;
  dx /= l; dz /= l;
  const geos = [];
  for (let s = -roadW / 2 + 0.5; s < roadW / 2 - 0.4; s += 1.0) {
    const cx = X[0] - dz * s, cz = X[1] + dx * s;
    geos.push(ribbon([cx - dx * crossW / 2, cz - dz * crossW / 2, cx + dx * crossW / 2, cz + dz * crossW / 2], 0.5, LAYER.roadLine, 1));
  }
  return mergeSimple(geos);
}
function mergeSimple(geos) {
  const m = merged(geos, null, '');
  return m.geometry;
}

/**
 * Lahore beyond the DHA ring that OSM covers: low plastered boxes (2-4 storeys) in off-white and
 * sandstone tints, a few taller plazas and thin minaret silhouettes, fading into the haze
 * (aerial_01 horizon). One instanced mesh, no shadows, never streamed out.
 */
function distantCity(data, quality) {
  // the OSM area (scripts/geo.mjs BBOX) is x -950..1045, z -790..874; DHA buildings reach ~420 m past
  // the campus, so start the fill just outside that and run to the far plane on 'high'.
  const X0 = -840, X1 = 950, Z0 = -770, Z1 = 790, RMAX = quality === 'high' ? 1700 : 1300;
  const rand = rng(404);
  const items = [];
  const target = quality === 'high' ? 6000 : 3000;
  for (let k = 0; items.length < target && k < target * 6; k++) {
    const a = rand() * Math.PI * 2, r = 700 + Math.sqrt(rand()) * (RMAX - 700);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (x > X0 && x < X1 && z > Z0 && z < Z1) continue;
    const roll = rand();
    if (roll < 0.012) items.push([x, z, 2.2, 30 + rand() * 12, 2.2, 0]); // minaret
    else if (roll < 0.06) items.push([x, z, 18 + rand() * 20, 18 + rand() * 22, 14 + rand() * 16, 1]); // plaza
    else items.push([x, z, 9 + rand() * 12, 6 + rand() * 7, 9 + rand() * 14, 2]); // houses
  }
  const tex = cityTexture();
  tex.map.wrapS = tex.map.wrapT = THREE.RepeatWrapping;
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  const mat = new THREE.MeshLambertMaterial({ map: tex.map });
  const im = new THREE.InstancedMesh(g, mat, items.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const tints = ['#f1ece2', '#e6dccb', '#ddd2bf', '#d8d4cc', '#eadfc8', '#cfc6b6', '#e9e4dc'];
  const c = new THREE.Color();
  items.forEach(([x, z, w, h, d, kind], i) => {
    q.setFromAxisAngle(up, kind === 0 ? 0 : Math.round(rand() * 2) * 0.12);
    im.setMatrixAt(i, m4.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(w, h, d)));
    im.setColorAt(i, c.set(kind === 0 ? '#e8e4da' : tints[Math.floor(rand() * tints.length)]));
  });
  im.castShadow = false;
  im.receiveShadow = false;
  im.frustumCulled = false;
  im.userData.noChunk = true;
  im.name = 'city';
  return im;
}

/** A thin ribbon offset sideways from a polyline (road edge lines). */
function offsetRibbon(flat, off, w, y) {
  const pts = flatToRing(flat);
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(i - 1, 0)], next = pts[Math.min(i + 1, pts.length - 1)];
    let dx = next[0] - prev[0], dz = next[1] - prev[1];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    out.push(pts[i][0] - dz * off, pts[i][1] + dx * off);
  }
  return ribbon(out, w, y, 1);
}

/** White lines for football grounds, a clay strip on the cricket square. */
function pitchMarkings(a, add, M) {
  const ring = flatToRing(a.outer);
  const [cx, cz] = ringCentroid(ring);
  // principal axis from the longest edge of the outline
  let best = 0, ang = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L > best) { best = L; ang = Math.atan2(q[1] - p[1], q[0] - p[0]); }
  }
  if (/cricket/.test(a.sport)) {
    // 20 m x 3 m rolled clay strip in the middle, laid north-south as on the LUMS ground
    const g = new THREE.PlaneGeometry(3.05, 20.12);
    g.rotateX(-Math.PI / 2);
    g.translate(cx, 0.09, cz);
    add('clay', g);
    return;
  }
  // outline every pitch with a white line (inset 1 m)
  const pts = [];
  for (const [x, z] of ring) {
    const dx = cx - x, dz = cz - z, d = Math.hypot(dx, dz) || 1;
    pts.push(x + (dx / d) * 1, z + (dz / d) * 1);
  }
  pts.push(pts[0], pts[1]);
  add('roadLine', ribbon(pts, 0.12, 0.1, 1));
  if (/soccer|football|hockey|rugby/.test(a.sport)) {
    // halfway line and centre circle across the short axis
    const nx = -Math.sin(ang), nz = Math.cos(ang);
    let half = 0;
    for (const [x, z] of ring) half = Math.max(half, Math.abs((x - cx) * nx + (z - cz) * nz));
    half -= 1;
    add('roadLine', ribbon([cx - nx * half, cz - nz * half, cx + nx * half, cz + nz * half], 0.12, 0.1, 1));
    const circle = [];
    for (let i = 0; i <= 40; i++) circle.push(cx + Math.cos((i / 40) * Math.PI * 2) * 9.15, cz + Math.sin((i / 40) * Math.PI * 2) * 9.15);
    add('roadLine', ribbon(circle, 0.12, 0.1, 1));
  }
}

/** Brick boundary wall, 2.7 m, with steel gates where roads come in. */
function boundaryWall(data) {
  const g = new THREE.Group();
  g.name = 'boundary';
  const ring = flatToRing(data.campus);
  const brick = brickTexture(19);
  const wallMat = worldPBR(new THREE.MeshStandardMaterial({ map: brick.map, bumpMap: brick.bump, bumpScale: 1.2, roughness: 0.95, side: THREE.DoubleSide }), 'brick_a', { tint: '#a05a38', rough: [0.72, 1.0], macro: 0.5 });
  const capMat = worldPBR(new THREE.MeshStandardMaterial({ color: 0xcfc6b5, roughness: 0.8 }), 'concrete', { mode: 'detail', rough: [0.6, 0.95], normal: 0.6 });
  const H = 2.7, T = 0.35;
  const gates = data.gates;
  const nearGate = (x, z) => gates.find((gt) => Math.hypot(gt.x - x, gt.z - z) < gt.w / 2 + 0.5);
  const pos = [], uv = [], nor = [], cap = [];
  const pushBox = (x0, z0, x1, z1) => {
    const L = Math.hypot(x1 - x0, z1 - z0);
    if (L < 0.05) return;
    const nx = (z1 - z0) / L * (T / 2), nz = -(x1 - x0) / L * (T / 2);
    for (const s of [1, -1]) {
      const a = [x0 + nx * s, z0 + nz * s], b = [x1 + nx * s, z1 + nz * s];
      const quad = s > 0 ? [a, b] : [b, a];
      pos.push(quad[0][0], 0, quad[0][1], quad[1][0], 0, quad[1][1], quad[1][0], H, quad[1][1], quad[0][0], 0, quad[0][1], quad[1][0], H, quad[1][1], quad[0][0], H, quad[0][1]);
      uv.push(0, 0, L / 2.4, 0, L / 2.4, H / 2.4, 0, 0, L / 2.4, H / 2.4, 0, H / 2.4);
      const n = [nx * s, 0, nz * s].map((v) => v / (T / 2));
      for (let k = 0; k < 6; k++) nor.push(...n);
    }
    cap.push({ x0, z0, x1, z1, L });
  };
  // walk the ring in 1 m steps, leaving gaps at gates
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const n = Math.max(1, Math.ceil(L));
    let runStart = null;
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = p[0] + (q[0] - p[0]) * t, z = p[1] + (q[1] - p[1]) * t;
      const open = !!nearGate(x, z);
      if (!open && runStart === null) runStart = [x, z];
      if ((open || k === n) && runStart) {
        pushBox(runStart[0], runStart[1], x, z);
        runStart = null;
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const wall = new THREE.Mesh(geo, wallMat);
  wall.castShadow = wall.receiveShadow = true;
  g.add(wall);
  // concrete coping along the top
  const copeGeo = new THREE.BoxGeometry(1, 0.12, T + 0.12);
  const copes = new THREE.InstancedMesh(copeGeo, capMat, cap.length);
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  cap.forEach((c, i) => {
    q4.setFromAxisAngle(up, -Math.atan2(c.z1 - c.z0, c.x1 - c.x0));
    m4.compose(new THREE.Vector3((c.x0 + c.x1) / 2, H + 0.06, (c.z0 + c.z1) / 2), q4, new THREE.Vector3(c.L, 1, 1));
    copes.setMatrixAt(i, m4);
  });
  copes.castShadow = true;
  g.add(copes);
  // gates: two brick piers and a closed steel gate (you cannot leave campus)
  const pierMat = wallMat, steel = new THREE.MeshStandardMaterial({ color: 0x2f3438, roughness: 0.5, metalness: 0.6 });
  const bars = makeTex(256, 128, (ctx, bump, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#2f3438';
    for (let x = 4; x < w; x += 16) ctx.fillRect(x, 0, 4, h);
    ctx.fillRect(0, 0, w, 8); ctx.fillRect(0, h - 8, w, 8); ctx.fillRect(0, h / 2 - 3, w, 6);
  }, 1, { repeat: true });
  const gateMat = new THREE.MeshStandardMaterial({ map: bars.map, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.5 });
  for (const gt of gates) {
    // direction of the wall at the gate
    let best = Infinity, dir = [1, 0];
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const t = Math.max(0, Math.min(1, ((gt.x - p[0]) * (q[0] - p[0]) + (gt.z - p[1]) * (q[1] - p[1])) / (L * L)));
      const d = Math.hypot(gt.x - p[0] - t * (q[0] - p[0]), gt.z - p[1] - t * (q[1] - p[1]));
      if (d < best) { best = d; dir = [(q[0] - p[0]) / L, (q[1] - p[1]) / L]; }
    }
    const half = gt.w / 2 + 0.3;
    for (const s of [-1, 1]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(0.8, 3.4, 0.8), pierMat);
      pier.position.set(gt.x + dir[0] * half * s, 1.7, gt.z + dir[1] * half * s);
      pier.castShadow = true;
      g.add(pier);
    }
    const gate = new THREE.Mesh(new THREE.PlaneGeometry(gt.w, 2.4), gateMat);
    gate.position.set(gt.x, 1.25, gt.z);
    gate.rotation.y = -Math.atan2(dir[1], dir[0]);
    gate.castShadow = true;
    g.add(gate);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(gt.w, 0.08, 0.08), steel);
    rail.position.set(gt.x, 0.04, gt.z);
    rail.rotation.y = gate.rotation.y;
    g.add(rail);
  }
  return g;
}
