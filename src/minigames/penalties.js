// Penalty shootout at the football field: five kicks each against an AI keeper and an AI taker,
// then sudden death. You aim on the goal, charge the power and add curve; in goal you pick a side
// and time the dive. Ball flight uses the shared model (drag above the drag crisis, Magnus bend).
// Frame: origin at the middle of the goal line, local +z out into the field (the spot at z = 11 m,
// IFAB Law 14), x across the goal; the goal frame is rotated into the world by the field's axis.
import * as THREE from 'three';
import { Ball } from './ballphys.js';
import { footballGoal, football, ringMarker } from './models.js';
import { Actor, kitLook } from './actors.js';
import { disposeTree, Overlay, Sfx, Voice, CamRig, rnd, pick, clamp } from './common.js';

const H = 1 / 240;
const GOAL_HW = 3.66, BAR = 2.44, POST_R = 0.06, SPOT = 11;
const KEYS = {
  kick: '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / mouse aim · <kbd>Q</kbd><kbd>E</kbd> curve<br>hold <kbd>Space</kbd> for power, release to shoot · <kbd>Esc</kbd> pause',
  save: '<kbd>A</kbd> / <kbd>D</kbd> pick a side (+<kbd>W</kbd> high) · <kbd>Space</kbd> dive as he strikes it · <kbd>Esc</kbd> pause',
};
const LINES = {
  goal: ['GOAL! Kya finish hai!', 'Top corner! Unstoppable.', 'Sends the keeper the wrong way!', 'Shandaar! Bottom corner.'],
  saved: ['SAVED! What a stop!', 'Bachaa liya! Brilliant from the keeper.', 'Palmed away!'],
  miss: ['Over the bar!', 'Wide! He has dragged it past the post.', 'Off the woodwork and out!'],
};
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

export default class Penalties {
  constructor(sys, opts = {}) {
    this.sys = sys;
    this.game = sys.game;
    this.opts = opts;
    this.time = 0;
    this.waiters = [];
    this.drivesPlayer = true;
  }

  async build() {
    const g = this.game;
    const G = this.sys.goal;
    this.origin = new THREE.Vector3(G.x, 0.02, G.z);
    this.yaw = Math.atan2(G.ux, G.uz);
    const root = (this.root = new THREE.Group());
    root.position.copy(this.origin);
    root.rotation.y = this.yaw;
    g.scene.add(root);
    const goal = footballGoal();
    goal.rotation.y = Math.PI; // net behind the line (-z)
    root.add(goal);
    // penalty spot and the 18-yard box lines
    const spot = new THREE.Mesh(new THREE.CircleGeometry(0.11, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    spot.position.set(0, 0.03, SPOT);
    root.add(spot);
    this.ballMesh = football();
    root.add(this.ballMesh);
    this.reticle = ringMarker(0xf0c25a, 0.3);
    this.reticle.rotation.x = Math.PI / 2;
    root.add(this.reticle);
    this.ball = new Ball('football');
    const mk = (look) => { const a = new Actor(this.origin, look, g.scene); a.yaw = this.yaw; return a; };
    this.me = new Actor(this.origin, { char: g.player.char, obj: g.player.obj }, g.scene);
    this.me.yaw = this.yaw;
    this.aiKeeper = mk(kitLook('#e8d23a', '#1a1a1a', { gloves: true }));
    this.aiTaker = mk(kitLook('#b01e2e', '#f4f4f4'));
    this.actors = [this.me, this.aiKeeper, this.aiTaker];
    this.ui = new Overlay('Penalties');
    this.sfx = new Sfx(g);
    this.voice = new Voice(g);
    this.rig = new CamRig(g.camera);
    this.onMouse = (e) => { this.mx = (e.clientX / innerWidth) * 2 - 1; this.my = (e.clientY / innerHeight) * 2 - 1; this.mouseMoved = true; };
    this.onDown = (e) => { if (e.button === 0) this.mouseDown = true; };
    this.onUp = (e) => { if (e.button === 0) this.mouseDown = false; };
    addEventListener('mousemove', this.onMouse);
    addEventListener('mousedown', this.onDown);
    addEventListener('mouseup', this.onUp);
    this.sfx.bed(true);
    this.log = [];
  }

  /** Local point to world. */
  W(x, y, z, out = new THREE.Vector3()) { return this.root.localToWorld(out.set(x, y, z)); }

  dispose() {
    if (this.disposed || !this.ui) return;
    this.disposed = true;
    removeEventListener('mousemove', this.onMouse);
    removeEventListener('mousedown', this.onDown);
    removeEventListener('mouseup', this.onUp);
    for (const a of this.actors) { a.roll = 0; a.y = 0; a.dispose(this.game.scene); }
    this.game.scene.remove(this.root);
    disposeTree(this.root);
    this.sfx.bed(false);
    this.voice.stop();
    this.ui.dispose();
    this.rig.restore();
  }

  sleep(s) { return new Promise((r) => this.waiters.push({ t: this.time + s, r })); }
  until(pred, timeout = 30) { return new Promise((r) => this.waiters.push({ pred, t: this.time + timeout, r })); }

  async run() {
    await this.build();
    const score = { me: [], ai: [] };
    this.score = score;
    this.ui.say('<b>Penalty shootout.</b> Five each. Pick your spot.');
    this.voice.say('Penalty shootout at the LUMS football ground!', { force: true });
    let round = 0;
    for (;;) {
      if (this.quit) break;
      score.me.push(await this.myKick(round));
      this.board();
      if (this.decided(score, round, true)) break;
      score.ai.push(await this.theirKick(round));
      this.board();
      round++;
      if (this.decided(score, round, false)) break;
      if (round >= 10) break;
    }
    const a = score.me.filter(Boolean).length, b = score.ai.filter(Boolean).length;
    const won = a > b;
    const saved = score.ai.filter((x) => x === false).length;
    this.ui.call(won ? 'YOU WIN' : 'YOU LOSE', `${a} - ${b}`, won ? '#f0c25a' : '#e0463c', 4000);
    if (won) this.sfx.play('roar');
    await this.sleep(4.2);
    this.dispose();
    return { scored: a, conceded: b, saved, won, kicks: this.log, prize: won ? 1000 + a * 100 : a * 100, summary: `Shootout ${a}-${b}` };
  }

  /** After each kick: can the other side still catch up? */
  decided(s, round, midRound) {
    const a = s.me.filter(Boolean).length, b = s.ai.filter(Boolean).length;
    const ka = s.me.length, kb = s.ai.length;
    if (ka <= 5 && kb <= 5) {
      const leftA = 5 - ka, leftB = 5 - kb;
      if (a > b + leftB || b > a + leftA) return true;
      return false;
    }
    // sudden death: after both have kicked in a round
    return !midRound && ka === kb && a !== b;
  }

  board() {
    const s = this.score;
    const dots = (arr) => Array.from({ length: Math.max(5, arr.length) }, (_, i) => `<i class="${arr[i] === true ? 'f' : arr[i] === false ? 'w' : ''}">${arr[i] === true ? '●' : arr[i] === false ? '×' : ''}</i>`).join('');
    const a = s.me.filter(Boolean).length, b = s.ai.filter(Boolean).length;
    this.ui.board(`<div class="t">Shootout</div><div class="big">${a} - ${b}</div><div class="row">You</div><div class="balls">${dots(s.me)}</div><div class="row">Them</div><div class="balls">${dots(s.ai)}</div>`);
  }

  resetBall() {
    this.ball.pos.set(0, this.ball.r, SPOT);
    this.ball.vel.set(0, 0, 0);
    this.ball.spin.set(0, 0, 0);
    this.ballMesh.position.copy(this.ball.pos);
    this.live = false;
    this.result = null;
    this.touched = false;
  }

  // ------------------------------------------------------------------ you shoot
  async myKick(round) {
    this.resetBall();
    this.ui.help(KEYS.kick);
    this.view = 'kick';
    this.keeper = this.aiKeeper;
    this.aiKeeper.place(0, 0.25, Math.PI);
    this.aiKeeper.face = Math.PI;
    this.aiTaker.place(-14, 18, 0);
    this.me.place(-1.2, SPOT + 3.2, 0.35);
    this.me.face = Math.atan2(1.2, 3.2);
    this.aimX ??= 0; this.aimY ??= 1.0; this.curve = 0;
    this.reticle.visible = true;
    this.ui.say(`Kick ${round + 1}. Aim, then hold <b>Space</b> for power.`, 2500);
    const input = this.game.input;
    let power = 0, charging = false, done = false;
    while (!done && !this.quit) {
      await this.sleep(0);
      if (this.paused) continue;
      const dt = this.dt, m = input.move();
      this.aimX = clamp(this.aimX + m.x * dt * 3, -4.4, 4.4);
      this.aimY = clamp(this.aimY + m.y * dt * 2, 0.1, 3.0);
      if (this.mouseMoved) { this.aimX = clamp(this.mx * 4.6, -4.4, 4.4); this.aimY = clamp(1.4 - this.my * 2.2, 0.1, 3); this.mouseMoved = false; }
      if (input.is('switcher')) this.curve = clamp(this.curve - dt * 1.5, -1, 1);
      if (input.down.has('KeyE')) this.curve = clamp(this.curve + dt * 1.5, -1, 1);
      this.reticle.position.set(this.aimX, this.aimY, 0.05);
      const hold = input.is('jump') || this.mouseDown;
      if (hold) { charging = true; power = Math.min(1.08, power + dt * 0.9); }
      else if (charging) done = true;
      this.ui.meter(charging, { v: Math.min(1, power), zone: [0.6, 0.85], zone2: [0.85, 1], label: `Power · curve ${this.curve > 0.1 ? 'right' : this.curve < -0.1 ? 'left' : 'none'}` });
    }
    this.ui.meter(false);
    this.reticle.visible = false;
    // the run-up and strike
    this.me.runTo(-0.35, SPOT + 0.45, 4.2);
    this.me.arrive = 0.08;
    await this.until(() => !this.me.target, 3);
    this.kickT = 0.25;
    this.sfx.play('kick');
    const shot = this.solveShot(this.aimX, this.aimY, power, this.curve, false);
    // the keeper commits as the ball is struck and reads it now and then
    this.aiDive(shot);
    this.view = 'flight';
    const res = await this.flight();
    this.log.push({ by: 'you', aim: [+this.aimX.toFixed(2), +this.aimY.toFixed(2)], power: +power.toFixed(2), curve: +this.curve.toFixed(2), speed: +(shot.v * 3.6).toFixed(0), at: shot.cross, result: res });
    await this.callResult(res, true);
    return res === 'goal';
  }

  /** Launch velocity so the ball crosses the goal line at (x, y), with drag and curve. */
  solveShot(x, y, power, curve, ai) {
    const b = this.ball;
    // a well-struck penalty leaves the boot at 25-30 m/s; overhit ones rise (Lees & Nolan 1998)
    const v = 15 + Math.min(power, 1) * 15;
    let sx = 0.12 + (ai ? 0.18 : 0), sy = 0.1;
    if (power > 0.85) { sy += (power - 0.85) * 3.2; sx += (power - 0.85) * 1.2; }
    if (power < 0.5) sx += 0.1;
    const tx = x + gauss() * sx, ty = Math.max(0.05, y + Math.abs(gauss()) * sy * (power > 0.85 ? 1 : 0) + gauss() * sy * 0.5);
    const spinY = curve * 55; // rad/s sidespin (about 9 rev/s for a bent shot)
    const setup = (yaw, el) => {
      b.pos.set(0, b.r, SPOT);
      b.vel.set(Math.sin(yaw) * Math.cos(el), Math.sin(el), -Math.cos(yaw) * Math.cos(el)).multiplyScalar(v);
      b.spin.set(-20, spinY, 0); // a little topspin-free backspin off the laces
      b.magnus = 1;
      b.swing = 0;
      b.t = 0;
    };
    const cross = (yaw, el) => {
      setup(yaw, el);
      for (let i = 0; i < 1200 && b.pos.z > 0; i++) { b.step(H); if (b.pos.y < b.r && b.vel.y < 0) b.bounce(0, 0.6, 0.4); }
      return { x: b.pos.x, y: b.pos.y, t: b.t };
    };
    let yaw = Math.atan2(tx, SPOT), el = 0.05;
    for (let outer = 0; outer < 3; outer++) {
      let lo = -0.05, hi = 0.6;
      for (let i = 0; i < 18; i++) { el = (lo + hi) / 2; if (cross(yaw, el).y < ty) lo = el; else hi = el; }
      const c = cross(yaw, el);
      yaw += Math.atan2(tx - c.x, SPOT);
    }
    const c = cross(yaw, el);
    setup(yaw, el);
    this.live = true;
    return { v, cross: { x: +c.x.toFixed(2), y: +c.y.toFixed(2), t: +c.t.toFixed(2) } };
  }

  aiDive(shot) {
    // keepers dive to a side about 94 % of the time and guess right not much better than chance
    // (Bar-Eli et al. 2007, 286 top-league penalties); this one reads the taker one time in ten
    const read = Math.random() < 0.1;
    const side = read ? Math.sign(shot.cross.x) * (Math.abs(shot.cross.x) < 0.8 ? 0 : 1) : Math.random() < 0.15 ? 0 : pick([-1, 1]);
    const high = read ? shot.cross.y > 1.3 : Math.random() < 0.3;
    this.dive = { side, high, t: rnd(0.02, 0.12), start: this.time, who: this.aiKeeper };
  }

  // ------------------------------------------------------------------ you keep
  async theirKick(round) {
    this.resetBall();
    this.ui.help(KEYS.save);
    this.view = 'keep';
    this.keeper = this.me;
    this.me.place(0, 0.25, Math.PI);
    this.me.face = Math.PI;
    this.aiKeeper.place(16, 14, -Math.PI / 2);
    const t = this.aiTaker;
    t.place(1.0, SPOT + 3.4, -0.3);
    t.face = Math.atan2(-1.0, 3.4);
    this.ui.say(`Their kick ${round + 1}. Pick a side and dive as he strikes it.`, 2500);
    // the taker picks a corner (most go low to the keeper's sides)
    const corner = pick([[-2.9, 0.4], [2.9, 0.4], [-2.6, 2.0], [2.6, 2.0], [0, 1.2], [-1.6, 0.6], [1.6, 0.6]]);
    const power = rnd(0.62, 0.95);
    await this.sleep(1.2);
    t.runTo(0.35, SPOT + 0.45, 4.2);
    t.arrive = 0.08;
    let side = 0, high = false;
    this.dive = null;
    const input = this.game.input;
    let striking = false;
    await this.until(() => {
      const m = input.move();
      side = m.x > 0.3 ? 1 : m.x < -0.3 ? -1 : 0;
      high = m.y > 0.3;
      // diving early lets him pick the other corner
      if (!this.dive && (input.hit('jump') || this.mouseDown)) this.dive = { side: -side, high, t: 0, start: this.time, who: this.me, early: !striking };
      if (!t.target) striking = true;
      return striking;
    }, 6);
    // note: you face the taker, so your left is the goal's +x
    let aim = corner;
    if (this.dive?.early && Math.random() < 0.6) aim = [-Math.sign(this.dive.side || 1) * 2.8, rnd(0.3, 1.6)];
    this.kickerAct = t;
    this.kickT = 0.25;
    this.sfx.play('kick');
    const shot = this.solveShot(aim[0], aim[1], power, rnd(-0.4, 0.4), true);
    // you still have a moment to go after the strike
    await this.until(() => { if (!this.dive && (input.hit('jump') || this.mouseDown)) { const m = input.move(); this.dive = { side: -(m.x > 0.3 ? 1 : m.x < -0.3 ? -1 : 0), high: m.y > 0.3, t: 0, start: this.time, who: this.me }; } return !this.live || this.ball.pos.z < 1; }, 3);
    const res = await this.flight();
    this.log.push({ by: 'them', aim, speed: +(shot.v * 3.6).toFixed(0), at: shot.cross, dive: this.dive ? { side: this.dive.side, high: this.dive.high, early: !!this.dive.early } : null, result: res });
    await this.callResult(res, false);
    return res === 'goal';
  }

  // ------------------------------------------------------------------ the ball in flight
  async flight() {
    await this.until(() => this.result != null, 6);
    this.live = false;
    return this.result || 'miss';
  }

  stepBall() {
    const b = this.ball;
    const pz = b.pos.z;
    b.step(H);
    if (b.pos.y < b.r && b.vel.y < 0) {
      b.bounce(0, 0.6, 0.45);
      if (Math.abs(b.vel.y) > 1) this.sfx.play('thud', 0.3);
    }
    // the woodwork: posts and the crossbar as cylinders
    for (const sx of [-1, 1]) this.hitBar(sx * (GOAL_HW + POST_R), null, 0, true);
    this.hitBar(null, BAR + POST_R, 0, false);
    // the keeper
    if (!this.touched && this.result == null && b.pos.z < 1.2 && b.pos.z > -0.2) this.keeperTouch();
    // crossing the line
    if (this.result == null && pz >= 0 && b.pos.z < 0) {
      const inGoal = Math.abs(b.pos.x) < GOAL_HW - b.r * 0.2 && b.pos.y < BAR - b.r * 0.2;
      if (inGoal) { this.result = this.touched && b.vel.z > -3 ? 'saved' : 'goal'; this.netT = 0; }
      else this.result = this.touched ? 'saved' : 'miss';
    }
    // the net catches it
    if (b.pos.z < 0 && Math.abs(b.pos.x) < GOAL_HW && b.pos.y < BAR && pz >= -2) {
      if (b.pos.z < -1.85) { b.vel.z = Math.abs(b.vel.z) * 0.1; b.vel.x *= 0.3; b.vel.y *= 0.3; this.sfx.play('swish', 0.4); }
    }
    // gone well past or stopped in front
    // coming back out off the woodwork or the keeper
    if (this.result == null && b.pos.z > 0.3 && b.vel.z > 0.5 && b.t > 0.25) this.result = this.touched ? 'saved' : 'miss';
    if (this.result == null && (b.pos.z < -4 || (b.vel.lengthSq() < 0.5 && b.pos.y <= b.r + 0.01 && b.t > 0.5))) this.result = this.touched ? 'saved' : 'miss';
  }

  hitBar(x, y, z, vertical) {
    const b = this.ball;
    let dx, dy;
    if (vertical) { if (b.pos.y > BAR + POST_R) return; dx = b.pos.x - x; dy = 0; }
    else { if (Math.abs(b.pos.x) > GOAL_HW + POST_R) return; dx = 0; dy = b.pos.y - y; }
    const dz = b.pos.z - z;
    const d = Math.hypot(dx, dy, dz), min = POST_R + b.r;
    if (d >= min || d < 1e-6) return;
    const nx = dx / d, ny = dy / d, nz = dz / d;
    const vn = b.vel.x * nx + b.vel.y * ny + b.vel.z * nz;
    if (vn >= 0) return;
    b.vel.x -= 1.6 * vn * nx; b.vel.y -= 1.6 * vn * ny; b.vel.z -= 1.6 * vn * nz;
    b.pos.x += nx * (min - d); b.pos.y += ny * (min - d); b.pos.z += nz * (min - d);
    this.sfx.play('post', Math.min(1, -vn / 15));
    this.woodwork = true;
  }

  /** Is the ball inside the keeper's reach right now? Reach follows the dive. */
  keeperTouch() {
    const k = this.keeper, b = this.ball;
    // hands: about 0.9 m around the chest, the body a 0.35 m capsule; the dive carries both sideways
    const cx = k.x, cy = 1.15 + k.y;
    const dx = b.pos.x - cx, dy = b.pos.y - cy;
    const along = Math.abs(k.roll) > 0.3 ? 1.25 : 0.95; // stretched out along the dive
    const r = Math.hypot(dx / along, dy / 1.1);
    if (r < 1.0) {
      this.touched = true;
      this.sfx.play('catch');
      // parried: most of the pace goes, out wide or up
      b.vel.z = Math.abs(b.vel.z) * rnd(0.15, 0.4);
      b.vel.x = Math.sign(dx || 1) * rnd(3, 7);
      b.vel.y = rnd(1, 4);
    }
  }

  updateDive(dt) {
    const d = this.dive;
    if (!d) return;
    const k = d.who;
    const t = this.time - d.start - d.t;
    if (t < 0) return;
    // a dive carries the body ~2.4 m sideways in ~0.75 s (club keepers; elite ones are a little quicker, Spratford et al. 2009)
    const u = clamp(t / 0.75, 0, 1);
    const ease = 1 - (1 - u) * (1 - u);
    const reach = d.side * 2.4;
    // the keeper faces +z (heading PI), so his left is +x in the goal frame
    k.x = reach * ease;
    k.y = d.high ? Math.sin(u * Math.PI) * 0.7 : Math.sin(u * Math.PI) * 0.25;
    k.roll = d.side ? -d.side * ease * (d.high ? 1.0 : 1.3) : 0;
    if (!d.side && d.high) k.y = Math.sin(u * Math.PI) * 0.55;
  }

  async callResult(res, mine) {
    const good = (res === 'goal') === mine;
    const line = pick(LINES[res === 'goal' ? 'goal' : res === 'saved' ? 'saved' : 'miss']);
    this.ui.call(res === 'goal' ? 'GOAL!' : res === 'saved' ? 'SAVED!' : 'MISS!', '', good ? '#7fe07a' : '#e0463c', 1800);
    this.ui.say(line);
    this.voice.say(line, { force: true });
    this.sfx.play(good ? 'cheer' : 'ooh');
    this.woodwork = false;
    await this.sleep(2.4);
    this.dive = null;
    for (const a of this.actors) { a.roll = 0; a.y = 0; }
  }

  update(dt) {
    this.dt = dt;
    if (this.paused) return;
    this.time += dt;
    for (let i = this.waiters.length - 1; i >= 0; i--) {
      const w = this.waiters[i];
      if ((w.pred && w.pred()) || this.time >= w.t) { this.waiters.splice(i, 1); w.r(); }
    }
    if (this.live || this.result != null) {
      this.acc = (this.acc || 0) + dt;
      while (this.acc >= H) { this.acc -= H; this.stepBall(); }
    }
    this.updateDive(dt);
    for (const a of this.actors) a.update(dt);
    // the kicking leg: swing the right thigh through after the animation
    if (this.kickT > 0) {
      this.kickT -= dt;
      const who = this.keeper === this.me ? this.aiTaker : this.me;
      const u = 1 - this.kickT / 0.25;
      who.bend(who.char.legs[1].hip, 1, 0, 0, -Math.sin(u * Math.PI) * 1.3);
      who.bend(who.char.legs[1].knee, 1, 0, 0, Math.sin(u * Math.PI) * 0.5);
    }
    this.ballMesh.position.copy(this.ball.pos);
    if (this.live) this.ballMesh.rotation.x -= this.ball.vel.length() * dt * 3;
  }

  camera(dt) {
    const r = this.rig, b = this.ball.pos;
    if (this.view === 'keep' || (this.view === 'flight' && this.keeper === this.me)) {
      // behind the goal, through the net, looking out at the taker
      r.to(this.W(0.35, 1.5, -1.85, _v), this.W(0, 1.0, SPOT * 0.7, _w), 62, 5);
    } else if (this.view === 'flight' || (this.live && this.keeper === this.aiKeeper)) {
      r.to(this.W(b.x * 0.3, 1.7, Math.max(b.z + 6, 7), _v), this.W(b.x * 0.6, 1.1, 0, _w), 45, 3);
    } else {
      r.to(this.W(0.5, 2.1, SPOT + 7.6, _v), this.W(-0.3, 1.0, 0, _w), 40, 5);
    }
    if (!this.cutOnce) { this.cutOnce = true; r.cut(r.wantPos, r.wantLook, r.wantFov); }
    r.update(dt);
  }
}

function gauss() { return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5; }
