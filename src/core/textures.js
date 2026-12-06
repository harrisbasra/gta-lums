// Procedural textures drawn on canvases at start-up, so the repo ships no third-party images.
// Every texture comes with a matching bump map (grey = height), which gives brick joints and
// window reveals real depth under the sun.
import * as THREE from 'three';

let anisotropy = 4;
export const setAnisotropy = (a) => (anisotropy = a);

/** Seeded random so textures are identical on every load. */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5), ((s ^= s >>> 13) >>> 0) / 4294967296);
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function toTexture(c, { repeat = true, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

const hex = (c) => new THREE.Color(c);
const shade = (c, k) => {
  const col = hex(c);
  col.offsetHSL(0, 0, k);
  return `#${col.getHexString()}`;
};

/**
 * Draw a painter on a colour canvas and a bump canvas at once.
 * paint(ctx, bump, w, h, rand): bump starts mid-grey; darker = recessed.
 */
export function makeTex(w, h, paint, seed = 1, opts = {}) {
  const [c, ctx] = canvas(w, h);
  const [b, bump] = canvas(w, h);
  bump.fillStyle = '#808080';
  bump.fillRect(0, 0, w, h);
  paint(ctx, bump, w, h, rng(seed));
  return { map: toTexture(c, opts), bump: toTexture(b, { ...opts, srgb: false }) };
}

// ------------------------------------------------------------------ brick
/** Running-bond brickwork. Lahore campus brick: small reddish-orange units, pale lime-cement joints. */
export function brickCourses(ctx, bump, x0, y0, w, h, o) {
  const { courses, brickLen, colors, mortar, rand } = o;
  const ch = h / courses;
  ctx.fillStyle = mortar;
  ctx.fillRect(x0, y0, w, h);
  bump.fillStyle = '#4a4a4a';
  bump.fillRect(x0, y0, w, h);
  for (let r = 0; r < courses; r++) {
    const y = y0 + r * ch;
    const off = (r % 2) * brickLen * 0.5;
    for (let x = x0 - off; x < x0 + w; x += brickLen) {
      const base = colors[Math.floor(rand() * colors.length)];
      ctx.fillStyle = shade(base, (rand() - 0.5) * 0.06);
      const bx = Math.max(x0, x + 1), bw = Math.min(x0 + w, x + brickLen - 1) - bx;
      if (bw <= 0) continue;
      ctx.fillRect(bx, y + 1, bw, ch - 2);
      bump.fillStyle = `rgb(${150 + rand() * 30 | 0},${150 + rand() * 30 | 0},${150 + rand() * 30 | 0})`;
      bump.fillRect(bx, y + 1, bw, ch - 2);
      // speckle and soot
      for (let k = 0; k < 3; k++) {
        ctx.fillStyle = `rgba(40,20,10,${rand() * 0.12})`;
        ctx.fillRect(bx + rand() * bw, y + 1 + rand() * (ch - 3), 2, 1);
      }
    }
  }
}

export const BRICK = {
  colors: ['#a4532f', '#b05c35', '#9a4b2a', '#b8693f', '#8f452a'],
  mortar: '#c9b9a0',
};

export function brickTexture(seed = 3, colors = BRICK.colors, mortar = BRICK.mortar) {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => brickCourses(ctx, bump, 0, 0, w, h, { courses: 16, brickLen: 42.67, colors, mortar, rand }), seed);
}

// ------------------------------------------------------------------ facades (one bay x one storey)
/**
 * A facade tile covering `bays` window bays by one storey, drawn from a style description.
 * u spans `bays * bayWidth` metres, v spans one storey. See src/world/styles.js.
 */
export function facadeTexture(st, seed = 7, { ground = false } = {}) {
  const W = 256 * st.bays, H = 256;
  return makeTex(W, H, (ctx, bump, w, h, rand) => {
    const courses = Math.round(st.storeyHeight / 0.085);
    if (st.wall === 'brick') brickCourses(ctx, bump, 0, 0, w, h, { courses, brickLen: (256 / st.bayWidth) * 0.24, colors: st.brick || BRICK.colors, mortar: st.mortar || BRICK.mortar, rand });
    else plaster(ctx, bump, w, h, st.plaster || '#e6dccb', rand);
    const pxm = 256 / st.bayWidth; // pixels per metre horizontally
    const pym = 256 / st.storeyHeight;
    for (let b = 0; b < st.bays; b++) {
      const cx = (b + 0.5) * 256;
      const win = ground && st.groundWindow ? st.groundWindow : st.window;
      if (!win || (st.blankBays && st.blankBays.includes(b))) continue;
      const ww = win.w * pxm, wh = win.h * pym, sill = h - win.sill * pym;
      const top = sill - wh;
      // band of concrete or brick soldier course over the opening
      if (st.lintel) {
        ctx.fillStyle = st.lintel;
        ctx.fillRect(cx - ww / 2 - 6, top - 10, ww + 12, 10);
      }
      // opening: recess shadow, frame, glass
      const path = () => {
        ctx.beginPath();
        if (win.shape === 'arch') {
          ctx.moveTo(cx - ww / 2, sill);
          ctx.lineTo(cx - ww / 2, top + ww / 2);
          ctx.arc(cx, top + ww / 2, ww / 2, Math.PI, 0);
          ctx.lineTo(cx + ww / 2, sill);
        } else if (win.shape === 'pointed') {
          ctx.moveTo(cx - ww / 2, sill);
          ctx.lineTo(cx - ww / 2, top + ww * 0.55);
          ctx.quadraticCurveTo(cx - ww / 2, top + ww * 0.1, cx, top);
          ctx.quadraticCurveTo(cx + ww / 2, top + ww * 0.1, cx + ww / 2, top + ww * 0.55);
          ctx.lineTo(cx + ww / 2, sill);
        } else ctx.rect(cx - ww / 2, top, ww, wh);
        ctx.closePath();
      };
      ctx.save();
      path();
      ctx.fillStyle = win.glass || '#27343c';
      ctx.fill();
      ctx.clip();
      // sky reflection gradient
      const g = ctx.createLinearGradient(0, top, 0, sill);
      g.addColorStop(0, 'rgba(200,215,225,0.35)');
      g.addColorStop(0.6, 'rgba(120,140,150,0.05)');
      g.addColorStop(1, 'rgba(0,0,0,0.25)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - ww, top, ww * 2, wh);
      // mullions
      ctx.strokeStyle = win.frame || '#2b2b2b';
      ctx.lineWidth = 4;
      const panes = win.panes || 2;
      for (let p = 1; p < panes; p++) {
        ctx.beginPath();
        ctx.moveTo(cx - ww / 2 + (ww * p) / panes, top);
        ctx.lineTo(cx - ww / 2 + (ww * p) / panes, sill);
        ctx.stroke();
      }
      if (win.transom) {
        ctx.beginPath();
        ctx.moveTo(cx - ww / 2, top + wh * win.transom);
        ctx.lineTo(cx + ww / 2, top + wh * win.transom);
        ctx.stroke();
      }
      // inner shadow from the reveal (deep-set windows)
      const depth = (win.depth || 0.2) * pxm;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(cx - ww / 2, top, ww, depth * 0.6);
      ctx.fillRect(cx - ww / 2, top, depth * 0.45, wh);
      ctx.restore();
      path();
      ctx.lineWidth = 5;
      ctx.strokeStyle = win.frame || '#2b2b2b';
      ctx.stroke();
      // bump: the opening is recessed
      bump.save();
      bump.fillStyle = '#202020';
      bump.beginPath();
      if (win.shape === 'arch' || win.shape === 'pointed') {
        bump.moveTo(cx - ww / 2, sill);
        bump.lineTo(cx - ww / 2, top + ww / 2);
        bump.arc(cx, top + ww / 2, ww / 2, Math.PI, 0);
        bump.lineTo(cx + ww / 2, sill);
      } else bump.rect(cx - ww / 2, top, ww, wh);
      bump.fill();
      bump.restore();
      // projecting sill
      ctx.fillStyle = st.sill || '#bdb3a2';
      ctx.fillRect(cx - ww / 2 - 6, sill, ww + 12, 7);
      bump.fillStyle = '#e0e0e0';
      bump.fillRect(cx - ww / 2 - 6, sill, ww + 12, 7);
      // sunshade / chajja over the window
      if (win.chajja) {
        ctx.fillStyle = win.chajja;
        ctx.fillRect(cx - ww / 2 - 14, top - 16, ww + 28, 9);
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fillRect(cx - ww / 2 - 10, top - 7, ww + 20, 14);
        bump.fillStyle = '#ffffff';
        bump.fillRect(cx - ww / 2 - 14, top - 16, ww + 28, 9);
      }
      // air-conditioner box on some hostel windows
      if (st.acUnits && rand() < st.acUnits) {
        const ax = cx + (rand() < 0.5 ? -1 : 1) * (ww / 2 + 30);
        ctx.fillStyle = '#e8e6e0';
        ctx.fillRect(ax - 22, sill - 40, 44, 30);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(ax - 22, sill - 12, 44, 3);
        bump.fillStyle = '#d0d0d0';
        bump.fillRect(ax - 22, sill - 40, 44, 30);
      }
    }
    // horizontal floor band (concrete slab edge)
    if (st.band) {
      ctx.fillStyle = st.band;
      ctx.fillRect(0, h - 12, w, 12);
      bump.fillStyle = '#b0b0b0';
      bump.fillRect(0, h - 12, w, 12);
    }
    // weathering streaks
    for (let i = 0; i < 18 * st.bays; i++) {
      ctx.fillStyle = `rgba(30,20,15,${rand() * 0.05})`;
      ctx.fillRect(rand() * w, rand() * h * 0.3, 2 + rand() * 4, h * (0.3 + rand() * 0.7));
    }
  }, seed);
}

function plaster(ctx, bump, w, h, base, rand) {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < w * h * 0.02; i++) {
    const v = (rand() - 0.5) * 0.05;
    ctx.fillStyle = shade(base, v);
    ctx.fillRect(rand() * w, rand() * h, 2, 2);
  }
  for (let i = 0; i < 25; i++) {
    ctx.fillStyle = `rgba(60,50,40,${rand() * 0.05})`;
    ctx.fillRect(rand() * w, 0, 3 + rand() * 8, h * rand());
  }
}

export function plasterTexture(base = '#e6dccb', seed = 5) {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => plaster(ctx, bump, w, h, base, rand), seed);
}

// ------------------------------------------------------------------ ground
export function grassTexture(seed = 11) {
  return makeTex(512, 512, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#5d7a35';
    ctx.fillRect(0, 0, w, h);
    // big soft patches (doob grass, worn bits)
    for (let i = 0; i < 70; i++) {
      const x = rand() * w, y = rand() * h, r = 20 + rand() * 70;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const c = rand() < 0.2 ? '150,140,90' : rand() < 0.5 ? '70,100,40' : '110,135,60';
      g.addColorStop(0, `rgba(${c},0.35)`);
      g.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 40000; i++) {
      const x = rand() * w, y = rand() * h;
      ctx.fillStyle = `hsl(${78 + rand() * 30},${35 + rand() * 25}%,${22 + rand() * 22}%)`;
      ctx.fillRect(x, y, 1, 2 + rand() * 3);
      bump.fillStyle = `rgb(${120 + rand() * 80 | 0},0,0)`;
      bump.fillRect(x, y, 1, 2);
    }
  }, seed);
}

export function dirtTexture(seed = 12, base = '#9c8566') {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = shade(base, (rand() - 0.5) * 0.16);
      ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2);
      bump.fillStyle = `rgb(${100 + rand() * 100 | 0},0,0)`;
      bump.fillRect(rand() * w, rand() * h, 2, 2);
    }
  }, seed);
}

/** Brick paving in basket weave, like the campus walkways. One tile = 2 m (brick 25 x 12.5 cm). */
export function pavingTexture(seed = 13, colors = ['#9b5a3c', '#a8664a', '#8d5138', '#b07355'], joint = '#7f7462') {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = joint;
    ctx.fillRect(0, 0, w, h);
    bump.fillStyle = '#303030';
    bump.fillRect(0, 0, w, h);
    const u = 16;
    const draw = (bx, by, bw, bh) => {
      ctx.fillStyle = shade(colors[Math.floor(rand() * colors.length)], (rand() - 0.5) * 0.07);
      ctx.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
      bump.fillStyle = `rgb(${160 + rand() * 40 | 0},0,0)`;
      bump.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
    };
    for (let i = 0; i < w / (2 * u); i++)
      for (let j = 0; j < h / (2 * u); j++) {
        const x = i * 2 * u, y = j * 2 * u;
        if ((i + j) % 2 === 0) { draw(x, y, 2 * u, u); draw(x, y + u, 2 * u, u); }
        else { draw(x, y, u, 2 * u); draw(x + u, y, u, 2 * u); }
      }
  }, seed);
}

export function asphaltTexture(seed = 14) {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#4a4a48';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 14000; i++) {
      const v = 50 + rand() * 50;
      ctx.fillStyle = `rgb(${v},${v},${v - 3})`;
      ctx.fillRect(rand() * w, rand() * h, 1, 1);
      bump.fillStyle = `rgb(${90 + rand() * 120 | 0},0,0)`;
      bump.fillRect(rand() * w, rand() * h, 1, 1);
    }
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = `rgba(20,20,20,${0.05 + rand() * 0.08})`;
      ctx.beginPath();
      ctx.ellipse(rand() * w, rand() * h, 20 + rand() * 50, 10 + rand() * 30, rand() * 3, 0, 7);
      ctx.fill();
    }
  }, seed);
}

export function concreteTexture(seed = 15, base = '#b5afa3') {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 8000; i++) {
      ctx.fillStyle = shade(base, (rand() - 0.5) * 0.08);
      ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2);
    }
    ctx.strokeStyle = 'rgba(60,55,50,0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, w, h);
    bump.strokeStyle = '#202020';
    bump.lineWidth = 3;
    bump.strokeRect(0, 0, w, h);
  }, seed);
}

/** Flat roofs: grey-brown waterproofing with patches, tanks are added as geometry. */
export function roofTexture(seed = 16) {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#8f877b';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = shade('#8f877b', (rand() - 0.5) * 0.12);
      ctx.fillRect(rand() * w, rand() * h, 2, 2);
    }
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = `rgba(${rand() < 0.5 ? '60,55,50' : '170,165,155'},0.2)`;
      ctx.fillRect(rand() * w, rand() * h, 20 + rand() * 60, 20 + rand() * 60);
    }
  }, seed);
}

export function solarTexture() {
  return makeTex(128, 256, (ctx, bump, w, h) => {
    ctx.fillStyle = '#c9ccd0';
    ctx.fillRect(0, 0, w, h);
    const cols = 6, rows = 10;
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        ctx.fillStyle = '#1d2f4f';
        ctx.fillRect(i * (w / cols) + 1, j * (h / rows) + 1, w / cols - 2, h / rows - 2);
        ctx.fillStyle = 'rgba(120,150,200,0.15)';
        ctx.fillRect(i * (w / cols) + 1, j * (h / rows) + 1, w / cols - 2, 3);
      }
  }, 1);
}

/** Painted pitch: grass with white lines is done as geometry; this is the clay/turf base. */
export function turfTexture(seed = 17, base = '#4f7a34') {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let s = 0; s < 4; s++) {
      ctx.fillStyle = s % 2 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect(0, (s * h) / 4, w, h / 4);
    }
    for (let i = 0; i < 20000; i++) {
      ctx.fillStyle = shade(base, (rand() - 0.5) * 0.12);
      ctx.fillRect(rand() * w, rand() * h, 1, 2);
    }
  }, seed);
}

export function waterTexture() {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#3d4f3a';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 300; i++) {
      ctx.strokeStyle = `rgba(160,180,170,${rand() * 0.15})`;
      ctx.beginPath();
      const x = rand() * w, y = rand() * h;
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 10, y - 3, x + 20 + rand() * 20, y);
      ctx.stroke();
    }
  }, 2);
}

/** A soft round blob used for tree-crown sprites and contact shadows. */
export function blobTexture() {
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.55)');
  g.addColorStop(0.6, 'rgba(0,0,0,0.25)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return toTexture(c, { repeat: false, srgb: false });
}

/** Foliage cluster texture with alpha, for tree crowns made of crossed cards. */
export function leavesTexture(seed = 21, hue = 95) {
  const [c, ctx] = canvas(256, 256);
  const rand = rng(seed);
  for (let i = 0; i < 900; i++) {
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * 118;
    const x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r * 0.9;
    const l = 18 + rand() * 26 - (y / 256) * 8;
    ctx.fillStyle = `hsl(${hue + rand() * 25 - 10},${35 + rand() * 25}%,${l}%)`;
    ctx.beginPath();
    ctx.ellipse(x, y, 4 + rand() * 6, 2 + rand() * 3, rand() * 3, 0, 7);
    ctx.fill();
  }
  return toTexture(c, { repeat: false });
}
