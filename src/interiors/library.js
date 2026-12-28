// Gad and Birgit Rausing Library, ground floor. Layout follows the library's own ground-floor map
// (library.lums.edu.pk/library-map, library_map_ground.jpg): entrance in the middle of one side
// with the reception desk and the circulation counter beside it, toilets and the photocopy kiosk on
// the other side, rows of study tables in the middle around an octagonal OPAC (catalogue) station,
// the Economics & Business stacks down one side and Science & Engineering down the other, a sitting
// lounge, and the stairs up to the KIC floor at the back. Look: dark red-brown wooden shelving with
// pink spine labels, grey carpet, wooden chairs and lounge seats with blue cushions, round grey
// columns, steel-clad terminal desks (library_ar24_01-04, library_meet, library_ref). The round
// windows (library_02) are on the inside of the entrance wall, above the doors.
import * as THREE from 'three';
import { woodChair, loungeChair, table, swivel, stack, wallShelf, monitor, panelLight } from './furniture.js';
import { sign, noticeBoard } from './textures.js';
import { cylGeo } from './kit.js';

const W = 15, N = -13, S = 13, H = 3.8;

export default {
  id: 'library',
  name: 'Library',
  sub: 'Gad and Birgit Rausing Library',
  building: 'w61431309',
  // the entrance front faces the Academic Block and the Library outdoor classroom (library_02)
  door: { mode: 'target', target: [-95, 12], minL: 4 },
  extent: [-W, N, W, S, H],
  entry: { x: 0, z: S - 1.8, heading: 0 },
  exitAt: { x: 0, z: S - 0.7 },
  views: [[0, 11, 0, -0.08], [-6, -2, -0.9, -0.12], [9, 7, 2.4, -0.12], [12.5, -4, 0.4, -0.05]],
  spots: {
    entrance: { x: 0, z: S - 1.8, heading: 0 },
    desk: { x: 7.5, z: 9.4, heading: Math.PI },
    reception: { x: -2.6, z: 9.4, heading: Math.PI },
    opac: { x: 0, z: 2.6, heading: 0 },
    table1: { x: -6.2, z: -1.4, heading: 0 },
    table2: { x: 6.2, z: -4.4, heading: 0 },
    stacks: { x: -12.4, z: -6.2, heading: -Math.PI / 2 },
    lounge: { x: 6.5, z: 6.4, heading: Math.PI },
    stairs: { x: 0, z: -8.5, heading: 0 },
  },

  build(B, { M }) {
    B.room(-W, N, W, S, 0, H);
    B.slab('carpetGrey', -W, N, W, S, 0);
    B.slab('ceiling', -W, N, W, S, H, { down: true });
    B.solid(0, -0.5, 0, 2 * W + 2, 0.5, 2 * (S - N) + 2);
    B.solid(0, H, 0, 2 * W + 2, 0.5, 2 * (S - N) + 2);
    // entrance vestibule floor
    B.slab('terrazzo', -2.2, S - 2.6, 2.2, S, 0.004);
    // walls: plaster with a brick dado on the entrance wall, groups of three tall windows on the sides
    B.wall('plasterWarm', 'x', S + 0.12, -W, W, 0, H, 0.25, [{ at: 0, w: 2.6, h: 2.6 }]);
    B.wall('plasterWarm', 'x', N - 0.12, -W, W, 0, H, 0.25, [{ at: 0, w: 3.6, h: 3.2 }]);
    const tri = [-8, 0, 8];
    for (const side of [-1, 1]) {
      const holes = [];
      for (const c of tri) for (const o of [-0.8, 0, 0.8]) holes.push({ at: c + o, w: 0.55, y0: 0.6, h: 2.8 });
      B.wall('plasterWarm', 'z', side * (W + 0.12), N, S, 0, H, 0.25, holes);
      for (const c of tri) for (const o of [-0.8, 0, 0.8]) B.windowIn('z', side * (W + 0.12), c + o, 0.6, 0.55, 2.8, side, { mullions: 0 });
    }
    // glass doors, frame and two round windows over them (seen from inside)
    for (const s of [-1, 1]) B.box('glassDark', s * 0.65, 0, S + 0.02, 1.2, 2.6, 0.04);
    B.frame('black', 'x', S + 0.02, 0, 0, 2.6, 2.6, 0.3, 0.08);
    for (const x of [-3.2, 3.2]) roundWindow(B, x, 2.4, S - 0.01, 0.55);
    const welcome = M.picture('lib-welcome', () => sign('GAD AND BIRGIT RAUSING LIBRARY', { w: 1024, h: 96, bg: '#3a2418', fg: '#e9d9b6', font: 'bold 46px Georgia, serif' }));
    B.quad(welcome, 0, 3.15, S - 0.02, 4.6, 0.42, Math.PI);

    // round grey columns
    for (const x of [-5, 5]) for (const z of [-7, 0, 7]) {
      B.add('concrete', cylGeo(0.32, 0.32, H, 20), x, 0, z);
      B.solid(x, 0, z, 0.64, H, 0.64);
      B.blocker(x, 0, z, 0.64, H, 0.64);
      B.planMark(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 'block');
    }

    // circulation counter (right of the entrance) and reception desk (left)
    B.box('sheesham', 7.5, 0, 10.4, 6, 1.05, 0.7, { solid: true });
    B.box('oakPale', 7.5, 1.05, 10.35, 6.1, 0.04, 0.8);
    B.box('sheesham', 10.6, 0, 11.7, 0.7, 1.05, 3.0, { solid: true });
    for (const x of [5.8, 8.6]) monitor(B, x, 1.25, 10.55, 0);
    const circ = M.picture('lib-circ', () => sign('CIRCULATION COUNTER', { w: 512, h: 80, bg: '#2a6f8f', fg: '#fff', font: 'bold 38px Arial' }), { lit: false, glow: 1.1 });
    B.quad(circ, 7.5, 2.7, 10.3, 2.6, 0.4, Math.PI);
    B.box('sheesham', -2.6, 0, 10.5, 2.0, 1.05, 0.7, { solid: true });
    B.box('oakPale', -2.6, 1.05, 10.45, 2.1, 0.04, 0.8);
    monitor(B, -2.4, 1.25, 10.6, 0);
    const rec = M.picture('lib-rec', () => sign('RECEPTION', { w: 256, h: 64, bg: '#3a3d42', fg: '#fff', font: 'bold 30px Arial' }), { lit: false, glow: 1.1 });
    B.quad(rec, -2.6, 0.75, 10.13, 1.2, 0.3, Math.PI);
    B.planMark(4.5, 10, 10.5, 10.8, 'counter');
    B.planMark(-3.6, 10.1, -1.6, 10.9, 'counter');
    // toilets and the photocopy / kiosk corner on the left
    B.wall('plaster', 'x', 9.2, -W, -6, 0, H, 0.15, [{ at: -12.5, w: 1, h: 2.1 }, { at: -8.5, w: 1, h: 2.1 }]);
    B.wall('plaster', 'z', -6, 9.2, S, 0, H, 0.15);
    for (const [x, t] of [[-12.5, 'FEMALE TOILETS'], [-8.5, 'MALE TOILETS']]) {
      B.box('charcoal', x, 0, 9.2, 1.0, 2.1, 0.06);
      B.quad(M.picture(`lib-${t}`, () => sign(t, { w: 256, h: 48, font: 'bold 22px Arial' }), { lit: false }), x, 2.35, 9.3, 1.0, 0.2);
    }
    B.planMark(-W, 9.2, -6, S, 'block');
    B.box('plastic', -4.8, 0, 8.6, 1.0, 1.0, 0.7, { solid: true });
    B.box('charcoal', -4.8, 1.0, 8.6, 0.9, 0.12, 0.6);
    const kiosk = M.picture('lib-kiosk', () => sign('PHOTOCOPY', { w: 256, h: 48, font: 'bold 24px Arial', bg: '#7a2a2a' }), { lit: false });
    B.quad(kiosk, -4.8, 2.2, 9.1, 1.0, 0.2, Math.PI);

    // the OPAC: an octagonal steel-clad station with eight terminals (library_ar24_02, library_ref)
    const OX = 0, OZ = 1.4;
    B.add('steel', cylGeo(1.0, 1.0, 0.95, 8), OX, 0, OZ);
    B.add('whiteTop', cylGeo(1.35, 1.35, 0.04, 8), OX, 0.95, OZ);
    B.add('steel', cylGeo(0.18, 0.18, 2.4, 16), OX, 0.99, OZ);
    B.add('steelDark', cylGeo(0.9, 0.9, 0.06, 8), OX, 2.6, OZ);
    B.solid(OX, 0, OZ, 2.4, 1.0, 2.4);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      const mx = OX + Math.sin(a) * 0.95, mz = OZ + Math.cos(a) * 0.95;
      const hd = Math.atan2(-(OX - mx), -(OZ - mz));
      monitor(B, mx, 1.17, mz, hd);
      if (k % 2 === 0) swivel(B, OX + Math.sin(a) * 1.9, OZ + Math.cos(a) * 1.9, hd);
    }
    const opac = M.picture('lib-opac', () => sign('OPAC', { w: 128, h: 48, bg: '#9e3a3a', font: 'bold 28px Arial' }), { lit: false });
    for (let k = 0; k < 4; k++) B.quad(opac, OX + Math.sin((k * Math.PI) / 2) * 0.92, 2.45, OZ + Math.cos((k * Math.PI) / 2) * 0.92, 0.6, 0.22, (k * Math.PI) / 2);
    B.planMark(OX - 1.2, OZ - 1.2, OX + 1.2, OZ + 1.2, 'counter');

    // study tables: six-seat tables either side of the middle
    const tables = [];
    for (const z of [-8.6, -5.6, -2.6]) for (const x of [-7.8, -3.2]) tables.push([x, z]);
    for (const z of [-8.6, -5.6, -2.6]) for (const x of [3.2, 7.8]) tables.push([x, z]);
    for (const [x, z] of tables) {
      table(B, x, z, 0, 3.2, 1.2, 'sheesham', 0.76);
      B.box('blackMatte', x, 0.76, z, 0.04, 0.12, 1.1); // the low divider down the middle
      for (const s of [-1, 1]) for (const o of [-1, 0, 1]) woodChair(B, x + o * 1.0, z + s * 0.95, s > 0 ? 0 : Math.PI);
      B.planMark(x - 1.6, z - 0.6, x + 1.6, z + 0.6, 'table');
    }
    // stacks: Economics & Business on the left, Science & Engineering on the right
    for (const z of [-11.2, -8.6, -6, -3.4, -0.8, 1.8, 4.4]) {
      stack(B, -12.2, z, 0, 4.2, 2.2, 0.6);
      B.planMark(-14.3, z - 0.3, -10.1, z + 0.3, 'block');
    }
    for (const z of [-11.2, -8.6, -6, -3.4, -0.8]) {
      stack(B, 12.2, z, 0, 4.2, 2.2, 0.6);
      B.planMark(10.1, z - 0.3, 14.3, z + 0.3, 'block');
    }
    const labels = [['ECONOMICS & BUSINESS', -12.2, 5.1], ['SCIENCE & ENGINEERING', 12.2, -0.1]];
    for (const [t, x, z] of labels) {
      const m = M.picture(`lib-${t}`, () => sign(t, { w: 512, h: 64, bg: '#2e6b3e', font: 'bold 28px Arial' }), { lit: false, glow: 1.05 });
      B.quad(m, x, 2.55, z, 2.6, 0.32, 0);
    }
    // current periodicals and magazine display on the right wall
    wallShelf(B, W - 0.05, 3.6, -Math.PI / 2, 3.2, 1.6, 0.4);
    const mags = M.picture('lib-mags', () => sign('CURRENT PERIODICALS', { w: 512, h: 64, bg: '#2a4f8f', font: 'bold 30px Arial' }), { lit: false });
    B.quad(mags, W - 0.02, 2.2, 3.6, 2.4, 0.3, -Math.PI / 2);

    // sitting lounge (blue cushions on wooden frames)
    for (const [x, z, h, n] of [[5.2, 5.0, 0, 2], [8.2, 5.0, 0, 2], [5.2, 7.8, Math.PI, 2], [8.2, 7.8, Math.PI, 2]]) loungeChair(B, x, z, h, n);
    table(B, 6.7, 6.4, 0, 1.6, 0.7, 'sheesham', 0.42);
    B.planMark(4.2, 4.6, 9.2, 8.2, 'seat');

    // stairs up to the KIC floor (closed at the landing)
    for (let k = 0; k < 10; k++) B.box('terrazzo', 0, 0, N + 2.9 - k * 0.3 + 0.15, 3.4, 0.17 * (k + 1), 0.3, { solid: true });
    B.box('terrazzo', 0, 0, N + 0.5, 3.4, 1.7, 1.0, { solid: true });
    B.box('plaster', 0, 1.7, N + 0.05, 3.6, 2.1, 0.1, { solid: true });
    for (const s of [-1, 1]) {
      B.box('sheesham', s * 1.75, 0, N + 1.8, 0.08, 1.8, 3.6, { solid: true });
      B.box('steel', s * 1.75, 1.8, N + 1.8, 0.06, 0.06, 3.6);
    }
    const kic = M.picture('lib-kic', () => sign('KIC FLOOR UPSTAIRS', { w: 512, h: 64, bg: '#3a3d42', font: 'bold 30px Arial' }), { lit: false });
    B.quad(kic, 0, 3.1, N + 0.12, 2.2, 0.28);
    B.planMark(-1.7, N, 1.7, N + 3.2, 'stair');
    // notice board by the entrance
    const nb = M.picture('lib-notice', () => noticeBoard(161, ['Library hours: 8 am to 2 am', 'Silence please', 'Return books by Friday', 'Thesis submission week', 'Book fair in the SDSB atrium', 'Lost: grey hoodie, ask at desk']));
    B.box('sheesham', -W + 0.05, 1.0, -9.5, 0.06, 1.3, 2.1);
    B.quad(nb, -W + 0.1, 1.65, -9.5, 2.0, 1.25, Math.PI / 2);

    // ceiling light panels on a 3 m grid
    for (let x = -12; x <= 12; x += 3) for (let z = -10.5; z <= 10.5; z += 3) panelLight(B, x, H, z);

    // light: cool office white, a little warmth from the windows
    B.hemi(0xf6f4ee, 0x5a5550, 1.15);
    for (const [x, z] of [[-7, -5], [7, -5], [0, 4], [-8, 6], [8, 7]]) B.point(x, 2.2, z, { color: 0xf4f6ff, intensity: 11, distance: 13 });

    // people
    B.person(7.0, 11.4, 0, 'idle', 'staff');
    B.person(9.0, 11.4, 0, 'phone', 'staff');
    B.person(-2.6, 11.4, 0, 'idle', 'staff');
    const sit = [[-7.8, -8.6, -1, 1], [-7.8, -8.6, 1, -1], [-3.2, -5.6, 0, 1], [3.2, -2.6, -1, -1], [7.8, -5.6, 1, 1], [3.2, -8.6, 0, -1], [-3.2, -2.6, 1, 1]];
    for (const [x, z, o, s] of sit) B.person(x + o * 1.0, z + s * 0.95, s > 0 ? 0 : Math.PI, 'sit');
    B.person(5.2, 5.0, 0, 'sit');
    B.person(8.4, 7.8, Math.PI, 'sitTalk');
    B.person(OX + 1.9, OZ - 0.6, Math.PI / 2 + 0.3, 'idle');
    B.person(-12.0, -7.3, Math.PI, 'idle');
    B.person(12.1, -2.1, 0, 'idle');

    B.interact({
      x: OX, z: OZ + 1.9, r: 1.6, label: 'search the <b>catalogue</b>',
      run: (game) => {
        const books = ['"Calculus" (QA303) · 3 copies on shelf', '"The Wealth of Nations" (HB161) · on loan until Thursday', '"Introduction to Algorithms" (QA76.6) · 1 copy, reference only', '"Lahore: A Sentimental Journey" (DS392) · on shelf, first floor', '"Principles of Economics" (HB171) · 5 copies on shelf'];
        game.notify?.(`OPAC: ${books[Math.floor(Math.random() * books.length)]}`, 4000);
      },
    });
    B.interact({
      x: 7.5, z: 9.3, r: 1.4, label: 'ask at the <b>circulation counter</b>',
      run: (game) => game.notify?.('"Your card is clear. Two books due next week, no fines. Please keep your voice down."', 4000),
    });
  },
};

/** A round window seen from inside: deep circular reveal, dark frame, cross bars, daylight behind. */
function roundWindow(B, x, y, z, r) {
  const g = new THREE.CircleGeometry(r, 32).toNonIndexed();
  B.add('view', g, x, y, z - 0.005, Math.PI);
  const ring = new THREE.RingGeometry(r, r + 0.09, 32).toNonIndexed();
  B.add('black', ring, x, y, z - 0.02, Math.PI);
  const reveal = new THREE.CylinderGeometry(r + 0.12, r + 0.12, 0.08, 32, 1, true).rotateX(Math.PI / 2).toNonIndexed();
  B.add('plaster', reveal, x, y, z - 0.04);
  B.box('black', x, y - r, z - 0.025, 0.04, 2 * r, 0.03);
  B.box('black', x, y - 0.02, z - 0.025, 2 * r, 0.04, 0.03);
}
