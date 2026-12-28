// Academic Block: a stretch of the ground-floor gallery round the central court and one tiered
// lecture room off it. The gallery follows the virtual-walk frame of the Academic Block hall
// (walk1_frame_019): white plaster walls, round grey concrete columns (one ringed by a circular
// wooden bench), a coffered concrete soffit, grey polished floor, charcoal doors with small room
// plates, and the bright court beyond the columns. The lecture room follows the photos from the
// Mubarak Begum Lecture Room opening (academic_naming_24704641-24704790): charcoal doors with room
// numbers like "A-4", white walls, ceiling tiles with recessed lights, a wooden lectern, a green
// board and whiteboards with a projector screen, blue carpet. Tiers and seat counts are a guess.
import { lectern, panelLight, splitAC, frame, monitor } from './furniture.js';
import { sign, noticeBoard, board } from './textures.js';
import { cylGeo } from './kit.js';

// gallery: x -18..12, z -2.6..2.6; lecture room north of it: x -15..1, z -17..-2.6, floor stepping down to the stage
const GX0 = -18, GX1 = 12, GN = -2.6, GS = 2.6, GH = 4.2;
const RX0 = -15, RX1 = 1, RN = -17, STAGE_Y = -1.5, RH = 3.6;
const TIERS = 5, TIER_D = 1.3; // rows of 1.3 m, each 0.3 m above the last
const BLOCKS = [-10.6, -3.4]; // centres of the two seat blocks (aisles at the walls and down the middle)
const SEATS = [];
for (let r = 0; r < TIERS; r++) {
  const z = GN - 1.6 - r * TIER_D, y = -0.3 * (r + 1);
  for (const bx of BLOCKS) for (let k = 0; k < 6; k++) SEATS.push({ x: bx + (k - 2.5) * 0.9, z: z + 0.25, y });
}

const spots = {
  entrance: { x: GX1 - 1.8, z: 0, heading: Math.PI / 2 },
  corridor: { x: -6, z: 0.6, heading: Math.PI / 2 },
  bench: { x: -1.4, z: 0.7, heading: -Math.PI / 2 },
  door: { x: -7, z: GN - 0.6, heading: 0 },
  lectern: { x: -7, z: RN + 3.0, heading: Math.PI, y: STAGE_Y },
  board: { x: -7, z: RN + 1.4, heading: Math.PI, y: STAGE_Y },
};
SEATS.forEach((s, i) => { spots[`seat${i + 1}`] = { x: s.x, z: s.z, heading: 0, y: s.y }; });

export default {
  id: 'academic',
  name: 'Academic Block',
  sub: 'Gallery and Lecture Room A-4',
  building: 'r2379800',
  door: { mode: 'portico', pick: 0, w: 2.6 },
  extent: [Math.min(GX0, RX0), RN, GX1, GS + 1.5, GH],
  entry: spots.entrance,
  exitAt: { x: GX1 - 0.7, z: 0 },
  views: [[10, 0.2, Math.PI / 2, -0.08], [-12, 1.2, -Math.PI / 2, -0.1], [-7, -4.0, 0, -0.18, -0.3], [-10, RN + 2.2, Math.PI + 0.35, 0.02, STAGE_Y]],
  spots,

  build(B, { M }) {
    // ---- gallery
    B.room(GX0, GN, GX1, GS, 0, GH);
    B.slab('corridorStone', GX0, GN, GX1, GS + 1.5, 0);
    B.slab('coffer', GX0, GN, GX1, GS + 1.5, GH, { down: true });
    B.solid((GX0 + GX1) / 2, GH, 0, GX1 - GX0 + 2, 0.5, 12);
    // floor slab with a hole over the lecture room: three solid pieces
    B.solid((GX0 + GX1) / 2, -0.5, 0, GX1 - GX0, 0.5, GS - GN + 3);
    // court side: open between columns onto the bright court (a parapet keeps you in)
    B.wall('plaster', 'z', GX1 + 0.12, GN, GS + 1.5, 0, GH, 0.25, [{ at: 0, w: 2.6, h: 2.7 }]);
    B.wall('plaster', 'z', GX0 - 0.12, GN, GS + 1.5, 0, GH, 0.25);
    for (let x = GX0 + 2; x < GX1; x += 4) {
      B.add('concrete', cylGeo(0.3, 0.3, GH, 20), x, 0, GS + 0.6);
      B.solid(x, 0, GS + 0.6, 0.6, GH, 0.6);
      B.planMark(x - 0.3, GS + 0.3, x + 0.3, GS + 0.9, 'block');
    }
    B.box('concrete', (GX0 + GX1) / 2, 0, GS + 1.4, GX1 - GX0, 0.5, 0.3, { solid: true });
    B.solid((GX0 + GX1) / 2, 0, GS + 1.5, GX1 - GX0, GH, 0.2); // you cannot step out into the court here
    B.box('concrete', (GX0 + GX1) / 2, GH - 0.6, GS + 0.6, GX1 - GX0, 0.6, 0.7);
    // the court beyond: a bright view with a strip of the fountain court's tiles
    B.quad('view', (GX0 + GX1) / 2, GH / 2, GS + 3.2, GX1 - GX0, GH + 1, Math.PI);
    B.slab('terrazzo', GX0, GS + 1.55, GX1, GS + 3.2, 0.02);
    // the north wall with the room doors
    const doors = [[-14, 'A-2'], [-7, 'A-4'], [2, 'A-6'], [8, 'A-8']];
    B.wall('plaster', 'x', GN - 0.12, GX0, GX1, 0, GH, 0.25, doors.map(([at]) => ({ at, w: 1.6, h: 2.4 })));
    for (const [at, num] of doors) {
      B.frame('charcoal', 'x', GN - 0.12, at, 0, 1.6, 2.4, 0.3, 0.07);
      if (num !== 'A-4') {
        B.box('charcoal', at, 0, GN - 0.1, 1.5, 2.36, 0.06, { solid: true });
        B.box('steel', at + 0.55, 1.0, GN + 0.06, 0.18, 0.03, 0.04);
      } else {
        B.box('charcoal', at - 0.6, 0, GN - 0.55, 0.06, 2.36, 0.75); // open leaf
      }
      const plate = M.picture(`ab-${num}`, () => sign(num, { w: 128, h: 64, bg: '#f2f2ee', fg: '#1f3d7a', font: 'bold 38px Arial' }));
      B.quad(plate, at + 1.15, 1.6, GN + 0.02, 0.3, 0.15);
    }
    const lr = M.picture('ab-lr', () => sign('LECTURE ROOM', { w: 512, h: 80, bg: '#1f3d7a', fg: '#fff', font: 'bold 40px Arial', sub: 'A-4' }), { lit: false, glow: 1.05 });
    B.quad(lr, -7, 2.8, GN + 0.03, 1.4, 0.28);
    // notice boards between the doors
    const flyers = [
      ['Debating society tryouts Thursday 5 pm', 'Lost: blue steel water bottle', 'Hiking trip to Nathia Gali', 'Quiz bowl round 2', 'Course drop deadline Friday', 'Room for rent near DHA gate', 'Photography walk: old city', 'Robotics club meet-up'],
      ['Career fair in the Sports Complex', 'Peer tutoring: calculus', 'Literary society open mic', 'Blood drive at the Health Centre', 'Inter-hostel cricket final', 'Lost: black umbrella', 'Music society jam night', 'Exam schedule posted'],
    ];
    [[-10.5, 0], [5, 1]].forEach(([x, i]) => {
      const nb = M.picture(`ab-notice-${i}`, () => noticeBoard(170 + i, flyers[i]));
      B.box('teak', x, 1.0, GN + 0.02, 2.6, 1.6, 0.05);
      B.quad(nb, x, 1.8, GN + 0.06, 2.5, 1.5);
    });
    // the column with the round wooden bench (walk1_frame_019) and a free-standing one
    B.add('concrete', cylGeo(0.32, 0.32, GH, 20), -1.4, 0, 0);
    B.add('teak', cylGeo(1.05, 1.05, 0.06, 28), -1.4, 0.42, 0);
    B.add('steelDark', cylGeo(0.9, 0.9, 0.42, 28), -1.4, 0, 0);
    B.solid(-1.4, 0, 0, 2.0, 0.46, 2.0);
    B.solid(-1.4, 0, 0, 0.64, GH, 0.64);
    B.blocker(-1.4, 0, 0, 0.64, GH, 0.64);
    B.planMark(-2.4, -1, -0.4, 1, 'seat');
    // a dustbin and a water cooler
    B.add('steelDark', cylGeo(0.22, 0.2, 0.7, 14), 10.6, 0, GN + 0.4);
    B.box('plastic', 11.3, 0, GN + 0.35, 0.4, 1.05, 0.4, { solid: true });
    // downlights in the coffers
    for (let x = GX0 + 1.6; x < GX1; x += 3.2) B.add('lamp', cylGeo(0.12, 0.12, 0.01, 12), x, GH - 0.02, -0.4);

    // ---- lecture room: the floor steps down from the gallery door to the stage
    B.room(RX0, RN, RX1, GN, STAGE_Y, RH);
    B.room(-8.2, GN - 0.2, -5.8, GN + 0.2, 0, 2.4); // the doorway
    B.slab('carpetBlue', RX0, RN, RX1, RN + 3.6, STAGE_Y);
    for (let r = 0; r < TIERS; r++) {
      const z1 = GN - r * TIER_D, z0 = z1 - TIER_D, y = -0.3 * r;
      const yTop = r === 0 ? 0 : y;
      B.box('carpetBlue', (RX0 + RX1) / 2, STAGE_Y, (z0 + z1) / 2, RX1 - RX0, yTop - STAGE_Y, TIER_D, { solid: true });
    }
    B.slab('ceiling', RX0, RN, RX1, GN, RH, { down: true });
    B.solid((RX0 + RX1) / 2, RH, (RN + GN) / 2, RX1 - RX0 + 1, 0.5, GN - RN + 1);
    B.solid((RX0 + RX1) / 2, STAGE_Y - 0.5, (RN + GN) / 2, RX1 - RX0 + 1, 0.5, GN - RN + 1);
    B.wall('plaster', 'z', RX0 - 0.12, RN, GN, STAGE_Y, RH - STAGE_Y, 0.25, [-14, -10.5, -7].map((at) => ({ at, w: 2.2, y0: 1.6, h: 2.0 })));
    for (const at of [-14, -10.5, -7]) B.windowIn('z', RX0 - 0.12, at, STAGE_Y + 1.6, 2.2, 2.0, -1, { mullions: 1 });
    // blinds half down
    for (const at of [-14, -10.5, -7]) B.box('plastic', RX0 + 0.08, STAGE_Y + 3.0, at, 0.04, 0.6, 2.2);
    B.wall('plaster', 'z', RX1 + 0.12, RN, GN, STAGE_Y, RH - STAGE_Y, 0.25);
    B.wall('plaster', 'x', RN - 0.12, RX0, RX1, STAGE_Y, RH - STAGE_Y, 0.25);
    // front wall: green board in the middle, whiteboards either side, projector screen above
    B.box('sheesham', -7, STAGE_Y + 0.85, RN + 0.05, 6.4, 1.5, 0.06);
    B.quad(M.picture('ab-chalk', () => board('green', 171)), -7, STAGE_Y + 1.6, RN + 0.09, 6.2, 1.36);
    for (const s of [-1, 1]) {
      B.box('steel', -7 + s * 5.0, STAGE_Y + 0.9, RN + 0.04, 3.0, 1.3, 0.04);
      B.quad(M.picture(`ab-wb-${s}`, () => board('white', 172 + s)), -7 + s * 5.0, STAGE_Y + 1.55, RN + 0.07, 2.9, 1.2);
    }
    B.box('white', -7, STAGE_Y + 4.3, RN + 0.3, 4.2, 0.12, 0.14);
    B.quad(M.picture('ab-screen', () => sign('', { w: 64, h: 64, bg: '#eeeee8' })), -7, STAGE_Y + 3.3, RN + 0.33, 3.8, 1.9);
    B.box('plastic', -7, RH - 0.3, RN + 6.5, 0.4, 0.15, 0.35); // projector
    // the lectern and the instructor's desk, on the stage
    B.dy = STAGE_Y;
    lectern(B, -7, RN + 3.6, Math.PI);
    B.dy = 0;
    B.box('teak', -10.5, STAGE_Y, RN + 3.2, 2.2, 0.76, 0.8, { solid: true });
    monitor(B, -10.2, STAGE_Y + 0.98, RN + 3.3, Math.PI);
    // rows: continuous wooden desks and blue chairs on each tier, two aisles
    for (let r = 0; r < TIERS; r++) {
      const z = GN - 1.6 - r * TIER_D, y = -0.3 * (r + 1);
      for (const bx of BLOCKS) {
        B.box('oakPale', bx, y + 0.74, z - 0.35, 5.6, 0.04, 0.45);
        B.box('teak', bx, y, z - 0.55, 5.6, 0.74, 0.04);
        B.solid(bx, y, z - 0.35, 5.6, 0.78, 0.45);
        for (let k = 0; k < 6; k++) {
          const x = bx + (k - 2.5) * 0.9;
          const F = frame(x, z + 0.25, 0);
          const [cx, cz] = F(0, 0);
          B.box('navyFabric', cx, y + 0.42, cz, 0.48, 0.07, 0.46);
          B.box('navyFabric', cx, y + 0.48, cz + 0.22, 0.46, 0.5, 0.06);
          B.box('black', cx, y, cz, 0.06, 0.42, 0.06);
        }
      }
    }
    B.planMark(RX0, RN, RX1, RN + 3.6, 'floor');
    for (let r = 0; r < TIERS; r++) for (const bx of [-10.6, -3.4]) B.planMark(bx - 2.8, GN - 1.9 - r * TIER_D, bx + 2.8, GN - 1.5 - r * TIER_D, 'seat');
    for (let x = RX0 + 2; x < RX1; x += 3) for (let z = RN + 2; z < GN; z += 3) panelLight(B, x, RH, z);
    splitAC(B, RX1 - 0.15, 2.6, -9, Math.PI / 2);
    splitAC(B, RX0 + 0.15, 2.6, RN + 2, -Math.PI / 2);

    // light
    B.hemi(0xf8f6f0, 0x5d5852, 1.0);
    for (const [x, z] of [[-14, 0], [-4, 0], [6, 0]]) B.point(x, 3.1, z, { color: 0xfff6e8, intensity: 20, distance: 12 });
    B.point(-7, 2.2, 3.6, { color: 0xf2f6ff, intensity: 14, distance: 10 }); // daylight from the court
    for (const [x, z] of [[-11, -12], [-3, -12], [-7, -6]]) B.point(x, 1.9, z, { color: 0xf4f6ff, intensity: 15, distance: 12 });

    // people: a professor at the lectern, students in the rows, two in the gallery
    B.person(-7, RN + 2.9, Math.PI, 'talk', 'civ', STAGE_Y);
    const taken = [1, 4, 8, 13, 15, 18, 22, 27, 30, 34, 41, 45, 50, 56];
    for (const i of taken) { const s = SEATS[i]; if (s) B.person(s.x, s.z, 0, 'sit', 'civ', s.y); }
    B.person(-11, 1.2, 1.2, 'phone');
    B.person(4.5, -1.4, 2.6, 'talk');
    B.person(5.3, -0.9, -0.8, 'talk');
    B.person(-1.4, 1.05, Math.PI, 'sit');

    B.interact({ x: -7, z: RN + 3.0, y: STAGE_Y, r: 1.2, label: 'read the <b>lecture notes</b> on the lectern', run: (game) => game.notify?.('ECON 100, week 9: "Opportunity cost is the value of the next best thing you gave up, like this lecture."', 5000) });
  },
};
