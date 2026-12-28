// Loads public/data/campus.json and builds the whole place: ground, buildings, trees, solar
// arrays, props and the collision world.
import * as THREE from 'three';
import { buildGround } from './ground.js';
import { buildBuildings, columnMesh, edgeDist } from './buildings.js';
import { buildTrees } from './trees.js';
import { buildProps } from './props.js';
import { buildGrass } from './grass.js';
import { buildDecals } from './decals.js';
import { CollisionWorld } from '../core/collision.js';
import { flatToRing, pointInRing, ringCentroid } from '../core/geom.js';
import { solarTexture } from '../core/textures.js';
import { chunkify, Streamer } from '../core/chunks.js';

export async function loadWorld(scene, renderer, onProgress = () => {}, quality = { draw: 330, shadow: 90 }) {
  const data = await (await fetch(`${import.meta.env.BASE_URL}data/campus.json`)).json();
  onProgress(0.2, 'Laying the lawns');
  await frame();
  const world = { data, collision: new CollisionWorld(), campusRing: flatToRing(data.campus) };
  world.inCampus = (x, z) => pointInRing(x, z, world.campusRing);
  const ground = buildGround(data);
  // manholes, stains, cracks and patches on the roads (medium and up)
  if (((typeof window !== 'undefined' && window.__lumsQuality) || 'medium') !== 'low') {
    const decals = buildDecals(data);
    if (decals) ground.add(decals);
  }
  scene.add(ground);
  onProgress(0.4, 'Raising the brick');
  await frame();
  const b = buildBuildings(data, renderer.capabilities.getMaxAnisotropy());
  scene.add(b.group);
  world.pickables = b.pickables;
  world.columns = b.columns;
  for (const s of b.solids) world.collision.addSolid(s);
  if (b.columns.length) {
    scene.add(columnMesh(b.columns));
    for (const c of b.columns) world.collision.addCircle(c.x, c.z, c.r + 0.05);
  }
  // the campus wall keeps everyone in
  world.collision.addRing(world.campusRing, 99);
  onProgress(0.6, 'Planting trees');
  await frame();
  const t = buildTrees(data, scene);
  for (const tr of t.trunks) world.collision.addCircle(tr.x, tr.z, tr.r, 99);
  world.trunks = t.trunks;
  world.treeGroup = t.group;
  // grass blades round the camera on high and ultra (sky.js moves them with the camera)
  world.grass = buildGrass(data, scene, (typeof window !== 'undefined' && window.__lumsQuality) || 'medium');
  scene.add(solarArrays(data));
  onProgress(0.75, 'Setting out benches');
  await frame();
  world.props = buildProps(world, scene);
  world.buildingInfo = data.buildings;
  world.places = namedPlaces(data);
  // cut everything static into 80 m cells so only the neighbourhood is drawn (PS2-GTA style)
  onProgress(0.85, 'Streaming the neighbourhood');
  await frame();
  const statics = scene.children.filter((o) => o.isGroup && ['ground', 'buildings', 'trees', 'props', 'solar', 'landmarks', 'city'].includes(o.name));
  const chunks = [];
  for (const g of statics) chunks.push(...chunkify(g));
  world.pickables = chunks.filter((c) => c.userData.ranges);
  world.streamer = new Streamer(chunks, quality.draw, quality.shadow, quality.lod);
  return world;
}

const frame = () => new Promise((r) => requestAnimationFrame(r));

/** Tilted solar panels in rows, on the roofs where OSM maps them. */
function solarArrays(data) {
  const tex = solarTexture();
  const mat = new THREE.MeshStandardMaterial({ map: tex.map, roughness: 0.25, metalness: 0.5 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x8d9196, roughness: 0.5, metalness: 0.6 });
  const panels = [];
  const byId = new Map(data.buildings.map((b) => [b.id, b]));
  for (const s of data.solar) {
    const ring = flatToRing(s.pts);
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    // build-campus.mjs puts every array on a roof; clip it to that roof, 1.1 m inside the parapet
    // and clear of courtyards, so no panel hangs over the edge
    const host = byId.get(s.host);
    if (!host) continue;
    const outer = flatToRing(host.outer), holes = host.holes.map(flatToRing);
    const onRoof = (x, z) => pointInRing(x, z, outer) && !holes.some((h) => pointInRing(x, z, h)) && edgeDist(x, z, outer, holes) > 1.1;
    // rows run east-west, panels face south at ~20 degrees (latitude 31 N)
    for (let z = Math.min(...zs) + 1; z < Math.max(...zs) - 0.5; z += 2.4)
      for (let x = Math.min(...xs) + 0.6; x < Math.max(...xs) - 0.5; x += 1.1)
        if (pointInRing(x, z, ring) && onRoof(x, z)) panels.push([x, s.y, z]);
  }
  const g = new THREE.BoxGeometry(1.0, 0.04, 2.0);
  const im = new THREE.InstancedMesh(g, mat, panels.length);
  const legs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 1, 0.06), frameMat, panels.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35, 0, 0));
  panels.forEach(([x, y, z], i) => {
    im.setMatrixAt(i, m.compose(new THREE.Vector3(x, y + 0.45, z), q, new THREE.Vector3(1, 1, 1)));
    legs.setMatrixAt(i, m.compose(new THREE.Vector3(x, y + 0.2, z - 0.6), new THREE.Quaternion(), new THREE.Vector3(1, 0.4, 1)));
  });
  im.castShadow = true;
  const grp = new THREE.Group();
  grp.name = 'solar';
  grp.add(im, legs);
  return grp;
}

/** Named places for the location banner, minimap and map. */
function namedPlaces(data) {
  const out = [];
  for (const b of data.buildings) {
    if (!b.campus || !b.name) continue;
    const ring = flatToRing(b.outer);
    out.push({ name: b.name, kind: 'building', ring, c: ringCentroid(ring), id: b.id });
  }
  for (const a of data.areas) {
    if (!a.campus || !a.name) continue;
    const ring = flatToRing(a.outer);
    out.push({ name: a.name, kind: a.kind, ring, c: ringCentroid(ring) });
  }
  for (const p of data.pois) out.push({ name: p.name, kind: p.kind, c: [p.x, p.z] });
  return out;
}
