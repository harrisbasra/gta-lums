// Builds public/models/people_m.glb and people_f.glb from MakeHuman (CC0): the hm08 base mesh shaped
// by macro targets into a young Pakistani man and woman, skinned with the game_engine weights, posed
// onto the Universal Base Characters rig (CC0, scripts/models/ubc-rig.json) so Quaternius' animation
// clips play unchanged, with MakeHuman's photographic skin, eyes, brows, lashes, teeth, tongue and
// hair. Clothes are the body surface itself, smoothed (no anatomy through a shirt), pushed out by
// the cloth thickness and closed with hem strips; kameez skirts, dupattas, hijabs, caps, bags,
// watches and glasses are generated and skinned to the same rig. Every part carries a `_REGION`
// attribute that the game shader colours per person. The head (skin, eyes, brows, lashes, mouth,
// beard) is a separate set of parts with morph targets for talking, blinking and expressions.
//
//   node build-people.mjs <mpfb2 src/mpfb/data> <makehuman system assets> <out dir> [mf]
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as THREE from 'three';
import { io } from './skel.mjs';
import { count, weld, concat, recomputeNormals, simplify, simplifySloppy, adjacency, cut, compact } from './geo.mjs';
import * as MH from './mh.mjs';
import { Document } from '@gltf-transform/core';
import { prune, dedup, quantize, reorder } from '@gltf-transform/functions';
import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const DATA = process.argv[2];
const SYS = process.argv[3];
const OUT = process.argv[4];
const ONLY = process.argv[5] || 'mf';
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REG = {
  SKIN: 0, TOP: 1, BOTTOM: 2, SHOES: 3, SOLE: 4, HAIR: 5, BROW: 6, EYE: 7, HIJAB: 8, HAT: 9, BAG: 10, GLASS: 11,
  SOCK: 12, LASH: 13, TEETH: 14, MOUTH: 15, WATCH: 16, BEARD: 17, DUPATTA: 18, BEARD2: 19,
};
// morph targets on the head parts, from MakeHuman's expression units (caucasian set)
const MORPHS = [
  ['mouthOpen', ['mouth-open']],
  ['blink', ['eye-left-closure', 'eye-right-closure']],
  ['smile', ['mouth-corner-puller']],
  ['browDown', ['eyebrows-left-down', 'eyebrows-right-down']],
  ['browUp', ['eyebrows-left-inner-up', 'eyebrows-right-inner-up']],
  ['pucker', ['mouth-pursing']],
  ['frown', ['mouth-depression']],
];
const MX = Object.fromEntries(MORPHS.map(([n], i) => [`m${i}`, 3]));

// Body shapes: MakeHuman macro values. age 0.45 is about 23 years (0.5 = 25, 0.1875 = 11);
// race mix is a guess for Punjab, judged against photos of students.
const BODIES = {
  m: { gender: 1, age: 0.45, muscle: 0.5, weight: 0.42, proportions: 0.7, height: 0.5, cupsize: 0.5, firmness: 0.5, race: { caucasian: 0.62, asian: 0.18, african: 0.2 } },
  f: { gender: 0, age: 0.45, muscle: 0.42, weight: 0.45, proportions: 0.7, height: 0.5, cupsize: 0.32, firmness: 0.55, race: { caucasian: 0.62, asian: 0.18, african: 0.2 } },
};
const SKINTEX = { m: 'skins/young_caucasian_male2/young_lightskinned_male_diffuse2.png', f: 'skins/young_caucasian_female2/young_lightskinned_female_diffuse2.png' };
const HAIRS = { m: ['short02', 'short04', 'short01', 'short03'], f: ['long01', 'ponytail01', 'braid01', 'bob01'] };
const BROWS = { m: ['eyebrow009', 'eyebrow001'], f: ['eyebrow006', 'eyebrow010'] };

const V = (a, i) => new THREE.Vector3(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);
const smooth01 = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const S = 0.1; // MakeHuman decimetres -> metres

// ---------------------------------------------------------------- MakeHuman body on the UBC rig
function ubcRig(sex) {
  const R = JSON.parse(fs.readFileSync(path.join(HERE, 'ubc-rig.json'), 'utf8'))[sex];
  const map = new Map();
  for (const n of R.nodes) {
    const o = new THREE.Object3D(); o.name = n.name;
    o.position.fromArray(n.t); o.quaternion.fromArray(n.r); o.scale.fromArray(n.s);
    map.set(n.name, o);
    if (n.parent) map.get(n.parent).add(o);
  }
  const rig = map.get(R.nodes[0].name);
  rig.updateMatrixWorld(true);
  return { R, map, rig };
}

const mhName = (u) => (u === 'Head' ? 'head' : u === 'root' ? 'Root' : u);
const LIMB = /^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky|thigh|calf|foot|ball)_/;

/**
 * Shape and pose a MakeHuman body: returns posed positions of every base vertex (metres), the
 * skin weights per base vertex (joint indices in our list), morph offsets per base vertex, the new
 * skeleton (UBC node tree with MakeHuman proportions) and a function that poses any point skinned
 * by base-vertex weights.
 */
function makeBody(sex) {
  const base = MH.readObj(path.join(DATA, '3dobjs/base.obj'));
  const groups = MH.vertexGroups(DATA);
  const nb = base.v.length / 3;
  const pos = base.v.slice();
  for (const [n, w] of MH.macroStack(DATA, BODIES[sex])) MH.addTarget(pos, MH.readTarget(MH.targetFile(DATA, n)), w);
  // expression units, scaled with the body (they are offsets in the same frame)
  const morph = MORPHS.map(([, list]) => {
    const d = new Float32Array(nb * 3);
    for (const t of list) MH.addTarget(d, MH.readTarget(MH.targetFile(DATA, `expression/units/caucasian/${t}`)), 1);
    return d;
  });
  let minY = 1e9; for (const i of groups.body) minY = Math.min(minY, pos[i * 3 + 1]);
  const toM = (p) => new THREE.Vector3(p[0] * S, (p[1] - minY) * S, p[2] * S);
  const rest = new Float32Array(nb * 3); // MakeHuman rest pose in metres, feet on y = 0
  for (let i = 0; i < nb; i++) { rest[i * 3] = pos[i * 3] * S; rest[i * 3 + 1] = (pos[i * 3 + 1] - minY) * S; rest[i * 3 + 2] = pos[i * 3 + 2] * S; }
  for (const d of morph) for (let i = 0; i < d.length; i++) d[i] *= S;
  const mhRig = JSON.parse(fs.readFileSync(path.join(DATA, 'rigs/standard/rig.game_engine.json'), 'utf8'));
  const J = MH.rigJoints(mhRig, pos, groups);
  for (const b of Object.values(J)) { b.head = toM(b.head); b.tail = toM(b.tail); }
  // pose: limbs swing onto the UBC T-pose bone directions, the spine, neck, head and clavicles stay
  const { R: U, map: ubc } = ubcRig(sex);
  const order = []; const seen = new Set();
  const visit = (n) => { if (seen.has(n)) return; const p = mhRig[n].parent; if (p) visit(p); seen.add(n); order.push(n); };
  for (const n of Object.keys(mhRig)) visit(n);
  const rot = {}, P = {};
  const yAxis = (u) => new THREE.Vector3(0, 1, 0).applyQuaternion(ubc.get(u).getWorldQuaternion(new THREE.Quaternion())).normalize();
  for (const b of order) {
    const par = mhRig[b].parent;
    const pr = par ? rot[par] : new THREE.Quaternion();
    P[b] = par ? P[par].clone().add(J[b].head.clone().sub(J[par].head).applyQuaternion(pr)) : J[b].head.clone();
    if (LIMB.test(b)) {
      const d = J[b].tail.clone().sub(J[b].head).applyQuaternion(pr).normalize();
      rot[b] = new THREE.Quaternion().setFromUnitVectors(d, yAxis(b === 'head' ? 'Head' : b)).multiply(pr);
    } else rot[b] = pr.clone();
  }
  // world transform of every MakeHuman bone: rest -> posed
  const M = {};
  for (const b of order) M[b] = new THREE.Matrix4().makeTranslation(P[b].x, P[b].y, P[b].z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(rot[b])).multiply(new THREE.Matrix4().makeTranslation(-J[b].head.x, -J[b].head.y, -J[b].head.z));
  // our joints: the UBC list plus two eye bones under the head
  const joints = [...U.joints, 'eye_l', 'eye_r'];
  const ji = new Map(joints.map((n, i) => [n, i]));
  const W = MH.rigWeights(path.join(DATA, 'rigs/standard/weights.game_engine.json'), nb).map((list) => {
    const m = new Map();
    for (const [b, w] of list) { const u = b === 'head' ? 'Head' : b === 'Root' ? 'root' : b; if (ji.has(u)) m.set(ji.get(u), (m.get(ji.get(u)) || 0) + w); }
    return [...m].sort((a, c) => c[1] - a[1]).slice(0, 4);
  });
  const jointMats = joints.map((u) => M[mhName(u)] || null);
  const posePoint = (p, ws, out = new THREE.Vector3()) => {
    out.set(0, 0, 0); let s = 0;
    for (const [j, w] of ws) { const m = jointMats[j]; if (!m) continue; out.addScaledVector(p.clone().applyMatrix4(m), w); s += w; }
    return s > 0 ? out.multiplyScalar(1 / s) : out.copy(p);
  };
  const posed = new Float32Array(nb * 3);
  const tmp = new THREE.Vector3();
  for (let i = 0; i < nb; i++) posePoint(V(rest, i), W[i], tmp).toArray(posed, i * 3);
  // the new skeleton: UBC node tree (same local rotations) with joints at the posed positions
  const eyeC = (g) => { const c = new THREE.Vector3(); for (const i of groups[g]) c.add(V(posed, i)); return c.multiplyScalar(1 / groups[g].length); };
  const world = new Map(); // node name -> world position
  for (const n of U.nodes) {
    const u = n.name;
    if (u === 'rig' || u === 'root') world.set(u, new THREE.Vector3());
    else if (P[mhName(u)]) world.set(u, P[mhName(u)].clone());
    else { // leaf bones: at the tail of their parent
      const pu = mhName(n.parent);
      world.set(u, P[pu].clone().add(J[pu].tail.clone().sub(J[pu].head).applyQuaternion(rot[pu])));
    }
  }
  world.set('eye_l', eyeC('helper-l-eye')); world.set('eye_r', eyeC('helper-r-eye'));
  const nodes = [...U.nodes.map((n) => ({ ...n })), { name: 'eye_l', parent: 'Head' }, { name: 'eye_r', parent: 'Head' }];
  const wq = new Map();
  for (const n of nodes) wq.set(n.name, n.name.startsWith('eye_') ? ubc.get('Head').getWorldQuaternion(new THREE.Quaternion()) : ubc.get(n.name).getWorldQuaternion(new THREE.Quaternion()));
  const wm = new Map();
  for (const n of nodes) wm.set(n.name, new THREE.Matrix4().compose(world.get(n.name), wq.get(n.name), new THREE.Vector3(1, 1, 1)));
  for (const n of nodes) {
    const local = n.parent ? wm.get(n.parent).clone().invert().multiply(wm.get(n.name)) : wm.get(n.name).clone();
    const t = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    local.decompose(t, q, s);
    n.t = t.toArray(); n.r = q.toArray(); n.s = [1, 1, 1];
  }
  const ibm = joints.map((u) => wm.get(u).clone().invert());
  const bones = {}; for (const u of joints) bones[u] = world.get(u).clone();
  return { base, groups, nb, rest, posed, W, morph, joints, nodes, ibm, bones, posePoint, mhRest: pos, minY };
}

/** Skinned geometry from obj faces: one vertex per (v, vt) corner, `src` = base vertex. */
function objGeometry(obj, faceFilter, vertexPos, weightsOf, region, flipV = true) {
  const map = new Map(), pos = [], uv = [], src = [], idx = [];
  const vert = (v, t) => {
    const k = v * 100000 + t; let i = map.get(k);
    if (i !== undefined) return i;
    i = src.length; map.set(k, i);
    pos.push(vertexPos[v * 3], vertexPos[v * 3 + 1], vertexPos[v * 3 + 2]);
    uv.push(t >= 0 ? obj.vt[t * 2] : 0, t >= 0 ? (flipV ? 1 - obj.vt[t * 2 + 1] : obj.vt[t * 2 + 1]) : 0);
    src.push(v);
    return i;
  };
  for (const f of obj.faces) {
    if (!faceFilter(f)) continue;
    const c = f.p.map(([v, t]) => vert(v, t));
    for (let k = 1; k + 1 < c.length; k++) idx.push(c[0], c[k], c[k + 1]);
  }
  const n = src.length;
  const j = new Uint16Array(n * 4), w = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) weightsOf(src[i]).forEach(([jj, ww], k) => { j[i * 4 + k] = jj; w[i * 4 + k] = ww; });
  for (let i = 0; i < n; i++) { const s = w[i * 4] + w[i * 4 + 1] + w[i * 4 + 2] + w[i * 4 + 3] || 1; for (let k = 0; k < 4; k++) w[i * 4 + k] /= s; }
  const g = { pos: Float32Array.from(pos), nrm: new Float32Array(n * 3), uv: Float32Array.from(uv), j, w, reg: new Float32Array(n).fill(region), idx: Uint32Array.from(idx), src: Int32Array.from(src) };
  recomputeNormals(g);
  return g;
}

/** A fitted MakeHuman asset, skinned and posed like the body, with morphs carried by its refs. */
function fitAsset(B, file, region, { morphs = false, flipV = true, uvRect = null, joint = null } = {}) {
  const clo = MH.readMhclo(file);
  const fitted = MH.fitMhclo(clo, B.mhRest);
  const n = clo.refs.length;
  const restM = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) restM[i] = i % 3 === 1 ? (fitted[i] - B.minY) * S : fitted[i] * S;
  const wts = clo.refs.map((r) => {
    if (joint !== null) return [[joint, 1]];
    const m = new Map();
    for (let k = 0; k < 3; k++) for (const [j, w] of B.W[r[k]]) m.set(j, (m.get(j) || 0) + w * r[3 + k]);
    return [...m].filter((x) => x[1] > 1e-4).sort((a, c) => c[1] - a[1]).slice(0, 4);
  });
  const posed = new Float32Array(n * 3), t = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    if (joint !== null) { // rigid to one joint (eyes): pose with the head's weights of the ref vertex
      B.posePoint(V(restM, i), B.W[clo.refs[i][0]], t).toArray(posed, i * 3);
    } else B.posePoint(V(restM, i), wts[i], t).toArray(posed, i * 3);
  }
  const g = objGeometry(clo.obj, () => true, posed, (v) => wts[v], region, flipV);
  if (uvRect) for (let i = 0; i < count(g); i++) {
    // some assets tile their uvs (the second eyebrow sits at u 1..2): wrap into the tile
    const wrap = (x) => (x < -1e-4 || x > 1 + 1e-4 ? x - Math.floor(x) : Math.min(1, Math.max(0, x)));
    const u = wrap(g.uv[i * 2]), v = wrap(g.uv[i * 2 + 1]);
    g.uv[i * 2] = uvRect[0] + u * uvRect[2]; g.uv[i * 2 + 1] = uvRect[1] + v * uvRect[3];
  }
  if (morphs) {
    g.extra = { ...MX };
    MORPHS.forEach((_, m) => {
      const d = new Float32Array(count(g) * 3);
      for (let i = 0; i < count(g); i++) {
        const r = clo.refs[g.src[i]];
        for (let ax = 0; ax < 3; ax++) d[i * 3 + ax] = r[3] * B.morph[m][r[0] * 3 + ax] + r[4] * B.morph[m][r[1] * 3 + ax] + r[5] * B.morph[m][r[2] * 3 + ax];
      }
      g[`m${m}`] = d;
    });
  }
  delete g.src;
  return g;
}

// ---------------------------------------------------------------- body processing
/** Smooth a copy of the surface for cloth (no anatomy through a shirt). Adds g.s / g.sn. */
function prepBody(body) {
  const { id: wid, m } = weld(body);
  const adj = adjacency(body, wid, m);
  const S0 = new Float32Array(m * 3);
  for (let i = 0; i < count(body); i++) S0.set(body.pos.subarray(i * 3, i * 3 + 3), wid[i] * 3);
  const tmp = new Float32Array(m * 3);
  const step = (lam) => {
    for (let v = 0; v < m; v++) {
      const a = adj[v]; if (!a.length) { tmp.set(S0.subarray(v * 3, v * 3 + 3), v * 3); continue; }
      for (let q = 0; q < 3; q++) { let s = 0; for (const u of a) s += S0[u * 3 + q]; tmp[v * 3 + q] = S0[v * 3 + q] + lam * (s / a.length - S0[v * 3 + q]); }
    }
    S0.set(tmp);
  };
  for (let it = 0; it < 40; it++) { step(0.55); step(-0.58); }
  const NS = new Float32Array(m * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < body.idx.length; t += 3) {
    const w0 = wid[body.idx[t]], w1 = wid[body.idx[t + 1]], w2 = wid[body.idx[t + 2]];
    a.fromArray(S0, w0 * 3); b.fromArray(S0, w1 * 3); c.fromArray(S0, w2 * 3);
    const fn = b.clone().sub(a).cross(c.clone().sub(a));
    for (const w of [w0, w1, w2]) { NS[w * 3] += fn.x; NS[w * 3 + 1] += fn.y; NS[w * 3 + 2] += fn.z; }
  }
  for (let v = 0; v < m; v++) new THREE.Vector3().fromArray(NS, v * 3).normalize().toArray(NS, v * 3);
  const n = count(body);
  body.s = new Float32Array(n * 3); body.sn = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { body.s.set(S0.subarray(wid[i] * 3, wid[i] * 3 + 3), i * 3); body.sn.set(NS.subarray(wid[i] * 3, wid[i] * 3 + 3), i * 3); }
  return body;
}
/**
 * Cloth hangs: below the chest, the front of the cloth surface falls almost straight down from the
 * fullest point above it (bust, belly) instead of following the body back in.
 */
function drape(body, bones) {
  const top = bones.spine_03.y + 0.06, bottom = bones.pelvis.y - 0.02, zc = bones.spine_02.z;
  const BIN = 0.02, cols = new Map();
  const n = count(body);
  const order = [];
  for (let i = 0; i < n; i++) {
    const x = body.s[i * 3], y = body.s[i * 3 + 1], z = body.s[i * 3 + 2];
    if (y > top || y < bottom || z < zc || Math.abs(x) > 0.2) continue;
    order.push(i);
  }
  order.sort((a, b) => body.s[b * 3 + 1] - body.s[a * 3 + 1]); // top down
  for (const i of order) {
    const x = body.s[i * 3], y = body.s[i * 3 + 1];
    const k = Math.round(x / BIN);
    const c = cols.get(k);
    const z = body.s[i * 3 + 2];
    if (c) {
      const hang = c.z - (c.y - y) * 0.12; // a slight slope back towards the waist
      const w = smooth01(bottom, bottom + 0.08, y); // tucked in at the waistband
      if (hang > z) body.s[i * 3 + 2] = z + (hang - z) * w;
    }
    if (!c || body.s[i * 3 + 2] >= c.z - (c.y - y) * 0.12) cols.set(k, { y, z: body.s[i * 3 + 2] });
  }
  // the normals of the moved surface: recompute from the welded mesh
  const { id: wid, m } = weld(body);
  const NS = new Float32Array(m * 3), P = new Float32Array(m * 3);
  for (let i = 0; i < n; i++) P.set(body.s.subarray(i * 3, i * 3 + 3), wid[i] * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < body.idx.length; t += 3) {
    const w0 = wid[body.idx[t]], w1 = wid[body.idx[t + 1]], w2 = wid[body.idx[t + 2]];
    a.fromArray(P, w0 * 3); b.fromArray(P, w1 * 3); c.fromArray(P, w2 * 3);
    const fn = b.clone().sub(a).cross(c.clone().sub(a));
    for (const w of [w0, w1, w2]) { NS[w * 3] += fn.x; NS[w * 3 + 1] += fn.y; NS[w * 3 + 2] += fn.z; }
  }
  for (let i = 0; i < n; i++) new THREE.Vector3().fromArray(NS, wid[i] * 3).normalize().toArray(body.sn, i * 3);
}
const EXTRA = { s: 3, sn: 3 };
const cutBy = (g, f) => cut(g, (i, gg) => f(V(gg.pos, i), V(gg.s, i)), EXTRA);

/** Geometry fields shared by outfits and accessories. */
function fields(bones, body) {
  const neck = bones.neck_01;
  const armT = (p) => { const s = p.x > 0 ? 'l' : 'r'; const sh = bones[`upperarm_${s}`], wr = bones[`hand_${s}`]; const d = wr.clone().sub(sh); return p.clone().sub(sh).dot(d) / d.lengthSq(); };
  // neck radius measured on the body just above the neck joint
  let rs = 0, rc = 0;
  for (let i = 0; i < count(body); i++) { const y = body.pos[i * 3 + 1]; if (Math.abs(y - (neck.y + 0.02)) < 0.008) { rs += Math.hypot(body.pos[i * 3], body.pos[i * 3 + 2] - neck.z); rc++; } }
  const rN = rs / rc + 0.012;
  // > 0 on the neck and head above a crew neckline that dips at the front
  const collar = (p, depth = 0.04) => {
    const front = smooth01(neck.z - 0.01, neck.z + 0.07, p.z);
    const cy = neck.y - 0.04 - depth * front;
    return Math.max(p.y - (neck.y + 0.06 - 0.05 * front), Math.min(p.y - cy, rN + 0.02 * front - Math.hypot(p.x, (p.z - neck.z) * 0.9)));
  };
  return { neck, armT, collar, rN };
}

/**
 * Dress a body. spec: { sleeve (0 shoulder .. 1 wrist), hem (y), neck (collar depth), bottom: 'jeans'|'shalwar'|'trousers',
 * shoes: 'sneaker'|'shoe'|'sandal'|'boot' }
 */
function dress(body0, bones, F, spec) {
  const ankleY = bones.foot_l.y + 0.035;
  const shoeTop = spec.shoes === 'boot' ? ankleY + 0.09 : spec.shoes === 'sneaker' ? ankleY + 0.005 : ankleY - 0.015;
  const sockTop = spec.shoes === 'sneaker' ? ankleY + 0.03 : -1;
  const soleH = spec.shoes === 'sneaker' ? 0.026 : 0.016;
  const strap = (p) => { const fz = bones[`ball_${p.x > 0 ? 'l' : 'r'}`].z - 0.035; return Math.min(0.018 - Math.abs(p.z - fz), 0.075 - p.y); };
  let g = body0;
  g = cutBy(g, (p) => p.y - spec.hem);
  g = cutBy(g, (p) => F.collar(p, spec.neck ?? 0.04));
  g = cutBy(g, (p) => (Math.abs(p.x) > 0.12 ? F.armT(p) - spec.sleeve : -1));
  if (spec.shoes === 'sandal') { g = cutBy(g, (p) => p.y - ankleY); g = cutBy(g, (p) => p.y - soleH); g = cutBy(g, strap); }
  else { g = cutBy(g, (p) => p.y - shoeTop); g = cutBy(g, (p) => p.y - soleH); if (sockTop > 0) g = cutBy(g, (p) => p.y - sockTop); }
  const region = (p) => {
    if (p.y >= spec.hem) {
      if (F.collar(p, spec.neck ?? 0.04) > 0) return REG.SKIN;
      if (Math.abs(p.x) > 0.12 && F.armT(p) > spec.sleeve) return REG.SKIN;
      return REG.TOP;
    }
    if (spec.shoes === 'sandal') {
      if (p.y > ankleY) return REG.BOTTOM;
      if (p.y < soleH) return REG.SOLE;
      return strap(p) > 0 ? REG.SHOES : REG.SKIN;
    }
    if (sockTop > 0 && p.y > shoeTop && p.y < sockTop) return REG.SOCK;
    if (p.y > shoeTop) return REG.BOTTOM;
    return p.y > soleH ? REG.SHOES : REG.SOLE;
  };
  const { id: wid } = weld(g);
  const nt = g.idx.length / 3, treg = new Uint8Array(nt);
  for (let t = 0; t < nt; t++) {
    const c = new THREE.Vector3(); for (let k = 0; k < 3; k++) c.add(V(g.pos, g.idx[t * 3 + k])); c.multiplyScalar(1 / 3);
    treg[t] = region(c);
  }
  const offset = (r, p) => {
    if (r === REG.TOP) return (spec.topOff ?? 0.008) + 0.01 * smooth01(bones.spine_02.y + 0.05, bones.spine_02.y - 0.05, p.y) * smooth01(spec.hem - 0.05, spec.hem + 0.05, p.y);
    if (r === REG.BOTTOM) {
      if (spec.bottom === 'shalwar') return 0.01 + 0.035 * smooth01(bones.thigh_l.y - 0.2, bones.calf_l.y + 0.05, p.y) * smooth01(ankleY + 0.01, ankleY + 0.14, p.y) + 0.008 * smooth01(bones.thigh_l.y + 0.05, bones.thigh_l.y - 0.15, p.y);
      if (spec.bottom === 'trousers') return 0.008 + 0.012 * smooth01(bones.calf_l.y + 0.05, bones.calf_l.y - 0.25, p.y) * smooth01(ankleY, ankleY + 0.06, p.y);
      return 0.005 + 0.006 * smooth01(bones.calf_l.y + 0.1, bones.calf_l.y - 0.2, p.y) * smooth01(ankleY, ankleY + 0.06, p.y);
    }
    if (r === REG.SOCK) return 0.003;
    if (r === REG.SHOES) return spec.shoes === 'sandal' ? 0.004 : 0.012 + 0.006 * smooth01(0.06, 0.0, p.y);
    if (r === REG.SOLE) return spec.shoes === 'sandal' ? 0.006 : 0.016;
    return 0;
  };
  const copies = new Map();
  const out = { pos: [], nrm: [], uv: [], j: [], w: [], reg: [], idx: [] };
  const getCopy = (i, r) => {
    const k = i * 32 + r; let v = copies.get(k);
    if (v !== undefined) return v;
    v = out.reg.length; copies.set(k, v);
    let p = V(g.pos, i), n = V(g.nrm, i);
    if (r !== REG.SKIN) {
      const sp = V(g.s, i), sn = V(g.sn, i).normalize();
      // shoes cover the toes: from the smoothed surface, flatter on the sole
      p = sp.addScaledVector(sn, offset(r, p));
      if (r === REG.SOLE || r === REG.SHOES) p.y = Math.max(p.y, -0.002);
      n = sn;
    }
    out.pos.push(p.x, p.y, p.z); out.nrm.push(n.x, n.y, n.z);
    out.uv.push(g.uv[i * 2], g.uv[i * 2 + 1]);
    for (let q = 0; q < 4; q++) { out.j.push(g.j[i * 4 + q]); out.w.push(g.w[i * 4 + q]); }
    out.reg.push(r);
    return v;
  };
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) out.idx.push(getCopy(g.idx[t * 3 + k], treg[t]));
  // hem strips along region boundaries
  const edges = new Map();
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const i0 = g.idx[t * 3 + k], i1 = g.idx[t * 3 + (k + 1) % 3];
    const a = wid[i0], b = wid[i1], key = a < b ? `${a},${b}` : `${b},${a}`;
    let e = edges.get(key); if (!e) edges.set(key, (e = []));
    e.push({ t, i0, i1 });
  }
  const offOf = (r) => (r === REG.SKIN ? 0 : r === REG.TOP ? 3 : r === REG.SOLE ? 2.5 : r === REG.BOTTOM ? 1 : r === REG.SOCK ? 0.5 : 2);
  for (const e of edges.values()) {
    if (e.length !== 2) continue;
    const [A, B] = e; const ra = treg[A.t], rb = treg[B.t];
    if (ra === rb) continue;
    const outer = offOf(ra) >= offOf(rb) ? A : B, inner = outer === A ? B : A;
    const ro = treg[outer.t], ri = treg[inner.t];
    const o0 = copies.get(outer.i0 * 32 + ro), o1 = copies.get(outer.i1 * 32 + ro);
    const innerOf = (oi) => { const w = wid[oi]; for (const ii of [inner.i0, inner.i1]) if (wid[ii] === w) return copies.get(ii * 32 + ri); return undefined; };
    const n0 = innerOf(outer.i0), n1 = innerOf(outer.i1);
    if (n0 === undefined || n1 === undefined) continue;
    const dup = (src, posFrom) => {
      const v = out.reg.length;
      for (let q = 0; q < 3; q++) { out.pos.push(out.pos[posFrom * 3 + q]); out.nrm.push(out.nrm[src * 3 + q]); }
      out.uv.push(out.uv[src * 2], out.uv[src * 2 + 1]);
      for (let q = 0; q < 4; q++) { out.j.push(out.j[src * 4 + q]); out.w.push(out.w[src * 4 + q]); }
      out.reg.push(ro);
      return v;
    };
    const a0 = dup(o0, o0), a1 = dup(o1, o1), b0 = dup(o0, n0), b1 = dup(o1, n1);
    out.idx.push(a1, a0, b0, a1, b0, b1);
  }
  const res = {
    pos: Float32Array.from(out.pos), nrm: Float32Array.from(out.nrm), uv: Float32Array.from(out.uv),
    j: Uint16Array.from(out.j), w: Float32Array.from(out.w), reg: Float32Array.from(out.reg), idx: Uint32Array.from(out.idx),
  };
  recomputeNormals(res, (i) => res.reg[i] !== REG.SKIN);
  return res;
}

// ---------------------------------------------------------------- generated garments
function skinTo(n) {
  const j = new Uint16Array(n * 4), w = new Float32Array(n * 4);
  return { j, w, set(i, ws) { ws = ws.filter((x) => x[1] > 1e-4).sort((p, q) => q[1] - p[1]).slice(0, 4); const s = ws.reduce((a, x) => a + x[1], 0) || 1; ws.forEach((x, k) => { j[i * 4 + k] = x[0]; w[i * 4 + k] = x[1] / s; }); } };
}

/** Kameez / kurta skirt: two panels with side slits, from the waist to `bottom`, flaring out. */
function skirt(body, J, bones, { top, bottom, slit, flare, off = 0.022 }) {
  const ji = (n) => J.indexOf(n);
  const cx = 0, cz = bones.pelvis.z + 0.0;
  const SEG = 32, ROWS = 8;
  const radius = (y) => {
    const r = new Float32Array(SEG).fill(0.05);
    for (let v = 0; v < count(body); v++) {
      const py = body.s[v * 3 + 1]; if (Math.abs(py - y) > 0.03) continue;
      const px = body.s[v * 3] - cx, pz = body.s[v * 3 + 2] - cz;
      if (Math.abs(px) > 0.28) continue; // no hands
      const ang = Math.atan2(px, pz), d = Math.hypot(px, pz);
      const s = Math.round(((ang / (Math.PI * 2)) + 1) * SEG) % SEG;
      for (const q of [s - 1, s, s + 1]) { const k = (q + SEG) % SEG; r[k] = Math.max(r[k], d * Math.cos(((q - s) * Math.PI * 2) / SEG)); }
    }
    return r;
  };
  const rows = [];
  let prev = null;
  for (let rI = 0; rI <= ROWS; rI++) {
    const u = rI / ROWS, y = top + (bottom - top) * u;
    const rb = radius(Math.max(y, bones.calf_l.y + 0.05));
    const row = [];
    for (let s = 0; s < SEG; s++) {
      let r = rb[s] + off * (0.55 + 0.45 * Math.min(1, u * 3)) + flare * u * u * 0.6 + flare * u * 0.4;
      if (prev) r = Math.max(r, prev[s] - 0.002);
      row.push(r);
    }
    // smooth around the ring (no dents between the legs)
    const sm = row.map((r, s) => (row[(s + SEG - 1) % SEG] + 2 * r + row[(s + 1) % SEG]) / 4);
    prev = sm; rows.push({ y, r: sm });
  }
  const pos = [], uv = [], idx = [], reg = [];
  const n = (ROWS + 1) * (SEG + 1);
  const sk = skinTo(n);
  for (let rI = 0; rI <= ROWS; rI++) for (let s = 0; s <= SEG; s++) {
    const ang = (s / SEG) * Math.PI * 2, r = rows[rI].r[s % SEG], y = rows[rI].y;
    // soft folds on the lower panels
    const fold = 1 + 0.025 * (rI / ROWS) * Math.sin(ang * 9);
    pos.push(cx + Math.sin(ang) * r * fold, y, cz + Math.cos(ang) * r * fold); uv.push(s / SEG, rI / ROWS); reg.push(REG.TOP);
  }
  const hipY = bones.thigh_l.y, kneeY = bones.calf_l.y;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1];
    const f = Math.min(1, Math.max(0, (hipY + 0.02 - y) / (hipY - kneeY))) * 0.85;
    const wl = Math.min(1, Math.max(0, 0.5 + x / 0.16));
    sk.set(i, [[ji('pelvis'), 1 - f], [ji('thigh_l'), f * wl], [ji('thigh_r'), f * (1 - wl)]]);
  }
  for (let rI = 0; rI < ROWS; rI++) for (let s = 0; s < SEG; s++) {
    const y = rows[rI].y, ang = ((s + 0.5) / SEG) * Math.PI * 2;
    const sideAng = Math.min(Math.abs(ang - Math.PI / 2), Math.abs(ang - (3 * Math.PI) / 2));
    if (y < slit && sideAng < 0.16) continue; // side slits
    const a = rI * (SEG + 1) + s, b = a + 1, c = a + SEG + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = { pos: Float32Array.from(pos), nrm: new Float32Array(pos.length), uv: Float32Array.from(uv), j: sk.j, w: sk.w, reg: Float32Array.from(reg), idx: Uint32Array.from(idx) };
  recomputeNormals(g);
  return twoSided(g, 0.003);
}

/** Add an inner copy with flipped winding (for cloth seen from inside). */
function twoSided(g, inset) {
  const n = count(g);
  const back = { ...g, pos: g.pos.slice(), nrm: g.nrm.slice(), idx: g.idx.slice() };
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { back.pos[i * 3 + k] -= g.nrm[i * 3 + k] * inset; back.nrm[i * 3 + k] = -g.nrm[i * 3 + k]; }
  for (let t = 0; t < back.idx.length; t += 3) { const x = back.idx[t + 1]; back.idx[t + 1] = back.idx[t + 2]; back.idx[t + 2] = x; }
  return concat([g, back]);
}

/** A shell over part of the (smoothed) body: field(p, s) > 0 inside (cut cleanly), offset(p) in metres. */
function shell(body, field, offset, region, { smoothIt = 0, edgeDrop = 0.012, raw = false } = {}) {
  const g0 = cutBy(body, field);
  const tris = [];
  for (let t = 0; t < g0.idx.length; t += 3) {
    const c = new THREE.Vector3(), cs = new THREE.Vector3();
    for (let k = 0; k < 3; k++) { c.add(V(g0.pos, g0.idx[t + k])); cs.add(V(g0.s, g0.idx[t + k])); }
    if (field(c.multiplyScalar(1 / 3), cs.multiplyScalar(1 / 3)) > 0) tris.push(t);
  }
  const { id: wid } = weld(g0);
  const map = new Map(), pos = [], nrm = [], uv = [], jj = [], ww = [], idx = [];
  const vert = (i) => {
    const w = wid[i]; let v = map.get(w); if (v !== undefined) return v;
    v = pos.length / 3; map.set(w, v);
    const p = raw ? V(g0.pos, i) : V(g0.s, i), n = raw ? V(g0.nrm, i).normalize() : V(g0.sn, i).normalize();
    p.addScaledVector(n, offset(V(g0.pos, i)));
    pos.push(p.x, p.y, p.z); nrm.push(n.x, n.y, n.z); uv.push(g0.uv[i * 2], g0.uv[i * 2 + 1]);
    for (let q = 0; q < 4; q++) { jj.push(g0.j[i * 4 + q]); ww.push(g0.w[i * 4 + q]); }
    return v;
  };
  for (const t of tris) idx.push(vert(g0.idx[t]), vert(g0.idx[t + 1]), vert(g0.idx[t + 2]));
  let g = { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: Float32Array.from(uv), j: Uint16Array.from(jj), w: Float32Array.from(ww), reg: new Float32Array(pos.length / 3).fill(region), idx: Uint32Array.from(idx) };
  if (smoothIt) smoothInterior(g, smoothIt);
  recomputeNormals(g);
  if (edgeDrop) g = withBorderStrip(g, edgeDrop);
  return g;
}

function smoothInterior(g, iters) {
  const n = count(g), adj = Array.from({ length: n }, () => new Set()), edgeCount = new Map();
  for (let t = 0; t < g.idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = g.idx[t + k], b = g.idx[t + (k + 1) % 3]; adj[a].add(b); adj[b].add(a);
    const key = a < b ? `${a},${b}` : `${b},${a}`; edgeCount.set(key, (edgeCount.get(key) || 0) + 1);
  }
  const border = new Uint8Array(n);
  for (const [k, c] of edgeCount) if (c === 1) { const [a, b] = k.split(',').map(Number); border[a] = border[b] = 1; }
  const tmp = g.pos.slice();
  for (let it = 0; it < iters; it++) for (const lam of [0.5, -0.52]) {
    for (let v = 0; v < n; v++) {
      if (border[v]) continue; const a = [...adj[v]]; if (!a.length) continue;
      for (let k = 0; k < 3; k++) { let s = 0; for (const u of a) s += g.pos[u * 3 + k]; tmp[v * 3 + k] = g.pos[v * 3 + k] + lam * (s / a.length - g.pos[v * 3 + k]); }
    }
    g.pos.set(tmp);
  }
}

function withBorderStrip(g, drop) {
  const edgeCount = new Map();
  for (let t = 0; t < g.idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = g.idx[t + k], b = g.idx[t + (k + 1) % 3], key = a < b ? `${a},${b}` : `${b},${a}`;
    const e = edgeCount.get(key); if (e) e.c++; else edgeCount.set(key, { c: 1, a, b });
  }
  const pos = [...g.pos], nrm = [...g.nrm], uv = [...g.uv], j = [...g.j], w = [...g.w], reg = [...g.reg], idx = [...g.idx];
  const low = new Map();
  const lower = (v) => {
    if (low.has(v)) return low.get(v);
    const k = pos.length / 3;
    for (let q = 0; q < 3; q++) { pos.push(g.pos[v * 3 + q] - g.nrm[v * 3 + q] * drop); nrm.push(g.nrm[v * 3 + q]); }
    uv.push(g.uv[v * 2], g.uv[v * 2 + 1]); for (let q = 0; q < 4; q++) { j.push(g.j[v * 4 + q]); w.push(g.w[v * 4 + q]); } reg.push(g.reg[v]);
    low.set(v, k); return k;
  };
  for (const e of edgeCount.values()) {
    if (e.c !== 1) continue;
    const a = e.a, b = e.b, la = lower(a), lb = lower(b);
    idx.push(b, a, la, b, la, lb);
  }
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: Float32Array.from(uv), j: Uint16Array.from(j), w: Float32Array.from(w), reg: Float32Array.from(reg), idx: Uint32Array.from(idx) };
}

/** A rigid mesh (three BufferGeometry, bind space) bound fully to one joint. */
function rigid(geo, joint, region) {
  const g0 = geo.index ? geo.toNonIndexed() : geo;
  const n = g0.attributes.position.count;
  const j = new Uint16Array(n * 4), w = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { j[i * 4] = joint; w[i * 4] = 1; }
  const uv = g0.attributes.uv ? Float32Array.from(g0.attributes.uv.array) : new Float32Array(n * 2);
  return { pos: Float32Array.from(g0.attributes.position.array), nrm: Float32Array.from(g0.attributes.normal.array), uv, j, w, reg: new Float32Array(n).fill(region), idx: Uint32Array.from({ length: n }, (_, i) => i) };
}

/** Nearest body vertex (on the smoothed surface) for skinning loose cloth. */
function nearestSkin(body) {
  const n = count(body), cell = 0.04, grid = new Map();
  const key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  for (let i = 0; i < n; i++) { const k = key(body.s[i * 3], body.s[i * 3 + 1], body.s[i * 3 + 2]); let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(i); }
  return (p) => {
    let best = -1, bd = 1e9;
    for (let r = 1; r <= 4 && best < 0; r++) {
      const cx = Math.floor(p.x / cell), cy = Math.floor(p.y / cell), cz = Math.floor(p.z / cell);
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
        for (const i of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) || []) { const d = (body.s[i * 3] - p.x) ** 2 + (body.s[i * 3 + 1] - p.y) ** 2 + (body.s[i * 3 + 2] - p.z) ** 2; if (d < bd) { bd = d; best = i; } }
      }
    }
    return best;
  };
}

/**
 * A band of cloth lying on the (smoothed) body along a path: a shell cut out where the surface is
 * within halfW(u) of the path (u = 0..1 along it). uv.x runs along the band, uv.y across (0..1).
 */
function band(body, pts, halfW, offset, region, { smoothIt = 3, edgeDrop = 0.01 } = {}) {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const N = 240, P = curve.getSpacedPoints(N), T = P.map((_, i) => curve.getTangentAt(i / N));
  const len = curve.getLength();
  const nearest = (q) => { let bi = 0, bd = 1e9; for (let i = 0; i <= N; i++) { const d = P[i].distanceToSquared(q); if (d < bd) { bd = d; bi = i; } } return [bi, Math.sqrt(bd)]; };
  const field = (p, q) => { const [i, d] = nearest(q); return halfW(i / N) - d; };
  const g = shell(body, field, () => offset, region, { smoothIt, edgeDrop });
  const near = nearestSkin(body);
  for (let i = 0; i < count(g); i++) {
    const p = V(g.pos, i), q = p.clone().addScaledVector(V(g.nrm, i), -offset);
    const [k, d] = nearest(q);
    const n = V(body.sn, near(q)).normalize();
    const across = new THREE.Vector3().crossVectors(T[k], n).normalize();
    const side = Math.sign(q.clone().sub(P[k]).dot(across)) || 1;
    g.uv[i * 2] = (k / N) * len * 5; // about one print repeat every 20 cm
    g.uv[i * 2 + 1] = 0.5 + 0.5 * side * Math.min(1, d / halfW(k / N));
  }
  return g;
}

/**
 * Dupatta, the way it is worn in Lahore: folded lengthwise, across the front of the chest in a soft U
 * from shoulder to shoulder, both ends thrown back over the shoulders and hanging down the back.
 */
function dupatta(body, bones) {
  const shY = bones.clavicle_l.y, chest = bones.spine_03, pelvis = bones.pelvis;
  const n0 = count(body);
  // the body surface at (x, y), front (side > 0) or back: the outermost smoothed vertex
  const surf = (x, y, side) => {
    let best = null;
    for (let i = 0; i < n0; i++) {
      const px = body.s[i * 3], py = body.s[i * 3 + 1], pz = body.s[i * 3 + 2];
      if (Math.abs(px - x) > 0.02 || Math.abs(py - y) > 0.02) continue;
      if (!best || (side > 0 ? pz > best.z : pz < best.z)) best = new THREE.Vector3(px, py, pz);
    }
    return best;
  };
  const top = (x) => {
    let best = null;
    for (let i = 0; i < n0; i++) {
      const px = body.s[i * 3], py = body.s[i * 3 + 1], pz = body.s[i * 3 + 2];
      if (Math.abs(px - x) > 0.015 || py > bones.neck_01.y || Math.abs(pz - bones.clavicle_l.z) > 0.08) continue;
      if (!best || py > best.y) best = new THREE.Vector3(px, py, pz);
    }
    return best;
  };
  const half = (sx) => ({
    back: [surf(0.09 * sx, pelvis.y - 0.02, -1), surf(0.095 * sx, chest.y - 0.1, -1), surf(0.105 * sx, shY - 0.04, -1)],
    over: top(0.12 * sx),
    front: [surf(0.115 * sx, shY - 0.04, 1), surf(0.1 * sx, chest.y - 0.05, 1), surf(0.07 * sx, chest.y - 0.12, 1), surf(0.035 * sx, chest.y - 0.15, 1)],
  });
  const L = half(1), R = half(-1);
  const pts = [...L.back, L.over, ...L.front, surf(0, chest.y - 0.16, 1), ...R.front.slice().reverse(), R.over, ...R.back.slice().reverse()].filter(Boolean);
  // folded: 11 cm wide across the chest, gathered to 7 cm over the shoulders, ends opening to 20 cm
  const halfW = (u) => {
    const sh = Math.max(smooth01(0.2, 0.27, u) * smooth01(0.36, 0.29, u), smooth01(0.64, 0.71, u) * smooth01(0.8, 0.73, u));
    const end = smooth01(0.2, 0.0, Math.min(u, 1 - u));
    return 0.045 * (1 - 0.3 * sh) * (1 + 1.0 * end);
  };
  return band(body, pts, halfW, 0.019, REG.DUPATTA, { smoothIt: 4, edgeDrop: 0.008 });
}

/**
 * A collar around the neckline: rises from the shirt's neck edge (standing band), and for a shirt
 * folds back down over it. Open at the front (gap = half angle of the opening, radians).
 */
function collar(body, bones, F, J, { depth, rise, fold, gap }) {
  const near = nearestSkin(body);
  const neck = bones.neck_01;
  const SEG = 40, pos = [], uv = [], idx = [], reg = [];
  const rows = fold ? 3 : 2;
  for (let s = 0; s <= SEG; s++) {
    // around the neck, starting and ending at the front opening
    const a = gap + (s / SEG) * (Math.PI * 2 - 2 * gap);
    const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    const front = Math.max(0, Math.cos(a));
    // the neckline height here (same field as the shirt's collar cut)
    const y0 = neck.y - 0.04 - depth * smooth01(neck.z - 0.01, neck.z + 0.07, neck.z + dir.z * 0.07);
    // body radius at that height in this direction
    let r = 0.05;
    for (let i = 0; i < count(body); i++) {
      const px = body.s[i * 3], py = body.s[i * 3 + 1], pz = body.s[i * 3 + 2] - neck.z;
      if (Math.abs(py - y0) > 0.012) continue;
      const d = Math.hypot(px, pz); if (d > 0.14) continue;
      if ((px * dir.x + pz * dir.z) / (d || 1) > 0.97) r = Math.max(r, d);
    }
    r = Math.min(r, F.rN + 0.012) + 0.004;
    const ring = (h, out) => new THREE.Vector3(dir.x * (r + out), y0 + h, neck.z + dir.z * (r + out));
    const pts = [ring(0, 0), ring(rise * (1 - 0.25 * front), 0.004)];
    if (fold) pts.push(ring(rise * 0.15, 0.006 + fold * 0.5 + 0.008 * front));
    pts.forEach((p, k) => { pos.push(p.x, p.y, p.z); uv.push(s / SEG, k / (rows - 1)); reg.push(REG.TOP); });
  }
  for (let s = 0; s < SEG; s++) for (let k = 0; k < rows - 1; k++) {
    const a = s * rows + k, b = a + 1, c = a + rows, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const n = pos.length / 3, sk = skinTo(n);
  for (let i = 0; i < n; i++) {
    const b = near(new THREE.Vector3(pos[i * 3], pos[i * 3 + 1] - 0.02, pos[i * 3 + 2]));
    const ws = []; for (let q = 0; q < 4; q++) ws.push([body.j[b * 4 + q], body.w[b * 4 + q]]);
    sk.set(i, ws.filter(([j]) => !/arm|hand/.test(J[j])));
  }
  const g = { pos: Float32Array.from(pos), nrm: new Float32Array(n * 3), uv: Float32Array.from(uv), j: sk.j, w: sk.w, reg: Float32Array.from(reg), idx: Uint32Array.from(idx) };
  recomputeNormals(g);
  // outward normals
  let inward = 0; for (let i = 0; i < n; i++) { const d = new THREE.Vector3(g.pos[i * 3], 0, g.pos[i * 3 + 2] - neck.z); if (d.dot(V(g.nrm, i)) < 0) inward++; }
  if (inward > n / 2) { for (let t = 0; t < g.idx.length; t += 3) { const x = g.idx[t + 1]; g.idx[t + 1] = g.idx[t + 2]; g.idx[t + 2] = x; } recomputeNormals(g); }
  return twoSided(g, 0.002);
}

/** Backpack straps: from the top of the bag over each shoulder, down the chest, under the arm and back. */
function straps(body, bones, bagTop, bagBottom, backZ) {
  const shY = bones.clavicle_l.y, chest = bones.spine_03;
  const n0 = count(body);
  const surf = (x, y, side) => {
    let best = null;
    for (let i = 0; i < n0; i++) {
      const px = body.s[i * 3], py = body.s[i * 3 + 1], pz = body.s[i * 3 + 2];
      if (Math.abs(px - x) > 0.02 || Math.abs(py - y) > 0.02) continue;
      if (side === 0 ? !best || Math.abs(px) > Math.abs(best.x) : !best || (side > 0 ? pz > best.z : pz < best.z)) best = new THREE.Vector3(px, py, pz);
    }
    return best;
  };
  const one = (sx) => {
    const topPt = (() => { let b = null; for (let i = 0; i < n0; i++) { const px = body.s[i * 3], py = body.s[i * 3 + 1]; if (Math.abs(px - 0.1 * sx) < 0.015 && py < bones.neck_01.y && Math.abs(body.s[i * 3 + 2] - bones.clavicle_l.z) < 0.08 && (!b || py > b.y)) b = new THREE.Vector3(px, py, body.s[i * 3 + 2]); } return b; })();
    const pts = [surf(0.075 * sx, bagTop, -1), surf(0.095 * sx, shY - 0.04, -1), topPt, surf(0.105 * sx, shY - 0.05, 1), surf(0.115 * sx, chest.y - 0.06, 1), new THREE.Vector3(0.155 * sx, chest.y - 0.1, bones.spine_03.z), surf(0.11 * sx, bagBottom + 0.03, -1)].filter(Boolean);
    return band(body, pts, () => 0.022, 0.014, REG.BAG, { smoothIt: 2, edgeDrop: 0.006 });
  };
  void backZ;
  return concat([one(1), one(-1)]);
}

// ---------------------------------------------------------------- output
function addMesh(doc, scene, skin, buffer, mat, name, g) {
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
  const j8 = new Uint8Array(g.j.length); for (let i = 0; i < g.j.length; i++) j8[i] = g.j[i];
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', acc('VEC3', g.pos)).setAttribute('NORMAL', acc('VEC3', g.nrm)).setAttribute('TEXCOORD_0', acc('VEC2', g.uv))
    .setAttribute('JOINTS_0', acc('VEC4', j8)).setAttribute('WEIGHTS_0', acc('VEC4', g.w)).setAttribute('_REGION', acc('SCALAR', Uint8Array.from(g.reg)))
    .setIndices(acc('SCALAR', count(g) < 65000 ? Uint16Array.from(g.idx) : g.idx)).setMaterial(mat);
  const mesh = doc.createMesh(name).addPrimitive(prim);
  if (g.extra && g.m0) {
    MORPHS.forEach(([mn], m) => prim.addTarget(doc.createPrimitiveTarget(mn).setAttribute('POSITION', acc('VEC3', g[`m${m}`]))));
    mesh.setWeights(MORPHS.map(() => 0));
    mesh.setExtras({ targetNames: MORPHS.map(([mn]) => mn) });
  }
  const node = doc.createNode(name).setMesh(mesh).setSkin(skin);
  scene.addChild(node);
  return g.idx.length / 3;
}

/** Simplify without regard to the morphs, then give each kept vertex the morphs of its original. */
function simplifyMorph(g, ratio, err, sloppy = false) {
  const o = sloppy ? simplifySloppy(stripExtra(g), ratio, err) : simplify(stripExtra(g), ratio, err);
  if (sloppy) recomputeNormals(o);
  o.extra = { ...g.extra };
  for (const k of Object.keys(g.extra)) o[k] = new Float32Array(count(o) * 3);
  for (let i = 0; i < count(o); i++) {
    let best = 0, bd = 1e9;
    for (let v = 0; v < count(g); v++) { const d = (g.pos[v * 3] - o.pos[i * 3]) ** 2 + (g.pos[v * 3 + 1] - o.pos[i * 3 + 1]) ** 2 + (g.pos[v * 3 + 2] - o.pos[i * 3 + 2]) ** 2; if (d < bd) { bd = d; best = v; } }
    for (const k of Object.keys(g.extra)) o[k].set(g[k].subarray(best * 3, best * 3 + 3), i * 3);
  }
  return o;
}

const stripExtra = (g) => { const o = { ...g }; if (o.extra) { for (const k of Object.keys(o.extra)) delete o[k]; delete o.extra; } return o; };

async function buildSex(sex) {
  const B = makeBody(sex);
  const J = B.joints, ji = (n) => J.indexOf(n), bones = B.bones;
  const bodyAll = objGeometry(B.base, (f) => f.g === 'body', B.posed, (v) => B.W[v], REG.SKIN);
  // morph offsets on the body vertices (only the head has any)
  bodyAll.extra = { ...MX };
  MORPHS.forEach((_, m) => { const d = new Float32Array(count(bodyAll) * 3); for (let i = 0; i < count(bodyAll); i++) for (let ax = 0; ax < 3; ax++) d[i * 3 + ax] = B.morph[m][bodyAll.src[i] * 3 + ax]; bodyAll[`m${m}`] = d; });
  delete bodyAll.src;
  prepBody(bodyAll);
  drape(bodyAll, bones);
  const F = fields(bones, bodyAll);
  // the head / body split: a plane across the neck, above every collar
  const splitY = bones.neck_01.y + 0.035;
  const split = cutBy(bodyAll, (p) => p.y - splitY);
  const pick = (g, keep) => {
    const tris = []; for (let t = 0; t < g.idx.length; t += 3) { const y = (g.pos[g.idx[t] * 3 + 1] + g.pos[g.idx[t + 1] * 3 + 1] + g.pos[g.idx[t + 2] * 3 + 1]) / 3; if (keep(y)) tris.push(g.idx[t], g.idx[t + 1], g.idx[t + 2]); }
    const o = compact({ ...g, idx: Uint32Array.from(tris) });
    // compact drops s / sn: rebuild them by vertex identity (same order as compact)
    const n = count(g), remap = new Int32Array(n).fill(-1); let m = 0; for (const i of tris) if (remap[i] < 0) remap[i] = m++;
    o.s = new Float32Array(m * 3); o.sn = new Float32Array(m * 3);
    for (let i = 0; i < n; i++) if (remap[i] >= 0) { o.s.set(g.s.subarray(i * 3, i * 3 + 3), remap[i] * 3); o.sn.set(g.sn.subarray(i * 3, i * 3 + 3), remap[i] * 3); }
    return o;
  };
  const head = pick(split, (y) => y > splitY);
  const torso = stripExtra(pick(split, (y) => y <= splitY));
  const parts = {};
  // ---- outfits
  const pv = bones.pelvis.y;
  const OUTFITS = sex === 'm' ? {
    tee: { sleeve: 0.3, hem: pv + 0.0, bottom: 'jeans', shoes: 'sneaker', neck: 0.03 },
    shirt: { sleeve: 0.97, hem: pv + 0.0, bottom: 'trousers', shoes: 'shoe', neck: 0.025 },
    shalwar: { sleeve: 0.96, hem: pv + 0.02, bottom: 'shalwar', shoes: 'sandal', neck: 0.035 },
    kurta: { sleeve: 0.96, hem: pv + 0.02, bottom: 'jeans', shoes: 'sneaker', neck: 0.035 },
    guard: { sleeve: 0.36, hem: pv + 0.01, bottom: 'trousers', shoes: 'boot', neck: 0.02 },
  } : {
    top: { sleeve: 0.94, hem: pv + 0.02, bottom: 'jeans', shoes: 'sneaker', neck: 0.045 },
    kurti: { sleeve: 0.72, hem: pv + 0.05, bottom: 'jeans', shoes: 'sandal', neck: 0.05 },
    shalwar: { sleeve: 0.72, hem: pv + 0.05, bottom: 'shalwar', shoes: 'sandal', neck: 0.05 },
  };
  // outfits are cut from a lighter copy of the body for pedestrians and a finer one for the cast
  // (the seam with the head stays exactly where it is)
  const coarse = (ratio) => {
    const g = { ...torso, extra: { s: 3, sn: 3 } };
    const keep = Float32Array.from({ length: count(g) }, (_, i) => (Math.abs(g.pos[i * 3 + 1] - splitY) < 0.002 ? 1 : 0));
    const o = simplify(g, ratio, 0.004, false, keep);
    delete o.extra;
    recomputeNormals(o);
    return o;
  };
  const torsoNear = coarse(0.14), torsoHd = coarse(0.3);
  for (const [k, spec] of Object.entries(OUTFITS)) {
    parts[`body_${k}`] = dress(torsoNear, bones, F, spec);
    parts[`body_${k}_hd`] = dress(torsoHd, bones, F, spec);
  }
  // ---- skirts
  const waist = pv + (sex === 'm' ? 0.035 : 0.065); // overlapping the shirt's hem
  parts.skirt_kurta = skirt(torso, J, bones, { top: waist, bottom: bones.calf_l.y + (sex === 'm' ? 0.1 : 0.08), slit: pv - 0.05, flare: 0.04 });
  parts.skirt_kameez = skirt(torso, J, bones, { top: waist, bottom: bones.calf_l.y - (sex === 'm' ? 0.06 : 0.05), slit: pv - 0.07, flare: 0.075 });
  // ---- head
  head.reg.fill(REG.SKIN);
  parts.head = head;
  // ---- MakeHuman assets
  const A = (...p) => path.join(SYS, ...p);
  const eyeJ = (side) => ji(`eye_${side}`);
  const eyesHi = fitAsset(B, A('eyes/high-poly/high-poly.mhclo'), REG.EYE, { uvRect: [0, 0, 0.5, 0.5] });
  const eyesLo = fitAsset(B, A('eyes/low-poly/low-poly.mhclo'), REG.EYE, { uvRect: [0, 0, 0.5, 0.5] });
  for (const g of [eyesHi, eyesLo]) for (let i = 0; i < count(g); i++) { g.j[i * 4] = eyeJ(g.pos[i * 3] > 0 ? 'l' : 'r'); g.w[i * 4] = 1; for (let k = 1; k < 4; k++) { g.j[i * 4 + k] = 0; g.w[i * 4 + k] = 0; } }
  parts.eyes = eyesLo; parts.eyes_hd = eyesHi;
  // face atlas (1024): eye 0..0.5 x 0..0.5, lashes 0.5..1 x 0..0.25, teeth 0.5..1 x 0.25..0.5, brows 2x2 in the lower half
  parts.lashes = fitAsset(B, A('eyelashes/eyelashes01/eyelashes01.mhclo'), REG.LASH, { morphs: true, uvRect: [0.5, 0, 0.5, 0.25] });
  BROWS[sex].forEach((b, k) => {
    const g = fitAsset(B, A(`eyebrows/${b}/${b}.mhclo`), REG.BROW, { morphs: true, uvRect: [(k % 2) * 0.5, 0.5 + Math.floor(k / 2) * 0.25, 0.5, 0.25] });
    // lift the cards off the skin a little (outwards from the middle of the head: the mirrored half
    // of some brow meshes is wound the other way) so they never z-fight with it at a distance
    const hc = new THREE.Vector3(0, bones.eye_l.y + 0.01, bones.Head.z - 0.02);
    for (let i = 0; i < count(g); i++) { const d = V(g.pos, i).sub(hc).normalize(); for (let a = 0; a < 3; a++) g.pos[i * 3 + a] += d.getComponent(a) * 0.0015; }
    parts[`brows_${k}`] = g;
  });
  const teeth = fitAsset(B, A('teeth/teeth_base/teeth_base.mhclo'), REG.TEETH, { morphs: true, uvRect: [0.5, 0.25, 0.5, 0.25] });
  for (let i = 0; i < count(teeth); i++) teeth.pos[i * 3 + 2] -= 0.0015; // a little further behind the closed lips
  const tongue = fitAsset(B, A('tongue/tongue01/tongue01.mhclo'), REG.MOUTH, { morphs: true });
  // pedestrians get a few hundred triangles of teeth, the cast a proper set
  parts.mouth = concat([simplifyMorph(teeth, 0.05, 0.4, true), simplifyMorph(tongue, 0.35, 0.02)]);
  parts.mouth_hd = concat([simplifyMorph(teeth, 0.15, 0.2, true), tongue]);
  // hair: four styles per sex in one atlas (2048: 2 x 2 tiles of 1024)
  HAIRS[sex].forEach((h, k) => { parts[`hair_${h}`] = fitAsset(B, A(`hair/${h}/${h}.mhclo`), REG.HAIR, { uvRect: [(k % 2) * 0.5, Math.floor(k / 2) * 0.5, 0.5, 0.5] }); });
  // beard: two shells over the lower face, following the mouth (alpha strands drawn in the shader)
  const eyeY = bones.eye_l.y, eyeZ = bones.eye_l.z, headZ = bones.Head.z;
  const mouthY = eyeY - 0.075, mouthZ = eyeZ + 0.005;
  const beardField = (p) => {
    // the cheek line rises from the moustache to the sideburns
    const below = mouthY + 0.025 + 0.05 * smooth01(0.035, 0.075, Math.abs(p.x)) - p.y;
    const front = p.z - (headZ - 0.005); // ears forward
    const neck = p.y - (splitY + 0.005);
    const lips = ((p.x / 0.026) ** 2 + ((p.y - mouthY) / 0.011) ** 2) - 1;
    return Math.min(below, front, neck, p.z > mouthZ - 0.02 ? lips : 1);
  };
  {
    const sh = [];
    for (const [off, reg] of [[0.0018, REG.BEARD], [0.0036, REG.BEARD2]]) {
      const hb = { ...head, s: head.pos, sn: head.nrm };
      const g = shell(hb, (p) => beardField(p), () => off, reg, { raw: true, edgeDrop: 0 });
      sh.push(g);
    }
    // the shells need the head's morphs: copy them from the nearest head vertex
    for (const g of sh) {
      g.extra = { ...MX };
      for (let m = 0; m < MORPHS.length; m++) g[`m${m}`] = new Float32Array(count(g) * 3);
      for (let i = 0; i < count(g); i++) {
        let best = 0, bd = 1e9; const p = V(g.pos, i);
        for (let v = 0; v < count(head); v++) { const d = V(head.pos, v).distanceToSquared(p); if (d < bd) { bd = d; best = v; } }
        for (let m = 0; m < MORPHS.length; m++) g[`m${m}`].set(head[`m${m}`].subarray(best * 3, best * 3 + 3), i * 3);
      }
    }
    parts.beard = concat(sh);
  }
  // ---- head coverings and accessories
  const shY = bones.clavicle_l.y;
  const faceOut = (p) => ((p.x / 0.066) ** 2 + ((p.y - (eyeY - 0.022)) / 0.098) ** 2 - 1) + Math.max(0, headZ + 0.035 - p.z) * 40;
  const headBody = concat([stripExtra(head), torso]);
  headBody.s = new Float32Array([...head.s, ...torso.s]); headBody.sn = new Float32Array([...head.sn, ...torso.sn]);
  parts.hijab = shell(headBody,
    (p) => Math.min(p.y - (shY - 0.045), 0.2 - Math.abs(p.x), faceOut(p)),
    (p) => 0.016 + 0.03 * smooth01(bones.neck_01.y - 0.06, bones.neck_01.y + 0.01, p.y) * smooth01(eyeY - 0.05, eyeY - 0.12, p.y) + 0.006 * smooth01(shY + 0.02, shY - 0.04, p.y) + 0.014 * smooth01(0.045, 0.07, Math.abs(p.x)) * smooth01(eyeY - 0.07, eyeY - 0.02, p.y) * smooth01(eyeY + 0.05, eyeY, p.y) + 0.01 * smooth01(eyeY + 0.02, eyeY + 0.09, p.y),
    REG.HIJAB, { smoothIt: 16, edgeDrop: 0.012 });
  parts.dupatta = dupatta(torso, bones);
  parts.cap = (() => {
    const top = shell(headBody, (p) => Math.min(p.y - (eyeY + 0.05 - 0.04 * smooth01(headZ, headZ - 0.09, p.z)), 0.2 - Math.abs(p.x)), () => 0.016, REG.HAT, { smoothIt: 6, edgeDrop: 0.008 });
    const brim = new THREE.CylinderGeometry(0.095, 0.095, 0.007, 20, 1, false, -Math.PI / 2.4, Math.PI / 1.2);
    brim.scale(0.95, 1, 0.85); brim.translate(0, eyeY + 0.052, headZ + 0.04);
    const bm = rigid(brim, ji('Head'), REG.HAT);
    for (let i = 0; i < count(bm); i++) { const dz = bm.pos[i * 3 + 2] - (headZ + 0.03); if (dz > 0) bm.pos[i * 3 + 1] -= dz * 0.2; }
    return concat([top, bm]);
  })();
  parts.glasses = (() => {
    const ex = Math.abs(bones.eye_l.x), ez = bones.eye_l.z + 0.013;
    const geos = [];
    for (const sx of [-1, 1]) {
      const rim = new THREE.TorusGeometry(0.019, 0.0018, 6, 20); rim.scale(1.2, 0.85, 1); rim.translate(sx * ex, eyeY - 0.002, ez + 0.012); geos.push(rim);
      const arm = new THREE.BoxGeometry(0.0025, 0.003, 0.1); arm.translate(sx * (ex + 0.03), eyeY + 0.003, ez - 0.04); geos.push(arm);
    }
    const bridge = new THREE.BoxGeometry(0.014, 0.0025, 0.0025); bridge.translate(0, eyeY + 0.004, ez + 0.013); geos.push(bridge);
    return concat(geos.map((g) => rigid(g, ji('Head'), REG.GLASS)));
  })();
  parts.bag = (() => {
    let backZ = 1; for (let i = 0; i < count(torso); i++) { const y = torso.s[i * 3 + 1]; if (Math.abs(y - (bones.spine_03.y - 0.05)) < 0.03 && Math.abs(torso.s[i * 3]) < 0.08) backZ = Math.min(backZ, torso.s[i * 3 + 2]); }
    const box = new THREE.BoxGeometry(0.27, 0.36, 0.12, 3, 4, 2);
    const p = box.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const r = 1 - 0.18 * (Math.abs(x) / 0.135) * (Math.abs(z) / 0.06); p.setXYZ(i, x * r, y, z * (1 - 0.15 * (y / 0.18) ** 2)); }
    box.computeVertexNormals();
    box.translate(0, bones.spine_03.y - 0.1, backZ - 0.07);
    const b = rigid(box, ji('spine_03'), REG.BAG);
    const by = bones.spine_03.y - 0.1;
    return concat([b, straps(torso, bones, by + 0.15, by - 0.17, backZ)]);
  })();
  // collars: a standing band (kurta, kameez) or a shirt collar folded over (shirt, guard)
  if (sex === 'm') {
    parts.collar_band = collar(torso, bones, F, J, { depth: 0.035, rise: 0.024, fold: 0, gap: 0.2 });
    parts.collar_shirt = collar(torso, bones, F, J, { depth: 0.022, rise: 0.018, fold: 0.018, gap: 0.34 });
  }
  parts.watch = (() => {
    // a strap and a round dial on the left wrist (dial up, as worn)
    const wr = bones.hand_l.clone().lerp(bones.lowerarm_l, 0.08);
    const band = new THREE.CylinderGeometry(0.028, 0.028, 0.018, 18, 1, true); band.rotateZ(Math.PI / 2); band.scale(1, 0.85, 0.95);
    const dial = new THREE.CylinderGeometry(0.017, 0.017, 0.007, 18); dial.translate(0, 0.026, 0);
    const g = [band, dial].map((x) => { x.translate(wr.x, wr.y, wr.z); return rigid(x, ji('lowerarm_l'), REG.WATCH); });
    return concat(g);
  })();

  // ---- simplify and LODs: near (pedestrians, <= ~8k tris), hd (the cast, <= ~20k) and far
  const out = {};
  const keepFace = (g) => Float32Array.from({ length: count(g) }, (_, i) => smooth01(eyeY - 0.13, eyeY - 0.06, g.pos[i * 3 + 1]) * smooth01(headZ - 0.0, headZ + 0.05, g.pos[i * 3 + 2]) * 0.9);
  const R = {
    body: [0.7, 0.7, 0.25], head: [0.26, 0.6, 0.08], skirt: [0.6, 1, 0.4], hair: [0.22, 0.6, 0.12], brows: [1, 1, 0], eyes: [1, 1, 0], lashes: [1, 1, 0],
    mouth: [1, 1, 0], beard: [0.08, 0.3, 0], hijab: [0.3, 0.6, 0.15], dupatta: [0.25, 0.55, 0.12], cap: [0.6, 1, 0.25], glasses: [1, 1, 0], bag: [0.3, 0.5, 0.2], watch: [1, 1, 0], collar: [1, 1, 0],
  };
  for (const [k, g] of Object.entries(parts)) {
    const kind = k.split('_')[0];
    if (k === 'eyes_hd' || k === 'mouth_hd') { out[k] = k === 'eyes_hd' ? simplify(g, 0.35, 0.002, true) : g; continue; }
    if (/^body_.*_hd$/.test(k)) { out[k] = simplify(g, 0.85, 0.004, false, Float32Array.from({ length: count(g) }, (_, i) => (Math.abs(g.pos[i * 3 + 1] - splitY) < 0.002 ? 1 : 0))); continue; }
    const [r0, rh, r1] = R[kind] || [1, 1, 0.4];
    // the head keeps its face; the body keeps the neck seam where it meets the head (no gap)
    const keep = kind === 'head' ? keepFace(g) : kind === 'body' ? Float32Array.from({ length: count(g) }, (_, i) => (Math.abs(g.pos[i * 3 + 1] - splitY) < 0.002 ? 1 : 0)) : null;
    const lock = /^(hijab|cap|bag|head)/.test(k);
    out[k] = r0 < 1 ? simplify(g, r0, kind === 'body' || kind === 'dupatta' || kind === 'bag' ? 0.05 : 0.02, lock, keep) : g;
    if (rh > r0 && rh < 1) out[`${k}_hd`] = simplify(g, rh, 0.005, lock, keep);
    else if (rh >= 1 && r0 < 1) out[`${k}_hd`] = g;
    if (r1 > 0) out[`${k}_lod`] = stripExtra(kind === 'body' ? simplifySloppy(stripExtra(g), r1, 0.2) : simplify(stripExtra(g), r1, 0.05));
  }
  // ---- write
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('people');
  doc.getRoot().setDefaultScene(scene);
  const nodeMap = new Map();
  for (const n of B.nodes) {
    const c = doc.createNode(n.name).setTranslation(n.t).setRotation(n.r).setScale(n.s);
    nodeMap.set(n.name, c);
    if (n.parent) nodeMap.get(n.parent).addChild(c); else scene.addChild(c);
  }
  const ibm = new Float32Array(J.length * 16); B.ibm.forEach((m, i) => ibm.set(m.elements, i * 16));
  const skin = doc.createSkin('skin').setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(ibm).setBuffer(buffer));
  for (const jn of J) skin.addJoint(nodeMap.get(jn));
  skin.setSkeleton(nodeMap.get('root'));
  // textures: skin; hair atlas; face atlas (eyes, lashes, teeth, brows)
  const webp = (img, q = 82, alpha = false) => (alpha ? img.webp({ quality: q, alphaQuality: 90 }) : img.webp({ quality: q })).toBuffer();
  const skinImg = await webp(sharp(A(SKINTEX[sex])).removeAlpha().resize(2048, 2048), 80);
  // average linear colour of the face in the skin texture, so the game can tint it to any skin tone
  const skinAvg = await (async () => {
    const { data, info } = await sharp(A(SKINTEX[sex])).removeAlpha().resize(512, 512).raw().toBuffer({ resolveWithObject: true });
    const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const acc = [0, 0, 0]; let n = 0;
    const h = parts.head;
    for (let i = 0; i < count(h); i++) {
      if (h.pos[i * 3 + 1] < eyeY - 0.1 || h.pos[i * 3 + 1] > eyeY + 0.05 || h.pos[i * 3 + 2] < headZ + 0.03) continue; // the face
      const x = Math.min(info.width - 1, Math.floor(h.uv[i * 2] * info.width)), y = Math.min(info.height - 1, Math.floor(h.uv[i * 2 + 1] * info.height));
      for (let c = 0; c < 3; c++) acc[c] += lin(data[(y * info.width + x) * 3 + c]);
      n++;
    }
    return acc.map((x) => +(x / n).toFixed(4));
  })();
  const mSkin = doc.createMaterial('skin').setBaseColorTexture(doc.createTexture('skin').setImage(skinImg).setMimeType('image/webp'));
  const tiles = [];
  for (const [k, h] of HAIRS[sex].entries()) {
    const tex = MH.mhmatTexture(A(`hair/${h}/${h}.mhmat`));
    tiles.push({ input: await sharp(tex).ensureAlpha().resize(1024, 1024).png().toBuffer(), left: (k % 2) * 1024, top: Math.floor(k / 2) * 1024 });
  }
  const hairImg = await webp(sharp({ create: { width: 2048, height: 2048, channels: 4, background: { r: 40, g: 30, b: 25, alpha: 0 } } }).composite(tiles), 85, true);
  const mHair = doc.createMaterial('hair').setBaseColorTexture(doc.createTexture('hair').setImage(hairImg).setMimeType('image/webp'));
  const face = [
    { input: await sharp(A('eyes/materials/brown_eye.png')).ensureAlpha().resize(512, 512).png().toBuffer(), left: 0, top: 0 },
    { input: await sharp(A('eyelashes/eyelashes01/eyelashes01.png')).ensureAlpha().resize(512, 256).png().toBuffer(), left: 512, top: 0 },
    { input: await sharp(A('teeth/teeth_base/teeth.png')).ensureAlpha().resize(512, 256).png().toBuffer(), left: 512, top: 256 },
  ];
  for (const [k, b] of BROWS[sex].entries()) face.push({ input: await sharp(A(`eyebrows/${b}/${b}.png`)).ensureAlpha().resize(512, 256).png().toBuffer(), left: (k % 2) * 512, top: 512 + Math.floor(k / 2) * 256 });
  const faceImg = await webp(sharp({ create: { width: 1024, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(face), 88, true);
  const mEye = doc.createMaterial('eyes').setBaseColorTexture(doc.createTexture('eyes').setImage(faceImg).setMimeType('image/webp'));
  const report = [];
  let maxTri = { near: 0, hd: 0 };
  for (const [k, g] of Object.entries(out)) {
    for (let i = 0; i < g.uv.length; i++) g.uv[i] = Math.min(1, Math.max(0, g.uv[i]));
    const mat = /^hair/.test(k) ? mHair : /^(eyes|brows|lashes|mouth)/.test(k) ? mEye : mSkin;
    report.push(`${k}:${addMesh(doc, scene, skin, buffer, mat, k, g)}`);
    void maxTri;
  }
  doc.getRoot().setExtras({ people: 'makehuman-1', morphs: MORPHS.map(([n]) => n), skinAvg, bones: { eyeY, mouthY, headZ, splitY, pelvisY: bones.pelvis.y, neckY: bones.neck_01.y, chestY: bones.spine_03.y } });
  await MeshoptEncoder.ready;
  await doc.transform(prune({ keepAttributes: true, keepLeaves: true }), dedup(), reorder({ encoder: MeshoptEncoder }), quantize({ quantizeNormal: 8, quantizeTexcoord: 12, pattern: /^(NORMAL|TEXCOORD_0|WEIGHTS_0|JOINTS_0)$/ }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const file = path.join(OUT, `people_${sex}.glb`);
  await io.write(file, doc);
  console.log(file, (fs.statSync(file).size / 1024).toFixed(0) + ' KB', report.join(' '));
}

for (const s of ONLY) await buildSex(s);
