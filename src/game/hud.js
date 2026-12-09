// The heads-up display: rotating minimap with blips and GPS, health/armour/stamina bars, weapon,
// cash, wanted stars, clock, location banner, speedometer, reticle, hurt vignette, big banners,
// notifications and an FPS counter. Kept cheap: the minimap redraws at most 30 times a second from
// a pre-rendered map canvas, and DOM text is only touched when it changes.
import { mapCanvas, SCALE, Gps, collectBlips, drawBlip, drawArrow, placeAt, areaName, shortName, posOf } from '../ui/mapdata.js';
import { ownedWeapons, currentId, ammoText, weaponIcon } from '../ui/weapons.js';

const MM_W = 250, MM_H = 170;

export default class Hud {
  constructor(game) {
    this.game = game;
    this.el = document.getElementById('hud');
    this.log = []; // [{time, html}] for the pause menu's BRIEF tab
    // last value written per element, to avoid layout thrash (separate maps per kind of write)
    this.cache = new Map();
    this.cls = new Map();
    this.vis = new Map();
    this.mmTimer = 0;
    this.frames = 0;
    this.fpsT = 0;
    this.placeT = 0;
    this.place = undefined;
    this.lastHealth = 100;
    this.lastCash = game.cash;
  }

  init(game) {
    this.base = mapCanvas(game.world);
    this.gps = new Gps(game.world);
    const root = (this.root = document.createElement('div'));
    root.className = 'hudroot';
    root.innerHTML = `
      <div class="vignette"></div>
      <div class="minimap"><canvas></canvas></div>
      <div class="bars"><i class="hp"><b></b></i><i class="ar"><b></b></i><i class="st"><b></b></i></div>
      <div class="topright">
        <div class="weapon"><span class="ammo"></span><span class="wicon"></span></div>
        <div class="cash"></div>
        <div class="cashdelta"></div>
        <div class="stars"></div>
        <div class="clock"></div>
      </div>
      <div class="location"><div class="a"></div><div class="b"></div></div>
      <div class="speedo"><div><span class="v">0</span><span class="u">km/h</span></div><div class="n"></div></div>
      <div class="help"></div>
      <div class="feed"></div>
      <div class="reticle"></div>
      <div class="fps"></div>`;
    this.el.appendChild(root);
    const $ = (s) => root.querySelector(s);
    this.$ = {
      vignette: $('.vignette'), mm: $('.minimap canvas'), hp: $('.bars .hp b'), ar: $('.bars .ar b'), st: $('.bars .st b'), hpBox: $('.bars .hp'),
      ammo: $('.weapon .ammo'), wicon: $('.weapon .wicon'), weapon: $('.weapon'), cash: $('.cash'), cashdelta: $('.cashdelta'), stars: $('.stars'), clock: $('.clock'),
      loc: $('.location'), locA: $('.location .a'), locB: $('.location .b'), speedo: $('.speedo'), speedV: $('.speedo .v'), speedN: $('.speedo .n'),
      help: $('.help'), feed: $('.feed'), reticle: $('.reticle'), fps: $('.fps'),
    };
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.dpr = dpr;
    this.$.mm.width = MM_W * dpr;
    this.$.mm.height = MM_H * dpr;
    this.$.mm.style.width = `${MM_W}px`;
    this.$.mm.style.height = `${MM_H}px`;
    this.mmCtx = this.$.mm.getContext('2d');
    this.$.help.style.opacity = 0;
    this.$.loc.style.opacity = 0;
    this.$.speedo.style.display = 'none';

    // spinning save icon, outside .hudroot so it also shows under the pause menu
    this.saveEl = document.createElement('div');
    this.saveEl.className = 'saveicon';
    this.saveEl.innerHTML = '<span>Saving</span><i></i>';
    this.el.appendChild(this.saveEl);

    game.hudApi = {
      saving: (ms) => this.saving(ms),
      help: (html, ms) => this.help(html, ms),
      banner: (title, sub, kind, ms) => this.banner(title, sub, kind, ms),
      feed: (text) => this.feed(text),
    };
  }

  /** The debug inspector in game.js appends to game.hud, which used to be the #hud element. */
  appendChild(el) { return this.el.appendChild(el); }

  // ---------------------------------------------------------------- api
  help(html, ms = 6000) {
    const h = this.$.help;
    h.innerHTML = html;
    h.style.opacity = 1;
    this.addLog(html);
    clearTimeout(this.helpTimer);
    if (ms > 0) this.helpTimer = setTimeout(() => { h.style.opacity = 0; }, ms);
  }

  /** Show the spinning save icon for ms milliseconds. */
  saving(ms = 1800) {
    this.saveEl.classList.add('on');
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveEl.classList.remove('on'), ms);
  }

  banner(title, sub = '', kind = 'passed', ms = 5000) {
    this.bigEl?.remove();
    const b = document.createElement('div');
    b.className = `big ${kind}`;
    b.innerHTML = `<div class="t">${title}</div>${sub ? `<div class="s">${sub}</div>` : ''}`;
    this.el.appendChild(b); // outside .hudroot so it shows even when the HUD is hidden
    this.bigEl = b;
    this.addLog(`<b>${title}</b>${sub ? ` · ${sub}` : ''}`);
    if (kind === 'wasted') this.game.audio?.play('wasted');
    else if (kind === 'passed') this.game.audio?.play('mission-passed');
    else if (kind === 'busted') this.game.audio?.play('wasted', { pitch: 1.2 });
    clearTimeout(this.bigTimer);
    this.bigTimer = setTimeout(() => {
      b.classList.add('out');
      setTimeout(() => b.remove(), 600);
    }, ms);
  }

  feed(text) {
    const d = document.createElement('div');
    d.innerHTML = text;
    this.$.feed.appendChild(d);
    while (this.$.feed.children.length > 4) this.$.feed.firstChild.remove();
    setTimeout(() => d.remove(), 5000);
    this.addLog(text);
  }

  addLog(html) {
    this.log.push({ time: this.game.atmosphere.clock(), html });
    if (this.log.length > 80) this.log.shift();
  }

  // ---------------------------------------------------------------- helpers
  /** Write text only when it changed. */
  text(el, v) {
    if (this.cache.get(el) === v) return;
    this.cache.set(el, v);
    el.textContent = v;
  }
  html(el, v) {
    if (this.cache.get(el) === v) return;
    this.cache.set(el, v);
    el.innerHTML = v;
  }
  bar(el, v) {
    const q = Math.round(Math.max(0, Math.min(1, v)) * 200) / 200;
    if (this.cache.get(el) === q) return;
    this.cache.set(el, q);
    el.style.transform = `scaleX(${q})`;
  }
  toggle(el, cls, on) {
    let m = this.cls.get(el);
    if (!m) this.cls.set(el, (m = {}));
    if (m[cls] === on) return;
    m[cls] = on;
    el.classList.toggle(cls, on);
  }
  show(el, on) {
    if (this.vis.get(el) === on) return;
    this.vis.set(el, on);
    el.style.display = on ? '' : 'none';
  }

  // ---------------------------------------------------------------- frame
  update(dt, game) {
    this.gps.update(dt, game);
  }

  afterRender(dt, game) {
    const st = game.state;
    // hide in the title, under the pause menu and during the switch swoop
    this.show(this.root, st !== 'title' && st !== 'paused' && st !== 'switching' && st !== 'cutscene');
    if (st === 'title') return;

    // fps
    this.frames++;
    this.fpsT += dt;
    if (this.fpsT >= 0.5) {
      this.show(this.$.fps, !!game.settings.showFps);
      if (game.settings.showFps) this.text(this.$.fps, `${Math.round(this.frames / this.fpsT)} fps`);
      this.frames = 0;
      this.fpsT = 0;
    }
    if (st === 'paused') return;

    const p = game.player;
    // bars
    this.bar(this.$.hp, p.health / 100);
    this.bar(this.$.ar, p.armour / 100);
    this.bar(this.$.st, p.stamina);
    this.toggle(this.$.hpBox, 'low', p.health < 25);

    // hurt vignette: flash on damage, stay on when low
    if (p.health < this.lastHealth - 0.5) this.hurtT = 0.6;
    this.lastHealth = p.health;
    this.hurtT = Math.max(0, (this.hurtT || 0) - dt);
    this.toggle(this.$.vignette, 'hurt', this.hurtT > 0 || (p.health < 30 && !p.dead));

    // weapon + ammo
    const cid = currentId(game);
    if (game.weapons) {
      const w = ownedWeapons(game).find((o) => o.id === cid);
      const key = w ? `${w.id}` : 'none';
      if (this.cache.get(this.$.wicon) !== key) {
        this.cache.set(this.$.wicon, key);
        this.$.wicon.innerHTML = weaponIcon(w?.category || 'melee', w?.id || 'fist');
      }
      this.text(this.$.ammo, ammoText(w));
    }
    this.show(this.$.weapon, !!game.weapons);

    // cash with a +/- delta line
    const cash = Math.round(game.cash);
    this.text(this.$.cash, `Rs. ${cash.toLocaleString('en-US')}`);
    if (cash !== this.lastCash) {
      const d = cash - this.lastCash;
      this.$.cashdelta.textContent = `${d > 0 ? '+' : '-'}Rs. ${Math.abs(d).toLocaleString('en-US')}`;
      this.$.cashdelta.className = `cashdelta on ${d < 0 ? 'neg' : ''}`;
      clearTimeout(this.cashTimer);
      this.cashTimer = setTimeout(() => this.$.cashdelta.classList.remove('on'), 2500);
      this.lastCash = cash;
    }

    // wanted stars
    const lvl = game.wanted?.level ?? 0;
    this.html(this.$.stars, lvl > 0 ? '<b>★</b>'.repeat(lvl) + '★'.repeat(Math.max(0, 5 - lvl)) : '');
    this.toggle(this.$.stars, 'flash', !!game.wanted?.searching && lvl > 0);

    this.text(this.$.clock, game.atmosphere.clock());

    // location banner when entering a named place
    this.placeT -= dt;
    if (this.placeT <= 0) {
      this.placeT = 0.5;
      const pp = p.vehicle ? posOf(p.vehicle) || p.pos : p.pos;
      const pl = placeAt(game.world, pp.x, pp.z);
      const inside = game.world.inCampus(pp.x, pp.z);
      const name = pl ? shortName(pl.name) : inside ? 'LUMS Campus' : 'DHA Phase 5';
      if (name !== this.place) {
        this.place = name;
        this.text(this.$.locA, name);
        this.text(this.$.locB, pl || inside ? areaName(game.world, pp.x, pp.z) : 'Lahore');
        this.$.loc.style.opacity = 1;
        clearTimeout(this.locTimer);
        this.locTimer = setTimeout(() => { this.$.loc.style.opacity = 0; }, 5000);
      }
    }

    // speedometer
    const v = p.vehicle;
    this.show(this.$.speedo, !!v);
    if (v?.heli) {
      // flying: airspeed, height above whatever is below, vertical speed, rotor warnings
      this.text(this.$.speedV, String(Math.round((v.airspeed || 0) * 3.6)));
      const vs = v.vs || 0, arrow = vs > 0.3 ? '▲' : vs < -0.3 ? '▼' : '·';
      const warn = v.rpmWarn ? (v.rpm < 0.9 ? 'LOW ROTOR RPM' : 'ROTOR OVERSPEED') : v.engine === 'dead' ? 'ENGINE OUT' : v.airspeed > v.spec.vne ? 'VNE' : '';
      this.text(this.$.speedN, `ALT ${Math.round(v.agl || 0)} m  ${arrow} ${Math.abs(vs).toFixed(1)} m/s  ·  ROTOR ${Math.round(v.rpm * 100)}%${warn ? `  ·  ${warn}` : ''}`);
      this.toggle(this.$.speedo, 'warn', !!warn && Math.floor(performance.now() / 350) % 2 === 0);
    } else if (v) {
      this.toggle(this.$.speedo, 'warn', false);
      this.text(this.$.speedV, String(Math.round(Math.abs(v.speed || 0) * 3.6)));
      const gear = v.gear != null ? (v.gear < 0 ? 'R' : v.gear === 0 ? 'N' : String(v.gear)) : '';
      this.text(this.$.speedN, `${v.name || v.def?.name || 'Vehicle'}${gear ? `  ·  ${gear}` : ''}`);
    }

    // reticle: weapons.reticle may be a boolean or {on|visible, hit, spread}
    const r = game.weapons?.reticle;
    const aiming = !!game.weapons?.aiming;
    const on = r && typeof r === 'object' ? (r.on ?? r.visible ?? aiming) : r != null ? !!r : aiming;
    this.toggle(this.$.reticle, 'on', !!on && !v && st === 'play');
    this.toggle(this.$.reticle, 'hit', !!(r && typeof r === 'object' && r.hit));
    const spread = r && typeof r === 'object' && r.spread ? Math.min(40, r.spread) : 0;
    if (this.cache.get('spread') !== spread) {
      this.cache.set('spread', spread);
      this.$.reticle.style.boxShadow = spread ? `0 0 0 1px rgba(0,0,0,.7), 0 0 0 ${spread}px rgba(255,255,255,.12)` : '';
    }

    // minimap at most 30 fps
    this.mmTimer += dt;
    if (this.mmTimer >= 1 / 30) {
      this.mmTimer = 0;
      this.drawMinimap(game);
    }
  }

  drawMinimap(game) {
    const g = this.mmCtx, dpr = this.dpr, base = this.base;
    const p = game.player;
    const pos = p.vehicle ? posOf(p.vehicle) || p.pos : p.pos;
    const heading = p.vehicle ? p.vehicle.heading ?? p.heading : p.heading;
    const speed = Math.abs(p.vehicle ? p.vehicle.speed || 0 : 0);
    // pixels per metre on the minimap: zooms out with speed
    const target = 1.15 / (1 + speed / 22);
    this.k = this.k ? this.k + (target - this.k) * 0.08 : target;
    const k = this.k;
    const theta = game.settings.minimapRotate ? game.cam.yaw : 0;
    const cx = MM_W / 2, cy = MM_H * 0.62;
    const [px, pz] = base.toPx(pos.x, pos.z);
    const c = Math.cos(theta), s = Math.sin(theta);
    const project = (x, z) => {
      const dx = (x - pos.x) * k, dz = (z - pos.z) * k;
      return [cx + dx * c - dz * s, cy + dx * s + dz * c];
    };

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#25282b';
    g.fillRect(0, 0, MM_W, MM_H);
    // only the part of the base map that can be on screen
    const rad = (Math.hypot(MM_W, MM_H) / k) * SCALE * 0.75;
    g.save();
    g.translate(cx, cy);
    g.rotate(theta);
    g.scale(k / SCALE, k / SCALE);
    const sx = Math.max(0, px - rad), sy = Math.max(0, pz - rad);
    const sw = Math.min(base.W, px + rad) - sx, sh = Math.min(base.H, pz + rad) - sy;
    if (sw > 0 && sh > 0) g.drawImage(base.canvas, sx, sy, sw, sh, sx - px, sy - pz, sw, sh);
    g.restore();

    // wanted search area, flashing red / blue
    const W = game.wanted;
    if (W?.searching && W.searchCentre && W.searchRadius) {
      const [wx, wy] = project(W.searchCentre.x, W.searchCentre.z);
      const red = Math.floor(performance.now() / 400) % 2 === 0;
      g.fillStyle = red ? 'rgba(224,70,60,.28)' : 'rgba(90,166,230,.28)';
      g.strokeStyle = red ? 'rgba(224,70,60,.7)' : 'rgba(90,166,230,.7)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(wx, wy, W.searchRadius * k, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }

    // GPS route
    const path = this.gps.path;
    if (path && path.length > 1) {
      g.lineCap = g.lineJoin = 'round';
      for (const [w, col] of [[6, 'rgba(0,0,0,.6)'], [3.5, '#f0c25a']]) {
        g.lineWidth = w;
        g.strokeStyle = col;
        g.beginPath();
        path.forEach(([x, z], i) => {
          const [a, b] = project(x, z);
          if (i) g.lineTo(a, b);
          else g.moveTo(a, b);
        });
        g.stroke();
      }
    }

    // blips (others clamped to the edge when off the map)
    const blips = collectBlips(game, pos, 260 / k);
    const pad = 9;
    for (const b of blips) {
      let [bx, by] = project(b.x, b.z);
      const off = bx < pad || by < pad || bx > MM_W - pad || by > MM_H - pad;
      if (off && !b.edge) continue;
      if (off) {
        bx = Math.max(pad, Math.min(MM_W - pad, bx));
        by = Math.max(pad, Math.min(MM_H - pad, by));
      }
      drawBlip(g, b, bx, by, off ? 0.8 : 1, theta - (b.heading || 0));
    }

    // north marker on the edge
    const nx = s, ny = -c;
    const t = Math.min((MM_W / 2 - 10) / Math.abs(nx || 1e-6), (MM_H / 2 - 10) / Math.abs(ny || 1e-6));
    const mx = MM_W / 2 + nx * t, my = MM_H / 2 + ny * t;
    g.fillStyle = 'rgba(0,0,0,.75)';
    g.beginPath();
    g.arc(mx, my, 8, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.font = 'bold 10px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('N', mx, my + 0.5);

    drawArrow(g, cx, cy, theta - heading, 1, '#fff');
  }
}
