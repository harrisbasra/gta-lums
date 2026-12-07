// Car radio: a few procedurally generated stations, scheduled a step ahead on the WebAudio clock.
// Each station is a 16-step pattern with drums synthesised from noise and oscillators, a bass
// line and chords that vary bar to bar. Output goes through a small "car speaker" filter.

const note = (n) => 440 * 2 ** ((n - 69) / 12); // MIDI note -> Hz

export const STATIONS = [
  { name: 'Lahore Lo-Fi 88.2', bpm: 76, style: 'lofi' },
  { name: 'Dhol Dhamaka FM', bpm: 102, style: 'dhol' },
  { name: 'Neon Canal 96.6', bpm: 112, style: 'synth' },
  { name: 'Radio Off', style: 'off' },
];

// chord roots (MIDI) and qualities per station, cycling one per bar
const PROG = {
  lofi: [[62, [0, 3, 7, 10]], [67, [0, 4, 7, 10]], [60, [0, 4, 7, 11]], [57, [0, 3, 7, 10]]],
  dhol: [[57, [0, 4, 7]], [55, [0, 4, 7]], [57, [0, 4, 7]], [52, [0, 3, 7]]],
  synth: [[57, [0, 3, 7]], [53, [0, 4, 7]], [48, [0, 4, 7]], [55, [0, 4, 7]]],
};
// pentatonic-ish scale for melodies (semitones over the root)
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16];

export class Radio {
  constructor(audio) {
    this.a = audio;
    this.station = 0;
    this.on = false;
    this.step = 0;
    this.bar = 0;
    this.next = 0;
  }

  /** Lazily build the output chain (called once the AudioContext exists). */
  build() {
    const ctx = this.a.ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 90;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 6500;
    this.out.connect(hp).connect(lp).connect(this.a.music);
  }

  get current() { return STATIONS[this.station]; }

  nextStation(dir = 1) {
    this.station = (this.station + dir + STATIONS.length) % STATIONS.length;
    this.step = 0;
    this.bar = 0;
    this.next = this.a.ctx ? this.a.ctx.currentTime + 0.05 : 0;
    return this.current.name;
  }

  setOn(on) {
    if (!this.out) return;
    if (on === this.on) return;
    this.on = on;
    const t = this.a.ctx.currentTime;
    this.out.gain.setTargetAtTime(on ? 0.55 : 0, t, on ? 0.3 : 0.15);
    if (on) this.next = t + 0.05;
  }

  /** Schedule notes up to 150 ms ahead. */
  update() {
    if (!this.on || !this.out) return;
    const st = this.current;
    if (st.style === 'off') return;
    const ctx = this.a.ctx;
    const dur = 60 / st.bpm / 4;
    if (this.next < ctx.currentTime) this.next = ctx.currentTime + 0.02;
    while (this.next < ctx.currentTime + 0.15) {
      this.play(st.style, this.step, this.next, dur);
      this.next += st.style === 'lofi' && this.step % 2 === 0 ? dur * 1.12 : st.style === 'lofi' ? dur * 0.88 : dur; // lo-fi swing
      this.step = (this.step + 1) % 16;
      if (this.step === 0) this.bar++;
    }
  }

  play(style, s, t, dur) {
    const [root, chord] = PROG[style][this.bar % 4];
    const rnd = hash(this.bar * 16 + s + this.station * 1000);
    if (style === 'lofi') {
      if (s === 0 || s === 10 || (s === 7 && rnd < 0.4)) this.kick(t, 0.8, 55);
      if (s === 4 || s === 12) this.snare(t, 0.35, 1800);
      if (s % 2 === 0) this.hat(t, 0.08 + rnd * 0.05);
      if (s === 0) this.chord(t, root, chord, dur * 15, 'triangle', 0.09, 1400);
      if (s === 0 || s === 8) this.bass(t, note(root - 24), dur * 6, 0.35);
      if (rnd < 0.18) this.pluck(t, note(root + 12 + SCALE[Math.floor(rnd * 40) % SCALE.length]), dur * 2, 'sine', 0.08);
    } else if (style === 'dhol') {
      // bhangra chaal: dagga (low) on the beat, tilli (high) on the off-beats
      if (s === 0 || s === 6 || s === 8 || s === 14) this.dagga(t);
      if (s === 3 || s === 4 || s === 11 || s === 12 || (rnd < 0.3 && s % 2)) this.tilli(t);
      if (s % 4 === 2) this.hat(t, 0.06);
      if (s % 2 === 0 && rnd < 0.7) this.pluck(t, note(root + 12 + SCALE[Math.floor(rnd * 80) % 6]), dur * 0.9, 'square', 0.05); // tumbi
      if (s === 0 || s === 8) this.bass(t, note(root - 24), dur * 4, 0.3);
    } else if (style === 'synth') {
      if (s % 4 === 0) this.kick(t, 0.9, 50);
      if (s === 4 || s === 12) this.snare(t, 0.45, 1200);
      if (s % 2 === 1) this.hat(t, 0.07);
      const arp = chord[s % chord.length] + (s % 8 >= 4 ? 12 : 0);
      this.pluck(t, note(root + arp), dur * 0.9, 'sawtooth', 0.045);
      if (s % 2 === 0) this.bass(t, note(root - 24 + (s % 4 === 2 ? 12 : 0)), dur * 1.8, 0.28);
      if (s === 0) this.chord(t, root, chord, dur * 16, 'sawtooth', 0.035, 900);
    }
  }

  // ---------------------------------------------------------------- instruments
  env(t, peak, attack, decay) {
    const g = this.a.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(this.out);
    return g;
  }
  kick(t, v, f) {
    const o = this.a.ctx.createOscillator();
    o.frequency.setValueAtTime(f * 3, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.08);
    o.connect(this.env(t, v, 0.003, 0.3));
    o.start(t);
    o.stop(t + 0.35);
  }
  snare(t, v, f) {
    const n = this.a.noiseSrc(t, 0.25);
    const bp = this.a.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f;
    bp.Q.value = 0.8;
    n.connect(bp).connect(this.env(t, v, 0.002, 0.18));
  }
  hat(t, v) {
    const n = this.a.noiseSrc(t, 0.06);
    const hp = this.a.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7000;
    n.connect(hp).connect(this.env(t, v, 0.001, 0.04));
  }
  dagga(t) {
    const o = this.a.ctx.createOscillator();
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(62, t + 0.12);
    o.connect(this.env(t, 0.8, 0.002, 0.28));
    o.start(t);
    o.stop(t + 0.32);
  }
  tilli(t) {
    const o = this.a.ctx.createOscillator();
    o.frequency.value = 340;
    o.connect(this.env(t, 0.22, 0.001, 0.08));
    o.start(t);
    o.stop(t + 0.1);
    this.snare(t, 0.15, 2600);
  }
  bass(t, f, d, v) {
    const o = this.a.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    o.connect(this.env(t, v, 0.01, d));
    o.start(t);
    o.stop(t + d + 0.05);
  }
  pluck(t, f, d, type, v) {
    const ctx = this.a.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(f * 6, t);
    lp.frequency.exponentialRampToValueAtTime(f * 1.5, t + d);
    o.connect(lp).connect(this.env(t, v, 0.004, d));
    o.start(t);
    o.stop(t + d + 0.05);
  }
  chord(t, root, ivs, d, type, v, cutoff) {
    const ctx = this.a.ctx;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = cutoff;
    lp.connect(this.env(t, v, 0.08, d));
    for (const iv of ivs) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = note(root + iv);
      o.detune.value = (Math.random() - 0.5) * 14; // a little tape wobble
      o.connect(lp);
      o.start(t);
      o.stop(t + d + 0.1);
    }
  }
}

/** Deterministic 0..1 noise from an integer, so a bar's variation repeats. */
function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}
