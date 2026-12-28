// Story mode: PAPER TRAIL (docs/STORY.md). Owns story progress (saved through src/game/save.js as
// `story`), the mission start markers (H, Z, Y and F in the characters' colours), the mission runner,
// cutscenes, voiced phone calls and texts, and the story list in the pause menu's BRIEF tab
// (play, replay). It is created by src/game/missions.js, which forwards update / blips, so the
// side jobs (Chai Run, Parking Wars, Exam Day Escape) and the story share the minimap and markers.
//
// New Game: the startup's intro is replaced by the prologue (its opening cutscene plays straight
// from the main menu), see hookStartup().
import { MISSIONS, ARCS, STORY_TITLE } from './script/index.js';
import { StoryUI, esc, fill } from './ui.js';
import { Voice } from './voice.js';
import { Places } from './places.js';
import { Cutscene } from './cutscene.js';
import { Phone } from './phone.js';
import { Run, makeMarker } from './runner.js';
import { fadeTo } from '../ui/startup.js';

// start markers stand outside: an interior start uses its outdoor fallback
const outdoor = (spec) => (spec && typeof spec === 'object' && 'int' in spec ? spec.or : spec);
const rs = (n) => `Rs. ${Math.round(n).toLocaleString('en-US')}`;

export class Story {
  constructor(game) {
    this.game = game;
    this.missions = MISSIONS;
    this.byId = Object.fromEntries(MISSIONS.map((m) => [m.id, m]));
    this.passed = new Set();
    this.run = null;
    this.pending = []; // calls due after a mission: {id, t}
    this.markers = new Map(); // mission id -> marker mesh
    this.cooldown = 0;
    this.statusHtml = '';
  }

  async init(game) {
    this.ui = new StoryUI(game);
    this.voice = new Voice(game);
    this.places = new Places(game);
    this.cutscene = new Cutscene(this);
    this.phone = new Phone(this);
    await this.voice.init();
    this.box = document.createElement('div');
    this.box.className = 'mission-hud st-hud';
    this.box.style.display = 'none';
    document.getElementById('hud')?.appendChild(this.box);
    this.hookStartup(game);
    this.hookWanted(game);
    this.hookMenu(game);
    // shots near guards wake them (Actor 'guard' brain)
    this.shotsAt = 0;
    const W = game.weapons;
    if (W?.shoot) {
      const shoot = W.shoot.bind(W);
      W.shoot = (...a) => { this.shotsAt = performance.now(); return shoot(...a); };
    }
    if (new URLSearchParams(location.search).has('debug')) window.__story = this;
  }

  /** New Game plays the prologue instead of the startup's own three-shot intro. */
  hookStartup(game) {
    const st = game.startup;
    if (!st?.intro) return;
    const orig = st.intro.bind(st);
    st.intro = async () => {
      try {
        await this.newGame();
      } catch (e) {
        console.error('story: prologue failed, falling back to the plain intro', e);
        return orig();
      }
      await st.enterPlay('Press <kbd>Esc</kbd> for the map, the story and saves.');
    };
  }

  /** Story people are not crimes against Campus Security: hurting Billa's men raises no stars. */
  hookWanted(game) {
    const W = game.wanted;
    if (!W?.crime) return;
    const crime = W.crime.bind(W);
    W.crime = (kind, pos, attacker, victim, ...rest) => {
      if (victim?.storyActor) return undefined;
      return crime(kind, pos, attacker, victim, ...rest);
    };
  }

  /** The BRIEF tab gains the story: every mission with its state, and Play / Replay. */
  hookMenu(game) {
    const M = game.menu;
    if (!M?.tab_brief) return;
    const brief = M.tab_brief.bind(M);
    M.tab_brief = (main) => {
      brief(main);
      const tab = main.querySelector('.tab') || main;
      const wrap = document.createElement('div');
      wrap.className = 'st-menu interactive';
      wrap.innerHTML = this.menuHtml();
      // above the Recent log (the story is what you come here for), below the current objective
      const recent = [...tab.querySelectorAll('h3')].find((h) => /recent/i.test(h.textContent));
      if (recent) recent.before(wrap);
      else tab.appendChild(wrap);
      wrap.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-m]');
        if (!b) return;
        M.close(true);
        this.startFromMenu(b.dataset.m);
      });
    };
  }

  menuHtml() {
    const g = this.game;
    const arcs = ['harris', 'zuri', 'player'];
    let html = `<h3>Story: ${STORY_TITLE}</h3><p class="note">${this.passed.size} of ${MISSIONS.length} story missions passed.${this.run ? ` Now playing: <b>${esc(this.run.m.title)}</b>.` : ''}</p>`;
    for (const arc of arcs) {
      const A = ARCS[arc];
      html += `<div class="arc" style="color:${A.color}">${esc(fill(A.name, g))}</div>`;
      for (const m of MISSIONS.filter((x) => x.arc === arc && !x.finale)) html += this.menuRow(m);
      if (arc === 'harris') for (const m of MISSIONS.filter((x) => x.finale)) html += this.menuRow(m);
    }
    return html;
  }

  menuRow(m) {
    const g = this.game;
    const A = ARCS[m.arc];
    const done = this.passed.has(m.id);
    const open = this.isAvailable(m);
    const why = done ? 'Passed' : open ? 'Available' : m.signin && !this.playerUnlocked() ? 'Sign in to unlock' : 'Locked';
    const btn = this.run ? '' : done ? `<button class="btn small" data-m="${m.id}">Replay</button>` : open ? `<button class="btn small" data-m="${m.id}">Play</button>` : '';
    return `<div class="ms ${done || open ? '' : 'locked'}"><span class="lt" style="background:${A.color}">${m.letter}</span>
      <div><b>${esc(m.title)}</b> <span class="d">· ${why}</span><div class="d">${esc(fill(m.blurb, g))}</div></div>${btn}</div>`;
  }

  // ---------------------------------------------------------------- progress
  playerUnlocked() {
    const p = this.game.players.find((x) => x.def.id === 'player');
    return !!p && !p.def.locked;
  }

  isAvailable(m) {
    if (this.passed.has(m.id)) return false;
    if (m.signin && !this.playerUnlocked()) return false;
    if (m.char && !this.game.players.some((p) => p.def.id === m.char && !p.def.locked)) return false;
    return (m.requires || []).every((r) => this.passed.has(r));
  }

  serialize() {
    return { v: 1, passed: [...this.passed], pending: this.pending.map((p) => p.id) };
  }

  restore(data) {
    this.abort();
    this.passed = new Set((data?.passed || []).filter((id) => this.byId[id]));
    this.pending = (data?.pending || []).map((id, k) => ({ id, t: 6 + k * 20 }));
    this.places.reset();
  }

  resetProgress() {
    this.abort();
    this.passed = new Set();
    this.pending = [];
    this.places.reset();
  }

  log(html) {
    const H = this.game.hud;
    if (H?.log) H.log.push({ html, time: this.game.atmosphere.clock?.() || '' });
  }

  // ---------------------------------------------------------------- flow
  async newGame() {
    const g = this.game;
    this.resetProgress();
    g.current = 0;
    const m = this.byId.prologue;
    if (!m) return;
    await this.begin(m, { opening: true, waitScene: true });
  }

  /** Switch the controlled character instantly (a story cut), optionally placing them. */
  switchTo(id, at = null) {
    const g = this.game;
    const i = g.players.findIndex((p) => p.def.id === id);
    if (i < 0 || g.players[i].def.locked) return false;
    if (g.switcher?.open) g.switcher.hide(g, false);
    if (i !== g.current) {
      const prev = g.player;
      if (prev.vehicle && at) g.vehicles?.exit?.(prev, true);
      g.current = i;
    }
    const p = g.player;
    if (at) { if (p.vehicle) g.vehicles?.exit?.(p, true); p.place(at.x, at.z, at.h ?? p.heading, at.y || 0); }
    g.cam.yaw = p.vehicle ? p.vehicle.heading : p.heading;
    g.cam.pitch = -0.16;
    g.weapons?.attachModel?.(true);
    return true;
  }

  async startFromMenu(id) {
    const m = this.byId[id];
    if (!m || this.run) return;
    const replay = this.passed.has(id);
    if (!replay && !this.isAvailable(m)) return;
    const g = this.game;
    g.state = 'cutscene';
    await fadeTo(1, 400);
    this.switchTo(m.char);
    const F = this.places.resolve(outdoor(m.start));
    if (F) g.player.place(F.x, F.z, F.h + Math.PI, 0);
    g.state = 'play';
    this.begin(m, { replay });
  }

  /** Start a mission. opening: from New Game (the screen is black). */
  async begin(m, { replay = false, opening = false, waitScene = false } = {}) {
    const g = this.game;
    if (this.run) return;
    g.missions?.active && g.missions.end?.();
    this.places.reset();
    this.phone.stop();
    const run = (this.run = new Run(this, m, { replay }));
    this.box.style.display = '';
    this.statusHtml = null;
    const A = ARCS[m.arc] || ARCS.harris;
    if (!opening) {
      this.ui.title(m.title, m.finale ? 'The finale' : `${fill(A.name, g)}`, A.color, 2800);
      g.audio?.play?.('ui-select');
    }
    run.start(false);
    this.log(`Story: <b>${esc(m.title)}</b>`);
    if (waitScene) {
      // resolve when the first cutscene is over (the New Game flow waits for it)
      await new Promise((r) => {
        const tick = () => (this.cutscene.running || (run.key === 'scene' && !run.state?.done) ? setTimeout(tick, 100) : r());
        setTimeout(tick, 100);
      });
    }
  }

  pass(run) {
    const g = this.game, m = run.m;
    run.done = true;
    const first = !this.passed.has(m.id);
    this.passed.add(m.id);
    const reward = run.replay ? Math.round((m.reward || 0) * 0.25) : m.reward || 0;
    g.cash += reward;
    run.cleanup();
    this.run = null;
    this.box.style.display = 'none';
    this.objective('');
    this.cooldown = 4;
    // the save system autosaves when the missions count goes up
    if (g.missions && first) {
      g.missions.passedCount = (g.missions.passedCount || 0) + 1;
      g.missions.passed?.add?.(`story:${m.id}`);
    }
    g.hudApi?.banner('MISSION PASSED', `${m.title}${reward ? ` · ${rs(reward)}` : ''}`, 'passed', 5000);
    g.audio?.play?.('mission-passed');
    this.log(`Passed: <b>${esc(m.title)}</b>`);
    if (m.after?.call && first) this.pending.push({ id: m.after.call, t: m.after.delay ?? 6 });
    if (first) {
      // tell the player what opened up
      const opened = MISSIONS.filter((x) => this.isAvailable(x) && (x.requires || []).includes(m.id));
      if (opened.length) setTimeout(() => g.notify?.(`New story mission${opened.length > 1 ? 's' : ''}: ${opened.map((x) => `<b style="color:${ARCS[x.arc].color}">${x.letter} · ${esc(x.title)}</b>`).join(', ')}. See the map.`, 7000), 6500);
      if (m.finale) setTimeout(() => g.notify?.('<b>Paper Trail</b> complete. Thank you for playing. Replay any mission from the pause menu (BRIEF).', 9000), 9000);
    }
  }

  /** A mission failed. dead: wasted / busted (wait for the respawn first). */
  async fail(run, reason, dead = false) {
    if (run.failing) return;
    run.failing = true;
    run.done = true;
    const g = this.game;
    this.phone.stop();
    if (dead) {
      reason = g.wanted?.outcome === 'busted' ? 'You were busted.' : 'You were wasted.';
      await new Promise((r) => { const t = () => (g.state === 'dead' || g.player.dead ? setTimeout(t, 200) : r()); t(); });
    }
    run.cleanup();
    this.box.style.display = 'none';
    this.objective('');
    g.wanted?.setLevel?.(0);
    g.state = 'cutscene'; // freeze control under the prompt
    g.audio?.play?.('wasted');
    const choice = await this.ui.retry(reason);
    if (choice === 'retry') {
      await fadeTo(1, 300);
      const again = new Run(this, run.m, { replay: run.replay });
      again.cp = run.cp;
      again.cpAt = run.cpAt;
      again.cpWeapons = run.cpWeapons;
      this.run = again;
      this.box.style.display = '';
      g.state = 'play';
      again.start(true);
      fadeTo(0, 500);
    } else {
      this.run = null;
      this.cooldown = 4;
      g.state = 'play';
      g.hudApi?.feed?.(`Mission failed: ${esc(run.m.title)}`);
    }
  }

  /** Stop the current mission without a fail screen (loading a save, new game). */
  abort() {
    if (!this.run) return;
    this.run.done = true;
    if (this.cutscene.running) this.cutscene.finish(true, true);
    this.run.cleanup();
    this.run = null;
    this.box.style.display = 'none';
    this.objective('');
    this.phone.stop();
  }

  objective(html) {
    const g = this.game;
    if (g.missions) g.missions.objective = html;
    if (html) g.notify?.(fill(html, g), 7000);
  }

  status(html) {
    if (this.statusHtml === html) return;
    this.statusHtml = html;
    if (!this.run) return;
    this.box.innerHTML = `<div class="mt">${esc(this.run.m.title)}</div>${html ? `<div class="ms">${html}</div>` : ''}`;
  }

  // ---------------------------------------------------------------- per frame
  update(dt, game) {
    const t = performance.now() / 1000;
    this.phone.update(dt);
    if (game.state === 'title') return;
    const boxOn = !!this.run && (game.state === 'play' || game.state === 'wheel' || game.state === 'dead');
    if ((this.box.style.display !== 'none') !== boxOn) this.box.style.display = boxOn ? '' : 'none';
    if (this.run) this.run.update(dt);
    // mission start markers: available story missions; only the current character's can be started
    const show = !this.run && game.state !== 'cutscene';
    for (const m of MISSIONS) {
      const on = show && this.isAvailable(m);
      let mk = this.markers.get(m.id);
      if (on && !mk) {
        const F = this.places.resolve(outdoor(m.start));
        if (!F) continue;
        mk = makeMarker(ARCS[m.arc]?.color || '#f0c25a', 1.5, 2.6);
        mk.position.set(F.x, F.y || 0, F.z);
        mk.userData.F = F;
        game.scene.add(mk);
        this.markers.set(m.id, mk);
      }
      if (mk) {
        mk.visible = on;
        if (on) mk.userData.mat.uniforms.time.value = t;
      }
    }
    // timers here (cooldown, calls due) run on the wall clock while playing
    const now = performance.now();
    const rdt = Math.min(0.5, (now - (this.lastT || now)) / 1000);
    this.lastT = now;
    this.cooldown -= rdt;
    if (this.run || game.state !== 'play' || game.player.dead || this.cooldown > 0) return;
    // calls due after the last mission
    if (this.pending.length && !this.phone.busy) {
      this.pending[0].t -= rdt;
      if (this.pending[0].t <= 0) this.phone.call(this.pending.shift().id);
    }
    const p = game.player;
    for (const m of MISSIONS) {
      const mk = this.markers.get(m.id);
      if (!mk?.visible) continue;
      const F = mk.userData.F;
      const d = Math.hypot(p.pos.x - F.x, p.pos.z - F.z);
      if (d > 4) { m.armed = true; continue; }
      if (d > 1.9 || p.vehicle || !m.armed) continue;
      m.armed = false;
      if (m.char && p.def.id !== m.char) {
        const who = game.players.find((x) => x.def.id === m.char)?.def.name || m.char;
        game.notify?.(`This is <b style="color:${ARCS[m.arc].color}">${esc(who)}</b>'s mission. Switch to ${esc(who)} with <kbd>Q</kbd>, or start it from the pause menu (BRIEF).`, 6000);
        continue;
      }
      this.begin(m);
      return;
    }
  }

  /** Minimap and map blips. */
  blips() {
    if (this.run) return this.run.blips();
    const g = this.game;
    const out = [];
    for (const m of MISSIONS) {
      if (!this.isAvailable(m)) continue;
      const F = this.markers.get(m.id)?.userData.F || this.places.resolve(outdoor(m.start));
      if (F) out.push({ x: F.x, z: F.z, kind: 'mission', color: ARCS[m.arc]?.color || '#f0c25a', letter: m.letter, label: `${m.title} (${fill(ARCS[m.arc]?.name || '', g)})` });
    }
    return out;
  }

  get active() { return this.run; }
}

export default Story;
