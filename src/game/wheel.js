// Weapon wheel: hold Tab (or LB) to slow time, grey the world and pick a weapon from eight
// categories. Mouse movement or the right stick points at a segment; the mouse wheel (or d-pad
// left/right) cycles weapons inside the category; releasing selects it.
import { CATEGORIES, CATEGORY_NAMES, ownedWeapons, currentId, ammoText, weaponPath } from '../ui/weapons.js';

const R_IN = 118, R_OUT = 290, GAP = 0.012;

export default class Wheel {
  constructor(game) {
    this.game = game;
    this.open = false;
    this.sel = -1;
    this.pick = {}; // category -> index of the chosen weapon inside it
    this.vx = 0;
    this.vy = 0;
    this.padPrev = [];
  }

  init() {
    this.desat = document.createElement('div');
    this.desat.className = 'desat';
    document.body.appendChild(this.desat);
  }

  update(dt, game) {
    const input = game.input;
    if (!this.open) {
      // the character switcher uses LB+RB on a pad, so let it win
      if (game.state === 'play' && input.is('wheel') && !input.is('switcher') && !game.player.dead) this.show(game);
      return;
    }
    if (game.state !== 'wheel') return this.hide(game, false);
    if (!input.is('wheel') || input.is('switcher')) return this.hide(game, !input.is('switcher'));

    // point with the mouse (accumulated) or the right stick (absolute)
    const look = input.look();
    this.vx += look.dx;
    this.vy += look.dy;
    const len = Math.hypot(this.vx, this.vy);
    if (len > 120) { this.vx *= 120 / len; this.vy *= 120 / len; }
    const pad = input.pad;
    if (pad) {
      const [rx, ry] = [pad.axes[2] || 0, pad.axes[3] || 0];
      if (Math.hypot(rx, ry) > 0.5) { this.vx = rx * 120; this.vy = ry * 120; }
    }
    if (Math.hypot(this.vx, this.vy) > 35) {
      // segment 0 is straight up, going clockwise
      const a = (Math.atan2(this.vx, -this.vy) + Math.PI * 2 + Math.PI / 8) % (Math.PI * 2);
      const s = Math.floor(a / (Math.PI / 4)) % 8;
      if (s !== this.sel) {
        this.sel = s;
        game.audio?.play('ui-move');
        this.render(game);
      }
    }
    // cycle within the category
    let cyc = Math.sign(input.mouse.wheel || 0);
    if (pad) {
      const b = (i) => !!pad.buttons[i]?.pressed;
      if (b(15) && !this.padPrev[15]) cyc = 1;
      if (b(14) && !this.padPrev[14]) cyc = -1;
      this.padPrev = pad.buttons.map((x) => x.pressed);
    }
    if (cyc && this.sel >= 0) {
      const cat = CATEGORIES[this.sel];
      const list = this.byCat[cat];
      if (list.length > 1) {
        this.pick[cat] = ((this.pick[cat] || 0) + cyc + list.length) % list.length;
        game.audio?.play('ui-move', { pitch: 1.2 });
        this.render(game);
      }
    }
  }

  show(game) {
    this.open = true;
    this.prevState = game.state;
    game.state = 'wheel';
    game.timeScale = 0.25;
    this.vx = this.vy = 0;
    this.byCat = Object.fromEntries(CATEGORIES.map((c) => [c, []]));
    for (const w of ownedWeapons(game)) this.byCat[w.category].push(w);
    // start on the weapon in hand
    const cur = currentId(game);
    this.sel = -1;
    CATEGORIES.forEach((c, i) => {
      const k = this.byCat[c].findIndex((w) => w.id === cur);
      if (k >= 0) { this.pick[c] = k; this.sel = i; }
    });
    this.desat.classList.add('on');
    this.el = document.createElement('div');
    this.el.className = 'wheel weaponwheel';
    document.body.appendChild(this.el);
    this.render(game);
    game.audio?.play('whoosh', { volume: 0.25, pitch: 1.6 });
  }

  hide(game, choose) {
    this.open = false;
    this.desat.classList.remove('on');
    this.el?.remove();
    this.el = null;
    if (game.state === 'wheel') game.state = this.prevState === 'wheel' ? 'play' : this.prevState || 'play';
    game.timeScale = 1;
    if (!choose || this.sel < 0) return;
    const cat = CATEGORIES[this.sel];
    const w = this.byCat[cat][this.pick[cat] || 0];
    if (w && w.id !== currentId(game)) {
      game.weapons?.select?.(w.id);
      game.audio?.play('ui-select');
    }
  }

  render(game) {
    const seg = (i) => {
      const a0 = -Math.PI / 2 - Math.PI / 8 + i * (Math.PI / 4) + GAP, a1 = a0 + Math.PI / 4 - GAP * 2;
      const p = (r, a) => `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`;
      return `M${p(R_IN, a0)} L${p(R_OUT, a0)} A${R_OUT} ${R_OUT} 0 0 1 ${p(R_OUT, a1)} L${p(R_IN, a1)} A${R_IN} ${R_IN} 0 0 0 ${p(R_IN, a0)} Z`;
    };
    let body = '';
    CATEGORIES.forEach((cat, i) => {
      const list = this.byCat[cat];
      const w = list[this.pick[cat] || 0];
      const mid = -Math.PI / 2 + i * (Math.PI / 4);
      const rm = (R_IN + R_OUT) / 2;
      const cx = rm * Math.cos(mid), cy = rm * Math.sin(mid);
      body += `<path class="seg ${i === this.sel ? 'sel' : ''} ${list.length ? '' : 'empty'}" d="${seg(i)}"/>`;
      if (w) {
        body += `<g transform="translate(${(cx - 48).toFixed(1)} ${(cy - 26).toFixed(1)})"><path d="${weaponPath(cat, w.id)}" fill="#fff" stroke="#000" stroke-width="1.5"/></g>`;
        if (list.length > 1) body += `<text class="count" x="${cx.toFixed(1)}" y="${(cy + 30).toFixed(1)}">${(this.pick[cat] || 0) + 1}/${list.length}</text>`;
        else body += `<text class="count" x="${cx.toFixed(1)}" y="${(cy + 30).toFixed(1)}">${ammoText(w)}</text>`;
      }
      body += `<text class="count catname" x="${cx.toFixed(1)}" y="${(cy - 42).toFixed(1)}">${CATEGORY_NAMES[cat]}</text>`;
    });
    const cat = this.sel >= 0 ? CATEGORIES[this.sel] : null;
    const w = cat ? this.byCat[cat][this.pick[cat] || 0] : null;
    const name = w ? w.name : game.weapons ? (cat ? 'Empty' : 'Weapons') : 'No weapons';
    const sub = w ? ammoText(w) || (w.melee ? 'Melee' : '') : cat ? CATEGORY_NAMES[cat] : 'Move the mouse to choose';
    body += `<circle r="${R_IN - 8}" fill="rgba(0,0,0,.72)" stroke="rgba(255,255,255,.25)"/>`;
    body += `<text class="centre-name" y="-8">${escape(name)}</text><text class="centre-sub" y="22">${escape(sub)}</text>`;
    this.el.innerHTML = `<svg viewBox="-310 -310 620 620">${body}</svg>`;
  }
}

const escape = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
