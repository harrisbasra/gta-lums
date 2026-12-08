// Sky, sun and haze over Lahore, with a time of day you can change.
// The sun position uses the real solar geometry for LUMS (31.47 N), so shadows fall the right way.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

const LAT = (31.47 * Math.PI) / 180;
const MOON = new THREE.Vector3(0.35, 0.75, 0.45).normalize();

/** Sun direction for a local solar hour (0-24) and day of year. Returns a unit vector (x east, y up, z south). */
export function sunDirection(hour, day = 340) {
  const decl = ((-23.44 * Math.PI) / 180) * Math.cos(((2 * Math.PI) / 365) * (day + 10));
  const ha = ((hour - 12) * 15 * Math.PI) / 180;
  const alt = Math.asin(Math.sin(LAT) * Math.sin(decl) + Math.cos(LAT) * Math.cos(decl) * Math.cos(ha));
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(LAT) - Math.tan(decl) * Math.cos(LAT)); // from south, west positive
  // azimuth measured from south towards west: x east = -sin(az), z south = cos(az)
  return new THREE.Vector3(-Math.sin(az) * Math.cos(alt), Math.sin(alt), Math.cos(az) * Math.cos(alt));
}

export class Atmosphere {
  constructor(scene, renderer, quality = { shadowMap: 2048, fog: 0.0062, draw: 330, shadow: 90 }) {
    this.quality = quality;
    this.scene = scene;
    this.renderer = renderer;
    this.sky = new Sky();
    // the dome follows the camera and stays inside the far plane (the shader only uses direction)
    this.sky.scale.setScalar(quality.draw);
    scene.add(this.sky);
    const u = this.sky.material.uniforms;
    // a clear winter afternoon: deep blue overhead, a light haze only near the horizon
    u.turbidity.value = 3.2;
    u.rayleigh.value = 1.5;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.82;

    this.sun = new THREE.DirectionalLight(0xfff1dc, 3.2);
    this.sun.castShadow = quality.shadowMap > 0;
    this.sun.shadow.mapSize.set(quality.shadowMap || 1024, quality.shadowMap || 1024);
    const s = this.sun.shadow.camera;
    const half = Math.max(40, quality.shadow * 0.7);
    s.left = s.bottom = -half;
    s.right = s.top = half;
    s.near = 10;
    s.far = 700;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    scene.add(this.sun, this.sun.target);

    // sky fill from above, warm bounce off the lawns and brick from below
    this.hemi = new THREE.HemisphereLight(0xb3d1ff, 0xa58a68, 1.1);
    scene.add(this.hemi);
    // pale blue aerial haze (the colour of the sky at the horizon), thick enough that the world has
    // faded out by the draw distance (densities per quality in src/core/chunks.js)
    scene.fog = new THREE.FogExp2(0xc6d6e6, quality.fog);
    this.hour = 12.5; // early afternoon in December: the sun as high as it gets (~36 degrees), warm light
    this.focus = new THREE.Vector3();
    this.set(this.hour);
  }

  set(hour) {
    this.hour = ((hour % 24) + 24) % 24;
    const d = sunDirection(this.hour);
    this.dir = d;
    this.sky.material.uniforms.sunPosition.value.copy(d);
    const elev = Math.max(d.y, -0.2);
    const day = THREE.MathUtils.smoothstep(elev, -0.08, 0.15);
    const golden = 1 - THREE.MathUtils.smoothstep(elev, 0.02, 0.45);
    // by night the same light becomes moonlight: cool, dim, from high in the south-east,
    // with a brighter ambient floor (city glow over Lahore) so streets stay readable, as in GTA
    const night = 1 - day;
    this.moon = night > 0.5;
    this.sun.intensity = this.moon ? 0.8 * night : 3.6 * day;
    if (this.moon) this.sun.color.set(0xa4bcff);
    else this.sun.color.setHSL(0.1 - golden * 0.04, 0.75 + golden * 0.2, 0.9 - golden * 0.16);
    // moonlit nights stay blue and readable: a strong cool ambient (city glow over Lahore)
    this.hemi.intensity = this.moon ? 1.15 : 0.75 + 0.5 * day;
    this.hemi.color.setHSL(0.6, 0.4 + 0.3 * night, 0.42 + 0.36 * day);
    this.hemi.groundColor.setHSL(0.09 - 0.03 * night, 0.3, 0.12 + 0.3 * day);
    const fogDay = new THREE.Color(0xc6d6e6), fogGold = new THREE.Color(0xe8c49a), fogNight = new THREE.Color(0x1d2840);
    const fog = fogDay.clone().lerp(fogGold, golden * day).lerp(fogNight, 1 - day);
    this.scene.fog.color.copy(fog);
    this.renderer.toneMappingExposure = 1.05 + 0.1 * night;
    this.night = 1 - day;
    this.update(this.focus);
  }

  /** Keep the shadow frustum centred on what the camera looks at. */
  update(focus, camera) {
    this.focus.copy(focus);
    if (camera) this.sky.position.copy(camera.position);
    const d = this.moon ? MOON : this.dir.y > 0.05 ? this.dir : new THREE.Vector3(0.3, 0.05, 0.2).normalize();
    // snap to shadow texels to stop shimmering
    const texel = (this.sun.shadow.camera.right * 2) / this.sun.shadow.mapSize.x;
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(fx, 0, fz);
    this.sun.position.set(fx + d.x * 350, d.y * 350, fz + d.z * 350);
    this.sun.target.updateMatrixWorld();
  }

  clock() {
    const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}
