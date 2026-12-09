// Wanted level (0-5 stars), Campus Security response, and the two ways a spree ends: WASTED
// (death: ragdoll, slow motion, grey screen, wake up by the main gate) and BUSTED.
//
// Crimes only count if someone saw or heard them: guards with line of sight report at once;
// civilian witnesses report after a few seconds (and some phone security on their own), unless
// they are silenced first. Out of sight, the guards search the last known position; stay out of
// the search circle long enough and the stars drop one by one.
//
// API: level, searching, searchCentre {x, z}, searchRadius, lastSeen, setLevel(n),
// crime(kind, pos, attacker, victim), report(kind, pos, source), spotted(pos, cop),
// canArrest(), arrest(cop, dt), knockDown(player, info), wasted(), busted().
import * as THREE from 'three';
import { rand, pick, quality, posOf, sfx, angDiff, headingOf } from '../combat/util.js';

// crime -> [minimum level, extra stars if already wanted]
const CRIMES = {
  shots: [1, 0], assault: [1, 0], arson: [1, 0], 'car theft': [1, 0], carTheft: [1, 0],
  murder: [2, 1], assaultCop: [2, 0], explosion: [2, 1], copKilled: [3, 1], witness: [1, 0],
};
// guards on foot per level, and security pickups from 3 stars
const COPS = [0, 2, 4, 6, 8, 10];
const TRUCKS = [0, 0, 0, 1, 2, 2];
const HEAR = 110; // m: guards hear gunfire on campus at this range (they are posted all over)

export default class Wanted {
  constructor(game) {
    this.game = game;
    this.level = 0;
    this.searching = false;
    this.searchCentre = { x: 0, z: 0 };
    this.searchRadius = 0;
    this.lastSeen = new THREE.Vector3();
    this.lastSeenT = 0;
    this.evadeT = 0;
    this.spawnT = 0;
    this.truckT = 0;
    this.bustT = 0;
    this.bustFrame = 0;
    this.pending = [];
    this.trucks = [];
    this.time = 0;
    this.deathT = -1;
    this.downT = -1;
  }

  init(game) {
    // the main gate (campus.json gates[].main, the north gate): a free spot inside, facing into campus
    if (game.mainGateSpot) this.gate = game.mainGateSpot();
    else {
      const gates = game.world.data.gates || [];
      const g = gates.find((x) => x.main) || gates[0] || { x: 0, z: 0 };
      this.gate = this.freeSpotNear(g.x, g.z);
    }
  }

  freeSpotNear(x, z) {
    const w = this.game.world;
    for (let r = 4; r < 80; r += 2)
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (!w.inCampus(px, pz) || w.collision.inside(px, 1, pz) || w.collision.resolve(px, pz, 0.8).hit) continue;
        return { x: px, z: pz, h: headingOf(x - px, z - pz) + Math.PI };
      }
    return { x: 0, z: 0, h: 0 };
  }

  setLevel(n) {
    const prev = this.level;
    this.level = Math.max(0, Math.min(5, Math.round(n)));
    const g = this.game;
    if (this.level > 0) {
      this.lastSeen.copy(g.player.pos);
      this.lastSeenT = this.time;
      this.searching = false;
      this.evadeT = 0;
      if (this.level > prev) this.spawnT = 0;
    } else {
      this.searching = false;
      this.searchRadius = 0;
      this.pending.length = 0;
    }
    g.stats.maxStars = Math.max(g.stats.maxStars || 0, this.level);
  }

  raise(kind) {
    const [min, add] = CRIMES[kind] || [1, 0];
    this.setLevel(this.level > 0 ? Math.max(min, this.level + add) : min);
  }

  /** A crime by the player. Counts only with a witness (guard, or civilian who gets to report). */
  crime(kind, pos, attacker = undefined, victim = null) {
    const g = this.game;
    if (attacker && attacker !== g.player) return;
    if (g.state === 'dead') return;
    pos = pos || g.player.pos;
    // already wanted and being watched: it escalates at once
    if (this.level > 0 && this.time - this.lastSeenT < 3) {
      if ((CRIMES[kind] || [1, 0])[1] > 0 || (CRIMES[kind] || [1])[0] > this.level) this.raise(kind);
      return;
    }
    // guards who see it (or hear shots nearby)
    const peds = g.peds;
    const cops = peds?.cops || [];
    for (const c of cops) {
      if (!c.active || c.dead) continue;
      const d = Math.hypot(c.pos.x - pos.x, c.pos.z - pos.z);
      if ((c.sees && d < 80) || (kind === 'shots' && d < HEAR) || kind === 'explosion') {
        this.raise(kind);
        return;
      }
    }
    // shots and explosions are heard by the security posts around campus
    if (kind === 'explosion' || (kind === 'shots' && Math.random() < 0.35)) {
      this.queue(kind, pos, null, rand(2, 4));
      return;
    }
    const w = peds?.witnesses?.(pos, 45, 3) || [];
    const seen = w.filter((p) => p !== victim);
    if (!seen.length) return; // nobody saw it
    // the first witness reports after a few seconds, unless silenced
    this.queue(kind, pos, seen[0], rand(3, 6));
    for (const p of seen) p.panic?.(pos, g.player, false);
  }

  queue(kind, pos, witness, delay) {
    if (this.pending.some((r) => r.kind === kind && r.t > this.time)) return;
    this.pending.push({ kind, pos: pos.clone ? pos.clone() : new THREE.Vector3(pos.x, 0, pos.z), witness, t: this.time + delay });
  }

  /** A civilian phoned it in. */
  report(kind, pos, source) {
    if (source && source !== this.game.player) return;
    this.raise(kind || 'witness');
    this.lastSeen.set(pos.x, 0, pos.z);
  }

  /** A guard can see the player at pos. */
  spotted(pos) {
    if (this.level === 0) return;
    this.lastSeen.copy(pos);
    this.lastSeenT = this.time;
    this.searching = false;
    this.evadeT = 0;
  }

  canArrest() {
    const p = this.game.player;
    const unarmed = (this.game.weapons?.def?.kind ?? 'melee') === 'melee';
    return this.level > 0 && this.level <= 2 && !p.vehicle && (unarmed || (this.level === 1 && p.speed < 1.5));
  }

  arrest(cop, dt) {
    // several guards at once do not arrest faster
    if (this.bustFrame === this.frameN) return;
    this.bustFrame = this.frameN;
    this.bustT += dt;
    if (this.bustT > 1.3) this.busted();
  }

  // ------------------------------------------------------------------ frame
  update(dt, game) {
    this.frameN = (this.frameN || 0) + 1;
    this.time += dt;
    const p = game.player;
    const realNow = performance.now() / 1000;
    if (this.bustFrame !== this.frameN) this.bustT = Math.max(0, this.bustT - dt * 0.5);

    // death and the end of a knock-down
    if (this.deathT >= 0) {
      if (this.ragdoll) p.pos.copy(this.ragdoll.pos).setY(Math.max(0, this.ragdoll.pos.y - 0.25));
      if (realNow > this.deathT) this.respawn();
      return;
    }
    if (this.downT >= 0) {
      if (this.ragdoll) p.pos.copy(this.ragdoll.pos).setY(Math.max(0, this.ragdoll.pos.y - 0.25));
      if (realNow > this.downT && (!this.ragdoll || this.ragdoll.speed() < 0.6)) this.getUp();
      if (p.health <= 0) { this.downT = -1; this.wasted(); }
      return;
    }
    if (p.health <= 0 && !p.dead && (game.state === 'play' || game.state === 'wheel')) { this.wasted(); return; }
    // other playable characters can die too: lie down, then come back healed later
    for (const o of game.players) {
      if (o === p || o.dead || o.health > 0 || o.vehicle) continue;
      o.dead = true;
      o.setEnabled(false);
      o.rag = game.peds?.ragdollFromCharacter(o.char, o.vel, {});
      setTimeout(() => { if (o.rag) game.peds.releaseRagdoll(o.rag); o.rag = null; o.dead = false; o.health = 100; o.setEnabled(true); }, 20000);
    }

    // reports in flight
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const r = this.pending[i];
      if (r.witness && (r.witness.dead || !r.witness.active)) { this.pending.splice(i, 1); continue; }
      if (this.time >= r.t) {
        this.pending.splice(i, 1);
        this.raise(r.kind);
        this.lastSeen.copy(r.pos);
        this.lastSeenT = this.time - 3; // they know where, not where you are now
      }
    }

    // five stars: the security helicopter joins in (it leaves on its own when the level drops)
    game.vehicles?.securityHeli?.want?.(this.level >= 5);
    if (this.level === 0) {
      this.cleanup(game, dt);
      return;
    }
    // searching / evading
    const pp = p.vehicle ? posOf(p.vehicle, new THREE.Vector3()) || p.pos : p.pos;
    const unseen = this.time - this.lastSeenT;
    this.searching = unseen > 4;
    this.searchRadius = 45 + this.level * 25;
    this.searchCentre.x = this.lastSeen.x;
    this.searchCentre.z = this.lastSeen.z;
    if (this.searching) {
      const out = Math.hypot(pp.x - this.lastSeen.x, pp.z - this.lastSeen.z) > this.searchRadius;
      this.evadeT += dt * (out ? 1 : 0.25);
      // one star at a time: longer for higher levels
      if (this.evadeT > 9 + this.level * 2) {
        this.evadeT = 0;
        this.setLevel(this.level - 1);
        this.lastSeenT = this.time - 5; // still searching at the lower level
        if (this.level > 0) this.searching = true;
      }
    } else this.evadeT = 0;
    this.spawnCops(game, dt, pp);
    this.driveTrucks(game, dt, pp);
    // sirens
    this.sirenT = (this.sirenT || 0) - dt;
    if (this.sirenT <= 0 && this.level >= 2) {
      this.sirenT = rand(6, 10);
      const near = game.peds?.cops?.[0];
      if (near) sfx(game, 'siren', near.pos, 0.6);
    }
  }

  spawnCops(game, dt, pp) {
    const peds = game.peds;
    if (!peds?.spawnCop) return;
    const scale = quality(game) === 'low' ? 0.6 : 1;
    const want = Math.round(COPS[this.level] * scale);
    // forget guards left far behind
    for (const c of [...peds.cops]) {
      const d = Math.hypot(c.pos.x - pp.x, c.pos.z - pp.z);
      if ((c.dead && c.t > 25) || d > 200) peds.despawnCop(c);
    }
    const alive = peds.cops.filter((c) => !c.dead).length;
    this.spawnT -= dt;
    if (alive >= want || this.spawnT > 0) return;
    this.spawnT = rand(1.2, 2.5);
    const spot = this.edgeSpot(game, pp);
    if (!spot) return;
    const elite = this.level >= 5 ? Math.random() < 0.65 : this.level >= 4 && Math.random() < 0.25;
    const weapon = elite ? 'rifle' : this.level >= 2 && Math.random() < 0.3 ? 'shotgun' : 'pistol';
    peds.spawnCop(elite ? 'elite' : 'guard', spot.x, spot.z, weapon);
  }

  /** A spot on the walking graph 50-90 m away, preferably out of the camera's view. */
  edgeSpot(game, pp) {
    const nav = game.peds?.nav;
    if (!nav) return null;
    const fwd = game.camera.getWorldDirection(new THREE.Vector3());
    const cand = nav.within(pp.x, pp.z, 90, []).filter((n) => Math.hypot(n.x - pp.x, n.z - pp.z) > 50);
    if (!cand.length) {
      const near = nav.nearest(pp.x, pp.z, 200);
      return near ? { x: near.x, z: near.z } : null;
    }
    const behind = cand.filter((n) => (n.x - pp.x) * fwd.x + (n.z - pp.z) * fwd.z < 0);
    const n = pick(behind.length ? behind : cand);
    return { x: n.x + rand(-1, 1), z: n.z + rand(-1, 1) };
  }

  /** Security pickups: spawn, drive at the player, unload two guards. */
  driveTrucks(game, dt, pp) {
    const V = game.vehicles;
    this.truckT -= dt;
    if (V?.spawn && this.truckT <= 0 && this.trucks.length < TRUCKS[this.level]) {
      this.truckT = 25;
      const nav = game.peds?.nav;
      const roads = nav ? nav.within(pp.x, pp.z, 140, []).filter((n) => n.kind === 'service' && Math.hypot(n.x - pp.x, n.z - pp.z) > 70) : [];
      const n = roads.length ? pick(roads) : null;
      if (n) {
        const heading = headingOf(pp.x - n.x, pp.z - n.z);
        let v;
        try { v = V.spawn('pickup', { x: n.x, z: n.z, heading, police: true, siren: true }); } catch { v = null; }
        if (v) this.trucks.push({ v, t: 0, unloaded: false });
      }
    }
    for (let i = this.trucks.length - 1; i >= 0; i--) {
      const tr = this.trucks[i];
      tr.t += dt;
      const v = tr.v;
      const vp = posOf(v, new THREE.Vector3());
      if (!vp || v.dead) { this.trucks.splice(i, 1); continue; }
      const d = Math.hypot(pp.x - vp.x, pp.z - vp.z);
      if (!tr.unloaded) {
        const steerable = typeof v.setInput === 'function' || v.input || v.controls;
        if (steerable && d > 18 && tr.t < 30) {
          // simple pursuit: steer at the player, slow for corners
          const err = angDiff(v.heading || 0, headingOf(pp.x - vp.x, pp.z - vp.z));
          const ctl = { throttle: Math.abs(err) > 1.2 ? 0.35 : 0.8, brake: 0, steer: Math.max(-1, Math.min(1, -err * 1.5)), handbrake: false };
          if (v.setInput) v.setInput(ctl);
          else Object.assign(v.input || v.controls, ctl);
          if (tr.t % 8 < dt) sfx(game, 'siren', vp, 1);
        } else {
          const ctl = { throttle: 0, brake: 1, steer: 0, handbrake: true };
          if (v.setInput) v.setInput(ctl);
          else if (v.input || v.controls) Object.assign(v.input || v.controls, ctl);
          if (Math.abs(v.speed || 0) < 1.5 || !steerable) {
            tr.unloaded = true;
            for (const s of [-1, 1]) {
              const h = v.heading || 0;
              const x = vp.x + Math.cos(h) * 1.8 * s, z = vp.z - Math.sin(h) * 1.8 * s;
              const r = game.world.collision.resolve(x, z, 0.4);
              game.peds?.spawnCop?.(this.level >= 5 ? 'elite' : 'guard', r.x, r.z, this.level >= 4 ? 'rifle' : 'shotgun');
            }
          }
        }
      }
      if (this.level === 0 || tr.t > 120) this.trucks.splice(i, 1);
    }
  }

  cleanup(game) {
    const peds = game.peds;
    if (!peds?.cops?.length) return;
    const pp = game.player.pos;
    for (const c of [...peds.cops]) {
      const d = Math.hypot(c.pos.x - pp.x, c.pos.z - pp.z);
      if (d > 60 || (c.dead && c.t > 20) || c.t > 40) peds.despawnCop(c);
    }
  }

  // ------------------------------------------------------------------ wasted / busted
  /** Knocked over by a blast or a car: ragdoll for a moment, then stand up. */
  knockDown(player, info) {
    const g = this.game;
    if (player !== g.player || this.downT >= 0 || this.deathT >= 0 || !g.peds) return;
    const imp = info.impulse ? info.impulse.clone().multiplyScalar(8) : null;
    this.ragdoll = g.peds.ragdollFromCharacter(player.char, info.velocity || player.vel, { impulse: imp, point: info.point });
    player.setEnabled(false);
    g.state = 'cutscene';
    this.downT = performance.now() / 1000 + 2.2;
  }

  getUp() {
    const g = this.game, p = g.player;
    const r = this.ragdoll ? this.ragdoll.pos.clone() : p.pos.clone();
    if (this.ragdoll) g.peds.releaseRagdoll(this.ragdoll);
    this.ragdoll = null;
    this.downT = -1;
    const res = g.world.collision.resolve(r.x, r.z, 0.35);
    p.place(res.x, res.z, p.heading, g.world.collision.groundAt?.(res.x, res.z, r.y + 0.5) || 0);
    p.setEnabled(true);
    if (g.state === 'cutscene') g.state = 'play';
  }

  wasted() {
    const g = this.game, p = g.player;
    p.dead = true;
    p.health = 0;
    g.state = 'dead';
    g.stats.deaths++;
    if (!p.vehicle && g.peds) {
      if (this.ragdoll) this.ragdoll.life = 0;
      else {
        const lastDir = p.lastAttacker?.pos ? p.pos.clone().sub(p.lastAttacker.pos).setY(0.4).normalize().multiplyScalar(2) : null;
        this.ragdoll = g.peds.ragdollFromCharacter(p.char, p.vel, { impulse: lastDir });
      }
      p.setEnabled(false);
    }
    g.hudApi?.banner?.('WASTED', '', 'wasted');
    sfx(g, 'wasted', p.pos, 1);
    g.timeScale = 0.3;
    g.renderer.domElement.style.transition = 'filter 1.2s';
    g.renderer.domElement.style.filter = 'grayscale(0.9) contrast(1.1) brightness(0.9)';
    this.deathT = performance.now() / 1000 + 5;
    this.outcome = 'wasted';
  }

  busted() {
    const g = this.game, p = g.player;
    if (this.deathT >= 0) return;
    g.state = 'dead';
    g.stats.busted++;
    g.hudApi?.banner?.('BUSTED', '', 'busted');
    p.char.play?.('kneel', { loop: true });
    g.timeScale = 0.5;
    g.renderer.domElement.style.transition = 'filter 1s';
    g.renderer.domElement.style.filter = 'grayscale(0.6) brightness(0.85)';
    this.deathT = performance.now() / 1000 + 4;
    this.outcome = 'busted';
  }

  respawn() {
    const g = this.game, p = g.player;
    if (this.ragdoll) g.peds?.releaseRagdoll(this.ragdoll);
    this.ragdoll = null;
    this.deathT = -1;
    this.bustT = 0;
    // GTA rules: the hospital bills you; the police take your guns and some cash
    if (this.outcome === 'busted') {
      g.cash = Math.max(0, g.cash - Math.min(g.cash, 1500));
      if (g.weapons) {
        g.weapons.inventory = { fists: { clip: 0, ammo: 0 } };
        g.weapons.select('fists');
      }
      p.char.stop?.(0);
    } else g.cash = Math.max(0, g.cash - Math.min(g.cash, 2000));
    if (p.vehicle) { g.vehicles?.exit?.(p, true); p.vehicle = null; }
    p.char.setRagdoll?.(false);
    p.dead = false;
    p.health = 100;
    p.armour = 0;
    const s = this.gate || { x: 0, z: 0, h: 0 };
    p.place(s.x, s.z, s.h);
    p.setEnabled(true);
    g.cam.yaw = s.h;
    g.timeScale = 1;
    g.renderer.domElement.style.filter = '';
    this.setLevel(0);
    for (const c of [...(g.peds?.cops || [])]) g.peds.despawnCop(c);
    this.trucks.length = 0;
    g.state = 'play';
    g.notify?.(this.outcome === 'busted' ? 'Campus Security let you go at the main gate. They kept your weapons. Bail: Rs. 1,500.' : 'You wake up by the main gate. Medical bill: Rs. 2,000.');
  }
}
