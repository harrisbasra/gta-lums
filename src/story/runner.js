// One story mission being played: runs its steps in order (src/story/script/*.js), owns the people,
// cars, props and markers it spawns, and decides pass and fail. Retry restarts from the last
// checkpoint: the setup steps before it (spawn, give, switch, hour) run again, scenes and objectives
// are skipped, and you are put back where you stood when you reached the checkpoint.
//
// Objectives (one key per step; `text` is the objective's wording): scene, call, sms, spawn, despawn, give, hour, wanted, switch,
// checkpoint, go, enter, take, kill, escape, follow, chase, hold, hack, deliver, survive, wreck,
// minigame, wait, fn.
import * as THREE from 'three';
import { SCENES } from './script/index.js';
import { Actor, StoryDriver, propMesh } from './actors.js';
import { Character } from '../player/character.js';
import { LOOKS } from './script/index.js';
import { inFrame } from './places.js';

// objectives first: a step may carry setup keys too (hold: {spawn}), the objective decides its type
const KEYS = ['scene', 'call', 'go', 'enter', 'take', 'kill', 'escape', 'follow', 'chase', 'hold', 'hack', 'deliver', 'survive', 'wreck', 'minigame', 'wait', 'fn', 'sms', 'checkpoint', 'switch', 'wanted', 'give', 'hour', 'despawn', 'spawn'];
const SETUP = new Set(['spawn', 'despawn', 'give', 'hour', 'switch']);
const TARGET = '#e0463c', DEST = '#ffd84a';
const fmt = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, Math.floor(s % 60))).padStart(2, '0')}`;

// ---------------------------------------------------------------- markers
const markerMat = (color) => new THREE.ShaderMaterial({
  uniforms: { color: { value: new THREE.Color(color) }, time: { value: 0 } },
  vertexShader: 'varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform vec3 color; uniform float time; varying float vY;
    void main(){ float a = (1.0 - vY) * (0.55 + 0.15 * sin(time * 3.0)); gl_FragColor = vec4(color * 1.6, a); }`,
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
});
const CYL = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0);
const RING = new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2);
export function makeMarker(color, radius = 1.4, height = 2.2) {
  const g = new THREE.Group();
  const mat = markerMat(color);
  const cyl = new THREE.Mesh(CYL, mat);
  cyl.scale.set(radius, height, radius);
  const ring = new THREE.Mesh(RING, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
  ring.scale.setScalar(radius);
  ring.position.y = 0.05;
  g.add(cyl, ring);
  g.userData.mat = mat;
  return g;
}
const ARROW = new THREE.ConeGeometry(0.45, 0.9, 4).rotateX(Math.PI);
export function makeArrow(color) { return new THREE.Mesh(ARROW, new THREE.MeshBasicMaterial({ color })); }

// ---------------------------------------------------------------- the run
export class Run {
  constructor(story, mission, { replay = false } = {}) {
    this.story = story;
    this.game = story.game;
    this.m = mission;
    this.replay = replay;
    this.refs = {};
    this.vehicles = [];
    this.props = [];
    this.markers = [];
    this.arrows = new Map();
    this.i = -1;
    this.cp = 0; // index of the last checkpoint step
    this.cpAt = null;
    this.state = null;
    this.status = '';
    this.done = false;
    this.objective = '';
  }

  get player() { return this.game.player; }
  here() { const p = this.game.player; return p.vehicle ? p.vehicle.pos : p.pos; }
  dist(a) { const h = this.here(); return Math.hypot(h.x - a.x, h.z - a.z); }
  at(spec) { return this.story.places.resolve(spec, [this.here().x, this.here().z]); }

  /** Begin (or retry from the checkpoint). */
  start(fromCheckpoint = false) {
    const S = this.story, g = this.game;
    this.failed = null;
    this.i = -1;
    const resume = fromCheckpoint && this.cp > 0;
    if (!resume) S.switchTo(this.m.char);
    if (Number.isFinite(this.m.hour)) g.atmosphere.set(this.m.hour);
    if (resume) {
      // replay the setup before the checkpoint, then stand where we stood
      for (let k = 0; k < this.cp; k++) {
        const st = this.m.steps[k];
        const key = KEYS.find((x) => x in st);
        if (SETUP.has(key)) this.runInstant(key, st);
      }
      this.i = this.cp;
      if (this.cpAt) {
        const p = g.player;
        if (p.vehicle) g.vehicles?.exit?.(p, true);
        p.place(this.cpAt.x, this.cpAt.z, this.cpAt.h, 0);
        g.cam.yaw = this.cpAt.h;
      }
      if (this.cpWeapons && g.weapons) g.weapons.inventory = JSON.parse(JSON.stringify(this.cpWeapons));
    }
    g.player.health = Math.max(g.player.health, 100);
    this.next();
  }

  next() {
    if (this.done) return;
    this.cleanupStep();
    this.i++;
    const st = this.m.steps[this.i];
    if (!st) return this.story.pass(this);
    const key = KEYS.find((k) => k in st);
    this.key = key;
    this.state = { t: 0 };
    if (SETUP.has(key) || key === 'sms' || key === 'wanted' || key === 'checkpoint' || key === 'fn') {
      this.runInstant(key, st);
      return this.next();
    }
    const h = this[`start_${key}`];
    if (h) h.call(this, st, this.state);
  }

  objectiveText(html) {
    this.objective = html;
    this.story.objective(html);
  }

  update(dt) {
    const g = this.game;
    if (this.done || !this.key) return;
    this.animateMarkers();
    if (g.state === 'cutscene' || g.state === 'paused' || g.state === 'switching') return;
    // actors think, mission cars drive (not under a cutscene: the director has the stage)
    for (const a of Object.values(this.refs)) if (a instanceof Actor) a.update(dt);
    for (const v of this.vehicles) v.ai?.update?.(dt);
    // global failure: dead, busted, someone you protect died
    if (g.player.dead || g.state === 'dead') return this.story.fail(this, g.wanted?.lastBusted ? 'Busted.' : 'You were wasted.', true);
    for (const a of Object.values(this.refs)) if (a instanceof Actor && a.spec.protect && a.dead) return this.story.fail(this, `${a.name || 'They'} died.`);
    const st = this.m.steps[this.i];
    const h = this[`update_${this.key}`];
    if (!h) return;
    this.state.t += dt;
    const r = h.call(this, dt, st, this.state);
    if (r === true) this.next();
    else if (typeof r === 'string' && r.startsWith('fail:')) this.story.fail(this, r.slice(5));
    this.story.status(this.status);
  }

  // ---------------------------------------------------------------- instant steps
  runInstant(key, st) {
    const g = this.game, S = this.story;
    switch (key) {
      case 'spawn': for (const s of st.spawn) this.spawn(s); break;
      case 'despawn': for (const r of st.despawn) this.despawn(r); break;
      case 'give': {
        const w = g.weapons;
        if (w) { w.give(st.give.weapon, st.give.ammo ?? null, true); w.select(st.give.weapon); }
        break;
      }
      case 'hour': g.atmosphere.set(st.hour); break;
      case 'wanted': g.wanted?.setLevel?.(st.wanted); break;
      case 'switch': S.switchTo(st.switch, st.at ? this.at(st.at) : null); break;
      case 'checkpoint': {
        this.cp = this.i;
        const p = g.player;
        const P = p.vehicle ? p.vehicle.pos : p.pos;
        this.cpAt = { x: P.x, z: P.z, h: p.vehicle ? p.vehicle.heading : p.heading };
        this.cpWeapons = g.weapons ? JSON.parse(JSON.stringify(g.weapons.inventory)) : null;
        break;
      }
      case 'sms': S.phone.text(st.sms.from, st.sms.body); break;
      case 'fn':
        if (st.fn === 'panic') { const a = this.refs[st.ref]; if (a) { a.brain = 'flee'; a.hostile = false; a.play(null); } }
        break;
      default: break;
    }
  }

  /** Spawn an actor, vehicle or prop from a spec. */
  spawn(s) {
    const g = this.game;
    const F = this.at(s.at || 'here');
    if (!F) return null;
    const ref = s.ref || `_${Math.random().toString(36).slice(2, 8)}`;
    this.despawn(ref);
    const h = (F.h || 0);
    if (s.car) {
      if (!g.vehicles) return null;
      const v = g.vehicles.spawn(s.car, { x: F.x, z: F.z, heading: h, color: s.color, owner: s.owner || (s.driver ? 'story' : undefined), mission: true, parked: !s.driver });
      if (!v) return null;
      v.storyRef = ref;
      v.storyName = s.name;
      if (s.hp && Number.isFinite(v.health)) { v.health *= s.hp; v.maxHealth = v.health; }
      if (s.driver) {
        try {
          const ch = new Character(LOOKS[s.driver] || LOOKS.goon);
          g.vehicles.seat(v, ch.root);
          ch.animate(0, { driving: true });
          v.aiChar = ch;
        } catch { /* rig not loaded */ }
        v.ai = new StoryDriver(this.story, v, { dest: s.route ? this.at(s.route) : null, speed: s.speed || 8, flee: !!s.flee, wait: s.wait || 0 });
      }
      v.blipColor = s.blip ? (typeof s.blip === 'string' ? s.blip : TARGET) : null;
      this.vehicles.push(v);
      this.refs[ref] = v;
      return v;
    }
    if (s.prop) {
      const m = propMesh(s.prop);
      m.scale.setScalar(2.2); // readable on the ground
      m.position.set(F.x, 0.08, F.z);
      g.scene.add(m);
      const mk = makeMarker(DEST, 0.7, 1.2);
      mk.position.set(F.x, 0, F.z);
      g.scene.add(mk);
      const prop = { isProp: true, ref, mesh: m, marker: mk, pos: new THREE.Vector3(F.x, 0, F.z), blip: s.blip };
      this.props.push(prop);
      this.refs[ref] = prop;
      return prop;
    }
    const a = new Actor(this.story, { ...s, ref });
    a.place(F.x, F.z, h + (s.at?.[3] ? 0 : 0), 0);
    if (s.anim) a.play(s.anim);
    a.blip = s.blip;
    this.refs[ref] = a;
    return a;
  }

  despawn(ref) {
    const o = this.refs[ref];
    if (!o) return;
    delete this.refs[ref];
    this.removeObj(o);
  }

  removeObj(o) {
    const g = this.game;
    if (o instanceof Actor) o.dispose();
    else if (o.isProp) { o.mesh.removeFromParent(); o.marker.removeFromParent(); this.props = this.props.filter((p) => p !== o); }
    else if (o.obj) {
      // a car: leave it if the player is in it, else take it away
      this.vehicles = this.vehicles.filter((v) => v !== o);
      if (o.ai instanceof StoryDriver) { o.ai = null; if (o.aiChar) { o.aiChar.root.removeFromParent(); o.aiChar = null; } }
      o.blipColor = null;
      if (g.player.vehicle !== o && !g.players.some((p) => p.vehicle === o)) g.vehicles?.remove?.(o);
    }
    const ar = this.arrows.get(o);
    if (ar) { ar.removeFromParent(); this.arrows.delete(o); }
  }

  addMarker(p, color = DEST, r = 1.6) {
    const mk = makeMarker(color, r);
    mk.position.set(p.x, p.y || 0, p.z);
    this.game.scene.add(mk);
    this.markers.push({ mesh: mk, x: p.x, z: p.z, color });
    return mk;
  }

  setWaypoint(p) { this.game.waypoint = p ? { x: p.x, z: p.z } : null; }

  /** A floating arrow over a car or person. */
  arrow(o, color = TARGET) {
    if (this.arrows.has(o)) return;
    const a = makeArrow(color);
    this.game.scene.add(a);
    this.arrows.set(o, a);
  }

  animateMarkers() {
    const t = performance.now() / 1000;
    for (const m of this.markers) m.mesh.userData.mat.uniforms.time.value = t;
    for (const p of this.props) p.marker.userData.mat.uniforms.time.value = t;
    for (const [o, a] of this.arrows) {
      const P = o.obj ? o.pos : o.pos;
      const show = !(o.dead) && this.game.player.vehicle !== o;
      a.visible = show;
      if (show) a.position.set(P.x, (P.y || 0) + (o.obj ? 2.8 : 2.5) + Math.sin(t * 4) * 0.12, P.z);
    }
  }

  cleanupStep() {
    for (const m of this.markers) m.mesh.removeFromParent();
    this.markers = [];
    for (const a of this.arrows.values()) a.removeFromParent();
    this.arrows.clear();
    this.status = '';
    this.story.status('');
  }

  /** Remove everything the mission spawned. keepCars: leave the cars (pass), take the people. */
  cleanup() {
    this.cleanupStep();
    for (const [ref, o] of Object.entries(this.refs)) { delete this.refs[ref]; this.removeObj(o); }
    for (const v of this.vehicles) this.removeObj(v);
    this.vehicles = [];
    for (const p of this.props) this.removeObj(p);
    this.props = [];
    this.game.waypoint = null;
  }

  /** Blips for the minimap and map while the mission runs. */
  blips() {
    const out = this.markers.map((m) => ({ x: m.x, z: m.z, kind: 'mission', color: m.color, letter: '★' }));
    for (const o of Object.values(this.refs)) {
      if (o instanceof Actor) { if (o.blip && !o.dead) out.push({ x: o.pos.x, z: o.pos.z, kind: 'mission', color: typeof o.blip === 'string' ? o.blip : TARGET, letter: '!' }); }
      else if (o.isProp) { if (o.blip) out.push({ x: o.pos.x, z: o.pos.z, kind: 'mission', color: DEST, letter: '★' }); }
      else if (o.obj && o.blipColor && !o.dead && this.game.player.vehicle !== o) out.push({ x: o.pos.x, z: o.pos.z, kind: 'mission', color: o.blipColor, letter: '!' });
    }
    return out;
  }

  hostiles() { return Object.values(this.refs).filter((a) => a instanceof Actor && a.hostile && !a.dead && a.kind === 'ped'); }

  // ---------------------------------------------------------------- objectives
  start_scene(st, s) {
    const sc = SCENES[st.scene];
    if (!sc) { s.done = true; return; }
    this.story.phone.stop();
    this.story.cutscene.play(sc).then((r) => {
      Object.assign(this.refs, r.kept);
      s.done = true;
    });
  }
  update_scene(dt, st, s) { return !!s.done; }

  start_call(st, s) {
    this.story.phone.call(st.call).then(() => { s.done = true; });
    if (st.wait === false) s.done = true;
  }
  update_call(dt, st, s) { return !!s.done; }

  start_go(st, s) {
    s.p = this.at(st.go);
    if (!s.p) { s.done = true; return; }
    this.addMarker(s.p, DEST, st.r ? Math.min(3, st.r * 0.6) : 1.6);
    this.setWaypoint(s.p);
    this.objectiveText(st.text);
    if (st.hint) setTimeout(() => this.game.notify?.(st.hint, 5000), 7500);
    s.left = st.timer || 0;
  }
  update_go(dt, st, s) {
    if (s.done) return true;
    if (st.timer) {
      s.left -= dt;
      this.status = `<span>Time</span><b class="${s.left < 15 ? 'warn' : ''}">${fmt(s.left)}</b>`;
      if (s.left <= 0) return 'fail:Out of time.';
    }
    if (st.car && !this.player.vehicle) return;
    if (this.dist(s.p) < (st.r || 3.5)) { this.setWaypoint(null); return true; }
  }

  start_enter(st) {
    const v = this.refs[st.enter];
    if (v) this.arrow(v, typeof v.blipColor === 'string' ? v.blipColor : TARGET);
    if (v) this.setWaypoint(v.pos);
    this.objectiveText(st.text);
  }
  update_enter(dt, st) {
    const v = this.refs[st.enter];
    if (!v) return true;
    if (v.dead) return 'fail:The car was wrecked.';
    if (this.player.vehicle === v) { this.setWaypoint(null); return true; }
  }

  start_take(st) {
    const p = this.refs[st.take];
    if (p) this.setWaypoint(p.pos);
    this.objectiveText(st.text);
  }
  update_take(dt, st) {
    const p = this.refs[st.take];
    if (!p) return true;
    p.mesh.rotation.y += dt * 1.5;
    if (this.dist(p.pos) < 1.8) {
      this.game.audio?.play?.('pickup', { volume: 0.8 });
      this.despawn(st.take);
      this.setWaypoint(null);
      return true;
    }
  }

  start_kill(st, s) {
    s.list = st.kill === 'hostile' ? null : st.kill;
    this.objectiveText(st.text);
    for (const a of this.targets(s)) this.arrow(a);
  }
  targets(s) {
    return s.list ? s.list.map((r) => this.refs[r]).filter((a) => a && !a.dead) : this.hostiles();
  }
  update_kill(dt, st, s) {
    const alive = this.targets(s);
    this.status = `<span>Left</span><b>${alive.length}</b>`;
    if (!alive.length) return true;
    if (st.orFlee) {
      const far = alive.every((a) => this.dist(a.pos) > st.orFlee);
      if (far) { s.farT = (s.farT || 0) + dt; if (s.farT > 1.5) return true; } else s.farT = 0;
    }
    if (st.lose) {
      const a = this.refs[st.lose.ref];
      if (a && !a.dead && this.dist(a.pos) > st.lose.m) return 'fail:They got away.';
    }
  }

  start_escape(st) { this.objectiveText(st.text); }
  update_escape() {
    const W = this.game.wanted;
    if (!W || W.level === 0) return true;
    this.status = `<span>Wanted</span><b>${'★'.repeat(W.level)}</b>`;
  }

  start_follow(st, s) {
    const v = this.refs[st.follow];
    if (v) this.arrow(v);
    this.objectiveText(st.text);
    s.far = 0; s.near = 0;
  }
  update_follow(dt, st, s) {
    const v = this.refs[st.follow];
    if (!v || v.dead) return 'fail:The car was wrecked.';
    const d = this.dist(v.pos);
    const near = st.near || 10, far = st.far || 80;
    s.far = d > far ? s.far + dt : Math.max(0, s.far - dt);
    s.near = d < near ? s.near + dt : Math.max(0, s.near - dt * 0.5);
    const k = Math.max(0, Math.min(1, (d - near) / (far - near)));
    this.status = `<span>Distance</span><i class="meter"><b style="width:${Math.round(100 - k * 100)}%;background:${d < near || d > far * 0.85 ? 'var(--red)' : '#c98a4a'}"></b></i>`;
    if (s.near > 4) return 'fail:You got too close. You were spotted.';
    if (s.far > (st.lose || 10)) return 'fail:You lost the car.';
    if (v.ai?.arrived && d < far) return true;
    if (!v.ai && !v.aiChar) return true; // driver thrown out: close enough
  }

  start_chase(st, s) {
    const a = this.refs[st.chase];
    if (a) { a.brain = 'flee'; a.hostile = false; this.arrow(a); }
    this.objectiveText(st.text);
    s.t = 0;
  }
  update_chase(dt, st) {
    const a = this.refs[st.chase];
    if (!a) return true;
    if (a.dead) return 'fail:He was supposed to talk, not die.';
    const d = this.dist(a.pos);
    this.status = `<span>Distance</span><b>${Math.round(d)} m</b>`;
    if (d < (st.catch || 2.4) && !this.player.vehicle) { a.brain = 'idle'; return true; }
    if (d < 3.5 && this.player.vehicle) { a.brain = 'idle'; return true; }
    if (d > (st.lose || 150)) return 'fail:He got away.';
  }

  start_hold(st, s) {
    s.p = this.at(st.hold);
    if (st.spawn) for (const sp of st.spawn) this.spawn(sp);
    this.setWaypoint(s.p);
    this.objectiveText(st.text);
    s.prog = 0;
  }
  update_hold(dt, st, s) {
    const d = this.dist(s.p);
    const ok = d < st.far && d > st.near;
    s.prog = Math.max(0, Math.min(st.time, s.prog + (ok ? dt : -dt * 0.3)));
    if (d <= st.near) { s.close = (s.close || 0) + dt; if (s.close > 1.5) return true; } // they spot you: the scene goes on
    this.status = `<span>Recording</span><i class="meter"><b style="width:${Math.round((100 * s.prog) / st.time)}%"></b></i><span>Range</span><b class="${ok ? '' : 'warn'}">${ok ? 'Good' : d <= st.near ? 'Too close' : 'Too far'}</b>`;
    if (s.prog >= st.time) return true;
    if (d > st.far * 4) return 'fail:You left the meeting.';
  }

  start_hack(st, s) {
    s.spots = st.hack.map((x) => this.at(x));
    s.k = 0;
    s.prog = 0;
    this.objectiveText(st.text);
    this.hackMarker(s);
  }
  hackMarker(s) {
    this.cleanupStepMarkers();
    const p = s.spots[s.k];
    if (p) { this.addMarker(p, DEST, 1.1); this.setWaypoint(p); }
  }
  cleanupStepMarkers() { for (const m of this.markers) m.mesh.removeFromParent(); this.markers = []; }
  update_hack(dt, st, s) {
    const p = s.spots[s.k];
    if (!p) return true;
    const on = this.dist(p) < 2.2 && !this.player.vehicle;
    s.prog = on ? s.prog + dt : Math.max(0, s.prog - dt * 0.5);
    this.status = `<span>Terminal ${s.k + 1}/${s.spots.length}</span><i class="meter"><b style="width:${Math.round((100 * s.prog) / st.time)}%"></b></i>`;
    if (s.prog >= st.time) {
      this.game.audio?.play?.('ui-select');
      this.game.hudApi?.feed?.(`Key fragment ${s.k + 1} of ${s.spots.length}`);
      s.k++;
      s.prog = 0;
      if (s.k >= s.spots.length) { this.setWaypoint(null); return true; }
      this.hackMarker(s);
    }
  }

  start_deliver(st, s) {
    s.spots = st.deliver.map((x) => ({ p: this.at(x), name: x, done: false }));
    s.left = st.timer || 0;
    s.n = 0;
    for (const sp of s.spots) if (sp.p) sp.mk = this.addMarker(sp.p, DEST, 1.6);
    this.objectiveText(st.text);
    this.nearestWaypoint(s);
  }
  nearestWaypoint(s) {
    let best = null, bd = Infinity;
    for (const sp of s.spots) if (!sp.done && sp.p) { const d = this.dist(sp.p); if (d < bd) { bd = d; best = sp; } }
    this.setWaypoint(best?.p || null);
  }
  update_deliver(dt, st, s) {
    if (st.timer) {
      s.left -= dt;
      if (s.left <= 0) return 'fail:Out of time. The buyers went to someone else.';
    }
    for (const sp of s.spots) {
      if (sp.done || !sp.p || this.dist(sp.p) > 4) continue;
      sp.done = true;
      s.n++;
      sp.mk?.removeFromParent();
      this.markers = this.markers.filter((m) => m.mesh !== sp.mk);
      this.game.audio?.play?.('pickup', { volume: 0.7 });
      this.game.hudApi?.feed?.(`Dropped at <b>${sp.name}</b>`);
      if (st.wantedAfter && s.n === st.wantedAfter && (this.game.wanted?.level || 0) < 1) this.game.wanted?.setLevel?.(1);
      this.nearestWaypoint(s);
    }
    this.status = `<span>Drops</span><b>${s.n}/${s.spots.length}</b>${st.timer ? `<span>Time</span><b class="${s.left < 20 ? 'warn' : ''}">${fmt(s.left)}</b>` : ''}`;
    if (s.n >= s.spots.length) { this.setWaypoint(null); return true; }
  }

  start_survive(st, s) {
    s.p = this.at(st.at || 'here');
    s.waves = (st.waves || []).map((w) => ({ ...w, done: false }));
    this.objectiveText(st.text);
  }
  update_survive(dt, st, s) {
    for (const w of s.waves) {
      if (w.done || s.t < w.t) continue;
      w.done = true;
      for (const sp of w.spawn) this.spawn({ ...sp, blip: true });
      this.game.hudApi?.feed?.('More of <b>Billa\'s men</b> are coming.');
    }
    const frac = Math.min(1, s.t / st.survive) * (st.stop || 1);
    this.status = `<span>${st.bar || 'Time'}</span><i class="bar2"><b style="width:${(frac * 100).toFixed(0)}%"></b></i><span>Left</span><b>${this.hostiles().length}</b>`;
    if (s.p && this.dist(s.p) > (st.r || 60) * 2.2) return 'fail:You abandoned the building.';
    if (s.t >= st.survive) return true;
  }

  start_wreck(st, s) {
    const v = this.refs[st.wreck];
    if (v) this.arrow(v);
    s.from = st.away ? this.at(st.away.from) : null;
    this.objectiveText(st.text);
  }
  update_wreck(dt, st, s) {
    const v = this.refs[st.wreck];
    if (!v) return true;
    const dead = v.dead || (Number.isFinite(v.health) && v.health <= 0);
    if (s.from && this.player.vehicle === v) {
      const d = Math.hypot(v.pos.x - s.from.x, v.pos.z - s.from.z);
      this.status = `<span>From the hostels</span><b class="${d < st.away.m ? 'warn' : ''}">${Math.round(d)} m</b>`;
    } else if (Number.isFinite(v.health) && v.maxHealth) this.status = `<span>Car</span><i class="meter"><b style="width:${Math.max(0, Math.round((100 * v.health) / v.maxHealth))}%"></b></i>`;
    if (dead) {
      if (s.from && Math.hypot(v.pos.x - s.from.x, v.pos.z - s.from.z) < st.away.m) return 'fail:Too close to the hostels. Everyone saw you.';
      return true;
    }
    if (st.lose && this.dist(v.pos) > st.lose) return 'fail:Dogar got away.';
  }

  start_minigame(st, s) {
    const M = this.game.minigames;
    this.objectiveText(st.text);
    if (M?.start) {
      Promise.resolve(M.start(st.minigame, st.opts || {})).then((r) => { s.result = r; s.done = true; }).catch(() => { s.done = true; });
    } else if (st.fallback?.wait) s.wait = st.fallback.wait;
    else s.done = true;
  }
  update_minigame(dt, st, s) {
    if (s.wait != null) return s.t >= s.wait;
    return !!s.done;
  }

  start_wait() {}
  update_wait(dt, st, s) { return s.t >= st.wait; }

  /** Where an offset in a place frame lands (used by scenes too). */
  point(spec, r, f) { const F = this.at(spec); return F ? inFrame(F, r, f) : null; }
}
