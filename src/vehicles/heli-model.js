// Procedural model of the light helicopter (Bell 206B-3 JetRanger proportions): shaped fuselage with
// a glazed nose, engine cowling, tail boom, fins and stabiliser, skids on two cross tubes, two-blade
// main rotor, tail rotor, rotor blur discs and navigation lights. Six meshes in all (fuselage, glass,
// main rotor, tail rotor, blur discs, lights): everything static shares one atlas texture (livery,
// colour swatches, registration), so the whole aircraft is six draw calls.
//
// Dimensions (Bell 206B-3 published, rounded): fuselage 9.50 m nose to tail, overall 11.82 m rotors
// turning, height 2.91 m to the top of the mast, cabin ~1.27 m wide, skid track 1.92 m, main rotor
// 10.16 m, tail rotor 1.65 m (on the left of the fin), horizontal stabiliser span 1.97 m. Shapes
// between those points are eyeballed from photographs.
//
// Local axes: x right, y up, -z forward; the origin is on the ground under the mast.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const HAS_DOM = typeof document !== 'undefined';
// Original schemes: no logos. White with a brick-red cheat line, or campus security navy.
export const LIVERIES = {
  civil: { base: '#f1f0ec', stripe: '#a0402c', pin: '#5a2218', belly: '#d9d7d1', trim: '#2b2d31', text: '#2b2d31', reg: 'AP-BLM' },
  security: { base: '#1f2c47', stripe: '#eeeeea', pin: '#c9a227', belly: '#18223a', trim: '#16181b', text: '#eeeeea', reg: 'AP-SEC', word: 'SECURITY' },
};
// atlas swatches (top strip of the texture): index -> colour key
const SW = ['base', 'stripe', 'trim', 'metal', 'black', 'interior', 'blade', 'belly'];
const SWV = 0.94; // v of the swatch strip
const swU = (i) => (i + 0.5) / 8;

const CACHE = new Map(); // livery -> { geos, mat }

function atlas(L) {
  const W = 1024, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  // livery region: v 0..0.75 (canvas rows H/4..H), u along the fuselage nose -> tail,
  // v = 0.75 * angle / 2pi round the section (0 = right side mid-height, pi/2 = top, pi = left)
  const y0 = H * 0.25, hL = H * 0.75;
  const rowOf = (a) => y0 + hL * (1 - a / (Math.PI * 2)); // canvas row for a section angle
  g.fillStyle = L.base;
  g.fillRect(0, y0, W, hL);
  // belly
  g.fillStyle = L.belly;
  g.fillRect(0, rowOf(1.5 * Math.PI + 0.75), W, rowOf(1.5 * Math.PI - 0.75) - rowOf(1.5 * Math.PI + 0.75));
  // cheat line just below mid-height on both sides, with a thin pinstripe under it
  const band = (a0, a1, col) => { g.fillStyle = col; const r0 = rowOf(a1), r1 = rowOf(a0); g.fillRect(0, Math.min(r0, r1), W, Math.abs(r1 - r0)); };
  band(Math.PI * 2 - 0.34, Math.PI * 2 - 0.14, L.stripe);
  band(Math.PI * 2 - 0.42, Math.PI * 2 - 0.37, L.pin);
  band(Math.PI + 0.14, Math.PI + 0.34, L.stripe);
  band(Math.PI + 0.37, Math.PI + 0.42, L.pin);
  // the glazing and windows: dark interior under the glass mesh (u from the station z)
  const uz = (z) => ((z + 2.74) / 9.14) * W;
  g.fillStyle = '#28323c';
  const win = (z0, z1, a0, a1) => g.fillRect(uz(z0), rowOf(a1), uz(z1) - uz(z0), rowOf(a0) - rowOf(a1));
  win(-2.76, -1.5, 0, Math.PI); // windscreen over the top (right half)
  win(-2.76, -1.5, Math.PI, Math.PI * 1.08);
  win(-2.76, -1.5, Math.PI * 1.92, Math.PI * 2);
  win(-2.76, -2.0, Math.PI * 1.08, Math.PI * 1.3); // chin windows
  win(-2.76, -2.0, Math.PI * 1.7, Math.PI * 1.92);
  win(-1.42, -0.42, 0.02, 0.36 * Math.PI); // front door windows
  win(-1.42, -0.42, 0.64 * Math.PI, 0.98 * Math.PI);
  win(-0.3, 0.5, 0.02, 0.33 * Math.PI); // rear door windows
  win(-0.3, 0.5, 0.67 * Math.PI, 0.98 * Math.PI);
  // door seams
  g.strokeStyle = 'rgba(30,30,34,0.55)';
  g.lineWidth = 2;
  for (const z of [-1.47, -0.37, 0.55]) for (const [a0, a1] of [[-0.55, 0.45 * Math.PI], [0.55 * Math.PI, Math.PI + 0.55]]) {
    g.beginPath(); g.moveTo(uz(z), rowOf(a0 < 0 ? Math.PI * 2 + a0 : a0)); g.lineTo(uz(z), a0 < 0 ? rowOf(0.0001) : rowOf(a1)); g.stroke();
    if (a0 < 0) { g.beginPath(); g.moveTo(uz(z), rowOf(0.0001)); g.lineTo(uz(z), rowOf(a1)); g.stroke(); }
  }
  // swatches
  const col = { ...L, metal: '#9da2a8', black: '#0d0e10', interior: '#1b1d21', blade: '#3a3d42' };
  SW.forEach((k, i) => { g.fillStyle = col[k]; g.fillRect((i * W) / 8, 0, W / 8, H * 0.1); });
  // text strip (v 0.75..0.875): the registration on the left half, a word on the right half
  g.fillStyle = L.base;
  g.fillRect(0, H * 0.125, W, H * 0.125);
  g.fillStyle = L.text;
  g.font = 'bold 50px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(L.reg, W * 0.25, H * 0.19);
  if (L.word) g.fillText(L.word, W * 0.75, H * 0.19);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Loft through stations [z, cy, halfWidth, halfTop, halfBottom, squareness]; uv from (z, angle). */
function loft(st, N = 22, uvLivery = true) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i < st.length; i++) {
    const [z, cy, hw, ht, hb, n] = st[i];
    for (let j = 0; j <= N; j++) {
      const a = (j / N) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const x = hw * Math.sign(ca) * Math.abs(ca) ** (2 / n);
      const y = cy + (sa >= 0 ? ht : hb) * Math.sign(sa) * Math.abs(sa) ** (2 / n);
      pos.push(x, y, z);
      if (uvLivery) uv.push((z + 2.74) / 9.14, (0.75 * a) / (Math.PI * 2));
      else uv.push(swU(0), SWV);
    }
  }
  const R = N + 1;
  for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < N; j++) {
    const a = i * R + j, b = a + 1, c = a + R, d = c + 1;
    idx.push(a, b, c, b, d, c); // outward-facing (ring angle runs anticlockwise seen from +z)
  }
  // caps
  const capAt = (i, flip) => {
    const [z, cy] = st[i];
    const ci = pos.length / 3;
    pos.push(0, cy, z);
    uv.push(uv[i * R * 2], uv[i * R * 2 + 1]);
    for (let j = 0; j < N; j++) { const a = i * R + j; if (flip) idx.push(ci, a, a + 1); else idx.push(ci, a + 1, a); }
  };
  capAt(0, false);
  capAt(st.length - 1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

/** Every uv of a geometry onto one swatch. */
function sw(g, i) {
  g = g.index ? g.toNonIndexed() : g;
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count, a = new Float32Array(n * 2);
  for (let k = 0; k < n; k++) { a[k * 2] = swU(i); a[k * 2 + 1] = SWV; }
  g.setAttribute('uv', new THREE.BufferAttribute(a, 2));
  return g;
}

function tube(pts, r, i, seg = 24) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  return sw(new THREE.TubeGeometry(curve, seg, r, 6, false), i);
}

function extrudeZY(pts, depth, x, i) {
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  g.rotateY(-Math.PI / 2); // shape x -> world z, extrusion -> -x
  g.translate(x + depth / 2, 0, 0);
  g.deleteAttribute('uv');
  return sw(g, i);
}

/** A text quad on the side of the boom: uv into the text strip, readable from outside. */
function textQuad(side, z0, z1, y0, y1, x, slot) {
  const u0 = slot * 0.5 + 0.02, u1 = slot * 0.5 + 0.48, v0 = 0.76, v1 = 0.865;
  // left side (normal -x): viewer's right is +z; right side (normal +x): viewer's right is -z
  const P = side < 0
    ? [[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]]
    : [[x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1]];
  const UV = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  const pos = [], uv = [];
  for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...P[k]); uv.push(...UV[k]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function discTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grd.addColorStop(0, 'rgba(40,42,46,0.0)');
  grd.addColorStop(0.12, 'rgba(40,42,46,0.55)');
  grd.addColorStop(0.85, 'rgba(40,42,46,0.75)');
  grd.addColorStop(0.97, 'rgba(70,72,76,0.9)');
  grd.addColorStop(1, 'rgba(70,72,76,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function geometries() {
  const F = [], GL = [];
  // fuselage: cabin, rear fuselage, tail boom
  F.push(loft([
    [-2.74, 1.02, 0.02, 0.02, 0.02, 2],
    [-2.66, 1.04, 0.30, 0.34, 0.30, 2.2],
    [-2.48, 1.10, 0.50, 0.55, 0.45, 2.4],
    [-2.20, 1.17, 0.60, 0.68, 0.55, 2.6],
    [-1.80, 1.22, 0.645, 0.74, 0.60, 2.9],
    [-1.20, 1.25, 0.65, 0.74, 0.63, 3.2],
    [-0.30, 1.27, 0.65, 0.72, 0.65, 3.2],
    [0.55, 1.30, 0.62, 0.70, 0.62, 3.0],
    [1.10, 1.38, 0.52, 0.62, 0.50, 2.8],
    [1.65, 1.48, 0.36, 0.42, 0.30, 2.4],
    [2.10, 1.55, 0.24, 0.27, 0.22, 2.0],
    [4.00, 1.58, 0.18, 0.20, 0.17, 2.0],
    [6.10, 1.62, 0.12, 0.13, 0.11, 2.0],
    [6.40, 1.63, 0.07, 0.08, 0.07, 2.0],
  ]));
  // engine cowling and transmission fairing on the roof
  F.push(loft([
    [-0.62, 2.0, 0.04, 0.04, 0.04, 2],
    [-0.45, 2.04, 0.36, 0.2, 0.12, 3],
    [0.35, 2.12, 0.44, 0.26, 0.16, 3.2],
    [1.30, 2.10, 0.40, 0.22, 0.2, 3],
    [1.85, 2.02, 0.22, 0.12, 0.12, 2.5],
    [1.98, 2.0, 0.04, 0.04, 0.04, 2],
  ], 16, false));
  // mast
  F.push(sw(new THREE.CylinderGeometry(0.09, 0.11, 0.6, 10).translate(0, 2.58, 0), 3));
  // exhaust stacks
  for (const s of [-1, 1]) F.push(sw(new THREE.CylinderGeometry(0.075, 0.085, 0.22, 10).rotateX(0.5).translate(s * 0.2, 2.3, 1.6), 4));
  // fins and stabiliser
  F.push(extrudeZY([[5.5, 1.68], [6.25, 1.68], [6.62, 2.45], [6.32, 2.48]], 0.05, 0, 0));
  F.push(extrudeZY([[5.85, 1.55], [6.3, 1.55], [6.42, 1.05], [6.22, 1.0]], 0.05, 0, 0));
  F.push(sw(new THREE.BoxGeometry(1.97, 0.05, 0.42).translate(0, 1.6, 4.55), 0));
  // tail skid
  F.push(tube([[0, 1.1, 6.2], [0, 0.98, 6.45], [0, 0.95, 6.6]], 0.02, 2, 6));
  // skids and cross tubes
  for (const s of [-1, 1]) F.push(tube([[s * 0.96, 0.32, -1.98], [s * 0.96, 0.16, -1.8], [s * 0.96, 0.05, -1.55], [s * 0.96, 0.04, -1.15], [s * 0.96, 0.04, 1.15], [s * 0.96, 0.06, 1.38]], 0.04, 2, 28));
  for (const z of [-0.95, 0.8]) F.push(tube([[-0.96, 0.04, z], [-0.88, 0.4, z], [-0.55, 0.63, z], [0.55, 0.63, z], [0.88, 0.4, z], [0.96, 0.04, z]], 0.045, 2, 20));
  // registration on the boom (and a word on the rear cabin for the security scheme)
  for (const s of [-1, 1]) F.push(textQuad(s, 2.55, 4.15, 1.5, 1.7, s * 0.218, 0));
  const WORD = [];
  for (const s of [-1, 1]) WORD.push(textQuad(s, -0.25, 1.0, 0.86, 1.1, s * 0.645, 1));
  // glazing: windscreen and chin windows as a lofted shell just outside the cabin, plus door windows
  const shell = (st, a0, a1, N = 18) => {
    const pos = [], idx = [];
    for (let i = 0; i < st.length; i++) {
      const [z, cy, hw, ht, hb, n] = st[i];
      for (let j = 0; j <= N; j++) {
        const a = a0 + ((a1 - a0) * j) / N, ca = Math.cos(a), sa = Math.sin(a);
        pos.push(hw * Math.sign(ca) * Math.abs(ca) ** (2 / n), cy + (sa >= 0 ? ht : hb) * Math.sign(sa) * Math.abs(sa) ** (2 / n), z);
      }
    }
    for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j; idx.push(a, a + 1, a + N + 1, a + 1, a + N + 2, a + N + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return sw(g.toNonIndexed(), 4);
  };
  const e = 1.012;
  const front = [
    [-2.71, 1.04, 0.30 * e, 0.34 * e, 0.30 * e, 2.2],
    [-2.48, 1.10, 0.50 * e, 0.55 * e, 0.45 * e, 2.4],
    [-2.20, 1.17, 0.60 * e, 0.68 * e, 0.55 * e, 2.6],
    [-1.80, 1.22, 0.645 * e, 0.74 * e, 0.60 * e, 2.9],
    [-1.52, 1.235, 0.648 * e, 0.742 * e, 0.62 * e, 3.0],
  ];
  GL.push(shell(front, -0.08 * Math.PI, 1.08 * Math.PI, 24));
  GL.push(shell(front.slice(0, 3), 1.08 * Math.PI, 1.3 * Math.PI, 6));
  GL.push(shell(front.slice(0, 3), 1.7 * Math.PI, 1.92 * Math.PI, 6));
  const side = (z0, z1, a0, a1) => GL.push(shell([[z0, 1.25, 0.65 * e, 0.74 * e, 0.63 * e, 3.2], [z1, 1.27, 0.65 * e, 0.72 * e, 0.65 * e, 3.2]], a0, a1, 6));
  side(-1.4, -0.44, 0.03, 0.35 * Math.PI); side(-1.4, -0.44, 0.65 * Math.PI, 0.97 * Math.PI);
  side(-0.28, 0.48, 0.03, 0.32 * Math.PI); side(-0.28, 0.48, 0.68 * Math.PI, 0.97 * Math.PI);

  // main rotor: hub, two blades (0.33 m chord, rectangular, ~1.5 deg droop at rest), pitch horns
  const MR = [];
  MR.push(sw(new THREE.BoxGeometry(0.6, 0.12, 0.22), 3));
  MR.push(sw(new THREE.CylinderGeometry(0.12, 0.12, 0.16, 10), 3));
  for (const s of [-1, 1]) {
    const b = new THREE.BoxGeometry(4.83, 0.035, 0.33);
    b.translate(s * (0.25 + 4.83 / 2), 0, 0);
    b.rotateZ(s * -0.026);
    MR.push(sw(b, 6));
    const tip = new THREE.BoxGeometry(0.25, 0.037, 0.335).translate(s * 4.95, -s * s * 0.12, 0);
    MR.push(sw(tip, 1));
  }
  // tail rotor (axis along x): hub and two blades
  const TR = [sw(new THREE.CylinderGeometry(0.06, 0.06, 0.14, 8).rotateZ(Math.PI / 2), 3)];
  for (const s of [-1, 1]) TR.push(sw(new THREE.BoxGeometry(0.02, 0.75, 0.12).translate(0, s * 0.45, 0), 6), sw(new THREE.BoxGeometry(0.022, 0.12, 0.122).translate(0, s * 0.77, 0), 1));
  // blur discs: main (horizontal) and tail (vertical, facing x)
  const d1 = new THREE.RingGeometry(0.3, 5.08, 48, 1).rotateX(-Math.PI / 2).translate(0, 2.9, 0);
  const d2 = new THREE.CircleGeometry(0.825, 24).rotateY(Math.PI / 2).translate(-0.3, 1.62, 5.95);
  const disc = mergeGeometries([d1.toNonIndexed(), d2.toNonIndexed()]);
  // nav lights: red port and green starboard on the stabiliser tips, white tail, red beacon on the
  // cowling, white strobe on top of the fin
  const L = [];
  const lamp = (x, y, z, r) => { const g = new THREE.SphereGeometry(r, 8, 6).translate(x, y, z).toNonIndexed(); g.deleteAttribute('uv'); L.push(g); return g.attributes.position.count; };
  const counts = [lamp(-1.0, 1.6, 4.55, 0.055), lamp(1.0, 1.6, 4.55, 0.055), lamp(0, 1.64, 6.47, 0.05), lamp(0, 2.4, 0.55, 0.07), lamp(0, 2.5, 6.36, 0.05)];
  const lights = mergeGeometries(L);
  const ranges = [];
  let at = 0;
  for (const n of counts) { ranges.push([at, at + n]); at += n; }
  lights.setAttribute('color', new THREE.BufferAttribute(new Float32Array(at * 3), 3));
  return {
    body: mergeGeometries(F.map((g) => (g.index ? g.toNonIndexed() : g)).map(strip)),
    word: mergeGeometries(WORD.map(strip)),
    glass: mergeGeometries(GL.map(strip)),
    rotor: mergeGeometries(MR.map(strip)),
    tail: mergeGeometries(TR.map(strip)),
    disc,
    lights,
    lightRanges: ranges,
  };
}
// keep only position / normal / uv so everything merges
function strip(g) {
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

let BASE = null;
function shared(livery) {
  BASE ||= geometries();
  if (!CACHE.has(livery)) {
    const L = LIVERIES[livery] || LIVERIES.civil;
    const map = HAS_DOM ? atlas(L) : null;
    const mat = new THREE.MeshStandardMaterial({ map, color: map ? 0xffffff : L.base, roughness: 0.42, metalness: 0.12 });
    const body = L.word ? mergeGeometries([BASE.body, BASE.word]) : BASE.body;
    CACHE.set(livery, { mat, body });
  }
  return { ...BASE, ...CACHE.get(livery) };
}
const MAT = {};
function glassMat() {
  MAT.glass ||= new THREE.MeshStandardMaterial({ color: 0x8fa6b8, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.4, depthWrite: false });
  MAT.lights ||= new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  if (HAS_DOM) MAT.discMap ||= discTexture();
  return MAT;
}

/** Build one helicopter. opts: { livery: 'civil' | 'security' }. */
export function buildHeliModel(opts = {}) {
  const S = shared(opts.livery || 'civil');
  const M = glassMat();
  const root = new THREE.Group();
  const body = new THREE.Mesh(S.body, S.mat);
  body.castShadow = true;
  body.receiveShadow = true;
  const glass = new THREE.Mesh(S.glass, M.glass);
  const rotor = new THREE.Mesh(S.rotor, S.mat);
  rotor.position.set(0, 2.88, 0);
  rotor.castShadow = true;
  const tailRotor = new THREE.Mesh(S.tail, S.mat);
  tailRotor.position.set(-0.26, 1.62, 5.95);
  const discMat = new THREE.MeshBasicMaterial({ map: M.discMap || null, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const disc = new THREE.Mesh(S.disc, discMat);
  disc.visible = false;
  // lights: own colour buffer per aircraft (they blink independently)
  const lg = S.lights.clone();
  lg.setAttribute('color', S.lights.attributes.color.clone());
  const lights = new THREE.Mesh(lg, M.lights);
  // the lawns and paths are drawn 4-12 cm above y = 0 and pulled forward with polygon offsets (world/ground.js): sit the skids on top
  const lift = new THREE.Group();
  lift.position.y = 0.25;
  lift.add(body, glass, rotor, tailRotor, disc, lights);
  root.add(lift);
  const col = lg.attributes.color;
  const base = [[1, 0.06, 0.04], [0.1, 1, 0.25], [1, 1, 0.95], [1, 0.05, 0.03], [1, 1, 1]];
  let key = '';
  const setLights = (on, beacon, strobe, night) => {
    const k = `${on}${beacon}${strobe}${night > 0.3}`;
    if (k === key) return;
    key = k;
    const glow = 1 + (night > 0.3 ? 1.5 : 0);
    S.lightRanges.forEach(([a, b], i) => {
      const lit = on && (i < 3 || (i === 3 ? beacon : strobe));
      const c = base[i], f = lit ? glow : 0.12;
      for (let v = a; v < b; v++) col.setXYZ(v, lit ? c[0] * f : 0.15, lit ? c[1] * f : 0.15, lit ? c[2] * f : 0.16);
    });
    col.needsUpdate = true;
  };
  setLights(false, false, false, 0);
  return {
    root, body, glassMesh: glass, rotor, tailRotor, disc, lights, setLights,
    mat: S.mat,
    seat: new THREE.Vector3(0.2, 1.5, -1.35), // pilot in the right seat (Bell practice); hip point, incl. the lift
    doorLocal: new THREE.Vector3(1.15, 0, -1.2),
    engineLocal: new THREE.Vector3(0, 2.25, 1.2),
    searchLocal: new THREE.Vector3(0, 0.55, -2.2),
    headZ: -2.7, tailZ: 6.4,
    shadow: [body, rotor],
    glass: [], bumpers: [], wheels: [], deform: [],
  };
}
