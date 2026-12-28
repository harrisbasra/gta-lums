// People. MakeHuman (CC0) bodies on the Universal Base Characters rig (CC0), re-dressed for Lahore by
// scripts/models/build-people.mjs (see public/models/LICENSE.md). public/models/people_m.glb and
// people_f.glb hold the parts of each body: outfits (tee and jeans, shirt and trousers, kurta,
// shalwar, guard uniform, top, kurti), kameez and kurta skirts, four hair styles, beard, brows,
// lashes, eyes, teeth, hijab, dupatta, cap, glasses, watch and a backpack, each with a near, an hd
// (the playable cast) and a far (LOD) version. A person is the parts their look asks for, merged
// into two skinned meshes near the camera (body, and face with morph targets for talking, blinks
// and expressions) and one beyond LOD_FAR metres, all with one shader that paints skin from the
// photo texture and clothes from per-person colours by region.
// Motion: Quaternius' Universal Animation Library 1 and 2 (CC0), public/models/anims.glb, on the
// same rig, plus gestures built here from target arm directions over the idle clip. Locomotion
// blends idle / walk / jog / sprint by speed; aiming overlays the upper body.
// Public API (used by vehicles, weapons, peds, ragdolls, story): root, mesh, meshes, look, bones,
// hold(mesh), animate(dt, opts), play(name, opts), stop(), setRagdoll(bool), talk(on, intensity),
// say(audio | node | seconds), lookAt(target), expression(name, weight), blink(), prop(name), and
// the bones hips, spine, chest, neck, head, arms[{shoulder, elbow, hand}], legs[{hip, knee}]
// (index 0 = left, 1 = right).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const BASE = import.meta.env?.BASE_URL ?? '/';
let ASSET = null;
let LOADING = null;

/** Distance (m) beyond which people switch to their low-detail mesh. */
export const LOD_FAR = 25;

// body regions, as baked into the `_region` attribute of every part (numbers used in the shader):
// 0 skin, 1 top, 2 bottom, 3 shoes, 4 sole, 5 hair, 6 brows, 7 eyes, 8 hijab, 9 cap, 10 bag, 11 glasses,
// 12 socks, 13 lashes, 14 teeth, 15 tongue, 16 watch, 17 / 19 beard (inner / outer shell), 18 dupatta
const UPPER = /spine|neck|Head|clavicle|upperarm|lowerarm|hand|index|middle|ring|pinky|thumb|eye_/;
const LOWER_BONES = /pelvis|thigh|calf|foot|ball|root/;
const FACE_PARTS = /^(head|eyes|lashes|brows|mouth|beard|hair)/;
const MORPHS = ['mouthOpen', 'blink', 'smile', 'browDown', 'browUp', 'pucker', 'frown'];
const MI = Object.fromEntries(MORPHS.map((n, i) => [n, i]));

// clip names in anims.glb -> our names
const CLIPS = {
  idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', jumpStart: 'Jump_Start', jumpLoop: 'Jump_Loop',
  jumpLand: 'Jump_Land', aim: 'Pistol_Aim_Neutral', aimUp: 'Pistol_Aim_Up', aimDown: 'Pistol_Aim_Down', gunIdle: 'Pistol_Idle_Loop',
  shoot: 'Pistol_Shoot', reload: 'Pistol_Reload', jab: 'Punch_Jab', cross: 'Punch_Cross', punch: 'Punch_Cross', die: 'Death01', drive: 'Driving_Loop',
  sit: 'Sitting_Idle_Loop', sitTalk: 'Sitting_Talking_Loop', sitEnter: 'Sitting_Enter', sitExit: 'Sitting_Exit', talk: 'Idle_Talking_Loop',
  hit: 'Hit_Chest', hitHead: 'Hit_Head', crouch: 'Crouch_Idle_Loop', crouchWalk: 'Crouch_Fwd_Loop', roll: 'Roll', dance: 'Dance_Loop',
  interact: 'Interact', pickup: 'PickUp_Table', push: 'Push_Loop', swing: 'Sword_Attack', kneel: 'Fixing_Kneeling', phone: 'Idle_TalkingPhone_Loop',
  wave: 'Spell_Simple_Shoot', cower: 'Crouch_Idle_Loop', formalWalk: 'Walk_Formal_Loop', foldArms: 'Idle_FoldArms_Loop', nod: 'Yes', shake: 'Idle_No_Loop',
  throw: 'OverhandThrow', carry: 'Walk_Carry_Loop', torch: 'Idle_Torch_Loop', eat: 'Consume', lean: 'Idle_Rail_Loop', leanCall: 'Idle_Rail_Call',
  knockback: 'Hit_Knockback', getUp: 'LayToIdle', open: 'Chest_Open',
};
// more names for the same clips (story scripts)
const ALIAS = { armsCrossed: 'foldArms', phoneCall: 'phone', drink: 'eat', sitTalking: 'sitTalk', yes: 'nod', no: 'shake' };
// natural speed of each locomotion clip in m/s (measured from the stride length in the clips)
const GAIT = { walk: 1.45, jog: 3.9, sprint: 6.6 };

/** Load and prepare the people once. Call before creating Characters. */
export function preloadHumans() {
  if (ASSET) return Promise.resolve(ASSET);
  LOADING ||= load();
  return LOADING;
}

async function load() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const url = (f) => `${BASE}models/${f}`;
  const [m, f, anim] = await Promise.all([loader.loadAsync(url('people_m.glb')), loader.loadAsync(url('people_f.glb')), loader.loadAsync(url('anims.glb'))]);
  anim.scene.updateMatrixWorld(true);
  const animPelvis = anim.scene.getObjectByName('pelvis').getWorldPosition(new THREE.Vector3()).y;
  ASSET = { m: prepareBody(m, anim.animations, animPelvis), f: prepareBody(f, anim.animations, animPelvis) };
  return ASSET;
}

function prepareBody(gltf, animations, animPelvis) {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const parts = {};
  let skeleton = null;
  const maps = {};
  scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const g = o.geometry;
    parts[o.name] = g;
    skeleton ||= o.skeleton;
    const name = o.material.name, map = o.material.map;
    if (map) { map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4; maps[name] = map; }
  });
  // every face part carries the same morph targets (zeros where nothing moves) so they merge
  for (const [k, g] of Object.entries(parts)) {
    if (!FACE_PARTS.test(k) || /_lod$/.test(k)) continue;
    const n = g.attributes.position.count;
    if (!g.morphAttributes.position?.length) g.morphAttributes.position = MORPHS.map(() => new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.morphTargetsRelative = true;
  }
  const extras = gltf.parser.json.extras || {};
  const rig = scene.getObjectByName('rig');
  let ref = null;
  scene.traverse((o) => { if (o.isSkinnedMesh && /^body_(tee|top)$/.test(o.name)) ref = o; });
  const box = new THREE.Box3().setFromObject(ref);
  scene.traverse((o) => { if (o.isSkinnedMesh && /^head$/.test(o.name)) box.union(new THREE.Box3().setFromObject(o)); });
  const pelvis = rig.getObjectByName('pelvis').getWorldPosition(new THREE.Vector3()).y;
  const k = pelvis / animPelvis;
  const clips = {};
  for (const [key, n] of Object.entries(CLIPS)) {
    const c = animations.find((a) => a.name === n);
    if (!c) continue;
    const cc = c.clone();
    for (const t of cc.tracks) if (t.name === 'pelvis.position') for (let i = 0; i < t.values.length; i++) t.values[i] *= k;
    clips[key] = cc;
  }
  Object.assign(clips, gestureClips(rig, skeleton, clips));
  const only = (clip, re, tag) => new THREE.AnimationClip(`${clip.name}_${tag}`, clip.duration, clip.tracks.filter((t) => re.test(t.name.split('.')[0])));
  const layered = {};
  for (const key of ['aim', 'aimUp', 'aimDown', 'shoot', 'reload', 'gunIdle', 'jab', 'cross', 'swing', 'phone', 'wave', 'throw', 'torch', 'eat']) if (clips[key]) layered[key] = only(clips[key], UPPER, 'upper');
  for (const key of ['idle', 'walk', 'jog', 'sprint']) if (clips[key]) layered[`${key}Legs`] = only(clips[key], LOWER_BONES, 'lower');
  const lin = extras.skinAvg || [0.35, 0.2, 0.13];
  return {
    rig, parts, maps, clips, layered, boneNames: skeleton.bones.map((b) => b.name), boneInverses: skeleton.boneInverses,
    height: box.max.y - box.min.y, minY: box.min.y, merged: new Map(), skinAvg: new THREE.Color(lin[0], lin[1], lin[2]), info: extras.bones || {},
  };
}

// ----------------------------------------------------------------------------- gestures
// Poses are arm directions in the body's frame (x left, y up, z forward; arms mirrored for the left
// side), solved onto the bones over the idle clip so the body keeps breathing. A gesture key:
// { t, r: {up, fore, twist}, l: {...}, head: [yaw, pitch], spine: [yaw, pitch] }.
const D = (x, y, z) => new THREE.Vector3(x, y, z).normalize();
const REST_ARM = null; // arm left as the idle clip has it
const GESTURES = {
  // conversation beats: one or both forearms come up and open, palms up, then settle
  talkGesture1: { loop: true, dur: 3.2, keys: [
    { t: 0, r: { up: D(0.25, -0.95, 0.25), fore: D(0.35, -0.1, 0.95), twist: 1.2 } },
    { t: 0.8, r: { up: D(0.35, -0.9, 0.3), fore: D(0.7, 0.05, 0.75), twist: 1.5 } },
    { t: 1.6, r: { up: D(0.25, -0.95, 0.25), fore: D(0.3, -0.05, 0.95), twist: 1.1 } },
    { t: 2.4, r: { up: D(0.3, -0.92, 0.28), fore: D(0.55, 0.1, 0.85), twist: 1.4 } },
  ] },
  talkGesture2: { loop: true, dur: 3.6, keys: [
    { t: 0, r: { up: D(0.2, -0.95, 0.25), fore: D(0.25, -0.1, 0.96), twist: 1.2 }, l: { up: D(0.2, -0.95, 0.25), fore: D(0.25, -0.1, 0.96), twist: 1.2 } },
    { t: 0.9, r: { up: D(0.32, -0.9, 0.3), fore: D(0.65, 0.1, 0.75), twist: 1.6 }, l: { up: D(0.32, -0.9, 0.3), fore: D(0.65, 0.1, 0.75), twist: 1.6 } },
    { t: 1.8, r: { up: D(0.2, -0.95, 0.28), fore: D(0.2, -0.05, 0.97), twist: 1.1 }, l: { up: D(0.22, -0.95, 0.25), fore: D(0.3, -0.15, 0.94), twist: 1.2 } },
    { t: 2.7, r: { up: D(0.28, -0.92, 0.3), fore: D(0.45, 0.05, 0.9), twist: 1.3 }, l: { up: D(0.25, -0.93, 0.28), fore: D(0.4, 0.0, 0.92), twist: 1.3 } },
  ] },
  talkGesture3: { loop: true, dur: 2.8, keys: [ // explaining with the left hand
    { t: 0, l: { up: D(0.22, -0.95, 0.22), fore: D(0.3, -0.05, 0.95), twist: 1.3 } },
    { t: 0.7, l: { up: D(0.3, -0.9, 0.3), fore: D(0.2, 0.25, 0.95), twist: 0.6 } },
    { t: 1.4, l: { up: D(0.25, -0.94, 0.25), fore: D(0.45, -0.05, 0.9), twist: 1.4 } },
    { t: 2.1, l: { up: D(0.3, -0.9, 0.3), fore: D(0.25, 0.2, 0.95), twist: 0.7 } },
  ] },
  handsOnHips: { loop: true, dur: 4, keys: [
    { t: 0, r: { up: D(0.75, -0.6, -0.25), fore: D(-0.55, -0.75, 0.2), twist: -0.4 }, l: { up: D(0.75, -0.6, -0.25), fore: D(-0.55, -0.75, 0.2), twist: -0.4 } },
    { t: 2, r: { up: D(0.74, -0.62, -0.22), fore: D(-0.55, -0.76, 0.2), twist: -0.4 }, l: { up: D(0.76, -0.6, -0.26), fore: D(-0.54, -0.75, 0.22), twist: -0.4 }, spine: [0.04, 0] },
  ] },
  point: { loop: false, dur: 2.2, hold: [0.35, 1.7], keys: [
    { t: 0, r: { up: D(0.25, -0.1, 0.96), fore: D(0.2, -0.05, 0.98), twist: 0 }, point: true, head: [0, -0.05] },
  ] },
  pointLoop: { loop: true, dur: 2, keys: [
    { t: 0, r: { up: D(0.25, -0.1, 0.96), fore: D(0.2, -0.05, 0.98), twist: 0 }, point: true },
    { t: 1, r: { up: D(0.24, -0.08, 0.97), fore: D(0.2, -0.03, 0.98), twist: 0 }, point: true },
  ] },
  checkPhone: { loop: true, dur: 4, prop: 'phone', keys: [
    { t: 0, r: { up: D(0.18, -0.97, 0.15), fore: D(-0.2, 0.25, 0.95), twist: 1.6 }, head: [0, 0.45] },
    { t: 2, r: { up: D(0.17, -0.97, 0.16), fore: D(-0.22, 0.27, 0.94), twist: 1.6 }, head: [0.03, 0.47] },
  ] },
  shrug: { loop: false, dur: 1.6, hold: [0.35, 1.0], keys: [
    { t: 0, r: { up: D(0.35, -0.9, 0.15), fore: D(0.55, 0.1, 0.8), twist: 2.0 }, l: { up: D(0.35, -0.9, 0.15), fore: D(0.55, 0.1, 0.8), twist: 2.0 }, head: [0, -0.08], shrug: true },
  ] },
  facepalm: { loop: false, dur: 2.4, hold: [0.5, 1.8], keys: [
    { t: 0, r: { up: D(0.2, -0.45, 0.85), fore: D(-0.5, 0.75, 0.4), twist: 0.4 }, head: [0, 0.3] },
  ] },
  thinking: { loop: true, dur: 4, keys: [ // hand to chin, the other arm across
    { t: 0, r: { up: D(0.15, -0.85, 0.45), fore: D(-0.35, 0.8, 0.45), twist: 0.6 }, l: { up: D(0.12, -0.97, 0.2), fore: D(-0.75, 0.0, 0.66), twist: 0.4 }, head: [0, 0.12] },
    { t: 2, r: { up: D(0.15, -0.86, 0.44), fore: D(-0.35, 0.82, 0.42), twist: 0.6 }, l: { up: D(0.12, -0.97, 0.2), fore: D(-0.75, 0.02, 0.66), twist: 0.4 }, head: [0.05, 0.1] },
  ] },
  lookAround: { loop: false, dur: 4.5, hold: [0.6, 3.9], keys: [
    { t: 0, head: [0.7, 0], spine: [0.15, 0] },
    { t: 1.6, head: [0.7, -0.05], spine: [0.15, 0] },
    { t: 2.2, head: [-0.75, 0.02], spine: [-0.15, 0] },
    { t: 3.8, head: [-0.7, 0], spine: [-0.15, 0] },
  ] },
  shiftWeight: { loop: false, dur: 3.5, hold: [0.8, 2.7], keys: [{ t: 0, hip: 0.035, spine: [0, 0], head: [0.1, 0] }] },
  sitTable: { loop: true, base: 'sit', dur: 4, keys: [ // seated, forearms resting on a table in front
    { t: 0, r: { up: D(0.15, -0.75, 0.65), fore: D(-0.35, -0.05, 0.94), twist: 0.2 }, l: { up: D(0.15, -0.75, 0.65), fore: D(-0.35, -0.05, 0.94), twist: 0.2 }, spine: [0, 0.12] },
    { t: 2, r: { up: D(0.16, -0.74, 0.65), fore: D(-0.34, -0.04, 0.94), twist: 0.2 }, l: { up: D(0.15, -0.76, 0.64), fore: D(-0.36, -0.05, 0.93), twist: 0.2 }, spine: [0.02, 0.13] },
  ] },
  sitTableTalk: { loop: true, base: 'sit', dur: 3.2, keys: [
    { t: 0, r: { up: D(0.15, -0.75, 0.65), fore: D(-0.3, -0.05, 0.95), twist: 0.2 }, l: { up: D(0.15, -0.75, 0.65), fore: D(-0.35, -0.05, 0.94), twist: 0.2 }, spine: [0, 0.1] },
    { t: 1, r: { up: D(0.25, -0.75, 0.6), fore: D(0.4, 0.25, 0.88), twist: 1.4 }, l: { up: D(0.15, -0.75, 0.65), fore: D(-0.35, -0.05, 0.94), twist: 0.2 }, spine: [0, 0.08] },
    { t: 2.1, r: { up: D(0.18, -0.75, 0.63), fore: D(-0.1, 0.05, 0.99), twist: 0.9 }, l: { up: D(0.2, -0.75, 0.63), fore: D(0.2, 0.15, 0.97), twist: 1.1 }, spine: [0, 0.1] },
  ] },
  wave2: { loop: false, dur: 2.2, hold: [0.35, 1.8], keys: [ // a friendly wave, hand up by the head
    { t: 0, r: { up: D(0.85, 0.35, 0.3), fore: D(0.25, 0.95, 0.1), twist: 0 } },
    { t: 0.6, r: { up: D(0.85, 0.35, 0.3), fore: D(0.5, 0.85, 0.1), twist: 0 } },
    { t: 1.0, r: { up: D(0.85, 0.35, 0.3), fore: D(0.1, 0.98, 0.1), twist: 0 } },
    { t: 1.4, r: { up: D(0.85, 0.35, 0.3), fore: D(0.5, 0.85, 0.1), twist: 0 } },
  ] },
};
void REST_ARM;

/** Build the gesture clips for one rig from the idle clip. */
function gestureClips(rig0, skeleton, clips) {
  const idle = clips.idle;
  if (!idle) return {};
  const out = {};
  const holder = new THREE.Group();
  const rig = rig0.clone(true);
  holder.add(rig);
  const bone = (n) => rig.getObjectByName(n);
  const mixer = new THREE.AnimationMixer(holder);
  let act = null, baseClip = idle;
  const names = skeleton.bones.map((b) => b.name);
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
  const dirOf = (b, c) => c.getWorldPosition(v2).sub(b.getWorldPosition(v1)).normalize();
  const childOf = (b) => b.children.find((c) => c.isBone);
  // rotate a bone so its direction (to its first child) becomes `t`, in world space
  const aimBone = (b, t) => {
    const d = dirOf(b, childOf(b)).clone();
    const delta = q1.setFromUnitVectors(d, t);
    const wq = b.getWorldQuaternion(q2).premultiply(delta);
    const pq = b.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    b.quaternion.copy(pq.multiply(wq));
    b.updateMatrixWorld(true);
  };
  const twistBone = (b, ang) => {
    if (!ang) return;
    const axis = dirOf(b, childOf(b)).clone();
    const wq = b.getWorldQuaternion(q2).premultiply(q1.setFromAxisAngle(axis, ang));
    const pq = b.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    b.quaternion.copy(pq.multiply(wq));
    b.updateMatrixWorld(true);
  };
  const rotWorld = (b, axis, ang) => {
    if (!ang) return;
    const wq = b.getWorldQuaternion(q2).premultiply(q1.setFromAxisAngle(axis, ang));
    const pq = b.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    b.quaternion.copy(pq.multiply(wq));
    b.updateMatrixWorld(true);
  };
  const Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);
  // pose one key on the current (idle) pose
  const apply = (k) => {
    if (k.hip) { const p = bone('pelvis'); p.position.x += k.hip; p.updateMatrixWorld(true); }
    if (k.spine) { rotWorld(bone('spine_02'), Y, k.spine[0]); rotWorld(bone('spine_02'), X, k.spine[1]); }
    for (const side of ['r', 'l']) {
      const a = k[side];
      if (!a) continue;
      const m = side === 'l' ? 1 : -1; // +x is the character's left
      const flip = (v) => new THREE.Vector3(v.x * m, v.y, v.z);
      if (k.shrug) rotWorld(bone(`clavicle_${side}`), new THREE.Vector3(0, 0, 1), -0.18 * m);
      aimBone(bone(`upperarm_${side}`), flip(a.up));
      aimBone(bone(`lowerarm_${side}`), flip(a.fore));
      twistBone(bone(`lowerarm_${side}`), (a.twist || 0) * -m);
      if (k.point && side === 'r') {
        // index straight, the other fingers curled into the palm
        const hand = bone('hand_r');
        const fwd = dirOf(hand, bone('middle_01_r')).clone();
        const side3 = new THREE.Vector3().crossVectors(fwd, Y).normalize();
        for (const f of ['middle', 'ring', 'pinky']) for (const s of ['01', '02', '03']) rotWorld(bone(`${f}_${s}_r`), side3, s === '01' ? 1.2 : 1.1);
        for (const s of ['01', '02', '03']) aimBone(bone(`index_${s}_r`), dirOf(bone('lowerarm_r'), hand).clone());
        rotWorld(bone('thumb_02_r'), side3, 0.5);
      }
    }
    if (k.head) { rotWorld(bone('neck_01'), Y, k.head[0] * 0.4); rotWorld(bone('Head'), Y, k.head[0] * 0.6); rotWorld(bone('neck_01'), X, k.head[1] * 0.4); rotWorld(bone('Head'), X, k.head[1] * 0.6); }
  };
  const sampleRest = (t) => { act.time = t % baseClip.duration; mixer.update(0); holder.updateMatrixWorld(true); };
  const snapshot = () => names.map((n) => { const b = bone(n); return [b.quaternion.clone(), n === 'pelvis' ? b.position.clone() : null]; });
  for (const [name, G] of Object.entries(GESTURES)) {
    const keys = G.keys, dur = G.dur;
    baseClip = clips[G.base] || idle;
    mixer.stopAllAction();
    act = mixer.clipAction(baseClip).play();
    const FPS = 10, N = Math.round(dur * FPS);
    const times = [], frames = [];
    for (let s = 0; s <= N; s++) {
      const t = (s / N) * dur;
      // key pose at t: blend between the two surrounding keys (looping for loops)
      let a = keys[0], b = keys[0], u = 0;
      for (let i = 0; i < keys.length; i++) {
        const k0 = keys[i], k1 = keys[(i + 1) % keys.length];
        const t1 = i + 1 < keys.length ? k1.t : (G.loop ? dur : dur + 1);
        if (t >= k0.t && t <= t1) { a = k0; b = i + 1 < keys.length || G.loop ? k1 : k0; u = (t - k0.t) / Math.max(1e-3, t1 - k0.t); break; }
      }
      u = u * u * (3 - 2 * u);
      sampleRest(t);
      const rest = snapshot();
      apply(a); const pa = snapshot();
      sampleRest(t); apply(b); const pb = snapshot();
      // one-shots fade in and out of the idle
      let env = 1;
      if (!G.loop && G.hold) env = t < G.hold[0] ? t / G.hold[0] : t > G.hold[1] ? Math.max(0, (dur - t) / (dur - G.hold[1])) : 1;
      env = env * env * (3 - 2 * env);
      frames.push(names.map((n, i) => {
        const q = pa[i][0].clone().slerp(pb[i][0], u);
        const qq = rest[i][0].clone().slerp(q, env);
        let p = null;
        if (rest[i][1]) p = rest[i][1].clone().lerp(pa[i][1].clone().lerp(pb[i][1], u), env);
        return [qq, p];
      }));
      times.push(t);
    }
    const tracks = [];
    names.forEach((n, i) => {
      const vals = new Float32Array(frames.length * 4);
      frames.forEach((f, s) => f[i][0].toArray(vals, s * 4));
      tracks.push(new THREE.QuaternionKeyframeTrack(`${n}.quaternion`, times, vals));
      if (n === 'pelvis') {
        const pv = new Float32Array(frames.length * 3);
        frames.forEach((f, s) => f[i][1].toArray(pv, s * 3));
        tracks.push(new THREE.VectorKeyframeTrack(`${n}.position`, times, pv));
      }
    });
    const clip = new THREE.AnimationClip(name, dur, tracks);
    clip.userData = { prop: G.prop || null, base: G.base || null, loop: !!G.loop };
    out[name] = clip;
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(holder);
  return out;
}

// one geometry per combination of parts, shared by everyone wearing it
function mergedParts(A, names) {
  const key = names.join('+');
  let g = A.merged.get(key);
  if (g) return g;
  const geos = names.map((n) => A.parts[n]).filter(Boolean);
  g = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
  if (!g) return null;
  if (g.morphAttributes.position?.length) g.morphAttributes.position.forEach((a, i) => { a.name = MORPHS[i]; });
  A.merged.set(key, g);
  return g;
}

// ----------------------------------------------------------------------------- the shader
const col = (c) => new THREE.Color(c ?? '#888');
const PATTERNS = { none: 0, dots: 1, stripes: 2, check: 3, block: 4, paisley: 5 };
const BEARDS = { none: 0, stubble: 1, short: 2, full: 3 };

/**
 * Skin colours from looks, made believable: a little less saturated and less red than the hex
 * (older looks and photos sampled in shade tend to orange), never darker than a deep brown.
 */
function naturalSkin(hex) {
  const c = col(hex), hsl = {};
  c.getHSL(hsl, THREE.SRGBColorSpace);
  hsl.h = THREE.MathUtils.clamp(hsl.h, 0.05, 0.085); // between red-brown and olive
  hsl.s = Math.min(hsl.s, 0.5);
  hsl.l = THREE.MathUtils.clamp(hsl.l, 0.25, 0.8);
  return c.setHSL(hsl.h, hsl.s, hsl.l, THREE.SRGBColorSpace);
}

const LUM = (c) => 0.3 * c.r + 0.55 * c.g + 0.15 * c.b;
function skinTint(tint, avg) {
  const k = LUM(tint) / LUM(avg);
  const hue = new THREE.Color(tint.r / avg.r, tint.g / avg.g, tint.b / avg.b).multiplyScalar(1 / k);
  return new THREE.Color(1, 1, 1).lerp(hue, 0.35).multiplyScalar(k * 0.36);
}

function personUniforms(A, L) {
  const tint = naturalSkin(L.skin); // linear working colour
  const avg = A.skinAvg;
  const hijab = L.hijab || L.dupatta || L.shirt;
  return {
    hairMap: { value: A.maps.hair },
    faceMap: { value: A.maps.eyes },
    // keep most of the photo's own skin hue (real skin is redder in linear light than hex pickers
    // suggest), take the look's brightness and a third of its hue; albedo is darker than a lit
    // photograph (real skin reflects 25-45 %)
    cTint: { value: skinTint(tint, avg) },
    cTop: { value: col(L.shirt) }, cBottom: { value: col(L.pants) }, cShoes: { value: col(L.shoes) }, cSole: { value: col(L.sole ?? (L.shoesKind === 'sandal' ? '#2a1d14' : '#e8e6e0')) },
    cHair: { value: col(L.hair) }, cHijab: { value: col(hijab) }, cDupatta: { value: col(L.dupatta || hijab) }, cHat: { value: col(L.capColor || '#1d2433') }, cBag: { value: col(L.bag || '#333') },
    cPrint: { value: col(L.print || L.dupatta || '#ffffff') }, cSock: { value: col(L.socks || '#e8e8e4') }, cWatch: { value: col(L.watch || '#1d1d1f') },
    uPattern: { value: PATTERNS[L.pattern] || 0 }, uDenim: { value: L.denim === false ? 0 : 1 }, uBeard: { value: BEARDS[L.beardStyle] ?? (L.beard ? 3 : 0) },
    uFace: { value: new THREE.Vector4(0, A.info.mouthY ?? 1.5, A.info.headZ ?? 0, A.info.eyeY ?? 1.58) },
    uExpr: { value: 0 },
    uPlacket: { value: new THREE.Vector3(L.placket || 0, (A.info.neckY ?? 1.43) - 0.04, L.placket === 2 ? (A.info.chestY ?? 1.2) - 0.1 : (A.info.pelvisY ?? 0.9) - 0.04) },
  };
}

const VERT_HEAD = `#include <common>
attribute float _region;
flat varying int vRegion;
varying vec3 vBind;`;

const FRAG_HEAD = `#include <common>
uniform sampler2D hairMap, faceMap;
uniform vec3 cTint, cTop, cBottom, cShoes, cSole, cHair, cHijab, cDupatta, cHat, cBag, cPrint, cSock, cWatch;
uniform int uPattern, uDenim, uBeard;
uniform vec4 uFace; // x unused, y mouth height, z head z, w eye height (bind space)
uniform vec3 uPlacket; // x: 0 none, 1 shirt, 2 kurta; y top, z bottom (bind space)
flat varying int vRegion;
varying vec3 vBind;
float gSkin = 0.0; // 1 on skin: wrapped, reddened diffuse in the light loop
float hash3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
vec3 printed(vec3 base, vec3 p) {
  if (uPattern == 1) { vec3 q = fract(p * 28.0) - 0.5; return mix(base, cPrint, smoothstep(0.17, 0.12, length(q.xy + q.z * 0.3))); }
  if (uPattern == 2) return mix(base, cPrint, step(0.72, fract(p.y * 30.0)));
  if (uPattern == 3) { vec2 q = step(0.82, fract(p.xy * 16.0 + p.z * 4.0)); return mix(base, cPrint, max(q.x, q.y) * 0.85); }
  if (uPattern == 4) return mix(base, cPrint, smoothstep(0.02, 0.0, abs(p.y - 0.72)) + smoothstep(0.035, 0.0, abs(p.y - 0.6)));
  if (uPattern == 5) { float n = vnoise(p * 40.0) * 0.6 + vnoise(p * 90.0) * 0.4; return mix(base, cPrint, smoothstep(0.62, 0.7, n) * 0.9); }
  return base;
}
// beard coverage on the lower face (bind space): 0..1
float beardMask(vec3 p) {
  float line = uFace.y + 0.025 + 0.05 * smoothstep(0.035, 0.075, abs(p.x)); // moustache up to the sideburns
  float below = smoothstep(line + 0.012, line - 0.006, p.y);
  float front = smoothstep(uFace.z - 0.01, uFace.z + 0.02, p.z);
  float lips = smoothstep(0.85, 1.3, length(vec2(p.x / 0.023, (p.y - uFace.y) / 0.0095)));
  float neck = smoothstep(uFace.y - 0.11, uFace.y - 0.08, p.y);
  return below * front * mix(1.0, lips, step(uFace.z + 0.05, p.z)) * neck;
}`;

// diffuse wrap and a red scatter for skin (cheap subsurface): patched into the physical light loop
const LIGHTS = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  'vec3 irradiance = dotNL * directLight.color;',
  `float wrapNL = saturate( ( dot( geometryNormal, directLight.direction ) + 0.45 ) / 1.45 );
	vec3 sss = vec3( wrapNL ) * vec3( 1.0, 0.72, 0.6 ) + vec3( dotNL ) * vec3( 0.0, 0.28, 0.4 );
	vec3 irradiance = mix( vec3( dotNL ), sss, gSkin ) * directLight.color;`,
);

const MAP_FRAGMENT = `
vec3 cl;
float rough = 0.85, metal = 0.0, alpha = 1.0;
int r = vRegion;
if (r == 0 || r == 17 || r == 19) {
  vec3 tx = texture2D(map, vMapUv).rgb;
  cl = tx * cTint;
  // tone mapping greys bright warm colours: give skin back some saturation
  cl = max(vec3(0.0), mix(vec3(dot(cl, vec3(0.3, 0.55, 0.15))), cl, 1.3));
  gSkin = 1.0;
  rough = 0.56;
  // stubble / beard painted under the shells
  if (uBeard > 0) { float m = beardMask(vBind); float d = uBeard == 1 ? 0.35 : 0.6; cl = mix(cl, cl * cHair * 3.0, m * d * (0.6 + 0.4 * vnoise(vBind * 900.0))); rough = mix(rough, 0.7, m); }
  if (r >= 17) {
    // beard strands: two shell layers cut into hairs by noise, thinner on the outer one and at the edges
    // ragged edges: the coverage itself is broken up by a coarser noise
    float m = beardMask(vBind) * (uBeard >= 2 ? 1.0 : 0.0) * (0.75 + 0.5 * vnoise(vBind * 160.0));
    float n = vnoise(vBind * vec3(2600.0, 900.0, 2600.0)) * 0.7 + vnoise(vBind * vec3(700.0, 300.0, 700.0)) * 0.3;
    float dens = smoothstep(0.15, 0.9, m) * (uBeard == 3 ? 0.8 : 0.58) * (r == 19 ? 0.65 : 1.0);
    if (n > dens) discard;
    cl = cHair * (0.8 + 1.1 * n) + 0.018; gSkin = 0.0; rough = 0.7;
  }
}
else if (r == 5) {
  vec4 h = texture2D(hairMap, vMapUv);
  if (h.a < 0.5) discard;
  // strands: the texture's own light and dark (relative to its mean) over the hair colour
  float l = dot(h.rgb, vec3(0.3, 0.55, 0.15));
  cl = cHair * clamp(0.25 + l * 9.0, 0.25, 2.6);
  rough = 0.62;
}
else if (r == 6 || r == 13) {
  vec4 b = texture2D(faceMap, vMapUv);
  if (b.a < 0.35) discard;
  cl = r == 13 ? vec3(0.015) : mix(cHair, vec3(0.02), 0.3) * (0.7 + 0.6 * (1.0 - dot(b.rgb, vec3(0.33))));
  rough = 0.75;
}
else if (r == 7) {
  // irises: the dark brown of most Pakistani eyes, from the texture's pattern
  vec4 e = texture2D(faceMap, vMapUv);
  if (e.a < 0.5) discard; // the clear cornea shell of the hd eyes
  cl = e.rgb;
  float sat = max(cl.r, max(cl.g, cl.b)) - min(cl.r, min(cl.g, cl.b));
  float lum = dot(cl, vec3(0.3, 0.55, 0.15));
  cl = mix(cl * vec3(0.8, 0.78, 0.76), vec3(0.045, 0.028, 0.018) * (0.5 + 5.0 * lum), smoothstep(0.02, 0.08, sat));
  rough = 0.05;
}
else if (r == 14) { cl = texture2D(faceMap, vMapUv).rgb; cl = mix(cl, vec3(0.62, 0.58, 0.5), 0.35) * 0.6; rough = 0.35; }
else if (r == 15) { cl = vec3(0.32, 0.1, 0.1); rough = 0.4; }
else {
  cl = r == 1 ? cTop : r == 2 ? cBottom : r == 3 ? cShoes : r == 4 ? cSole : r == 8 ? cHijab : r == 9 ? cHat : r == 10 ? cBag : r == 12 ? cSock : r == 16 ? cWatch : r == 18 ? cDupatta : vec3(0.03);
  if (r == 1) cl = printed(cl, vBind);
  if (r == 1 && uPlacket.x > 0.5 && vBind.z > 0.03 && vBind.y < uPlacket.y && vBind.y > uPlacket.z) {
    // the button placket: two stitched edges and buttons every 8.5 cm
    float ax = abs(vBind.x);
    cl *= 1.0 - 0.18 * smoothstep(0.0025, 0.0, abs(ax - 0.014));
    float by = mod(uPlacket.y - vBind.y - 0.03, 0.085);
    float bd = length(vec2(vBind.x, (by - 0.0425)));
    cl = mix(cl, cl * 0.55 + 0.12, smoothstep(0.0055, 0.004, bd));
  }
  if (r == 18) {
    // dupatta: a printed border along both edges and a fine print
    float e = min(vMapUv.y, 1.0 - vMapUv.y);
    cl = mix(cl, cPrint, smoothstep(0.1, 0.07, e) * 0.85);
    if (uPattern > 0) cl = printed(cl, vBind * 1.3);
  }
  if (r == 3) rough = 0.45; if (r == 11) { rough = 0.2; metal = 0.6; } if (r == 10) rough = 0.65; if (r == 16) { rough = 0.3; metal = 0.5; }
  // weave: fine noise, denim twill on jeans, soft folds
  float weave = (vnoise(vBind * 900.0) - 0.5) * 0.08;
  if (r == 2 && uDenim == 1) weave += (step(0.5, fract((vBind.x + vBind.y + vBind.z) * 420.0)) - 0.5) * 0.06 + (vnoise(vBind * vec3(30.0, 4.0, 30.0)) - 0.5) * 0.18;
  float fold = 0.95 + 0.05 * sin(vBind.y * 38.0 + sin(vBind.x * 23.0) * 1.5);
  cl *= (1.0 + weave) * (r == 1 || r == 2 || r == 8 || r == 18 ? fold : 1.0);
}
if (!gl_FrontFacing && (r == 0 || r == 14 || r == 15 || r >= 17 && r != 18)) { cl = vec3(0.05, 0.015, 0.015); rough = 1.0; metal = 1.0; gSkin = 0.0; } // inside the mouth: no shine
diffuseColor.rgb *= cl;`;

function personMaterial(A, L, u, side = THREE.FrontSide) {
  const m = new THREE.MeshStandardMaterial({ map: A.maps.skin, roughness: 0.8, metalness: 0, side });
  m.userData.uniforms = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', VERT_HEAD)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRegion = int(_region + 0.5);\nvBind = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', FRAG_HEAD)
      .replace('#include <lights_physical_pars_fragment>', LIGHTS)
      .replace('#include <map_fragment>', MAP_FRAGMENT)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = rough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = metal;')
      // skin: a bump from the photo's own detail (pores, creases); the sheen of oily skin on the T-zone
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (gSkin > 0.5) {
  float l0 = dot(texture2D(map, vMapUv).rgb, vec3(0.3, 0.55, 0.15));
  vec2 dx = dFdx(vMapUv), dy = dFdy(vMapUv);
  float lx = dot(texture2D(map, vMapUv + dx).rgb, vec3(0.3, 0.55, 0.15)) - l0;
  float ly = dot(texture2D(map, vMapUv + dy).rgb, vec3(0.3, 0.55, 0.15)) - l0;
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
  vec3 r1 = cross(py, normal), r2 = cross(normal, px);
  float det = dot(px, r1);
  vec3 grad = sign(det) * (lx * r1 + ly * r2) * 0.005;
  normal = normalize(abs(det) * normal - grad);
}`);
  };
  m.customProgramCacheKey = () => 'lums-person-mh1';
  return m;
}

/** Depth material for shadows that cuts hair, brows and lashes out of their cards. */
function depthMaterial(A, u) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: A.maps.hair });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.hairMap = u.hairMap; sh.uniforms.faceMap = u.faceMap;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float _region;\nflat varying int vRegion;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRegion = int(_region + 0.5);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D hairMap, faceMap;\nflat varying int vRegion;')
      .replace('#include <map_fragment>', `if (vRegion == 5 && texture2D(hairMap, vMapUv).a < 0.5) discard;
if (vRegion == 6 || vRegion == 13 || vRegion == 17 || vRegion == 19) discard;`)
      .replace('#include <alphatest_fragment>', '');
  };
  m.customProgramCacheKey = () => 'lums-person-depth';
  return m;
}

// ----------------------------------------------------------------------------- props
let PHONE = null;
function phoneMesh() {
  if (!PHONE) {
    // a 15 cm x 7.2 cm x 8 mm phone (typical 6.1" handset), dark glass on a coloured case
    const body = new THREE.BoxGeometry(0.072, 0.15, 0.008);
    const screen = new THREE.BoxGeometry(0.066, 0.142, 0.001); screen.translate(0, 0, 0.0045);
    const g = mergeGeometries([body, screen], true);
    PHONE = { g, m: [new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.5, metalness: 0.2 }), new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.08, metalness: 0.1, emissive: 0x1a2a3a, emissiveIntensity: 0.25 })] };
  }
  const m = new THREE.Mesh(PHONE.g, PHONE.m);
  m.castShadow = true;
  return m;
}

// ----------------------------------------------------------------------------- dressing
const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };
const HAIR_M = ['short02', 'short04', 'short01', 'short03'];
const HAIR_F = ['long01', 'ponytail01', 'braid01', 'bob01'];
// older look names -> the new hair styles
const HAIR_ALIAS = { parted: 'short02', buzzed: 'short04', buzz: 'short04', short: 'short02', long: 'long01', buns: 'ponytail01', ponytail: 'ponytail01', braid: 'braid01', bob: 'bob01', side: 'short01', messy: 'short03' };

/** Fill in a look's outfit, hair and part list from the (older, colour-only) look fields. */
export function resolveLook(look = {}) {
  const L = {
    skin: '#b88d6e', shirt: '#2f5f8a', pants: '#2b3443', shoes: '#e9e9e9', hair: '#1c1612',
    hairStyle: look.female || look.sex === 'f' ? 'long' : 'short', beard: false, dupatta: null, bag: '#3a3a3a', height: look.female ? 1.62 : 1.75, build: 1, ...look,
  };
  const female = !!L.female || L.hairStyle === 'long' && L.female !== false && !L.beard && L.sex !== 'm' || L.sex === 'f';
  L.female = female;
  const seed = L.seed ?? hashStr(JSON.stringify([L.shirt, L.pants, L.skin, L.hair]));
  let outfit = L.outfit;
  if (!outfit) {
    if (female) outfit = L.kameez ? (L.pants === L.shirt || L.shalwar ? 'kameez' : 'kurti') : 'top';
    else if (L.guard) outfit = 'guard';
    else if (L.kameez) outfit = L.pants === L.shirt || L.shalwar ? 'kameez' : 'kurta';
    else outfit = L.sleeves === 'short' ? 'tee' : 'shirt';
  }
  L.outfit = outfit;
  const body = { tee: 'tee', shirt: 'shirt', kurta: 'kurta', kameez: 'shalwar', guard: 'guard', top: 'top', kurti: 'kurti' }[outfit] || (female ? 'top' : 'shirt');
  const skirt = outfit === 'kameez' ? 'skirt_kameez' : outfit === 'kurta' || outfit === 'kurti' ? 'skirt_kurta' : null;
  L.shoesKind = outfit === 'kameez' || outfit === 'kurti' ? 'sandal' : 'shoe';
  if (L.denim === undefined) L.denim = outfit === 'tee' || outfit === 'top' || outfit === 'kurta' || (outfit === 'kurti' && !/^#(1d|f0|2b)/i.test(L.pants));
  const parts = [`body_${body}`];
  if (skirt) parts.push(skirt);
  if (!female) {
    if (outfit === 'shirt' || outfit === 'guard') parts.push('collar_shirt');
    else if (outfit === 'kurta' || outfit === 'kameez') parts.push('collar_band');
  }
  // buttons down the front: shirts all the way, kurtas and kameez to the chest
  L.placket ??= female ? 0 : outfit === 'shirt' || outfit === 'guard' ? 1 : outfit === 'kurta' || outfit === 'kameez' ? 2 : 0;
  const face = ['head', 'eyes', 'lashes', `brows_${L.brows ?? (seed > 0.5 ? 1 : 0)}`, 'mouth'];
  let hair = L.hairCut;
  if (hair && HAIR_ALIAS[hair]) hair = HAIR_ALIAS[hair];
  if (!hair) {
    if (female) hair = HAIR_ALIAS[L.hairStyle] || HAIR_F[Math.floor(seed * 4)];
    else hair = L.hairStyle === 'bald' ? null : L.hairStyle === 'buzz' || L.hairStyle === 'cap' ? 'short04' : HAIR_M[Math.floor(seed * 3)];
  }
  if (hair && !(female ? HAIR_F : HAIR_M).includes(hair)) hair = female ? HAIR_F[0] : HAIR_M[0];
  if (L.hijab) hair = null;
  // under a cap: a man's buzzed sides are the scalp texture, a woman's hair goes in a ponytail
  if ((L.cap || L.hairStyle === 'cap') && hair) hair = female ? 'ponytail01' : null;
  if (hair) face.push(`hair_${hair}`);
  if (!female && (L.beard || L.beardStyle)) {
    L.beardStyle ||= typeof L.beard === 'string' ? L.beard : 'full';
    if (L.beardStyle !== 'stubble' && L.beardStyle !== 'none') face.push('beard');
  }
  if (L.hijab && female) parts.push('hijab');
  if (L.dupatta && female && !L.hijab) parts.push('dupatta'); // a hijab already covers the shoulders
  if (L.hairStyle === 'cap' || L.cap) parts.push('cap');
  if (L.glasses) parts.push('glasses');
  if (L.bag) parts.push('bag');
  if (L.watch) parts.push('watch');
  L.parts = parts;
  L.face = face;
  return L;
}

// a shared audio context for lip sync (created on first use)
let AUDIO = null;
const audioCtx = () => (AUDIO ||= new (window.AudioContext || window.webkitAudioContext)());
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _Y = new THREE.Vector3(0, 1, 0), _X = new THREE.Vector3(1, 0, 0);
const EXPRESSIONS = {
  neutral: {},
  smile: { smile: 0.75, browUp: 0.1 },
  happy: { smile: 1, browUp: 0.2, mouthOpen: 0.08 },
  angry: { browDown: 1, frown: 0.35, pucker: 0.12 },
  worried: { browUp: 0.95, frown: 0.35 },
  sad: { browUp: 0.7, frown: 0.75 },
  surprised: { browUp: 0.8, mouthOpen: 0.3 },
  disgust: { browDown: 0.5, frown: 0.6, smile: 0.15 },
};

export class Character {
  constructor(look = {}) {
    if (!ASSET) throw new Error('call preloadHumans() before creating characters');
    const L = (this.look = resolveLook(look));
    const sex = L.female ? 'f' : 'm';
    const A = (this.asset = ASSET[sex]);
    this.root = new THREE.Group();
    this.model = new THREE.Group();
    const s = L.height / A.height;
    this.model.scale.set(s * L.build, s, s * (0.94 + 0.06 * L.build));
    this.model.position.y = this.baseY = -A.minY * s;
    this.root.add(this.model);
    const rig = A.rig.clone(true);
    this.model.add(rig);
    const byName = new Map();
    rig.traverse((o) => { if (o.isBone) byName.set(o.name, o); });
    this.bones = byName;
    this.skeleton = new THREE.Skeleton(A.boneNames.map((n) => byName.get(n)), A.boneInverses);
    const u = (this.uniforms = personUniforms(A, L));
    this.material = personMaterial(A, L, u);
    this.faceMaterial = personMaterial(A, L, u, THREE.DoubleSide);
    const depth = depthMaterial(A, u);
    // the playable cast gets the hd parts
    const hd = (n) => (L.hd && A.parts[`${n}_hd`] ? `${n}_hd` : n);
    const nearBody = mergedParts(A, L.parts.map(hd));
    const nearFace = mergedParts(A, L.face.map(hd));
    const far = mergedParts(A, [...L.parts, ...L.face].filter((p) => A.parts[`${p}_lod`]).map((p) => `${p}_lod`));
    const mk = (g, mat) => {
      const m = new THREE.SkinnedMesh(g, mat);
      m.bind(this.skeleton, new THREE.Matrix4());
      m.castShadow = true;
      m.customDepthMaterial = depth;
      // skinned bounds do not follow the animation: a generous sphere around the standing body
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6);
      return m;
    };
    const body = mk(nearBody, this.material);
    const faceM = mk(nearFace, this.faceMaterial);
    faceM.morphTargetInfluences = MORPHS.map(() => 0);
    faceM.morphTargetDictionary = { ...MI };
    const near = new THREE.Group();
    near.add(body, faceM);
    const farM = mk(far, this.material);
    this.lod = new THREE.LOD();
    this.lod.addLevel(near, 0);
    this.lod.addLevel(farM, LOD_FAR);
    this.model.add(this.lod);
    this.mesh = body;
    this.faceMesh = faceM;
    this.meshes = [body, faceM, farM];
    const bone = (n) => byName.get(n);
    this.hips = bone('pelvis');
    this.spine = bone('spine_02');
    this.chest = bone('spine_03');
    this.neck = bone('neck_01');
    this.head = bone('Head');
    this.eyes = [bone('eye_l'), bone('eye_r')].filter(Boolean);
    this.arms = ['l', 'r'].map((side, i) => ({ shoulder: bone(`upperarm_${side}`), elbow: bone(`lowerarm_${side}`), hand: bone(`hand_${side}`), side: i ? 1 : -1 }));
    this.legs = ['l', 'r'].map((side, i) => ({ hip: bone(`thigh_${side}`), knee: bone(`calf_${side}`), side: i ? 1 : -1 }));
    this.model.updateMatrixWorld(true);
    // the body's up and side axes in the head's own frame (rest pose), for turning the eyes
    const hq = this.head.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(this.model.getWorldQuaternion(new THREE.Quaternion()));
    this.eyeAxes = [new THREE.Vector3(0, 1, 0).applyQuaternion(hq).normalize(), new THREE.Vector3(1, 0, 0).applyQuaternion(hq).normalize()];
    // a socket in the right hand whose axes match the body when aiming: +z forward, +y up
    this.socket = new THREE.Group();
    this.arms[1].hand.add(this.socket);
    this.alignSocket(A);
    // a socket for props held palm-up (phone)
    this.propSocket = new THREE.Group();
    this.arms[1].hand.add(this.propSocket);
    this.propItem = null;

    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    const add = (k, clip) => { if (!clip) return null; const a = this.mixer.clipAction(clip); this.actions[k] = a; return a; };
    for (const [k, c] of Object.entries(A.clips)) add(k, c);
    for (const [k, c] of Object.entries(A.layered)) add(k, c);
    for (const [k, v] of Object.entries(ALIAS)) if (this.actions[v] && !this.actions[k]) this.actions[k] = this.actions[v];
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
    // face and head state
    this.F = {
      talk: 0, talkOn: false, intensity: 1, syl: 0, sylT: 0, open: 0, pucker: 0, wide: 0, blinkT: 1 + Math.random() * 3, blink: 0,
      sacT: 0.5, eye: new THREE.Vector2(), eyeTo: new THREE.Vector2(), look: null, lookW: 0, yaw: 0, pitch: 0,
      expr: {}, exprTo: {}, say: null, sayT: 0, analyser: null, buf: null, amp: 0, resolve: null,
    };
    this.idleLife = true;
    this.idleT = 4 + Math.random() * 8;
  }

  /** Orient the hand socket so a held item points forward when the aim pose is played. */
  alignSocket(A) {
    const clip = A.clips.aim;
    if (!clip) return;
    const mixer = new THREE.AnimationMixer(this.model);
    mixer.clipAction(clip).play();
    mixer.update(0.01);
    this.model.updateMatrixWorld(true);
    const hand = this.arms[1].hand;
    const handQ = hand.getWorldQuaternion(new THREE.Quaternion());
    const rootQ = this.root.getWorldQuaternion(new THREE.Quaternion());
    this.socket.quaternion.copy(handQ.invert().multiply(rootQ));
    this.socket.position.set(0, 0.075, 0.02);
    this.socket.scale.setScalar(1 / this.model.scale.y);
    mixer.stopAllAction();
    mixer.uncacheRoot(this.model);
    this.skeleton.pose();
  }

  /** Put an item mesh in the right hand (or null). Items are modelled with +z forward. */
  hold(mesh) {
    if (this.item) this.socket.remove(this.item);
    this.item = mesh;
    if (mesh) this.socket.add(mesh);
  }

  /** Show a prop in the right hand: 'phone' or null. */
  prop(name) {
    if (this.propItem) { this.propSocket.remove(this.propItem); this.propItem = null; }
    if (name === 'phone') {
      const m = phoneMesh();
      // across the palm, screen towards the face (the hand bone's +y runs to the fingers)
      m.position.set(0.0, 0.07, 0.02);
      m.rotation.set(0, 0, 0);
      m.scale.setScalar(1 / this.model.scale.y);
      this.propSocket.add(m);
      this.propItem = m;
    }
  }

  /** Play a one-shot clip (punch, die, hit, reload, roll ...) or a loop (sit, talk, phone, dance, gestures). */
  play(name, { loop, fade = 0.15, then = null } = {}) {
    const a = this.actions[name];
    if (!a) return null;
    const ud = a.getClip().userData || {};
    if (loop === undefined) loop = !!ud.loop;
    if (this.oneShot && this.oneShot !== a) this.oneShot.fadeOut(fade);
    a.reset();
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    a.clampWhenFinished = !loop;
    a.setEffectiveWeight(1);
    a.fadeIn(fade).play();
    this.oneShot = a;
    this.state = loop ? name : 'oneshot';
    this.idleVariant = false;
    this.prop(ud.prop || (name === 'phone' || name === 'phoneCall' ? 'phone' : null));
    if (!loop) {
      const done = (e) => {
        if (e.action !== a) return;
        this.mixer.removeEventListener('finished', done);
        if (name !== 'die' && this.oneShot === a) { a.fadeOut(fade); this.oneShot = null; this.state = 'loco'; this.prop(null); }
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
    this.idleVariant = false;
    this.prop(null);
  }

  /** Hand the bones to a ragdoll (true) or give them back to the animation (false). */
  setRagdoll(on) {
    this.ragdoll = on;
    for (const m of this.meshes) m.frustumCulled = !on;
    if (on) { this.mixer.stopAllAction(); this.talk(false); }
    else {
      for (const k of this.loco) this.actions[k]?.play();
      this.actions.idle?.setEffectiveWeight(1);
    }
  }

  // ----------------------------------------------------------------- face
  /** Start (true) or stop (false) a procedural talking mouth. intensity 0..1.5. */
  talk(on = true, intensity = 1) {
    this.F.talkOn = !!on;
    this.F.intensity = intensity;
    if (!on && this.F.say) this.endSay();
  }

  /**
   * Lip sync. `src` is an HTMLAudioElement / HTMLVideoElement (its loudness drives the mouth), an
   * AudioNode (connected to an analyser, not to the speakers) or a number of seconds of procedural
   * talking. Resolves when the line ends.
   */
  say(src, { intensity = 1 } = {}) {
    this.endSay();
    const F = this.F;
    F.intensity = intensity;
    F.talkOn = true;
    F.heard = 0;
    return new Promise((resolve) => {
      F.resolve = resolve;
      if (typeof src === 'number') { F.say = { t: src }; return; }
      const media = typeof HTMLMediaElement !== 'undefined' && src instanceof HTMLMediaElement;
      F.say = media ? { el: src } : { node: true, t: Infinity };
      this.listen(src);
      if (media) {
        const end = () => { src.removeEventListener('ended', end); if (F.say?.el === src) this.endSay(); };
        src.addEventListener('ended', end);
        // a stream has no audio track until playback starts: try again then
        if (!F.analyser) src.addEventListener('playing', () => { if (F.say?.el === src && !F.analyser) this.listen(src); }, { once: true });
      }
    });
  }
  /** Hook an analyser onto the voice without changing where its sound goes. */
  listen(src) {
    const F = this.F;
    try {
      let node = null;
      if (src && typeof src.connect === 'function' && src.context) node = src; // an AudioNode in someone's graph
      else if (typeof HTMLMediaElement !== 'undefined' && src instanceof HTMLMediaElement) {
        const ctx = audioCtx();
        if (ctx.state === 'suspended') ctx.resume();
        const stream = src.captureStream?.() || src.mozCaptureStream?.();
        if (!stream || !stream.getAudioTracks().length) return;
        node = F.own = ctx.createMediaStreamSource(stream);
      }
      if (!node) return;
      const an = node.context.createAnalyser();
      an.fftSize = 512;
      node.connect(an);
      F.analyser = an; F.node = node;
      F.buf = new Float32Array(an.fftSize);
      F.freq = new Uint8Array(an.frequencyBinCount);
    } catch { /* no analyser: a procedural mouth while it plays */ }
  }
  endSay() {
    const F = this.F;
    if (F.analyser && F.node) { try { F.node.disconnect(F.analyser); } catch { /* gone */ } }
    if (F.own) { try { F.own.disconnect(); } catch { /* gone */ } F.own = null; }
    F.analyser = null; F.node = null; F.say = null; F.talkOn = false;
    const r = F.resolve; F.resolve = null; r?.();
  }

  /** Look at a world point or Object3D (null to look ahead). Head, neck and eyes turn within limits. */
  lookAt(target, { weight = 1 } = {}) {
    this.F.look = target || null;
    this.F.lookWeight = weight;
  }

  /** A facial expression: neutral, smile, happy, angry, worried, sad, surprised, disgust (blends in). */
  expression(name = 'neutral', weight = 1) {
    const e = EXPRESSIONS[name] || EXPRESSIONS.neutral;
    this.F.exprTo = Object.fromEntries(Object.entries(e).map(([k, v]) => [k, v * weight]));
    this.F.exprName = name;
  }

  blink() { this.F.blinkT = 0; }

  /** Face animation: called by animate(); call it yourself if you drive the mixer some other way. */
  face(dt) {
    const F = this.F, inf = this.faceMesh.morphTargetInfluences;
    // only near the camera (and while the near mesh is shown)
    if (this.lod.getCurrentLevel?.() > 0) return;
    // blinks every 2-6 s (a double blink now and then), 150 ms each
    F.blinkT -= dt;
    if (F.blinkT <= 0) { F.blink = 0.15; F.blinkT = Math.random() < 0.15 ? 0.3 : 2 + Math.random() * 4; }
    let bl = 0;
    if (F.blink > 0) { F.blink -= dt; const t = 1 - F.blink / 0.15; bl = Math.sin(Math.min(1, Math.max(0, t)) * Math.PI); }
    // talking: syllables of 120-260 ms, words of 2-6 syllables, pauses between
    let open;
    if (F.talkOn) {
      let amp = -1;
      if (F.analyser && !(F.say?.el && F.say.el.paused)) {
        F.analyser.getFloatTimeDomainData(F.buf);
        let s = 0; for (let i = 0; i < F.buf.length; i++) s += F.buf[i] * F.buf[i];
        const rms = Math.sqrt(s / F.buf.length);
        amp = Math.min(1, Math.max(0, (rms - 0.012) * 9));
        F.heard = Math.max(F.heard, rms > 0.02 ? 99 : F.heard + dt);
        if (F.heard > 0.8 && F.heard < 99) { F.analyser = null; amp = -1; }
        F.analyser.getByteFrequencyData(F.freq);
        let lo = 0, hi = 0; for (let i = 2; i < 12; i++) lo += F.freq[i]; for (let i = 20; i < 60; i++) hi += F.freq[i];
        const bright = hi / (lo * 4 + hi + 1);
        F.wide = THREE.MathUtils.damp(F.wide, bright * 0.5, 10, dt);
        F.pucker = THREE.MathUtils.damp(F.pucker, (1 - bright) * 0.35 * Math.max(0, amp), 10, dt);
      } else if (F.say?.el && (F.say.el.paused || F.say.el.ended)) amp = 0;
      if (amp < 0) {
        F.sylT -= dt;
        if (F.sylT <= 0) {
          F.syl = (F.syl || 0) + 1;
          const pause = F.syl % (2 + Math.floor(Math.random() * 5)) === 0;
          F.sylT = pause ? 0.12 + Math.random() * 0.25 : 0.12 + Math.random() * 0.14;
          F.sylOpen = pause ? 0 : 0.35 + Math.random() * 0.65;
          F.sylPucker = Math.random() < 0.3 ? 0.3 + Math.random() * 0.4 : 0;
          F.sylWide = Math.random() < 0.3 ? 0.25 : 0;
        }
        amp = F.sylOpen;
        F.pucker = THREE.MathUtils.damp(F.pucker, F.sylPucker, 14, dt);
        F.wide = THREE.MathUtils.damp(F.wide, F.sylWide, 14, dt);
      }
      F.amp = THREE.MathUtils.damp(F.amp, amp, amp > F.amp ? 30 : 16, dt);
      open = F.amp * 0.55 * F.intensity;
      if (F.say && F.say.t !== undefined && F.say.t !== Infinity) { F.say.t -= dt; if (F.say.t <= 0) this.endSay(); }
    } else { F.amp = THREE.MathUtils.damp(F.amp, 0, 16, dt); F.pucker = THREE.MathUtils.damp(F.pucker, 0, 10, dt); F.wide = THREE.MathUtils.damp(F.wide, 0, 10, dt); open = F.amp * 0.55; }
    // expressions blend in over ~0.3 s
    for (const k of MORPHS) F.expr[k] = THREE.MathUtils.damp(F.expr[k] || 0, F.exprTo[k] || 0, 6, dt);
    const E = F.expr;
    inf[MI.mouthOpen] = Math.min(1, open + (E.mouthOpen || 0));
    inf[MI.blink] = Math.max(bl, (E.blink || 0));
    inf[MI.smile] = Math.min(1, (E.smile || 0) + F.wide * 0.5);
    inf[MI.browDown] = E.browDown || 0;
    inf[MI.browUp] = (E.browUp || 0) + (F.talkOn ? F.amp * 0.12 : 0);
    inf[MI.pucker] = Math.min(1, (E.pucker || 0) + F.pucker);
    inf[MI.frown] = E.frown || 0;
  }

  /** Head, neck and eyes: look-at and small saccades (after the mixer has posed the body). */
  headLook(dt) {
    const F = this.F;
    if (this.lod.getCurrentLevel?.() > 0 && !F.look) return;
    let yaw = 0, pitch = 0, w = 0;
    if (!F.look && Math.abs(F.yaw) + Math.abs(F.pitch) < 1e-3) { F.yaw = 0; F.pitch = 0; }
    if (F.look) {
      const p = F.look.isObject3D ? F.look.getWorldPosition(_v) : _v.copy(F.look);
      this.head.getWorldPosition(_v2);
      // into the body's frame
      this.model.updateWorldMatrix(true, false);
      const inv = _q.copy(this.model.getWorldQuaternion(_q3)).invert();
      const d = p.sub(_v2).applyQuaternion(inv);
      yaw = Math.atan2(d.x, d.z);
      pitch = -Math.atan2(d.y, Math.hypot(d.x, d.z));
      // beyond 100 degrees the head gives up and looks ahead
      if (Math.abs(yaw) > 1.75) { yaw = 0; pitch = 0; }
      yaw = THREE.MathUtils.clamp(yaw, -1.2, 1.2);
      pitch = THREE.MathUtils.clamp(pitch, -0.5, 0.6);
      w = F.lookWeight ?? 1;
    }
    F.yaw = THREE.MathUtils.damp(F.yaw, yaw * w, 5, dt);
    F.pitch = THREE.MathUtils.damp(F.pitch, pitch * w, 5, dt);
    const mq = F.look || F.yaw || F.pitch ? this.model.getWorldQuaternion(_q3) : _q3;
    const turn = (b, axis, ang) => {
      if (!b || Math.abs(ang) < 1e-4) return;
      // a rotation about a body axis, expressed in the bone's parent frame
      const wAxis = _v.copy(axis).applyQuaternion(mq);
      const pq = b.parent.getWorldQuaternion(_q2);
      const local = wAxis.applyQuaternion(pq.invert());
      b.quaternion.premultiply(_q.setFromAxisAngle(local, ang));
      b.updateMatrixWorld(true);
    };
    if (Math.abs(F.yaw) + Math.abs(F.pitch) > 1e-3) {
      turn(this.neck, _Y, F.yaw * 0.4); turn(this.head, _Y, F.yaw * 0.6);
      turn(this.neck, _X, F.pitch * 0.35); turn(this.head, _X, F.pitch * 0.65);
    }
    // eyes: saccades every 0.4-2.5 s around the gaze, eyes lead the head
    F.sacT -= dt;
    if (F.sacT <= 0) {
      F.sacT = 0.4 + Math.random() * 2.1;
      F.eyeTo.set((Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.12);
      if (Math.random() < 0.2) this.blink();
    }
    const lead = F.look ? THREE.MathUtils.clamp((yaw * w - F.yaw) * 0.8, -0.35, 0.35) : 0;
    F.eye.x = F.eye.x + (F.eyeTo.x + lead - F.eye.x) * Math.min(1, dt * 25);
    F.eye.y = F.eye.y + (F.eyeTo.y - F.eye.y) * Math.min(1, dt * 25);
    // eye bones share the head's frame: rotate about the body's up / side axes as seen from the head
    const ey = F.eye.y + (F.look ? THREE.MathUtils.clamp((pitch * w - F.pitch) * 0.6, -0.25, 0.25) : 0);
    _q.setFromAxisAngle(this.eyeAxes[0], F.eye.x).multiply(_q2.setFromAxisAngle(this.eyeAxes[1], ey));
    for (const e of this.eyes) e.quaternion.copy(_q);
  }

  /**
   * speed: m/s along the ground, air: in the air, aiming: gun up, aimPitch: radians,
   * driving / sitting: seated poses. Call once per frame.
   */
  animate(dt, { speed = 0, air = false, aiming = false, aimPitch = 0, driving = false, sitting = false } = {}) {
    if (this.ragdoll) return;
    const A = this.actions;
    const seated = driving || sitting;
    this.model.position.y = this.baseY - (driving ? 0.06 : 0);
    const seatedState = this.state === 'drive' || this.state === 'sit' || this.state === 'sitTable' || this.state === 'sitTableTalk' || this.state === 'sitTalk';
    if (seated && !seatedState) this.play(driving ? 'drive' : 'sit', { loop: true, fade: 0.25 });
    if (!seated && (this.state === 'drive' || this.state === 'sit')) this.stop();
    // idle life: now and then someone standing still checks their phone, looks around, shifts weight
    if (this.idleVariant && (speed > 0.3 || aiming || air)) this.stop(0.2);
    if (this.idleLife && !seated && this.state === 'loco' && speed < 0.15 && !aiming && !air && !this.F.talkOn && this.lod.getCurrentLevel?.() === 0) {
      this.idleT -= dt;
      if (this.idleT <= 0) {
        const r = Math.random();
        const pick = r < 0.3 ? 'lookAround' : r < 0.55 ? 'shiftWeight' : r < 0.75 ? 'checkPhone' : r < 0.88 ? 'handsOnHips' : 'foldArms';
        const loop = pick === 'checkPhone' || pick === 'handsOnHips' || pick === 'foldArms';
        this.play(pick, { loop, fade: 0.4 });
        this.idleVariant = true;
        this.idleEnd = loop ? 4 + Math.random() * 5 : Infinity;
        this.idleT = 8 + Math.random() * 14;
      }
    } else if (!this.idleVariant) this.idleT = Math.max(this.idleT, 3);
    if (this.idleVariant && this.idleEnd !== Infinity) { this.idleEnd -= dt; if (this.idleEnd <= 0) this.stop(0.5); }
    const busy = this.oneShot && this.state !== 'loco';
    this.aim = THREE.MathUtils.damp(this.aim, aiming && !seated ? 1 : 0, 12, dt);
    let wi = 0, ww = 0, wj = 0, ws = 0;
    if (speed < 0.15) wi = 1;
    else if (speed < GAIT.walk) { const t = speed / GAIT.walk; wi = 1 - t; ww = t; }
    else if (speed < GAIT.jog) { const t = (speed - GAIT.walk) / (GAIT.jog - GAIT.walk); ww = 1 - t; wj = t; }
    else { const t = Math.min(1, (speed - GAIT.jog) / (GAIT.sprint - GAIT.jog)); wj = 1 - t; ws = t; }
    const base = busy ? 0 : 1;
    const a = this.aim;
    const W = [wi, ww, wj, ws];
    for (let i = 0; i < 4; i++) {
      const k = this.loco[i], full = A[k], legs = A[`${k}Legs`];
      full?.setEffectiveWeight(W[i] * base * (1 - a) * (air ? 0.2 : 1));
      legs?.setEffectiveWeight(W[i] * base * a);
      if (i) {
        const ts = speed > 0.1 ? speed / GAIT[k] : 1;
        if (full) full.timeScale = ts;
        if (legs) legs.timeScale = ts;
      }
    }
    const up = THREE.MathUtils.clamp(aimPitch / 0.7, 0, 1), down = THREE.MathUtils.clamp(-aimPitch / 0.7, 0, 1);
    A.aim?.setEffectiveWeight(a * (1 - up - down) * base);
    A.aimUp?.setEffectiveWeight(a * up * base);
    A.aimDown?.setEffectiveWeight(a * down * base);
    if (air && A.jumpLoop && !busy) {
      if (!A.jumpLoop.isRunning()) A.jumpLoop.reset().play();
      A.jumpLoop.setEffectiveWeight(0.8);
    } else A.jumpLoop?.setEffectiveWeight(0);
    this.mixer.update(dt);
    this.headLook(dt);
    this.face(dt);
  }
}

/** The three playable people. Original characters, not real students. */
export const CAST = [
  {
    id: 'harris', name: 'Harris', tag: 'SSE, final year',
    blurb: 'Lives in M5, codes all night, knows every shortcut between the Library and the Khoka.',
    look: { hd: true, sex: 'm', outfit: 'tee', shirt: '#2c3a2a', pants: '#2a3a55', shoes: '#e6e6e2', sole: '#f4f4f0', hair: '#15100c', hairCut: 'short02', beard: 'short', glasses: true, skin: '#b48a6c', bag: '#262626', watch: '#1b1b1d', height: 1.78, brows: 0 },
  },
  {
    id: 'zuri', name: 'Zuri', tag: 'SDSB, second year',
    blurb: 'Runs three societies, drives her own car, has never once been late to an 8 am.',
    look: { hd: true, female: true, outfit: 'kurti', shirt: '#8c1f3c', print: '#e8c87a', pattern: 'block', pants: '#262a35', denim: false, shoes: '#c9a66b', hair: '#1a110c', hairCut: 'long01', kameez: true, dupatta: '#e2b85c', skin: '#cfa88a', bag: '#b08a5e', watch: '#c9a66b', height: 1.65, brows: 0 },
  },
  {
    id: 'player', name: 'You', tag: 'Unlocks when you sign in', locked: true,
    blurb: 'New on campus this semester. Nobody knows your name yet, but they will.',
    look: { hd: true, sex: 'm', outfit: 'shirt', shirt: '#dfe4ea', pants: '#3b3f46', shoes: '#3a2a1e', hair: '#17120e', hairCut: 'short04', beard: 'stubble', skin: '#bf9475', bag: '#3a4a5a', height: 1.76, brows: 1 },
  },
];
