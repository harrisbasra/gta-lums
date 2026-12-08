// Builds public/models/people_m.glb and people_f.glb from Quaternius' Universal Base Characters
// (CC0): the superhero base body is re-dressed in code. Clothes are the body surface itself,
// smoothed (no muscles through a shirt), pushed out by the cloth thickness and closed with hem
// strips; kameez skirts, dupattas, hijabs, caps, bags and glasses are generated and skinned to
// the same rig. Every part carries a `_REGION` attribute that the game shader colours per person.
import fs from 'fs';
import path from 'path';
import * as THREE from 'three';
import { io, nodeTree } from './skel.mjs';
import { readPrim, count, weld, concat, recomputeNormals, simplify, simplifySloppy, adjacency, cut } from './geo.mjs';
import { Document } from '@gltf-transform/core';
import { prune, dedup, quantize, reorder } from '@gltf-transform/functions';
import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const SRC = process.argv[2]; // folder with the source glbs
const OUT = process.argv[3];
const ONLY = process.argv[4] || 'mf';
export const REG = { SKIN: 0, TOP: 1, BOTTOM: 2, SHOES: 3, SOLE: 4, HAIR: 5, BROW: 6, EYE: 7, ACCENT: 8, HAT: 9, BAG: 10, GLASS: 11, TRIM: 12 };

const V = (a, i) => new THREE.Vector3(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);
const smooth01 = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

async function loadPart(file, jointNames, uvMap = null) {
  const doc = await io.read(path.join(SRC, file));
  const out = [];
  for (const n of doc.getRoot().listNodes()) {
    if (!n.getMesh()) continue;
    const skinNames = n.getSkin().listJoints().map((j) => j.getName());
    for (const p of n.getMesh().listPrimitives()) {
      const g = readPrim(p, skinNames, jointNames);
      g.name = n.getName(); g.mat = p.getMaterial()?.getName() || '';
      if (uvMap) uvMap(g);
      out.push(g);
    }
  }
  return out;
}

// ---------------------------------------------------------------- body processing
const lerp = (a, b, t) => a + (b - a) * t;
/** Slim the superhero arms a little, then smooth a copy of the surface for cloth. Adds g.s / g.sn. */
function prepBody(body, J, bones, sex) {
  // arms: pull towards the bone line (the base body is a bodybuilder)
  const k0 = sex === 'm' ? 0.84 : 0.93;
  for (let i = 0; i < count(body); i++) {
    const p = V(body.pos, i); const s = p.x > 0 ? 'l' : 'r';
    const sh = bones[`upperarm_${s}`], wr = bones[`hand_${s}`];
    const d = wr.clone().sub(sh), t = p.clone().sub(sh).dot(d) / d.lengthSq();
    const f = smooth01(-0.12, 0.08, t) * (1 - smooth01(0.9, 1.0, t));
    if (f <= 0) continue;
    const axis = sh.clone().addScaledVector(d, t);
    const k = lerp(1, k0 - (sex === 'm' ? 0.04 * (1 - smooth01(0.3, 0.6, t)) : 0), f);
    p.sub(axis).multiplyScalar(k).add(axis);
    p.toArray(body.pos, i * 3);
  }
  if (sex === 'f') {
    // a less exaggerated bust: pull the front of the chest back towards the sternum
    const zc = bones.spine_03.z + 0.05, yc = bones.spine_03.y - 0.02;
    for (let i = 0; i < count(body); i++) {
      const y = body.pos[i * 3 + 1], z = body.pos[i * 3 + 2], x = body.pos[i * 3];
      if (z <= zc || Math.abs(x) > 0.2) continue;
      const w = Math.max(0, 1 - ((y - yc) / 0.12) ** 2) * (1 - smooth01(0.12, 0.2, Math.abs(x)));
      body.pos[i * 3 + 2] = zc + (z - zc) * (1 - 0.35 * w);
    }
  }
  const { id: wid, m } = weld(body);
  const adj = adjacency(body, wid, m);
  const S = new Float32Array(m * 3);
  for (let i = 0; i < count(body); i++) S.set(body.pos.subarray(i * 3, i * 3 + 3), wid[i] * 3);
  // Taubin smoothing (no shrink): the cloth surface without muscles
  const tmp = new Float32Array(m * 3);
  const step = (lam) => {
    for (let v = 0; v < m; v++) {
      const a = adj[v]; if (!a.length) { tmp.set(S.subarray(v * 3, v * 3 + 3), v * 3); continue; }
      for (let q = 0; q < 3; q++) { let s = 0; for (const u of a) s += S[u * 3 + q]; tmp[v * 3 + q] = S[v * 3 + q] + lam * (s / a.length - S[v * 3 + q]); }
    }
    S.set(tmp);
  };
  for (let it = 0; it < 30; it++) { step(0.55); step(-0.58); }
  const NS = new Float32Array(m * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < body.idx.length; t += 3) {
    const w0 = wid[body.idx[t]], w1 = wid[body.idx[t + 1]], w2 = wid[body.idx[t + 2]];
    a.fromArray(S, w0 * 3); b.fromArray(S, w1 * 3); c.fromArray(S, w2 * 3);
    const fn = b.clone().sub(a).cross(c.clone().sub(a));
    for (const w of [w0, w1, w2]) { NS[w * 3] += fn.x; NS[w * 3 + 1] += fn.y; NS[w * 3 + 2] += fn.z; }
  }
  for (let v = 0; v < m; v++) new THREE.Vector3().fromArray(NS, v * 3).normalize().toArray(NS, v * 3);
  const n = count(body);
  body.s = new Float32Array(n * 3); body.sn = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { body.s.set(S.subarray(wid[i] * 3, wid[i] * 3 + 3), i * 3); body.sn.set(NS.subarray(wid[i] * 3, wid[i] * 3 + 3), i * 3); }
  return body;
}
const EXTRA = { s: 3, sn: 3 };
const cutBy = (g, f) => cut(g, (i, gg) => f(V(gg.pos, i), V(gg.s, i)), EXTRA);

/** Geometry fields shared by outfits and accessories. */
function fields(bones, sex, eyes) {
  const neck = bones.neck_01, shY = bones.clavicle_l.y;
  const armT = (p) => { const s = p.x > 0 ? 'l' : 'r'; const sh = bones[`upperarm_${s}`], wr = bones[`hand_${s}`]; const d = wr.clone().sub(sh); return p.clone().sub(sh).dot(d) / d.lengthSq(); };
  const rN = sex === 'm' ? 0.07 : 0.066;
  // > 0 on the neck and head above a crew neckline that dips at the front
  const collar = (p, depth = 0.04) => {
    const front = smooth01(neck.z - 0.01, neck.z + 0.07, p.z);
    const cy = neck.y - 0.035 - depth * front;
    return Math.max(p.y - (neck.y + 0.07 - 0.05 * front), Math.min(p.y - cy, rN + 0.018 * front - Math.hypot(p.x, (p.z - neck.z) * 0.9)));
  };
  return { neck, shY, armT, collar, eyes };
}

/**
 * Dress a body. spec: { sleeve (0 shoulder .. 1 wrist), hem (y), neck (collar depth), bottom: 'jeans'|'shalwar'|'trousers',
 * shoes: 'sneaker'|'shoe'|'sandal'|'boot' }
 */
function dress(body0, J, bones, F, spec) {
  const ankleY = bones.foot_l.y + 0.03;
  const shoeTop = spec.shoes === 'boot' ? ankleY + 0.08 : spec.shoes === 'sneaker' ? ankleY + 0.005 : ankleY - 0.012;
  const soleH = spec.shoes === 'sneaker' ? 0.028 : 0.016;
  const strap = (p) => { const fz = bones[`ball_${p.x > 0 ? 'l' : 'r'}`].z - 0.03; return Math.min(0.016 - Math.abs(p.z - fz), 0.075 - p.y); };
  // cut along every boundary first so regions meet on clean lines
  let g = body0;
  g = cutBy(g, (p) => p.y - spec.hem);
  g = cutBy(g, (p) => F.collar(p, spec.neck ?? 0.04));
  g = cutBy(g, (p) => (Math.abs(p.x) > 0.12 ? F.armT(p) - spec.sleeve : -1));
  if (spec.shoes === 'sandal') { g = cutBy(g, (p) => p.y - ankleY); g = cutBy(g, (p) => p.y - soleH); g = cutBy(g, strap); }
  else { g = cutBy(g, (p) => p.y - shoeTop); g = cutBy(g, (p) => p.y - soleH); }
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
    if (r === REG.TOP) return (spec.topOff ?? 0.009) + 0.012 * smooth01(1.25, 1.0, p.y) * smooth01(spec.hem - 0.05, spec.hem + 0.05, p.y);
    if (r === REG.BOTTOM) {
      if (spec.bottom === 'shalwar') return 0.01 + 0.03 * smooth01(0.7, 0.5, p.y) * smooth01(ankleY + 0.01, ankleY + 0.14, p.y) + 0.008 * smooth01(1.0, 0.8, p.y);
      if (spec.bottom === 'trousers') return 0.008 + 0.012 * smooth01(0.55, 0.25, p.y) * smooth01(ankleY, ankleY + 0.06, p.y);
      return 0.006 + 0.008 * smooth01(0.6, 0.3, p.y) * smooth01(ankleY, ankleY + 0.06, p.y);
    }
    if (r === REG.SHOES) return spec.shoes === 'sandal' ? 0.004 : 0.009;
    if (r === REG.SOLE) return spec.shoes === 'sandal' ? 0.005 : 0.011;
    return 0;
  };
  const copies = new Map();
  const out = { pos: [], nrm: [], uv: [], j: [], w: [], reg: [], idx: [] };
  const getCopy = (i, r) => {
    const k = i * 16 + r; let v = copies.get(k);
    if (v !== undefined) return v;
    v = out.reg.length; copies.set(k, v);
    let p = V(g.pos, i), n = V(g.nrm, i);
    if (r !== REG.SKIN) {
      const sp = V(g.s, i), sn = V(g.sn, i).normalize();
      p = sp.addScaledVector(sn, offset(r, p));
      if (r === REG.SOLE || r === REG.SHOES) p.y = Math.max(p.y, -0.003);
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
  const offOf = (r) => (r === REG.SKIN ? 0 : r === REG.TOP ? 3 : r === REG.SOLE ? 2.5 : r === REG.BOTTOM ? 1 : 2);
  for (const e of edges.values()) {
    if (e.length !== 2) continue;
    const [A, B] = e; const ra = treg[A.t], rb = treg[B.t];
    if (ra === rb) continue;
    const outer = offOf(ra) >= offOf(rb) ? A : B, inner = outer === A ? B : A;
    const ro = treg[outer.t], ri = treg[inner.t];
    const o0 = copies.get(outer.i0 * 16 + ro), o1 = copies.get(outer.i1 * 16 + ro);
    // the same corners on the inner side (match by welded position)
    const innerOf = (oi) => { const w = wid[oi]; for (const ii of [inner.i0, inner.i1]) if (wid[ii] === w) return copies.get(ii * 16 + ri); return undefined; };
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
function skinTo(n, weights) { // weights: [[jointIndex, w], ...]
  const j = new Uint16Array(n * 4), w = new Float32Array(n * 4);
  return { j, w, set(i, ws) { ws = ws.filter((x) => x[1] > 1e-4).sort((p, q) => q[1] - p[1]).slice(0, 4); const s = ws.reduce((a, x) => a + x[1], 0) || 1; ws.forEach((x, k) => { j[i * 4 + k] = x[0]; w[i * 4 + k] = x[1] / s; }); } };
}

/** Kameez / kurta skirt: two panels with side slits, from the waist to `bottom`, flaring out. */
function skirt(body, J, bones, { top, bottom, slit, flare, off = 0.022 }) {
  const ji = (n) => J.indexOf(n);
  const cx = 0, cz = bones.pelvis.z + 0.01;
  // body silhouette radius by angle at a height (over smoothed positions of hips and thighs)
  const SEG = 28, ROWS = 7;
  const radius = (y) => {
    const r = new Float32Array(SEG).fill(0.05);
    for (let v = 0; v < count(body); v++) {
      const py = body.s[v * 3 + 1]; if (Math.abs(py - y) > 0.03) continue;
      const px = body.s[v * 3] - cx, pz = body.s[v * 3 + 2] - cz;
      if (Math.abs(px) > 0.3) continue; // no hands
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
      let r = rb[s] + off + flare * u * u * 0.6 + flare * u * 0.4;
      if (prev) r = Math.max(r, prev[s] - 0.002); // drapes, never tucks back in
      row.push(r);
    }
    prev = row; rows.push({ y, r: row });
  }
  const pos = [], uv = [], idx = [], reg = [];
  const n = (ROWS + 1) * (SEG + 1);
  const sk = skinTo(n * 2);
  for (let rI = 0; rI <= ROWS; rI++) for (let s = 0; s <= SEG; s++) {
    const ang = (s / SEG) * Math.PI * 2, r = rows[rI].r[s % SEG], y = rows[rI].y;
    const x = cx + Math.sin(ang) * r, z = cz + Math.cos(ang) * r;
    pos.push(x, y, z); uv.push(s / SEG, rI / ROWS); reg.push(REG.TOP);
  }
  // skinning: pelvis at the top, blending to the thighs (by side) further down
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
    if (y < slit && sideAng < 0.2) continue; // side slits
    const a = rI * (SEG + 1) + s, b = a + 1, c = a + SEG + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = { pos: Float32Array.from(pos), nrm: new Float32Array(pos.length), uv: Float32Array.from(uv), j: sk.j.slice(0, n * 4), w: sk.w.slice(0, n * 4), reg: Float32Array.from(reg), idx: Uint32Array.from(idx) };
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
function shell(body, field, offset, region, { smoothIt = 0, edgeDrop = 0.012 } = {}) {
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
    const p = V(g0.s, i), n = V(g0.sn, i).normalize();
    p.addScaledVector(n, offset(V(g0.pos, i)));
    pos.push(p.x, p.y, p.z); nrm.push(n.x, n.y, n.z); uv.push(g0.uv[i * 2], g0.uv[i * 2 + 1]);
    for (let q = 0; q < 4; q++) { jj.push(g0.j[i * 4 + q]); ww.push(g0.w[i * 4 + q]); }
    return v;
  };
  for (const t of tris) idx.push(vert(g0.idx[t]), vert(g0.idx[t + 1]), vert(g0.idx[t + 2]));
  let g = { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: Float32Array.from(uv), j: Uint16Array.from(jj), w: Float32Array.from(ww), reg: new Float32Array(pos.length / 3).fill(region), idx: Uint32Array.from(idx) };
  if (smoothIt) {
    const n = count(g), adj = Array.from({ length: n }, () => new Set()), edgeCount = new Map();
    for (let t = 0; t < g.idx.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = g.idx[t + k], b = g.idx[t + (k + 1) % 3]; adj[a].add(b); adj[b].add(a);
      const key = a < b ? `${a},${b}` : `${b},${a}`; edgeCount.set(key, (edgeCount.get(key) || 0) + 1);
    }
    const border = new Uint8Array(n);
    for (const [k, c] of edgeCount) if (c === 1) { const [a, b] = k.split(',').map(Number); border[a] = border[b] = 1; }
    const tmp = g.pos.slice();
    for (let it = 0; it < smoothIt; it++) for (const lam of [0.5, -0.52]) {
      for (let v = 0; v < n; v++) {
        if (border[v]) continue; const a = [...adj[v]]; if (!a.length) continue;
        for (let k = 0; k < 3; k++) { let s = 0; for (const u of a) s += g.pos[u * 3 + k]; tmp[v * 3 + k] = g.pos[v * 3 + k] + lam * (s / a.length - g.pos[v * 3 + k]); }
      }
      g.pos.set(tmp);
    }
  }
  recomputeNormals(g);
  g = withBorderStrip(g, edgeDrop);
  return g;
}

function withBorderStrip(g, drop) {
  const n = count(g), edgeCount = new Map();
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
  void n;
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), uv: Float32Array.from(uv), j: Uint16Array.from(j), w: Float32Array.from(w), reg: Float32Array.from(reg), idx: Uint32Array.from(idx) };
}

/** A rigid mesh (three BufferGeometry, world bind space) bound fully to one joint. */
function rigid(geo, joint, region) {
  const g0 = geo.index ? geo : geo;
  const n = g0.attributes.position.count;
  const j = new Uint16Array(n * 4), w = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { j[i * 4] = joint; w[i * 4] = 1; }
  const uv = g0.attributes.uv ? Float32Array.from(g0.attributes.uv.array) : new Float32Array(n * 2);
  const idx = g0.index ? Uint32Array.from(g0.index.array) : Uint32Array.from({ length: n }, (_, i) => i);
  return { pos: Float32Array.from(g0.attributes.position.array), nrm: Float32Array.from(g0.attributes.normal.array), uv, j, w, reg: new Float32Array(n).fill(region), idx };
}

// ---------------------------------------------------------------- output
function addMesh(doc, scene, skin, buffer, mat, name, g) {
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
  const j8 = new Uint8Array(g.j.length); for (let i = 0; i < g.j.length; i++) j8[i] = g.j[i];
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', acc('VEC3', g.pos)).setAttribute('NORMAL', acc('VEC3', g.nrm)).setAttribute('TEXCOORD_0', acc('VEC2', g.uv))
    .setAttribute('JOINTS_0', acc('VEC4', j8)).setAttribute('WEIGHTS_0', acc('VEC4', g.w)).setAttribute('_REGION', acc('SCALAR', Uint8Array.from(g.reg)))
    .setIndices(acc('SCALAR', g.idx.length / 3 < 21000 ? Uint16Array.from(g.idx) : g.idx)).setMaterial(mat);
  const mesh = doc.createMesh(name).addPrimitive(prim);
  const node = doc.createNode(name).setMesh(mesh).setSkin(skin);
  scene.addChild(node);
  return g.idx.length / 3;
}

async function buildSex(sex) {
  const bodyFile = sex === 'm' ? 'Superhero_Male_FullBody.glb' : 'Superhero_Female_FullBody.glb';
  const bdoc = await io.read(path.join(SRC, bodyFile));
  const skinNode = bdoc.getRoot().listNodes().find((n) => n.getSkin());
  const J = skinNode.getSkin().listJoints().map((n) => n.getName());
  const { map: tree } = nodeTree(bdoc);
  const bones = {}; for (const n of J) bones[n] = tree.get(n).getWorldPosition(new THREE.Vector3());
  // body / eyes / brows from the full body file
  let body, eyes, brows;
  for (const n of bdoc.getRoot().listNodes()) {
    if (!n.getMesh()) continue;
    const sn = n.getSkin().listJoints().map((x) => x.getName());
    const p = n.getMesh().listPrimitives()[0], g = readPrim(p, sn, J);
    const mat = p.getMaterial().getName();
    if (/Eyes/.test(mat)) eyes = g; else if (/Hair/.test(mat)) brows = g; else body = g;
  }
  const hairSide = (half) => (g) => { for (let i = 0; i < count(g); i++) g.uv[i * 2] = (g.uv[i * 2] - Math.floor(g.uv[i * 2])) * 0.5 + half * 0.5; };
  for (let i = 0; i < count(eyes); i++) { eyes.reg[i] = REG.EYE; eyes.uv[i * 2] *= 0.8; eyes.uv[i * 2 + 1] *= 0.8; } // the shader scales eye uvs back by 1.25
  const browHalf = sex === 'm' ? 0 : 1; hairSide(browHalf)(brows); brows.reg.fill(REG.BROW);
  prepBody(body, J, bones, sex);
  const eyeBox = new THREE.Box3(); for (let i = 0; i < count(eyes); i++) eyeBox.expandByPoint(V(eyes.pos, i));
  const eyeY = (eyeBox.min.y + eyeBox.max.y) / 2, eyeZ = eyeBox.max.z, eyeX = (eyeBox.max.x - eyeBox.min.x) / 4;
  const F = fields(bones, sex, eyeBox);
  const parts = {};
  // ---- outfits
  const hemTop = sex === 'm' ? 0.95 : 0.96;
  const OUTFITS = sex === 'm' ? {
    tee: { sleeve: 0.27, hem: hemTop, bottom: 'jeans', shoes: 'sneaker', neck: 0.03 },
    shirt: { sleeve: 0.96, hem: hemTop, bottom: 'trousers', shoes: 'shoe', neck: 0.02 },
    shalwar: { sleeve: 0.95, hem: 0.97, bottom: 'shalwar', shoes: 'sandal', neck: 0.035 },
    kurta: { sleeve: 0.95, hem: 0.97, bottom: 'jeans', shoes: 'sneaker', neck: 0.035 },
    guard: { sleeve: 0.33, hem: 0.96, bottom: 'trousers', shoes: 'boot', neck: 0.02 },
  } : {
    top: { sleeve: 0.93, hem: hemTop, bottom: 'jeans', shoes: 'sneaker', neck: 0.04 },
    kurti: { sleeve: 0.7, hem: 0.98, bottom: 'jeans', shoes: 'sandal', neck: 0.045 },
    shalwar: { sleeve: 0.7, hem: 0.98, bottom: 'shalwar', shoes: 'sandal', neck: 0.045 },
  };
  for (const [k, spec] of Object.entries(OUTFITS)) parts[`body_${k}`] = dress(body, J, bones, F, spec);
  // ---- skirts
  const waist = bones.pelvis.y + 0.07;
  parts.skirt_kurta = skirt(body, J, bones, { top: waist, bottom: bones.calf_l.y + (sex === 'm' ? 0.12 : 0.1), slit: bones.pelvis.y - 0.04, flare: 0.04 });
  parts.skirt_kameez = skirt(body, J, bones, { top: waist, bottom: bones.calf_l.y - (sex === 'm' ? 0.06 : 0.04), slit: bones.pelvis.y - 0.06, flare: 0.08 });
  // ---- hair
  const hairFiles = sex === 'm' ? { buzzed: ['Hair_Buzzed.glb', 0], parted: ['Hair_SimpleParted.glb', 0], beard: ['Hair_Beard.glb', 0] } : { long: ['Hair_Long.glb', 1], buns: ['Hair_Buns.glb', 1], buzzed: ['Hair_BuzzedFemale.glb', 0] };
  for (const [k, [f, half]] of Object.entries(hairFiles)) {
    const gs = await loadPart(f, J, hairSide(half));
    const g = concat(gs); g.reg.fill(REG.HAIR);
    parts[`hair_${k}`] = g;
  }
  parts.brows = brows; parts.eyes = eyes;
  // ---- head coverings and accessories, cut cleanly out of the smoothed body
  const headZ = bones.Head.z, neckY = bones.neck_01.y, shY = bones.clavicle_l.y;
  const faceOut = (p) => ((p.x / 0.064) ** 2 + ((p.y - (eyeY - 0.01)) / 0.092) ** 2 - 1) + Math.max(0, headZ + 0.03 - p.z) * 40;
  parts.hijab = shell(body,
    (p) => Math.min(p.y - (shY - 0.05), 0.2 - Math.abs(p.x), faceOut(p)),
    (p) => 0.014 + 0.032 * smooth01(neckY - 0.07, neckY + 0.0, p.y) * smooth01(eyeY - 0.04, eyeY - 0.11, p.y) + 0.006 * smooth01(shY + 0.02, shY - 0.04, p.y) + 0.012 * smooth01(0.05, 0.075, Math.abs(p.x)) * smooth01(eyeY - 0.06, eyeY - 0.02, p.y) * smooth01(eyeY + 0.04, eyeY, p.y),
    REG.ACCENT, { smoothIt: 14, edgeDrop: 0.012 });
  const chestZ = bones.spine_03.z;
  parts.dupatta = shell(body,
    (p, q) => {
      // worn round the neck like a scarf: a band over the shoulders, both ends hanging down the front
      const fr = smooth01(chestZ - 0.02, chestZ + 0.05, q.z);
      const ring = Math.min(q.y - (shY - 0.05 + 0.03 * fr), shY + 0.1 - q.y, 0.17 - Math.abs(q.x));
      const ends = Math.min(fr - 0.5, 0.042 - Math.abs(Math.abs(q.x) - 0.095), q.y - (bones.pelvis.y + 0.06));
      return Math.min(Math.max(ring, ends), -F.collar(q, 0.02) - 0.004);
    },
    () => 0.024, REG.ACCENT, { smoothIt: 3, edgeDrop: 0.016 });
  parts.cap = (() => {
    const top = shell(body, (p) => Math.min(p.y - (eyeY + 0.045 - 0.035 * smooth01(headZ, headZ - 0.08, p.z)), 0.2 - Math.abs(p.x)), () => 0.013, REG.HAT, { smoothIt: 6, edgeDrop: 0.008 });
    const brim = new THREE.CylinderGeometry(0.1, 0.1, 0.008, 18, 1, false, -Math.PI / 2.4, Math.PI / 1.2);
    brim.scale(0.95, 1, 0.8); brim.translate(0, eyeY + 0.05, headZ + 0.035);
    const bm = rigid(brim.toNonIndexed(), J.indexOf('Head'), REG.HAT);
    for (let i = 0; i < count(bm); i++) { const dz = bm.pos[i * 3 + 2] - (headZ + 0.03); if (dz > 0) bm.pos[i * 3 + 1] -= dz * 0.2; }
    return concat([top, bm]);
  })();
  parts.glasses = (() => {
    const geos = [];
    for (const sx of [-1, 1]) {
      const rim = new THREE.TorusGeometry(0.019, 0.0028, 6, 16); rim.scale(1.15, 0.85, 1); rim.translate(sx * (eyeX + 0.004), eyeY, eyeZ + 0.016); geos.push(rim);
      const arm = new THREE.BoxGeometry(0.003, 0.004, 0.1); arm.translate(sx * (eyeX + 0.03), eyeY + 0.004, eyeZ - 0.035); geos.push(arm);
    }
    const bridge = new THREE.BoxGeometry(0.016, 0.003, 0.003); bridge.translate(0, eyeY + 0.006, eyeZ + 0.017); geos.push(bridge);
    return concat(geos.map((g) => rigid(g.index ? g.toNonIndexed() : g, J.indexOf('Head'), REG.GLASS)));
  })();
  parts.bag = (() => {
    let backZ = 1; for (let i = 0; i < count(body); i++) { const y = body.s[i * 3 + 1]; if (Math.abs(y - (bones.spine_03.y - 0.05)) < 0.03 && Math.abs(body.s[i * 3]) < 0.08) backZ = Math.min(backZ, body.s[i * 3 + 2]); }
    const box = new THREE.BoxGeometry(0.27, 0.36, 0.12, 2, 3, 2);
    const p = box.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const r = 1 - 0.18 * (Math.abs(x) / 0.135) * (Math.abs(z) / 0.06); p.setXYZ(i, x * r, y, z * (1 - 0.15 * (y / 0.18) ** 2)); }
    box.computeVertexNormals();
    box.translate(0, bones.spine_03.y - 0.1, backZ - 0.07);
    const b = rigid(box.toNonIndexed(), J.indexOf('spine_03'), REG.BAG);
    const straps = shell(body, (p, q) => Math.min(0.025 - Math.abs(Math.abs(q.x) - 0.1), q.y - (bones.spine_02.y - 0.03), shY + 0.09 - q.y), () => 0.02, REG.BAG, { edgeDrop: 0.012 });
    return concat([b, straps]);
  })();

  // ---- simplify and LODs
  const out = {};
  const ratios = { body: [0.27, 0.085], skirt: [0.7, 0.35], hair: [0.33, 0.12], brows: [0.3, 0], eyes: [0.4, 0], hijab: [0.38, 0.18], dupatta: [0.45, 0.22], cap: [0.55, 0.25], glasses: [1, 0], bag: [0.55, 0.3] };
  for (const [k, g] of Object.entries(parts)) {
    const kind = k.split('_')[0];
    const [r0, r1] = ratios[kind] || [1, 0.4];
    out[k] = r0 < 1 ? simplify(g, r0, 0.01, /^(hijab|dupatta|cap|bag)/.test(k)) : g;
    if (r1 > 0) out[`${k}_lod`] = kind === 'body' ? simplifySloppy(g, r1, 0.2) : simplify(g, r1, 0.05);
  }
  // ---- write
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('people');
  doc.getRoot().setDefaultScene(scene);
  // copy the skeleton
  const nodeMap = new Map();
  const copyNode = (n) => { const c = doc.createNode(n.getName()).setTranslation(n.getTranslation()).setRotation(n.getRotation()).setScale(n.getScale()); nodeMap.set(n, c); for (const ch of n.listChildren()) if (!ch.getMesh()) c.addChild(copyNode(ch)); return c; };
  const armature = bdoc.getRoot().getDefaultScene().listChildren().find((n) => n.listChildren().some((c) => c.getName() === 'root') || n.getName() === 'Armature');
  const arm = copyNode(armature); arm.setName('rig'); scene.addChild(arm);
  const srcSkin = skinNode.getSkin();
  const skin = doc.createSkin('skin').setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(srcSkin.getInverseBindMatrices().getArray().slice()).setBuffer(buffer));
  for (const jn of srcSkin.listJoints()) skin.addJoint(nodeMap.get(jn));
  if (srcSkin.getSkeleton()) skin.setSkeleton(nodeMap.get(srcSkin.getSkeleton()));
  // textures ride on three materials (skin, hair, eyes); the game builds its own shader from them
  const tex = async (file, size, name) => {
    const img = await sharp(file).resize(size, size).webp({ quality: 82 }).toBuffer();
    return doc.createTexture(name).setImage(img).setMimeType('image/webp');
  };
  const skinTex = sex === 'm' ? 'T_Superhero_Male_Dark.png' : 'T_Superhero_Female_Dark_BaseColor.png';
  const mSkin = doc.createMaterial('skin').setBaseColorTexture(await tex(path.join(SRC, '../ubcsrc', skinTex), 1024, 'skin'));
  // hair atlas: Hair_1 left, Hair_2 right (greyscale detail, tinted in the shader)
  const h1 = await sharp(path.join(SRC, '../ubcsrc/T_Hair_1_BaseColor.png')).resize(256, 512).toBuffer();
  const h2 = await sharp(path.join(SRC, '../ubcsrc/T_Hair_2_BaseColor.png')).resize(256, 512).toBuffer();
  const hairImg = await sharp({ create: { width: 512, height: 512, channels: 3, background: '#888' } }).composite([{ input: h1, left: 0, top: 0 }, { input: h2, left: 256, top: 0 }]).webp({ quality: 80 }).toBuffer();
  const mHair = doc.createMaterial('hair').setBaseColorTexture(doc.createTexture('hair').setImage(hairImg).setMimeType('image/webp'));
  const mEye = doc.createMaterial('eyes').setBaseColorTexture(await tex(path.join(SRC, '../ubcsrc/T_Eye_Brown.png'), 128, 'eyes'));
  const report = [];
  for (const [k, g] of Object.entries(out)) {
    let lo = 1e9, hi = -1e9; for (const x of g.uv) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
    if (lo < 0 || hi > 1) { console.log('uv out of range', k, lo, hi); for (let i = 0; i < g.uv.length; i++) g.uv[i] = Math.min(1, Math.max(0, g.uv[i])); }
    const mat = /^hair|^brows/.test(k) ? mHair : /^eyes/.test(k) ? mEye : mSkin;
    report.push(`${k}:${addMesh(doc, scene, skin, buffer, mat, k, g)}`);
  }
  await MeshoptEncoder.ready;
  // positions stay float: quantizing them would give every part its own bind matrices
  await doc.transform(prune({ keepAttributes: true, keepLeaves: true }), dedup(), reorder({ encoder: MeshoptEncoder }), quantize({ quantizeNormal: 8, quantizeTexcoord: 12, pattern: /^(NORMAL|TEXCOORD_0|WEIGHTS_0|JOINTS_0)$/ }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const file = path.join(OUT, `people_${sex}.glb`);
  await io.write(file, doc);
  console.log(file, (fs.statSync(file).size / 1024).toFixed(0) + ' KB', report.join(' '));
}

for (const s of ONLY) await buildSex(s);
