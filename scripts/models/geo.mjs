// Plain-array skinned geometry helpers for the people build.
import * as THREE from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';
await MeshoptSimplifier.ready;

/** Read one primitive into {pos, nrm, uv, j, w, idx} with joints remapped to `jointNames`. */
export function readPrim(prim, skinJointNames, jointNames) {
  const get = (s) => prim.getAttribute(s);
  const n = get('POSITION').getCount();
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), uv = new Float32Array(n * 2), j = new Uint16Array(n * 4), w = new Float32Array(n * 4);
  const e = [];
  for (let i = 0; i < n; i++) {
    pos.set(get('POSITION').getElement(i, [0,0,0]), i * 3);
    nrm.set(get('NORMAL').getElement(i, [0,0,0]), i * 3);
    uv.set(get('TEXCOORD_0').getElement(i, [0,0]), i * 2);
    const jj = get('JOINTS_0').getElement(i, [0,0,0,0]);
    const ww = get('WEIGHTS_0').getElement(i, [0,0,0,0]);
    for (let k = 0; k < 4; k++) {
      const name = skinJointNames[jj[k]];
      let t = jointNames.indexOf(name);
      if (t < 0) { t = 0; ww[k] = 0; }
      j[i * 4 + k] = t; w[i * 4 + k] = ww[k];
    }
    const s = ww[0] + ww[1] + ww[2] + ww[3] || 1;
    for (let k = 0; k < 4; k++) w[i * 4 + k] /= s;
  }
  const idx = new Uint32Array(prim.getIndices().getArray());
  return { pos, nrm, uv, j, w, idx, reg: new Float32Array(n) };
}

export const count = (g) => g.pos.length / 3;

/** Dominant joint index of each vertex. */
export function dominant(g) {
  const n = count(g), out = new Int32Array(n);
  for (let i = 0; i < n; i++) { let b = 0, bw = -1; for (let k = 0; k < 4; k++) if (g.w[i * 4 + k] > bw) { bw = g.w[i * 4 + k]; b = g.j[i * 4 + k]; } out[i] = b; }
  return out;
}

/** Map each vertex to a welded id (same position). */
export function weld(g, eps = 1e-5) {
  const n = count(g), map = new Map(), id = new Int32Array(n); let m = 0;
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(g.pos[i * 3] / eps)},${Math.round(g.pos[i * 3 + 1] / eps)},${Math.round(g.pos[i * 3 + 2] / eps)}`;
    let v = map.get(k); if (v === undefined) { v = m++; map.set(k, v); } id[i] = v;
  }
  return { id, m };
}

/**
 * Extra per-vertex float attributes ride along in g[name] when listed in g.extra ({name: itemSize}),
 * e.g. morph target offsets. These helpers carry them through concat, compact, cut and simplify.
 */
const extras = (g) => g.extra || {};

/** Concatenate geometries (extras missing from a part are zero). */
export function concat(list) {
  const n = list.reduce((a, g) => a + count(g), 0), t = list.reduce((a, g) => a + g.idx.length, 0);
  const o = { pos: new Float32Array(n * 3), nrm: new Float32Array(n * 3), uv: new Float32Array(n * 2), j: new Uint16Array(n * 4), w: new Float32Array(n * 4), reg: new Float32Array(n), idx: new Uint32Array(t) };
  const ex = {}; for (const g of list) Object.assign(ex, extras(g));
  if (Object.keys(ex).length) { o.extra = ex; for (const [k, s] of Object.entries(ex)) o[k] = new Float32Array(n * s); }
  let v = 0, f = 0;
  for (const g of list) {
    o.pos.set(g.pos, v * 3); o.nrm.set(g.nrm, v * 3); o.uv.set(g.uv, v * 2); o.j.set(g.j, v * 4); o.w.set(g.w, v * 4); o.reg.set(g.reg, v);
    for (const [k, s] of Object.entries(ex)) if (g[k]) o[k].set(g[k], v * s);
    for (let i = 0; i < g.idx.length; i++) o.idx[f + i] = g.idx[i] + v;
    v += count(g); f += g.idx.length;
  }
  return o;
}

/** Keep only triangles for which keep(a,b,c) is true, drop unused vertices. */
export function filterTris(g, keep) {
  const idx = [];
  for (let t = 0; t < g.idx.length; t += 3) if (keep(g.idx[t], g.idx[t + 1], g.idx[t + 2], t / 3)) idx.push(g.idx[t], g.idx[t + 1], g.idx[t + 2]);
  return compact({ ...g, idx: new Uint32Array(idx) });
}

export function compact(g) {
  const n = count(g), remap = new Int32Array(n).fill(-1); let m = 0;
  for (const i of g.idx) if (remap[i] < 0) remap[i] = m++;
  const o = { pos: new Float32Array(m * 3), nrm: new Float32Array(m * 3), uv: new Float32Array(m * 2), j: new Uint16Array(m * 4), w: new Float32Array(m * 4), reg: new Float32Array(m), idx: new Uint32Array(g.idx.length) };
  const ex = Object.entries(extras(g));
  if (ex.length) { o.extra = { ...g.extra }; for (const [k, s] of ex) o[k] = new Float32Array(m * s); }
  for (let i = 0; i < n; i++) {
    const r = remap[i]; if (r < 0) continue;
    o.pos.set(g.pos.subarray(i * 3, i * 3 + 3), r * 3); o.nrm.set(g.nrm.subarray(i * 3, i * 3 + 3), r * 3); o.uv.set(g.uv.subarray(i * 2, i * 2 + 2), r * 2);
    o.j.set(g.j.subarray(i * 4, i * 4 + 4), r * 4); o.w.set(g.w.subarray(i * 4, i * 4 + 4), r * 4); o.reg[r] = g.reg[i];
    for (const [k, s] of ex) o[k].set(g[k].subarray(i * s, i * s + s), r * s);
  }
  for (let i = 0; i < g.idx.length; i++) o.idx[i] = remap[g.idx[i]];
  return o;
}

/** Recompute smooth normals, welding by position within the same region. */
export function recomputeNormals(g, only = null) {
  const n = count(g), acc = new Map(), key = (i) => `${g.reg[i]}|${Math.round(g.pos[i * 3] * 1e4)},${Math.round(g.pos[i * 3 + 1] * 1e4)},${Math.round(g.pos[i * 3 + 2] * 1e4)}`;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < g.idx.length; t += 3) {
    const [i0, i1, i2] = [g.idx[t], g.idx[t + 1], g.idx[t + 2]];
    a.fromArray(g.pos, i0 * 3); b.fromArray(g.pos, i1 * 3); c.fromArray(g.pos, i2 * 3);
    const fn = b.clone().sub(a).cross(c.clone().sub(a)); // area weighted
    for (const i of [i0, i1, i2]) { const k = key(i); const v = acc.get(k) || new THREE.Vector3(); v.add(fn); acc.set(k, v); }
  }
  for (let i = 0; i < n; i++) {
    if (only && !only(i)) continue;
    const v = acc.get(key(i)); if (!v) continue;
    v.clone().normalize().toArray(g.nrm, i * 3);
  }
}

/**
 * Simplify with meshopt, keeping region/uv seams. Returns a new compacted geometry.
 * `keep` (optional, per vertex 0..1) protects detail: it is fed to meshopt as an extra attribute,
 * and vertices with keep >= 1 are locked. Morph offsets in g.extra are attributes too, so lips that
 * move apart are never welded together.
 */
export function simplify(g, ratio, err = 0.02, lockBorder = false, keep = null) {
  const target = Math.floor((g.idx.length / 3) * ratio) * 3;
  const n = count(g);
  const ex = Object.entries(extras(g));
  const exN = ex.reduce((a, [, s]) => a + s, 0);
  const stride = 6 + exN + (keep ? 1 : 0);
  const attrs = new Float32Array(n * stride), weights = [0.3, 0.3, 0.3, 1, 1, 4];
  for (const [k, s] of ex) for (let q = 0; q < s; q++) weights.push(/^m\d/.test(k) ? 40 : 0); // morphs matter, carried data (s, sn) does not
  if (keep) weights.push(2);
  for (let i = 0; i < n; i++) {
    const o = i * stride;
    attrs.set(g.nrm.subarray(i * 3, i * 3 + 3), o); attrs[o + 3] = g.uv[i * 2]; attrs[o + 4] = g.uv[i * 2 + 1]; attrs[o + 5] = g.reg[i];
    let c = o + 6;
    for (const [k, s] of ex) for (let q = 0; q < s; q++) attrs[c++] = g[k][i * s + q];
    if (keep) attrs[c] = keep[i];
  }
  const lock = keep ? Uint8Array.from(keep, (x) => (x >= 1 ? 1 : 0)) : null;
  const [idx] = MeshoptSimplifier.simplifyWithAttributes(g.idx, g.pos, 3, attrs, stride, weights, lock, target, err, lockBorder ? ['LockBorder'] : []);
  return compact({ ...g, idx: new Uint32Array(idx) });
}

/** Simple vertex adjacency over welded ids. */
export function adjacency(g, wid, m) {
  const adj = Array.from({ length: m }, () => new Set());
  for (let t = 0; t < g.idx.length; t += 3) {
    const a = wid[g.idx[t]], b = wid[g.idx[t + 1]], c = wid[g.idx[t + 2]];
    adj[a].add(b).add(c); adj[b].add(a).add(c); adj[c].add(a).add(b);
  }
  for (let i = 0; i < m; i++) adj[i].delete(i);
  return adj.map((s) => [...s]);
}

/**
 * Split every triangle crossing field = 0 (values per vertex from fn(i, g)), so that the iso-line
 * becomes mesh edges. Extra per-vertex float arrays listed in `extra` ({name: itemSize}) are
 * interpolated too. Edge points are shared between neighbouring triangles.
 */
export function cut(g, fn, extra = {}) {
  const n = count(g);
  const f = new Float64Array(n);
  for (let i = 0; i < n; i++) { f[i] = fn(i, g); if (Math.abs(f[i]) < 1e-7) f[i] = 1e-7; }
  const lists = { pos: 3, nrm: 3, uv: 2, reg: 1, ...extras(g), ...extra };
  const arr = {}; for (const k of Object.keys(lists)) arr[k] = Array.from(g[k]);
  const J = Array.from(g.j), W = Array.from(g.w);
  const fv = Array.from(f);
  const cache = new Map();
  const mid = (a, b) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (cache.has(key)) return cache.get(key);
    const t = fv[a] / (fv[a] - fv[b]);
    const v = arr.pos.length / 3;
    for (const [k, s] of Object.entries(lists)) for (let q = 0; q < s; q++) arr[k].push(arr[k][a * s + q] * (1 - t) + arr[k][b * s + q] * t);
    // weights: blend the two sets, keep the strongest four
    const m = new Map();
    for (let q = 0; q < 4; q++) { m.set(J[a * 4 + q], (m.get(J[a * 4 + q]) || 0) + W[a * 4 + q] * (1 - t)); m.set(J[b * 4 + q], (m.get(J[b * 4 + q]) || 0) + W[b * 4 + q] * t); }
    const top = [...m].sort((x, y) => y[1] - x[1]).slice(0, 4); const s = top.reduce((x, y) => x + y[1], 0) || 1;
    for (let q = 0; q < 4; q++) { J.push(top[q] ? top[q][0] : 0); W.push(top[q] ? top[q][1] / s : 0); }
    fv.push(0);
    cache.set(key, v);
    return v;
  };
  const idx = [];
  for (let t = 0; t < g.idx.length; t += 3) {
    const v = [g.idx[t], g.idx[t + 1], g.idx[t + 2]];
    const s = v.map((i) => fv[i] > 0);
    if (s[0] === s[1] && s[1] === s[2]) { idx.push(...v); continue; }
    // the lone vertex on its side
    let k = 0; if (s[0] === s[1]) k = 2; else if (s[0] === s[2]) k = 1; else k = 0;
    const a = v[k], b = v[(k + 1) % 3], c = v[(k + 2) % 3];
    const ab = mid(a, b), ac = mid(a, c);
    idx.push(a, ab, ac, ab, b, c, ab, c, ac);
  }
  const o = { j: Uint16Array.from(J), w: Float32Array.from(W), idx: Uint32Array.from(idx) };
  for (const k of Object.keys(lists)) o[k] = Float32Array.from(arr[k]);
  if (g.extra) o.extra = { ...g.extra };
  return o;
}

/** Topology-free simplification for far LODs (colour seams may be crossed). */
export function simplifySloppy(g, ratio, err = 0.05) {
  const target = Math.floor((g.idx.length / 3) * ratio) * 3;
  const [idx] = MeshoptSimplifier.simplifySloppy(g.idx, g.pos, 3, null, target, err);
  return compact({ ...g, idx: new Uint32Array(idx) });
}
