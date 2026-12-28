// People in the minigames: a Character placed in a local frame (origin + x/z), walking or running to
// targets with human gaits, turning, and playing clips. No physics bodies: the minigames move
// their people themselves and nobody else needs to collide with them while a game runs.
import * as THREE from 'three';
import { Character } from '../player/character.js';
import { civilianLook } from '../combat/looks.js';
import { turn } from './common.js';

const _q = new THREE.Quaternion(), _qo = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qw = new THREE.Quaternion(), _qp2 = new THREE.Quaternion(), _ax = new THREE.Vector3();

export class Actor {
  /**
   * origin: Vector3 of the local frame in the world. look: a Character look, or { char, obj } to
   * drive an existing person (the player).
   */
  constructor(origin, look, scene) {
    this.origin = origin;
    if (look && look.char) {
      this.char = look.char;
      this.obj = look.obj;
      this.borrowed = true;
    } else {
      this.char = new Character(look || civilianLook());
      this.obj = this.char.root;
      scene.add(this.obj);
    }
    this.x = 0; this.z = 0; this.y = 0;
    this.heading = 0;
    this.speed = 0;
    this.target = null; // {x, z}
    this.maxSpeed = 5.5;
    this.face = null; // heading to turn to when standing
    this.arrive = 0.25;
    this.frozen = false; // pose driven elsewhere (replay)
    this.yaw = 0; // rotation of the local frame about y (local +z faces world (sin yaw, cos yaw))
    this.roll = 0; // lean about the body's forward axis (keeper dives)
  }
  place(x, z, heading = this.heading) {
    this.x = x; this.z = z; this.heading = heading;
    this.target = null;
    this.speed = 0;
    this.sync();
  }
  runTo(x, z, speed = this.maxSpeed) {
    this.target = this.target || { x: 0, z: 0 };
    this.target.x = x; this.target.z = z;
    this.want = speed;
  }
  stop() { this.target = null; }
  play(clip, opts) { return this.char.play(clip, opts); }
  /** Distance to a local point. */
  dist(x, z) { return Math.hypot(x - this.x, z - this.z); }
  update(dt) {
    if (this.frozen) return;
    let want = 0;
    if (this.target) {
      const dx = this.target.x - this.x, dz = this.target.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d < this.arrive) this.target = null;
      else {
        // slow down over the last couple of metres
        want = Math.min(this.want, d * 2.2 + 0.4);
        this.heading = turn(this.heading, Math.atan2(-dx, -dz), 9 * dt);
      }
    } else if (this.face != null) this.heading = turn(this.heading, this.face, 6 * dt);
    // people accelerate at about 4-6 m/s^2 from standing (sprint starts)
    this.speed += THREE.MathUtils.clamp(want - this.speed, -9 * dt, 5.5 * dt);
    if (this.speed > 0.01) {
      this.x -= Math.sin(this.heading) * this.speed * dt;
      this.z -= Math.cos(this.heading) * this.speed * dt;
    }
    this.sync();
    this.char.animate(dt, { speed: this.speed });
  }
  sync() {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    this.obj.position.set(this.origin.x + this.x * c + this.z * s, this.origin.y + this.y, this.origin.z - this.x * s + this.z * c);
    this.obj.rotation.set(0, this.heading + this.yaw + Math.PI, this.roll);
  }

  /**
   * Swing a limb after the animation has posed it: rotate a bone by angle about an axis given in
   * the body frame of obj (+z forward, +y up, +x the left hand side), whatever the bone's own axes are.
   */
  bend(bone, ax, ay, az, angle) {
    if (!bone || !angle) return;
    this.obj.updateMatrixWorld(true);
    _q.setFromAxisAngle(_ax.set(ax, ay, az).normalize(), angle);
    this.obj.getWorldQuaternion(_qo);
    bone.parent.getWorldQuaternion(_qp);
    // world rotation = qo * q * qo^-1; in parent space: qp^-1 * world * qp
    _qw.copy(_qo).multiply(_q).multiply(_qo.invert());
    _qp2.copy(_qp).invert().multiply(_qw).multiply(_qp);
    bone.quaternion.premultiply(_qp2);
  }
  dispose(scene) {
    if (this.borrowed) return;
    this.char.hold(null);
    this.char.mixer?.stopAllAction();
    this.char.material?.dispose();
    scene.remove(this.obj);
  }
}

/** A cricket whites look: cream shirt and trousers, white shoes, maybe a cap. */
export function whitesLook(team = 'home') {
  const L = civilianLook();
  L.female = false;
  L.sex = 'm';
  L.hijab = null; L.dupatta = null; L.pattern = null; L.bag = null; L.glasses = false;
  L.outfit = 'shirt';
  L.shirt = team === 'home' ? '#efece2' : '#e9e6da';
  L.pants = team === 'home' ? '#ece8dc' : '#e2dccb';
  L.shoes = '#f2f2ef';
  L.sole = '#f4f4f0';
  L.hairCut = Math.random() < 0.5 ? 'parted' : 'buzzed';
  L.height = 1.68 + Math.random() * 0.16;
  L.build = 0.96 + Math.random() * 0.08;
  if (Math.random() < 0.4) { L.cap = true; L.capColor = team === 'home' ? '#1d3b2a' : '#2a2f5a'; }
  return L;
}

/** Coloured kit (football): shirt / shorts colours. */
export function kitLook(shirt, pants, extra = {}) {
  const L = civilianLook();
  Object.assign(L, { female: false, sex: 'm', hijab: null, dupatta: null, pattern: null, bag: null, outfit: 'tee', shirt, pants, shoes: '#1a1a1a', sole: '#f0f0f0', glasses: false }, extra);
  return L;
}
