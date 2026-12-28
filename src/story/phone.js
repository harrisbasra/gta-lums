// The phone: voiced calls between (and during) missions, and texts. A call rings for a moment, is
// answered on its own, plays its lines with subtitles while you keep playing, then hangs up. Calls
// queue; the pause menu pauses them; a cutscene starting cuts them off.
import { SCENES, SPEAKERS } from './script/index.js';

const RING_S = 1.8;

export class Phone {
  constructor(story) {
    this.story = story;
    this.game = story.game;
    this.queue = [];
    this.cur = null;
  }

  get busy() { return !!this.cur || this.queue.length > 0; }

  /** Queue a call (a scene with phone: true). Resolves when it ends. */
  call(id) {
    const sc = SCENES[id];
    if (!sc) return Promise.resolve();
    return new Promise((resolve) => this.queue.push({ sc, resolve }));
  }

  /** A text message: shown on the phone for a few seconds. */
  text(from, body, ms = 7000) {
    const S = this.story;
    this.game.audio?.play?.('pickup', { volume: 0.5 });
    const who = Object.keys(SPEAKERS).find((k) => SPEAKERS[k].name === from) || null;
    S.ui.phoneShow('text', { who, name: from, status: 'New message', message: body });
    S.log?.(`<b>${from}</b>: ${body}`);
    clearTimeout(this.textT);
    this.textT = setTimeout(() => { if (!this.cur) S.ui.phoneShow(null); }, ms);
  }

  update() {
    const g = this.game, S = this.story;
    const paused = g.state === 'paused' || g.state === 'title';
    S.voice.setPaused(paused);
    // calls run on the wall clock (the game's dt is clamped), so lines stay in step with the audio
    const now = performance.now();
    const dt = Math.min(0.5, (now - (this.last || now)) / 1000);
    this.last = now;
    if (paused) return;
    if (g.state === 'cutscene') { if (this.cur) this.hangUp(true); return; }
    if (!this.cur) {
      if (!this.queue.length || g.state !== 'play') return;
      const { sc, resolve } = this.queue.shift();
      const lines = sc.lines.filter((l) => !(l.if === 'player' && !S.playerUnlocked()));
      this.cur = { sc, resolve, lines, i: -1, t: 0, stage: 'ring' };
      S.voice.preload(lines.map((l) => l.id).filter(Boolean));
      const caller = sc.caller;
      const meCalling = !!sc.outgoing;
      S.ui.phoneShow('ring', { who: caller, name: sc.number || SPEAKERS[caller]?.name, status: meCalling ? 'Calling...' : 'Incoming call' });
      this.ringTone(meCalling);
      return;
    }
    const c = this.cur;
    c.t += dt;
    if (c.stage === 'ring') {
      if (c.t < RING_S) return;
      this.stopRing();
      c.stage = 'talk';
      c.t = 0;
      c.start = performance.now();
      S.ui.phoneShow('call', { who: c.sc.caller, name: c.sc.number || SPEAKERS[c.sc.caller]?.name, status: '00:00' });
      S.log?.(`Call: <b>${c.sc.number || SPEAKERS[c.sc.caller]?.name}</b>`);
      return this.nextLine();
    }
    const s = Math.floor((performance.now() - c.start) / 1000);
    S.ui.phoneStatus(`${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);
    if (c.t >= c.dur) this.nextLine();
  }

  nextLine() {
    const c = this.cur, S = this.story;
    c.h?.stop();
    c.i++;
    c.t = 0;
    if (c.i >= c.lines.length) return this.hangUp();
    const L = c.lines[c.i];
    c.dur = S.voice.duration(L.id, L.text) + 0.3;
    S.ui.subtitle(L.who, L.text, true);
    c.h = S.voice.play(L.id);
  }

  hangUp(cut = false) {
    const c = this.cur, S = this.story;
    if (!c) return;
    c.h?.stop();
    this.stopRing();
    this.cur = null;
    S.ui.subtitle(null);
    S.ui.phoneStatus(cut ? 'Call dropped' : 'Call ended');
    setTimeout(() => { if (!this.cur) S.ui.phoneShow(null); }, 900);
    this.game.audio?.play?.('ui-back');
    c.resolve();
  }

  stop() {
    for (const q of this.queue) q.resolve();
    this.queue = [];
    if (this.cur) this.hangUp(true);
  }

  /** A synthesised ring (incoming: two-tone trill; outgoing: the long ringback). */
  ringTone(outgoing) {
    const A = this.game.audio;
    if (!A?.ctx) return;
    const ctx = A.ctx, t0 = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0.12;
    out.connect(A.ui || A.master);
    const oscs = [];
    const beep = (t, f, d) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(1, t + 0.02);
      g.gain.setValueAtTime(1, t + d - 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + d + 0.02);
      oscs.push(o);
    };
    if (outgoing) { beep(t0 + 0.1, 425, 1.0); }
    else for (let k = 0; k < 4; k++) { beep(t0 + k * 0.42, 1320, 0.12); beep(t0 + k * 0.42 + 0.14, 1100, 0.12); }
    this.ring = { out, oscs };
  }

  stopRing() {
    if (!this.ring) return;
    try { for (const o of this.ring.oscs) o.stop(); } catch { /* already stopped */ }
    this.ring.out.disconnect();
    this.ring = null;
  }
}
