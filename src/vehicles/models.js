// Procedural vehicle models at real dimensions. Cars are lofted: a row of cross-sections along the
// length, each shaped from the style's side profile (roof line, beltline, wheel-arch cut-outs) and a
// plan-view taper, with a narrower glasshouse (tumblehome). Glass panes and the driver's door are cut
// from the same surface, so they line up exactly and can crack, shatter, dent or swing open.
// Bikes, the rickshaw and the cart are built from lathes, tubes and extrusions.
//
// Vehicle-local frame: x right, y up, z back (forward is -z), ground at y = 0, origin midway between
// the axles. Pakistan drives on the left, so cars are right-hand drive: the driver sits at +x.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const HAS_DOM = typeof document !== 'undefined';
const lerp = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;

/** Piecewise-linear interpolation over [[u, v], ...]. */
function interp(knots, u) {
  if (u <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) {
    if (u <= knots[i][0]) {
      const [a, va] = knots[i - 1], [b, vb] = knots[i];
      return va + ((vb - va) * (u - a)) / (b - a || 1);
    }
  }
  return knots[knots.length - 1][1];
}

// Side profiles: u runs 0 (front bumper) to 1 (rear bumper); heights are fractions of overall
// height. Cabin markers: a0 windscreen base, a1 windscreen top, b B-pillar, c1 rear-glass top,
// c0 rear-glass base. Drawn from side-view photos of each car scaled to the published length/height.
const STYLES = {
  sedan: {
    top: [[0, 0.40], [0.02, 0.5], [0.06, 0.56], [0.12, 0.59], [0.29, 0.655], [0.46, 0.97], [0.52, 1], [0.66, 0.985], [0.80, 0.73], [0.86, 0.705], [0.96, 0.69], [0.99, 0.6], [1, 0.46]],
    belt: [[0, 0.55], [0.3, 0.64], [0.8, 0.70], [1, 0.69]],
    a0: 0.30, a1: 0.47, b: 0.555, c1: 0.67, c0: 0.80, tumble: 0.17,
  },
  fastback: {
    top: [[0, 0.40], [0.02, 0.5], [0.07, 0.55], [0.30, 0.63], [0.50, 0.975], [0.56, 1], [0.64, 0.985], [0.86, 0.715], [0.97, 0.70], [0.995, 0.6], [1, 0.46]],
    belt: [[0, 0.54], [0.3, 0.63], [0.86, 0.70], [1, 0.69]],
    a0: 0.31, a1: 0.50, b: 0.575, c1: 0.65, c0: 0.85, tumble: 0.18,
  },
  mehran: {
    top: [[0, 0.42], [0.02, 0.55], [0.05, 0.6], [0.2, 0.63], [0.26, 0.655], [0.38, 0.98], [0.42, 1], [0.80, 1], [0.84, 0.97], [0.90, 0.68], [0.98, 0.665], [1, 0.45]],
    belt: [[0, 0.57], [0.26, 0.62], [1, 0.64]],
    a0: 0.27, a1: 0.40, b: 0.6, c1: 0.82, c0: 0.89, tumble: 0.1, blackBumpers: true,
  },
  alto: {
    top: [[0, 0.42], [0.02, 0.52], [0.08, 0.58], [0.2, 0.6], [0.24, 0.62], [0.40, 0.97], [0.45, 1], [0.88, 0.995], [0.95, 0.9], [0.985, 0.6], [1, 0.45]],
    belt: [[0, 0.52], [0.24, 0.6], [0.95, 0.64], [1, 0.62]],
    a0: 0.235, a1: 0.42, b: 0.62, c1: 0.9, c0: 0.97, tumble: 0.12,
  },
  suv: {
    top: [[0, 0.45], [0.02, 0.58], [0.06, 0.64], [0.24, 0.67], [0.27, 0.69], [0.40, 0.97], [0.44, 1], [0.92, 0.995], [0.97, 0.93], [0.995, 0.7], [1, 0.5]],
    belt: [[0, 0.58], [0.27, 0.66], [1, 0.68]],
    a0: 0.27, a1: 0.41, b: 0.58, c1: 0.93, c0: 0.985, tumble: 0.12,
  },
  pickup: {
    top: [[0, 0.45], [0.02, 0.58], [0.06, 0.63], [0.22, 0.66], [0.26, 0.68], [0.37, 0.97], [0.40, 1], [0.615, 1], [0.63, 0.97], [0.645, 0.67], [0.99, 0.66], [1, 0.5]],
    belt: [[0, 0.58], [0.26, 0.65], [1, 0.66]],
    a0: 0.255, a1: 0.38, b: 0.51, c1: 0.628, c0: 0.643, tumble: 0.1, bed: [0.65, 0.985],
  },
};

// ------------------------------------------------------------------------------- shared materials
const MATS = {};
function mats() {
  if (MATS.ready) return MATS;
  MATS.ready = true;
  MATS.glass = new THREE.MeshStandardMaterial({ color: 0x18222b, roughness: 0.05, metalness: 0.7, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false });
  MATS.cracked = MATS.glass.clone();
  MATS.cracked.opacity = 0.85;
  MATS.cracked.color.set(0x5a656e);
  if (HAS_DOM) MATS.cracked.map = crackTexture();
  MATS.interior = new THREE.MeshStandardMaterial({ color: 0x232426, roughness: 0.9, side: THREE.BackSide });
  MATS.trim = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.75 });
  MATS.chrome = new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.25, metalness: 0.9 });
  MATS.tyre = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95 });
  MATS.rim = new THREE.MeshStandardMaterial({ color: 0xa9adb2, roughness: 0.35, metalness: 0.8 });
  MATS.steelRim = new THREE.MeshStandardMaterial({ color: 0x55595e, roughness: 0.5, metalness: 0.6 });
  MATS.seat = new THREE.MeshStandardMaterial({ color: 0x2b2a28, roughness: 0.95 });
  MATS.canvas = new THREE.MeshStandardMaterial({ color: 0x1e1e1e, roughness: 0.95, side: THREE.DoubleSide });
  MATS.charred = new THREE.MeshStandardMaterial({ color: 0x121110, roughness: 1, metalness: 0.1 });
  MATS.amber = new THREE.MeshStandardMaterial({ color: 0xffa020, emissive: 0xff8800, emissiveIntensity: 0.4 });
  return MATS;
}
export { mats as vehicleMaterials };

function crackTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#9aa3aa';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  for (let k = 0; k < 3; k++) {
    const cx = 40 + Math.random() * 176, cy = 40 + Math.random() * 176;
    for (let i = 0; i < 14; i++) {
      let x = cx, y = cy;
      const a = Math.random() * Math.PI * 2;
      g.lineWidth = 0.6 + Math.random();
      g.beginPath();
      g.moveTo(x, y);
      for (let s = 0; s < 6; s++) {
        x += Math.cos(a + (Math.random() - 0.5) * 0.6) * 18;
        y += Math.sin(a + (Math.random() - 0.5) * 0.6) * 18;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    for (let r = 8; r < 60; r += 14) { g.beginPath(); g.arc(cx, cy, r + Math.random() * 6, 0, Math.PI * 2); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** White Lahore plate, black characters, small "PUNJAB" line. */
function plateMaterial(text) {
  if (!HAS_DOM) return new THREE.MeshStandardMaterial({ color: 0xf4f4f0 });
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f4f4f0';
  g.fillRect(0, 0, 256, 64);
  g.strokeStyle = '#111';
  g.lineWidth = 4;
  g.strokeRect(3, 3, 250, 58);
  g.fillStyle = '#111';
  g.font = 'bold 36px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 28);
  g.font = 'bold 11px Arial, sans-serif';
  g.fillText('PUNJAB', 128, 54);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 });
}

function lightMats() {
  const head = new THREE.MeshStandardMaterial({ color: 0xf4f2ea, emissive: 0xfff3d6, emissiveIntensity: 0.05, roughness: 0.15, metalness: 0.3 });
  const tail = new THREE.MeshStandardMaterial({ color: 0x8a0b0b, emissive: 0xff1a12, emissiveIntensity: 0.05, roughness: 0.3 });
  return { head, tail };
}

// ------------------------------------------------------------------------------------- wheels
const WHEEL_CACHE = new Map();
/** Tyre (lathed cross-section with sidewall bulge) + rim, axis along x. One geometry, two groups. */
function wheelGeometry(R, w, rimR, spokes = 5, bike = false) {
  const key = `${R.toFixed(3)}|${w}|${rimR.toFixed(3)}|${spokes}|${bike}`;
  if (WHEEL_CACHE.has(key)) return WHEEL_CACHE.get(key);
  const h = w / 2;
  const pts = [];
  const sw = R - rimR; // sidewall height
  // cross-section from inner bead round the tread and back (in lathe x = radius, y = axial)
  const prof = bike
    ? [[rimR, -h * 0.7], [rimR + sw * 0.4, -h], [R - sw * 0.25, -h * 0.9], [R, -h * 0.3], [R, h * 0.3], [R - sw * 0.25, h * 0.9], [rimR + sw * 0.4, h], [rimR, h * 0.7]]
    : [[rimR, -h * 0.9], [rimR + sw * 0.5, -h], [R - 0.02, -h * 0.97], [R, -h * 0.8], [R, h * 0.8], [R - 0.02, h * 0.97], [rimR + sw * 0.5, h], [rimR, h * 0.9]];
  for (const [r, y] of prof) pts.push(new THREE.Vector2(r, y));
  const tyre = new THREE.LatheGeometry(pts, bike ? 20 : 24);
  tyre.rotateZ(Math.PI / 2); // lathe axis y -> x
  let rim;
  if (bike) {
    // spoked wheel: hub + rim ring + thin spokes
    const ring = new THREE.TorusGeometry(rimR, 0.012, 6, 28);
    ring.rotateY(Math.PI / 2);
    const hub = new THREE.CylinderGeometry(0.05, 0.05, 0.11, 10);
    hub.rotateZ(Math.PI / 2);
    const parts = [ring, hub];
    for (let i = 0; i < 18; i++) {
      const s = new THREE.CylinderGeometry(0.0025, 0.0025, rimR, 3);
      s.translate(0, rimR / 2, 0);
      s.rotateX((i / 18) * Math.PI * 2);
      s.translate((i % 2 ? 1 : -1) * 0.02, 0, 0);
      parts.push(s);
    }
    rim = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  } else {
    const disc = new THREE.CylinderGeometry(rimR, rimR, w * 0.8, 20, 1, false);
    disc.rotateZ(Math.PI / 2);
    const cap = new THREE.CylinderGeometry(rimR * 0.25, rimR * 0.3, w * 0.86, 10);
    cap.rotateZ(Math.PI / 2);
    const parts = [disc, cap];
    for (let i = 0; i < spokes; i++) {
      const s = new THREE.BoxGeometry(w * 0.88, rimR * 0.75, rimR * 0.18);
      s.translate(0, rimR * 0.5, 0);
      s.rotateX((i / spokes) * Math.PI * 2);
      parts.push(s);
    }
    rim = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  }
  const g = mergeGeometries([tyre.toNonIndexed(), rim], true);
  WHEEL_CACHE.set(key, g);
  return g;
}

function wheelObject(R, w, rimR, opts = {}) {
  const pivot = new THREE.Group(); // positioned at the hub, steers about y
  const spin = new THREE.Group(); // rolls about x
  const m = mats();
  const mesh = new THREE.Mesh(wheelGeometry(R, w, rimR, opts.spokes ?? 5, opts.bike), [m.tyre, opts.steel ? m.steelRim : m.rim]);
  mesh.castShadow = true;
  spin.add(mesh);
  pivot.add(spin);
  return { pivot, spin, mesh };
}

// ----------------------------------------------------------------------------------- car loft
const NC = 26; // ring: right j0..j13, left j12..j1

/** Build a lofted car. Returns the model description used by Vehicle. */
function buildCar(spec, opts) {
  const st = STYLES[spec.style] || STYLES.sedan;
  const d = spec.dims;
  const { length: L, width: W, height: H, wheelbase: WB, overhangF: oF, clearance: cl } = d;
  const m = mats();
  const zOf = (u) => u * L - oF - WB / 2;
  const RF = spec.tyres.rF, RRr = spec.tyres.rR;
  const arches = [[-WB / 2, RF + 0.045], [WB / 2, RRr + 0.045]];
  const radii = [RF, RRr];
  const top = (u) => interp(st.top, u) * H;
  const belt = (u) => Math.min(interp(st.belt, u) * H, top(u) - 0.015);
  const bottom = (u) => {
    let y = cl;
    const e = Math.min(u, 1 - u);
    if (e < 0.06) y += ((0.06 - e) / 0.06) * 0.14; // bumper undercut / approach angle
    arches.forEach(([zc, Ra], i) => {
      const dz = zOf(u) - zc;
      if (Math.abs(dz) < Ra) y = Math.max(y, radii[i] + Math.sqrt(Ra * Ra - dz * dz));
    });
    return Math.min(y, belt(u) - 0.14);
  };
  const halfW = (u) => {
    const e = Math.min(u, 1 - u);
    let p = 1;
    if (e < 0.09) p -= 0.1 * ((0.09 - e) / 0.09) ** 2; // rounded corners in plan
    return (W / 2) * p;
  };
  // rows: uniform plus the key stations
  const set = new Set();
  const N = 64;
  for (let i = 0; i < N; i++) set.add(+(i / (N - 1)).toFixed(4));
  for (const k of [st.a0, st.a1, st.b, st.c1, st.c0]) set.add(+k.toFixed(4));
  for (const [zc, Ra] of arches) for (const s of [-1, -0.7, 0, 0.7, 1]) set.add(+((zc + s * Ra + oF + WB / 2) / L).toFixed(4));
  const us = [...set].filter((u) => u >= 0 && u <= 1).sort((a, b) => a - b);
  const nr = us.length;

  // section points for one row (right half), returns [[x, y] * J]
  const section = (u) => {
    const yb = bottom(u), yB = belt(u), yt = top(u), hw = halfW(u);
    const gh = Math.max(0.015, yt - yB);
    const tum = st.tumble * clamp(gh / 0.35, 0, 1);
    const hwT = hw * (1 - tum) - 0.02 * clamp(gh / 0.1, 0, 1);
    const p = [[0, yb], [hw - 0.05, yb], [hw * 0.985, yb + 0.05]];
    for (let k = 1; k <= 4; k++) { const f = k / 4; p.push([hw * (1 - 0.02 * (1 - f)), lerp(yb + 0.05, yB, f)]); }
    p.push([hw - 0.012, yB + Math.min(0.02, gh * 0.25)]);
    for (const f of [0.15, 0.55, 0.92]) p.push([lerp(hw - 0.02, hwT, f), lerp(yB + 0.02, yt - Math.min(0.035, gh * 0.3), f)]);
    p.push([hwT * 0.97, yt - Math.min(0.012, gh * 0.1)]);
    p.push([hwT * 0.55, yt + 0.004]);
    p.push([0, yt + 0.008]);
    return p;
  };
  const pos = new Float32Array(nr * NC * 3);
  const uv = new Float32Array(nr * NC * 2);
  us.forEach((u, r) => {
    const s = section(u), z = zOf(u);
    for (let c = 0; c < NC; c++) {
      const j = c <= 13 ? c : NC - c;
      const [x, y] = s[j];
      const sx = c <= 13 ? x : -x;
      const o = (r * NC + c) * 3;
      pos[o] = sx; pos[o + 1] = y; pos[o + 2] = z;
      uv[(r * NC + c) * 2] = (z + sx) * 0.6;
      uv[(r * NC + c) * 2 + 1] = y * 0.6;
    }
  });
  // classify quads: strip index c (between c and c+1) maps to a half-section strip j
  const stripJ = (c) => (c <= 12 ? c : 25 - c); // j of the lower point of the strip
  const rightSide = (c) => c <= 12;
  const glassOf = (um, c) => {
    const j = stripJ(c);
    if ((j === 11 || j === 12) && um > st.a0 + 0.006 && um < st.a1 - 0.004) return 'front';
    if ((j === 11 || j === 12) && um > st.c1 + 0.004 && um < st.c0 - 0.006) return 'rear';
    const s0 = st.a0 + (st.a1 - st.a0) * 0.42, s1 = st.c0 - (st.c0 - st.c1) * 0.42;
    if ((j === 8 || j === 9) && um > s0 && um < s1 && Math.abs(um - st.b) > 0.014) {
      if (st.bed && um > st.c1) return null;
      return (rightSide(c) ? 'R' : 'L') + (um < st.b ? 'f' : 'r');
    }
    return null;
  };
  const doorU0 = st.a0 + 0.02, doorU1 = st.b - 0.006;
  const isDoor = (um, c) => rightSide(c) && c >= 1 && c <= 9 && um > doorU0 && um < doorU1;
  const bodyIdx = [], fullIdx = [], glassIdx = {}, doorQuads = [];
  for (let r = 0; r < nr - 1; r++) {
    const um = (us[r] + us[r + 1]) / 2;
    for (let c = 0; c < NC; c++) {
      const a = r * NC + c, b = r * NC + ((c + 1) % NC), a2 = (r + 1) * NC + c, b2 = (r + 1) * NC + ((c + 1) % NC);
      const tri = [a, b, b2, a, b2, a2];
      fullIdx.push(...tri);
      const g = glassOf(um, c);
      if (isDoor(um, c)) { doorQuads.push([a, b, b2, a2, g]); continue; }
      if (g) { (glassIdx[g] ||= []).push(...tri); continue; }
      bodyIdx.push(...tri);
    }
  }
  const posAttr = new THREE.BufferAttribute(pos, 3);
  const uvAttr = new THREE.BufferAttribute(uv, 2);
  const full = new THREE.BufferGeometry();
  full.setAttribute('position', posAttr);
  full.setIndex(fullIdx);
  full.computeVertexNormals();
  const normAttr = full.getAttribute('normal');
  const sub = (idx) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', posAttr);
    g.setAttribute('normal', normAttr);
    g.setAttribute('uv', uvAttr);
    g.setIndex(idx);
    return g;
  };
  // end caps (own vertices for flat normals)
  const capGeo = (r, front) => {
    const ring = [];
    for (let c = 0; c < NC; c++) ring.push([pos[(r * NC + c) * 3], pos[(r * NC + c) * 3 + 1], pos[(r * NC + c) * 3 + 2]]);
    const cy = ring.reduce((a, p) => a + p[1], 0) / NC;
    const v = [];
    for (let c = 0; c < NC; c++) {
      const p = ring[c], q = ring[(c + 1) % NC];
      if (front) v.push(0, cy, p[2], ...q, ...p);
      else v.push(0, cy, p[2], ...p, ...q);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    return g;
  };
  const paint = new THREE.MeshStandardMaterial({ color: opts.color, roughness: 0.32, metalness: 0.45 });
  const root = new THREE.Group();
  const bodyGeo = sub(bodyIdx);
  const body = new THREE.Mesh(bodyGeo, paint);
  body.castShadow = true;
  root.add(body);
  const inner = new THREE.Mesh(bodyGeo, m.interior); // dark inside of the shell, seen through the glass
  root.add(inner);
  const caps = new THREE.Mesh(mergeGeometries([capGeo(0, true), capGeo(nr - 1, false)]), paint);
  root.add(caps);
  const glass = [];
  for (const [k, idx] of Object.entries(glassIdx)) {
    const mesh = new THREE.Mesh(sub(idx), m.glass);
    mesh.userData.pane = k;
    root.add(mesh);
    glass.push({ mesh, kind: k, state: 0 });
  }
  // driver's door: own vertices, relative to the hinge at its front edge
  const hingeZ = zOf(doorU0), hingeX = halfW(doorU0) - 0.01;
  const doorPivot = new THREE.Group();
  doorPivot.position.set(hingeX, 0, hingeZ);
  root.add(doorPivot);
  const dv = [], dg = [];
  for (const [a, b, b2, a2, g] of doorQuads) {
    const quad = [a, b, b2, a, b2, a2].map((i) => [pos[i * 3] - hingeX, pos[i * 3 + 1], pos[i * 3 + 2] - hingeZ]);
    (g ? dg : dv).push(...quad.flat());
  }
  const mk = (arr) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); g.computeVertexNormals(); return g; };
  const doorPaint = paint.clone();
  doorPaint.side = THREE.DoubleSide;
  const doorMesh = new THREE.Mesh(mk(dv), doorPaint);
  doorMesh.castShadow = true;
  doorPivot.add(doorMesh);
  if (dg.length) {
    const g = mk(dg);
    const uvs = new Float32Array((dg.length / 3) * 2);
    for (let i = 0; i < dg.length / 3; i++) { uvs[i * 2] = (dg[i * 3 + 2] + dg[i * 3]) * 0.6; uvs[i * 2 + 1] = dg[i * 3 + 1] * 0.6; }
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    const mesh = new THREE.Mesh(g, m.glass);
    doorPivot.add(mesh);
    glass.push({ mesh, kind: 'Rf', state: 0 });
  }

  // trim: bumpers, grille, mirrors, interior, all in one mesh
  const yF = top(0.02), zFront = zOf(0), zRear = zOf(1);
  const trim = [];
  const box = (w, h, dd, x, y, z, ry = 0) => { const g = new THREE.BoxGeometry(w, h, dd); if (ry) g.rotateY(ry); g.translate(x, y, z); trim.push(g.toNonIndexed()); };
  const bumperMat = st.blackBumpers ? m.trim : paint;
  const bumperH = Math.min(0.24, yF - cl - 0.05);
  const fb = new THREE.Mesh(roundedBox(W * 0.94, bumperH, 0.16), bumperMat);
  fb.position.set(0, cl + 0.12 + bumperH / 2, zFront + 0.05);
  const rb = new THREE.Mesh(roundedBox(W * 0.94, bumperH, 0.16), bumperMat);
  rb.position.set(0, cl + 0.12 + bumperH / 2, zRear - 0.05);
  root.add(fb, rb);
  for (const b of [fb, rb]) b.castShadow = true;
  // grille
  box(W * 0.45, 0.1, 0.02, 0, yF - 0.15, zFront + 0.012);
  // mirrors on the doors at the A-pillar base
  for (const s of [-1, 1]) box(0.06, 0.1, 0.16, s * (halfW(st.a0) + 0.06), belt(st.a0) + 0.06, zOf(st.a0 + 0.03));
  // interior: dashboard, seats, rear bench, steering wheel (right-hand drive)
  const zDash = zOf(st.a0 + 0.02), zB = zOf(st.b), zSeat = zB + 0.05;
  const floor = cl + 0.18;
  box(W * 0.86, 0.22, 0.5, 0, belt(st.a0) - 0.06, zDash + 0.18);
  for (const s of [-1, 1]) {
    box(0.48, 0.12, 0.5, s * W * 0.22, floor + 0.24, zSeat); // cushion
    box(0.48, 0.62, 0.12, s * W * 0.22, floor + 0.55, zSeat + 0.3, 0); // backrest
  }
  if (spec.seats >= 4 && !st.bed) {
    box(W * 0.78, 0.12, 0.45, 0, floor + 0.24, zOf(st.c0) - 0.45);
    box(W * 0.78, 0.58, 0.12, 0, floor + 0.53, zOf(st.c0) - 0.22);
  }
  if (st.bed) {
    // load bed: walls and floor inside the closed tonneau shape read as a pickup from outside
    box(W * 0.94, 0.03, 0.02, 0, belt(0.8) + 0.02, zOf(st.bed[0]) + 0.01);
    box(0.03, 0.04, zOf(st.bed[1]) - zOf(st.bed[0]), W / 2 - 0.02, belt(0.8) + 0.02, (zOf(st.bed[1]) + zOf(st.bed[0])) / 2);
    box(0.03, 0.04, zOf(st.bed[1]) - zOf(st.bed[0]), -W / 2 + 0.02, belt(0.8) + 0.02, (zOf(st.bed[1]) + zOf(st.bed[0])) / 2);
  }
  const trimMesh = new THREE.Mesh(mergeGeometries(trim), m.trim);
  root.add(trimMesh);
  const sw = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.022, 6, 18), m.trim);
  const swPivot = new THREE.Group();
  swPivot.position.set(W * 0.22, belt(st.a0) + 0.08, zDash + 0.42);
  swPivot.rotation.x = -1.15;
  swPivot.add(sw);
  root.add(swPivot);

  // lights
  const L2 = lightMats();
  const hl = [], tl = [];
  for (const s of [-1, 1]) {
    const g = roundedBox(0.3, 0.11, 0.06, 0.03);
    g.translate(s * (halfW(0.01) - 0.22), yF - 0.07, zFront + 0.03);
    hl.push(g);
    const t = roundedBox(0.26, 0.12, 0.05, 0.02);
    t.translate(s * (halfW(0.99) - 0.18), belt(0.98) - 0.06, zRear - 0.02);
    tl.push(t);
  }
  const head = new THREE.Mesh(mergeGeometries(hl), L2.head);
  const tail = new THREE.Mesh(mergeGeometries(tl), L2.tail);
  root.add(head, tail);
  // plates (front on the bumper, rear on the boot/tailgate)
  const pm = plateMaterial(opts.plate);
  const pg = new THREE.PlaneGeometry(0.42, 0.11);
  const pf = new THREE.Mesh(pg, pm);
  pf.position.set(0, fb.position.y, zFront - 0.035);
  pf.rotation.y = Math.PI;
  const pr = new THREE.Mesh(pg, pm);
  pr.position.set(0, Math.max(rb.position.y + bumperH * 0.5 + 0.1, cl + 0.42), zRear + 0.002 + 0.0);
  root.add(pf, pr);

  if (opts.security) {
    // campus security: roof light bar and door lettering (no real logos)
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.22), m.amber);
    bar.position.set(0, top(0.5) + 0.05, zOf((st.a1 + st.b) / 2));
    root.add(bar);
    if (HAS_DOM) {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 64;
      const g = c.getContext('2d');
      g.fillStyle = '#0d2a5c';
      g.font = 'bold 44px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('CAMPUS SECURITY', 256, 34);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      const lm = new THREE.MeshBasicMaterial({ map: t, transparent: true });
      for (const s of [-1, 1]) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.18), lm);
        p.position.set(s * (W / 2 + 0.012), (cl + belt(0.6)) / 2 + 0.12, zOf(0.6));
        p.rotation.y = s * Math.PI / 2;
        root.add(p);
      }
    }
    opts.lightbar = bar;
  }

  // wheels FL, FR, RL, RR
  const wheels = [];
  const wFL = spec.tyres.width;
  for (const [x, z, R] of [[-d.trackF / 2, -WB / 2, RF], [d.trackF / 2, -WB / 2, RF], [-d.trackR / 2, WB / 2, RRr], [d.trackR / 2, WB / 2, RRr]]) {
    const rimR = R - Math.max(0.07, R * 0.32);
    const w = wheelObject(R, wFL, rimR, { steel: spec.style === 'mehran' });
    if (x < 0) w.mesh.rotation.y = Math.PI;
    w.pivot.position.set(x, R, z);
    root.add(w.pivot);
    wheels.push(w);
  }

  // collision hull: a few stations, bottom flat at the sill (arches filled)
  const hull = [];
  for (const u of [0.0, 0.03, 0.12, st.a0, st.a1, (st.a1 + st.c1) / 2, st.c1, st.c0, 0.9, 0.97, 1.0]) {
    const s = section(u), z = zOf(u), yb = Math.min(cl + 0.04 + (Math.min(u, 1 - u) < 0.04 ? 0.08 : 0), belt(u) - 0.1);
    for (const sg of [-1, 1]) {
      hull.push(sg * s[2][0], yb, z);
      hull.push(sg * s[6][0], s[6][1], z);
      hull.push(sg * s[11][0], s[11][1], z);
    }
  }
  return {
    root, body, paint, glass, door: { pivot: doorPivot, mesh: doorMesh, angle: 0, max: 1.15 },
    wheels, head, tail, lights: L2, bumpers: [fb, rb], trim: trimMesh, steeringWheel: swPivot,
    hull: new Float32Array(hull),
    deform: [{ mesh: body, geo: full, orig: pos.slice() }, { mesh: doorMesh, geo: doorMesh.geometry, orig: doorMesh.geometry.attributes.position.array.slice() }],
    seat: new THREE.Vector3(W * 0.22, floor + 0.3, zSeat),
    doorLocal: new THREE.Vector3(W / 2 + 0.55, 0, (zOf(doorU0) + zOf(doorU1)) / 2),
    shadow: [body, doorMesh, fb, rb],
    lightbar: opts.lightbar || null,
    tailZ: zRear,
    headZ: zFront,
  };
}

function roundedBox(w, h, d, r = 0.04) {
  // a box with chamfered vertical edges, extruded from a rounded rectangle
  const s = new THREE.Shape();
  const x = w / 2 - r, z = d / 2;
  s.moveTo(-w / 2, -z + r * 0.5);
  s.lineTo(-w / 2, z - r * 0.5);
  s.quadraticCurveTo(-w / 2, z, -x, z);
  s.lineTo(x, z);
  s.quadraticCurveTo(w / 2, z, w / 2, z - r * 0.5);
  s.lineTo(w / 2, -z + r * 0.5);
  s.quadraticCurveTo(w / 2, -z, x, -z);
  s.lineTo(-x, -z);
  s.quadraticCurveTo(-w / 2, -z, -w / 2, -z + r * 0.5);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelThickness: Math.min(r, h * 0.3), bevelSize: Math.min(r, h * 0.3) * 0.6, bevelSegments: 2, curveSegments: 3 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, -h / 2, 0);
  return g;
}

// ----------------------------------------------------------------------------------- motorbikes
function buildBike(spec, opts) {
  const d = spec.dims, m = mats();
  const { wheelbase: WB } = d;
  const RF = spec.tyres.rF, RRr = spec.tyres.rR;
  const ybr = spec.style === 'ybr';
  const root = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: opts.color, roughness: 0.3, metalness: 0.4 });
  const zF = -WB / 2, zR = WB / 2;
  const P = [], T = [], C = []; // paint, trim, chrome
  const tube = (pts, r, arr = T) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    arr.push(new THREE.TubeGeometry(curve, 12, r, 6).toNonIndexed());
  };
  // frame: backbone (CD70 is an underbone; the YBR has a diamond frame under the tank)
  if (ybr) {
    tube([[0, 0.98, zF + 0.28], [0, 0.88, -0.05], [0, 0.8, 0.3], [0, 0.78, zR - 0.15]], 0.025);
    tube([[0, 0.95, zF + 0.3], [0, 0.45, zF + 0.55], [0, 0.32, 0.05], [0, 0.4, 0.3]], 0.022);
  } else {
    tube([[0, 0.92, zF + 0.27], [0, 0.6, zF + 0.5], [0, 0.42, -0.05], [0, 0.55, 0.25], [0, 0.72, zR - 0.15]], 0.03);
  }
  // swingarm
  for (const s of [-1, 1]) tube([[s * 0.07, 0.4, 0.1], [s * 0.07, RRr, zR]], 0.016);
  // engine block and exhaust
  const eng = new THREE.BoxGeometry(0.22, 0.24, 0.32);
  eng.translate(0, 0.33, ybr ? 0.0 : -0.02);
  T.push(eng.toNonIndexed());
  const cyl = new THREE.CylinderGeometry(0.06, 0.07, 0.2, 10);
  cyl.rotateX(ybr ? 0.35 : 1.35);
  cyl.translate(0, ybr ? 0.48 : 0.36, ybr ? -0.14 : -0.2);
  C.push(cyl.toNonIndexed());
  tube([[0.06, 0.3, -0.18], [0.12, 0.2, 0.0], [0.15, 0.27, 0.45], [0.15, 0.32, zR - 0.08]], 0.03, C);
  // tank / legshield
  if (ybr) {
    const tank = new THREE.SphereGeometry(0.17, 14, 10);
    tank.scale(0.95, 0.6, 1.55);
    tank.translate(0, 0.93, -0.12);
    P.push(tank.toNonIndexed());
    const side = new THREE.BoxGeometry(0.2, 0.16, 0.26);
    side.translate(0, 0.66, 0.24);
    P.push(side.toNonIndexed());
  } else {
    const tank = new THREE.SphereGeometry(0.13, 12, 8);
    tank.scale(1, 0.75, 1.5);
    tank.translate(0, 0.7, 0.18);
    P.push(tank.toNonIndexed());
    const shield = new THREE.BoxGeometry(0.42, 0.42, 0.04);
    shield.rotateX(0.25);
    shield.translate(0, 0.55, zF + 0.5);
    T.push(shield.toNonIndexed());
  }
  // seat
  const seat = roundedBox(0.26, 0.09, ybr ? 0.62 : 0.68, 0.06);
  seat.translate(0, ybr ? 0.82 : 0.8, ybr ? 0.3 : 0.32);
  T.push(seat);
  // rear mudguard, carrier, tail light
  const rg = new THREE.CylinderGeometry(RRr + 0.04, RRr + 0.04, 0.12, 12, 1, true, -0.3, 1.9);
  rg.rotateZ(Math.PI / 2);
  rg.translate(0, RRr, zR);
  P.push(rg.toNonIndexed());
  const carrier = new THREE.BoxGeometry(0.22, 0.02, 0.3);
  carrier.translate(0, 0.82, zR - 0.05);
  C.push(carrier.toNonIndexed());

  const root2 = new THREE.Group();
  root.add(root2);
  const meshOf = (arr, mat) => { const g = mergeGeometries(arr); const me = new THREE.Mesh(g, mat); me.castShadow = true; root2.add(me); return me; };
  const body = meshOf(P, paint);
  const trim = meshOf(T, m.trim);
  meshOf(C, m.chrome);

  // front assembly about the steering axis (rake ~27 deg, typical commuter)
  const rake = 0.47;
  const steer = new THREE.Group();
  steer.position.set(0, 0.95, zF + 0.28);
  steer.rotation.x = -rake; // axis tilted back at the top
  const steerInner = new THREE.Group();
  steer.add(steerInner);
  root.add(steer);
  const forkLen = 0.95 - RF;
  const FT = [], FC = [];
  for (const s of [-1, 1]) {
    const f = new THREE.CylinderGeometry(0.018, 0.018, forkLen / Math.cos(rake), 6);
    f.translate(s * 0.075, -forkLen / Math.cos(rake) / 2, 0);
    FC.push(f.toNonIndexed());
  }
  const bar = new THREE.CylinderGeometry(0.012, 0.012, 0.64, 6);
  bar.rotateZ(Math.PI / 2);
  bar.translate(0, 0.1, 0.06);
  FC.push(bar.toNonIndexed());
  const hlBody = new THREE.CylinderGeometry(0.08, 0.075, 0.1, 12);
  hlBody.rotateX(Math.PI / 2);
  hlBody.translate(0, 0.02, -0.12);
  FT.push(hlBody.toNonIndexed());
  const fg = new THREE.CylinderGeometry(RF + 0.035, RF + 0.035, 0.09, 10, 1, true, 0.2, 1.6);
  fg.rotateZ(Math.PI / 2);
  fg.translate(0, -forkLen / Math.cos(rake) + 0.0, 0);
  const fgm = new THREE.Mesh(fg, paint);
  steerInner.add(new THREE.Mesh(mergeGeometries(FC), m.chrome), new THREE.Mesh(mergeGeometries(FT), m.trim), fgm);
  const L2 = lightMats();
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.07, 14), L2.head);
  lens.position.set(0, 0.02, -0.171);
  lens.rotation.y = Math.PI;
  steerInner.add(lens);
  const tail = new THREE.Mesh(roundedBox(0.12, 0.06, 0.05, 0.02), L2.tail);
  tail.position.set(0, 0.8, zR + 0.12);
  root.add(tail);
  const pm = plateMaterial(opts.plate);
  const pr = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.1), pm);
  pr.position.set(0, 0.68, zR + 0.16);
  root.add(pr);

  // wheels: the front hangs off the steering assembly visually, but we drive it from the root so the
  // suspension and steer can be applied independently: front pivot steers about the raked axis
  const wF = wheelObject(RF, spec.tyres.width, RF - 0.06, { bike: true });
  const wR = wheelObject(RRr, spec.tyres.width * 1.1, RRr - 0.06, { bike: true });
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

// -------------------------------------------------------------------------------- rickshaw
function buildRickshaw(spec, opts) {
  const d = spec.dims, m = mats();
  const { wheelbase: WB, width: W, height: H, length: L } = d;
  const RF = spec.tyres.rF, RRr = spec.tyres.rR;
  const zF = -WB / 2, zR = WB / 2, zFront = zF - d.overhangF, zBack = zFront + L;
  const root = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: opts.color, roughness: 0.4, metalness: 0.3 });
  // body tub: extrude the plan outline (narrow nose, full width behind the driver) and taper
  const plan = new THREE.Shape();
  const hw = W / 2;
  plan.moveTo(-0.22, zFront);
  plan.lineTo(0.22, zFront);
  plan.quadraticCurveTo(hw * 0.9, zFront + 0.35, hw, zFront + 0.95);
  plan.lineTo(hw, zBack - 0.05);
  plan.lineTo(-hw, zBack - 0.05);
  plan.lineTo(-hw, zFront + 0.95);
  plan.quadraticCurveTo(-hw * 0.9, zFront + 0.35, -0.22, zFront);
  const tub = new THREE.ExtrudeGeometry(plan, { depth: 0.5, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2 });
  tub.rotateX(-Math.PI / 2); // shape y -> -z... fix orientation below
  tub.scale(1, 1, -1);
  tub.translate(0, d.clearance + 0.06, 0);
  // the extrude flips winding with the mirror: rebuild normals and use double side
  tub.computeVertexNormals();
  const tubPaint = paint.clone();
  tubPaint.side = THREE.DoubleSide;
  const body = new THREE.Mesh(tub, tubPaint);
  body.castShadow = true;
  root.add(body);
  // front cowl up to the windscreen
  const cowl = new THREE.Mesh(roundedBox(0.5, 0.45, 0.3, 0.08), paint);
  cowl.position.set(0, d.clearance + 0.8, zFront + 0.25);
  cowl.castShadow = true;
  root.add(cowl);
  // canopy: black canvas hood over the frame
  const canopyShape = new THREE.Shape();
  canopyShape.moveTo(-hw, 0);
  canopyShape.quadraticCurveTo(-hw, 0.35, -hw * 0.6, 0.4);
  canopyShape.lineTo(hw * 0.6, 0.4);
  canopyShape.quadraticCurveTo(hw, 0.35, hw, 0);
  canopyShape.lineTo(hw - 0.03, 0);
  canopyShape.quadraticCurveTo(hw - 0.03, 0.33, hw * 0.6, 0.37);
  canopyShape.lineTo(-hw * 0.6, 0.37);
  canopyShape.quadraticCurveTo(-hw + 0.03, 0.33, -hw + 0.03, 0);
  const canopyLen = zBack - (zFront + 0.4);
  const cg = new THREE.ExtrudeGeometry(canopyShape, { depth: canopyLen, bevelEnabled: false, curveSegments: 6 });
  cg.translate(0, H - 0.4, zFront + 0.4);
  const canopy = new THREE.Mesh(cg, m.canvas);
  canopy.castShadow = true;
  root.add(canopy);
  const T = [];
  for (const [x, z] of [[-hw + 0.03, zFront + 0.45], [hw - 0.03, zFront + 0.45], [-hw + 0.03, zBack - 0.08], [hw - 0.03, zBack - 0.08]]) {
    const p = new THREE.CylinderGeometry(0.02, 0.02, H - 0.4 - (d.clearance + 0.5), 6);
    p.translate(x, (H - 0.4 + d.clearance + 0.5) / 2, z);
    T.push(p.toNonIndexed());
  }
  // seats: driver up front, passenger bench at the back
  const ds = roundedBox(0.4, 0.1, 0.35, 0.05);
  ds.translate(0, d.clearance + 0.62, zF + 0.55);
  T.push(ds);
  const bench = roundedBox(W - 0.15, 0.12, 0.42, 0.05);
  bench.translate(0, d.clearance + 0.58, zR - 0.15);
  T.push(bench);
  const back = new THREE.BoxGeometry(W - 0.15, 0.45, 0.08);
  back.translate(0, d.clearance + 0.9, zR + 0.08);
  T.push(back.toNonIndexed());
  const bar = new THREE.CylinderGeometry(0.012, 0.012, 0.6, 6);
  bar.rotateZ(Math.PI / 2);
  bar.translate(0, d.clearance + 1.05, zFront + 0.5);
  T.push(bar.toNonIndexed());
  const trim = new THREE.Mesh(mergeGeometries(T.map((g) => (g.index ? g.toNonIndexed() : g))), m.trim);
  root.add(trim);
  // windscreen
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.5), m.glass);
  ws.position.set(0, H - 0.68, zFront + 0.42);
  ws.rotation.x = -0.12;
  root.add(ws);
  const L2 = lightMats();
  const head = new THREE.Mesh(new THREE.CircleGeometry(0.07, 14), L2.head);
  head.position.set(0, d.clearance + 0.9, zFront - 0.03);
  head.rotation.y = Math.PI;
  const tl = [];
  for (const s of [-1, 1]) { const g = roundedBox(0.12, 0.08, 0.04, 0.02); g.translate(s * (hw - 0.12), d.clearance + 0.45, zBack - 0.03); tl.push(g); }
  const tail = new THREE.Mesh(mergeGeometries(tl), L2.tail);
  root.add(head, tail);
  const pm = plateMaterial(opts.plate);
  const pr = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.1), pm);
  pr.position.set(0, d.clearance + 0.3, zBack + 0.0);
  root.add(pr);
  const wheels = [];
  for (const [x, z, R] of [[0, zF, RF], [-d.trackR / 2, zR, RRr], [d.trackR / 2, zR, RRr]]) {
    const w = wheelObject(R, spec.tyres.width, R - 0.1, { steel: true, spokes: 4 });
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

// ------------------------------------------------------------------------------------ cart
function buildCart(spec, opts) {
  const d = spec.dims, m = mats();
  const { wheelbase: WB, width: W, height: H, length: L } = d;
  const R = spec.tyres.rF;
  const zF = -WB / 2, zR = WB / 2, zFront = zF - d.overhangF, zBack = zFront + L;
  const root = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: opts.color, roughness: 0.45, metalness: 0.1 });
  const P = [], T = [];
  const deck = roundedBox(W - 0.06, 0.16, L - 0.1, 0.12);
  deck.translate(0, d.clearance + 0.2, (zFront + zBack) / 2);
  P.push(deck);
  const cowl = roundedBox(W - 0.1, 0.45, 0.5, 0.14);
  cowl.translate(0, d.clearance + 0.5, zFront + 0.3);
  P.push(cowl);
  const seatBase = roundedBox(W - 0.2, 0.35, 0.55, 0.06);
  seatBase.translate(0, d.clearance + 0.45, zR - 0.35);
  P.push(seatBase);
  const roof = roundedBox(W + 0.02, 0.05, L * 0.72, 0.1);
  roof.translate(0, H - 0.03, (zFront + zBack) / 2 + 0.15);
  P.push(roof);
  const cushion = roundedBox(W - 0.25, 0.1, 0.5, 0.05);
  cushion.translate(0, d.clearance + 0.68, zR - 0.35);
  T.push(cushion);
  const back = roundedBox(W - 0.25, 0.4, 0.08, 0.04);
  back.translate(0, d.clearance + 0.95, zR - 0.08);
  T.push(back);
  for (const [x, z] of [[-W / 2 + 0.08, zF + 0.35], [W / 2 - 0.08, zF + 0.35], [-W / 2 + 0.08, zR - 0.02], [W / 2 - 0.08, zR - 0.02]]) {
    const p = new THREE.CylinderGeometry(0.022, 0.022, H - d.clearance - 0.3, 6);
    p.translate(x, (H + d.clearance + 0.3) / 2, z);
    T.push(p.toNonIndexed());
  }
  const col = new THREE.CylinderGeometry(0.02, 0.02, 0.55, 6);
  col.rotateX(0.6);
  col.translate(-W * 0.22, d.clearance + 0.85, zF + 0.5);
  T.push(col.toNonIndexed());
  const body = new THREE.Mesh(mergeGeometries(P.map((g) => (g.index ? g.toNonIndexed() : g))), paint);
  body.castShadow = true;
  const trim = new THREE.Mesh(mergeGeometries(T.map((g) => (g.index ? g.toNonIndexed() : g))), m.seat);
  root.add(body, trim);
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.15, 0.55), m.glass);
  ws.position.set(0, H - 0.4, zF + 0.32);
  ws.rotation.x = -0.15;
  root.add(ws);
  const L2 = lightMats();
  const hl = [];
  for (const s of [-1, 1]) { const g = new THREE.CircleGeometry(0.06, 12); g.rotateY(Math.PI); g.translate(s * 0.35, d.clearance + 0.55, zFront - 0.01); hl.push(g); }
  const head = new THREE.Mesh(mergeGeometries(hl), L2.head);
  const tl = [];
  for (const s of [-1, 1]) { const g = roundedBox(0.1, 0.06, 0.03, 0.01); g.translate(s * (W / 2 - 0.1), d.clearance + 0.3, zBack - 0.02); tl.push(g); }
  const tail = new THREE.Mesh(mergeGeometries(tl), L2.tail);
  root.add(head, tail);
  const wheels = [];
  for (const [x, z] of [[-d.trackF / 2, zF], [d.trackF / 2, zF], [-d.trackR / 2, zR], [d.trackR / 2, zR]]) {
    const w = wheelObject(R, spec.tyres.width, 0.1, { steel: true, spokes: 4 });
    w.pivot.position.set(x, R, z);
    root.add(w.pivot);
    wheels.push(w);
  }
  const sw = new THREE.Group();
  sw.position.set(-W * 0.22, d.clearance + 1.02, zF + 0.62);
  sw.rotation.x = -0.95;
  sw.add(new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.018, 6, 16), m.trim));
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

/** Build the model for a spec. opts: { color, plate, security }. */
export function buildModel(spec, opts) {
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
