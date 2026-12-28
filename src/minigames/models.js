// Procedural props for the minigames, built on first play and shared between sessions:
// cricket bat, ball, stumps and bails, crease lines and boundary rope; football goal and ball;
// basketball hoop, backboard and ball. Real dimensions from the laws of each sport (cited below).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const mats = {};
function mat(key, make) { return (mats[key] ||= make()); }
const std = (color, rough = 0.6, metal = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });

/**
 * Cricket bat (MCC Law 5 / Appendix B: at most 38 in (965 mm) long, blade 4.25 in (108 mm) wide,
 * 2.64 in (67 mm) deep, edges 1.56 in (40 mm)). Willow blade, cane handle with a rubber grip.
 * Built with the handle at the origin and the blade running along +z, so a hand socket (+z forward)
 * holds it like a raised bat; the face of the blade looks along -y.
 */
export function cricketBat() {
  const willow = mat('willow', () => std(0xe2c58e, 0.55));
  const grip = mat('grip', () => std(0x1b2b45, 0.8));
  const sticker = mat('batSticker', () => std(0x8c1c1c, 0.5));
  const g = new THREE.Group();
  // handle: 0.29 m, grip from just above the hand
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.017, 0.3, 10).rotateX(Math.PI / 2).translate(0, 0, 0.02), grip);
  g.add(handle);
  // blade: 0.56 m, a shallow D section approximated by a box with a raised spine behind
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.108, 0.04, 0.56).translate(0, 0, 0.45), willow);
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.42).translate(0, 0.03, 0.47), willow);
  const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.05).translate(0, 0.01, 0.17), willow);
  const logo = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.002, 0.12).translate(0, -0.021, 0.3), sticker);
  g.add(blade, spine, shoulder, logo);
  for (const m of g.children) m.castShadow = true;
  g.userData.id = 'cricket-bat';
  return g;
}

/** Cricket ball (Law 4: 155.9-163 g, 224-229 mm circumference): red leather with a raised cream seam. */
export function cricketBall(white = false) {
  const leather = mat(white ? 'ballW' : 'ballR', () => std(white ? 0xf2efe6 : 0xa01812, 0.42, 0, { emissive: white ? 0x222222 : 0x2a0402 }));
  const seam = mat('seam', () => std(0xe8dcc0, 0.6));
  const g = new THREE.Group();
  const s = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 10), leather);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0362, 0.0025, 4, 24), seam);
  s.castShadow = true;
  g.add(s, ring);
  return g;
}

/** One set of stumps with bails: three 28 in stumps, 9 in across (Law 8). Returns {group, stumps[], bails[]}. */
export function stumpSet() {
  const wood = mat('stump', () => std(0xefe6cf, 0.5));
  const g = new THREE.Group();
  const stumps = [], bails = [];
  for (const x of [-0.0953, 0, 0.0953]) {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.711, 8).translate(0, 0.711 / 2, 0), wood);
    s.position.x = x;
    s.castShadow = true;
    g.add(s);
    stumps.push(s);
  }
  for (const x of [-0.0476, 0.0476]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.11, 6).rotateZ(Math.PI / 2), wood);
    b.position.set(x, 0.716, 0);
    g.add(b);
    bails.push(b);
  }
  return { group: g, stumps, bails };
}

/** White crease lines on the strip (Law 7), centred on the pitch origin with the strip along z. */
export function creases(half = 10.06, y = 0.096) {
  const geos = [];
  const line = (x0, z0, x1, z1, w = 0.05) => {
    const L = Math.hypot(x1 - x0, z1 - z0);
    const g = new THREE.PlaneGeometry(x0 === x1 ? w : L, x0 === x1 ? L : w).rotateX(-Math.PI / 2);
    g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
    geos.push(g);
  };
  for (const s of [-1, 1]) {
    const zs = s * half, zp = s * (half - 1.22);
    line(-1.32, zs, 1.32, zs); // bowling crease, 8 ft 8 in
    line(-1.83, zp, 1.83, zp); // popping crease, at least 6 ft each side of middle
    for (const x of [-1.32, 1.32]) line(x, zs + s * 0.6, x, zp); // return creases
    for (const x of [-0.89, 0.89]) line(x, zp, x, zp - s * 0.8, 0.04); // wide guidelines
  }
  const m = new THREE.Mesh(mergeGeometries(geos), mat('crease', () => new THREE.MeshBasicMaterial({ color: 0xf4f2ea, polygonOffset: true, polygonOffsetFactor: -2 })));
  m.receiveShadow = false;
  return m;
}

/** Boundary rope: a thin tube along a closed ring of [x, z] points (world coords) plus small advertising boards. */
export function boundaryRope(ring) {
  const pts = ring.map(([x, z]) => new THREE.Vector3(x, 0.05, z));
  const curve = new THREE.CatmullRomCurve3(pts, true);
  const tube = new THREE.TubeGeometry(curve, Math.max(64, ring.length * 4), 0.05, 5, true);
  const m = new THREE.Mesh(tube, mat('rope', () => std(0xf2f0e8, 0.6)));
  return m;
}

/** Sight screens (white boards behind each end, so the batsman can see the ball). */
export function sightScreens(half) {
  const g = new THREE.Group();
  const white = mat('sight', () => std(0xf3f3ee, 0.7));
  const frame = mat('sightFrame', () => std(0x444444, 0.6, 0.4));
  for (const s of [-1, 1]) {
    const board = new THREE.Mesh(new THREE.BoxGeometry(9, 3.2, 0.12).translate(0, 2.1, 0), white);
    const legs = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.5, 0.25).translate(0, 0.25, 0), frame);
    board.position.z = legs.position.z = s * (half + 52);
    board.castShadow = true;
    g.add(board, legs);
  }
  return g;
}

/** Football goal (IFAB Law 1: 7.32 m between the posts, crossbar 2.44 m, posts 12 cm). Frame at local z = 0, net behind (+z). */
export function footballGoal() {
  const white = mat('post', () => std(0xf6f6f2, 0.35, 0.2));
  const netM = mat('net', () => new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, side: THREE.DoubleSide, alphaMap: netTexture(), roughness: 0.9, depthWrite: false }));
  const g = new THREE.Group();
  const W = 7.32, Hh = 2.44, r = 0.06, D = 2.0;
  const post = (x) => new THREE.CylinderGeometry(r, r, Hh, 10).translate(x, Hh / 2, 0);
  const bar = new THREE.CylinderGeometry(r, r, W + 2 * r, 10).rotateZ(Math.PI / 2).translate(0, Hh, 0);
  const back = [new THREE.CylinderGeometry(0.03, 0.03, D, 6).rotateX(Math.PI / 2).translate(-W / 2, 0.02, D / 2), new THREE.CylinderGeometry(0.03, 0.03, D, 6).rotateX(Math.PI / 2).translate(W / 2, 0.02, D / 2)];
  const frame = new THREE.Mesh(mergeGeometries([post(-W / 2 - r), post(W / 2 + r), bar, ...back]), white);
  frame.castShadow = true;
  g.add(frame);
  // net: back, roof and sides
  const ng = [];
  const back2 = new THREE.PlaneGeometry(W, Hh, 1, 1).translate(0, Hh / 2, D);
  const roofPts = new THREE.PlaneGeometry(W, Math.hypot(D, 0.6), 1, 1).rotateX(-Math.PI / 2 + Math.atan2(0.6, D)).translate(0, Hh - 0.3, D / 2);
  const side = (x) => {
    const s = new THREE.BufferGeometry();
    const v = [x, 0, 0, x, 0, D, x, Hh, D, x, 0, 0, x, Hh, D, x, Hh, 0];
    s.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    s.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, D, 0, D, Hh, 0, 0, D, Hh, 0, Hh].map((a) => a / 2), 2));
    s.computeVertexNormals();
    return s;
  };
  back2.attributes.uv.array.forEach((_, i, a) => { a[i] *= i % 2 ? Hh / 2 : W / 2; });
  roofPts.attributes.uv.array.forEach((_, i, a) => { a[i] *= i % 2 ? 1 : W / 2; });
  ng.push(back2.toNonIndexed(), roofPts.toNonIndexed(), side(-W / 2), side(W / 2));
  for (const x of ng) { if (!x.attributes.normal) x.computeVertexNormals(); }
  const net = new THREE.Mesh(mergeGeometries(ng.map((x) => { x.deleteAttribute('normal'); x.computeVertexNormals(); return x; })), netM);
  g.add(net);
  g.userData.net = net;
  return g;
}

let NET_TEX = null;
function netTexture() {
  if (NET_TEX) return NET_TEX;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#000';
  x.fillRect(0, 0, 64, 64);
  x.strokeStyle = '#fff';
  x.lineWidth = 3;
  x.beginPath();
  for (let i = 0; i <= 64; i += 16) { x.moveTo(i, 0); x.lineTo(i, 64); x.moveTo(0, i); x.lineTo(64, i); }
  x.stroke();
  NET_TEX = new THREE.CanvasTexture(c);
  NET_TEX.wrapS = NET_TEX.wrapT = THREE.RepeatWrapping;
  NET_TEX.repeat.set(6, 6);
  return NET_TEX;
}

/** Size 5 football: white with dark patches (a canvas texture on a sphere). */
export function football() {
  const m = mat('football', () => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = '#f4f4f0';
    x.fillRect(0, 0, 256, 128);
    x.fillStyle = '#1b1b1d';
    for (let i = 0; i < 12; i++) {
      const px = (i % 6) * 43 + (i > 5 ? 21 : 0), py = i > 5 ? 90 : 36;
      x.beginPath();
      for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; x.lineTo(px + Math.cos(a) * 11, py + Math.sin(a) * 11); }
      x.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 });
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(0.11, 18, 12), m);
  s.castShadow = true;
  return s;
}

/**
 * Basketball goal (FIBA Official Basketball Rules, Art. 3 and Equipment): backboard 1.80 x 1.05 m,
 * ring 3.05 m high, inner diameter 450-459 mm, ring front 151 mm from the board, pole padded and
 * set back. Local frame: board face at z = 0 facing +z, ring centre at (0, 3.05, 0.151 + 0.2286).
 */
export function hoop() {
  const g = new THREE.Group();
  const boardM = mat('board', () => new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, roughness: 0.1, metalness: 0.1, depthWrite: false }));
  const frameM = mat('boardFrame', () => std(0x22262c, 0.5, 0.5));
  const ringM = mat('ring', () => std(0xe0521f, 0.4, 0.6));
  const lineM = mat('boardLine', () => new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.05, 0.03).translate(0, 2.9 + 0.525, -0.015), boardM);
  g.add(board);
  // frame edges and the target rectangle (0.59 x 0.45 m)
  const edges = [];
  const bar = (w, h, x, y) => edges.push(new THREE.BoxGeometry(w, h, 0.035).translate(x, y, -0.015));
  bar(1.8, 0.04, 0, 2.9); bar(1.8, 0.04, 0, 3.95); bar(0.04, 1.05, -0.9, 3.425); bar(0.04, 1.05, 0.9, 3.425);
  g.add(new THREE.Mesh(mergeGeometries(edges), frameM));
  const tr = [];
  const tbar = (w, h, x, y) => tr.push(new THREE.PlaneGeometry(w, h).translate(x, y, 0.002));
  tbar(0.59, 0.05, 0, 3.05 + 0.45); tbar(0.59, 0.05, 0, 3.075); tbar(0.05, 0.45, -0.27, 3.27); tbar(0.05, 0.45, 0.27, 3.27);
  g.add(new THREE.Mesh(mergeGeometries(tr), lineM));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2286, 0.01, 6, 28).rotateX(Math.PI / 2).translate(0, 3.05, 0.151 + 0.2286), ringM);
  const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.16).translate(0, 3.03, 0.08), ringM);
  g.add(ring, bracket);
  // net: a tapered open cylinder with a diamond alpha texture
  const netG = new THREE.CylinderGeometry(0.2286, 0.15, 0.42, 16, 1, true).translate(0, 3.05 - 0.21, 0.151 + 0.2286);
  const net = new THREE.Mesh(netG, mat('hoopNet', () => new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, alphaMap: netTexture(), side: THREE.DoubleSide, depthWrite: false, roughness: 0.9 })));
  g.add(net);
  g.userData.net = net;
  // pole and arm, padded, 1.2 m behind the board
  const pole = new THREE.Mesh(mergeGeometries([new THREE.BoxGeometry(0.2, 3.6, 0.2).translate(0, 1.8, -1.3), new THREE.BoxGeometry(0.14, 0.14, 1.3).translate(0, 3.4, -0.65)]), frameM);
  pole.castShadow = true;
  g.add(pole);
  return g;
}

/** Size 7 basketball: orange with black ribs. */
export function basketball() {
  const m = mat('bball', () => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = '#d0601f';
    x.fillRect(0, 0, 256, 128);
    x.strokeStyle = '#1a1a1a';
    x.lineWidth = 3;
    x.beginPath();
    x.moveTo(0, 64); x.lineTo(256, 64);
    for (const px of [0, 64, 128, 192, 256]) { x.moveTo(px, 0); x.lineTo(px, 128); }
    x.stroke();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.75 });
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(0.12, 18, 12), m);
  s.castShadow = true;
  return s;
}

/** A flat ground marker (ring) used for aiming: target spot on the pitch, shot direction. */
export function ringMarker(color = 0xf0c25a, r = 0.35) {
  const m = new THREE.Mesh(new THREE.RingGeometry(r * 0.7, r, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }));
  m.renderOrder = 2;
  return m;
}

/** A flat arrow on the ground pointing along -z (rotate.y to aim). */
export function arrowMarker(color = 0xffffff, len = 6) {
  const s = new THREE.Shape();
  s.moveTo(-0.12, 0); s.lineTo(0.12, 0); s.lineTo(0.12, -len + 0.8); s.lineTo(0.4, -len + 0.8); s.lineTo(0, -len); s.lineTo(-0.4, -len + 0.8); s.lineTo(-0.12, -len + 0.8);
  s.closePath();
  const g = new THREE.ShapeGeometry(s).rotateX(Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
  m.renderOrder = 2;
  return m;
}

/** GTA-style glowing cylinder marker where a minigame starts. */
export function startMarker(color = 0xf0c25a) {
  const g = new THREE.Group();
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 1.4, 28, 1, true).translate(0, 0.7, 0), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  const disc = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.1, 28).rotateX(-Math.PI / 2).translate(0, 0.05, 0), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false }));
  g.add(cyl, disc);
  return g;
}
