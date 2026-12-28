// Universal Animation Library 1 clips (DEF- rig in human.glb) renamed to the UE-style rig of the
// Universal Base Characters (identical rest pose), plus a few clips from UAL 2. Rotations for every
// bone, translation for the pelvis only, no scale.
import { io } from './skel.mjs';
import { prune, resample, dedup, quantize, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
const [src1, src2, out] = process.argv.slice(2);
const KEEP1 = ['Idle_Loop','Walk_Loop','Jog_Fwd_Loop','Sprint_Loop','Jump_Start','Jump_Loop','Jump_Land','Pistol_Aim_Neutral','Pistol_Aim_Up','Pistol_Aim_Down','Pistol_Idle_Loop','Pistol_Shoot','Pistol_Reload','Punch_Jab','Punch_Cross','Death01','Driving_Loop','Sitting_Idle_Loop','Sitting_Talking_Loop','Sitting_Enter','Sitting_Exit','Idle_Talking_Loop','Hit_Chest','Hit_Head','Crouch_Idle_Loop','Crouch_Fwd_Loop','Roll','Dance_Loop','Interact','PickUp_Table','Push_Loop','Sword_Attack','Fixing_Kneeling','Idle_Torch_Loop','Spell_Simple_Shoot','Walk_Formal_Loop'];
const KEEP2 = ['Idle_TalkingPhone_Loop','Idle_FoldArms_Loop','Yes','Idle_No_Loop','OverhandThrow','Walk_Carry_Loop','Consume','Idle_Rail_Loop','Idle_Rail_Call','Hit_Knockback','LayToIdle','Chest_Open'];
const rename = (n) => {
  if (n === 'root') return n;
  let m = n.replace(/^DEF-/, '');
  const side = /\.L$/.test(m) ? '_l' : /\.R$/.test(m) ? '_r' : '';
  m = m.replace(/\.[LR]$/, '');
  const base = { hips: 'pelvis', 'spine.001': 'spine_01', 'spine.002': 'spine_02', 'spine.003': 'spine_03', neck: 'neck_01', head: 'Head', shoulder: 'clavicle', upper_arm: 'upperarm', forearm: 'lowerarm', hand: 'hand', thigh: 'thigh', shin: 'calf', foot: 'foot', toe: 'ball' }[m];
  if (base) return base + side;
  const f = m.match(/^(?:f_)?(index|middle|pinky|ring|thumb)\.0(\d)$/);
  if (f) return `${f[1]}_0${f[2]}${side}`;
  throw new Error('unmapped ' + n);
};
const doc = await io.read(src1);
const root = doc.getRoot();
for (const n of root.listNodes()) if (n.getName() !== 'root' && !n.getMesh() && n.getName().startsWith('DEF')) n.setName(rename(n.getName()));
const byName = new Map(root.listNodes().map((n) => [n.getName(), n]));
// meshes and skins go
for (const n of root.listNodes()) { if (n.getMesh()) { n.getMesh().dispose(); n.dispose(); } }
for (const s of root.listSkins()) s.dispose();
const tidy = (a) => {
  for (const c of a.listChannels()) {
    const p = c.getTargetPath(), nm = c.getTargetNode()?.getName();
    if (p === 'scale' || (p === 'translation' && nm !== 'pelvis')) { c.getSampler().dispose(); c.dispose(); }
  }
};
for (const a of root.listAnimations()) { if (!KEEP1.includes(a.getName())) a.dispose(); else tidy(a); }
// UAL2 clips: copy samplers and channels onto our nodes
const d2 = await io.read(src2);
for (const a2 of d2.getRoot().listAnimations()) {
  if (!KEEP2.includes(a2.getName())) continue;
  const a = doc.createAnimation(a2.getName());
  for (const c2 of a2.listChannels()) {
    const nm = c2.getTargetNode().getName(), p = c2.getTargetPath();
    const node = byName.get(nm);
    if (!node || p === 'scale' || (p === 'translation' && nm !== 'pelvis')) continue;
    const s2 = c2.getSampler();
    const cp = (acc) => doc.createAccessor().setType(acc.getType()).setArray(acc.getArray().slice()).setNormalized(acc.getNormalized());
    const s = doc.createAnimationSampler().setInput(cp(s2.getInput())).setOutput(cp(s2.getOutput())).setInterpolation(s2.getInterpolation());
    a.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(p).setSampler(s));
  }
}
await MeshoptEncoder.ready;
await doc.transform(resample({ tolerance: 2e-4 }), prune({ keepLeaves: true }), dedup(), quantize(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
await io.write(out, doc);
console.log(root.listAnimations().map((a) => a.getName()).join(' '));
