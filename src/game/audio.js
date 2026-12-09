// Sound: everything is synthesised with WebAudio at run time (no audio files).
//   play(name, {pos, volume, pitch})  one-shots, 3D-panned relative to the camera when pos is given
//   engine({bike, heli, follow})      -> {set(rpm, load, speed), stop()} for vehicles (heli: rpm is
//                                        the rotor speed as a fraction of 100 %, load the engine power)
//   loop('siren', {follow})           -> {stop()} a looping siren
//   ambient bed (traffic hum, birds, crows, crickets, horns, rickshaws, azaan at prayer times),
//   footsteps, wind at speed, and a car radio with procedurally generated stations.
// Busses: sfx + ambience + music -> world (muted while paused) -> master; ui -> master.
// Kept light: only three always-on sources (traffic, wind, reverb); everything else is short-lived.
import * as THREE from 'three';
import { Radio } from '../ui/radio.js';

// Approximate prayer times for Lahore in December (local clock hours). Source: typical published
// Hanafi timetables for Lahore, mid-December; rounded, so treat as approximate.
const PRAYERS = [5.6, 12.2, 15.4, 17.2, 18.6];
const UI = new Set(['ui-move', 'ui-select', 'ui-back', 'mission-passed', 'wasted', 'pickup']);

export default class Audio {
  constructor(game) {
    this.game = game;
    this.ctx = null;
    this.engines = new Set();
    this.stepDist = 0;
    this.wasGrounded = true;
    this.timers = { bird: 3, crow: 12, horn: 8, rickshaw: 20, cricket: 1 };
    this.azaanDone = -1;
    this.radio = new Radio(this);
    this.tmp = new THREE.Vector3();
    this.applied = {};
  }

  // ---------------------------------------------------------------- setup
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.world = ctx.createGain();
    this.world.connect(this.master);
    this.ui = ctx.createGain();
    this.ui.gain.value = 0.6;
    this.ui.connect(this.master);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.world);
    this.amb = ctx.createGain();
    this.amb.connect(this.world);
    this.music = ctx.createGain();
    this.music.connect(this.world);

    // shared noise buffers
    this.white = this.makeNoise('white');
    this.brown = this.makeNoise('brown');

    // a short, bright outdoor reverb (buildings around a quad)
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(2.2);
    this.verb = ctx.createGain();
    this.verb.gain.value = 0.35;
    this.verb.connect(this.reverb).connect(this.world);

    // always-on ambience: distant DHA traffic hum, and wind for speed
    this.traffic = this.loopNoise('brown', 'lowpass', 380, this.amb);
    this.wind = this.loopNoise('white', 'bandpass', 600, this.amb);
    this.wind.f.Q.value = 0.7;

    this.radio.build();
    this.applySettings(true);
  }

  makeNoise(kind) {
    const ctx = this.ctx, len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'brown') {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return buf;
  }

  makeImpulse(sec) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.2;
      // a few early reflections off nearby walls
      for (const ms of [23, 41, 67, 97]) d[Math.floor((ctx.sampleRate * (ms + c * 5)) / 1000)] += 0.5;
    }
    return buf;
  }

  /** A noise source started at t (loops through the 2 s buffer from a random offset). */
  noiseSrc(t, dur, kind = 'white') {
    const s = this.ctx.createBufferSource();
    s.buffer = kind === 'brown' ? this.brown : this.white;
    s.loop = true;
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur);
    return s;
  }

  loopNoise(kind, type, freq, dest) {
    const s = this.ctx.createBufferSource();
    s.buffer = kind === 'brown' ? this.brown : this.white;
    s.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    s.connect(f).connect(g).connect(dest);
    s.start();
    return { s, f, g };
  }

  applySettings(force) {
    const s = this.game.settings, t = this.ctx.currentTime;
    if (force || this.applied.volume !== s.volume) this.master.gain.setTargetAtTime(s.volume, t, 0.05);
    if (force || this.applied.music !== s.music) this.music.gain.setTargetAtTime(s.music, t, 0.05);
    this.applied = { volume: s.volume, music: s.music };
  }

  // ---------------------------------------------------------------- building blocks
  osc(type, f, t, dur) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.start(t);
    o.stop(t + dur);
    return o;
  }
  filt(type, f, q = 1) {
    const b = this.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }
  /** Gain with a percussive envelope: quick attack to peak, exponential decay. */
  env(t, peak, attack, decay, dest) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(dest);
    return g;
  }

  /** Output node for a sound: panned in 3D if pos is given. Returns null when too far to hear. */
  output(name, pos, volume) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.value = volume;
    if (pos) {
      const cam = this.game.camera.position;
      if ((pos.x - cam.x) ** 2 + ((pos.y || 0) - cam.y) ** 2 + (pos.z - cam.z) ** 2 > 600 * 600) return null;
      const p = this.panner(pos);
      g.connect(p).connect(this.sfx);
      return { g, p };
    }
    g.connect(UI.has(name) ? this.ui : this.sfx);
    return { g };
  }
  panner(pos) {
    const p = this.ctx.createPanner();
    p.panningModel = 'equalpower'; // cheaper than HRTF, and fine for a third-person camera
    p.distanceModel = 'inverse';
    p.refDistance = 4;
    p.rolloffFactor = 1.1;
    p.maxDistance = 800;
    this.setPannerPos(p, pos);
    return p;
  }
  setPannerPos(p, pos) {
    if (p.positionX) {
      p.positionX.value = pos.x;
      p.positionY.value = pos.y || 0;
      p.positionZ.value = pos.z;
    } else p.setPosition(pos.x, pos.y || 0, pos.z);
  }

  // ---------------------------------------------------------------- public API
  play(name, { pos = null, volume = 1, pitch = 1 } = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const fn = SOUNDS[name];
    if (!fn) return;
    const o = this.output(name, pos, volume);
    if (!o) return;
    const t = this.ctx.currentTime + 0.005;
    const len = fn(this, o.g, t, pitch) || 1;
    // detach once finished so the graph can be collected
    setTimeout(() => { o.g.disconnect(); o.p?.disconnect(); }, (len + 0.3) * 1000);
  }

  /** Continuous engine for a vehicle. follow: Object3D / Vector3 to pan from (omit for the player's car). */
  engine(opts = {}) {
    if (!this.ctx) {
      // created before the first click: become a real engine once audio is unlocked
      let real = null, stopped = false;
      return {
        set: (...a) => {
          if (stopped) return;
          if (!real && this.ctx) real = this.engine(opts);
          real?.set(...a);
        },
        stop: () => { stopped = true; real?.stop(); },
      };
    }
    if (opts.heli) return this.heliEngine(opts);
    const { bike = false, follow = null } = opts;
    const ctx = this.ctx, t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.gain.setTargetAtTime(bike ? 0.28 : 0.34, t, 0.2);
    let pan = null;
    if (follow) {
      pan = this.panner(follow.position || follow);
      out.connect(pan).connect(this.sfx);
    } else out.connect(this.sfx);
    // firing pulse: sawtooth at the firing frequency + an octave + a square sub-harmonic
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), sub = ctx.createOscillator();
    o1.type = o2.type = 'sawtooth';
    sub.type = 'square';
    const g2 = ctx.createGain(), gs = ctx.createGain();
    g2.gain.value = 0.3;
    gs.gain.value = 0.25;
    // combustion rasp: band-passed noise that rises with load
    const noise = ctx.createBufferSource();
    noise.buffer = this.white;
    noise.loop = true;
    const nb = this.filt('bandpass', 400, 1.6), gn = ctx.createGain();
    gn.gain.value = 0.1;
    const drive = ctx.createGain();
    drive.gain.value = 0.8;
    const shaper = ctx.createWaveShaper();
    shaper.curve = SHAPER;
    const lp = this.filt('lowpass', 600, 0.9);
    // putter: amplitude wobble at half the firing frequency
    const am = ctx.createGain();
    am.gain.value = 0.75;
    const lfo = ctx.createOscillator(), depth = ctx.createGain();
    lfo.type = 'square';
    depth.gain.value = 0.22;
    lfo.connect(depth).connect(am.gain);
    // tyre roar with speed
    const tyre = ctx.createBufferSource();
    tyre.buffer = this.brown;
    tyre.loop = true;
    const tl = this.filt('lowpass', 500), tg = ctx.createGain();
    tg.gain.value = 0;
    tyre.connect(tl).connect(tg).connect(out);

    o1.connect(drive);
    o2.connect(g2).connect(drive);
    sub.connect(gs).connect(drive);
    noise.connect(nb).connect(gn).connect(drive);
    drive.connect(shaper).connect(lp).connect(am).connect(out);
    const srcs = [o1, o2, sub, noise, lfo, tyre];
    for (const s of srcs) s.start();

    const h = {
      follow,
      pan,
      set: (rpm = 900, load = 0, speed = 0) => {
        const now = ctx.currentTime;
        // firing frequency: 4-cylinder four-stroke = rpm / 30; bikes sound higher (guess: rpm / 22)
        const f = Math.max(12, rpm / (bike ? 22 : 30));
        const k = 0.06;
        o1.frequency.setTargetAtTime(f, now, k);
        o2.frequency.setTargetAtTime(f * 2, now, k);
        sub.frequency.setTargetAtTime(f / 2, now, k);
        lfo.frequency.setTargetAtTime(f / 2, now, k);
        nb.frequency.setTargetAtTime(f * 5, now, k);
        const L = Math.max(0, Math.min(1, load));
        g2.gain.setTargetAtTime(0.2 + 0.4 * L, now, k);
        gn.gain.setTargetAtTime(0.05 + 0.25 * L, now, k);
        drive.gain.setTargetAtTime(0.6 + 1.6 * L, now, k);
        lp.frequency.setTargetAtTime(220 + f * (bike ? 6 : 4) + L * 1600, now, k);
        tg.gain.setTargetAtTime(Math.min(0.5, Math.abs(speed) * 0.012), now, 0.1);
      },
      stop: () => {
        const now = ctx.currentTime;
        out.gain.setTargetAtTime(0, now, 0.08);
        for (const s of srcs) s.stop(now + 0.4);
        setTimeout(() => { out.disconnect(); pan?.disconnect(); }, 600);
        this.engines.delete(h);
      },
    };
    h.set(900, 0, 0);
    this.engines.add(h);
    return h;
  }

  /**
   * Helicopter: rotor thump (low noise, amplitude-modulated at the blade-passage frequency: 2 blades x
   * 394 rpm / 60 = 13.1 Hz at 100 %), blade slap (band-passed noise, sharper pulses, louder with
   * power), the turbine's whine (Allison 250 compressor tone, scaled down into a pleasant range) and
   * the tail rotor's buzz (2 blades x ~2,550 rpm / 60 = 85 Hz).
   */
  heliEngine({ follow = null } = {}) {
    const ctx = this.ctx, t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.gain.setTargetAtTime(follow ? 0.9 : 0.5, t, 0.3);
    let pan = null;
    if (follow) {
      pan = this.panner(follow.position || follow);
      pan.refDistance = 12; // a helicopter carries
      out.connect(pan).connect(this.sfx);
    } else out.connect(this.sfx);
    const src = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; return s; };
    // thump
    const nb = src(this.brown), lp = this.filt('lowpass', 220, 0.8), am = ctx.createGain();
    am.gain.value = 0.4;
    const lfo = ctx.createOscillator(), depth = ctx.createGain();
    lfo.frequency.value = 13.1;
    depth.gain.value = 0.4;
    lfo.connect(depth).connect(am.gain);
    nb.connect(lp).connect(am).connect(out);
    // slap: the same pulse, squared up, on mid-band noise
    const nw = src(this.white), bp = this.filt('bandpass', 520, 1.4), sg = ctx.createGain();
    sg.gain.value = 0;
    const lfo2 = ctx.createOscillator(), d2 = ctx.createGain(), shaper = ctx.createWaveShaper();
    lfo2.type = 'sine';
    lfo2.frequency.value = 13.1;
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = (i / 255) * 2 - 1; curve[i] = Math.max(0, x) ** 6; }
    shaper.curve = curve;
    d2.gain.value = 0; // pure pulses: the shaped LFO is the whole gain
    lfo2.connect(shaper).connect(d2.gain);
    nw.connect(bp).connect(d2).connect(sg).connect(out);
    // turbine whine and tail rotor buzz
    const wh = ctx.createOscillator(), wg = ctx.createGain();
    wh.type = 'triangle';
    wh.frequency.value = 900;
    wg.gain.value = 0;
    wh.connect(wg).connect(out);
    const tr = ctx.createOscillator(), tl = this.filt('lowpass', 350), tg = ctx.createGain();
    tr.type = 'sawtooth';
    tr.frequency.value = 85;
    tg.gain.value = 0;
    tr.connect(tl).connect(tg).connect(out);
    const srcs = [nb, nw, lfo, lfo2, wh, tr];
    for (const s of srcs) s.start();
    const h = {
      follow,
      pan,
      set: (rpm = 0, load = 0, speed = 0) => {
        const now = ctx.currentTime, k = 0.08;
        const f = Math.max(0, rpm), L = Math.max(0, Math.min(1.2, load));
        lfo.frequency.setTargetAtTime(Math.max(0.5, 13.1 * f), now, k);
        lfo2.frequency.setTargetAtTime(Math.max(0.5, 13.1 * f), now, k);
        am.gain.setTargetAtTime(0.15 + 0.35 * Math.min(1, f), now, k);
        depth.gain.setTargetAtTime(0.4 * Math.min(1, f), now, k);
        lp.frequency.setTargetAtTime(120 + 160 * f + 120 * L, now, k);
        sg.gain.setTargetAtTime(0.9 * Math.min(1, f) * (0.3 + L), now, k);
        bp.frequency.setTargetAtTime(380 + 300 * L + speed * 2, now, k);
        // the gas generator runs whenever the engine does; the whine follows it more than the rotor
        wh.frequency.setTargetAtTime(500 + 650 * Math.min(1.1, f) + 250 * L, now, k);
        wg.gain.setTargetAtTime(0.035 * Math.min(1, f * 1.5), now, k);
        tr.frequency.setTargetAtTime(Math.max(5, 85 * f), now, k);
        tg.gain.setTargetAtTime(0.06 * Math.min(1, f) * (0.5 + L), now, k);
      },
      stop: () => {
        const now = ctx.currentTime;
        out.gain.setTargetAtTime(0, now, 0.15);
        for (const s of srcs) s.stop(now + 0.8);
        setTimeout(() => { out.disconnect(); pan?.disconnect(); }, 1000);
        this.engines.delete(h);
      },
    };
    h.set(0, 0, 0);
    this.engines.add(h);
    return h;
  }

  /** A looping sound that follows something (currently 'siren'). */
  loop(name, { follow = null } = {}) {
    if (!this.ctx || name !== 'siren') return { stop() {} };
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0.25;
    const pan = follow ? this.panner(follow.position || follow) : null;
    if (pan) out.connect(pan).connect(this.sfx);
    else out.connect(this.sfx);
    const o = ctx.createOscillator();
    o.type = 'square';
    const lfo = ctx.createOscillator(), d = ctx.createGain();
    lfo.frequency.value = 0.45; // slow wail
    d.gain.value = 320;
    o.frequency.value = 960;
    lfo.connect(d).connect(o.frequency);
    const lp = this.filt('lowpass', 2200);
    o.connect(lp).connect(out);
    o.start();
    lfo.start();
    const h = { follow, pan, stop: () => { o.stop(); lfo.stop(); out.disconnect(); this.engines.delete(h); } };
    this.engines.add(h); // positions get updated with the engines
    return h;
  }

  // ---------------------------------------------------------------- per frame
  update(dt, game) {
    if (!this.ctx) return;
    const p = game.player;
    // footsteps, a stride at a time
    if (game.state === 'play' && !p.vehicle && !p.dead) {
      if (p.grounded && p.speed > 0.6) {
        this.stepDist += p.speed * dt;
        const stride = 0.55 + p.speed * 0.09; // walk ~0.7 m, sprint ~1.2 m per step
        if (this.stepDist >= stride) {
          this.stepDist = 0;
          this.play('footstep', { pos: p.pos, volume: 0.25 + Math.min(0.5, p.speed * 0.06), pitch: 0.9 + Math.random() * 0.2 });
        }
      }
      if (p.grounded && !this.wasGrounded) this.play('land', { pos: p.pos, volume: 0.6 });
      this.wasGrounded = p.grounded;
    }
    // car radio: R or the mouse wheel changes station while driving
    const driving = !!p.vehicle && (game.state === 'play' || game.state === 'wheel');
    this.radio.setOn(driving);
    if (driving && game.state === 'play' && (game.input.hit('reload') || game.input.mouse.wheel)) {
      const name = this.radio.nextStation(game.input.mouse.wheel < 0 ? -1 : 1);
      game.hudApi?.feed(`Radio: <b>${name}</b>`);
    }
    this.radio.update();
    this.ambience(dt, game);
  }

  afterRender(dt, game) {
    if (!this.ctx) return;
    this.applySettings(false);
    const t = this.ctx.currentTime;
    // pause mutes the world; UI sounds still play
    const paused = game.state === 'paused' || game.state === 'title';
    if (paused !== this.paused) {
      this.paused = paused;
      this.world.gain.setTargetAtTime(paused ? 0 : 1, t, 0.08);
    }
    // listener follows the camera
    const cam = game.camera, L = this.ctx.listener;
    const fwd = this.tmp.set(0, 0, -1).applyQuaternion(cam.quaternion);
    if (L.positionX) {
      L.positionX.value = cam.position.x;
      L.positionY.value = cam.position.y;
      L.positionZ.value = cam.position.z;
      L.forwardX.value = fwd.x;
      L.forwardY.value = fwd.y;
      L.forwardZ.value = fwd.z;
      L.upX.value = 0;
      L.upY.value = 1;
      L.upZ.value = 0;
    } else {
      L.setPosition(cam.position.x, cam.position.y, cam.position.z);
      L.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0);
    }
    for (const e of this.engines) {
      if (e.pan && e.follow) this.setPannerPos(e.pan, e.follow.position || e.follow);
    }
  }

  /** The campus bed: one-shots on timers, plus the always-on traffic and wind levels. */
  ambience(dt, game) {
    const t = this.ctx.currentTime;
    const p = game.player;
    const pos = p.vehicle ? p.vehicle.obj?.position || p.pos : p.pos;
    const inside = game.world.inCampus(pos.x, pos.z);
    const night = game.atmosphere.night ?? 0;
    this.traffic.g.gain.setTargetAtTime((inside ? 0.06 : 0.14) * (1 - night * 0.5), t, 0.5);
    // wind rises with speed (driving fast, falling)
    const speed = Math.max(Math.abs(p.vehicle?.speed || 0), p.speed || 0, Math.abs(p.vel?.y || 0));
    const w = Math.max(0, Math.min(0.5, (speed - 8) / 40));
    this.wind.g.gain.setTargetAtTime(w, t, 0.2);
    this.wind.f.frequency.setTargetAtTime(400 + speed * 30, t, 0.2);

    if (game.state !== 'play' && game.state !== 'wheel') return;
    const T = this.timers;
    for (const k in T) T[k] -= dt;
    const around = () => ({ x: pos.x + (Math.random() - 0.5) * 80, y: 8 + Math.random() * 8, z: pos.z + (Math.random() - 0.5) * 80 });
    const far = () => {
      const a = Math.random() * Math.PI * 2;
      return { x: pos.x + Math.cos(a) * 160, y: 2, z: pos.z + Math.sin(a) * 160 };
    };
    if (T.bird <= 0) {
      T.bird = 1.5 + Math.random() * 4;
      if (night < 0.5) this.play('bird', { pos: around(), volume: 0.35 });
    }
    if (T.crow <= 0) {
      T.crow = 10 + Math.random() * 25;
      if (night < 0.6) this.play('crow', { pos: around(), volume: 0.5 });
    }
    if (T.cricket <= 0) {
      T.cricket = 0.8 + Math.random() * 1.5;
      if (night > 0.5) this.play('cricket', { pos: around(), volume: 0.25 });
    }
    if (T.horn <= 0) {
      T.horn = 6 + Math.random() * 16;
      this.play('horn', { pos: far(), volume: 0.5, pitch: 0.8 + Math.random() * 0.5 });
    }
    if (T.rickshaw <= 0) {
      T.rickshaw = 25 + Math.random() * 40;
      this.play('rickshaw', { pos: far(), volume: 0.8 });
    }
    // azaan from the masjid at prayer times
    const h = game.atmosphere.hour;
    const i = PRAYERS.findIndex((pt) => h >= pt && h < pt + 0.25);
    if (i < 0) this.azaanDone = -1;
    else if (i !== this.azaanDone) {
      this.azaanDone = i;
      this.azaan(game);
    }
  }

  /** A synthesised call to prayer: a formant-filtered voice gliding through melismatic phrases. */
  azaan(game) {
    const ctx = this.ctx;
    const m = game.world.places.find((p) => /masjid/i.test(p.name));
    const pos = m ? { x: m.c[0], y: 14, z: m.c[1] } : { x: -75, y: 14, z: 105 };
    const t0 = ctx.currentTime + 0.1;
    const out = ctx.createGain();
    out.gain.value = 0;
    const pan = this.panner(pos);
    pan.refDistance = 40; // loudspeakers on the minaret carry
    out.connect(pan).connect(this.amb);
    out.connect(this.verb);
    // voice: sawtooth with vibrato through vowel formants ("aa": ~700, 1150, 2600 Hz)
    const v = ctx.createOscillator();
    v.type = 'sawtooth';
    const vib = ctx.createOscillator(), vd = ctx.createGain();
    vib.frequency.value = 5.3;
    vd.gain.value = 5;
    vib.connect(vd).connect(v.frequency);
    const speaker = this.filt('bandpass', 1200, 0.5);
    for (const [f, q, g] of [[700, 7, 1], [1150, 9, 0.55], [2600, 12, 0.25]]) {
      const b = this.filt('bandpass', f, q), gg = ctx.createGain();
      gg.gain.value = g * 3;
      v.connect(b).connect(gg).connect(speaker);
    }
    speaker.connect(out);
    // phrases: semitone contours over ~D3, long held notes with ornaments
    const base = 147;
    const phrases = [
      [[0, 0.6], [3, 0.5], [5, 1.4], [3, 0.4], [5, 0.3], [3, 1.6]],
      [[0, 0.6], [3, 0.5], [5, 1.4], [7, 0.4], [5, 0.4], [3, 1.8]],
      [[5, 0.5], [7, 0.8], [8, 1.2], [7, 0.4], [5, 0.4], [3, 0.5], [5, 2]],
      [[3, 0.5], [5, 0.6], [7, 1.6], [5, 0.5], [3, 2.2]],
      [[7, 0.6], [8, 1.4], [10, 0.8], [8, 0.4], [7, 0.4], [5, 2.4]],
      [[0, 0.8], [3, 0.6], [5, 1.5], [3, 0.6], [0, 2.6]],
    ];
    let t = t0;
    for (const ph of phrases) {
      out.gain.setTargetAtTime(0.5, t, 0.15);
      for (const [n, d] of ph) {
        v.frequency.setTargetAtTime(base * 2 ** (n / 12), t, 0.08);
        t += d;
      }
      out.gain.setTargetAtTime(0, t, 0.25);
      t += 2.6;
    }
    v.start(t0);
    vib.start(t0);
    v.stop(t);
    vib.stop(t);
    setTimeout(() => { out.disconnect(); pan.disconnect(); }, (t - t0 + 1) * 1000);
  }
}

// soft clipper for the engine growl
const SHAPER = (() => {
  const n = 1024, c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(x * 2.5);
  }
  return c;
})();

// ---------------------------------------------------------------- one-shot recipes
// Each is (audio, out, t, pitch) => duration in seconds. `out` is the sound's gain node.

/** A gunshot: a filtered noise crack, a body, a low thump, and a reverb tail. */
function shot(a, out, t, p, { crack, body, len, thump, gain, verb = 0.6 }) {
  const n1 = a.noiseSrc(t, 0.12);
  n1.connect(a.filt('highpass', crack * p, 0.7)).connect(a.env(t, gain, 0.001, 0.06, out));
  const n2 = a.noiseSrc(t, len + 0.1);
  n2.connect(a.filt('lowpass', body * p, 0.8)).connect(a.env(t, gain * 0.9, 0.002, len, out));
  const o = a.osc('sine', thump * 2.5 * p, t, 0.25);
  o.frequency.exponentialRampToValueAtTime(thump * 0.6 * p, t + 0.12);
  o.connect(a.env(t, gain * 0.9, 0.002, 0.18, out));
  const send = a.ctx.createGain();
  send.gain.value = verb;
  out.connect(send).connect(a.verb);
  setTimeout(() => send.disconnect(), (len + 0.5) * 1000);
  return len + 0.2;
}

function blip(a, out, t, f, d, v = 0.3, type = 'sine') {
  a.osc(type, f, t, d + 0.02).connect(a.env(t, v, 0.004, d, out));
}

const SOUNDS = {
  pistol: (a, o, t, p) => shot(a, o, t, p, { crack: 2500, body: 1800, len: 0.25, thump: 140, gain: 0.9 }),
  revolver: (a, o, t, p) => shot(a, o, t, p, { crack: 1800, body: 1400, len: 0.42, thump: 110, gain: 1.05 }),
  smg: (a, o, t, p) => shot(a, o, t, p, { crack: 3000, body: 2300, len: 0.14, thump: 170, gain: 0.7, verb: 0.4 }),
  rifle: (a, o, t, p) => shot(a, o, t, p, { crack: 3500, body: 2000, len: 0.35, thump: 120, gain: 1 }),
  shotgun: (a, o, t, p) => shot(a, o, t, p, { crack: 1500, body: 900, len: 0.6, thump: 80, gain: 1.2, verb: 0.8 }),
  sniper: (a, o, t, p) => shot(a, o, t, p, { crack: 4200, body: 1600, len: 0.9, thump: 90, gain: 1.3, verb: 1.1 }),
  rpg: (a, o, t, p) => {
    const n = a.noiseSrc(t, 1.3);
    const bp = a.filt('bandpass', 400 * p, 1.2);
    bp.frequency.exponentialRampToValueAtTime(2600 * p, t + 0.5);
    n.connect(bp).connect(a.env(t, 1, 0.02, 1.1, o));
    const th = a.osc('sine', 120, t, 0.4);
    th.frequency.exponentialRampToValueAtTime(40, t + 0.3);
    th.connect(a.env(t, 1, 0.003, 0.3, o));
    return 1.4;
  },
  explosion: (a, o, t, p) => {
    const n = a.noiseSrc(t, 2.6, 'brown');
    const lp = a.filt('lowpass', 1400 * p, 0.7);
    lp.frequency.exponentialRampToValueAtTime(120, t + 2);
    n.connect(lp).connect(a.env(t, 2.2, 0.01, 2.3, o));
    const th = a.osc('sine', 90 * p, t, 0.9);
    th.frequency.exponentialRampToValueAtTime(24, t + 0.7);
    th.connect(a.env(t, 1.6, 0.003, 0.8, o));
    const c = a.noiseSrc(t, 0.5);
    c.connect(a.filt('bandpass', 3200, 0.8)).connect(a.env(t, 0.7, 0.002, 0.35, o));
    const send = a.ctx.createGain();
    send.gain.value = 1.2;
    o.connect(send).connect(a.verb);
    setTimeout(() => send.disconnect(), 3000);
    return 2.7;
  },
  reload: (a, o, t, p) => {
    for (const [dt, f] of [[0, 2200], [0.32, 1600], [0.5, 2600]]) {
      a.noiseSrc(t + dt, 0.05).connect(a.filt('bandpass', f * p, 3)).connect(a.env(t + dt, 0.6, 0.001, 0.04, o));
      blip(a, o, t + dt, f * 0.7 * p, 0.05, 0.08, 'triangle');
    }
    return 0.6;
  },
  empty: (a, o, t, p) => {
    a.noiseSrc(t, 0.03).connect(a.filt('bandpass', 3000 * p, 4)).connect(a.env(t, 0.5, 0.001, 0.02, o));
    return 0.1;
  },
  punch: (a, o, t, p) => {
    const th = a.osc('sine', 160 * p, t, 0.15);
    th.frequency.exponentialRampToValueAtTime(60, t + 0.1);
    th.connect(a.env(t, 1, 0.002, 0.12, o));
    a.noiseSrc(t, 0.08).connect(a.filt('lowpass', 1800 * p)).connect(a.env(t, 0.7, 0.001, 0.06, o));
    return 0.2;
  },
  bat: (a, o, t, p) => {
    a.noiseSrc(t, 0.1).connect(a.filt('bandpass', 850 * p, 2)).connect(a.env(t, 1, 0.001, 0.08, o));
    blip(a, o, t, 310 * p, 0.12, 0.5, 'triangle');
    return 0.2;
  },
  ricochet: (a, o, t, p) => {
    const s = a.osc('sine', 2600 * p, t, 0.35);
    s.frequency.exponentialRampToValueAtTime(900 * p, t + 0.3);
    s.connect(a.env(t, 0.35, 0.002, 0.3, o));
    a.noiseSrc(t, 0.05).connect(a.filt('highpass', 3000)).connect(a.env(t, 0.4, 0.001, 0.03, o));
    return 0.4;
  },
  glass: (a, o, t, p) => {
    a.noiseSrc(t, 0.3).connect(a.filt('highpass', 4000)).connect(a.env(t, 0.6, 0.001, 0.25, o));
    for (let i = 0; i < 7; i++) {
      const dt = Math.random() * 0.35;
      blip(a, o, t + dt, (3000 + Math.random() * 4500) * p, 0.08 + Math.random() * 0.1, 0.12);
    }
    return 0.6;
  },
  scream: (a, o, t, p) => {
    const s = a.osc('sawtooth', 520 * p, t, 1.1);
    s.frequency.linearRampToValueAtTime(880 * p, t + 0.25);
    s.frequency.linearRampToValueAtTime(640 * p, t + 1);
    const vib = a.osc('sine', 7, t, 1.1), vd = a.ctx.createGain();
    vd.gain.value = 25;
    vib.connect(vd).connect(s.frequency);
    const g = a.env(t, 0.35, 0.05, 1, o);
    for (const [f, q] of [[900, 6], [1600, 8], [2900, 10]]) s.connect(a.filt('bandpass', f, q)).connect(g);
    return 1.2;
  },
  'grenade-bounce': (a, o, t, p) => {
    blip(a, o, t, 1250 * p, 0.12, 0.3, 'triangle');
    blip(a, o, t, 2930 * p, 0.07, 0.15, 'sine');
    a.noiseSrc(t, 0.03).connect(a.filt('bandpass', 2000, 2)).connect(a.env(t, 0.4, 0.001, 0.02, o));
    return 0.2;
  },
  pickup: (a, o, t, p) => {
    [660, 880, 1320].forEach((f, i) => blip(a, o, t + i * 0.07, f * p, 0.12, 0.25, 'triangle'));
    return 0.4;
  },
  siren: (a, o, t, p) => {
    const s = a.osc('square', 650 * p, t, 2);
    s.frequency.linearRampToValueAtTime(1300 * p, t + 1);
    s.frequency.linearRampToValueAtTime(650 * p, t + 2);
    s.connect(a.filt('lowpass', 2200)).connect(a.env(t, 0.25, 0.05, 1.9, o));
    return 2.1;
  },
  horn: (a, o, t, p) => {
    const g = a.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.35, t + 0.02);
    g.gain.setValueAtTime(0.35, t + 0.38);
    g.gain.linearRampToValueAtTime(0, t + 0.45);
    g.connect(o);
    const lp = a.filt('lowpass', 1800);
    lp.connect(g);
    a.osc('square', 405 * p, t, 0.46).connect(lp);
    a.osc('square', 507 * p, t, 0.46).connect(lp);
    return 0.5;
  },
  door: (a, o, t, p) => {
    const th = a.osc('sine', 140 * p, t, 0.2);
    th.frequency.exponentialRampToValueAtTime(70, t + 0.12);
    th.connect(a.env(t, 0.8, 0.002, 0.15, o));
    a.noiseSrc(t, 0.06).connect(a.filt('bandpass', 1500 * p, 1.5)).connect(a.env(t, 0.5, 0.001, 0.05, o));
    return 0.25;
  },
  crash: (a, o, t, p) => {
    a.noiseSrc(t, 0.9, 'brown').connect(a.filt('lowpass', 900 * p)).connect(a.env(t, 1.4, 0.003, 0.7, o));
    a.noiseSrc(t, 0.4).connect(a.filt('bandpass', 2500 * p, 1)).connect(a.env(t, 0.7, 0.002, 0.3, o));
    for (let i = 0; i < 4; i++) blip(a, o, t + Math.random() * 0.2, (700 + Math.random() * 1800) * p, 0.25, 0.12, 'triangle');
    const th = a.osc('sine', 110, t, 0.3);
    th.frequency.exponentialRampToValueAtTime(35, t + 0.25);
    th.connect(a.env(t, 1.2, 0.002, 0.25, o));
    return 1;
  },
  skid: (a, o, t, p) => {
    const n = a.noiseSrc(t, 0.7);
    const g = a.env(t, 0.45, 0.04, 0.6, o);
    const trem = a.osc('sine', 28, t, 0.7), td = a.ctx.createGain();
    td.gain.value = 0.15;
    trem.connect(td).connect(g.gain);
    n.connect(a.filt('bandpass', 1300 * p, 6)).connect(g);
    return 0.8;
  },
  gear: (a, o, t, p) => {
    a.noiseSrc(t, 0.04).connect(a.filt('bandpass', 1800 * p, 3)).connect(a.env(t, 0.3, 0.001, 0.03, o));
    const s = a.osc('sawtooth', 160 * p, t, 0.2);
    s.frequency.exponentialRampToValueAtTime(110 * p, t + 0.15);
    s.connect(a.filt('lowpass', 500)).connect(a.env(t, 0.15, 0.01, 0.15, o));
    return 0.25;
  },
  whoosh: (a, o, t, p) => {
    const n = a.noiseSrc(t, 0.8);
    const bp = a.filt('bandpass', 300 * p, 1.4);
    bp.frequency.exponentialRampToValueAtTime(3200 * p, t + 0.3);
    bp.frequency.exponentialRampToValueAtTime(400 * p, t + 0.7);
    const g = a.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
    g.connect(o);
    n.connect(bp).connect(g);
    return 0.8;
  },
  // low rotor rpm horn: a steady ~0.4 s tone, repeated while the warning lasts
  lowrpm: (a, o, t, p) => {
    const s = a.osc('square', 760 * p, t, 0.4);
    s.connect(a.filt('lowpass', 2000)).connect(a.env(t, 0.25, 0.01, 0.38, o));
    return 0.45;
  },
  'ui-move': (a, o, t, p) => { blip(a, o, t, 1200 * p, 0.04, 0.15, 'triangle'); return 0.1; },
  'ui-select': (a, o, t, p) => {
    blip(a, o, t, 880 * p, 0.07, 0.2, 'triangle');
    blip(a, o, t + 0.07, 1320 * p, 0.1, 0.2, 'triangle');
    return 0.25;
  },
  'ui-back': (a, o, t, p) => {
    blip(a, o, t, 990 * p, 0.06, 0.18, 'triangle');
    blip(a, o, t + 0.06, 660 * p, 0.09, 0.18, 'triangle');
    return 0.2;
  },
  'mission-passed': (a, o, t, p) => {
    // a bright brass-ish fanfare: I - IV - V - I
    const chords = [[60, 64, 67, 72], [65, 69, 72, 77], [67, 71, 74, 79], [72, 76, 79, 84]];
    const times = [0, 0.32, 0.64, 1.0];
    chords.forEach((c, i) => {
      const d = i === 3 ? 1.6 : 0.3;
      const lp = a.filt('lowpass', 2400);
      lp.connect(a.env(t + times[i], 0.18, 0.02, d, o));
      for (const n of c) a.osc('sawtooth', 440 * 2 ** ((n - 69) / 12) * p, t + times[i], d + 0.05).connect(lp);
    });
    return 2.8;
  },
  wasted: (a, o, t, p) => {
    // a slow downward detuned drop with a low boom
    for (const det of [-8, 0, 7]) {
      const s = a.osc('sawtooth', 220 * p, t, 2.6);
      s.detune.value = det;
      s.frequency.exponentialRampToValueAtTime(55 * p, t + 2.4);
      s.connect(a.filt('lowpass', 900)).connect(a.env(t, 0.16, 0.05, 2.4, o));
    }
    const th = a.osc('sine', 70 * p, t, 1.6);
    th.frequency.exponentialRampToValueAtTime(28, t + 1.4);
    th.connect(a.env(t, 0.9, 0.01, 1.5, o));
    return 2.8;
  },
  footstep: (a, o, t, p) => {
    a.noiseSrc(t, 0.08).connect(a.filt('lowpass', 900 * p, 0.8)).connect(a.env(t, 0.7, 0.002, 0.07, o));
    a.noiseSrc(t, 0.03).connect(a.filt('highpass', 3000 * p)).connect(a.env(t, 0.15, 0.001, 0.02, o));
    return 0.12;
  },
  land: (a, o, t, p) => {
    a.noiseSrc(t, 0.15).connect(a.filt('lowpass', 600 * p)).connect(a.env(t, 0.9, 0.002, 0.12, o));
    return 0.2;
  },
  bird: (a, o, t, p) => {
    // a quick run of 2-5 chirps sweeping down in pitch
    const n = 2 + Math.floor(Math.random() * 4), f = 2600 + Math.random() * 2400;
    for (let i = 0; i < n; i++) {
      const tt = t + i * (0.09 + Math.random() * 0.05);
      const s = a.osc('sine', f * p, tt, 0.08);
      s.frequency.exponentialRampToValueAtTime(f * 0.7 * p, tt + 0.06);
      s.connect(a.env(tt, 0.15, 0.005, 0.06, o));
    }
    return n * 0.15;
  },
  crow: (a, o, t, p) => {
    const n = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) {
      const tt = t + i * 0.38;
      const s = a.osc('sawtooth', 560 * p, tt, 0.3);
      s.frequency.linearRampToValueAtTime(470 * p, tt + 0.25);
      s.connect(a.filt('bandpass', 1300, 3)).connect(a.env(tt, 0.5, 0.02, 0.24, o));
    }
    return n * 0.4;
  },
  cricket: (a, o, t, p) => {
    for (let i = 0; i < 4; i++) blip(a, o, t + i * 0.05, 4600 * p, 0.025, 0.06);
    return 0.3;
  },
  rickshaw: (a, o, t, p) => {
    // a two-stroke auto-rickshaw puttering past: AM'd square with a pitch sweep (doppler-ish)
    const dur = 4.5;
    const s = a.osc('square', 52 * p, t, dur);
    s.frequency.linearRampToValueAtTime(64 * p, t + dur * 0.45);
    s.frequency.linearRampToValueAtTime(46 * p, t + dur);
    const g = a.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + dur * 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(o);
    const lp = a.filt('lowpass', 700);
    s.connect(lp).connect(g);
    a.noiseSrc(t, dur).connect(a.filt('bandpass', 1500, 2)).connect(lp);
    return dur;
  },
};
