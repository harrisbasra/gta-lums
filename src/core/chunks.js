// Draw only what is near, like the PS2 GTAs: every big merged mesh is cut into grid cells, so
// three.js frustum-culls whole cells, and cells beyond the draw distance are hidden outright.
// Fog is tuned (see main.js) so things fade out before they pop.
import * as THREE from 'three';

export const CELL = 160; // metres: big enough to keep draw calls down, small enough to cull

/** Split a non-indexed or indexed mesh into one mesh per grid cell (by triangle centroid). */
function splitMesh(mesh, cell) {
  let g = mesh.geometry;
  if (g.index) g = g.toNonIndexed();
  const pos = g.attributes.position;
  const names = Object.keys(g.attributes);
  const buckets = new Map();
  const tris = pos.count / 3;
  const ranges = mesh.userData.ranges; // building ids per triangle range, kept for the inspector
  let ri = 0;
  for (let t = 0; t < tris; t++) {
    const i = t * 3;
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const key = `${Math.floor(cx / cell)},${Math.floor(cz / cell)}`;
    if (!buckets.has(key)) buckets.set(key, { tris: [], ranges: [] });
    const b = buckets.get(key);
    if (ranges) {
      while (ri < ranges.length && t >= ranges[ri][0] + ranges[ri][1]) ri++;
      const bi = ri < ranges.length && t >= ranges[ri][0] ? ranges[ri][2] : -1;
      const local = b.tris.length;
      const last = b.ranges[b.ranges.length - 1];
      if (last && last[2] === bi && last[0] + last[1] === local) last[1]++;
      else b.ranges.push([local, 1, bi]);
    }
    b.tris.push(t);
  }
  if (buckets.size <= 1) return null;
  const out = [];
  for (const b of buckets.values()) {
    const G = new THREE.BufferGeometry();
    for (const n of names) {
      const a = g.attributes[n], s = a.itemSize;
      const arr = new a.array.constructor(b.tris.length * 3 * s);
      let o = 0;
      for (const t of b.tris) for (let k = 0; k < 3 * s; k++) arr[o++] = a.array[t * 3 * s + k];
      G.setAttribute(n, new THREE.BufferAttribute(arr, s, a.normalized));
    }
    G.computeBoundingSphere();
    const m = new THREE.Mesh(G, mesh.material);
    m.castShadow = mesh.castShadow;
    m.receiveShadow = mesh.receiveShadow;
    m.name = mesh.name;
    m.renderOrder = mesh.renderOrder;
    if (ranges) m.userData.ranges = b.ranges;
    out.push(m);
  }
  return out;
}

/** Split an InstancedMesh into one per cell. */
function splitInstanced(im, cell) {
  const buckets = new Map();
  const m4 = new THREE.Matrix4(), p = new THREE.Vector3();
  for (let i = 0; i < im.count; i++) {
    im.getMatrixAt(i, m4);
    p.setFromMatrixPosition(m4);
    const key = `${Math.floor(p.x / cell)},${Math.floor(p.z / cell)}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(i);
  }
  if (buckets.size <= 1) return null;
  const out = [];
  const c = new THREE.Color();
  for (const ids of buckets.values()) {
    const n = new THREE.InstancedMesh(im.geometry, im.material, ids.length);
    ids.forEach((id, k) => {
      im.getMatrixAt(id, m4);
      n.setMatrixAt(k, m4);
      if (im.instanceColor) { im.getColorAt(id, c); n.setColorAt(k, c); }
    });
    n.castShadow = im.castShadow;
    n.receiveShadow = im.receiveShadow;
    n.name = im.name;
    if (im.userData.lodFar) { n.userData.lodNear = im.userData.lodNear; n.userData.lodFar = im.userData.lodFar; }
    n.computeBoundingSphere();
    out.push(n);
  }
  return out;
}

/**
 * Walk a group and chunk every mesh bigger than one cell. Returns the list of chunk meshes
 * (each with userData.centre) so the streamer can hide far ones.
 */
export function chunkify(root, cell = CELL) {
  root.updateMatrixWorld(true);
  const replace = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData.noChunk) return;
    const g = o.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (o.isInstancedMesh) {
      if (o.count > 8) replace.push(o);
    } else if (g.boundingSphere.radius > cell * 0.75 && o.matrixWorld.equals(new THREE.Matrix4())) replace.push(o);
  });
  for (const o of replace) {
    const parts = o.isInstancedMesh ? splitInstanced(o, cell) : splitMesh(o, cell);
    if (!parts) continue;
    const parent = o.parent;
    parent.remove(o);
    for (const p of parts) parent.add(p);
    if (!o.isInstancedMesh) o.geometry.dispose();
  }
  const chunks = [];
  root.traverse((o) => {
    if (!o.isMesh || o.userData.noChunk) return;
    const g = o.geometry;
    const s = o.isInstancedMesh ? (o.computeBoundingSphere(), o.boundingSphere) : (g.boundingSphere || (g.computeBoundingSphere(), g.boundingSphere));
    if (!s) return;
    o.userData.centre = s.center.clone().applyMatrix4(o.matrixWorld);
    o.userData.radius = s.radius;
    chunks.push(o);
  });
  return chunks;
}

/**
 * Hide chunks beyond the draw distance, drop shadow casting beyond the shadow distance, and swap
 * chunks that carry a far LOD (userData.lodFar, e.g. trees without their leaf cards) beyond `lod`.
 */
export class Streamer {
  constructor(chunks, drawDistance, shadowDistance, lodDistance = 90) {
    this.chunks = chunks;
    this.draw = drawDistance;
    this.shadow = shadowDistance;
    this.lod = lodDistance;
    this.tick = 0;
  }
  update(focus) {
    // a quarter of the chunks per frame is plenty at walking and driving speeds
    const n = this.chunks.length, from = (this.tick++ % 4) * Math.ceil(n / 4), to = Math.min(n, from + Math.ceil(n / 4));
    for (let i = from; i < to; i++) {
      const c = this.chunks[i];
      const d = Math.hypot(c.userData.centre.x - focus.x, c.userData.centre.z - focus.z) - c.userData.radius;
      c.visible = d < this.draw;
      if (c.userData.castsShadow === undefined) c.userData.castsShadow = c.castShadow;
      // trees (chunks with a far LOD) cast shadows only out to their LOD range: leaf cards in the
      // shadow map are the single biggest cost on high
      c.castShadow = c.userData.castsShadow && d < (c.userData.lodFar ? Math.min(this.shadow, this.lod * 1.3) : this.shadow);
      if (c.userData.lodFar) {
        const g = d < this.lod ? c.userData.lodNear : c.userData.lodFar;
        if (c.geometry !== g) c.geometry = g;
      }
    }
  }
}

/**
 * Quality presets: draw distance (m), shadow distance, shadow map size, pixel-ratio cap, fog density
 * (FogExp2: ~90% faded at the draw distance, so far cells do not pop, but clear up close), and the
 * distance at which chunks with a far LOD (trees) switch to it.
 */
export const QUALITY = {
  low: { draw: 220, shadow: 0, shadowMap: 0, pixelRatio: 0.85, peds: 20, fog: 0.0072, lod: 60 },
  medium: { draw: 330, shadow: 90, shadowMap: 2048, pixelRatio: 1, peds: 40, fog: 0.0048, lod: 60 },
  high: { draw: 600, shadow: 160, shadowMap: 4096, pixelRatio: 1.75, peds: 70, fog: 0.0026, lod: 70 },
  // ultra: high plus ambient occlusion, a filmic grade, a wider shadow map and the full draw distance
  ultra: { draw: 900, shadow: 220, shadowMap: 4096, pixelRatio: 2, peds: 90, fog: 0.0019, lod: 100 },
};
