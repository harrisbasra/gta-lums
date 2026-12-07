// The GTA-style way in: legal splash -> loading screen (panning artwork, tips, spinner) -> main
// menu over a slow aerial flyover of campus -> New Game intro (letterbox, three cuts, character
// name card) or Continue / Load (restore a save) -> play.
//
// Cheap by design: nothing renders behind the splash and loading screens, the flyover renders at
// 30 fps at a reduced pixel ratio with the shadow map frozen, and the simulation does not run
// until the intro starts. The artwork panning is CSS transforms (compositor only).
//
// main.js creates it before loading (boot), feeds it progress, and the Game calls ready(game) when
// everything is loaded. While game.state is 'title', Game.frame asks frame(dt) whether to render.
import * as THREE from 'three';
import { version } from '../../package.json';
import { slotCard, slotName, profileChip, authBox, bindAuth, MANUAL } from '../game/save.js';
import { charColor } from './mapdata.js';

const ART = [1, 2, 3, 4, 5, 6].map((n) => `${import.meta.env.BASE_URL}art/loading-${n}.jpg`);
const ART_EVERY = 6000; // ms per loading artwork
const TIP_EVERY = 7000;
const LEGAL_MS = 4200;
const MENU_FPS = 30;
const MENU_PIXELS = 0.75; // pixel ratio cap behind the menu

const TIPS = [
  'Hold <kbd>Tab</kbd> for the weapon wheel. Time slows down while it is open.',
  'Hold <kbd>Q</kbd> to switch between Hamza, Zara and Bilal bhai, wherever they are on campus.',
  'Press <kbd>F</kbd> to get in or out of a vehicle. <kbd>Space</kbd> is the handbrake.',
  'Press <kbd>M</kbd> for the map and click anywhere to set a waypoint. The GPS draws the route.',
  'Press <kbd>Esc</kbd> to pause. The GAME tab saves to one of three slots.',
  'The game autosaves every 3 minutes and after every mission passed. Watch for the spinning icon.',
  'Gold markers start missions. You cannot save in the middle of one.',
  'Press <kbd>T</kbd> to move the clock forward an hour. The sun follows its real path over Lahore.',
  'The Khoka is where half the campus spends the hours between classes.',
  'PDC is the Pepsi Dining Centre, the main cafeteria on campus.',
  'SSE is the Syed Babar Ali School of Science and Engineering. Hamza practically lives there.',
  'SDSB is the Suleman Dawood School of Business. Zara knows every corner of it.',
  'The Library fills up fast in exam season. So do the outdoor classrooms around it.',
  'The cricket ground is out by the boys’ hostels, at the south-east end of campus.',
  'SAHSOL is the Shaikh Ahmad Hassan School of Law, on the west side of campus.',
  'Campus Security does not like gunfire. Break their line of sight to lose your stars.',
  'Every building comes from OpenStreetMap. Spot a mistake? Fix it upstream and the campus updates.',
];

// the flyover visits these, in angular order around campus
const LANDMARKS = ['Academic Block', 'Library', 'PDC', 'SSE (Syed', 'Khoka', 'Law School', 'SDSB (Suleman', 'Cricket Ground', 'Sports Complex', 'LUMS Masjid'];

const escHtml = (t) => String(t ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

let fadeEl = null;
/** Fade a full-screen black layer to opacity (0..1) over ms. Resolves when done. */
export function fadeTo(opacity, ms = 500) {
  if (!fadeEl) {
    fadeEl = document.createElement('div');
    fadeEl.className = 'fadeblack';
    document.body.appendChild(fadeEl);
  }
  fadeEl.style.transitionDuration = `${ms}ms`;
  void fadeEl.offsetWidth;
  fadeEl.style.opacity = opacity;
  fadeEl.style.pointerEvents = opacity > 0 ? 'auto' : 'none';
  return new Promise((r) => setTimeout(r, ms + 30));
}

export class Startup {
  constructor() {
    this.legal = document.getElementById('legal');
    this.loading = document.getElementById('loading');
    this.mode = 'legal'; // legal | loading | press | menu | leaving | intro | done
    this.game = null;
    this.gestured = false;
    this.acc = 0;
    this.stack = [];
    this.sel = 0;
    this.padPrev = [];
    this.padRepeat = 0;
    this.onInput = (e) => this.input(e);
    this.onKey = (e) => this.key(e);
  }

  // ---------------------------------------------------------------- boot: splash + loading
  boot() {
    addEventListener('keydown', this.onInput, true);
    addEventListener('pointerdown', this.onInput, true);
    this.legalTimer = setTimeout(() => this.endLegal(), LEGAL_MS);
    const $ = (s) => this.loading.querySelector(s);
    this.bar = $('.bar i');
    this.label = $('.label');
    this.tipEl = $('.tip span');
    this.pressEl = $('.press');
    this.layers = [...this.loading.querySelectorAll('.art i')];
    this.front = 0;
    this.kb = 0;
    // preload the artwork; the first one that arrives replaces the brick gradient
    this.art = [];
    for (const src of ART) {
      const img = new Image();
      img.onload = () => {
        this.art.push(src);
        if (this.art.length === 1 && this.mode !== 'menu') this.nextArt();
      };
      img.src = src;
    }
    this.artTimer = setInterval(() => this.nextArt(), ART_EVERY);
    this.tipN = Math.floor(Math.random() * TIPS.length);
    this.nextTip();
    this.tipTimer = setInterval(() => this.nextTip(), TIP_EVERY);
  }

  progress(p, text) {
    if (this.bar) this.bar.style.width = `${Math.round(p * 100)}%`;
    if (text && this.label) this.label.textContent = text;
  }

  nextArt() {
    if (!this.art.length) return;
    this.artN = ((this.artN ?? -1) + 1) % this.art.length;
    const back = this.layers[1 - this.front], front = this.layers[this.front];
    back.style.backgroundImage = `url("${this.art[this.artN]}")`;
    back.classList.remove('kb0', 'kb1', 'fallback');
    void back.offsetWidth; // restart the Ken Burns animation
    back.classList.add(`kb${(this.kb = 1 - this.kb)}`, 'on');
    front.classList.remove('on');
    this.front = 1 - this.front;
  }

  nextTip() {
    if (!this.tipEl) return;
    this.tipN = (this.tipN + 1) % TIPS.length;
    const t = this.tipEl.parentElement;
    t.classList.remove('in');
    setTimeout(() => {
      this.tipEl.innerHTML = TIPS[this.tipN];
      t.classList.add('in');
    }, 350);
  }

  /** Any key or click: unlocks audio, skips the splash, gets past "press any key". */
  input() {
    this.gestured = true;
    this.game?.audio?.unlock?.();
    if (this.mode === 'legal') this.endLegal();
    else if (this.mode === 'press') this.toMenu();
    else if (this.mode === 'intro') this.skipIntro();
  }

  endLegal() {
    if (this.mode !== 'legal') return;
    clearTimeout(this.legalTimer);
    this.legal.classList.add('done');
    setTimeout(() => this.legal.remove(), 900);
    this.mode = 'loading';
    if (this.game) this.afterLoading();
  }

  /** Called by Game.start() once everything is loaded. */
  ready(game) {
    this.game = game;
    game.startup = this;
    this.progress(1, 'Ready');
    if (this.gestured || navigator.userActivation?.hasBeenActive) game.audio?.unlock?.();
    this.buildPath();
    this.frameCam(0);
    if (this.mode === 'loading') this.afterLoading();
  }

  afterLoading() {
    if (this.gestured) return this.toMenu();
    this.mode = 'press';
    this.loading.classList.add('ready');
  }

  // ---------------------------------------------------------------- main menu
  toMenu() {
    if (this.mode === 'menu') return;
    const g = this.game;
    this.mode = 'menu';
    this.menuAt = performance.now(); // the key that got us here must not also pick a menu item
    this.menuStart(g);
    clearInterval(this.artTimer);
    clearInterval(this.tipTimer);
    this.loading.classList.add('done');
    setTimeout(() => this.loading.remove(), 1000);
    this.buildMenu();
    g.audio?.play('ui-select');
  }

  /** Cheap rendering while the menu is up: lower pixel ratio, frozen shadows. */
  menuStart(g) {
    g.renderer.setPixelRatio(Math.min(g.pixelCap, MENU_PIXELS));
    g.renderer.shadowMap.autoUpdate = false;
    g.renderer.shadowMap.needsUpdate = true;
  }
  menuEnd(g) {
    g.renderer.setPixelRatio(g.pixelCap);
    g.renderer.shadowMap.autoUpdate = true;
    g.lastScale = performance.now();
  }

  buildMenu() {
    const el = (this.el = document.createElement('div'));
    el.className = 'startmenu';
    el.innerHTML = `
      <div class="sm-left">
        <div class="logo"><span class="g">GTA</span><span class="l">LUMS</span></div>
        <div class="sm-crumb"></div>
        <ul class="sm-list"></ul>
      </div>
      <div class="sm-panel"></div>
      <div class="sm-profile"></div>
      <footer class="sm-foot">
        <span>v${version} · Fan-made. Not affiliated with LUMS or Rockstar Games.</span>
        <span class="keys"><span class="keycap">↑ ↓</span> Navigate <span class="keycap">Enter</span> Select <span class="keycap">Esc</span> Back</span>
      </footer>`;
    document.body.appendChild(el);
    this.listEl = el.querySelector('.sm-list');
    this.panel = el.querySelector('.sm-panel');
    this.crumb = el.querySelector('.sm-crumb');
    this.listEl.addEventListener('mousemove', (e) => {
      const li = e.target.closest('li');
      if (li && +li.dataset.i !== this.sel) this.move(+li.dataset.i - this.sel, true);
    });
    this.listEl.addEventListener('click', (e) => {
      const li = e.target.closest('li');
      if (li && performance.now() - this.menuAt > 250) { this.sel = +li.dataset.i; this.choose(); }
    });
    addEventListener('keydown', this.onKey);
    this.stack = [this.rootMenu()];
    this.sel = 0;
    this.render();
    requestAnimationFrame(() => el.classList.add('in'));
  }

  refresh() {
    if (!this.el) return;
    const top = this.stack[this.stack.length - 1];
    this.stack[this.stack.length - 1] = top.build();
    this.render(true);
  }

  rootMenu() {
    const build = () => ({
      title: '',
      build,
      items: [
        { label: 'Story Mode', go: () => this.push(this.storyMenu()), preview: () => this.previewLatest() },
        { label: 'Online', go: () => this.push(this.onlineMenu()), preview: () => this.previewOnline() },
        { label: 'Settings', go: () => this.panelFrom('settings'), preview: () => this.panelFrom('settings') },
        { label: 'Credits', go: () => this.panelFrom('credits'), preview: () => this.panelFrom('credits') },
      ],
    });
    return build();
  }

  storyMenu() {
    const build = () => {
      const save = this.game.save;
      const latest = save?.latest();
      const any = save?.slots().some(([, s]) => s);
      return {
        title: 'Story Mode',
        build,
        items: [
          { label: 'Continue', disabled: !latest, tip: latest ? '' : 'No saved games yet', go: () => this.play('continue', latest[0]), preview: () => this.previewLatest() },
          { label: 'New Game', go: () => this.play('new'), preview: () => this.previewNew() },
          { label: 'Load Game', disabled: !any, tip: any ? '' : 'No saved games yet', go: () => this.push(this.loadMenu()), preview: () => this.previewSlots() },
          { label: 'Back', back: true, go: () => this.pop(), preview: () => this.previewLatest() },
        ],
      };
    };
    return build();
  }

  loadMenu() {
    const build = () => {
      const list = (this.game.save?.slots() || []).filter(([, s]) => s);
      return {
        title: 'Load Game',
        build,
        items: [
          ...list.map(([id, s]) => ({
            label: `${slotName(id)}`, sub: `${s.summary?.character || ''} · ${s.summary?.place || ''}`,
            go: () => this.play('load', id), preview: () => this.panelHtml(slotCard(id, s)),
          })),
          { label: 'Back', back: true, go: () => this.pop(), preview: () => this.previewSlots() },
        ],
      };
    };
    return build();
  }

  onlineMenu() {
    const build = () => {
      const c = this.game.save?.cloud;
      const items = [];
      const prev = () => this.previewOnline();
      if (!c?.configured) items.push({ label: 'Sign in (not set up)', disabled: true, tip: 'Cloud saves are not set up: src/core/firebase-config.js is null. Saves stay in this browser.', preview: prev });
      else if (c.user) items.push({ label: 'Sign out', go: () => this.game.save.signOut(), preview: prev });
      else {
        items.push({ label: 'Sign in with Google', go: () => this.game.save.signIn(), preview: prev });
        items.push({ label: 'Sign in with email', go: () => this.panel.querySelector('[name=email]')?.focus(), preview: prev });
      }
      items.push({ label: 'Back', back: true, go: () => this.pop(), preview: prev });
      return { title: 'Online', build, items };
    };
    return build();
  }

  push(menu) {
    this.stack[this.stack.length - 1].sel = this.sel; // Back returns to the same item
    this.stack.push(menu);
    this.sel = 0;
    this.game.audio?.play('ui-select');
    this.render();
  }

  pop() {
    if (this.stack.length < 2) return;
    this.stack.pop();
    this.sel = this.stack[this.stack.length - 1].sel || 0;
    this.game.audio?.play('ui-back');
    this.render();
  }

  render(keep = false) {
    const m = this.stack[this.stack.length - 1];
    if (!keep || this.sel >= m.items.length) this.sel = Math.min(this.sel, m.items.length - 1);
    while (m.items[this.sel]?.disabled && this.sel < m.items.length - 1) this.sel++;
    this.crumb.textContent = m.title;
    this.listEl.innerHTML = m.items.map((it, i) => `<li data-i="${i}" class="${i === this.sel ? 'on' : ''} ${it.disabled ? 'off' : ''} ${it.back ? 'back' : ''}" ${it.tip ? `title="${it.tip}"` : ''}>
      <span>${it.label}</span>${it.sub ? `<small>${it.sub}</small>` : ''}</li>`).join('');
    this.el.querySelector('.sm-profile').innerHTML = this.game.save ? profileChip(this.game.save.cloud) : '';
    m.items[this.sel]?.preview?.();
  }

  move(d, mouse = false) {
    const m = this.stack[this.stack.length - 1];
    const n = m.items.length;
    let i = this.sel;
    if (mouse) i += d;
    else {
      do i = (i + d + n) % n;
      while (m.items[i].disabled && i !== this.sel);
    }
    if (i === this.sel || i < 0 || i >= n) return;
    this.sel = i;
    for (const li of this.listEl.children) li.classList.toggle('on', +li.dataset.i === i);
    this.game.audio?.play('ui-move');
    m.items[i].preview?.();
  }

  choose() {
    const it = this.stack[this.stack.length - 1].items[this.sel];
    if (!it) return;
    this.game.audio?.unlock?.();
    if (it.disabled) return this.game.audio?.play('ui-back');
    if (!it.back) this.game.audio?.play('ui-select');
    it.go?.();
  }

  key(e) {
    if (this.mode !== 'menu' || performance.now() - this.menuAt < 250) return;
    if (e.target.closest?.('input, select, textarea')) return;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') this.move(-1);
    else if (e.code === 'ArrowDown' || e.code === 'KeyS') this.move(1);
    else if (e.code === 'Enter' || e.code === 'Space') this.choose();
    else if (e.code === 'Escape' || e.code === 'Backspace') this.pop();
    else return;
    e.preventDefault();
  }

  pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const p = [...pads].find((x) => x && x.connected);
    if (!p) return;
    const b = (i) => !!p.buttons[i]?.pressed;
    const hit = (i) => b(i) && !this.padPrev[i];
    const ay = p.axes[1] || 0;
    const now = performance.now();
    const dir = b(12) || ay < -0.5 ? -1 : b(13) || ay > 0.5 ? 1 : 0;
    if (dir && now > this.padRepeat) {
      this.move(dir);
      this.padRepeat = now + (this.padDir === dir ? 160 : 380);
    }
    if (!dir) this.padRepeat = 0;
    this.padDir = dir;
    if (hit(0)) this.choose();
    if (hit(1)) this.pop();
    this.padPrev = p.buttons.map((x) => x.pressed);
  }

  // ---------------------------------------------------------------- right-hand panel
  panelHtml(html) {
    this.panel.innerHTML = html;
    this.panel.classList.toggle('empty', !html);
  }

  previewLatest() {
    const l = this.game.save?.latest();
    this.panelHtml(l ? `<h3>Continue</h3>${slotCard(l[0], l[1])}` : `<h3>Story Mode</h3><p>Three students, one campus. Start a new game as Hamza, then switch to Zara and Bilal bhai whenever you like.</p>`);
  }

  previewNew() {
    const any = this.game.save?.slots().some(([, s]) => s);
    this.panelHtml(`<h3>New Game</h3><p>Start fresh on campus as Hamza. ${any ? 'Your saved games are kept: save over a slot only when you want to.' : 'Save from the pause menu (<span class="keycap">Esc</span>, GAME tab).'}</p>`);
  }

  previewSlots() {
    const s = this.game.save;
    if (!s) return this.panelHtml('');
    this.panelHtml(`<h3>Saved games</h3><div class="slots">${s.slots().filter(([id, x]) => x || MANUAL.includes(id)).map(([id, x]) => slotCard(id, x)).join('')}</div>`);
  }

  previewOnline() {
    const c = this.game.save?.cloud;
    if (!c) return this.panelHtml('');
    const body = !c.configured
      ? '<p>Cloud saves are not set up yet, so your progress is saved in this browser only. Once the Firebase project exists you will be able to sign in with Google and pick up your saves on any computer.</p>'
      : c.user
        ? `<p>Signed in as <b>${escHtml(c.user.name)}</b>. Every save is also stored in your account; the newest copy of each slot wins and the other is kept as a backup.</p>`
        : '<p>Sign in with Google or an email and password to keep your saves in the cloud and play on any computer. Your local saves are merged in: the newest copy of each slot wins and the other is kept as a backup.</p>';
    const form = c.configured && !c.user && this.stack[this.stack.length - 1]?.title === 'Online' ? authBox(c) : '';
    this.panelHtml(`<h3>Online</h3>${profileChip(c)}${body}${form}`);
    bindAuth(this.panel, this.game.save);
  }

  /** Reuse the pause menu's settings / credits tabs inside the panel. */
  panelFrom(tab) {
    const menu = this.game.menu;
    this.panelHtml('<div class="pause embedded"><main></main></div>');
    const main = this.panel.querySelector('main');
    if (menu?.[`tab_${tab}`]) menu[`tab_${tab}`](main);
    else main.innerHTML = `<div class="tab"><h2>${tab}</h2></div>`;
  }

  // ---------------------------------------------------------------- per frame (Game.frame, state 'title')
  /** Moves the title camera; returns true when the frame should be rendered. */
  frame(dt) {
    if (this.mode === 'legal' || this.mode === 'loading' || this.mode === 'press') {
      // the screen is covered: render once so shaders compile before the reveal, then idle
      if (this.warm) return false;
      this.warm = true;
      return true;
    }
    if (this.mode === 'menu') this.pad();
    this.acc += dt;
    if (this.acc < 1 / MENU_FPS - 0.002) return false;
    const step = this.acc;
    this.acc = 0;
    this.frameCam(step);
    return true;
  }

  /** A closed spline high over the landmarks; the camera looks at a lower spline through them. */
  buildPath() {
    const g = this.game, places = g.world.places;
    const pts = [];
    for (const n of LANDMARKS) {
      const p = places.find((x) => x.name.toLowerCase().startsWith(n.toLowerCase())) || places.find((x) => x.name.toLowerCase().includes(n.toLowerCase()));
      if (p) pts.push(new THREE.Vector3(p.c[0], 0, p.c[1]));
    }
    if (pts.length < 4) for (let i = 0; i < 6; i++) pts.push(new THREE.Vector3(Math.cos(i) * 150 - 40, 0, Math.sin(i) * 150));
    const c = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
    this.centre = c;
    pts.sort((a, b) => Math.atan2(a.z - c.z, a.x - c.x) - Math.atan2(b.z - c.z, b.x - c.x));
    const cam = pts.map((p, i) => {
      const out = p.clone().sub(c).setY(0);
      const d = out.length() || 1;
      return p.clone().addScaledVector(out, 70 / d).setY(48 + (i % 2) * 22);
    });
    const look = pts.map((p) => p.clone().lerp(c, 0.25).setY(6));
    this.camPath = new THREE.CatmullRomCurve3(cam, true, 'centripetal');
    this.lookPath = new THREE.CatmullRomCurve3(look, true, 'centripetal');
    this.pathLen = this.camPath.getLength();
    this.u = 0;
    this.lookNow = new THREE.Vector3();
    this.lookTo = new THREE.Vector3();
  }

  frameCam(dt) {
    const cam = this.game.camera;
    this.u = (this.u + (dt * 9) / this.pathLen) % 1; // ~9 m/s
    this.camPath.getPointAt(this.u, cam.position);
    this.lookPath.getPointAt((this.u + 0.015) % 1, this.lookTo);
    if (dt === 0) this.lookNow.copy(this.lookTo);
    else this.lookNow.lerp(this.lookTo, Math.min(1, dt * 1.5));
    cam.lookAt(this.lookNow);
  }

  // ---------------------------------------------------------------- into the game
  /** New game (with the intro), continue or load. */
  async play(kind, id) {
    const g = this.game;
    if (this.mode !== 'menu') return;
    this.mode = 'leaving';
    g.input.lock(); // we are inside a click / key handler: the browser allows the lock now
    removeEventListener('keydown', this.onKey);
    await fadeTo(1, 600);
    this.el.remove();
    this.el = null;
    this.menuEnd(g);
    if (kind === 'new') return this.intro();
    g.save?.load(id);
    this.enterPlay(`Loaded <b>${slotName(id)}</b>. Press <kbd>Esc</kbd> for the map and menu.`);
  }

  async enterPlay(msg) {
    const g = this.game;
    g.cinematic = null;
    g.cam.yaw = g.player.heading;
    g.cam.pitch = -0.18;
    g.state = 'play';
    this.mode = 'done';
    removeEventListener('keydown', this.onInput, true);
    removeEventListener('pointerdown', this.onInput, true);
    await fadeTo(0, 700);
    g.notify?.(msg);
  }

  /** Letterboxed cuts over campus, then the name card of the first character. */
  async intro() {
    const g = this.game, p = g.player;
    const at = (name) => {
      const pl = g.world.places.find((x) => x.name.toLowerCase().startsWith(name.toLowerCase()));
      return pl ? new THREE.Vector3(pl.c[0], 0, pl.c[1]) : p.pos.clone();
    };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const ab = at('Academic Block'), lib = at('Library'), khoka = at('Khoka');
    const fwd = V(-Math.sin(p.heading), 0, -Math.cos(p.heading));
    const side = V(fwd.z, 0, -fwd.x);
    const eye = p.pos.clone().setY(p.pos.y + 1.5);
    const shots = [
      { dur: 4.2, from: [ab.clone().add(V(-170, 95, 150)), ab], to: [ab.clone().add(V(-95, 62, 85)), lib.clone().lerp(ab, 0.5)], caption: 'Lahore University of Management Sciences' },
      { dur: 3.6, from: [khoka.clone().add(V(26, 7, 22)), khoka.clone().setY(2)], to: [khoka.clone().add(V(10, 4.5, 26)), khoka.clone().add(V(-6, 2, -2))], caption: 'The Khoka' },
      { dur: 4.6, from: [eye.clone().addScaledVector(fwd, 6).addScaledVector(side, 1.6).setY(eye.y + 0.6), eye], to: [eye.clone().addScaledVector(fwd, 2.7).addScaledVector(side, 0.7).setY(eye.y + 0.1), eye.clone().setY(eye.y - 0.05)], card: true },
    ];
    // HUD-free cinematic: the world runs (peds walk, traffic drives) but nobody controls the player
    g.state = 'cutscene';
    const box = (this.cine = document.createElement('div'));
    box.className = 'cine';
    box.innerHTML = '<div class="lbox"></div><div class="caption"></div><div class="namecard"><b></b><span></span></div><div class="skip"><span class="keycap">Any key</span> Skip</div>';
    document.body.appendChild(box);
    const cap = box.querySelector('.caption'), card = box.querySelector('.namecard');
    card.querySelector('b').textContent = p.def.name.toUpperCase();
    card.querySelector('b').style.color = charColor(p);
    card.querySelector('span').textContent = p.def.tag;
    this.mode = 'intro';
    const pos = new THREE.Vector3(), look = new THREE.Vector3(), look2 = new THREE.Vector3();
    let n = -1, t = 0;
    const ease = (u) => u * u * (3 - 2 * u);
    return new Promise((resolve) => {
      this.introDone = resolve;
      g.cinematic = (dt) => {
        t += dt;
        let s = shots[n];
        if (n < 0 || t > s.dur) {
          if (n === shots.length - 1) return this.skipIntro();
          n++;
          t = 0;
          s = shots[n];
          cap.classList.remove('on');
          if (s.caption) { cap.textContent = s.caption; void cap.offsetWidth; cap.classList.add('on'); }
          if (s.card) { card.classList.add('on'); g.audio?.play('ui-select'); }
        }
        const u = ease(Math.min(1, t / s.dur));
        pos.lerpVectors(s.from[0], s.to[0], u);
        look.lerpVectors(s.from[1], s.to[1], u);
        g.camera.position.copy(pos);
        g.camera.lookAt(look2.copy(look));
        g.player.idle(dt); // the controlled character is not animated outside play
      };
      requestAnimationFrame(() => { box.classList.add('in'); fadeTo(0, 900); });
    });
  }

  async skipIntro() {
    if (this.mode !== 'intro') return;
    this.mode = 'leaving';
    await fadeTo(1, 450);
    this.cine?.remove();
    this.cine = null;
    await this.enterPlay('Welcome to LUMS. Press <kbd>Esc</kbd> for the map, saves and settings.');
    this.introDone?.();
  }
}
