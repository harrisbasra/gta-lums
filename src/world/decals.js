// Wear and tear on the roads, so they stop looking freshly laid: cast-iron manhole covers down the
// middle of campus roads, oil stains in the lanes and on parking bays, crack networks and darker
// patch repairs. One merged mesh of flat quads with UVs into a painted atlas, drawn over the
// asphalt (one draw per chunk cell once chunked). Medium and up.
import * as THREE from 'three';
import { flatToRing, pointInRing } from '../core/geom.js';
import { rng } from '../core/textures.js';
import { roadWidth } from './ground.js';

const Y = 0.118; // just above the road markings (ground.js LAYER.roadLine)

/** 1024 atlas, 2 x 2 cells: manhole, oil stain, cracks, patch. */
function atlas() {
  const S = 1024, H = S / 2;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const rand = rng(808);
  // manhole: 60 cm cast-iron cover in a square concrete collar
  {
    const cx = H / 2, cy = H / 2;
    ctx.fillStyle = 'rgba(120,116,108,0.95)';
    ctx.fillRect(cx - 200, cy - 200, 400, 400);
    for (let i = 0; i < 900; i++) { ctx.fillStyle = `rgba(${60 + rand() * 80},${60 + rand() * 70},${55 + rand() * 60},0.35)`; ctx.fillRect(cx - 200 + rand() * 400, cy - 200 + rand() * 400, 3, 3); }
    ctx.fillStyle = '#2b2a28';
    ctx.beginPath(); ctx.arc(cx, cy, 160, 0, 7); ctx.fill();
    ctx.strokeStyle = '#4a4844'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(cx, cy, 150, 0, 7); ctx.stroke();
    ctx.lineWidth = 6;
    for (let r = 30; r < 140; r += 26) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke(); }
    for (let a = 0; a < 12; a++) { ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a * 0.5236) * 145, cy + Math.sin(a * 0.5236) * 145); ctx.stroke(); }
    for (let i = 0; i < 400; i++) { ctx.fillStyle = `rgba(${90 + rand() * 60},${60 + rand() * 30},30,${rand() * 0.25})`; ctx.fillRect(cx - 160 + rand() * 320, cy - 160 + rand() * 320, 4, 4); }
  }
  // oil stain: soft dark blotches
  for (let i = 0; i < 14; i++) {
    const x = H + H / 2 + (rand() - 0.5) * 220, y = H / 2 + (rand() - 0.5) * 220, r = 40 + rand() * 120;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(10,10,12,${0.1 + rand() * 0.14})`);
    g.addColorStop(1, 'rgba(8,8,10,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // cracks: branching dark lines
  ctx.lineCap = 'round';
  for (let k = 0; k < 6; k++) {
    let x = rand() * H, y = H + rand() * H, a = rand() * 6.28;
    ctx.strokeStyle = `rgba(12,12,12,${0.55 + rand() * 0.3})`;
    ctx.lineWidth = 2 + rand() * 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 40; s++) {
      a += (rand() - 0.5) * 0.9;
      x = Math.min(H - 4, Math.max(4, x + Math.cos(a) * 12));
      y = Math.min(S - 4, Math.max(H + 4, y + Math.sin(a) * 12));
      ctx.lineTo(x, y);
      if (rand() < 0.08) { ctx.stroke(); ctx.lineWidth = Math.max(1, ctx.lineWidth * 0.7); ctx.beginPath(); ctx.moveTo(x, y); }
    }
    ctx.stroke();
  }
  // patch repair: a darker, smoother rectangle of newer asphalt with a sealed edge
  {
    const x0 = H + 60, y0 = H + 90, w = H - 120, h = H - 180;
    ctx.fillStyle = 'rgba(30,30,32,0.55)';
    ctx.fillRect(x0, y0, w, h);
    for (let i = 0; i < 3000; i++) { const v = 30 + rand() * 40; ctx.fillStyle = `rgba(${v},${v},${v},0.25)`; ctx.fillRect(x0 + rand() * w, y0 + rand() * h, 2, 2); }
    ctx.strokeStyle = 'rgba(15,15,15,0.7)';
    ctx.lineWidth = 7;
    ctx.strokeRect(x0, y0, w, h);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const CELLS = { manhole: [0, 0.5], oil: [0.5, 0.5], cracks: [0, 0], patch: [0.5, 0] };

export function buildDecals(data) {
  const rand = rng(4242);
  const pos = [], uv = [], nor = [], idx = [];
  const quad = (x, z, w, l, ang, cell) => {
    const [u0, v0] = CELLS[cell];
    const c = Math.cos(ang), s = Math.sin(ang), n = pos.length / 3;
    for (const [a, b, uu, vv] of [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]]) {
      const lx = (a * w) / 2, lz = (b * l) / 2;
      pos.push(x + lx * c - lz * s, Y, z + lx * s + lz * c);
      uv.push(u0 + uu * 0.5, v0 + vv * 0.5);
      nor.push(0, 1, 0);
    }
    idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
  };
  for (const r of data.roads) {
    if (!r.campus || ['footway', 'path', 'cycleway', 'steps', 'pedestrian'].includes(r.kind)) continue;
    const pts = flatToRing(r.pts), w = roadWidth(r);
    let acc = 8 + rand() * 10;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.1) continue;
      const dx = (bx - ax) / L, dz = (bz - az) / L, ang = Math.atan2(dz, dx);
      for (; acc < L; acc += 14 + rand() * 22) {
        const x = ax + dx * acc, z = az + dz * acc, roll = rand();
        const side = (rand() - 0.5) * (w - 1.6);
        const ox = -dz * side, oz = dx * side;
        if (roll < 0.22) quad(x - dz * (rand() - 0.5) * 1.5, z + dx * (rand() - 0.5) * 1.5, 0.95, 0.95, ang, 'manhole');
        else if (roll < 0.45) quad(x + ox, z + oz, 1.2 + rand() * 1.2, 1.6 + rand() * 2, ang + (rand() - 0.5) * 0.5, 'oil');
        else if (roll < 0.82) quad(x + ox * 0.6, z + oz * 0.6, 2.5 + rand() * 2, 3 + rand() * 3, rand() * 6.28, 'cracks');
        else quad(x + ox * 0.4, z + oz * 0.4, Math.min(w - 0.6, 2 + rand() * 2.5), 2.5 + rand() * 4, ang, 'patch');
      }
      acc -= L;
    }
  }
  // oil drips on the parking bays
  for (const a of data.areas) {
    if (a.kind !== 'parking' || !a.campus) continue;
    const ring = flatToRing(a.outer);
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const n = Math.min(60, Math.round(((x1 - x0) * (z1 - z0)) / 40));
    for (let k = 0; k < n; k++) {
      const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0);
      if (pointInRing(x, z, ring)) quad(x, z, 1.2 + rand(), 1.5 + rand() * 1.5, rand() * 6.28, 'oil');
    }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const m = new THREE.MeshStandardMaterial({ map: atlas(), transparent: true, depthWrite: false, roughness: 0.9, metalness: 0, envMapIntensity: 0.35, polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -10 });
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  mesh.name = 'decals';
  return mesh;
}
