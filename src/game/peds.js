// Pedestrians: students and staff walking the campus paths (a graph built from the footways,
// paths and service roads), sitting on benches and at picnic tables, chatting in groups at the
// Khoka and the smoking spots, and reacting to danger: fleeing, cowering, phoning security,
// fighting back. Also owns ragdolls (for everyone, including the player) and the guards'
// bodies (their brain is combat/cop.js, their numbers are wanted.js's business).
//
// Performance: a fixed pool of people around the player (window.__lumsQuality: low 20 /
// medium 40 / high 70), recycled when they fall more than ~150 m behind; far people think at a
// lower rate, skip animation when off screen and cast no shadows beyond 40 m.
//
// API: list, cops, nav, alarm(pos, radius, kind, source), witnesses(pos, radius),
// ragdollFromCharacter(char, velocity, opts), releaseRagdoll(r), spawnCop(role, x, z, weapon),
// despawnCop(ped).
import * as THREE from 'three';
import { Ped } from '../combat/ped.js';
import { buildNav } from '../combat/nav.js';
import { civilianLook, guardLook, eliteLook } from '../combat/looks.js';
import { Ragdoll } from '../combat/ragdoll.js';
import { copThink } from '../combat/cop.js';
import { applyDamage } from '../combat/damage.js';
import { rand, pick, quality, posOf, sfx, fwdOf } from '../combat/util.js';
import { G, groups } from '../core/physics.js';

const COUNT = { low: 20, medium: 40, high: 70 };
const DESPAWN = 150; // m from the player
const SPAWN_MIN = 55, SPAWN_MAX = 125;
const NEAR = 40, MID = 90; // LOD bands (m)
const CELL = 4;

const _v = new THREE.Vector3(), _p = new THREE.Vector3(), _vel = new THREE.Vector3(), _f = new THREE.Vector3();
const _frustum = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sphere = new THREE.Sphere(new THREE.Vector3(), 1.2);

export default class Peds {
  constructor(game) {
    this.game = game;
    this.list = []; // civilians
    this.cops = [];
    this.copPool = [];
    this.ragdolls = new Set();
    this.hash = new Map();
    this.frame = 0;
    this.neighbours = [];
  }

  init(game) {
    this.nav = buildNav(game.world.data.roads);
    // only the big connected network (a few stray ways are islands)
    this.walkEdges = this.nav.edges.filter((e) => e.a.comp === this.mainComp());
    this.seats = this.buildSeats(game.world);
    this.spots = this.buildSpots(game);
    const n = COUNT[quality(game)] || 40;
    for (let i = 0; i < n; i++) {
      const p = new Ped(this, civilianLook(), 'civ');
      this.list.push(p);
    }
    // first population: around the player, near and far
    for (const p of this.list) this.respawn(p, 8, SPAWN_MAX, false);
    this.capsule = new game.physics.R.Capsule(0.58, 0.32);
  }

  mainComp() {
    if (this._main != null) return this._main;
    const sizes = {};
    for (const n of this.nav.nodes) sizes[n.comp] = (sizes[n.comp] || 0) + 1;
    this._main = +Object.entries(sizes).sort((a, b) => b[1] - a[1])[0][0];
    return this._main;
  }

  /** Bench seats (two per bench) and picnic-table seats (four per table). */
  buildSeats(world) {
    const seats = [];
    const P = world.props || { benches: [], tables: [] };
    for (const b of P.benches) {
      // bench geometry faces local +z (back at -z): a sitter faces fwd(heading + PI)
      const h = (b.heading || 0) + Math.PI;
      const rx = Math.cos(b.heading || 0), rz = -Math.sin(b.heading || 0);
      for (const o of [-0.45, 0.45]) seats.push({ x: b.x + rx * o + Math.sin(b.heading || 0) * 0.08, z: b.z + rz * o + Math.cos(b.heading || 0) * 0.08, heading: h, taken: 0 });
    }
    for (const t of P.tables) {
      const hd = t.heading || 0, c = Math.cos(hd), s = Math.sin(hd);
      for (const side of [-0.65, 0.65])
        for (const o of [-0.45, 0.45]) {
          // local (o, side) -> world
          const x = t.x + c * o + s * side, z = t.z - s * o + c * side;
          seats.push({ x, z, heading: Math.atan2(-(t.x - x), -(t.z - z)), taken: 0 });
        }
    }
    return seats;
  }

  /** Places people gather: the Khoka, cafes, smoking spots, outside the main buildings. */
  buildSpots(game) {
    const spots = [];
    for (const pl of game.world.places) {
      const hot = /khoka|smoking|cafe|ejaz|offside|green olive|tcs/i.test(pl.name) || pl.kind === 'smoking_area' || pl.kind === 'cafe';
      const building = pl.kind === 'building' && /library|academic|sdsb|sse|law|pdc|sports|redc|shirazi|masjid/i.test(pl.name);
      if (!hot && !building) continue;
      const s = game.spawnNear(pl.name, rand(0, 6));
      if (s.x || s.z) spots.push({ x: s.x, z: s.z, w: hot ? 3 : 1, name: pl.name });
    }
    return spots;
  }

  // ------------------------------------------------------------------ spawning
  center(out = _p) {
    const pl = this.game.player;
    return pl.vehicle ? posOf(pl.vehicle, out) || out.copy(pl.pos) : out.copy(pl.pos);
  }

  /** Put a ped somewhere between rMin and rMax from the player, doing something sensible. */
  respawn(p, rMin = SPAWN_MIN, rMax = SPAWN_MAX, hidden = true) {
    p.deactivate();
    p.reset();
    const c = this.center(_v);
    const cam = this.game.camera;
    const camFwd = cam.getWorldDirection(_f);
    // a group chat at a social spot, a seat, or a walk
    const r = Math.random();
    if (r < 0.22) {
      const spot = this.pickNear(this.spots, c, rMin, rMax);
      if (spot) {
        const g = spot.group && spot.group.members < 5 ? spot.group : (spot.group = { x: spot.x + rand(-2, 2), z: spot.z + rand(-2, 2), members: 0 });
        const a = g.members * 1.7 + rand(-0.3, 0.3), rad = rand(0.7, 1.0);
        const x = g.x + Math.cos(a) * rad, z = g.z + Math.sin(a) * rad;
        const res = this.game.world.collision.resolve(x, z, 0.3);
        g.members++;
        p.group = g;
        p.spawnAt(res.x, res.z);
        p.setState('chat', rand(40, 150));
        return;
      }
    } else if (r < 0.38) {
      const seat = this.pickNear(this.seats, c, rMin, rMax, (s) => s.taken === 0);
      if (seat) {
        seat.taken++;
        p.seat = seat;
        p.spawnAt(seat.x, seat.z, seat.heading);
        p.setState('sit', rand(30, 120));
        return;
      }
    }
    // walking: a random point along a path edge in the ring (behind the camera if possible)
    for (let tries = 0; tries < 30; tries++) {
      const e = pick(this.walkEdges);
      if (!e) break;
      const t = Math.random();
      const x = e.a.x + (e.b.x - e.a.x) * t, z = e.a.z + (e.b.z - e.a.z) * t;
      const d = Math.hypot(x - c.x, z - c.z);
      if (d < rMin || d > rMax) continue;
      if (hidden && tries < 20 && d < 90 && (x - c.x) * camFwd.x + (z - c.z) * camFwd.z > 0) continue; // in front of the camera
      p.edge = Math.random() < 0.5 ? { a: e.a, b: e.b } : { a: e.b, b: e.a };
      const lane = Math.max(0.3, Math.min(e.w / 2 - 0.4, 1.2));
      p.lane = rand(-lane, lane);
      p.spawnAt(x, z);
      p.setState(Math.random() < 0.85 ? 'walk' : 'idle', rand(2, 6));
      return;
    }
    // nothing found (player far off the graph): park the ped
    p.active = false;
  }

  pickNear(arr, c, rMin, rMax, ok = null) {
    const cand = [];
    for (const s of arr) {
      const d = Math.hypot(s.x - c.x, s.z - c.z);
      if (d >= rMin && d <= rMax && (!ok || ok(s))) for (let k = 0; k < (s.w || 1); k++) cand.push(s);
    }
    return cand.length ? pick(cand) : null;
  }

  /** A guard or Elite Force officer (pooled). role: 'guard' | 'elite'. */
  spawnCop(role, x, z, weapon = 'pistol') {
    let p = this.copPool.find((c) => !c.active && c.role === role);
    if (!p) {
      p = new Ped(this, role === 'elite' ? eliteLook() : guardLook(), role);
      this.copPool.push(p);
    }
    p.reset();
    p.spawnAt(x, z);
    p.arm(weapon);
    p.runSpeed = role === 'elite' ? rand(5.6, 6.4) : rand(4.6, 5.6);
    p.setState('chase', 20);
    this.cops.push(p);
    return p;
  }

  despawnCop(p) {
    p.deactivate();
    p.weapon = null;
    p.gun = null;
    const i = this.cops.indexOf(p);
    if (i >= 0) this.cops.splice(i, 1);
  }

  // ------------------------------------------------------------------ events
  /** A loud or scary thing at pos: people within radius react. */
  alarm(pos, radius, kind = 'shots', source = null) {
    const r2 = radius * radius;
    for (const p of this.list) {
      if (!p.active || p.dead) continue;
      const d2 = (p.pos.x - pos.x) ** 2 + (p.pos.z - pos.z) ** 2;
      if (d2 > r2) continue;
      // farther people are less sure what they heard
      if (kind !== 'explosion' && d2 > r2 * 0.36 && Math.random() < 0.5) continue;
      p.panic(source?.pos && kind === 'shots' ? source.pos : pos, source, d2 < 64);
    }
  }

  /** Civilians who can see pos (line of sight to their eyes), up to `max`. */
  witnesses(pos, radius = 45, max = 3) {
    const out = [];
    const phys = this.game.physics;
    let rays = 0;
    for (const p of this.list) {
      if (!p.active || p.dead || p.ragdoll) continue;
      const dx = pos.x - p.pos.x, dz = pos.z - p.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      if (d > 6) {
        if (rays++ > 10) break;
        _v.set(p.pos.x, 1.6, p.pos.z);
        _f.set(dx, pos.y + 1.2 - 1.6, dz).normalize();
        const h = phys.ray(_v, _f, d - 0.8, { exclude: p.collider, filter: groups(0xffff, G.STATIC) });
        if (h) continue;
      }
      out.push(p);
      if (out.length >= max) break;
    }
    return out;
  }

  onDeath(p) {
    if (p.group) p.group.members--;
    p.group = null;
  }

  copHit(p, attacker) {
    if (attacker === this.game.player) {
      this.game.wanted?.crime?.('assaultCop', p.pos.clone(), attacker, p);
      if (p.state !== 'cover') p.setState('engage', 12);
      p.react = 0.2;
    }
  }

  // ------------------------------------------------------------------ ragdolls
  /** Turn any Character into a ragdoll (peds, the player, a rider thrown off a bike). */
  ragdollFromCharacter(char, velocity = null, opts = {}) {
    const r = new Ragdoll(this.game.physics, char, { velocity, ...opts });
    this.ragdolls.add(r);
    return r;
  }

  releaseRagdoll(r) {
    if (!r || !this.ragdolls.has(r)) return;
    this.ragdolls.delete(r);
    r.dispose();
    r.char.setRagdoll?.(false);
  }

  // ------------------------------------------------------------------ frame
  update(dt, game) {
    this.frame++;
    const c = this.center(this._c || (this._c = new THREE.Vector3()));
    // camera frustum for animation culling
    _pm.multiplyMatrices(game.camera.projectionMatrix, game.camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pm);
    // spatial hash for neighbour avoidance
    this.hash.clear();
    const all = this.cops.length ? this.list.concat(this.cops) : this.list;
    for (const p of all) {
      if (!p.active || p.dead) continue;
      const k = Math.floor(p.pos.x / CELL) * 73856 + Math.floor(p.pos.z / CELL);
      let b = this.hash.get(k);
      if (!b) this.hash.set(k, (b = []));
      b.push(p);
    }
    this.checkVehicles(game);
    this.aimedAt(game, dt);
    let recycled = 0;
    for (const p of all) {
      if (!p.active) {
        if (p.role === 'civ' && recycled < 2) { this.respawn(p); recycled++; }
        continue;
      }
      const d = Math.hypot(p.pos.x - c.x, p.pos.z - c.z);
      p.dist = d;
      // recycle far civilians (and bodies), at most two a frame
      if (p.role === 'civ' && (d > DESPAWN || (p.dead && p.t > p.dur && d > 25)) && recycled < 2) {
        this.respawn(p);
        recycled++;
        continue;
      }
      // LOD: think every frame near, every 2nd / 4th frame farther
      const every = d < NEAR ? 1 : d < MID ? 2 : 4;
      p.accum += dt;
      if ((this.frame + p.id) % every !== 0) continue;
      const pdt = Math.min(p.accum, 0.25);
      p.accum = 0;
      this.shadows(p, d < NEAR);
      this.step(p, pdt, game);
    }
  }

  shadows(p, on) {
    if (p.shadowOn === on) return;
    p.shadowOn = on;
    p.root.traverse((o) => { if (o.isMesh) o.castShadow = on; });
  }

  step(p, dt, game) {
    p.t += dt;
    if (p.dead) {
      // a pool of blood spreads under the body
      if (p.bleedT > 0) {
        p.bleedT -= dt;
        if (p.bleedT <= 0 && p.ragdoll) game.effects?.bloodPool(p.ragdoll.pos, rand(1.1, 1.7));
      }
      return;
    }
    if (p.ragdoll) {
      // knocked down: lie there, then get up
      p.down -= dt;
      if (p.down <= 0 && p.ragdoll.speed() < 0.5) p.getUp();
      return;
    }
    if (p.burning > 0) {
      p.burning -= dt;
      applyDamage(game, p, 9 * dt, { kind: 'fire', attacker: p.attacker, point: p.pos });
      if (p.dead) return;
      if (Math.random() < dt * 1.5) sfx(game, 'scream', p.pos, 0.8, rand(0.9, 1.3));
    }
    const neighbours = this.near(p);
    if (p.role === 'civ') this.think(p, dt, game);
    else copThink(p, dt, game, this);
    // dodge a car
    if (p.dodge > 0) {
      p.dodge -= dt;
      p.want.copy(p.dodgeV);
    }
    const seated = p.state === 'sit' && p.seat && Math.hypot(p.pos.x - p.seat.x, p.pos.z - p.seat.z) < 0.5;
    if (seated) {
      p.want.set(0, 0, 0);
      p.speed = 0;
      p.pos.set(p.seat.x, 0, p.seat.z);
      p.heading = p.seat.heading;
    } else if (p.state === 'chat' && p.group) {
      p.move(dt, neighbours);
      if (p.speed < 0.3) p.face(p.group.x, p.group.z, dt, 3);
    } else p.move(dt, neighbours);
    p.syncObj();
    // animate only if on screen (or close)
    _sphere.center.set(p.pos.x, 0.9, p.pos.z);
    if (p.dist < 12 || _frustum.intersectsSphere(_sphere)) {
      const aimPitch = p.aiming ? Math.atan2(1.2 - 1.45, Math.max(1, p.dist || 10)) : 0;
      p.char.animate(dt, { speed: p.speed, aiming: !!p.aiming, aimPitch, sitting: seated });
    }
  }

  near(p) {
    const out = this.neighbours;
    out.length = 0;
    const cx = Math.floor(p.pos.x / CELL), cz = Math.floor(p.pos.z / CELL);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const b = this.hash.get((cx + i) * 73856 + cz + j);
        if (b) for (const o of b) out.push(o);
      }
    // keep away from the player too
    const pl = this.game.player;
    if (!pl.vehicle && Math.abs(pl.pos.x - p.pos.x) < 2 && Math.abs(pl.pos.z - p.pos.z) < 2) out.push(pl);
    return out;
  }

  /** Everyday life and fear for civilians. */
  think(p, dt, game) {
    p.fear = Math.max(0, p.fear - dt * 0.04);
    // seeing a body
    if (!p.sawBody && (this.frame + p.id) % 30 === 0) {
      for (const o of this.list) {
        if (!o.dead || !o.active || o === p) continue;
        if (Math.abs(o.pos.x - p.pos.x) < 9 && Math.abs(o.pos.z - p.pos.z) < 9) {
          p.sawBody = true;
          if (Math.random() < 0.7) p.panic(o.pos, o.attacker, false);
          break;
        }
      }
    }
    switch (p.state) {
      case 'walk': {
        if (!p.edge) { this.joinGraph(p); break; }
        const { a, b } = p.edge;
        const ex = b.x - a.x, ez = b.z - a.z, L = Math.hypot(ex, ez) || 1;
        // keep to a lane beside the centreline (right of the direction of travel)
        const tx = b.x - (ez / L) * p.lane, tz = b.z + (ex / L) * p.lane;
        const left = p.seek(tx, tz, p.walkSpeed);
        if (left < 1.2) this.nextEdge(p);
        if (p.blocked > 2) { p.blocked = 0; this.nextEdge(p, true); }
        // now and then: stop for a bit, or go and sit down
        if (Math.random() < dt * 0.012) p.setState('idle', rand(3, 10));
        else if (Math.random() < dt * 0.01) {
          const seat = this.pickNear(this.seats, p.pos, 0, 25, (s) => s.taken === 0);
          if (seat) { seat.taken++; p.seat = seat; p.setState('sit', rand(25, 90)); }
        }
        break;
      }
      case 'idle':
        p.want.set(0, 0, 0);
        if (p.t > p.dur) { p.setState('walk', 0); if (!p.edge) this.joinGraph(p); }
        break;
      case 'sit': {
        if (!p.seat) { p.setState('walk'); break; }
        const d = p.seek(p.seat.x, p.seat.z, p.walkSpeed);
        if (d < 0.5) {
          if (p.t > 4 && !p.anim && Math.random() < 0.35) p.loop('sitTalk');
        }
        if (p.t > p.dur) { p.setState('walk'); this.joinGraph(p); }
        break;
      }
      case 'chat': {
        p.want.set(0, 0, 0);
        // take turns talking
        p.talkT = (p.talkT ?? rand(0, 5)) - dt;
        if (p.talkT <= 0) {
          p.talkT = rand(3, 9);
          if (p.anim) { p.char.stop?.(0.4); p.anim = null; } else p.loop(Math.random() < 0.85 ? 'talk' : 'wave');
        }
        if (p.t > p.dur) {
          if (p.group) p.group.members--;
          p.group = null;
          p.setState('walk');
          this.joinGraph(p);
        }
        break;
      }
      case 'flee': {
        const th = p.threat || p.pos;
        let ax = p.pos.x - th.x, az = p.pos.z - th.z;
        const l = Math.hypot(ax, az) || 1;
        ax /= l; az /= l;
        // blocked: veer
        if (p.blocked > 0.3) { p.veer = (p.veer || 0) + (Math.random() < 0.5 ? 1.2 : -1.2); p.blocked = 0; }
        const v = p.veer || 0, c = Math.cos(v), s = Math.sin(v);
        p.seek(p.pos.x + (ax * c - az * s) * 8, p.pos.z + (ax * s + az * c) * 8, p.burning > 0 ? p.runSpeed * 0.9 : p.runSpeed);
        if (p.t > p.dur && p.fear < 0.4) { p.veer = 0; p.setState('walk'); this.joinGraph(p); }
        break;
      }
      case 'cower':
        p.want.set(0, 0, 0);
        p.loop('cower');
        if (p.t > p.dur) p.setState(p.fear > 0.5 ? 'flee' : 'walk', rand(6, 10));
        break;
      case 'phone':
        p.want.set(0, 0, 0);
        p.loop('phone');
        if (p.threat) p.face(2 * p.pos.x - p.threat.x, 2 * p.pos.z - p.threat.z, dt, 3);
        if (p.t > p.dur) {
          p.reported = true;
          game.wanted?.report?.('witness', p.reportPos || p.pos, p.reportSource, p);
          p.setState('flee', rand(8, 12));
        }
        break;
      case 'fight': {
        const tg = p.target;
        const pl = game.player;
        const armed = tg === pl && game.weapons && game.weapons.def?.kind !== 'melee';
        if (!tg || tg.dead || p.t > p.dur || armed) { p.panic(tg?.pos || p.pos, tg, true); break; }
        const d = p.seek(tg.pos.x, tg.pos.z, d2run(p, tg));
        if (d < 1.1) {
          p.want.set(0, 0, 0);
          p.face(tg.pos.x, tg.pos.z, dt, 10);
          p.punchT = (p.punchT ?? 0.3) - dt;
          if (p.punchT <= 0) {
            p.punchT = rand(0.9, 1.4);
            p.char.play?.(Math.random() < 0.5 ? 'jab' : 'cross');
            setTimeout(() => {
              if (p.dead || !p.active) return;
              if (Math.hypot(tg.pos.x - p.pos.x, tg.pos.z - p.pos.z) < 1.4) {
                applyDamage(game, tg, rand(4, 8), { kind: 'melee', attacker: p, point: _v.set(tg.pos.x, tg.pos.y + 1.5, tg.pos.z).clone(), dir: fwdOf(p.heading, new THREE.Vector3()) });
                sfx(game, 'punch', tg.pos, 0.9);
              }
            }, 250);
          }
        }
        break;
      }
      default:
        p.setState('walk');
    }
  }

  /** Walk to the nearest node of the graph and carry on from there. */
  joinGraph(p) {
    const n = this.nav.nearest(p.pos.x, p.pos.z, 60, (x) => x.comp === this.mainComp() && x.links.length);
    if (!n) { p.setState('idle', 5); return; }
    const m = this.nav.nodes[pick(n.links)];
    p.edge = { a: m, b: n };
  }

  nextEdge(p, turnBack = false) {
    const { a, b } = p.edge;
    let opts = b.links.filter((id) => id !== a.id);
    if (!opts.length || turnBack) opts = b.links;
    // prefer going roughly straight on
    const ex = b.x - a.x, ez = b.z - a.z;
    let best = null, bs = -Infinity;
    for (const id of opts) {
      const n = this.nav.nodes[id];
      const dx = n.x - b.x, dz = n.z - b.z, l = Math.hypot(dx, dz) || 1, el = Math.hypot(ex, ez) || 1;
      const s = (dx * ex + dz * ez) / (l * el) + Math.random() * 1.6;
      if (s > bs) { bs = s; best = n; }
    }
    p.edge = turnBack ? { a: b, b: a } : { a: b, b: best || a };
  }

  /** People step out of the way of cars, and get hit by the ones that do not stop. */
  checkVehicles(game) {
    const vs = game.vehicles?.list;
    if (!vs || !vs.length) return;
    const phys = game.physics;
    for (const v of vs) {
      const body = v.body || v.chassis;
      if (!body?.linvel || v.dead || (v.heli && v.agl > 2)) continue;
      const lv = body.linvel();
      _vel.set(lv.x, lv.y, lv.z);
      const sp = _vel.length();
      if (sp < 2) continue;
      const t = body.translation();
      const driver = v === game.player.vehicle ? game.player : v.driver || null;
      const people = [];
      const cx = Math.floor(t.x / CELL), cz = Math.floor(t.z / CELL);
      for (let i = -3; i <= 3; i++)
        for (let j = -3; j <= 3; j++) {
          const b = this.hash.get((cx + i) * 73856 + cz + j);
          if (b) people.push(...b);
        }
      if (!driver?.def && !game.player.vehicle && !game.player.dead) people.push(game.player); // AI cars can hit the player
      for (const p of people) {
        const dx = p.pos.x - t.x, dz = p.pos.z - t.z;
        const d = Math.hypot(dx, dz);
        const ahead = (dx * _vel.x + dz * _vel.z) / sp; // m in front of the car
        // will it reach me in under ~1.2 s, and am I within a car's width of its path?
        const side = Math.abs(dx * _vel.z - dz * _vel.x) / sp;
        if (p.isPed && !p.ragdoll && !p.dead && ahead > 1 && ahead < sp * 1.2 + 3 && side < 1.6 && p.dodge <= 0 && Math.random() < 0.9) {
          // jump to the side away from the car's path
          const sgn = dx * _vel.z - dz * _vel.x > 0 ? 1 : -1;
          p.dodgeV = (p.dodgeV || new THREE.Vector3()).set((_vel.z / sp) * sgn * 4.5, 0, (-_vel.x / sp) * sgn * 4.5);
          p.dodge = 0.6;
          if (p.state !== 'flee' && Math.random() < 0.3) sfx(game, 'scream', p.pos, 0.5);
        }
        if (d > 4.5 || (p.isPed && (p.ragdoll || p.dead)) || (p.hitCool || 0) > performance.now()) continue;
        // precise test: the person's capsule against the vehicle's colliders
        let hit = false;
        phys.world.intersectionsWithShape({ x: p.pos.x, y: p.pos.y + 0.9, z: p.pos.z }, { x: 0, y: 0, z: 0, w: 1 }, this.capsule, (col) => {
          if (col.parent() === body || phys.colliderOwner.get(col.handle) === v) { hit = true; return false; }
          return true;
        }, undefined, groups(0xffff, G.VEHICLE));
        if (!hit) continue;
        p.hitCool = performance.now() + 800;
        const rel = sp; // the person's own speed is small next to a car's
        // pedestrian injury rises steeply with impact speed (Rosen & Sander 2009: fatality risk
        // ~8 % at 50 km/h... ~50 % near 65 km/h); damage ~ v^2 matches that shape
        const dmg = rel < 3 ? 0 : rel * rel * 1.15;
        const throwV = _vel.clone().multiplyScalar(rel < 6 ? 0.8 : 1.05);
        throwV.y += Math.min(4, rel * 0.25);
        if (p.isPed) {
          if (dmg <= 0) { p.vel.addScaledVector(_vel, 0.6); p.char.play?.('hit'); continue; }
          applyDamage(game, p, dmg, { kind: 'vehicle', attacker: driver, velocity: throwV, impulse: _vel.clone().multiplyScalar(0.4).setY(1.2), point: _v.set(p.pos.x, p.pos.y + 0.5, p.pos.z).clone() });
          if (!p.dead && !p.ragdoll) p.knockDown({ velocity: throwV, impulse: _vel.clone().multiplyScalar(0.3), point: _v.clone() });
        } else {
          applyDamage(game, p, dmg * 0.6, { kind: 'vehicle', attacker: driver, impulse: throwV, point: p.pos.clone() });
        }
        if (dmg > 0) sfx(game, 'body-hit', p.pos, Math.min(1, rel / 15));
        // the car loses the momentum it gave away (~75 kg)
        body.applyImpulse({ x: -_vel.x * 75 * 0.5, y: 0, z: -_vel.z * 75 * 0.5 }, true);
        if (driver === game.player && p.isPed) game.wanted?.crime?.(p.dead ? 'murder' : 'assault', p.pos.clone(), driver, p);
      }
    }
  }

  /** People the player points a gun at put their hands up or run. */
  aimedAt(game, dt) {
    const W = game.weapons;
    if (!W?.aiming || W.def?.kind === 'melee') return;
    this.aimT = (this.aimT || 0) - dt;
    if (this.aimT > 0) return;
    this.aimT = 0.25;
    const cam = game.camera;
    cam.getWorldDirection(_f);
    _v.copy(cam.position).addScaledVector(_f, game.cam.curDist + 0.3);
    const h = game.physics.ray(_v, _f, 40, { exclude: game.player.collider });
    if (h?.owner?.isPed && h.owner.role === 'civ' && !h.owner.dead) h.owner.panic(game.player.pos, game.player, true);
  }

  lateUpdate(dt) {
    for (const r of this.ragdolls) {
      if (!r.sleeping || r.t < 0.5) r.sync(dt);
      else r.t += dt;
      if (r.life > 0 && r.t > r.life) this.releaseRagdoll(r);
    }
  }
}

function d2run(p, tg) {
  return Math.hypot(tg.pos.x - p.pos.x, tg.pos.z - p.pos.z) > 3 ? p.runSpeed * 0.8 : 2;
}
