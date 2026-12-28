// MakeHuman (CC0) for the people build: the hm08 base mesh, macro and expression targets, the
// game_engine rig and weights (MPFB2's data folder), and fitted assets (.mhclo: eyes, brows, lashes,
// teeth, hair, shoes) from the MakeHuman system assets pack. Everything here is plain arrays in
// MakeHuman's own frame (y up, face towards +z, decimetres); build-people.mjs converts to metres.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

/** Read a Wavefront obj into vertices, uvs and faces (polygons of [v, vt] pairs) with their groups. */
export function readObj(file) {
  const txt = fs.readFileSync(file, 'utf8');
  const v = [], vt = [], faces = [];
  let group = '', mtl = '';
  for (const line of txt.split('\n')) {
    if (line.startsWith('v ')) { const p = line.split(/\s+/); v.push(+p[1], +p[2], +p[3]); }
    else if (line.startsWith('vt ')) { const p = line.split(/\s+/); vt.push(+p[1], +p[2]); }
    else if (line.startsWith('f ')) {
      const p = line.trim().split(/\s+/).slice(1).map((s) => { const q = s.split('/'); return [+q[0] - 1, q[1] ? +q[1] - 1 : -1]; });
      faces.push({ p, g: group, m: mtl });
    } else if (line.startsWith('g ')) group = line.slice(2).trim();
    else if (line.startsWith('usemtl ')) mtl = line.slice(7).trim();
  }
  return { v: Float32Array.from(v), vt: Float32Array.from(vt), faces };
}

/** A .target(.gz) file: sparse vertex offsets. */
export function readTarget(file) {
  let buf = fs.readFileSync(file);
  if (file.endsWith('.gz')) buf = zlib.gunzipSync(buf);
  const idx = [], d = [];
  for (const line of buf.toString('utf8').split('\n')) {
    if (!line || line[0] === '#') continue;
    const p = line.trim().split(/\s+/);
    if (p.length < 4) continue;
    idx.push(+p[0]); d.push(+p[1], +p[2], +p[3]);
  }
  return { idx: Int32Array.from(idx), d: Float32Array.from(d) };
}

export function addTarget(pos, t, w) {
  if (!w) return;
  for (let k = 0; k < t.idx.length; k++) { const i = t.idx[k] * 3; pos[i] += t.d[k * 3] * w; pos[i + 1] += t.d[k * 3 + 1] * w; pos[i + 2] += t.d[k * 3 + 2] * w; }
}

/** Port of MPFB's TargetService.calculate_target_stack_from_macro_info_dict (macro.json weights). */
export function macroStack(dataDir, info) {
  const cfg = JSON.parse(fs.readFileSync(path.join(dataDir, 'targets/macrodetails/macro.json'), 'utf8')).macrotargets;
  const comp = {};
  for (const name of ['gender', 'age', 'muscle', 'weight', 'proportions', 'height', 'cupsize', 'firmness']) {
    const value = info[name], out = [];
    for (const p of cfg[name].parts) {
      if (value > p.lowest && value < p.highest) {
        const t = (value - p.lowest) / (p.highest - p.lowest);
        if (p.low) out.push([p.low, 1 - t]);
        if (p.high) out.push([p.high, t]);
      }
    }
    comp[name] = out;
  }
  const res = [], cut = 0.01;
  const prod = (lists, fn) => { const rec = (i, names, w) => { if (i === lists.length) return fn(names, w); for (const [n, x] of lists[i]) rec(i + 1, [...names, n], w * x); }; rec(0, [], 1); };
  for (const [race, rw] of Object.entries(info.race)) {
    if (rw <= 1e-4) continue;
    prod([comp.age, comp.gender], ([age, gender], w) => { if (w * rw > cut) res.push([`macrodetails/${race}-${gender}-${age}`, w * rw]); });
  }
  prod([comp.gender, comp.age, comp.muscle, comp.weight], (n, w) => { if (w > cut) res.push([`macrodetails/universal-${n.join('-')}`, w]); });
  prod([comp.gender, comp.age, comp.muscle, comp.weight, comp.height], (n, w) => { if (w > cut) res.push([`macrodetails/height/${n.join('-')}`, w]); });
  if (comp.gender.some(([g]) => g === 'female')) {
    prod([comp.age, comp.muscle, comp.weight, comp.cupsize, comp.firmness], (n, w) => {
      const name = `breast/female-${n.join('-')}`;
      if (w > cut && !name.includes('averagecup-averagefirmness') && !name.includes('-baby-')) res.push([name, w]);
    });
  }
  prod([comp.gender, comp.age, comp.muscle, comp.weight, comp.proportions], (n, w) => { if (w > cut && !n.includes('baby')) res.push([`macrodetails/proportions/${n.join('-')}`, w]); });
  return res;
}

export function targetFile(dataDir, name) {
  for (const f of [`${name}.target.gz`, `${name}.target`]) { const p = path.join(dataDir, 'targets', f); if (fs.existsSync(p)) return p; }
  throw new Error(`target not found: ${name}`);
}

/** Vertex groups of the base mesh: name -> Int32Array of vertex indices. */
export function vertexGroups(dataDir) {
  const raw = JSON.parse(fs.readFileSync(path.join(dataDir, 'mesh_metadata/basemesh_vertex_groups.json'), 'utf8'));
  const out = {};
  for (const [k, ranges] of Object.entries(raw)) {
    const a = [];
    for (const [s, e] of ranges) for (let i = s; i <= e; i++) a.push(i);
    out[k] = Int32Array.from(a);
  }
  return out;
}

const mean = (pos, list) => { const c = [0, 0, 0]; for (const i of list) { c[0] += pos[i * 3]; c[1] += pos[i * 3 + 1]; c[2] += pos[i * 3 + 2]; } return c.map((x) => x / list.length); };

/** Bone head / tail positions of an MPFB rig json, measured on the (morphed) base mesh. */
export function rigJoints(rig, pos, groups) {
  const at = (spec) => {
    if (spec.strategy === 'CUBE') return mean(pos, groups[spec.cube_name]);
    if (spec.strategy === 'MEAN') return mean(pos, spec.vertex_indices);
    if (spec.strategy === 'VERTEX') return mean(pos, [spec.vertex_index]);
    throw new Error(`strategy ${spec.strategy}`);
  };
  const out = {};
  for (const [name, b] of Object.entries(rig)) out[name] = { head: at(b.head), tail: at(b.tail), parent: b.parent };
  return out;
}

/** Per-vertex skin weights from an MPFB weights json: Array(n) of [[bone, w], ...]. */
export function rigWeights(file, n) {
  const w = JSON.parse(fs.readFileSync(file, 'utf8')).weights;
  const out = Array.from({ length: n }, () => []);
  for (const [bone, list] of Object.entries(w)) for (const [i, x] of list) if (i < n) out[i].push([bone, x]);
  return out;
}

/**
 * A .mhclo / .proxy file: the asset's own obj, and for each of its vertices three base-mesh
 * vertices, barycentric weights and an offset (scaled by the x/y/z_scale reference distances).
 */
export function readMhclo(file) {
  const dir = path.dirname(file);
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const o = { refs: [], scale: {}, deleteVerts: new Set(), material: null, obj: null, name: path.basename(file).replace(/\.\w+$/, ''), zDepth: 0 };
  let mode = '';
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const p = line.split(/\s+/);
    if (mode === 'verts' && /^[\d.-]/.test(p[0])) {
      if (p.length >= 9) o.refs.push([+p[0], +p[1], +p[2], +p[3], +p[4], +p[5], +p[6], +p[7], +p[8]]);
      else o.refs.push([+p[0], 0, 0, 1, 0, 0, 0, 0, 0]);
      continue;
    }
    if (mode === 'delete_verts' && /^\d/.test(p[0])) {
      for (let k = 0; k < p.length; k++) {
        if (p[k + 1] === '-') { for (let i = +p[k]; i <= +p[k + 2]; i++) o.deleteVerts.add(i); k += 2; } else o.deleteVerts.add(+p[k]);
      }
      continue;
    }
    // key lines may sit between the 'verts' header and the vertex list: stay in verts mode
    if (mode === 'delete_verts') mode = '';
    if (p[0] === 'verts') mode = 'verts';
    else if (p[0] === 'delete_verts') mode = 'delete_verts';
    else if (/^[xyz]_scale$/.test(p[0])) o.scale[p[0][0]] = [+p[1], +p[2], +p[3]];
    else if (p[0] === 'obj_file') o.obj = readObj(path.join(dir, p[1]));
    else if (p[0] === 'material') o.material = path.join(dir, p[1]);
    else if (p[0] === 'z_depth') o.zDepth = +p[1];
  }
  return o;
}

/** Fitted asset vertex positions on the given base positions (MakeHuman's proxy fitting). */
export function fitMhclo(clo, pos) {
  const s = [0, 1, 2].map((ax) => {
    const sc = clo.scale['xyz'[ax]];
    if (!sc) return 1;
    return Math.abs(pos[sc[0] * 3 + ax] - pos[sc[1] * 3 + ax]) / sc[2];
  });
  const out = new Float32Array(clo.refs.length * 3);
  clo.refs.forEach((r, i) => {
    for (let ax = 0; ax < 3; ax++) out[i * 3 + ax] = r[3] * pos[r[0] * 3 + ax] + r[4] * pos[r[1] * 3 + ax] + r[5] * pos[r[2] * 3 + ax] + r[6 + ax] * s[ax];
  });
  return out;
}

/** The diffuse texture path of an .mhmat file. */
export function mhmatTexture(file, key = 'diffuseTexture') {
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p[0] === key) return path.join(path.dirname(file), p[1]);
  }
  return null;
}
