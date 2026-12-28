// Voiced dialogue: public/audio/voice/<line-id>.ogg (Opus, rendered by scripts/voice/generate.py)
// and manifest.json with each line's length, so subtitles can be timed before the audio loads.
// Plays through HTMLAudioElements (cheap, streams, pauses with the game) and ducks the game's
// ambience, radio and effects buses while anyone is talking.

const BASE = import.meta.env?.BASE_URL ?? '/';
const DIR = `${BASE}audio/voice/`;

export class Voice {
  constructor(game) {
    this.game = game;
    this.lines = {};
    this.cache = new Map(); // id -> HTMLAudioElement (a few scenes' worth)
    this.active = new Set();
    this.ducked = false;
    this.ok = typeof Audio !== 'undefined' && !!new Audio().canPlayType?.('audio/ogg; codecs=opus');
  }

  async init() {
    try {
      const r = await fetch(`${DIR}manifest.json`, { cache: 'no-cache' });
      if (r.ok) this.lines = (await r.json()).lines || {};
    } catch { this.lines = {}; }
  }

  has(id) { return this.ok && !!this.lines[id]; }

  /** Seconds a line lasts: the rendered audio, or a reading-speed estimate for missing audio. */
  duration(id, text = '') {
    const d = this.lines[id]?.d;
    if (d) return d;
    const words = String(text).split(/\s+/).filter(Boolean).length;
    return Math.max(1.4, words * 0.34 + 0.4);
  }

  element(id) {
    let a = this.cache.get(id);
    if (!a) {
      a = new Audio();
      a.preload = 'auto';
      a.src = `${DIR}${id}.ogg`;
      this.cache.set(id, a);
      if (this.cache.size > 80) {
        const first = this.cache.keys().next().value;
        this.cache.delete(first);
      }
    }
    return a;
  }

  /** Start loading the audio of these lines (a scene, before it plays). */
  preload(ids) {
    if (!this.ok) return;
    for (const id of ids) if (this.lines[id]) this.element(id);
  }

  /** Play a line. Returns a handle {stop, pause, resume} (no-op handle if there is no audio). */
  play(id) {
    const g = this.game;
    if (!this.has(id)) return { stop() {}, pause() {}, resume() {}, playing: false };
    const a = this.element(id);
    try { a.currentTime = 0; } catch { /* not loaded yet */ }
    a.volume = Math.max(0, Math.min(1, (g.settings?.volume ?? 1) * 1.0));
    const h = {
      a, playing: true,
      stop: () => { a.pause(); h.playing = false; this.active.delete(h); this.updateDuck(); },
      pause: () => a.pause(),
      resume: () => { if (h.playing) a.play().catch(() => {}); },
    };
    a.onended = () => { h.playing = false; this.active.delete(h); this.updateDuck(); };
    this.active.add(h);
    a.play().catch(() => { h.playing = false; this.active.delete(h); this.updateDuck(); });
    this.updateDuck();
    return h;
  }

  stopAll() {
    for (const h of [...this.active]) h.stop();
  }

  /** Pause / resume everything (the pause menu). */
  setPaused(on) {
    if (on === this.paused) return;
    this.paused = on;
    for (const h of this.active) on ? h.pause() : h.resume();
  }

  /**
   * Duck the world under dialogue: ambience and music (radio) to ~25 %, effects to ~55 %. Uses the
   * buses of src/game/audio.js directly; settings changes there restore the music level on their own.
   */
  updateDuck() {
    const want = this.active.size > 0 || this.forceDuck;
    if (want === this.ducked) return;
    this.ducked = want;
    const A = this.game.audio;
    if (!A?.ctx) return;
    const t = A.ctx.currentTime, k = want ? 0.12 : 0.6;
    const music = this.game.settings?.music ?? 1;
    A.amb?.gain.setTargetAtTime(want ? 0.25 : 1, t, k);
    A.music?.gain.setTargetAtTime(want ? music * 0.22 : music, t, k);
    A.sfx?.gain.setTargetAtTime(want ? 0.55 : 1, t, k);
  }

  /** Keep the world ducked for a whole cutscene (between lines too). */
  hold(on) {
    this.forceDuck = on;
    this.updateDuck();
  }
}
