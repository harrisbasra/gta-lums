// Street furniture: slim grey street lamps along campus roads and walkways, black bollard lights
// along the paths, pale teal slatted benches and bins, dark green octagonal picnic tables where OSM
// maps them. Instanced, with collision. Looks from reference/campus-notes.md and walk2_009 /
// walk4_003 / sdsb_01.
import * as THREE from 'three';
import { flatToRing } from '../core/geom.js';
import { rng } from '../core/textures.js';
import { roadWidth, SegIndex } from './ground.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function buildProps(world, scene) {
  const { data, collision } = world;
  const quality = (typeof window !== 'undefined' && window.__lumsQuality) || 'medium';
  const r = rng(99);
  const lamps = [], benches = [], bins = [], tables = [], bollards = [];
  // keep furniture off every road and path, not just the one it lines
  const roadIndex = new SegIndex();
  for (const rd of data.roads) roadIndex.addLine(flatToRing(rd.pts), roadWidth(rd) / 2, rd);
  const free = (x, z, rad) => world.inCampus?.(x, z) !== false && !roadIndex.on(x, z, null, 0.1) && !collision.inside(x, 1, z) && collision.resolve(x, z, rad).hit === false;
  for (const road of data.roads) {
    if (!road.campus) continue;
    const pts = flatToRing(road.pts);
    const w = roadWidth(road);
    const isPath = road.kind === 'footway' || road.kind === 'path';
    const step = isPath ? 26 : 30;
    // bollard lights every ~10 m, alternating sides (walk2_009 shows ~8-10 m spacing)
    const bStep = quality === 'low' ? 0 : road.kind === 'footway' ? 10 : 0;
    let acc = step * 0.5, bAcc = 3, side = 1;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const L = Math.hypot(bx - ax, bz - az);
      const dx = (bx - ax) / (L || 1), dz = (bz - az) / (L || 1);
      for (let s = acc; s < L; s += step) {
        const off = w / 2 + 0.6;
        const x = ax + dx * s - dz * off, z = az + dz * s + dx * off;
        // the head reaches back over the path: local -z points at the road centre
        const heading = Math.atan2(-dz, dx);
        if (free(x, z, 0.3)) lamps.push({ x, z, heading });
        if (isPath && r() < 0.45) {
          const bx2 = ax + dx * (s + 6) + dz * off, bz2 = az + dz * (s + 6) - dx * off;
          if (free(bx2, bz2, 0.9)) {
            benches.push({ x: bx2, z: bz2, heading: Math.atan2(dx, dz) + Math.PI / 2 });
            if (r() < 0.5) bins.push({ x: bx2 + dx * 1.4, z: bz2 + dz * 1.4 });
          }
        }
      }
      acc = (acc - L) % step;
      if (acc < 0) acc += step;
      if (bStep) {
        for (let s = bAcc; s < L; s += bStep) {
          const off = (w / 2 + 0.35) * side;
          const x = ax + dx * s - dz * off, z = az + dz * s + dx * off;
          side = -side;
          if (free(x, z, 0.2)) bollards.push({ x, z });
        }
        bAcc = (bAcc - L) % bStep;
        if (bAcc < 0) bAcc += bStep;
      }
    }
  }
  for (const f of data.furniture || []) if (f.kind === 'picnic') tables.push({ x: f.x, z: f.z, heading: r() * Math.PI });

  const group = new THREE.Group();
  group.name = 'props';
  // one vertex-coloured material for everything that does not glow: each prop is one draw call
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.15 });
  const glow = new THREE.MeshStandardMaterial({ color: 0xfff2d0, emissive: 0xffd59a, emissiveIntensity: 0 });
  const GREY = '#8a8d90', BLACK = '#1e2022', TEAL = '#6f9a95', CONC = '#b8b0a2', GREEN = '#2f4a3a';
  const part = (g, colour) => {
    g = g.index ? g.toNonIndexed() : g;
    const c = new THREE.Color(colour), arr = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < arr.length; i += 3) arr.set([c.r, c.g, c.b], i);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    return g;
  };
  const place = (geo, mat, list, shadow = true) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    list.forEach((p, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.heading || 0);
      im.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, 0, p.z), q, new THREE.Vector3(1, 1, 1)));
    });
    im.castShadow = shadow;
    im.receiveShadow = true;
    group.add(im);
    return im;
  };
  // lamp: slim grey 5 m pole with a single angled head reaching over the path
  const pole = new THREE.CylinderGeometry(0.05, 0.08, 5, 8).translate(0, 2.5, 0);
  const arm = new THREE.BoxGeometry(0.06, 0.06, 1.0);
  arm.rotateX(-0.25);
  arm.translate(0, 5.05, -0.45);
  place(mergeGeometries([part(pole, GREY), part(arm, GREY)]), paint, lamps);
  const lantern = new THREE.BoxGeometry(0.22, 0.1, 0.55).translate(0, 5.12, -0.95);
  // bollard light: black cylinder ~0.9 m with a light band near the top
  const post = new THREE.CylinderGeometry(0.1, 0.11, 0.9, 10).translate(0, 0.45, 0);
  const band = new THREE.CylinderGeometry(0.105, 0.105, 0.08, 10).translate(0, 0.78, 0);
  place(part(post, BLACK), paint, bollards, false);
  // lamp heads and bollard bands use the glow material (world.lampGlowMat) for night lighting
  world.lampGlow = place(lantern, glow, lamps, false);
  place(band, glow, bollards, false);
  world.lampGlowMat = glow;
  world.lamps = lamps;
  // bench: concrete legs, pale teal slats (#6f9a95)
  const seat = new THREE.BoxGeometry(1.8, 0.06, 0.45).translate(0, 0.45, 0);
  const back = new THREE.BoxGeometry(1.8, 0.4, 0.05).translate(0, 0.75, -0.2);
  const legs = new THREE.BoxGeometry(1.5, 0.45, 0.4).translate(0, 0.22, 0);
  place(mergeGeometries([part(seat, TEAL), part(back, TEAL), part(legs, CONC)]), paint, benches);
  // bins
  place(part(new THREE.CylinderGeometry(0.25, 0.22, 0.8, 10).translate(0, 0.4, 0), GREEN), paint, bins);
  // picnic tables: dark green octagonal top with a ring seat (walk4_003, PDC terrace)
  const top = new THREE.CylinderGeometry(0.75, 0.75, 0.06, 8).translate(0, 0.75, 0);
  const seatRing = new THREE.RingGeometry(0.95, 1.35, 8);
  seatRing.rotateX(-Math.PI / 2);
  seatRing.translate(0, 0.47, 0);
  const tl = new THREE.CylinderGeometry(0.08, 0.12, 0.75, 6).translate(0, 0.37, 0);
  place(mergeGeometries([part(top, GREEN), part(seatRing, GREEN), part(tl, CONC)]), paint, tables);

  for (const l of lamps) collision.addCircle(l.x, l.z, 0.12, 5);
  for (const b of bollards) collision.addCircle(b.x, b.z, 0.12, 0.9);
  for (const b of benches) collision.addCircle(b.x, b.z, 0.5, 0.8);
  for (const b of bins) collision.addCircle(b.x, b.z, 0.25, 0.8);
  for (const t of tables) collision.addCircle(t.x, t.z, 1.2, 0.8);
  scene.add(group);
  return { lamps, benches, bins, tables, bollards };
}
