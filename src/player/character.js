// People. Quaternius' Universal Base Characters (CC0): a real head with a painted face, eyes,
// brows and hair cards on a 65-bone rig, re-dressed for Lahore by scripts in the build (see
// public/models/LICENSE.md). public/models/people_m.glb and people_f.glb hold the parts of each
// body: outfits (tee and jeans, shirt and trousers, kurta, shalwar, guard uniform, top, kurti),
// kameez and kurta skirts, hair styles, beard, brows, eyes, hijab, dupatta, cap, glasses and a
// backpack, each with a near and a far (LOD) version. A person is the parts their look asks for,
// merged into one skinned mesh (one draw call, plus a cheap one beyond LOD_FAR metres) with one
// shader that paints skin from the texture and clothes from per-person colours by region.
// Motion: Quaternius' Universal Animation Library 1 and 2 (CC0), public/models/anims.glb, on the
// same rig. Locomotion blends idle / walk / jog / sprint by speed; aiming overlays the upper body.
// Public API (used by vehicles, weapons, peds, ragdolls): root, mesh, look, hold(mesh),
// animate(dt, opts), play(name, opts), stop(), setRagdoll(bool), and the bones hips, spine,
// chest, neck, head, arms[{shoulder, elbow, hand}], legs[{hip, knee}] (index 0 = left, 1 = right).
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
// 0 skin, 1 top, 2 bottom, 3 shoes, 4 sole, 5 hair, 6 brows, 7 eyes, 8 dupatta / hijab, 9 cap, 10 bag, 11 glasses
const UPPER = /spine|neck|Head|clavicle|upperarm|lowerarm|hand|index|middle|ring|pinky|thumb/;
const LOWER_BONES = /pelvis|thigh|calf|foot|ball|root/;

// clip names in anims.glb -> our names
const CLIPS = {
  idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', jumpStart: 'Jump_Start', jumpLoop: 'Jump_Loop',
  jumpLand: 'Jump_Land', aim: 'Pistol_Aim_Neutral', aimUp: 'Pistol_Aim_Up', aimDown: 'Pistol_Aim_Down', gunIdle: 'Pistol_Idle_Loop',
  shoot: 'Pistol_Shoot', reload: 'Pistol_Reload', jab: 'Punch_Jab', cross: 'Punch_Cross', punch: 'Punch_Cross', die: 'Death01', drive: 'Driving_Loop',
  sit: 'Sitting_Idle_Loop', sitTalk: 'Sitting_Talking_Loop', sitEnter: 'Sitting_Enter', sitExit: 'Sitting_Exit', talk: 'Idle_Talking_Loop',
  hit: 'Hit_Chest', hitHead: 'Hit_Head', crouch: 'Crouch_Idle_Loop', crouchWalk: 'Crouch_Fwd_Loop', roll: 'Roll', dance: 'Dance_Loop',
  interact: 'Interact', pickup: 'PickUp_Table', push: 'Push_Loop', swing: 'Sword_Attack', kneel: 'Fixing_Kneeling', phone: 'Idle_TalkingPhone_Loop',
  wave: 'Spell_Simple_Shoot', cower: 'Crouch_Idle_Loop', formalWalk: 'Walk_Formal_Loop', foldArms: 'Idle_FoldArms_Loop', nod: 'Yes', shake: 'Idle_No_Loop',
  throw: 'OverhandThrow', carry: 'Walk_Carry_Loop', torch: 'Idle_Torch_Loop',
};
// natural speed of each locomotion clip in m/s (measured from the stride length in the clips)
const GAIT = { walk: 1.45, jog: 3.9, sprint: 6.6 };
// average linear colour of the face in each skin texture, so a look's skin colour can tint it
// the face average sits in shade around the eyes and brows: lift the tint so cheeks match the look
const SKIN_GAIN = 1.4;
const TEX_SKIN = { m: new THREE.Color(0.378, 0.174, 0.082), f: new THREE.Color(0.404, 0.196, 0.09) };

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
  // the animation rig's resting pelvis height, to fit root motion to each body
  anim.scene.updateMatrixWorld(true);
  const animPelvis = anim.scene.getObjectByName('pelvis').getWorldPosition(new THREE.Vector3()).y;
  ASSET = { m: prepareBody(m, anim.animations, animPelvis), f: prepareBody(f, anim.animations, animPelvis) };
  return ASSET;
}

function prepareBody(gltf, animations, animPelvis) {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const parts = {};
  let skeleton = null, maps = {};
  scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    parts[o.name] = o.geometry;
    skeleton ||= o.skeleton;
    const name = o.material.name, map = o.material.map;
    if (map) { map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4; maps[name] = map; }
  });
  const rig = scene.getObjectByName('rig');
  // measured on the skinned body in its rest pose (positions are quantized in the file)
  let ref = null;
  scene.traverse((o) => { if (o.isSkinnedMesh && /^body_(tee|top)$/.test(o.name)) ref = o; });
  const box = new THREE.Box3().setFromObject(ref);
  const pelvis = rig.getObjectByName('pelvis').getWorldPosition(new THREE.Vector3()).y;
  // clips: same bone names; root motion of the pelvis scaled to this body's leg length
  const k = pelvis / animPelvis;
  const clips = {};
  for (const [key, n] of Object.entries(CLIPS)) {
    const c = animations.find((a) => a.name === n);
    if (!c) continue;
    const cc = c.clone();
    for (const t of cc.tracks) if (t.name === 'pelvis.position') for (let i = 0; i < t.values.length; i++) t.values[i] *= k;
    clips[key] = cc;
  }
  // upper-body-only and lower-body-only versions for layering (aim while running)
  const only = (clip, re, tag) => new THREE.AnimationClip(`${clip.name}_${tag}`, clip.duration, clip.tracks.filter((t) => re.test(t.name.split('.')[0])));
  const layered = {};
  for (const key of ['aim', 'aimUp', 'aimDown', 'shoot', 'reload', 'gunIdle', 'jab', 'cross', 'swing', 'phone', 'wave', 'throw', 'torch']) if (clips[key]) layered[key] = only(clips[key], UPPER, 'upper');
  for (const key of ['idle', 'walk', 'jog', 'sprint']) if (clips[key]) layered[`${key}Legs`] = only(clips[key], LOWER_BONES, 'lower');
  return {
    rig, parts, maps, clips, layered, boneNames: skeleton.bones.map((b) => b.name), boneInverses: skeleton.boneInverses,
    height: box.max.y - box.min.y, minY: box.min.y, merged: new Map(),
  };
}

// one geometry per combination of parts, shared by everyone wearing it
function mergedParts(A, names) {
  const key = names.join('+');
  let g = A.merged.get(key);
  if (g) return g;
  const geos = names.map((n) => A.parts[n]).filter(Boolean);
  g = mergeGeometries(geos, false) || geos[0];
  A.merged.set(key, g);
  return g;
}

// ----------------------------------------------------------------------------- the shader
const col = (c) => new THREE.Color(c ?? '#888');
const PATTERNS = { none: 0, dots: 1, stripes: 2, check: 3, block: 4 };

function personMaterial(A, sex, L) {
  const m = new THREE.MeshStandardMaterial({ map: A.maps.skin, roughness: 0.8, metalness: 0 });
  const tint = col(L.skin).convertSRGBToLinear();
  const ref = TEX_SKIN[sex];
  const u = {
    hairMap: { value: A.maps.hair },
    eyeMap: { value: A.maps.eyes },
    cTint: { value: new THREE.Color(tint.r / ref.r, tint.g / ref.g, tint.b / ref.b).multiplyScalar(SKIN_GAIN) },
    cTop: { value: col(L.shirt) }, cBottom: { value: col(L.pants) }, cShoes: { value: col(L.shoes) }, cSole: { value: col(L.sole ?? (L.shoesKind === 'sandal' ? '#2a1d14' : '#e8e6e0')) },
    cHair: { value: col(L.hair) }, cAccent: { value: col(L.hijab || L.dupatta || L.shirt) }, cHat: { value: col(L.capColor || '#1d2433') }, cBag: { value: col(L.bag || '#333') },
    cPrint: { value: col(L.print || L.dupatta || '#ffffff') }, uPattern: { value: PATTERNS[L.pattern] || 0 },
  };
  // the dupatta is its own colour even with a hijab
  if (L.dupatta && L.hijab) u.cAccent.value = col(L.hijab);
  m.userData.uniforms = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _region;\nflat varying int vRegion;\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRegion = int(_region + 0.5);\nvBind = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D hairMap, eyeMap;
uniform vec3 cTint, cTop, cBottom, cShoes, cSole, cHair, cAccent, cHat, cBag, cPrint;
uniform int uPattern;
flat varying int vRegion;
varying vec3 vBind;
float hash3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
vec3 printed(vec3 base, vec3 p) {
  if (uPattern == 1) { vec3 q = fract(p * 28.0) - 0.5; return mix(base, cPrint, smoothstep(0.17, 0.12, length(q.xy + q.z * 0.3))); }
  if (uPattern == 2) return mix(base, cPrint, step(0.72, fract(p.y * 30.0 + p.x * 0.0)));
  if (uPattern == 3) { vec2 q = step(0.82, fract(p.xy * 16.0 + p.z * 4.0)); return mix(base, cPrint, max(q.x, q.y) * 0.85); }
  if (uPattern == 4) return mix(base, cPrint, smoothstep(0.02, 0.0, abs(p.y - 0.72)) + smoothstep(0.035, 0.0, abs(p.y - 0.6)));
  return base;
}`)
      .replace('#include <map_fragment>', `
vec3 cl;
float rough = 0.85;
int r = vRegion;
if (r == 0) { cl = texture2D(map, vMapUv).rgb; cl = mix(vec3(dot(cl, vec3(0.3, 0.55, 0.15))), cl, 0.72) * cTint; rough = 0.62; }
else if (r == 5 || r == 6) { float h = texture2D(hairMap, vMapUv).r; cl = cHair * (0.35 + 1.25 * h * h); rough = 0.7; }
else if (r == 7) { cl = texture2D(eyeMap, vMapUv * 1.25).rgb; rough = 0.15; }
else {
  cl = r == 1 ? cTop : r == 2 ? cBottom : r == 3 ? cShoes : r == 4 ? cSole : r == 8 ? cAccent : r == 9 ? cHat : r == 10 ? cBag : vec3(0.03);
  if (r == 1) cl = printed(cl, vBind);
  if (r == 3) rough = 0.5; if (r == 11) rough = 0.25; if (r == 10) rough = 0.7;
  // fabric weave and a soft darkening into folds (low frequency noise over the bind pose)
  float weave = (hash3(floor(vBind * 700.0)) - 0.5) * 0.06;
  float fold = 0.96 + 0.04 * sin(vBind.y * 38.0 + sin(vBind.x * 23.0) * 1.5);
  cl *= (1.0 + weave) * (r == 1 || r == 2 || r == 8 ? fold : 1.0);
}
diffuseColor.rgb *= cl;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = rough;');
  };
  m.customProgramCacheKey = () => 'lums-person-2';
  return m;
}

// ----------------------------------------------------------------------------- dressing
const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };

/** Fill in a look's outfit, hair and part list from the (older, colour-only) look fields. */
export function resolveLook(look = {}) {
  const L = {
    skin: '#b07c58', shirt: '#2f5f8a', pants: '#2b3443', shoes: '#e9e9e9', hair: '#1c1612',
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
  const parts = [`body_${body}`, 'eyes', 'brows'];
  if (skirt) parts.push(skirt);
  // hair: male short cuts are the side parting or a buzz, female hair is long or in buns
  let hair = L.hairCut;
  if (!hair) {
    if (female) hair = L.hairStyle === 'buns' ? 'buns' : L.hairStyle === 'short' ? 'buzzed' : 'long';
    else hair = L.hairStyle === 'bald' ? null : L.hairStyle === 'buzz' || L.hairStyle === 'cap' || seed < 0.35 ? 'buzzed' : 'parted';
  }
  if (L.hijab) hair = null;
  if (hair) parts.push(`hair_${hair}`);
  if (!female && L.beard) parts.push('hair_beard');
  if (L.hijab && female) parts.push('hijab');
  if (L.dupatta && female) parts.push('dupatta');
  if (L.hairStyle === 'cap' || L.cap) parts.push('cap');
  if (L.glasses) parts.push('glasses');
  if (L.bag) parts.push('bag');
  L.parts = parts;
  return L;
}

export class Character {
  constructor(look = {}) {
    if (!ASSET) throw new Error('call preloadHumans() before creating characters');
    const L = (this.look = resolveLook(look));
    const sex = L.female ? 'f' : 'm';
    const A = ASSET[sex];
    this.root = new THREE.Group();
    this.model = new THREE.Group();
    const s = L.height / A.height;
    this.model.scale.set(s * L.build, s, s * (0.92 + 0.08 * L.build));
    this.model.position.y = this.baseY = -A.minY * s;
    this.root.add(this.model);
    const rig = A.rig.clone(true);
    this.model.add(rig);
    const byName = new Map();
    rig.traverse((o) => { if (o.isBone) byName.set(o.name, o); });
    this.skeleton = new THREE.Skeleton(A.boneNames.map((n) => byName.get(n)), A.boneInverses);
    this.material = personMaterial(A, sex, L);
    const near = mergedParts(A, L.parts);
    const far = mergedParts(A, L.parts.filter((p) => A.parts[`${p}_lod`]).map((p) => `${p}_lod`));
    this.lod = new THREE.LOD();
    this.meshes = [near, far].map((g) => {
      const m = new THREE.SkinnedMesh(g, this.material);
      m.bind(this.skeleton, new THREE.Matrix4());
      m.castShadow = true;
      // skinned bounds do not follow the animation: a generous sphere around the standing body
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6);
      return m;
    });
    this.lod.addLevel(this.meshes[0], 0);
    this.lod.addLevel(this.meshes[1], LOD_FAR);
    this.model.add(this.lod);
    this.mesh = this.meshes[0];
    const bone = (n) => byName.get(n);
    this.hips = bone('pelvis');
    this.spine = bone('spine_02');
    this.chest = bone('spine_03');
    this.neck = bone('neck_01');
    this.head = bone('Head');
    this.arms = ['l', 'r'].map((side, i) => ({ shoulder: bone(`upperarm_${side}`), elbow: bone(`lowerarm_${side}`), hand: bone(`hand_${side}`), side: i ? 1 : -1 }));
    this.legs = ['l', 'r'].map((side, i) => ({ hip: bone(`thigh_${side}`), knee: bone(`calf_${side}`), side: i ? 1 : -1 }));
    this.model.updateMatrixWorld(true);
    // a socket in the right hand whose axes match the body when aiming: +z forward, +y up
    this.socket = new THREE.Group();
    this.arms[1].hand.add(this.socket);
    this.alignSocket(A);

    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    const add = (k, clip) => { if (!clip) return null; const a = this.mixer.clipAction(clip); this.actions[k] = a; return a; };
    for (const [k, c] of Object.entries(A.clips)) add(k, c);
    for (const [k, c] of Object.entries(A.layered)) add(k, c);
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
    // socket world = root orientation  =>  socket local = handQ^-1 * rootQ
    this.socket.quaternion.copy(handQ.invert().multiply(rootQ));
    // grip: a little along the hand (the bone's +y runs to the fingers) and into the palm
    this.socket.position.set(0, 0.075, 0.02);
    this.socket.scale.setScalar(1 / this.model.scale.y);
    mixer.stopAllAction();
    mixer.uncacheRoot(this.model);
    // back to the rest pose: the real mixer starts from it
    this.skeleton.pose();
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
    // a flung body leaves its standing bounds: never cull it
    for (const m of this.meshes) m.frustumCulled = !on;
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
    // these bodies sit a little taller than the seat heights were tuned for: sink into the cushion
    this.model.position.y = this.baseY - (driving ? 0.06 : 0);
    if (seated && this.state !== (driving ? 'drive' : 'sit')) this.play(driving ? 'drive' : 'sit', { loop: true, fade: 0.25 });
    if (!seated && (this.state === 'drive' || this.state === 'sit')) this.stop();
    const busy = this.oneShot && this.state !== 'loco';
    this.aim = THREE.MathUtils.damp(this.aim, aiming && !seated ? 1 : 0, 12, dt);
    // locomotion weights by speed (triangular blend between gaits)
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
      // full-body clip when not aiming, legs-only clip under the aim overlay
      full?.setEffectiveWeight(W[i] * base * (1 - a) * (air ? 0.2 : 1));
      legs?.setEffectiveWeight(W[i] * base * a);
      // match stride to ground speed so feet do not slide
      if (i) {
        const ts = speed > 0.1 ? speed / GAIT[k] : 1;
        if (full) full.timeScale = ts;
        if (legs) legs.timeScale = ts;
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
    id: 'harris', name: 'Harris', tag: 'SSE, final year',
    blurb: 'Lives in M5, codes all night, knows every shortcut between the Library and the Khoka.',
    look: { sex: 'm', outfit: 'tee', shirt: '#2c3a2a', pants: '#2a3a55', shoes: '#e6e6e2', sole: '#f4f4f0', hair: '#14100c', hairCut: 'parted', beard: true, glasses: true, skin: '#a87b5a', bag: '#262626', height: 1.78 },
  },
  {
    id: 'zuri', name: 'Zuri', tag: 'SDSB, second year',
    blurb: 'Runs three societies, drives her own car, has never once been late to an 8 am.',
    look: { female: true, outfit: 'kurti', shirt: '#8c1f3c', print: '#e8c87a', pattern: 'block', pants: '#262a35', shoes: '#c9a66b', hair: '#1a110c', hairCut: 'long', hairStyle: 'long', kameez: true, dupatta: '#e2b85c', skin: '#c49a78', bag: '#b08a5e', height: 1.65 },
  },
  {
    id: 'player', name: 'You', tag: 'Unlocks when you sign in', locked: true,
    blurb: 'New on campus this semester. Nobody knows your name yet, but they will.',
    look: { sex: 'm', outfit: 'shirt', shirt: '#dfe4ea', pants: '#3b3f46', shoes: '#3a2a1e', hair: '#17120e', hairCut: 'buzzed', skin: '#b5865f', bag: '#3a4a5a', height: 1.76 },
  },
];
