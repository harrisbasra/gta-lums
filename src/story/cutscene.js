// The cutscene director. A scene (src/story/script/*.js) is a place, a cast and a list of lines; the
// director places the cast, then for every line plays the voice, shows the subtitle, makes the speaker
// talk, runs the line's actions (walks, clips, props, shots fired) and frames a shot. Shots are
// computed from where the actors stand, so a scene works wherever its place resolves to:
//   wide            establishing, from out in front of the place
//   aerial          high establishing move over the place
//   close:A         medium close-up of A, a little off-axis towards whoever A talks to
//   push:A          a slow push in on A
//   ots:A>B         over A's shoulder, looking at B
//   two:A,B         a side-on two-shot
//   low:A           low angle on A (menace)
//   far:A           long lens from a distance (surveillance), handheld
// Lines without a shot get one automatically (close-ups of the speaker, cutting to over-the-shoulder
// now and then). handheld: 1 | 2 adds camera shake. Hold Space (or Enter / A) to skip.
//
// While it runs: game.state = 'cutscene', game.cinematic drives the camera, the HUD hides itself,
// the world keeps running (traffic, people), and the voice system ducks the rest of the sound.
import * as THREE from 'three';
import { fadeTo } from '../ui/startup.js';
import { inFrame } from './places.js';
import { Actor } from './actors.js';

const D2R = Math.PI / 180;
const ease = (u) => u * u * (3 - 2 * u);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const noop = () => {};
const SKIP_HOLD = 0.9; // s

export class Cutscene {
  constructor(story) {
    this.story = story;
    this.game = story.game;
    this.active = null;
  }

  get running() { return !!this.active; }

  /** Play a scene. Resolves { skipped, kept: {ref: Actor} } when it ends. */
  play(scene) {
    const g = this.game, S = this.story;
    if (this.active) this.finish(true, true);
    const F = S.places.resolve(scene.at) || S.places.resolve('here');
    // an interior scene: go inside without the interiors system's own fade (we are already under one)
    if (F.interior && g.interiors && g.interiors.current !== F.interior) g.interiors.enter?.(F.interior, scene.at?.spot, { fade: false });
    if (Number.isFinite(scene.hour)) g.atmosphere.set(scene.hour);
    const unlocked = S.playerUnlocked();
    // cast
    const cast = {};
    const order = [];
    for (const [key, e] of Object.entries(scene.cast || {})) {
      if (e.if === 'player' && !unlocked) continue;
      const a = this.spawn(key, e, F);
      if (!a) continue;
      cast[key] = a;
      order.push(key);
    }
    for (const [key, e] of Object.entries(scene.cast || {})) if (typeof e.face === 'string' && cast[key] && cast[e.face]) cast[key].faceTowards(cast[e.face].pos.x, cast[e.face].pos.z);
    for (const k of order) cast[k].sync();
    const lines = scene.lines.filter((l) => !(l.if === 'player' && !unlocked));
    S.voice.preload(lines.filter((l) => l.id).map((l) => l.id));
    // hand the camera to the director
    this.prevState = g.state === 'cutscene' ? 'play' : g.state;
    g.state = 'cutscene';
    this.fov0 = g.camera.fov;
    const run = (this.active = { scene, F, cast, order, lines, i: -1, t: 0, dur: 0, shot: null, skipHold: 0, kept: {}, prevSpeaker: null, n: 0 });
    g.cinematic = (dt) => this.frame(dt);
    S.ui.letterbox(true);
    S.voice.hold(true);
    // the controlled character puts the gun away for the scene
    this.heldWeapon = g.player.char.item;
    for (const k of order) if (cast[k].kind === 'player' && !scene.cast[k].hold) cast[k].char.hold(null);
    this.next(run);
    fadeTo(0, scene.opening ? 1200 : 500);
    return new Promise((resolve) => { run.resolve = resolve; });
  }

  spawn(key, e, F) {
    const S = this.story;
    const p = inFrame(F, e.at?.[0] || 0, e.at?.[1] || 0);
    let a;
    if (e.who) {
      a = new Actor(S, { who: e.who });
      if (!a.player || a.player.def.locked) return null;
      a.player.idle = noop; // the director animates them (Player.prototype.idle comes back after)
    } else a = new Actor(S, { ...e, look: e.look, brain: 'scene' });
    a.sceneKey = key;
    const pt = F.interior ? p : S.places.clear(p, 0.35);
    a.place(pt.x, pt.z, F.h + (typeof e.face === 'number' ? e.face : 0) * D2R, F.y || 0);
    if (e.anim) a.play(e.anim);
    if (e.hold) a.hold(e.hold);
    a.fixed = !!e.anim || e.fixed;
    return a;
  }

  // ---------------------------------------------------------------- lines
  next(run) {
    const S = this.story;
    const prev = run.lines[run.i];
    if (prev?.who) run.cast[prev.who]?.talk(false);
    run.voiceH?.stop();
    run.voiceH = null;
    run.i++;
    run.t = 0;
    run.t0 = performance.now();
    if (run.i >= run.lines.length) return this.finish(false);
    const L = run.lines[run.i];
    if (L.enter) for (const [k, e] of Object.entries(L.enter)) {
      const a = this.spawn(k, e, run.F);
      if (!a) continue;
      run.cast[k] = a;
      run.order.push(k);
      if (e.walk) a.walk(e.walk.map(([r, f]) => inFrame(run.F, r, f)), false);
    }
    if (L.caption) {
      run.dur = L.wait || 3;
      S.ui.caption(L.caption, !!L.big);
      S.ui.subtitle(null);
    } else {
      if (run.lines[run.i - 1]?.caption) S.ui.caption('');
      const dur = S.voice.duration(L.id, L.text);
      run.dur = dur + (L.wait ?? 0.35);
      S.ui.subtitle(L.who, L.text);
      run.voiceH = S.voice.play(L.id);
      const sp = run.cast[L.who];
      if (sp) {
        sp.talk(true, run.voiceH.a || null);
        if (L.mood) sp.char.expression?.(L.mood);
        // everyone else looks at the speaker; the speaker at whoever they talk to
        for (const k of run.order) {
          const a = run.cast[k];
          if (a === sp) { const lk = this.listener(run, k, L.to); a.char.lookAt?.(lk ? run.cast[lk].char.head || run.cast[lk].root : null); }
          else a.char.lookAt?.(sp.char.head || sp.root);
        }
      }
    }
    if (L.act) run.acts = Object.entries(L.act).map(([ref, act]) => ({ ref, act, at: act.delay || 0, done: false }));
    else run.acts = [];
    if (L.sfx) this.game.audio?.play?.(L.sfx, { volume: 1 });
    if (L.shake) this.game.cam.shake = Math.max(this.game.cam.shake || 0, L.shake);
    this.frameShot(run, L);
  }

  runAct(run, ref, act) {
    const a = run.cast[ref];
    if (!a) return;
    const F = run.F;
    if (act.walk) a.walk(act.walk.map(([r, f]) => inFrame(F, r, f)), false);
    if (act.run) a.walk(act.run.map(([r, f]) => inFrame(F, r, f)), true);
    if (act.anim) { a.play(act.anim); a.fixed = true; }
    if (act.hold !== undefined) a.hold(act.hold);
    if (act.face !== undefined) {
      if (typeof act.face === 'number') a.heading = F.h + act.face * D2R;
      else if (run.cast[act.face]) a.faceTowards(run.cast[act.face].pos.x, run.cast[act.face].pos.z);
      a.sync();
    }
    if (act.shoot) {
      const t = run.cast[act.shoot];
      const g = this.game;
      const m = a.char.item?.userData?.muzzle ? a.char.item.userData.muzzle.getWorldPosition(new THREE.Vector3()) : a.pos.clone().setY(1.4);
      const dir = t ? t.pos.clone().setY(1.2).sub(m).normalize() : new THREE.Vector3(0, 0, -1);
      g.effects?.muzzleFlash?.(m, dir, 1);
      g.audio?.play?.('pistol', { pos: m, volume: 1 });
      a.aimPose = true;
    }
    if (act.die) {
      if (a.kind === 'ped') {
        a.ped.die({ kind: 'bullet', impulse: new THREE.Vector3(Math.sin(a.heading), 0.1, Math.cos(a.heading)).multiplyScalar(1.5), point: a.pos.clone().setY(1.3) });
      } else a.char.play?.('die');
    }
  }

  /** Where the camera goes for this line. */
  frameShot(run, L) {
    const cast = run.cast;
    let spec = L.shot;
    const speaker = L.who && cast[L.who] ? L.who : null;
    if (!spec) {
      if (run.n === 0) spec = 'wide';
      else if (!speaker) spec = null; // a voice off screen (phone): hold the shot
      else if (run.prevSpeaker === speaker && run.shot) spec = null;
      else {
        const listener = this.listener(run, speaker, L.to);
        spec = listener && run.n % 3 === 2 ? `ots:${listener}>${speaker}` : `close:${speaker}`;
      }
    }
    run.prevSpeaker = speaker || run.prevSpeaker;
    if (!spec) { if (run.shot) run.shot.t1 += run.dur; return; }
    const shot = this.shot(run, spec, speaker, L);
    if (!shot) { if (run.shot) run.shot.t1 += run.dur; return; }
    shot.t0 = 0;
    shot.t1 = run.dur;
    shot.handheld = L.handheld || (spec.startsWith('far') ? 1 : 0);
    run.shot = shot;
    run.shotT = 0;
    run.shot0 = performance.now();
    run.n++;
    this.game.camera.fov = shot.fov || 40;
    this.game.camera.updateProjectionMatrix();
  }

  listener(run, speaker, to) {
    if (to && run.cast[to]) return to;
    const a = run.cast[speaker];
    let best = null, bd = Infinity;
    for (const k of run.order) {
      if (k === speaker) continue;
      const b = run.cast[k];
      const d = a ? a.pos.distanceTo(b.pos) : 0;
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }

  head(a, out = new THREE.Vector3()) {
    const h = (a.char?.look?.height || 1.72) * 0.93;
    return out.set(a.pos.x, a.pos.y + h, a.pos.z);
  }

  /** A shot: { from: [p0, p1], look: [l0, l1], fov }. */
  shot(run, spec, speaker, L) {
    const [type, arg] = spec.split(':');
    const cast = run.cast, F = run.F;
    const centre = new THREE.Vector3();
    const list = run.order.map((k) => cast[k]).filter(Boolean);
    if (list.length) { for (const a of list) centre.add(a.pos); centre.divideScalar(list.length); } else centre.set(F.x, F.y || 0, F.z);
    const fr = (r, u, f, base = centre) => { const p = inFrame({ x: base.x, z: base.z, h: F.h }, r, f); return new THREE.Vector3(p.x, (base.y || 0) + u, p.z); };
    const fwd = (a) => new THREE.Vector3(-Math.sin(a.heading), 0, -Math.cos(a.heading));
    const right = (a) => new THREE.Vector3(Math.cos(a.heading), 0, -Math.sin(a.heading));
    const look = centre.clone().setY(centre.y + 1.25);
    // indoors there is no room for wide moves: a corner-of-the-room shot instead
    if ((type === 'wide' || type === 'aerial') && F.interior) return this.safe({ from: [fr(1.6, 1.25, 2.6), fr(1.2, 1.15, 2.1)], look: [look, look.clone()], fov: 58 }, look);
    if (type === 'wide') return this.safe({ from: [fr(5.5, 3.0, 9.5), fr(4.2, 2.6, 7.6)], look: [look, look.clone()], fov: 48 }, centre);
    if (type === 'aerial') return this.safe({ from: [fr(-70, 48, 80), fr(-38, 26, 44)], look: [centre.clone(), centre.clone().setY(2)], fov: 55 }, centre);
    if (type === 'close' || type === 'push' || type === 'low') {
      const a = cast[arg] || cast[speaker];
      if (!a) return null;
      const lk = this.listener(run, arg, L.to);
      const b = lk ? cast[lk] : null;
      const f = fwd(a), r = right(a);
      let side = 1;
      if (b) side = Math.sign(_a.subVectors(b.pos, a.pos).dot(r)) || 1;
      const H = this.head(a);
      if (type === 'low') {
        const p0 = a.pos.clone().addScaledVector(f, 2.1).addScaledVector(r, 0.5 * side).setY(a.pos.y + 0.55);
        return this.safe({ from: [p0, p0.clone().addScaledVector(f, -0.35)], look: [H.clone().setY(H.y + 0.15), H.clone().setY(H.y + 0.1)], fov: 44 }, H);
      }
      const d0 = type === 'push' ? 2.4 : 1.5, d1 = type === 'push' ? 1.05 : 1.25;
      const p0 = H.clone().addScaledVector(f, d0).addScaledVector(r, 0.42 * side).setY(H.y + 0.04);
      const p1 = H.clone().addScaledVector(f, d1).addScaledVector(r, 0.36 * side).setY(H.y + 0.02);
      return this.safe({ from: [p0, p1], look: [H.clone().setY(H.y - 0.06), H.clone().setY(H.y - 0.05)], fov: 36 }, H);
    }
    if (type === 'ots') {
      const [an, bn] = arg.split('>');
      const a = cast[an], b = cast[bn];
      if (!a || !b) return null;
      const Ha = this.head(a), Hb = this.head(b, new THREE.Vector3());
      const dir = _b.subVectors(Hb, Ha).setY(0).normalize();
      const r = new THREE.Vector3(-dir.z, 0, dir.x);
      const p0 = Ha.clone().addScaledVector(dir, -0.95).addScaledVector(r, 0.45).setY(Ha.y + 0.12);
      return this.safe({ from: [p0, p0.clone().addScaledVector(dir, 0.15)], look: [Hb.clone(), Hb.clone()], fov: 38 }, Ha);
    }
    if (type === 'two') {
      const [an, bn] = arg.split(',');
      const a = cast[an], b = cast[bn];
      if (!a || !b) return null;
      const M = _c.addVectors(a.pos, b.pos).multiplyScalar(0.5).clone();
      const dir = _d.subVectors(b.pos, a.pos).setY(0);
      const dd = Math.max(1, dir.length());
      dir.normalize();
      let perp = new THREE.Vector3(-dir.z, 0, dir.x);
      const out = new THREE.Vector3(-Math.sin(F.h), 0, -Math.cos(F.h));
      if (perp.dot(out) < 0) perp.negate();
      const dist = Math.max(2.8, dd * 1.4);
      const p0 = M.clone().addScaledVector(perp, dist).setY(M.y + 1.5);
      const lk = M.clone().setY(M.y + 1.35);
      return this.safe({ from: [p0, p0.clone().addScaledVector(perp, -0.4).addScaledVector(dir, 0.25)], look: [lk, lk.clone()], fov: 40 }, lk);
    }
    if (type === 'far') {
      const a = cast[arg] || cast[speaker];
      const H = a ? this.head(a) : look;
      const p0 = fr(-13, 1.9, 19, H.clone().setY(H.y - 1.6));
      return this.safe({ from: [p0, p0.clone().add(new THREE.Vector3(0.6, 0, 0))], look: [H.clone(), H.clone()], fov: 24 }, H);
    }
    return null;
  }

  /**
   * Keep a camera move out of walls and from behind things: a point inside a building is mirrored to
   * the other side of the subject (or lifted); then a ray from the subject to each camera point pulls
   * the camera in front of anything solid in between (awnings, shelves, trees). One ray per shot.
   */
  safe(shot, target) {
    const W = this.game.world;
    const bad = (p) => W.collision.inside(p.x, p.y, p.z);
    for (let k = 0; k < 2; k++) {
      const p = shot.from[k];
      if (bad(p)) {
        const m = _a.copy(p).sub(target);
        const alt = target.clone().add(new THREE.Vector3(-m.x, m.y, -m.z));
        if (!bad(alt)) p.copy(alt);
        else for (let y = p.y; y < p.y + 30; y += 2) { p.y = y; if (!bad(p)) break; }
      }
      const d = this.occluded(target, p);
      if (d != null) {
        const dir = _b.subVectors(p, target);
        const L = dir.length();
        if (d > 0.9) p.copy(target).addScaledVector(dir.normalize(), Math.max(0.6, d - 0.3));
        else {
          // right against something: swing round to the other side of the subject
          const alt = target.clone().add(new THREE.Vector3(-dir.x, dir.y, -dir.z));
          const d2 = this.occluded(target, alt);
          p.copy(d2 == null ? alt : target.clone().addScaledVector(_b.subVectors(alt, target).normalize(), Math.max(0.6, Math.min(L, d2 - 0.3))));
        }
      }
    }
    return shot;
  }

  /** Distance from a to the first solid thing on the way to b (not people, glass or effects), or null. */
  occluded(a, b) {
    const ray = (this.ray ||= new THREE.Raycaster());
    const dir = _c.subVectors(b, a);
    const L = dir.length();
    if (L < 0.2) return null;
    ray.camera = this.game.camera; // sprites need it
    ray.set(a, dir.divideScalar(L));
    ray.near = 0.35;
    ray.far = L;
    const run = this.active;
    const skip = new Set(run ? run.order.map((k) => run.cast[k].root) : []);
    const hits = ray.intersectObjects(this.game.scene.children, true);
    for (const h of hits) {
      const o = h.object;
      if (!o.visible || o.isSprite || o.isPoints || o.isLine || o.isSkinnedMesh) continue;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (m && (m.transparent || m.blending === THREE.AdditiveBlending || m.depthWrite === false)) continue;
      let q = o, mine = false;
      while (q) { if (skip.has(q) || q.userData?.player || q.userData?.vehicle) { mine = true; break; } q = q.parent; }
      if (mine) continue;
      return h.distance;
    }
    return null;
  }

  // ---------------------------------------------------------------- per frame
  frame(dt) {
    const run = this.active;
    if (!run) return;
    const g = this.game, S = this.story;
    // line time runs on the wall clock, so voice and subtitles stay in step even at a low frame rate
    run.t = (performance.now() - (run.t0 || performance.now())) / 1000;
    // skip: hold Space / Enter / gamepad A
    const holding = g.input.is('jump') || g.input.down?.has?.('Enter') || g.input.down?.has?.('Space');
    run.skipHold = holding ? run.skipHold + dt : Math.max(0, run.skipHold - dt * 2);
    S.ui.skip(run.skipHold / SKIP_HOLD, run.n > 0);
    if (run.skipHold >= SKIP_HOLD) return this.finish(true);
    // actions due on this line
    for (const x of run.acts) if (!x.done && run.t >= x.at) { x.done = true; this.runAct(run, x.ref, x.act); }
    // people: walk, clips, listeners turn to the speaker
    const L = run.lines[run.i];
    const sp = L?.who && run.cast[L.who];
    for (const k of run.order) {
      const a = run.cast[k];
      if (!a.path && !a.fixed && sp) {
        if (a === sp) {
          const lk = this.listener(run, k, L.to);
          if (lk) a.faceTowards(run.cast[lk].pos.x, run.cast[lk].pos.z, dt, 2.5);
        } else a.faceTowards(sp.pos.x, sp.pos.z, dt, 2.5);
      }
      a.animateScene(dt);
    }
    // camera
    const shot = run.shot;
    if (shot) {
      run.shotT = (performance.now() - run.shot0) / 1000;
      const u = ease(Math.min(1, run.shotT / Math.max(0.5, shot.t1)));
      const cam = g.camera;
      cam.position.lerpVectors(shot.from[0], shot.from[1], u);
      _a.lerpVectors(shot.look[0], shot.look[1], u);
      if (shot.handheld) {
        const T = performance.now() / 1000, k = shot.handheld * 0.022;
        _a.x += Math.sin(T * 1.7) * k + Math.sin(T * 4.3) * k * 0.4;
        _a.y += Math.sin(T * 2.3 + 1) * k * 0.7;
        cam.position.y += Math.sin(T * 1.3 + 2) * k * 0.5;
      }
      if (g.cam.shake > 0) {
        _a.x += (Math.random() - 0.5) * g.cam.shake * 0.15;
        _a.y += (Math.random() - 0.5) * g.cam.shake * 0.15;
        g.cam.shake = Math.max(0, g.cam.shake - dt * 2);
      }
      cam.lookAt(_a);
    }
    if (run.t >= run.dur) this.next(run);
  }

  /** End the scene (skipped: jump every action to its end). */
  async finish(skipped, instant = false) {
    const run = this.active;
    if (!run || run.ending) return;
    run.ending = true;
    const g = this.game, S = this.story;
    run.voiceH?.stop();
    S.voice.stopAll();
    S.ui.subtitle(null);
    if (!instant) await fadeTo(1, skipped ? 300 : 450);
    if (skipped) {
      // the rest of the scene's actions happen off screen: walkers arrive, the doomed die
      for (let i = Math.max(0, run.i); i < run.lines.length; i++) {
        const L = run.lines[i];
        if (L.enter) for (const [k, e] of Object.entries(L.enter)) {
          if (run.cast[k]) continue;
          const a = this.spawn(k, e, run.F);
          if (a) { run.cast[k] = a; run.order.push(k); if (e.walk) a.walk(e.walk.map(([r, f]) => inFrame(run.F, r, f))); }
        }
        if (!L.act) continue;
        for (const [ref, act] of Object.entries(L.act)) {
          if (i === run.i && run.acts.find((x) => x.ref === ref && x.done)) continue;
          this.runAct(run, ref, { ...act, shoot: null });
        }
      }
    }
    for (const k of run.order) {
      const a = run.cast[k];
      if (a.path?.length) { const last = a.path[a.path.length - 1]; a.place(last.x, last.z, a.heading); a.path = null; }
    }
    // keep what the mission needs; everyone else leaves
    const keepRefs = new Set(Object.entries(run.scene.cast || {}).filter(([, e]) => e.keep).map(([k, e]) => e.ref || k));
    for (const k of run.order) {
      const a = run.cast[k];
      a.talk(false);
      a.char.lookAt?.(null);
      a.char.expression?.('neutral');
      if (a.kind === 'player') {
        delete a.player.idle;
        if (a.anim || a.talking) a.char.stop?.(0.2);
        a.char.hold(null);
        a.aimPose = false;
        continue;
      }
      const ref = run.scene.cast?.[k]?.ref || k;
      if (keepRefs.has(ref) && !a.dead) {
        a.brain = run.scene.cast[k].brain || 'idle';
        a.hostile = a.brain === 'attack' || a.brain === 'guard';
        a.name = run.scene.cast[k].name || a.name;
        a.blip = run.scene.cast[k].blip;
        a.ref = ref;
        a.fixed = false;
        if (a.anim) { a.char.stop?.(0.2); a.anim = null; }
        run.kept[ref] = a;
      } else if (a.dead && a.kind === 'ped') {
        run.kept[`_body_${k}`] = a; // leave bodies where they fell (cleaned with the mission)
      } else a.dispose();
    }
    // interior scenes hand back outdoors (missions go on outside) unless the scene says stay
    if (run.F.interior && !run.scene.stay && g.interiors?.current) g.interiors.exit?.({ fade: false });
    g.weapons?.attachModel?.(true);
    this.active = null;
    g.camera.fov = this.fov0;
    g.camera.updateProjectionMatrix();
    S.ui.letterbox(false);
    S.voice.hold(false);
    g.cinematic = null;
    g.state = this.prevState === 'title' ? 'play' : (this.prevState || 'play');
    if (g.state !== 'play' && g.state !== 'dead') g.state = 'play';
    const p = g.player;
    g.cam.yaw = p.vehicle ? p.vehicle.heading : p.heading;
    g.cam.pitch = -0.16;
    if (!instant) fadeTo(0, 500);
    run.resolve?.({ skipped, kept: run.kept });
  }
}
