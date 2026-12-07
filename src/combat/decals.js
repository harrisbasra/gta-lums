// Decals: bullet holes, glass cracks, blood splats and scorch marks. Each kind is one
// InstancedMesh used as a ring buffer, so the oldest decal is recycled when the pool is full.
// Textures are drawn on canvases at start-up.
import * as THREE from 'three';
import { canvas2d } from './util.js';

function holeTex(kind) {
  const S = 64;
  const [c, g] = canvas2d(S, S);
  const m = S / 2;
  const rad = (r, stops) => {
    const gr = g.createRadialGradient(m, m, 0, m, m, r);
    for (const [o, col] of stops) gr.addColorStop(o, col);
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
  };
  if (kind === 'metal') {
    // bright scraped ring around a dark dent
    rad(S * 0.5, [[0, 'rgba(20,20,20,1)'], [0.22, 'rgba(40,40,40,1)'], [0.3, 'rgba(210,210,205,0.9)'], [0.55, 'rgba(150,150,145,0.35)'], [1, 'rgba(120,120,120,0)']]);
  } else if (kind === 'glass') {
    // star crack
    g.strokeStyle = 'rgba(235,240,245,0.85)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + Math.random() * 0.3;
      g.beginPath();
      g.moveTo(m, m);
      let x = m, y = m;
      for (let k = 0; k < 4; k++) {
        x += Math.cos(a + (Math.random() - 0.5) * 0.4) * S * 0.11;
        y += Math.sin(a + (Math.random() - 0.5) * 0.4) * S * 0.11;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    for (const r of [0.12, 0.22]) {
      g.beginPath();
      g.arc(m, m, S * r, 0, Math.PI * 2);
      g.stroke();
    }
    rad(S * 0.08, [[0, 'rgba(10,10,10,1)'], [1, 'rgba(10,10,10,0)']]);
  } else if (kind === 'wood') {
    rad(S * 0.5, [[0, 'rgba(15,10,5,1)'], [0.18, 'rgba(40,25,15,1)'], [0.3, 'rgba(200,160,110,0.8)'], [1, 'rgba(160,120,80,0)']]);
  } else {
    // masonry / ground: dark hole, chipped crater, dust halo
    rad(S * 0.5, [[0, 'rgba(10,8,6,1)'], [0.16, 'rgba(25,20,18,1)'], [0.28, 'rgba(90,80,70,0.85)'], [0.5, 'rgba(120,110,100,0.35)'], [1, 'rgba(120,110,100,0)']]);
    const d = g.getImageData(0, 0, S, S);
    for (let i = 3; i < d.data.length; i += 4) d.data[i] *= 0.65 + Math.random() * 0.35;
    g.putImageData(d, 0, 0);
  }
  return c;
}

function bloodTex() {
  const S = 128;
  const [c, g] = canvas2d(S, S);
  g.fillStyle = 'rgba(95,8,8,0.95)';
  for (let i = 0; i < 34; i++) {
    const a = Math.random() * Math.PI * 2, d = Math.random() ** 2 * S * 0.38;
    g.beginPath();
    g.arc(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, S * (0.02 + Math.random() * (d < S * 0.15 ? 0.16 : 0.05)), 0, Math.PI * 2);
    g.fill();
  }
  return c;
}

function scorchTex() {
  const S = 128;
  const [c, g] = canvas2d(S, S);
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(8,7,6,0.95)');
  gr.addColorStop(0.45, 'rgba(18,15,12,0.8)');
  gr.addColorStop(1, 'rgba(30,25,20,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, S, S);
  // radial streaks
  g.strokeStyle = 'rgba(10,8,6,0.5)';
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * Math.PI * 2, r0 = S * 0.2, r1 = S * (0.35 + Math.random() * 0.15);
    g.lineWidth = 1 + Math.random() * 3;
    g.beginPath();
    g.moveTo(S / 2 + Math.cos(a) * r0, S / 2 + Math.sin(a) * r0);
    g.lineTo(S / 2 + Math.cos(a) * r1, S / 2 + Math.sin(a) * r1);
    g.stroke();
  }
  const d = g.getImageData(0, 0, S, S);
  for (let i = 3; i < d.data.length; i += 4) d.data[i] *= 0.7 + Math.random() * 0.3;
  g.putImageData(d, 0, 0);
  return c;
}

const TEX = {
  hole: () => holeTex('masonry'), metal: () => holeTex('metal'), glass: () => holeTex('glass'), wood: () => holeTex('wood'),
  blood: bloodTex, scorch: scorchTex,
};
// pool sizes and default sizes (m): a 9 mm hole with spall is ~3-5 cm across in brick
const SPEC = {
  hole: { cap: 220, size: 0.09 }, metal: { cap: 80, size: 0.06 }, glass: { cap: 40, size: 0.22 }, wood: { cap: 40, size: 0.07 },
  blood: { cap: 60, size: 0.8 }, scorch: { cap: 24, size: 4 },
};

export class Decals {
  constructor(scene) {
    this.scene = scene;
    this.pools = {};
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._q2 = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this._z = new THREE.Vector3(0, 0, 1);
  }

  pool(kind) {
    if (this.pools[kind]) return this.pools[kind];
    const spec = SPEC[kind];
    const tex = new THREE.CanvasTexture(TEX[kind]());
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({
      map: tex, transparent: true, depthWrite: false, roughness: kind === 'blood' ? 0.25 : 0.95, metalness: kind === 'metal' ? 0.6 : 0,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, spec.cap);
    im.count = 0;
    im.frustumCulled = false;
    im.receiveShadow = true;
    im.renderOrder = 2;
    this.scene.add(im);
    this.pools[kind] = { im, spec, next: 0, count: 0 };
    return this.pools[kind];
  }

  /** Stick a decal at point, facing normal. size in metres (defaults per kind). */
  add(kind, point, normal, size) {
    if (!SPEC[kind]) kind = 'hole';
    const P = this.pool(kind);
    const s = size ?? P.spec.size * (0.8 + Math.random() * 0.4);
    this._q.setFromUnitVectors(this._z, normal);
    this._q2.setFromAxisAngle(this._z, Math.random() * Math.PI * 2);
    this._q.multiply(this._q2);
    this._p.copy(point).addScaledVector(normal, 0.01);
    this._m.compose(this._p, this._q, this._s.set(s, s, s));
    const i = P.next;
    P.im.setMatrixAt(i, this._m);
    P.next = (P.next + 1) % P.spec.cap;
    P.count = Math.min(P.spec.cap, P.count + 1);
    P.im.count = P.count;
    P.im.instanceMatrix.needsUpdate = true;
    return i;
  }

  clear() {
    for (const P of Object.values(this.pools)) { P.count = 0; P.next = 0; P.im.count = 0; }
  }
}
