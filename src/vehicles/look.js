// What vehicles are made of: shared materials, the trim atlas, lamp textures, wheels, number plates
// and the small reflection map every vehicle material uses.
//
// Draw calls stay low by sharing: every black plastic, chrome, rubber, alloy, grille and interior part
// of every vehicle is one material (ATLAS: a 512 px colour + roughness/metalness atlas, parts pick a
// cell through their UVs), so all the trim of a car is one mesh and each wheel is one mesh. Only the
// paint is per car (a clone carrying the colour), and the lamps (their glow is per car).
//
// Reflections: one small PMREM cube map of a procedural sky (gradient, sun, a band of trees and
// buildings on the horizon) rendered from the game's own sky colours, given to vehicle materials
// only (scene.environment would put it on every material in the world). It is re-rendered when the
// time of day moves by more than half an hour (updateVehicleEnv), into the same render target, so
// no material ever needs touching.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const HAS_DOM = typeof document !== 'undefined';
const quality = () => (typeof window !== 'undefined' && window.__lumsQuality) || 'medium';

// ------------------------------------------------------------------------------ environment map
const ENV = { tex: null, rt: null, cube: null, scene: null, hour: -99, pmrem: null };

/** Build (first call) or refresh the vehicles' reflection map from the atmosphere. Cheap: 6 tiny renders + a PMREM pass. */
export function updateVehicleEnv(renderer, atmosphere, force = false) {
  if (!renderer || !HAS_DOM) return null;
  const hour = atmosphere?.hour ?? 12.5;
  if (!force && ENV.tex && Math.abs(hour - ENV.hour) < 0.5 && Math.abs(hour - ENV.hour) < 23.5) return ENV.tex;
  ENV.hour = hour;
  if (!ENV.scene) {
    ENV.scene = new THREE.Scene();
    // sky dome: vertex colours set per update
    const sky = new THREE.SphereGeometry(50, 24, 12);
    sky.setAttribute('color', new THREE.BufferAttribute(new Float32Array(sky.attributes.position.count * 3), 3));
    ENV.sky = new THREE.Mesh(sky, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false, fog: false }));
    ENV.scene.add(ENV.sky);
    // horizon: a ring of tree crowns and building blocks (what the campus reflects in a car's flank)
    const parts = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2 + rnd() * 0.1;
      const r = 38;
      const tree = rnd() < 0.6;
      const h = tree ? 4 + rnd() * 6 : 3 + rnd() * 9;
      const w = tree ? 5 + rnd() * 6 : 6 + rnd() * 10;
      const g = tree ? new THREE.SphereGeometry(w / 2, 8, 6) : new THREE.BoxGeometry(w, h, 3);
      if (tree) g.scale(1, h / w, 1);
      g.translate(0, tree ? h * 0.6 : h / 2 - 1.5, 0);
      g.rotateY(-a);
      g.translate(Math.cos(a) * r, 0, Math.sin(a) * r);
      const c = tree ? [0.16, 0.24, 0.12] : [0.62, 0.42, 0.33];
      g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(g.attributes.position.count).fill(c).flat(), 3));
      parts.push(g.index ? g.toNonIndexed() : g);
    }
    for (const g of parts) for (const k of Object.keys(g.attributes)) if (!['position', 'color'].includes(k)) g.deleteAttribute(k);
    ENV.horizonMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
    ENV.horizon = new THREE.Mesh(mergeGeometries(parts), ENV.horizonMat);
    ENV.scene.add(ENV.horizon);
    ENV.sunMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    ENV.sun = new THREE.Mesh(new THREE.SphereGeometry(2.6, 12, 8), ENV.sunMat);
    ENV.scene.add(ENV.sun);
    ENV.cubeRT = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType });
    ENV.cube = new THREE.CubeCamera(0.5, 200, ENV.cubeRT);
    ENV.pmrem = new THREE.PMREMGenerator(renderer);
  }
  // colours from the atmosphere: zenith from the hemisphere light, horizon from the fog, ground warm
  const night = atmosphere?.night ?? 0;
  const zen = atmosphere?.hemi ? atmosphere.hemi.color.clone().multiplyScalar(atmosphere.hemi.intensity * (0.9 - 0.5 * night)) : new THREE.Color(0.55, 0.7, 1);
  const hor = atmosphere?.scene?.fog ? atmosphere.scene.fog.color.clone().multiplyScalar(1.15 - 0.5 * night) : new THREE.Color(0.8, 0.85, 0.9);
  const gnd = atmosphere?.hemi ? atmosphere.hemi.groundColor.clone().multiplyScalar(0.55) : new THREE.Color(0.25, 0.22, 0.18);
  const pos = ENV.sky.geometry.attributes.position, col = ENV.sky.geometry.attributes.color;
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 50;
    if (y >= 0) c.copy(hor).lerp(zen, Math.pow(y, 0.6));
    else c.copy(hor).lerp(gnd, Math.min(1, -y * 6));
    col.setXYZ(i, c.r, c.g, c.b);
  }
  col.needsUpdate = true;
  const day = 1 - night;
  ENV.horizonMat.color.setScalar(0.35 + 0.65 * day);
  const d = atmosphere?.dir || new THREE.Vector3(0.3, 0.6, 0.2);
  ENV.sun.visible = d.y > -0.05 && day > 0.2;
  ENV.sun.position.copy(d).normalize().multiplyScalar(45);
  ENV.sunMat.color.set(atmosphere?.sun?.color || 0xffffff).multiplyScalar(14 * day);
  ENV.cube.update(renderer, ENV.scene);
  if (!ENV.rt) {
    ENV.rt = ENV.pmrem.fromCubemap(ENV.cubeRT.texture);
    ENV.tex = ENV.rt.texture;
    for (const m of ENV_MATS) m.envMap = ENV.tex, m.needsUpdate = true;
  } else ENV.pmrem.fromCubemap(ENV.cubeRT.texture, ENV.rt);
  return ENV.tex;
}
const ENV_MATS = new Set();
/** Give a material the vehicle reflection map (now, or when it is first built). */
function env(m, intensity = 1) {
  m.envMap = ENV.tex;
  m.envMapIntensity = intensity;
  if (!ENV.tex) ENV_MATS.add(m);
  return m;
}

// ----------------------------------------------------------------------------------- trim atlas
// 16 x 16 cells of 32 px. Solid cells: [name, colour, roughness, metalness]. Pattern cells follow.
const SOLID = [
  ['black', '#121314', 0.75, 0], ['gloss', '#0a0b0c', 0.18, 0], ['chrome', '#eef0f2', 0.06, 1], ['rubber', '#151515', 0.92, 0],
  ['grey', '#2b2d30', 0.6, 0], ['fabric', '#2a2b2e', 0.95, 0], ['mirror', '#a7b0b8', 0.03, 1], ['alloy', '#c9cdd1', 0.26, 0.92],
  ['gunmetal', '#45494f', 0.3, 0.85], ['blackAlloy', '#1b1c1f', 0.32, 0.6], ['disc', '#77797c', 0.42, 0.95], ['caliper', '#b0151b', 0.35, 0],
  ['steel', '#1e1f21', 0.45, 0.5], ['hubcap', '#b9bdc1', 0.3, 0.7], ['amber', '#e08a1a', 0.2, 0], ['sidewall', '#1b1b1b', 0.85, 0],
  ['beige', '#d8d2c2', 0.7, 0], ['canvas', '#1d1d1d', 0.95, 0], ['dash', '#1a1b1d', 0.85, 0], ['redLens', '#8a0c0c', 0.2, 0],
  ['glassLod', '#1a232b', 0.05, 0.6], ['headLod', '#d8dcdf', 0.1, 0.8], ['tailLod', '#7a0a0a', 0.2, 0], ['bedliner', '#191919', 0.95, 0],
  ['redAccent', '#c8102e', 0.3, 0], ['navy', '#0d2a5c', 0.5, 0], ['white', '#f2f2ef', 0.4, 0], ['engine', '#3a3b3d', 0.55, 0.6],
  ['seatBlack', '#18181a', 0.6, 0], ['tan', '#8a6a48', 0.8, 0], ['yellow', '#e2b21f', 0.5, 0], ['green', '#1f6b3a', 0.5, 0],
];
export const CELL = Object.fromEntries(SOLID.map((s, i) => [s[0], i]));
const ATLAS_N = 16, ATLAS_PX = 512;
/** UV of the centre of a solid cell. */
export function cellUV(name) {
  const i = typeof name === 'number' ? name : CELL[name] ?? 0;
  const cx = i % ATLAS_N, cy = Math.floor(i / ATLAS_N);
  return [(cx + 0.5) / ATLAS_N, 1 - (cy + 0.5) / ATLAS_N];
}
// pattern cells: 4 x 4 cells each (128 px), in the bottom half: [u0, v0, u1, v1] in UV space
const PAT = { honey: 0, bars: 1, slats: 2, mesh: 3, cover: 4, tread: 5, bezel: 6, grilleTR: 7 };
export function patRect(name) {
  const i = PAT[name];
  const cx = (i % 4) * 4, cy = 8 + Math.floor(i / 4) * 4;
  return [cx / ATLAS_N, 1 - (cy + 4) / ATLAS_N, (cx + 4) / ATLAS_N, 1 - cy / ATLAS_N];
}

function atlasTextures() {
  const c = document.createElement('canvas'), o = document.createElement('canvas');
  c.width = c.height = o.width = o.height = ATLAS_PX;
  const g = c.getContext('2d'), h = o.getContext('2d');
  const S = ATLAS_PX / ATLAS_N;
  const orm = (r, m) => `rgb(255,${Math.round(r * 255)},${Math.round(m * 255)})`;
  SOLID.forEach(([, col, r, m], i) => {
    const x = (i % ATLAS_N) * S, y = Math.floor(i / ATLAS_N) * S;
    g.fillStyle = col; g.fillRect(x, y, S, S);
    h.fillStyle = orm(r, m); h.fillRect(x, y, S, S);
  });
  const P = 4 * S;
  const pat = (name, fn) => {
    const i = PAT[name], x = (i % 4) * P, y = (8 + Math.floor(i / 4) * 4) * S;
    g.save(); h.save(); g.translate(x, y); h.translate(x, y);
    g.beginPath(); g.rect(0, 0, P, P); g.clip(); h.beginPath(); h.rect(0, 0, P, P); h.clip();
    fn(g, h); g.restore(); h.restore();
  };
  // honeycomb grille (black gloss frame, matte holes)
  pat('honey', (g, h) => {
    g.fillStyle = '#060606'; g.fillRect(0, 0, P, P); h.fillStyle = orm(0.9, 0); h.fillRect(0, 0, P, P);
    g.strokeStyle = '#2a2c2f'; h.strokeStyle = orm(0.25, 0.2); g.lineWidth = h.lineWidth = 2.2;
    const r = 8;
    for (let row = -1; row < P / (r * 1.5) + 1; row++) for (let col = -1; col < P / (r * 1.732) + 1; col++) {
      const cx = col * r * 1.732 + (row % 2 ? r * 0.866 : 0), cy = row * r * 1.5;
      for (const ctx of [g, h]) {
        ctx.beginPath();
        for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
        ctx.closePath(); ctx.stroke();
      }
    }
  });
  // horizontal chrome bars (pickup / SUV grille)
  pat('bars', (g, h) => {
    g.fillStyle = '#0b0b0b'; g.fillRect(0, 0, P, P); h.fillStyle = orm(0.8, 0); h.fillRect(0, 0, P, P);
    for (let y = 4; y < P; y += 22) {
      const grd = g.createLinearGradient(0, y, 0, y + 9);
      grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.5, '#9a9ea3'); grd.addColorStop(1, '#e3e6e8');
      g.fillStyle = grd; g.fillRect(0, y, P, 9);
      h.fillStyle = orm(0.08, 1); h.fillRect(0, y, P, 9);
    }
  });
  // black horizontal slats (Mehran)
  pat('slats', (g, h) => {
    g.fillStyle = '#050505'; g.fillRect(0, 0, P, P); h.fillStyle = orm(0.9, 0); h.fillRect(0, 0, P, P);
    g.fillStyle = '#2c2e31'; h.fillStyle = orm(0.45, 0.1);
    for (let y = 6; y < P; y += 16) { g.fillRect(0, y, P, 7); h.fillRect(0, y, P, 7); }
  });
  // fine mesh (lower intakes)
  pat('mesh', (g, h) => {
    g.fillStyle = '#070707'; g.fillRect(0, 0, P, P); h.fillStyle = orm(0.9, 0); h.fillRect(0, 0, P, P);
    g.strokeStyle = '#26282a'; h.strokeStyle = orm(0.5, 0); g.lineWidth = h.lineWidth = 1.6;
    for (let k = -P; k < P * 2; k += 9) for (const ctx of [g, h]) { ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k + P, P); ctx.moveTo(k, P); ctx.lineTo(k + P, 0); ctx.stroke(); }
  });
  // plastic wheel cover (Alto): silver with dark slots, radial
  pat('cover', (g, h) => {
    g.fillStyle = '#b5b9bd'; g.fillRect(0, 0, P, P); h.fillStyle = orm(0.35, 0.6); h.fillRect(0, 0, P, P);
    g.fillStyle = '#16171a'; h.fillStyle = orm(0.9, 0);
    for (let k = 0; k < 8; k++) {
      for (const ctx of [g, h]) {
        ctx.save(); ctx.translate(P / 2, P / 2); ctx.rotate((k / 8) * Math.PI * 2);
        ctx.beginPath(); ctx.ellipse(0, -P * 0.3, P * 0.05, P * 0.12, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
    }
    g.fillStyle = '#8d9196'; g.beginPath(); g.arc(P / 2, P / 2, P * 0.12, 0, Math.PI * 2); g.fill();
  });
  // tyre tread (blocks across the band)
  pat('tread', (g, h) => {
    g.fillStyle = '#161616'; g.fillRect(0, 0, P, P); h.fillStyle = orm(0.95, 0); h.fillRect(0, 0, P, P);
    g.fillStyle = '#0b0b0b';
    for (let y = 0; y < P; y += 10) { g.fillRect(P * 0.3, y, P * 0.06, 6); g.fillRect(P * 0.64, y + 5, P * 0.06, 6); g.fillRect(0, y + 2, P * 0.18, 3); g.fillRect(P * 0.82, y + 7, P * 0.18, 3); }
    g.fillRect(P * 0.47, 0, P * 0.06, P);
  });
  // lamp bezel (dark chrome)
  pat('bezel', (g, h) => {
    const grd = g.createLinearGradient(0, 0, 0, P);
    grd.addColorStop(0, '#5d6166'); grd.addColorStop(1, '#1a1b1d');
    g.fillStyle = grd; g.fillRect(0, 0, P, P); h.fillStyle = orm(0.2, 0.9); h.fillRect(0, 0, P, P);
  });
  // Type R style: honeycomb with a red pinstripe at the top
  pat('grilleTR', (g, h) => {
    g.fillStyle = '#050505'; g.fillRect(0, 0, P, P); h.fillStyle = orm(0.9, 0); h.fillRect(0, 0, P, P);
    g.strokeStyle = '#26282b'; g.lineWidth = 2;
    for (let y = 0; y < P; y += 10) for (let x = (y / 10) % 2 ? 5 : 0; x < P; x += 10) g.strokeRect(x, y, 7, 7);
    g.fillStyle = '#c8102e'; g.fillRect(0, 0, P, 5);
  });
  const t = new THREE.CanvasTexture(c), to = new THREE.CanvasTexture(o);
  t.colorSpace = THREE.SRGBColorSpace;
  for (const x of [t, to]) { x.anisotropy = 4; x.flipY = true; }
  return { map: t, orm: to };
}

// --------------------------------------------------------------------------------- lamp textures
// One 1024 x 512 canvas of lamp faces: 8 x 4 cells (head and tail of every style). The colour map
// is the unlit lamp (chrome reflectors, clear or red lens); the emissive map is where it glows.
const LAMP_COLS = 8, LAMP_ROWS = 4;
const LAMPS = ['mehranH', 'mehranT', 'altoH', 'altoT', 'sedanH', 'sedanT', 'civicH', 'civicT', 'hiluxH', 'hiluxT', 'suvH', 'suvT', 'roundH', 'smallT', 'fogH', 'stripT', 'bikeH', 'bikeT', 'cartH', 'rickH',
  'indA', 'revW', 'cityH', 'cityT', 'vanH', 'vanT', 'hiaceH', 'hiaceT', 'coasterH', 'coasterT'];
// Emissive encoding: head-lamp cells (channel 0) glow red where the low beam lights and green where the
// LED daytime running light is, so the one texture serves both (lampMaterial splits them); every other
// cell glows in its own colour (tail red, indicator amber, reverse white).
export function lampRect(name) {
  const i = Math.max(0, LAMPS.indexOf(name));
  const cx = i % LAMP_COLS, cy = Math.floor(i / LAMP_COLS);
  const pad = 0.004;
  return [cx / LAMP_COLS + pad, 1 - (cy + 1) / LAMP_ROWS + pad, (cx + 1) / LAMP_COLS - pad, 1 - cy / LAMP_ROWS - pad];
}
function lampTextures() {
  const W = 1024, H = 512, cw = W / LAMP_COLS, ch = H / LAMP_ROWS;
  const c = document.createElement('canvas'), e = document.createElement('canvas');
  c.width = e.width = W; c.height = e.height = H;
  const g = c.getContext('2d'), k = e.getContext('2d');
  k.fillStyle = '#000'; k.fillRect(0, 0, W, H);
  const cell = (name, fn) => {
    const i = LAMPS.indexOf(name), x = (i % LAMP_COLS) * cw, y = Math.floor(i / LAMP_COLS) * ch;
    g.save(); k.save(); g.translate(x, y); k.translate(x, y);
    g.beginPath(); g.rect(0, 0, cw, ch); g.clip(); k.beginPath(); k.rect(0, 0, cw, ch); k.clip();
    fn(g, k, cw, ch); g.restore(); k.restore();
  };
  // helpers: chrome reflector background, a round reflector bowl, an LED strip, red lens
  const chromeBg = (g, w, h, dark = false) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, dark ? '#4a4f55' : '#e9edf0'); grd.addColorStop(0.55, dark ? '#202326' : '#8c949b'); grd.addColorStop(1, dark ? '#3a3e43' : '#d4d9dd');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
  };
  const bowl = (g, k, x, y, r, glow = 1, ring = true) => {
    const grd = g.createRadialGradient(x - r * 0.25, y - r * 0.25, r * 0.05, x, y, r);
    grd.addColorStop(0, '#f4f6f8'); grd.addColorStop(0.18, '#8f979e'); grd.addColorStop(0.55, '#c3c9ce'); grd.addColorStop(0.85, '#6b737a'); grd.addColorStop(1, '#2a2d31');
    g.fillStyle = grd; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    if (ring) { g.strokeStyle = '#1a1c1e'; g.lineWidth = r * 0.08; g.stroke(); }
    const kg = k.createRadialGradient(x, y, 0, x, y, r);
    kg.addColorStop(0, `rgba(255,0,0,${glow})`); kg.addColorStop(0.6, `rgba(255,0,0,${glow * 0.7})`); kg.addColorStop(1, 'rgba(0,0,0,0)');
    k.fillStyle = kg; k.beginPath(); k.arc(x, y, r, 0, Math.PI * 2); k.fill();
  };
  const led = (g, k, pts, wdt, col = '#ffffff', glowCol = '#00ff00') => {
    for (const [ctx, cc] of [[g, col], [k, glowCol]]) {
      ctx.strokeStyle = cc; ctx.lineWidth = wdt; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
    }
  };
  const redLens = (g, k, w, h, glowAll = 0.55) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#b0141a'); grd.addColorStop(0.5, '#6d070b'); grd.addColorStop(1, '#a0121a');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    k.fillStyle = `rgba(255,40,30,${glowAll})`; k.fillRect(0, 0, w, h);
  };
  // amber and clear sections of a lamp unit are unlit here: the indicator and reverse lamps are their own
  // small decals on top (channels 3-5), so they can blink and light on their own
  const amberBlock = (g, k, x, y, w, h) => { g.fillStyle = '#d98a2a'; g.fillRect(x, y, w, h); k.fillStyle = '#000'; k.fillRect(x, y, w, h); };
  // a projector: dark lens in a chrome ring, bright core when lit (red = beam channel)
  const projector = (g, k, x, y, r) => {
    const ring = g.createRadialGradient(x, y, r * 0.6, x, y, r * 1.25);
    ring.addColorStop(0, '#cfd5da'); ring.addColorStop(0.5, '#5c636a'); ring.addColorStop(1, '#16181a');
    g.fillStyle = ring; g.beginPath(); g.arc(x, y, r * 1.25, 0, Math.PI * 2); g.fill();
    const lens = g.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.05, x, y, r);
    lens.addColorStop(0, '#f4f7fa'); lens.addColorStop(0.15, '#5a6670'); lens.addColorStop(0.7, '#1b2127'); lens.addColorStop(1, '#0a0c0e');
    g.fillStyle = lens; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    const kg = k.createRadialGradient(x, y, 0, x, y, r * 1.1);
    kg.addColorStop(0, 'rgba(255,0,0,1)'); kg.addColorStop(0.8, 'rgba(255,0,0,0.9)'); kg.addColorStop(1, 'rgba(0,0,0,0)');
    k.fillStyle = kg; k.beginPath(); k.arc(x, y, r * 1.1, 0, Math.PI * 2); k.fill();
  };
  // a chrome bar across the top of a lamp (Honda City, Hilux)
  const chromeBar = (g, x0, y0, x1, y1, wd) => {
    const grd = g.createLinearGradient(0, y0 - wd, 0, y0 + wd);
    grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.5, '#8c939a'); grd.addColorStop(1, '#e6e9ec');
    g.strokeStyle = grd; g.lineWidth = wd; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  };
  // Mehran: rectangular sealed-beam lamp with a fluted lens
  cell('mehranH', (g, k, w, h) => {
    chromeBg(g, w, h); bowl(g, k, w * 0.5, h * 0.5, h * 0.42);
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 2;
    for (let x = 4; x < w; x += 9) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    g.strokeStyle = '#222'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
  });
  // Mehran tail: red over amber over clear, stacked
  cell('mehranT', (g, k, w, h) => {
    redLens(g, k, w, h * 0.55); amberBlock(g, k, 0, h * 0.55, w, h * 0.25);
    g.fillStyle = '#d9dde0'; g.fillRect(0, h * 0.8, w, h * 0.2);
    g.strokeStyle = '#111'; g.lineWidth = 5; g.strokeRect(2, 2, w - 4, h - 4);
  });
  // Alto: big swept lamp, reflector bowl outboard, amber indicator inboard
  cell('altoH', (g, k, w, h) => {
    chromeBg(g, w, h); bowl(g, k, w * 0.64, h * 0.52, h * 0.3);
    g.fillStyle = 'rgba(30,34,38,0.55)'; g.beginPath(); g.arc(w * 0.64, h * 0.52, h * 0.12, 0, Math.PI * 2); g.fill();
    amberBlock(g, k, w * 0.05, h * 0.55, w * 0.22, h * 0.25);
    g.fillStyle = '#d7dadd'; g.fillRect(w * 0.05, h * 0.25, w * 0.22, h * 0.28);
  });
  cell('altoT', (g, k, w, h) => {
    redLens(g, k, w, h, 0.45); amberBlock(g, k, w * 0.1, h * 0.42, w * 0.8, h * 0.16);
    g.fillStyle = '#e6e8ea'; g.fillRect(w * 0.1, h * 0.62, w * 0.8, h * 0.12);
    bowl(g, k, w * 0.5, h * 0.22, h * 0.13, 0, false);
    k.fillStyle = 'rgba(255,40,30,1)'; k.fillRect(0, 0, w, h * 0.4);
  });
  // Corolla: dark projector lamp with an LED arrow along the bottom
  cell('sedanH', (g, k, w, h) => {
    chromeBg(g, w, h, true); projector(g, k, w * 0.62, h * 0.46, h * 0.17); projector(g, k, w * 0.82, h * 0.44, h * 0.15);
    led(g, k, [[w * 0.06, h * 0.8], [w * 0.5, h * 0.76], [w * 0.95, h * 0.66]], h * 0.07); // LED DRL arrow along the bottom
  });
  cell('sedanT', (g, k, w, h) => {
    redLens(g, k, w, h, 0.35);
    led(g, k, [[w * 0.04, h * 0.3], [w * 0.95, h * 0.35]], h * 0.08, '#ff5a4a', '#ff2a1a');
    led(g, k, [[w * 0.1, h * 0.7], [w * 0.92, h * 0.68]], h * 0.06, '#ff5a4a', '#ff2a1a');
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, h * 0.42, w, h * 0.16);
  });
  // Civic: slim lamp, two LED projectors, DRL strip along the top
  cell('civicH', (g, k, w, h) => {
    chromeBg(g, w, h, true);
    for (const x of [0.36, 0.58, 0.8]) projector(g, k, w * x, h * 0.58, h * 0.15); // three LED projectors
    led(g, k, [[w * 0.04, h * 0.2], [w * 0.96, h * 0.16]], h * 0.08); // DRL strip along the top
  });
  cell('civicT', (g, k, w, h) => {
    redLens(g, k, w, h, 0.3);
    led(g, k, [[w * 0.05, h * 0.25], [w * 0.92, h * 0.25], [w * 0.95, h * 0.75]], h * 0.1, '#ff6a5a', '#ff2a1a');
  });
  // Hilux Revo: swept lamp, chrome inner, projector outboard, amber in the middle
  cell('hiluxH', (g, k, w, h) => {
    chromeBg(g, w, h); bowl(g, k, w * 0.74, h * 0.48, h * 0.28); bowl(g, k, w * 0.3, h * 0.48, h * 0.22, 0.6);
    amberBlock(g, k, w * 0.48, h * 0.35, w * 0.08, h * 0.3);
    led(g, k, [[w * 0.06, h * 0.86], [w * 0.95, h * 0.8]], h * 0.05);
  });
  cell('hiluxT', (g, k, w, h) => {
    redLens(g, k, w, h * 0.45, 0.6); amberBlock(g, k, 0, h * 0.45, w, h * 0.18);
    g.fillStyle = '#dfe2e4'; g.fillRect(0, h * 0.63, w, h * 0.17);
    redLens(g, k, w, h * 0.2);
    g.save(); g.translate(0, h * 0.8); redLens(g, k, w, h * 0.2); g.restore();
    k.fillStyle = 'rgba(255,40,30,0.6)'; k.fillRect(0, h * 0.8, w, h * 0.2);
  });
  // Fortuner: dark swept lamp with an LED light guide
  cell('suvH', (g, k, w, h) => {
    chromeBg(g, w, h, true); projector(g, k, w * 0.7, h * 0.45, h * 0.2); bowl(g, k, w * 0.42, h * 0.45, h * 0.18);
    led(g, k, [[w * 0.05, h * 0.82], [w * 0.45, h * 0.8], [w * 0.95, h * 0.62]], h * 0.07);
  });
  cell('suvT', (g, k, w, h) => {
    redLens(g, k, w, h, 0.4);
    led(g, k, [[w * 0.06, h * 0.5], [w * 0.94, h * 0.45]], h * 0.12, '#ff6a5a', '#ff2a1a');
    g.fillStyle = '#d7dadd'; g.fillRect(w * 0.15, h * 0.7, w * 0.3, h * 0.15);
  });
  cell('roundH', (g, k, w, h) => { chromeBg(g, w, h); bowl(g, k, w * 0.5, h * 0.5, Math.min(w, h) * 0.45); });
  cell('smallT', (g, k, w, h) => { redLens(g, k, w, h, 0.7); });
  cell('fogH', (g, k, w, h) => { g.fillStyle = '#141516'; g.fillRect(0, 0, w, h); bowl(g, k, w * 0.5, h * 0.5, Math.min(w, h) * 0.3, 0.4); g.fillStyle = 'rgba(20,21,22,0.55)'; g.beginPath(); g.arc(w * 0.5, h * 0.5, Math.min(w, h) * 0.3, 0, Math.PI * 2); g.fill(); });
  cell('stripT', (g, k, w, h) => { redLens(g, k, w, h, 0.25); led(g, k, [[w * 0.03, h * 0.5], [w * 0.97, h * 0.5]], h * 0.3, '#ff5a4a', '#ff2a1a'); });
  cell('bikeH', (g, k, w, h) => { chromeBg(g, w, h); bowl(g, k, w * 0.5, h * 0.5, Math.min(w, h) * 0.47); });
  cell('bikeT', (g, k, w, h) => { redLens(g, k, w, h, 0.8); });
  cell('cartH', (g, k, w, h) => { g.fillStyle = '#1a1a1a'; g.fillRect(0, 0, w, h); bowl(g, k, w * 0.5, h * 0.5, Math.min(w, h) * 0.45); });
  cell('rickH', (g, k, w, h) => { chromeBg(g, w, h); bowl(g, k, w * 0.5, h * 0.5, Math.min(w, h) * 0.46); });
  // indicator: amber lens with fine prisms; reverse: clear lens
  cell('indA', (g, k, w, h) => {
    g.fillStyle = '#e08a22'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,220,150,0.5)'; g.lineWidth = 2;
    for (let x = 3; x < w; x += 8) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    k.fillStyle = '#ff9a1e'; k.fillRect(0, 0, w, h);
  });
  cell('revW', (g, k, w, h) => {
    chromeBg(g, w, h); g.fillStyle = 'rgba(240,244,248,0.6)'; g.fillRect(0, 0, w, h);
    k.fillStyle = '#ffffff'; k.fillRect(0, 0, w, h);
  });
  // Honda City (GM6): swept reflector lamp, chrome brow joining the grille bar, amber inboard
  cell('cityH', (g, k, w, h) => {
    chromeBg(g, w, h); bowl(g, k, w * 0.7, h * 0.55, h * 0.24); bowl(g, k, w * 0.45, h * 0.58, h * 0.2);
    chromeBar(g, 0, h * 0.18, w, h * 0.1, h * 0.12);
  });
  cell('cityT', (g, k, w, h) => {
    redLens(g, k, w, h, 0.35);
    led(g, k, [[w * 0.08, h * 0.3], [w * 0.9, h * 0.3], [w * 0.94, h * 0.75]], h * 0.1, '#ff6a5a', '#ff2a1a');
    g.fillStyle = '#d7dadd'; g.fillRect(w * 0.1, h * 0.55, w * 0.35, h * 0.2);
  });
  // Suzuki Bolan: square sealed beam in a black bezel
  cell('vanH', (g, k, w, h) => {
    g.fillStyle = '#121314'; g.fillRect(0, 0, w, h); chromeBg(g, w * 0.9, h * 0.9); bowl(g, k, w * 0.45, h * 0.45, h * 0.36);
    g.strokeStyle = 'rgba(255,255,255,0.3)'; g.lineWidth = 2;
    for (let x = 6; x < w * 0.9; x += 9) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h * 0.9); g.stroke(); }
  });
  cell('vanT', (g, k, w, h) => {
    redLens(g, k, w, h * 0.5, 0.6); amberBlock(g, k, 0, h * 0.5, w, h * 0.25);
    g.fillStyle = '#d9dde0'; g.fillRect(0, h * 0.75, w, h * 0.25);
    g.strokeStyle = '#111'; g.lineWidth = 5; g.strokeRect(2, 2, w - 4, h - 4);
  });
  // Toyota Hiace (H200): big swept lamp, two bowls, amber corner
  cell('hiaceH', (g, k, w, h) => {
    chromeBg(g, w, h); bowl(g, k, w * 0.66, h * 0.5, h * 0.28); bowl(g, k, w * 0.38, h * 0.52, h * 0.24);
    amberBlock(g, k, w * 0.86, h * 0.2, w * 0.14, h * 0.6);
  });
  cell('hiaceT', (g, k, w, h) => {
    redLens(g, k, w, h * 0.42, 0.6); amberBlock(g, k, 0, h * 0.42, w, h * 0.2);
    g.fillStyle = '#dfe2e4'; g.fillRect(0, h * 0.62, w, h * 0.16);
    g.save(); g.translate(0, h * 0.78); redLens(g, k, w, h * 0.22, 0.6); g.restore();
  });
  // Toyota Coaster: twin round lamps in a black panel
  cell('coasterH', (g, k, w, h) => {
    g.fillStyle = '#141516'; g.fillRect(0, 0, w, h);
    bowl(g, k, w * 0.3, h * 0.5, h * 0.36); bowl(g, k, w * 0.72, h * 0.5, h * 0.3);
  });
  cell('coasterT', (g, k, w, h) => {
    g.fillStyle = '#18191a'; g.fillRect(0, 0, w, h);
    for (const [x, col] of [[0.2, 0], [0.5, 0], [0.8, 1]]) {
      g.save(); g.beginPath(); g.arc(w * x, h * 0.5, h * 0.36, 0, Math.PI * 2); g.clip();
      if (col) { g.fillStyle = '#d98a2a'; g.fillRect(0, 0, w, h); } else redLens(g, k, w, h, 0.7);
      g.restore();
    }
    k.fillStyle = '#000'; k.fillRect(w * 0.62, 0, w * 0.38, h);
  });
  const t = new THREE.CanvasTexture(c), te = new THREE.CanvasTexture(e);
  t.colorSpace = te.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = te.anisotropy = 4;
  return { map: t, emissive: te };
}

// ---------------------------------------------------------------------------------- materials
const MATS = {};
export function mats() {
  if (MATS.ready) return MATS;
  MATS.ready = true;
  const tex = HAS_DOM ? atlasTextures() : null;
  MATS.atlasTex = tex;
  MATS.lampTex = HAS_DOM ? lampTextures() : null;
  // the one trim material: black plastics, chrome, rubber, alloys, grilles, interior
  MATS.atlas = env(new THREE.MeshStandardMaterial({ map: tex?.map || null, roughnessMap: tex?.orm || null, metalnessMap: tex?.orm || null, roughness: 1, metalness: 1, color: HAS_DOM ? 0xffffff : 0x222222 }), 1);
  MATS.atlas.name = 'vehicle-atlas';
  // tinted glass: dark, glossy, reflecting the sky (the reflection is most of what makes it read as glass)
  MATS.glass = env(new THREE.MeshPhysicalMaterial({ color: 0x0d1318, roughness: 0.04, metalness: 0.15, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false, specularIntensity: 1 }), 1.6);
  MATS.cracked = MATS.glass.clone();
  MATS.cracked.opacity = 0.88;
  MATS.cracked.color.set(0x5a656e);
  MATS.cracked.roughness = 0.3;
  if (HAS_DOM) MATS.cracked.map = crackTexture();
  env(MATS.cracked, 1);
  MATS.interior = new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.95, side: THREE.BackSide });
  // kept for older callers (bikes and props built elsewhere)
  MATS.trim = MATS.atlas;
  MATS.chrome = env(new THREE.MeshStandardMaterial({ color: 0xe8eaec, roughness: 0.08, metalness: 1 }), 1);
  MATS.tyre = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95 });
  MATS.rim = MATS.chrome;
  MATS.steelRim = MATS.chrome;
  MATS.seat = MATS.atlas;
  MATS.canvas = new THREE.MeshStandardMaterial({ color: 0x1e1e1e, roughness: 0.95, side: THREE.DoubleSide });
  MATS.charred = new THREE.MeshStandardMaterial({ color: 0x121110, roughness: 1, metalness: 0.1 });
  MATS.amber = new THREE.MeshStandardMaterial({ color: 0xffa020, emissive: 0xff8800, emissiveIntensity: 0.4, roughness: 0.2 });
  return MATS;
}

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

// --------------------------------------------------------------------------------- paint layers
// Shared textures for the paint shader: a soft grime noise (Lahore dust settles low and in streaks),
// a fine flake normal map for metallics, and a scratch map revealed as the car takes damage.
let PAINT_TEX = null;
function paintTextures() {
  if (PAINT_TEX || !HAS_DOM) return PAINT_TEX;
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const canvas = (n) => { const c = document.createElement('canvas'); c.width = c.height = n; return c; };
  // grime: blurred blobs + vertical drip streaks
  const cn = canvas(256), gn = cn.getContext('2d');
  gn.fillStyle = '#808080'; gn.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 260; i++) {
    const x = rnd() * 256, y = rnd() * 256, r = 6 + rnd() * 28, v = Math.floor(70 + rnd() * 150);
    const grd = gn.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, `rgba(${v},${v},${v},0.5)`); grd.addColorStop(1, `rgba(${v},${v},${v},0)`);
    gn.fillStyle = grd; gn.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 90; i++) {
    const x = rnd() * 256, y = rnd() * 200, l = 20 + rnd() * 60, v = Math.floor(150 + rnd() * 100);
    gn.strokeStyle = `rgba(${v},${v},${v},0.35)`; gn.lineWidth = 1 + rnd() * 3;
    gn.beginPath(); gn.moveTo(x, y); gn.lineTo(x + (rnd() - 0.5) * 4, y + l); gn.stroke();
  }
  // flakes: random normals (tangent space), one per texel cluster
  const cf = canvas(128), gf = cf.getContext('2d');
  const img = gf.createImageData(128, 128);
  for (let i = 0; i < 128 * 128; i++) {
    const a = rnd() * Math.PI * 2, t = rnd() * 0.7;
    img.data[i * 4] = 128 + Math.cos(a) * t * 127; img.data[i * 4 + 1] = 128 + Math.sin(a) * t * 127; img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = 255;
  }
  gf.putImageData(img, 0, 0);
  // scratches: thin bright arcs and scuffs
  const cs = canvas(256), gs = cs.getContext('2d');
  gs.fillStyle = '#000'; gs.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 120; i++) {
    const x = rnd() * 256, y = rnd() * 256, l = 8 + rnd() * 50, a = (rnd() - 0.5) * 0.8;
    gs.strokeStyle = `rgba(255,255,255,${0.3 + rnd() * 0.7})`; gs.lineWidth = 0.5 + rnd() * 1.2;
    gs.beginPath(); gs.moveTo(x, y); gs.quadraticCurveTo(x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5 + (rnd() - 0.5) * 6, x + Math.cos(a) * l, y + Math.sin(a) * l); gs.stroke();
  }
  for (let i = 0; i < 18; i++) {
    const x = rnd() * 256, y = rnd() * 256, r = 4 + rnd() * 14;
    const grd = gs.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, 'rgba(200,200,200,0.8)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
    gs.fillStyle = grd; gs.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const tex = (c) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
  PAINT_TEX = { noise: tex(cn), flake: tex(cf), scratch: tex(cs) };
  return PAINT_TEX;
}

/**
 * The paint shader's extra layers (all in one program for every car, uniforms per car):
 *  - livery: detail-map texels with alpha < 0.75 replace the paint colour instead of tinting it (white
 *    lettering on a navy car), and on the left flank the livery box is mirrored so text reads forwards;
 *  - metal flake: a fine random normal under the clear coat (metallics only), so the base sparkles while
 *    the coat stays mirror smooth;
 *  - dust: Lahore dust, heavier low down and in drip streaks, dulls the colour and the clear coat;
 *  - damage: scratches and scuffs showing primer as health drops.
 */
function paintLayers(m, metallic, physical) {
  const T = paintTextures();
  if (!T) return;
  const U = {
    uDirt: { value: 0 }, uDamage: { value: 0 }, uFlake: { value: metallic ? 1 : 0 },
    uLiv: { value: new THREE.Vector4(-1, -1, -1, -1) },
    uNoise: { value: T.noise }, uFlakeTex: { value: T.flake }, uScratch: { value: T.scratch },
  };
  m.userData.layers = U;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObjP;\nvarying float vSideN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjP = position;\nvSideN = objectNormal.x;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vObjP; varying float vSideN;
      uniform float uDirt, uDamage, uFlake; uniform vec4 uLiv;
      uniform sampler2D uNoise, uFlakeTex, uScratch;`)
      .replace('#include <map_fragment>', `
        float pDirt = 0.0;
        #ifdef USE_MAP
          vec2 duv = vMapUv;
          if ( vSideN < -0.2 && duv.x > uLiv.x && duv.x < uLiv.z && duv.y > uLiv.y && duv.y < uLiv.w ) duv.x = uLiv.x + uLiv.z - duv.x;
          vec4 dTex = texture2D( map, duv );
          if ( dTex.a < 0.75 ) diffuseColor.rgb = dTex.rgb; else diffuseColor.rgb *= dTex.rgb;
        #endif
        {
          float n = texture2D( uNoise, vec2( vObjP.z * 0.35 + vObjP.x * 0.2, vObjP.y * 0.45 ) ).r;
          float low = 1.0 - smoothstep( 0.2, 1.1, vObjP.y );
          pDirt = clamp( uDirt * ( 0.12 + low * low * 1.25 ) * ( 0.65 + n * 0.7 ), 0.0, 0.8 );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.47, 0.41, 0.33 ), pDirt );
          float sc = texture2D( uScratch, vec2( vObjP.z * 0.42, vObjP.y * 0.6 + vObjP.x * 0.13 ) ).r;
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.62, 0.6 ), clamp( sc * uDamage * 1.6, 0.0, 0.8 ) );
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.92, pDirt );')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if ( uFlake > 0.0 ) {
          vec3 fl = texture2D( uFlakeTex, vObjP.zy * 9.0 + vObjP.x * 3.0 ).xyz * 2.0 - 1.0;
          normal = normalize( normal + ( fl.x * vec3( 0.0, 0.0, 1.0 ) + fl.y * vec3( 0.0, 1.0, 0.0 ) ) * 0.06 * uFlake * ( 1.0 - pDirt ) );
        }`);
    if (physical) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.clearcoat *= ( 1.0 - pDirt );
        material.clearcoatRoughness = mix( material.clearcoatRoughness, 0.5, pDirt );`);
  };
  m.customProgramCacheKey = () => (physical ? 'lums-paint-p' : 'lums-paint-s');
}

/**
 * Car paint: base coat plus clear coat. Metallic colours (silver, grey, the blues and greens) get
 * metal flake (metalness ~0.6, a little rougher base); solid white, black and red are non-metallic
 * under the same glossy clear coat. detail: the style's panel-gap / trim texture pair, or null.
 * opts: { metallic, envIntensity, dirt (0..1), livery: [u0, v0, u1, v1] box mirrored on the left flank }.
 */
export function paintMaterial(color, detail = null, opts = {}) {
  const c = new THREE.Color(color);
  const hsl = c.getHSL({});
  const metallic = opts.metallic ?? ((hsl.s < 0.25 && hsl.l > 0.2 && hsl.l < 0.85) || (hsl.s > 0.25 && hsl.l < 0.45 && !(hsl.h < 0.05 || hsl.h > 0.95)));
  const low = quality() === 'low' || !HAS_DOM;
  const P = {
    color: c, roughness: 1, metalness: 1,
    map: detail?.map || null, roughnessMap: detail?.orm || null, metalnessMap: detail?.orm || null,
  };
  let m;
  if (low) m = new THREE.MeshStandardMaterial(P);
  else m = new THREE.MeshPhysicalMaterial({ ...P, clearcoat: 1, clearcoatRoughness: 0.05, clearcoatMap: detail?.orm || null });
  // the detail ORM holds paint roughness in G and "paint here" in B; scale to the finish
  if (!detail) { m.roughness = metallic ? 0.38 : 0.3; m.metalness = metallic ? 0.55 : 0.02; }
  else { m.roughness = metallic ? 1 : 0.85; m.metalness = metallic ? 0.6 : 0.03; }
  if (low && !detail) m.roughness *= 0.7;
  env(m, opts.envIntensity ?? 1);
  m.userData.metallic = metallic;
  paintLayers(m, metallic && !low, !low);
  if (m.userData.layers) {
    m.userData.layers.uDirt.value = opts.dirt ?? 0;
    if (opts.livery) m.userData.layers.uLiv.value.set(...opts.livery);
  }
  return m;
}

/** Lamp channels: every lamp of a vehicle is one mesh with one material; a per-vertex channel picks the level. */
export const LAMP_CH = { head: 0, tail: 1, reverse: 2, left: 3, right: 4, drl: 5 };
const LAMP_N = 6;

/**
 * One vehicle's lamps: one material, levels per channel in userData.lamp (Float32Array, LAMP_CH order).
 * Head-lamp cells carry the low beam in red and the LED DRL in green (see lampTextures); the rest glow
 * in their own colour, so brake, tail, reverse and both indicators light independently in one draw call.
 */
export function lampMaterial() {
  const L = mats().lampTex;
  const m = env(new THREE.MeshStandardMaterial({ color: 0xffffff, map: L?.map || null, emissive: 0xffffff, emissiveMap: L?.emissive || null, emissiveIntensity: 1, roughness: 0.08, metalness: 0.2 }), 1.2);
  if (!L) { m.color.set(0xf4f2ea); m.emissive.set(0x000000); }
  const lv = new Float32Array(LAMP_N);
  const U = { value: lv };
  m.userData.lamp = lv;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLamp = U;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float ch;\nvarying float vCh;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCh = ch;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uLamp[${LAMP_N}];\nvarying float vCh;`)
      .replace('#include <emissivemap_fragment>', `#ifdef USE_EMISSIVEMAP
        vec4 lampTex = texture2D( emissiveMap, vEmissiveMapUv );
        int lampC = int( vCh + 0.5 );
        if ( lampC == 0 ) totalEmissiveRadiance *= lampTex.r * uLamp[0] * vec3( 1.0, 0.92, 0.8 ) + lampTex.g * uLamp[5] * vec3( 0.9, 0.95, 1.0 );
        else if ( lampC == 1 ) totalEmissiveRadiance *= lampTex.rgb * uLamp[1];
        else if ( lampC == 2 ) totalEmissiveRadiance *= lampTex.rgb * uLamp[2];
        else if ( lampC == 3 ) totalEmissiveRadiance *= lampTex.rgb * uLamp[3];
        else totalEmissiveRadiance *= lampTex.rgb * uLamp[4];
      #endif`);
  };
  m.customProgramCacheKey = () => 'lums-lamp';
  return m;
}
/** Older callers: head and tail share the one channel material. */
export function lampMaterials() {
  const m = lampMaterial();
  return { head: m, tail: m };
}
/** Set a vehicle model's lamp levels: { head, tail, reverse, left, right, drl } (any missing = 0). */
export function setLamps(model, s) {
  const lv = (model.lamps || model.head)?.material?.userData?.lamp;
  if (!lv) return;
  lv[0] = s.head || 0; lv[1] = s.tail || 0; lv[2] = s.reverse || 0; lv[3] = s.left || 0; lv[4] = s.right || 0; lv[5] = s.drl || 0;
}

/**
 * Punjab registration plate (Lahore "LE_" series). The current province-wide design (2017-, Excise &
 * Taxation Punjab; Dawn, "Universal registration plates hit Punjab roads") is plain reflective white
 * with black characters and a "PUNJAB" heading; the older ones (still common) have a green band with
 * the government monogram on the left. Characters: district letters, a small registration year, the
 * number. Bikes get the smaller, squarer plate. The year is derived from the text, so a plate is stable.
 */
export function plateMaterial(text, opts = {}) {
  if (!HAS_DOM) return new THREE.MeshStandardMaterial({ color: 0xf4f4f0 });
  const bike = !!opts.bike;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = bike ? 200 : 128;
  const g = c.getContext('2d');
  let hsh = 0;
  for (const ch of String(text)) hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
  const old = hsh % 3 === 0;
  const year = 8 + (hsh % 17); // 2008-2024
  const [letters, num] = String(text).split('-');
  const W = c.width, H = c.height;
  g.fillStyle = '#f6f6f1';
  g.fillRect(0, 0, W, H);
  if (old) { g.fillStyle = '#1f7a3f'; g.fillRect(0, 0, 92, H); }
  g.strokeStyle = '#151515';
  g.lineWidth = 7;
  g.strokeRect(4, 4, W - 8, H - 8);
  // monogram (old) or the Datura flower mark: a small green rosette
  const mx = old ? 46 : 40, my = bike ? 40 : 34;
  g.fillStyle = old ? '#f2f2ea' : '#1f7a3f';
  for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; g.beginPath(); g.ellipse(mx + Math.cos(a) * 9, my + Math.sin(a) * 9, 7, 4, a, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#151515';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `bold ${bike ? 30 : 24}px Arial, sans-serif`;
  g.fillText('PUNJAB', W / 2 + (old ? 40 : 0), bike ? 34 : 24);
  if (bike) {
    g.font = 'bold 64px Arial Narrow, Arial, sans-serif';
    g.fillText(`${letters || 'LEA'}  ${String(year).padStart(2, '0')}`, W / 2, 96);
    g.font = 'bold 66px Arial Narrow, Arial, sans-serif';
    g.fillText(num || '0000', W / 2, 160);
  } else {
    const x0 = old ? 300 : 260;
    g.font = 'bold 78px Arial Narrow, Arial, sans-serif';
    g.textAlign = 'right';
    g.fillText(letters || 'LEA', x0 - 30, 80);
    g.font = 'bold 30px Arial, sans-serif';
    g.textAlign = 'center';
    g.fillText(String(year).padStart(2, '0'), x0 - 2, 82);
    g.font = 'bold 78px Arial Narrow, Arial, sans-serif';
    g.textAlign = 'left';
    g.fillText(num || '0000', x0 + 26, 80);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  // retro-reflective sheeting: bright under headlamps (a touch of emissive from the map)
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.4, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.06 });
}

// ------------------------------------------------------------------------------ geometry helpers
/** Set every UV of a geometry to one atlas cell. Returns the (non-indexed) geometry. */
export function inCell(geo, cell) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const [u, v] = cellUV(cell);
  const n = g.attributes.position.count;
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { uv[i * 2] = u; uv[i * 2 + 1] = v; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}
/** Remap a geometry's own 0..1 UVs into a rectangle of the atlas. */
export function inRect(geo, [u0, v0, u1, v1]) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * clamp01(uv.getX(i)), v0 + (v1 - v0) * clamp01(uv.getY(i)));
  return g;
}
const clamp01 = (x) => Math.min(1, Math.max(0, x));
/** Merge position/normal/uv geometries (drops any other attribute; adds what is missing). */
export function mergeParts(parts, groups = false) {
  const list = parts.filter(Boolean);
  const withCh = list.some((g) => g.attributes.ch); // lamp channels (see lampMaterial) survive a merge
  const clean = list.map((g0) => {
    const g = g0.index ? g0.toNonIndexed() : g0;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (withCh && !g.attributes.ch) g.setAttribute('ch', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', ...(withCh ? ['ch'] : [])].includes(k)) g.deleteAttribute(k);
    g.morphAttributes = {};
    return g;
  });
  return mergeGeometries(clean, groups);
}

/** Tag every vertex of a geometry with a lamp channel (LAMP_CH). Returns the geometry. */
export function lampChannel(geo, ch) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.setAttribute('ch', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(ch), 1));
  return g;
}

/** A box with rounded vertical edges, extruded from a rounded rectangle (w x d in plan, h tall). */
export function roundedBox(w, h, d, r = 0.04) {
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

// ------------------------------------------------------------------------------------- wheels
// Wheel designs: spokes (count), pair (twin spokes), w (spoke width as a fraction of the rim radius),
// rim (atlas cell), face (atlas cell of the face/cover), dish (how far the spokes sit in), kind.
export const WHEELS = {
  steel: { kind: 'steel', rim: 'steel', cap: 'hubcap' }, // Mehran: black steel wheel, small chrome cap
  cover: { kind: 'cover' }, // Alto VXR: steel wheel under a silver plastic cover
  corolla: { spokes: 5, pair: true, w: 0.13, rim: 'alloy', dish: 0.35 },
  civic: { spokes: 5, pair: true, w: 0.16, rim: 'alloy', dish: 0.45 },
  typer: { spokes: 10, w: 0.11, rim: 'blackAlloy', dish: 0.55, caliper: true },
  hilux: { spokes: 6, w: 0.2, rim: 'alloy', dish: 0.5 },
  suv: { spokes: 6, pair: true, w: 0.13, rim: 'alloy', dish: 0.45 },
  cart: { kind: 'steel', rim: 'hubcap', cap: 'chrome' },
  bikeCast: { spokes: 5, w: 0.1, rim: 'blackAlloy', dish: 0.15, bike: true },
  rickshaw: { kind: 'steel', rim: 'steel', cap: 'steel' },
  city: { spokes: 8, w: 0.1, rim: 'alloy', dish: 0.3 }, // City 1.2: 15-inch eight-spoke alloys (approx)
  van: { kind: 'steel', rim: 'steel', cap: 'hubcap' }, // Bolan: black 10-inch steel wheel, chrome cap
  hiace: { kind: 'steel', rim: 'hubcap', cap: 'chrome' },
  coaster: { kind: 'steel', rim: 'steel', cap: 'hubcap', bus: true }, // dual rears approximated by a deep dish
  bicycle: { bike: true },
};
const WHEEL_CACHE = new Map();

function lathe(profile, seg, cell, phase = 0) {
  const g = new THREE.LatheGeometry(profile.map(([r, a]) => new THREE.Vector2(r, a)), seg, phase);
  g.rotateZ(-Math.PI / 2); // lathe axis y -> x, +a ends up at +x (the outer face)
  return inCell(g, cell);
}

/**
 * Tyre + wheel, axis along x, outer face at +x. One geometry with two groups (tyre, wheel) so the
 * wreck code can give it [charred, charred]; normally drawn with the single atlas material.
 */
export function wheelGeometry(R, w, rimR, design = WHEELS.corolla, bike = false) {
  const key = `${R.toFixed(3)}|${w}|${rimR.toFixed(3)}|${JSON.stringify(design)}|${bike}`;
  if (WHEEL_CACHE.has(key)) return WHEEL_CACHE.get(key);
  const h = w / 2;
  const sw = R - rimR;
  const round = bike || design.bike;
  const seg = round ? 20 : 26;
  // tyre: bead, bulging sidewall, rounded shoulder, flat tread (bikes: round crown)
  const prof = round
    ? [[rimR, -h * 0.7], [rimR + sw * 0.45, -h * 1.0], [R - sw * 0.25, -h * 0.85], [R, -h * 0.3], [R, h * 0.3], [R - sw * 0.25, h * 0.85], [rimR + sw * 0.45, h * 1.0], [rimR, h * 0.7]]
    : [[rimR + 0.004, -h * 0.86], [rimR + sw * 0.35, -h * 0.98], [rimR + sw * 0.7, -h * 1.0], [R - 0.018, -h * 0.93], [R - 0.004, -h * 0.78], [R, -h * 0.6], [R, h * 0.6], [R - 0.004, h * 0.78], [R - 0.018, h * 0.93], [rimR + sw * 0.7, h * 1.0], [rimR + sw * 0.35, h * 0.98], [rimR + 0.004, h * 0.86]];
  const tyre = lathe(prof.slice().reverse(), seg, 'rubber');
  const W = [];
  if (bike) {
    // spoked wheel: chrome rim, hub, 36 spokes in two planes
    W.push(lathe([[rimR - 0.018, -h * 0.55], [rimR + 0.004, -h * 0.75], [rimR + 0.004, h * 0.75], [rimR - 0.018, h * 0.55]], seg, 'chrome'));
    W.push(inCell(new THREE.CylinderGeometry(0.055, 0.055, 0.12, 12).rotateZ(Math.PI / 2), 'alloy'));
    for (let i = 0; i < 18; i++) {
      const s = new THREE.CylinderGeometry(0.0022, 0.0022, rimR - 0.05, 3);
      s.translate(0, (rimR - 0.05) / 2 + 0.045, 0);
      s.rotateX((i / 18) * Math.PI * 2);
      s.translate((i % 2 ? 1 : -1) * 0.025, 0, 0);
      W.push(inCell(s, 'chrome'));
    }
  } else if (design.kind === 'steel') {
    // pressed steel wheel: dished disc with a ring of vent holes suggested by a darker band, small cap
    W.push(lathe([[rimR + 0.006, -h * 0.85], [rimR - 0.004, -h * 0.6], [rimR - 0.006, h * 0.55], [rimR + 0.008, h * 0.75], [rimR + 0.012, h * 0.82]], seg, design.rim));
    W.push(lathe([[rimR - 0.006, h * 0.45], [rimR * 0.78, h * 0.2], [rimR * 0.55, h * 0.3], [rimR * 0.42, h * 0.42], [0.001, h * 0.45]], seg, design.rim));
    W.push(lathe([[rimR * 0.34, h * 0.42], [rimR * 0.3, h * 0.6], [rimR * 0.18, h * 0.66], [0.001, h * 0.68]], 16, design.cap));
  } else if (design.kind === 'cover') {
    W.push(lathe([[rimR + 0.006, -h * 0.85], [rimR - 0.004, -h * 0.6], [rimR - 0.006, h * 0.55], [rimR + 0.01, h * 0.8]], seg, 'steel'));
    // the cover: a shallow dome, textured with slots
    const cover = new THREE.CircleGeometry(rimR + 0.004, seg);
    const p = cover.attributes.position;
    for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getY(i)) / rimR; p.setZ(i, h * (0.72 + 0.1 * (1 - r * r))); }
    cover.rotateY(Math.PI / 2); // circle faces +z -> +x
    W.push(inRect(cover, patRect('cover')));
  } else {
    // alloy: barrel, lip, hub, spokes from the hub out to the lip, brake disc behind
    const dish = design.dish ?? 0.4;
    W.push(lathe([[rimR - 0.014, -h * 0.82], [rimR - 0.014, h * 0.55]], seg, 'gunmetal')); // barrel (seen between spokes)
    W.push(lathe([[rimR - 0.016, h * 0.56], [rimR - 0.006, h * 0.8], [rimR + 0.01, h * 0.86], [rimR + 0.016, h * 0.8]], seg, design.rim));
    const hubR = rimR * 0.3, faceX = h * (0.82 - dish * 0.6), hubX = h * (0.78 - dish * 0.9);
    W.push(lathe([[hubR * 1.05, hubX - 0.01], [hubR, hubX + 0.012], [hubR * 0.45, hubX + 0.02], [0.001, hubX + 0.022]], 16, design.rim));
    const n = design.spokes, pair = design.pair;
    const sw0 = rimR * design.w;
    const spokes = pair ? n * 2 : n;
    for (let i = 0; i < spokes; i++) {
      const base = (Math.floor(pair ? i / 2 : i) / n) * Math.PI * 2;
      const a = pair ? base + (i % 2 ? 1 : -1) * (sw0 / rimR) * 1.5 : base;
      const k = pair ? 0.7 : 1;
      const s = spoke(hubR * 0.85, rimR - 0.012, sw0 * 2.2 * k, sw0 * 1.6 * k, hubX + 0.005, faceX, 0.02);
      s.rotateX(a);
      W.push(inCell(s, design.rim));
    }
    // brake disc and hat (not turning with the steering, but turning with the wheel is fine at a glance)
    W.push(inCell(new THREE.CylinderGeometry(rimR * 0.78, rimR * 0.78, 0.022, 24, 1).rotateZ(Math.PI / 2).translate(-h * 0.15, 0, 0), 'disc'));
    if (design.caliper) W.push(inCell(new THREE.BoxGeometry(0.05, rimR * 0.45, rimR * 0.3).translate(-h * 0.05, rimR * 0.6, 0), 'caliper'));
  }
  const wheel = mergeParts(W);
  const g = mergeParts([tyre, wheel], true);
  g.computeBoundingSphere();
  WHEEL_CACHE.set(key, g);
  return g;
}

/** A tapered, slightly twisted spoke prism from radius r0 to r1 (along +y), face from x0 (hub) to x1 (rim). */
function spoke(r0, r1, w0, w1, x0, x1, t) {
  const v = [];
  const P = (r, x, s, back) => [x - (back ? t : 0), r, s];
  const q = [
    [P(r0, x0, -w0 / 2, false), P(r1, x1, -w1 / 2, false), P(r1, x1, w1 / 2, false), P(r0, x0, w0 / 2, false)], // face
    [P(r0, x0, -w0 / 2, true), P(r1, x1, -w1 / 2, true), P(r1, x1, -w1 / 2, false), P(r0, x0, -w0 / 2, false)], // side
    [P(r0, x0, w0 / 2, false), P(r1, x1, w1 / 2, false), P(r1, x1, w1 / 2, true), P(r0, x0, w0 / 2, true)], // side
  ];
  for (const [a, b, c, d] of q) v.push(...a, ...b, ...c, ...a, ...c, ...d);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  // make the face point outwards (+x)
  g.computeVertexNormals();
  const n = g.attributes.normal;
  if (n.getX(0) < 0) {
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) { const tmp = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = tmp; }
    g.computeVertexNormals();
  }
  return g;
}

// ----------------------------------------------------------------------------- wheel instancing
// Every wheel of every vehicle with the same geometry (a size and design) draws as one InstancedMesh:
// the per-wheel Mesh stays in the vehicle's hierarchy (steer, spin, suspension, wrecks) but is hidden,
// and its world matrix is copied into the instance buffer each frame (updateWheelInstances, after the
// vehicles have moved). A thirty-car car park's 120 wheels cost a handful of draw calls instead of 120.
// A wheel whose material is changed (a charred wreck) drops out and draws itself again.
const WI = { scene: null, groups: new Map(), list: [] };
/** Start instancing wheels into this scene (the game calls it once; headless code never does). */
export function attachWheelInstancer(scene) { WI.scene = scene; }
function registerWheel(mesh) {
  if (!WI.scene) return;
  mesh.visible = false;
  mesh.userData.inst = true;
  WI.list.push({ mesh, miss: 0 });
}
function wheelGroup(geo, need) {
  let g = WI.groups.get(geo);
  if (g && g.cap >= need) return g;
  const cap = Math.max(16, (g?.cap || 8) * 2, need);
  if (g) { g.im.removeFromParent(); g.im.dispose(); }
  const im = new THREE.InstancedMesh(geo, mats().atlas, cap);
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  im.frustumCulled = false;
  im.castShadow = true;
  im.receiveShadow = true;
  im.count = 0;
  WI.scene.add(im);
  g = { im, cap, n: 0 };
  WI.groups.set(geo, g);
  return g;
}
const isShown = (o) => {
  for (let p = o.parent; p; p = p.parent) { if (!p.visible) return false; if (p.isScene) return true; }
  return false;
};
/** Copy the visible wheels' world matrices into the instance buffers (call after vehicles move, before rendering). */
export function updateWheelInstances() {
  if (!WI.scene) return;
  for (const g of WI.groups.values()) g.n = 0;
  const atlas = mats().atlas;
  const L = WI.list;
  // count first (a group may need to grow)
  const need = new Map();
  for (let i = L.length - 1; i >= 0; i--) {
    const e = L[i], m = e.mesh;
    let root = m;
    while (root.parent) root = root.parent;
    if (!root.isScene) { if (++e.miss > 600) L.splice(i, 1); e.show = false; continue; } // removed vehicle
    e.miss = 0;
    if (m.material !== atlas) { m.visible = true; m.userData.inst = false; L.splice(i, 1); continue; } // wreck: draws itself
    e.show = isShown(m);
    if (e.show) need.set(m.geometry, (need.get(m.geometry) || 0) + 1);
  }
  for (const [geo, n] of need) wheelGroup(geo, n);
  for (const e of L) {
    if (!e.show) continue;
    const m = e.mesh, g = WI.groups.get(m.geometry);
    m.updateWorldMatrix(true, false);
    g.im.setMatrixAt(g.n++, m.matrixWorld);
  }
  for (const g of WI.groups.values()) {
    if (g.im.count !== g.n || g.n) { g.im.count = g.n; g.im.instanceMatrix.needsUpdate = true; }
    g.im.visible = g.n > 0;
  }
}

/** Wheel object: pivot (steers about y) > spin (rolls about x) > mesh (instanced when the game runs). */
export function wheelObject(R, w, rimR, opts = {}) {
  const pivot = new THREE.Group();
  const spin = new THREE.Group();
  const m = mats();
  const mesh = new THREE.Mesh(wheelGeometry(R, w, rimR, opts.design || WHEELS.corolla, opts.bike), m.atlas);
  mesh.castShadow = true;
  spin.add(mesh);
  pivot.add(spin);
  if (!opts.noInstance) registerWheel(mesh);
  return { pivot, spin, mesh };
}
