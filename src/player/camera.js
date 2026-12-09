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
    if (mode === 'heli') return this.heliUpdate(dt, target, heading, speed);
    this.hel = null;
    if (mode === 'drive') return this.driveUpdate(dt, target, heading, speed);
    this.drv = null;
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

  /**
   * Chase camera (GTA-style). target: Vehicle.cameraTarget(), which also carries the vehicle
   * (target.veh) for its size and velocity. The pivot follows a critically damped spring with the
   * velocity fed forward (no steady lag, but the car pulls ahead under acceleration and the camera
   * catches up on braking), swings behind the direction of travel rather than the nose (so a slide
   * is framed, not followed), looks a little ahead into turns, sits lower and further back with speed.
   */
  driveUpdate(dt, target, heading, speed = 0) {
    const D = this.drv || (this.drv = { p: new THREE.Vector3().copy(target), v: new THREE.Vector3(), side: 0, fresh: true });
    const veh = target.veh;
    const dims = veh?.spec?.dims;
    const len = dims ? dims.length : 4.2;
    const lv = veh?.body ? veh.body.linvel() : null;
    const vel = _vel.set(lv ? lv.x : 0, 0, lv ? lv.z : 0);
    const sp = Math.abs(speed);
    const k = THREE.MathUtils.smoothstep(sp, 0, 32);
    // pivot spring (omega ~9 rad/s) with the velocity fed forward
    if (D.fresh || D.p.distanceToSquared(target) > 100) { D.p.copy(target); D.v.copy(vel); D.fresh = false; }
    const w = 9, h = Math.min(dt, 0.05);
    _d.copy(target).sub(D.p);
    _a.copy(_d).multiplyScalar(w * w).addScaledVector(D.v, -2 * w).addScaledVector(vel, 2 * w);
    D.v.addScaledVector(_a, h);
    D.p.addScaledVector(D.v, h);
    // follow yaw: behind the travel direction when moving forwards, behind the nose otherwise
    let want = heading;
    if (speed > 4 && vel.lengthSq() > 16) {
      const travel = Math.atan2(-vel.x, -vel.z);
      want = heading + wrapAngle(travel - heading) * 0.65;
    }
    const idle = performance.now() - this.lastLook > 900;
    if (idle && sp > 1) {
      // swing round faster while a wall is pushing the camera in (turning tight past a building)
      const rate = (2.2 + sp * 0.07) * (D.blocked ? 2.5 : 1);
      this.yaw += wrapAngle(want - this.yaw) * Math.min(1, dt * rate);
      this.pitch = THREE.MathUtils.damp(this.pitch, -0.2 + 0.07 * k, 1.5, dt);
    }
    // FOV opens with speed (feel of acceleration)
    this.cam.fov = THREE.MathUtils.damp(this.cam.fov, 64 + Math.min(sp, 40) * 0.25, 6, dt);
    this.cam.updateProjectionMatrix();
    const wantDist = (3.2 + len * 0.72) * (1 + 0.22 * k);
    const pivot = _pv.set(D.p.x, D.p.y + 1.6 - 0.25 * k, D.p.z);
    // look into the turn: shift the pivot towards where the car is going (yaw rate x speed)
    const r = veh?.body ? veh.body.angvel().y : 0;
    D.side = THREE.MathUtils.damp(D.side, THREE.MathUtils.clamp(-r * sp * 0.06, -1.4, 1.4), 3, dt);
    const right = _r.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    pivot.addScaledVector(right, D.side);
    // a wall behind the car: rise over it (look down more) before pulling in close
    const clear = (pitch) => {
      _f.set(-Math.sin(this.yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(this.yaw) * Math.cos(pitch));
      for (let s = 0.3; s <= wantDist; s += 0.25) {
        _p.copy(pivot).addScaledVector(_f, -s);
        if (_p.y < 0.25 || this.collision.inside(_p.x, _p.y, _p.z)) return Math.max(0.4, s - 0.35);
      }
      return wantDist;
    };
    let lift = 0, best = -1;
    for (const l of [0, 0.45, 0.9]) {
      const c = clear(this.pitch - l);
      if (c > best + 0.5) { best = c; lift = l; }
      if (c >= wantDist * 0.7) break;
    }
    D.lift = THREE.MathUtils.damp(D.lift || 0, lift, 4, dt);
    const pitch = this.pitch - D.lift;
    // never closer than just over the car (a wall face seen from inside is culled; the roof is not)
    const c0 = clear(pitch);
    D.blocked = c0 < wantDist * 0.5;
    const free = Math.max(c0, 0.3 * len + 1.2);
    const fwd = _f.set(-Math.sin(this.yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(this.yaw) * Math.cos(pitch));
    this.curDist = free < this.curDist ? free : THREE.MathUtils.damp(this.curDist, free, 3, dt);
    const pos = _p.copy(pivot).addScaledVector(fwd, -this.curDist);
    if (this.shake > 0) {
      pos.x += (Math.random() - 0.5) * this.shake;
      pos.y += (Math.random() - 0.5) * this.shake;
      this.shake = Math.max(0, this.shake - dt * 2.5);
    }
    // a faint rumble at high speed
    if (sp > 22) pos.y += Math.sin(performance.now() * 0.05) * 0.004 * (sp - 22) * 0.2;
    this.cam.position.copy(pos);
    this.cam.lookAt(_la.copy(pivot).addScaledVector(fwd, 10));
    return { fwd, pivot };
  }

  /**
   * Helicopter chase camera: behind and above, swinging round behind the direction of travel at speed,
   * tilting with the climb or descent so it looks where the aircraft is going; a soft spring on the
   * pivot, no speed rumble, a fraction of the usual shake. Holding the right mouse button frees it.
   */
  heliUpdate(dt, target, heading) {
    this.drv = null;
    const H = this.hel || (this.hel = { p: new THREE.Vector3().copy(target), v: new THREE.Vector3(), fresh: true });
    const veh = target.veh;
    const lv = veh?.body ? veh.body.linvel() : null;
    const vel = _vel.set(lv ? lv.x : 0, lv ? lv.y : 0, lv ? lv.z : 0);
    if (H.fresh || H.p.distanceToSquared(target) > 400) {
      H.p.copy(target); H.v.copy(vel); H.fresh = false;
      this.yaw = heading; this.pitch = -0.26;
    }
    const w = 6, h = Math.min(dt, 0.05);
    _d.copy(target).sub(H.p);
    _a.copy(_d).multiplyScalar(w * w).addScaledVector(H.v, -2 * w).addScaledVector(vel, 2 * w);
    H.v.addScaledVector(_a, h);
    H.p.addScaledVector(H.v, h);
    const gs = Math.hypot(vel.x, vel.z);
    if (performance.now() - this.lastLook > 1500) {
      let want = heading;
      if (gs > 8) want = heading + wrapAngle(Math.atan2(-vel.x, -vel.z) - heading) * 0.8 * THREE.MathUtils.smoothstep(gs, 8, 25);
      this.yaw += wrapAngle(want - this.yaw) * Math.min(1, dt * (1.5 + gs * 0.03));
      const climb = Math.atan2(vel.y, Math.max(gs, 8));
      this.pitch = THREE.MathUtils.damp(this.pitch, -0.24 + THREE.MathUtils.clamp(climb * 0.5, -0.3, 0.2), 2, dt);
    }
    this.cam.fov = THREE.MathUtils.damp(this.cam.fov, 60 + Math.min(gs, 60) * 0.15, 4, dt);
    this.cam.updateProjectionMatrix();
    const dist = 13 + Math.min(gs, 60) * 0.07;
    const pivot = _pv.copy(H.p);
    const fwd = _f.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    // pull in in front of a wall or roof; never below 1.2 m
    let free = dist;
    for (let s = 1; s <= dist; s += 0.5) {
      _p.copy(pivot).addScaledVector(fwd, -s);
      if (this.collision.inside(_p.x, _p.y, _p.z)) { free = Math.max(4, s - 0.6); break; }
    }
    this.curDist = free < this.curDist ? free : THREE.MathUtils.damp(this.curDist, free, 3, dt);
    const pos = _p.copy(pivot).addScaledVector(fwd, -this.curDist);
    if (pos.y < 1.2) pos.y = 1.2;
    if (this.shake > 0) {
      pos.x += (Math.random() - 0.5) * this.shake * 0.3;
      pos.y += (Math.random() - 0.5) * this.shake * 0.3;
      this.shake = Math.max(0, this.shake - dt * 2.5);
    }
    this.cam.position.copy(pos);
    // aim a little ahead along the flight path
    this.cam.lookAt(_la.copy(pivot).addScaledVector(fwd, 10).addScaledVector(vel, 0.25));
    return { fwd, pivot };
  }
}

const _vel = new THREE.Vector3(), _d = new THREE.Vector3(), _a = new THREE.Vector3(), _pv = new THREE.Vector3();
const _r = new THREE.Vector3(), _f = new THREE.Vector3(), _p = new THREE.Vector3(), _la = new THREE.Vector3();
const wrapAngle = (a) => ((a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
