// Where each interior's front door is on the campus: a point on the building outline from
// campus.json, its outward normal and the heading you face walking out. Rules (see docs/INTERIORS.md):
//  - 'portico': the Academic Block gateway nearest the central court (same rule as the four porticos
//    in src/world/landmarks.js, so the door sits at the back of a real portico);
//  - 'colonnade': the SSE lobby behind the stone colonnade on the long wall facing the campus centre
//    (same rule as landmarks.js), offset half a bay so the door is between two columns;
//  - 'target': the middle of the outline edge (at least minL long) that is closest to a target point
//    and faces it: the side a real entrance is on (from photos and the campus layout).
// Also builds the exterior door leaves and the GTA-style glowing markers (two draw calls in all).
import * as THREE from 'three';
import { pointInRing, flatToRing, ringCentroid } from '../core/geom.js';
import { boxGeo } from './kit.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function edges(outer, holes = []) {
  const out = [];
  const solid = (x, z) => pointInRing(x, z, outer) && !holes.some((h) => pointInRing(x, z, h));
  for (const ring of [outer, ...holes]) {
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L < 0.5) continue;
      let nx = (q[1] - p[1]) / L, nz = -(q[0] - p[0]) / L;
      const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
      if (solid(mx + nx * 0.1, mz + nz * 0.1)) { nx = -nx; nz = -nz; }
      out.push({ p, q, L, mx, mz, nx, nz, tx: (q[0] - p[0]) / L, tz: (q[1] - p[1]) / L, hole: ring !== outer });
    }
  }
  return out;
}

/** Door for an interior definition: {x, z, nx, nz, heading (facing out), building}. Null if the building is missing. */
export function doorFor(def, data) {
  const b = data.buildings.find((x) => x.id === def.building);
  if (!b) return null;
  const outer = flatToRing(b.outer), holes = b.holes.map(flatToRing);
  const D = def.door || {};
  let e = null, along = D.along || 0;
  if (D.mode === 'portico') {
    // the court is the hole (Academic Block); its four short re-entrant walls carry the gateways
    const court = holes.length ? ringCentroid(holes[0]) : ringCentroid(outer);
    const cands = edges(outer, holes).filter((x) => x.L >= 6.5 && x.L <= 10.5).sort((a, c) => Math.hypot(a.mx - court[0], a.mz - court[1]) - Math.hypot(c.mx - court[0], c.mz - court[1]));
    e = cands[D.pick || 0] || null;
  } else if (D.mode === 'colonnade') {
    const c = ringCentroid(outer), l = Math.hypot(c[0], c[1]) || 1;
    const facing = edges(outer, holes).filter((x) => !x.hole && x.L >= 20 && (-x.nx * c[0] - x.nz * c[1]) / l > 0.6);
    facing.sort((a, d) => (d.mx * d.nx + d.mz * d.nz) - (a.mx * a.nx + a.mz * a.nz));
    e = facing[0] || null;
    if (e) {
      const span = Math.min(e.L - 4, 28), n = Math.max(2, Math.round(span / 3.4));
      along = n % 2 ? 0 : span / n / 2; // between two columns
    }
  }
  if (!e) {
    const [tx, tz] = D.target || ringCentroid(outer);
    const minL = D.minL || 4;
    let best = Infinity;
    for (const x of edges(outer, holes)) {
      if (x.hole || x.L < minL) continue;
      const dx = tx - x.mx, dz = tz - x.mz, d = Math.hypot(dx, dz);
      const facing = (dx * x.nx + dz * x.nz) / (d || 1);
      if (facing < 0.2) continue;
      const score = d * (1.6 - facing);
      if (score < best) { best = score; e = x; }
    }
  }
  if (!e) return null;
  const x = e.mx + e.tx * along, z = e.mz + e.tz * along;
  return { x, z, nx: e.nx, nz: e.nz, tx: e.tx, tz: e.tz, heading: Math.atan2(-e.nx, -e.nz), building: b, w: D.w || 2.2 };
}

/**
 * Exterior pieces for every door: a glazed double door leaf with a steel frame on the facade, and a
 * soft yellow marker on the ground (the GTA "walk in here" corona) with a faint light shaft.
 */
export function exteriorDoors(doors) {
  const frameG = [], glassG = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  for (const d of doors) {
    const ry = d.heading; // the door's local -z points out of the building
    const put = (g, list, lx, y, lz) => {
      const c = Math.cos(ry), sn = Math.sin(ry);
      p.set(d.x + lx * c + lz * sn, y, d.z - lx * sn + lz * c);
      list.push(g.clone().applyMatrix4(m.compose(p, q.setFromAxisAngle(Y, ry), s)));
    };
    const W = d.w, H = 2.5, out = -0.06; // 6 cm proud of the wall
    put(boxGeo(W + 0.3, 0.15, 0.2), frameG, 0, H, out);
    for (const sx of [-1, 1]) put(boxGeo(0.15, H, 0.2), frameG, sx * (W / 2 + 0.075), 0, out);
    put(boxGeo(0.06, H, 0.12), frameG, 0, 0, out - 0.02);
    for (const sx of [-1, 1]) {
      put(boxGeo(W / 2 - 0.06, 0.12, 0.08), frameG, sx * W / 4, 0, out - 0.03);
      put(boxGeo(W / 2 - 0.06, 0.08, 0.08), frameG, sx * W / 4, H - 0.08, out - 0.03);
      put(boxGeo(0.03, 0.5, 0.05), frameG, sx * 0.12, 0.95, out - 0.08); // pull handles
      put(boxGeo(W / 2 - 0.1, H - 0.2, 0.02), glassG, sx * W / 4, 0.12, out - 0.03);
    }
  }
  const group = new THREE.Group();
  group.name = 'interior-doors';
  if (frameG.length) {
    const fm = new THREE.Mesh(mergeGeometries(frameG), new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.45, metalness: 0.6 }));
    const gm = new THREE.Mesh(mergeGeometries(glassG), new THREE.MeshStandardMaterial({ color: 0x1b2328, roughness: 0.08, metalness: 0.4, emissive: 0x2a2416, emissiveIntensity: 0.6 }));
    fm.castShadow = true;
    group.add(fm, gm);
  }
  // markers: a ring on the ground and a soft vertical shaft, instanced
  const ringTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 10, 64, 64, 62);
    gr.addColorStop(0, 'rgba(255,214,90,0)');
    gr.addColorStop(0.55, 'rgba(255,214,90,0.15)');
    gr.addColorStop(0.8, 'rgba(255,214,90,0.95)');
    gr.addColorStop(0.9, 'rgba(255,214,90,0.6)');
    gr.addColorStop(1, 'rgba(255,214,90,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const ringMat = new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const ring = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.6, 1.6).rotateX(-Math.PI / 2), ringMat, doors.length);
  const shaftMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { t: { value: 0 } },
    vertexShader: 'varying float vy; void main(){ vy = position.y; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform float t; varying float vy; void main(){ float a = (1.0 - vy / 1.6) * 0.22 * (0.75 + 0.25 * sin(t * 3.0)); gl_FragColor = vec4(1.0, 0.82, 0.35, a); }',
  });
  const shaft = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.62, 0.7, 1.6, 24, 1, true).translate(0, 0.8, 0), shaftMat, doors.length);
  doors.forEach((d, i) => {
    const mx = d.x + d.nx * 1.0, mz = d.z + d.nz * 1.0;
    ring.setMatrixAt(i, m.compose(p.set(mx, 0.03, mz), q.identity(), s.set(1, 1, 1)));
    shaft.setMatrixAt(i, m.compose(p.set(mx, 0.02, mz), q.identity(), s.set(1, 1, 1)));
  });
  ring.renderOrder = shaft.renderOrder = 5;
  ring.frustumCulled = shaft.frustumCulled = false;
  group.add(ring, shaft);
  group.userData.shaftMat = shaftMat;
  return group;
}
