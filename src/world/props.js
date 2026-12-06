// Street furniture: lamp posts along campus roads and walkways, benches and bins along paths,
// picnic tables where OSM maps them. Instanced, with collision.
import * as THREE from 'three';
import { flatToRing } from '../core/geom.js';
import { rng } from '../core/textures.js';

export function buildProps(world, scene) {
  const { data, collision } = world;
  const r = rng(99);
  const lamps = [], benches = [], bins = [], tables = [];
  const free = (x, z, rad) => world.inCampus?.(x, z) !== false && !collision.inside(x, 1, z) && collision.resolve(x, z, rad).hit === false;
  for (const road of data.roads) {
    if (!road.campus) continue;
    const pts = flatToRing(road.pts);
    const isPath = road.kind === 'footway' || road.kind === 'path';
    const step = isPath ? 26 : 30;
    let acc = step * 0.5;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const L = Math.hypot(bx - ax, bz - az);
      const dx = (bx - ax) / (L || 1), dz = (bz - az) / (L || 1);
      for (let s = acc; s < L; s += step) {
        const side = road.w / 2 + 0.6;
        const x = ax + dx * s - dz * side, z = az + dz * s + dx * side;
        const heading = Math.atan2(dx, dz);
        if (free(x, z, 0.3)) lamps.push({ x, z, heading });
        if (isPath && r() < 0.45) {
          const bx2 = ax + dx * (s + 6) + dz * side, bz2 = az + dz * (s + 6) - dx * side;
          if (free(bx2, bz2, 0.9)) {
            benches.push({ x: bx2, z: bz2, heading: Math.atan2(dx, dz) + Math.PI / 2 });
            if (r() < 0.5) bins.push({ x: bx2 + dx * 1.4, z: bz2 + dz * 1.4 });
          }
        }
      }
      acc = (acc - L) % step;
      if (acc < 0) acc += step;
    }
  }
  for (const f of data.furniture || []) if (f.kind === 'picnic') tables.push({ x: f.x, z: f.z, heading: r() * Math.PI });

  const group = new THREE.Group();
  group.name = 'props';
  const dark = new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.6, metalness: 0.5 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x7a5534, roughness: 0.85 });
  const conc = new THREE.MeshStandardMaterial({ color: 0xb8b0a2, roughness: 0.9 });
  const glow = new THREE.MeshStandardMaterial({ color: 0xfff2d0, emissive: 0xffd59a, emissiveIntensity: 0 });
  const green = new THREE.MeshStandardMaterial({ color: 0x2f5a3a, roughness: 0.7 });
  const place = (geo, mat, list, y = 0, shadow = true) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    list.forEach((p, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.heading || 0);
      im.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, y, p.z), q, new THREE.Vector3(1, 1, 1)));
    });
    im.castShadow = shadow;
    im.receiveShadow = true;
    group.add(im);
    return im;
  };
  // lamp: 4.5 m pole with a lantern
  const pole = new THREE.CylinderGeometry(0.05, 0.08, 4.5, 8);
  pole.translate(0, 2.25, 0);
  place(pole, dark, lamps);
  const lantern = new THREE.BoxGeometry(0.3, 0.45, 0.3);
  lantern.translate(0, 4.7, 0);
  world.lampGlow = place(lantern, glow, lamps, 0, false);
  world.lampGlowMat = glow;
  world.lamps = lamps;
  // bench: concrete legs, wooden slats
  const seat = new THREE.BoxGeometry(1.8, 0.06, 0.45);
  seat.translate(0, 0.45, 0);
  place(seat, wood, benches);
  const back = new THREE.BoxGeometry(1.8, 0.4, 0.05);
  back.translate(0, 0.75, -0.2);
  place(back, wood, benches);
  const legs = new THREE.BoxGeometry(1.5, 0.45, 0.4);
  legs.translate(0, 0.22, 0);
  place(legs, conc, benches);
  // bins
  const bin = new THREE.CylinderGeometry(0.25, 0.22, 0.8, 10);
  bin.translate(0, 0.4, 0);
  place(bin, green, bins);
  // picnic tables: top and two benches
  const top = new THREE.BoxGeometry(1.8, 0.06, 0.8);
  top.translate(0, 0.75, 0);
  place(top, wood, tables);
  for (const off of [-0.65, 0.65]) {
    const b = new THREE.BoxGeometry(1.8, 0.05, 0.3);
    b.translate(0, 0.45, off);
    place(b, wood, tables);
  }
  const tl = new THREE.BoxGeometry(0.1, 0.75, 1.6);
  tl.translate(0, 0.37, 0);
  place(tl, conc, tables);

  for (const l of lamps) collision.addCircle(l.x, l.z, 0.12, 4.5);
  for (const b of benches) collision.addCircle(b.x, b.z, 0.5, 0.8);
  for (const b of bins) collision.addCircle(b.x, b.z, 0.25, 0.8);
  for (const t of tables) collision.addCircle(t.x, t.z, 0.85, 0.8);
  scene.add(group);
  return { lamps, benches, bins, tables };
}
