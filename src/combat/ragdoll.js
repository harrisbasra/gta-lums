// Ragdolls: when someone dies or takes a big hit, the animated skeleton is handed to 11 Rapier
// bodies (pelvis, torso, head, upper/lower arms, thighs, shins) joined at the real joint
// positions of the current pose. Elbows and knees are hinges with anatomical limits; hips,
// shoulders, spine and neck are ball joints with joint friction and a soft swing cone (Rapier's
// JS spherical joint has no limits, so the cone is enforced with corrective torque impulses each
// step). Each frame the bone orientations are copied back from the bodies.
//
// Segment masses: Dempster's body-segment parameters as tabulated by Winter (Biomechanics and
// Motor Control of Human Movement): head+neck 8.1 %, trunk 49.7 % (split pelvis 14.2 / thorax+
// abdomen 35.5), upper arm 2.8 %, forearm+hand 2.2 %, thigh 10 %, leg+foot 6.1 % of body mass.
import * as THREE from 'three';
import { G, groups } from '../core/physics.js';

const MASS = { pelvis: 0.142, torso: 0.355, head: 0.081, uarm: 0.028, larm: 0.022, thigh: 0.1, shin: 0.061 };
// swing cones (rad) around the pose at the moment of death, generous like a relaxed body
const CONE = { torso: 0.55, head: 0.75, uarm: 1.7, thigh: 1.25 };
// knee flexion 0..~140 deg, elbow 0..~145 deg (ranges of motion, AAOS)
const KNEE = [0, 2.45], ELBOW = [0, 2.5];

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

/** Orientation of a bone in the character's (unscaled) rig space, by chaining quaternions. */
function rigQ(bone, stop, out) {
  out.identity();
  let o = bone;
  while (o && o !== stop) {
    out.premultiply(o.quaternion);
    o = o.parent;
  }
  return out;
}

export class Ragdoll {
  /**
   * char: Character. opts: { velocity (Vector3), impulse (Vector3), point (Vector3), mass (kg),
   * owner (object registered for the colliders), life (s before despawn, 0 = never) }
   */
  constructor(physics, char, { velocity = null, impulse = null, point = null, mass = 70, owner = null, life = 0 } = {}) {
    this.isRagdoll = true;
    this.physics = physics;
    this.char = char;
    this.owner = owner;
    this.life = life;
    this.t = 0;
    this.parts = [];
    this.joints = [];
    this.cones = [];
    char.setRagdoll?.(true);
    char.hold?.(null);
    char.root.updateMatrixWorld(true);
    const rootQ = char.root.getWorldQuaternion(new THREE.Quaternion());
    this.rootQ = rootQ.clone();
    this.stop = char.model || char.root; // rig-space starts below this object
    // model orientation down to the rig
    this.baseQ = new THREE.Quaternion();
    char.root.getWorldQuaternion(this.baseQ);
    if (char.model) this.baseQ.multiply(char.model.quaternion);
    const invRoot = rootQ.clone().invert();
    const W = (b) => b.getWorldPosition(new THREE.Vector3());
    const childBone = (b, re) => b?.children.find((c) => c.isBone && re.test(c.name)) || b?.children.find((c) => c.isBone);
    const s = (char.look?.height || 1.75) / 1.75;

    const A = char.arms || [], L = char.legs || [];
    const hips = char.hips, spine = char.spine || char.chest, neck = char.neck || char.head, head = char.head;
    const spec = [];
    if (hips) {
      // pelvis: box between the hip bone and the two thigh heads
      const pts = [W(hips)];
      for (const l of L) if (l.hip) pts.push(W(l.hip));
      const c = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(pts.length);
      spec.push({ key: 'pelvis', bone: hips, parent: null, shape: 'box', center: c, half: [0.15 * s, 0.1 * s, 0.1 * s], m: MASS.pelvis });
    }
    if (spine) {
      const end = neck ? W(neck) : W(spine).add(_v.set(0, 0.45 * s, 0).applyQuaternion(rootQ));
      spec.push({ key: 'torso', bone: spine, parent: 'pelvis', shape: 'box', end, half: [0.12 * s, 0, 0.09 * s], m: MASS.torso, cone: CONE.torso });
    }
    if (neck) {
      const hp = head ? W(head) : W(neck).add(_v.set(0, 0.1, 0).applyQuaternion(rootQ));
      const dir = hp.clone().sub(W(neck)).normalize();
      spec.push({ key: 'head', bone: neck, parent: 'torso', shape: 'ball', center: hp.clone().addScaledVector(dir, 0.09 * s), r: 0.1 * s, m: MASS.head, cone: CONE.head });
    }
    A.forEach((arm, i) => {
      if (arm.shoulder) spec.push({ key: `uarm${i}`, bone: arm.shoulder, parent: 'torso', shape: 'capsule', end: arm.elbow ? W(arm.elbow) : null, r: 0.048 * s, m: MASS.uarm, cone: CONE.uarm, len: 0.28 * s });
      if (arm.elbow) {
        const hand = arm.hand ? W(arm.hand) : null;
        const end = hand ? hand.add(hand.clone().sub(W(arm.elbow)).normalize().multiplyScalar(0.08 * s)) : null;
        spec.push({ key: `larm${i}`, bone: arm.elbow, parent: arm.shoulder ? `uarm${i}` : 'torso', shape: 'capsule', end, r: 0.042 * s, m: MASS.larm, hinge: ELBOW, sign: -1, len: 0.32 * s });
      }
    });
    L.forEach((leg, i) => {
      if (leg.hip) spec.push({ key: `thigh${i}`, bone: leg.hip, parent: 'pelvis', shape: 'capsule', end: leg.knee ? W(leg.knee) : null, r: 0.075 * s, m: MASS.thigh, cone: CONE.thigh, len: 0.43 * s });
      if (leg.knee) {
        const foot = childBone(leg.knee, /foot/i);
        spec.push({ key: `shin${i}`, bone: leg.knee, parent: leg.hip ? `thigh${i}` : 'pelvis', shape: 'capsule', end: foot ? W(foot).add(_v.set(0, -0.05 * s, 0)) : null, r: 0.06 * s, m: MASS.shin, hinge: KNEE, sign: 1, len: 0.43 * s });
      }
    });

    const R = physics.R, world = physics.world;
    const cg = groups(G.RAGDOLL, G.STATIC | G.VEHICLE | G.PROP | G.RAGDOLL);
    const byKey = {};
    const rq = { x: rootQ.x, y: rootQ.y, z: rootQ.z, w: rootQ.w };
    for (const sp of spec) {
      const origin = W(sp.bone);
      const parent = sp.parent ? byKey[sp.parent] || byKey.torso || byKey.pelvis : null;
      const desc = R.RigidBodyDesc.dynamic().setTranslation(origin.x, origin.y, origin.z).setRotation(rq)
        .setLinearDamping(0.05).setAngularDamping(0.6).setCcdEnabled(true).setCanSleep(true);
      const body = world.createRigidBody(desc);
      let cd, localDir;
      if (sp.shape === 'box') {
        if (sp.end) {
          // torso: box from the bone to the end point
          const loc = sp.end.clone().sub(origin).applyQuaternion(invRoot);
          const len = loc.length();
          localDir = loc.clone().normalize();
          cd = R.ColliderDesc.cuboid(sp.half[0], Math.max(0.1, len / 2 - 0.02), sp.half[2]).setTranslation(loc.x / 2, loc.y / 2, loc.z / 2)
            .setRotation(quatObj(_q.setFromUnitVectors(Y, localDir)));
        } else {
          const loc = sp.center.clone().sub(origin).applyQuaternion(invRoot);
          cd = R.ColliderDesc.cuboid(...sp.half).setTranslation(loc.x, loc.y, loc.z);
          localDir = loc.lengthSq() > 1e-6 ? loc.clone().normalize() : new THREE.Vector3(0, -1, 0);
        }
      } else if (sp.shape === 'ball') {
        const loc = sp.center.clone().sub(origin).applyQuaternion(invRoot);
        cd = R.ColliderDesc.ball(sp.r).setTranslation(loc.x, loc.y, loc.z);
        localDir = loc.clone().normalize();
      } else {
        // capsule from the joint to the next joint, shortened by the radius at each end
        let loc;
        if (sp.end) loc = sp.end.clone().sub(origin).applyQuaternion(invRoot);
        else loc = new THREE.Vector3(0, -sp.len, 0);
        const len = Math.max(0.12, loc.length());
        localDir = loc.clone().normalize();
        const hh = Math.max(0.02, len / 2 - sp.r);
        cd = R.ColliderDesc.capsule(hh, sp.r).setTranslation(localDir.x * len / 2, localDir.y * len / 2, localDir.z * len / 2)
          .setRotation(quatObj(_q.setFromUnitVectors(Y, localDir)));
      }
      cd.setMass(sp.m * mass).setFriction(0.8).setRestitution(0.05).setCollisionGroups(cg);
      const col = world.createCollider(cd, body);
      if (owner) physics.colliderOwner.set(col.handle, owner);
      // offset from body orientation to the bone's rig orientation
      const boneW = rigQ(sp.bone, this.stop, new THREE.Quaternion()).premultiply(this.baseQ);
      const offset = rootQ.clone().invert().multiply(boneW);
      const part = { key: sp.key, bone: sp.bone, body, col, offset, localDir, m: sp.m * mass, parent };
      byKey[sp.key] = part;
      this.parts.push(part);
      if (parent) {
        // joint at this bone's origin, expressed in the parent's frame (same orientation as ours)
        const p0 = parent.body.translation();
        const a1 = _v.set(origin.x - p0.x, origin.y - p0.y, origin.z - p0.z).applyQuaternion(invRoot);
        const anchor1 = { x: a1.x, y: a1.y, z: a1.z }, anchor2 = { x: 0, y: 0, z: 0 };
        let j;
        if (sp.hinge) {
          // hinge about the body's lateral axis (+x in the character frame)
          j = world.createImpulseJoint(R.JointData.revolute(anchor1, anchor2, { x: 1, y: 0, z: 0 }), parent.body, body, true);
          // current flexion, measured between the parent's and this segment's directions
          const d1 = parent.localDir, d2 = localDir;
          const phi = Math.atan2(_c.crossVectors(d1, d2).x, d1.dot(d2)) * sp.sign;
          const [lo, hi] = sp.hinge;
          // limits relative to the starting pose (0 = as now); sign: knees bend +x, elbows -x
          const a = (lo - phi) * sp.sign, b = (hi - phi) * sp.sign;
          j.setLimits(Math.min(a, b, 0), Math.max(a, b, 0));
          j.configureMotorVelocity(0, 0.6); // joint friction
        } else {
          j = world.createImpulseJoint(R.JointData.spherical(anchor1, anchor2), parent.body, body, true);
          for (const ax of [R.JointAxis.AngX, R.JointAxis.AngY, R.JointAxis.AngZ]) j.configureMotorVelocity?.(ax, 0, 0.8);
          if (sp.cone) this.cones.push({ part, parent, ref: localDir.clone(), cone: sp.cone });
        }
        j.setContactsEnabled(false);
        this.joints.push(j);
      }
    }
    this.byKey = byKey;
    // initial motion: everyone moves with the character, plus any hit
    for (const p of this.parts) {
      if (velocity) p.body.setLinvel({ x: velocity.x, y: velocity.y, z: velocity.z }, true);
    }
    if (impulse) this.push(impulse, point);
    this.step = (dt) => this.limit(dt);
    physics.beforeStep.add(this.step);
  }

  /** Apply an impulse (N s) at the body part nearest to point (or the torso). */
  push(impulse, point = null) {
    let best = this.byKey.torso || this.parts[0], bd = Infinity;
    if (point) {
      for (const p of this.parts) {
        const t = p.body.translation();
        const d = (t.x - point.x) ** 2 + (t.y - point.y) ** 2 + (t.z - point.z) ** 2;
        if (d < bd) { bd = d; best = p; }
      }
    }
    if (!best) return;
    const at = point || best.body.translation();
    // spread a little to the rest so a light part does not get flung off alone
    const total = this.parts.reduce((a, p) => a + p.m, 0);
    const share = 0.45;
    best.body.applyImpulseAtPoint({ x: impulse.x * share, y: impulse.y * share, z: impulse.z * share }, at, true);
    for (const p of this.parts) {
      const k = ((1 - share) * p.m) / total;
      p.body.applyImpulse({ x: impulse.x * k, y: impulse.y * k, z: impulse.z * k }, true);
    }
  }

  /** Soft swing cones: push a segment back towards its parent's reference direction. */
  limit() {
    for (const c of this.cones) {
      const pb = c.parent.body, cb = c.part.body;
      if (cb.isSleeping() && pb.isSleeping()) continue;
      const pq = pb.rotation(), cq = cb.rotation();
      _a.copy(c.ref).applyQuaternion(_q.set(pq.x, pq.y, pq.z, pq.w)); // where the segment "should" point
      _b.copy(c.part.localDir).applyQuaternion(_q2.set(cq.x, cq.y, cq.z, cq.w)); // where it points
      const dot = THREE.MathUtils.clamp(_a.dot(_b), -1, 1);
      const ang = Math.acos(dot);
      const excess = ang - c.cone;
      if (excess <= 0) continue;
      _c.crossVectors(_b, _a);
      const l = _c.length();
      if (l < 1e-6) continue;
      _c.divideScalar(l);
      // impulse = I * dw with I ~ m L^2 / 3 for a rod about its end, dw ~ 30 rad/s per rad over the limit
      const I = (c.part.m * 0.35 * 0.35) / 3;
      const J = I * excess * 30;
      cb.applyTorqueImpulse({ x: _c.x * J, y: _c.y * J, z: _c.z * J }, true);
      pb.applyTorqueImpulse({ x: -_c.x * J, y: -_c.y * J, z: -_c.z * J }, true);
    }
  }

  /** Pelvis position (for following cameras, despawn checks, getting up). */
  get pos() {
    const p = (this.byKey.pelvis || this.parts[0])?.body.translation();
    return p ? _v2.set(p.x, p.y, p.z) : _v2.set(0, 0, 0);
  }

  get sleeping() { return this.parts.every((p) => p.body.isSleeping()); }

  speed() {
    const p = (this.byKey.pelvis || this.parts[0])?.body.linvel();
    return p ? Math.hypot(p.x, p.y, p.z) : 0;
  }

  /** Copy body transforms onto the bones (call after physics has stepped). */
  sync(dt = 0) {
    this.t += dt;
    const char = this.char;
    char.root.updateMatrixWorld(false);
    for (const p of this.parts) {
      const r = p.body.rotation();
      // desired bone orientation (in the frame where the rig has orientation baseQ)
      _q.set(r.x, r.y, r.z, r.w).multiply(p.offset);
      // parent's current rig orientation
      rigQ(p.bone.parent, this.stop, _q2).premultiply(this.baseQ);
      p.bone.quaternion.copy(_q2.invert().multiply(_q));
      if (p.key === 'pelvis') {
        const t = p.body.translation();
        p.bone.parent.updateWorldMatrix(true, false);
        p.bone.position.copy(p.bone.parent.worldToLocal(_v.set(t.x, t.y, t.z)));
      }
    }
  }

  dispose() {
    this.physics.beforeStep.delete(this.step);
    for (const j of this.joints) this.physics.world.removeImpulseJoint(j, false);
    for (const p of this.parts) this.physics.remove(p.body);
    this.parts.length = 0;
    this.joints.length = 0;
    this.cones.length = 0;
  }
}

function quatObj(q) {
  return { x: q.x, y: q.y, z: q.z, w: q.w };
}
