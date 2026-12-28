// Grass blades on the lawns round the camera (high and ultra only).
//
// One instanced draw: a fixed set of blades in a square around the camera whose positions wrap
// (like the rain), so each blade keeps its place in the world as you move and the field never pops.
// A lawn mask (the OSM lawns and pitches minus roads, paths and buildings, rasterised once at
// 0.5 m) decides where blades may grow; they shrink away towards the edge of the square. Campus
// lawns are mown, so the blades are short tufts (10-25 cm) that give the lawn depth up close.
import * as THREE from 'three';
import { flatToRing } from '../core/geom.js';
import { roadWidth } from './ground.js';
import { SHARED } from './surface.js';

const RES = 0.5; // metres per mask pixel

function lawnMask(data) {
  const ring = flatToRing(data.campus);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  x0 -= 20; z0 -= 20; x1 += 20; z1 += 20;
  const W = Math.ceil((x1 - x0) / RES), H = Math.ceil((z1 - z0) / RES);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const path = (flat) => {
    const r = flatToRing(flat);
    ctx.moveTo((r[0][0] - x0) / RES, (r[0][1] - z0) / RES);
    for (let i = 1; i < r.length; i++) ctx.lineTo((r[i][0] - x0) / RES, (r[i][1] - z0) / RES);
    ctx.closePath();
  };
  ctx.fillStyle = '#fff';
  for (const a of data.areas) {
    if (!a.campus) continue;
    const court = a.kind === 'pitch' && (/tennis|basketball|volleyball|badminton|futsal/.test(a.sport || '') || a.surface === 'acrylic' || a.surface === 'hard');
    if (!['grass', 'wood', 'pitch'].includes(a.kind) || court) continue;
    ctx.beginPath();
    path(a.outer);
    for (const h of a.holes || []) path(h);
    ctx.fill('evenodd');
  }
  // keep off roads, paths and the cricket square
  ctx.strokeStyle = '#000';
  ctx.lineCap = 'round';
  for (const r of data.roads) {
    const pts = flatToRing(r.pts);
    ctx.lineWidth = (roadWidth(r) + 0.8) / RES;
    ctx.beginPath();
    ctx.moveTo((pts[0][0] - x0) / RES, (pts[0][1] - z0) / RES);
    for (let i = 1; i < pts.length; i++) ctx.lineTo((pts[i][0] - x0) / RES, (pts[i][1] - z0) / RES);
    ctx.stroke();
  }
  ctx.fillStyle = '#000';
  for (const b of data.buildings) {
    if (!b.campus) continue;
    ctx.beginPath();
    path(b.outer);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  return { tex: t, origin: new THREE.Vector2(x0, z0), size: new THREE.Vector2(W * RES, H * RES) };
}

/** Build the grass (or null below high). Call grass.update(camera) every frame. */
export function buildGrass(data, scene, quality) {
  if (quality !== 'high' && quality !== 'ultra') return null;
  const count = quality === 'ultra' ? 70000 : 32000;
  const R = quality === 'ultra' ? 20 : 14; // half-size of the square, metres
  const mask = lawnMask(data);
  // one blade: a tapered, slightly curved strip of 2 segments (5 vertices)
  const base = new THREE.BufferGeometry();
  const w = 0.022;
  base.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, -w * 0.6, 0.5, 0.01, w * 0.6, 0.5, 0.01, 0, 1, 0.04], 3));
  base.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  base.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.attributes.position = base.attributes.position;
  g.attributes.normal = base.attributes.normal;
  const blade = new Float32Array(count * 4);
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) blade.set([rnd() * 2 * R, rnd() * 2 * R, rnd() * Math.PI * 2, 0.07 + rnd() * rnd() * 0.16], i * 4);
  g.setAttribute('aBlade', new THREE.InstancedBufferAttribute(blade, 4));
  g.instanceCount = count;

  const U = {
    tMask: { value: mask.tex }, uMaskOrigin: { value: mask.origin }, uMaskSize: { value: mask.size },
    uCam: { value: new THREE.Vector3() }, uR: { value: R }, uTime: SHARED.uTime,
  };
  // colour of the photo lawn (surface.js grass tint #5e7a2e), darker at the root
  const mat = new THREE.MeshStandardMaterial({ color: 0x55702a, roughness: 0.85, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aBlade;
uniform sampler2D tMask;
uniform vec2 uMaskOrigin;
uniform vec2 uMaskSize;
uniform vec3 uCam;
uniform float uR;
uniform float uTime;
varying float vTip;
varying float vShade;`)
      .replace('#include <begin_vertex>', `
vec2 wp = uCam.xz - uR + mod(aBlade.xy - uCam.xz + uR, 2.0 * uR);
vec2 muv = (wp - uMaskOrigin) / uMaskSize;
float lawn = (muv.x < 0.0 || muv.y < 0.0 || muv.x > 1.0 || muv.y > 1.0) ? 0.0 : texture2D(tMask, muv).r;
float d = distance(wp, uCam.xz);
float hgt = aBlade.w * step(0.5, lawn) * (1.0 - smoothstep(uR * 0.5, uR * 0.95, d));
float ca = cos(aBlade.z), sa = sin(aBlade.z);
vec3 p = position;
float bend = (0.6 + 0.4 * sin(uTime * 1.6 + wp.x * 0.35 + wp.y * 0.25)) * 0.35 * p.y * p.y;
p.z += bend;
vec3 transformed = vec3(wp.x + p.x * ca - p.z * sa, 0.045 + p.y * hgt, wp.y + p.x * sa + p.z * ca);
if (hgt <= 0.0) transformed = vec3(0.0, -50.0, 0.0);
vTip = p.y;
vShade = fract(sin(dot(aBlade.xy, vec2(12.9898, 78.233))) * 43758.5453);`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vTip;\nvarying float vShade;')
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb *= mix(0.4, 1.0, vTip) * (0.8 + 0.4 * vShade) * mix(vec3(1.0), vec3(1.12, 1.05, 0.7), step(0.85, vShade));`);
  };
  mat.customProgramCacheKey = () => 'grass-blades';
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'grass';
  mesh.userData.noChunk = true;
  scene.add(mesh);
  return {
    mesh,
    update(camera) { U.uCam.value.copy(camera.position); },
  };
}
