// Pause menu: MAP (pan / zoom / waypoints), BRIEF, STATS, SETTINGS, CONTROLS, CHARACTERS, GAME
// (save / load slots, sign in for cloud saves; built by save.js), CREDITS.
// Esc or P toggles it (or losing pointer lock while playing); M opens it on the map. Works with
// mouse, keyboard (Q/E switch tabs, WASD and +/- move the map, Enter sets a waypoint) and gamepad
// (LB/RB tabs, sticks pan, triggers zoom, A waypoint, X clear, B/Start resume).
import { BINDINGS } from '../core/input.js';
import { CAST } from '../player/character.js';
import { saveSettings } from '../ui/settings.js';
import { mapCanvas, mapLabels, collectBlips, drawBlip, drawArrow, whereText, placeAt, shortName, posOf, SCALE } from '../ui/mapdata.js';
import { portrait } from '../ui/portrait.js';
import { castColor } from './switcher.js';

const TABS = [['map', 'Map'], ['brief', 'Brief'], ['stats', 'Stats'], ['settings', 'Settings'], ['controls', 'Controls'], ['characters', 'Characters'], ['game', 'Game'], ['credits', 'Credits']];

export default class Menu {
  constructor(game) {
    this.game = game;
    this.el = null;
    this.tab = 'map';
    this.view = null; // {x, z, zoom} for the map, kept between openings
    this.padPrev = [];
    this.onKey = (e) => this.key(e);
  }

  init(game) {
    // browsers swallow Esc while the pointer is locked and just drop the lock: treat that as pause
    document.addEventListener('pointerlockchange', () => {
      if (!document.pointerLockElement && game.state === 'play' && !this.el) this.open();
    });
  }

  get isOpen() { return !!this.el; }

  open(tab = 'map') {
    const game = this.game;
    if (this.el) return this.select(tab);
    if (game.state === 'title') return;
    this.prev = game.state === 'paused' ? 'play' : game.state;
    game.state = 'paused';
    game.input.unlock();
    this.openedAt = performance.now();
    const el = (this.el = document.createElement('div'));
    el.className = 'pause';
    el.innerHTML = `
      <header>
        <div class="ph-title"><div class="logo"><span class="g">GTA</span><span class="l">LUMS</span></div><span class="ph-mode">Story Mode</span></div>
        <div class="who"></div>
      </header>
      <nav><span class="keycap navkey" data-d="-1">Q</span>${TABS.map(([id, n]) => `<button data-tab="${id}">${n}</button>`).join('')}<span class="keycap navkey" data-d="1">E</span></nav>
      <main></main>
      <footer></footer>`;
    document.body.appendChild(el);
    el.querySelector('nav').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) this.select(b.dataset.tab);
      const k = e.target.closest('.navkey');
      if (k) this.cycle(+k.dataset.d);
    });
    this.who();
    addEventListener('keydown', this.onKey);
    this.select(tab, true);
    game.audio?.play('ui-select');
  }

  close(relock = false) {
    const game = this.game;
    if (!this.el) return;
    removeEventListener('keydown', this.onKey);
    removeEventListener('resize', this.onResize);
    this.el.remove();
    this.el = null;
    this.map = null;
    game.state = this.prev || 'play';
    if (relock) game.input.lock(); // needs a user gesture; otherwise the next click on the game relocks
    game.audio?.play('ui-back');
  }

  /** Close from inside a key handler: lock now (it is a user gesture), change state on the next frame. */
  key(e) {
    if (!this.el) return;
    if (e.target.closest?.('input, select, textarea')) return; // typing in a form (GAME tab sign-in)
    const fresh = performance.now() - this.openedAt < 300;
    if ((e.code === 'Escape' || e.code === 'KeyP') && !fresh) {
      this.game.input.lock();
      this.closing = true;
    } else if (e.code === 'KeyQ') this.cycle(-1);
    else if (e.code === 'KeyE') this.cycle(1);
    else if (this.tab === 'map' && this.map) {
      const m = this.map, step = 60 / m.zoom;
      if (e.code === 'KeyW' || e.code === 'ArrowUp') this.pan(0, -step);
      else if (e.code === 'KeyS' || e.code === 'ArrowDown') this.pan(0, step);
      else if (e.code === 'KeyA' || e.code === 'ArrowLeft') this.pan(-step, 0);
      else if (e.code === 'KeyD' || e.code === 'ArrowRight') this.pan(step, 0);
      else if (e.code === 'Equal' || e.code === 'NumpadAdd') this.zoomBy(1.25);
      else if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.zoomBy(0.8);
      else if (e.code === 'Enter') this.setWaypoint(this.view.x, this.view.z);
      else if (e.code === 'Backspace' || e.code === 'Delete') this.clearWaypoint();
    }
  }

  cycle(d) {
    const i = TABS.findIndex(([id]) => id === this.tab);
    this.select(TABS[(i + d + TABS.length) % TABS.length][0]);
  }

  select(tab, silent = false) {
    if (!this.el) return;
    this.tab = tab;
    this.el.classList.toggle('maptab', tab === 'map'); // the map fills the screen under the header
    for (const b of this.el.querySelectorAll('nav button')) b.classList.toggle('on', b.dataset.tab === tab);
    const main = this.el.querySelector('main');
    main.innerHTML = '';
    this.map = null;
    removeEventListener('resize', this.onResize);
    this[`tab_${tab}`](main);
    this.footer();
    if (!silent) this.game.audio?.play('ui-move');
  }

  /** GTA-style header: who you are playing, the time, cash and where you are, with the portrait. */
  who() {
    const g = this.game, p = g.player;
    this.el.querySelector('.who').innerHTML = `<div class="who-txt">
        <b style="color:${castColor(p.def, g.current)}">${p.def.name}</b>
        <span>${g.atmosphere.clock()} <i>·</i> <em>Rs. ${Math.round(g.cash).toLocaleString('en-US')}</em></span>
        <small>${whereText(g.world, p.pos.x, p.pos.z)}</small>
      </div>
      <img class="who-pic" src="${portrait(p.def, 128)}" alt="" style="border-color:${castColor(p.def, g.current)}">`;
  }

  footer() {
    const hints = [['Esc', 'Resume'], ['Q / E', 'Switch tab']];
    if (this.tab === 'map') hints.push(['Click', 'Set waypoint'], ['Right click', 'Clear'], ['Drag / WASD', 'Pan'], ['Wheel / + -', 'Zoom']);
    const f = this.el.querySelector('footer');
    f.innerHTML = hints.map(([k, t]) => `<span><span class="keycap">${k}</span> ${t}</span>`).join('') + '<button class="btn resume">Resume</button>';
    f.querySelector('.resume').onclick = () => this.close(true);
  }

  // ---------------------------------------------------------------- per frame (runs while paused)
  afterRender(dt, game) {
    if (!this.el) return;
    if (this.closing) {
      this.closing = false;
      this.close(false);
      return;
    }
    // gamepad
    const pad = game.input.pad;
    if (pad) {
      const b = (i) => !!pad.buttons[i]?.pressed;
      const hit = (i) => b(i) && !this.padPrev[i];
      if ((hit(1) || hit(9)) && performance.now() - this.openedAt > 300) return this.close(false);
      if (hit(4)) this.cycle(-1);
      if (hit(5)) this.cycle(1);
      if (this.tab === 'map' && this.map) {
        const [ax, ay] = [pad.axes[0] || 0, pad.axes[1] || 0];
        if (Math.hypot(ax, ay) > 0.2) this.pan((ax * 500 * dt) / this.view.zoom, (ay * 500 * dt) / this.view.zoom);
        const zt = (pad.buttons[7]?.value || 0) - (pad.buttons[6]?.value || 0);
        if (Math.abs(zt) > 0.1) this.zoomBy(1 + zt * dt * 2);
        if (hit(0)) this.setWaypoint(this.view.x, this.view.z);
        if (hit(2)) this.clearWaypoint();
        this.map.cursor = true;
      }
      this.padPrev = pad.buttons.map((x) => x.pressed);
    }
    if (this.map?.dirty) this.drawMap();
  }

  // ---------------------------------------------------------------- MAP
  tab_map(main) {
    const g = this.game;
    const wrap = document.createElement('div');
    wrap.className = 'mapview';
    wrap.innerHTML = `<canvas></canvas>
      <div class="legend">
        <div><i style="background:#fff;border-radius:50%"></i>You</div>
        ${CAST.map((c, i) => (c.locked ? '' : `<div><i style="background:${castColor(c, i)};border-radius:50%"></i>${c.name}</div>`)).join('')}
        <div><i style="background:#d8d8d8"></i>Vehicle</div>
        <div><i style="background:#93e27c;transform:rotate(45deg) scale(.8)"></i>Weapon</div>
        <div><i style="background:#f0c25a;border-radius:50%"></i>Mission</div>
        <div><i style="background:#f0c25a;height:4px;vertical-align:3px"></i>GPS route</div>
        <div><i style="background:#b3582f"></i>Campus building</div>
        <div><i style="background:#4b4a47"></i>DHA</div>
        <div><i style="background:#4c6a37"></i>Lawn</div>
        <div><i style="background:#3f8a49"></i>Pitch</div>
        <div><i style="background:#55575c"></i>Parking</div>
        <div><i style="background:#8a8984"></i>Road</div>
        <div><i style="background:#b8a582"></i>Footway</div>
        <div><i style="background:none;border:2px solid #e6d6b0"></i>Campus wall</div>
      </div>
      <div class="mapinfo"></div>`;
    main.appendChild(wrap);
    const cv = wrap.querySelector('canvas');
    const p = g.player;
    if (!this.view) this.view = { x: p.pos.x, z: p.pos.z, zoom: 1.4 };
    else { this.view.x = p.pos.x; this.view.z = p.pos.z; }
    this.base = mapCanvas(g.world);
    this.labels ||= mapLabels(g.world);
    this.map = { cv, wrap, info: wrap.querySelector('.mapinfo'), dirty: true, hover: null };
    this.onResize = () => this.sizeMap();
    addEventListener('resize', this.onResize);
    this.sizeMap();

    // mouse: drag to pan, click to set, right click / click on the waypoint to clear, wheel to zoom
    let down = null;
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('mousedown', (e) => {
      down = { x: e.clientX, y: e.clientY, vx: this.view.x, vz: this.view.z, button: e.button, moved: false };
      wrap.style.cursor = 'grabbing';
    });
    cv.addEventListener('mousemove', (e) => {
      const r = cv.getBoundingClientRect();
      this.map.hover = this.toWorld(e.clientX - r.left, e.clientY - r.top);
      if (down) {
        const dx = e.clientX - down.x, dy = e.clientY - down.y;
        if (Math.hypot(dx, dy) > 4) down.moved = true;
        if (down.moved) {
          this.view.x = down.vx - dx / this.view.zoom;
          this.view.z = down.vz - dy / this.view.zoom;
        }
      }
      this.map.cursor = false;
      this.map.dirty = true;
    });
    const up = (e) => {
      if (!down || !this.map) return;
      wrap.style.cursor = '';
      if (!down.moved) {
        const r = cv.getBoundingClientRect();
        const w = this.toWorld(e.clientX - r.left, e.clientY - r.top);
        const wp = g.waypoint;
        const nearWp = wp && Math.hypot(wp.x - w.x, wp.z - w.z) * this.view.zoom < 14;
        if (down.button === 2 || nearWp) this.clearWaypoint();
        else if (down.button === 0) this.setWaypoint(w.x, w.z);
      }
      down = null;
    };
    cv.addEventListener('mouseup', up);
    cv.addEventListener('mouseleave', () => { down = null; wrap.style.cursor = ''; });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      const before = this.toWorld(e.clientX - r.left, e.clientY - r.top);
      this.zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2, false);
      const after = this.toWorld(e.clientX - r.left, e.clientY - r.top);
      // keep the point under the cursor fixed
      this.view.x += before.x - after.x;
      this.view.z += before.z - after.z;
      this.map.dirty = true;
    }, { passive: false });
  }

  sizeMap() {
    const m = this.map;
    if (!m) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = m.wrap.clientWidth, h = m.wrap.clientHeight;
    m.w = w;
    m.h = h;
    m.dpr = dpr;
    m.cv.width = w * dpr;
    m.cv.height = h * dpr;
    m.cv.style.width = `${w}px`;
    m.cv.style.height = `${h}px`;
    m.dirty = true;
  }

  toWorld(sx, sy) {
    const m = this.map, v = this.view;
    return { x: v.x + (sx - m.w / 2) / v.zoom, z: v.z + (sy - m.h / 2) / v.zoom };
  }
  pan(dx, dz) {
    this.view.x += dx;
    this.view.z += dz;
    if (this.map) this.map.dirty = true;
  }
  zoomBy(f, mark = true) {
    this.view.zoom = Math.max(0.3, Math.min(8, this.view.zoom * f));
    if (this.map && mark) this.map.dirty = true;
  }
  setWaypoint(x, z) {
    const g = this.game;
    g.waypoint = { x, z };
    g.hud?.gps?.update(0, g); // route now, the HUD does not update while paused
    g.audio?.play('ui-select');
    if (this.map) this.map.dirty = true;
  }
  clearWaypoint() {
    const g = this.game;
    if (!g.waypoint) return;
    g.waypoint = null;
    g.hud?.gps?.update(0, g);
    g.audio?.play('ui-back');
    if (this.map) this.map.dirty = true;
  }

  drawMap() {
    const m = this.map, v = this.view, g = this.game, base = this.base;
    m.dirty = false;
    const c = m.cv.getContext('2d');
    c.setTransform(m.dpr, 0, 0, m.dpr, 0, 0);
    c.fillStyle = '#1d1f22';
    c.fillRect(0, 0, m.w, m.h);
    c.save();
    c.translate(m.w / 2, m.h / 2);
    c.scale(v.zoom / SCALE, v.zoom / SCALE);
    c.imageSmoothingEnabled = v.zoom < 3;
    c.drawImage(base.canvas, -(v.x - base.x0) * SCALE, -(v.z - base.z0) * SCALE);
    c.restore();
    const S = (x, z) => [m.w / 2 + (x - v.x) * v.zoom, m.h / 2 + (z - v.z) * v.zoom];

    // GPS route
    const path = g.hud?.gps?.path;
    if (path && path.length > 1) {
      c.lineCap = c.lineJoin = 'round';
      for (const [w, col] of [[6, 'rgba(0,0,0,.6)'], [3.5, '#f0c25a']]) {
        c.lineWidth = w;
        c.strokeStyle = col;
        c.beginPath();
        path.forEach(([x, z], i) => { const [a, b] = S(x, z); if (i) c.lineTo(a, b); else c.moveTo(a, b); });
        c.stroke();
      }
    }

    // labels, biggest first, skipping overlaps
    const boxes = [];
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const l of this.labels) {
      if (!l.big && v.zoom < 1.6) continue;
      if (v.zoom < 0.55) continue;
      const [x, y] = S(l.x, l.z);
      if (x < -100 || y < -20 || x > m.w + 100 || y > m.h + 20) continue;
      const fs = l.big ? 13 : 11;
      c.font = `${l.big ? 700 : 600} ${fs}px system-ui, sans-serif`;
      const w = c.measureText(l.name).width + 6;
      const bx = [x - w / 2, y - fs / 2 - 2, x + w / 2, y + fs / 2 + 2];
      if (boxes.some((o) => bx[0] < o[2] && bx[2] > o[0] && bx[1] < o[3] && bx[3] > o[1])) continue;
      boxes.push(bx);
      c.lineWidth = 3;
      c.strokeStyle = 'rgba(0,0,0,.8)';
      c.strokeText(l.name, x, y);
      c.fillStyle = l.big ? '#fff' : '#e6ddc8';
      c.fillText(l.name, x, y);
    }

    // wanted search area
    const W = g.wanted;
    if (W?.searching && W.searchCentre && W.searchRadius) {
      const [x, y] = S(W.searchCentre.x, W.searchCentre.z);
      c.fillStyle = 'rgba(224,70,60,.25)';
      c.strokeStyle = 'rgba(90,166,230,.8)';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(x, y, W.searchRadius * v.zoom, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }

    const bs = Math.max(1, Math.min(1.6, 0.8 + v.zoom * 0.25));
    for (const b of collectBlips(g)) {
      const [x, y] = S(b.x, b.z);
      drawBlip(c, b, x, y, bs, -(b.heading || 0));
      if (b.kind === 'char') {
        c.font = '700 12px system-ui, sans-serif';
        c.lineWidth = 3;
        c.strokeStyle = '#000';
        c.strokeText(b.label, x, y - 14 * bs);
        c.fillStyle = b.color;
        c.fillText(b.label, x, y - 14 * bs);
      }
    }
    const p = g.player;
    const pp = p.vehicle ? posOf(p.vehicle) || p.pos : p.pos;
    const [px, py] = S(pp.x, pp.z);
    drawArrow(c, px, py, -(p.vehicle?.heading ?? p.heading), 1.4, '#fff');

    // gamepad cursor in the centre
    if (m.cursor) {
      c.strokeStyle = '#fff';
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(m.w / 2 - 10, m.h / 2); c.lineTo(m.w / 2 + 10, m.h / 2);
      c.moveTo(m.w / 2, m.h / 2 - 10); c.lineTo(m.w / 2, m.h / 2 + 10);
      c.stroke();
    }

    const here = whereText(g.world, pp.x, pp.z);
    const hv = m.cursor ? { x: v.x, z: v.z } : m.hover;
    const hp = hv && placeAt(g.world, hv.x, hv.z);
    m.info.innerHTML = `You are at <b>${here}</b>${hp ? ` · Pointer: <b>${shortName(hp.name)}</b>` : ''}${g.waypoint ? ` · Waypoint ${Math.round(Math.hypot(g.waypoint.x - pp.x, g.waypoint.z - pp.z))} m away` : ''}`;
  }

  // ---------------------------------------------------------------- BRIEF
  tab_brief(main) {
    const g = this.game;
    const log = (g.hud?.log || []).slice().reverse();
    const obj = g.missions?.objective;
    main.innerHTML = `<div class="tab">
      <h2>Brief</h2>
      ${obj ? `<h3>Current objective</h3><p>${obj}</p>` : ''}
      <h3>Recent</h3>
      ${log.length ? log.map((l) => `<div class="row"><span>${l.html}</span><span>${l.time}</span></div>`).join('') : '<p>Nothing yet. Go and do something.</p>'}
    </div>`;
  }

  // ---------------------------------------------------------------- STATS
  tab_stats(main) {
    const s = this.game.stats;
    const t = Math.floor(s.playTime);
    const time = `${Math.floor(t / 3600)}h ${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}m ${String(t % 60).padStart(2, '0')}s`;
    const km = (m) => `${(m / 1000).toFixed(2)} km`;
    const acc = s.shots ? `${Math.round((100 * s.hits) / s.shots)}%` : '–';
    const rows = [
      ['Time played', time], ['Distance on foot', km(s.distanceFoot)], ['Distance driven', km(s.distanceDriven)], ['Jumps', s.jumps],
      ['Shots fired', s.shots], ['Hits', s.hits], ['Accuracy', acc], ['Kills', s.kills],
      ['Cars stolen', s.carsStolen], ['Crashes', s.crashes], ['Explosions', s.explosions], ['Deaths', s.deaths],
      ['Busted', s.busted], ['Highest wanted level', '★'.repeat(s.maxStars) || '–'],
      ['Missions passed', this.game.missions?.passedCount ?? 0], ['Cash', `Rs. ${Math.round(this.game.cash).toLocaleString('en-US')}`],
    ];
    main.innerHTML = `<div class="tab"><h2>Stats</h2><div class="grid2">${rows.map(([a, b]) => `<div class="row"><span>${a}</span><span>${b}</span></div>`).join('')}</div></div>`;
  }

  // ---------------------------------------------------------------- SETTINGS
  tab_settings(main) {
    const g = this.game, s = g.settings;
    main.innerHTML = `<div class="tab settings">
      <h2>Settings</h2>
      <div class="grid2">
        <div>
          <h3>Graphics</h3>
          <label class="row"><span>Quality</span><select data-k="quality">
            ${['low', 'medium', 'high', 'ultra'].map((q) => `<option value="${q}" ${s.quality === q ? 'selected' : ''}>${q[0].toUpperCase() + q.slice(1)}</option>`).join('')}
          </select></label>
          <div class="row note-row"><span class="note">Quality applies after a reload.</span><button class="btn small reload">Reload now</button></div>
          <label class="row"><span>Field of view <em data-v="fov"></em></span><input type="range" data-k="fov" min="50" max="85" step="1"></label>
          <label class="row"><span>Time of day <em data-v="hour"></em></span><input type="range" data-k="hour" min="0" max="23.75" step="0.25"></label>
          <label class="row"><span>Clock speed <em data-v="timeScale"></em></span><input type="range" data-k="timeScale" min="0" max="4" step="0.25"></label>
          <label class="row"><span>Weather</span><select data-k="weather">${['auto', 'clear', 'smog', 'rain'].map((w) => `<option value="${w}" ${s.weather === w ? 'selected' : ''}>${w[0].toUpperCase() + w.slice(1)}</option>`).join('')}</select></label>
          <label class="row"><span>FPS counter</span><input type="checkbox" data-k="showFps"></label>
          <label class="row"><span>Rotate minimap with camera</span><input type="checkbox" data-k="minimapRotate"></label>
        </div>
        <div>
          <h3>Controls</h3>
          <label class="row"><span>Mouse sensitivity <em data-v="sensitivity"></em></span><input type="range" data-k="sensitivity" min="0.2" max="3" step="0.05"></label>
          <label class="row"><span>Invert look Y</span><input type="checkbox" data-k="invertY"></label>
          <h3>Audio</h3>
          <label class="row"><span>Volume <em data-v="volume"></em></span><input type="range" data-k="volume" min="0" max="1" step="0.05"></label>
          <label class="row"><span>Radio / music <em data-v="music"></em></span><input type="range" data-k="music" min="0" max="1" step="0.05"></label>
        </div>
      </div>
    </div>`;
    const fmt = { fov: (v) => `${v}°`, hour: () => g.atmosphere.clock(), sensitivity: (v) => `${(+v).toFixed(2)}x`, volume: (v) => `${Math.round(v * 100)}%`, music: (v) => `${Math.round(v * 100)}%`, timeScale: (v) => (+v ? `${Math.round(48 / v)} min/day` : 'Stopped') };
    const show = (k, v) => {
      const em = main.querySelector(`[data-v="${k}"]`);
      if (em) em.textContent = fmt[k](v);
    };
    for (const inp of main.querySelectorAll('[data-k]')) {
      const k = inp.dataset.k;
      const val = k === 'hour' ? g.atmosphere.hour : s[k];
      if (inp.type === 'checkbox') inp.checked = !!val;
      else inp.value = val;
      if (fmt[k]) show(k, val);
      inp.addEventListener('input', () => {
        const v = inp.type === 'checkbox' ? inp.checked : inp.type === 'range' ? +inp.value : inp.value;
        if (k === 'hour') {
          g.atmosphere.set(v);
        } else {
          s[k] = v;
          this.apply(k, v);
          saveSettings(s);
        }
        if (fmt[k]) show(k, v);
        if (inp.type !== 'range') g.audio?.play('ui-move');
      });
    }
    main.querySelector('.reload').onclick = () => location.reload();
  }

  /** Apply a setting live where we can. */
  apply(k, v) {
    const g = this.game;
    if (k === 'sensitivity') g.cam.sens = 0.0022 * v;
    if (k === 'fov') g.cam.fov = v;
    if (k === 'timeScale') g.atmosphere?.setTimeScale?.(v);
    if (k === 'weather' && g.atmosphere) { g.atmosphere.weatherMode = v; g.atmosphere.setWeather(v); } // pinned unless 'auto'
    // volume / music: the audio system reads game.settings every frame; showFps / minimapRotate: the HUD does
  }

  // ---------------------------------------------------------------- CONTROLS
  tab_controls(main) {
    const names = {
      forward: 'Move forward', back: 'Move back', left: 'Move left', right: 'Move right', sprint: 'Sprint', jump: 'Jump', walk: 'Walk',
      enter: 'Enter / exit vehicle', wheel: 'Weapon wheel (hold)', switcher: 'Switch character (hold)', map: 'Map', pause: 'Pause menu',
      reload: 'Reload / next radio station', horn: 'Horn', handbrake: 'Handbrake', camera: 'Camera', phone: 'Phone', time: 'Advance time', debug: 'Debug inspector',
    };
    const key = (c) => ({ Space: 'Space', Escape: 'Esc', Backquote: '`', ShiftLeft: 'Shift', ShiftRight: 'R Shift', AltLeft: 'Alt', ControlLeft: 'Ctrl', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Tab: 'Tab' })[c] || c.replace(/^Key|^Digit/, '');
    const kb = Object.entries(BINDINGS).map(([a, ks]) => [names[a] || a, ks.map((k) => `<span class="keycap">${key(k)}</span>`).join(' ')]);
    kb.push(['Fire', '<span class="keycap">LMB</span>'], ['Aim', '<span class="keycap">RMB</span>'], ['Look', 'Mouse'], ['Cycle weapon in wheel / radio', '<span class="keycap">Wheel</span>']);
    const pad = [
      ['Move', 'Left stick'], ['Look', 'Right stick'], ['Jump / handbrake', 'A'], ['Sprint', 'B or L3'], ['Reload', 'X'], ['Enter / exit vehicle', 'Y'],
      ['Weapon wheel (hold)', 'LB'], ['Switch character (hold)', 'LB + RB'], ['Fire', 'RT'], ['Aim', 'LT'], ['Horn', 'R3'], ['Pause', 'Start'], ['Map', 'Back'],
      ['Menu tabs', 'LB / RB'], ['Map: waypoint / clear', 'A / X'], ['Map: zoom', 'LT / RT'],
    ];
    const rows = (list) => list.map(([a, b]) => `<div class="row"><span>${a}</span><span>${b}</span></div>`).join('');
    main.innerHTML = `<div class="tab"><h2>Controls</h2><div class="grid2"><div><h3>Keyboard and mouse</h3>${rows(kb)}</div><div><h3>Gamepad</h3>${rows(pad)}</div></div></div>`;
  }

  // ---------------------------------------------------------------- CHARACTERS
  tab_characters(main) {
    const g = this.game;
    main.innerHTML = `<div class="tab"><h2>Characters</h2><div class="cards">${g.players.map((p, i) => {
      const d = p.def;
      if (d.locked) {
        return `<div class="card charcard locked">
          <div class="cc-pic"><img src="${portrait(d, 160)}" alt=""><i class="lock"></i></div>
          <b>Locked</b><div class="tagline">Your own character</div>
          <p>Sign in with Google to unlock the third student. They take your name.</p>
        </div>`;
      }
      const status = i === g.current ? 'You are playing as them' : p.vehicle ? `Driving near ${whereText(g.world, p.pos.x, p.pos.z)}` : `Hanging around ${whereText(g.world, p.pos.x, p.pos.z)}`;
      return `<div class="card charcard" style="border-top-color:${castColor(d, i)}">
        <div class="cc-pic"><img src="${portrait(d, 160)}" alt=""></div>
        <b style="color:${castColor(d, i)}">${d.name}</b><div class="tagline">${d.tag || ''}</div>
        <p>${d.blurb || ''}</p>
        <div class="row"><span>Status</span><span>${status}</span></div>
        <div class="row"><span>Health</span><span>${Math.round(p.health)}%</span></div>
        ${i !== g.current && g.switcher ? `<button class="btn" data-sw="${i}">Switch to ${d.name}</button>` : ''}
      </div>`;
    }).join('')}</div></div>`;
    for (const b of main.querySelectorAll('[data-sw]')) {
      b.onclick = () => {
        const i = +b.dataset.sw;
        this.close(true);
        g.switcher?.switchTo(i);
      };
    }
  }

  // ---------------------------------------------------------------- GAME (saves, profile)
  tab_game(main) {
    if (this.game.save) this.game.save.tabGame(main, this);
    else main.innerHTML = '<div class="tab"><h2>Game</h2><p>Saving is not available in this build.</p></div>';
  }

  // ---------------------------------------------------------------- CREDITS
  tab_credits(main) {
    main.innerHTML = `<div class="tab">
      <h2>Credits</h2>
      <p><b>GTA LUMS</b> is a fan-made game for friends. It is not affiliated with, endorsed by or connected to LUMS (Lahore University of Management Sciences) or Rockstar Games. All names, logos and art in the game are original or parody.</p>
      <h3>Map data</h3>
      <p>Buildings, roads, paths and areas © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>, available under the Open Database License (ODbL).</p>
      <h3>Imagery</h3>
      <p>Tree positions were traced from Esri World Imagery (© Esri and its data providers), used only as a reference for placing trees.</p>
      <h3>Built with</h3>
      <p><a href="https://threejs.org" target="_blank" rel="noopener">three.js</a> (MIT) for rendering, <a href="https://rapier.rs" target="_blank" rel="noopener">Rapier</a> (Apache 2.0) for physics, and <a href="https://vite.dev" target="_blank" rel="noopener">Vite</a>. All sound and music is synthesised in the browser.</p>
    </div>`;
  }
}
