// Real materials for the world: CC0 photo-scanned textures (public/textures, see its LICENSE.md)
// laid on in world space, so no geometry needs new UVs. Horizontal faces take the texture on x/z,
// vertical faces along the wall and up, at the texture's real size in metres.
//
// worldPBR(material, key, opts) patches a MeshStandardMaterial with:
//  - mode 'replace': albedo, normal, roughness and AO all from the photo (lawns, roads, roofs);
//  - mode 'detail': the procedural map keeps its layout (walkway bands, court tiles) and the photo
//    adds its grain, normal and roughness on top;
//  - mode 'facade': the procedural facade keeps its windows, sills, bands and ivy; where the facade's
//    bump map marks plain wall (green channel, see facadeTexture in src/core/textures.js) the photo
//    brick or plaster replaces the drawn one, tinted to the style's measured colour. Glass gets a low
//    roughness so it picks up the sky, and at night a share of the windows light up.
// Plus, everywhere: a large-scale colour variation so tiling never shows, and rain wetness (darker,
// glossier, with puddles on the ground) driven by the shared uniforms in SHARED (sky.js sets them).
//
// 'low' quality skips all of this and keeps the procedural canvases.
import * as THREE from 'three';

/** Uniforms shared by every patched material; src/world/sky.js drives them. */
export const SHARED = {
  uNight: { value: 0 }, // 0 day .. 1 night
  uWet: { value: 0 }, // 0 dry .. 1 soaked
  uPuddle: { value: 0 }, // 0 none .. 1 puddles full
  uTime: { value: 0 }, // seconds
  uSunDirW: { value: new THREE.Vector3(0, 1, 0) }, // towards the sun (or moon), world space
  uSunCol: { value: new THREE.Color(1, 1, 1) }, // its colour times intensity
};

export const tier = () => (typeof window !== 'undefined' && window.__lumsQuality) || 'medium';
export const isHigh = () => tier() === 'high' || tier() === 'ultra';
export const realTextures = () => tier() !== 'low';

// Mean linear albedo of each photo (measured from the 1k albedo), so a tint can aim at a colour.
const MEAN = {
  asphalt: [0.112, 0.1105, 0.0982], bark: [0.1289, 0.1065, 0.0647], brick_a: [0.277, 0.1381, 0.0853],
  brick_b: [0.4097, 0.1951, 0.1051], brick_c: [0.1259, 0.0504, 0.0191], brickpave: [0.151, 0.0603, 0.0352],
  concrete: [0.0923, 0.0955, 0.0887], dirt: [0.1256, 0.0862, 0.0489], dust: [0.24, 0.2028, 0.1499],
  grass: [0.0817, 0.0493, 0.0086], grass_leafy: [0.32, 0.2367, 0.1064], pavers: [0.0686, 0.0573, 0.0417],
  plaster: [0.267, 0.2572, 0.2456], roof: [0.052, 0.0464, 0.0378],
};
// Size of one tile in metres (Poly Haven's published dimensions; brick_b drawn smaller so its courses
// come out near the 8.6 cm of Lahore brick, reference/campus-notes.md).
export const TILE = {
  asphalt: 3.0, bark: 1.0, brick_a: 1.4, brick_b: 1.3, brick_c: 2.2, brickpave: 1.92, concrete: 3.0,
  dirt: 2.0, dust: 4.0, grass: 2.0, grass_leafy: 2.0, pavers: 3.1, plaster: 3.2, roof: 2.2,
};
// keys shipped at 2048 px (albedo / normal), used on high and ultra
const BIG_COL = new Set(['brick_a', 'brick_b', 'brick_c', 'asphalt', 'pavers', 'grass']);
const BIG_NRM = new Set(['brick_a', 'brick_b', 'brick_c']);

let anisotropy = 8;
export const setSurfaceAnisotropy = (a) => (anisotropy = a);
const sets = new Map();
let loader = null;

function load(url, srgb) {
  loader ||= new THREE.TextureLoader();
  const t = loader.load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The three maps of one photo texture, loaded once and shared. */
export function pbrSet(key) {
  if (sets.has(key)) return sets.get(key);
  const base = `${import.meta.env.BASE_URL}textures/${key}`;
  // medium (a laptop): 1k albedo, 512 px normal and ARM, ~8 MB of GPU memory a set;
  // high and ultra: 2k albedo (and brick normals) where shipped, 1k otherwise
  const big = isHigh();
  const s = {
    col: load(`${base}_col_${big && BIG_COL.has(key) ? 2 : 1}k.webp`, true),
    nrm: load(`${base}_nrm_${big ? (BIG_NRM.has(key) ? '2k' : '1k') : '05k'}.webp`, false),
    arm: load(`${base}_arm_${big ? '1k' : '05k'}.webp`, false),
  };
  sets.set(key, s);
  return s;
}

/** Tileable two-octave value noise (R and G different), 256 px: breaks up tiling, places puddles. */
let noise = null;
export function noiseTexture() {
  if (noise) return noise;
  const N = 256, c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d'), img = ctx.createImageData(N, N);
  let seed = 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const grid = (g) => { const a = new Float32Array(g * g); for (let i = 0; i < a.length; i++) a[i] = rnd(); return a; };
  const octave = (g) => {
    const a = grid(g), out = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = (x / N) * g, fy = (y / N) * g, x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = fx - x0, ty = fy - y0, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const v = (i, j) => a[((y0 + j) % g) * g + ((x0 + i) % g)];
      out[y * N + x] = (v(0, 0) * (1 - sx) + v(1, 0) * sx) * (1 - sy) + (v(0, 1) * (1 - sx) + v(1, 1) * sx) * sy;
    }
    return out;
  };
  const r = [octave(4), octave(8), octave(16), octave(32)], g = [octave(5), octave(10), octave(20), octave(40)];
  for (let i = 0; i < N * N; i++) {
    img.data[i * 4] = 255 * (r[0][i] * 0.45 + r[1][i] * 0.28 + r[2][i] * 0.17 + r[3][i] * 0.1);
    img.data[i * 4 + 1] = 255 * (g[0][i] * 0.45 + g[1][i] * 0.28 + g[2][i] * 0.17 + g[3][i] * 0.1);
    img.data[i * 4 + 2] = 255 * r[3][i];
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  noise = new THREE.CanvasTexture(c);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  return noise;
}

const lin = (hex) => new THREE.Color(hex); // three converts hex (sRGB) to linear working space

/** Multiplier that brings photo `key` to the mean colour `target` (hex or THREE.Color), clamped. */
export function tintFor(key, target) {
  const c = target instanceof THREE.Color ? target : lin(target), m = MEAN[key];
  const k = [c.r / m[0], c.g / m[1], c.b / m[2]];
  // keep the photo's own hue variation: limit how far channels may be pushed apart
  const mx = Math.max(...k);
  return new THREE.Vector3(...k.map((v) => Math.max(v, mx * 0.12)));
}

/** Average of a palette of sRGB hex colours, in linear space. */
export function paletteMean(list) {
  const c = new THREE.Color(0, 0, 0), t = new THREE.Color();
  for (const h of list) c.add(t.set(h));
  return c.multiplyScalar(1 / list.length);
}

const VERT_DECL = /* glsl */ `
varying vec3 vSW;
varying vec3 vSN;`;
const VERT_BODY = /* glsl */ `
{
  vec4 sw = vec4(transformed, 1.0);
  vec3 sn = objectNormal;
  #ifdef USE_INSTANCING
    sw = instanceMatrix * sw;
    sn = mat3(instanceMatrix) * sn;
  #endif
  sw = modelMatrix * sw;
  vSW = sw.xyz;
  vSN = normalize(mat3(modelMatrix) * sn);
}`;

const FRAG_DECL = /* glsl */ `
uniform sampler2D tSCol;
uniform sampler2D tSNrm;
uniform sampler2D tSArm;
uniform sampler2D tSNoise;
uniform vec3 uSTint;
uniform vec2 uSRough;
uniform float uSTile;
uniform float uSNormal;
uniform float uSMacro;
uniform float uSAo;
uniform float uSBays;
uniform float uNight;
uniform float uWet;
uniform float uPuddle;
varying vec3 vSW;
varying vec3 vSN;
float sMask = 1.0;
float sGlass = 0.0;
float sPud = 0.0;
vec2 sUV;
vec4 sArm;
mat3 sCot(vec3 N, vec3 p, vec2 uv) {
  vec3 dp1 = dFdx(p), dp2 = dFdy(p);
  vec2 duv1 = dFdx(uv), duv2 = dFdy(uv);
  vec3 dp2perp = cross(dp2, N), dp1perp = cross(N, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
  float im = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
  return mat3(T * im, B * im, N);
}
float sHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}`;

// after map_fragment: albedo
const FRAG_ALBEDO = /* glsl */ `
{
  vec3 an = abs(vSN);
  if (an.y > 0.6) sUV = vSW.xz * vec2(1.0, -1.0);
  else {
    vec2 t = normalize(vec2(-vSN.z, vSN.x) + 1e-5);
    sUV = vec2(dot(vSW.xz, t), vSW.y);
  }
  sUV /= uSTile;
  vec4 sC = texture2D(tSCol, sUV);
  #ifdef S_LITE
    // medium facades: no roughness/AO map or second noise octave (walls are seen at a distance)
    sArm = vec4(1.0, 0.8, 0.0, 1.0);
    vec4 sNz = texture2D(tSNoise, vSW.xz * 0.019);
    vec4 sNz2 = sNz;
  #else
    sArm = texture2D(tSArm, sUV);
    vec4 sNz = texture2D(tSNoise, vSW.xz * 0.019);
    vec4 sNz2 = texture2D(tSNoise, vSW.xz * 0.0047 + 0.37);
  #endif
  float macro = mix(1.0, (0.78 + 0.44 * sNz.r) * (0.86 + 0.28 * sNz2.g), uSMacro);
  #ifdef S_FACADE
    vec4 sB = texture2D(bumpMap, vBumpMapUv);
    sMask = sB.g;
    // glass: deep openings in the height map; a blurrier read keeps ivy speckle out of it
    #ifdef S_LITE
      sGlass = (1.0 - smoothstep(0.15, 0.2, sB.r)) * (1.0 - sMask);
    #else
      sGlass = (1.0 - smoothstep(0.15, 0.2, texture2D(bumpMap, vBumpMapUv, 1.5).r)) * (1.0 - sMask);
    #endif
    // rising damp and splash: walls darken in the bottom half metre
    float damp = mix(0.78, 1.0, smoothstep(0.05, 0.9, vSW.y));
    #ifdef S_DETAIL_WALL
      diffuseColor.rgb *= mix(vec3(1.0), sC.rgb * uSTint * macro * damp, sMask);
    #else
      diffuseColor.rgb = mix(diffuseColor.rgb, sC.rgb * uSTint * sB.b * macro * damp, sMask);
    #endif
  #elif defined(S_DETAIL)
    diffuseColor.rgb *= sC.rgb * uSTint * macro;
  #else
    diffuseColor.rgb *= sC.rgb * uSTint * macro;
  #endif
  diffuseColor.rgb *= mix(1.0, sArm.r, uSAo * sMask);
  #ifdef S_GROUND
    // puddles collect in the low spots of the noise; wet ground goes dark
    sPud = smoothstep(0.58, 0.66, sNz.r * 0.65 + sNz2.g * 0.35 + sNz.b * 0.08) * uPuddle;
    diffuseColor.rgb *= mix(1.0, 0.55, uWet);
    diffuseColor.rgb *= mix(1.0, 0.7, sPud);
  #else
    diffuseColor.rgb *= mix(1.0, 0.8, uWet * sMask);
  #endif
}`;

const FRAG_ROUGH = /* glsl */ `
{
  float sR = mix(uSRough.x, uSRough.y, sArm.g);
  roughnessFactor = mix(roughnessFactor, sR, sMask);
  #ifdef S_FACADE
    roughnessFactor = mix(roughnessFactor, 0.07, sGlass);
  #endif
  #ifdef S_GROUND
    roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.3 + 0.06, uWet);
    roughnessFactor = mix(roughnessFactor, 0.025, sPud);
  #else
    roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.6, uWet * sMask);
  #endif
}`;

const FRAG_NORMAL = /* glsl */ `
{
  vec3 sNm = texture2D(tSNrm, sUV).xyz * 2.0 - 1.0;
  sNm.xy *= uSNormal * sMask * (1.0 - sPud);
  normal = normalize(sCot(normal, -vViewPosition, sUV) * sNm);
}`;

// lit windows at night: one random choice per window (bay, storey, wall plane)
const FRAG_EMIT = /* glsl */ `
#ifdef S_WINDOWS
if (sGlass > 0.5 && uNight > 0.02) {
  vec2 cell = floor(vMapUv * vec2(uSBays, 1.0));
  float wallId = floor(dot(vSW.xz, normalize(vSN.xz + 1e-5)) * 0.5 + 0.5);
  float h = sHash(vec3(cell, wallId));
  float on = step(h, 0.36) * smoothstep(0.35 + h, 0.75 + h, uNight + 0.25);
  // warm tube-light and bulb colours, a few cool screens. A room seen through glass: brighter
  // towards the ceiling lights, curtains or blinds drawn across some, a mullion's shadow.
  vec3 wc = mix(vec3(1.0, 0.6, 0.28), vec3(0.65, 0.8, 1.0), step(0.78, fract(h * 7.13)));
  vec2 f = fract(vMapUv * vec2(uSBays, 1.0));
  float room = 0.25 + 0.75 * smoothstep(0.25, 0.85, f.y);
  float kind = fract(h * 13.1);
  float drape = kind < 0.35 ? 0.55 + 0.45 * abs(sin(f.x * 40.0 + h * 9.0)) : kind < 0.55 ? 0.6 + 0.4 * step(0.5, fract(f.y * 14.0)) : 1.0;
  float inner = (0.5 + 0.5 * fract(h * 31.7)) * room * drape;
  totalEmissiveRadiance += wc * on * inner * 0.7;
}
#endif`;

/**
 * Patch a MeshStandardMaterial with a photo texture laid on in world space.
 * @param {THREE.MeshStandardMaterial} m
 * @param {string} key a texture in public/textures (see TILE)
 * @param {object} o mode ('replace' | 'detail' | 'facade'), tile (m), tint (hex/Color target mean or
 *   Vector3 multiplier), rough ([min, max] mapped from the photo's roughness), normal (strength),
 *   macro (0..1 large-scale variation), ao (0..1), ground (wet puddles), windows + bays (facade),
 *   detailWall (facade: plaster keeps its painted colour, the photo adds grain)
 */
export function worldPBR(m, key, o = {}) {
  if (!realTextures()) return m;
  const s = pbrSet(key);
  const mode = o.mode || 'replace';
  if (mode === 'replace') { m.map = null; m.bumpMap = null; }
  if (mode === 'detail') m.bumpMap = null;
  let tint = o.tint;
  if (mode === 'detail' || o.detailWall) tint = new THREE.Vector3(...MEAN[key].map((v) => 1 / v));
  else if (!(tint instanceof THREE.Vector3)) tint = tint ? tintFor(key, tint) : new THREE.Vector3(1, 1, 1);
  if (o.tintMul) tint.multiplyScalar(o.tintMul);
  const local = {
    tSCol: { value: s.col }, tSNrm: { value: s.nrm }, tSArm: { value: s.arm }, tSNoise: { value: noiseTexture() },
    uSTint: { value: tint }, uSRough: { value: new THREE.Vector2(...(o.rough || [0.55, 1.0])) },
    uSTile: { value: o.tile || TILE[key] }, uSNormal: { value: o.normal ?? 1 }, uSMacro: { value: o.macro ?? 0.5 },
    uSAo: { value: o.ao ?? 0.6 }, uSBays: { value: o.bays || 1 },
  };
  const defs = [];
  if (mode === 'facade') defs.push('S_FACADE');
  if (mode === 'detail') defs.push('S_DETAIL');
  if (o.detailWall) defs.push('S_DETAIL_WALL');
  if (o.ground) defs.push('S_GROUND');
  if (o.windows && mode === 'facade') defs.push('S_WINDOWS');
  if (mode === 'facade' && tier() === 'medium') defs.push('S_LITE');
  m.userData.surface = { key, local };
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    Object.assign(sh.uniforms, local, SHARED);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\n${VERT_BODY}`);
    sh.fragmentShader = defs.map((d) => `#define ${d}\n`).join('') + sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_DECL}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${FRAG_ALBEDO}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${FRAG_ROUGH}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAG_NORMAL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FRAG_EMIT}`);
  };
  const ck = `surf:${defs.join(',')}`;
  const prevKey = m.customProgramCacheKey?.bind(m);
  m.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|${ck}`;
  m.needsUpdate = true;
  return m;
}

/** Slow, wind-ruffled ripples on still water (the drain): two scrolling noise octaves perturb the normal. */
export function waterRipples(m) {
  if (!realTextures()) return m;
  const local = { tSNoise: { value: noiseTexture() } };
  m.roughness = 0.08;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, local, { uTime: SHARED.uTime });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\n${VERT_BODY}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tSNoise;\nuniform float uTime;\nvarying vec3 vSW;\nvarying vec3 vSN;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec2 a = texture2D(tSNoise, vSW.xz * 0.11 + vec2(uTime * 0.013, uTime * 0.007)).rg;
        vec2 b = texture2D(tSNoise, vSW.xz * 0.37 - vec2(uTime * 0.021, -uTime * 0.017)).rg;
        vec2 d = (a - 0.5) * 0.35 + (b - 0.5) * 0.2;
        normal = normalize(normal + (viewMatrix * vec4(d.x, 0.0, d.y, 0.0)).xyz);
      }`);
  };
  m.customProgramCacheKey = () => 'water-ripples';
  m.needsUpdate = true;
  return m;
}
