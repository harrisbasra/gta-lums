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
/**
 * Stretcher-bond brickwork. Lahore campus brick: small units (about 9 x 4.5 x 3 in), flush light-grey
 * mortar (reference/campus-notes.md). colors are picked at random per brick, with a slight jitter.
 */
export function brickCourses(ctx, bump, x0, y0, w, h, o) {
  const { courses, brickLen, colors, mortar, rand } = o;
  const ch = h / courses;
  ctx.fillStyle = mortar;
  ctx.fillRect(x0, y0, w, h);
  bump.fillStyle = '#4a4a4a';
  bump.fillRect(x0, y0, w, h);
  const joint = Math.max(1, ch * 0.16);
  for (let r = 0; r < courses; r++) {
    const y = y0 + r * ch;
    const off = (r % 2) * brickLen * 0.5;
    for (let x = x0 - off; x < x0 + w; x += brickLen) {
      const base = colors[Math.floor(rand() * colors.length)];
      ctx.fillStyle = shade(base, (rand() - 0.5) * 0.07);
      const bx = Math.max(x0, x + joint * 0.6), bw = Math.min(x0 + w, x + brickLen - joint * 0.6) - bx;
      if (bw <= 0) continue;
      ctx.fillRect(bx, y + joint * 0.5, bw, ch - joint);
      bump.fillStyle = `rgb(${150 + rand() * 30 | 0},${150 + rand() * 30 | 0},${150 + rand() * 30 | 0})`;
      bump.fillRect(bx, y + joint * 0.5, bw, ch - joint);
      // speckle and soot
      for (let k = 0; k < 3; k++) {
        ctx.fillStyle = `rgba(40,20,10,${rand() * 0.12})`;
        ctx.fillRect(bx + rand() * bw, y + 1 + rand() * (ch - 3), 2, 1);
      }
    }
  }
}

// 1990s campus brick, sampled from library_01 / academic-block photos (campus-notes.md palette),
// a shade brighter so sunlit walls read warm orange-red on screen rather than brown
export const BRICK = {
  colors: ['#94502f', '#a65a38', '#b9612e', '#9c5434', '#ac6440'],
  mortar: '#bdb4a6',
};

export function brickTexture(seed = 3, colors = BRICK.colors, mortar = BRICK.mortar) {
  // 256 px = 2.4 m of wall: 28 courses of 8.6 cm, bricks 23 cm long
  return makeTex(256, 256, (ctx, bump, w, h, rand) => brickCourses(ctx, bump, 0, 0, w, h, { courses: 28, brickLen: 256 / 2.4 * 0.24, colors, mortar, rand }), seed);
}

/** Cladding panels on a grid (SSE cream stone, masjid white frame). 256 px = `size` metres. */
export function panelTexture(seed = 4, base = '#d8d0c4', { cols = 4, rows = 2, joint = 'rgba(70,60,50,0.35)' } = {}) {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        ctx.fillStyle = shade(base, (rand() - 0.5) * 0.05);
        ctx.fillRect((i * w) / cols + 1, (j * h) / rows + 1, w / cols - 2, h / rows - 2);
      }
    ctx.strokeStyle = joint;
    bump.strokeStyle = '#303030';
    ctx.lineWidth = bump.lineWidth = 2;
    for (let i = 0; i <= cols; i++) { ctx.beginPath(); ctx.moveTo((i * w) / cols, 0); ctx.lineTo((i * w) / cols, h); ctx.stroke(); bump.beginPath(); bump.moveTo((i * w) / cols, 0); bump.lineTo((i * w) / cols, h); bump.stroke(); }
    for (let j = 0; j <= rows; j++) { ctx.beginPath(); ctx.moveTo(0, (j * h) / rows); ctx.lineTo(w, (j * h) / rows); ctx.stroke(); bump.beginPath(); bump.moveTo(0, (j * h) / rows); bump.lineTo(w, (j * h) / rows); bump.stroke(); }
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = `rgba(60,50,40,${rand() * 0.05})`;
      ctx.fillRect(rand() * w, rand() * h * 0.5, 2 + rand() * 6, h * rand());
    }
  }, seed);
}

/** Paint creeper/ivy over a rect, skipping (mostly) the listed openings. Ivy green #2f4a24-#4b6b2e. */
function paintIvy(ctx, bump, w, h, rand, holes, cover = 1) {
  const hit = (x, y) => holes.some((r) => x > r[0] - 4 && x < r[0] + r[2] + 4 && y > r[1] - 4 && y < r[1] + r[3] + 4);
  const n = Math.floor(w * h * 0.03 * cover);
  for (let i = 0; i < n; i++) {
    const x = rand() * w, y = rand() * h;
    if (hit(x, y) && rand() < 0.9) continue;
    const l = 14 + rand() * 18;
    ctx.fillStyle = `hsl(${88 + rand() * 30},${30 + rand() * 25}%,${l}%)`;
    ctx.beginPath();
    ctx.ellipse(x, y, 2.5 + rand() * 3.5, 2 + rand() * 2.5, rand() * 3, 0, 7);
    ctx.fill();
    bump.fillStyle = `rgb(${170 + rand() * 80 | 0},0,0)`;
    bump.fillRect(x - 2, y - 2, 4, 4);
  }
  // dead grey stems show through in winter (walk4_003)
  ctx.strokeStyle = 'rgba(120,110,95,0.35)';
  ctx.lineWidth = 1;
  for (let i = 0; i < w / 20; i++) {
    let x = rand() * w, y = h;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 8; k++) { x += (rand() - 0.5) * 18; y -= 12 + rand() * 16; ctx.lineTo(x, y); }
    ctx.stroke();
  }
}

// ------------------------------------------------------------------ facades (one storey high)
/**
 * A facade tile covering `bays` slots by one storey, drawn from a style description
 * (src/world/styles.js). u spans `bays * bayWidth` metres, v spans one storey.
 *
 * Each slot is drawn from `pattern[slot]` (or `window` when there is no pattern): a window spec
 * `{ shape: 'rect' | 'round' | 'slit', w, h, sill, count, gap, panes, transom, frame, glass, depth,
 * chajja, surround, sillColor, lintel, panel }` or null for blank brick. `panel` paints the whole slot
 * in cladding (SSE stone column). `frame` draws a concrete frame (piers at slot edges + slab band).
 * opts.ground uses `groundPattern` / `groundWindow`; opts.ivy paints creeper over the brick.
 */
export function facadeTexture(st, seed = 7, { ground = false, ivy = false } = {}) {
  const W = 256 * st.bays, H = 256;
  return makeTex(W, H, (ctx, bump, w, h, rand) => {
    const pxm = 256 / st.bayWidth; // pixels per metre horizontally
    const pym = H / st.storeyHeight; // pixels per metre vertically
    const courses = Math.round(st.storeyHeight / 0.086);
    if (st.wall === 'brick') brickCourses(ctx, bump, 0, 0, w, h, { courses, brickLen: pxm * 0.24, colors: st.brick || BRICK.colors, mortar: st.mortar || BRICK.mortar, rand });
    else plaster(ctx, bump, w, h, st.plaster || '#e6dccb', rand);
    // above 'low' the plain wall is replaced by a photo texture (src/world/surface.js): remember the
    // bare wall so the wall mask can be worked out once the openings and trim are drawn
    const masked = quality() !== 'low';
    const bare = masked ? ctx.getImageData(0, 0, w, h) : null;
    // projecting brick string courses (Library, SDSB): a darker double course with a shadow under it
    for (const c of st.courses || []) {
      const y = h - c * pym;
      ctx.fillStyle = 'rgba(70,30,15,0.35)';
      ctx.fillRect(0, y - 7, w, 7);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(0, y, w, 4);
      bump.fillStyle = '#d8d8d8';
      bump.fillRect(0, y - 7, w, 7);
    }
    const holes = [];
    const pattern = ground ? st.groundPattern || (st.groundWindow ? [st.groundWindow] : null) : null;
    const pat = pattern || st.pattern || [st.window];
    for (let b = 0; b < st.bays; b++) {
      const cx = (b + 0.5) * 256;
      const win = pat[b % pat.length];
      if (!win) continue;
      if (win.panel) {
        // cladding column across the whole slot, with joints every ~0.6 m (sse_03)
        const pw = (win.panelW || st.bayWidth) * pxm;
        ctx.fillStyle = win.panel;
        ctx.fillRect(cx - pw / 2, 0, pw, h);
        ctx.strokeStyle = 'rgba(80,70,60,0.3)';
        ctx.lineWidth = 1.5;
        for (let y = 0; y < h; y += 0.6 * pym) { ctx.beginPath(); ctx.moveTo(cx - pw / 2, y); ctx.lineTo(cx + pw / 2, y); ctx.stroke(); }
        for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx + (s * pw) / 2, 0); ctx.lineTo(cx + (s * pw) / 2, h); ctx.stroke(); }
        bump.fillStyle = '#a8a8a8';
        bump.fillRect(cx - pw / 2, 0, pw, h);
      }
      if (!win.w) continue;
      const count = win.count || 1;
      const ww = win.w * pxm, wh = (win.shape === 'round' ? win.w : win.h) * pym;
      const gap = (win.gap || 0.3) * pxm;
      const span = count * ww + (count - 1) * gap;
      for (let k = 0; k < count; k++) {
        const wx = cx - span / 2 + k * (ww + gap) + ww / 2;
        const sill = h - win.sill * pym, top = sill - wh;
        holes.push([wx - ww / 2, top, ww, wh]);
        drawOpening(ctx, bump, st, win, wx, top, ww, wh, pxm, rand);
      }
    }
    // continuous concrete sill band at window sill level (Academic Block ground floor, walk1_004)
    if (st.sillBand && (st.sillBand.where === 'both' || (st.sillBand.where === 'ground') === ground)) {
      const y = h - st.sillBand.at * pym;
      ctx.fillStyle = st.sillBand.color;
      ctx.fillRect(0, y, w, 8);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(0, y + 8, w, 3);
      bump.fillStyle = '#e0e0e0';
      bump.fillRect(0, y, w, 8);
    }
    // exposed concrete frame: piers at the slot edges and the slab edge at floor level
    if (st.frame) {
      const f = st.frame, pw = f.pier * pxm, bh = f.band * pym;
      ctx.fillStyle = f.color;
      bump.fillStyle = '#c8c8c8';
      const every = f.every || 1;
      for (let b = 0; b <= st.bays; b += every) {
        ctx.fillRect(b * 256 - pw / 2, 0, pw, h);
        bump.fillRect(b * 256 - pw / 2, 0, pw, h);
      }
      ctx.fillRect(0, h - bh, w, bh);
      bump.fillRect(0, h - bh, w, bh);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let b = 0; b <= st.bays; b += every) ctx.fillRect(b * 256 + pw / 2 - 3, 0, 3, h - bh);
    }
    if (st.band) {
      // horizontal floor band (concrete slab edge or cream stripe)
      const bh = (st.bandH || 0.12) * pym;
      ctx.fillStyle = st.band;
      ctx.fillRect(0, h - bh, w, bh);
      bump.fillStyle = '#b0b0b0';
      bump.fillRect(0, h - bh, w, bh);
    }
    if (ivy) paintIvy(ctx, bump, w, h, rand, holes, 1);
    const drawn = masked ? ctx.getImageData(0, 0, w, h) : null;
    // weathering streaks
    for (let i = 0; i < 18 * st.bays; i++) {
      ctx.fillStyle = `rgba(30,20,15,${rand() * 0.05})`;
      ctx.fillRect(rand() * w, rand() * h * 0.3, 2 + rand() * 4, h * (0.3 + rand() * 0.7));
    }
    if (masked) wallMask(ctx, bump, w, h, bare.data, drawn.data);
  }, seed);
}

const quality = () => (typeof window !== 'undefined' && window.__lumsQuality) || 'medium';

/**
 * Pack the facade's wall mask into its bump map for src/world/surface.js: green = plain wall (where
 * nothing was drawn over the bare brick or plaster), blue = weathering (how much the streaks darkened
 * the wall), red = height as before but flat over plain wall, where the photo's normal map takes over.
 */
function wallMask(ctx, bump, w, h, bare, drawn) {
  const done = ctx.getImageData(0, 0, w, h).data;
  const b = bump.getImageData(0, 0, w, h);
  const d = b.data;
  for (let i = 0; i < d.length; i += 4) {
    const diff = Math.abs(drawn[i] - bare[i]) + Math.abs(drawn[i + 1] - bare[i + 1]) + Math.abs(drawn[i + 2] - bare[i + 2]);
    const wall = diff < 6 ? 1 : diff < 30 ? (30 - diff) / 24 : 0;
    const l0 = drawn[i] + drawn[i + 1] + drawn[i + 2] + 1, l1 = done[i] + done[i + 1] + done[i + 2] + 1;
    d[i] = Math.round(d[i] * (1 - wall) + 128 * wall);
    d[i + 1] = Math.round(255 * wall);
    d[i + 2] = Math.round(255 * Math.min(1, l1 / l0));
  }
  bump.putImageData(b, 0, 0);
}

function drawOpening(ctx, bump, st, win, cx, top, ww, wh, pxm, rand) {
  const sill = top + wh;
  const round = win.shape === 'round';
  const path = (c) => {
    c.beginPath();
    if (round) c.arc(cx, top + wh / 2, ww / 2, 0, Math.PI * 2);
    else c.rect(cx - ww / 2, top, ww, wh);
    c.closePath();
  };
  // concrete surround frame (Three Sisters hostel, female-hostel_01)
  if (win.surround) {
    const s = 0.22 * pxm;
    ctx.fillStyle = win.surround;
    ctx.fillRect(cx - ww / 2 - s, top - s, ww + 2 * s, wh + 2 * s);
    bump.fillStyle = '#e8e8e8';
    bump.fillRect(cx - ww / 2 - s, top - s, ww + 2 * s, wh + 2 * s);
  }
  // concrete lintel over the opening
  if (win.lintel) {
    ctx.fillStyle = win.lintel;
    ctx.fillRect(cx - ww / 2 - 8, top - 12, ww + 16, 12);
  }
  // brick header ring round an oculus (library_01)
  if (round) {
    ctx.strokeStyle = 'rgba(60,25,12,0.55)';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(cx, top + wh / 2, ww / 2 + 5, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.save();
  path(ctx);
  ctx.fillStyle = win.glass || '#232a2e';
  ctx.fill();
  ctx.clip();
  // dull sky reflection: the campus glass reads dark and unreflective in most photos
  const g = ctx.createLinearGradient(0, top, 0, sill);
  g.addColorStop(0, 'rgba(190,200,205,0.22)');
  g.addColorStop(0.6, 'rgba(120,140,150,0.04)');
  g.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = g;
  ctx.fillRect(cx - ww, top, ww * 2, wh);
  ctx.strokeStyle = win.frame || '#2b2b2b';
  ctx.lineWidth = 4;
  const panes = win.panes || 1;
  for (let p = 1; p < panes; p++) {
    ctx.beginPath();
    ctx.moveTo(cx - ww / 2 + (ww * p) / panes, top);
    ctx.lineTo(cx - ww / 2 + (ww * p) / panes, sill);
    ctx.stroke();
  }
  if (win.transom || round) {
    const ty = round ? top + wh / 2 : top + wh * win.transom;
    ctx.beginPath();
    ctx.moveTo(cx - ww / 2, ty);
    ctx.lineTo(cx + ww / 2, ty);
    ctx.stroke();
  }
  // deep reveal: shadow on the top and one side
  const depth = (win.depth || 0.2) * pxm;
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(cx - ww / 2, top, ww, depth * 0.6);
  ctx.fillRect(cx - ww / 2, top, depth * 0.45, wh);
  ctx.restore();
  path(ctx);
  ctx.lineWidth = 4;
  ctx.strokeStyle = win.frame || '#2b2b2b';
  ctx.stroke();
  bump.save();
  bump.fillStyle = '#202020';
  path(bump);
  bump.fill();
  bump.restore();
  // projecting concrete sill
  if (!round && win.sillColor !== null) {
    ctx.fillStyle = win.sillColor || st.sill || '#a9a59c';
    ctx.fillRect(cx - ww / 2 - 6, sill, ww + 12, 7);
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(cx - ww / 2 - 4, sill + 7, ww + 8, 4);
    bump.fillStyle = '#e0e0e0';
    bump.fillRect(cx - ww / 2 - 6, sill, ww + 12, 7);
  }
  if (win.chajja) {
    ctx.fillStyle = win.chajja;
    ctx.fillRect(cx - ww / 2 - 14, top - 16, ww + 28, 9);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(cx - ww / 2 - 10, top - 7, ww + 20, 14);
    bump.fillStyle = '#ffffff';
    bump.fillRect(cx - ww / 2 - 14, top - 16, ww + 28, 9);
  }
  // split air-conditioner box beside some hostel windows (aerial_01)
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
    // watered campus lawn, #718239 in ground photos (campus-notes.md)
    ctx.fillStyle = '#6f8a38';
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
export function pavingTexture(seed = 13, colors = ['#8f4f36', '#9c5a3e', '#874a33', '#a5644a'], joint = '#7f7462') {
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
  // grey-blue cells with a pale frame: rooftop panels read #6b7f8c-#869b99 from the air (campus-notes.md)
  return makeTex(128, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#b9bec2';
    ctx.fillRect(0, 0, w, h);
    const cols = 6, rows = 10;
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        ctx.fillStyle = shade('#3e5566', (rand() - 0.5) * 0.04);
        ctx.fillRect(i * (w / cols) + 1, j * (h / rows) + 1, w / cols - 2, h / rows - 2);
        ctx.fillStyle = 'rgba(170,190,205,0.22)';
        ctx.fillRect(i * (w / cols) + 1, j * (h / rows) + 1, w / cols - 2, 4);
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

/**
 * Paint a ragged clump of small leaflets into a square (x0, y0, size) with a transparent ground:
 * sheesham / neem have fine pinnate leaves, lit from above, dense in the middle and broken up at
 * the edge so silhouettes read as foliage. hue/sat/light shift the species tint.
 */
export function paintLeafClump(ctx, x0, y0, S, rand, { hue = 95, sat = 38, light = 30, leaf = 1 } = {}) {
  const k = S / 256;
  const clumps = [];
  for (let i = 0; i < 7; i++) {
    const a = rand() * Math.PI * 2, r = i ? (36 + rand() * 40) * k : 0;
    clumps.push([x0 + S / 2 + Math.cos(a) * r, y0 + S / 2 + Math.sin(a) * r * 0.85, (34 + rand() * 26) * k]);
  }
  for (let i = 0; i < 2400; i++) {
    const [cx, cy, cr] = clumps[Math.floor(rand() * clumps.length)];
    const a = rand() * Math.PI * 2, r = Math.pow(rand(), 0.6) * cr;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    if (x < x0 + 4 * k || x > x0 + S - 4 * k || y < y0 + 4 * k || y > y0 + S - 4 * k) continue;
    const l = light - 6 + rand() * 16 + ((y0 + S / 2 - y) / k) * 0.05;
    ctx.fillStyle = `hsl(${hue + rand() * 22 - 11},${sat + rand() * 20 - 8}%,${l}%)`;
    ctx.beginPath();
    ctx.ellipse(x, y, (3 + rand() * 3) * leaf * k, (1.4 + rand() * 1.4) * leaf * k, rand() * Math.PI, 0, 7);
    ctx.fill();
  }
}

/** Leaf-card texture with alpha (one clump). */
export function leavesTexture(seed = 21, hue = 95, opts = {}) {
  const [c, ctx] = canvas(256, 256);
  paintLeafClump(ctx, 0, 0, 256, rng(seed), { hue, ...opts });
  return toTexture(c, { repeat: false });
}

/**
 * One texture per tree species so trunk, crown and silhouette cards are ONE instanced mesh:
 * top half (v 0.5-1) opaque crown skin of dense leaves, bottom-left (u 0-0.5, v 0-0.5) an alpha
 * leaf clump for the cards, bottom-right bark.
 */
export function treeAtlas(seed, { hue = 92, sat = 38, light = 30, leaf = 1, skinLight = 0 } = {}) {
  const [c, ctx] = canvas(512, 512);
  const rand = rng(seed);
  ctx.clearRect(0, 0, 512, 512);
  // crown skin
  ctx.fillStyle = `hsl(${hue}, 36%, ${17 + skinLight}%)`;
  ctx.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 7000; i++) {
    const x = rand() * 512, y = rand() * 256;
    ctx.fillStyle = `hsl(${hue - 12 + rand() * 30},${30 + rand() * 25}%,${14 + skinLight + rand() * 24}%)`;
    ctx.beginPath();
    ctx.ellipse(x, y, (3 + rand() * 4) * leaf, (1.5 + rand() * 2) * leaf, rand() * 3, 0, 7);
    ctx.fill();
  }
  // card clump
  paintLeafClump(ctx, 0, 256, 256, rand, { hue, sat, light, leaf });
  // bark: grey-brown with vertical fissures
  ctx.fillStyle = '#5b4c3e';
  ctx.fillRect(256, 256, 256, 256);
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = `rgba(${rand() < 0.5 ? '30,24,18' : '120,105,90'},${0.2 + rand() * 0.3})`;
    ctx.fillRect(256 + rand() * 256, 256 + rand() * 256, 2 + rand() * 3, 20 + rand() * 60);
  }
  const t = toTexture(c, { repeat: false });
  return t;
}

/** One palm frond (date palm), alpha: a midrib with stiff leaflets. Card spans the frond length in v. */
export function frondTexture(seed = 31) {
  const [c, ctx] = canvas(64, 256);
  const rand = rng(seed);
  ctx.strokeStyle = '#6b6a3a';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(32, 256); ctx.lineTo(32, 4); ctx.stroke();
  for (let y = 250; y > 8; y -= 5) {
    const len = 28 * Math.sin(((256 - y) / 256) * Math.PI * 0.9 + 0.15);
    for (const s of [-1, 1]) {
      ctx.strokeStyle = `hsl(${78 + rand() * 18},${30 + rand() * 15}%,${26 + rand() * 14}%)`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(32, y);
      ctx.lineTo(32 + s * len, y - len * 0.55);
      ctx.stroke();
    }
  }
  return toTexture(c, { repeat: false });
}

/** Clipped ficus/box hedge: dense small leaves, opaque. Tile = 1 m. */
export function hedgeTexture(seed = 41) {
  return makeTex(128, 128, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#2c4420';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2200; i++) {
      const x = rand() * w, y = rand() * h;
      ctx.fillStyle = `hsl(${85 + rand() * 25},${35 + rand() * 20}%,${16 + rand() * 20}%)`;
      ctx.beginPath();
      ctx.ellipse(x, y, 2 + rand() * 2, 1.2 + rand(), rand() * 3, 0, 7);
      ctx.fill();
      bump.fillStyle = `rgb(${100 + rand() * 150 | 0},0,0)`;
      bump.fillRect(x - 1, y - 1, 3, 2);
    }
  }, seed);
}

/**
 * Interlocking concrete pavers in stretcher bond, the default walkway surface (walk2_009, sdsb_01):
 * grey #9e9488 units 20 x 10 cm. One tile = 2 m. bands: optional red paver bands (SDSB promenade).
 */
export function paverTexture(seed = 51, base = '#aa9e8b', { band = null } = {}) {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#857b6e'; // sand-filled joints: dark joints average the paving to a dull grey from a distance
    ctx.fillRect(0, 0, w, h);
    bump.fillStyle = '#303030';
    bump.fillRect(0, 0, w, h);
    const u = w / 20; // 10 cm
    for (let r = 0; r < 20; r++) {
      const off = (r % 2) * u;
      for (let x = -off; x < w; x += 2 * u) {
        const inBand = band && (r === 0 || r === 1);
        ctx.fillStyle = shade(inBand ? band : base, (rand() - 0.5) * 0.08);
        ctx.fillRect(x + 1, r * u + 1, 2 * u - 2, u - 2);
        bump.fillStyle = `rgb(${165 + rand() * 40 | 0},0,0)`;
        bump.fillRect(x + 1.5, r * u + 1.5, 2 * u - 3, u - 3);
      }
    }
    // stains and wear
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = `rgba(60,55,45,${rand() * 0.05})`;
      ctx.fillRect(rand() * w, rand() * h, 30 + rand() * 60, 30 + rand() * 60);
    }
  }, seed);
}

/** Courtyard tiles: grey/white squares in a grid with red-brick bands (Academic Block court, PDC terrace). Tile = 3 m. */
export function courtTileTexture(seed = 52) {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#9c4f35';
    ctx.fillRect(0, 0, w, h);
    bump.fillStyle = '#909090';
    bump.fillRect(0, 0, w, h);
    const band = 20, cell = (w - band) / 4;
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        ctx.fillStyle = shade((i + j) % 2 ? '#c8c6c0' : '#b9b6ae', (rand() - 0.5) * 0.05);
        ctx.fillRect(band / 2 + i * cell + 1, band / 2 + j * cell + 1, cell - 2, cell - 2);
        bump.fillStyle = '#b8b8b8';
        bump.fillRect(band / 2 + i * cell + 1, band / 2 + j * cell + 1, cell - 2, cell - 2);
      }
    // brick joints in the band
    ctx.strokeStyle = 'rgba(60,30,20,0.5)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 10) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, band / 2); ctx.moveTo(x, h - band / 2); ctx.lineTo(x, h); ctx.stroke(); }
  }, seed);
}

/** Pale profiled metal sheet (Sports Complex / Aquatic roofs #d6d2c2). One tile = 4 m. */
export function metalRoofTexture(seed = 53, base = '#d6d2c2') {
  return makeTex(128, 128, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 8) {
      ctx.fillStyle = 'rgba(0,0,0,0.07)';
      ctx.fillRect(x, 0, 2, h);
      bump.fillStyle = '#c8c8c8';
      bump.fillRect(x, 0, 3, h);
    }
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = `rgba(90,85,70,${rand() * 0.06})`;
      ctx.fillRect(rand() * w, rand() * h, 10 + rand() * 30, 10 + rand() * 40);
    }
  }, seed);
}

/** Distant Lahore: off-white plaster with a few rows of dark windows, for far boxes in the haze. */
export function cityTexture(seed = 61) {
  return makeTex(128, 128, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 4; c++) {
        if (rand() < 0.25) continue;
        ctx.fillStyle = `rgba(40,45,50,${0.45 + rand() * 0.3})`;
        ctx.fillRect(c * 32 + 8, r * 32 + 10, 16, 12);
      }
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(0, 0, w, 4);
  }, seed);
}

/** A plain canvas texture painted by `draw(ctx, w, h)` (signs, one-offs). */
export function canvasTexture(w, h, draw, { srgb = true } = {}) {
  const [c, ctx] = canvas(w, h);
  draw(ctx, w, h);
  return toTexture(c, { repeat: false, srgb });
}

/**
 * Walkway paving with u running ACROSS the path (0..1) and v along it (one tile = 2 m): buff-grey
 * interlocking pavers with a red paver band at each edge (sdsb_01, walk2_009).
 */
export function footwayTexture(seed = 54, base = '#b2a693', band = '#a8553a') {
  return makeTex(256, 256, (ctx, bump, w, h, rand) => {
    ctx.fillStyle = '#857b6e';
    ctx.fillRect(0, 0, w, h);
    bump.fillStyle = '#303030';
    bump.fillRect(0, 0, w, h);
    const u = h / 20; // 10 cm along the path
    const cols = 18;
    for (let c = 0; c < cols; c++) {
      const edge = c < 2 || c >= cols - 2;
      const x0 = (c * w) / cols, cw = w / cols;
      for (let r = -1; r < 20; r += 2) {
        const y = r * u + (c % 2) * u;
        ctx.fillStyle = shade(edge ? band : base, (rand() - 0.5) * 0.08);
        ctx.fillRect(x0 + 1, y + 1, cw - 2, 2 * u - 2);
        bump.fillStyle = `rgb(${165 + rand() * 40 | 0},0,0)`;
        bump.fillRect(x0 + 1.5, y + 1.5, cw - 3, 2 * u - 3);
      }
    }
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = `rgba(60,55,45,${rand() * 0.05})`;
      ctx.fillRect(rand() * w, rand() * h, 20 + rand() * 60, 20 + rand() * 60);
    }
  }, seed);
}
