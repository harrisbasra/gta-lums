// A person you control on foot. Movement goes through Rapier's kinematic character controller:
// a 1.75 m capsule that slides along walls, climbs kerbs and steps up to 0.4 m, snaps to the
// ground, and shoves loose props out of the way. Speeds are measured human gaits.
import * as THREE from 'three';
import { Character } from './character.js';
import { G, groups } from '../core/physics.js';

// m/s: walk 1.4-1.7, jog ~4, sprint 7 (a fit student, not Usain Bolt)
const WALK = 1.6, JOG = 4.1, SPRINT = 7.0, GRAVITY = 19.6, JUMP = 5.0;
const RADIUS = 0.3, HALF = 0.58; // capsule: 0.3 radius + 2 x 0.58 = 1.76 m tall

export class Player {
  constructor(def, world, physics) {
    this.def = def;
    this.world = world;
    this.physics = physics;
    this.char = new Character(def.look);
    this.obj = this.char.root;
    this.obj.userData.player = this;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.heading = 0; // radians, 0 = facing -z (north)
    this.speed = 0;
    this.grounded = true;
    this.stamina = 1;
    this.health = 100;
    this.armour = 0;
    this.vehicle = null;
    this.idleTime = 0;
    this.dead = false;
    const R = physics.R;
    this.body = physics.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
    this.collider = physics.world.createCollider(
      R.ColliderDesc.capsule(HALF, RADIUS).setTranslation(0, HALF + RADIUS, 0).setCollisionGroups(groups(G.CHAR, G.STATIC | G.VEHICLE | G.PROP | G.CHAR)),
      this.body,
    );
    physics.colliderOwner.set(this.collider.handle, this);
    this.kcc = physics.world.createCharacterController(0.02);
    this.kcc.enableAutostep(0.42, 0.25, true);
    this.kcc.enableSnapToGround(0.4);
    this.kcc.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.kcc.setApplyImpulsesToDynamicBodies(true);
    this.kcc.setCharacterMass(75);
  }
  place(x, z, heading = 0, y = 0) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.heading = heading;
    this.body.setTranslation({ x, y, z }, true);
    this.body.setNextKinematicTranslation({ x, y, z });
    this.sync();
  }
  sync() {
    this.obj.position.copy(this.pos);
    this.obj.rotation.y = this.heading + Math.PI;
  }
  setEnabled(on) {
    this.collider.setEnabled(on);
  }

  /** Drive from input. camYaw: camera heading, so W walks away from the camera. */
  update(dt, input, camYaw, aiming = false, twoHanded = false, aimPitch = 0) {
    if (this.vehicle || this.dead) return;
    const m = input ? input.move() : { x: 0, y: 0 };
    const mag = Math.min(1, Math.hypot(m.x, m.y));
    const wantSprint = input && input.is('sprint') && mag > 0.1 && this.stamina > 0.05 && !aiming;
    const wantWalk = input && input.is('walk');
    const target = mag * (aiming ? WALK * 1.25 : wantWalk ? WALK : wantSprint ? SPRINT : JOG);
    this.stamina = THREE.MathUtils.clamp(this.stamina + (wantSprint ? -0.085 : 0.15) * dt, 0, 1);
    // headings grow anticlockwise (towards the left), so a right-hand input subtracts
    const dirYaw = camYaw - Math.atan2(m.x, m.y);
    const want = new THREE.Vector3(-Math.sin(dirYaw), 0, -Math.cos(dirYaw)).multiplyScalar(target);
    // people accelerate hard on foot (about 1 g) and steer less in the air
    const accel = this.grounded ? 10 : 1.5;
    this.vel.x = THREE.MathUtils.damp(this.vel.x, want.x, accel, dt);
    this.vel.z = THREE.MathUtils.damp(this.vel.z, want.z, accel, dt);
    if (aiming) this.heading = turnTowards(this.heading, camYaw, 20 * dt);
    else if (mag > 0.1) this.heading = turnTowards(this.heading, dirYaw, (wantSprint ? 7 : 10) * dt);
    if (input && input.hit('jump') && this.grounded) {
      this.vel.y = JUMP;
      this.grounded = false;
    }
    this.vel.y = this.grounded && this.vel.y <= 0 ? -2 : this.vel.y - GRAVITY * dt;

    this.kcc.computeColliderMovement(this.collider, { x: this.vel.x * dt, y: this.vel.y * dt, z: this.vel.z * dt });
    const mv = this.kcc.computedMovement();
    const was = this.grounded;
    this.grounded = this.kcc.computedGrounded();
    if (this.grounded && !was && this.vel.y < -13) this.hurt(Math.round((-this.vel.y - 13) * 7));
    if (this.grounded && this.vel.y < 0) this.vel.y = 0;
    // bumping into a ceiling stops the jump
    if (this.vel.y > 0 && mv.y < this.vel.y * dt * 0.5) this.vel.y = 0;
    this.pos.x += mv.x;
    this.pos.y += mv.y;
    this.pos.z += mv.z;
    this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y, z: this.pos.z });
    // real speed after collisions, so running into a wall stops the legs
    this.speed = Math.hypot(mv.x, mv.z) / Math.max(dt, 1e-4);
    this.idleTime = this.speed < 0.2 ? this.idleTime + dt : 0;
    this.char.animate(dt, { speed: this.speed, air: !this.grounded, aiming, twoHanded, aimPitch });
    this.sync();
  }
  idle(dt) {
    this.char.animate(dt, { speed: 0 });
  }
  hurt(n) {
    if (this.dead || this.god) return;
    const a = Math.min(this.armour, n * 0.7);
    this.armour -= a;
    this.health = Math.max(0, this.health - (n - a));
    this.lastHurt = performance.now();
  }
}

export function turnTowards(a, b, step) {
  const d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  if (Math.abs(d) < step) return b;
  return a + Math.sign(d) * step;
}
