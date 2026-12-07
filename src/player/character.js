// People. One skinned, motion-animated human (Quaternius Universal Animation Library, CC0,
// public/models/human.glb) shared by everyone, dressed in code:
//  - clothes are painted by body region (worked out once from the skin weights), so every
//    person shares one geometry and one shader and only differs by a few colour uniforms;
//  - hair, beards, glasses, caps, dupattas and kameez skirts are small meshes on the bones;
//  - locomotion blends idle / walk / jog / sprint by speed; aiming overlays the upper body.
// Public API (used by vehicles, weapons, peds, ragdolls): root, hold(mesh), animate(dt, opts),
// play(name, opts), setRagdoll(bool), and the bones hips, spine, neck, head,
// arms[{shoulder, elbow, hand}], legs[{hip, knee}] (index 0 = left, 1 = right).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

let ASSET = null;

// body regions painted into a vertex attribute
const R = { SKIN: 0, SHIRT: 1, PANTS: 2, SHOES: 3, FOREARM: 4, THIGH_TOP: 5, HIPS: 6 };
const UPPER = /spine|neck|head|shoulder|upper_arm|forearm|hand|f_|thumb/;
const LOWER_BONES = /hips|thigh|shin|foot|toe|root/;

// clip names in human.glb -> our names
const CLIPS = {
  idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', jumpStart: 'Jump_Start', jumpLoop: 'Jump_Loop',
  jumpLand: 'Jump_Land', aim: 'Pistol_Aim_Neutral', aimUp: 'Pistol_Aim_Up', aimDown: 'Pistol_Aim_Down', gunIdle: 'Pistol_Idle_Loop',
  shoot: 'Pistol_Shoot', reload: 'Pistol_Reload', jab: 'Punch_Jab', cross: 'Punch_Cross', punch: 'Punch_Cross', die: 'Death01', drive: 'Driving_Loop',
  sit: 'Sitting_Idle_Loop', sitTalk: 'Sitting_Talking_Loop', sitEnter: 'Sitting_Enter', sitExit: 'Sitting_Exit', talk: 'Idle_Talking_Loop',
  hit: 'Hit_Chest', hitHead: 'Hit_Head', crouch: 'Crouch_Idle_Loop', crouchWalk: 'Crouch_Fwd_Loop', roll: 'Roll', dance: 'Dance_Loop',
  interact: 'Interact', pickup: 'PickUp_Table', push: 'Push_Loop', swing: 'Sword_Attack', kneel: 'Fixing_Kneeling', phone: 'Idle_Torch_Loop',
  wave: 'Spell_Simple_Shoot', cower: 'Crouch_Idle_Loop', formalWalk: 'Walk_Formal_Loop',
};
// natural speed of each locomotion clip in m/s (measured from the stride length in the clips)
const GAIT = { walk: 1.45, jog: 3.9, sprint: 6.6 };

/** Load and prepare the shared human once. Call before creating Characters. */
export async function preloadHumans() {
  if (ASSET) return ASSET;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/human.glb`);
  const scene = gltf.scene;
  const meshes = [];
  scene.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const H = box.max.y - box.min.y;
  // paint regions from the dominant bone of each vertex (body and the joint rings alike)
  for (const mesh of meshes) paintRegions(mesh, box, H);
  // measure the head from the vertices bound to it, so hair and faces fit the real skull
  const headBox = new THREE.Box3();
  for (const mesh of meshes) {
    const g = mesh.geometry, bones = mesh.skeleton.bones.map((b) => b.name);
    const ji = g.attributes.skinIndex, jw = g.attributes.skinWeight, pos = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      let best = 0, bw = -1;
      for (let k = 0; k < 4; k++) { const w = jw.getComponent(i, k); if (w > bw) { bw = w; best = ji.getComponent(i, k); } }
      if (bones[best] === 'DEF-head' && bw > 0.6) headBox.expandByPoint(mesh.applyBoneTransform(i, v.fromBufferAttribute(pos, i)).applyMatrix4(mesh.matrixWorld));
    }
  }
  // body and joint rings share the skeleton: merge them so each person is a single skinned draw call
  if (meshes.length > 1) {
    const keep = meshes[0];
    const geos = meshes.map((m) => {
      const g = m.geometry.index ? m.geometry : m.geometry;
      for (const k of Object.keys(g.attributes)) if (!keep.geometry.attributes[k]) g.deleteAttribute(k);
      return g;
    });
    const attrs = Object.keys(keep.geometry.attributes).filter((k) => geos.every((g) => g.attributes[k]));
    for (const g of geos) for (const k of Object.keys(g.attributes)) if (!attrs.includes(k)) g.deleteAttribute(k);
    const merged = mergeGeometries(geos, false);
    if (merged) {
      keep.geometry = merged;
      for (const m of meshes.slice(1)) m.parent.remove(m);
    }
  }
  const clips = {};
  for (const [k, n] of Object.entries(CLIPS)) {
    const c = gltf.animations.find((a) => a.name === n);
    if (c) clips[k] = c;
  }
  // upper-body-only and lower-body-only versions for layering (aim while running)
  const only = (clip, re, tag) => new THREE.AnimationClip(`${clip.name}_${tag}`, clip.duration, clip.tracks.filter((t) => re.test(t.name.split('.')[0])));
  const layered = {};
  for (const k of ['aim', 'aimUp', 'aimDown', 'shoot', 'reload', 'gunIdle', 'jab', 'cross', 'swing', 'phone', 'wave']) if (clips[k]) layered[k] = only(clips[k], UPPER, 'upper');
  for (const k of ['idle', 'walk', 'jog', 'sprint']) if (clips[k]) layered[`${k}Legs`] = only(clips[k], LOWER_BONES, 'lower');
  ASSET = { scene, height: H, clips, layered, minY: box.min.y, headBox };
  return ASSET;
}

function paintRegions(mesh, box, H) {
  const g = mesh.geometry;
  const bones = mesh.skeleton.bones.map((b) => b.name);
  const ji = g.attributes.skinIndex, jw = g.attributes.skinWeight, pos = g.attributes.position;
  const region = new Float32Array(pos.count);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    let best = 0, bw = -1;
    for (let k = 0; k < 4; k++) { const w = jw.getComponent(i, k); if (w > bw) { bw = w; best = ji.getComponent(i, k); } }
    const name = bones[best] || '';
    // skinned position in the bind pose (raw attributes are in the skeleton's bind space)
    mesh.applyBoneTransform(i, v.fromBufferAttribute(pos, i)).applyMatrix4(mesh.matrixWorld);
    const h = (v.y - box.min.y) / H; // 0 at the feet, 1 at the top of the head
    let r = R.SHIRT;
    if (/head|neck/.test(name)) r = R.SKIN;
    else if (/hand|f_|thumb/.test(name)) r = R.SKIN;
    else if (/forearm/.test(name)) r = R.FOREARM;
    else if (/foot|toe/.test(name)) r = R.SHOES;
    else if (/shin/.test(name)) r = h < 0.06 ? R.SHOES : R.PANTS;
    else if (/thigh/.test(name)) r = h > 0.4 ? R.THIGH_TOP : R.PANTS;
    else if (/hips/.test(name)) r = h < 0.52 ? R.HIPS : R.SHIRT;
    region[i] = r;
  }
  g.setAttribute('region', new THREE.BufferAttribute(region, 1));
}

// one shader for every person: colour by region, with per-person colours in uniforms
function personMaterial(look) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 });
  m.userData.uniforms = {
    cSkin: { value: new THREE.Color(look.skin) },
    cShirt: { value: new THREE.Color(look.shirt) },
    cPants: { value: new THREE.Color(look.pants) },
    cShoes: { value: new THREE.Color(look.shoes) },
    cForearm: { value: new THREE.Color(look.sleeves === 'short' ? look.skin : look.shirt) },
    cThigh: { value: new THREE.Color(look.kameez ? look.shirt : look.pants) },
    cHips: { value: new THREE.Color(look.kameez ? look.shirt : look.pants) },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float region;\nflat varying float vRegion;\nvarying vec3 vLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRegion = region;\nvLocal = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 cSkin, cShirt, cPants, cShoes, cForearm, cThigh, cHips;
// flat: a triangle that spans two regions must not blend through the codes in between
flat varying float vRegion;
varying vec3 vLocal;
float hash3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
int r = int(vRegion + 0.5);
vec3 cloth = r == 0 ? cSkin : r == 1 ? cShirt : r == 2 ? cPants : r == 3 ? cShoes : r == 4 ? cForearm : r == 5 ? cThigh : cHips;
// a little fabric weave so clothes are not plastic
float weave = r == 0 ? 0.0 : (hash3(floor(vLocal * 900.0)) - 0.5) * 0.05;
diffuseColor.rgb = cloth * (1.0 + weave);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = r == 0 ? 0.55 : r == 3 ? 0.45 : 0.85;`);
  };
  m.customProgramCacheKey = () => 'lums-person';
  return m;
}

const mat = (c, rough = 0.85) => new THREE.MeshStandardMaterial({ color: c, roughness: rough });
// every hair cut, beard, cap, dupatta and bag in the game shares this one material
const ACCESSORY_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });

export class Character {
  constructor(look = {}) {
    if (!ASSET) throw new Error('call preloadHumans() before creating characters');
    this.look = {
      skin: '#b98a68', shirt: '#2f5f8a', pants: '#2b3443', shoes: '#e9e9e9', hair: '#1c1612',
      hairStyle: 'short', beard: false, dupatta: null, bag: '#3a3a3a', height: 1.75, build: 1, ...look,
    };
    const L = this.look;
    this.root = new THREE.Group();
    this.model = cloneSkinned(ASSET.scene);
    const s = L.height / ASSET.height;
    this.model.scale.set(s * L.build, s, s * (0.9 + 0.1 * L.build));
    this.model.position.y = -ASSET.minY * s;
    this.root.add(this.model);
    this.material = personMaterial(L);
    this.model.traverse((o) => {
      if (o.isSkinnedMesh) {
        o.material = this.material;
        o.castShadow = true;
        o.frustumCulled = false; // skinned bounds do not follow the animation
        this.mesh = o;
      }
    });
    const bone = (n) => this.model.getObjectByName(n);
    this.hips = bone('DEF-hips');
    this.spine = bone('DEF-spine002');
    this.chest = bone('DEF-spine003');
    this.neck = bone('DEF-neck');
    this.head = bone('DEF-head');
    this.arms = ['L', 'R'].map((side, i) => ({ shoulder: bone(`DEF-upper_arm${side}`), elbow: bone(`DEF-forearm${side}`), hand: bone(`DEF-hand${side}`), side: i ? 1 : -1 }));
    this.legs = ['L', 'R'].map((side, i) => ({ hip: bone(`DEF-thigh${side}`), knee: bone(`DEF-shin${side}`), side: i ? 1 : -1 }));
    this.model.updateMatrixWorld(true);
    this.dress();
    // a socket in the right hand whose axes match the body when aiming: +z forward, +y up
    this.socket = new THREE.Group();
    this.arms[1].hand.add(this.socket);
    this.alignSocket();

    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    const A = (k, clip) => { if (!clip) return null; const a = this.mixer.clipAction(clip); this.actions[k] = a; return a; };
    for (const [k, c] of Object.entries(ASSET.clips)) A(k, c);
    for (const [k, c] of Object.entries(ASSET.layered)) A(`${k}`, c);
    // locomotion and leg layers run all the time with weights
    this.loco = ['idle', 'walk', 'jog', 'sprint'];
    for (const k of this.loco) for (const v of [k, `${k}Legs`]) if (this.actions[v]) { this.actions[v].play(); this.actions[v].setEffectiveWeight(0); }
    for (const k of ['aim', 'aimUp', 'aimDown']) if (this.actions[k]) { this.actions[k].play(); this.actions[k].setEffectiveWeight(0); }
    this.actions.idle?.setEffectiveWeight(1);
    this.phase = Math.random() * 10;
    this.mixer.update(this.phase);
    this.aim = 0;
    this.item = null;
    this.ragdoll = false;
    this.oneShot = null;
    this.state = 'loco';
  }

  /** Hair, beard, glasses, cap, dupatta, kameez skirt, bag: meshes placed in bind pose on bones. */
  dress() {
    const L = this.look;
    const head = this.head, chest = this.chest || this.spine, hips = this.hips;
    const hw = new THREE.Vector3();
    head.getWorldPosition(hw);
    // accessories are collected per bone and merged at the end: one draw call per bone, one shared material
    const buckets = new Map();
    const attach = (bone, mesh, worldPos, worldQuat = new THREE.Quaternion()) => {
      this.model.updateMatrixWorld(true);
      mesh.position.copy(worldPos);
      mesh.quaternion.copy(worldQuat);
      mesh.updateMatrix();
      const local = new THREE.Matrix4().copy(bone.matrixWorld).invert().multiply(mesh.matrix);
      let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      g.applyMatrix4(local);
      const c = mesh.material.color, n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
      if (!buckets.has(bone)) buckets.set(bone, []);
      buckets.get(bone).push(g);
      return mesh;
    };
    // the measured head, in world space at bind pose: centre c, half sizes hx/hy/hz, face towards +z
    const hb = ASSET.headBox.clone().applyMatrix4(this.model.matrixWorld);
    const c = hb.getCenter(new THREE.Vector3()), hs = hb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    const hx = hs.x, hy = hs.y, hz = hs.z;
    const at = (x, y, z) => new THREE.Vector3(c.x + x * hx, c.y + y * hy, c.z + z * hz); // in head half-sizes
    const hairMat = mat(L.hair, 0.95);
    if (L.hairStyle === 'long') {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), hairMat);
      cap.scale.set(hx * 1.12, hy * 1.08, hz * 1.14);
      attach(head, cap, at(0, 0.05, -0.04));
      const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.22, 4, 10), hairMat);
      back.scale.set(1.25, 1, 0.55);
      attach(head, back, at(0, -0.9, -0.85));
    } else if (L.hairStyle === 'cap') {
      const capMat = mat(L.capColor || '#222', 0.7);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), capMat);
      cap.scale.set(hx * 1.12, hy * 0.95, hz * 1.14);
      attach(head, cap, at(0, 0.25, 0));
      const brim = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.012, 0.09), capMat);
      attach(head, brim, at(0, 0.3, 1.25));
    } else if (L.hairStyle !== 'bald') {
      // short hair: a cap over the crown that stops above the brow and ears
      const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), hairMat);
      cap.scale.set(hx * 1.08, hy * 1.04, hz * 1.1);
      attach(head, cap, at(0, 0.12, -0.06));
    }
    if (L.hijab) {
      const hj = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.72), mat(L.hijab, 0.9));
      hj.scale.set(hx * 1.2, hy * 1.15, hz * 1.2);
      attach(head, hj, at(0, 0.05, -0.12), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.35, 0, 0)));
    }
    if (L.beard) {
      // beard: the lower front of a shell just outside the jaw
      const b = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8, -Math.PI * 0.42, Math.PI * 0.84, Math.PI * 0.66, Math.PI * 0.3), hairMat);
      b.scale.set(hx * 1.02, hy * 0.95, hz * 1.04);
      attach(head, b, at(0, -0.12, 0.03));
    }
    // eyes and brows so faces read at a distance
    const eyeM = mat('#1a1410', 0.3), browM = hairMat;
    for (const sx of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), eyeM);
      attach(head, e, at(sx * 0.36, 0.08, 0.93));
      const br = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.008, 0.01), browM);
      attach(head, br, at(sx * 0.36, 0.26, 0.95));
    }
    if (L.glasses) {
      const gl = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0035, 6, 14), mat('#111', 0.3));
      for (const sx of [-1, 1]) attach(head, gl.clone(), at(sx * 0.36, 0.08, 1.02));
    }
    chest.getWorldPosition(hw);
    if (L.dupatta) {
      const d = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.04, 6, 18, Math.PI * 1.15), mat(L.dupatta, 0.9));
      attach(chest, d, hw.clone().add(new THREE.Vector3(0, 0.12, 0.02)), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2.3, 0, Math.PI * 1.43)));
    }
    if (L.bag) {
      const bag = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.13), mat(L.bag, 0.8));
      attach(chest, bag, hw.clone().add(new THREE.Vector3(0, -0.02, -0.17)));
    }
    if (L.kameez) {
      // the long shirt flares below the hips to the knee
      hips.getWorldPosition(hw);
      const k = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.25, 0.5, 16, 1, true), new THREE.MeshStandardMaterial({ color: L.shirt, roughness: 0.9, side: THREE.DoubleSide }));
      k.scale.z = 0.78;
      attach(hips, k, hw.clone().add(new THREE.Vector3(0, -0.2, 0)));
    }
    for (const [bone, geos] of buckets) {
      const merged = mergeGeometries(geos, false);
      const m = new THREE.Mesh(merged, ACCESSORY_MAT);
      m.castShadow = true;
      bone.add(m);
    }
  }

  /** Orient the hand socket so a held item points forward when the aim pose is played. */
  alignSocket() {
    const clip = ASSET.clips.aim;
    if (!clip) return;
    const mixer = new THREE.AnimationMixer(this.model);
    mixer.clipAction(clip).play();
    mixer.update(0.01);
    this.model.updateMatrixWorld(true);
    const hand = this.arms[1].hand;
    const handQ = hand.getWorldQuaternion(new THREE.Quaternion());
    const rootQ = this.root.getWorldQuaternion(new THREE.Quaternion());
    // socket world = root orientation  =>  socket local = handQ^-1 * rootQ
    this.socket.quaternion.copy(handQ.invert().multiply(rootQ));
    this.socket.position.set(0, 0.06, 0.02);
    this.socket.scale.setScalar(1 / this.model.scale.y);
    mixer.stopAllAction();
    mixer.uncacheRoot(this.model);
  }

  /** Put an item mesh in the right hand (or null). Items are modelled with +z forward. */
  hold(mesh) {
    if (this.item) this.socket.remove(this.item);
    this.item = mesh;
    if (mesh) this.socket.add(mesh);
  }

  /** Play a one-shot clip (punch, die, hit, reload, roll ...) or a loop (sit, talk, phone, dance). */
  play(name, { loop = false, fade = 0.15, then = null } = {}) {
    const a = this.actions[name];
    if (!a) return null;
    if (this.oneShot && this.oneShot !== a) this.oneShot.fadeOut(fade);
    a.reset();
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    a.clampWhenFinished = !loop;
    a.setEffectiveWeight(1);
    a.fadeIn(fade).play();
    this.oneShot = a;
    this.state = loop ? name : 'oneshot';
    if (!loop) {
      const done = (e) => {
        if (e.action !== a) return;
        this.mixer.removeEventListener('finished', done);
        if (name !== 'die') { a.fadeOut(fade); this.oneShot = null; this.state = 'loco'; }
        then?.();
      };
      this.mixer.addEventListener('finished', done);
    }
    return a;
  }
  stop(fade = 0.2) {
    if (this.oneShot) this.oneShot.fadeOut(fade);
    this.oneShot = null;
    this.state = 'loco';
  }

  /** Hand the bones to a ragdoll (true) or give them back to the animation (false). */
  setRagdoll(on) {
    this.ragdoll = on;
    if (on) this.mixer.stopAllAction();
    else {
      for (const k of this.loco) this.actions[k]?.play();
      this.actions.idle?.setEffectiveWeight(1);
    }
  }

  /**
   * speed: m/s along the ground, air: in the air, aiming: gun up, aimPitch: radians,
   * driving / sitting: seated poses. Call once per frame.
   */
  animate(dt, { speed = 0, air = false, aiming = false, aimPitch = 0, driving = false, sitting = false } = {}) {
    if (this.ragdoll) return;
    const A = this.actions;
    const seated = driving || sitting;
    if (seated && this.state !== (driving ? 'drive' : 'sit')) this.play(driving ? 'drive' : 'sit', { loop: true, fade: 0.25 });
    if (!seated && (this.state === 'drive' || this.state === 'sit')) this.stop();
    const busy = this.oneShot && this.state !== 'loco';
    this.aim = THREE.MathUtils.damp(this.aim, aiming && !seated ? 1 : 0, 12, dt);
    // locomotion weights by speed (triangular blend between gaits)
    const w = { idle: 0, walk: 0, jog: 0, sprint: 0 };
    if (speed < 0.15) w.idle = 1;
    else if (speed < GAIT.walk) { const t = speed / GAIT.walk; w.idle = 1 - t; w.walk = t; }
    else if (speed < GAIT.jog) { const t = (speed - GAIT.walk) / (GAIT.jog - GAIT.walk); w.walk = 1 - t; w.jog = t; }
    else { const t = Math.min(1, (speed - GAIT.jog) / (GAIT.sprint - GAIT.jog)); w.jog = 1 - t; w.sprint = t; }
    const base = busy ? 0 : 1;
    const a = this.aim;
    for (const k of this.loco) {
      // full-body clip when not aiming, legs-only clip under the aim overlay
      A[k]?.setEffectiveWeight(w[k] * base * (1 - a) * (air ? 0.2 : 1));
      A[`${k}Legs`]?.setEffectiveWeight(w[k] * base * a);
      // match stride to ground speed so feet do not slide
      if (k !== 'idle') {
        const ts = speed > 0.1 ? speed / GAIT[k] : 1;
        A[k] && (A[k].timeScale = ts);
        A[`${k}Legs`] && (A[`${k}Legs`].timeScale = ts);
      }
    }
    // aim pitch blends between the up / neutral / down aim poses
    const up = THREE.MathUtils.clamp(aimPitch / 0.7, 0, 1), down = THREE.MathUtils.clamp(-aimPitch / 0.7, 0, 1);
    A.aim?.setEffectiveWeight(a * (1 - up - down) * base);
    A.aimUp?.setEffectiveWeight(a * up * base);
    A.aimDown?.setEffectiveWeight(a * down * base);
    if (air && A.jumpLoop && !busy) {
      if (!A.jumpLoop.isRunning()) A.jumpLoop.reset().play();
      A.jumpLoop.setEffectiveWeight(0.8);
    } else A.jumpLoop?.setEffectiveWeight(0);
    this.mixer.update(dt);
  }
}

/** The three playable people. Original characters, not real students. */
export const CAST = [
  {
    id: 'hamza', name: 'Hamza', tag: 'SSE, final year',
    blurb: 'Lives in M5, codes all night, knows every shortcut between the Library and the Khoka.',
    look: { shirt: '#3d4a2f', pants: '#2a3040', shoes: '#d8d8d8', hair: '#15110e', hairStyle: 'short', beard: true, glasses: true, skin: '#a87d5c', bag: '#2b2b2b' },
  },
  {
    id: 'zara', name: 'Zara', tag: 'SDSB, second year',
    blurb: 'Runs three societies, drives her own car, has never once been late to an 8 am.',
    look: { shirt: '#8a2f45', pants: '#262a35', shoes: '#f0ece6', hair: '#1a120e', hairStyle: 'long', skin: '#c49a78', bag: '#b9946a', dupatta: '#d9b26a', height: 1.66, build: 0.9 },
  },
  {
    id: 'bilal', name: 'Bilal bhai', tag: 'Campus legend',
    blurb: 'Nobody is sure what he studies. Everyone knows his bike.',
    look: { shirt: '#e6e1d4', pants: '#e6e1d4', kameez: true, shoes: '#4a3524', hair: '#100c0a', hairStyle: 'short', beard: true, skin: '#9c7152', bag: null, build: 1.08 },
  },
];
