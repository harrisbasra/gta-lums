// LUMS Masjid prayer hall. No interior photo was found (docs/INTERIORS.md), so the hall carries the
// exterior's language inside (masjid_01, docs/REFERENCE.md): a white frame of piers and a deep fascia
// with brick infill, one tall slit window per bay, the faceted dome on a drum over the middle. The
// fittings are the ones every Pakistani mosque has: wall-to-wall prayer carpet in rows, the mihrab
// niche in the qibla wall with a stepped wooden minbar beside it, ceiling fans on long rods, a
// chandelier under the dome, chairs at the back for those who cannot stand, Quran stands and a
// shelf, and shoe racks in the entrance lobby.
// Qibla: from Lahore (31.47 N, 74.41 E) to the Kaaba (21.42 N, 39.83 E) the great-circle bearing is
// about 260 degrees; the real hall's long west wall faces about 263 degrees (campus.json outline),
// so the mihrab is on the west wall. Respect rules (weapons holstered, no attacks, wanted level
// frozen) are applied by src/game/interiors.js while you are in here.
import * as THREE from 'three';
import { shoeRack, rehal, wallShelf, frame } from './furniture.js';
import { sign, starPanel } from './textures.js';
import { cylGeo } from './kit.js';

const W = 11, N = -8, S = 8, H = 8.0; // hall
const VX1 = 15.5, VZ = 3, VH = 3.2; // entrance lobby, east of the hall
const BAYS = [-6.4, -3.2, 0, 3.2, 6.4]; // window bays along the long walls

/** Flip a non-indexed geometry inside out (seen from within, lit from within). */
function insideOut(g) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i += 3) {
    for (const a of [p, n, uv]) {
      if (!a) continue;
      const s = a.itemSize;
      for (let k = 0; k < s; k++) { const t = a.array[(i + 1) * s + k]; a.array[(i + 1) * s + k] = a.array[(i + 2) * s + k]; a.array[(i + 2) * s + k] = t; }
    }
  }
  for (let i = 0; i < n.array.length; i++) n.array[i] = -n.array[i];
  return g;
}

/** A pointed (two-centred) arch outline, width w, springing at hs, apex at ha. */
function archPath(path, w, hs, ha, cx = 0) {
  path.moveTo(cx - w / 2, 0);
  path.lineTo(cx - w / 2, hs);
  path.quadraticCurveTo(cx - w / 2, hs + (ha - hs) * 0.7, cx, ha);
  path.quadraticCurveTo(cx + w / 2, hs + (ha - hs) * 0.7, cx + w / 2, hs);
  path.lineTo(cx + w / 2, 0);
  path.closePath();
  return path;
}

export default {
  id: 'masjid',
  name: 'Masjid',
  sub: 'LUMS Masjid · please be respectful',
  building: 'w61431307',
  // the entrance is on the east side, away from the qibla wall
  door: { mode: 'target', target: [-35, 103], minL: 4 },
  extent: [-W - 1, N, VX1, S, H + 2],
  entry: { x: VX1 - 1.4, z: 0, heading: Math.PI / 2 },
  exitAt: { x: VX1 - 0.55, z: 0 },
  views: [[13.5, 0, Math.PI / 2, -0.05], [8.5, 4.5, Math.PI / 2 + 0.35, 0.12], [-6, -5, -0.5 + Math.PI, 0.02], [12.8, 1.8, 0, -0.3], [-3, 5.5, Math.PI / 2 - 0.5, 0.25]],
  spots: {
    entrance: { x: VX1 - 1.4, z: 0, heading: Math.PI / 2 },
    shoes: { x: 13.2, z: -1.9, heading: Math.PI },
    mihrab: { x: -W + 1.2, z: 0, heading: Math.PI / 2 },
    row1: { x: -W + 3.0, z: 1.2, heading: Math.PI / 2 },
    row2: { x: -W + 4.2, z: -1.2, heading: Math.PI / 2 },
    chairs: { x: W - 1.0, z: 4.5, heading: Math.PI / 2 },
    dome: { x: 0, z: 0, heading: Math.PI / 2 },
  },

  build(B, { M }) {
    // ---- hall
    B.room(-W, N, W, S, 0, H);
    B.slab('prayer', -W, N, W, S, 0, { swap: true });
    B.solid(2, -0.5, 0, 2 * W + 12, 0.5, 2 * S + 2);
    B.solid(0, H, 0, 2 * W + 2, 0.5, 2 * S + 2);
    // ceiling with the dome opening in the middle
    const D = 3.6, O = (D * 1.08) / Math.SQRT2; // the opening is the square inscribed in the drum
    B.slab('plaster', -W, N, W, -O, H, { down: true });
    B.slab('plaster', -W, O, W, S, H, { down: true });
    B.slab('plaster', -W, -O, -O, O, H, { down: true });
    B.slab('plaster', O, -O, W, O, H, { down: true });
    B.box('white', 0, H - 0.25, -O, 2 * O + 0.3, 0.25, 0.15);
    B.box('white', 0, H - 0.25, O, 2 * O + 0.3, 0.25, 0.15);
    B.box('white', -O, H - 0.25, 0, 0.15, 0.25, 2 * O);
    B.box('white', O, H - 0.25, 0, 0.15, 0.25, 2 * O);
    const drum = insideOut(new THREE.CylinderGeometry(D * 1.08, D * 1.08, 1.2, 8, 1, true).toNonIndexed());
    B.add('plaster', drum, 0, H + 0.6, 0, Math.PI / 8);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      B.box('lampWarm', Math.sin(a) * D * 1.0, H + 0.3, Math.cos(a) * D * 1.0, 0.5, 0.6, 0.05, { ry: a });
    }
    const dome = insideOut(new THREE.SphereGeometry(D * 1.08, 16, 7, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed());
    B.add('plaster', dome, 0, H + 1.2, 0);
    // walls: white piers and fascia, brick panels, one tall slit window per bay (north and south)
    for (const side of [-1, 1]) {
      const z = side * (S + 0.12);
      B.wall('brick', 'x', z, -W, W, 0, H, 0.25, BAYS.map((at) => ({ at, w: 0.5, y0: 1.4, h: 4.6 })));
      for (const at of BAYS) B.windowIn('x', z, at, 1.4, 0.5, 4.6, side, { mullions: 0, frame: 'white' });
      for (let x = -W + 1.6; x < W; x += 3.2) B.box('white', x, 0, side * (S - 0.12), 0.6, H, 0.3, { solid: true, cam: true });
      B.box('white', 0, H - 1.4, side * (S - 0.1), 2 * W, 1.4, 0.28);
      B.box('white', 0, 0, side * (S - 0.06), 2 * W, 0.3, 0.16);
    }
    // the qibla wall (west) with the mihrab niche
    B.wall('white', 'z', -W - 0.12, N, S, 0, H, 0.25, [{ at: 0, w: 1.8, h: 3.8 }]);
    for (const z of [-5.4, -2.6, 2.6, 5.4]) B.box('brick', -W + 0.02, 0.3, z, 0.04, H - 1.8, 2.2);
    B.box('white', -W + 0.06, H - 1.4, 0, 0.16, 1.4, 2 * S);
    // niche: back, sides, a half-dome hood; its back carries an original star pattern in green and gold
    B.box('white', -W - 1.15, 0, 0, 0.1, 3.8, 2.0, { solid: true });
    for (const s of [-1, 1]) B.box('white', -W - 0.7, 0, s * 0.95, 0.9, 3.8, 0.1, { solid: true });
    B.slab('marble', -W - 1.15, -0.9, -W, 0.9, 0.01);
    B.quad(M.picture('masjid-mihrab', () => starPanel(142, { bg: '#1f4d3a', line: '#e3c56a' })), -W - 1.09, 1.9, 0, 1.8, 3.6, Math.PI / 2);
    B.room(-W - 1.1, -0.9, -W, 0.9, 0, 3.7);
    // pointed-arch surround in two rings, standing proud of the wall
    const outer = archPath(new THREE.Shape(), 2.8, 3.1, 4.7);
    outer.holes.push(archPath(new THREE.Path(), 1.8, 2.9, 3.8));
    const arch = new THREE.ExtrudeGeometry(outer, { depth: 0.14, bevelEnabled: false }).toNonIndexed();
    arch.rotateY(Math.PI / 2);
    B.add('stone', arch, -W + 0.12, 0, 0);
    const ring2 = archPath(new THREE.Shape(), 3.3, 3.3, 5.3);
    ring2.holes.push(archPath(new THREE.Path(), 2.8, 3.1, 4.7));
    const arch2 = new THREE.ExtrudeGeometry(ring2, { depth: 0.08, bevelEnabled: false }).toNonIndexed();
    arch2.rotateY(Math.PI / 2);
    B.add('brass', arch2, -W + 0.1, 0, 0);
    // the minbar to the right of the mihrab (north): three steps up to a seat, carved rails
    const mz = -2.2;
    for (let k = 0; k < 3; k++) B.box('teak', -W + 2.3 - k * 0.42, 0, mz, 0.42, 0.24 * (k + 1), 0.9, { solid: true });
    B.box('teak', -W + 0.7, 0, mz, 0.6, 1.0, 0.9, { solid: true });
    for (const s of [-1, 1]) {
      B.box('teak', -W + 1.5, 0.3, mz + s * 0.47, 2.0, 0.08, 0.06);
      B.box('teak', -W + 1.5, 0.95, mz + s * 0.47, 2.2, 0.06, 0.06);
      for (let k = 0; k < 4; k++) B.box('teak', -W + 0.6 + k * 0.55, 0, mz + s * 0.47, 0.06, 1.0 + (3 - k) * 0.24, 0.06);
    }
    B.box('teak', -W + 0.45, 1.0, mz, 0.1, 1.1, 0.9);
    B.box('teak', -W + 0.7, 2.1, mz, 0.7, 0.08, 1.0);
    B.planMark(-W, mz - 0.45, -W + 2.5, mz + 0.45, 'counter');
    B.planMark(-W - 1.1, -0.9, -W, 0.9, 'water');
    // the east wall: the door to the lobby, a Quran shelf and chairs for the elderly
    B.wall('white', 'z', W + 0.12, N, S, 0, H, 0.25, [{ at: 0, w: 2.4, h: 2.8 }]);
    for (const z of [-5.4, -2.6, 2.6, 5.4]) B.box('brick', W - 0.02, 0.3, z, 0.04, H - 1.8, 2.2);
    B.box('white', W - 0.06, H - 1.4, 0, 0.16, 1.4, 2 * S);
    B.frame('teak', 'z', W + 0.12, 0, 0, 2.4, 2.8, 0.34, 0.1);
    wallShelf(B, W - 0.02, -5.2, -Math.PI / 2, 2.4, 1.8, 0.35);
    B.planMark(W - 0.4, -6.4, W, -4, 'block');
    for (const z of [3.2, 4.0, 4.8, 5.6]) {
      const F = frame(W - 0.8, z, Math.PI / 2);
      const [x0, z0] = F(0, 0);
      B.box('plastic', x0, 0.42, z0, 0.44, 0.05, 0.44);
      const [bx, bz] = F(0, 0.2);
      B.box('plastic', bx, 0.47, bz, 0.44, 0.42, 0.05, { ry: Math.PI / 2 });
      for (const [a, b] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) { const [lx, lz] = F(a, b); B.box('steelDark', lx, 0, lz, 0.03, 0.42, 0.03); }
    }
    B.planMark(W - 1.1, 2.9, W - 0.5, 5.9, 'seat');
    // Quran stands near the front
    for (const [x, z] of [[-6.5, 3.5], [-6.5, -4.2], [-4.2, 5.4]]) rehal(B, x, z, Math.PI / 2);
    // ceiling fans on long rods and the chandelier under the dome
    for (const [x, z] of [[-7, -4.5], [-7, 4.5], [7, -4.5], [7, 4.5], [-7, 0], [7, 0]]) B.fan(x, H, z, 2.2);
    B.add('brass', cylGeo(0.012, 0.012, 3.4, 6), 0, H + 1.2 + D - 3.4 - 0.1, 0);
    const ring = new THREE.TorusGeometry(1.1, 0.04, 6, 32).rotateX(Math.PI / 2).toNonIndexed();
    B.add('brass', ring, 0, H + D - 2.4, 0);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      B.add('lampWarm', new THREE.SphereGeometry(0.08, 10, 6).toNonIndexed(), Math.cos(a) * 1.1, H + D - 2.32, Math.sin(a) * 1.1);
    }
    // ---- lobby with the shoe racks
    B.room(W, -VZ, VX1, VZ, 0, VH);
    B.room(W - 0.3, -1.2, W + 0.3, 1.2, 0, 2.8);
    B.slab('terrazzo', W, -VZ, VX1, VZ, 0.0);
    B.slab('plaster', W, -VZ, VX1, VZ, VH, { down: true });
    B.solid((W + VX1) / 2, VH, 0, VX1 - W, 0.4, 2 * VZ);
    B.wall('plaster', 'x', -VZ - 0.12, W, VX1, 0, VH, 0.25);
    B.wall('plaster', 'x', VZ + 0.12, W, VX1, 0, VH, 0.25);
    B.wall('plaster', 'z', VX1 + 0.12, -VZ, VZ, 0, VH, 0.25, [{ at: 0, w: 2.0, h: 2.5 }]);
    for (const s of [-1, 1]) B.box('teak', VX1 + 0.05, 0, s * 0.5, 0.05, 2.5, 0.96);
    shoeRack(B, 13.3, -VZ + 0.25, Math.PI, 3.2, 4);
    shoeRack(B, 13.3, VZ - 0.25, 0, 3.2, 4);
    B.planMark(11.7, -VZ, 14.9, -VZ + 0.4, 'block');
    B.planMark(11.7, VZ - 0.4, 14.9, VZ, 'block');
    const shoes = M.picture('masjid-shoes', () => sign('Please leave your shoes here', { w: 512, h: 80, bg: '#1f4d3a', fg: '#f2ead2', font: 'bold 32px Georgia, serif', sub: 'Phones on silent' }));
    B.quad(shoes, VX1 - 0.02, 2.75, 0, 1.6, 0.25, -Math.PI / 2);
    B.box('plastic', W + 0.4, 0, -VZ + 1.2, 0.4, 1.05, 0.4, { solid: true });
    B.add('lamp', cylGeo(0.13, 0.13, 0.03, 14), 13.2, VH - 0.03, 0);

    // ---- light: warm and soft
    B.hemi(0xfff1dc, 0x6a3a2a, 0.75);
    B.point(0, H - 1.0, 0, { color: 0xffd9a0, intensity: 55, distance: 18 });
    for (const [x, z] of [[-6.5, -4], [-6.5, 4], [6.5, -4], [6.5, 4]]) B.point(x, 5.5, z, { color: 0xffe4bc, intensity: 18, distance: 11 });
    B.point(-W + 1.0, 3.0, 0, { color: 0xfff0d0, intensity: 8, distance: 5 });
    B.point(13.2, 2.6, 0, { color: 0xfff0dc, intensity: 8, distance: 7 });

    // ---- people (men's hall): two in the first row, one by the shelf, one resting on a chair
    B.person(-W + 3.0, 1.3, Math.PI / 2, 'idle', 'male');
    B.person(-W + 3.0, -0.3, Math.PI / 2, 'idle', 'male');
    B.person(W - 1.0, -5.0, -Math.PI / 2, 'idle', 'male');
    B.person(W - 0.8, 4.0, Math.PI / 2, 'sit', 'male');
    B.person(13.6, -1.6, Math.PI, 'idle', 'male');

    let rested = false;
    B.interact({
      x: 4, z: 4, r: 2.2, label: 'sit quietly for a while',
      run: (game) => {
        if (rested) { game.notify?.('A calm hall. Take your time.', 2500); return; }
        rested = true;
        game.player.health = Math.min(100, game.player.health + 15);
        game.notify?.('You sit for a while in the quiet. +15 health.', 3500);
      },
    });
  },
};
