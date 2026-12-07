// Pooled GPU particles: one instanced quad per particle, billboarded in the vertex shader, or
// stretched along a world-space axis (sparks, tracers, debris streaks). Simulation is a flat
// struct-of-arrays on the CPU; nothing is allocated per frame. Two pools share one atlas:
// additive (fire, sparks, flashes) and alpha-blended (smoke, dust, blood).
import * as THREE from 'three';
import { canvas2d } from './util.js';

// atlas frames (4 x 2 grid of 128 px cells)
export const F = { GLOW: 0, SMOKE: 1, FLAME: 2, STREAK: 3, DUST: 4, CHUNK: 5, DROP: 6, RING: 7 };

let ATLAS = null;
/** Procedural particle atlas: soft glow, smoke puff, flame tongue, streak, dust, chip, droplet, ring. */
export function particleAtlas() {
  if (ATLAS) return ATLAS;
  const S = 128;
  const [c, g] = canvas2d(S * 4, S * 2);
  const cell = (i, fn) => {
    g.save();
    g.translate((i % 4) * S, Math.floor(i / 4) * S);
    g.beginPath();
    g.rect(0, 0, S, S);
    g.clip();
    fn(g, S);
    g.restore();
  };
  const radial = (x, y, r, stops) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    for (const [o, col] of stops) gr.addColorStop(o, col);
    return gr;
  };
  // 0: glow
  cell(0, (g, S) => {
    g.fillStyle = radial(S / 2, S / 2, S / 2, [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.75)'], [0.6, 'rgba(255,255,255,0.18)'], [1, 'rgba(255,255,255,0)']]);
    g.fillRect(0, 0, S, S);
  });
  // 1: smoke puff: overlapping soft blobs with value noise
  cell(1, (g, S) => {
    let seed = 7;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 26; i++) {
      const a = r() * Math.PI * 2, d = r() * S * 0.22;
      const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d, rad = S * (0.14 + r() * 0.16);
      const v = 200 + Math.floor(r() * 55);
      g.fillStyle = radial(x, y, rad, [[0, `rgba(${v},${v},${v},0.5)`], [1, `rgba(${v},${v},${v},0)`]]);
      g.fillRect(0, 0, S, S);
    }
  });
  // 2: flame tongue (bright core, ragged top)
  cell(2, (g, S) => {
    let seed = 3;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 18; i++) {
      const y = S * (0.35 + r() * 0.45), x = S / 2 + (r() - 0.5) * S * 0.3, rad = S * (0.12 + r() * 0.2) * (y / S);
      g.fillStyle = radial(x, y, rad * 1.6, [[0, 'rgba(255,255,255,0.9)'], [0.5, 'rgba(255,255,255,0.35)'], [1, 'rgba(255,255,255,0)']]);
      g.fillRect(0, 0, S, S);
    }
  });
  // 3: streak (soft across, tapering along) for sparks and tracers
  cell(3, (g, S) => {
    for (let y = 0; y < S; y++) {
      const along = Math.sin((y / S) * Math.PI) ** 0.6;
      const gr = g.createLinearGradient(0, 0, S, 0);
      gr.addColorStop(0, 'rgba(255,255,255,0)');
      gr.addColorStop(0.5, `rgba(255,255,255,${along})`);
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, y, S, 1);
    }
  });
  // 4: dust: grainy soft disc
  cell(4, (g, S) => {
    g.fillStyle = radial(S / 2, S / 2, S / 2, [[0, 'rgba(255,255,255,0.8)'], [0.7, 'rgba(255,255,255,0.25)'], [1, 'rgba(255,255,255,0)']]);
    g.fillRect(0, 0, S, S);
    const d = g.getImageData(0, 0, S, S);
    for (let i = 3; i < d.data.length; i += 4) d.data[i] *= 0.55 + Math.random() * 0.45;
    g.putImageData(d, 0, 0);
  });
  // 5: chip: hard-edged irregular polygon (brick/concrete chips, glass shards)
  cell(5, (g, S) => {
    g.fillStyle = '#fff';
    g.beginPath();
    const n = 7;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, rr = S * (0.28 + ((i * 37) % 11) / 55);
      g[i ? 'lineTo' : 'moveTo'](S / 2 + Math.cos(a) * rr, S / 2 + Math.sin(a) * rr);
    }
    g.fill();
  });
  // 6: droplet (blood, water)
  cell(6, (g, S) => {
    g.fillStyle = radial(S / 2, S / 2, S * 0.4, [[0, 'rgba(255,255,255,1)'], [0.7, 'rgba(255,255,255,0.9)'], [1, 'rgba(255,255,255,0)']]);
    g.fillRect(0, 0, S, S);
  });
  // 7: ring (shockwave)
  cell(7, (g, S) => {
    g.fillStyle = radial(S / 2, S / 2, S / 2, [[0, 'rgba(255,255,255,0)'], [0.7, 'rgba(255,255,255,0)'], [0.86, 'rgba(255,255,255,0.9)'], [1, 'rgba(255,255,255,0)']]);
    g.fillRect(0, 0, S, S);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  ATLAS = t;
  return t;
}

const VERT = /* glsl */ `
  attribute vec3 iPos;
  attribute vec3 iAxis;
  attribute vec4 iColor;
  attribute vec3 iData; // size, rotation, frame
  varying vec2 vUv;
  varying vec4 vColor;
  #include <fog_pars_vertex>
  void main() {
    vec2 corner = position.xy;
    vec4 mvPosition = modelViewMatrix * vec4(iPos, 1.0);
    float size = iData.x;
    if (dot(iAxis, iAxis) > 1e-8) {
      // stretched quad from iPos to iPos + iAxis, width = size, always facing the camera
      vec4 mv2 = modelViewMatrix * vec4(iPos + iAxis, 1.0);
      vec3 d = mv2.xyz - mvPosition.xyz;
      vec3 side = normalize(cross(d, mvPosition.xyz) + vec3(1e-6, 0.0, 0.0));
      mvPosition.xyz = mix(mvPosition.xyz, mv2.xyz, corner.y + 0.5) + side * corner.x * size;
    } else {
      float c = cos(iData.y), s = sin(iData.y);
      mvPosition.xy += vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y) * size;
    }
    gl_Position = projectionMatrix * mvPosition;
    float f = iData.z;
    vUv = (uv + vec2(mod(f, 4.0), 1.0 - floor(f / 4.0))) * vec2(0.25, 0.5);
    vColor = iColor;
    #include <fog_vertex>
  }
`;
const FRAG = /* glsl */ `
  uniform sampler2D map;
  uniform float light;
  uniform float additive;
  varying vec2 vUv;
  varying vec4 vColor;
  #include <fog_pars_fragment>
  void main() {
    vec4 t = texture2D(map, vUv);
    vec3 col = vColor.rgb * t.rgb * mix(light, 1.0, additive);
    float a = vColor.a * t.a;
    if (a < 0.004) discard;
    gl_FragColor = vec4(col, a);
    #include <fog_fragment>
    // additive particles fade into fog instead of turning fog-coloured
    #ifdef USE_FOG
      if (additive > 0.5) gl_FragColor.a *= 1.0 - fogFactor;
    #endif
    #include <colorspace_fragment>
  }
`;

/**
 * A fixed-capacity particle pool. spawn() writes into the struct-of-arrays; update() integrates
 * and compacts live particles into the instance buffers.
 */
export class ParticlePool {
  constructor(scene, { capacity = 1500, additive = false, renderOrder = 10 } = {}) {
    this.cap = capacity;
    this.n = 0;
    const A = (k) => new Float32Array(capacity * k);
    // simulation state
    this.p = A(3); this.v = A(3); this.c = A(3);
    this.life = A(1); this.max = A(1);
    this.s0 = A(1); this.s1 = A(1); this.a0 = A(1);
    this.rot = A(1); this.rv = A(1); this.frame = A(1);
    this.drag = A(1); this.grav = A(1); this.stretch = A(1);
    this.fadeIn = A(1);
    this.vec3s = [this.p, this.v, this.c];
    this.scalars = [this.life, this.max, this.s0, this.s1, this.a0, this.rot, this.rv, this.frame, this.drag, this.grav, this.stretch, this.fadeIn];
    // instance buffers
    const geo = new THREE.InstancedBufferGeometry();
    const base = new THREE.PlaneGeometry(1, 1);
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('uv', base.getAttribute('uv'));
    this.iPos = new THREE.InstancedBufferAttribute(A(3), 3).setUsage(THREE.DynamicDrawUsage);
    this.iAxis = new THREE.InstancedBufferAttribute(A(3), 3).setUsage(THREE.DynamicDrawUsage);
    this.iColor = new THREE.InstancedBufferAttribute(A(4), 4).setUsage(THREE.DynamicDrawUsage);
    this.iData = new THREE.InstancedBufferAttribute(A(3), 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.iPos);
    geo.setAttribute('iAxis', this.iAxis);
    geo.setAttribute('iColor', this.iColor);
    geo.setAttribute('iData', this.iData);
    geo.instanceCount = 0;
    this.attrs = [this.iPos, this.iAxis, this.iColor, this.iData];
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { map: { value: null }, light: { value: 1 }, additive: { value: additive ? 1 : 0 } }]),
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      fog: true,
    });
    this.mat.uniforms.map.value = particleAtlas();
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    scene.add(this.mesh);
  }

  /**
   * o: { x,y,z, vx,vy,vz, life, size, size1, r,g,b, a, frame, drag, grav (m/s^2, + = down),
   *      rot, spin, stretch (seconds of velocity to stretch along), fadeIn (0..1 of life) }
   */
  spawn(o) {
    let i = this.n;
    if (i >= this.cap) i = Math.floor(Math.random() * this.cap); // full: overwrite a random one
    else this.n++;
    const i3 = i * 3;
    this.p[i3] = o.x; this.p[i3 + 1] = o.y; this.p[i3 + 2] = o.z;
    this.v[i3] = o.vx || 0; this.v[i3 + 1] = o.vy || 0; this.v[i3 + 2] = o.vz || 0;
    this.c[i3] = o.r ?? 1; this.c[i3 + 1] = o.g ?? 1; this.c[i3 + 2] = o.b ?? 1;
    this.life[i] = 0;
    this.max[i] = o.life || 1;
    this.s0[i] = o.size || 0.3;
    this.s1[i] = o.size1 ?? this.s0[i];
    this.a0[i] = o.a ?? 1;
    this.rot[i] = o.rot ?? Math.random() * 6.283;
    this.rv[i] = o.spin || 0;
    this.frame[i] = o.frame || 0;
    this.drag[i] = o.drag || 0;
    this.grav[i] = o.grav ?? 0;
    this.stretch[i] = o.stretch || 0;
    this.fadeIn[i] = o.fadeIn || 0;
    return i;
  }

  update(dt) {
    const { p, v, c, life, max, s0, s1, a0, rot, rv, frame, drag, grav, stretch, fadeIn } = this;
    const ip = this.iPos.array, ia = this.iAxis.array, ic = this.iColor.array, id = this.iData.array;
    let n = this.n;
    for (let i = 0; i < n; ) {
      life[i] += dt;
      if (life[i] >= max[i]) {
        // swap-remove with the last live particle
        n--;
        if (i !== n) this.move(n, i);
        continue;
      }
      const i3 = i * 3;
      const k = Math.exp(-drag[i] * dt);
      v[i3] *= k; v[i3 + 1] = v[i3 + 1] * k - grav[i] * dt; v[i3 + 2] *= k;
      p[i3] += v[i3] * dt; p[i3 + 1] += v[i3 + 1] * dt; p[i3 + 2] += v[i3 + 2] * dt;
      // bounce off the ground (sparks, chips)
      if (p[i3 + 1] < 0.01 && v[i3 + 1] < 0) { p[i3 + 1] = 0.01; v[i3 + 1] *= -0.3; v[i3] *= 0.6; v[i3 + 2] *= 0.6; }
      rot[i] += rv[i] * dt;
      const t = life[i] / max[i];
      const fin = fadeIn[i] > 0 ? Math.min(1, t / fadeIn[i]) : 1;
      const alpha = a0[i] * fin * (1 - t);
      ip[i3] = p[i3]; ip[i3 + 1] = p[i3 + 1]; ip[i3 + 2] = p[i3 + 2];
      const st = stretch[i];
      ia[i3] = -v[i3] * st; ia[i3 + 1] = -v[i3 + 1] * st; ia[i3 + 2] = -v[i3 + 2] * st;
      const i4 = i * 4;
      ic[i4] = c[i3]; ic[i4 + 1] = c[i3 + 1]; ic[i4 + 2] = c[i3 + 2]; ic[i4 + 3] = alpha;
      id[i3] = s0[i] + (s1[i] - s0[i]) * t; id[i3 + 1] = rot[i]; id[i3 + 2] = frame[i];
      i++;
    }
    this.n = n;
    this.mesh.geometry.instanceCount = n;
    if (n) {
      for (const a of this.attrs) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * a.itemSize);
        a.needsUpdate = true;
      }
    }
  }

  move(from, to) {
    const f3 = from * 3, t3 = to * 3;
    for (const arr of this.vec3s) { arr[t3] = arr[f3]; arr[t3 + 1] = arr[f3 + 1]; arr[t3 + 2] = arr[f3 + 2]; }
    for (const arr of this.scalars) arr[to] = arr[from];
  }
}
