// Character switcher: hold Q (LB+RB on a pad) for a wheel of the three characters, point at one
// and release to switch. The switch is a sky-cam swoop: the camera jumps up out of the current
// character in three jerks to ~350 m, pans across campus, and drops in three jerks to the
// follow camera behind the other character (~3.5 s, state 'switching').
// A character whose CAST entry is `locked` (the third one, until you sign in with Google) shows
// greyed out with a lock and cannot be picked; it is also kept out of the world until unlocked.
import * as THREE from 'three';
import { portrait } from '../ui/portrait.js';
import { CHAR_COLORS, whereText, posOf } from '../ui/mapdata.js';

// scene text on arrival, picked at random ($ is the character's name)
const ARRIVALS = {
  harris: ['$ is pushing a fix at the last minute.', '$ is arguing about tabs versus spaces.', '$ is staring at a failing build.', '$ just woke up from a nap in the Library.'],
  zuri: ['$ is checking her phone.', '$ is on a call about the society budget.', '$ is reading the group chat. 214 unread.', '$ is pretending not to have seen you.'],
  player: ['$ is late for a class that started ten minutes ago.', '$ is looking for a free plug point.', '$ is deciding between PDC and the Khoka. Again.', '$ is pretending to look for their ID card.'],
};
const ANY = ['$ is here.', '$ is checking the time.', '$ is stretching after a long class.'];
// wheel colours when mapdata has none for an id (index order: blue, pink, orange)
const FALLBACK = ['#5aa6e6', '#e0607e', '#f0a030'];
export const castColor = (def, i) => CHAR_COLORS[def?.id] || FALLBACK[i] || '#ffffff';
const LOCK = '<path d="M-9 -2v-6a9 9 0 0 1 18 0v6" fill="none" stroke="#fff" stroke-width="4"/><rect x="-14" y="-3" width="28" height="22" rx="3" fill="#fff"/><circle cy="7" r="3.5" fill="#26221f"/>';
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

  init(game) {
    this.syncLocked(game);
    this.desat = document.createElement('div');
    this.desat.className = 'desat';
    this.flash = document.createElement('div');
    this.flash.className = 'whoosh';
    document.body.append(this.desat, this.flash);
  }

  /** A locked character is not in the world: hidden, without a collider. Called again on sign-in / out. */
  syncLocked(game) {
    for (const p of game.players || []) {
      const off = !!p.def.locked;
      if (p.lockedAway === off) continue;
      p.lockedAway = off;
      p.obj.visible = !off;
      p.setEnabled?.(!off);
    }
    if (this.el) this.render(game);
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
    const t = game.players[this.sel];
    if (choose && t?.def.locked) game.audio?.play('ui-back');
    else if (choose && this.sel >= 0 && this.sel !== game.current && t && !t.dead) {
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
      const sel = i === this.sel, me = i === game.current, locked = !!p.def.locked;
      const col = locked ? '#9a958c' : castColor(p.def, i);
      const name = locked ? 'Locked' : `${p.def.name}${me ? ' (you)' : ''}`;
      const sub = locked ? 'Sign in to unlock' : whereText(game.world, p.pos.x, p.pos.z);
      body += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" class="${locked ? 'locked' : ''}">
        <clipPath id="pc${i}"><circle r="70"/></clipPath>
        <circle class="portrait ${sel ? 'sel' : ''}" r="74" style="${sel ? `stroke:${col}` : ''}"/>
        <image href="${portrait(p.def, 160)}" x="-70" y="-70" width="140" height="140" clip-path="url(#pc${i})" opacity="${p.dead ? 0.35 : 1}" style="${locked ? 'filter:grayscale(1) brightness(.28)' : ''}"/>
        ${locked ? `<g transform="translate(0 -4) scale(1.3)">${LOCK}</g>` : ''}
        <text class="centre-sub" y="${y > 0 ? 98 : -96}" style="fill:${col};font-size:22px;font-family:var(--head);font-weight:600;letter-spacing:1px;text-transform:uppercase">${name}</text>
        <text class="count" y="${y > 0 ? 120 : -118}">${sub}</text>
      </g>`;
    });
    const t = game.players[this.sel];
    const other = t && this.sel !== game.current;
    body += `<text class="centre-name" y="-6">${other ? (t.def.locked ? 'Locked' : t.def.name) : 'Switch'}</text>`;
    body += `<text class="centre-sub" y="20">${other ? (t.def.locked ? 'Sign in with Google to play as you' : t.def.tag) : 'Point and release'}</text>`;
    this.el.innerHTML = `<svg viewBox="-310 -310 620 620">${body}</svg>`;
  }

  // ---------------------------------------------------------------- the swoop
  /** Start the sky-cam switch to character index i (also used by the menu). */
  switchTo(i) {
    const game = this.game;
    if (i === game.current || this.swoop || !game.players[i] || game.players[i].def.locked) return;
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
    const lines = ARRIVALS[game.player.def.id] || ANY;
    game.notify?.(lines[Math.floor(Math.random() * lines.length)].replace('$', game.player.def.name), 4000);
  }
}
