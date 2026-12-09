// The GTA-style way in: legal splash -> loading screen (panning artwork, tips, spinner) -> sign-in
// screen (Google, required) -> main menu -> New Game intro (letterbox, three cuts, character name
// card) or Continue / Load (restore a save) -> play.
//
// The front end (sign-in screen and main menu) sits on the loading artwork, slowly panning and
// cross-fading under a dark gradient, so nothing 3D renders behind it at all; only if no artwork
// loads does it fall back to a slow aerial flyover of campus at 30 fps and a reduced pixel ratio.
// Every animation is a CSS transform or opacity change (compositor only), and there is no blur.
//
// Sign-in: Story Mode needs a Google account (cloud saves, and it unlocks the third character under
// the player's own name, see setPlayerIdentity in src/game/save.js). Add ?offline to the URL to skip
// the sign-in screen (development, and the automated screenshot scripts); the game then saves locally
// and the third character stays locked unless you sign in from the Profile menu.
//
// main.js creates it before loading (boot), feeds it progress, and the Game calls ready(game) when
// everything is loaded. While game.state is 'title', Game.frame asks frame(dt) whether to render.
import * as THREE from 'three';
import { version } from '../../package.json';
import { slotCard, slotName, slotThumb, profileChip, googleButton, MANUAL, savedDate, playTime } from '../game/save.js';
import { CAST } from '../player/character.js';
import { castColor } from '../game/switcher.js';
import { portrait } from './portrait.js';

const BASE = import.meta.env.BASE_URL;
const ART = [1, 2, 3, 4, 5, 6].map((n) => `${BASE}art/loading-${n}.jpg`);
const POSTER = `${BASE}art/poster.jpg`;
const ART_EVERY = 6000; // ms per loading artwork
const FRONT_ART_EVERY = 11000; // ms per artwork behind the menus
const TIP_EVERY = 7000;
const LEGAL_MS = 4200;
// the cover art opens the game, like a console game tile when you launch it
const COVER_MS = 3200;
const MENU_FPS = 30;
const MENU_PIXELS = 0.75; // pixel ratio cap behind the menu (flyover fallback only)
const AUTH_WAIT = 8000; // ms to wait for Firebase to say who is signed in before showing the sign-in screen
export const OFFLINE = new URLSearchParams(location.search).has('offline');

const names = () => CAST.filter((c) => !c.locked).map((c) => c.name);
const TIPS = () => [
  `Hold <kbd>Q</kbd> to switch between ${names().join(' and ')}${CAST.some((c) => c.locked) ? ', and yourself once you sign in' : ''}, wherever they are on campus.`,
  'Hold <kbd>Tab</kbd> for the weapon wheel. Time slows down while it is open.',
  'Press <kbd>F</kbd> to get in or out of a vehicle. <kbd>Space</kbd> is the handbrake.',
  'Press <kbd>M</kbd> for the map and click anywhere to set a waypoint. The GPS draws the route.',
  'Press <kbd>Esc</kbd> to pause. The GAME tab saves to one of three slots.',
  'The game autosaves every 3 minutes and after every mission passed. Watch for the spinning icon.',
  'Gold markers start missions. You cannot save in the middle of one.',
  'Press <kbd>T</kbd> to move the clock forward an hour. The sun follows its real path over Lahore.',
  'The Khoka is where half the campus spends the hours between classes.',
  'PDC is the Pepsi Dining Centre, the main cafeteria on campus.',
  'SSE is the Syed Babar Ali School of Science and Engineering.',
  'SDSB is the Suleman Dawood School of Business.',
  'The Library fills up fast in exam season. So do the outdoor classrooms around it.',
  'The cricket ground is out by the boys’ hostels, at the south-east end of campus.',
  'SAHSOL is the Shaikh Ahmad Hassan School of Law, on the west side of campus.',
  'Campus Security does not like gunfire. Break their line of sight to lose your stars.',
  'Every building comes from OpenStreetMap. Spot a mistake? Fix it upstream and the campus updates.',
];
// the ticker under the main menu: campus "news" (all made up) between the tips
const NEWS = [
  'PDC confirms Thursday biryani will continue “until further notice”',
  'Campus Security reminds students that golf carts are not for racing',
  'Khoka chai price unchanged for a third semester; economists baffled',
  'Library extends hours for finals; every beanbag booked by 9 am',
  'SSE students report a sighting of daylight, unconfirmed',
  'Lost: one ID card near the Sports Complex. Owner pretending not to care',
  'Society fair this week: 140 stalls, 3 free pens',
];

// the flyover visits these, in angular order around campus
const LANDMARKS = ['Academic Block', 'Library', 'PDC', 'SSE (Syed', 'Khoka', 'Law School', 'SDSB (Suleman', 'Cricket Ground', 'Sports Complex', 'LUMS Masjid'];

const escHtml = (t) => String(t ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const LOGO = '<div class="logo"><span class="g">GTA</span><span class="l">LUMS</span></div>';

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

/** Two stacked layers that cross-fade between pictures with a slow Ken Burns pan. */
class ArtCycler {
  constructor(layers, every, list) {
    this.layers = layers;
    this.list = list;
    this.front = 0;
    this.kb = 0;
    this.n = -1;
    this.timer = setInterval(() => this.next(), every);
  }
  next(n) {
    if (!this.list.length) return;
    this.n = n ?? (this.n + 1) % this.list.length;
    const back = this.layers[1 - this.front], front = this.layers[this.front];
    back.style.backgroundImage = `url("${this.list[this.n]}")`;
    back.classList.remove('kb0', 'kb1', 'fallback');
    void back.offsetWidth; // restart the pan
    back.classList.add(`kb${(this.kb = 1 - this.kb)}`, 'on');
    front.classList.remove('on');
    this.front = 1 - this.front;
  }
  stop() { clearInterval(this.timer); }
}

/** A character card for the cast strip: portrait, name, tag; the locked one is a silhouette with a lock. */
function castCard(def, i, me = '') {
  if (def.locked) {
    return `<div class="castcard locked"><div class="cc-img"><img src="${portrait(def, 192)}" alt=""><i class="lock"></i></div>
      <b>Locked</b><span>Sign in to unlock</span></div>`;
  }
  return `<div class="castcard" style="--c:${castColor(def, i)}"><div class="cc-img"><img src="${portrait(def, 192)}" alt=""></div>
    <b>${escHtml(def.name)}</b><span>${escHtml(me || def.tag || '')}</span></div>`;
}

export class Startup {
  constructor() {
    this.legal = document.getElementById('legal');
    this.loading = document.getElementById('loading');
    this.mode = 'legal'; // legal | loading | press | gate | signin | menu | leaving | intro | done
    this.game = null;
    this.gestured = false;
    this.acc = 0;
    this.stack = [];
    this.sel = 0;
    this.padPrev = [];
    this.padRepeat = 0;
    this.onInput = (e) => this.input(e);
    this.onKey = (e) => this.key(e);
    this.onAnyMouse = () => this.front?.classList.remove('pad');
  }

  get cloud() { return this.game?.save?.cloud || null; }
  /** True while Story Mode is waiting for a Google sign-in. */
  get needsSignIn() {
    const c = this.cloud;
    return !OFFLINE && !!c?.configured && !c.user;
  }

  // ---------------------------------------------------------------- boot: splash + loading
  boot() {
    addEventListener('keydown', this.onInput, true);
    addEventListener('pointerdown', this.onInput, true);
    this.cover = document.getElementById('cover');
    this.showCover();
    this.legalTimer = setTimeout(() => this.endLegal(), (this.cover ? COVER_MS : 0) + LEGAL_MS);
    const $ = (s) => this.loading.querySelector(s);
    this.bar = $('.bar i');
    this.label = $('.label');
    this.tipEl = $('.tip span');
    this.pressEl = $('.press');
    // preload the artwork; the first one that arrives replaces the brick gradient
    this.art = [];
    this.loadArt = new ArtCycler([...this.loading.querySelectorAll('.art i')], ART_EVERY, this.art);
    for (const src of ART) {
      const img = new Image();
      img.onload = () => {
        this.art.push(src);
        if (this.art.length === 1 && this.mode !== 'menu') this.loadArt.next();
      };
      img.src = src;
    }
    this.tips = TIPS();
    this.tipN = Math.floor(Math.random() * this.tips.length);
    this.nextTip();
    this.tipTimer = setInterval(() => this.nextTip(), TIP_EVERY);
  }

  progress(p, text) {
    if (this.bar) this.bar.style.width = `${Math.round(p * 100)}%`;
    if (text && this.label) this.label.textContent = text;
  }

  nextTip() {
    if (!this.tipEl) return;
    this.tipN = (this.tipN + 1) % this.tips.length;
    const t = this.tipEl.parentElement;
    t.classList.remove('in');
    setTimeout(() => {
      this.tipEl.innerHTML = this.tips[this.tipN];
      t.classList.add('in');
    }, 350);
  }

  /** Any key or click: unlocks audio, skips the splash, gets past "press any key". */
  input() {
    this.gestured = true;
    this.game?.audio?.unlock?.();
    if (this.cover && !this.coverGone) return this.endCover(); // first press skips the cover only
    if (this.mode === 'legal') this.endLegal();
    else if (this.mode === 'press') this.toFront();
    else if (this.mode === 'intro') this.skipIntro();
  }

  /** Full-screen cover art: fades in once loaded, slowly pushes in, then gives way to the legal screen. */
  showCover() {
    const el = this.cover;
    if (!el) return;
    const img = new Image();
    const go = () => { if (!this.coverGone) el.classList.add('on'); };
    img.onload = go;
    img.onerror = () => this.endCover();
    img.src = `${import.meta.env.BASE_URL}art/poster.jpg`;
    el.querySelector('i').style.backgroundImage = `url(${img.src})`;
    setTimeout(go, 1200); // never wait long for the image
    this.coverTimer = setTimeout(() => this.endCover(), COVER_MS);
  }
  endCover() {
    if (!this.cover || this.coverGone) return;
    this.coverGone = true;
    clearTimeout(this.coverTimer);
    // the legal screen gets its full time once the cover is gone
    clearTimeout(this.legalTimer);
    this.legalTimer = setTimeout(() => this.endLegal(), LEGAL_MS);
    this.cover.classList.add('done');
    setTimeout(() => this.cover?.remove(), 900);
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
    if (this.gestured) return this.toFront();
    this.mode = 'press';
    this.loading.classList.add('ready');
  }

  // ---------------------------------------------------------------- the front end (sign-in + menu)
  /** Leave the loading screen for the front end: the sign-in screen, or the menu when already signed in. */
  async toFront() {
    if (this.front) return;
    const g = this.game;
    this.mode = 'gate';
    this.menuAt = performance.now(); // the key that got us here must not also pick a menu item
    this.flyover = !this.art.length; // no artwork: fall back to the live flyover behind the menus
    if (this.flyover) this.menuStart(g);
    clearInterval(this.tipTimer);
    this.loadArt.stop();
    const el = (this.front = document.createElement('div'));
    el.className = `front ${this.flyover ? 'flyover' : ''}`;
    const ticker = [];
    for (let i = 0; i < NEWS.length; i++) ticker.push(`<span><b>News</b>${NEWS[i]}</span>`, `<span><b>Tip</b>${this.tips[(i * 3 + this.tipN) % this.tips.length]}</span>`);
    const run = ticker.join('');
    el.innerHTML = `
      <div class="fe-bg"><i></i><i></i></div>
      <div class="fe-shade"></div>
      <div class="fe-profile"></div>
      <div class="fe-stage"></div>
      <div class="fe-hints"></div>
      <footer class="fe-bottom">
        <div class="fe-live">LUMS Today</div>
        <div class="fe-ticker"><div class="fe-run" style="animation-duration:${Math.round(run.replace(/<[^>]+>/g, '').length * 0.16)}s">${run}${run}</div></div>
        <div class="fe-ver">v${version}</div>
      </footer>`;
    document.body.appendChild(el);
    this.stage = el.querySelector('.fe-stage');
    this.bg = new ArtCycler([...el.querySelectorAll('.fe-bg i')], FRONT_ART_EVERY, this.art);
    this.bg.next(this.loadArt.n >= 0 ? this.loadArt.n : 0);
    addEventListener('keydown', this.onKey);
    addEventListener('mousemove', this.onAnyMouse);
    this.loading.classList.add('done');
    setTimeout(() => this.loading.remove(), 1000);
    requestAnimationFrame(() => el.classList.add('in'));
    g.audio?.play('ui-select');

    // who is signed in? Firebase answers from its stored session in well under a second
    const c = this.cloud;
    if (c?.configured && !OFFLINE && !c.known) {
      this.stage.innerHTML = '<div class="fe-wait"><i class="spinner"></i>Checking sign-in…</div>';
      this.renderProfile();
      await Promise.race([c.init(), new Promise((r) => setTimeout(r, AUTH_WAIT))]);
    }
    if (this.needsSignIn) this.showSignIn();
    else this.showMenu();
  }

  /** Swap what is on the stage with a short fade. */
  setScreen(cls, html) {
    const old = this.stage.firstElementChild;
    const sc = document.createElement('section');
    sc.className = `fe-screen ${cls}`;
    sc.innerHTML = html;
    if (old) {
      old.classList.add('out');
      setTimeout(() => old.remove(), 260);
    }
    this.stage.appendChild(sc);
    return sc;
  }

  renderProfile() {
    const p = this.front?.querySelector('.fe-profile');
    if (!p) return;
    const c = this.cloud;
    p.innerHTML = c && (c.user || this.mode === 'menu') ? profileChip(c, true) : '';
    this.renderHints();
  }

  renderHints() {
    const h = this.front?.querySelector('.fe-hints');
    if (!h) return;
    // keyboard keycaps, or gamepad buttons once a pad is used (.front.pad swaps them in CSS)
    const k = (key, pad, cls, text) => `<span><span class="keycap">${key}</span><i class="padbtn ${cls}">${pad}</i>${text}</span>`;
    h.innerHTML = this.mode === 'signin'
      ? k('Enter', 'A', 'a', 'Sign in with Google')
      : this.mode === 'menu' ? `${k('↑ ↓', '✚', 'dpad', 'Navigate')}${k('Enter', 'A', 'a', 'Select')}${this.stack.length > 1 ? k('Esc', 'B', 'b', 'Back') : ''}` : '';
  }

  // ---------------------------------------------------------------- sign-in screen
  showSignIn() {
    this.mode = 'signin';
    this.stack = [];
    const sc = (this.signinEl = this.setScreen('fe-signin', `
      <div class="si-main">
        ${LOGO}
        <h1>Sign in to play</h1>
        <p class="si-why">Your story is saved to your Google account, so you can pick it up on any computer. Signing in also unlocks the third student on campus: <b>you</b>, under your own name.</p>
        <div class="si-act"></div>
        <p class="si-msg" aria-live="polite"></p>
        <p class="si-fine">GTA LUMS uses only your name and profile photo from Google, to label your saves and your character.${location.hostname === 'localhost' ? ' <br>Developing? Add <code>?offline</code> to the address to skip sign-in.' : ''}</p>
      </div>
      <div class="si-cast">${CAST.map((d, i) => castCard(d, i)).join('')}</div>`));
    sc.addEventListener('click', (e) => {
      if (e.target.closest('[data-auth=google]')) this.signIn();
    });
    this.renderSignIn();
    this.renderProfile();
  }

  renderSignIn() {
    const sc = this.signinEl, c = this.cloud;
    if (!sc || !c) return;
    sc.querySelector('.si-act').innerHTML = googleButton(c, 'gsi-lg');
    const msg = sc.querySelector('.si-msg');
    msg.textContent = c.notice || (c.status === 'error' ? `Could not reach the sign-in service (${c.error}). Check your connection and try again.` : '');
    msg.classList.toggle('on', !!msg.textContent);
  }

  signIn() {
    const c = this.cloud;
    if (!c || c.status === 'signing-in') return;
    this.game.audio?.unlock?.();
    this.game.audio?.play('ui-select');
    this.game.save.signIn(); // status changes re-render through refresh(); success moves on to the menu
  }

  // ---------------------------------------------------------------- main menu
  showMenu(welcome = false) {
    const g = this.game;
    this.mode = 'menu';
    this.signinEl = null;
    const sc = (this.menuEl = this.setScreen('fe-menu', `
      <div class="fm-left">
        ${LOGO}
        <div class="fm-crumb"><span></span></div>
        <div class="fm-listwrap"><i class="fm-hl"></i><ul class="fm-list"></ul></div>
        <p class="fm-desc"></p>
      </div>
      <aside class="fe-panel"></aside>`));
    this.listEl = sc.querySelector('.fm-list');
    this.panel = sc.querySelector('.fe-panel');
    this.crumb = sc.querySelector('.fm-crumb span');
    this.desc = sc.querySelector('.fm-desc');
    this.hl = sc.querySelector('.fm-hl');
    this.listEl.addEventListener('mousemove', (e) => {
      const li = e.target.closest('li');
      if (li && +li.dataset.i !== this.sel && !li.classList.contains('off')) this.move(+li.dataset.i - this.sel, true);
    });
    this.listEl.addEventListener('click', (e) => {
      const li = e.target.closest('li');
      if (li && performance.now() - this.menuAt > 250) { this.sel = +li.dataset.i; this.choose(); }
    });
    sc.addEventListener('contextmenu', (e) => { e.preventDefault(); this.pop(); });
    this.stack = [this.rootMenu()];
    this.sel = 0;
    this.render(false, 'in');
    this.renderProfile();
    if (welcome) {
      g.audio?.play('ui-select');
      const me = CAST.find((c) => c.id === 'player');
      if (me && !me.locked) this.toast(`Welcome, <b>${escHtml(me.name)}</b>. Your character is unlocked.`);
    }
  }

  toast(html) {
    const t = document.createElement('div');
    t.className = 'fe-toast';
    t.innerHTML = html;
    this.front.appendChild(t);
    setTimeout(() => t.classList.add('out'), 4200);
    setTimeout(() => t.remove(), 4800);
  }

  /** Cloud or save state changed (save.js calls this): follow it on whatever screen is up. */
  refresh() {
    if (!this.front) return;
    if (this.mode === 'signin') {
      if (!this.needsSignIn) this.showMenu(true);
      else this.renderSignIn();
    } else if (this.mode === 'menu') {
      if (this.needsSignIn) return this.showSignIn();
      const top = this.stack[this.stack.length - 1];
      this.stack[this.stack.length - 1] = top.build();
      this.render(true);
    }
    this.renderProfile();
  }

  rootMenu() {
    const build = () => {
      const c = this.cloud;
      return {
        title: 'Main Menu',
        build,
        items: [
          { label: 'Story Mode', desc: 'Three students, one campus. Continue, start over or load a save.', go: () => this.push(this.storyMenu()), preview: () => this.previewStory() },
          { label: 'Profile', desc: c?.user ? `Signed in as ${c.user.name}.` : 'Sign in with Google for cloud saves and your own character.', go: () => this.push(this.profileMenu()), preview: () => this.previewProfile() },
          { label: 'Settings', desc: 'Graphics, controls and audio.', go: () => this.panelFrom('settings', true), preview: () => this.panelFrom('settings') },
          { label: 'Credits', desc: 'Who made this, and the open data and code it stands on.', go: () => this.panelFrom('credits', true), preview: () => this.panelFrom('credits') },
        ],
      };
    };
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
          { label: 'Continue', desc: latest ? `${slotName(latest[0])} · ${savedDate(latest[1].savedAt)}` : 'No saved games yet.', disabled: !latest, go: () => this.play('continue', latest[0]), preview: () => this.previewContinue() },
          { label: 'New Game', desc: `Start fresh on campus as ${CAST[0].name}.`, go: () => this.play('new'), preview: () => this.previewNew() },
          { label: 'Load Game', desc: any ? 'Pick up from a slot, the autosave or a backup.' : 'No saved games yet.', disabled: !any, go: () => this.push(this.loadMenu()), preview: () => this.previewSlots() },
          { label: 'Back', back: true, go: () => this.pop(), preview: () => this.previewStory() },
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
            label: slotName(id), sub: `${s.summary?.character || ''} · ${savedDate(s.savedAt)}`, desc: s.summary?.place || '',
            go: () => this.play('load', id), preview: () => this.panelHtml(`<div class="fp-pad">${slotCard(id, s, '', true)}</div>`, `slot-${id}`),
          })),
          { label: 'Back', back: true, go: () => this.pop(), preview: () => this.previewSlots() },
        ],
      };
    };
    return build();
  }

  profileMenu() {
    const build = () => {
      const c = this.cloud;
      const items = [];
      const prev = () => this.previewProfile();
      if (!c?.configured) items.push({ label: 'Sign in', disabled: true, desc: 'Cloud saves are not set up in this build.', preview: prev });
      else if (c.user) items.push({ label: 'Sign out', desc: OFFLINE ? 'Sign out of Google.' : 'Sign out and return to the sign-in screen.', go: () => this.game.save.signOut(), preview: prev });
      else items.push({ label: 'Sign in with Google', desc: 'Cloud saves and your own character.', go: () => this.game.save.signIn(), preview: prev });
      items.push({ label: 'Back', back: true, go: () => this.pop(), preview: prev });
      return { title: 'Profile', build, items };
    };
    return build();
  }

  push(menu) {
    this.stack[this.stack.length - 1].sel = this.sel; // Back returns to the same item
    this.stack.push(menu);
    this.sel = 0;
    this.game.audio?.play('ui-select');
    this.render(false, 'fwd');
  }

  pop() {
    if (this.stack.length < 2) return;
    this.stack.pop();
    this.sel = this.stack[this.stack.length - 1].sel || 0;
    this.game.audio?.play('ui-back');
    this.render(false, 'bwd');
  }

  /** Draw the list. anim: 'in' | 'fwd' | 'bwd' slides the items in; keep: a refresh in place. */
  render(keep = false, anim = '') {
    const m = this.stack[this.stack.length - 1];
    if (!keep || this.sel >= m.items.length) this.sel = Math.min(this.sel, m.items.length - 1);
    while (m.items[this.sel]?.disabled && this.sel < m.items.length - 1) this.sel++;
    this.crumb.textContent = m.title;
    this.crumb.parentElement.classList.toggle('sub', this.stack.length > 1);
    this.listEl.className = `fm-list ${anim}`;
    this.listEl.innerHTML = m.items.map((it, i) => `<li data-i="${i}" style="--i:${i}" class="${i === this.sel ? 'on' : ''} ${it.disabled ? 'off' : ''} ${it.back ? 'back' : ''}">
      <span>${it.label}</span>${it.sub ? `<small>${escHtml(it.sub)}</small>` : ''}</li>`).join('');
    this.placeHl(!anim && keep);
    this.desc.textContent = m.items[this.sel]?.desc || '';
    this.renderHints();
    if (!keep || !this.panelKey?.startsWith('embed')) m.items[this.sel]?.preview?.();
  }

  /** Move the highlight bar under the selected item (a transform, so it animates on the compositor). */
  placeHl(animate = true) {
    const li = this.listEl.children[this.sel];
    if (!li) return;
    this.hl.classList.toggle('snap', !animate);
    this.hl.style.transform = `translateY(${li.offsetTop}px)`;
    this.hl.style.height = `${li.offsetHeight}px`;
    this.hl.classList.toggle('back', li.classList.contains('back'));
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
    this.placeHl(true);
    this.desc.textContent = m.items[i].desc || '';
    this.game.audio?.play('ui-move');
    m.items[i].preview?.();
  }

  choose() {
    const it = this.stack[this.stack.length - 1].items[this.sel];
    if (!it) return;
    this.game.audio?.unlock?.();
    if (it.disabled) return this.game.audio?.play('ui-back');
    if (!it.back) this.game.audio?.play('ui-select');
    const li = this.listEl.children[this.sel];
    li?.classList.remove('pick');
    void li?.offsetWidth;
    li?.classList.add('pick');
    it.go?.();
  }

  key(e) {
    if (e.target.closest?.('input, select, textarea')) return;
    this.front?.classList.remove('pad');
    if (performance.now() - this.menuAt < 250) return;
    if (this.mode === 'signin') {
      if (e.code === 'Enter' || e.code === 'Space') { this.signIn(); e.preventDefault(); }
      return;
    }
    if (this.mode !== 'menu') return;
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
    if ((dir || p.buttons.some((x) => x.pressed)) && this.front) this.front.classList.add('pad');
    if (this.mode === 'signin') {
      if (hit(0)) this.signIn(); // not a user gesture for popups: cloud.signIn falls back to a redirect
    } else if (this.mode === 'menu') {
      if (dir && now > this.padRepeat) {
        this.move(dir);
        this.padRepeat = now + (this.padDir === dir ? 160 : 380);
      }
      if (!dir) this.padRepeat = 0;
      this.padDir = dir;
      if (hit(0)) this.choose();
      if (hit(1)) this.pop();
    }
    this.padPrev = p.buttons.map((x) => x.pressed);
  }

  // ---------------------------------------------------------------- right-hand panel
  /** Replace the panel; key identifies the content so a refresh of the same thing does not re-animate. */
  panelHtml(html, key = html) {
    const same = key === this.panelKey;
    this.panelKey = key;
    this.panel.innerHTML = html;
    this.panel.classList.toggle('empty', !html);
    this.panel.classList.toggle('wide', key.startsWith('embed'));
    if (!same) {
      this.panel.classList.remove('swap');
      void this.panel.offsetWidth;
      this.panel.classList.add('swap');
    }
  }

  media(img, title, sub = '') {
    return `<div class="fp-media" style="background-image:url('${img}')"><div class="fp-cap"><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}</div></div>`;
  }

  previewStory() {
    const l = this.game.save?.latest();
    const me = CAST.find((c) => c.id === 'player');
    this.panelHtml(`${this.media(ART[0], 'Story Mode', 'Three students. One campus.')}
      <div class="fp-pad">
        <div class="castrow">${CAST.map((d, i) => castCard(d, i, d === me && !d.locked ? 'That’s you' : '')).join('')}</div>
        <p>Start as ${escHtml(CAST[0].name)}, then hold <span class="keycap">Q</span> to switch to anyone else, wherever they are on campus.</p>
        ${l ? `<div class="fp-last"><span>Last played</span><b>${slotName(l[0])}</b> · ${savedDate(l[1].savedAt)} · ${escHtml(l[1].summary?.place || '')}</div>` : ''}
      </div>`, 'story');
  }

  previewContinue() {
    const l = this.game.save?.latest();
    if (!l) return this.previewNew();
    this.panelHtml(`<div class="fp-pad"><h3>Continue</h3>${slotCard(l[0], l[1], '', true)}</div>`, `slot-${l[0]}`);
  }

  previewNew() {
    const any = this.game.save?.slots().some(([, s]) => s);
    const d = CAST[0];
    this.panelHtml(`${this.media(ART[3], 'New Game', 'A fresh start on campus')}
      <div class="fp-pad">
        <div class="fp-who"><img src="${portrait(d, 128)}" alt="" style="border-color:${castColor(d, 0)}"><div><b style="color:${castColor(d, 0)}">${escHtml(d.name)}</b><span>${escHtml(d.tag || '')}</span></div></div>
        <p>${escHtml(d.blurb || '')}</p>
        <p class="note">${any ? 'Your saved games are kept: save over a slot only when you want to.' : 'Save from the pause menu (<span class="keycap">Esc</span>, GAME tab).'}</p>
      </div>`, 'new');
  }

  previewSlots() {
    const s = this.game.save;
    if (!s) return this.panelHtml('');
    const list = s.slots().filter(([id, x]) => x || MANUAL.includes(id));
    this.panelHtml(`<div class="fp-pad"><h3>Saved games</h3><div class="slotlist">${list.map(([id, x]) => (x
      ? `<div class="slotline"><i style="background-image:url('${escHtml(slotThumb(id, x))}')"></i><div><b>${slotName(id)}</b><span>${escHtml(x.summary?.character || '')} · ${escHtml(x.summary?.place || '')}</span><small>${savedDate(x.savedAt)} · ${playTime(x.summary?.playTime)}</small></div></div>`
      : `<div class="slotline empty"><i></i><div><b>${slotName(id)}</b><span>Empty</span></div></div>`)).join('')}</div></div>`, 'slots');
  }

  previewProfile() {
    const c = this.cloud;
    if (!c) return this.panelHtml('');
    const u = c.user;
    const me = CAST.find((x) => x.id === 'player');
    const n = this.game.save?.slots().filter(([, s]) => s).length || 0;
    const photo = u?.photo ? `<img src="${escHtml(u.photo)}" alt="" referrerpolicy="no-referrer">` : `<span>${escHtml((u?.name || '?')[0].toUpperCase())}</span>`;
    const body = !c.configured
      ? '<p>Cloud saves are not set up in this build, so your progress is saved in this browser only.</p>'
      : u
        ? `<p>Every save also goes to your Google account; the newest copy of each slot wins and the other is kept as a backup.</p>
           ${me ? `<div class="fp-who"><img src="${portrait(me, 128)}" alt="" style="border-color:${castColor(me, 2)}"><div><b style="color:${castColor(me, 2)}">${escHtml(me.name)}</b><span>Your character · unlocked</span></div></div>` : ''}`
        : `<p>Playing offline: saves stay in this browser${me ? ` and ${escHtml(names().join(' and '))} are the only playable students` : ''}. Sign in with Google for cloud saves and your own character.</p>`;
    this.panelHtml(`<div class="fp-pad fp-profile">
        <div class="pf-head"><i class="pf-av">${photo}</i><div><b>${escHtml(u ? u.name : c.configured ? 'Guest' : 'Offline')}</b><span class="pf-state ${c.status}"><i class="dot"></i>${escHtml(c.label())}</span></div></div>
        ${body}
        <div class="pf-stats"><div><b>${n}</b><span>Saved games</span></div><div><b>${u ? 'Cloud' : 'Local'}</b><span>Storage</span></div><div><b>${CAST.filter((x) => !x.locked).length}/${CAST.length}</b><span>Characters</span></div></div>
      </div>`, `profile-${c.status}-${u?.uid || ''}`);
  }

  /** Reuse the pause menu's settings / credits tabs inside the panel (interactive when picked). */
  panelFrom(tab, focus = false) {
    const menu = this.game.menu;
    this.panelHtml(`${tab === 'credits' ? this.media(POSTER, 'Credits', 'Made in Lahore') : ''}<div class="pause embedded"><main></main></div>`, `embed-${tab}`);
    const main = this.panel.querySelector('main');
    if (menu?.[`tab_${tab}`]) menu[`tab_${tab}`](main);
    else main.innerHTML = `<div class="tab"><h2>${tab}</h2></div>`;
    if (focus) this.panel.querySelector('select, input')?.focus();
  }

  /** Cheap rendering behind the flyover fallback: lower pixel ratio, frozen shadows. */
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

  // ---------------------------------------------------------------- per frame (Game.frame, state 'title')
  /** Moves the title camera; returns true when the frame should be rendered. */
  frame(dt) {
    if (this.mode === 'legal' || this.mode === 'loading' || this.mode === 'press') {
      // the screen is covered: render once so shaders compile before the reveal, then idle
      if (this.warm) return false;
      this.warm = true;
      return true;
    }
    if (this.mode === 'menu' || this.mode === 'signin') this.pad();
    if (!this.flyover) return false; // the artwork covers the screen: nothing 3D to draw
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
    if (this.needsSignIn) return this.showSignIn();
    this.mode = 'leaving';
    g.input.lock(); // we are inside a click / key handler: the browser allows the lock now
    removeEventListener('keydown', this.onKey);
    removeEventListener('mousemove', this.onAnyMouse);
    await fadeTo(1, 600);
    this.bg.stop();
    this.front.remove();
    this.front = null;
    if (this.flyover) this.menuEnd(g);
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
    const g = this.game;
    g.current = 0; // a new game starts as the first of the cast
    const p = g.player;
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
    card.querySelector('b').textContent = CAST[0].name.toUpperCase();
    card.querySelector('b').style.color = castColor(CAST[0], 0);
    card.querySelector('span').textContent = CAST[0].tag || '';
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
