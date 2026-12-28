// Basketball at the court by the Sports Complex: ten free throws, or a 3-point contest (five racks
// of five from around the arc, the last ball of each rack worth two, 70 seconds). Hold to charge,
// release in the green: the shot meter sets the launch speed around the one that drops the ball
// through the middle of the ring at a 52 degree release. The ball bounces off the backboard, the ring
// (a torus) and the floor with measured restitutions.
// Dimensions: FIBA Official Basketball Rules 2024 (ring 3.05 m, inner diameter 450-459 mm, ring 151 mm
// from the board, free-throw line 4.60 m from the board face, 3-point line 6.75 m from the ring).
// Restitution: ball on floor ~0.8 (FIBA drop test), on the ring ~0.5-0.65, on the board ~0.6 (guesses
// within published ranges, e.g. Okubo & Hubbard 2006).
import * as THREE from 'three';
import { Ball } from './ballphys.js';
import { hoop, basketball, arrowMarker } from './models.js';
import { Actor } from './actors.js';
import { disposeTree, Overlay, Sfx, Voice, CamRig, rnd, pick, clamp } from './common.js';

const H = 1 / 240;
const RING = new THREE.Vector3(0, 3.05, 0.151 + 0.2286);
const RING_R = 0.2286 + 0.01, TUBE = 0.01;
const RELEASE_ANGLE = 52 * Math.PI / 180;
const KEYS = '<kbd>A</kbd><kbd>D</kbd> / mouse aim · hold <kbd>Space</kbd> or the mouse, release in the green · <kbd>Esc</kbd> pause';
const LINES = {
  swish: ['Nothing but net!', 'Swish! Kya baat hai!', 'Pure.'],
  make: ['Bucket!', 'Rattles in!', 'Off the glass and in!'],
  miss: ['Off the rim.', 'Short!', 'Long, off the back iron.', 'Airball! The hostel will never let you forget it.'],
};
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _n = new THREE.Vector3();

export default class Basketball {
  constructor(sys, opts = {}) {
    this.sys = sys;
    this.game = sys.game;
    this.opts = opts;
    this.mode = opts.mode || 'free';
    this.time = 0;
    this.waiters = [];
    this.drivesPlayer = true;
    this.log = [];
  }

  async build() {
    const g = this.game, Hh = this.sys.hoop;
    this.origin = new THREE.Vector3(Hh.x, 0.02, Hh.z);
    this.yaw = Math.atan2(Hh.ux, Hh.uz);
    const root = (this.root = new THREE.Group());
    root.position.copy(this.origin);
    root.rotation.y = this.yaw;
    g.scene.add(root);
    this.hoopMesh = hoop();
    root.add(this.hoopMesh);
    this.net = this.hoopMesh.userData.net;
    this.ballMesh = basketball();
    root.add(this.ballMesh);
    this.held = basketball();
    this.arrow = arrowMarker(0xf0c25a, 1.6);
    root.add(this.arrow);
    this.ball = new Ball('basketball');
    this.me = new Actor(this.origin, { char: g.player.char, obj: g.player.obj }, g.scene);
    this.me.yaw = this.yaw;
    this.actors = [this.me];
    // rack markers on the floor for the contest
    if (this.mode === 'three') {
      this.spots = [-78, -40, 0, 40, 78].map((a) => { const r = Math.abs(a) > 70 ? 6.85 : 7.0; return { x: Math.sin(a * Math.PI / 180) * r, z: RING.z + Math.cos(a * Math.PI / 180) * r }; });
      const rackG = new THREE.CylinderGeometry(0.35, 0.35, 0.05, 16);
      const rackM = new THREE.MeshStandardMaterial({ color: 0x24324a, roughness: 0.6 });
      for (const s of this.spots) { const m = new THREE.Mesh(rackG, rackM); const d = Math.hypot(s.x, s.z - RING.z); m.position.set(s.x + (s.x / d) * 1.0, 0.03, s.z + ((s.z - RING.z) / d) * 1.0); root.add(m); }
    } else this.spots = [{ x: 0, z: 4.6 + 0.15 }];
    this.ui = new Overlay(this.mode === 'free' ? 'Free throws' : '3-point contest');
    this.sfx = new Sfx(g);
    this.voice = new Voice(g);
    this.rig = new CamRig(g.camera);
    this.onMouse = (e) => { this.mx = (e.clientX / innerWidth) * 2 - 1; this.mouseMoved = true; };
    this.onDown = (e) => { if (e.button === 0) this.mouseDown = true; };
    this.onUp = (e) => { if (e.button === 0) this.mouseDown = false; };
    addEventListener('mousemove', this.onMouse);
    addEventListener('mousedown', this.onDown);
    addEventListener('mouseup', this.onUp);
  }

  W(x, y, z, out = new THREE.Vector3()) { return this.root.localToWorld(out.set(x, y, z)); }

  dispose() {
    if (this.disposed || !this.ui) return;
    this.disposed = true;
    removeEventListener('mousemove', this.onMouse);
    removeEventListener('mousedown', this.onDown);
    removeEventListener('mouseup', this.onUp);
    this.me.y = 0;
    this.game.player.char.hold(null);
    this.game.scene.remove(this.root);
    disposeTree(this.root);
    disposeTree(this.held);
    this.voice.stop();
    this.ui.dispose();
    this.rig.restore();
  }

  sleep(s) { return new Promise((r) => this.waiters.push({ t: this.time + s, r })); }
  until(pred, timeout = 30) { return new Promise((r) => this.waiters.push({ pred, t: this.time + timeout, r })); }

  async run() {
    await this.build();
    const three = this.mode === 'three';
    this.score = 0; this.made = 0; this.shots = 0; this.threes = 0;
    this.clock = three ? 70 : null;
    this.ui.help(KEYS);
    this.ui.say(three ? '<b>3-point contest.</b> Five racks, 70 seconds, the last ball of each rack is worth two.' : '<b>Free throws.</b> Ten shots from the line.');
    const total = three ? 25 : 10;
    for (let i = 0; i < total && !this.quit; i++) {
      if (three && this.clock <= 0) break;
      const spot = this.spots[three ? Math.floor(i / 5) : 0];
      const money = three && i % 5 === 4;
      await this.shoot(spot, money, i);
      this.board();
    }
    const won = three ? this.score >= 15 : this.made >= 7;
    this.ui.call(won ? 'WELL SHOT' : 'TIME', three ? `${this.score} points` : `${this.made} / 10`, won ? '#f0c25a' : '#f4f1ea', 3500);
    if (won) this.sfx.play('cheer');
    await this.sleep(3.6);
    this.dispose();
    return { mode: this.mode, score: three ? this.score : this.made, made: this.made, shots: this.shots, threes: this.threes, won, log: this.log, prize: three ? this.score * 40 : this.made * 50, summary: three ? `${this.score} points` : `${this.made}/10 free throws` };
  }

  board() {
    const three = this.mode === 'three';
    const clock = three ? ` · ${Math.max(0, this.clock).toFixed(1)} s` : '';
    this.ui.board(`<div class="t">${three ? '3-point contest' : 'Free throws'}</div><div class="big">${three ? this.score : `${this.made}/${this.shots}`}</div><div class="row">${three ? `${this.made} made of ${this.shots}` : 'Ten shots'}${clock}</div>`);
  }

  /** Speed that drops a ball released at p (local) at the release angle through the ring centre. */
  idealSpeed(p, aimYaw) {
    const b = this.probe ||= new Ball('basketball');
    const reach = (v) => {
      b.pos.copy(p);
      b.vel.set(Math.sin(aimYaw) * Math.cos(RELEASE_ANGLE), Math.sin(RELEASE_ANGLE), -Math.cos(aimYaw) * Math.cos(RELEASE_ANGLE)).multiplyScalar(v);
      b.spin.set(0, 0, 0);
      for (let i = 0; i < 2000; i++) {
        const prevY = b.pos.y;
        b.step(H);
        if (b.vel.y < 0 && prevY >= RING.y && b.pos.y < RING.y) return Math.hypot(b.pos.x - p.x, b.pos.z - p.z);
        if (b.pos.y < 0) return 0;
      }
      return 0;
    };
    // aim a few centimetres past the middle: a ball dropping at ~45 degrees clears the front of the ring
    const dist = Math.hypot(RING.x - p.x, RING.z - p.z) + 0.07;
    let lo = 4, hi = 14;
    for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (reach(m) < dist) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }

  async shoot(spot, money, i) {
    const three = this.mode === 'three';
    const me = this.me;
    const face = Math.atan2(-(RING.x - spot.x), -(RING.z - spot.z));
    me.place(spot.x, spot.z, face);
    me.face = face;
    this.game.player.char.hold(this.held);
    this.held.visible = true;
    this.ballMesh.visible = false;
    this.phase = 'aim';
    this.aimOff = 0;
    const input = this.game.input;
    let u = 0, charging = false, dir = 1, release = null;
    const releaseP = new THREE.Vector3(spot.x - Math.sin(face) * 0.35, 2.25, spot.z - Math.cos(face) * 0.35);
    this.ui.say(money ? '<b>Money ball!</b> Two points.' : three ? `Rack ${Math.floor(i / 5) + 1}, ball ${(i % 5) + 1}` : `Shot ${i + 1} of 10`, 1500);
    while (release == null && !this.quit) {
      await this.sleep(0);
      if (this.paused) continue;
      const dt = this.dt, m = input.move();
      this.aimOff = clamp(this.aimOff + m.x * dt * 0.12, -0.12, 0.12);
      if (this.mouseMoved) { this.aimOff = clamp(this.mx * 0.12, -0.12, 0.12); this.mouseMoved = false; }
      this.arrow.position.set(spot.x, 0.04, spot.z);
      this.arrow.rotation.y = face - this.aimOff;
      if (three) { this.clock -= dt; this.board(); if (this.clock <= 0) return; }
      const hold = input.is('jump') || this.mouseDown;
      if (hold) {
        charging = true;
        u += dir * dt * 1.15;
        if (u > 1) { u = 1; dir = -1; } else if (u < 0) { u = 0; dir = 1; }
      } else if (charging) release = u;
      // the green narrows from further out
      const w = three ? 0.05 : 0.065;
      this.ui.meter(charging, { v: u, needle: u, zone: [0.5 - w * 2, 0.5 + w * 2], zone2: [0.5 - w * 0.6, 0.5 + w * 0.6], label: money ? 'Money ball' : 'Shot' });
    }
    this.ui.meter(false);
    this.arrow.visible = false;
    if (this.quit) return;
    // the shot: a little hop and the release
    me.play('throw', { fade: 0.08 });
    this.hopT = 0.5;
    await this.sleep(0.32);
    this.held.visible = false;
    this.ballMesh.visible = true;
    const aimYaw = Math.atan2(RING.x - releaseP.x, -(RING.z - releaseP.z)) + this.aimOff * 0.25 + rnd(-0.008, 0.008);
    const v0 = this.idealSpeed(releaseP, aimYaw);
    const err = release - 0.5;
    const v = v0 * (1 + err * 0.2) * (1 + rnd(-0.004, 0.004));
    const b = this.ball;
    b.pos.copy(releaseP);
    b.vel.set(Math.sin(aimYaw) * Math.cos(RELEASE_ANGLE), Math.sin(RELEASE_ANGLE), -Math.cos(aimYaw) * Math.cos(RELEASE_ANGLE)).multiplyScalar(v);
    // backspin about 2-3 rev/s on a good release (axis: the shooter's right)
    b.spin.set(-Math.cos(aimYaw), 0, -Math.sin(aimYaw)).multiplyScalar(16);
    b.magnus = 0.6;
    b.swing = 0;
    this.phase = 'flight';
    this.made1 = false;
    this.rimHits = 0;
    this.boardHit = false;
    this.flightT = 0;
    this.shots++;
    this.camFollow = 0;
    await this.until(() => this.phase === 'done', 6);
    const pts = this.made1 ? (money ? 2 : 1) : 0;
    if (this.made1) {
      this.made++;
      this.score += pts;
      if (three) this.threes++;
      const swish = !this.rimHits && !this.boardHit;
      this.ui.call(swish ? 'SWISH' : 'BUCKET', money ? '+2' : '+1', '#7fe07a', 1000);
      this.ui.say(pick(swish ? LINES.swish : LINES.make), 1600);
      if (this.made % 3 === 0) this.voice.say(pick(LINES.swish));
    } else this.ui.say(pick(LINES.miss), 1400);
    this.log.push({ spot: [+spot.x.toFixed(2), +spot.z.toFixed(2)], meter: +release.toFixed(3), v: +v.toFixed(2), vIdeal: +v0.toFixed(2), made: this.made1, rim: this.rimHits, board: this.boardHit });
    if (!three) await this.sleep(0.6);
  }

  stepBall() {
    const b = this.ball, prevY = b.pos.y, prevZ = b.pos.z;
    b.step(H);
    // floor
    if (b.pos.y < b.r && b.vel.y < 0) { if (-b.vel.y > 0.8) this.sfx.play('thud', Math.min(1, -b.vel.y / 6)); b.bounce(0, 0.8, 0.3); }
    // backboard face (z = 0), 1.80 x 1.05 m with the bottom edge 2.90 m up
    if (b.vel.z < 0 && prevZ >= b.r && b.pos.z < b.r && Math.abs(b.pos.x) < 0.9 && b.pos.y > 2.9 && b.pos.y < 3.95) {
      b.pos.z = b.r;
      b.vel.z = -b.vel.z * 0.6;
      b.vel.x *= 0.85; b.vel.y *= 0.85;
      this.boardHit = true;
      this.sfx.play('board');
    }
    // the ring: a torus around RING
    const dx = b.pos.x - RING.x, dz = b.pos.z - RING.z, dh = Math.hypot(dx, dz) || 1e-6;
    const qx = RING.x + (dx / dh) * RING_R, qz = RING.z + (dz / dh) * RING_R;
    _n.set(b.pos.x - qx, b.pos.y - RING.y, b.pos.z - qz);
    const d = _n.length(), min = b.r + TUBE;
    if (d < min && d > 1e-6) {
      _n.multiplyScalar(1 / d);
      const vn = b.vel.dot(_n);
      if (vn < 0) {
        b.vel.addScaledVector(_n, -1.58 * vn);
        // friction along the ring takes some of the tangential speed
        b.vel.multiplyScalar(0.92);
        if (-vn > 0.4) { this.rimHits++; this.sfx.play('rim', Math.min(1, -vn / 4)); }
      }
      b.pos.addScaledVector(_n, min - d);
    }
    // through the hoop: the centre crosses the ring plane downwards inside the ring
    if (!this.made1 && b.vel.y < 0 && prevY >= RING.y && b.pos.y < RING.y && dh < RING_R - b.r * 0.35) {
      this.made1 = true;
      this.sfx.play('swish', 1);
      this.netT = 0.5;
      b.vel.x *= 0.6; b.vel.z *= 0.6; b.vel.y *= 0.75; // the net slows it
    }
    this.flightT += H;
    if (this.flightT > 3.2 || (b.pos.y < b.r + 0.01 && b.vel.length() < 1.2 && this.flightT > 1)) this.phase = 'done';
  }

  update(dt) {
    this.dt = dt;
    if (this.paused) return;
    this.time += dt;
    for (let i = this.waiters.length - 1; i >= 0; i--) {
      const w = this.waiters[i];
      if ((w.pred && w.pred()) || this.time >= w.t) { this.waiters.splice(i, 1); w.r(); }
    }
    if (this.phase === 'flight') {
      this.acc = (this.acc || 0) + dt;
      while (this.acc >= H && this.phase === 'flight') { this.acc -= H; this.stepBall(); }
    }
    if (this.hopT > 0) { this.hopT -= dt; this.me.y = Math.sin(clamp(1 - this.hopT / 0.5, 0, 1) * Math.PI) * 0.25; } else this.me.y = 0;
    for (const a of this.actors) a.update(dt);
    this.arrow.visible = this.phase === 'aim';
    this.ballMesh.position.copy(this.ball.pos);
    this.ballMesh.rotation.x += dt * 12;
    // the net jiggles after a make
    if (this.netT > 0) { this.netT -= dt; const s = 1 + Math.sin(this.netT * 40) * this.netT * 0.25; this.net.scale.set(1 / s, s, 1 / s); } else this.net.scale.set(1, 1, 1);
  }

  camera(dt) {
    const r = this.rig, s = this.me;
    const fx = -Math.sin(s.heading), fz = -Math.cos(s.heading);
    // behind the shooter's shoulder, looking up at the ring; drifts with the ball
    const look = this.phase === 'flight' ? _w.set(RING.x * 0.5 + this.ball.pos.x * 0.5, (RING.y + this.ball.pos.y) / 2, (RING.z + this.ball.pos.z) / 2) : _w.copy(RING).setY(2.7);
    r.to(this.W(s.x - fx * 3.4 + fz * 0.8, 2.5, s.z - fz * 3.4 - fx * 0.8, _v), this.W(look.x, look.y, look.z, _w), 52, 4);
    if (!this.cutOnce) { this.cutOnce = true; r.cut(r.wantPos, r.wantLook, r.wantFov); }
    r.update(dt);
  }
}
