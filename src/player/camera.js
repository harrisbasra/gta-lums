// Third-person follow camera: orbit with the mouse, over-the-shoulder when aiming, pulled in
// when a wall gets between you and the camera, wider and lower when driving.
import * as THREE from 'three';

export class FollowCamera {
  constructor(camera, collision) {
    this.cam = camera;
    this.collision = collision;
    this.yaw = 0;
    this.pitch = -0.18;
    this.dist = 4.2;
    this.curDist = 4.2;
    this.shoulder = 0;
    this.fov = 62;
    this.lastLook = 0;
    this.shake = 0;
    this.sens = 0.0022;
  }
  look(dx, dy) {
    if (dx || dy) this.lastLook = performance.now();
    this.yaw -= dx * this.sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * this.sens, -1.2, 0.9);
  }
  /**
   * target: point to follow; mode: 'foot' | 'aim' | 'drive'; heading: what the target faces
   * (the camera drifts behind it after a few seconds without mouse input, like GTA).
   */
  update(dt, target, mode, heading, speed = 0) {
    const aim = mode === 'aim', drive = mode === 'drive';
    const wantDist = aim ? 1.7 : drive ? 6.5 + Math.min(speed, 30) * 0.06 : this.dist;
    this.shoulder = THREE.MathUtils.damp(this.shoulder, aim ? 0.55 : 0, 10, dt);
    const fov = aim ? 48 : drive ? 64 + Math.min(speed, 40) * 0.25 : this.fov;
    this.cam.fov = THREE.MathUtils.damp(this.cam.fov, fov, 6, dt);
    this.cam.updateProjectionMatrix();
    // drift behind the heading when moving and not looking around
    if (heading != null && performance.now() - this.lastLook > (drive ? 900 : 2500) && speed > 1) {
      let d = ((heading - this.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      this.yaw += d * Math.min(1, dt * (drive ? 2.2 : 0.8));
      if (drive) this.pitch = THREE.MathUtils.damp(this.pitch, -0.2, 1.5, dt);
    }
    const pivot = new THREE.Vector3(target.x, target.y + (drive ? 1.6 : 1.55), target.z);
    const fwd = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    pivot.addScaledVector(right, this.shoulder);
    // pull in if a building or the ground is in the way
    let free = wantDist;
    for (let s = 0.3; s <= wantDist; s += 0.25) {
      const p = pivot.clone().addScaledVector(fwd, -s);
      if (p.y < 0.25 || this.collision.inside(p.x, p.y, p.z)) { free = Math.max(0.4, s - 0.35); break; }
    }
    this.curDist = free < this.curDist ? free : THREE.MathUtils.damp(this.curDist, free, 4, dt);
    const pos = pivot.clone().addScaledVector(fwd, -this.curDist);
    if (this.shake > 0) {
      pos.x += (Math.random() - 0.5) * this.shake;
      pos.y += (Math.random() - 0.5) * this.shake;
      this.shake = Math.max(0, this.shake - dt * 2.5);
    }
    this.cam.position.copy(pos);
    this.cam.lookAt(pivot.clone().addScaledVector(fwd, 10));
    return { fwd, pivot };
  }
}
