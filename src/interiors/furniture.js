// Furniture made of boxes and cylinders, added to a Builder (merged per material). Every piece
// takes a position and a heading; heading follows the world convention (0 = north) and is the way a
// person using the piece faces. Real-world sizes are standard furniture dimensions (seat height
// 0.45 m, desk 0.75 m, counter 0.9-1.05 m, bunk/bed 0.9 x 1.95 m) unless noted.
import * as THREE from 'three';
import { cylGeo } from './kit.js';

/** A local frame at (x, z) turned by ry: L(lx, lz) -> world [x, z]. */
export function frame(x, z, ry) {
  const c = Math.cos(ry), s = Math.sin(ry);
  return (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
}

/** Box in a local frame (base at y). */
function lbox(B, F, ry, mat, lx, y, lz, w, h, d, opts) {
  const [x, z] = F(lx, lz);
  B.box(mat, x, y, z, w, h, d, { ry, ...opts });
}
function lgeo(B, F, ry, mat, geo, lx, y, lz, extraRy = 0) {
  const [x, z] = F(lx, lz);
  B.add(mat, geo, x, y, z, ry + extraRy);
}

const LEG = cylGeo(0.018, 0.014, 1, 8).scale(1, 0.44, 1);
const SEAT = cylGeo(0.25, 0.24, 0.07, 20);
// a 230-degree band of a cylinder, open towards the front (local -z), thick enough to read
const SHELL = (() => {
  const a = new THREE.CylinderGeometry(0.27, 0.25, 0.4, 24, 1, true, -Math.PI * 0.64, Math.PI * 1.28).translate(0, 0.2, 0);
  const b = new THREE.CylinderGeometry(0.235, 0.22, 0.38, 24, 1, true, -Math.PI * 0.64, Math.PI * 1.28).translate(0, 0.21, 0);
  // the inner face looks inwards: flip its triangles
  const idx = b.index.array;
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  const n = b.attributes.normal.array;
  for (let i = 0; i < n.length; i++) n[i] = -n[i];
  const top = new THREE.RingGeometry(0.235, 0.27, 24, 1, -Math.PI / 2 - Math.PI * 0.64, Math.PI * 1.28).rotateX(-Math.PI / 2).translate(0, 0.405, 0);
  return [a.toNonIndexed(), b.toNonIndexed(), top.toNonIndexed()];
})();

/** PDC tub chair: moulded blue shell on four splayed black legs (pdc_ar24_gas_02). */
export function tubChair(B, x, z, h, mat = 'tubBlue') {
  const F = frame(x, z, h);
  for (const [a, b] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) lgeo(B, F, h, 'black', LEG, a, 0, b);
  // the seat pad and a moulded shell wrapping round the back and sides
  lgeo(B, F, h, mat, SEAT, 0, 0.42, 0.02);
  for (const g of SHELL) lgeo(B, F, h, mat, g, 0, 0.44, 0.02);
}

/** Round white table on a black pedestal (PDC). */
export function roundTable(B, x, z, r = 0.45, top = 'whiteTop') {
  B.add(top, cylGeo(r, r, 0.03, 24), x, 0.73, z);
  B.add('black', cylGeo(0.035, 0.035, 0.72, 10), x, 0, z);
  B.add('black', cylGeo(0.25, 0.28, 0.03, 16), x, 0, z);
  B.solid(x, 0, z, r * 1.4, 0.76, r * 1.4);
}

/** Bar stool: round seat on a chrome post. */
export function stool(B, x, z, seat = 0.7) {
  B.add('black', cylGeo(0.17, 0.17, 0.04, 14), x, seat, z);
  B.add('steel', cylGeo(0.02, 0.02, seat, 8), x, 0, z);
  B.add('steel', cylGeo(0.2, 0.2, 0.02, 14), x, 0, z);
}

/** Classic wooden chair with an upholstered seat (library tables, library_ar24_04). */
export function woodChair(B, x, z, h, wood = 'sheesham', seat = 'blueFabric') {
  const F = frame(x, z, h);
  for (const [a, b] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) lbox(B, F, h, wood, a, 0, b, 0.04, 0.44, 0.04);
  lbox(B, F, h, seat, 0, 0.44, 0, 0.46, 0.06, 0.46);
  lbox(B, F, h, wood, 0, 0.5, 0.21, 0.44, 0.45, 0.04);
  lbox(B, F, h, seat, 0, 0.6, 0.19, 0.38, 0.28, 0.02);
}

/** Library lounge chair: wooden box frame with thick blue cushions (library_ar24_04, library_meet). */
export function loungeChair(B, x, z, h, seats = 1) {
  const F = frame(x, z, h);
  const w = 0.7 * seats + 0.2;
  for (const s of [-1, 1]) lbox(B, F, h, 'sheesham', (s * w) / 2 - s * 0.05, 0, 0, 0.1, 0.62, 0.78);
  lbox(B, F, h, 'sheesham', 0, 0.12, 0, w - 0.2, 0.12, 0.74);
  lbox(B, F, h, 'blueFabric', 0, 0.24, -0.03, w - 0.22, 0.18, 0.68);
  lbox(B, F, h, 'sheesham', 0, 0.12, 0.36, w - 0.2, 0.7, 0.06);
  lbox(B, F, h, 'blueFabric', 0, 0.42, 0.3, w - 0.24, 0.4, 0.12);
  const [cx, cz] = F(0, 0.05);
  B.solid(cx, 0, cz, w, 0.6, 0.8, h);
}

/** Long rectangular table (study tables, PDC long bench), legs at the corners. */
export function table(B, x, z, h, len = 1.8, depth = 0.8, top = 'sheesham', height = 0.75, legs = 'sheesham') {
  const F = frame(x, z, h);
  lbox(B, F, h, top, 0, height - 0.04, 0, len, 0.04, depth);
  for (const a of [-1, 1]) for (const b of [-1, 1]) lbox(B, F, h, legs, a * (len / 2 - 0.06), 0, b * (depth / 2 - 0.06), 0.06, height - 0.04, 0.06);
  B.solid(x, 0, z, len, height, depth, h);
}

/** Office swivel chair: blue seat, black back and a five-star base (library terminals, labs). */
export function swivel(B, x, z, h, seat = 'blueFabric') {
  const F = frame(x, z, h);
  lbox(B, F, h, seat, 0, 0.46, 0, 0.48, 0.07, 0.46);
  lbox(B, F, h, seat, 0, 0.58, 0.22, 0.44, 0.5, 0.06);
  B.add('black', cylGeo(0.025, 0.025, 0.42, 8), x, 0.05, z);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    B.box('black', x + Math.cos(a) * 0.14, 0.02, z + Math.sin(a) * 0.14, 0.3, 0.03, 0.04, { ry: -a });
  }
}

/** Double-sided book stack (library_ar24_01): dark wood carcass, book spines both sides, end panel. */
export function stack(B, x, z, ry, len = 4, height = 2.1, depth = 0.6) {
  const F = frame(x, z, ry);
  lbox(B, F, ry, 'sheesham', 0, 0, 0, len, 0.1, depth, {});
  lbox(B, F, ry, 'sheesham', 0, height - 0.04, 0, len + 0.04, 0.04, depth + 0.04);
  lbox(B, F, ry, 'sheesham', 0, 0.1, 0, len, height - 0.14, 0.04);
  for (const s of [-1, 1]) lbox(B, F, ry, 'sheesham', (s * len) / 2, 0, 0, 0.05, height, depth + 0.04);
  for (let k = 1; k < Math.round(len); k++) lbox(B, F, ry, 'sheesham', -len / 2 + k * (len / Math.round(len)), 0.1, 0, 0.03, height - 0.14, depth);
  // the book faces: one quad per side
  const pw = len - 0.06, ph = height - 0.18;
  for (const s of [-1, 1]) {
    const [qx, qz] = F(0, s * (depth / 2 - 0.02));
    const g = new THREE.PlaneGeometry(pw, ph).toNonIndexed();
    // UVs: 2 m of shelf per texture width, ph spans 4 shelves
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (pw / 2), uv.getY(i));
    B.add('books', g, qx, 0.1 + ph / 2 + 0.02, qz, ry + (s > 0 ? 0 : Math.PI));
  }
  const [cx, cz] = F(0, 0);
  B.solid(cx, 0, cz, len + 0.1, height, depth + 0.1, ry);
  B.blocker(cx, 0, cz, len, height, depth, ry);
}

/** Wall shelf (single-sided stack against a wall). Books face local -z. */
export function wallShelf(B, x, z, ry, len = 3, height = 2.2, depth = 0.4) {
  const F = frame(x, z, ry);
  lbox(B, F, ry, 'sheesham', 0, 0, 0, len, height, 0.04);
  lbox(B, F, ry, 'sheesham', 0, 0, -depth / 2, len, 0.1, depth);
  lbox(B, F, ry, 'sheesham', 0, height - 0.04, -depth / 2, len, 0.04, depth);
  for (const s of [-1, 1]) lbox(B, F, ry, 'sheesham', (s * len) / 2, 0, -depth / 2, 0.04, height, depth);
  const pw = len - 0.06, ph = height - 0.18;
  const [qx, qz] = F(0, -depth + 0.05);
  const g = new THREE.PlaneGeometry(pw, ph).toNonIndexed();
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (pw / 2), uv.getY(i));
  B.add('books', g, qx, 0.1 + ph / 2 + 0.02, qz, ry + Math.PI);
  const [cx, cz] = F(0, -depth / 2);
  B.solid(cx, 0, cz, len, height, depth, ry);
}

/** Computer monitor on a stand, screen facing heading's opposite (towards the user at heading). */
export function monitor(B, x, y, z, h) {
  const F = frame(x, z, h);
  lbox(B, F, h, 'black', 0, y, 0, 0.5, 0.33, 0.03);
  lbox(B, F, h, 'screen', 0, y + 0.02, 0.017, 0.46, 0.28, 0.002);
  lbox(B, F, h, 'black', 0, y - 0.1, -0.03, 0.04, 0.12, 0.04);
  lbox(B, F, h, 'black', 0, y - 0.12, -0.03, 0.2, 0.015, 0.16);
}

/** Queue post with a red rope to the next one (PDC counters, pdc_ar24_gas_05). */
export function stanchions(B, pts) {
  for (const [x, z] of pts) {
    B.add('steel', cylGeo(0.025, 0.025, 0.95, 10), x, 0, z);
    B.add('steel', cylGeo(0.17, 0.17, 0.03, 16), x, 0, z);
  }
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const L = Math.hypot(bx - ax, bz - az);
    B.box('redRope', (ax + bx) / 2, 0.84, (az + bz) / 2, L, 0.035, 0.035, { ry: -Math.atan2(bz - az, bx - ax) });
  }
}

/** Hanging black dome pendant (PDC, pdc_ar24_gas_01) with a glowing lamp disc underneath. */
export function pendant(B, x, ceil, z, drop = 1.4, r = 0.24) {
  B.add('black', cylGeo(0.004, 0.004, drop, 4), x, ceil - drop, z);
  const shade = new THREE.SphereGeometry(r, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed();
  B.add('black', shade, x, ceil - drop - r * 0.7, z);
  B.add('lampWarm', cylGeo(r * 0.75, r * 0.75, 0.01, 18), x, ceil - drop - r * 0.72, z);
}

/** Linear LED strip on the ceiling. */
export function ledStrip(B, x, y, z, len, ry = 0, mat = 'lampCool') {
  B.box('black', x, y - 0.05, z, len + 0.04, 0.05, 0.1, { ry });
  B.box(mat, x, y - 0.06, z, len, 0.012, 0.06, { ry });
}

/** Recessed square ceiling light panel (600 x 600). */
export function panelLight(B, x, y, z, s = 0.6) {
  B.box('lampCool', x, y - 0.012, z, s - 0.04, 0.01, s - 0.04);
  B.box('plastic', x, y - 0.008, z, s, 0.008, s);
}

/** Round exposed duct along x or z (PDC black ceiling, pdc_ar24_gas_03). */
export function duct(B, x0, z0, x1, z1, y, r = 0.28) {
  const L = Math.hypot(x1 - x0, z1 - z0);
  const g = new THREE.CylinderGeometry(r, r, L, 16, 1, true).rotateZ(Math.PI / 2).toNonIndexed();
  B.add('steelDark', g, (x0 + x1) / 2, y, (z0 + z1) / 2, -Math.atan2(z1 - z0, x1 - x0));
}

/** Split AC indoor unit on a wall, facing heading. */
export function splitAC(B, x, y, z, h) {
  const F = frame(x, z, h);
  lbox(B, F, h, 'plastic', 0, y, 0, 0.95, 0.3, 0.22);
  lbox(B, F, h, 'charcoal', 0, y + 0.03, -0.112, 0.8, 0.03, 0.005);
}

/** Vending machine: lit front, dark body (PDC entrance). Faces heading. */
export function vending(B, x, z, h, front) {
  const F = frame(x, z, h);
  lbox(B, F, h, 'charcoal', 0, 0, 0, 0.95, 1.85, 0.8, { solid: true, cam: true });
  const [qx, qz] = F(-0.1, -0.405);
  B.quad(front, qx, 1.05, qz, 0.65, 1.4, h + Math.PI);
  lbox(B, F, h, 'black', 0.33, 0.9, -0.41, 0.18, 0.5, 0.02);
  lbox(B, F, h, 'black', 0, 0.12, -0.41, 0.7, 0.2, 0.02);
}

/** Single bed with a steel frame, mattress, sheet and pillow (hostel). Headboard at local +z. */
export function bed(B, x, z, h, sheet = 'sheet') {
  const F = frame(x, z, h);
  for (const a of [-0.43, 0.43]) for (const b of [-0.95, 0.95]) lbox(B, F, h, 'steelDark', a, 0, b, 0.04, 0.38, 0.04);
  lbox(B, F, h, 'steelDark', 0, 0.3, 0, 0.92, 0.06, 1.96);
  lbox(B, F, h, 'steelDark', 0, 0.3, 0.97, 0.92, 0.6, 0.04);
  lbox(B, F, h, 'mattress', 0, 0.36, 0, 0.88, 0.16, 1.9);
  lbox(B, F, h, sheet, 0, 0.5, -0.2, 0.9, 0.04, 1.5);
  lbox(B, F, h, 'sheet', 0, 0.52, 0.72, 0.6, 0.1, 0.34);
  const [cx, cz] = F(0, 0);
  B.solid(cx, 0, cz, 0.94, 0.55, 2, h);
}

/** Study desk with a drawer pedestal (hostel, 1.1 x 0.55 m). Faces heading (user sits on the -z side). */
export function desk(B, x, z, h, top = 'teak') {
  const F = frame(x, z, h);
  lbox(B, F, h, top, 0, 0.72, 0, 1.1, 0.03, 0.55);
  lbox(B, F, h, top, 0.37, 0, 0, 0.36, 0.72, 0.53);
  lbox(B, F, h, 'charcoal', 0.37, 0.5, 0.27, 0.3, 0.01, 0.005);
  lbox(B, F, h, top, -0.53, 0, 0, 0.03, 0.72, 0.53);
  lbox(B, F, h, top, 0, 0.3, -0.26, 1.06, 0.42, 0.02);
  const [cx, cz] = F(0, 0);
  B.solid(cx, 0, cz, 1.1, 0.75, 0.55, h);
}

/** Built-in wardrobe (hostel): two doors, handles. Front faces heading. */
export function cupboard(B, x, z, h, w = 0.9, hgt = 2.1, depth = 0.58) {
  const F = frame(x, z, h);
  lbox(B, F, h, 'teak', 0, 0, 0, w, hgt, depth, { solid: true, cam: true });
  lbox(B, F, h, 'charcoal', 0, 0.05, -depth / 2 - 0.002, 0.012, hgt - 0.1, 0.004);
  for (const s of [-1, 1]) lbox(B, F, h, 'steel', s * 0.05, 1.0, -depth / 2 - 0.015, 0.015, 0.18, 0.02);
}

/** Lectern (Academic Block lecture room, academic_naming_24704721): wooden, sloped top. */
export function lectern(B, x, z, h) {
  const F = frame(x, z, h);
  lbox(B, F, h, 'teak', 0, 0, 0, 0.7, 1.05, 0.5, { solid: true });
  lbox(B, F, h, 'oakPale', 0, 1.05, 0.02, 0.76, 0.04, 0.56);
  lbox(B, F, h, 'black', 0.2, 1.09, 0.1, 0.02, 0.32, 0.02);
}

/** Shoe rack: open wooden cubbies (masjid entrance). Faces heading. */
export function shoeRack(B, x, z, h, len = 2.4, rows = 4) {
  const F = frame(x, z, h);
  const H = 0.28 * rows;
  lbox(B, F, h, 'teak', 0, 0, 0.14, len, H, 0.03);
  for (let r = 0; r <= rows; r++) lbox(B, F, h, 'teak', 0, r * 0.28 - (r ? 0.02 : 0), 0, len, 0.02, 0.32);
  const n = Math.round(len / 0.4);
  for (let k = 0; k <= n; k++) lbox(B, F, h, 'teak', -len / 2 + (k * len) / n, 0, 0, 0.02, H, 0.32);
  const [cx, cz] = F(0, 0);
  B.solid(cx, 0, cz, len, H, 0.34, h);
  // a few pairs of shoes and chappals
  const cols = ['charcoal', 'teak', 'black', 'sheesham'];
  let seed = Math.round(x * 13 + z * 7);
  for (let r = 0; r < rows; r++)
    for (let k = 0; k < n; k++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      if (seed % 3) continue;
      const lx = -len / 2 + (k + 0.5) * (len / n);
      for (const o of [-0.06, 0.06]) lbox(B, F, h, cols[seed % 4], lx + o, r * 0.28 + 0.01, -0.02, 0.09, 0.07, 0.25);
    }
}

/** Quran stand (rehal): folding X of wood on the carpet. */
export function rehal(B, x, z, h) {
  const F = frame(x, z, h);
  lbox(B, F, h, 'teak', 0, 0, -0.05, 0.36, 0.3, 0.02, {});
  lbox(B, F, h, 'teak', 0, 0, 0.05, 0.36, 0.3, 0.02, {});
  lbox(B, F, h, 'sheet2', 0, 0.28, 0, 0.3, 0.04, 0.2);
}
