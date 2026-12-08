// Colour grading: one full-screen pass after the scene, for the sunny GTA V afternoon look.
//
// The scene renders into an MSAA half-float target (linear HDR, no tone mapping), then a single
// pass does tone mapping (Khronos PBR Neutral, which keeps saturation, unlike ACES), the sRGB
// transfer and the grade: warm white balance, saturation, an S-shaped contrast curve, cool
// shadows / warm highlights, a slight vignette. On 'high' the same pass adds a cheap bloom read
// from the target's mip chain (no extra passes, just a few texture taps). 'low' gets no pass at all:
// the renderer tone-maps straight to the screen.
//
// It hooks renderer.render: a render of the main scene to the screen goes through the grade, any
// other render (portraits, render targets, the quad itself) passes straight through. So nothing
// else in the game needs to know about it.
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
uniform vec3 uBalance;     // white balance multiplier (display space)
uniform float uSat;        // saturation, 1 = unchanged
uniform float uContrast;   // 0..1 blend towards a smoothstep S-curve
uniform float uVignette;   // darkening at the corners
uniform vec3 uShadowTint;  // added to the shadows (cool)
uniform vec3 uHighTint;    // multiplied into the highlights (warm)
uniform float uBloom;      // bloom strength (high only)
uniform vec2 uAspect;
in vec2 vUv;
out vec4 fragColor;
#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>
void main() {
  vec3 c = texture(tDiffuse, vUv).rgb;
#ifdef BLOOM
  // bright-pass on two blurry mip levels of the scene: the sun's glow, sunlit white walls, lamps,
  // headlights. The threshold sits above the ordinary sky so crowns do not get a blue halo.
  vec3 b = textureLod(tDiffuse, vUv, 4.0).rgb * 0.6 + textureLod(tDiffuse, vUv, 6.0).rgb * 0.4;
  float bl = dot(b, vec3(0.2126, 0.7152, 0.0722));
  c += vec3(1.0, 0.93, 0.8) * max(bl - 1.6, 0.0) * uBloom; // warm glare, not the sky's blue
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
  vec2 d = (vUv - 0.5) * uAspect;
  c *= 1.0 - uVignette * smoothstep(0.25, 0.95, dot(d, d) * 2.0);
  fragColor = vec4(c, 1.0);
}`;

// day and night grades; set() blends them by atmosphere.night
const DAY = { balance: [1.03, 1.0, 0.955], sat: 1.12, contrast: 0.28, vignette: 0.22, shadow: [-0.004, 0.0, 0.018], high: [1.03, 1.0, 0.95] };
// night lifts the blacks to navy so the sky and shadows read as moonlit, not void
const NIGHT = { balance: [0.92, 0.98, 1.1], sat: 1.05, contrast: 0.12, vignette: 0.3, shadow: [0.025, 0.05, 0.12], high: [1.0, 1.0, 1.0] };

/** Cheap grade for medium quality: saturation, a touch of contrast and warmth, and a vignette. */
function cssGrade(canvas) {
  canvas.style.filter = 'saturate(1.14) contrast(1.06) sepia(0.06) brightness(1.03)';
  const v = document.createElement('div');
  v.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:1;background:radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0) 55%, rgba(20,10,0,0.28) 100%)';
  canvas.parentElement ? canvas.parentElement.appendChild(v) : document.body.appendChild(v);
}

export class Post {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {'low'|'medium'|'high'} quality
   */
  constructor(renderer, quality) {
    this.renderer = renderer;
    // Only 'high' pays for the full-screen shader pass (10-20 ms on a laptop GPU at medium).
    // 'medium' gets the same warm, saturated grade from CSS filters on the canvas plus a vignette
    // overlay: the browser compositor applies them almost for free.
    this.enabled = quality === 'high';
    if (quality === 'medium') cssGrade(renderer.domElement);
    if (!this.enabled) return;
    const bloom = quality === 'high';
    this.rt = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: 4, // the canvas itself is created without MSAA when the grade is on (main.js)
      depthBuffer: true,
      generateMipmaps: bloom,
      minFilter: bloom ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
    });
    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      defines: { NEUTRAL_TONE_MAPPING: '', SRGB_TRANSFER: '', ...(bloom ? { BLOOM: '' } : {}) },
      uniforms: {
        tDiffuse: { value: this.rt.texture },
        toneMappingExposure: { value: 1 },
        uBalance: { value: new THREE.Vector3() },
        uSat: { value: 1 },
        uContrast: { value: 0 },
        uVignette: { value: 0 },
        uShadowTint: { value: new THREE.Vector3() },
        uHighTint: { value: new THREE.Vector3(1, 1, 1) },
        uBloom: { value: 0.35 },
        uAspect: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
    this.size = new THREE.Vector2();
    this.night = -1;
  }

  /** Blend the grade between day and night (0..1). */
  setNight(n) {
    if (!this.enabled || Math.abs(n - this.night) < 0.01) return;
    this.night = n;
    const u = this.material.uniforms, mix = (a, b) => a + (b - a) * n;
    u.uBalance.value.set(...DAY.balance.map((v, i) => mix(v, NIGHT.balance[i])));
    u.uShadowTint.value.set(...DAY.shadow.map((v, i) => mix(v, NIGHT.shadow[i])));
    u.uHighTint.value.set(...DAY.high.map((v, i) => mix(v, NIGHT.high[i])));
    u.uSat.value = mix(DAY.sat, NIGHT.sat);
    u.uContrast.value = mix(DAY.contrast, NIGHT.contrast);
    u.uVignette.value = mix(DAY.vignette, NIGHT.vignette);
  }

  /** Route renders of `scene` to the screen through the grade. `night()` returns 0..1. */
  install(scene, night = () => 0) {
    if (!this.enabled) return;
    const r = this.renderer, raw = r.render.bind(r);
    let busy = false;
    r.render = (s, cam) => {
      if (busy || !this.enabled || s !== scene || r.getRenderTarget() !== null) return raw(s, cam);
      busy = true;
      // count the scene and the pass as one frame in renderer.info
      const autoReset = r.info.autoReset;
      if (autoReset) r.info.reset();
      r.info.autoReset = false;
      r.getDrawingBufferSize(this.size);
      if (this.size.x !== this.rt.width || this.size.y !== this.rt.height) {
        this.rt.setSize(this.size.x, this.size.y);
        this.material.uniforms.uAspect.value.set(this.size.x / this.size.y, 1).normalize().multiplyScalar(Math.SQRT2);
      }
      this.setNight(night());
      this.material.uniforms.toneMappingExposure.value = r.toneMappingExposure;
      r.setRenderTarget(this.rt);
      raw(s, cam);
      r.setRenderTarget(null);
      this.quad.render(r);
      r.info.autoReset = autoReset;
      busy = false;
    };
  }
}
