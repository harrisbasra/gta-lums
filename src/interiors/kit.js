// The interior builder: materials (procedural textures, one shared indoor reflection map), a
// geometry merger (one mesh per material, so a whole room is a couple of dozen draw calls), Rapier
// colliders, camera blockers, lights, named spots, interactive props and seated / standing people.
//
// Coordinates inside a builder are local metres (x east, y up, z south, like the world); the
// interiors system adds the pocket's origin. Everything renders on its own layer (LAYER), so while
// you are inside the camera draws only the interior and the outdoor world costs nothing.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as T from './textures.js';

export const LAYER = 7;
// all interior lights are scaled by this (the game's tone mapping runs at exposure ~1.05-1.15)
const LIGHT = 0.62;

// ------------------------------------------------------------------ materials
let ENV = null;
/** One small PMREM of three's RoomEnvironment: soft indoor reflections on floors, steel and glass. */
function envMap(renderer) {
  if (ENV || !renderer) return ENV;
  const pm = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  ENV = pm.fromScene(room, 0.04).texture;
  room.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
  pm.dispose();
  return ENV;
}

/**
 * Material recipes. tex: texture pair maker, size: metres covered by one texture repeat.
 * Shared by every interior and built on first use.
 */
const RECIPES = {
  // floors
  pdcFloor: { tex: () => T.checkerTiles(), size: 2.4, rough: 0.32, bump: 0.6 },
  terrazzo: { tex: () => T.terrazzo(102, '#a8a6a1', 2), size: 1.2, rough: 0.28, bump: 0.4 },
  corridorStone: { tex: () => T.terrazzo(115, '#b9b6af', 2), size: 1.2, rough: 0.22, bump: 0.4 },
  marble: { tex: () => T.marble(), size: 2.4, rough: 0.14, bump: 0.3 },
  marbleDark: { tex: () => T.marble(116, '#6f645a', 'rgba(230,220,200,0.18)'), size: 2.4, rough: 0.16, bump: 0.3 },
  carpetGrey: { tex: () => T.carpet(106, '#80838a'), size: 2, rough: 0.95, bump: 0.5 },
  carpetBlue: { tex: () => T.carpet(117, '#2f4673', { fleck: 0.1 }), size: 2, rough: 0.95, bump: 0.5 },
  prayer: { tex: () => T.prayerCarpet(), size: 2.4, rough: 0.92, bump: 0.6 },
  rug: { tex: () => T.carpet(118, '#7a3b2e', { tiles: 1, fleck: 0.2 }), size: 1.6, rough: 0.95 },
  // walls
  // brick and concrete upgrade to the graphics agent's CC0 Poly Haven maps in public/textures/ when they load
  brick: { tex: () => T.brick(), size: 2.4, rough: 0.85, bump: 1.6, color: 0xb4a49a, pbr: 'brick_a', pbrSize: 1.4 }, // indoor brick reads deeper than in sun
  plaster: { tex: () => T.plaster(), size: 3, rough: 0.88, bump: 0.3 },
  plasterWarm: { tex: () => T.plaster('#e7dfd0', 119), size: 3, rough: 0.88, bump: 0.3, color: 0xe6e2da },
  plasterGreen: { tex: () => T.plaster('#d9e2d6', 121), size: 3, rough: 0.88, bump: 0.3 },
  stone: { tex: () => T.stoneCladding(), size: 2.4, rough: 0.55, bump: 0.8, color: 0xd6cdc0 },
  teal: { tex: () => T.tealTiles(), size: 1.2, rough: 0.15, bump: 0.6 },
  ceiling: { tex: () => T.ceilingTiles(), size: 1.2, rough: 0.9, bump: 0.4 },
  coffer: { tex: () => T.coffer(), size: 1.6, rough: 0.9, bump: 1.4 },
  concrete: { color: 0xa9a7a0, rough: 0.85, tex: () => T.terrazzo(122, '#a9a7a0', 0), size: 2, pbr: 'concrete', pbrSize: 3.0 },
  white: { color: 0xeeeeea, rough: 0.7 },
  // wood
  oak: { tex: () => T.wood(105, '#c99a63'), size: 1.2, rough: 0.5, bump: 0.25 },
  oakPale: { tex: () => T.wood(123, '#d8bb8c', { planks: 8, dark: 0.08 }), size: 1.2, rough: 0.45, bump: 0.2 },
  sheesham: { tex: () => T.wood(124, '#6e2f1d', { planks: 5, dark: 0.18 }), size: 1.2, rough: 0.45, bump: 0.25 },
  teak: { tex: () => T.wood(125, '#8a5530', { planks: 5 }), size: 1.2, rough: 0.5, bump: 0.25 },
  // fabric and soft
  blueFabric: { tex: () => T.fabric(113, '#2b86b8'), size: 0.5, rough: 0.95, bump: 0.4 },
  tubBlue: { tex: () => T.fabric(126, '#3a98bd'), size: 0.5, rough: 0.8, bump: 0.3 },
  navyFabric: { tex: () => T.fabric(127, '#23345a'), size: 0.5, rough: 0.95, bump: 0.4 },
  sheet: { tex: () => T.fabric(128, '#d9dfe8'), size: 0.5, rough: 0.95, bump: 0.3 },
  sheet2: { tex: () => T.fabric(129, '#7a2f3a'), size: 0.5, rough: 0.95, bump: 0.3 },
  mattress: { color: 0xe8e2d4, rough: 0.95 },
  curtain: { tex: () => T.fabric(131, '#6b7a54'), size: 0.5, rough: 0.95, bump: 0.6 },
  books: { tex: () => T.bookSpines(), size: 2, rough: 0.8, bump: 0.6, tile: [2, 2] },
  // metal, plastic, glass
  steel: { color: 0xc8ccd0, rough: 0.28, metal: 1 },
  steelDark: { color: 0x3a3d42, rough: 0.4, metal: 0.8 },
  black: { color: 0x1c1d20, rough: 0.55, metal: 0.1 },
  blackMatte: { color: 0x141416, rough: 0.9 },
  charcoal: { color: 0x2d2f33, rough: 0.6 },
  whiteTop: { color: 0xf1f0ec, rough: 0.35 },
  epoxy: { color: 0x15171a, rough: 0.25 },
  plastic: { color: 0xe4e2dc, rough: 0.5 },
  redRope: { color: 0xb3152a, rough: 0.6 },
  brass: { color: 0xc9a54a, rough: 0.3, metal: 1 },
  green: { color: 0x2c4a3a, rough: 0.8 },
  leaf: { color: 0x3f6b2e, rough: 0.7 },
  glass: { glass: true, color: 0x9fb2b8, opacity: 0.18 },
  glassDark: { glass: true, color: 0x2c3a40, opacity: 0.55 },
  // light sources and views (unlit)
  lamp: { emissive: 0xfff3dc, intensity: 3.2 },
  lampCool: { emissive: 0xf2f6ff, intensity: 3.0 },
  lampWarm: { emissive: 0xffd9a0, intensity: 2.6 },
  screen: { emissive: 0x9cc4ef, intensity: 1.4 },
  view: { view: true },
};

export class Materials {
  constructor(renderer) {
    this.renderer = renderer;
    this.cache = new Map();
    this.env = envMap(renderer);
  }
  /** Material by recipe name, or a one-off unlit picture (canvas texture) for signs and posters. */
  get(key) {
    if (this.cache.has(key)) return this.cache.get(key);
    const r = RECIPES[key];
    if (!r) throw new Error(`interiors: no material '${key}'`);
    let m;
    if (r.emissive != null) m = new THREE.MeshBasicMaterial({ color: new THREE.Color(r.emissive).multiplyScalar(r.intensity) });
    else if (r.view) m = new THREE.MeshBasicMaterial({ map: T.windowView(), color: new THREE.Color(1.25, 1.25, 1.22) });
    else if (r.glass) m = new THREE.MeshStandardMaterial({ color: r.color, roughness: 0.05, metalness: 0.1, transparent: true, opacity: r.opacity, envMap: this.env, envMapIntensity: 1.2, depthWrite: false });
    else {
      m = new THREE.MeshStandardMaterial({ color: r.color ?? 0xffffff, roughness: r.rough ?? 0.7, metalness: r.metal ?? 0, envMap: this.env, envMapIntensity: 0.55 });
      if (r.tex) {
        const t = r.tex();
        const rep = 1 / (r.size || 1);
        for (const tx of [t.map, t.bump]) { tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(rep, rep); }
        m.map = t.map;
        if (r.bump) { m.bumpMap = t.bump; m.bumpScale = r.bump; }
      }
      if (r.pbr) this.upgrade(m, r);
    }
    m.fog = false;
    m.name = `interior:${key}`;
    this.cache.set(key, m);
    return m;
  }
  /** Swap in the CC0 photo-scanned maps (public/textures/LICENSE.md) once they load; keep the canvas ones if they do not. */
  upgrade(m, r) {
    const base = `${import.meta.env?.BASE_URL ?? '/'}textures/${r.pbr}`;
    const L = (this.loader ||= new THREE.TextureLoader());
    const rep = 1 / r.pbrSize;
    const load = (suffix, srgb) => new Promise((ok, fail) => L.load(`${base}_${suffix}_1k.webp`, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rep, rep);
      t.anisotropy = 8;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      ok(t);
    }, undefined, fail));
    Promise.all([load('col', true), load('nrm', false), load('arm', false)]).then(([col, nrm, arm]) => {
      if (!this.cache.size) { col.dispose(); nrm.dispose(); arm.dispose(); return; } // disposed meanwhile
      m.map?.dispose();
      m.bumpMap?.dispose();
      m.map = col;
      m.normalMap = nrm;
      m.roughnessMap = arm; // green channel
      m.roughness = 1;
      m.color.setHex(0xe8e2dc); // the scans carry their own colour
      m.bumpMap = null;
      m.needsUpdate = true;
    }).catch(() => { /* keep the procedural maps */ });
  }

  /** Unlit picture (sign, poster, menu, notice board). Lit = true for a matte printed look under the room lights. */
  picture(key, makeTexture, { lit = true, glow = 1 } = {}) {
    if (this.cache.has(key)) return this.cache.get(key);
    const map = makeTexture();
    map.colorSpace = THREE.SRGBColorSpace;
    const m = lit
      ? new THREE.MeshStandardMaterial({ map, roughness: 0.75, envMap: this.env, envMapIntensity: 0.3 })
      : new THREE.MeshBasicMaterial({ map, color: new THREE.Color(glow, glow, glow) });
    m.fog = false;
    m.name = `interior:${key}`;
    this.cache.set(key, m);
    return m;
  }
  dispose() {
    for (const m of this.cache.values()) {
      for (const k of ['map', 'bumpMap', 'normalMap', 'roughnessMap']) m[k]?.dispose();
      m.dispose();
    }
    this.cache.clear();
  }
}

// ------------------------------------------------------------------ geometry helpers
/** Box with its base at y = 0 and UVs in metres on every face (so textures keep their real size). */
export function boxGeo(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(0, h / 2, 0);
  const n = g.attributes.normal, p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (nx > 0.5) uv.setXY(i, z * Math.sign(n.getX(i)), y);
    else if (ny > 0.5) uv.setXY(i, x, z);
    else uv.setXY(i, -x * Math.sign(n.getZ(i)), y);
  }
  return g;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3(), _Y = new THREE.Vector3(0, 1, 0);
const mat4 = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1) => _m.compose(_p.set(x, y, z), _q.setFromAxisAngle(_Y, ry), _s.set(sx, sy, sz));

/** Cylinder standing on y = 0, non-indexed. */
export const cylGeo = (rt, rb, h, seg = 16, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open).translate(0, h / 2, 0).toNonIndexed();

// ------------------------------------------------------------------ builder
export class Builder {
  constructor(mats) {
    this.M = mats;
    this.buckets = new Map(); // material -> [geometry]
    this.solids = []; // {x, y, z, hw, hh, hd, ry} colliders (centre, half extents)
    this.cam = []; // camera blockers: {x0, y0, z0, x1, y1, z1}
    this.air = []; // walkable volumes for the camera: {x0, y0, z0, x1, y1, z1}
    this.lights = [];
    this.spots = {};
    this.interacts = [];
    this.people = [];
    this.fans = [];
    this.plan = []; // floor plan rectangles for the minimap: {x0, z0, x1, z1, kind}
    this.extra = [];
    this.dy = 0; // added to every y (build a piece of furniture on a raised floor)
  }

  add(matKey, geo, x = 0, y = 0, z = 0, ry = 0, sx = 1, sy = 1, sz = 1) {
    const m = typeof matKey === 'string' ? this.M.get(matKey) : matKey;
    const g = geo.clone().applyMatrix4(mat4(x, y + this.dy, z, ry, sx, sy, sz));
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!this.buckets.has(m)) this.buckets.set(m, []);
    this.buckets.get(m).push(g);
    return g;
  }

  /** Axis box (rotated by ry about its centre) with its base at y. solid: a collider; cam: blocks the camera. */
  box(mat, x, y, z, w, h, d, { ry = 0, solid = false, cam = false } = {}) {
    this.add(mat, boxGeo(w, h, d), x, y, z, ry);
    if (solid) this.solid(x, y, z, w, h, d, ry);
    if (cam) this.blocker(x, y, z, w, h, d, ry);
  }

  solid(x, y, z, w, h, d, ry = 0) {
    this.solids.push({ x, y: y + this.dy + h / 2, z, hw: w / 2, hh: h / 2, hd: d / 2, ry });
  }

  blocker(x, y, z, w, h, d, ry = 0) {
    const c = Math.abs(Math.cos(ry)), s = Math.abs(Math.sin(ry));
    const hx = (w * c + d * s) / 2, hz = (w * s + d * c) / 2;
    this.cam.push({ x0: x - hx, y0: y + this.dy, z0: z - hz, x1: x + hx, y1: y + this.dy + h, z1: z + hz });
  }

  /** A flat picture or panel facing +z (rotated by ry), centred at (x, y, z). */
  quad(mat, x, y, z, w, h, ry = 0) {
    const g = new THREE.PlaneGeometry(w, h).toNonIndexed();
    this.add(mat, g, x, y, z, ry);
  }

  /** Floor (or ceiling, facing down) rectangle with metre UVs. */
  slab(mat, x0, z0, x1, z1, y, { down = false, thick = 0, swap = false } = {}) {
    if (thick) return this.box(mat, (x0 + x1) / 2, y - thick, (z0 + z1) / 2, x1 - x0, thick, z1 - z0);
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).toNonIndexed();
    g.rotateX(down ? Math.PI / 2 : -Math.PI / 2);
    const p = g.attributes.position, uv = g.attributes.uv;
    // swap: the texture's up (v) runs west (-x) instead of north: prayer rows facing the qibla
    for (let i = 0; i < p.count; i++) {
      const X = p.getX(i) + (x0 + x1) / 2, Z = p.getZ(i) + (z0 + z1) / 2;
      if (swap) uv.setXY(i, Z, -X);
      else uv.setXY(i, X, Z);
    }
    this.add(mat, g, (x0 + x1) / 2, y, (z0 + z1) / 2);
  }

  /**
   * Straight wall along x (axis 'x', at z = c, from a to b) or along z (axis 'z', at x = c), base y0,
   * height h, thickness t, with rectangular openings [{at, w, y0, h}] (at = centre along the wall).
   * Solid and camera-blocking by default. Openings may carry glass: {glass: 'glass'}.
   */
  wall(mat, axis, c, a, b, y0, h, t = 0.25, holes = [], { solid = true } = {}) {
    if (a > b) [a, b] = [b, a];
    const piece = (u0, u1, v0, v1) => {
      if (u1 - u0 < 0.005 || v1 - v0 < 0.005) return;
      const mid = (u0 + u1) / 2;
      if (axis === 'x') this.box(mat, mid, v0, c, u1 - u0, v1 - v0, t, { solid, cam: solid });
      else this.box(mat, c, v0, mid, t, v1 - v0, u1 - u0, { solid, cam: solid });
    };
    const hs = holes.map((o) => ({ u0: o.at - o.w / 2, u1: o.at + o.w / 2, v0: y0 + (o.y0 || 0), v1: y0 + (o.y0 || 0) + o.h, glass: o.glass, frame: o.frame })).sort((p, q) => p.u0 - q.u0);
    let u = a;
    for (const o of hs) {
      piece(u, o.u0, y0, y0 + h);
      piece(o.u0, o.u1, y0, o.v0);
      piece(o.u0, o.u1, o.v1, y0 + h);
      if (o.glass) {
        const mid = (o.u0 + o.u1) / 2, gw = o.u1 - o.u0, gh = o.v1 - o.v0;
        if (axis === 'x') this.box(o.glass, mid, o.v0, c, gw, gh, 0.02, { solid: true });
        else this.box(o.glass, c, o.v0, mid, 0.02, gh, gw, { solid: true });
      }
      if (o.frame) this.frame(o.frame, axis, c, (o.u0 + o.u1) / 2, o.v0, o.u1 - o.u0, o.v1 - o.v0, t + 0.04);
      u = o.u1;
    }
    piece(u, b, y0, y0 + h);
  }

  /** A thin frame (window or door surround) in the wall plane. */
  frame(mat, axis, c, at, v0, w, h, depth = 0.3, bar = 0.06) {
    const B = (u, v, bw, bh) => (axis === 'x' ? this.box(mat, u, v, c, bw, bh, depth) : this.box(mat, c, v, u, depth, bh, bw));
    B(at - w / 2 + bar / 2, v0, bar, h);
    B(at + w / 2 - bar / 2, v0, bar, h);
    B(at, v0 + h - bar, w, bar);
    B(at, v0, w, bar * 0.6);
  }

  /** Window in a wall: the opening shows the daylight view behind thin glass, with a dark frame and mullions. */
  windowIn(axis, c, at, y0, w, h, side = 1, { mullions = 2, frame = 'black' } = {}) {
    // the view sits a little outside the wall plane (side: +1 when outside is +z / +x)
    const off = 0.16 * side;
    if (axis === 'x') this.quad('view', at, y0 + h / 2, c + off, w, h, side > 0 ? Math.PI : 0);
    else this.quad('view', c + off, y0 + h / 2, at, w, h, side > 0 ? -Math.PI / 2 : Math.PI / 2);
    this.frame(frame, axis, c, at, y0, w, h, 0.12, 0.07);
    for (let k = 1; k <= mullions; k++) {
      const u = at - w / 2 + (k * w) / (mullions + 1);
      if (axis === 'x') this.box(frame, u, y0, c, 0.05, h, 0.1);
      else this.box(frame, c, y0, u, 0.1, h, 0.05);
    }
  }

  /** Walkable / viewable volume: the camera may go anywhere inside these and nowhere else. */
  room(x0, z0, x1, z1, y0 = 0, y1 = 4) {
    this.air.push({ x0, y0, z0, x1, y1, z1 });
    this.plan.push({ x0, z0, x1, z1, kind: 'floor' });
  }

  planMark(x0, z0, x1, z1, kind = 'block') {
    this.plan.push({ x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1), kind });
  }

  point(x, y, z, { color = 0xfff0dc, intensity = 25, distance = 16, decay = 2 } = {}) {
    const l = new THREE.PointLight(color, intensity * LIGHT, distance, decay);
    l.position.set(x, y, z);
    this.lights.push(l);
    return l;
  }

  hemi(sky = 0xfff6ea, ground = 0x6a5c50, intensity = 1.1) {
    const l = new THREE.HemisphereLight(sky, ground, intensity * LIGHT);
    this.lights.push(l);
    return l;
  }

  /** A named spot for the story and other systems (local coordinates, heading 0 = north). */
  spot(name, x, z, heading = 0, y = 0) {
    this.spots[name] = { x, y, z, heading };
  }

  /** Press F near (x, z) within r: label shown as a prompt, run(game, interiors) called. */
  interact(def) {
    this.interacts.push({ r: 1.3, y: 0, ...def });
  }

  /** A person: look (resolved later from looks.js if a string), pose 'sit' | 'idle' | 'talk' | 'phone' | 'foldArms'. */
  person(x, z, heading, pose = 'idle', look = 'civ', y = 0) {
    this.people.push({ x, y, z, heading, pose, look });
  }

  /** A ceiling fan (pakistani-style, three blades), spinning. y = ceiling height. */
  fan(x, y, z, drop = 0.7) {
    this.add('white', cylGeo(0.015, 0.015, drop, 6), x, y - drop, z);
    this.add('white', cylGeo(0.12, 0.1, 0.12, 14), x, y - drop - 0.12, z);
    this.fans.push({ x, y: y - drop - 0.08, z, speed: 7 + Math.random() * 2 });
  }

  // ------------------------------------------------------------------ build the scene objects
  /** Merge everything into meshes under a group positioned at origin; returns the group. */
  finish(origin, physics) {
    const group = new THREE.Group();
    group.name = 'interior';
    group.position.copy(origin);
    for (const [m, list] of this.buckets) {
      const g = mergeGeometries(list.map((x) => {
        const keep = new THREE.BufferGeometry();
        keep.setAttribute('position', x.attributes.position);
        keep.setAttribute('normal', x.attributes.normal);
        keep.setAttribute('uv', x.attributes.uv);
        return keep;
      }), false);
      for (const x of list) x.dispose();
      if (!g) continue;
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, m);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      if (m.transparent) mesh.renderOrder = 2;
      group.add(mesh);
    }
    this.buckets.clear();
    // fans: one instanced mesh of three blades for all of them
    if (this.fans.length) {
      const blade = boxGeo(0.62, 0.012, 0.11);
      blade.translate(0.38, 0, 0);
      const parts = [0, 1, 2].map((k) => blade.clone().rotateY((k * Math.PI * 2) / 3));
      const fanGeo = mergeGeometries(parts, false);
      const im = new THREE.InstancedMesh(fanGeo, this.M.get('white'), this.fans.length);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      group.add(im);
      this.fanMesh = im;
    }
    for (const l of this.lights) group.add(l);
    for (const e of this.extra) group.add(e);
    group.traverse((o) => o.layers.set(LAYER));
    group.updateMatrixWorld(true);
    this.group = group;
    return group;
  }

  /** Spin the fans (angle grows with time). */
  spinFans(t) {
    const im = this.fanMesh;
    if (!im) return;
    for (let i = 0; i < this.fans.length; i++) {
      const f = this.fans[i];
      im.setMatrixAt(i, mat4(f.x, f.y, f.z, t * f.speed));
    }
    im.instanceMatrix.needsUpdate = true;
  }

  /** Rapier colliders for the solids, on a fixed body. Returns a disposer. */
  colliders(origin, physics, G, groups) {
    const R = physics.R, W = physics.world;
    const body = W.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(origin.x, origin.y, origin.z));
    const sg = groups(G.STATIC, 0xffff);
    for (const s of this.solids) {
      const d = R.ColliderDesc.cuboid(s.hw, s.hh, s.hd).setTranslation(s.x, s.y, s.z).setCollisionGroups(sg).setFriction(0.8);
      if (s.ry) { _q.setFromAxisAngle(_Y, s.ry); d.setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }); }
      W.createCollider(d, body);
    }
    return () => W.removeRigidBody(body);
  }
}

export { mat4 };
