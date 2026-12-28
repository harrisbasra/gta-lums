// Minigames on campus: cricket at the real cricket ground (nets, bowling, a quick match), football
// penalties at the football field, basketball free throws and a 3-point contest at the court, and
// carrom in the boys' hostels. Walk into a marker and press F, or start one from a mission:
//
//   game.minigames.start('cricket', { mode: 'match', overs: 2, target: 25 }) -> Promise<result>
//
// API: list [{id, name, place: {x, z}, modes}], start(id, opts), active (the running game or null),
// best (saved best scores), blips() for the map, quit().
// While a game runs, game.state is 'minigame': the player's controls are off, the game drives the
// camera through game.cinematic and its own overlay replaces the HUD; Esc pauses it.
// Performance: each game's code, models and people load on first play (dynamic import) and are
// removed when it ends; when idle this system only checks the distance to four points twice a second.
import { Overlay, injectCss, fmt } from '../minigames/common.js';
import { startMarker } from '../minigames/models.js';

const STORE = 'gta-lums-minigames-v1';
const LOADERS = {
  cricket: () => import('../minigames/cricket.js'),
  penalties: () => import('../minigames/penalties.js'),
  basketball: () => import('../minigames/basketball.js'),
  carrom: () => import('../minigames/carrom.js'),
};
const RADIUS = { cricket: 9, penalties: 4, basketball: 4, carrom: 2.6 };
const COLOR = { cricket: 0x6cc04a, penalties: 0x5aa6e6, basketball: 0xe0812a, carrom: 0xc39bff };
const BLIP = { cricket: ['#6cc04a', 'C'], penalties: ['#5aa6e6', 'F'], basketball: ['#e0812a', 'B'], carrom: ['#c39bff', 'K'] };

/** Centre, long axis and half sizes of a 4-corner pitch outline (flat [x, z, ...]). */
export function rectFrame(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
  let cx = 0, cz = 0;
  for (const p of pts) { cx += p[0]; cz += p[1]; }
  cx /= pts.length; cz /= pts.length;
  let best = 0, ux = 1, uz = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L > best) { best = L; ux = (q[0] - p[0]) / L; uz = (q[1] - p[1]) / L; }
  }
  let hl = 0, hw = 0;
  for (const p of pts) {
    hl = Math.max(hl, Math.abs((p[0] - cx) * ux + (p[1] - cz) * uz));
    hw = Math.max(hw, Math.abs(-(p[0] - cx) * uz + (p[1] - cz) * ux));
  }
  return { cx, cz, ux, uz, hl, hw };
}

export default class Minigames {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.active = null;
    this.activeId = null;
    this.best = this.load();
    this.near = null;
    this.checkT = 0;
    this.promptT = 0;
    this.markers = null;
    this.pressed = new Set();
  }

  init(game) {
    const data = game.world.data;
    const area = (re) => data.areas.find((a) => a.kind === 'pitch' && re.test(a.sport || ''));
    const add = (id, name, x, z, modes, extra = {}) => this.list.push({ id, name, place: { x, z }, modes, ...extra });
    const cr = area(/cricket/);
    if (cr) {
      let cx = 0, cz = 0;
      const n = cr.outer.length / 2;
      for (let i = 0; i < cr.outer.length; i += 2) { cx += cr.outer[i]; cz += cr.outer[i + 1]; }
      // the marker stands beside the strip at the striker's end
      add('cricket', 'Cricket', cx / n - 4, cz / n + 7, [
        { id: 'nets', name: 'Nets', note: 'Face 2 overs' },
        { id: 'bowling', name: 'Bowling', note: 'Bowl an over' },
        { id: 'match', name: 'Quick match', note: '2 overs a side' },
      ]);
    }
    const fb = area(/soccer|football/);
    if (fb) {
      const f = rectFrame(fb.outer);
      // the penalty spot: 11 m out from the goal line at the eastern end (IFAB Law 1)
      const gl = f.hl - 6; // the outline includes run-off around the playing area (guess from the aerial)
      const s = f.ux > 0 ? 1 : -1;
      const gx = f.cx + f.ux * gl * s, gz = f.cz + f.uz * gl * s;
      this.goal = { x: gx, z: gz, ux: -f.ux * s, uz: -f.uz * s }; // goal line centre, facing the field
      add('penalties', 'Penalty shootout', gx - f.ux * s * 13.5, gz - f.uz * s * 13.5, null, { goal: this.goal });
    }
    const bb = area(/basketball/);
    if (bb) {
      const f = rectFrame(bb.outer);
      // board 1.2 m inside the baseline of a 28 m court (FIBA)
      const bl = Math.min(f.hl, 14) - 1.2;
      const bx = f.cx + f.ux * bl, bz = f.cz + f.uz * bl;
      this.hoop = { x: bx, z: bz, ux: -f.ux, uz: -f.uz }; // board face, ring towards the court
      add('basketball', 'Basketball', bx - f.ux * 5.8, bz - f.uz * 5.8, [
        { id: 'free', name: 'Free throws', note: '10 shots' },
        { id: 'three', name: '3-point contest', note: '5 racks, 70 s' },
      ], { hoop: this.hoop });
    }
    const table = this.carromTable(game);
    if (table) add('carrom', 'Carrom', table.x, table.z, null, { table });
    game.minigames = this;
  }

  /** The interiors' hostel room table if there is one, else the picnic table nearest the boys' hostels. */
  carromTable(game) {
    // the hostel room is picked up later (refreshCarrom): the interiors system initialises after this one

    const hostels = game.world.places.filter((p) => /male hostel|^m\d/i.test(p.name) && !/female/i.test(p.name));
    const tables = game.world.props?.tables || [];
    let best = null, bd = 1e9;
    for (const t of tables) for (const h of hostels) {
      const d = Math.hypot(t.x - h.c[0], t.z - h.c[1]);
      if (d < bd) { bd = d; best = t; }
    }
    if (!best && tables.length) best = tables[0];
    return best ? { x: best.x + 1.6, z: best.z, y: 0, table: best } : null;
  }

  load() {
    try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; }
  }
  saveBest() {
    try { localStorage.setItem(STORE, JSON.stringify(this.best)); } catch { /* private mode */ }
  }

  /** Map blips (src/ui/mapdata.js collectBlips draws kind 'minigame' as a lettered ring). */
  blips() {
    return this.list.map((m) => ({ x: m.place.x, z: m.place.z, kind: 'minigame', color: BLIP[m.id][0], letter: BLIP[m.id][1], label: m.name }));
  }

  // ------------------------------------------------------------------ per frame
  update(dt, game) {
    const mg = this.active;
    if (mg) {
      // keys pressed this frame, kept until the next update: a game's async loops resume after the
      // frame (and Input.endFrame) has run, so they read this latch instead of input.hit()
      this.pressed.clear();
      for (const k of game.input.pressed) this.pressed.add(k);
      if (game.input.hit('pause') && !this.pauseEl && !mg.ownsEsc) this.pause();
      if (!this.pauseEl) mg.update(dt);
      if (!mg.drivesPlayer) game.player.idle?.(dt);
      return;
    }
    if (game.state !== 'play') return;
    this.checkT -= dt;
    if (this.checkT <= 0) {
      this.checkT = 0.4;
      this.proximity(game);
    }
    if (this.near && game.input.hit('enter') && !game.player.vehicle && !this.carNear(game)) this.start(this.near.id);
    if (this.markers) {
      const t = performance.now() / 1000;
      for (const m of this.markers) m.children[0].material.opacity = 0.22 + Math.sin(t * 3) * 0.06;
    }
  }

  carNear(game) {
    const p = game.player.pos;
    return (game.vehicles?.list || []).some((v) => { const o = v.obj?.position; return o && Math.hypot(o.x - p.x, o.z - p.z) < 3.2; });
  }

  /** The interiors system may set up its hostel room after this one: move carrom indoors once it exists. */
  refreshCarrom(game) {
    const m = this.list.find((x) => x.id === 'carrom');
    if (!m || m.table?.indoor) return;
    let spot;
    try { spot = game.interiors?.spot?.('hostel-room', 'table') || game.interiors?.spot?.('hostel-room', 'desk'); } catch { return; } // not set up yet
    if (!spot || !Number.isFinite(spot.x) || !Number.isFinite(spot.z)) return;
    m.table = { x: spot.x, z: spot.z, y: spot.y || 0, indoor: true };
    m.place = { x: spot.x, z: spot.z };
    if (this.markers) { for (const mk of this.markers) game.scene.remove(mk); this.markers = null; }
  }

  proximity(game) {
    if (!this.carromChecked || (this.carromT = (this.carromT || 0) + 1) % 25 === 0) { this.carromChecked = true; this.refreshCarrom(game); }
    const p = game.player.pos;
    let near = null, closest = 1e9;
    for (const m of this.list) {
      const d = Math.hypot(m.place.x - p.x, m.place.z - p.z);
      closest = Math.min(closest, d);
      if (d < RADIUS[m.id] && !game.player.vehicle) near = m;
    }
    // markers only exist while you are somewhere near one
    if (closest < 90 && !this.markers) this.buildMarkers(game);
    if (this.markers) for (const mk of this.markers) mk.visible = Math.hypot(mk.position.x - p.x, mk.position.z - p.z) < 90;
    if (near && (near !== this.near || performance.now() - this.promptT > 5000)) {
      this.promptT = performance.now();
      const b = this.best;
      const rec = near.id === 'cricket' && b.netsRuns ? ` Best in the nets: <b>${b.netsRuns}</b>.` : near.id === 'penalties' && b.penalties != null ? ` Best: <b>${b.penalties}/5</b>.` : near.id === 'basketball' && b.three != null ? ` 3-point best: <b>${b.three}</b>.` : '';
      game.notify(`Press <kbd>F</kbd> to play <b>${near.name}</b>.${rec}`, 3000);
    }
    this.near = near;
  }

  buildMarkers(game) {
    this.markers = this.list.map((m) => {
      const mk = startMarker(COLOR[m.id]);
      mk.position.set(m.place.x, (m.table?.y || 0) + 0.02, m.place.z);
      game.scene.add(mk);
      return mk;
    });
    // inside, the camera only renders the interiors' layer: show the hostel marker there too
    import('../interiors/kit.js').then((k) => {
      if (k.LAYER == null || !this.markers) return;
      for (const mk of this.markers) mk.traverse((o) => o.layers.enable(k.LAYER));
    }).catch(() => {});
  }

  // ------------------------------------------------------------------ running a game
  /** Start a minigame. opts.mode picks the mode (else a menu asks). Resolves with the result. */
  async start(id, opts = {}) {
    const g = this.game;
    if (this.active || this.starting || !LOADERS[id]) return null;
    if (g.player.vehicle || g.player.dead) return null;
    if (id === 'carrom') this.refreshCarrom(g);
    const def = this.list.find((m) => m.id === id) || { id, name: id };
    this.starting = true;
    injectCss();
    const prev = g.state === 'minigame' ? 'play' : g.state;
    g.state = 'minigame';
    document.body.classList.add('mg-on');
    // pick a mode first when there are several
    if (def.modes && !opts.mode) {
      const o = new Overlay(def.name);
      o.board(`<div class="t">${def.name}</div><div class="row">${this.bestLine(id)}</div>`);
      o.help('<kbd>W</kbd><kbd>S</kbd> choose · <kbd>Enter</kbd> play · <kbd>Esc</kbd> back');
      this.modeMenu = o;
      const mode = await o.menu(def.name.toUpperCase(), this.blurb(id), def.modes);
      this.modeMenu = null;
      o.dispose();
      if (!mode) { this.starting = false; g.state = prev === 'minigame' ? 'play' : prev; document.body.classList.remove('mg-on'); return null; }
      opts = { ...opts, mode };
    }
    g.audio?.unlock?.();
    g.input.unlock();
    const home = { x: g.player.pos.x, z: g.player.pos.z, h: g.player.heading };
    let result;
    try {
      const mod = await LOADERS[id]();
      const Game = mod.default;
      const mg = new Game(this, { ...opts, def });
      this.active = mg;
      this.activeId = id;
      for (const mk of this.markers || []) mk.visible = false;
      this.starting = false;
      g.cinematic = (dt) => mg.camera?.(dt);
      g.stats.minigamesPlayed = (g.stats.minigamesPlayed || 0) + 1;
      const quit = new Promise((r) => { this.quitNow = () => r({ quit: true }); });
      result = await Promise.race([mg.run(), quit]);
      if (result?.quit) mg.dispose?.();
    } catch (e) {
      console.error('[minigames]', e);
      result = { error: String(e?.message || e) };
      try { this.active?.dispose?.(); } catch { /* already gone */ }
    }
    this.closePause();
    this.active = null;
    this.activeId = null;
    this.starting = false;
    this.quitNow = null;
    document.body.classList.remove('mg-on');
    g.cinematic = null;
    // back on foot where you started, facing the same way
    g.player.place(home.x, home.z, home.h, g.player.pos.y);
    g.player.char.hold(null);
    g.weapons?.attachModel?.(true);
    g.cam.yaw = home.h;
    g.cam.pitch = -0.18;
    if (g.state === 'minigame') g.state = 'play';
    result = { id, ...(result || {}) };
    if (!result.quit && !result.error) this.reward(id, result);
    this.lastResult = result;
    return result;
  }

  blurb(id) {
    return {
      cricket: 'The LUMS cricket ground. Real ball physics: swing, seam, spin and bounce off a dry Lahore strip.',
      basketball: 'The court by the Sports Complex. Ring at 3.05 m, the 3-point line at 6.75 m (FIBA).',
    }[id] || '';
  }

  bestLine(id) {
    const b = this.best;
    if (id === 'cricket') return `Best nets score ${b.netsRuns ?? '-'} · Matches won ${b.matchWins ?? 0} · Best figures ${b.bestFigures ?? '-'}`;
    if (id === 'basketball') return `Free throws ${b.free ?? '-'}/10 · 3-point contest ${b.three ?? '-'}`;
    return '';
  }

  /** Cash, stats and best scores from a finished game. */
  reward(id, r) {
    const g = this.game, s = g.stats, b = this.best;
    const inc = (k, v) => { if (v) s[k] = (s[k] || 0) + v; };
    if (id === 'cricket') {
      if (r.mode !== 'bowling') { inc('cricketRuns', r.runs); inc('sixes', r.sixes); inc('fours', r.fours); }
      inc('wickets', r.mode === 'bowling' ? r.wickets : r.wicketsTaken);
      if (r.mode === 'nets') b.netsRuns = Math.max(b.netsRuns || 0, r.runs || 0);
      if (r.mode === 'match' && r.won) b.matchWins = (b.matchWins || 0) + 1;
      if (r.mode === 'bowling') {
        const fig = `${r.wickets}/${r.runs}`, old = b.bestFigures?.split('/').map(Number);
        if (!old || r.wickets > old[0] || (r.wickets === old[0] && r.runs < old[1])) b.bestFigures = fig;
      }
      b.highScore = Math.max(b.highScore || 0, r.mode === 'bowling' ? 0 : r.runs || 0);
    } else if (id === 'penalties') {
      inc('penaltiesScored', r.scored);
      inc('penaltiesSaved', r.saved);
      b.penalties = Math.max(b.penalties ?? 0, r.scored || 0);
      if (r.won) b.shootoutWins = (b.shootoutWins || 0) + 1;
    } else if (id === 'basketball') {
      inc('basketsMade', r.made);
      inc('threePointers', r.threes);
      if (r.mode === 'free') b.free = Math.max(b.free ?? 0, r.score || 0);
      else b.three = Math.max(b.three ?? 0, r.score || 0);
    } else if (id === 'carrom') {
      if (r.won) { inc('carromWins', 1); b.carromWins = (b.carromWins || 0) + 1; }
    }
    if (r.won) inc('minigamesWon', 1);
    this.saveBest();
    const prize = Math.max(0, Math.round(r.prize || 0));
    if (prize) g.cash += prize;
    const title = r.won ? 'WINNER' : 'GAME OVER';
    g.hudApi?.banner?.(title, `${r.summary || ''}${prize ? `${r.summary ? ' · ' : ''}${fmt(prize)}` : ''}`, r.won ? 'passed' : 'busted', 3500);
  }

  /** The camera shakes on big hits. */
  shake(v) { if (this.active?.rig) this.active.rig.shake = Math.max(this.active.rig.shake, v); }

  // ------------------------------------------------------------------ pause
  pause() {
    const mg = this.active;
    if (!mg) return;
    mg.paused = true;
    const el = (this.pauseEl = document.createElement('div'));
    el.className = 'mg';
    el.style.zIndex = 40;
    el.innerHTML = '<div class="mg-menu"><div class="box"><h2>PAUSED</h2><p>The game is paused.</p><button data-a="resume" class="sel">Resume</button><button data-a="quit">Quit to campus</button></div></div>';
    document.body.appendChild(el);
    let sel = 0;
    const btns = [...el.querySelectorAll('button')];
    const act = (a) => { if (a === 'quit') this.quit(); else this.closePause(); };
    this.pauseKey = (e) => {
      if (e.code === 'ArrowDown' || e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'KeyS') { sel = 1 - sel; btns.forEach((b, i) => b.classList.toggle('sel', i === sel)); }
      else if (e.code === 'Enter' || e.code === 'Space') act(btns[sel].dataset.a);
      else if (e.code === 'Escape' || e.code === 'KeyP') { if (performance.now() - this.pausedAt > 150) this.closePause(); }
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    this.pausedAt = performance.now();
    addEventListener('keydown', this.pauseKey, true);
    el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) act(b.dataset.a); });
    this.game.audio?.play?.('ui-select');
  }

  closePause() {
    if (!this.pauseEl) return;
    removeEventListener('keydown', this.pauseKey, true);
    this.pauseEl.remove();
    this.pauseEl = null;
    if (this.active) this.active.paused = false;
  }

  /** Leave the running game (no rewards). */
  quit() {
    this.closePause();
    this.modeMenu?.closeMenu?.(); // still choosing a mode
    if (this.active) this.active.quit = true;
    this.quitNow?.();
  }
}

