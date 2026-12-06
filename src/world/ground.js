// The ground: DHA plots outside, campus lawns, pitches, parking, roads, brick walkways, water,
// and the campus boundary wall with its gates. All flat layers sit a few centimetres apart.
import * as THREE from 'three';
import { grassTexture, dirtTexture, pavingTexture, asphaltTexture, concreteTexture, turfTexture, waterTexture, brickTexture, makeTex } from '../core/textures.js';
import { flatToRing, ringCentroid } from '../core/geom.js';

const LAYER = { base: 0, campus: 0.02, field: 0.03, wood: 0.035, grass: 0.04, plaza: 0.05, parking: 0.06, pitch: 0.07, track: 0.075, water: 0.08, pool: 0.085, road: 0.1, roadLine: 0.115, path: 0.12 };

function std(tex, repeatMetres, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ map: tex.map, bumpMap: tex.bump, bumpScale: opts.bump ?? 0.6, roughness: opts.rough ?? 0.95, color: opts.color ?? 0xffffff, polygonOffset: true, polygonOffsetFactor: -(opts.order || 1), polygonOffsetUnits: -(opts.order || 1) });
  m.userData.repeat = repeatMetres;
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

export function buildGround(data) {
  const group = new THREE.Group();
  group.name = 'ground';
  const grass = grassTexture();
  const M = {
    base: std(dirtTexture(12, '#a89880'), 12, { order: 1 }),
    campus: std(grass, 9, { order: 2, color: 0xd8dcc8 }),
    grass: std(grass, 7, { order: 3 }),
    field: std(dirtTexture(22, '#8e8a5c'), 10, { order: 3 }),
    wood: std(grass, 7, { order: 3, color: 0x9aa088 }),
    plaza: std(pavingTexture(31), 2, { order: 4, bump: 1 }),
    parking: std(asphaltTexture(41), 6, { order: 5, color: 0xd5d2cc }),
    pitch: std(turfTexture(), 12, { order: 6 }),
    track: std(dirtTexture(23, '#a0583c'), 6, { order: 6 }),
    water: new THREE.MeshStandardMaterial({ map: waterTexture().map, roughness: 0.15, metalness: 0.1, color: 0x9fb2a4, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 }),
    pool: new THREE.MeshStandardMaterial({ color: 0x3fa7c9, roughness: 0.1, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 }),
    road: std(asphaltTexture(14), 8, { order: 8 }),
    roadLine: new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -9, polygonOffsetUnits: -9 }),
    path: std(pavingTexture(13), 2, { order: 10, bump: 1.2 }),
    dirtpath: std(dirtTexture(24, '#a58d6c'), 4, { order: 10 }),
    court: new THREE.MeshStandardMaterial({ color: 0x3b6f8f, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -7 }),
    clay: std(dirtTexture(25, '#b49a72'), 4, { order: 8 }),
    line: new THREE.MeshBasicMaterial({ color: 0xf2f2ee, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 }),
  };
  M.water.map.repeat.set(1, 1);

  // the base plane: 2.4 km of DHA dust and plots
  const base = new THREE.PlaneGeometry(16000, 16000);
  base.rotateX(-Math.PI / 2);
  const bu = base.attributes.uv, bp = base.attributes.position;
  for (let i = 0; i < bp.count; i++) bu.setXY(i, bp.getX(i) / 12, bp.getZ(i) / 12);
  const baseMesh = new THREE.Mesh(base, M.base);
  baseMesh.receiveShadow = true;
  group.add(baseMesh);

  // campus is green by default; mapped areas go on top
  const buckets = { campus: [flatPoly(data.campus, [], LAYER.campus, M.campus)] };
  const add = (k, g) => (buckets[k] ||= []).push(g);
  for (const a of data.areas) {
    let k = a.kind;
    if (k === 'pitch') {
      const sport = a.sport || '';
      if (/tennis|basketball|volleyball|badminton|futsal/.test(sport) || a.surface === 'acrylic' || a.surface === 'hard') k = 'court';
    }
    if (!M[k]) continue;
    add(k, flatPoly(a.outer, a.holes, LAYER[k === 'court' ? 'pitch' : k] + (a.campus ? 0 : -0.005), M[k]));
    if (a.kind === 'pitch') pitchMarkings(a, add, M);
  }

  // roads and paths
  for (const r of data.roads) {
    const isPath = ['footway', 'path', 'cycleway', 'steps', 'pedestrian'].includes(r.kind);
    if (isPath) {
      const k = r.surface === 'dirt' || r.surface === 'ground' || r.surface === 'gravel' || (!r.campus && r.kind === 'path') ? 'dirtpath' : 'path';
      add(k, ribbon(r.pts, r.w, LAYER.path, 2));
      const pts = flatToRing(r.pts);
      for (const p of [pts[0], pts.at(-1)]) add(k, disc(p[0], p[1], r.w / 2, LAYER.path - 0.002, 2));
    } else {
      add('road', ribbon(r.pts, r.w, LAYER.road, 8));
      const pts = flatToRing(r.pts);
      for (const p of [pts[0], pts.at(-1)]) add('road', disc(p[0], p[1], r.w / 2, LAYER.road - 0.002, 8));
      if (['secondary', 'tertiary', 'primary'].includes(r.kind) && !r.oneway) add('roadLine', ribbon(r.pts, 0.15, LAYER.roadLine, 1, 3));
      if (['secondary', 'primary'].includes(r.kind)) {
        // white edge lines
        add('roadLine', offsetRibbon(r.pts, r.w / 2 - 0.4, 0.12, LAYER.roadLine));
        add('roadLine', offsetRibbon(r.pts, -(r.w / 2 - 0.4), 0.12, LAYER.roadLine));
      }
    }
  }
  for (const w of data.waterways) add('water', ribbon(w.pts, w.w, LAYER.water - 0.4, 6));

  for (const [k, list] of Object.entries(buckets)) {
    const m = merged(list, M[k], k);
    if (m) group.add(m);
  }
  group.add(boundaryWall(data));
  return group;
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
  add('line', ribbon(pts, 0.12, 0.1, 1));
  if (/soccer|football|hockey|rugby/.test(a.sport)) {
    // halfway line and centre circle across the short axis
    const nx = -Math.sin(ang), nz = Math.cos(ang);
    let half = 0;
    for (const [x, z] of ring) half = Math.max(half, Math.abs((x - cx) * nx + (z - cz) * nz));
    half -= 1;
    add('line', ribbon([cx - nx * half, cz - nz * half, cx + nx * half, cz + nz * half], 0.12, 0.1, 1));
    const circle = [];
    for (let i = 0; i <= 40; i++) circle.push(cx + Math.cos((i / 40) * Math.PI * 2) * 9.15, cz + Math.sin((i / 40) * Math.PI * 2) * 9.15);
    add('line', ribbon(circle, 0.12, 0.1, 1));
  }
}

/** Brick boundary wall, 2.7 m, with steel gates where roads come in. */
function boundaryWall(data) {
  const g = new THREE.Group();
  g.name = 'boundary';
  const ring = flatToRing(data.campus);
  const brick = brickTexture(19);
  const wallMat = new THREE.MeshStandardMaterial({ map: brick.map, bumpMap: brick.bump, bumpScale: 1.2, roughness: 0.95, side: THREE.DoubleSide });
  const capMat = new THREE.MeshStandardMaterial({ color: 0xcfc6b5, roughness: 0.8 });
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
