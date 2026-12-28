// SSE (Syed Babar Ali School of Science and Engineering) entrance atrium and a teaching lab.
// From the photos of the entrance and labs on the SBASSE visits page (sse_visit_03/09/12/13/14) and
// the Kaargah extension (sse_kaargah_k1-k3): tall cream stone piers, a glass entrance wall with
// black mullions, a pale polished stone floor with darker bands, an ornamental panel over the inner
// doors (the real one carries calligraphy; ours is an original geometric pattern), wide stone
// stairs to a gallery, and labs behind glass with black epoxy bench tops on pale wood cabinets,
// monitors and stools. The 4.6 m storey height is the building's (old.lums.edu.pk/node/36: five
// storeys in a 25.6 m block); the atrium being double height is a guess.
import * as THREE from 'three';
import { stool, monitor, ledStrip, panelLight } from './furniture.js';
import { sign, starPanel, board, noticeBoard } from './textures.js';
import { cylGeo } from './kit.js';

const W = 12, N = -10, S = 10, H = 9.2, MEZ = 4.6; // atrium; gallery along the north side at 4.6 m
const LX0 = W, LX1 = W + 11, LZ0 = -9, LZ1 = 7, LH = 4.0; // the lab, east of the atrium behind glass
const STAIR_X = -10, STEP = 0.1533, RUN = 0.3, NSTEP = 30; // 30 risers of 15.3 cm up to the gallery

export default {
  id: 'sse-atrium',
  name: 'SSE',
  sub: 'Atrium and the Physics Teaching Lab',
  building: 'w66309110',
  door: { mode: 'colonnade', w: 2.6 },
  extent: [-W, N, LX1, S, H],
  entry: { x: 0, z: S - 1.8, heading: 0 },
  exitAt: { x: 0, z: S - 0.7 },
  views: [[0, 7.4, 0, 0.05], [-3, -2, -2.5, 0.12], [6, 2, Math.PI / 2 + 0.6, -0.05], [-4, -7.5, -Math.PI / 2 - 0.4, -0.25, MEZ], [20, 5, 0.6, -0.12]],
  spots: {
    entrance: { x: 0, z: S - 1.8, heading: 0 },
    desk: { x: 6.5, z: 6.2, heading: -Math.PI / 2 },
    stairs: { x: STAIR_X, z: 4.2, heading: 0 },
    gallery: { x: -2, z: -7.5, heading: Math.PI, y: MEZ },
    lab: { x: 17, z: 0, heading: Math.PI / 2 },
    bench: { x: 18.5, z: -3.2, heading: 0 },
    panel: { x: 0, z: N + 2.5, heading: 0 },
  },

  build(B, { M }) {
    // ---- atrium shell
    B.room(-W, N, W, S, 0, H);
    B.slab('marble', -W, N, W, S, 0);
    // dark border bands on the floor (sse_visit_12)
    for (const z of [N + 0.6, S - 0.6]) B.slab('marbleDark', -W, z - 0.3, W, z + 0.3, 0.003);
    for (const x of [-W + 0.6, W - 0.6]) B.slab('marbleDark', x - 0.3, N, x + 0.3, S, 0.003);
    B.slab('marbleDark', -3, -2.2, 3, 3.8, 0.003);
    B.slab('marble', -2.6, -1.8, 2.6, 3.4, 0.006);
    B.slab('plaster', -W, N, W, S, H, { down: true });
    B.solid(0, -0.5, 0, 2 * W + 30, 0.5, 2 * S + 2);
    B.solid(0, H, 0, 2 * W + 2, 0.5, 2 * S + 2);
    // south: the glass entrance wall, stone piers between the panes
    const bays = [-9, -4.5, 0, 4.5, 9];
    B.wall('stone', 'x', S + 0.15, -W, W, 0, H, 0.3, bays.map((at) => ({ at, w: 3.6, y0: 0, h: 7.4 })));
    for (const at of bays) {
      if (at === 0) {
        for (const s of [-1, 1]) B.box('glassDark', s * 0.65, 0, S + 0.1, 1.2, 2.6, 0.04);
        B.frame('black', 'x', S + 0.1, 0, 0, 2.6, 2.6, 0.2, 0.08);
        B.quad('view', 0, 5.0, S + 0.35, 3.6, 4.8, Math.PI);
        B.box('glass', 0, 2.6, S + 0.12, 3.6, 4.8, 0.03);
        B.box('black', 0, 2.6, S + 0.12, 3.6, 0.1, 0.12);
      } else {
        B.windowIn('x', S + 0.15, at, 0, 3.6, 7.4, 1, { mullions: 1 });
        B.box('glass', at, 0, S + 0.12, 3.6, 7.4, 0.03, { solid: true });
        B.box('black', at, 3.7, S + 0.12, 3.6, 0.08, 0.12);
      }
    }
    B.wall('stone', 'z', -W - 0.15, N, S, 0, H, 0.3);
    B.wall('stone', 'x', N - 0.15, -W, W, 0, H, 0.3, [{ at: 0, w: 3.2, h: 2.8 }]);
    // the inner doors on the north wall with the ornamental panel above
    for (const s of [-1, 1]) B.box('glassDark', s * 0.78, 0, N + 0.02, 1.5, 2.8, 0.05, { solid: true });
    B.frame('black', 'x', N + 0.02, 0, 0, 3.2, 2.8, 0.25, 0.08);
    B.box('brass', 0, 2.95, N + 0.05, 4.6, 1.5, 0.06);
    B.quad(M.picture('sse-panel', () => starPanel(141)), 0, 3.7, N + 0.09, 4.4, 1.3);
    // east wall: stone at the ends, the lab's glass partition in the middle
    B.wall('stone', 'z', W + 0.15, N, S, 0, H, 0.3, [{ at: (LZ0 + LZ1) / 2, w: LZ1 - LZ0, h: LH }]);
    // stone piers standing free in the atrium (the cream grid), two rows
    for (const x of [-6, 6]) for (const z of [-2.5, 4.5]) {
      B.box('stone', x, 0, z, 1.0, H, 1.0, { solid: true, cam: true });
      B.planMark(x - 0.5, z - 0.5, x + 0.5, z + 0.5, 'block');
    }
    // high windows (clerestory) on the west wall
    B.box('stone', -W + 0.02, MEZ + 0.3, 2, 0.05, 0.3, 14);

    // ---- gallery along the north side, reached by the stone stair on the west wall
    const GZ1 = N + 4.4;
    B.box('stone', 0, MEZ - 0.35, (N + GZ1) / 2, 2 * W, 0.35, GZ1 - N, { solid: true });
    B.slab('marble', -W, N, W, GZ1, MEZ + 0.002);
    B.room(-W, N, W, GZ1, MEZ, H);
    // glass balustrade on brass posts
    B.box('glass', 1.4, MEZ, GZ1 - 0.05, 2 * W - 5.2, 1.05, 0.03, { solid: true });
    B.box('brass', 1.4, MEZ + 1.05, GZ1 - 0.05, 2 * W - 5.2, 0.05, 0.06);
    for (let x = -9; x <= W; x += 2.4) B.box('steel', x, MEZ, GZ1 - 0.05, 0.05, 1.05, 0.05);
    // fascia lettering on the gallery edge
    const letters = M.picture('sse-letters', () => sign('SCHOOL OF SCIENCE & ENGINEERING', { w: 1024, h: 80, bg: '#d9d1c3', fg: '#6e5a32', font: 'bold 50px Georgia, serif' }));
    B.quad(letters, 1.4, MEZ - 0.2, GZ1 + 0.01, 11, 0.4);
    // underside lights
    for (let x = -8; x <= 10; x += 3) B.add('lampCool', cylGeo(0.1, 0.1, 0.01, 12), x, MEZ - 0.36, N + 2.2);
    // stair: 30 stone steps going north along the west wall, up to the gallery
    for (let k = 0; k < NSTEP; k++) {
      const z = GZ1 + (NSTEP - k) * RUN - RUN / 2;
      B.box('stone', STAIR_X, 0, z, 3.6, STEP * (k + 1), RUN, { solid: true });
    }
    B.box('glass', STAIR_X + 1.85, 0.8, GZ1 + (NSTEP * RUN) / 2, 0.03, MEZ, NSTEP * RUN + 0.2);
    B.box('brass', STAIR_X + 1.85, 0.9, GZ1 + (NSTEP * RUN) / 2, 0.06, 0.05, NSTEP * RUN + 0.2, { ry: 0 });
    B.solid(STAIR_X + 1.9, 0, GZ1 + (NSTEP * RUN) / 2, 0.1, MEZ + 1, NSTEP * RUN);
    B.room(STAIR_X - 1.8, GZ1, STAIR_X + 1.8, GZ1 + NSTEP * RUN, 0, H);
    B.planMark(STAIR_X - 1.8, GZ1, STAIR_X + 1.8, GZ1 + NSTEP * RUN, 'stair');
    B.planMark(-W, N, W, GZ1, 'seat');
    // on the gallery: benches and a notice board
    for (const x of [-4, 2, 8]) B.box('oakPale', x, MEZ, N + 0.8, 2.2, 0.45, 0.5, { solid: true });
    B.box('teak', -9, MEZ + 1.0, N + 0.05, 2.6, 1.6, 0.05);
    B.quad(M.picture('sse-notice', () => noticeBoard(181, ['Robotics club: drone build night', 'Physics colloquium Wednesday 4 pm', 'Kaargah open lab hours', 'Hackathon sign-ups', 'Lost: TI-84 calculator', 'Chem lab safety briefing'])), -9, MEZ + 1.8, N + 0.09, 2.5, 1.5);

    // ---- reception / security desk by the entrance
    B.box('stone', 6.5, 0, 6.2, 0.7, 1.1, 2.6, { solid: true });
    B.box('marbleDark', 6.5, 1.1, 6.2, 0.8, 0.04, 2.7);
    monitor(B, 6.75, 1.3, 6.2, Math.PI / 2);
    B.planMark(6.1, 4.9, 6.9, 7.5, 'counter');
    // a pair of benches and planters
    for (const z of [-4.5, 1.5]) B.box('oakPale', -W + 0.6, 0, z, 0.5, 0.45, 2.2, { solid: true });
    for (const [x, z] of [[-3.5, 7.6], [3.5, 7.6]]) {
      B.add('stone', cylGeo(0.42, 0.36, 0.7, 18), x, 0, z);
      B.add('leaf', new THREE.IcosahedronGeometry(0.5, 1).toNonIndexed(), x, 1.0, z, 0, 1, 1.3, 1);
      B.solid(x, 0, z, 0.8, 0.7, 0.8);
    }
    // ceiling: long light strips across the atrium
    for (const z of [-6, -1, 4, 8]) ledStrip(B, 0, H, z, 20, 0);

    // ---- the lab behind glass
    B.room(LX0, LZ0, LX1, LZ1, 0, LH);
    B.slab('terrazzo', LX0, LZ0, LX1, LZ1, 0);
    B.slab('ceiling', LX0, LZ0, LX1, LZ1, LH, { down: true });
    B.solid((LX0 + LX1) / 2, LH, (LZ0 + LZ1) / 2, LX1 - LX0, 0.4, LZ1 - LZ0);
    B.room(W - 0.4, 0.6, W + 0.4, 2.4, 0, 2.4); // the glass door
    // glass partition with black frames, a door gap at z 0.6..2.4
    for (const [z0, z1] of [[LZ0, 0.6], [2.4, LZ1]]) {
      B.box('glass', W + 0.05, 0, (z0 + z1) / 2, 0.03, LH, z1 - z0, { solid: true });
      for (let z = z0; z <= z1 + 0.01; z += (z1 - z0) / Math.max(1, Math.round((z1 - z0) / 1.6))) B.box('black', W + 0.05, 0, z, 0.08, LH, 0.06);
    }
    B.box('black', W + 0.05, 2.4, 1.5, 0.08, 0.06, 1.8);
    B.box('black', W + 0.05, 1.0, (LZ0 + LZ1) / 2, 0.06, 0.06, LZ1 - LZ0);
    B.wall('plaster', 'x', LZ0 - 0.12, LX0, LX1, 0, LH, 0.25);
    B.wall('plaster', 'x', LZ1 + 0.12, LX0, LX1, 0, LH, 0.25);
    B.wall('plaster', 'z', LX1 + 0.12, LZ0, LZ1, 0, LH, 0.25, [-5, -1, 3].map((at) => ({ at, w: 2.4, y0: 1.1, h: 2.2 })));
    for (const at of [-5, -1, 3]) B.windowIn('z', LX1 + 0.12, at, 1.1, 2.4, 2.2, 1, { mullions: 1 });
    // two bench islands: pale wood cabinets, black epoxy tops, a shelf with gear (sse_visit_13/14)
    for (const z of [-3.6, 2.2]) {
      const x = (LX0 + LX1) / 2 + 0.5;
      B.box('oakPale', x, 0, z, 6.4, 0.86, 1.4, { solid: true, cam: false });
      B.box('epoxy', x, 0.86, z, 6.6, 0.04, 1.5);
      B.box('oakPale', x, 0.9, z, 6.4, 0.7, 0.05);
      B.box('oakPale', x, 1.55, z, 6.4, 0.03, 0.35);
      for (let k = -2; k <= 2; k += 2) monitor(B, x + k * 1.2, 1.1, z - 0.45, 0);
      for (const o of [-2.4, -0.8, 0.8, 2.4]) for (const s of [-1, 1]) stool(B, x + o, z + s * 1.1, 0.62);
      // instruments on the bench: an oscilloscope, a power supply, a breadboard
      B.box('steelDark', x - 1.8, 0.9, z + 0.35, 0.36, 0.2, 0.28);
      B.box('screen', x - 1.8, 0.95, z + 0.21, 0.2, 0.1, 0.002);
      B.box('plastic', x + 0.6, 0.9, z + 0.4, 0.3, 0.14, 0.22);
      B.box('whiteTop', x + 1.7, 0.9, z + 0.3, 0.3, 0.02, 0.2);
      B.planMark(x - 3.2, z - 0.7, x + 3.2, z + 0.7, 'counter');
    }
    // fume hood and wall bench along the north wall, whiteboard on the south
    B.box('oakPale', 18, 0, LZ0 + 0.4, 6, 0.9, 0.7, { solid: true });
    B.box('epoxy', 18, 0.9, LZ0 + 0.4, 6.1, 0.04, 0.75);
    B.box('whiteTop', 21.5, 0.9, LZ0 + 0.45, 1.6, 1.5, 0.8, { solid: true });
    B.box('glass', 21.5, 1.1, LZ0 + 0.04, 1.4, 0.8, 0.02);
    B.box('steel', 21.5, 2.4, LZ0 + 0.45, 1.0, 1.0, 0.6);
    B.box('steel', 18, 2.0, LZ0 + 0.2, 6, 0.03, 0.35);
    B.box('steel', LX0 + 4.5, 0.9, LZ1 - 0.05, 3.2, 1.3, 0.04);
    B.quad(M.picture('sse-wb', () => board('white', 182)), LX0 + 4.5, 1.55, LZ1 - 0.08, 3.1, 1.2, Math.PI);
    const lab = M.picture('sse-lab', () => sign('PHYSICS TEACHING LAB', { w: 512, h: 64, bg: '#1f3d7a', font: 'bold 30px Arial' }), { lit: false });
    B.quad(lab, W - 0.05, 3.2, 4.5, 2.4, 0.3, -Math.PI / 2);
    for (let x = LX0 + 1.5; x < LX1; x += 3) for (let z = LZ0 + 2; z < LZ1; z += 3) panelLight(B, x, LH, z);

    // ---- light
    B.hemi(0xfdf7ee, 0x6a6155, 0.9);
    B.point(0, 6.5, 2, { color: 0xfff1e0, intensity: 45, distance: 20 });
    B.point(-7, 3.6, 6, { color: 0xeef4ff, intensity: 26, distance: 13 }); // daylight through the glass wall
    B.point(7, 3.6, 6, { color: 0xeef4ff, intensity: 26, distance: 13 });
    B.point(0, 3.8, N + 2.2, { color: 0xffe6c4, intensity: 22, distance: 10 });
    B.point(0, MEZ + 3.4, N + 2.2, { color: 0xfff1e0, intensity: 20, distance: 12 });
    B.point(17.5, 2.3, -1, { color: 0xf4f6ff, intensity: 16, distance: 13 });

    // ---- people
    B.person(7.3, 6.2, Math.PI / 2, 'idle', { sex: 'm', outfit: 'guard', shirt: '#2f3d55', pants: '#262d3b', shoes: '#151515', cap: true, capColor: '#1d2433', bag: null, hairCut: 'buzzed' });
    B.person(-2.5, 0.6, 2.2, 'talk');
    B.person(-1.8, -0.4, -0.2, 'talk');
    B.person(-3.2, -0.3, 0.9, 'foldArms');
    B.person(3.6, -6.5, 0.5, 'phone');
    B.person(2.0, -8.6, Math.PI, 'sit', 'civ', MEZ);
    const lx = (LX0 + LX1) / 2 + 0.5;
    B.person(lx - 0.8, -3.6 - 1.1, 0, 'sit');
    B.person(lx + 0.8, 2.2 + 1.1, Math.PI, 'sit');
    B.person(lx + 2.4, -3.6 - 1.1, 0, 'sit');
    B.person(21.2, LZ0 + 1.5, Math.PI, 'idle');

    B.interact({ x: 6.5, z: 6.2 - 0.1 + 0, r: 1.6, label: 'talk to the <b>guard</b>', run: (game) => game.notify?.('"ID card? ... Fine, go ahead. Labs close at ten."', 3500) });
    B.interact({ x: lx - 1.8, z: -3.6 - 1.0, r: 1.2, label: 'look at the <b>oscilloscope</b>', run: (game) => game.notify?.('A clean 50 Hz sine wave. Somebody finished their lab early.', 3500) });
  },
};
