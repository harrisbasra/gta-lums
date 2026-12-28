// PDC (Pepsi Dining Centre) food court, as renovated in November 2023 (LUMS Academic Report 2024,
// office-gas page; photos pdc_ar24_gas_01-05): exposed brick walls, an open black ceiling with
// round ducts and long LED strips, black dome pendants, a row of food counters clad in light oak
// with stainless tops and teal glazed-tile piers, TV menu boards, queue posts with red ropes, grey
// random-checker floor tiles, round white tables with blue tub chairs and a long oak planter bar
// with stools. The real hall seats about 660 (same source); this is one bay of it.
// Stall names and menus are original.
import { tubChair, roundTable, stool, stanchions, pendant, ledStrip, duct, vending } from './furniture.js';
import { menuBoard, sign, poster } from './textures.js';
import { cylGeo } from './kit.js';
import * as THREE from 'three';

const W = 16, N = -12, S = 12, H = 4.6; // half width (x), north and south walls (z), ceiling
const COUNTER_Z = -8.6;
const STALLS = [
  { x: -11, name: 'Tikka Corner', items: [['Chicken tikka', 380], ['Seekh kebab (2)', 320], ['Naan', 40], ['Raita', 60]], accent: '#e0582b' },
  { x: -5, name: 'Desi Handi', items: [['Daal chawal', 260], ['Chicken karahi', 450], ['Aloo palak', 220], ['Roti', 30]], accent: '#e6a531' },
  { x: 1, name: 'Slice Lab', items: [['Margherita slice', 350], ['Tikka slice', 420], ['Garlic bread', 250], ['Fries', 200]], accent: '#d23b3b' },
  { x: 7, name: 'Chai Khana', items: [['Doodh patti', 80], ['Paratha', 70], ['Anda paratha', 160], ['Samosa (2)', 100]], accent: '#c9a24a' },
  { x: 13, name: 'Juice Junction', items: [['Mango shake', 300], ['Fresh lime', 150], ['Banana shake', 250], ['Water', 60]], accent: '#6fb44a' },
];

const TABLES = [];
for (const z of [2.6, 6.2]) for (const x of [-12, -8, -4, 0, 4, 8, 12]) TABLES.push([x, z]);
for (const x of [-12, -8, 8, 12]) TABLES.push([x, 9.6]);

export default {
  id: 'pdc',
  name: 'Pepsi Dining Centre',
  sub: 'PDC food court',
  building: 'w66309094',
  // the terrace side facing Ejaz Bhai's and the Khoka (summer_fac, walk 4)
  door: { mode: 'target', target: [-4, -142], minL: 5 },
  extent: [-W, N - 3.6, W, S, H],
  entry: { x: 0, z: S - 1.6, heading: 0 },
  exitAt: { x: 0, z: S - 0.6 },
  // camera positions for screenshots and the debug tour: [x, z, heading, pitch]
  views: [[0, 8.4, 0, -0.1], [9, -4.5, 0.5, -0.05], [-13, 6, -1.9, -0.12], [12, 10, 2.6, -0.1]],
  spots: {
    entrance: { x: 0, z: S - 1.6, heading: 0 },
    counter: { x: 7, z: COUNTER_Z + 1.1, heading: 0 },
    kitchen: { x: 7, z: COUNTER_Z - 1.2, heading: Math.PI },
    bar: { x: -2, z: -0.4, heading: 0 },
    table1: { x: -4, z: 2.6 + 0.8, heading: 0 },
    table2: { x: 4, z: 6.2 + 0.8, heading: 0 },
    table3: { x: 12, z: 9.6 - 0.8, heading: Math.PI },
    vending: { x: -W + 1.6, z: 8, heading: Math.PI / 2 },
  },

  build(B, { M }) {
    // shell: floor, black ceiling, brick walls with the entrance and east windows
    B.room(-W, N, W, S, 0, H);
    B.room(-14, N - 3.4, W, COUNTER_Z, 0, H); // the kitchens behind the counters
    B.slab('pdcFloor', -W, N - 3.6, W, S, 0);
    B.slab('blackMatte', -W, N - 3.6, W, S, H, { down: true });
    B.solid(0, -0.5, 0, 2 * W + 2, 0.5, 2 * (S - N) + 8);
    B.solid(0, H, 0, 2 * W + 2, 0.5, 2 * (S - N) + 8);
    B.wall('brick', 'x', S + 0.12, -W, W, 0, H, 0.25, [{ at: 0, w: 2.6, h: 2.7 }]);
    B.wall('brick', 'z', -W - 0.12, N - 3.6, S, 0, H, 0.25);
    B.wall('brick', 'z', W + 0.12, N - 3.6, S, 0, H, 0.25, [-4, 1.5, 7].map((at) => ({ at, w: 4, y0: 0.9, h: 2.6 })));
    for (const at of [-4, 1.5, 7]) B.windowIn('z', W + 0.12, at, 0.9, 4, 2.6, 1, { mullions: 2 });
    B.wall('oakPale', 'x', N - 3.6, -W, W, 0, H, 0.2);
    // the glass entrance doors (closed leaves either side of the way out) and a door mat
    for (const s of [-1, 1]) B.box('glassDark', s * 0.65, 0, S + 0.02, 1.2, 2.6, 0.04);
    B.frame('black', 'x', S + 0.02, 0, 0, 2.6, 2.7, 0.3, 0.08);
    B.slab('charcoal', -1.4, S - 2.2, 1.4, S, 0.005);
    B.quad(M.picture('pdc-exit', () => sign('EXIT', { bg: '#127a3b', w: 128, h: 48, font: 'bold 28px Arial' }), { lit: false, glow: 1.4 }), 0, 3.0, S - 0.02, 0.6, 0.22, Math.PI);

    // counters along the north wall
    for (let i = 0; i < STALLS.length; i++) {
      const st = STALLS[i], x0 = st.x - 3, x1 = st.x + 3;
      B.box('oak', st.x, 0, COUNTER_Z - 0.35, 5.2, 1.0, 0.7, { solid: true, cam: false });
      B.box('steel', st.x, 1.0, COUNTER_Z - 0.4, 5.3, 0.04, 0.8);
      B.box('glass', st.x, 1.04, COUNTER_Z - 0.2, 4.6, 0.36, 0.02); // sneeze guard
      B.box('steel', st.x, 0.86, COUNTER_Z + 0.12, 5.2, 0.03, 0.26); // tray slide
      // back counter, shelves, a steel fridge and the hot box
      B.box('steel', st.x, 0, N - 2.9, 5.4, 0.9, 0.7, { solid: true });
      B.box('steelDark', st.x - 2.1, 0, N - 2.9, 0.9, 1.9, 0.7, { solid: true });
      B.box('steel', st.x + 1.2, 0.9, N - 2.95, 1.6, 0.5, 0.55);
      B.box('oakPale', st.x, 1.6, N - 3.3, 5.4, 0.04, 0.4);
      // canopy of oak slats over the counter
      B.box('oak', st.x, 2.75, COUNTER_Z - 1.4, 5.6, 0.32, 3.2);
      for (let k = -2; k <= 2; k++) B.box('oakPale', st.x + k * 1.1, 2.6, COUNTER_Z - 1.4, 0.06, 0.15, 3.2);
      for (let k = -1; k <= 1; k++) pendant(B, st.x + k * 1.6, 2.75, COUNTER_Z + 0.05, 0.55, 0.18);
      // menu TV on the back wall and a name board on the canopy
      const menu = M.picture(`pdc-menu-${i}`, () => menuBoard(st.name, st.items, { accent: st.accent }), { lit: false, glow: 1.15 });
      B.box('black', st.x, 1.95, N - 3.5, 1.7, 0.9, 0.06);
      B.quad(menu, st.x, 2.4, N - 3.46, 1.6, 0.8);
      const nb = M.picture(`pdc-name-${i}`, () => sign(st.name.toUpperCase(), { w: 512, h: 96, bg: '#1b1b1b', fg: st.accent, font: 'bold 54px Arial, sans-serif' }), { lit: false, glow: 1.2 });
      B.quad(nb, st.x, 2.92, COUNTER_Z + 0.21, 2.8, 0.5);
      // teal tile piers between stalls
      if (i < STALLS.length - 1) B.box('teal', x1, 0, COUNTER_Z - 0.4, 0.7, 2.75, 0.8, { solid: true, cam: true });
      if (i === 0) B.box('teal', x0, 0, COUNTER_Z - 0.4, 0.7, 2.75, 0.8, { solid: true, cam: true });
      // a kitchen divider wall
      if (i < STALLS.length - 1) B.box('plasterWarm', x1, 0, N - 1.8, 0.15, 2.75, 3.6, { solid: true, cam: true });
      B.planMark(x0 + 0.2, COUNTER_Z - 0.8, x1 - 0.2, COUNTER_Z, 'counter');
    }
    B.box('brick', -14.9, 0, (N - 3.6 + COUNTER_Z) / 2, 2.2, H, COUNTER_Z - N + 3.6, { solid: true, cam: true });
    // the chai stall's urn and the juicer
    B.add('steel', cylGeo(0.22, 0.22, 0.55, 18), 8.7, 1.04, COUNTER_Z - 0.55);
    B.add('brass', cylGeo(0.03, 0.03, 0.12, 8), 8.7, 1.25, COUNTER_Z - 0.3);
    B.add('steel', cylGeo(0.12, 0.14, 0.4, 14), 12.2, 1.04, COUNTER_Z - 0.55);

    // queue posts in front of the Chai Khana and Tikka Corner
    stanchions(B, [[5.4, COUNTER_Z + 0.5], [5.4, COUNTER_Z + 3.2], [6.4, COUNTER_Z + 3.2]]);
    stanchions(B, [[8.6, COUNTER_Z + 0.5], [8.6, COUNTER_Z + 3.2]]);
    stanchions(B, [[-12.6, COUNTER_Z + 0.5], [-12.6, COUNTER_Z + 2.8]]);
    stanchions(B, [[-9.4, COUNTER_Z + 0.5], [-9.4, COUNTER_Z + 2.8]]);

    // the oak planter bar down the middle, stools both sides (pdc_ar24_gas_01/03)
    const BX0 = -10, BX1 = 6, BZ = -1.4;
    B.box('oak', (BX0 + BX1) / 2, 0, BZ, BX1 - BX0, 1.12, 0.55, { solid: true });
    B.box('green', (BX0 + BX1) / 2, 1.12, BZ, BX1 - BX0 - 0.1, 0.06, 0.45);
    for (const s of [-1, 1]) {
      B.box('oakPale', (BX0 + BX1) / 2, 1.0, BZ + s * 0.45, BX1 - BX0, 0.05, 0.4);
      for (let x = BX0 + 0.6; x < BX1; x += 0.8) stool(B, x, BZ + s * 0.95, 0.68);
    }
    // plants in the planter: clumps of leaves
    const leaf = new THREE.IcosahedronGeometry(0.32, 1).toNonIndexed();
    for (let x = BX0 + 0.5; x < BX1; x += 0.9) B.add('leaf', leaf, x, 1.32, BZ, x, 1, 0.7 + (Math.abs(x * 7) % 3) * 0.15, 0.8);
    B.planMark(BX0, BZ - 0.3, BX1, BZ + 0.3, 'counter');
    for (let x = BX0 + 1; x < BX1; x += 2) pendant(B, x, H, BZ, 1.6, 0.26);

    // round tables with tub chairs
    for (const [tx, tz] of TABLES) {
      roundTable(B, tx, tz, 0.45);
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + Math.PI / 4;
        const cx = tx + Math.sin(a) * 0.78, cz = tz + Math.cos(a) * 0.78;
        tubChair(B, cx, cz, Math.atan2(-(tx - cx), -(tz - cz)));
      }
      B.planMark(tx - 0.5, tz - 0.5, tx + 0.5, tz + 0.5, 'table');
    }

    // ceiling: ducts and LED strips (pdc_ar24_gas_02/03)
    duct(B, -W, -3.6, W, -3.6, 4.05, 0.32);
    duct(B, -W, 7.8, W, 7.8, 4.05, 0.26);
    for (const x of [-12.5, -6.5, -0.5, 5.5, 11.5]) ledStrip(B, x, H - 0.25, 2.5, 18, Math.PI / 2);
    for (const x of [-12.5, -6.5, -0.5, 5.5, 11.5]) B.box('black', x, H - 0.25, 2.5, 0.01, 0.25, 0.01);

    // vending machine and water cooler by the entrance (west wall)
    const front = M.picture('pdc-vending', () => vendingFront(), { lit: false, glow: 1.25 });
    vending(B, -W + 0.5, 8, -Math.PI / 2, front);
    B.box('plastic', -W + 0.4, 0, 5.6, 0.4, 1.05, 0.4, { solid: true });
    B.add('glass', cylGeo(0.15, 0.15, 0.45, 14), -W + 0.4, 1.05, 5.6);
    // hand-wash basins on the west wall
    for (const z of [0, 1.2]) { B.box('whiteTop', -W + 0.3, 0.8, z, 0.5, 0.15, 0.6, { solid: true }); B.box('steel', -W + 0.12, 1.0, z, 0.05, 0.25, 0.05); }
    B.box('plastic', -W + 0.05, 1.3, 0.6, 0.02, 0.9, 2.2);
    const notice = M.picture('pdc-notice', () => sign('Please return trays to the counter', { w: 512, h: 96, bg: '#f2f0ea', fg: '#222', font: 'bold 30px Arial' }));
    B.quad(notice, -W + 0.02, 2.2, -4, 1.8, 0.34, Math.PI / 2);

    // the west wall: framed prints (original art) and a big PDC sign
    ['mountains', 'lahore', 'mountains', 'lahore'].forEach((k, i) => {
      const z = -6 + i * 2.4;
      B.box('black', -W + 0.04, 1.45, z, 0.04, 1.3, 0.98);
      B.quad(M.picture(`pdc-art-${k}`, () => poster(k)), -W + 0.07, 2.1, z, 0.86, 1.2, Math.PI / 2);
    });
    const pdcSign = M.picture('pdc-big', () => sign('PDC', { w: 256, h: 96, bg: '#1b1b1b', fg: '#f2b33d', font: 'bold 80px Arial Black, Arial' }), { lit: false, glow: 1.3 });
    B.quad(pdcSign, -W + 0.06, 3.4, 2.5, 2.4, 0.9, Math.PI / 2);

    // lighting: warm over the counters, cooler over the hall, daylight from the east windows
    B.hemi(0xfff3e4, 0x4d433a, 0.9);
    for (const x of [-8, 1, 10]) B.point(x, 2.6, COUNTER_Z + 0.6, { color: 0xffd9a8, intensity: 26, distance: 11 });
    for (const [x, z] of [[-8, 3], [3, 3], [-3, 8.5]]) B.point(x, 3.6, z, { color: 0xf4f6ff, intensity: 30, distance: 15 });
    B.point(W - 1.5, 2.4, 2, { color: 0xeaf2ff, intensity: 24, distance: 12 });

    // people: staff behind each counter, queues, diners and a pair chatting by the bar
    for (const st of STALLS) B.person(st.x + 0.4, COUNTER_Z - 1.15, Math.PI, 'idle', 'staff');
    B.person(7.0, COUNTER_Z + 1.0, 0, 'idle');
    B.person(7.1, COUNTER_Z + 1.8, 0, 'phone');
    B.person(6.9, COUNTER_Z + 2.6, 0, 'idle');
    B.person(-11, COUNTER_Z + 1.0, 0, 'idle');
    B.person(-11.1, COUNTER_Z + 1.9, 0, 'foldArms');
    const seated = [[-12, 2.6, 0], [-12, 2.6, 2], [-4, 6.2, 1], [0, 2.6, 3], [4, 2.6, 0], [4, 2.6, 2], [12, 6.2, 1], [-8, 9.6, 3]];
    for (const [tx, tz, k] of seated) {
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      const cx = tx + Math.sin(a) * 0.78, cz = tz + Math.cos(a) * 0.78;
      B.person(cx, cz, Math.atan2(-(tx - cx), -(tz - cz)), k % 2 ? 'sitTalk' : 'sit');
    }
    B.person(2.6, 0.2, 2.6, 'talk');
    B.person(3.4, 0.0, -2.2, 'talk');

    // interactions
    B.interact({
      x: 7, z: COUNTER_Z + 0.9, r: 1.2, label: 'buy <b>doodh patti and a paratha</b> (Rs 150)',
      run: (game, I) => I.buy(game, 150, 35, 'Doodh patti and a paratha. +35 health'),
    });
    B.interact({
      x: -W + 1.4, z: 8, r: 1.2, label: 'buy a <b>cold drink</b> (Rs 100)',
      run: (game, I) => I.buy(game, 100, 10, 'Cold drink. +10 health, stamina full', true),
    });
    B.interact({
      x: -11, z: COUNTER_Z + 0.9, r: 1.2, label: 'order <b>chicken tikka with naan</b> (Rs 420)',
      run: (game, I) => I.buy(game, 420, 60, 'Chicken tikka with naan. +60 health'),
    });
  },
};

/** The vending machine's lit front: rows of cans and bottles in original colours. */
function vendingFront() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#e8f2ff');
  gr.addColorStop(1, '#bcd3ea');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 256);
  const cols = ['#c8102e', '#1d4fa0', '#f2a900', '#2e8b3a', '#5a2a82', '#e86a10'];
  for (let r = 0; r < 6; r++) {
    g.fillStyle = '#9aa7b4';
    g.fillRect(0, 30 + r * 38, 128, 3);
    for (let k = 0; k < 5; k++) {
      g.fillStyle = cols[(r + k) % cols.length];
      g.fillRect(8 + k * 23, 8 + r * 38, 16, 22);
      g.fillStyle = 'rgba(255,255,255,0.45)';
      g.fillRect(10 + k * 23, 10 + r * 38, 3, 18);
    }
  }
  return new THREE.CanvasTexture(c);
}
