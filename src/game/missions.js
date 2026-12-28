// Missions: a small framework (start markers, objectives, timers, pass / fail with rewards) and
// three short side jobs around campus. Walk into a glowing marker to start one.
// The story (PAPER TRAIL, src/story/) is created here too and shares the update and the blips:
// game.story is the Story system (progress, cutscenes, phone calls, the story missions).
//   Chai Run          carry a chai from the Khoka to SDSB before the timer runs out, without spilling it
//   Parking Wars      steal a particular car from the hostel parking and deliver it to the Sports Complex
//   Exam Day Escape   get from M5 to the Library before 9:00 with campus security after you
import * as THREE from 'three';
import { flatToRing, closestOnSegment, ringCentroid } from '../core/geom.js';
import { posOf } from '../ui/mapdata.js';
import { Story } from '../story/story.js';

const GOLD = '#f0c25a', DEST = '#ffd84a', TARGET = '#e0463c';

// ------------------------------------------------------------------ marker meshes
const markerMat = (color) => new THREE.ShaderMaterial({
  uniforms: { color: { value: new THREE.Color(color) }, time: { value: 0 } },
  vertexShader: 'varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform vec3 color; uniform float time; varying float vY;
    void main(){ float a = (1.0 - vY) * (0.55 + 0.15 * sin(time * 3.0)); gl_FragColor = vec4(color * 1.6, a); }`,
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
});

function makeMarker(color, radius = 1.4, height = 2.2) {
  const g = new THREE.Group();
  const mat = markerMat(color);
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 40, 1, true), mat);
  cyl.position.y = height / 2;
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.85, radius, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  g.add(cyl, ring);
  g.userData.mat = mat;
  return g;
}
/** A floating down-pointing arrow (over the target car). */
function makeArrow(color) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.9, 4), new THREE.MeshBasicMaterial({ color }));
  m.rotation.x = Math.PI;
  return m;
}

/** A spot just outside a named building, on the side facing `from`. */
function doorstep(world, name, from) {
  const pl = world.places.find((p) => p.name.startsWith(name) && p.ring) || world.places.find((p) => p.name.includes(name));
  if (!pl) return null;
  if (!pl.ring) return { x: pl.c[0], z: pl.c[1], name: pl.name };
  let best = null;
  const r = pl.ring;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    const c = closestOnSegment(from[0], from[1], a[0], a[1], b[0], b[1]);
    if (!best || c.d < best.d) best = c;
  }
  const [cx, cz] = ringCentroid(r);
  const dx = best.x - cx, dz = best.z - cz, l = Math.hypot(dx, dz) || 1;
  // step out from the wall until clear of buildings
  for (let off = 3; off < 30; off += 1) {
    const x = best.x + (dx / l) * off, z = best.z + (dz / l) * off;
    if (!world.collision.resolve(x, z, 1).hit && !world.collision.inside(x, 1, z)) return { x, z, name: pl.name };
  }
  return { x: best.x + (dx / l) * 4, z: best.z + (dz / l) * 4, name: pl.name };
}

const placeC = (world, name) => {
  const p = world.places.find((q) => q.name.startsWith(name)) || world.places.find((q) => q.name.includes(name));
  return p ? { x: p.c[0], z: p.c[1] } : null;
};
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const here = (p) => (p.vehicle && posOf(p.vehicle)) || p.pos;
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, '0')}`;
const rs = (n) => `Rs. ${Math.round(n).toLocaleString('en-US')}`;

// ------------------------------------------------------------------ the missions

const CHAI_RUN = {
  id: 'chai', title: 'Chai Run', letter: 'C',
  blurb: 'The SDSB crowd wants a doodh patti from the Khoka. Hot, full, and fast.',
  setup(world) {
    const k = world.places.find((p) => /khoka/i.test(p.name));
    this.start = k ? { x: k.c[0] + 3, z: k.c[1] + 2 } : { x: -65, z: -142 };
    this.dest = doorstep(world, 'SDSB', [this.start.x, this.start.z]);
  },
  available() { return !!this.dest; },
  begin(M) {
    const d = dist2(this.start, this.dest);
    // a fair limit: straight-line distance x 1.15 for paths, at a mix of jogging and sprinting (~4.8 m/s)
    this.time = Math.max(60, Math.min(95, Math.round((d * 1.15) / 4.8 + 8)));
    this.chai = 100;
    this.wasGrounded = true;
    this.lastHealth = M.player.health;
    M.marker(this.dest, DEST);
    M.waypoint(this.dest);
    M.objective(`Take the chai to <b>SDSB</b>. Do not sprint or jump: it spills.`);
    // a small cup in the right hand (added beside whatever hold() puts there)
    const cup = new THREE.Group();
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.032, 0.08, 12), new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.6 }));
    const tea = new THREE.Mesh(new THREE.CircleGeometry(0.036, 12), new THREE.MeshStandardMaterial({ color: 0xb07a4a }));
    tea.rotation.x = -Math.PI / 2;
    tea.position.y = 0.035;
    cup.add(c, tea);
    cup.position.set(0, -0.04, 0.05);
    this.cup = cup;
    M.player.char.arms?.[1]?.hand?.add(cup);
    this.holder = M.player;
  },
  update(dt, M) {
    const p = M.player;
    if (p !== this.holder) return 'fail:You left the chai behind.';
    this.time -= dt;
    if (p.vehicle) this.chai -= 3 * dt; // it sloshes in a car
    else {
      if (p.speed > 5.5 && p.grounded) this.chai -= 3.2 * dt; // sprinting
      if (!p.grounded && this.wasGrounded && p.vel.y > 0) this.chai -= 18; // a jump
      this.wasGrounded = p.grounded;
    }
    if (p.health < this.lastHealth - 1) this.chai -= 15;
    this.lastHealth = p.health;
    this.chai = Math.max(0, this.chai);
    M.status(`<span>Time</span><b class="${this.time < 10 ? 'warn' : ''}">${fmtTime(this.time)}</b><span>Chai</span><i class="meter"><b style="width:${this.chai}%"></b></i>`);
    if (this.chai <= 20) return 'fail:You spilled the chai.';
    if (this.time <= 0) return 'fail:The chai went cold.';
    if (dist2(here(p), this.dest) < 3.5) {
      this.reward = 400 + Math.round(this.chai * 6);
      this.sub = `${Math.round(this.chai)}% chai delivered`;
      return 'pass';
    }
  },
  cleanup() { this.cup?.removeFromParent(); },
};

const PARKING_WARS = {
  id: 'parking', title: 'Parking Wars', letter: 'P',
  blurb: 'Someone parked across three spots at the hostels. Take their car to the Sports Complex. Gently.',
  setup(world) {
    // the biggest parking lot on campus
    let best = null;
    for (const a of world.data.areas) {
      if (a.kind !== 'parking' || !a.campus) continue;
      const ring = flatToRing(a.outer);
      let area = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
      area = Math.abs(area / 2);
      if (!best || area > best.area) best = { area, ring };
    }
    const c = best ? ringCentroid(best.ring) : [215, -85];
    this.lot = { x: c[0], z: c[1] };
    this.start = { x: c[0] - 6, z: c[1] + 6 };
    this.dest = doorstep(world, 'Sports Complex', c);
  },
  available(game) { return !!game.vehicles && !!this.dest; },
  begin(M) {
    const game = M.game, V = game.vehicles;
    this.car = null;
    // spawn a car in the lot if the vehicles system can; otherwise use the nearest parked one
    try { this.car = V.spawn?.({ x: this.lot.x, z: this.lot.z, heading: 0, kind: 'car', mission: true }) || null; } catch { this.car = null; }
    if (!this.car && V.list?.length) {
      let bd = 200;
      for (const v of V.list) {
        const p = posOf(v);
        if (!p || v.dead || v.heli || v === game.player.vehicle) continue;
        const d = dist2(p, this.lot);
        if (d < bd) { bd = d; this.car = v; }
      }
    }
    if (!this.car) return 'fail:No car to steal right now. Try again later.';
    this.stage = 0;
    this.arrow = makeArrow(TARGET);
    M.scene.add(this.arrow);
    M.objective(`Steal the <b style="color:${TARGET}">${this.car.name || this.car.def?.name || 'marked car'}</b> from the parking.`);
    this.startHealth = this.car.health ?? 100;
  },
  update(dt, M) {
    const car = this.car, p = M.player;
    const cp = posOf(car);
    if (!cp || car.dead || car.destroyed || (car.health != null && car.health <= 0)) return 'fail:The car is wrecked.';
    this.arrow.position.set(cp.x, (cp.y || 0) + 2.6 + Math.sin(performance.now() / 250) * 0.15, cp.z);
    this.arrow.visible = p.vehicle !== car;
    if (this.stage === 0 && p.vehicle === car) {
      this.stage = 1;
      M.marker(this.dest, DEST, 3);
      M.waypoint(this.dest);
      M.objective('Deliver the car to the <b>Sports Complex</b>. Every scratch comes out of your fee.');
    } else if (this.stage === 1 && p.vehicle !== car) {
      M.objective(`Get back in the <b style="color:${TARGET}">car</b>.`);
      this.stage = 2;
    } else if (this.stage === 2 && p.vehicle === car) {
      this.stage = 1;
      M.objective('Deliver the car to the <b>Sports Complex</b>.');
    }
    const hp = car.health != null ? Math.round((100 * car.health) / (this.startHealth || 100)) : null;
    M.status(hp != null ? `<span>Car</span><i class="meter"><b style="width:${hp}%"></b></i>` : '');
    if (this.stage === 1 && dist2(cp, this.dest) < 6 && Math.abs(car.speed || 0) < 3) {
      const dmg = hp != null ? 100 - hp : 0;
      this.reward = Math.max(300, 1800 - dmg * 15);
      this.sub = dmg > 1 ? `${dmg}% damage deducted` : 'Not a scratch';
      return 'pass';
    }
  },
  blips() {
    const cp = this.car && posOf(this.car);
    return cp && this.stage !== 1 ? [{ x: cp.x, z: cp.z, kind: 'mission', color: TARGET, letter: '!' }] : [];
  },
  cleanup() { this.arrow?.removeFromParent(); this.arrow = null; },
};

const EXAM_ESCAPE = {
  id: 'exam', title: 'Exam Day Escape', letter: 'E',
  blurb: 'The midterm is in the Library at 9:00. Security wants a word about last night. Run.',
  setup(world) {
    const m5 = placeC(world, 'M5') || { x: 160, z: -54 };
    this.start = doorstep(world, 'M5', [m5.x - 40, m5.z]) || m5;
    this.dest = doorstep(world, 'Library', [this.start.x, this.start.z]);
  },
  available() { return !!this.dest; },
  begin(M) {
    const game = M.game;
    this.hourBefore = game.atmosphere.hour;
    game.atmosphere.set(8 + 40 / 60);
    // 20 game minutes over a real time that is tight but fair: path length at ~5 m/s plus slack
    const real = Math.max(50, (dist2(this.start, this.dest) * 1.2) / 5 + 15);
    this.rate = 20 / 60 / real; // game hours per real second
    this.clockT = 0;
    game.wanted?.setLevel?.(2);
    M.marker(this.dest, DEST, 3);
    M.waypoint(this.dest);
    M.objective('Get to the <b>Library</b> before <b>9:00</b>. Campus security is after you.');
  },
  update(dt, M) {
    const game = M.game, p = M.player;
    // run the clock (re-light the sky a few times a second, not every frame)
    this.pending = (this.pending || 0) + dt * this.rate;
    this.clockT += dt;
    if (this.clockT > 0.25) {
      game.atmosphere.set(game.atmosphere.hour + this.pending);
      this.pending = 0;
      this.clockT = 0;
    }
    const h = game.atmosphere.hour + this.pending;
    const left = Math.max(0, (9 - h) * 60); // game minutes
    M.status(`<span>Exam in</span><b class="${left < 4 ? 'warn' : ''}">${Math.ceil(left)} min</b>`);
    if (h >= 9) return 'fail:You missed the exam.';
    if (dist2(here(p), this.dest) < 4) {
      this.reward = 1500 + Math.round(left * 60);
      this.sub = `${Math.ceil(left)} minutes to spare`;
      return 'pass';
    }
  },
  cleanup(M) { M.game.wanted?.setLevel?.(0); },
};

// ------------------------------------------------------------------ framework

export default class Missions {
  constructor(game) {
    this.game = game;
    this.list = [CHAI_RUN, PARKING_WARS, EXAM_ESCAPE];
    this.active = null;
    this.objective = '';
    this.passedCount = 0;
    this.passed = new Set();
    this.cooldown = 0;
    this.extra = []; // markers of the active mission
    this.story = new Story(game);
    game.story = this.story;
  }

  async init(game) {
    for (const m of this.list) {
      m.setup(game.world);
      m.startMarker = makeMarker(GOLD);
      m.startMarker.position.set(m.start.x, 0, m.start.z);
      game.scene.add(m.startMarker);
    }
    this.box = document.createElement('div');
    this.box.className = 'mission-hud';
    this.box.style.display = 'none';
    document.getElementById('hud').appendChild(this.box);
    // helpers the missions use
    const self = this;
    this.M = {
      game,
      scene: game.scene,
      get player() { return game.player; },
      marker: (p, color, r = 1.6) => {
        const mk = makeMarker(color, r);
        mk.position.set(p.x, 0, p.z);
        game.scene.add(mk);
        self.extra.push({ mesh: mk, x: p.x, z: p.z, color });
      },
      waypoint: (p) => { game.waypoint = { x: p.x, z: p.z }; },
      objective: (html) => {
        self.objective = html;
        game.notify?.(html, 7000);
      },
      status: (html) => {
        if (self.statusHtml === html) return;
        self.statusHtml = html;
        self.box.innerHTML = `<div class="mt">${self.active?.title || ''}</div><div class="ms">${html}</div>`;
      },
    };
    await this.story.init(game);
  }

  /** Blips for the minimap and the map. */
  blips() {
    const story = this.story?.blips() || [];
    if (this.story?.run) return story;
    if (this.active) {
      const out = this.extra.map((e) => ({ x: e.x, z: e.z, kind: 'mission', color: e.color, letter: '★' }));
      return out.concat(this.active.blips?.() || []);
    }
    return this.list.filter((m) => m.available(this.game)).map((m) => ({ x: m.start.x, z: m.start.z, kind: 'mission', color: GOLD, letter: m.letter, label: m.title })).concat(story);
  }

  update(dt, game) {
    const t = performance.now() / 1000;
    this.story?.update(dt, game);
    const storyBusy = !!this.story?.run;
    for (const m of this.list) {
      const on = !this.active && !storyBusy && m.available(game);
      m.startMarker.visible = on;
      if (on) m.startMarker.userData.mat.uniforms.time.value = t;
    }
    for (const e of this.extra) e.mesh.userData.mat.uniforms.time.value = t;
    this.cooldown -= dt;
    if (game.state === 'title') return;

    if (!this.active) {
      if (storyBusy || game.state !== 'play' || game.player.dead || this.cooldown > 0) return;
      const p = game.player.pos;
      for (const m of this.list) {
        if (!m.available(game)) continue;
        const d = Math.hypot(p.x - m.start.x, p.z - m.start.z);
        if (d < 1.8 && !game.player.vehicle) {
          if (!m.armed) continue; // must step out of the marker before it re-triggers
          this.begin(m);
          return;
        }
        if (d > 4) m.armed = true;
      }
      return;
    }
    if (game.state === 'switching' || game.state === 'paused') return;
    // dying or getting busted ends the mission quietly (the WASTED / BUSTED banner says enough)
    if (game.player.dead || game.state === 'dead') return this.fail('', true);
    const r = this.active.update(dt, this.M);
    if (r === 'pass') this.pass();
    else if (typeof r === 'string' && r.startsWith('fail')) this.fail(r.slice(5));
  }

  begin(m) {
    const game = this.game;
    this.active = m;
    m.armed = false;
    this.statusHtml = null;
    this.box.style.display = '';
    game.hudApi?.banner(m.title, m.blurb, 'intro', 3200);
    game.audio?.play('ui-select');
    const r = m.begin(this.M);
    if (typeof r === 'string' && r.startsWith('fail')) this.fail(r.slice(5));
  }

  end() {
    const m = this.active;
    m?.cleanup?.(this.M);
    for (const e of this.extra) e.mesh.removeFromParent();
    this.extra = [];
    this.active = null;
    this.objective = '';
    this.box.style.display = 'none';
    this.cooldown = 3;
    if (this.game.waypoint && m?.dest && this.game.waypoint.x === m.dest.x) this.game.waypoint = null;
  }

  pass() {
    const game = this.game, m = this.active;
    const reward = m.reward || 500;
    game.cash += reward;
    this.passedCount++;
    this.passed.add(m.id);
    game.hudApi?.banner('MISSION PASSED', `${m.title} · ${rs(reward)}${m.sub ? ` · ${m.sub}` : ''}`, 'passed');
    this.end();
  }

  fail(reason, quiet = false) {
    const game = this.game, m = this.active;
    if (quiet) game.hudApi?.feed(`Mission failed: ${m?.title}`);
    else game.hudApi?.banner('MISSION FAILED', reason || m?.title || '', 'failed', 3500);
    this.end();
  }
}
