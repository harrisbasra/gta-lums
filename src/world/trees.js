// Campus trees, one instance per crown traced from aerial imagery (data/trees.json), plus clipped
// hedges along some walkways. The campus canopy is dense and mature (reference/campus-notes.md):
// sheesham, neem and siris (broad, spreading), pipal, banyan and jaman (round, dark), eucalyptus and
// ashoka (tall), amaltas (yellow in bloom), date palms near entrances.
//
// Cost control: each crown is an OPAQUE lumpy solid with a leaf texture (cheap, no overdraw); only its
// silhouette gets alpha leaf cards, a handful per tree, and those cast no shadows. On 'low' quality
// there are no cards at all. Everything is instanced: about a dozen draw calls for ~1,600 trees.
import * as THREE from 'three';
import { hedgeTexture, rng } from '../core/textures.js';
import { speciesAtlas, frondAtlas } from './foliage.js';
import { SHARED } from './surface.js';
import { flatToRing, pointInRing } from '../core/geom.js';
import { SegIndex, roadWidth } from './ground.js';

function lumpyCrown(seed, lumps, spread, detail = 1, flat = 1) {
  const r = rng(seed);
  const geos = [];
  for (let i = 0; i < lumps; i++) {
    const g = new THREE.IcosahedronGeometry(0.5 + r() * 0.22, detail);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, k);
      v.multiplyScalar(1 + (r() - 0.5) * 0.3);
      p.setXYZ(k, v.x, v.y, v.z);
    }
    const a = r() * Math.PI * 2, d = i === 0 ? 0 : spread * (0.45 + r() * 0.55);
    g.translate(Math.cos(a) * d, (r() - 0.35) * spread * 0.55 * flat, Math.sin(a) * d);
    geos.push(g);
  }
  return mergeAll(geos);
}

function mergeAll(geos, ao = true) {
  const nonIdx = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of nonIdx) n += g.attributes.position.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2), C = new Float32Array(n * 3);
  let o = 0;
  for (const g of nonIdx) {
    if (!g.attributes.normal) g.computeVertexNormals();
    P.set(g.attributes.position.array, o * 3);
    N.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) U.set(g.attributes.uv.array, o * 2);
    for (let k = 0; k < g.attributes.position.count; k++) {
      // darker underneath and inside: cheap ambient occlusion baked into vertex colours
      const y = g.attributes.position.getY(k);
      const v = ao ? 0.7 + 0.3 * THREE.MathUtils.clamp(y + 0.6, 0, 1.2) / 1.2 : 1;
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

/**
 * Alpha leaf cards round a unit crown. Each card is RADIAL: its plane contains the direction out of
 * the crown, and it sits half in, half out of the surface. Seen at the crown's edge such cards are
 * face-on, so they break the silhouette into leafy clumps (cards lying flat on the surface would be
 * edge-on exactly there). Normals are spherical so cards shade with the crown.
 */
function leafCards(seed, count, size, sx = 1, sy = 0.75) {
  const r = rng(seed);
  const geos = [];
  for (let i = 0; i < count; i++) {
    // golden-spiral spread, skipping the underside
    const v = 0.1 + 0.85 * ((i + r() * 0.5) / count);
    const ph = Math.acos(1 - 2 * v * 0.9), th = i * 2.39996 + r() * 0.5;
    const dir = new THREE.Vector3(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th));
    const s = size * (0.8 + r() * 0.4);
    const g = new THREE.PlaneGeometry(s, s);
    // plane's local +y along dir, then spin about dir
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * Math.PI));
    g.applyQuaternion(q);
    g.translate(dir.x * 0.9 * sx, dir.y * 0.9 * sy, dir.z * 0.9 * sx);
    geos.push(g);
  }
  const G = mergeAll(geos, false);
  sphericalNormals(G);
  // light the upper cards more: baked into colour
  const p = G.attributes.position, c = G.attributes.color;
  for (let i = 0; i < p.count; i++) { const k = 0.75 + 0.25 * THREE.MathUtils.clamp(p.getY(i) + 0.5, 0, 1); c.setXYZ(i, k, k, k); }
  return G;
}

/**
 * Double-sided foliage that does not flip normals on back faces: with spherical normals a flipped
 * back face would point into the crown and go black. Leaves sway in the wind (more towards the top
 * of the tree, with a faster flutter on the cards) and glow when the sun shines through them.
 */
function foliageMaterial(params, { sway = 0.035, a2c = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ ...params, side: THREE.DoubleSide });
  if (a2c) { m.alphaToCoverage = true; m.alphaTest = 0.35; }
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = SHARED.uTime;
    sh.uniforms.uSunDirW = SHARED.uSunDirW;
    sh.uniforms.uSunCol = SHARED.uSunCol;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      {
        vec3 ip = instanceMatrix[3].xyz;
        float ph = uTime * 1.1 + dot(ip.xz, vec2(0.11, 0.07));
        float hk = max(position.y - 0.9, 0.0);
        float gust = 0.6 + 0.4 * sin(uTime * 0.23 + ip.x * 0.01);
        transformed.x += (sin(ph) * 0.7 + sin(ph * 2.3 + position.z * 3.0) * 0.3) * ${sway.toFixed(3)} * hk * gust;
        transformed.z += cos(ph * 0.83 + position.x * 2.0) * ${(sway * 0.8).toFixed(3)} * hk * gust;
      }
      #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSunDirW;\nuniform vec3 uSunCol;')
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      {
        // light through the leaves when looking towards the sun
        vec3 sv = normalize((viewMatrix * vec4(uSunDirW, 0.0)).xyz);
        float tr = pow(max(dot(-normalize(vViewPosition), sv), 0.0), 5.0);
        reflectedLight.directDiffuse += diffuseColor.rgb * uSunCol * tr * 0.45;
      }`);
  };
  m.customProgramCacheKey = () => `foliage:${sway}:${a2c}`;
  return m;
}

/** Trunk of unit height that forks into three limbs into the crown (radius ~0.3 at the base). */
function branchingTrunk(seed, fork = 0.5, spread = 1.1) {
  const r = rng(seed);
  const geos = [];
  const main = new THREE.CylinderGeometry(0.2, 0.3, fork + 0.05, 7, 1);
  main.translate(0, (fork + 0.05) / 2, 0);
  geos.push(main);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + r() * 0.8;
    const top = new THREE.Vector3(Math.cos(a) * spread * (0.6 + r() * 0.4), 1, Math.sin(a) * spread * (0.6 + r() * 0.4));
    const base = new THREE.Vector3(0, fork, 0);
    const len = top.distanceTo(base);
    const g = new THREE.CylinderGeometry(0.07, 0.16, len, 5, 1);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(base).normalize()));
    g.translate(0, fork, 0);
    geos.push(g);
  }
  return mergeAll(geos, false);
}

function palmGeometry(fronds = 14) {
  // drooping frond cards around the crown shaft; the frond texture carries the leaflets
  const geos = [];
  for (let i = 0; i < fronds; i++) {
    const g = new THREE.PlaneGeometry(1.2, 3.4, 1, 6);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const y = p.getY(k) + 1.7; // 0..3.4 along frond
      p.setXYZ(k, p.getX(k), -0.13 * y * y + 0.55 * y, y);
    }
    g.rotateY((i / fronds) * Math.PI * 2 + (i % 2) * 0.2);
    geos.push(g);
  }
  return mergeAll(geos, false);
}

/** Copy a geometry with its UVs squeezed into an atlas region and a flat vertex colour (or keep AO colours). */
function region(g, u0, v0, u1, v1, colour) {
  g = g.index ? g.toNonIndexed() : g.clone();
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + THREE.MathUtils.clamp(uv.getX(i), 0, 1) * (u1 - u0), v0 + THREE.MathUtils.clamp(uv.getY(i), 0, 1) * (v1 - v0));
  if (colour) {
    const c = new Float32Array(uv.count * 3);
    for (let i = 0; i < uv.count; i++) c.set(colour, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  return g;
}

/** Concatenate non-indexed geometries that all have position, normal, uv and color. */
function concat(geos) {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv', 'color']) {
    const size = geos[0].attributes[name].itemSize;
    const arr = new Float32Array(geos.reduce((n, g) => n + g.attributes[name].count * size, 0));
    let o = 0;
    for (const g of geos) { arr.set(g.attributes[name].array, o); o += g.attributes[name].array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return out;
}

/**
 * One tree of unit crown radius: trunk (bark region), opaque crown (skin region) and alpha leaf cards
 * (card region), all in one geometry for one instanced draw. Instances scale it uniformly by the
 * crown radius. Trunk colours are pinkish so the green instance tint leaves the bark brown.
 */
function treeGeometry({ trunk, trunkScale, crown, crownY, crownScale, cards }) {
  const parts = [];
  const t = trunk.clone();
  t.scale(...trunkScale);
  parts.push(region(t, 0.52, 0.02, 0.98, 0.48, [1.0, 0.86, 0.9]));
  const c = crown.clone();
  c.scale(...crownScale);
  c.translate(0, crownY, 0);
  parts.push(region(c, 0.01, 0.52, 0.99, 0.98));
  if (cards) {
    const k = cards.clone();
    k.translate(0, crownY, 0);
    parts.push(region(k, 0.01, 0.01, 0.49, 0.49));
  }
  return concat(parts);
}

// crown shapes per species (unit crown radius; instances scale by the traced crown radius)
const SHAPES = {
  // sheesham: clear trunk to ~1.2 R, forking limbs, a flattened, airy, spreading crown
  sheesham: { trunk: [11, 0.5, 1.1], trunkScale: [0.3, 1.5, 0.3], lumps: [3, 5, 0.85, 0.75], crownY: 1.85, crownScale: [1, 0.68, 1], core: 0.66, card: 0.85, shell: [1.0, 0.72] },
  // neem: dense round crown on a short trunk
  neem: { trunk: [13, 0.55, 0.8], trunkScale: [0.36, 1.25, 0.36], lumps: [6, 4, 0.5, 1], crownY: 1.85, crownScale: [1, 0.88, 1], core: 0.72, card: 0.72, shell: [0.95, 0.85] },
  // pipal: thick pale trunk, huge broad crown
  pipal: { trunk: [17, 0.45, 1.2], trunkScale: [0.45, 1.35, 0.45], lumps: [9, 6, 0.9, 0.8], crownY: 1.8, crownScale: [1.05, 0.75, 1.05], core: 0.68, card: 0.9, shell: [1.02, 0.76] },
  // amaltas: smaller, open crown
  amaltas: { trunk: [19, 0.5, 0.9], trunkScale: [0.28, 1.4, 0.28], lumps: [4, 4, 0.6, 0.9], crownY: 1.8, crownScale: [0.95, 0.8, 0.95], core: 0.64, card: 0.8, shell: [0.95, 0.8] },
  // eucalyptus: tall and narrow
  eucalyptus: { trunk: [12, 0.75, 0.4], trunkScale: [0.2, 2.6, 0.2], lumps: [5, 4, 0.4, 1], stretch: 2.0, crownY: 3.2, crownScale: [0.9, 1, 0.9], core: 0.72, card: 0.62, shell: [0.7, 1.85] },
};

/** Leaf cards inside the crown at random angles, so it has depth when seen up close. */
function innerCards(seed, count, size, sx, sy) {
  const r = rng(seed);
  const geos = [];
  for (let i = 0; i < count; i++) {
    const g = new THREE.PlaneGeometry(size * (0.8 + r() * 0.4), size * (0.8 + r() * 0.4));
    g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * Math.PI, r() * Math.PI, r() * Math.PI)));
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 0.6;
    g.translate(Math.cos(a) * d * sx, (r() - 0.4) * 0.9 * sy, Math.sin(a) * d * sx);
    geos.push(g);
  }
  const G = mergeAll(geos, false);
  sphericalNormals(G);
  const p = G.attributes.position, c = G.attributes.color;
  for (let i = 0; i < p.count; i++) { const k = 0.6 + 0.25 * THREE.MathUtils.clamp(p.getY(i) + 0.5, 0, 1); c.setXYZ(i, k, k, k); }
  return G;
}

export function buildTrees(data, scene) {
  const quality = (typeof window !== 'undefined' && window.__lumsQuality) || 'medium';
  const hi = quality === 'high' || quality === 'ultra';
  const cardsPer = { low: 0, medium: 14, high: 22, ultra: 30 }[quality] ?? 14;
  const t = data.trees;
  const n = t.length / 3;
  const r = rng(77);
  const kinds = { sheesham: [], neem: [], pipal: [], amaltas: [], eucalyptus: [], palm: [] };
  for (let i = 0; i < n; i++) {
    const x = t[i * 3], z = t[i * 3 + 1], cr = t[i * 3 + 2];
    const k = r();
    // shares are a guess from walk photos: broad pinnate shade trees dominate, big crowns are pipal
    const kind = cr < 2.2 && k < 0.3 ? 'palm' : k < 0.12 ? 'eucalyptus' : k < 0.2 ? 'amaltas' : cr > 3.4 && k < 0.5 ? 'pipal' : k < 0.52 ? 'neem' : 'sheesham';
    kinds[kind].push({ x, z, cr, rot: r() * Math.PI * 2, s: 0.85 + r() * 0.3, hue: r(), bloom: r() < 0.05 });
  }
  const size = hi ? 1024 : 512;
  const real = quality !== 'low';
  const atlasMat = (name, seed) => foliageMaterial({ map: speciesAtlas(name, seed, { size, photoBark: real }), alphaTest: 0.5, roughness: name === 'pipal' ? 0.7 : 0.88, vertexColors: true }, { a2c: quality === 'ultra' });
  const mats = {
    sheesham: atlasMat('sheesham', 21), neem: atlasMat('neem', 22), pipal: atlasMat('pipal', 24),
    amaltas: atlasMat('amaltas', 25), eucalyptus: atlasMat('eucalyptus', 23),
    palm: foliageMaterial({ map: frondAtlas(31, hi ? 512 : 256), alphaTest: 0.45, roughness: 0.85, vertexColors: true }, { sway: 0.05, a2c: quality === 'ultra' }),
  };
  // lumps are 80-triangle icosahedra (20 on 'low')
  const det = quality === 'low' ? 0 : 1;
  const geos = {}, far = {};
  for (const [name, S] of Object.entries(SHAPES)) {
    const [seed, lumps, spread, flat] = S.lumps;
    const crown = lumpyCrown(seed, lumps, spread, det, flat);
    if (S.stretch) crown.scale(0.7, S.stretch, 0.7);
    sphericalNormals(crown);
    const cs = S.crownScale.map((v) => v * (cardsPer ? S.core : 1));
    let cards = null;
    if (cardsPer) {
      const shell = leafCards(seed + 5, Math.round(cardsPer * (name === 'eucalyptus' ? 0.7 : 1)), S.card, S.shell[0], S.shell[1]);
      const inner = innerCards(seed + 9, Math.round(cardsPer * 0.4), S.card * 0.95, S.shell[0], S.shell[1]);
      cards = concat([shell, inner].map((g) => (g.index ? g.toNonIndexed() : g)));
    }
    const trunk = branchingTrunk(...S.trunk);
    geos[name] = treeGeometry({ trunk, trunkScale: S.trunkScale, crown, crownY: S.crownY, crownScale: cs, cards });
    // far LOD: no cards, the leafy core at full crown size (chunks.js swaps it in for far cells)
    if (cards) far[name] = treeGeometry({ trunk, trunkScale: S.trunkScale, crown, crownY: S.crownY, crownScale: S.crownScale.map((v) => v * 0.97), cards: null });
  }
  // date palm: trunk of unit height (scaled per instance) and the fronds on top, in one mesh
  const palmTrunk = new THREE.CylinderGeometry(0.18, 0.26, 1, 8);
  palmTrunk.translate(0, 0.5, 0);
  const palmTop = palmGeometry(hi ? 22 : 16);

  const group = new THREE.Group();
  group.name = 'trees';
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const tint = new THREE.Color();
  const make = (geo, mat, list, fn, colour, farGeo) => {
    if (!list.length || !geo) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    if (farGeo) { im.userData.lodNear = geo; im.userData.lodFar = farGeo; }
    list.forEach((tr, i) => {
      const [px, py, pz, sx, sy, sz] = fn(tr);
      q.setFromAxisAngle(up, tr.rot);
      m4.compose(new THREE.Vector3(px, py, pz), q, new THREE.Vector3(sx, sy, sz));
      im.setMatrixAt(i, m4);
      im.setColorAt(i, colour(tr));
    });
    im.castShadow = true;
    im.receiveShadow = true;
    group.add(im);
  };
  // the atlases carry each species' colour: instances only vary it a little (age, water, dust)
  const leafTint = (tr) => tint.setHSL(0.16 + tr.hue * 0.06, 0.12 + tr.hue * 0.15, 0.86 + tr.hue * 0.14);
  // traced crowns run large where canopies merge; real campus trees are mostly 6-10 m across
  const crownR = (tr) => Math.min(Math.max(tr.cr * 0.7, 1.6), 4.8) * tr.s;
  for (const k of Object.keys(SHAPES)) make(geos[k], mats[k], kinds[k], (tr) => { const R = crownR(tr) * (k === 'pipal' ? 1.12 : 1); return [tr.x, 0, tr.z, R, R, R]; }, leafTint, far[k]);
  // date palms: one 8 m palm scaled 0.8-1.2 (6.4-9.6 m). The trunk samples the frond's opaque midrib
  // and is browned by its vertex colour, so trunk and fronds are one draw.
  const pt = palmTrunk.clone();
  pt.scale(1, 8, 1);
  const top = palmTop.clone();
  top.translate(0, 8, 0);
  const palmGeo = concat([region(pt, 0.49, 0.1, 0.51, 0.9, [1.1, 0.85, 0.75]), region(top, 0, 0, 1, 1)]);
  make(palmGeo, mats.palm, kinds.palm, (tr) => { const k = 0.8 + tr.hue * 0.4; return [tr.x, 0, tr.z, k, k, k]; }, (tr) => tint.setHSL(0.2, 0.2, 0.85 + tr.hue * 0.15));
  const hedgeMesh = hedges(data, quality);
  if (hedgeMesh) group.add(hedgeMesh);
  if (quality !== 'low') for (const m of shrubs(data, cardsPer, size)) group.add(m);
  scene.add(group);

  // collision circles for trunks
  const trunks = [];
  for (const k of Object.keys(kinds)) for (const tr of kinds[k]) trunks.push({ x: tr.x, z: tr.z, r: k === 'palm' ? 0.3 : 0.35 });
  return { group, trunks };
}

/**
 * Shrubs and flowering bougainvillea along the foot of campus buildings where a lawn meets the wall
 * (planting beds in sse_03, library_04 and the hostel lawns). Two instanced draws.
 */
function shrubs(data, cardsPer, size) {
  const lawns = data.areas.filter((a) => a.campus && (a.kind === 'grass' || a.kind === 'wood')).map((a) => {
    const ring = flatToRing(a.outer);
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    return { ring, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  });
  const onLawn = (x, z) => lawns.some((l) => x > l.x0 && x < l.x1 && z > l.z0 && z < l.z1 && pointInRing(x, z, l.ring));
  const rand = rng(616);
  const green = [], flower = [];
  for (const b of data.buildings) {
    if (!b.campus || b.h < 3 || ['canopy', 'minaret', 'stall'].includes(b.style)) continue;
    const ring = flatToRing(b.outer);
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 3) continue;
      let nx = (bz - az) / L, nz = -(bx - ax) / L;
      if (nx * ((ax + bx) / 2 - cx) + nz * ((az + bz) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
      for (let t = 1.5; t < L - 1; t += 2.2 + rand() * 2.5) {
        const off = 1.0 + rand() * 0.6;
        const x = ax + ((bx - ax) * t) / L + nx * off, z = az + ((bz - az) * t) / L + nz * off;
        if (!onLawn(x, z) || rand() < 0.35) continue;
        (rand() < 0.3 ? flower : green).push({ x, z, s: 0.55 + rand() * 0.5, rot: rand() * 6.28 });
      }
    }
  }
  const out = [];
  const make = (list, name, seed) => {
    if (!list.length) return;
    const crown = lumpyCrown(seed, 3, 0.5, 1, 0.8);
    sphericalNormals(crown);
    const cards = cardsPer ? leafCards(seed + 3, Math.round(cardsPer * 0.6), 0.75, 1.0, 0.8) : null;
    const parts = [region(crown.clone().scale(0.8, 0.6, 0.8).translate(0, 0.55, 0), 0.01, 0.52, 0.99, 0.98)];
    if (cards) parts.push(region(cards.clone().translate(0, 0.6, 0), 0.01, 0.01, 0.49, 0.49));
    const geo = concat(parts);
    const mat = foliageMaterial({ map: speciesAtlas(name, seed, { size: Math.min(size, 512), photoBark: false }), alphaTest: 0.5, roughness: 0.85, vertexColors: true }, { sway: 0.02, a2c: (typeof window !== 'undefined' && window.__lumsQuality) === 'ultra' });
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    list.forEach((p, i) => {
      q.setFromAxisAngle(up, p.rot);
      im.setMatrixAt(i, m4.compose(new THREE.Vector3(p.x, 0, p.z), q, new THREE.Vector3(p.s * 1.2, p.s, p.s * 1.2)));
    });
    im.castShadow = true;
    im.receiveShadow = true;
    im.name = `shrubs-${name}`;
    out.push(im);
  };
  make(green, 'shrub', 41);
  make(flower, 'bougainvillea', 43);
  return out;
}

/**
 * Clipped ficus/box hedges (0.8 m high, 0.6 m wide) along one or both sides of some campus
 * footways (sse_03, sdsb_01, library_04). Broken at other paths and roads, buildings and trunks.
 * Visual only: no colliders, you can push through.
 */
function hedges(data, quality) {
  if (quality === 'low') return null;
  const index = new SegIndex();
  for (const r of data.roads) index.addLine(flatToRing(r.pts), roadWidth(r) / 2, r);
  const blds = data.buildings.filter((b) => b.campus).map((b) => flatToRing(b.outer));
  const trunkGrid = new Map();
  for (let i = 0; i < data.trees.length; i += 3) {
    const k = `${Math.floor(data.trees[i] / 10)},${Math.floor(data.trees[i + 1] / 10)}`;
    if (!trunkGrid.has(k)) trunkGrid.set(k, []);
    trunkGrid.get(k).push([data.trees[i], data.trees[i + 1]]);
  }
  const nearTrunk = (x, z) => {
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const l = trunkGrid.get(`${Math.floor(x / 10) + dx},${Math.floor(z / 10) + dz}`);
      if (l && l.some((p) => Math.hypot(p[0] - x, p[1] - z) < 0.9)) return true;
    }
    return false;
  };
  const blocked = (x, z, self) => index.on(x, z, self, 0.5) || nearTrunk(x, z) || blds.some((ring) => pointInRing(x, z, ring));
  const rand = rng(515);
  const pos = [], nor = [], uv = [];
  const H = 0.8, W = 0.6;
  const boxSeg = (a, b) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
    if (L < 0.5) return;
    const nx = -dz / L * W / 2, nz = dx / L * W / 2;
    const c = [[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]];
    const quad = (p0, p1, p2, p3, n, u) => {
      pos.push(...p0, ...p1, ...p2, ...p0, ...p2, ...p3);
      for (let k = 0; k < 6; k++) nor.push(...n);
      uv.push(0, 0, u, 0, u, H, 0, 0, u, H, 0, H);
    };
    const s = [nx / (W / 2), 0, nz / (W / 2)];
    quad([c[1][0], 0, c[1][1]], [c[0][0], 0, c[0][1]], [c[0][0], H, c[0][1]], [c[1][0], H, c[1][1]], s, L);
    quad([c[3][0], 0, c[3][1]], [c[2][0], 0, c[2][1]], [c[2][0], H, c[2][1]], [c[3][0], H, c[3][1]], s.map((v) => -v), L);
    quad([c[0][0], H, c[0][1]], [c[1][0], H, c[1][1]], [c[2][0], H, c[2][1]], [c[3][0], H, c[3][1]], [0, 1, 0], L);
    // end caps
    quad([c[0][0], 0, c[0][1]], [c[3][0], 0, c[3][1]], [c[3][0], H, c[3][1]], [c[0][0], H, c[0][1]], [-dx / L, 0, -dz / L], W);
    quad([c[2][0], 0, c[2][1]], [c[1][0], 0, c[1][1]], [c[1][0], H, c[1][1]], [c[2][0], H, c[2][1]], [dx / L, 0, dz / L], W);
  };
  for (const r of data.roads) {
    if (!r.campus || r.kind !== 'footway') continue;
    const roll = rand();
    if (roll > 0.45) continue;
    const sides = roll < 0.15 ? [-1, 1] : [rand() < 0.5 ? -1 : 1];
    const pts = flatToRing(r.pts), off = roadWidth(r) / 2 + 0.6;
    for (const s of sides) {
      let run = null;
      const end = (p) => { if (run) boxSeg(run, p); run = null; };
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 0.01) continue;
        const dx = (bx - ax) / L, dz = (bz - az) / L;
        let last = null;
        for (let t = 0; t <= L; t += 1) {
          const x = ax + dx * t - dz * off * s, z = az + dz * t + dx * off * s;
          if (blocked(x, z, r)) { end(last || [x, z]); }
          else if (!run) run = [x, z];
          last = [x, z];
        }
        end(last);
      }
    }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const tex = hedgeTexture(41);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex.map, bumpMap: tex.bump, bumpScale: 2, roughness: 0.95 }));
  m.castShadow = quality === 'high';
  m.receiveShadow = true;
  m.name = 'hedges';
  return m;
}
