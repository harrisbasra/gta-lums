// Cheat codes, the GTA way: type a code during play (any case, no Enter), or press F1 for a one-line
// console that takes a code (and a few longer aliases). Every code is listed in docs/CHEATS.md.
//
// Typed codes: the letters still reach the game, except that once the last three or more keys
// spell the start of a code, the rest of it is swallowed (so the F in GOLFCART does not throw you
// out of the car). The codes are chosen so their first two letters do nothing much in play.
//
// Using a cheat counts in game.stats.cheats (saved with the stats) and sets game.cheated.
import * as THREE from 'three';
import { WEAPONS, DEFS } from '../combat/defs.js';
import { applyDamage } from '../combat/damage.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3();

export default class Cheats {
  constructor(game) {
    this.game = game;
    this.buf = '';
    this.lastKey = 0;
    this.on = { jump: false, run: false, god: false, slow: false, fly: false, boom: false };
    this.codes = this.table();
    // every name a code answers to, typed form first
    this.byName = new Map();
    for (const c of this.codes) for (const n of [c.code, ...(c.alias || [])]) this.byName.set(n, c);
    this.typed = this.codes.map((c) => c.code);
  }

  /** The codes. `code` is what you type in play; `alias` also works in the F1 console. */
  table() {
    const car = (spec) => () => this.spawnCar(spec);
    const go = (where) => () => this.teleport(where());
    return [
      // vehicles, dropped in front of you
      { code: 'OLDMEHRAN', alias: ['MEHRAN'], what: 'Spawn a Zuzuki Mehrban', run: car('mehran') },
      { code: 'ALTOGETHER', alias: ['ALTO'], what: 'Spawn a Zuzuki Aalto', run: car('alto') },
      { code: 'UNCLESCAR', alias: ['COROLLA'], what: 'Spawn a Toyoka Karolla', run: car('corolla') },
      { code: 'CIVICLOVE', alias: ['CIVIC'], what: 'Spawn a Hondu Civvic', run: car('civic') },
      { code: 'ROCKET', alias: ['TYPER'], what: 'Spawn the fastest car: a Hondu Civvic Type-Arr', run: car('typer') },
      { code: 'HILUX', alias: ['PICKUP'], what: 'Spawn a Toyoka Highlux Rewo', run: car('hilux') },
      { code: 'LANDLORD', alias: ['FORTUNER'], what: 'Spawn a Toyoka Fortunate', run: car('fortuner') },
      { code: 'RICKSHAW', alias: ['CHINGCHI'], what: 'Spawn a chingchi rickshaw', run: car('rickshaw') },
      { code: 'CD70', alias: ['SEVENTY'], what: 'Spawn a Hondu SD 70', run: car('cd70') },
      { code: 'BIKERBOY', alias: ['YBR'], what: 'Spawn a Yamahaa YBX 125', run: car('ybr125') },
      { code: 'GOLFCART', alias: ['CART'], what: 'Spawn a campus kart', run: car('cart') },
      { code: 'CHOPPER', alias: ['HELI'], what: 'Spawn a Belle 206 JetRunner helicopter', run: () => this.spawnHeli() },
      // weapons and health
      { code: 'ARMSRACE', alias: ['TOOLUP'], what: 'Every weapon, full ammo', run: () => this.allWeapons() },
      { code: 'BAZOOKA', alias: ['RPG'], what: 'Rocket launcher with a full bag of rockets', run: () => this.rpg() },
      { code: 'CHAIBREAK', alias: ['HEAL'], what: 'Full health and armour', run: () => this.heal() },
      // wanted level and money
      { code: 'DEANSAYSOK', alias: ['CLEAR'], what: 'Clear your wanted level', run: () => this.game.wanted?.setLevel(0) },
      { code: 'BUNKCLASS', alias: ['WANTED'], what: 'Wanted level +2 stars', run: () => this.game.wanted?.setLevel((this.game.wanted.level || 0) + 2) },
      { code: 'EXPELLED', alias: ['MAXWANTED'], what: 'Maximum wanted level', run: () => this.game.wanted?.setLevel(5) },
      { code: 'NEEDBASED', alias: ['FEESPAID'], what: 'Rs 250,000', run: () => { this.game.cash = (this.game.cash || 0) + 250000; } },
      // toggles
      { code: 'KANGAROO', alias: ['SUPERJUMP'], what: 'Super jump (toggle)', toggle: 'jump' },
      { code: 'LATEFORCLASS', alias: ['FASTRUN'], what: 'Run much faster (toggle)', toggle: 'run' },
      { code: 'BULLETPROOF', alias: ['GODMODE'], what: 'Invincible (toggle)', toggle: 'god' },
      { code: 'EXAMWEEK', alias: ['SLOWMO'], what: 'Slow motion (toggle)', toggle: 'slow' },
      { code: 'SKYRIDE', alias: ['FLYINGCARS'], what: 'Cars fly at speed (toggle)', toggle: 'fly' },
      { code: 'DHAMAKA', alias: ['BOOMFISTS'], what: 'Explosive punches (toggle)', toggle: 'boom' },
      // the world
      { code: 'ALLNIGHTER', alias: ['TIMEWARP'], what: 'Clock forward 6 hours', run: () => this.game.atmosphere.set((this.game.atmosphere.hour + 6) % 24) },
      { code: 'LAHORISUN', alias: ['SUNNY'], what: 'Clear midday sun', run: () => this.game.atmosphere.set(12) },
      { code: 'DHARNA', alias: ['RIOT'], what: 'Everyone around starts a fight', run: () => this.riot() },
      { code: 'GUARDDUTY', alias: ['SECURITY'], what: 'A campus security pickup comes after you', run: () => this.securityChase() },
      // teleports
      { code: 'GATEPASS', alias: ['MAINGATE'], what: 'Teleport to the main gate', run: go(() => this.mainGate()) },
      { code: 'KHOKA', alias: ['TEAPLEASE'], what: 'Teleport to Khoka', run: go(() => this.placeSpot('Khoka')) },
      { code: 'BOOKWORM', alias: ['LIBRARY'], what: 'Teleport to the Library', run: go(() => this.placeSpot('Library')) },
      { code: 'SYEDBABAR', alias: ['SSE'], what: 'Teleport to SSE', run: go(() => this.placeSpot('SSE (')) },
    ];
  }

  init(game) {
    game.stats.cheats ??= 0;
    this.onKey = (e) => this.key(e);
    addEventListener('keydown', this.onKey, true); // capture: sees keys before the game's input
    this.buildConsole();
    // explosive punches: wrap the melee hit once
    const W = game.weapons;
    if (W?.meleeHit) {
      const orig = W.meleeHit.bind(W);
      W.meleeHit = (g) => {
        orig(g);
        if (this.on.boom && W.current === 'fists') this.punchBoom(g);
      };
    }
    // flying cars: lift on the player's car, in the fixed step
    this.liftFn = () => this.lift();
    game.physics.beforeStep.add(this.liftFn);
  }

  // ------------------------------------------------------------------ input
  key(e) {
    const g = this.game;
    if (e.code === 'F1') {
      e.preventDefault();
      if (g.state === 'play') this.openConsole();
      return;
    }
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || g.state !== 'play') return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const m = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(e.code);
    if (!m) return;
    const now = performance.now();
    if (now - this.lastKey > 2000) this.buf = '';
    this.lastKey = now;
    this.buf = (this.buf + (m[1] || m[2])).slice(-16);
    const hit = this.typed.find((c) => this.buf.endsWith(c));
    if (hit) {
      this.buf = '';
      e.stopImmediatePropagation();
      this.activate(this.byName.get(hit));
      return;
    }
    // three or more keys into a code: keep the rest of it away from the game
    for (let n = Math.min(this.buf.length, 15); n >= 3; n--) {
      const tail = this.buf.slice(-n);
      if (this.typed.some((c) => c.startsWith(tail))) { e.stopImmediatePropagation(); return; }
    }
  }

  buildConsole() {
    const el = (this.box = document.createElement('div'));
    el.style.cssText = 'position:fixed;left:50%;top:18%;transform:translateX(-50%);z-index:60;display:none;padding:10px 12px;background:rgba(8,10,14,.88);border:1px solid rgba(255,255,255,.18);border-radius:6px;font:600 15px/1.2 system-ui,sans-serif;color:#e8e8e8;box-shadow:0 6px 24px rgba(0,0,0,.5)';
    el.innerHTML = '<div style="font-size:11px;letter-spacing:.12em;opacity:.6;margin-bottom:6px">CHEAT CODE  ·  Enter to use, Esc to close</div>';
    const inp = (this.input = document.createElement('input'));
    inp.type = 'text';
    inp.autocomplete = 'off';
    inp.spellcheck = false;
    inp.style.cssText = 'width:300px;padding:6px 8px;background:#11151b;border:1px solid #3a4250;border-radius:4px;color:#fff;font:600 16px/1 ui-monospace,monospace;text-transform:uppercase;outline:none';
    el.appendChild(inp);
    const say = (this.note = document.createElement('div'));
    say.style.cssText = 'font-size:12px;margin-top:6px;min-height:14px;opacity:.75';
    el.appendChild(say);
    const stop = (e) => e.stopPropagation();
    inp.addEventListener('keyup', stop);
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.code === 'Escape' || e.code === 'F1') { e.preventDefault(); this.closeConsole(); }
      else if (e.code === 'Enter') {
        e.preventDefault();
        const name = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
        const c = this.byName.get(name);
        if (c) { this.closeConsole(); this.activate(c); }
        else { say.textContent = name ? 'Unknown code.' : ''; inp.select(); }
      }
    });
    inp.addEventListener('blur', () => this.closeConsole());
    document.body.appendChild(el);
  }

  openConsole() {
    if (this.box.style.display === 'block') return this.closeConsole();
    this.game.input.down.clear(); // let go of whatever was held (no runaway car while typing)
    this.box.style.display = 'block';
    this.input.value = '';
    this.note.textContent = '';
    this.input.focus();
  }

  closeConsole() {
    if (this.box.style.display !== 'block') return;
    this.box.style.display = 'none';
    this.input.blur();
    this.game.input.down.clear();
  }

  // ------------------------------------------------------------------ effects
  activate(c) {
    const g = this.game;
    let text = 'Cheat activated';
    if (c.toggle) {
      const k = c.toggle;
      this.on[k] = !this.on[k];
      this.applyToggle(k);
      text = `${c.what.replace(/ \(toggle\)$/, '')}: ${this.on[k] ? 'ON' : 'OFF'}`;
    } else {
      try { c.run(g); } catch (err) { console.warn('cheat', c.code, err); }
    }
    g.stats.cheats = (g.stats.cheats || 0) + 1;
    g.cheated = true;
    g.hudApi?.feed?.(`<b>Cheat activated</b> · ${text === 'Cheat activated' ? c.what : text}`);
    g.audio?.play?.('pickup');
  }

  applyToggle(k) {
    const g = this.game;
    if (k === 'god') for (const p of g.players) p.god = this.on.god;
    if (k === 'slow') g.timeScale = this.on.slow ? 0.5 : 1;
    if (k === 'fly') for (const v of g.vehicles?.list || []) v.airControl = this.on.fly ? 3 : 0;
  }

  /** In front of you: the player, or the vehicle you are in, `d` metres ahead. */
  ahead(d) {
    const p = this.game.player, v = p.vehicle;
    const h = v ? v.heading : p.heading;
    const o = v ? v.pos : p.pos;
    return { x: o.x - Math.sin(h) * d, z: o.z - Math.cos(h) * d, h };
  }

  spawnCar(spec) {
    const V = this.game.vehicles;
    if (!V) return;
    const p = this.game.player;
    const big = spec !== 'cd70' && spec !== 'ybr125';
    const a = this.ahead(p.vehicle ? 9 : big ? 5.5 : 3);
    // side-on in front of you on foot, so you can walk straight to the door
    const v = V.spawn(spec, a.x, a.z, a.h + (p.vehicle ? 0 : Math.PI / 2), { parked: true, color: spec === 'typer' ? '#c4141c' : undefined });
    if (v) v.airControl = this.on.fly ? 3 : 0;
  }

  /** A helicopter on the nearest clear patch ahead (a 10 m rotor needs room: no walls or trees within ~8 m). */
  spawnHeli() {
    const g = this.game, V = g.vehicles;
    if (!V) return;
    const p = g.player, a = this.ahead(p.vehicle ? 16 : 13);
    const clear = (x, z) => !(V.treesNear?.(x, z, 9) || []).some((t) => Math.hypot(t.x - x, t.z - z) < t.r + 6);
    let s = null;
    for (let rr = 0; rr < 90 && !s; rr += 3) {
      for (let k = 0; k < (rr ? 16 : 1); k++) {
        const ang = (k / 16) * Math.PI * 2, x = a.x + Math.cos(ang) * rr, z = a.z + Math.sin(ang) * rr;
        const w = g.world;
        if (w.inCampus(x, z) && !w.collision.inside(x, 1, z) && !w.collision.resolve(x, z, 7).hit && clear(x, z) && (V.edgeOf?.(x, z, {}).dist ?? 99) > 12) { s = { x, z }; break; }
      }
    }
    if (!s) { g.notify?.('No room for a helicopter here. Try an open lawn or the cricket ground.', 3000); return; }
    V.spawn('heli', s.x, s.z, a.h, { parked: true });
  }

  allWeapons() {
    const W = this.game.weapons;
    if (!W) return;
    for (const d of WEAPONS) {
      W.give(d.id, (d.max ?? 0) + (d.mag ?? 0), false);
      const inv = W.inventory[d.id];
      if (inv && d.mag) inv.clip = d.mag;
      if (inv && d.max) inv.ammo = d.max;
    }
  }

  rpg() {
    const W = this.game.weapons, d = DEFS.rpg;
    if (!W || !d) return;
    W.give('rpg', d.max + d.mag, false);
    W.inventory.rpg.clip = d.mag;
    W.inventory.rpg.ammo = d.max;
    W.select('rpg');
  }

  heal() {
    const p = this.game.player;
    p.health = 100;
    p.armour = 100;
  }

  riot() {
    const g = this.game, peds = g.peds?.list;
    if (!peds) return;
    const pp = g.player.pos;
    const near = peds.filter((q) => q.active && !q.dead && q.role === 'civ' && Math.hypot(q.pos.x - pp.x, q.pos.z - pp.z) < 90);
    for (const q of near) {
      let best = null, bd = 30;
      for (const o of near) {
        if (o === q) continue;
        const d = Math.hypot(o.pos.x - q.pos.x, o.pos.z - q.pos.z);
        if (d < bd) { bd = d; best = o; }
      }
      q.brave = true;
      q.target = Math.random() < 0.25 || !best ? g.player : best;
      q.setState?.('fight', 40);
    }
  }

  securityChase() {
    const g = this.game, V = g.vehicles;
    if (!V) return;
    const p = g.player, src = p.vehicle ? p.vehicle.pos : p.pos;
    // 45 m behind you, on the nearest free spot
    const h = p.vehicle ? p.vehicle.heading : p.heading;
    const s = this.freeSpot(src.x + Math.sin(h) * 45, src.z + Math.cos(h) * 45, 2.6) || this.freeSpot(src.x, src.z, 2.6, 25);
    if (!s) return;
    const v = V.spawn('hilux', { x: s.x, z: s.z, heading: Math.atan2(-(src.x - s.x), -(src.z - s.z)), police: true, siren: true });
    const W = g.wanted;
    if (W) {
      if ((W.level || 0) < 1) W.setLevel(1);
      W.trucks?.push({ v, t: 0, unloaded: false });
    }
  }

  freeSpot(x, z, r = 1, rMin = 0) {
    const w = this.game.world;
    for (let rr = rMin; rr < 90; rr += 2) {
      for (let k = 0; k < (rr ? 16 : 1); k++) {
        const a = (k / 16) * Math.PI * 2;
        const px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr;
        if (!w.inCampus(px, pz) || w.collision.inside(px, 1, pz) || w.collision.resolve(px, pz, r).hit) continue;
        return { x: px, z: pz };
      }
    }
    return null;
  }

  mainGate() {
    const gates = this.game.world.data.gates || [];
    // the gate marked main, else the one nearest the OSM "LUMS Entrance Gate" node (-36, -281)
    const g = gates.find((q) => q.main) || gates.slice().sort((a, b) => Math.hypot(a.x + 36, a.z + 281) - Math.hypot(b.x + 36, b.z + 281))[0];
    if (!g) return null;
    const [ix, iz] = g.in || [0, 1];
    const L = Math.hypot(ix, iz) || 1;
    const s = this.freeSpot(g.x + (ix / L) * 12, g.z + (iz / L) * 12, 1.4);
    return s && { ...s, h: Math.atan2(-ix, -iz) };
  }

  placeSpot(name) {
    const s = this.game.spawnNear(name, 0.7);
    return s && { x: s.x, z: s.z, h: s.h };
  }

  teleport(s) {
    const g = this.game, p = g.player;
    if (!s) return;
    const v = p.vehicle;
    if (v?.body) {
      const q = _q.setFromAxisAngle(_v.set(0, 1, 0), s.h ?? v.heading);
      v.body.setTranslation({ x: s.x, y: 0.3, z: s.z }, true);
      v.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      v.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      v.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      v.pos.set(s.x, 0.3, s.z);
      v.lastPos?.copy(v.pos);
    } else p.place(s.x, s.z, s.h ?? p.heading);
    g.cam.yaw = s.h ?? g.cam.yaw;
    g.cam.drv && (g.cam.drv.fresh = true);
  }

  /** Explosive punch: whatever the fist connects with takes a small blast (you do not). */
  punchBoom(g) {
    const p = g.player, phys = g.physics;
    const fx = -Math.sin(p.heading), fz = -Math.cos(p.heading);
    const c = { x: p.pos.x + fx * 0.75, y: p.pos.y + 1.15, z: p.pos.z + fz * 0.75 };
    const hits = new Set();
    phys.world.intersectionsWithShape(c, { x: 0, y: 0, z: 0, w: 1 }, new phys.R.Ball(0.6), (col) => {
      const o = phys.colliderOwner.get(col.handle);
      if (o && o !== p) hits.add(o);
      return true;
    }, undefined, undefined, p.collider);
    const wall = !hits.size && phys.ray({ x: p.pos.x, y: p.pos.y + 1.2, z: p.pos.z }, { x: fx, y: 0, z: fz }, 1.1, { exclude: p.collider });
    if (!hits.size && !wall) return;
    const pt = _w.set(c.x + fx * 0.3, c.y, c.z + fz * 0.3).clone();
    g.effects?.explosion?.(pt, 0.35, { noDamage: true, attacker: p });
    for (const o of hits) {
      const imp = new THREE.Vector3(fx, 0.6, fz).multiplyScalar(14);
      applyDamage(g, o, 140, { point: pt.clone(), dir: new THREE.Vector3(fx, 0, fz), impulse: imp, attacker: p, weapon: 'fists', kind: 'explosion' });
      if (o.body?.isDynamic?.()) o.body.applyImpulseAtPoint({ x: fx * o.body.mass() * 4, y: o.body.mass() * 3, z: fz * o.body.mass() * 4 }, pt, true);
    }
  }

  /** Flying cars: lift grows with the square of speed and carries the car's weight by ~90 km/h. */
  lift() {
    if (!this.on.fly) return;
    const v = this.game.player.vehicle;
    if (!v?.body || v.bike || v.dead || v.heli) return;
    const b = v.body, lv = b.linvel();
    const sp = Math.hypot(lv.x, lv.z);
    if (sp < 8) return;
    const r = b.rotation();
    _q.set(r.x, r.y, r.z, r.w);
    const up = _v.set(0, 1, 0).applyQuaternion(_q);
    if (up.y < 0.3) return;
    const L = v.mass * 9.81 * Math.min(1.25, (sp / 25) ** 2) * (1 / 120);
    b.applyImpulse({ x: up.x * L, y: up.y * L, z: up.z * L }, true);
  }

  // ------------------------------------------------------------------ per frame
  update(dt, game) {
    if (this.on.slow && game.state === 'play' && game.timeScale === 1) game.timeScale = 0.5; // the wheels reset it
    if (this.on.god) for (const p of game.players) p.god = true; // characters switched to later too
  }

  lateUpdate(dt, game) {
    const p = game.player, input = game.input;
    if (game.state !== 'play' || p.vehicle || p.dead) return;
    // super jump: lift the jump the player just made (~4 m)
    if (this.on.jump && input.hit('jump') && !p.grounded && p.vel.y > 2) p.vel.y = 12.5;
    // fast run: ~1.8x, moved through the character controller so walls still stop you
    if (this.on.run && p.grounded && p.speed > 2) {
      p.kcc.computeColliderMovement(p.collider, { x: p.vel.x * dt * 0.8, y: 0, z: p.vel.z * dt * 0.8 });
      const mv = p.kcc.computedMovement();
      p.pos.x += mv.x;
      p.pos.z += mv.z;
      p.body.setTranslation({ x: p.pos.x, y: p.pos.y, z: p.pos.z }, true);
      p.body.setNextKinematicTranslation({ x: p.pos.x, y: p.pos.y, z: p.pos.z });
      p.sync();
    }
  }
}

const _q = new THREE.Quaternion();
