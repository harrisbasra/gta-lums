// Post-processing after the scene, by quality:
//  - low: none; the renderer tone-maps straight to the screen.
//  - medium: a CSS grade on the canvas (saturation, contrast, warmth) and a vignette overlay; the
//    browser compositor applies them almost for free.
//  - high: the scene renders into an MSAA half-float target (linear HDR), then one full-screen pass
//    does bloom (a few taps of the target's mip chain), tone mapping (Khronos PBR Neutral, which keeps
//    saturation, unlike ACES), the sRGB transfer and the grade: warm white balance, saturation, an
//    S-curve, cool shadows / warm highlights, a slight vignette.
//  - ultra: high plus screen-space ambient occlusion (from the depth buffer alone, at half resolution,
//    so the scene is not drawn twice), a wider bloom, a filmic split-tone grade, a touch of chromatic
//    aberration at the edges and film grain.
//
// It hooks renderer.render: a render of the main scene to the screen goes through the chain, any
// other render (portraits, render targets, the quad itself, PMREM bakes) passes straight through.
// So nothing else in the game needs to know about it.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VERT = /* glsl */ `
in vec3 position;
in vec2 uv;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tDiffuse;
uniform sampler2D tAO;
uniform vec3 uBalance;     // white balance multiplier (display space)
uniform float uSat;        // saturation, 1 = unchanged
uniform float uContrast;   // 0..1 blend towards a smoothstep S-curve
uniform float uVignette;   // darkening at the corners
uniform vec3 uShadowTint;  // added to the shadows (cool)
uniform vec3 uHighTint;    // multiplied into the highlights (warm)
uniform float uBloom;      // bloom strength
uniform float uThreshold;  // bloom threshold (lower at night, so lamps and windows glow)
uniform float uAOAmount;
uniform float uCA;         // chromatic aberration at the corners (uv units)
uniform float uTime;
uniform vec2 uAspect;
in vec2 vUv;
out vec4 fragColor;
#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 dc = vUv - 0.5;
#ifdef CA
  float r2 = dot(dc, dc);
  vec3 c = vec3(texture(tDiffuse, vUv - dc * uCA * r2).r, texture(tDiffuse, vUv).g, texture(tDiffuse, vUv + dc * uCA * r2).b);
#else
  vec3 c = texture(tDiffuse, vUv).rgb;
#endif
#ifdef AO
  c *= mix(1.0, texture(tAO, vUv).r, uAOAmount);
#endif
#ifdef BLOOM
  // bright-pass on blurry mip levels of the scene: the sun's glow, sunlit white walls, lamps,
  // headlights, lit windows. Soft knee so it fades in rather than switching on.
  #ifdef WIDE_BLOOM
  vec3 b = textureLod(tDiffuse, vUv, 3.0).rgb * 0.35 + textureLod(tDiffuse, vUv, 5.0).rgb * 0.4 + textureLod(tDiffuse, vUv, 7.0).rgb * 0.25;
  #else
  vec3 b = textureLod(tDiffuse, vUv, 4.0).rgb * 0.6 + textureLod(tDiffuse, vUv, 6.0).rgb * 0.4;
  #endif
  float bl = dot(b, vec3(0.2126, 0.7152, 0.0722));
  float k = max(bl - uThreshold, 0.0);
  k = k * k / (k + 0.5);
  k = k / (1.0 + k * 0.35); // tame fireflies (the sun glinting off chrome) so they glow, not blob
  c += b / max(bl, 1e-4) * k * uBloom;
#endif
  c = NeutralToneMapping(c);
  c = sRGBTransferOETF(vec4(c, 1.0)).rgb;
  // grade in display space
  c *= uBalance;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSat);
  c = clamp(c, 0.0, 1.0);
  c = mix(c, c * c * (3.0 - 2.0 * c), uContrast);
  float lc = clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
  c += uShadowTint * (1.0 - lc) * (1.0 - lc);
  c *= mix(vec3(1.0), uHighTint, lc * lc);
  vec2 d = dc * uAspect;
  c *= 1.0 - uVignette * smoothstep(0.25, 0.95, dot(d, d) * 2.0);
#ifdef GRAIN
  c += (hash(vUv * 1000.0 + fract(uTime) * 61.0) - 0.5) * 0.018;
#endif
  fragColor = vec4(c, 1.0);
}`;

// Ambient occlusion from depth only (Alchemy-style), at half resolution.
const AO_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tDepth;
uniform mat4 uProjInv;
uniform mat4 uProj;
uniform vec2 uTexel;
uniform float uRadius;
uniform float uIntensity;
in vec2 vUv;
out vec4 fragColor;
vec3 viewPos(vec2 uv) {
  float d = texture(tDepth, uv).r;
  vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  float d0 = texture(tDepth, vUv).r;
  if (d0 >= 0.99999) { fragColor = vec4(1.0); return; }
  vec3 p = viewPos(vUv);
  // normal from the nearer of the neighbouring depths on each axis (crisp at silhouettes)
  vec3 px1 = viewPos(vUv + vec2(uTexel.x, 0.0)), px0 = viewPos(vUv - vec2(uTexel.x, 0.0));
  vec3 py1 = viewPos(vUv + vec2(0.0, uTexel.y)), py0 = viewPos(vUv - vec2(0.0, uTexel.y));
  vec3 dx = abs(px1.z - p.z) < abs(p.z - px0.z) ? px1 - p : p - px0;
  vec3 dy = abs(py1.z - p.z) < abs(p.z - py0.z) ? py1 - p : p - py0;
  vec3 n = normalize(cross(dx, dy));
  float dist = -p.z;
  float rUv = uRadius * uProj[1][1] / dist * 0.5;
  rUv = min(rUv, 0.08);
  float ao = 0.0;
  float a0 = hash(gl_FragCoord.xy) * 6.2831853;
  const int N = 12;
  for (int i = 0; i < N; i++) {
    float t = (float(i) + 0.5) / float(N);
    float ang = a0 + float(i) * 2.399963;
    vec2 o = vec2(cos(ang), sin(ang)) * rUv * t;
    vec3 v = viewPos(vUv + o) - p;
    float vv = dot(v, v);
    float fall = max(0.0, 1.0 - vv / (uRadius * uRadius * 1.5));
    ao += max(0.0, dot(v, n) - 0.01 * dist) / (vv + 0.02) * fall;
  }
  ao = clamp(1.0 - uIntensity * ao / float(N), 0.0, 1.0);
  // fade out with distance: far geometry gets its occlusion from fog
  ao = mix(ao, 1.0, smoothstep(60.0, 140.0, dist));
  fragColor = vec4(ao, dist, 0.0, 1.0);
}`;

// depth-aware 3x3 blur of the half-resolution AO
const BLUR_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tAO;
uniform vec2 uTexel;
in vec2 vUv;
out vec4 fragColor;
void main() {
  vec2 c = texture(tAO, vUv).rg;
  float sum = 0.0, w = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
    vec2 s = texture(tAO, vUv + vec2(float(x), float(y)) * uTexel * 1.5).rg;
    float k = 1.0 / (1.0 + abs(s.g - c.g) * 4.0 / max(c.g, 1.0) * 10.0);
    sum += s.r * k;
    w += k;
  }
  fragColor = vec4(sum / w, c.g, 0.0, 1.0);
}`;

// day and night grades; set() blends them by atmosphere.night
const DAY = { balance: [1.03, 1.0, 0.955], sat: 1.12, contrast: 0.28, vignette: 0.22, shadow: [-0.004, 0.0, 0.018], high: [1.03, 1.0, 0.95] };
// night lifts the blacks to navy so the sky and shadows read as moonlit, not void
const NIGHT = { balance: [0.96, 0.99, 1.05], sat: 1.05, contrast: 0.14, vignette: 0.3, shadow: [0.015, 0.03, 0.07], high: [1.04, 1.0, 0.94] };
// ultra: a filmic split tone (teal shadows, warm highlights) with more contrast, GTA V style
const DAY_ULTRA = { balance: [1.03, 1.0, 0.95], sat: 1.1, contrast: 0.36, vignette: 0.26, shadow: [-0.012, 0.012, 0.03], high: [1.05, 1.0, 0.92] };
const NIGHT_ULTRA = { balance: [0.96, 0.99, 1.05], sat: 1.08, contrast: 0.22, vignette: 0.34, shadow: [0.012, 0.028, 0.07], high: [1.06, 0.99, 0.92] };

/** Cheap grade for medium quality: saturation, a touch of contrast and warmth, and a vignette. */
function cssGrade(canvas) {
  canvas.style.filter = 'saturate(1.14) contrast(1.06) sepia(0.06) brightness(1.03)';
  const v = document.createElement('div');
  v.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:1;background:radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0) 55%, rgba(20,10,0,0.28) 100%)';
  canvas.parentElement ? canvas.parentElement.appendChild(v) : document.body.appendChild(v);
}

const raw = (frag, uniforms, defines = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, defines, uniforms, vertexShader: VERT, fragmentShader: frag, depthTest: false, depthWrite: false });

export class Post {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {'low'|'medium'|'high'|'ultra'} quality
   */
  constructor(renderer, quality) {
    this.renderer = renderer;
    this.quality = quality;
    // Only high and ultra pay for full-screen passes (10-20 ms on a laptop GPU at medium).
    this.enabled = quality === 'high' || quality === 'ultra';
    if (quality === 'medium') cssGrade(renderer.domElement);
    if (!this.enabled) return;
    const ultra = quality === 'ultra';
    this.ultra = ultra;
    this.rt = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: 4, // the canvas itself is created without MSAA when the chain is on (main.js)
      depthBuffer: true,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      ...(ultra ? { depthTexture: new THREE.DepthTexture(1, 1) } : {}),
    });
    const defines = { NEUTRAL_TONE_MAPPING: '', SRGB_TRANSFER: '', BLOOM: '' };
    if (ultra) Object.assign(defines, { AO: '', WIDE_BLOOM: '', CA: '', GRAIN: '' });
    this.material = raw(FRAG, {
      tDiffuse: { value: this.rt.texture },
      tAO: { value: null },
      toneMappingExposure: { value: 1 },
      uBalance: { value: new THREE.Vector3() },
      uSat: { value: 1 },
      uContrast: { value: 0 },
      uVignette: { value: 0 },
      uShadowTint: { value: new THREE.Vector3() },
      uHighTint: { value: new THREE.Vector3(1, 1, 1) },
      uBloom: { value: ultra ? 0.5 : 0.35 },
      uThreshold: { value: 1.6 },
      uAOAmount: { value: 0.85 },
      uCA: { value: 0.012 },
      uTime: { value: 0 },
      uAspect: { value: new THREE.Vector2(1, 1) },
    }, defines);
    this.quad = new FullScreenQuad(this.material);
    if (ultra) {
      const half = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
      this.aoRT = new THREE.WebGLRenderTarget(1, 1, half);
      this.blurRT = new THREE.WebGLRenderTarget(1, 1, half);
      this.aoMat = raw(AO_FRAG, {
        tDepth: { value: this.rt.depthTexture }, uProjInv: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() },
        uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1.2 }, uIntensity: { value: 1.6 },
      });
      this.blurMat = raw(BLUR_FRAG, { tAO: { value: this.aoRT.texture }, uTexel: { value: new THREE.Vector2() } });
      this.aoQuad = new FullScreenQuad(this.aoMat);
      this.blurQuad = new FullScreenQuad(this.blurMat);
      this.material.uniforms.tAO.value = this.blurRT.texture;
    }
    this.size = new THREE.Vector2();
    this.night = -1;
    this.t0 = performance.now();
  }

  /** Blend the grade between day and night (0..1). */
  setNight(n) {
    if (!this.enabled || Math.abs(n - this.night) < 0.01) return;
    this.night = n;
    const D = this.ultra ? DAY_ULTRA : DAY, N = this.ultra ? NIGHT_ULTRA : NIGHT;
    const u = this.material.uniforms, mix = (a, b) => a + (b - a) * n;
    u.uBalance.value.set(...D.balance.map((v, i) => mix(v, N.balance[i])));
    u.uShadowTint.value.set(...D.shadow.map((v, i) => mix(v, N.shadow[i])));
    u.uHighTint.value.set(...D.high.map((v, i) => mix(v, N.high[i])));
    u.uSat.value = mix(D.sat, N.sat);
    u.uContrast.value = mix(D.contrast, N.contrast);
    u.uVignette.value = mix(D.vignette, N.vignette);
    // lamps, windows and headlights bloom at night; by day only the sun and glare do
    u.uThreshold.value = mix(1.6, 0.75, n);
  }

  /** Route renders of `scene` to the screen through the chain. `night()` returns 0..1. */
  install(scene, night = () => 0) {
    if (!this.enabled) return;
    const r = this.renderer, rawRender = r.render.bind(r);
    let busy = false;
    r.render = (s, cam) => {
      if (busy || !this.enabled || s !== scene || r.getRenderTarget() !== null) return rawRender(s, cam);
      busy = true;
      // count the scene and the passes as one frame in renderer.info
      const autoReset = r.info.autoReset;
      if (autoReset) r.info.reset();
      r.info.autoReset = false;
      r.getDrawingBufferSize(this.size);
      if (this.size.x !== this.rt.width || this.size.y !== this.rt.height) {
        this.rt.setSize(this.size.x, this.size.y);
        if (this.aoRT) {
          const w = Math.max(1, this.size.x >> 1), h = Math.max(1, this.size.y >> 1);
          this.aoRT.setSize(w, h);
          this.blurRT.setSize(w, h);
          this.aoMat.uniforms.uTexel.value.set(1 / w, 1 / h);
          this.blurMat.uniforms.uTexel.value.set(1 / w, 1 / h);
        }
        this.material.uniforms.uAspect.value.set(this.size.x / this.size.y, 1).normalize().multiplyScalar(Math.SQRT2);
      }
      this.setNight(night());
      const u = this.material.uniforms;
      u.toneMappingExposure.value = r.toneMappingExposure;
      u.uTime.value = (performance.now() - this.t0) / 1000;
      r.setRenderTarget(this.rt);
      rawRender(s, cam);
      if (this.aoRT) {
        this.aoMat.uniforms.uProj.value.copy(cam.projectionMatrix);
        this.aoMat.uniforms.uProjInv.value.copy(cam.projectionMatrixInverse);
        r.setRenderTarget(this.aoRT);
        this.aoQuad.render(r);
        r.setRenderTarget(this.blurRT);
        this.blurQuad.render(r);
      }
      r.setRenderTarget(null);
      this.quad.render(r);
      r.info.autoReset = autoReset;
      busy = false;
    };
  }
}
