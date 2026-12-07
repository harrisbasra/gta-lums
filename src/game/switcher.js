// Character switcher: hold Q (LB+RB on a pad) for a wheel of the three characters, point at one
// and release to switch. The switch is a sky-cam swoop: the camera jumps up out of the current
// character in three jerks to ~350 m, pans across campus, and drops in three jerks to the
// follow camera behind the other character (~3.5 s, state 'switching').
import * as THREE from 'three';
import { portrait } from '../ui/portrait.js';
import { charColor, whereText, posOf } from '../ui/mapdata.js';

// scene text on arrival, picked at random
const ARRIVALS = {
  hamza: ['Hamza is pushing a fix at the last minute.', 'Hamza is arguing about tabs versus spaces.', 'Hamza is staring at a failing build.', 'Hamza just woke up from a nap in the Library.'],
  zara: ['Zara is checking her phone.', 'Zara is on a call about the society budget.', 'Zara is fixing her dupatta and looking unimpressed.', 'Zara is reading the group chat. 214 unread.'],
  bilal: ['Bilal bhai is fixing his bike chain.', 'Bilal bhai is telling a story nobody asked for.', 'Bilal bhai is negotiating the price of a samosa.', 'Bilal bhai is pretending to look for his ID card.'],
};
// positions of the three portraits on the wheel (degrees, 0 = up, clockwise)
const SLOTS = [270, 0, 90];
const ALT = 350;

export default class Switcher {
  constructor(game) {
    this.game = game;
    this.open = false;
    this.sel = -1;
    this.vx = 0;
    this.vy = 0;
    this.swoop = null;
    this.from = new THREE.Vector3();
    this.look = new THREE.Vector3();
  }

  init() {
    this.desat = document.createElement('div');
    this.desat.className = 'desat';
    this.flash = document.createElement('div');
    this.flash.className = 'whoosh';
    document.body.append(this.desat, this.flash);
  }

  // ---------------------------------------------------------------- the wheel
  update(dt, game) {
    const input = game.input;
    if (this.swoop) return;
    if (!this.open) {
      if ((game.state === 'play' || game.state === 'wheel') && input.is('switcher') && !game.player.dead) this.show(game);
      return;
    }
    if (!input.is('switcher')) return this.hide(game, true);
    const look = input.look();
    this.vx += look.dx;
    this.vy += look.dy;
    const len = Math.hypot(this.vx, this.vy);
    if (len > 120) { this.vx *= 120 / len; this.vy *= 120 / len; }
    const pad = input.pad;
    if (pad) {
      const [rx, ry] = [pad.axes[2] || 0, pad.axes[3] || 0];
      if (Math.hypot(rx, ry) > 0.5) { this.vx = rx * 120; this.vy = ry * 120; }
    }
    let s = this.sel;
    // number keys pick directly
    for (let i = 0; i < 3; i++) if (input.down.has(`Digit${i + 1}`)) s = i;
    if (Math.hypot(this.vx, this.vy) > 35) {
      const a = ((Math.atan2(this.vx, -this.vy) * 180) / Math.PI + 360) % 360;
      let best = 999;
      SLOTS.forEach((d, i) => {
        const diff = Math.abs(((a - d + 540) % 360) - 180);
        if (diff < best) { best = diff; s = i; }
      });
    }
    if (s !== this.sel) {
      this.sel = s;
      game.audio?.play('ui-move');
      this.render(game);
    }
  }

  show(game) {
    // close the weapon wheel if it was open (LB then RB on a pad)
    if (game.wheel?.open) game.wheel.hide(game, false);
    this.open = true;
    game.state = 'wheel';
    game.timeScale = 0.25;
    this.vx = this.vy = 0;
    this.sel = game.current;
    this.desat.classList.add('on');
    this.el = document.createElement('div');
    this.el.className = 'wheel switchwheel';
    document.body.appendChild(this.el);
    this.render(game);
  }

  hide(game, choose) {
    this.open = false;
    this.el?.remove();
    this.el = null;
    game.timeScale = 1;
    if (choose && this.sel >= 0 && this.sel !== game.current && !game.players[this.sel].dead) {
      this.switchTo(this.sel);
      return;
    }
    this.desat.classList.remove('on');
    if (game.state === 'wheel') game.state = 'play';
  }

  render(game) {
    let body = '';
    game.players.forEach((p, i) => {
      const a = ((SLOTS[i] - 90) * Math.PI) / 180;
      const x = Math.cos(a) * 190, y = Math.sin(a) * 190;
      const sel = i === this.sel, me = i === game.current;
      const col = charColor(p);
      body += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
        <clipPath id="pc${i}"><circle r="70"/></clipPath>
        <circle class="portrait ${sel ? 'sel' : ''}" r="74" style="${sel ? `stroke:${col}` : ''}"/>
        <image href="${portrait(p.def, 160)}" x="-70" y="-70" width="140" height="140" clip-path="url(#pc${i})" opacity="${p.dead ? 0.35 : 1}"/>
        <text class="centre-sub" y="${y > 0 ? 98 : -96}" style="fill:${col};font-size:22px;font-family:var(--display);font-weight:normal">${p.def.name}${me ? ' (you)' : ''}</text>
        <text class="count" y="${y > 0 ? 120 : -118}">${whereText(game.world, p.pos.x, p.pos.z)}</text>
      </g>`;
    });
    const t = game.players[this.sel];
    body += `<text class="centre-name" y="-6">${t && this.sel !== game.current ? t.def.name : 'Switch'}</text>`;
    body += `<text class="centre-sub" y="20">${t && this.sel !== game.current ? t.def.tag : 'Point and release'}</text>`;
    this.el.innerHTML = `<svg viewBox="-310 -310 620 620">${body}</svg>`;
  }

  // ---------------------------------------------------------------- the swoop
  /** Start the sky-cam switch to character index i (also used by the menu). */
  switchTo(i) {
    const game = this.game;
    if (i === game.current || this.swoop || !game.players[i]) return;
    const cam = game.camera;
    const A = this.focus(game.players[game.current]);
    const B = this.focus(game.players[i]);
    const tp = game.players[i];
    const heading = tp.vehicle ? tp.vehicle.heading ?? tp.heading : tp.heading;
    // where the follow camera will sit behind B
    const pitch = -0.18, dist = tp.vehicle ? 6.5 : 4.2;
    const fwd = new THREE.Vector3(-Math.sin(heading) * Math.cos(pitch), Math.sin(pitch), -Math.cos(heading) * Math.cos(pitch));
    const pivot = B.clone().add(new THREE.Vector3(0, tp.vehicle ? 1.6 : 1.55, 0));
    const endPos = pivot.clone().addScaledVector(fwd, -dist);
    const endLook = pivot.clone().addScaledVector(fwd, 10);
    const curLook = cam.position.clone().add(new THREE.Vector3(0, 0, -10).applyQuaternion(cam.quaternion));
    // keyframes: [position, look target, duration of the move into it, ease]
    const up = (P, h, back) => P.clone().add(new THREE.Vector3(0, h, back));
    const K = [
      [cam.position.clone(), curLook, 0],
      [up(A, 35, 6), A, 0.3, 'jerk'],
      [up(A, 120, 16), A, 0.3, 'jerk'],
      [up(A, ALT, 40), A, 0.32, 'jerk'],
      [up(B, ALT, 40), B, Math.min(1.3, 0.6 + A.distanceTo(B) / 900), 'smooth'],
      [up(B, 120, 16), B, 0.32, 'jerk'],
      [up(B, 35, 6), B, 0.3, 'jerk'],
      [endPos, endLook, 0.38, 'jerk'],
    ];
    // short holds between jerks, as the camera "settles"
    const HOLD = 0.09;
    let t = 0;
    const times = K.map((k, n) => { if (n) t += k[2] + HOLD; return t; });
    this.swoop = { K, times, t: 0, stage: 0, target: i, heading, total: t };
    game.state = 'switching';
    game.timeScale = 1;
    this.desat.classList.add('on');
  }

  focus(p) {
    const v = p.vehicle ? posOf(p.vehicle) : null;
    const P = v || p.pos;
    return new THREE.Vector3(P.x, P.y || 0, P.z);
  }

  lateUpdate(dt, game) {
    const s = this.swoop;
    if (!s) return;
    s.t += dt;
    const { K, times } = s;
    // which segment are we in?
    let n = 1;
    while (n < K.length - 1 && s.t > times[n]) n++;
    if (n !== s.stage) {
      s.stage = n;
      if (K[n][3] === 'jerk') {
        game.audio?.play('whoosh', { volume: 0.7, pitch: 0.8 + n * 0.08 });
        this.flash.classList.add('on');
        setTimeout(() => this.flash.classList.remove('on'), 90);
      }
    }
    const t0 = times[n - 1], dur = K[n][2];
    let u = Math.min(1, Math.max(0, (s.t - t0) / dur));
    u = K[n][3] === 'smooth' ? u * u * (3 - 2 * u) : 1 - (1 - u) ** 4; // jerks snap fast then settle
    const cam = game.camera;
    cam.position.lerpVectors(K[n - 1][0], K[n][0], u);
    this.look.lerpVectors(K[n - 1][1], K[n][1], u);
    cam.lookAt(this.look);
    if (s.t >= s.total) this.finish(game);
  }

  finish(game) {
    const s = this.swoop;
    this.swoop = null;
    game.current = s.target;
    game.cam.yaw = s.heading;
    game.cam.pitch = -0.18;
    game.cam.curDist = game.player.vehicle ? 6.5 : 4.2;
    game.state = 'play';
    this.desat.classList.remove('on');
    const lines = ARRIVALS[game.player.def.id] || [`${game.player.def.name} is here.`];
    game.notify?.(lines[Math.floor(Math.random() * lines.length)], 4000);
  }
}
