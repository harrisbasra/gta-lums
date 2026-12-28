// M5 (Male Hostel 5): a stretch of corridor and a two-person room. Harris lives in M5 (CAST in
// src/player/character.js); the bed is a save point. The corridor follows the hostel corridor photo
// on the LUMS summer-school facilities page (summer_hos): bare brick walls, a polished terrazzo floor,
// small ceiling lights and doors in recessed frames. LUMS allows at most two residents per room
// (Daily Student, M5 room allocation note); the room's size (3.9 x 5.4 m), furniture and the split
// AC are a guess from typical Pakistani university hostels and the women's hostel article
// (english.aaj.tv/news/30293569: rooms with air conditioning and whiteboards). Posters are original.
import { bed, desk, cupboard, splitAC, woodChair } from './furniture.js';
import { poster, sign, board } from './textures.js';
import { cylGeo } from './kit.js';

// corridor along z (x -1.1..1.1), the room east of it
const CX = 1.1, CN = -15, CS = 2, CH = 3.0;
const RX0 = CX, RX1 = 5.0, RN = -11.4, RS = -6.0, RH = 3.05;
const DOOR_Z = -6.9; // the room door in the corridor's east wall

export default {
  id: 'hostel-room',
  name: 'M5',
  sub: 'Room 214, Male Hostel 5',
  building: 'w61594972',
  // the entrance faces the hostel road to the south-west (towards M7 and the Sports Complex)
  door: { mode: 'target', target: [150, -30], minL: 4 },
  extent: [-CX, CN, RX1, CS, RH],
  entry: { x: 0, z: CS - 1.4, heading: 0 },
  exitAt: { x: 0, z: CS - 0.55 },
  views: [[0, 0.6, 0, -0.05], [0.0, DOOR_Z, -Math.PI / 2, -0.12], [2.2, (RN + RS) / 2, -Math.PI / 2, -0.2], [4.3, RS - 1.6, 2.3, -0.15], [4.3, RN + 2.2, 0.9, -0.15]],
  spots: {
    entrance: { x: 0, z: CS - 1.4, heading: 0 },
    corridor: { x: 0, z: -4, heading: 0 },
    door: { x: 0.2, z: DOOR_Z, heading: -Math.PI / 2 },
    bed: { x: 3.3, z: RN + 1.3, heading: Math.PI },
    desk: { x: 3.7, z: RS - 1.8, heading: -Math.PI / 2 },
    window: { x: RX1 - 0.8, z: (RN + RS) / 2, heading: -Math.PI / 2 },
  },

  build(B, { M }) {
    // ---- corridor
    B.room(-CX, CN, CX, CS, 0, CH);
    B.slab('corridorStone', -CX, CN, CX, CS, 0);
    B.slab('plaster', -CX, CN, CX, CS, CH, { down: true });
    B.solid(0, -0.5, -5, 14, 0.5, 24);
    B.solid(0, CH, -5, 14, 0.5, 24);
    const doorsW = [-2.2, -9.5, -12.8], doorsE = [-2.2, -12.8];
    B.wall('brick', 'z', -CX - 0.12, CN, CS, 0, CH, 0.25, doorsW.map((at) => ({ at, w: 1.0, h: 2.2 })));
    B.wall('brick', 'z', CX + 0.12, CN, CS, 0, CH, 0.25, [...doorsE, DOOR_Z].map((at) => ({ at, w: 1.0, h: 2.2 })));
    B.wall('brick', 'x', CS + 0.12, -CX, CX, 0, CH, 0.25, [{ at: 0, w: 1.4, h: 2.4 }]);
    B.wall('brick', 'x', CN - 0.12, -CX, CX, 0, CH, 0.25, [{ at: 0, w: 1.2, y0: 0.9, h: 1.5 }]);
    B.windowIn('x', CN - 0.12, 0, 0.9, 1.2, 1.5, -1, { mullions: 1 });
    B.box('glassDark', 0, 0, CS + 0.05, 1.4, 2.4, 0.04);
    // closed room doors (teak in a concrete frame) with numbers
    const nums = { '-2.2w': '211', '-9.5w': '215', '-12.8w': '217', '-2.2e': '212', '-12.8e': '218' };
    for (const [list, side] of [[doorsW, -1], [doorsE, 1]]) for (const at of list) {
      B.box('teak', side * (CX + 0.06), 0, at, 0.06, 2.2, 0.96, { solid: true });
      B.frame('concrete', 'z', side * (CX + 0.12), at, 0, 1.0, 2.2, 0.3, 0.07);
      B.box('steel', side * (CX + 0.02), 1.0, at + 0.32, 0.04, 0.03, 0.14);
      const n = nums[`${at}${side < 0 ? 'w' : 'e'}`];
      B.quad(M.picture(`m5-${n}`, () => sign(n, { w: 128, h: 48, bg: '#e9e4d8', fg: '#333', font: 'bold 30px Arial' })), side * (CX - 0.0) - side * 0.01, 1.75, at - 0.7, 0.24, 0.1, side < 0 ? Math.PI / 2 : -Math.PI / 2);
    }
    B.frame('concrete', 'z', CX + 0.12, DOOR_Z, 0, 1.0, 2.2, 0.3, 0.07);
    B.box('teak', CX + 0.45, 0, DOOR_Z - 0.52, 0.9, 2.2, 0.05); // our door, open into the room
    B.quad(M.picture('m5-214', () => sign('214', { w: 128, h: 48, bg: '#e9e4d8', fg: '#333', font: 'bold 30px Arial' })), CX - 0.01, 1.75, DOOR_Z + 0.7, 0.24, 0.1, -Math.PI / 2);
    // ceiling lights, a fire extinguisher, a water cooler at the end
    for (let z = CS - 2; z > CN; z -= 3.2) B.add('lamp', cylGeo(0.13, 0.13, 0.04, 14), 0, CH - 0.04, z);
    B.add('redRope', cylGeo(0.08, 0.08, 0.55, 12), -CX + 0.12, 0.9, -5.5);
    B.box('plastic', 0.7, 0, CN + 0.35, 0.4, 1.05, 0.4, { solid: true });
    const rules = M.picture('m5-rules', () => sign('Quiet hours 11 pm to 7 am', { w: 512, h: 80, bg: '#f2efe6', fg: '#222', font: 'bold 32px Arial', sub: 'Hostel office, ground floor' }));
    B.quad(rules, -CX + 0.01, 1.7, -6.0, 0.9, 0.16, Math.PI / 2);

    // ---- the room
    B.room(RX0, RN, RX1, RS, 0, RH);
    B.room(CX - 0.2, DOOR_Z - 0.5, CX + 0.4, DOOR_Z + 0.5, 0, 2.2);
    B.slab('terrazzo', RX0, RN, RX1, RS, 0);
    B.slab('plasterWarm', RX0, RN, RX1, RS, RH, { down: true });
    B.wall('plasterWarm', 'x', RN - 0.12, RX0, RX1, 0, RH, 0.25);
    // the corridor wall is bare brick on the corridor side only: plaster on the room side
    B.wall('plasterWarm', 'z', CX + 0.37, RN, RS, 0, RH, 0.05, [{ at: DOOR_Z, w: 1.0, h: 2.2 }], { solid: false });
    B.wall('plasterWarm', 'x', RS + 0.12, RX0, RX1, 0, RH, 0.25);
    B.wall('plasterWarm', 'z', RX1 + 0.12, RN, RS, 0, RH, 0.25, [{ at: (RN + RS) / 2, w: 1.6, y0: 0.9, h: 1.5 }]);
    B.windowIn('z', RX1 + 0.12, (RN + RS) / 2, 0.9, 1.6, 1.5, 1, { mullions: 1 });
    // curtains, half drawn
    for (const s of [-1, 1]) B.box('curtain', RX1 - 0.1, 0.6, (RN + RS) / 2 + s * 1.05, 0.06, 2.2, 0.55);
    B.box('steel', RX1 - 0.12, 2.82, (RN + RS) / 2, 0.03, 0.03, 2.8);
    // skirting
    B.box('charcoal', (RX0 + RX1) / 2, 0, RN + 0.01, RX1 - RX0, 0.1, 0.02);
    B.box('charcoal', (RX0 + RX1) / 2, 0, RS - 0.01, RX1 - RX0, 0.1, 0.02);
    // two beds along the north and south walls, heads by the door
    bed(B, 2.3, RN + 1.0, -Math.PI / 2, 'sheet2');
    bed(B, 2.3, RS - 1.0, -Math.PI / 2, 'sheet');
    B.planMark(1.3, RN + 0.5, 3.3, RN + 1.5, 'seat');
    B.planMark(1.3, RS - 1.5, 3.3, RS - 0.5, 'seat');
    // desks under the window, a chair each
    desk(B, RX1 - 0.32, RN + 1.0 + 0.0, -Math.PI / 2);
    desk(B, RX1 - 0.32, RS - 1.0, -Math.PI / 2);
    woodChair(B, RX1 - 1.0, RN + 1.0, -Math.PI / 2, 'teak', 'navyFabric');
    woodChair(B, RX1 - 1.0, RS - 1.0, -Math.PI / 2, 'teak', 'navyFabric');
    B.planMark(RX1 - 0.6, RN + 0.45, RX1, RN + 1.55, 'table');
    B.planMark(RX1 - 0.6, RS - 1.55, RX1, RS - 0.45, 'table');
    // a laptop (open, glowing), books, a kettle and a mug
    B.box('steelDark', RX1 - 0.35, 0.75, RS - 1.1, 0.24, 0.015, 0.34);
    B.box('steelDark', RX1 - 0.24, 0.765, RS - 1.1, 0.02, 0.22, 0.34);
    B.box('screen', RX1 - 0.255, 0.775, RS - 1.1, 0.003, 0.2, 0.31);
    for (let k = 0; k < 4; k++) B.box(['sheet2', 'navyFabric', 'curtain', 'oak'][k], RX1 - 0.3, 0.75 + k * 0.035, RN + 1.3, 0.22, 0.035, 0.16);
    B.add('steelDark', cylGeo(0.07, 0.08, 0.22, 12), RX1 - 0.25, 0.75, RN + 0.65);
    B.add('whiteTop', cylGeo(0.04, 0.04, 0.1, 10), RX1 - 0.4, 0.75, RS - 0.6);
    // cupboards either side of the door wall
    cupboard(B, RX0 + 0.35, RN + 2.9, -Math.PI / 2, 0.9, 2.1, 0.58);
    cupboard(B, RX0 + 0.35, RS - 2.9, -Math.PI / 2, 0.9, 2.1, 0.58);
    B.planMark(RX0, RN + 2.45, RX0 + 0.6, RN + 3.35, 'block');
    B.planMark(RX0, RS - 3.35, RX0 + 0.6, RS - 2.45, 'block');
    // rug, ceiling fan, split AC over the door, a tube light, a whiteboard
    B.slab('rug', 2.4, RN + 2.0, 4.2, RS - 2.0, 0.006);
    B.fan((RX0 + RX1) / 2 + 0.3, RH, (RN + RS) / 2, 0.5);
    splitAC(B, RX0 + 0.12, 2.35, (RN + RS) / 2 + 1.1, -Math.PI / 2);
    B.box('lamp', RX0 + 0.08, 2.5, (RN + RS) / 2 - 1.2, 0.04, 0.04, 1.2);
    B.box('plastic', RX0 + 0.04, 2.47, (RN + RS) / 2 - 1.2, 0.06, 0.1, 1.25);
    B.box('steel', 3.5, 1.1, RN + 0.03, 1.4, 0.9, 0.03);
    B.quad(M.picture('m5-wb', () => board('white', 191)), 3.5, 1.55, RN + 0.05, 1.32, 0.82);
    // posters (original art)
    const posters = [['cricket', 2.3, RS - 0.02, Math.PI], ['lahore', 3.7, RS - 0.02, Math.PI], ['mountains', RX1 - 0.02, RN + 2.3, -Math.PI / 2], ['code', RX1 - 0.02, RS - 2.3, -Math.PI / 2]];
    for (const [k, x, z, ry] of posters) B.quad(M.picture(`m5-poster-${k}`, () => poster(k)), x, 1.75, z, 0.6, 0.84, ry);
    // a cricket bat leaning by the cupboard, a backpack on the floor
    B.box('oakPale', RX0 + 0.25, 0, RN + 3.6, 0.11, 0.86, 0.05, { ry: 0.2 });
    B.box('charcoal', 3.3, 0, RS - 2.2, 0.32, 0.42, 0.2, { ry: 0.5 });

    // ---- light: warm room, cool corridor, daylight at the window
    B.hemi(0xfff2e0, 0x5a4a3e, 1.0);
    B.point(0, 2.6, -1, { color: 0xfff0dc, intensity: 10, distance: 8 });
    B.point(0, 2.6, -9, { color: 0xfff0dc, intensity: 10, distance: 8 });
    B.point(3.0, 2.6, (RN + RS) / 2, { color: 0xffeacc, intensity: 14, distance: 8 });
    B.point(RX1 - 0.6, 1.8, (RN + RS) / 2, { color: 0xeaf2ff, intensity: 8, distance: 5 });

    // ---- people: the roommate at his desk, someone on the phone in the corridor
    B.person(RX1 - 1.0, RN + 1.0, -Math.PI / 2, 'sit', 'male');
    B.person(-0.3, -11, 0.4, 'phone', 'male');

    B.interact({ x: 2.6, z: RS - 1.6, r: 1.3, label: '<b>sleep</b> (six hours pass, health refills, then save)', run: (game, I) => I.sleep(game) });
    B.interact({ x: 2.6, z: RN + 1.9, r: 1.0, label: 'talk to your <b>roommate</b>', run: (game) => game.notify?.('"Bro, quiz tomorrow at 8. Also you owe me a chai."', 3500) });
  },
};
