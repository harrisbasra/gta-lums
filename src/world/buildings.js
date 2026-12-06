// Turns building footprints into meshes: walls split into ground storey, upper storeys and parapet,
// flat roofs sunk behind the parapet, pyramid roofs, domes and open canopies on columns.
// Everything that shares a material is merged into one mesh, so ~1300 buildings cost a few dozen draw calls.
import * as THREE from 'three';
import { styleOf, STYLES } from './styles.js';
import { facadeTexture, brickTexture, plasterTexture, roofTexture, makeTex, rng } from '../core/textures.js';
import { pointInRing } from '../core/geom.js';

/** Collects triangles per material and remembers which building each triangle came from. */
class Batch {
  constructor(material) {
    this.material = material;
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.col = [];
    this.ranges = []; // [firstTriangle, triangleCount, buildingIndex]
  }
  begin(bi) { this.cur = { start: this.pos.length / 9, bi }; }
  end() { const n = this.pos.length / 9 - this.cur.start; if (n) this.ranges.push([this.cur.start, n, this.cur.bi]); }
  tri(a, b, c, n, ua, ub, uc, col) {
    this.pos.push(...a, ...b, ...c);
    if (n) this.nor.push(...n, ...n, ...n);
    else {
      const e1 = new THREE.Vector3().subVectors(new THREE.Vector3(...b), new THREE.Vector3(...a));
      const e2 = new THREE.Vector3().subVectors(new THREE.Vector3(...c), new THREE.Vector3(...a));
      const nn = e1.cross(e2).normalize();
      this.nor.push(nn.x, nn.y, nn.z, nn.x, nn.y, nn.z, nn.x, nn.y, nn.z);
    }
    this.uv.push(...ua, ...ub, ...uc);
    this.col.push(col.r, col.g, col.b, col.r, col.g, col.b, col.r, col.g, col.b);
  }
  quad(a, b, c, d, n, ua, ub, uc, ud, col) {
    this.tri(a, b, c, n, ua, ub, uc, col);
    this.tri(a, c, d, n, ua, uc, ud, col);
  }
  mesh() {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.material);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.ranges = this.ranges;
    return m;
  }
}

const ringPts = (flat) => {
  const p = [];
  for (let i = 0; i < flat.length; i += 2) p.push([flat[i], flat[i + 1]]);
  return p;
};

function material(tex, { color = 0xffffff, rough = 0.92, bumpScale = 1.2, side = THREE.FrontSide, metal = 0 } = {}) {
  return new THREE.MeshStandardMaterial({
    map: tex.map, bumpMap: tex.bump, bumpScale, roughness: rough, metalness: metal,
    color, vertexColors: true, side,
  });
}

/**
 * Build every building. Returns { group, solids, columns, pickables, info }.
 * solids: collision polygons for campus buildings: { rings: [[[x,z]...], ...holes], h, minH, index }.
 */
export function buildBuildings(data, maxAniso) {
  const group = new THREE.Group();
  group.name = 'buildings';
  const batches = new Map();
  const facadeCache = new Map();
  const getBatch = (key, make) => {
    if (!batches.has(key)) batches.set(key, new Batch(make()));
    return batches.get(key);
  };
  const facade = (styleName, ground) => {
    const k = styleName + (ground ? ':g' : '');
    if (!facadeCache.has(k)) {
      const st = styleOf(styleName);
      facadeCache.set(k, facadeTexture(st, styleName.length * 31 + (ground ? 7 : 1), { ground }));
    }
    return facadeCache.get(k);
  };
  const brick = brickTexture(9);
  const plasterTex = plasterTexture('#ece6da', 4);
  const roofTex = roofTexture();
  const metalTex = makeTex(128, 128, (ctx, bump, w, h) => {
    ctx.fillStyle = '#e9e7e2';
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) {
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      ctx.fillRect(x, 0, 3, h);
      bump.fillStyle = '#c0c0c0';
      bump.fillRect(x, 0, 4, h);
    }
  });
  for (const t of [roofTex.map, roofTex.bump]) t.anisotropy = maxAniso;

  const solids = [];
  const columns = [];
  const tanks = [];
  const white = new THREE.Color(1, 1, 1);

  data.buildings.forEach((b, bi) => {
    const st = styleOf(b.style);
    const outer = ringPts(b.outer);
    const holes = b.holes.map(ringPts);
    const rings = [outer, ...holes];
    const minH = b.minH || 0;
    const h = Math.max(b.h, minH + 2.5);
    const tint = new THREE.Color(b.tint || (st.tints ? st.tints[Math.floor(rng(hashId(b.id))() * st.tints.length)] : '#ffffff'));
    if (b.campus) solids.push({ rings, h, minH, index: bi, canopy: b.style === 'canopy' });

    if (b.style === 'canopy') {
      buildCanopy(b, outer, h, getBatch, metalTex, columns, bi);
      return;
    }

    const parapet = b.roof === 'flat' || !b.roof ? Math.min(st.parapet ?? 1, h * 0.25) : 0;
    const wallTop = h - parapet;
    const sh = st.storeyHeight;
    const groundTop = st.groundWindow && wallTop - minH > sh * 1.4 ? minH + sh : minH;
    const fac = getBatch(`f:${b.style}`, () => material(facade(b.style, false), { bumpScale: 1.0 }));
    const gfac = st.groundWindow ? getBatch(`g:${b.style}`, () => material(facade(b.style, true), { bumpScale: 1.0 })) : fac;
    const wallTex = st.wall === 'plaster' ? plasterTex : brick;
    const par = getBatch(`p:${st.wall}`, () => material(wallTex, { side: THREE.DoubleSide }));
    [fac, gfac, par].forEach((x) => x.begin(bi));

    const solidAt = (x, z) => pointInRing(x, z, outer) && !holes.some((hh) => pointInRing(x, z, hh));
    const facadeW = st.bays * st.bayWidth;
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length];
        const L = Math.hypot(x1 - x0, z1 - z0);
        if (L < 0.05) continue;
        let nx = (z1 - z0) / L, nz = -(x1 - x0) / L;
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
        if (solidAt(mx + nx * 0.05, mz + nz * 0.05)) { nx = -nx; nz = -nz; }
        // a quad A(bottom) B(bottom) B(top) A(top) faces (-(Bz-Az), Bx-Ax); order A,B so that matches n
        const out = nz * (x1 - x0) - nx * (z1 - z0) > 0;
        const A = out ? [x0, z0] : [x1, z1], B = out ? [x1, z1] : [x0, z0];
        const n = [nx, 0, nz];
        // fit a whole number of bays on each wall so windows never get cut at corners
        const bays = Math.max(1, Math.round(L / st.bayWidth));
        const u1 = L < st.bayWidth * 0.6 ? 0.001 : bays / st.bays; // very short walls stay blank
        const band = (batch, y0, y1, vScale) => {
          if (y1 - y0 < 0.01) return;
          const v0 = (y0 - minH) / vScale, v1 = (y1 - minH) / vScale;
          batch.quad([A[0], y0, A[1]], [B[0], y0, B[1]], [B[0], y1, B[1]], [A[0], y1, A[1]], n, [0, v0], [u1, v0], [u1, v1], [0, v1], tint);
        };
        if (groundTop > minH) band(gfac, minH, groundTop, sh);
        if (L < st.bayWidth * 0.6) band(par, groundTop, wallTop, sh); // tiny wall: plain
        else band(fac, groundTop, wallTop, sh);
        if (parapet > 0) {
          // parapet in plain brick, u in metres/2.4 so bricks stay to scale
          par.quad([A[0], wallTop, A[1]], [B[0], wallTop, B[1]], [B[0], h, B[1]], [A[0], h, A[1]], n,
            [0, 0], [L / 2.4, 0], [L / 2.4, parapet / 2.4], [0, parapet / 2.4], tint);
        }
      }
    }
    [fac, gfac, par].forEach((x) => x.end());

    // roofs
    if (b.roof === 'pyramid') {
      const rb = getBatch('metal', () => material(metalTex, { rough: 0.5, metal: 0.2, bumpScale: 0.6 }));
      rb.begin(bi);
      const c = centroid(outer);
      const apex = [c[0], h + (b.roofHeight || 5), c[1]];
      for (let i = 0; i < outer.length; i++) {
        const p = outer[i], q = outer[(i + 1) % outer.length];
        const a = [p[0], h, p[1]], bb = [q[0], h, q[1]];
        const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
        // wind so the face points up/out
        const nrm = new THREE.Vector3().crossVectors(new THREE.Vector3(...bb).sub(new THREE.Vector3(...a)), new THREE.Vector3(...apex).sub(new THREE.Vector3(...a)));
        if (nrm.y >= 0) rb.tri(a, bb, apex, null, [0, 0], [L / 4, 0], [L / 8, 2], white);
        else rb.tri(bb, a, apex, null, [0, 0], [L / 4, 0], [L / 8, 2], white);
      }
      rb.end();
      return;
    }
    const rb = getBatch('roof', () => material(roofTex, { bumpScale: 0.6 }));
    rb.begin(bi);
    const roofY = parapet > 0 ? wallTop + 0.15 : h;
    const shape = outer.map(([x, z]) => new THREE.Vector2(x, z));
    const hs = holes.map((hh) => hh.map(([x, z]) => new THREE.Vector2(x, z)));
    const all = shape.concat(...hs);
    const tris = THREE.ShapeUtils.triangulateShape(shape, hs);
    const roofTint = new THREE.Color(b.campus ? '#ffffff' : '#e8e4dc');
    for (const t of tris) {
      const [a, bb, c] = t.map((k) => all[k]);
      const cross = (bb.x - a.x) * (c.y - a.y) - (bb.y - a.y) * (c.x - a.x);
      const P = (v) => [v.x, roofY, v.y], U = (v) => [v.x / 6, v.y / 6];
      if (cross < 0) rb.tri(P(a), P(bb), P(c), [0, 1, 0], U(a), U(bb), U(c), roofTint);
      else rb.tri(P(a), P(c), P(bb), [0, 1, 0], U(a), U(c), U(bb), roofTint);
    }
    rb.end();
    if (b.roof === 'dome') domes.push({ c: centroid(outer), r: Math.min(extent(outer)) * 0.28, y: roofY });
    // water tanks on DHA rooftops (black or white plastic, almost every house has one)
    if (!b.campus && b.style === 'dha-house' && rng(hashId(b.id) + 3)() < 0.75) {
      const c = centroid(outer);
      if (pointInRing(c[0], c[1], outer)) tanks.push([c[0] + (rng(hashId(b.id))() - 0.5) * 3, roofY, c[1] + (rng(hashId(b.id) + 1)() - 0.5) * 3]);
    }
  });

  const pickables = [];
  for (const batch of batches.values()) {
    const m = batch.mesh();
    if (m) { group.add(m); pickables.push(m); }
  }
  // domes
  for (const d of domes) {
    const g = new THREE.SphereGeometry(d.r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.6 }));
    m.position.set(d.c[0], d.y, d.c[1]);
    m.castShadow = true;
    group.add(m);
  }
  domes.length = 0;
  // rooftop water tanks
  if (tanks.length) {
    const g = new THREE.CylinderGeometry(0.6, 0.6, 1.3, 12);
    g.translate(0, 0.65 + 0.4, 0);
    const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.6 }), tanks.length);
    const m4 = new THREE.Matrix4();
    const cBlack = new THREE.Color('#1f1f1f'), cWhite = new THREE.Color('#e8e8e4'), cBlue = new THREE.Color('#2d4f86');
    tanks.forEach((p, i) => {
      m4.makeTranslation(p[0], p[1], p[2]);
      im.setMatrixAt(i, m4);
      const r = (i * 7919) % 10;
      im.setColorAt(i, r < 6 ? cBlack : r < 9 ? cWhite : cBlue);
    });
    im.castShadow = true;
    group.add(im);
  }
  return { group, solids, columns, pickables };
}

const domes = [];

function buildCanopy(b, outer, h, getBatch, metalTex, columns, bi) {
  // open-sided teaching pavilion: thin metal roof on steel columns
  const rb = getBatch('canopy', () => material(metalTex, { rough: 0.55, metal: 0.25, side: THREE.DoubleSide, color: 0xb8bcc0 }));
  rb.begin(bi);
  const shape = outer.map(([x, z]) => new THREE.Vector2(x, z));
  const tris = THREE.ShapeUtils.triangulateShape(shape, []);
  const c = new THREE.Color(1, 1, 1);
  for (const t of tris) {
    const [a, bb, cc] = t.map((k) => shape[k]);
    for (const y of [h, h - 0.18]) {
      const up = y === h;
      const cross = (bb.x - a.x) * (cc.y - a.y) - (bb.y - a.y) * (cc.x - a.x);
      const P = (v) => [v.x, y, v.y], U = (v) => [v.x / 4, v.y / 4];
      if ((cross < 0) === up) rb.tri(P(a), P(bb), P(cc), [0, up ? 1 : -1, 0], U(a), U(bb), U(cc), c);
      else rb.tri(P(a), P(cc), P(bb), [0, up ? 1 : -1, 0], U(a), U(cc), U(bb), c);
    }
  }
  rb.end();
  // columns along the outline, inset 0.4 m, at most 5 m apart
  const cen = centroid(outer);
  for (let i = 0; i < outer.length; i++) {
    const p = outer[i], q = outer[(i + 1) % outer.length];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const n = Math.max(1, Math.ceil(L / 5));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      let x = p[0] + (q[0] - p[0]) * t, z = p[1] + (q[1] - p[1]) * t;
      const dx = cen[0] - x, dz = cen[1] - z, d = Math.hypot(dx, dz) || 1;
      x += (dx / d) * 0.4; z += (dz / d) * 0.4;
      columns.push({ x, z, r: 0.15, h });
    }
  }
}

export function columnMesh(columns) {
  const g = new THREE.CylinderGeometry(0.12, 0.12, 1, 8);
  g.translate(0, 0.5, 0);
  const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0x55595d, roughness: 0.5, metalness: 0.4 }), columns.length);
  const m = new THREE.Matrix4();
  columns.forEach((c, i) => im.setMatrixAt(i, m.makeScale(1, c.h, 1).setPosition(c.x, 0, c.z)));
  im.castShadow = true;
  return im;
}

function centroid(p) {
  let x = 0, z = 0;
  for (const v of p) { x += v[0]; z += v[1]; }
  return [x / p.length, z / p.length];
}
function extent(p) {
  const xs = p.map((v) => v[0]), zs = p.map((v) => v[1]);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
}
function hashId(s) {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** Which building does a ray hit belong to? */
export function buildingAt(hit) {
  const ranges = hit.object.userData.ranges;
  if (!ranges || hit.faceIndex == null) return -1;
  const f = hit.faceIndex;
  let lo = 0, hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, [s, n, bi] = ranges[mid];
    if (f < s) hi = mid - 1;
    else if (f >= s + n) lo = mid + 1;
    else return bi;
  }
  return -1;
}

export { STYLES };
