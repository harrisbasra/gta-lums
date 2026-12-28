// Carrom in the boys' hostel: a full board in a 2D overlay against a hostel-mate. You play white
// from the bottom baseline: slide the striker along the baseline, aim with the mouse (or arrows),
// hold to charge and release to flick. Pocket your coins to keep the turn; the queen must be covered
// by one of your coins on the same or the next shot. Pocketing the striker is a foul.
// Board and pieces: International Carrom Federation laws (playing surface 74 cm square, corner
// pockets 4.45 cm across, coins 3.18 cm and 5.5 g, striker 4.13 cm and 15 g, baselines 47 cm long
// and 10.15 cm in from the frame). Sliding friction on a powdered board: mu ~0.12 (guess).
import { Overlay, Sfx, CamRig, rnd, clamp } from './common.js';
import * as THREE from 'three';

const SIDE = 0.74, HALF = SIDE / 2;
const POCKET_R = 0.0445 / 2 + 0.004; // a coin drops when its centre is over the hole (with a little lip)
const COIN_R = 0.0318 / 2, STRIKER_R = 0.0413 / 2;
const COIN_M = 0.0055, STRIKER_M = 0.015;
const MU_G = 0.12 * 9.81;
const BASE_Y = HALF - 0.1015 - 0.016; // baseline centre, from the middle of the board
const BASE_HALF = 0.235;
const H = 1 / 480;
const PX = 820; // pixels per metre on the canvas

export default class Carrom {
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
    this.ui = new Overlay('Carrom');
    this.sfx = new Sfx(g);
    this.rig = new CamRig(g.camera);
    const c = (this.canvas = document.createElement('canvas'));
    const size = Math.round((SIDE + 0.16) * PX);
    const scale = Math.min(1, (innerHeight * 0.86) / size);
    c.width = c.height = size;
    c.style.width = c.style.height = `${Math.round(size * scale)}px`;
    c.className = 'mg-board2d';
    this.ui.el.appendChild(c);
    this.ctx = c.getContext('2d');
    this.scale = scale;
    this.onMove = (e) => { const p = this.toBoard(e); this.mouse = p; };
    this.onDown = (e) => { if (e.button === 0) this.mouseDown = true; };
    this.onUp = (e) => { if (e.button === 0) this.mouseDown = false; };
    c.addEventListener('mousemove', this.onMove);
    c.addEventListener('mousedown', this.onDown);
    addEventListener('mouseup', this.onUp);
    this.setup();
    // the player sits at the table, watching the board
    const t = this.sys.list.find((m) => m.id === 'carrom')?.table || { x: g.player.pos.x, z: g.player.pos.z };
    const tx = t.table?.x ?? t.x, tz = t.table?.z ?? t.z;
    this.tablePos = new THREE.Vector3(tx, (t.y || 0) + 0.8, tz);
    this.indoor = !!t.indoor;
    // outdoors, sit on the bench side of the picnic table facing it; indoors, at the desk where you
    // stand (the system puts you back where you were when the game ends)
    const P = g.player;
    if (!this.indoor) {
      P.obj.position.set(tx + 0.7, P.pos.y, tz);
      P.obj.rotation.y = Math.atan2(-(tx - (tx + 0.7)), -(tz - tz)) + Math.PI;
    }
  }

  toBoard(e) {
    const r = this.canvas.getBoundingClientRect();
    const k = this.canvas.width / r.width;
    const x = ((e.clientX - r.left) * k - this.canvas.width / 2) / PX;
    const y = ((e.clientY - r.top) * k - this.canvas.height / 2) / PX;
    return { x, y };
  }

  dispose() {
    if (this.disposed || !this.ui) return;
    this.disposed = true;
    this.canvas.removeEventListener('mousemove', this.onMove);
    this.canvas.removeEventListener('mousedown', this.onDown);
    removeEventListener('mouseup', this.onUp);
    this.game.player.char.animate(0, {});
    this.ui.dispose();
    this.rig.restore();
  }

  sleep(s) { return new Promise((r) => this.waiters.push({ t: this.time + s, r })); }
  until(pred, timeout = 30) { return new Promise((r) => this.waiters.push({ pred, t: this.time + timeout, r })); }

  /** Queen in the centre, an inner ring of six and an outer ring of twelve, colours alternating. */
  setup() {
    const P = (this.pieces = []);
    const add = (x, y, kind) => P.push({ x, y, vx: 0, vy: 0, r: kind === 'striker' ? STRIKER_R : COIN_R, m: kind === 'striker' ? STRIKER_M : COIN_M, kind, in: false });
    add(0, 0, 'queen');
    const d = COIN_R * 2.02;
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6; add(Math.cos(a) * d, Math.sin(a) * d, i % 2 ? 'black' : 'white'); }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const rr = i % 2 ? d * Math.sqrt(3) : d * 2; // outer hexagon corners and edge middles
      const aa = i % 2 ? a : a;
      add(Math.cos(aa) * rr, Math.sin(aa) * rr, i % 2 ? 'white' : 'black');
    }
    add(0, BASE_Y, 'striker');
    this.striker = P[P.length - 1];
    this.score = { me: 0, ai: 0 };
    this.pocketed = { white: 0, black: 0 };
    this.queenPending = null; // who pocketed the queen and must cover it
    this.queenDone = false;
  }

  async run() {
    await this.build();
    this.ui.help('<kbd>A</kbd><kbd>D</kbd> slide the striker · mouse or <kbd>←</kbd><kbd>→</kbd> aim · hold <kbd>Space</kbd> / mouse to charge, release to strike · <kbd>Esc</kbd> pause');
    this.ui.say('<b>Carrom.</b> You are white, from the bottom. First to clear their coins wins.');
    let turn = 'me', turns = 0;
    while (!this.quit && turns < 80) {
      const res = turn === 'me' ? await this.myTurn() : await this.aiTurn();
      turns++;
      this.board();
      if (this.pocketed.white >= 9 || this.pocketed.black >= 9) break;
      if (!res.again) turn = turn === 'me' ? 'ai' : 'me';
      await this.sleep(0.4);
    }
    const won = this.pocketed.white >= 9 ? true : this.pocketed.black >= 9 ? false : this.score.me > this.score.ai;
    this.ui.call(won ? 'YOU WIN' : 'YOU LOSE', `${this.score.me} - ${this.score.ai}`, won ? '#f0c25a' : '#e0463c', 3500);
    this.sfx.play(won ? 'cheer' : 'ooh', 0.5);
    await this.sleep(3.6);
    this.dispose();
    return { won, me: this.score.me, ai: this.score.ai, turns, prize: won ? 500 + this.score.me * 20 : this.score.me * 20, summary: `Carrom ${this.score.me}-${this.score.ai}` };
  }

  board() {
    this.ui.board(`<div class="t">Carrom</div><div class="big">${this.score.me} - ${this.score.ai}</div><div class="row">White ${this.pocketed.white}/9 · Black ${this.pocketed.black}/9${this.queenDone ? '' : ' · Queen on the board'}</div>`);
  }

  placeStriker(side) {
    const s = this.striker;
    s.in = false;
    s.vx = s.vy = 0;
    s.y = side === 'me' ? BASE_Y : -BASE_Y;
    s.x = clamp(s.x || 0, -BASE_HALF, BASE_HALF);
    this.fixStriker();
  }

  /** Keep the striker off coins that sit on the baseline. */
  fixStriker() {
    const s = this.striker;
    for (let k = 0; k < 20; k++) {
      const hit = this.pieces.find((p) => p !== s && !p.in && Math.hypot(p.x - s.x, p.y - s.y) < p.r + s.r);
      if (!hit) return true;
      s.x = clamp(s.x + (s.x < hit.x ? -1 : 1) * 0.01, -BASE_HALF, BASE_HALF);
    }
    return false;
  }

  async myTurn() {
    this.placeStriker('me');
    this.aim = this.aim ?? -Math.PI / 2;
    const input = this.game.input;
    let power = 0, charging = false, shot = false;
    while (!shot && !this.quit) {
      await this.sleep(0);
      if (this.paused) continue;
      const dt = this.dt, s = this.striker;
      if (input.is('left')) { s.x = clamp(s.x - dt * 0.25, -BASE_HALF, BASE_HALF); this.fixStriker(); }
      if (input.is('right')) { s.x = clamp(s.x + dt * 0.25, -BASE_HALF, BASE_HALF); this.fixStriker(); }
      if (input.down.has('ArrowLeft')) this.aim -= dt * 1.2;
      if (input.down.has('ArrowRight')) this.aim += dt * 1.2;
      if (this.mouse && !charging) { const a = Math.atan2(this.mouse.y - s.y, this.mouse.x - s.x); if (Math.hypot(this.mouse.x - s.x, this.mouse.y - s.y) > 0.03) this.aim = a; }
      // you may only shoot forwards (towards the opponent's side) or square
      this.aim = clamp(this.aim, -Math.PI + 0.05, -0.05);
      const hold = input.is('jump') || this.mouseDown;
      if (hold) { charging = true; power = Math.min(1, power + dt * 0.8); } else if (charging) shot = true;
      this.ui.meter(charging, { v: power, zone: [0.3, 0.7], label: 'Strike' });
    }
    this.ui.meter(false);
    if (this.quit) return { again: false };
    return this.strike(this.aim, 0.4 + power * 4.2, 'me');
  }

  /** The hostel-mate looks for a clean cut: a coin, a pocket, and a striker spot on his baseline. */
  async aiTurn() {
    this.placeStriker('ai');
    await this.sleep(0.9);
    const s = this.striker, mine = 'black';
    let best = null;
    const pockets = [[-HALF, -HALF], [HALF, -HALF], [-HALF, HALF], [HALF, HALF]];
    for (let sx = -BASE_HALF; sx <= BASE_HALF + 1e-6; sx += BASE_HALF / 8) {
      for (const c of this.pieces) {
        if (c.in || (c.kind !== mine && !(c.kind === 'queen' && !this.queenDone))) continue;
        for (const [px, py] of pockets) {
          const dx = px - c.x, dy = py - c.y, dl = Math.hypot(dx, dy);
          const gx = c.x - (dx / dl) * (c.r + s.r), gy = c.y - (dy / dl) * (c.r + s.r);
          const ax = gx - sx, ay = gy - -BASE_Y, al = Math.hypot(ax, ay);
          if (ay <= 0.01) continue; // he must shoot forwards (towards +y)
          const cut = Math.acos(clamp((ax * dx + ay * dy) / (al * dl), -1, 1));
          if (cut > 1.2) continue;
          if (!this.clear(sx, -BASE_Y, gx, gy, s.r, c) || !this.clear(c.x, c.y, px, py, c.r, c)) continue;
          const score = -cut * 2 - dl * 1.5 - al * 0.8 + (c.kind === 'queen' ? 0.3 : 0);
          if (!best || score > best.score) best = { sx, ang: Math.atan2(ay, ax), score, dist: al + dl * 2.2, cut };
        }
      }
    }
    if (best) {
      s.x = best.sx;
      this.fixStriker();
      await this.sleep(0.5);
      const v = clamp(1.1 + best.dist * 2.4 / Math.max(0.35, Math.cos(best.cut)), 1, 4.4);
      return this.strike(best.ang + rnd(-1, 1) * 0.022, v, 'ai');
    }
    // nothing clean: a hard break into the pack
    s.x = rnd(-0.1, 0.1);
    this.fixStriker();
    return this.strike(Math.PI / 2 + rnd(-0.2, 0.2), 3.6, 'ai');
  }

  /** Is the straight path from (x0, y0) to (x1, y1) of a disc radius r free of other pieces? */
  clear(x0, y0, x1, y1, r, ignore) {
    const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1e-6;
    for (const p of this.pieces) {
      if (p.in || p === ignore || p === this.striker) continue;
      const t = clamp(((p.x - x0) * dx + (p.y - y0) * dy) / (L * L), 0, 1);
      if (Math.hypot(x0 + dx * t - p.x, y0 + dy * t - p.y) < r + p.r) return false;
    }
    return true;
  }

  async strike(ang, v, who) {
    const s = this.striker;
    s.vx = Math.cos(ang) * v;
    s.vy = Math.sin(ang) * v;
    this.sfx.play('click', 0.8);
    this.dropped = [];
    this.moving = true;
    await this.until(() => !this.moving, 15);
    // scoring for the shot
    const mine = who === 'me' ? 'white' : 'black', theirs = who === 'me' ? 'black' : 'white';
    const got = this.dropped.filter((p) => p.kind === mine).length;
    const gave = this.dropped.filter((p) => p.kind === theirs).length;
    const queen = this.dropped.some((p) => p.kind === 'queen');
    const foul = this.dropped.includes(s);
    this.score[who] += got;
    this.score[who === 'me' ? 'ai' : 'me'] += gave;
    this.pocketed[mine] += got;
    this.pocketed[theirs] += gave;
    let msg = '';
    if (queen) { this.queenPending = who; msg = 'Queen pocketed! Cover it.'; }
    if (this.queenPending === who && !queen) {
      if (got) { this.score[who] += 3; this.queenDone = true; this.queenPending = null; msg = 'Queen covered! +3'; this.sfx.play('cheer', 0.4); }
      else { this.returnPiece('queen'); this.queenPending = null; msg = 'Queen not covered, back to the centre.'; }
    } else if (queen && got) { this.score[who] += 3; this.queenDone = true; this.queenPending = null; msg = 'Queen and cover in one! +3'; }
    if (foul) {
      msg = 'Foul! The striker went in.';
      if (this.pocketed[mine] > 0) { this.pocketed[mine]--; this.score[who] = Math.max(0, this.score[who] - 1); this.returnPiece(mine); }
    }
    if (msg) this.ui.say(msg, 2000);
    const again = !foul && (got > 0 || (queen && this.queenPending === who));
    return { again, got, gave, foul, queen };
  }

  returnPiece(kind) {
    const p = this.pieces.find((q) => q.in && q.kind === kind);
    if (!p) return;
    p.in = false;
    p.x = 0; p.y = 0; p.vx = p.vy = 0;
    // nudge off anything in the centre
    for (let k = 0; k < 30 && this.pieces.some((q) => q !== p && !q.in && Math.hypot(q.x - p.x, q.y - p.y) < q.r + p.r); k++) { p.x += rnd(-0.02, 0.02); p.y += rnd(-0.02, 0.02); }
  }

  stepPhysics() {
    const P = this.pieces;
    let any = false;
    for (const p of P) {
      if (p.in) continue;
      const sp = Math.hypot(p.vx, p.vy);
      if (sp > 0) {
        const ns = Math.max(0, sp - MU_G * H);
        p.vx *= ns / sp; p.vy *= ns / sp;
        p.x += p.vx * H; p.y += p.vy * H;
        if (ns > 0.002) any = true; else { p.vx = p.vy = 0; }
      }
      // cushions
      const lim = HALF - p.r;
      if (p.x < -lim && p.vx < 0) { p.x = -lim; p.vx = -p.vx * 0.72; this.tick(p, 'wall'); }
      if (p.x > lim && p.vx > 0) { p.x = lim; p.vx = -p.vx * 0.72; this.tick(p, 'wall'); }
      if (p.y < -lim && p.vy < 0) { p.y = -lim; p.vy = -p.vy * 0.72; this.tick(p, 'wall'); }
      if (p.y > lim && p.vy > 0) { p.y = lim; p.vy = -p.vy * 0.72; this.tick(p, 'wall'); }
      // pockets
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const px = sx * (HALF - POCKET_R * 0.9), py = sy * (HALF - POCKET_R * 0.9);
        if (Math.hypot(p.x - px, p.y - py) < POCKET_R) { p.in = true; p.vx = p.vy = 0; this.dropped.push(p); this.sfx.play('pocket', 0.7); }
      }
    }
    // disc collisions (restitution ~0.9 for wood on wood, a guess)
    for (let i = 0; i < P.length; i++) {
      const a = P[i];
      if (a.in) continue;
      for (let j = i + 1; j < P.length; j++) {
        const b = P[j];
        if (b.in) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = a.r + b.r;
        if (d >= min || d < 1e-9) continue;
        const nx = dx / d, ny = dy / d;
        const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        const push = (min - d) / 2;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        if (rel <= 0) continue;
        const jimp = ((1 + 0.9) * rel) / (1 / a.m + 1 / b.m);
        a.vx -= (jimp / a.m) * nx; a.vy -= (jimp / a.m) * ny;
        b.vx += (jimp / b.m) * nx; b.vy += (jimp / b.m) * ny;
        if (rel > 0.2) this.tick(a, 'coin');
        any = true;
      }
    }
    return any;
  }

  tick(p, kind) {
    const now = this.time;
    if (now - (this.lastTick || 0) < 0.03) return;
    this.lastTick = now;
    if (kind === 'coin' || Math.hypot(p.vx, p.vy) > 0.4) this.sfx.play('click', 0.4);
  }

  update(dt) {
    this.dt = dt;
    if (this.paused) return;
    this.time += dt;
    for (let i = this.waiters.length - 1; i >= 0; i--) {
      const w = this.waiters[i];
      if ((w.pred && w.pred()) || this.time >= w.t) { this.waiters.splice(i, 1); w.r(); }
    }
    if (this.moving) {
      let any = false;
      for (let t = 0; t < dt; t += H) any = this.stepPhysics() || any;
      if (!any) this.moving = false;
    }
    this.game.player.char.animate(dt, { sitting: true });
    this.draw();
  }

  camera(dt) {
    // over the shoulder down onto the table (the board is drawn in the overlay)
    const t = this.tablePos;
    const k = this.indoor ? 0.8 : 2.4; // a hostel room is small: stay inside its walls
    this.rig.to(new THREE.Vector3(t.x + k, t.y + k * 0.9, t.z + k), t, 50, 3);
    if (!this.cutOnce) { this.cutOnce = true; this.rig.cut(this.rig.wantPos, this.rig.wantLook, 50); }
    this.rig.update(dt);
  }

  draw() {
    const x = this.ctx, W = this.canvas.width, c = W / 2;
    const P = (v) => c + v * PX;
    // frame
    x.fillStyle = '#5a2f17';
    x.fillRect(0, 0, W, W);
    const g = x.createLinearGradient(0, 0, W, W);
    g.addColorStop(0, '#7a4524'); g.addColorStop(1, '#4a2410');
    x.fillStyle = g;
    x.fillRect(8, 8, W - 16, W - 16);
    // playing surface: light plywood
    const s0 = P(-HALF), sw = SIDE * PX;
    const ply = x.createRadialGradient(c, c, 10, c, c, sw * 0.75);
    ply.addColorStop(0, '#f3dcae'); ply.addColorStop(1, '#e2c189');
    x.fillStyle = ply;
    x.fillRect(s0, s0, sw, sw);
    x.strokeStyle = '#2b1a10';
    x.lineWidth = 2;
    // baselines and their end circles, the centre circles, the corner arrows
    for (let k = 0; k < 4; k++) {
      x.save();
      x.translate(c, c);
      x.rotate((k * Math.PI) / 2);
      const by = BASE_Y * PX, bh = BASE_HALF * PX, gap = 0.032 * PX;
      x.beginPath(); x.moveTo(-bh, by - gap / 2); x.lineTo(bh, by - gap / 2); x.moveTo(-bh, by + gap / 2); x.lineTo(bh, by + gap / 2); x.stroke();
      for (const sx of [-1, 1]) { x.beginPath(); x.arc(sx * bh, by, gap / 2, 0, Math.PI * 2); x.fillStyle = '#b3261e'; x.fill(); x.stroke(); }
      x.beginPath(); x.moveTo(HALF * PX * 0.55, HALF * PX * 0.55); x.lineTo(HALF * PX * 0.85, HALF * PX * 0.85); x.stroke();
      x.restore();
    }
    x.beginPath(); x.arc(c, c, 0.16 * PX, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.arc(c, c, 0.032 * PX, 0, Math.PI * 2); x.fillStyle = '#b3261e'; x.fill(); x.stroke();
    // pockets
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      x.beginPath(); x.arc(P(sx * (HALF - POCKET_R * 0.9)), P(sy * (HALF - POCKET_R * 0.9)), POCKET_R * PX * 1.05, 0, Math.PI * 2);
      x.fillStyle = '#120a06'; x.fill();
    }
    // aim line
    const s = this.striker;
    if (!this.moving && this.aim != null && s.y > 0) {
      x.setLineDash([6, 6]);
      x.strokeStyle = 'rgba(30,20,10,.6)';
      x.beginPath(); x.moveTo(P(s.x), P(s.y)); x.lineTo(P(s.x + Math.cos(this.aim) * 0.3), P(s.y + Math.sin(this.aim) * 0.3)); x.stroke();
      x.setLineDash([]);
    }
    // pieces
    for (const p of this.pieces) {
      if (p.in) continue;
      const col = p.kind === 'white' ? '#f2e8d0' : p.kind === 'black' ? '#1d1a18' : p.kind === 'queen' ? '#c0201a' : '#e9e4f2';
      x.beginPath(); x.arc(P(p.x) + 2, P(p.y) + 2, p.r * PX, 0, Math.PI * 2); x.fillStyle = 'rgba(0,0,0,.25)'; x.fill();
      x.beginPath(); x.arc(P(p.x), P(p.y), p.r * PX, 0, Math.PI * 2); x.fillStyle = col; x.fill();
      x.strokeStyle = p.kind === 'black' ? '#555' : 'rgba(0,0,0,.35)';
      x.lineWidth = 1.5;
      x.beginPath(); x.arc(P(p.x), P(p.y), p.r * PX * 0.62, 0, Math.PI * 2); x.stroke();
      if (p.kind === 'striker') { x.beginPath(); x.arc(P(p.x), P(p.y), p.r * PX * 0.3, 0, Math.PI * 2); x.strokeStyle = '#5a4a8a'; x.stroke(); }
    }
  }
}
