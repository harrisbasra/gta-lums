// Campus trees, one instance per crown traced from aerial imagery (data/trees.json).
// Three kinds: broad shade trees (sheesham, neem, pipal), tall columnar ones (ashoka/eucalyptus),
// and date palms. Each kind is a solid crown plus a fluffy leaf-card shell, instanced.
import * as THREE from 'three';
import { leavesTexture, rng } from '../core/textures.js';

function lumpyCrown(seed, lumps, spread, detail = 1) {
  const r = rng(seed);
  const geos = [];
  for (let i = 0; i < lumps; i++) {
    const g = new THREE.IcosahedronGeometry(0.45 + r() * 0.25, detail);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, k);
      v.multiplyScalar(1 + (r() - 0.5) * 0.25);
      p.setXYZ(k, v.x, v.y, v.z);
    }
    const a = r() * Math.PI * 2, d = i === 0 ? 0 : spread * (0.4 + r() * 0.6);
    g.translate(Math.cos(a) * d, (r() - 0.3) * spread * 0.6, Math.sin(a) * d);
    geos.push(g);
  }
  return mergeAll(geos);
}

function mergeAll(geos) {
  const nonIdx = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of nonIdx) n += g.attributes.position.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2), C = new Float32Array(n * 3);
  let o = 0;
  for (const g of nonIdx) {
    g.computeVertexNormals();
    P.set(g.attributes.position.array, o * 3);
    N.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) U.set(g.attributes.uv.array, o * 2);
    for (let k = 0; k < g.attributes.position.count; k++) {
      // darker underneath and inside: cheap ambient occlusion baked into vertex colours
      const y = g.attributes.position.getY(k);
      const v = 0.55 + 0.45 * THREE.MathUtils.clamp(y + 0.6, 0, 1.2) / 1.2;
      C.set([v, v, v], (o + k) * 3);
    }
    o += g.attributes.position.count;
  }
  const G = new THREE.BufferGeometry();
  G.setAttribute('position', new THREE.BufferAttribute(P, 3));
  G.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  G.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  G.setAttribute('color', new THREE.BufferAttribute(C, 3));
  return G;
}

/** Normals pointing away from the crown centre, so the crown shades like one soft volume. */
function sphericalNormals(g, cy = 0) {
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3(p.getX(i), p.getY(i) - cy, p.getZ(i)).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
}

function palmGeometry() {
  // fronds: drooping cards around the top
  const geos = [];
  for (let i = 0; i < 12; i++) {
    const g = new THREE.PlaneGeometry(0.7, 3.2, 1, 6);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const y = p.getY(k) + 1.6; // 0..3.2 along frond
      p.setXYZ(k, p.getX(k), -0.12 * y * y + 0.4 * y, y);
    }
    g.rotateY((i / 12) * Math.PI * 2 + (i % 2) * 0.2);
    g.rotateX(0);
    geos.push(g);
  }
  return mergeAll(geos);
}

export function buildTrees(data, scene) {
  const t = data.trees;
  const n = t.length / 3;
  const r = rng(77);
  const kinds = { broad: [], tall: [], palm: [] };
  for (let i = 0; i < n; i++) {
    const x = t[i * 3], z = t[i * 3 + 1], cr = t[i * 3 + 2];
    const k = r();
    const kind = cr < 2.2 && k < 0.35 ? 'palm' : k < 0.18 ? 'tall' : 'broad';
    kinds[kind].push({ x, z, cr, rot: r() * Math.PI * 2, s: 0.85 + r() * 0.3, hue: r() });
  }
  const leaf = leavesTexture(21, 92);
  const leaf2 = leavesTexture(22, 80);
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x5b4a3b, roughness: 1 });
  const mats = {
    broad: new THREE.MeshStandardMaterial({ color: 0x5a7a34, roughness: 0.95, vertexColors: true }),
    tall: new THREE.MeshStandardMaterial({ color: 0x4f6e2e, roughness: 0.95, vertexColors: true }),
    shell: new THREE.MeshStandardMaterial({ map: leaf, alphaTest: 0.45, roughness: 0.9, side: THREE.DoubleSide, vertexColors: true }),
    shell2: new THREE.MeshStandardMaterial({ map: leaf2, alphaTest: 0.45, roughness: 0.9, side: THREE.DoubleSide, vertexColors: true }),
    palm: new THREE.MeshStandardMaterial({ color: 0x6b8a3a, roughness: 0.9, side: THREE.DoubleSide, vertexColors: true }),
    palmTrunk: new THREE.MeshStandardMaterial({ color: 0x7a6a55, roughness: 1 }),
  };

  const broadCrown = lumpyCrown(3, 7, 0.75);
  sphericalNormals(broadCrown);
  const broadShell = lumpyCrown(4, 9, 0.85, 1);
  broadShell.scale(1.12, 1.05, 1.12);
  sphericalNormals(broadShell);
  const tallCrown = lumpyCrown(5, 6, 0.4);
  tallCrown.scale(0.7, 2.0, 0.7);
  sphericalNormals(tallCrown);
  const trunk = new THREE.CylinderGeometry(0.12, 0.2, 1, 7);
  trunk.translate(0, 0.5, 0);
  const palmTrunk = new THREE.CylinderGeometry(0.2, 0.26, 1, 8);
  palmTrunk.translate(0, 0.5, 0);
  const palmTop = palmGeometry();

  const group = new THREE.Group();
  group.name = 'trees';
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const tint = new THREE.Color();
  const make = (geo, mat, list, fn, shadow = true) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((tr, i) => {
      const [px, py, pz, sx, sy, sz] = fn(tr);
      q.setFromAxisAngle(up, tr.rot);
      m4.compose(new THREE.Vector3(px, py, pz), q, new THREE.Vector3(sx, sy, sz));
      im.setMatrixAt(i, m4);
      tint.setHSL(0.22 + tr.hue * 0.07, 0.35 + tr.hue * 0.2, 0.75 + tr.hue * 0.25);
      im.setColorAt(i, tint);
    });
    im.castShadow = shadow;
    im.receiveShadow = true;
    group.add(im);
  };
  // traced crowns run large where canopies merge; real campus trees are mostly 6-10 m across
  const crownR = (tr) => Math.min(Math.max(tr.cr * 0.7, 1.6), 4.6) * tr.s;
  // broad shade trees: trunk ~ 40 % of height, crown centre above it
  make(trunk, barkMat, kinds.broad, (tr) => { const R = crownR(tr); return [tr.x, 0, tr.z, 0.9 + R * 0.12, R * 0.9 + 1.8, 0.9 + R * 0.12]; });
  make(broadCrown, mats.broad, kinds.broad, (tr) => { const R = crownR(tr); return [tr.x, R * 1.3 + 1.8, tr.z, R, R * 0.75, R]; });
  make(broadShell, mats.shell, kinds.broad, (tr) => { const R = crownR(tr); return [tr.x, R * 1.3 + 1.8, tr.z, R, R * 0.75, R]; });
  make(trunk, barkMat, kinds.tall, (tr) => { const R = crownR(tr); return [tr.x, 0, tr.z, 0.6, R * 1.2 + 2, 0.6]; });
  make(tallCrown, mats.tall, kinds.tall, (tr) => { const R = crownR(tr); return [tr.x, R * 2.0 + 2.5, tr.z, R * 0.9, R, R * 0.9]; });
  make(tallCrown, mats.shell2, kinds.tall, (tr) => { const R = crownR(tr); return [tr.x, R * 2.0 + 2.5, tr.z, R, R * 1.08, R]; });
  // date palms: 7-11 m trunk
  make(palmTrunk, mats.palmTrunk, kinds.palm, (tr) => [tr.x, 0, tr.z, 1, 7 + tr.hue * 4, 1]);
  make(palmTop, mats.palm, kinds.palm, (tr) => [tr.x, 7 + tr.hue * 4, tr.z, 1.1, 1.1, 1.1]);
  scene.add(group);

  // collision circles for trunks
  const trunks = [];
  for (const k of ['broad', 'tall', 'palm']) for (const tr of kinds[k]) trunks.push({ x: tr.x, z: tr.z, r: k === 'palm' ? 0.3 : 0.35 });
  return { group, trunks };
}
