// Vehicle models at real dimensions. Cars are built in car-model.js (lofted bodies with projected lamps
// and grilles); this file builds the motorbikes, the rickshaw and the cart, and is the entry point
// (buildModel) for all of them. Materials, wheels and plates are shared from look.js.
//
// Vehicle-local frame: x right, y up, z back (forward is -z), ground at y = 0, origin midway between
// the axles. Pakistan drives on the left, so cars are right-hand drive: the driver sits at +x.
import * as THREE from 'three';

import { HAS_DOM, mats, paintMaterial, lampMaterials, plateMaterial, wheelObject, WHEELS, roundedBox, inCell, mergeParts, lampRect, lampChannel, LAMP_CH } from './look.js';
import { buildCar } from './car-model.js';

export { mats as vehicleMaterials };
const lightMats = lampMaterials;
void HAS_DOM;

// ----------------------------------------------------------------------------------- motorbikes
// Honda CD 70: backbone frame with the tank on top, horizontal single hanging below, chrome
// mudguards, exhaust and carrier, round chrome headlamp, long flat seat, spoked wheels.
// Yamaha YBR 125: diamond frame under a bigger angular tank, upright cylinder, black side panels,
// headlamp with a small cowl, black mudguards, upswept silencer, cast five-spoke wheels.
// Every part is one of three meshes (paint, atlas trim, chrome is an atlas cell) plus the steered front.
function buildBike(spec, opts) {
  const d = spec.dims, m = mats();
  const { wheelbase: WB } = d;
  const RF = spec.tyres.rF, RRr = spec.tyres.rR;
  // the CG 125 shares the YBR's diamond frame and upright cylinder but keeps the classic chrome kit
  const cg = spec.style === 'cg125';
  const ybr = spec.style === 'ybr' || cg;
  const ybrK = ybr && !cg;
  const root = new THREE.Group();
  const paint = paintMaterial(opts.color);
  const zF = -WB / 2, zR = WB / 2;
  const P = [], T = []; // paint, atlas
  const add = (g, cell) => T.push(inCell(g, cell));
  const tube = (pts, r, cell = 'gloss', seg = 14) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, 7), cell);
  const headY = ybr ? 0.93 : 0.88, rake = 0.47;
  const zHead = zF + (headY - RF) * Math.tan(rake);
  // frame
  if (ybr) {
    tube([[0, headY, zHead], [0, 0.86, zHead + 0.35], [0, 0.8, 0.25], [0, 0.78, zR - 0.12]], 0.022);
    tube([[0, headY - 0.05, zHead + 0.02], [0, 0.45, zHead + 0.25], [0, 0.26, -0.02], [0, 0.32, 0.22], [0, 0.78, 0.3]], 0.02);
  } else {
    tube([[0, headY, zHead], [0, 0.74, zHead + 0.28], [0, 0.66, 0.05], [0, 0.7, 0.35], [0, 0.73, zR - 0.12]], 0.028);
    tube([[0, 0.7, zHead + 0.2], [0, 0.42, -0.12], [0, 0.3, 0.05]], 0.022);
  }
  // swingarm, rear shocks (chrome springs on black bodies)
  for (const s of [-1, 1]) {
    tube([[s * 0.075, 0.34, 0.08], [s * 0.075, RRr, zR]], 0.016, 'gloss', 4);
    add(new THREE.CylinderGeometry(0.022, 0.022, 0.36, 8).translate(0, 0.18, 0).rotateX(0.35).translate(s * 0.1, RRr + 0.02, zR - 0.05), ybrK ? 'black' : 'chrome');
    add(new THREE.CylinderGeometry(0.028, 0.028, 0.16, 8).translate(0, 0.25, 0).rotateX(0.35).translate(s * 0.1, RRr + 0.02, zR - 0.05), ybrK ? 'caliper' : 'chrome');
  }
  // engine: crankcase, cylinder with fins, side covers
  const ecz = ybr ? -0.02 : -0.04;
  add(roundedBox(0.24, 0.2, 0.3, 0.06).translate(0, 0.3, ecz), ybr ? 'black' : 'hubcap');
  add(new THREE.CylinderGeometry(0.085, 0.085, 0.06, 14).rotateZ(Math.PI / 2).translate(0.13, 0.3, ecz + 0.02), 'alloy');
  add(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 14).rotateZ(Math.PI / 2).translate(-0.12, 0.28, ecz + 0.08), 'alloy');
  for (let i = 0; i < 5; i++) {
    const fin = new THREE.BoxGeometry(0.16, 0.012, 0.13);
    if (ybr) { fin.rotateX(-0.35); fin.translate(0, 0.44 + i * 0.03, ecz - 0.12 - i * 0.012); }
    else { fin.rotateX(1.25); fin.translate(0, 0.36 + i * 0.008, ecz - 0.18 - i * 0.03); }
    add(fin, 'alloy');
  }
  // exhaust: header from the cylinder, under the engine, silencer along the right
  if (ybr) {
    tube([[0.03, 0.42, ecz - 0.2], [0.08, 0.22, ecz - 0.1], [0.14, 0.24, 0.25], [0.15, 0.36, 0.42]], 0.022, 'chrome');
    add(new THREE.CylinderGeometry(0.05, 0.042, 0.42, 12).rotateX(Math.PI / 2 - 0.3).translate(0.16, 0.42, 0.6), 'gloss');
    add(new THREE.CylinderGeometry(0.044, 0.044, 0.02, 12).rotateX(Math.PI / 2 - 0.3).translate(0.16, 0.48, 0.81), 'chrome');
  } else {
    tube([[0.04, 0.38, ecz - 0.26], [0.1, 0.24, ecz - 0.12], [0.15, 0.25, 0.2]], 0.02, 'chrome');
    add(new THREE.CylinderGeometry(0.045, 0.04, 0.5, 12).rotateX(Math.PI / 2 - 0.06).translate(0.16, 0.27, 0.45), 'chrome');
  }
  // chain guard, footrests
  add(new THREE.BoxGeometry(0.02, 0.07, 0.5).rotateX(-0.08).translate(-0.1, 0.33, 0.33), 'gloss');
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.012, 0.012, 0.14, 6).rotateZ(Math.PI / 2).translate(s * 0.17, 0.27, 0.02), 'rubber');
  // tank, side covers, seat
  if (ybr) {
    const tank = new THREE.SphereGeometry(0.17, 16, 10);
    tank.scale(0.88, 0.68, 1.45);
    const p = tank.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < -0.02) p.setY(i, -0.02 + (p.getY(i) + 0.02) * 0.4); // flat underside
    tank.translate(0, 0.9, zHead + 0.42);
    P.push(tank.toNonIndexed());
    add(new THREE.BoxGeometry(0.21, 0.15, 0.24).translate(0, 0.66, 0.24), 'gloss');
    add(roundedBox(0.25, 0.08, 0.62, 0.06).translate(0, 0.84, 0.32), 'seatBlack');
  } else {
    const tank = new THREE.SphereGeometry(0.14, 16, 10);
    tank.scale(0.85, 0.62, 1.55);
    tank.translate(0, 0.79, zHead + 0.4);
    P.push(tank.toNonIndexed());
    P.push(new THREE.BoxGeometry(0.2, 0.15, 0.22).translate(0, 0.6, 0.18).toNonIndexed());
    add(roundedBox(0.24, 0.07, 0.68, 0.06).translate(0, 0.79, 0.32), 'seatBlack');
  }
  // rear mudguard and carrier
  const rg = new THREE.CylinderGeometry(RRr + 0.035, RRr + 0.035, ybr ? 0.11 : 0.1, 16, 1, true, -0.4, 1.9);
  rg.rotateZ(Math.PI / 2);
  rg.translate(0, RRr, zR);
  add(rg, ybrK ? 'gloss' : 'chrome');
  for (const s of [-1, 1]) tube([[s * 0.1, 0.8, 0.45], [s * 0.1, 0.81, zR + 0.05], [s * 0.04, 0.8, zR + 0.12]], 0.01, 'chrome', 6);
  add(new THREE.BoxGeometry(0.2, 0.012, 0.03).translate(0, 0.81, zR - 0.05), 'chrome');
  add(new THREE.BoxGeometry(0.2, 0.012, 0.03).translate(0, 0.81, zR + 0.05), 'chrome');

  const root2 = new THREE.Group();
  root.add(root2);
  const body = new THREE.Mesh(mergeParts(P), paint);
  body.castShadow = true;
  const trim = new THREE.Mesh(mergeParts(T), m.atlas);
  trim.castShadow = true;
  root2.add(body, trim);

  // front assembly about the steering axis (rake ~27 deg): top of the axis tilted back
  const steer = new THREE.Group();
  steer.position.set(0, headY, zHead);
  steer.rotation.x = rake;
  const steerInner = new THREE.Group();
  steer.add(steerInner);
  root.add(steer);
  const forkLen = (headY - RF) / Math.cos(rake);
  const F = [];
  const fadd = (g, cell) => F.push(inCell(g, cell));
  for (const s of [-1, 1]) {
    fadd(new THREE.CylinderGeometry(0.017, 0.017, forkLen * 0.6, 8).translate(s * 0.075, -forkLen * 0.3, 0), 'chrome');
    fadd(new THREE.CylinderGeometry(0.026, 0.024, forkLen * 0.5, 8).translate(s * 0.075, -forkLen * 0.72, 0), ybrK ? 'alloy' : 'chrome');
  }
  // handlebar with grips and mirrors
  const bar = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-0.33, 0.13, 0.1], [-0.18, 0.1, 0.04], [0, 0.08, 0.02], [0.18, 0.1, 0.04], [0.33, 0.13, 0.1]].map((p) => new THREE.Vector3(...p))), 16, 0.011, 6);
  fadd(bar, 'chrome');
  for (const s of [-1, 1]) {
    fadd(new THREE.CylinderGeometry(0.016, 0.016, 0.11, 8).rotateZ(Math.PI / 2).translate(s * 0.3, 0.125, 0.09), 'rubber');
    fadd(new THREE.CylinderGeometry(0.005, 0.005, 0.28, 4).rotateZ(-s * 0.35).translate(s * 0.24, 0.24, 0.05), 'chrome');
    fadd(new THREE.CylinderGeometry(0.05, 0.05, 0.015, 12).rotateX(Math.PI / 2).translate(s * 0.29, 0.37, 0.05), 'chrome');
  }
  // headlamp shell (chrome ring on the CD 70, black with a little cowl on the YBR), speedo
  const hl = new THREE.SphereGeometry(0.085, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  hl.rotateX(Math.PI / 2);
  hl.scale(1, 1, 1.1);
  hl.translate(0, -0.02, -0.08);
  fadd(hl, ybrK ? 'gloss' : 'chrome');
  if (ybrK) fadd(roundedBox(0.22, 0.2, 0.06, 0.05).rotateX(-0.3).translate(0, 0.06, -0.1), 'gloss');
  fadd(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 12).rotateX(-0.6).translate(0, 0.12, -0.02), 'gloss');
  // front mudguard
  const fgr = new THREE.CylinderGeometry(RF + 0.03, RF + 0.03, 0.09, 16, 1, true, -0.2, 1.7);
  fgr.rotateZ(Math.PI / 2);
  fgr.rotateX(-rake);
  fgr.translate(0, -forkLen, 0);
  fadd(fgr, ybrK ? 'gloss' : 'chrome');
  steerInner.add(new THREE.Mesh(mergeParts(F), m.atlas));
  const L2 = lightMats();
  const lensG = new THREE.CircleGeometry(0.075, 18);
  const [u0, v0, u1, v1] = lampRect('bikeH');
  const uv = lensG.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
  const lens = new THREE.Mesh(lensG, L2.head);
  lens.position.set(0, -0.02, -0.17);
  lens.rotation.y = Math.PI;
  steerInner.add(lens);
  const tg = roundedBox(0.13, 0.06, 0.05, 0.02);
  const [a0, b0, a1, b1] = lampRect('bikeT');
  const tuv = new Float32Array(tg.attributes.position.count * 2);
  for (let i = 0; i < tuv.length; i += 2) { tuv[i] = (a0 + a1) / 2; tuv[i + 1] = (b0 + b1) / 2; }
  tg.setAttribute('uv', new THREE.BufferAttribute(tuv, 2));
  const tail = new THREE.Mesh(lampChannel(tg, LAMP_CH.tail), L2.tail);
  tail.position.set(0, 0.74, zR + 0.13);
  root.add(tail);
  const pm = plateMaterial(opts.plate, { bike: true });
  const pr = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.086), pm);
  pr.position.set(0, 0.64, zR + 0.15);
  root.add(pr);

  // wheels: the front hangs off the steering assembly visually, but we drive it from the root so the
  // suspension and steer can be applied independently: front pivot steers about the raked axis
  const cast = ybrK ? { design: WHEELS.bikeCast } : { bike: true };
  const wF = wheelObject(RF, spec.tyres.width, RF - (ybrK ? 0.075 : 0.06), cast);
  const wR = wheelObject(RRr, spec.tyres.width * 1.1, RRr - (ybrK ? 0.085 : 0.06), cast);
  wF.pivot.position.set(0, RF, zF);
  wR.pivot.position.set(0, RRr, zR);
  root.add(wF.pivot, wR.pivot);

  const hull = [];
  for (const [y, z, w] of [[0.25, zF - 0.1, 0.12], [0.9, zF + 0.2, 0.32], [0.25, zR + 0.15, 0.12], [0.85, zR + 0.05, 0.2], [0.2, 0, 0.22], [0.9, 0, 0.3]]) {
    hull.push(-w, y, z, w, y, z);
  }
  return {
    root, body, paint, glass: [], door: null, wheels: [wF, wR], head: lens, tail, lights: L2, bumpers: [], trim,
    steer, steerInner, rake, hull: new Float32Array(hull), deform: [],
    seat: new THREE.Vector3(0, ybr ? 0.86 : 0.84, ybr ? 0.22 : 0.26),
    doorLocal: new THREE.Vector3(-0.7, 0, 0.1), // bikes are mounted from the left
    shadow: [body, trim], tailZ: zR, headZ: zF,
  };
}

// ------------------------------------------------------------------------------------ lofts
/**
 * A small loft for the rickshaw and cart bodies: rows of { z, hw, y0, y1, r } (half-width, bottom,
 * top, corner radius), each a rounded rectangle section; ends capped. Returns a geometry with UVs on
 * the paint spot of the detail map convention (u = 0.6, v = 0.135 is plain paint for any material).
 */
function boxLoft(rows, seg = 3) {
  const pos = [], idx = [];
  const ring = (r) => {
    const pts = [];
    const { hw, y0, y1 } = r, rad = Math.min(r.r ?? 0.06, (y1 - y0) / 2 - 0.001, hw - 0.001);
    const arc = (cx, cy, a0) => { for (let k = 0; k <= seg; k++) { const a = a0 + (k / seg) * (Math.PI / 2); pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]); } };
    arc(hw - rad, y0 + rad, -Math.PI / 2);
    arc(hw - rad, y1 - rad, 0);
    arc(-hw + rad, y1 - rad, Math.PI / 2);
    arc(-hw + rad, y0 + rad, Math.PI);
    return pts;
  };
  const rings = rows.map(ring);
  const n = rings[0].length;
  rows.forEach((r, i) => { for (const [x, y] of rings[i]) pos.push(x, y, r.z); });
  for (let i = 0; i < rows.length - 1; i++) for (let k = 0; k < n; k++) {
    const a = i * n + k, b = i * n + ((k + 1) % n), c = (i + 1) * n + k, d = (i + 1) * n + ((k + 1) % n);
    idx.push(a, c, b, b, c, d);
  }
  for (const [i, front] of [[0, true], [rows.length - 1, false]]) {
    const base = pos.length / 3;
    let cy = 0;
    for (const [, y] of rings[i]) cy += y / n;
    pos.push(0, cy, rows[i].z);
    for (let k = 0; k < n; k++) idx.push(...(front ? [base, i * n + k, i * n + ((k + 1) % n)] : [base, i * n + ((k + 1) % n), i * n + k]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const ng = g.toNonIndexed();
  ng.computeVertexNormals();
  return ng;
}

// -------------------------------------------------------------------------------- rickshaw
// The Lahore auto-rickshaw (Bajaj RE / Sazgar type): a narrow rounded front shield with one round
// headlamp over the front wheel, a small raked windscreen, a body that widens behind the driver into
// the passenger tub, a black canvas hood on posts, handlebar steering, chrome rear bar.
function buildRickshaw(spec, opts) {
  const d = spec.dims, m = mats();
  const { wheelbase: WB, width: W, height: H, length: L } = d;
  const RF = spec.tyres.rF, RRr = spec.tyres.rR;
  const zF = -WB / 2, zR = WB / 2, zFront = zF - d.overhangF, zBack = zFront + L;
  const cl = d.clearance;
  const root = new THREE.Group();
  const paint = paintMaterial(opts.color);
  paint.side = THREE.DoubleSide;
  const hw = W / 2;
  // body: front shield, cab sides, passenger tub, closed back
  const rows = [
    { z: zFront, hw: 0.3, y0: cl + 0.25, y1: 0.95, r: 0.12 },
    { z: zFront + 0.06, hw: 0.36, y0: cl + 0.16, y1: 1.02, r: 0.14 },
    { z: zFront + 0.25, hw: 0.42, y0: cl + 0.1, y1: 1.04, r: 0.14 },
    { z: zFront + 0.42, hw: 0.5, y0: cl + 0.06, y1: 0.98, r: 0.12 },
    { z: zFront + 0.55, hw: 0.56, y0: cl + 0.06, y1: 0.62, r: 0.1 },
    { z: zFront + 0.95, hw: hw - 0.02, y0: cl + 0.06, y1: 0.6, r: 0.1 },
    { z: zR - 0.55, hw: hw - 0.01, y0: cl + 0.06, y1: 0.66, r: 0.1 },
    { z: zR - 0.4, hw, y0: cl + 0.06, y1: 0.8, r: 0.1 },
    { z: zBack - 0.08, hw, y0: cl + 0.06, y1: 0.82, r: 0.1 },
    { z: zBack, hw: hw - 0.05, y0: cl + 0.1, y1: 0.8, r: 0.1 },
  ];
  const tub = boxLoft(rows);
  const P = [tub];
  // front mudguard over the front wheel
  const fm = new THREE.CylinderGeometry(RF + 0.04, RF + 0.04, 0.16, 14, 1, true, -0.6, 2.0);
  fm.rotateZ(Math.PI / 2);
  fm.translate(0, RF, zF);
  P.push(fm.toNonIndexed());
  const body = new THREE.Mesh(mergeParts(P.map((g) => inCell(g, 'white'))), paint);
  body.castShadow = true;
  root.add(body);
  // canvas hood: rounded section, from the windscreen header to past the back
  const T = [];
  const add = (g, cell) => T.push(inCell(g, cell));
  const hood = new THREE.Shape();
  hood.moveTo(-hw - 0.02, 0);
  hood.quadraticCurveTo(-hw - 0.02, 0.3, -hw * 0.55, 0.34);
  hood.lineTo(hw * 0.55, 0.34);
  hood.quadraticCurveTo(hw + 0.02, 0.3, hw + 0.02, 0);
  hood.lineTo(hw - 0.01, 0);
  hood.quadraticCurveTo(hw - 0.01, 0.27, hw * 0.55, 0.31);
  hood.lineTo(-hw * 0.55, 0.31);
  hood.quadraticCurveTo(-hw + 0.01, 0.27, -hw + 0.01, 0);
  const zh0 = zFront + 0.3, zh1 = zBack + 0.04;
  const hg = new THREE.ExtrudeGeometry(hood, { depth: zh1 - zh0, bevelEnabled: false, curveSegments: 8 });
  hg.translate(0, H - 0.34, zh0);
  add(hg, 'canvas');
  // windscreen frame and posts
  for (const s of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.018, 0.018, H - 0.34 - 0.95, 6).rotateX(-0.15).translate(s * 0.4, (H - 0.34 + 0.95) / 2, zFront + 0.36), 'gloss');
    add(new THREE.CylinderGeometry(0.02, 0.02, H - 0.34 - 0.62, 6).translate(s * (hw - 0.03), (H - 0.34 + 0.62) / 2, zR - 0.5), 'gloss');
    add(new THREE.CylinderGeometry(0.02, 0.02, H - 0.34 - 0.82, 6).translate(s * (hw - 0.03), (H - 0.34 + 0.82) / 2, zBack - 0.06), 'gloss');
    // grab rail along the passenger opening
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.6, 6).rotateX(Math.PI / 2).translate(s * (hw - 0.01), 0.95, zR - 0.15), 'chrome');
  }
  add(new THREE.BoxGeometry(0.86, 0.05, 0.05).translate(0, H - 0.36, zFront + 0.33), 'gloss');
  // seats: driver up front, passenger bench at the back (vinyl)
  add(roundedBox(0.44, 0.1, 0.36, 0.05).translate(0, cl + 0.62, zF + 0.55), 'seatBlack');
  add(roundedBox(0.4, 0.3, 0.08, 0.04).rotateX(-0.15).translate(0, cl + 0.84, zF + 0.75), 'seatBlack');
  add(roundedBox(W - 0.16, 0.13, 0.44, 0.05).translate(0, cl + 0.6, zR - 0.15), 'seatBlack');
  add(roundedBox(W - 0.16, 0.42, 0.09, 0.05).rotateX(-0.12).translate(0, cl + 0.92, zR + 0.12), 'seatBlack');
  // handlebar steering
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 6).rotateX(0.5).translate(0, 0.98, zFront + 0.5), 'gloss');
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-0.3, 1.12, zFront + 0.66], [-0.15, 1.1, zFront + 0.6], [0.15, 1.1, zFront + 0.6], [0.3, 1.12, zFront + 0.66]].map((p) => new THREE.Vector3(...p))), 10, 0.012, 6), 'chrome');
  // headlamp shell and indicators on the front shield, chrome rear bar
  add(new THREE.CylinderGeometry(0.09, 0.1, 0.07, 14).rotateX(Math.PI / 2).translate(0, 0.74, zFront - 0.0), 'chrome');
  for (const s of [-1, 1]) add(roundedBox(0.07, 0.04, 0.03, 0.01).translate(s * 0.22, 0.88, zFront + 0.02), 'amber');
  add(new THREE.CylinderGeometry(0.02, 0.02, W - 0.1, 8).rotateZ(Math.PI / 2).translate(0, cl + 0.18, zBack + 0.05), 'chrome');
  // engine underneath at the back
  add(roundedBox(0.4, 0.22, 0.4, 0.05).translate(0.1, cl + 0.12, zR - 0.1), 'engine');
  const trim = new THREE.Mesh(mergeParts(T), m.atlas);
  trim.castShadow = true;
  root.add(trim);
  const canopy = trim;
  // windscreen
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(0.78, H - 0.34 - 0.98), m.glass);
  ws.position.set(0, (H - 0.34 + 0.98) / 2, zFront + 0.36);
  ws.rotation.x = -0.15;
  ws.renderOrder = 1;
  root.add(ws);
  const L2 = lightMats();
  const hlg = new THREE.CircleGeometry(0.08, 16);
  inRectUV(hlg, lampRect('rickH'));
  const head = new THREE.Mesh(hlg, L2.head);
  head.position.set(0, 0.74, zFront - 0.037);
  head.rotation.y = Math.PI;
  const tl = [];
  for (const s of [-1, 1]) { const g = roundedBox(0.12, 0.09, 0.04, 0.02); g.translate(s * (hw - 0.14), cl + 0.5, zBack + 0.005); tl.push(g); }
  const tail = new THREE.Mesh(lampChannel(inRectUV(mergeParts(tl), lampRect('smallT'), true), LAMP_CH.tail), L2.tail);
  root.add(head, tail);
  const pm = plateMaterial(opts.plate);
  const pr = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.1), pm);
  pr.position.set(0, cl + 0.32, zBack + 0.004);
  root.add(pr);
  const wheels = [];
  for (const [x, z, R] of [[0, zF, RF], [-d.trackR / 2, zR, RRr], [d.trackR / 2, zR, RRr]]) {
    const w = wheelObject(R, spec.tyres.width, R - 0.1, { design: WHEELS.rickshaw });
    w.pivot.position.set(x, R, z);
    root.add(w.pivot);
    wheels.push(w);
  }
  const hull = [];
  for (const [x, y, z] of [[0.25, d.clearance + 0.05, zFront], [0.25, 1.15, zFront + 0.2], [hw, d.clearance + 0.05, zFront + 0.95], [hw, d.clearance + 0.05, zBack], [hw, H - 0.05, zBack - 0.05], [hw * 0.9, H, zFront + 0.5]]) hull.push(x, y, z, -x, y, z);
  return {
    root, body, paint, glass: [{ mesh: ws, kind: 'front', state: 0 }], door: null, wheels, head, tail, lights: L2, bumpers: [], trim,
    hull: new Float32Array(hull), deform: [],
    seat: new THREE.Vector3(0, d.clearance + 0.68, zF + 0.55),
    doorLocal: new THREE.Vector3(W / 2 + 0.5, 0, zF + 0.5), shadow: [body, canopy], tailZ: zBack, headZ: zFront,
  };
}

/** Map a geometry's UVs (or, with solid, its centre) into an atlas rectangle. */
function inRectUV(g, [u0, v0, u1, v1], solid = false) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    if (solid) uv.setXY(i, (u0 + u1) / 2, (v0 + v1) / 2);
    else uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
  }
  return g;
}

// ------------------------------------------------------------------------------------ cart
// Campus utility cart (Yamaha Drive2 / Club Car class): rounded front cowl with two lamps, low
// floorboard, body-coloured seat pod and rear body, beige bench, a moulded roof on four struts,
// a folding windscreen, small wheels with silver hub caps. Left-hand drive.
function buildCart(spec, opts) {
  const d = spec.dims, m = mats();
  const { wheelbase: WB, width: W, height: H, length: L } = d;
  const R = spec.tyres.rF;
  const zF = -WB / 2, zR = WB / 2, zFront = zF - d.overhangF, zBack = zFront + L;
  const cl = d.clearance;
  const root = new THREE.Group();
  const paint = paintMaterial(opts.color);
  const hw = W / 2;
  const P = [];
  // front cowl: nose up to the dash
  P.push(boxLoft([
    { z: zFront, hw: hw - 0.22, y0: cl + 0.18, y1: 0.5, r: 0.14 },
    { z: zFront + 0.05, hw: hw - 0.1, y0: cl + 0.1, y1: 0.6, r: 0.18 },
    { z: zFront + 0.2, hw: hw - 0.04, y0: cl + 0.08, y1: 0.7, r: 0.2 },
    { z: zF + 0.15, hw: hw - 0.03, y0: cl + 0.08, y1: 0.78, r: 0.16 },
    { z: zF + 0.32, hw: hw - 0.05, y0: cl + 0.08, y1: 0.86, r: 0.1 },
    { z: zF + 0.4, hw: hw - 0.07, y0: cl + 0.08, y1: 0.86, r: 0.04 },
  ], 4));
  // seat pod and rear body
  P.push(boxLoft([
    { z: zR - 0.7, hw: hw - 0.08, y0: cl + 0.08, y1: 0.58, r: 0.06 },
    { z: zR - 0.62, hw: hw - 0.04, y0: cl + 0.06, y1: 0.62, r: 0.08 },
    { z: zR + 0.1, hw: hw - 0.03, y0: cl + 0.06, y1: 0.62, r: 0.1 },
    { z: zBack - 0.1, hw: hw - 0.05, y0: cl + 0.1, y1: 0.58, r: 0.14 },
    { z: zBack, hw: hw - 0.12, y0: cl + 0.16, y1: 0.5, r: 0.12 },
  ], 4));
  // roof: thin moulded top
  P.push(roundedBox(W + 0.04, 0.06, L * 0.74, 0.12).translate(0, H - 0.03, (zFront + zBack) / 2 + 0.12));
  const body = new THREE.Mesh(mergeParts(P.map((g) => inCell(g, 'white'))), paint);
  body.castShadow = true;
  const T = [];
  const add = (g, cell) => T.push(inCell(g, cell));
  // floorboard, bench, backrest, struts, bag well, front bumper
  add(new THREE.BoxGeometry(W - 0.12, 0.04, zR - 0.7 - (zF + 0.4)).translate(0, cl + 0.12, (zR - 0.7 + zF + 0.4) / 2), 'rubber');
  add(roundedBox(W - 0.2, 0.12, 0.5, 0.05).translate(0, 0.68, zR - 0.32), 'beige');
  add(roundedBox(W - 0.2, 0.36, 0.08, 0.05).rotateX(-0.12).translate(0, 0.94, zR - 0.04), 'beige');
  for (const s of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.02, 0.02, H - 0.88, 6).rotateX(-0.22).translate(s * (hw - 0.07), (H + 0.86) / 2, zF + 0.5), 'gloss');
    add(new THREE.CylinderGeometry(0.022, 0.022, H - 0.62, 6).translate(s * (hw - 0.07), (H + 0.6) / 2, zR + 0.05), 'gloss');
    add(new THREE.CylinderGeometry(0.014, 0.014, 0.3, 6).rotateX(Math.PI / 2).translate(s * (hw - 0.07), 0.95, zR + 0.08), 'gloss');
  }
  add(roundedBox(W - 0.3, 0.05, 0.35, 0.04).translate(0, 0.66, zR + 0.32), 'black');
  add(roundedBox(W - 0.4, 0.06, 0.06, 0.03).translate(0, cl + 0.2, zFront - 0.03), 'black');
  // dashboard and steering column
  add(new THREE.BoxGeometry(W - 0.2, 0.06, 0.2).translate(0, 0.86, zF + 0.32), 'dash');
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.55, 6).rotateX(0.6).translate(-W * 0.22, cl + 0.85, zF + 0.5), 'gloss');
  const trim = new THREE.Mesh(mergeParts(T), m.atlas);
  root.add(body, trim);
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.16, H - 0.92), m.glass);
  ws.position.set(0, (H + 0.88) / 2, zF + 0.47);
  ws.rotation.x = -0.22;
  ws.renderOrder = 1;
  root.add(ws);
  const L2 = lightMats();
  const hl = [];
  for (const s of [-1, 1]) { const g = new THREE.CircleGeometry(0.06, 14); inRectUV(g, lampRect('cartH')); g.rotateY(Math.PI); g.translate(s * 0.33, 0.5, zFront + 0.035); hl.push(g); }
  const head = new THREE.Mesh(mergeParts(hl), L2.head);
  const tl = [];
  for (const s of [-1, 1]) { const g = roundedBox(0.1, 0.06, 0.03, 0.01); g.translate(s * (hw - 0.18), 0.42, zBack + 0.002); tl.push(g); }
  const tail = new THREE.Mesh(lampChannel(inRectUV(mergeParts(tl), lampRect('smallT'), true), LAMP_CH.tail), L2.tail);
  root.add(head, tail);
  const wheels = [];
  for (const [x, z] of [[-d.trackF / 2, zF], [d.trackF / 2, zF], [-d.trackR / 2, zR], [d.trackR / 2, zR]]) {
    const w = wheelObject(R, spec.tyres.width, 0.1, { design: WHEELS.cart });
    w.pivot.position.set(x, R, z);
    root.add(w.pivot);
    wheels.push(w);
  }
  const sw = new THREE.Group();
  sw.position.set(-W * 0.22, d.clearance + 1.02, zF + 0.62);
  sw.rotation.x = -0.95;
  sw.add(new THREE.Mesh(inCell(new THREE.TorusGeometry(0.16, 0.018, 6, 16), 'black'), m.atlas));
  root.add(sw);
  const hull = [];
  for (const [x, y, z] of [[W / 2 - 0.03, d.clearance + 0.1, zFront], [W / 2 - 0.03, d.clearance + 0.1, zBack], [W / 2 - 0.05, d.clearance + 0.75, zFront + 0.1], [W / 2 - 0.05, d.clearance + 0.75, zBack], [W / 2, H, zFront + 0.4], [W / 2, H, zBack - 0.2]]) hull.push(x, y, z, -x, y, z);
  return {
    root, body, paint, glass: [{ mesh: ws, kind: 'front', state: 0 }], door: null, wheels, head, tail, lights: L2, bumpers: [], trim, steeringWheel: sw,
    hull: new Float32Array(hull), deform: [],
    // golf carts are left-hand drive (US designs)
    seat: new THREE.Vector3(-W * 0.22, d.clearance + 0.74, zR - 0.35),
    doorLocal: new THREE.Vector3(-W / 2 - 0.5, 0, zR - 0.4), shadow: [body], tailZ: zBack, headZ: zFront,
  };
}

// ------------------------------------------------------------------------------------ bicycle
// The 28-inch roadster: black diamond frame with a double top tube look, upright swept-back bars,
// sprung leather saddle, full chain case, rear carrier, chrome mudguards, a bell, rod brakes, a front
// reflector and a rear one. Thin spoked wheels from the shared wheel builder. Cranks turn with the
// rear wheel (pedals: { group, ratio }).
function buildBicycle(spec, opts) {
  const d = spec.dims, m = mats();
  const WB = d.wheelbase, R = spec.tyres.rF;
  const root = new THREE.Group();
  const paint = paintMaterial(opts.color || '#121314', null, { metallic: false });
  const zF = -WB / 2, zR = WB / 2;
  const P = [], T = [];
  const V = (p) => new THREE.Vector3(...p);
  const tubeP = (a, b, r = 0.014) => { const c = new THREE.LineCurve3(V(a), V(b)); P.push(new THREE.TubeGeometry(c, 1, r, 6).toNonIndexed()); };
  const tubeT = (pts, r, cell) => T.push(inCell(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(V)), Math.max(2, pts.length * 4), r, 6), cell));
  const bb = [0, 0.3, 0.05], seatTop = [0, 0.86, 0.22], head = [0, 0.9, zF + 0.2], headLo = [0, 0.72, zF + 0.24];
  tubeP(bb, seatTop, 0.016); tubeP(seatTop, head, 0.015); tubeP(bb, headLo, 0.017); tubeP(headLo, head, 0.018);
  tubeP([0, 0.82, 0.2], [0, 0.86, zF + 0.22], 0.012); // the roadster's second top tube
  for (const sx of [-0.05, 0.05]) { tubeP([sx, R, zR], [sx * 0.6, 0.3, 0.05], 0.009); tubeP([sx, R, zR], [sx * 0.4, 0.84, 0.21], 0.009); }
  // chain case (full enclosure, painted), mudguards and carrier in chrome
  const cc = roundedBox(0.03, 0.16, zR - 0.05 + 0.18, 0.06);
  cc.translate(0.07, (0.3 + R) / 2, (zR + 0.05) / 2);
  P.push(cc);
  for (const [zc, a0] of [[zF, -0.3], [zR, -0.6]]) {
    const mg = new THREE.CylinderGeometry(R + 0.03, R + 0.03, 0.05, 18, 1, true, a0, 2.2);
    mg.rotateZ(Math.PI / 2);
    mg.translate(0, R, zc);
    T.push(inCell(mg, 'chrome'));
  }
  for (const sx of [-0.08, 0.08]) tubeT([[sx, 0.86, 0.22], [sx, 0.88, zR + 0.12], [sx * 0.5, 0.88, zR + 0.2]], 0.006, 'chrome');
  T.push(inCell(new THREE.BoxGeometry(0.17, 0.008, 0.36).translate(0, 0.885, zR - 0.02), 'chrome'));
  // saddle on springs
  T.push(inCell(roundedBox(0.17, 0.05, 0.25, 0.05).translate(0, 0.94, 0.18), 'seatBlack'));
  for (const sx of [-0.05, 0.05]) T.push(inCell(new THREE.CylinderGeometry(0.012, 0.012, 0.06, 6).translate(sx, 0.9, 0.26), 'chrome'));
  T.push(inCell(new THREE.CylinderGeometry(0.01, 0.01, 0.1, 6).translate(0, 0.88, 0.21), 'chrome'));
  const tailRef = roundedBox(0.06, 0.04, 0.012, 0.01);
  tailRef.translate(0, 0.86, zR + 0.2);
  T.push(inCell(tailRef, 'redLens'));
  const body = new THREE.Mesh(mergeParts(P), paint);
  body.castShadow = true;
  const trim = new THREE.Mesh(mergeParts(T), m.atlas);
  trim.castShadow = true;
  root.add(body, trim);
  // cranks and pedals (turn with the rear wheel / 44:18)
  const pedals = new THREE.Group();
  pedals.position.set(0, 0.3, 0.05);
  const PG = [];
  PG.push(inCell(new THREE.CylinderGeometry(0.1, 0.1, 0.01, 18).rotateZ(Math.PI / 2).translate(0.09, 0, 0), 'chrome'));
  for (const sx of [-1, 1]) {
    PG.push(inCell(new THREE.BoxGeometry(0.012, 0.17, 0.025).translate(sx * 0.1, sx * 0.08, 0), 'chrome'));
    PG.push(inCell(new THREE.BoxGeometry(0.09, 0.02, 0.05).translate(sx * 0.15, sx * 0.16, 0), 'rubber'));
  }
  pedals.add(new THREE.Mesh(mergeParts(PG), m.atlas));
  root.add(pedals);
  // steering: fork, upright bars, grips, bell, front lamp/reflector
  const rake = 0.33;
  const headY = 0.9, zHead = zF + 0.2;
  const steer = new THREE.Group();
  steer.position.set(0, headY, zHead);
  steer.rotation.x = rake;
  const steerInner = new THREE.Group();
  steer.add(steerInner);
  root.add(steer);
  const forkLen = (headY - R) / Math.cos(rake);
  const F = [];
  for (const sx of [-0.045, 0.045]) F.push(inCell(new THREE.CylinderGeometry(0.01, 0.009, forkLen, 6).translate(sx, -forkLen / 2, 0), 'gloss'));
  F.push(inCell(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 6).translate(0, 0.09, 0), 'chrome'));
  F.push(inCell(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-0.28, 0.2, 0.2], [-0.25, 0.2, 0.05], [-0.1, 0.18, -0.02], [0.1, 0.18, -0.02], [0.25, 0.2, 0.05], [0.28, 0.2, 0.2]].map(V)), 18, 0.011, 6), 'chrome'));
  for (const sx of [-1, 1]) F.push(inCell(new THREE.CylinderGeometry(0.016, 0.016, 0.1, 8).rotateX(Math.PI / 2).translate(sx * 0.28, 0.2, 0.22), 'rubber'));
  F.push(inCell(new THREE.SphereGeometry(0.025, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(-0.18, 0.21, 0.02), 'chrome'));
  steerInner.add(new THREE.Mesh(mergeParts(F), m.atlas));
  const L2 = lightMats();
  const lg = new THREE.CircleGeometry(0.035, 12);
  inRectUV(lg, lampRect('bikeH'));
  const lens = new THREE.Mesh(lg, L2.head);
  lens.position.set(0, 0.02, -0.07);
  lens.rotation.y = Math.PI;
  steerInner.add(lens);
  const wF = wheelObject(R, spec.tyres.width, R - 0.03, { bike: true, design: WHEELS.bicycle });
  const wR = wheelObject(R, spec.tyres.width, R - 0.03, { bike: true, design: WHEELS.bicycle });
  wF.pivot.position.set(0, R, zF);
  wR.pivot.position.set(0, R, zR);
  root.add(wF.pivot, wR.pivot);
  const hull = [];
  for (const [y, z, w] of [[0.25, zF - 0.15, 0.08], [0.95, zF + 0.2, 0.3], [0.25, zR + 0.2, 0.08], [0.9, zR + 0.15, 0.12], [0.3, 0, 0.1], [0.95, 0.15, 0.15]]) hull.push(-w, y, z, w, y, z);
  return {
    root, body, paint, glass: [], door: null, wheels: [wF, wR], head: lens, tail: lens, lights: L2, bumpers: [], trim,
    steer, steerInner, rake, hull: new Float32Array(hull), deform: [], pedals: { group: pedals, ratio: 18 / 44 },
    seat: new THREE.Vector3(0, 0.95, 0.2),
    doorLocal: new THREE.Vector3(-0.6, 0, 0.1),
    shadow: [body, trim], tailZ: zR + 0.2, headZ: zF - 0.4,
  };
}

// ------------------------------------------------------------------------------- loader rickshaw
// The motorcycle loader: a motorcycle front end (fork, round lamp, handlebar) in a small steel cab
// with a bench and a canvas roof on posts, behind it a flat steel cargo bed with drop sides on a live
// rear axle. Bodies are painted in loud colours; the bed is bare steel and wood.
function buildLoader(spec, opts) {
  const d = spec.dims, m = mats();
  const { wheelbase: WB, width: W, height: H, length: L } = d;
  const RF = spec.tyres.rF, RRr = spec.tyres.rR;
  const zF = -WB / 2, zR = WB / 2, zFront = zF - d.overhangF, zBack = zFront + L;
  const cl = d.clearance;
  const root = new THREE.Group();
  const paint = paintMaterial(opts.color);
  paint.side = THREE.DoubleSide;
  const P = [];
  // front shield and cab sides (narrow), floor
  P.push(boxLoft([
    { z: zFront + 0.02, hw: 0.26, y0: cl + 0.35, y1: 0.95, r: 0.1 },
    { z: zFront + 0.12, hw: 0.36, y0: cl + 0.2, y1: 1.02, r: 0.12 },
    { z: zFront + 0.4, hw: 0.44, y0: cl + 0.12, y1: 0.98, r: 0.1 },
    { z: zFront + 0.55, hw: 0.46, y0: cl + 0.12, y1: 0.62, r: 0.06 },
    { z: zFront + 1.05, hw: 0.48, y0: cl + 0.12, y1: 0.6, r: 0.06 },
  ], 3));
  const fm = new THREE.CylinderGeometry(RF + 0.04, RF + 0.04, 0.16, 14, 1, true, -0.6, 2.0);
  fm.rotateZ(Math.PI / 2);
  fm.translate(0, RF, zF);
  P.push(fm.toNonIndexed());
  const body = new THREE.Mesh(mergeParts(P.map((g) => inCell(g, 'white'))), paint);
  body.castShadow = true;
  root.add(body);
  const T = [];
  const add = (g, cell) => T.push(inCell(g, cell));
  // cargo bed: steel floor on a ladder chassis, drop sides, tailboard, wheel boxes
  const zb0 = zFront + 1.1, zb1 = zBack, bedY = RRr + 0.18, hw = W / 2;
  add(new THREE.BoxGeometry(W, 0.04, zb1 - zb0).translate(0, bedY, (zb0 + zb1) / 2), 'grey');
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.03, 0.32, zb1 - zb0).translate(sx * (hw - 0.015), bedY + 0.18, (zb0 + zb1) / 2), 'tan');
    add(new THREE.BoxGeometry(0.08, 0.08, zb1 - zb0 + 0.6).translate(sx * 0.35, bedY - 0.07, (zb0 + zb1) / 2 - 0.3), 'black');
  }
  add(new THREE.BoxGeometry(W, 0.32, 0.03).translate(0, bedY + 0.18, zb1 - 0.015), 'tan');
  add(new THREE.BoxGeometry(W, 0.55, 0.03).translate(0, bedY + 0.3, zb0 + 0.015), 'grey');
  // canvas roof over the cab on four posts, bench seat
  const roofY = H - 0.03;
  add(roundedBox(1.0, 0.05, 1.15, 0.08).translate(0, roofY, zFront + 0.62), 'canvas');
  for (const [px, pz] of [[-0.42, zFront + 0.18], [0.42, zFront + 0.18], [-0.45, zb0 - 0.02], [0.45, zb0 - 0.02]]) add(new THREE.CylinderGeometry(0.018, 0.018, roofY - 0.6, 6).translate(px, (roofY + 0.6) / 2, pz), 'gloss');
  add(roundedBox(0.84, 0.1, 0.34, 0.05).translate(0, cl + 0.6, zFront + 0.85), 'seatBlack');
  add(roundedBox(0.84, 0.32, 0.07, 0.04).translate(0, cl + 0.84, zFront + 1.02), 'seatBlack');
  // handlebar, headlamp shell, indicators, rear bar
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 6).rotateX(0.5).translate(0, 0.98, zFront + 0.45), 'gloss');
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-0.32, 1.12, zFront + 0.62], [-0.15, 1.1, zFront + 0.56], [0.15, 1.1, zFront + 0.56], [0.32, 1.12, zFront + 0.62]].map((p) => new THREE.Vector3(...p))), 10, 0.012, 6), 'chrome');
  add(new THREE.CylinderGeometry(0.085, 0.095, 0.07, 14).rotateX(Math.PI / 2).translate(0, 0.8, zFront + 0.02), 'chrome');
  add(roundedBox(0.3, 0.2, 0.3, 0.05).translate(0.05, cl + 0.25, zFront + 0.7), 'engine');
  add(new THREE.CylinderGeometry(0.02, 0.02, W, 8).rotateZ(Math.PI / 2).translate(0, bedY - 0.1, zBack + 0.03), 'chrome');
  const trim = new THREE.Mesh(mergeParts(T), m.atlas);
  trim.castShadow = true;
  root.add(trim);
  const L2 = lightMats();
  const hg = new THREE.CircleGeometry(0.075, 16);
  inRectUV(hg, lampRect('rickH'));
  const head = new THREE.Mesh(hg, L2.head);
  head.position.set(0, 0.8, zFront - 0.017);
  head.rotation.y = Math.PI;
  const tl = [];
  for (const sx of [-1, 1]) { const g = roundedBox(0.1, 0.07, 0.03, 0.015); g.translate(sx * (hw - 0.1), bedY - 0.02, zBack + 0.01); tl.push(g); }
  const tail = new THREE.Mesh(lampChannel(inRectUV(mergeParts(tl), lampRect('smallT'), true), LAMP_CH.tail), L2.tail);
  root.add(head, tail);
  const pr = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.1), plateMaterial(opts.plate));
  pr.position.set(0, bedY + 0.18, zBack + 0.02);
  root.add(pr);
  const wheels = [];
  for (const [x, z, R0] of [[0, zF, RF], [-d.trackR / 2, zR, RRr], [d.trackR / 2, zR, RRr]]) {
    const w = wheelObject(R0, spec.tyres.width, R0 - 0.1, { design: WHEELS.rickshaw });
    w.pivot.position.set(x, R0, z);
    root.add(w.pivot);
    wheels.push(w);
  }
  const hull = [];
  for (const [x, y, z] of [[0.25, cl + 0.05, zFront], [0.3, 1.1, zFront + 0.2], [hw, cl + 0.1, zb0], [hw, cl + 0.1, zBack], [hw, bedY + 0.35, zBack], [0.5, H, zFront + 0.6], [hw, bedY + 0.35, zb0]]) hull.push(x, y, z, -x, y, z);
  return {
    root, body, paint, glass: [], door: null, wheels, head, tail, lights: L2, bumpers: [], trim,
    hull: new Float32Array(hull), deform: [],
    seat: new THREE.Vector3(0, cl + 0.66, zFront + 0.85),
    doorLocal: new THREE.Vector3(W / 2 + 0.5, 0, zFront + 0.8), shadow: [body, trim], tailZ: zBack, headZ: zFront,
  };
}

/** Build the model for a spec. opts: { color, plate, security }. */
export function buildModel(spec, opts) {
  if (spec.style === 'bicycle') return buildBicycle(spec, opts);
  if (spec.style === 'loader') return buildLoader(spec, opts);
  if (spec.kind === 'bike') return buildBike(spec, opts);
  if (spec.kind === 'rickshaw') return buildRickshaw(spec, opts);
  if (spec.kind === 'cart') return buildCart(spec, opts);
  return buildCar(spec, opts);
}

/** Dent the deformable meshes around a world-space point. dir: world direction of the push. */
export function deformAt(model, worldPoint, worldDir, amount, radius = 0.55, maxDent = 0.28) {
  const p = new THREE.Vector3(), dl = new THREE.Vector3();
  let touched = false;
  for (const D of model.deform) {
    const mesh = D.mesh;
    mesh.updateWorldMatrix(true, false);
    const inv = new THREE.Matrix4().copy(mesh.matrixWorld).invert();
    p.copy(worldPoint).applyMatrix4(inv);
    dl.copy(worldDir).transformDirection(inv);
    const pos = mesh.geometry.attributes.position;
    const a = pos.array, o = D.orig;
    let any = false;
    for (let i = 0; i < a.length; i += 3) {
      const dx = a[i] - p.x, dy = a[i + 1] - p.y, dz = a[i + 2] - p.z;
      const dd = dx * dx + dy * dy + dz * dz;
      if (dd > radius * radius) continue;
      const f = (1 - Math.sqrt(dd) / radius) ** 2 * amount;
      let nx = a[i] + dl.x * f, ny = a[i + 1] + dl.y * f * 0.5, nz = a[i + 2] + dl.z * f;
      const ex = nx - o[i], ey = ny - o[i + 1], ez = nz - o[i + 2];
      const el = Math.hypot(ex, ey, ez);
      if (el > maxDent) { const k = maxDent / el; nx = o[i] + ex * k; ny = o[i + 1] + ey * k; nz = o[i + 2] + ez * k; }
      a[i] = nx; a[i + 1] = ny; a[i + 2] = nz;
      any = true;
    }
    if (any) {
      pos.needsUpdate = true;
      D.geo.computeVertexNormals();
      if (D.geo !== mesh.geometry) mesh.geometry.attributes.normal.needsUpdate = true;
      touched = true;
    }
  }
  return touched;
}
