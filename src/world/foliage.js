// Leaf, frond and bark textures for the campus tree species, painted leaf by leaf on canvases.
// Species seen on campus (reference/campus-notes.md): sheesham (Dalbergia sissoo: airy crowns of
// small round leaflets, dark furrowed bark), neem (Azadirachta indica: dense, bright, narrow toothed
// leaflets), pipal (Ficus religiosa: big heart-shaped leaves with drip tips, pale smooth bark), amaltas
// (Cassia fistula: large oval leaflets and hanging chains of yellow flowers), eucalyptus (long
// blue-grey sickle leaves, pale patchy bark) and the date palm.
//
// Each species is one atlas so trunk, crown and leaf cards draw in one instanced call (trees.js):
// top half (v 0.5-1) the opaque crown core, bottom-left (u, v 0-0.5) an alpha leaf cluster for the
// cards, bottom-right the bark. Above 'low' the bark region is repainted from the CC0 bark photo
// (public/textures) once it has loaded.
import * as THREE from 'three';
import { rng } from '../core/textures.js';

export const SPECIES = {
  // hue/sat/light of a sunlit leaf; leaf = leaf length in px at 512; shape picks the painter
  sheesham: { hue: 88, sat: 42, light: 40, leaf: 13, shape: 'round', density: 0.8, bark: [0.85, 0.72, 0.62] },
  neem: { hue: 98, sat: 48, light: 34, leaf: 15, shape: 'narrow', density: 1.15, bark: [0.75, 0.66, 0.6] },
  pipal: { hue: 104, sat: 40, light: 31, leaf: 30, shape: 'heart', density: 0.75, bark: [1.15, 1.1, 1.05] },
  amaltas: { hue: 84, sat: 45, light: 38, leaf: 22, shape: 'oval', density: 0.85, flowers: true, bark: [0.95, 0.85, 0.78] },
  eucalyptus: { hue: 95, sat: 18, light: 44, leaf: 26, shape: 'sickle', density: 0.7, bark: [1.25, 1.2, 1.12] },
  // shrubs: clipped ficus / box, and bougainvillea in flower (magenta bracts), common in Lahore gardens
  shrub: { hue: 100, sat: 40, light: 30, leaf: 11, shape: 'oval', density: 1.2, bark: [0.8, 0.7, 0.6] },
  bougainvillea: { hue: 92, sat: 42, light: 32, leaf: 14, shape: 'heart', density: 1.0, blossom: 325, bark: [0.8, 0.7, 0.6] },
};

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

/** One leaf: outline by shape, a lighter upper half and a midrib, at (x, y) pointing along ang. */
function leaf(ctx, x, y, len, ang, shape, h, s, l, rand) {
  const w = shape === 'narrow' ? len * 0.22 : shape === 'sickle' ? len * 0.16 : shape === 'heart' ? len * 0.62 : shape === 'round' ? len * 0.62 : len * 0.42;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.beginPath();
  if (shape === 'heart') {
    // broad base, long drip tip (pipal)
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(w * 0.9, -len * 0.1, w * 0.7, len * 0.55, 0, len * 1.15);
    ctx.bezierCurveTo(-w * 0.7, len * 0.55, -w * 0.9, -len * 0.1, 0, 0);
  } else if (shape === 'sickle') {
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(w * 1.4, len * 0.5, w * 0.6, len);
    ctx.quadraticCurveTo(-w * 0.2, len * 0.5, 0, 0);
  } else {
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(w, len * 0.45, 0, len);
    ctx.quadraticCurveTo(-w, len * 0.45, 0, 0);
  }
  const dl = (rand() - 0.5) * 14;
  ctx.fillStyle = `hsl(${h + (rand() - 0.5) * 16},${s + (rand() - 0.5) * 14}%,${l + dl}%)`;
  ctx.fill();
  // one half catches more light
  ctx.clip();
  ctx.fillStyle = `hsla(${h + 8},${s}%,${Math.min(80, l + 14 + dl)}%,0.45)`;
  ctx.fillRect(0, 0, w * 1.5, len * 1.2);
  ctx.strokeStyle = `hsla(${h + 10},${s - 10}%,${l + 22}%,0.5)`;
  ctx.lineWidth = Math.max(0.6, len * 0.05);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, len * 0.95);
  ctx.stroke();
  ctx.restore();
}

/**
 * A cluster of leafy twigs in a square (x0, y0, size S) with a transparent ground: twigs fan out from
 * the centre, leaves (pinnate pairs or single, by species) along each twig, sunlit above.
 */
function cluster(ctx, x0, y0, S, sp, rand, { core = false } = {}) {
  const k = S / 512;
  const twigs = core ? 30 : Math.round(24 * sp.density);
  const cx = x0 + S / 2, cy = y0 + S / 2;
  for (let t = 0; t < twigs; t++) {
    const a = rand() * Math.PI * 2;
    const L = (core ? 120 + rand() * 260 : 90 + rand() * 120) * k;
    const sx = core ? x0 + rand() * S : cx + Math.cos(a) * 20 * k, sy = core ? y0 + rand() * S : cy + Math.sin(a) * 20 * k;
    const bend = (rand() - 0.5) * 0.6;
    ctx.strokeStyle = 'rgba(70,58,40,0.8)';
    ctx.lineWidth = 2 * k + 1;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    const ex = sx + Math.cos(a + bend) * L, ey = sy + Math.sin(a + bend) * L;
    ctx.quadraticCurveTo(sx + Math.cos(a) * L * 0.5, sy + Math.sin(a) * L * 0.5, ex, ey);
    ctx.stroke();
    const n = Math.round((L / (sp.leaf * k * 0.7)) * (core ? 1.4 : 1));
    for (let i = 1; i <= n; i++) {
      const f = i / (n + 1);
      const px = sx + (ex - sx) * f + Math.cos(a + Math.PI / 2) * bend * L * f * (1 - f) * 0.8;
      const py = sy + (ey - sy) * f + Math.sin(a + Math.PI / 2) * bend * L * f * (1 - f) * 0.8;
      // light from the top of the canvas: upper leaves brighter
      const lit = sp.light + ((cy - py) / S) * 16 - (core ? 13 : 0);
      const len = sp.leaf * k * (0.75 + rand() * 0.5) * (sp.shape === 'sickle' ? 1 : 1 - 0.3 * f);
      for (const side of sp.shape === 'heart' || sp.shape === 'sickle' ? [rand() < 0.5 ? -1 : 1] : [-1, 1]) {
        const la = a + side * (0.9 + rand() * 0.5) - Math.PI / 2 + (sp.shape === 'sickle' ? 0.6 : 0);
        leaf(ctx, px, py, len, la, sp.shape, sp.hue, sp.sat, lit, rand);
      }
    }
    // bougainvillea: papery bracts in loose bunches at the twig ends
    if (sp.blossom && rand() < (core ? 0.55 : 0.75)) {
      for (let j = 0; j < 18; j++) {
        const fx = ex + (rand() - 0.5) * 50 * k, fy = ey + (rand() - 0.5) * 50 * k;
        ctx.fillStyle = `hsl(${sp.blossom + rand() * 14 - 7},${70 + rand() * 20}%,${42 + rand() * 18}%)`;
        ctx.beginPath();
        ctx.ellipse(fx, fy, (6 + rand() * 4) * k, (4 + rand() * 3) * k, rand() * 3, 0, 7);
        ctx.fill();
      }
    }
    // amaltas: hanging chains of yellow flowers
    if (sp.flowers && rand() < (core ? 0.25 : 0.4)) {
      const fl = (60 + rand() * 80) * k;
      for (let j = 0; j < 14; j++) {
        const fy = ey + (j / 14) * fl, fx = ex + Math.sin(j * 0.7) * 3 * k;
        ctx.fillStyle = `hsl(${48 + rand() * 8},${85 + rand() * 10}%,${52 + rand() * 14 - j}%)`;
        ctx.beginPath();
        ctx.arc(fx + (rand() - 0.5) * 8 * k, fy, (4 + rand() * 3) * k * (1 - j / 22), 0, 7);
        ctx.fill();
      }
    }
  }
}

/** Furrowed bark, drawn procedurally (replaced by the photo above 'low'). */
function bark(ctx, x0, y0, S, rand) {
  ctx.fillStyle = '#5b4c3e';
  ctx.fillRect(x0, y0, S, S);
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(${rand() < 0.5 ? '30,24,18' : '120,105,90'},${0.2 + rand() * 0.3})`;
    ctx.fillRect(x0 + rand() * S, y0 + rand() * S, 2 + rand() * 4, 20 + rand() * 80);
  }
}

let barkImage = null, barkWaiting = [];
/** The bark photo (public/textures/bark_col_1k.webp), loaded once; calls back when ready. */
function withBarkPhoto(fn) {
  if (barkImage) return fn(barkImage);
  barkWaiting.push(fn);
  if (barkWaiting.length > 1) return;
  const img = new Image();
  img.onload = () => { barkImage = img; for (const f of barkWaiting) f(img); barkWaiting = []; };
  img.src = `${import.meta.env.BASE_URL}textures/bark_col_1k.webp`;
}

/** The species atlas (size 512 on low/medium, 1024 above), as a texture. */
export function speciesAtlas(name, seed, { size = 512, photoBark = true } = {}) {
  const sp = SPECIES[name];
  const [c, ctx] = canvas(size, size);
  const rand = rng(seed);
  const H = size / 2;
  // crown core: dense, darker leaves on a dark ground (the shade inside a crown)
  ctx.fillStyle = `hsl(${sp.hue}, ${sp.sat - 12}%, ${sp.light * 0.32}%)`;
  ctx.fillRect(0, 0, size, H);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, size, H);
  ctx.clip();
  for (let i = 0; i < 4; i++) cluster(ctx, (i % 2) * H, 0, H, sp, rand, { core: true });
  ctx.restore();
  // the card cluster
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, H, H, H);
  ctx.clip();
  cluster(ctx, 0, H, H, sp, rand);
  ctx.restore();
  bark(ctx, H, H, H, rand);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (photoBark) withBarkPhoto((img) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(H, H, H, H);
    ctx.clip();
    ctx.drawImage(img, H, H, H, H);
    // species tint: multiply, then lift pale barks (pipal, eucalyptus) with a screen
    const [r, g, b] = sp.bark;
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgb(${Math.min(255, r * 200)},${Math.min(255, g * 200)},${Math.min(255, b * 200)})`;
    ctx.fillRect(H, H, H, H);
    if (r > 1) {
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = `rgba(150,145,135,${(r - 1) * 1.6})`;
      ctx.fillRect(H, H, H, H);
    }
    ctx.restore();
    t.needsUpdate = true;
  });
  return t;
}

/** Date palm frond (alpha): a midrib with stiff V-set leaflets. The card spans the frond length in v. */
export function frondAtlas(seed = 31, size = 256) {
  const [c, ctx] = canvas(size / 2, size);
  const rand = rng(seed);
  const W = size / 2, k = size / 256;
  // the bottom strip doubles as trunk bark: diamond pattern of old frond bases
  ctx.strokeStyle = '#7a6a45';
  ctx.lineWidth = 3 * k;
  ctx.beginPath(); ctx.moveTo(W / 2, size); ctx.lineTo(W / 2, 4 * k); ctx.stroke();
  for (let y = size - 6 * k; y > 8 * k; y -= 3.2 * k) {
    const f = (size - y) / size;
    const len = (W / 2 - 2) * Math.sin(f * Math.PI * 0.92 + 0.12);
    for (const s of [-1, 1]) {
      const l = 24 + rand() * 16 + f * 6;
      ctx.strokeStyle = `hsl(${80 + rand() * 14},${24 + rand() * 14}%,${l}%)`;
      ctx.lineWidth = 1.8 * k;
      ctx.beginPath();
      ctx.moveTo(W / 2, y);
      ctx.lineTo(W / 2 + s * len, y - len * 0.5 - rand() * 3 * k);
      ctx.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
