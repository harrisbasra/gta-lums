// Sky, sun and haze over Lahore, with a time of day you can change.
// The sun position uses the real solar geometry for LUMS (31.47 N), so shadows fall the right way.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

const LAT = (31.47 * Math.PI) / 180;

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
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.sky = new Sky();
    this.sky.scale.setScalar(20000);
    scene.add(this.sky);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 9; // Lahore haze
    u.rayleigh.value = 1.6;
    u.mieCoefficient.value = 0.008;
    u.mieDirectionalG.value = 0.85;

    this.sun = new THREE.DirectionalLight(0xfff1dc, 3.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -110;
    s.right = s.top = 110;
    s.near = 10;
    s.far = 700;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    scene.add(this.sun, this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xbfd4e6, 0x6b5a45, 1.1);
    scene.add(this.hemi);
    scene.fog = new THREE.FogExp2(0xc9c3b4, 0.0016);
    this.hour = 14; // early afternoon in December: low warm sun, long shadows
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
    this.sun.intensity = 3.4 * day;
    this.sun.color.setHSL(0.09 - golden * 0.04, 0.5 + golden * 0.4, 0.92 - golden * 0.2);
    this.hemi.intensity = 0.25 + 0.95 * day;
    this.hemi.color.setHSL(0.58, 0.35, 0.55 + 0.25 * day);
    const fogDay = new THREE.Color(0xcdc6b4), fogGold = new THREE.Color(0xd9b48c), fogNight = new THREE.Color(0x1a1e28);
    const fog = fogDay.clone().lerp(fogGold, golden * day).lerp(fogNight, 1 - day);
    this.scene.fog.color.copy(fog);
    this.renderer.toneMappingExposure = 0.55 + 0.45 * day;
    this.night = 1 - day;
    this.update(this.focus);
  }

  /** Keep the shadow frustum centred on what the camera looks at. */
  update(focus) {
    this.focus.copy(focus);
    const d = this.dir.y > 0.05 ? this.dir : new THREE.Vector3(0.3, 0.05, 0.2).normalize();
    // snap to shadow texels to stop shimmering
    const texel = 220 / 4096;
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
