// Sky, sun, weather and the passing of the day over Lahore.
//
// The sky is photographed: CC0 HDRI skies from Poly Haven (public/hdri, see its LICENSE.md), one for
// each stage of the day (day, late afternoon, sunset, dusk, night) plus one per bad-weather kind
// (winter smog, rain). The shader blends the two stages either side of the current sun elevation,
// turns each photo so its sun glow sits behind the real sun, and warps its elevation so the glow is
// at the real height too. The sun itself is drawn and lit from the real solar geometry for LUMS
// (31.47 N), so shadows fall the right way. A procedural Lahore skyline sits on the horizon, with
// lights at night.
//
// The fog takes its colour from the photographed horizon in the direction you look, so the world
// fades into the sky behind it (orange towards a sunset, blue away from it). On high and ultra the
// sky is also baked into a PMREM environment map for reflections and image-based light.
//
// The clock runs: one game day lasts 48 real minutes at time scale 1 (settings.timeScale). Weather
// (clear, smog, rain) changes on its own every 8-20 minutes unless settings.weather pins it; rain
// wets the ground (src/world/surface.js) and draws rain streaks round the camera.
import * as THREE from 'three';
import { SHARED, tier } from './surface.js';

const LAT = (31.47 * Math.PI) / 180;
const MOON = new THREE.Vector3(0.35, 0.75, 0.45).normalize();
// real minutes per game day at time scale 1
export const DAY_MINUTES = 48;

/** Sun direction for a local solar hour (0-24) and day of year. Returns a unit vector (x east, y up, z south). */
export function sunDirection(hour, day = 340, out = new THREE.Vector3()) {
  const decl = ((-23.44 * Math.PI) / 180) * Math.cos(((2 * Math.PI) / 365) * (day + 10));
  const ha = ((hour - 12) * 15 * Math.PI) / 180;
  const alt = Math.asin(Math.sin(LAT) * Math.sin(decl) + Math.cos(LAT) * Math.cos(decl) * Math.cos(ha));
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(LAT) - Math.tan(decl) * Math.cos(LAT)); // from south, west positive
  // azimuth measured from south towards west: x east = -sin(az), z south = cos(az)
  return out.set(-Math.sin(az) * Math.cos(alt), Math.sin(alt), Math.cos(az) * Math.cos(alt));
}

// stages of the day by sun elevation (degrees); the sky blends the two either side
const STAGES = [['night', -14], ['dusk', -5], ['sunset', 2], ['late', 13], ['day', 28]];
// brightness of each photographed sky (mean of 15-45 degrees up, linear) once on screen; tuned by eye
const TARGET = { day: 0.62, late: 0.55, sunset: 0.4, dusk: 0.14, night: 0.035, smog: 0.5, overcast: 0.3 };
const WEATHER_SKY = { smog: 'smog', rain: 'overcast' };
// a fixed turn for the night photo: its city glow towards central Lahore, north-west of LUMS
const NIGHT_GLOW_AZ = Math.atan2(-0.7, -0.7);

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // on the far plane
}`;

const SKY_FRAG = /* glsl */ `
uniform sampler2D tA;
uniform sampler2D tB;
uniform sampler2D tW;
uniform vec3 uRot;    // u offset of A, B, W
uniform vec3 uGain;   // brightness of A, B, W
uniform vec3 uPhotoEl; // photographed sun elevation (radians) of A, B, W; <= 0: none
uniform float uMix;   // A -> B
uniform float uWMix;  // -> weather sky
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uMoonDir;
uniform float uMoon;
uniform vec3 uFogCol;
uniform float uHaze;  // how far up the horizon fog reaches
uniform float uNightK;
uniform float uCity;  // skyline strength
varying vec3 vDir;
#include <common>
#define SKY_HALF_PI 1.5707963

float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

vec3 photo(sampler2D t, vec3 d, float rot, float photoEl) {
  float el = asin(clamp(d.y, 0.0, 1.0));
  float sunEl = asin(clamp(uSunDir.y, -1.0, 1.0));
  if (photoEl > 0.0 && sunEl > 0.02) {
    // warp elevations so the photo's sun glow lands at the real sun's height
    float k = clamp(photoEl / sunEl, 0.5, 2.0), s = photoEl / k;
    el = el < s ? el * k : photoEl + (el - s) * (SKY_HALF_PI - photoEl) / max(SKY_HALF_PI - s, 1e-3);
  }
  float az = atan(d.x, d.z) / PI2;
  vec2 uv = vec2(fract(az + rot), clamp(el / SKY_HALF_PI, 0.002, 0.998));
  return textureLod(t, uv, 0.0).rgb;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 du = vec3(d.x, max(d.y, 0.0), d.z);
  vec3 c = mix(photo(tA, du, uRot.x, uPhotoEl.x) * uGain.x, photo(tB, du, uRot.y, uPhotoEl.y) * uGain.y, uMix);
  if (uWMix > 0.0) c = mix(c, photo(tW, du, uRot.z, uPhotoEl.z) * uGain.z, uWMix);
  // the real sun: a hot disc with a tight glare (the photo keeps its own wide glow)
  float cs = dot(d, uSunDir);
  float above = smoothstep(-0.01, 0.01, d.y);
  float disc = smoothstep(0.99996, 0.99999, cs);
  c += uSunCol * (disc * 60.0 + pow(max(cs, 0.0), 1200.0) * 6.0 + pow(max(cs, 0.0), 90.0) * 0.25) * above * (1.0 - 0.85 * uWMix);
  // the moon
  float cm = dot(d, uMoonDir);
  c += vec3(0.9, 0.93, 1.0) * uMoon * (smoothstep(0.99992, 0.99996, cm) * 3.0 + pow(max(cm, 0.0), 300.0) * 0.08);
  // Lahore on the horizon: blocks of houses, plazas and the odd minaret, ~1 km off, lit at night
  float az = atan(d.x, d.z);
  float x = az * 160.0;
  float id = floor(x);
  float bh = 0.0025 + 0.0095 * h1(id) * h1(id * 1.3 + 7.0);
  bh *= 0.55 + 0.9 * (0.5 + 0.5 * sin(az * 5.0 + 1.3) * sin(az * 11.0));
  float fx = fract(x);
  if (h1(id * 3.7 + 1.0) > 0.975 && abs(fx - 0.5) < 0.12) bh = 0.028; // minaret
  float el = d.y;
  float aa = fwidth(el) * 1.5;
  float city = (1.0 - smoothstep(bh - aa, bh + aa, el)) * step(-0.02, el) * uCity;
  vec3 cityCol = uFogCol * mix(0.82, 0.55, uNightK);
  // lit windows: a sparse grid of warm dots below the roofline
  vec2 g = vec2(x * 4.0, el * 1400.0);
  float lit = step(h1(dot(floor(g), vec2(1.0, 157.0))), 0.08) * step(0.25, fract(g.x)) * step(0.3, fract(g.y)) * step(el, bh - 0.0008);
  cityCol += vec3(1.0, 0.7, 0.42) * lit * uNightK * 1.6;
  c = mix(c, cityCol, city);
  // aerial haze: the horizon melts into the fog colour; below it, all fog
  float haze = 1.0 - smoothstep(0.0, uHaze, d.y);
  c = mix(c, uFogCol, haze * (1.0 - city * 0.5));
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const RAIN_VERT = /* glsl */ `
attribute vec4 seed;
uniform vec3 uCam;
uniform float uTime;
uniform vec3 uBox;
uniform vec2 uWind;
varying float vA;
void main() {
  vec3 p = seed.xyz * uBox;
  float fall = 9.0 + seed.w * 3.0; // m/s, light rain
  p.y = mod(p.y - uTime * fall, uBox.y);
  p.xz = mod(p.xz - uCam.xz - uWind * p.y * 0.08, uBox.xz) + uCam.xz - uBox.xz * 0.5;
  p.y += uCam.y - uBox.y * 0.45;
  // streak: the second vertex trails along the motion (motion blur at ~1/30 s)
  float tail = mod(float(gl_VertexID), 2.0);
  p += tail * vec3(uWind.x * 0.04, 0.32 + seed.w * 0.12, uWind.y * 0.04);
  vA = 1.0 - smoothstep(uBox.x * 0.25, uBox.x * 0.5, distance(p.xz, uCam.xz));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const RAIN_FRAG = /* glsl */ `
uniform vec3 uCol;
uniform float uAmount;
varying float vA;
void main() {
  gl_FragColor = vec4(uCol, 0.32 * vA * uAmount);
}`;

const POOL_FRAG = /* glsl */ `
uniform float uNight;
uniform vec3 uCol;
varying vec2 vUv;
varying float vK;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float f = pow(max(1.0 - r, 0.0), 2.0);
  gl_FragColor = vec4(uCol * f * uNight * vK, 1.0);
}`;
const POOL_VERT = /* glsl */ `
attribute float strength;
varying vec2 vUv;
varying float vK;
void main() {
  vUv = uv;
  vK = strength;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;

const lerp = THREE.MathUtils.lerp, smooth = THREE.MathUtils.smoothstep, clamp = THREE.MathUtils.clamp;

export class Atmosphere {
  constructor(scene, renderer, quality = { shadowMap: 2048, fog: 0.0062, draw: 330, shadow: 90 }) {
    this.quality = quality;
    this.scene = scene;
    this.renderer = renderer;
    this.tier = tier();
    this.hi = this.tier === 'high' || this.tier === 'ultra';

    // --- photographed sky
    this.skies = {};
    this.meta = null;
    const blank = new THREE.DataTexture(new Uint8Array([90, 120, 170, 255]), 1, 1);
    blank.needsUpdate = true;
    this.uniforms = {
      tA: { value: blank }, tB: { value: blank }, tW: { value: blank },
      uRot: { value: new THREE.Vector3() }, uGain: { value: new THREE.Vector3(1, 1, 1) }, uPhotoEl: { value: new THREE.Vector3() },
      uMix: { value: 0 }, uWMix: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 0.95, 0.85) },
      uMoonDir: { value: MOON.clone() }, uMoon: { value: 0 },
      uFogCol: { value: new THREE.Color(0.75, 0.82, 0.9) }, uHaze: { value: 0.06 }, uNightK: { value: 0 }, uCity: { value: 1 },
    };
    const skyMat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), skyMat);
    this.sky.scale.setScalar(quality.draw);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);
    this.loadSkies();

    // --- sun and fill
    this.sun = new THREE.DirectionalLight(0xfff1dc, 3.2);
    this.sun.castShadow = quality.shadowMap > 0;
    this.sun.shadow.mapSize.set(quality.shadowMap || 1024, quality.shadowMap || 1024);
    const s = this.sun.shadow.camera;
    this.shadowHalf = Math.max(40, quality.shadow * 0.7);
    s.left = s.bottom = -this.shadowHalf;
    s.right = s.top = this.shadowHalf;
    s.near = 10;
    s.far = 700;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    if (this.tier === 'ultra') this.sun.shadow.radius = 2;
    scene.add(this.sun, this.sun.target);
    // sky fill from above, warm bounce off the lawns and brick from below
    this.hemi = new THREE.HemisphereLight(0xb3d1ff, 0xa58a68, 1.1);
    scene.add(this.hemi);
    scene.fog = new THREE.FogExp2(0xc6d6e6, quality.fog);

    // --- environment map for reflections (high, ultra)
    if (this.hi) {
      this.pmrem = new THREE.PMREMGenerator(renderer);
      this.envScene = new THREE.Scene();
      this.envSky = new THREE.Mesh(this.sky.geometry, skyMat);
      this.envSky.frustumCulled = false;
      this.envScene.add(this.envSky);
      this.envAt = -1e9;
      this.envKey = '';
    }

    // --- state
    this.hour = 12.5; // early afternoon in December: the sun as high as it gets (~36 degrees), warm light
    this.dir = new THREE.Vector3();
    this.focus = new THREE.Vector3();
    this.timeScale = 1;
    this.weatherMode = 'auto';
    this.weather = 'clear';
    this.smog = 0; this.rain = 0; // current amounts 0..1
    this.wet = 0; this.puddle = 0;
    this.nextWeatherAt = 60 * (10 + Math.random() * 8);
    this.elapsed = 0;
    this.lastNow = performance.now();
    this.lastSet = 0;
    this.night = 0;
    this.day = 1;
    this._c = [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()];
    this._v = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this.set(this.hour);
  }

  /** Load the sky photos (1k on low/medium, 2k above) and their horizon colours for the fog. */
  async loadSkies() {
    const base = `${import.meta.env.BASE_URL}hdri/`;
    try {
      this.meta = await (await fetch(`${base}skies.json`)).json();
    } catch {
      return; // no skies: the flat fallback colour stays
    }
    const size = this.hi ? 2 : 1;
    const loader = new THREE.TextureLoader();
    await Promise.all(Object.keys(this.meta).map((name) => new Promise((res) => {
      loader.load(`${base}${name}-${size}k.jpg`, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.wrapS = THREE.RepeatWrapping;
        t.wrapT = THREE.ClampToEdgeWrapping;
        t.generateMipmaps = false;
        t.minFilter = THREE.LinearFilter;
        const m = this.meta[name];
        const mid = m.mid;
        m.gain = TARGET[name] / Math.max(1e-4, 0.2126 * mid[0] + 0.7152 * mid[1] + 0.0722 * mid[2]);
        m.bins = horizonBins(t.image);
        this.skies[name] = t;
        res();
      }, undefined, () => res());
    })));
    this.lastSet = 0;
    this.set(this.hour);
  }

  /** Wire up what the sky lights at night: lamp heads and the pools under them (world.js data). */
  attach(world, settings) {
    this.world = world;
    if (settings) {
      this.settings = settings;
      this.timeScale = Number.isFinite(settings.timeScale) ? settings.timeScale : 1;
      this.weatherMode = settings.weather || 'auto';
      if (this.weatherMode !== 'auto') this.setWeather(this.weatherMode, true);
    }
    this.buildPools(world);
    this.buildRain();
    this.set(this.hour);
  }

  /** Warm pools of light on the paving under each street lamp and bollard: one instanced draw. */
  buildPools(world) {
    const lamps = world.lamps || [], bollards = world.props?.bollards || [];
    const n = lamps.length + bollards.length;
    if (!n) return;
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    const strength = new Float32Array(n);
    const mat = new THREE.ShaderMaterial({
      // sodium-white LED heads: warm light added on the paving (cheap stand-in for real lights)
      uniforms: { uNight: SHARED.uNight, uCol: { value: new THREE.Color(1.0, 0.68, 0.36).multiplyScalar(this.hi ? 0.7 : 0.45) } },
      vertexShader: POOL_VERT, fragmentShader: POOL_FRAG,
      transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -12, polygonOffsetUnits: -12,
    });
    const im = new THREE.InstancedMesh(g, mat, n);
    const m4 = new THREE.Matrix4();
    let i = 0;
    for (const l of lamps) {
      // the head hangs ~0.95 m out over the path (props.js): centre the pool there; 5 m pole, ~14 m pool
      const hx = l.x - Math.sin(l.heading) * 0.95, hz = l.z - Math.cos(l.heading) * 0.95;
      m4.makeScale(14, 1, 14).setPosition(hx, 0.135, hz);
      im.setMatrixAt(i, m4);
      strength[i++] = 1;
    }
    for (const b of bollards) {
      m4.makeScale(3.2, 1, 3.2).setPosition(b.x, 0.135, b.z);
      im.setMatrixAt(i, m4);
      strength[i++] = 0.55;
    }
    g.setAttribute('strength', new THREE.InstancedBufferAttribute(strength, 1));
    im.renderOrder = 2;
    im.name = 'lamp-pools';
    im.frustumCulled = false; // one draw for the campus; culling cells would only add draws
    im.visible = false;
    this.pools = im;
    this.scene.add(im);
  }

  /** Rain streaks in a box that wraps round the camera, animated on the GPU. */
  buildRain() {
    const n = { low: 0, medium: 2500, high: 7000, ultra: 14000 }[this.tier] ?? 2500;
    if (!n) return;
    const seed = new Float32Array(n * 2 * 4);
    for (let i = 0; i < n; i++) {
      const a = [Math.random(), Math.random(), Math.random(), Math.random()];
      seed.set(a, i * 8);
      seed.set(a, i * 8 + 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
    this.rainU = {
      uCam: { value: new THREE.Vector3() }, uTime: SHARED.uTime, uBox: { value: new THREE.Vector3(36, 22, 36) },
      uWind: { value: new THREE.Vector2(1.2, 0.6) }, uCol: { value: new THREE.Color(0.7, 0.75, 0.8) }, uAmount: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.rainU, vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, transparent: true, depthWrite: false, fog: false });
    this.rainMesh = new THREE.LineSegments(g, mat);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;
    this.rainMesh.renderOrder = 5;
    this.scene.add(this.rainMesh);
  }

  /** 'clear' | 'smog' | 'rain' | 'auto'. instant skips the blend (and soaks or dries the ground). */
  setWeather(name, instant = false) {
    if (name === 'auto') { this.weatherMode = 'auto'; return; }
    if (!['clear', 'smog', 'rain'].includes(name)) return;
    this.weather = name;
    if (instant) {
      this.smog = name === 'smog' ? 1 : 0;
      this.rain = name === 'rain' ? 1 : 0;
      this.wet = this.puddle = this.rain;
      this.lastSet = 0;
      this.set(this.hour);
    }
  }

  /** Clock speed: 1 = one game day per 48 real minutes, 0 = stopped. */
  setTimeScale(k) { this.timeScale = Math.max(0, +k || 0); }

  set(hour) {
    this.hour = ((hour % 24) + 24) % 24;
    const d = sunDirection(this.hour, 340, this.dir);
    const u = this.uniforms;
    u.uSunDir.value.copy(d);
    const elevDeg = THREE.MathUtils.radToDeg(Math.asin(clamp(d.y, -1, 1)));
    const elev = Math.max(d.y, -0.2);
    const day = smooth(elev, -0.08, 0.15);
    const golden = 1 - smooth(elev, 0.02, 0.45);
    const night = 1 - day;
    this.day = day;
    this.night = night;
    this.moon = night > 0.5;
    const smog = this.smog, rain = this.rain, bad = Math.max(smog, rain);

    // --- sky stages
    let a = 0;
    while (a < STAGES.length - 2 && elevDeg > STAGES[a + 1][1]) a++;
    const [nA, eA] = STAGES[a], [nB, eB] = STAGES[a + 1];
    const t = clamp((elevDeg - eA) / (eB - eA), 0, 1);
    const wName = WEATHER_SKY[rain >= smog ? 'rain' : 'smog'];
    const sunAz = Math.atan2(d.x, d.z) / (Math.PI * 2);
    const rotFor = (name) => {
      const m = this.meta?.[name];
      if (!m) return 0;
      if (name === 'night') return m.sunU - NIGHT_GLOW_AZ / (Math.PI * 2);
      return m.sunU - sunAz;
    };
    const elFor = (name) => (this.meta?.[name]?.sunEl ? THREE.MathUtils.degToRad(this.meta[name].sunEl) : 0);
    if (this.skies[nA]) {
      u.tA.value = this.skies[nA]; u.tB.value = this.skies[nB]; u.tW.value = this.skies[wName] || this.skies[nB];
      u.uRot.value.set(rotFor(nA), rotFor(nB), rotFor(wName));
      u.uPhotoEl.value.set(elFor(nA), elFor(nB), elFor(wName));
      const wg = (this.meta[wName]?.gain || 1) * Math.max(day, 0.03);
      u.uGain.value.set(this.meta[nA].gain, this.meta[nB].gain, wg);
    }
    u.uMix.value = t;
    u.uWMix.value = bad * (0.25 + 0.75 * day);
    this.stage = { nA, nB, t, wName };

    // --- sun and moon light
    const sunK = (1 - 0.45 * smog) * (1 - 0.72 * rain);
    this.sun.intensity = this.moon ? 0.55 * night * (1 - 0.6 * bad) : 3.6 * day * sunK;
    if (this.moon) this.sun.color.set(0xb4c6ee);
    else this.sun.color.setHSL(0.1 - golden * 0.04 + 0.01 * smog, 0.75 + golden * 0.2 - 0.25 * rain, 0.9 - golden * 0.16);
    this.sun.shadow.intensity = 1 - 0.55 * rain - 0.25 * smog;
    u.uSunCol.value.copy(this.sun.color).multiplyScalar(day * (1 - 0.6 * smog));
    u.uMoon.value = smooth(night, 0.6, 1) * (1 - bad);
    u.uNightK.value = smooth(night, 0.3, 1);

    // --- ambient: sky above, bounce below; on high and ultra the environment map carries most of it
    const amb = this._c[0];
    if (this.meta?.[nA]) {
      const zA = this.meta[nA].mean, zB = this.meta[nB].mean;
      amb.setRGB(lerp(zA[0] * this.meta[nA].gain, zB[0] * this.meta[nB].gain, t), lerp(zA[1] * this.meta[nA].gain, zB[1] * this.meta[nB].gain, t), lerp(zA[2] * this.meta[nA].gain, zB[2] * this.meta[nB].gain, t));
      const lum = Math.max(1e-4, amb.r * 0.2126 + amb.g * 0.7152 + amb.b * 0.0722);
      amb.multiplyScalar(1 / lum); // keep the hue, set the strength below
    } else amb.setHSL(0.6, 0.45, 0.65);
    const grey = this._c[1].setRGB(1, 1, 1);
    // the eye adapts: skylight in shade reads a soft blue, not the saturated zenith colour
    amb.lerp(grey, 0.35 + bad * 0.45);
    this.hemi.color.copy(amb).multiplyScalar(0.62);
    if (this.moon) this.hemi.color.lerp(this._c[1].setHSL(0.61, 0.32, 0.46), 0.6);
    // bounce off the brick and dust: warmer when the sun is low
    this.hemi.groundColor.setHSL(0.085 - 0.03 * night, 0.3 + 0.15 * golden * day - 0.15 * bad, 0.12 + 0.3 * day);
    // moonlit nights stay blue and readable: a strong cool ambient (city glow over Lahore), as in GTA
    let hemiI = this.moon ? 0.85 : 0.75 + 0.5 * day + 0.6 * rain * day;
    if (this.envMap) hemiI *= 0.35;
    this.hemi.intensity = hemiI;
    this.scene.environmentIntensity = (0.25 + 0.75 * day) * (1 + 0.3 * rain) * (1 - 0.35 * golden * day);

    // --- fog: density by weather, colour set per frame from the horizon (updateFog)
    const Q = this.quality;
    if (!window.__lums?.wide) this.scene.fog.density = Q.fog * (1 + 1.7 * smog + 0.7 * rain);
    u.uHaze.value = 0.05 + 0.12 * smog + 0.08 * rain;
    this.renderer.toneMappingExposure = 1.0 + 0.12 * night + 0.1 * rain;

    SHARED.uSunDirW.value.copy(this.moon ? MOON : d);
    SHARED.uSunCol.value.copy(this.sun.color).multiplyScalar(this.sun.intensity);
    SHARED.uNight.value = smooth(night, 0.2, 0.9);
    SHARED.uWet.value = this.wet;
    SHARED.uPuddle.value = this.puddle;
    if (this.world?.lampGlowMat) this.world.lampGlowMat.emissiveIntensity = SHARED.uNight.value * 3.5;
    if (this.pools) this.pools.visible = SHARED.uNight.value > 0.02;
    this.updateFog();
    this.update(this.focus);
  }

  /** Fog colour = the photographed horizon in the direction the camera faces (blended like the sky). */
  updateFog(camera) {
    const u = this.uniforms, st = this.stage, fog = this.scene.fog.color;
    const day = this.day, night = this.night;
    if (camera) camera.getWorldDirection(this._fwd);
    const az = Math.atan2(this._fwd.x, this._fwd.z) / (Math.PI * 2);
    const binOf = (name, rot, gain, out) => {
      const m = this.meta?.[name];
      if (!m?.bins) return out.setRGB(0.6, 0.7, 0.8).multiplyScalar(gain);
      const b = m.bins, n = b.length / 3, f = (((az + rot) % 1) + 1) % 1 * n, i0 = Math.floor(f) % n, i1 = (i0 + 1) % n, k = f - Math.floor(f);
      return out.setRGB(lerp(b[i0 * 3], b[i1 * 3], k), lerp(b[i0 * 3 + 1], b[i1 * 3 + 1], k), lerp(b[i0 * 3 + 2], b[i1 * 3 + 2], k)).multiplyScalar(gain);
    };
    if (st && this.meta?.[st.nA]) {
      const g = u.uGain.value, r = u.uRot.value;
      const cA = binOf(st.nA, r.x, g.x, this._c[2]), cB = binOf(st.nB, r.y, g.y, this._c[3]);
      cA.lerp(cB, st.t);
      if (u.uWMix.value > 0) cA.lerp(binOf(st.wName, r.z, g.z, this._c[3]), u.uWMix.value);
      // a touch lighter and greyer than the horizon itself: aerial haze is scattered light
      fog.copy(cA).multiplyScalar(0.92);
    } else fog.setRGB(0.6, 0.7, 0.8).multiplyScalar(0.3 + 0.7 * day);
    // smog is brown-grey (Lahore winter), rain grey
    if (this.smog > 0) fog.lerp(this._c[2].setRGB(0.62, 0.58, 0.5).multiplyScalar(0.25 + 0.75 * day), this.smog * 0.55);
    if (night > 0.5) fog.lerp(this._c[2].setRGB(0.035, 0.045, 0.075), smooth(night, 0.5, 1) * 0.5);
    u.uFogCol.value.copy(fog);
  }

  /** Per frame: run the clock and the weather, keep the shadow frustum on the action, refresh reflections. */
  update(focus, camera) {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastNow) / 1000);
    this.lastNow = now;
    this.focus.copy(focus);
    if (camera) {
      this.elapsed += dt;
      SHARED.uTime.value = this.elapsed;
      this.sky.position.copy(camera.position);
      this.tick(dt, camera);
    }
    const d = this.moon ? MOON : this.dir.y > 0.05 ? this.dir : this._v.set(0.3, 0.05, 0.2).normalize();
    // centre the shadow map a little ahead of the camera, where it is looked at
    let cx = focus.x, cz = focus.z;
    if (camera) { cx += this._fwd.x * this.shadowHalf * 0.3; cz += this._fwd.z * this.shadowHalf * 0.3; }
    // snap to shadow texels to stop shimmering
    const texel = (this.sun.shadow.camera.right * 2) / this.sun.shadow.mapSize.x;
    const fx = Math.round(cx / texel) * texel, fz = Math.round(cz / texel) * texel;
    this.sun.target.position.set(fx, 0, fz);
    this.sun.position.set(fx + d.x * 350, d.y * 350, fz + d.z * 350);
    this.sun.target.updateMatrixWorld();
  }

  tick(dt, camera) {
    const g = window.__lums;
    const playing = g && (g.state === 'play' || g.state === 'wheel');
    let dirty = false;
    if (playing && this.timeScale > 0) {
      this.hour = (this.hour + (dt * this.timeScale * 24) / (DAY_MINUTES * 60)) % 24;
      dirty = true;
    }
    // weather: pick the next spell now and then, blend towards it, soak or dry the ground
    if (playing && this.weatherMode === 'auto') {
      this.nextWeatherAt -= dt;
      if (this.nextWeatherAt <= 0) {
        const r = Math.random();
        // Lahore in winter: mostly clear or smoggy, a little rain (a guess at the mix, not data)
        this.weather = r < 0.55 ? 'clear' : r < 0.88 ? 'smog' : 'rain';
        this.nextWeatherAt = 60 * (8 + Math.random() * 12);
      }
    }
    const k = Math.min(1, dt / 25);
    const ts = this.weather === 'smog' ? 1 : 0, tr = this.weather === 'rain' ? 1 : 0;
    if (Math.abs(this.smog - ts) > 1e-3 || Math.abs(this.rain - tr) > 1e-3) {
      this.smog += (ts - this.smog) * k;
      this.rain += (tr - this.rain) * k;
      dirty = true;
    }
    const wetTarget = this.rain > 0.3 ? 1 : 0;
    const wk = wetTarget > this.wet ? dt / 70 : dt / 300; // soaks in a minute, dries in five
    if (this.wet !== wetTarget) { this.wet = clamp(this.wet + Math.sign(wetTarget - this.wet) * wk, 0, 1); dirty = true; }
    const pt = this.wet > 0.6 && this.rain > 0.3 ? 1 : this.wet > 0.6 ? this.puddle : 0;
    if (this.puddle !== pt) { this.puddle = clamp(this.puddle + Math.sign(pt - this.puddle) * dt / 120, 0, 1); dirty = true; }
    const now = this.elapsed;
    if (dirty && now - this.lastSet > 0.25) { this.lastSet = now; this.set(this.hour); }
    this.updateFog(camera);
    // rain streaks
    if (this.rainMesh) {
      const on = this.rain > 0.03;
      this.rainMesh.visible = on;
      if (on) {
        this.rainU.uCam.value.copy(camera.position);
        this.rainU.uAmount.value = this.rain;
        this.rainU.uCol.value.copy(this.hemi.color).multiplyScalar(0.9 * this.hemi.intensity + 0.3).lerp(this.scene.fog.color, 0.3);
      }
    }
    this.world?.grass?.update(camera);
    if (this.pmrem) this.refreshEnv();
  }

  /** Re-bake the reflection map when the sky has changed enough (at most every 2 s). */
  refreshEnv() {
    if (!this.meta || !this.skies.day) return;
    const key = `${this.hour.toFixed(1)}|${this.smog.toFixed(1)}|${this.rain.toFixed(1)}`;
    if (key === this.envKey || this.elapsed - this.envAt < 2) return;
    this.envKey = key;
    this.envAt = this.elapsed;
    const u = this.uniforms, haze = u.uHaze.value, city = u.uCity.value;
    u.uCity.value = 0; // no skyline in reflections
    const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 10, { size: this.tier === 'ultra' ? 256 : 128 });
    u.uHaze.value = haze;
    u.uCity.value = city;
    const old = this.envRT;
    this.envRT = rt;
    this.envMap = rt.texture;
    this.scene.environment = rt.texture;
    old?.dispose();
    if (!old) this.set(this.hour); // first bake: drop the hemisphere fill to its env share
  }

  clock() {
    const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}

/** Average colour of the bottom (horizon) rows of a sky photo in 32 azimuth bins, linear. */
function horizonBins(img, n = 32) {
  const w = 256, h = 64;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const rows = 3; // ~4 degrees above the horizon
  const data = ctx.getImageData(0, h - rows, w, rows).data;
  const out = new Float32Array(n * 3), cnt = new Float32Array(n);
  const toLin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  for (let y = 0; y < rows; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, b = Math.floor((x / w) * n);
    out[b * 3] += toLin(data[i]); out[b * 3 + 1] += toLin(data[i + 1]); out[b * 3 + 2] += toLin(data[i + 2]);
    cnt[b]++;
  }
  for (let b = 0; b < n; b++) for (let k = 0; k < 3; k++) out[b * 3 + k] /= cnt[b] || 1;
  return out;
}
