// Turns building footprints into meshes: walls split into ground storey, upper storeys (with ivy on
// some walls) and parapet, flat roofs sunk behind the parapet with stair rooms, tanks, AC units and
// solar rows, pyramid roofs, domes and open canopies on columns. Landmarks come from landmarks.js.
// Everything that shares a material is merged into one mesh, so ~1300 buildings cost a few dozen draw calls.
import * as THREE from 'three';
import { styleOf, hasGround, STYLES } from './styles.js';
import { facadeTexture, brickTexture, plasterTexture, panelTexture, roofTexture, metalRoofTexture, solarTexture, rng, BRICK } from '../core/textures.js';
import { pointInRing, closestOnSegment } from '../core/geom.js';
import { buildLandmarks } from './landmarks.js';
import { worldPBR, paletteMean } from './surface.js';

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

let skipBump = false; // 'low' quality: no bump maps, roughly halves facade texture memory
function material(tex, { color = 0xffffff, rough = 0.92, bumpScale = 1.2, side = THREE.FrontSide, metal = 0 } = {}) {
  return new THREE.MeshStandardMaterial({
    map: tex.map, bumpMap: skipBump ? null : tex.bump, bumpScale, roughness: rough, metalness: metal,
    color, vertexColors: true, side,
  });
}

/** Photo brick or plaster over the plain wall of a facade, lit windows at night (surface.js). */
function facadeSurface(m, st) {
  const plaster = st.wall === 'plaster';
  return worldPBR(m, st.photo || (plaster ? 'plaster' : 'brick_a'), {
    mode: 'facade', detailWall: plaster, tint: plaster ? undefined : paletteMean(st.brick || BRICK.colors),
    // a shade brighter than the palette, as the procedural walls were, so sunlit brick reads warm
    tintMul: plaster ? undefined : 1.15,
    rough: plaster ? [0.6, 0.95] : [0.72, 1.0], normal: plaster ? 0.7 : 1.1, macro: 0.35, ao: 0.5, windows: true, bays: st.bays,
  });
}

/** Parapets and plain walls: photo brick, or the cladding keeps its panels with concrete grain on top. */
function parapetSurface(m, ptex) {
  if (ptex === 'brick') return worldPBR(m, 'brick_a', { tint: paletteMean(BRICK.colors), rough: [0.72, 1.0], normal: 1.1, macro: 0.35 });
  return worldPBR(m, ptex === 'plaster' ? 'plaster' : 'concrete', { mode: 'detail', rough: [0.55, 0.95], normal: 0.6, macro: 0.3 });
}

/**
 * Build every building. Returns { group, solids, columns, pickables }.
 * solids: collision polygons for campus buildings: { rings: [[[x,z]...], ...holes], h, minH, index }.
 * Also builds rooftop clutter, extra solar rows and the hand-modelled landmarks (landmarks.js),
 * all inside the returned group.
 */
export function buildBuildings(data, maxAniso) {
  const quality = (typeof window !== 'undefined' && window.__lumsQuality) || 'medium';
  skipBump = quality === 'low';
  const group = new THREE.Group();
  group.name = 'buildings';
  const batches = new Map();
  const facadeCache = new Map();
  const getBatch = (key, make) => {
    if (!batches.has(key)) batches.set(key, new Batch(make()));
    return batches.get(key);
  };
  const facade = (styleName, ground, ivy) => {
    const k = `${styleName}:${ground ? 'g' : 'u'}:${ivy ? 'i' : ''}`;
    if (!facadeCache.has(k)) {
      const st = styleOf(styleName);
      facadeCache.set(k, facadeTexture(st, hashId(styleName) % 997 + (ground ? 7 : 1) + (ivy ? 3 : 0), { ground, ivy }));
    }
    return facadeCache.get(k);
  };
  const brick = brickTexture(9);
  const plasterTex = plasterTexture('#ece6da', 4);
  const parapetTex = {
    brick,
    plaster: plasterTex,
    // SSE top band: cream stone panels 1.2 x 0.6 m (sse_03); masjid fascia: white panels (masjid_01)
    stone: panelTexture(6, '#d9d1c3', { cols: 2, rows: 4 }),
    white: panelTexture(7, '#d9d8d2', { cols: 2, rows: 1 }),
  };
  const roofTex = roofTexture();
  const metalTex = metalRoofTexture(53, '#e2dfd4');
  for (const t of [roofTex.map, roofTex.bump]) t.anisotropy = maxAniso;

  const solids = [];
  const columns = [];
  const tanks = [];
  const white = new THREE.Color(1, 1, 1);
  const roofs = new Map(); // id -> { outer, holes, roofY, h, b }
  // OSM solar arrays by host, so rooftop clutter keeps off them
  const solarByHost = new Map();
  for (const s of data.solar || []) if (s.host) (solarByHost.get(s.host) || solarByHost.set(s.host, []).get(s.host)).push(ringPts(s.pts));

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
    // drawn by landmarks.js (minarets, the khoka stall); the footprint still collides
    if (b.style === 'minaret' || b.style === 'stall') {
      roofs.set(b.id, { outer, holes, roofY: h, h, b });
      return;
    }

    const parapet = b.roof === 'flat' || !b.roof ? Math.min(st.parapet ?? 1, h * 0.25) : 0;
    const wallTop = h - parapet;
    const touched = [];
    const use = (key, make) => {
      const batch = getBatch(key, make);
      if (!batch.cur || batch.cur.bi !== bi || batch.cur.done) { batch.begin(bi); touched.push(batch); }
      return batch;
    };
    const ptex = st.parapetTex || st.wall;
    const par = use(`p:${ptex}`, () => parapetSurface(material(parapetTex[ptex] || brick, { side: THREE.DoubleSide }), ptex));

    const solidAt = (x, z) => pointInRing(x, z, outer) && !holes.some((hh) => pointInRing(x, z, hh));
    const wallRand = rng(hashId(b.id) + 11);
    for (const ring of rings) {
      // inner courts can carry their own facade (Academic Block: white plaster galleries)
      const sname = ring !== outer && st.courtStyle ? st.courtStyle : b.style;
      const rst = styleOf(sname);
      const rsh = rst.storeyHeight;
      const rGround = hasGround(rst) && wallTop - minH > rsh * 1.4 ? minH + rsh : minH;
      const rfac = (g, ivy) => use(`f:${sname}:${g ? 'g' : 'u'}:${ivy ? 'i' : ''}`, () => facadeSurface(material(facade(sname, g, ivy), { bumpScale: 1.0 }), rst));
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
        // fit a whole number of slots on each wall so windows never get cut at corners
        const slots = Math.max(1, Math.round(L / rst.bayWidth));
        const u1 = slots / rst.bays;
        const band = (batch, y0, y1, vScale) => {
          if (y1 - y0 < 0.01) return;
          const v0 = (y0 - minH) / vScale, v1 = (y1 - minH) / vScale;
          batch.quad([A[0], y0, A[1]], [B[0], y0, B[1]], [B[0], y1, B[1]], [A[0], y1, A[1]], n, [0, v0], [u1, v0], [u1, v1], [0, v1], tint);
        };
        const plainWall = (y0, y1) => {
          if (y1 - y0 < 0.01) return;
          par.quad([A[0], y0, A[1]], [B[0], y0, B[1]], [B[0], y1, B[1]], [A[0], y1, A[1]], n,
            [0, y0 / 2.4], [L / 2.4, y0 / 2.4], [L / 2.4, y1 / 2.4], [0, y1 / 2.4], tint);
        };
        // creeper on some walls, from the ground up a whole number of storeys (library_01, aerial_01)
        const ivy = b.campus && rst.ivy && rst.wall === 'brick' && wallRand() < rst.ivy && L > 4;
        const ivyTop = ivy ? Math.min(wallTop, minH + rsh * (1 + Math.floor(wallRand() * (rst.ivyMax || 1)))) : minH;
        if (L < rst.bayWidth * 0.6) plainWall(minH, wallTop); // tiny wall: plain brick
        else {
          if (rGround > minH) band(rfac(true, ivy), minH, rGround, rsh);
          if (ivyTop > rGround) band(rfac(false, true), rGround, ivyTop, rsh);
          band(rfac(false, false), Math.max(rGround, ivyTop), wallTop, rsh);
        }
        if (parapet > 0) {
          // parapet in plain brick (or cladding), u in metres/2.4 so bricks stay to scale
          par.quad([A[0], wallTop, A[1]], [B[0], wallTop, B[1]], [B[0], h, B[1]], [A[0], h, A[1]], n,
            [0, 0], [L / 2.4, 0], [L / 2.4, parapet / 2.4], [0, parapet / 2.4], tint);
        }
      }
    }
    for (const x of touched) { x.end(); x.cur.done = true; }

    // roofs
    if (b.roof === 'pyramid') {
      // light profiled metal (Aquatic Centre #d6d2c2, walk2_009)
      const rb = getBatch('metal', () => material(metalTex, { rough: 0.55, metal: 0.15, bumpScale: 0.6 }));
      rb.begin(bi);
      const c = centroid(outer);
      const apex = [c[0], h + (b.roofHeight || 5), c[1]];
      for (let i = 0; i < outer.length; i++) {
        const p = outer[i], q = outer[(i + 1) % outer.length];
        // 0.6 m eave overhang
        const ep = [p[0] + (p[0] - c[0]) * 0.03, p[1] + (p[1] - c[1]) * 0.03], eq = [q[0] + (q[0] - c[0]) * 0.03, q[1] + (q[1] - c[1]) * 0.03];
        const a = [ep[0], h - 0.2, ep[1]], bb = [eq[0], h - 0.2, eq[1]];
        const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
        // wind so the face points up/out
        const nrm = new THREE.Vector3().crossVectors(new THREE.Vector3(...bb).sub(new THREE.Vector3(...a)), new THREE.Vector3(...apex).sub(new THREE.Vector3(...a)));
        if (nrm.y >= 0) rb.tri(a, bb, apex, null, [0, 0], [L / 4, 0], [L / 8, 6], white);
        else rb.tri(bb, a, apex, null, [0, 0], [L / 4, 0], [L / 8, 6], white);
      }
      rb.end();
      roofs.set(b.id, { outer, holes, roofY: h, h, b });
      return;
    }
    // flat roofs: tarred gravel waterproofing, grey-brown (roofTexture's #8f877b)
    const rb = getBatch('roof', () => worldPBR(material(roofTex, { bumpScale: 0.6 }), 'roof', { tint: '#857d72', rough: [0.6, 1.0], macro: 0.8, ground: true }));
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
    roofs.set(b.id, { outer, holes, roofY, h, b });
    if (b.roof === 'dome') domes.push({ c: centroid(outer), r: Math.min(...extent(outer)) * 0.28, y: roofY });
    // water tanks on DHA rooftops (black or white plastic, almost every house has one)
    if (!b.campus && b.style === 'dha-house' && rng(hashId(b.id) + 3)() < 0.75) {
      const c = centroid(outer);
      if (pointInRing(c[0], c[1], outer)) tanks.push([c[0] + (rng(hashId(b.id))() - 0.5) * 3, roofY, c[1] + (rng(hashId(b.id) + 1)() - 0.5) * 3, (hashId(b.id) % 10)]);
    }
  });

  // OSM solar arrays sit on the roof slab, not on top of the parapet: world.js draws them at s.y,
  // which build-campus.mjs sets to the building's full height. Lower them to the slab here.
  for (const s of data.solar || []) if (s.host && roofs.has(s.host)) s.y = roofs.get(s.host).roofY;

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

  rooftops(data, roofs, solarByHost, tanks, group, brick, quality);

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
      const r = p[3] ?? (i * 7919) % 10;
      im.setColorAt(i, r < 6 ? cBlack : r < 9 ? cWhite : cBlue);
    });
    im.castShadow = true;
    group.add(im);
  }
  buildLandmarks({ data, group, solids, columns, roofs, quality });
  return { group, solids, columns, pickables };
}

/**
 * Campus rooftops: stair mumties (with a water tank on top, as on most Lahore roofs), split-AC
 * condensers along the parapet, and grey-blue solar rows on hostel/apartment roofs that OSM does
 * not map (aerial_01 shows panels on almost every roof). All instanced.
 */
function rooftops(data, roofs, solarByHost, tanks, group, brick, quality) {
  const mumties = [], acs = [], panels = [];
  const SOLAR_STYLES = /hostel|apartment|academic|library|redc|pdc|law|sdsb|campus/;
  for (const [id, r] of roofs) {
    const b = r.b;
    if (!b.campus || b.roof === 'pyramid' || ['canopy', 'minaret', 'stall', 'kiosk', 'cafe', 'gatehouse', 'utility'].includes(b.style)) continue;
    const area = Math.abs(signedArea(r.outer));
    if (area < 150) continue;
    const rand = rng(hashId(id) + 99);
    const avoid = (solarByHost.get(id) || []).slice();
    const ang = dominantAngle(r.outer);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const spot = (margin, size) => {
      const [x0, x1, z0, z1] = bbox(r.outer);
      for (let k = 0; k < 40; k++) {
        const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0);
        if (!pointInRing(x, z, r.outer) || r.holes.some((hh) => pointInRing(x, z, hh))) continue;
        if (edgeDist(x, z, r.outer, r.holes) < margin) continue;
        if (avoid.some((ring) => pointInRing(x, z, ring) || edgeDist(x, z, ring, []) < size)) continue;
        return [x, z];
      }
      return null;
    };
    // a stair room per ~1500 m² of roof, 3.4 x 4.2 m, 2.7 m high
    const nM = Math.min(4, 1 + Math.floor(area / 1500));
    for (let k = 0; k < nM; k++) {
      const p = spot(2.6, 3);
      if (!p) continue;
      mumties.push([p[0], r.roofY, p[1], ang]);
      if (rand() < 0.8) tanks.push([p[0] + ca * 0.8, r.roofY + 2.75, p[1] + sa * 0.8, rand() * 10]);
      if (rand() < 0.4) tanks.push([p[0] - ca * 0.8, r.roofY + 2.75, p[1] - sa * 0.8, rand() * 10]);
      avoid.push(square(p[0], p[1], 3.2, ang));
    }
    // split-AC condensers along the parapet (aerial_01 shows rows of them on hostels)
    const nA = Math.min(14, Math.floor(area / 160));
    for (let k = 0; k < nA; k++) {
      const p = spot(0.9, 0.8);
      if (p && edgeDist(p[0], p[1], r.outer, r.holes) < 2.2) acs.push([p[0], r.roofY, p[1], ang + (rand() < 0.5 ? 0 : Math.PI / 2)]);
    }
    // solar rows where OSM maps none
    if (quality !== 'low' && !solarByHost.has(id) && SOLAR_STYLES.test(b.style) && area > 250) {
      const [x0, x1, z0, z1] = bbox(r.outer);
      const step = quality === 'high' ? 2.4 : 3.0;
      for (let z = z0 + 2; z < z1 - 1.5; z += step)
        for (let x = x0 + 1.5; x < x1 - 1.5; x += 1.1) {
          if (!pointInRing(x, z, r.outer) || r.holes.some((hh) => pointInRing(x, z, hh))) continue;
          if (edgeDist(x, z, r.outer, r.holes) < 1.8) continue;
          if (avoid.some((ring) => pointInRing(x, z, ring) || edgeDist(x, z, ring, []) < 1.4)) continue;
          panels.push([x, r.roofY, z]);
        }
    }
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const place = (geo, mat, list, y = 0, shadow = true) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((p, i) => {
      q.setFromAxisAngle(up, -(p[3] || 0));
      im.setMatrixAt(i, m4.compose(new THREE.Vector3(p[0], p[1] + y, p[2]), q, one));
    });
    im.castShadow = shadow;
    im.receiveShadow = true;
    group.add(im);
  };
  const box = new THREE.BoxGeometry(3.4, 2.7, 4.2);
  box.translate(0, 1.35, 0);
  // brick tile is 2.4 m: scale UVs so courses stay to scale on the 3.4-4.2 m faces
  const uv = box.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.6, uv.getY(i) * 1.15);
  place(box, worldPBR(new THREE.MeshStandardMaterial({ map: brick.map, bumpMap: brick.bump, roughness: 0.95 }), 'brick_a', { tint: paletteMean(BRICK.colors), rough: [0.7, 1.0] }), mumties);
  const cap = new THREE.BoxGeometry(3.8, 0.15, 4.6);
  cap.translate(0, 2.77, 0);
  place(cap, new THREE.MeshStandardMaterial({ color: 0x8f8a80, roughness: 0.9 }), mumties);
  const ac = new THREE.BoxGeometry(0.9, 0.7, 0.4);
  ac.translate(0, 0.35, 0);
  place(ac, new THREE.MeshStandardMaterial({ color: 0xdedbd3, roughness: 0.7 }), acs, 0, false);
  if (panels.length) {
    // rows face south at ~20 degrees (latitude 31 N), raised on a low frame
    const tex = solarTexture();
    const g = new THREE.BoxGeometry(1.0, 0.05, 2.0);
    g.rotateX(0.35);
    g.translate(0, 0.4, 0); // top edge stays under the ~1 m parapet
    const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ map: tex.map, roughness: 0.3, metalness: 0.4 }), panels.length);
    panels.forEach((p, i) => im.setMatrixAt(i, m4.makeTranslation(p[0], p[1], p[2])));
    im.castShadow = quality === 'high';
    im.receiveShadow = true;
    group.add(im);
  }
}

function signedArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
  return a / 2;
}
function bbox(p) {
  const xs = p.map((v) => v[0]), zs = p.map((v) => v[1]);
  return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
}
/** Distance from a point to the nearest edge of a ring (and its holes). */
export function edgeDist(x, z, outer, holes = []) {
  let d = Infinity;
  for (const ring of [outer, ...holes])
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      d = Math.min(d, closestOnSegment(x, z, a[0], a[1], b[0], b[1]).d);
    }
  return d;
}
/** Angle (radians, atan2(dz, dx)) of the longest edge: the building's grid. */
export function dominantAngle(ring) {
  let best = 0, ang = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L > best) { best = L; ang = Math.atan2(q[1] - p[1], q[0] - p[0]); }
  }
  return ang;
}
function square(x, z, s, ang) {
  const c = Math.cos(ang) * s / 2, sn = Math.sin(ang) * s / 2;
  return [[x - c + sn, z - sn - c], [x + c + sn, z + sn - c], [x + c - sn, z + sn + c], [x - c - sn, z - sn + c]];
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
  // landmark columns (SSE colonnade, minarets) draw themselves and only borrow the collider
  columns = columns.filter((c) => !c.hidden);
  const g = new THREE.CylinderGeometry(0.12, 0.12, 1, 8);
  g.translate(0, 0.5, 0);
  const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0x55595d, roughness: 0.5, metalness: 0.4 }), columns.length);
  const m = new THREE.Matrix4();
  columns.forEach((c, i) => im.setMatrixAt(i, m.makeScale(1, c.h, 1).setPosition(c.x, 0, c.z)));
  im.castShadow = true;
  return im;
}

export function centroid(p) {
  let x = 0, z = 0;
  for (const v of p) { x += v[0]; z += v[1]; }
  return [x / p.length, z / p.length];
}
function extent(p) {
  const xs = p.map((v) => v[0]), zs = p.map((v) => v[1]);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
}
export function hashId(s) {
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
