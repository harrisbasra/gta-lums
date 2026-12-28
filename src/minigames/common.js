// Shared pieces for the minigames: the overlay (scoreboard, prompts, meters, commentary ticker,
// big calls), synthesised sports sounds on the game's sfx bus, spoken commentary through the
// browser's speech synthesis, a camera rig with smooth cuts, and a replay recorder.
// Everything here is built on first use; nothing runs while no minigame is active.
import * as THREE from 'three';

// ------------------------------------------------------------------ overlay
const CSS = `
body.mg-on .hudroot { display: none !important; }
.mg { position: fixed; inset: 0; pointer-events: none; font-family: var(--body); color: var(--ink); z-index: 20; }
.mg .mg-board { position: absolute; left: 24px; top: 22px; min-width: 260px; background: linear-gradient(180deg, rgba(14,16,22,.92), rgba(10,10,14,.86)); border-left: 4px solid var(--gold); padding: 10px 14px; border-radius: 2px; box-shadow: 0 6px 18px rgba(0,0,0,.45); }
.mg .mg-board .t { font: 700 12px var(--head); letter-spacing: 2px; text-transform: uppercase; color: var(--gold); }
.mg .mg-board .big { position: static; display: block; font: 700 30px var(--head); letter-spacing: 1px; animation: none; background: none; text-align: left; }
.mg .mg-board .row { font-size: 13px; opacity: .9; margin-top: 2px; }
.mg .mg-board .balls { display: flex; gap: 4px; margin-top: 6px; }
.mg .mg-board .balls i { width: 20px; height: 20px; border-radius: 50%; display: grid; place-content: center; font: 700 11px var(--body); font-style: normal; background: rgba(255,255,255,.12); }
.mg .mg-board .balls i.w { background: #c8302a; } .mg .mg-board .balls i.f { background: #2f7d4a; } .mg .mg-board .balls i.s { background: #6a3fa0; }
.mg .mg-help { position: absolute; right: 24px; bottom: 24px; max-width: 380px; background: var(--panel); padding: 10px 14px; font-size: 13px; line-height: 1.6; border-radius: 3px; }
.mg .mg-help kbd { display: inline-block; min-width: 20px; padding: 0 5px; border: 1px solid rgba(255,255,255,.5); border-radius: 3px; font: 700 11px var(--body); text-align: center; background: rgba(255,255,255,.08); }
.mg .mg-call { position: absolute; left: 0; right: 0; top: 30%; text-align: center; font: 700 64px var(--display); letter-spacing: 3px; text-shadow: 0 4px 0 #000, 0 0 30px rgba(0,0,0,.6); opacity: 0; transform: scale(.8); transition: opacity .25s, transform .25s; }
.mg .mg-call.on { opacity: 1; transform: scale(1); }
.mg .mg-call small { display: block; font: 600 18px var(--head); letter-spacing: 4px; text-transform: uppercase; text-shadow: 0 2px 3px #000; }
.mg .mg-ticker { position: absolute; left: 50%; bottom: 34px; transform: translateX(-50%); max-width: 70vw; background: rgba(8,8,10,.8); border-top: 2px solid var(--gold); padding: 8px 18px; font-size: 16px; text-align: center; opacity: 0; transition: opacity .3s; }
.mg .mg-ticker.on { opacity: 1; }
.mg .mg-ticker b { color: var(--gold); }
.mg .mg-meter { position: absolute; left: 50%; bottom: 110px; width: 320px; height: 16px; transform: translateX(-50%); background: rgba(0,0,0,.55); border: 1px solid rgba(255,255,255,.4); border-radius: 2px; display: none; }
.mg .mg-meter .zone { position: absolute; top: 0; bottom: 0; background: rgba(108,192,74,.55); }
.mg .mg-meter .zone2 { position: absolute; top: 0; bottom: 0; background: rgba(240,194,90,.85); }
.mg .mg-meter .fill { position: absolute; left: 0; top: 0; bottom: 0; background: linear-gradient(90deg, #f4f1ea, #f0c25a); width: 0; }
.mg .mg-meter .needle { position: absolute; top: -5px; bottom: -5px; width: 3px; background: #fff; box-shadow: 0 0 6px #000; }
.mg .mg-meter .lab { position: absolute; left: 0; right: 0; top: -22px; text-align: center; font: 700 12px var(--head); letter-spacing: 2px; text-transform: uppercase; text-shadow: 0 1px 2px #000; }
.mg .mg-tag { position: absolute; right: 24px; top: 22px; background: rgba(10,10,14,.85); padding: 6px 12px; font: 700 13px var(--head); letter-spacing: 2px; text-transform: uppercase; border-right: 4px solid var(--brick); }
.mg .mg-replay { position: absolute; left: 24px; bottom: 24px; font: 700 22px var(--display); letter-spacing: 3px; color: #fff; display: none; }
.mg .mg-replay::before { content: ''; display: inline-block; width: 12px; height: 12px; border-radius: 50%; background: #e0463c; margin-right: 8px; animation: pulse 1s infinite; }
.mg .mg-menu { position: absolute; inset: 0; display: grid; place-content: center; background: rgba(0,0,0,.55); pointer-events: auto; }
.mg .mg-menu .box { min-width: 380px; background: linear-gradient(180deg, rgba(18,18,22,.97), rgba(10,10,12,.97)); border-top: 4px solid var(--gold); padding: 22px 26px; }
.mg .mg-menu h2 { margin: 0 0 4px; font: 700 34px var(--head); letter-spacing: 1px; }
.mg .mg-menu p { margin: 0 0 14px; opacity: .8; font-size: 14px; }
.mg .mg-menu button { display: block; width: 100%; margin: 6px 0; padding: 10px 14px; text-align: left; font: 600 17px var(--head); letter-spacing: 1px; color: var(--ink); background: rgba(255,255,255,.06); border: 0; border-left: 3px solid transparent; cursor: pointer; }
.mg .mg-menu button.sel, .mg .mg-menu button:hover { background: rgba(240,194,90,.18); border-left-color: var(--gold); }
.mg .mg-menu button small { float: right; opacity: .6; font: 400 13px var(--body); margin-top: 3px; }
.mg .mg-fade { position: absolute; inset: 0; background: #000; opacity: 0; transition: opacity .35s; }
.mg .mg-fade.on { opacity: 1; }
.mg .mg-bars::before, .mg .mg-bars::after { content: ''; position: absolute; left: 0; right: 0; height: 7vh; background: #000; }
.mg .mg-bars::before { top: 0; } .mg .mg-bars::after { bottom: 0; }
.mg canvas.mg-board2d { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); pointer-events: auto; box-shadow: 0 20px 60px rgba(0,0,0,.7); border-radius: 6px; }
`;

let cssDone = false;
export function injectCss() {
  if (cssDone) return;
  cssDone = true;
  const s = document.createElement('style');
  s.textContent = CSS;
  document.head.appendChild(s);
}

/** The per-game overlay. All writes skip the DOM when the value did not change. */
export class Overlay {
  constructor(tag) {
    injectCss();
    const el = (this.el = document.createElement('div'));
    el.className = 'mg';
    el.innerHTML = `<div class="mg-bars" style="display:none"></div><div class="mg-board"></div><div class="mg-tag">${tag}</div><div class="mg-call"></div>
      <div class="mg-ticker"></div><div class="mg-meter"><div class="zone"></div><div class="zone2"></div><div class="fill"></div><div class="needle"></div><div class="lab"></div></div>
      <div class="mg-help"></div><div class="mg-replay">Replay</div><div class="mg-fade"></div>`;
    document.body.appendChild(el);
    const $ = (s) => el.querySelector(s);
    this.$ = { board: $('.mg-board'), call: $('.mg-call'), ticker: $('.mg-ticker'), meter: $('.mg-meter'), fill: $('.mg-meter .fill'), needle: $('.mg-meter .needle'),
      zone: $('.mg-meter .zone'), zone2: $('.mg-meter .zone2'), mlab: $('.mg-meter .lab'), help: $('.mg-help'), replay: $('.mg-replay'), fade: $('.mg-fade'), bars: $('.mg-bars'), tag: $('.mg-tag') };
    this.last = new Map();
  }
  set(key, el, html) {
    if (this.last.get(key) === html) return;
    this.last.set(key, html);
    el.innerHTML = html;
  }
  board(html) { this.set('board', this.$.board, html); }
  help(html) { this.set('help', this.$.help, html); this.$.help.style.display = html ? '' : 'none'; }
  tag(t) { this.set('tag', this.$.tag, t); }
  /** A big centred call (FOUR, SIX, OUT, GOAL...) for ms. */
  call(text, sub = '', color = '#fff', ms = 1800) {
    const c = this.$.call;
    c.innerHTML = `<span style="color:${color}">${text}</span>${sub ? `<small>${sub}</small>` : ''}`;
    c.classList.add('on');
    clearTimeout(this.callT);
    this.callT = setTimeout(() => c.classList.remove('on'), ms);
  }
  /** One line of commentary in the ticker. */
  say(html, ms = 3200) {
    const t = this.$.ticker;
    t.innerHTML = html;
    t.classList.add('on');
    clearTimeout(this.sayT);
    this.sayT = setTimeout(() => t.classList.remove('on'), ms);
  }
  /** Meter: v 0..1 fill, needle 0..1 (or null), zones [a, b] (green) and [c, d] (gold). */
  meter(on, { v = 0, needle = null, zone = null, zone2 = null, label = '' } = {}) {
    const m = this.$;
    m.meter.style.display = on ? 'block' : 'none';
    if (!on) return;
    m.fill.style.width = `${(v * 100).toFixed(1)}%`;
    m.needle.style.display = needle == null ? 'none' : 'block';
    if (needle != null) m.needle.style.left = `${(needle * 100).toFixed(1)}%`;
    const z = (el, r) => { el.style.display = r ? 'block' : 'none'; if (r) { el.style.left = `${r[0] * 100}%`; el.style.width = `${(r[1] - r[0]) * 100}%`; } };
    z(m.zone, zone);
    z(m.zone2, zone2);
    this.set('mlab', m.mlab, label);
  }
  replay(on) { this.$.replay.style.display = on ? 'block' : 'none'; this.$.bars.style.display = on ? 'block' : 'none'; }
  fade(on) { this.$.fade.classList.toggle('on', on); }
  /** A small modal list; resolves with the picked item's id (Esc / Backspace -> null). */
  menu(title, sub, items) {
    return new Promise((resolve) => {
      const m = document.createElement('div');
      m.className = 'mg-menu';
      m.innerHTML = `<div class="box"><h2>${title}</h2><p>${sub}</p>${items.map((it, i) => `<button data-i="${i}">${it.name}${it.note ? `<small>${it.note}</small>` : ''}</button>`).join('')}</div>`;
      this.el.appendChild(m);
      let sel = 0;
      const btns = [...m.querySelectorAll('button')];
      const mark = () => btns.forEach((b, i) => b.classList.toggle('sel', i === sel));
      mark();
      const done = (v) => { removeEventListener('keydown', key, true); m.remove(); resolve(v); };
      const key = (e) => {
        if (e.code === 'ArrowDown' || e.code === 'KeyS') { sel = (sel + 1) % btns.length; mark(); }
        else if (e.code === 'ArrowUp' || e.code === 'KeyW') { sel = (sel + btns.length - 1) % btns.length; mark(); }
        else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyF') done(items[sel].id);
        else if (e.code === 'Escape' || e.code === 'Backspace') done(null);
        else return;
        e.preventDefault();
        e.stopPropagation();
      };
      addEventListener('keydown', key, true);
      m.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) done(items[+b.dataset.i].id); });
      this.closeMenu = () => done(null);
    });
  }
  dispose() {
    clearTimeout(this.callT);
    clearTimeout(this.sayT);
    this.closeMenu?.();
    this.el.remove();
  }
}

// ------------------------------------------------------------------ sound
/**
 * Short synthesised sounds on the game's sfx bus (src/game/audio.js builds the context when the
 * player first clicks). Every voice is a few nodes that are released when they finish.
 */
export class Sfx {
  constructor(game) {
    this.game = game;
    this.crowdBed = null;
  }
  get ctx() { const a = this.game.audio; return a?.ctx && a.ctx.state === 'running' ? a.ctx : null; }
  get out() { return this.game.audio?.sfx; }
  noise(t, dur, f, q, type = 'bandpass', gain = 1, attack = 0.002) {
    const ctx = this.ctx, a = this.game.audio;
    const src = ctx.createBufferSource();
    src.buffer = a.white;
    src.loop = true;
    const fl = ctx.createBiquadFilter();
    fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(fl).connect(g).connect(this.out);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
    return { fl, g };
  }
  tone(t, dur, f, type = 'sine', gain = 0.3, f2 = null) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }
  /** name: bat, edge, bounce, stumps, catch, kick, post, rim, board, swish, whistle, click, pocket, cheer, ooh, applause, thud */
  play(name, vol = 1) {
    const ctx = this.ctx;
    if (!ctx || !this.out) return;
    const t = ctx.currentTime + 0.004;
    switch (name) {
      case 'bat': // willow on leather: a bright crack with a woody body (~1.2-2 kHz)
        this.noise(t, 0.09, 1900, 2.2, 'bandpass', 1.1 * vol);
        this.tone(t, 0.07, 620, 'triangle', 0.35 * vol, 380);
        this.noise(t, 0.02, 5000, 1, 'highpass', 0.5 * vol);
        break;
      case 'edge':
        this.noise(t, 0.06, 2600, 3, 'bandpass', 0.7 * vol);
        this.tone(t, 0.05, 900, 'triangle', 0.18 * vol, 600);
        break;
      case 'bounce':
        this.noise(t, 0.06, 380, 1.5, 'lowpass', 0.5 * vol);
        break;
      case 'thud':
        this.tone(t, 0.12, 130, 'sine', 0.5 * vol, 60);
        this.noise(t, 0.05, 600, 1, 'lowpass', 0.3 * vol);
        break;
      case 'stumps': // timber rattling: three quick knocks
        for (let i = 0; i < 4; i++) {
          this.noise(t + i * 0.035 + Math.random() * 0.01, 0.07, 1100 + i * 260, 6, 'bandpass', 0.8 * vol * (1 - i * 0.18));
          this.tone(t + i * 0.035, 0.08, 420 + i * 90, 'triangle', 0.2 * vol);
        }
        break;
      case 'catch':
        this.noise(t, 0.05, 900, 1.2, 'bandpass', 0.6 * vol);
        break;
      case 'kick':
        this.tone(t, 0.1, 160, 'sine', 0.8 * vol, 70);
        this.noise(t, 0.05, 1200, 1, 'bandpass', 0.6 * vol);
        break;
      case 'post':
        for (const f of [523, 1187, 2011]) this.tone(t, 0.7, f, 'sine', 0.18 * vol);
        break;
      case 'rim':
        for (const f of [720, 1630, 2790, 3960]) this.tone(t, 0.5, f * (0.98 + Math.random() * 0.04), 'sine', 0.12 * vol);
        break;
      case 'board':
        this.noise(t, 0.12, 300, 1.2, 'lowpass', 0.8 * vol);
        this.tone(t, 0.12, 180, 'square', 0.08 * vol, 120);
        break;
      case 'swish':
        this.noise(t, 0.28, 5200, 0.7, 'highpass', 0.35 * vol, 0.03);
        break;
      case 'whistle': {
        const o = this.tone(t, 0.55, 2900, 'sine', 0.22 * vol);
        const lfo = ctx.createOscillator();
        const lg = ctx.createGain();
        lfo.frequency.value = 28; lg.gain.value = 90;
        lfo.connect(lg).connect(o.frequency);
        lfo.start(t); lfo.stop(t + 0.6);
        break;
      }
      case 'click':
        this.noise(t, 0.03, 3200, 4, 'bandpass', 0.7 * vol);
        this.tone(t, 0.03, 1800, 'triangle', 0.15 * vol);
        break;
      case 'pocket':
        this.tone(t, 0.12, 260, 'sine', 0.35 * vol, 140);
        this.noise(t, 0.1, 500, 1, 'lowpass', 0.3 * vol);
        break;
      case 'cheer': this.crowd(t, 2.6, 1.0 * vol, 1); break;
      case 'roar': this.crowd(t, 4.0, 1.4 * vol, 1.3); break;
      case 'ooh': this.crowd(t, 1.3, 0.6 * vol, 0.6); break;
      case 'applause': this.clap(t, 2.4, 0.7 * vol); break;
      default:
    }
  }
  /** A crowd voice swell: band-passed noise with a slow formant sweep. */
  crowd(t, dur, vol, pitch) {
    for (const [f, q, g] of [[520 * pitch, 1.2, 0.5], [1100 * pitch, 1.6, 0.35], [2300 * pitch, 2, 0.18]]) {
      const n = this.noise(t, dur, f, q, 'bandpass', g * vol, 0.25);
      n.fl.frequency.setValueAtTime(f * 0.8, t);
      n.fl.frequency.linearRampToValueAtTime(f * 1.15, t + dur * 0.3);
      n.fl.frequency.linearRampToValueAtTime(f * 0.9, t + dur);
    }
    this.clap(t + 0.3, dur * 0.8, vol * 0.4);
  }
  clap(t, dur, vol) {
    const n = Math.round(dur * 40);
    for (let i = 0; i < n; i++) {
      const tt = t + Math.random() * dur;
      const fade = 1 - (tt - t) / dur;
      this.noise(tt, 0.025, 1400 + Math.random() * 1600, 1.4, 'bandpass', 0.25 * vol * fade);
    }
  }
  /** Low murmur of the crowd while a match runs. */
  bed(on) {
    const ctx = this.ctx;
    if (on && !this.crowdBed && ctx) {
      const a = this.game.audio;
      const src = ctx.createBufferSource();
      src.buffer = a.brown || a.white;
      src.loop = true;
      const fl = ctx.createBiquadFilter();
      fl.type = 'bandpass'; fl.frequency.value = 600; fl.Q.value = 0.6;
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      g.gain.linearRampToValueAtTime(0.12, ctx.currentTime + 1.5);
      src.connect(fl).connect(g).connect(this.out);
      src.start();
      this.crowdBed = { src, g };
    } else if (!on && this.crowdBed) {
      const { src, g } = this.crowdBed;
      this.crowdBed = null;
      if (ctx) { g.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.6); src.stop(ctx.currentTime + 0.7); } else src.stop();
    }
  }
}

// ------------------------------------------------------------------ spoken commentary
/** Speaks short lines through speechSynthesis (if the browser has it), preferring a South Asian English voice. */
export class Voice {
  constructor(game) {
    this.game = game;
    this.synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
    this.voice = null;
    this.last = 0;
  }
  pick() {
    if (!this.synth || this.voice) return this.voice;
    const vs = this.synth.getVoices();
    this.voice = vs.find((v) => /en-IN|en_IN|ur/i.test(v.lang)) || vs.find((v) => /en-GB/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || null;
    return this.voice;
  }
  say(text, { rate = 1.08, pitch = 1, force = false } = {}) {
    if (!this.synth || this.game.settings?.commentary === false) return;
    const now = performance.now();
    if (!force && now - this.last < 1500) return;
    this.last = now;
    try {
      this.synth.cancel();
      const u = new SpeechSynthesisUtterance(text.replace(/<[^>]+>/g, ''));
      const v = this.pick();
      if (v) u.voice = v;
      u.rate = rate;
      u.pitch = pitch;
      u.volume = Math.min(1, (this.game.settings?.volume ?? 0.8) * 0.9);
      this.synth.speak(u);
    } catch { /* speech is optional */ }
  }
  stop() { try { this.synth?.cancel(); } catch { /* ignore */ } }
}

// ------------------------------------------------------------------ camera
/** A camera that eases towards (pos, look, fov) or cuts there. Drives game.camera through game.cinematic. */
export class CamRig {
  constructor(camera) {
    this.cam = camera;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.wantPos = new THREE.Vector3();
    this.wantLook = new THREE.Vector3();
    this.fov = 50;
    this.wantFov = 50;
    this.ease = 4;
    this.shake = 0;
    this.saved = { fov: camera.fov, near: camera.near };
  }
  cut(pos, look, fov = this.wantFov) {
    this.pos.copy(pos); this.wantPos.copy(pos);
    this.look.copy(look); this.wantLook.copy(look);
    this.fov = this.wantFov = fov;
  }
  to(pos, look, fov = this.wantFov, ease = 4) {
    this.wantPos.copy(pos);
    this.wantLook.copy(look);
    this.wantFov = fov;
    this.ease = ease;
  }
  update(dt) {
    const k = 1 - Math.exp(-this.ease * dt);
    this.pos.lerp(this.wantPos, k);
    this.look.lerp(this.wantLook, Math.min(1, k * 1.6));
    this.fov += (this.wantFov - this.fov) * k;
    const c = this.cam;
    c.position.copy(this.pos);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2);
      c.position.x += (Math.random() - 0.5) * this.shake * 0.15;
      c.position.y += (Math.random() - 0.5) * this.shake * 0.15;
    }
    c.lookAt(this.look);
    if (Math.abs(c.fov - this.fov) > 0.01) { c.fov = this.fov; c.updateProjectionMatrix(); }
  }
  restore() {
    this.cam.fov = this.saved.fov;
    this.cam.updateProjectionMatrix();
  }
}

// ------------------------------------------------------------------ replay
/**
 * Records a few seconds of the scene as flat Float32 frames: the ball and each actor's position and
 * heading, plus timed events (clip plays) so the people move again in the replay. Fixed buffers.
 */
export class Recorder {
  constructor(actors, seconds = 6, hz = 60) {
    this.actors = actors; // [{obj: Object3D, char?: Character}]
    this.hz = hz;
    this.n = Math.ceil(seconds * hz);
    this.stride = 3 + actors.length * 4;
    this.buf = new Float32Array(this.n * this.stride);
    this.times = new Float32Array(this.n);
    this.head = 0;
    this.count = 0;
    this.acc = 0;
    this.t = 0;
    this.events = [];
  }
  reset() { this.head = 0; this.count = 0; this.events.length = 0; this.t = 0; this.acc = 0; }
  event(actorIndex, clip) { this.events.push({ t: this.t, i: actorIndex, clip }); if (this.events.length > 64) this.events.shift(); }
  record(dt, ball) {
    this.t += dt;
    this.acc += dt;
    if (this.acc < 1 / this.hz) return;
    this.acc = 0;
    const o = this.head * this.stride, b = this.buf;
    b[o] = ball.x; b[o + 1] = ball.y; b[o + 2] = ball.z;
    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i].obj, k = o + 3 + i * 4;
      b[k] = a.position.x; b[k + 1] = a.position.y; b[k + 2] = a.position.z; b[k + 3] = a.rotation.y;
    }
    this.times[this.head] = this.t;
    this.head = (this.head + 1) % this.n;
    this.count = Math.min(this.n, this.count + 1);
  }
  /** Frame k counted from the oldest kept frame. */
  frame(k) { return ((this.head - this.count + k) % this.n + this.n) % this.n; }
  /** Apply frame at fraction u (0..1 of the kept window) to the actors; returns the ball position into out. */
  apply(u, out) {
    if (!this.count) return out;
    const f = Math.min(this.count - 1, u * (this.count - 1));
    const i0 = Math.floor(f), i1 = Math.min(this.count - 1, i0 + 1), w = f - i0;
    const a = this.frame(i0) * this.stride, c = this.frame(i1) * this.stride, b = this.buf;
    out.set(b[a] + (b[c] - b[a]) * w, b[a + 1] + (b[c + 1] - b[a + 1]) * w, b[a + 2] + (b[c + 2] - b[a + 2]) * w);
    for (let i = 0; i < this.actors.length; i++) {
      const ob = this.actors[i].obj, k = 3 + i * 4;
      ob.position.set(b[a + k] + (b[c + k] - b[a + k]) * w, b[a + k + 1] + (b[c + k + 1] - b[a + k + 1]) * w, b[a + k + 2] + (b[c + k + 2] - b[a + k + 2]) * w);
      ob.rotation.y = b[c + k + 3];
    }
    return out;
  }
  timeAt(u) { return this.times[this.frame(Math.min(this.count - 1, Math.floor(u * (this.count - 1))))]; }
}

// ------------------------------------------------------------------ misc
/** Free the geometries under an object (materials in models.js are shared and kept for the next game). */
export function disposeTree(obj) {
  obj?.traverse?.((o) => { if (o.isMesh && !o.isSkinnedMesh) o.geometry?.dispose(); });
}

export const fmt = (n) => `Rs ${Math.round(n).toLocaleString('en-PK')}`;
export const rnd = (a, b) => a + Math.random() * (b - a);
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const clamp = THREE.MathUtils.clamp;
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Turn heading a toward b by at most step (radians; headings as in docs/ARCHITECTURE.md). */
export function turn(a, b, step) {
  const d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return Math.abs(d) < step ? b : a + Math.sign(d) * step;
}
/** Heading that faces from (x0, z0) toward (x1, z1). */
export const headingTo = (x0, z0, x1, z1) => Math.atan2(-(x1 - x0), -(z1 - z0));
