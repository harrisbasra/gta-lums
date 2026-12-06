// A procedural person: jointed body parts on pivots, animated in code (idle, walk, run, jump,
// aim, drive). Proportions are for a 1.75 m adult; `look` sets clothes, skin and hair.
import * as THREE from 'three';

const box = (w, h, d, mat, y = -h / 2) => {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, y, 0);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
};
const capsule = (r, len, mat, y = -len / 2 - r) => {
  const g = new THREE.CapsuleGeometry(r, len, 4, 10);
  g.translate(0, y, 0);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
};

export class Character {
  constructor(look = {}) {
    this.look = {
      skin: '#b98a68', shirt: '#2f5f8a', pants: '#2b3443', shoes: '#e9e9e9', hair: '#1c1612',
      hairStyle: 'short', beard: false, dupatta: null, bag: '#3a3a3a', height: 1.75, build: 1, ...look,
    };
    const L = this.look;
    const mat = (c, rough = 0.85) => new THREE.MeshStandardMaterial({ color: c, roughness: rough });
    const skin = mat(L.skin, 0.6), shirt = mat(L.shirt), pants = mat(L.pants), shoes = mat(L.shoes, 0.7), hair = mat(L.hair, 0.95);

    this.root = new THREE.Group();
    this.body = new THREE.Group(); // bobbing and leaning
    this.root.add(this.body);
    const s = L.height / 1.75, w = L.build;

    // hips at 0.95 m
    this.hips = new THREE.Group();
    this.hips.position.y = 0.95 * s;
    this.body.add(this.hips);
    this.hips.add(box(0.34 * w, 0.18, 0.2, pants, 0));

    this.spine = new THREE.Group();
    this.spine.position.y = 0.08;
    this.hips.add(this.spine);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17 * w, 0.32, 4, 12), shirt);
    torso.scale.set(1.05, 1, 0.68);
    torso.position.y = 0.3;
    torso.castShadow = true;
    this.spine.add(torso);
    if (L.kameez) {
      // shalwar kameez: long shirt flaring to the knee
      const k = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * w, 0.27 * w, 0.62, 14, 1, true), new THREE.MeshStandardMaterial({ color: L.shirt, roughness: 0.9, side: THREE.DoubleSide }));
      k.position.y = -0.12;
      k.scale.z = 0.75;
      k.castShadow = true;
      this.spine.add(k);
    }
    if (L.bag) {
      const bag = box(0.3, 0.38, 0.14, mat(L.bag), 0);
      bag.position.set(0, 0.32, -0.17);
      this.spine.add(bag);
    }
    if (L.dupatta) {
      const d = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.045, 6, 16, Math.PI * 1.2), mat(L.dupatta, 0.9));
      d.rotation.set(Math.PI / 2.2, 0, Math.PI * 1.4);
      d.position.set(0, 0.52, 0.02);
      this.spine.add(d);
    }

    this.neck = new THREE.Group();
    this.neck.position.y = 0.6;
    this.spine.add(this.neck);
    this.neck.add(capsule(0.055, 0.05, skin, 0.05));
    this.head = new THREE.Group();
    this.head.position.y = 0.12;
    this.neck.add(this.head);
    const headM = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), skin);
    headM.scale.set(0.9, 1.1, 1);
    headM.position.y = 0.1;
    headM.castShadow = true;
    this.head.add(headM);
    // nose, ears, eyes
    const nose = box(0.025, 0.04, 0.03, skin, 0);
    nose.position.set(0, 0.09, 0.11);
    this.head.add(nose);
    const eyeM = mat('#141414', 0.3);
    for (const sx of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 4), eyeM);
      e.position.set(sx * 0.038, 0.12, 0.098);
      this.head.add(e);
      const ear = box(0.02, 0.05, 0.03, skin, 0);
      ear.position.set(sx * 0.1, 0.1, 0);
      this.head.add(ear);
    }
    // hair
    if (L.hairStyle === 'long') {
      const hh = new THREE.Mesh(new THREE.SphereGeometry(0.118, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hair);
      hh.position.y = 0.11;
      this.head.add(hh);
      const back = box(0.2, 0.32, 0.07, hair, 0);
      back.position.set(0, 0.02, -0.08);
      this.head.add(back);
    } else if (L.hairStyle === 'cap') {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(L.capColor || '#222'));
      cap.position.y = 0.13;
      this.head.add(cap);
      const brim = box(0.16, 0.015, 0.1, mat(L.capColor || '#222'), 0);
      brim.position.set(0, 0.14, 0.12);
      this.head.add(brim);
    } else {
      const hh = new THREE.Mesh(new THREE.SphereGeometry(0.116, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.45), hair);
      hh.position.set(0, 0.125, -0.008);
      this.head.add(hh);
    }
    if (L.beard) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.4), hair);
      b.position.set(0, 0.1, 0.012);
      b.scale.set(0.95, 1.05, 1.05);
      this.head.add(b);
    }
    if (L.glasses) {
      const gm = mat('#111', 0.3);
      const fr = box(0.18, 0.012, 0.01, gm, 0);
      fr.position.set(0, 0.125, 0.105);
      this.head.add(fr);
    }

    // arms
    this.arms = [];
    for (const sx of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(sx * 0.215 * w, 0.52, 0);
      this.spine.add(shoulder);
      shoulder.add(capsule(0.052, 0.22, L.sleeves === 'short' ? shirt : shirt));
      const elbow = new THREE.Group();
      elbow.position.y = -0.3;
      shoulder.add(elbow);
      elbow.add(capsule(0.045, 0.2, L.sleeves === 'short' ? skin : shirt));
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 6), skin);
      hand.position.y = -0.31;
      hand.scale.set(0.8, 1.1, 0.6);
      elbow.add(hand);
      const handSocket = new THREE.Group();
      handSocket.position.y = -0.33;
      elbow.add(handSocket);
      this.arms.push({ shoulder, elbow, hand: handSocket, side: sx });
    }
    // legs
    this.legs = [];
    for (const sx of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(sx * 0.1 * w, -0.04, 0);
      this.hips.add(hip);
      hip.add(capsule(0.075 * w, 0.32, pants));
      const knee = new THREE.Group();
      knee.position.y = -0.45;
      hip.add(knee);
      knee.add(capsule(0.06, 0.32, pants));
      const foot = box(0.1, 0.07, 0.25, shoes, 0);
      foot.position.set(0, -0.43, 0.05);
      knee.add(foot);
      this.legs.push({ hip, knee, side: sx });
    }
    this.root.scale.setScalar(s * 0 + 1);
    this.phase = 0;
    this.aim = 0; // 0..1 blend into an aiming pose
    this.item = null;
  }

  /** Put an item mesh in the right hand (or null). */
  hold(mesh) {
    const h = this.arms[1].hand;
    if (this.item) h.remove(this.item);
    this.item = mesh;
    if (mesh) h.add(mesh);
  }

  /**
   * speed: m/s along the ground, air: in the air, dt: seconds, aimPitch: radians, driving: seated pose.
   */
  animate(dt, { speed = 0, air = false, aiming = false, aimPitch = 0, driving = false, twoHanded = false } = {}) {
    const run = THREE.MathUtils.clamp((speed - 2) / 4, 0, 1);
    const moving = THREE.MathUtils.clamp(speed / 1.5, 0, 1);
    this.phase += dt * (speed > 0.1 ? 1.6 + speed * 1.15 : 0);
    this.aim = THREE.MathUtils.damp(this.aim, aiming ? 1 : 0, 14, dt);
    const p = this.phase;
    const sw = Math.sin(p), cs = Math.cos(p);
    const legAmp = (0.45 + run * 0.4) * moving;
    const [lA, rA] = this.arms, [lL, rL] = this.legs;

    if (driving) {
      for (const L of this.legs) { L.hip.rotation.x = -1.4; L.knee.rotation.x = 1.3; }
      for (const A of this.arms) { A.shoulder.rotation.set(-1.0, 0, -A.side * 0.15); A.elbow.rotation.x = -0.5; }
      this.body.position.y = -0.35;
      this.spine.rotation.x = -0.1;
      return;
    }
    this.body.position.y = 0;
    if (air) {
      lL.hip.rotation.x = -0.6; lL.knee.rotation.x = 0.9;
      rL.hip.rotation.x = 0.2; rL.knee.rotation.x = 0.4;
      lA.shoulder.rotation.set(-0.4, 0, 0.5); rA.shoulder.rotation.set(-0.4, 0, -0.5);
    } else {
      lL.hip.rotation.x = sw * legAmp;
      rL.hip.rotation.x = -sw * legAmp;
      lL.knee.rotation.x = Math.max(0, -cs) * legAmp * 1.6 + 0.05;
      rL.knee.rotation.x = Math.max(0, cs) * legAmp * 1.6 + 0.05;
      const armAmp = (0.35 + run * 0.55) * moving;
      lA.shoulder.rotation.set(-sw * armAmp, 0, 0.08);
      rA.shoulder.rotation.set(sw * armAmp, 0, -0.08);
      lA.elbow.rotation.x = -0.15 - run * 1.1 * moving;
      rA.elbow.rotation.x = -0.15 - run * 1.1 * moving;
    }
    // breathing and bob
    const t = performance.now() / 1000;
    this.body.position.y = moving ? Math.abs(Math.sin(p)) * 0.05 * (1 + run) - 0.02 : Math.sin(t * 2) * 0.004;
    this.spine.rotation.x = run * 0.22 * moving;
    this.spine.rotation.y = sw * 0.08 * moving;

    // aiming: right arm straight out, left supports for two-handed items
    if (this.aim > 0.01) {
      const a = this.aim;
      rA.shoulder.rotation.x = THREE.MathUtils.lerp(rA.shoulder.rotation.x, -Math.PI / 2 - aimPitch, a);
      rA.shoulder.rotation.z = THREE.MathUtils.lerp(rA.shoulder.rotation.z, 0.1, a);
      rA.elbow.rotation.x = THREE.MathUtils.lerp(rA.elbow.rotation.x, 0, a);
      if (twoHanded) {
        lA.shoulder.rotation.x = THREE.MathUtils.lerp(lA.shoulder.rotation.x, -Math.PI / 2 - aimPitch + 0.2, a);
        lA.shoulder.rotation.z = THREE.MathUtils.lerp(lA.shoulder.rotation.z, -0.6, a);
        lA.elbow.rotation.x = THREE.MathUtils.lerp(lA.elbow.rotation.x, -0.5, a);
      }
      this.spine.rotation.y = THREE.MathUtils.lerp(this.spine.rotation.y, 0, a);
    }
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
    blurb: 'Runs three societies, drives her own car, has never once been late to a 8 am.',
    look: { shirt: '#8a2f45', pants: '#262a35', shoes: '#f0ece6', hair: '#1a120e', hairStyle: 'long', skin: '#c49a78', bag: '#b9946a', dupatta: '#d9b26a', height: 1.66, build: 0.9 },
  },
  {
    id: 'bilal', name: 'Bilal bhai', tag: 'Campus legend',
    blurb: 'Nobody is sure what he studies. Everyone knows his bike.',
    look: { shirt: '#e6e1d4', pants: '#e6e1d4', kameez: true, shoes: '#4a3524', hair: '#100c0a', hairStyle: 'short', beard: true, skin: '#9c7152', bag: null, build: 1.08 },
  },
];
