// The main gate's boom barrier and its guards. A red-and-white striped pole on a post across the
// inbound road just inside the gate, lifted by the guard for vehicles with a campus sticker: security
// and university vehicles, the traffic (staff, students), and the cast's own cars; strangers (a stolen
// car) are refused until they leave, or smash through, which breaks the pole and gets the guards on
// the radio. Two guards stand by the booth; the pole is a kinematic collider, so it really stops you.
import * as THREE from 'three';
import { G, groups } from '../core/physics.js';
import { Character } from '../player/character.js';
import { guardLook } from '../combat/looks.js';

const _Z = new THREE.Vector3(0, 0, 1);
const LIFT_RATE = 1.4; // rad/s: ~1.1 s to go up (typical boom barrier opening times 1-4 s)

export class GateBarrier {
  constructor(sys, gate) {
    this.sys = sys;
    const game = (this.game = sys.game);
    const [ix, iz] = gate.in || [0, 1];
    const il = Math.hypot(ix, iz) || 1;
    this.ix = ix / il; this.iz = iz / il;
    this.px = -this.iz; this.pz = this.ix; // across the road
    const w = gate.w || 7;
    this.len = w - 0.4;
    // 9 m inside the gate line, on the inbound side
    this.cx = gate.x + this.ix * 9; this.cz = gate.z + this.iz * 9;
    const postX = this.cx + this.px * (w / 2 + 0.35), postZ = this.cz + this.pz * (w / 2 + 0.35);
    this.post = new THREE.Vector3(postX, 0, postZ);
    this.angle = 0; // 0 down, PI/2 up
    this.want = 0;
    this.broken = false;
    this.refuseT = 0;
    this.hold = 0;
    // ---- model: post with a motor housing, the striped pole (one canvas texture), a rest fork
    const root = new THREE.Group();
    root.position.copy(this.post);
    root.rotation.y = Math.atan2(-this.pz, this.px); // local -x runs across the road, away from the post
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.0, 0.35).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.6 }));
    housing.castShadow = true;
    root.add(housing);
    const pivot = new THREE.Group();
    pivot.position.set(0, 0.95, 0);
    root.add(pivot);
    const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    let map = null;
    if (c) {
      c.width = 256; c.height = 8;
      const g = c.getContext('2d');
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#f2f2ee' : '#c81e1e'; g.fillRect(i * 32, 0, 32, 8); }
      map = new THREE.CanvasTexture(c);
      map.colorSpace = THREE.SRGBColorSpace;
    }
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, this.len, 10).rotateZ(Math.PI / 2).translate(-this.len / 2 - 0.15, 0, 0), new THREE.MeshStandardMaterial({ map, roughness: 0.4, color: map ? 0xffffff : 0xc81e1e }));
    pole.castShadow = true;
    pivot.add(pole);
    const fork = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.08).translate(-this.len - 0.05, 0.45, 0), housing.material);
    root.add(fork);
    root.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
    game.scene.add(root);
    this.root = root; this.pivot = pivot; this.pole = pole;
    // ---- collider: a kinematic box that follows the pole
    const P = game.physics, R = P.R;
    this.body = P.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
    this.collider = P.world.createCollider(R.ColliderDesc.cuboid(this.len / 2, 0.06, 0.06).setCollisionGroups(groups(G.STATIC, 0xffff & ~G.WHEELRAY)), this.body);
    this.placeCollider();
    // ---- guards by the booth (on the post side), idling
    this.guards = [];
    for (const [a, b] of [[1.6, -1.2], [2.3, 0.9]]) {
      let ch;
      try { ch = new Character(guardLook()); } catch { break; }
      ch.root.position.set(postX + this.px * a + this.ix * b, 0, postZ + this.pz * a + this.iz * b);
      ch.root.rotation.y = Math.atan2(-this.px, -this.pz); // facing the road (characters face +z)
      game.scene.add(ch.root);
      this.guards.push(ch);
    }
  }

  owns(handle) { return !this.broken && handle === this.collider.handle; }

  placeCollider() {
    // pole centre in the post's frame: the pivot 0.95 m up, the pole swung up by `angle` about local z
    const l = this.len / 2 + 0.15, a = this.angle;
    this.root.updateMatrixWorld();
    const mid = (this._mid ||= new THREE.Vector3()).set(-l * Math.cos(a), 0.95 + l * Math.sin(a), 0).applyMatrix4(this.root.matrixWorld);
    const q = (this._q ||= new THREE.Quaternion()).copy(this.root.quaternion);
    q.multiply((this._qz ||= new THREE.Quaternion()).setFromAxisAngle(_Z, -a));
    this.body.setNextKinematicTranslation({ x: mid.x, y: mid.y, z: mid.z });
    this.body.setNextKinematicRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
  }

  /** May this vehicle through? Campus stickers: security, university, traffic, the cast's own cars. */
  authorised(v) {
    if (v.security || v.police || v.ai || v.shuttle) return true;
    const o = v.owner;
    return o === 'security' || o === 'lums' || o === 'everyone' || (!!o && v.driver?.def?.id === o);
  }

  update(dt) {
    if (this.broken) return;
    const sys = this.sys, game = this.game;
    // who is near the pole, coming towards it?
    let open = false;
    for (const v of sys.list) {
      if (v.heli || v.dead || !v.body) continue;
      const dx = v.pos.x - this.cx, dz = v.pos.z - this.cz;
      const d = Math.hypot(dx, dz);
      if (d > 16) continue;
      const moving = (v.driver || v.ai) && !v.parkedFlag;
      if (!moving) continue;
      if (this.authorised(v)) { open = true; break; }
      if (v.driver === game.player && d < 12 && Math.abs(v.speed) < 1.5 && this.refuseT <= 0) {
        this.refuseT = 8;
        game.notify?.('<b>Guard:</b> "Sticker nahi hai? Yeh gaari andar nahi ja sakti." The barrier stays down.', 4000);
        game.audio?.play?.('whistle', { pos: this.post, volume: 0.7 });
      }
    }
    this.refuseT -= dt;
    // stay up a couple of seconds after the last car
    this.hold = open ? 2.5 : this.hold - dt;
    this.want = this.hold > 0 ? Math.PI / 2 - 0.05 : 0;
    const before = this.angle;
    this.angle += Math.max(-LIFT_RATE * dt, Math.min(LIFT_RATE * dt, this.want - this.angle));
    if (this.angle !== before) {
      this.pivot.rotation.z = -this.angle;
      this.placeCollider();
    }
    for (const g of this.guards) if (g.root.position.distanceTo(game.camera.position) < 60) g.animate(dt, { speed: 0 });
  }

  /** A vehicle hit the pole: hard enough while it is down, and it snaps. */
  hit(v, dv) {
    if (this.broken || this.angle > 0.6 || dv < 1.5) return;
    this.broken = true;
    const game = this.game;
    game.physics.world.removeCollider(this.collider, false);
    game.physics.world.removeRigidBody(this.body);
    // the pole breaks off and lies in the road
    this.pivot.rotation.z = 0;
    this.pole.position.y = -0.92;
    this.pole.rotation.y = 0.25;
    game.audio?.play?.('crash', { pos: this.post, volume: 0.8 });
    if (v.driver === game.player) {
      game.notify?.('<b>You smashed the gate barrier.</b> The guards are on the radio.', 3500);
      game.wanted?.crime?.('witness', this.post.clone(), game.player);
    }
  }
}
