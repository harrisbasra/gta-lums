// Cricket at the LUMS cricket ground: Nets (face a bowler), Bowling (bowl an over at an AI batsman)
// and a quick Match (bowl, then chase, or just chase a set target) with a full field, running
// between the wickets, boundaries against the real rope, umpire calls, commentary and TV replays.
//
// Frame: the pitch frame of cricket-phys.js (origin mid-strip, ball travels +z towards the striker
// at the south end, +x is the off side of a right-handed batsman). The strip on the LUMS ground
// runs north-south (src/world/ground.js), so the frame is the world translated, not rotated.
import * as THREE from 'three';
import { Ball, insideFlat } from './ballphys.js';
import { HALF, POP, STUMP_H, STUMP_HALF, WIDE, H, PITCH, GRASS, KINDS, makeDelivery, launch, exitSpeed, wouldHitStumps, lengthName } from './cricket-phys.js';
import { cricketBat, cricketBall, stumpSet, creases, boundaryRope, sightScreens, ringMarker, arrowMarker } from './models.js';
import { Actor, whitesLook } from './actors.js';
import { disposeTree, Overlay, Sfx, Voice, CamRig, Recorder, rnd, pick, clamp, turn } from './common.js';

const D2R = Math.PI / 180;
const GRASS_Y = 0.05, CLAY_Y = 0.09;
const SWING_T = 0.16; // s from pressing to the bat arriving (a drive's downswing takes ~0.15-0.2 s)
// timing windows (s) of a good batsman around the ideal contact moment: middled, good, ok, edge
const WINDOWS = [0.028, 0.055, 0.09, 0.13];
const RUN_SPEED = 6.6; // m/s between the wickets (a quick single: 17.7 m in ~3.2 s with the turn)
const FIELD_RUN = 6.8;
const THROW_V = 27; // m/s, a club fielder's flat throw (elite outfielders reach 35+)

// a standard field for a right-hander (local x, z): name, x, z
const FIELD = [
  ['keeper', 0.4, HALF + 13], ['slip', 2.4, HALF + 13.6], ['point', 23, HALF - 1], ['cover', 21, HALF - 15],
  ['mid-off', 11, -6], ['mid-on', -11, -6], ['midwicket', -22, HALF - 13], ['square leg', -25, HALF + 2],
  ['fine leg', -27, HALF + 40], ['long-on', -20, -46],
];
const SPIN_FIELD = { keeper: [0.3, HALF + 1.4], slip: [1.2, HALF + 2.6], 'fine leg': [-24, HALF + 30] };

// commentary, some in Urdu as the LUMS crowd would have it
const LINES = {
  four: ['Kya shot hai! Races away for FOUR.', 'Chauka! Beautifully timed through the gap.', 'Shandaar! Nobody is stopping that, four runs.', 'Cracking shot, the outfield does the rest. FOUR.'],
  six: ['Chakka! Way over the rope!', 'Bohat aala! That has gone all the way, SIX!', 'Huge! Out towards the Sports Complex, six runs.', 'Kya maara hai! Into the trees for SIX.'],
  dot: ['Well bowled, no run.', 'Solid in defence.', 'Dot ball. Pressure building.', 'Straight to the fielder.'],
  beaten: ['Beaten! Just past the outside edge.', 'Ooh, played and missed!', 'Kya ball hai! Beat the bat completely.'],
  leave: ['Left alone outside off.', 'Shoulders arms, good judgement.'],
  one: ['Ek run, they rotate the strike.', 'Pushed into the gap for a single.', 'Quick single taken.'],
  two: ['Do run, good running between the wickets.', 'They come back for the second.'],
  three: ['Teen run! Great running.'],
  bowled: ['Bowled him! Timber!', 'Clean bowled! Kya ball thi!', 'Through the gate, stumps everywhere!'],
  caught: ['Caught! Gone!', 'In the air... and taken! Shabash!', 'Straight down his throat. OUT!'],
  behind: ['Edged and taken behind! Shabash keeper!', 'Nicked off! The keeper makes no mistake.'],
  lbw: ['Plumb! The finger goes up, LBW.', 'Trapped in front! Out LBW.'],
  notout: ['Big appeal... not out. Missing leg.', 'Appeal turned down, the umpire shakes his head.'],
  runout: ['Run out! Terrible mix-up.', 'Direct hit! He is short of his ground!'],
  dropped: ['Dropped! A big let-off.', 'Put down! That should have been taken.'],
  wide: ['Wide ball, the umpire stretches his arms.', 'Wide down the leg side.'],
  noball: ['No ball! Overstepped. Free run.'],
  edge: ['Thick edge, runs down to third man.', 'Off the edge, safely past slip.'],
};

const KEYS = {
  bat: '<kbd>A</kbd><kbd>D</kbd> or mouse aim · <kbd>W</kbd> front foot · <kbd>S</kbd> back foot · <kbd>Shift</kbd> loft<br><kbd>Space</kbd> / click play the shot · <kbd>E</kbd> defend · <kbd>R</kbd> run · <kbd>V</kbd> camera · <kbd>Esc</kbd> pause',
  bowl: '<kbd>Q</kbd><kbd>E</kbd> delivery · <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / mouse move the target<br><kbd>Space</kbd> run up, then <kbd>Space</kbd> again in the green to release · <kbd>Esc</kbd> pause',
  watch: '<kbd>Space</kbd> skip replay · <kbd>Esc</kbd> pause',
};

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _d = new THREE.Vector3();

export default class Cricket {
  constructor(sys, opts = {}) {
    this.sys = sys;
    this.game = sys.game;
    this.opts = opts;
    this.mode = opts.mode || 'nets';
    this.time = 0;
    this.waiters = [];
    this.aim = 0.35; // shot direction (rad, + towards the off side)
    this.camMode = 'tv';
    this.balls = []; // this over: 'W', '4', '6', '1', '.', 'wd'
    this.log = { maxBall: 0, maxExit: 0, deliveries: [] };
  }

  // ------------------------------------------------------------------ setup
  async build() {
    const g = this.game;
    const area = g.world.data.areas.find((a) => a.kind === 'pitch' && /cricket/.test(a.sport));
    const flat = area.outer;
    let cx = 0, cz = 0, n = flat.length / 2;
    for (let i = 0; i < flat.length; i += 2) { cx += flat[i]; cz += flat[i + 1]; }
    cx /= n; cz /= n;
    this.origin = new THREE.Vector3(cx, 0, cz);
    // the rope 3 m inside the edge of the ground, in local coordinates
    const ring = [], ringW = [];
    for (let i = 0; i < flat.length; i += 2) {
      const dx = flat[i] - cx, dz = flat[i + 1] - cz, d = Math.hypot(dx, dz);
      const k = (d - 3) / d;
      ring.push(dx * k, dz * k);
      ringW.push([cx + dx * k, cz + dz * k]);
    }
    this.rope = ring;
    this.ropeR = ring.reduce((m, v, i) => (i % 2 ? m : Math.max(m, Math.hypot(v, ring[i + 1]))), 0);
    const root = (this.root = new THREE.Group());
    root.name = 'cricket';
    g.scene.add(root);
    const at = new THREE.Group();
    at.position.copy(this.origin);
    root.add(at);
    this.local = at;
    at.add(creases(HALF, CLAY_Y + 0.006));
    this.stumps = [stumpSet(), stumpSet()];
    this.stumps[0].group.position.set(0, CLAY_Y, HALF); // striker's end
    this.stumps[1].group.position.set(0, CLAY_Y, -HALF);
    for (const s of this.stumps) { at.add(s.group); s.home = s.stumps.map((m) => ({ p: m.position.clone(), r: m.rotation.clone() })).concat(s.bails.map((m) => ({ p: m.position.clone(), r: m.rotation.clone() }))); }
    root.add(boundaryRope(ringW));
    at.add(sightScreens(HALF));
    this.ballMesh = cricketBall(this.mode !== 'nets');
    this.ballMesh.visible = false;
    at.add(this.ballMesh);
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.05, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.35, depthWrite: false }));
    at.add(this.shadow);
    this.target = ringMarker(0xf0c25a, 0.28);
    this.target.visible = false;
    at.add(this.target);
    this.arrow = arrowMarker(0xffffff, 5);
    this.arrow.visible = false;
    at.add(this.arrow);
    this.ball = new Ball('cricket');
    this.probe = new Ball('cricket');

    // people
    const P = g.player;
    this.me = new Actor(this.origin, { char: P.char, obj: P.obj }, g.scene);
    this.actors = [this.me];
    const make = (look) => { const a = new Actor(this.origin, look, g.scene); this.actors.push(a); return a; };
    this.umpire = make({ ...whitesLook('home'), shirt: '#f4f4f4', pants: '#1f2330', cap: true, capColor: '#f4f4f4', hairCut: 'buzzed' });
    this.umpire2 = this.mode === 'nets' ? null : make({ ...whitesLook('home'), shirt: '#f4f4f4', pants: '#1f2330', cap: true, capColor: '#f4f4f4' });
    // the batting side and the fielding side
    const full = this.mode !== 'nets';
    this.fielders = [];
    for (const [name, x, z] of full ? FIELD : FIELD.slice(0, 1)) {
      const f = make(whitesLook('away'));
      f.role = name; f.home = { x, z }; f.maxSpeed = FIELD_RUN * rnd(0.92, 1.05);
      this.fielders.push(f);
    }
    this.keeper = this.fielders[0];
    this.bowlerAI = make(whitesLook('away'));
    this.batAI = full ? [make(whitesLook('home')), make(whitesLook('home'))] : [];
    this.partner = full ? make(whitesLook('home')) : null;
    this.bats = [cricketBat(), cricketBat()];
    this.heldBall = cricketBall(this.mode !== 'nets');
    // clip timing: the overhand throw's release frame (about 45 % in, measured on Library 2's clip)
    const th = P.char.actions.throw?.getClip?.().duration || 1.4;
    this.throwRelease = th * 0.42;
    this.rec = new Recorder(this.actors, 6, 50);
    this.ui = new Overlay('Cricket');
    this.sfx = new Sfx(g);
    this.voice = new Voice(g);
    this.rig = new CamRig(g.camera);
    this.rig.cut(this.L(0, 4.5, -HALF - 30), this.L(0, 1, HALF), 18);
    this.pressed = { swing: false, defend: false };
    this.onMouse = (e) => { this.mouseX = (e.clientX / innerWidth) * 2 - 1; this.mouseY = (e.clientY / innerHeight) * 2 - 1; this.mouseMoved = true; };
    this.onDown = (e) => { if (e.button === 0) this.clicked = true; };
    addEventListener('mousemove', this.onMouse);
    addEventListener('mousedown', this.onDown);
    this.sfx.bed(full);
  }

  /** Local pitch point to a world Vector3 (reused per call site via out). */
  L(x, y, z, out = new THREE.Vector3()) { return out.set(this.origin.x + x, this.origin.y + y, this.origin.z + z); }

  dispose() {
    if (this.disposed || !this.ui) return;
    this.disposed = true;
    const g = this.game;
    removeEventListener('mousemove', this.onMouse);
    removeEventListener('mousedown', this.onDown);
    this.sfx.bed(false);
    this.voice.stop();
    for (const a of this.actors) a.dispose(g.scene);
    g.player.char.hold(null);
    g.scene.remove(this.root);
    disposeTree(this.root);
    for (const m of [...this.bats, this.heldBall]) disposeTree(m);
    this.ui.dispose();
    this.rig.restore();
  }

  // ------------------------------------------------------------------ tiny scheduler (game time)
  sleep(s) { return new Promise((r) => this.waiters.push({ t: this.time + s, r })); }
  until(pred, timeout = 60) { return new Promise((r) => this.waiters.push({ pred, t: this.time + timeout, r })); }
  tick() {
    for (let i = this.waiters.length - 1; i >= 0; i--) {
      const w = this.waiters[i];
      if ((w.pred && w.pred()) || this.time >= w.t) { this.waiters.splice(i, 1); w.r(); }
    }
  }

  // ------------------------------------------------------------------ flow
  async run() {
    await this.build();
    const o = this.opts;
    let result;
    if (this.mode === 'nets') result = await this.nets(o.overs || 2);
    else if (this.mode === 'bowling') result = await this.bowlingSpell(o.overs || 1);
    else result = await this.match(o.overs || 2, o.target, o.wickets || 5);
    // ball-tracking numbers for the curious (and the tests): speeds, bounce, swing, timing
    result.physics = { maxBallKmh: Math.round(this.log.maxBall * 3.6), maxExitKmh: Math.round(this.log.maxExit * 3.6), deliveries: this.log.deliveries };
    result.summary = result.mode === 'bowling' ? `Figures ${result.wickets}/${result.runs}` : `${result.runs}/${result.wickets}${result.target ? ` chasing ${result.target}` : ''}`;
    this.dispose();
    return result;
  }

  /** Nets: face a bowler for some overs, keeper only; runs judged by where the shot would go. */
  async nets(overs) {
    const S = this.newInnings('me', overs, 99);
    S.nets = true;
    this.ui.say('<b>Nets.</b> Face two overs from the club opener. Watch the seam, time it late.');
    this.voice.say('Welcome to the nets at the LUMS cricket ground.', { force: true });
    await this.playInnings(S);
    const res = { mode: 'nets', runs: S.runs, wickets: S.wkts, balls: S.balls, sixes: S.sixes, fours: S.fours, won: S.runs >= 12, prize: S.runs * 15 };
    await this.endCard(`${S.runs}/${S.wkts}`, `Nets · ${S.balls} balls · ${S.fours} fours, ${S.sixes} sixes`);
    return res;
  }

  /** Bowling: you bowl at an AI batsman with your fielders out. */
  async bowlingSpell(overs) {
    const S = this.newInnings('ai', overs, 10);
    this.ui.say('<b>Bowling.</b> Pick the delivery, put the marker on a length, hit the green on release.');
    await this.playInnings(S);
    const res = { mode: 'bowling', runs: S.runs, wickets: S.wkts, balls: S.balls, won: S.wkts > 0 || S.runs <= overs * 6, prize: S.wkts * 400 + Math.max(0, overs * 9 - S.runs) * 20 };
    await this.endCard(`${S.wkts}/${S.runs}`, `Your figures · ${Math.floor(S.balls / 6)}.${S.balls % 6} overs`);
    return res;
  }

  /** Quick match. With a target you chase straight away; otherwise you bowl first, then chase. */
  async match(overs, target, wickets) {
    let first = null;
    if (!target) {
      this.ui.say(`<b>Quick match.</b> ${overs} overs a side, ${wickets} wickets. You bowl first.`);
      this.voice.say('LUMS versus the visitors. Two overs a side. Let us play!', { force: true });
      first = this.newInnings('ai', overs, wickets);
      await this.playInnings(first);
      target = first.runs + 1;
      this.ui.call('INNINGS BREAK', `Target ${target} from ${overs * 6} balls`, '#f0c25a', 3200);
      this.voice.say(`The visitors finish on ${first.runs}. LUMS need ${target} to win.`, { force: true });
      await this.sleep(3.4);
    } else this.ui.say(`<b>The chase.</b> ${target} needed from ${overs * 6} balls.`);
    const S = this.newInnings('me', overs, wickets);
    S.target = target;
    await this.playInnings(S);
    const won = S.runs >= target;
    const margin = won ? `by ${wickets - S.wkts} wicket${wickets - S.wkts === 1 ? '' : 's'}` : `by ${target - 1 - S.runs} run${target - 1 - S.runs === 1 ? '' : 's'}`;
    if (won) { this.sfx.play('roar'); this.voice.say('LUMS ki jeet! What a chase!', { force: true }); } else this.voice.say('The visitors hold their nerve. Hard luck LUMS.', { force: true });
    await this.endCard(won ? 'LUMS WIN' : 'LUMS LOSE', `${S.runs}/${S.wkts} chasing ${target} · ${won ? 'won' : 'lost'} ${margin}`, won ? '#f0c25a' : '#e0463c');
    return { mode: 'match', runs: S.runs, wickets: S.wkts, balls: S.balls, sixes: S.sixes, fours: S.fours, target, won, oppRuns: first?.runs, wicketsTaken: first?.wkts || 0, prize: won ? 2000 + S.runs * 10 : S.runs * 10 };
  }

  newInnings(batting, overs, wickets) {
    return { batting, overs, maxW: wickets, runs: 0, wkts: 0, balls: 0, extras: 0, fours: 0, sixes: 0, target: null, striker: 0, nets: false, over: [], overNo: -1 };
  }

  async endCard(title, sub, color = '#f0c25a') {
    this.ui.call(title, sub, color, 4200);
    this.ui.help('');
    this.ui.meter(false);
    await this.sleep(4.4);
  }

  // ------------------------------------------------------------------ innings
  async playInnings(S) {
    this.S = S;
    const meBat = S.batting === 'me';
    this.setupSides(S);
    this.board();
    this.ui.help(meBat ? KEYS.bat : KEYS.bowl);
    while (S.balls < S.overs * 6 && S.wkts < S.maxW && !(S.target && S.runs >= S.target)) {
      if (this.quit) break;
      const overNo = Math.floor(S.balls / 6);
      if (overNo !== S.overNo) {
        S.overNo = overNo;
        S.over = [];
        this.overBowler = this.pickBowler(S);
        if (S.balls) { this.swapStrike(S); this.ui.say(`<b>End of the over.</b> ${S.runs}/${S.wkts}.`); }
      }
      await this.delivery(S);
      this.board();
      await this.sleep(0.8);
    }
    this.board();
  }

  pickBowler(S) {
    const over = Math.floor(S.balls / 6);
    // nets and the chase: a quick opener, then a spinner
    return over % 2 === 0 || S.nets ? { type: 'pace', name: 'the club opener' } : { type: 'spin', name: 'the club off-spinner' };
  }

  setupSides(S) {
    const meBat = S.batting === 'me';
    const full = this.mode !== 'nets';
    // striker and non-striker
    if (meBat) this.batters = full ? [this.me, this.partner] : [this.me];
    else this.batters = this.batAI;
    this.bowler = meBat ? this.bowlerAI : this.me;
    // the idle team members stand off the field
    if (full) {
      for (const a of meBat ? this.batAI : [this.partner]) a.place(-45 + Math.random() * 3, -10 + Math.random() * 6, -Math.PI / 2);
      if (!meBat) this.bowlerAI.place(-44, -14, -Math.PI / 2);
    }
    this.me.char.hold(null);
    for (const f of this.fielders) f.char.hold(null);
    this.placeField(S);
  }

  /** Everyone back to their places for the next ball. */
  placeField(S, walk = false) {
    const spin = this.overBowler?.type === 'spin';
    for (const f of this.fielders) {
      const h = (spin && SPIN_FIELD[f.role]) || [f.home.x, f.home.z];
      const face = Math.atan2(-(0 - h[0]), -(HALF - h[1]));
      if (walk) { f.runTo(h[0], h[1], 3); f.face = face; } else { f.place(h[0], h[1], face); f.face = face; }
    }
    this.umpire.place(0.0, -HALF - 1.6, Math.PI);
    this.umpire.face = Math.PI;
    if (this.umpire2) { this.umpire2.place(-21, HALF, -Math.PI / 2); this.umpire2.face = -Math.PI / 2; }
    const [st, ns] = this.order(S);
    st.place(-0.32, POP + 0.35, -Math.PI / 2 + 0.5);
    st.face = -Math.PI / 2 + 0.5;
    st.char.hold(this.bats[0]);
    if (ns) { ns.place(-1.3, -POP - 0.3, Math.PI); ns.face = Math.PI; ns.char.hold(this.bats[1]); }
    this.bowler.place(0.9, -HALF - 3, Math.PI);
    if (this.bowler !== this.me) this.bowler.char.hold(null);
  }

  order(S) {
    const b = this.batters;
    return b.length > 1 ? [b[S.striker], b[1 - S.striker]] : [b[0], null];
  }

  swapStrike(S) { if (this.batters.length > 1) S.striker = 1 - S.striker; }

  // ------------------------------------------------------------------ one ball
  async delivery(S) {
    const meBat = S.batting === 'me';
    this.placeField(S);
    this.resetStumps();
    this.ballMesh.visible = false;
    this.target.visible = false;
    this.arrow.visible = false;
    this.phase = 'ready';
    this.shot = null;
    this.contact = null;
    this.outcome = null;
    this.runsThisBall = 0;
    this.extra = 0;
    this.hitBall = false;
    this.edged = false;
    this.bouncedPitch = false;
    this.groundedAfterHit = false;
    this.wicket = null;
    this.bounceAt = null; this.bounceVy = null; this.heightAtBat = null; this.speedAtBat = null; this.swingX = null; this.turnVx = null;
    this.rec.reset();
    this.camPhase = 'tv';
    // pick the delivery
    let spec;
    if (meBat) spec = this.aiDelivery(S);
    else spec = await this.chooseDelivery(S);
    if (this.quit) return;
    const noBall = spec.noBall;
    const d = makeDelivery(spec);
    this.d = d;
    // run-up and release
    await this.runUp(d, S);
    launch(this.ball, d);
    this.bounceGrip = d.spinner ? 1.9 : 1;
    this.seamJag = d.spinner ? 0 : (Math.random() - 0.5) * 2 * d.seam * 0.9; // m/s sideways off the seam
    this.ballMesh.visible = true;
    this.phase = 'flight';
    this.sfx.play('thud', 0.2);
    this.ui.say(`<b>${d.kindName}</b> · ${Math.round(d.kmh)} km/h`, 1800);
    if (!meBat) this.aiBatPlan(S);
    // let the ball play out
    await this.until(() => this.phase === 'dead', 25);
    this.ballMesh.visible = this.phase !== 'dead' ? true : this.ballMesh.visible;
    // scoring
    const res = this.outcome || { runs: 0, legal: true };
    if (noBall) { res.extra = (res.extra || 0) + 1; res.legal = false; this.ui.say(pick(LINES.noball)); }
    S.runs += (res.runs || 0) + (res.extra || 0);
    if (res.legal !== false) S.balls++;
    if (res.four) S.fours++;
    if (res.six) S.sixes++;
    if (res.wicket) S.wkts++;
    S.over.push(res.wicket ? 'W' : res.six ? '6' : res.four ? '4' : res.wide ? 'wd' : res.runs ? String(res.runs) : '.');
    // odd runs change ends
    if (!res.wicket && (res.runs % 2 === 1)) this.swapStrike(S);
    this.log.deliveries.push({ kind: d.kind, kmh: Math.round(d.kmh), line: +d.line.toFixed(2), length: +d.length.toFixed(2), bounceZ: this.bounceAt ? +this.bounceAt.toFixed(2) : null, bounceVy: this.bounceVy, heightAtBat: this.heightAtBat, speedAtBat: this.speedAtBat, swingX: this.swingX, turnVx: this.turnVx, result: S.over[S.over.length - 1], exit: this.exitV || 0, timing: this.lastErr ?? null, q: this.lastQ ?? null });
    this.exitV = 0; this.lastErr = null; this.lastQ = null;
    this.board();
    // TV replay of wickets and sixes
    if ((res.wicket || res.six) && !this.opts.noReplay) await this.replay(res.six ? 'six' : 'wicket');
    this.ballMesh.visible = false;
  }

  /** The AI bowler's choice: pace or spin by the over, line and length with some scatter. */
  aiDelivery(S) {
    const spin = this.overBowler?.type === 'spin';
    const kind = spin ? (Math.random() < 0.7 ? 'offspin' : 'legspin') : pick(['outswing', 'outswing', 'inswing', 'seam', 'seam', 'cutter', 'bouncer', 'yorker', 'slower']);
    const K = KINDS[kind];
    let length;
    if (K.short) length = rnd(9.5, 12);
    else if (K.full) length = rnd(0.4, 1.4);
    else {
      const r = Math.random();
      length = r < 0.5 ? rnd(4.2, 7) : r < 0.75 ? rnd(2, 4.2) : r < 0.95 ? rnd(7, 9.5) : rnd(1.2, 2);
      if (spin) length = clamp(length * 0.8 + 0.6, 2, 7.5);
    }
    // the corridor of uncertainty around off stump, sometimes straight, sometimes loose
    const r = Math.random();
    let line = r < 0.55 ? rnd(0.05, 0.35) : r < 0.8 ? rnd(-0.12, 0.08) : r < 0.92 ? rnd(0.35, 0.75) : rnd(-0.5, -0.15);
    if (kind === 'legspin') line -= 0.25;
    if (kind === 'offspin') line += 0.2;
    const kmh = rnd(K.pace[0], K.pace[1]);
    return { kind, kmh, line, length, swingAmount: rnd(0.12, 0.28), seamLuck: rnd(0.4, 1.2), revs: rnd(24, 34) };
  }

  /** You bowl: pick the kind and the target with the marker, then a timed release. */
  async chooseDelivery(S) {
    const kinds = Object.keys(KINDS);
    this.myKind ??= 'outswing';
    this.myLine ??= 0.15;
    this.myLen ??= 5.5;
    this.target.visible = true;
    this.phase = 'aim';
    this.camPhase = 'aim';
    const input = this.game.input;
    let go = false;
    while (!go && !this.quit) {
      await this.sleep(0);
      if (this.paused) continue;
      const dt = this.dt;
      const keys = this.sys.pressed;
      if (keys.has('KeyQ')) this.myKind = kinds[(kinds.indexOf(this.myKind) + kinds.length - 1) % kinds.length];
      if (keys.has('KeyE')) this.myKind = kinds[(kinds.indexOf(this.myKind) + 1) % kinds.length];
      const m = input.move();
      this.myLine = clamp(this.myLine + m.x * dt * 0.8, -1.0, 1.3);
      this.myLen = clamp(this.myLen - m.y * dt * 4, 0.3, 12.5);
      if (this.mouseMoved && input.mouse.left === false) { /* mouse aims when moved */ }
      if (this.mouseMoved) { this.myLine = clamp(this.mouseX * 1.2, -1, 1.3); this.myLen = clamp(6.5 + this.mouseY * 6.5, 0.3, 12.5); this.mouseMoved = false; }
      this.target.position.set(this.myLine, CLAY_Y + 0.01, HALF - this.myLen);
      const K = KINDS[this.myKind];
      this.ui.say(`<b>${K.name}</b> · ${K.pace[0]}-${K.pace[1]} km/h · ${lengthName(this.myLen)}, ${this.myLine > 0.45 ? 'wide outside off' : this.myLine > 0.05 ? 'off stump' : this.myLine > -0.15 ? 'at the stumps' : 'leg side'}`, 400);
      if (keys.has('Space') || this.clicked) go = true;
      this.clicked = false;
    }
    // run-up meter: the needle sweeps; release in the green
    this.phase = 'meter';
    let u = 0, dir = 1, released = null;
    const zone = [0.42, 0.58], sweet = [0.47, 0.53];
    const t0 = this.time;
    this.bowlerRunStart();
    while (released == null && !this.quit) {
      await this.sleep(0);
      if (this.paused) continue;
      u += dir * this.dt * 1.25;
      if (u > 1) { u = 1; dir = -1; }
      if (u < 0) { u = 0; dir = 1; }
      this.ui.meter(true, { v: u, needle: u, zone, zone2: sweet, label: 'Release' });
      if (this.sys.pressed.has('Space') || this.clicked) released = u;
      this.clicked = false;
      if (this.time - t0 > 6) released = u;
    }
    this.ui.meter(false);
    const K = KINDS[this.myKind];
    const off = Math.abs(released - 0.5); // 0 perfect
    const acc = off < 0.03 ? 0.02 : off < 0.08 ? 0.12 : off < 0.25 ? 0.35 : 0.7; // scatter (m)
    const pace = off < 0.03 ? 1 : off < 0.08 ? 0.75 : 0.4;
    const kmh = K.pace[0] + (K.pace[1] - K.pace[0]) * pace;
    const noBall = released > 0.95;
    this.target.visible = false;
    this.ui.say(off < 0.03 ? '<b>Perfect release!</b>' : off < 0.08 ? 'Good release.' : 'Loose release...', 1200);
    return { kind: this.myKind, kmh, line: this.myLine + (Math.random() - 0.5) * acc, length: clamp(this.myLen + (Math.random() - 0.5) * acc * 4, 0.2, 13), swingAmount: 0.12 + pace * 0.14, seamLuck: 0.5 + pace * 0.6, revs: 22 + pace * 10, noBall };
  }

  bowlerRunStart() { this.runStarted = this.time; }

  /** Bowler runs in from his mark and releases at the crease, the throw clip timed to it. */
  async runUp(d, S) {
    const b = this.bowler;
    const spin = d.spinner;
    const len = spin ? 6 : 17;
    const speed = spin ? 4.2 : 6.4;
    b.char.hold(this.heldBall);
    b.place(d.release.x + 0.5, -HALF - len, Math.PI);
    b.maxSpeed = speed;
    // run through the crease: the release comes as the front foot lands
    b.runTo(d.release.x + 0.4, -HALF + 4, speed);
    b.arrive = 0.3;
    this.phase = 'runup';
    this.camPhase = S.batting === 'me' ? 'tv' : 'runup';
    // keeper crouches, batsman settles
    this.keeper.play('crouch', { loop: true });
    let threw = false;
    await this.until(() => {
      const left = (-HALF + 0.9 - b.z) / Math.max(1, b.speed);
      if (!threw && left < this.throwRelease) { threw = true; b.play('throw'); this.rec.event(this.actors.indexOf(b), 'throw'); }
      return b.z > -HALF + 0.85 || this.quit;
    }, 8);
    b.stop();
    b.char.hold(null);
    // follow through
    b.runTo(1.6, -HALF + 5, 3);
  }

  // ------------------------------------------------------------------ batting: you
  /** Read your shot keys each frame while the ball is on its way. */
  playerBat(dt) {
    const input = this.game.input;
    const m = input.move();
    if (this.mouseMoved) { this.aim = clamp(this.mouseX * 2.6, -2.6, 2.6); this.mouseMoved = false; }
    this.aim = clamp(this.aim + m.x * dt * 2.2, -2.7, 2.7);
    this.foot = m.y > 0.3 ? 'front' : m.y < -0.3 ? 'back' : 'auto';
    const [st] = this.order(this.S);
    this.arrow.visible = !this.shot;
    this.arrow.position.set(st.x + 0.4, GRASS_Y + 0.04, st.z - 0.3);
    this.arrow.rotation.y = -this.aim;
    if (this.shot || this.phase !== 'flight') return;
    const swing = input.hit('jump') || this.clicked;
    const defend = input.pressed.has('KeyE');
    this.clicked = false;
    if (swing || defend) this.takeShot({ type: defend ? 'defend' : input.is('sprint') ? 'loft' : 'attack', aim: this.aim, foot: this.foot, at: this.ball.t + SWING_T });
  }

  /** The AI batsman decides what to do with this ball and when (with human scatter). */
  aiBatPlan(S) {
    const d = this.d;
    const need = S.target ? (S.target - S.runs) / Math.max(1, S.overs * 6 - S.balls) : 1.2;
    const aggression = S.target ? clamp(0.35 + need * 0.25, 0.2, 0.95) : 0.45;
    const wide = d.line > 0.55 || d.line < -0.6;
    const good = d.length > 3.8 && d.length < 7.5 && Math.abs(d.line - 0.15) < 0.25;
    let type = 'attack';
    if (wide && Math.random() < 0.6) type = 'leave';
    else if (good && Math.random() > aggression) type = 'defend';
    else if (Math.random() < aggression * 0.45 || d.length > 9) type = 'loft';
    if (type === 'leave') return;
    // natural direction for the line and length
    let aim = clamp(d.line * 2.2, -1.2, 1.9);
    if (d.length > 8.5) aim = -1.5 + rnd(-0.4, 0.3); // pull / hook
    else if (d.length < 2.5) aim = rnd(-0.3, 0.3); // drive straight
    aim += rnd(-0.35, 0.35);
    // timing scatter: harder balls (pace, movement, a good length) are harder to time
    const diff = (d.kmh > 138 ? 1.2 : 1) * (good ? 1.25 : 0.85) * (d.spinner ? 1.1 : 1) * (d.length < 1.5 ? 1.4 : 1);
    const err = randn() * 0.062 * diff;
    // decide now when the bat comes down: the ideal moment plus the error
    const foot = d.length > 7.5 ? 'back' : 'front';
    const ideal = this.predictCross(this.zContact(foot));
    this.aiShot = { type, aim, foot, at: ideal.t + err };
  }

  /** Where the bat meets the ball: in front of the pad on the front foot, deeper on the back foot; a yorker is dug out where it lands. */
  zContact(foot, length = this.d?.length ?? 5) {
    if (length < 1.8) return HALF - length - 0.12;
    return foot === 'back' ? POP + 0.25 : POP - 0.75;
  }

  /** Simulate a copy of the ball forward to where it crosses z (with the pitch bounce). */
  predictCross(z) {
    const b = this.probe, a = this.ball;
    b.pos.copy(a.pos); b.vel.copy(a.vel); b.spin.copy(a.spin); b.swing = a.swing; b.swingDir.copy(a.swingDir); b.magnus = a.magnus; b.t = a.t;
    let bounced = this.bouncedPitch, bz = null;
    for (let i = 0; i < 1200 && b.pos.z < z; i++) {
      b.step(H);
      if (b.pos.y < b.r + CLAY_Y && b.vel.y < 0) { b.bounce(CLAY_Y, PITCH.e, PITCH.mu, this.bounceGrip); b.swing = 0; b.vel.x += this.seamJag * (bounced ? 0 : 1); if (!bounced) bz = b.pos.z; bounced = true; }
    }
    return { t: b.t, x: b.pos.x, y: b.pos.y, z: b.pos.z, bounceZ: bz };
  }

  takeShot(shot) {
    this.shot = shot;
    const [st] = this.order(this.S);
    // body turns into the shot and the bat comes down
    const face = shot.type === 'defend' ? 0.0 : -shot.aim * 0.8;
    st.face = face;
    st.heading = turn(st.heading, face, 0.6);
    const clip = shot.type === 'defend' ? 'jab' : 'swing';
    st.play(clip, { fade: 0.06 });
    this.rec.event(this.actors.indexOf(st), clip);
    // footwork: a stride forward or a step back
    const footFwd = (shot.foot === 'front' || (shot.foot === 'auto' && (this.d.length < 6.5))) ? -0.55 : 0.35;
    st.runTo(st.x + 0.1, st.z + footFwd, 2.4);
    const fz = this.zContact(footFwd < 0 ? 'front' : 'back');
    const cross = this.predictCross(fz);
    this.contact = { t: cross.t, err: shot.at - cross.t, foot: footFwd < 0 ? 'front' : 'back', z: fz, y: cross.y, x: cross.x, bounceZ: cross.bounceZ };
  }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    this.dt = dt;
    if (this.paused) return;
    this.time += dt;
    this.tick();
    const S = this.S;
    if (S && S.batting === 'me' && (this.phase === 'flight' || this.phase === 'runup' || this.phase === 'ready')) this.playerBat(dt);
    else this.arrow.visible = false;
    if (this.game.input.hit('camera')) this.camMode = this.camMode === 'tv' ? 'bat' : 'tv';
    // AI shot trigger
    if (this.aiShot && this.phase === 'flight' && this.ball.t >= this.aiShot.at - SWING_T) { const s = this.aiShot; this.aiShot = null; this.takeShot(s); }
    // ball physics in fixed steps
    if (this.phase === 'flight' || this.phase === 'play' || this.phase === 'throw') {
      this.acc = (this.acc || 0) + dt;
      while (this.acc >= H) { this.acc -= H; this.stepBall(); if (this.phase === 'dead') break; }
    }
    if (this.phase === 'play' || this.phase === 'throw' || this.phase === 'held') this.fieldAI(dt);
    if (this.running) this.runBetween(dt);
    for (const a of this.actors) a.update(dt);
    // ball mesh
    if (this.phase === 'held' && this.holder) {
      this.holder.char.socket.getWorldPosition(_v);
      this.ballMesh.position.copy(_v).sub(this.origin);
    } else if (this.phase !== 'dead') this.ballMesh.position.copy(this.ball.pos);
    this.ballMesh.rotation.x += dt * 20;
    this.shadow.visible = this.ballMesh.visible;
    this.shadow.position.set(this.ballMesh.position.x, (Math.abs(this.ballMesh.position.x) < 1.5 && Math.abs(this.ballMesh.position.z) < HALF ? CLAY_Y : GRASS_Y) + 0.005, this.ballMesh.position.z);
    if (this.phase !== 'dead' && !this.replaying) this.rec.record(dt, this.ballMesh.position);
  }

  stepBall() {
    const b = this.ball;
    b.step(H);
    const d = this.d;
    if (this.phase === 'flight') {
      this.log.maxBall = Math.max(this.log.maxBall, b.vel.length());
      // bounce on the strip
      if (b.pos.y < b.r + CLAY_Y && b.vel.y < 0) {
        if (!this.bouncedPitch) {
          this.bounceAt = HALF - b.pos.z;
          this.bounceVy = +b.vel.y.toFixed(2);
          this.swingX = +(b.pos.x - (d.release.x + (d.line - d.release.x) * 1)).toFixed(3);
          const vx0 = b.vel.x;
          b.bounce(CLAY_Y, PITCH.e, PITCH.mu, this.bounceGrip);
          b.vel.x += this.seamJag;
          this.turnVx = +(b.vel.x - vx0).toFixed(2);
          b.swing = 0;
          this.bouncedPitch = true;
          this.sfx.play('bounce', 0.6);
        } else b.bounce(CLAY_Y, PITCH.e * 0.8, PITCH.mu);
      }
      // the bat arrives
      if (this.contact && b.t >= this.contact.t) { const c = this.contact; this.contact = null; this.resolveContact(c); return; }
      // wide: past the popping crease well outside the guideline (or way over the head)
      if (!this.wideChecked && b.pos.z > POP) {
        this.wideChecked = true;
        this.heightAtBat = +b.pos.y.toFixed(2);
        this.speedAtBat = Math.round(b.vel.length() * 3.6);
        if (!this.shot && (b.pos.x > WIDE + 0.1 || b.pos.x < -0.85 || b.pos.y > 2.0)) this.isWide = true;
      }
      // pads: the batsman's front leg (LBW-lite)
      const [st] = this.order(this.S);
      if (!this.padded && !this.hitBall && b.pos.z > st.z - 0.35 && b.pos.z < st.z + 0.1 && Math.abs(b.pos.x - (st.x + 0.12)) < 0.2 && b.pos.y < 0.85) {
        this.padded = true;
        this.sfx.play('thud', 0.7);
        const pitchedOutsideLeg = this.bounceAt != null && (b.pos.x < -STUMP_HALF - 0.04) && false;
        const hitting = wouldHitStumps(b);
        const pitchedLeg = this.bounceLine() < -STUMP_HALF - 0.03;
        b.vel.multiplyScalar(-0.15); b.vel.y = 1.2; b.vel.x += rnd(-1.5, 1.5);
        if (hitting && !pitchedLeg && !pitchedOutsideLeg && Math.random() < 0.88) return this.out('lbw');
        this.appeal = hitting ? 'notout' : null;
        if (this.appeal) this.ui.say(pick(LINES.notout));
        this.phase = 'play';
        this.groundedAfterHit = true;
        this.legBye = true;
        this.startPlay(false);
        return;
      }
      // the stumps
      if (b.pos.z >= HALF - 0.02 && b.pos.z < HALF + 0.08 && Math.abs(b.pos.x) < STUMP_HALF + b.r && b.pos.y < STUMP_H + CLAY_Y + b.r) return this.out('bowled');
      // past the batsman: the keeper takes it
      if (b.pos.z > HALF + 0.5) {
        const k = this.keeper;
        if (b.pos.z >= k.z - 0.3 || b.vel.lengthSq() < 4) {
          this.sfx.play('catch', 0.5);
          if (this.isWide) return this.finish({ runs: 0, extra: 1, legal: false, wide: true }, pick(LINES.wide));
          const missed = this.shot && this.shot.type !== 'leave';
          return this.finish({ runs: 0, legal: true }, missed ? pick(LINES.beaten) : pick(LINES.leave));
        }
      }
      return;
    }
    // ball in the field after the bat (or the pad)
    if (b.pos.y < b.r + GRASS_Y && b.vel.y < 0) {
      if (-b.vel.y > 1.2) { b.bounce(GRASS_Y, GRASS.e, GRASS.mu); if (!this.groundedAfterHit) this.firstBounce = b.pos.clone(); this.groundedAfterHit = true; }
      else {
        b.pos.y = b.r + GRASS_Y; b.vel.y = 0; this.groundedAfterHit = true;
        const sp = Math.hypot(b.vel.x, b.vel.z);
        if (sp > 0.01) { const k = Math.max(0, sp - GRASS.roll * H) / sp; b.vel.x *= k; b.vel.z *= k; }
      }
    }
    if (this.phase === 'play' && !insideFlat(this.rope, b.pos.x, b.pos.z)) {
      const six = !this.groundedAfterHit;
      return this.boundary(six);
    }
    if (this.phase === 'throw' && this.throwTo) {
      const t = this.throwTo;
      if (Math.hypot(b.pos.x - t.x, b.pos.z - t.z) < 1.2 && b.pos.y < 2.4) this.throwArrived();
      else if (b.pos.y <= b.r + GRASS_Y + 0.01 && Math.hypot(b.vel.x, b.vel.z) < 1) this.throwArrived();
    }
  }

  bounceLine() {
    // x where the ball pitched (approximation from the delivery spec plus the measured swing)
    return this.d.line;
  }

  /** Bat meets (or misses) the ball. */
  resolveContact(c) {
    const b = this.ball, shot = this.shot, d = this.d;
    const [st] = this.order(this.S);
    // reach: the bat covers from across the body (a flick off the pads) to an arm and a bat's length outside off
    const dx = b.pos.x - st.x;
    const y = b.pos.y - CLAY_Y;
    const reach = dx > -0.6 && dx < (c.foot === 'front' ? 1.25 : 1.05) && y > 0.02 && y < (shot.type === 'loft' || shot.type === 'attack' ? 1.95 : 1.5);
    // footwork: forward to the full ones, back to the short ones
    const L = c.bounceZ != null ? HALF - c.bounceZ : d.length;
    const rightFoot = (c.foot === 'front' && L < 6.5) || (c.foot === 'back' && L > 5.5);
    // late movement off the pitch makes edges likely
    const move = Math.abs(this.turnVx || 0) * 0.08 + Math.abs(this.seamJag) * 0.08;
    const yorker = d.length < 1.8;
    const scale = (yorker ? 0.55 : 1) * (rightFoot ? 1.15 : 0.62) * (shot.type === 'defend' ? 1.45 : shot.type === 'loft' ? 0.88 : 1) * (1 - Math.min(0.45, move * 2.5)) * (this.mode === 'nets' ? 1.1 : 1);
    const W = WINDOWS.map((w) => w * scale);
    const err = c.err, ae = Math.abs(err);
    this.lastErr = +err.toFixed(3);
    if (!reach || ae > W[3]) { this.lastQ = 0; return; } // missed: the ball carries on to the pads, stumps or keeper
    this.hitBall = true;
    let q, edge = null;
    if (ae <= W[0]) q = yorker ? 0.7 : 1;
    else if (ae <= W[1]) q = 0.82;
    else if (ae <= W[2]) q = 0.58;
    else { q = 0.3; edge = err > 0 ? 'outside' : 'inside'; }
    this.lastQ = q;
    const vIn = b.vel.length();
    let speed, elev, az;
    if (edge === 'outside') {
      // the ball keeps most of its pace, deflected fine towards the keeper and slips
      this.sfx.play('edge');
      this.edged = true;
      speed = vIn * rnd(0.55, 0.85);
      az = Math.PI - rnd(0.05, 0.55); // behind, off side
      elev = rnd(-0.05, 0.22);
    } else if (edge === 'inside') {
      this.sfx.play('edge');
      this.edged = true;
      // inside edge: onto the pad and maybe the stumps, or squirting to fine leg
      if (wouldHitStumps(b) && Math.random() < 0.45) return this.out('bowled', 'Dragged on! Inside edge onto the stumps.');
      speed = vIn * rnd(0.3, 0.6);
      az = -Math.PI + rnd(0.2, 0.8);
      elev = rnd(-0.1, 0.12);
    } else {
      this.sfx.play('bat', 0.6 + q * 0.6);
      const vBat = shot.type === 'defend' ? 4 : shot.type === 'loft' ? 30 : 25.5;
      speed = shot.type === 'defend' ? rnd(2, 6) : exitSpeed(vIn, vBat, q);
      // early -> towards the leg side, late -> towards the off side (right-hander)
      az = shot.aim + err * 6 + (Math.random() - 0.5) * (1 - q) * 0.6;
      if (shot.type === 'defend') az = shot.aim * 0.3 + rnd(-0.3, 0.3);
      elev = shot.type === 'loft' ? (q > 0.7 ? rnd(24, 34) : q > 0.5 ? rnd(34, 50) : rnd(50, 68)) * D2R : shot.type === 'defend' ? -0.1 : rnd(-4, 7) * D2R + (y > 1.1 ? 0.18 : 0);
      if (shot.type === 'attack' && q < 0.6 && Math.random() < 0.35) elev = rnd(15, 40) * D2R; // a mistimed drive goes up
      if (yorker && shot.type !== 'defend') { elev = Math.min(elev, rnd(-2, 10) * D2R); speed *= 0.75; } // dug out from the toes
    }
    // azimuth: 0 straight back past the bowler (-z), + to the off side (+x)
    const h = Math.cos(elev);
    b.vel.set(Math.sin(az) * h, Math.sin(elev), -Math.cos(az) * h).multiplyScalar(speed);
    b.spin.set(0, 0, 0);
    // backspin on lofted hits (carry), topspin on drives along the ground
    _w.set(Math.cos(az), 0, Math.sin(az)).multiplyScalar(shot.type === 'loft' ? -90 : 40);
    b.spin.copy(_w);
    b.magnus = 0.35;
    b.swing = 0;
    this.exitV = Math.round(speed * 3.6);
    this.log.maxExit = Math.max(this.log.maxExit, speed);
    this.phase = 'play';
    this.groundedAfterHit = false;
    this.firstBounce = null;
    this.sys.shake?.(q > 0.9 ? 0.4 : 0.15);
    if (q === 1 && shot.type !== 'defend') this.ui.say('<b>Middled!</b>', 900);
    this.startPlay(true);
  }

  // ------------------------------------------------------------------ in the field
  /** The ball is live in the field: nets judge it, otherwise fielders chase and batsmen run. */
  startPlay(offBat) {
    const S = this.S;
    this.keeper.char.stop();
    this.camPhase = 'follow';
    this.camT = 0;
    this.chaser = null;
    this.holder = null;
    if (S.nets) {
      // no fielders: let it run out and judge the runs from where it would have gone
      this.netsJudge = true;
      return;
    }
    // predicted path for the fielders
    this.planField();
    // batsmen start running if it is worth it
    if (offBat || this.legBye) this.decideRun(true);
  }

  /** Predict the ball's path (bounces, roll) and send the best fielder to cut it off. */
  planField() {
    const b = this.probe, a = this.ball;
    b.pos.copy(a.pos); b.vel.copy(a.vel); b.spin.copy(a.spin); b.swing = 0; b.magnus = a.magnus;
    const path = (this.path ||= []);
    path.length = 0;
    let t = 0, grounded = this.groundedAfterHit;
    for (let i = 0; i < 240 * 9; i++) {
      b.step(H);
      t += H;
      if (b.pos.y < b.r + GRASS_Y && b.vel.y < 0) {
        if (-b.vel.y > 1.2) { b.bounce(GRASS_Y, GRASS.e, GRASS.mu); grounded = true; } else {
          b.pos.y = b.r + GRASS_Y; b.vel.y = 0; grounded = true;
          const sp = Math.hypot(b.vel.x, b.vel.z);
          if (sp > 0.01) { const k = Math.max(0, sp - GRASS.roll * H) / sp; b.vel.x *= k; b.vel.z *= k; }
        }
      }
      if (i % 12 === 0) path.push({ t, x: b.pos.x, y: b.pos.y, z: b.pos.z, air: !grounded, out: !insideFlat(this.rope, b.pos.x, b.pos.z), speed: Math.hypot(b.vel.x, b.vel.z) });
      if (!insideFlat(this.rope, b.pos.x, b.pos.z)) break;
      if (grounded && Math.hypot(b.vel.x, b.vel.z) < 0.2) break;
    }
    // who gets there first (reaction 0.25 s), able to reach the ball below 2.4 m
    let best = null;
    for (const f of this.fielders) {
      for (const p of path) {
        if (p.out) break;
        if (p.y > 2.6) continue;
        const reach = p.air ? 1.0 : 0.8;
        const dist = Math.max(0, Math.hypot(p.x - f.x, p.z - f.z) - reach);
        const tt = 0.25 + dist / f.maxSpeed;
        if (tt <= p.t + 0.05) { if (!best || p.t < best.t) best = { f, t: p.t, x: p.x, z: p.z, air: p.air, y: p.y, speed: p.speed }; break; }
      }
    }
    // nobody gets there in time: the nearest fielder to the end of the path chases it down
    if (!best && path.length) {
      const end = path[path.length - 1];
      let bf = null, bd = 1e9;
      for (const f of this.fielders) { const dd = Math.hypot(end.x - f.x, end.z - f.z); if (dd < bd) { bd = dd; bf = f; } }
      best = { f: bf, t: end.t, x: end.x, z: end.z, air: false, chase: true };
    }
    this.chase = best;
    this.pathEnd = path[path.length - 1];
    if (best) { best.f.runTo(best.x, best.z, best.f.maxSpeed); this.chaser = best.f; }
    // keeper and bowler go to the stumps for the return
    this.keeper.runTo(0.3, HALF + 0.9, 5);
    if (this.bowler !== this.me || this.S.batting === 'me') this.bowler.runTo(0.4, -HALF - 0.8, 5);
    // a backup fielder trails the chaser
    let bk = null, bd = 1e9;
    if (best) for (const f of this.fielders) { if (f === best.f || f === this.keeper) continue; const dd = Math.hypot(best.x - f.x, best.z - f.z); if (dd < bd) { bd = dd; bk = f; } }
    if (bk && this.pathEnd) bk.runTo((best.x + this.pathEnd.x) / 2, (best.z + this.pathEnd.z) / 2, bk.maxSpeed * 0.8);
  }

  fieldAI(dt) {
    const b = this.ball;
    if (this.phase === 'play' && this.netsJudge) {
      // nets: settle when it stops or reaches the rope
      if (this.groundedAfterHit && Math.hypot(b.vel.x, b.vel.z) < 0.6) this.judgeNets();
      else if (this.time - (this.netsT ??= this.time) > 7) this.judgeNets();
      return;
    }
    if (this.phase === 'play') {
      const f = this.chaser;
      if (!f) return;
      // keep chasing the moving ball when it is slow or past the planned spot
      const dxz = Math.hypot(b.pos.x - f.x, b.pos.z - f.z);
      if (!f.target || (this.groundedAfterHit && dxz < 6)) f.runTo(b.pos.x, b.pos.z, f.maxSpeed);
      // replan now and then (bounces change the path)
      this.replanT = (this.replanT || 0) + dt;
      if (this.replanT > 0.5 && this.groundedAfterHit) { this.replanT = 0; if (this.chase?.chase || dxz > 8) this.planField(); }
      for (const g of this.fielders) {
        const dist = Math.hypot(b.pos.x - g.x, b.pos.z - g.z);
        const reach = g === this.keeper ? 1.5 : 1.15;
        if (dist > reach || b.pos.y > 2.5) continue;
        if (!this.groundedAfterHit) {
          // a catch: harder when it is hit hard, comes fast, or he had to run
          const sp = b.vel.length();
          let p = g === this.keeper ? 0.9 : g.role === 'slip' ? 0.75 : 0.88;
          p -= Math.max(0, sp - 22) * 0.02 + g.speed * 0.025 + (dist > 0.8 ? 0.1 : 0);
          if (Math.random() < clamp(p, 0.15, 0.97)) {
            this.sfx.play('catch');
            g.play('pickup');
            return this.out(g === this.keeper || g.role === 'slip' ? 'behind' : 'caught', null, g);
          }
          this.ui.say(pick(LINES.dropped));
          this.sfx.play('ooh');
          b.vel.multiplyScalar(-0.2); b.vel.y = 1.5;
          this.groundedAfterHit = true;
          return;
        }
        // field it on the ground: a hard-hit ball can beat a dive
        const sp = Math.hypot(b.vel.x, b.vel.z);
        if (sp > 24 && Math.random() < 0.4) continue;
        this.gather(g);
        return;
      }
    } else if (this.phase === 'held') {
      this.holdT -= dt;
      if (this.holdT <= 0) this.throwIn();
    }
  }

  gather(f) {
    this.phase = 'held';
    this.holder = f;
    f.stop();
    f.play('pickup', { fade: 0.08 });
    this.holdT = rnd(0.45, 0.7);
    this.sfx.play('catch', 0.4);
    this.ball.vel.set(0, 0, 0);
  }

  /** Throw to the end where a batsman is in danger (or back to the keeper). */
  throwIn() {
    const f = this.holder;
    const end = this.dangerEnd();
    const tx = 0.2, tz = end === 0 ? HALF + 0.6 : -HALF - 0.6;
    f.face = Math.atan2(-(tx - f.x), -(tz - f.z));
    f.heading = f.face;
    f.play('throw', { fade: 0.05 });
    this.rec.event(this.actors.indexOf(f), 'throw');
    const b = this.ball;
    f.char.socket.getWorldPosition(_v);
    b.pos.set(f.x, 1.9, f.z);
    const dx = tx - b.pos.x, dz = tz - b.pos.z, dist = Math.hypot(dx, dz);
    const v = Math.min(THROW_V * rnd(0.85, 1.05), 9 + dist * 0.9);
    // flat throw angle for the distance (vacuum ballistics, then a bit more for drag)
    const s = clamp((9.81 * dist) / (v * v), 0, 1);
    const ang = 0.5 * Math.asin(s) * 1.15 + 0.02;
    b.vel.set((dx / dist) * Math.cos(ang) * v, Math.sin(ang) * v, (dz / dist) * Math.cos(ang) * v);
    b.spin.set(0, 0, 0);
    b.magnus = 0;
    this.throwTo = { x: tx, z: tz, end };
    this.holder = null;
    this.phase = 'throw';
  }

  /** Which end (0 striker's, 1 bowler's) a running batsman is in most danger at. */
  dangerEnd() {
    if (!this.running) return 0;
    let worst = 0, end = 0;
    for (const r of this.running.runners) {
      const left = Math.abs(r.a.z - r.toZ);
      if (left > worst) { worst = left; end = r.toZ > 0 ? 0 : 1; }
    }
    return end;
  }

  throwArrived() {
    const end = this.throwTo.end;
    this.throwTo = null;
    this.sfx.play('catch', 0.5);
    // run out?
    if (this.running) {
      for (const r of this.running.runners) {
        const toEnd = r.toZ > 0 ? 0 : 1;
        const short = toEnd === end && Math.abs(r.a.z - r.toZ) > 0.6;
        if (short) {
          this.sfx.play('stumps');
          this.knockStumps(end);
          return this.out('runout', null, null, r.idx);
        }
      }
      this.running.stopAfter = true;
    }
    this.ballDeadAfterRuns();
  }

  // ------------------------------------------------------------------ running
  /** Start (first) or continue a run when there is time before the ball comes back. */
  decideRun(first) {
    const S = this.S;
    if (this.batters.length < 2) return;
    const t = this.fieldTime();
    const runT = 17.68 / RUN_SPEED + (first ? 0.55 : 0.75);
    const forced = this.forceRun && S.batting === 'me';
    this.forceRun = false;
    const go = forced || t > runT * (S.batting === 'me' ? 1.0 : 0.92) + 0.2;
    if (!go) { if (!first && this.running) this.running.stopAfter = true; return false; }
    const [st, ns] = this.order(S);
    if (!this.running) {
      this.running = { runs: 0, runners: [{ a: st, idx: S.striker, toZ: -POP - 0.4 }, { a: ns, idx: 1 - S.striker, toZ: POP + 0.4 }], stopAfter: false };
    } else for (const r of this.running.runners) r.toZ = -r.toZ;
    this.running.runners.forEach((r, i) => r.a.runTo(i ? 0.7 : -0.7, r.toZ, RUN_SPEED));
    return true;
  }

  /** Seconds until the ball can be back at the stumps. */
  fieldTime() {
    const b = this.ball;
    if (this.phase === 'throw' && this.throwTo) return Math.hypot(b.pos.x - this.throwTo.x, b.pos.z - this.throwTo.z) / Math.max(5, b.vel.length());
    if (this.phase === 'held') return this.holdT + Math.hypot(this.holder.x, this.holder.z - HALF) / THROW_V;
    const c = this.chase;
    if (!c) return 0;
    const f = c.f;
    const reachT = Math.max(c.t - (this.time - (this.playT ??= this.time)), Math.hypot(b.pos.x - f.x, b.pos.z - f.z) / f.maxSpeed);
    const throwD = Math.hypot(c.x, c.z - HALF);
    return reachT + 0.6 + throwD / THROW_V;
  }

  runBetween() {
    const R = this.running;
    if (this.game.input.pressed.has('KeyR')) this.forceRun = true;
    const done = R.runners.every((r) => Math.abs(r.a.z - r.toZ) < 0.5);
    if (!done) return;
    R.runs++;
    this.runsThisBall = R.runs;
    this.sfx.play('applause', 0.15);
    if (R.stopAfter || this.phase === 'dead' || !this.decideRun(false)) {
      for (const r of R.runners) r.a.stop();
      this.running = null;
      if (this.phase === 'held' || this.phase === 'throw' || this.phase === 'play') this.runsSettled = true;
      if (this.phase !== 'play' || this.groundedAfterHit) this.maybeDeadAfterRun();
    }
  }

  maybeDeadAfterRun() {
    // once they stop, the ball is dead when it gets back in
    if (this.phase === 'play' || this.phase === 'held' || this.phase === 'throw') this.waitReturn = true;
  }

  ballDeadAfterRuns() {
    if (this.running) {
      // the throw is in but they are mid-run and made their ground: they stop at the next crease
      this.running.stopAfter = true;
      this.until(() => !this.running, 6).then(() => this.finishRuns());
      this.phase = 'returned';
      return;
    }
    this.finishRuns();
  }

  finishRuns() {
    if (this.phase === 'dead') return;
    const r = this.runsThisBall;
    const lines = r === 0 ? LINES.dot : r === 1 ? LINES.one : r === 2 ? LINES.two : LINES.three;
    this.finish({ runs: r, legal: true }, this.edged && r ? pick(LINES.edge) : pick(lines));
  }

  // ------------------------------------------------------------------ results
  boundary(six) {
    const runs = six ? 6 : 4;
    this.sfx.play(six ? 'roar' : 'cheer');
    this.ui.call(six ? 'SIX!' : 'FOUR!', six ? 'Chakka!' : 'Chauka!', six ? '#c39bff' : '#7fe07a', 2000);
    const line = pick(six ? LINES.six : LINES.four);
    this.voice.say(line.replace(/<[^>]+>/g, ''), { force: true });
    this.umpire.play('wave');
    if (this.running) { for (const r of this.running.runners) r.a.stop(); this.running = null; }
    const dist = Math.hypot(this.ball.pos.x, this.ball.pos.z - HALF);
    if (six) this.ui.say(`${line} <b>${Math.round(dist + 4)} m</b>`);
    this.finish({ runs, legal: true, four: !six, six }, six ? null : line);
  }

  judgeNets() {
    if (this.phase === 'dead') return;
    const b = this.ball;
    const fb = this.firstBounce;
    const dist = Math.hypot(b.pos.x, b.pos.z - HALF);
    // an aerial shot that came down inside the 30-yard circle-ish ring off a mistimed hit would be caught
    if (fb && this.lastQ != null && this.lastQ < 0.6) {
      const fd = Math.hypot(fb.x, fb.z - HALF);
      if (fd > 12 && fd < 52 && Math.random() < 0.6) return this.out('caught', 'That would have been caught in a match!');
    }
    let runs = dist < 12 ? 0 : dist < 28 ? 1 : dist < 44 ? 2 : 3;
    if (this.legBye) runs = Math.min(runs, 1);
    this.finish({ runs, legal: true }, pick(runs === 0 ? LINES.dot : runs === 1 ? LINES.one : runs === 2 ? LINES.two : LINES.three));
  }

  /** A wicket. kind: bowled, caught, behind, lbw, runout. */
  out(kind, text = null, fielder = null, who = null) {
    if (this.phase === 'dead') return;
    if (kind === 'bowled') { this.sfx.play('stumps'); this.knockStumps(0); }
    const label = { bowled: 'BOWLED', caught: 'CAUGHT', behind: 'CAUGHT BEHIND', lbw: 'LBW', runout: 'RUN OUT' }[kind];
    this.ui.call('OUT!', label, '#e0463c', 2400);
    const line = text || pick(LINES[kind] || LINES.caught);
    this.ui.say(line, 3600);
    this.voice.say(line, { force: true });
    this.sfx.play(this.S.batting === 'me' ? 'ooh' : 'roar');
    this.umpire.play('wave');
    if (this.running) { for (const r of this.running.runners) r.a.stop(); this.running = null; }
    this.wicket = kind;
    // fielders run to celebrate with the bowler
    if (this.mode !== 'nets') for (const f of this.fielders) if (Math.random() < 0.6) f.runTo(this.bowler.x + rnd(-2, 2), this.bowler.z + rnd(-2, 2), 4);
    this.finish({ runs: kind === 'runout' ? this.runsThisBall : 0, legal: true, wicket: kind, who }, null);
  }

  finish(res, line) {
    if (this.phase === 'dead') return;
    this.phase = 'dead';
    this.keeper.char.stop();
    this.isWide = false;
    this.wideChecked = false;
    this.padded = false;
    this.legBye = false;
    this.netsJudge = false;
    this.netsT = null;
    this.playT = null;
    this.waitReturn = false;
    this.aiShot = null;
    this.outcome = res;
    if (line) this.ui.say(line);
    if (res.wide) { this.umpire.play('wave'); this.ui.call('WIDE', '', '#f4f1ea', 1200); }
    if (res.runs && !res.four && !res.six && !res.wicket) this.ui.call(String(res.runs), res.runs === 1 ? 'run' : 'runs', '#f4f1ea', 1000);
  }

  knockStumps(end) {
    const s = this.stumps[end];
    s.flying = s.stumps.concat(s.bails).map((m, i) => ({ m, v: new THREE.Vector3(rnd(-1.2, 1.2), rnd(1.5, 3.5), (end ? -1 : 1) * rnd(2, 5)), w: new THREE.Vector3(rnd(-12, 12), rnd(-4, 4), rnd(-12, 12)), i }));
    this.flyingStumps = s;
  }

  resetStumps() {
    for (const s of this.stumps) {
      s.flying = null;
      s.stumps.concat(s.bails).forEach((m, i) => { m.position.copy(s.home[i].p); m.rotation.copy(s.home[i].r); });
    }
    this.flyingStumps = null;
  }

  animateStumps(dt) {
    const s = this.flyingStumps;
    if (!s?.flying) return;
    for (const f of s.flying) {
      f.v.y -= 9.81 * dt;
      f.m.position.addScaledVector(f.v, dt);
      if (f.m.position.y < 0.03) { f.m.position.y = 0.03; f.v.multiplyScalar(0.4); f.v.y = Math.abs(f.v.y) * 0.3; f.w.multiplyScalar(0.5); }
      f.m.rotation.x += f.w.x * dt; f.m.rotation.y += f.w.y * dt; f.m.rotation.z += f.w.z * dt;
    }
  }

  // ------------------------------------------------------------------ replay
  async replay(kind) {
    if (this.rec.count < 20) return;
    await this.sleep(1.0);
    this.replaying = true;
    this.ui.replay(true);
    this.ui.help(KEYS.watch);
    const snap = this.actors.map((a) => ({ x: a.x, z: a.z, h: a.heading }));
    for (const a of this.actors) a.frozen = true;
    const stumpsSnap = this.flyingStumps;
    this.resetStumps();
    const dur = this.rec.count / this.rec.hz;
    const len = Math.min(dur, 4.5);
    const u0 = 1 - len / dur;
    const speed = 0.45;
    let u = u0, k = 0;
    const evs = this.rec.events.slice();
    const tStart = this.rec.timeAt(u0);
    const ball = this.ballMesh;
    this.replayKind = kind;
    this.replayAngle = kind === 'six' ? 'high' : 'side';
    await this.until(() => {
      if (this.paused) return false;
      u += (this.dt * speed) / dur;
      if (u >= 1 || this.game.input.hit('jump')) return true;
      this.rec.apply(u, ball.position);
      ball.visible = true;
      const t = this.rec.timeAt(u);
      for (; k < evs.length; k++) {
        if (evs[k].t > t) break;
        if (evs[k].t >= tStart) this.actors[evs[k].i]?.char.play(evs[k].clip, { fade: 0.05 });
      }
      for (const a of this.actors) a.char.animate(this.dt * speed, { speed: 0 });
      if (kind === 'wicket' && this.wicket === 'bowled' && ball.position.z > HALF - 0.05 && !this.flyingStumps) this.knockStumps(0);
      if (this.flyingStumps) this.animateStumps(this.dt * speed);
      return false;
    }, 20);
    for (let i = 0; i < this.actors.length; i++) { const a = this.actors[i]; a.frozen = false; a.place(snap[i].x, snap[i].z, snap[i].h); }
    this.flyingStumps = stumpsSnap;
    this.replaying = false;
    this.ui.replay(false);
    this.ui.help(this.S.batting === 'me' ? KEYS.bat : KEYS.bowl);
  }

  // ------------------------------------------------------------------ camera
  camera(dt) {
    const r = this.rig, b = this.ballMesh.position;
    const [st] = this.S ? this.order(this.S) : [this.me];
    if (this.replaying) {
      if (this.replayAngle === 'side') r.to(this.L(-17, 1.6, HALF - 2.5, _v), this.L(b.x * 0.5 + st.x * 0.5, 0.8, (b.z + HALF) / 2, _w), 24, 3);
      else r.to(this.L(st.x + 3, 6, HALF + 16, _v), this.L(b.x, b.y, b.z, _w), 40, 2.5);
      if (!this.replayCut) { this.replayCut = true; r.cut(r.wantPos, r.wantLook, r.wantFov); }
      this.animateStumps(0);
      r.update(dt);
      return;
    }
    this.replayCut = false;
    this.animateStumps(dt);
    const ph = this.camPhase;
    if (ph === 'follow' && (this.phase === 'play' || this.phase === 'held' || this.phase === 'throw' || this.phase === 'returned' || this.phase === 'dead')) {
      this.camT = (this.camT || 0) + dt;
      // a high wide shot from behind the striker's end, panning with the ball
      const bx = b.x, bz = b.z;
      const dir = _d.set(bx - st.x, 0, bz - st.z);
      const dist = dir.length();
      dir.normalize();
      const back = 10 + dist * 0.35;
      r.to(this.L(st.x - dir.x * back + 4, 7 + dist * 0.18, st.z - dir.z * back, _v), this.L(bx, Math.max(0.5, b.y * 0.8), bz, _w), clamp(38 + dist * 0.15, 38, 55), 2.2);
      if (this.camT < dt * 1.5) r.cut(this.L(st.x - dir.x * 6 + 2, 3.5, st.z - dir.z * 6 + 2, _v), this.L(bx, b.y, bz, _w), 45);
    } else if (ph === 'aim' || ph === 'runup') {
      const bw = this.bowler;
      if (ph === 'aim') r.to(this.L(1.4, 2.3, -HALF - 6.5, _v), this.L(this.target.position.x * 0.6, 0.4, HALF - 3, _w), 30, 4);
      else r.to(this.L(bw.x + 1.2, 2.4, bw.z - 4.5, _v), this.L(0, 0.8, HALF, _w), 30, 6);
      if (this.phase === 'flight') this.camPhase = 'tv';
    } else if (this.camMode === 'bat' && this.S?.batting === 'me') {
      r.to(this.L(st.x + 0.4, 1.85, st.z + 3.6, _v), this.L(0, 1.0, -HALF, _w), 46, 8);
    } else {
      // broadcast: long lens from high behind the bowler's arm, the strip compressed
      r.to(this.L(0.9, 7.5, -HALF - 33, _v), this.L(0, 0.6, HALF - 1.5, _w), 16.5, 5);
    }
    if (this.phase === 'ready' && !this.cutDone) { this.cutDone = true; r.cut(r.wantPos, r.wantLook, r.wantFov); }
    if (this.phase !== 'ready') this.cutDone = false;
    r.update(dt);
  }

  board() {
    const S = this.S;
    if (!S) return;
    const ov = `${Math.floor(S.balls / 6)}.${S.balls % 6}`;
    const teamName = S.batting === 'me' ? 'LUMS' : 'VISITORS';
    let row2 = `Overs ${ov} / ${S.overs}`;
    if (S.target) {
      const need = Math.max(0, S.target - S.runs), left = S.overs * 6 - S.balls;
      row2 += ` · Need ${need} from ${left} · RRR ${(left ? (need / left) * 6 : 0).toFixed(1)}`;
    } else if (S.balls) row2 += ` · RR ${((S.runs / S.balls) * 6).toFixed(1)}`;
    const balls = (S.over || []).map((x) => `<i class="${x === 'W' ? 'w' : x === '4' ? 'f' : x === '6' ? 's' : ''}">${x === '.' ? '•' : x}</i>`).join('');
    this.ui.board(`<div class="t">${S.nets ? 'Nets · ' : ''}${teamName}</div><div class="big">${S.runs}/${S.wkts}</div><div class="row">${row2}</div><div class="balls">${balls}</div>`);
  }
}

/** Standard normal (Box-Muller). */
function randn() {
  let u = 0, v = 0;
  while (!u) u = Math.random();
  while (!v) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
