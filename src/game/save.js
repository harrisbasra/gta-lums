// Saves: three manual slots plus an autosave, kept in localStorage ('gta-lums-saves-v1') and, when
// signed in, mirrored to Firestore through src/core/cloud.js. Autosaves every 3 minutes of play and
// shortly after a mission is passed, with the spinning save icon in the HUD.
//
// A save is { id, v, savedAt (ms), summary {character, charId, place, cash, playTime, missions},
// data {current, players [{x, y, z, heading, health, armour}], weapons {inventory, current}, cash,
// stats, missions {passed [ids], passedCount}, wanted (always 0), hour, settings} }.
//
// API: slots() (cards in display order), get(id), latest(), write(id), load(id), loadWithFade(id),
// remove(id), canSave() -> '' or the reason it cannot, cloud (Cloud), tabGame(main, menu).
import Cloud from '../core/cloud.js';
import { CAST } from '../player/character.js';
import { whereText, posOf } from '../ui/mapdata.js';
import { portrait } from '../ui/portrait.js';
import { saveSettings } from '../ui/settings.js';
import { fadeTo } from '../ui/startup.js';

const KEY = 'gta-lums-saves-v1';
const VERSION = 1;
export const MANUAL = ['slot1', 'slot2', 'slot3'];
const AUTO = 'auto';
const AUTOSAVE_EVERY = 180; // s of play
const ORDER = [...MANUAL, AUTO];
// settings that belong to the player rather than the device (quality stays per device)
const CARRY = ['sensitivity', 'invertY', 'fov', 'volume', 'music', 'minimapRotate', 'showFps'];

const r2 = (v) => Math.round(v * 100) / 100;

export function slotName(id) {
  const base = id.replace(/-backup$/, '');
  const name = base === AUTO ? 'Autosave' : `Slot ${base.slice(4)}`;
  return id.endsWith('-backup') ? `${name} (backup)` : name;
}

export function playTime(s) {
  const t = Math.floor(s || 0);
  return `${Math.floor(t / 3600)}h ${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}m`;
}

export function savedDate(ms) {
  const d = new Date(ms);
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The HTML of one slot card (pause menu GAME tab and the title's Load Game). */
export function slotCard(id, s, buttons = '') {
  if (!s) return `<div class="slotcard empty"><div class="sc-head"><b>${slotName(id)}</b></div><p class="note">Empty</p>${buttons}</div>`;
  const m = s.summary || {};
  const def = CAST.find((c) => c.id === m.charId) || CAST[0];
  return `<div class="slotcard">
    <img src="${portrait(def, 96)}" alt="">
    <div class="sc-head"><b>${slotName(id)}</b><span>${savedDate(s.savedAt)}</span></div>
    <div class="sc-who">${esc(m.character || def.name)} · ${esc(m.place || 'LUMS campus')}</div>
    <div class="sc-meta"><span>Rs. ${Math.round(m.cash || 0).toLocaleString('en-US')}</span><span>${playTime(m.playTime)}</span><span>${m.missions || 0} missions</span></div>
    ${buttons}
  </div>`;
}

export default class Save {
  constructor(game) {
    this.game = game;
    this.cloud = new Cloud();
    this.store = read();
    this.playT = 0;
    this.lastPassed = 0;
    this.autoDue = -1; // s until a pending autosave
    this.mergedUid = null;
  }

  init(game) {
    this.lastPassed = game.missions?.passedCount ?? 0;
    this.cloud.onChange(() => this.onCloud());
    if (this.cloud.configured) this.cloud.init();
  }

  // ---------------------------------------------------------------- slots
  get(id) { return this.store.slots[id] || null; }

  /** [[id, save|null]] for the three manual slots, the autosave, then any backups. */
  slots() {
    const s = this.store.slots;
    const backups = Object.keys(s).filter((k) => k.endsWith('-backup')).sort();
    return [...ORDER, ...backups].map((id) => [id, s[id] || null]);
  }

  latest() {
    let best = null;
    for (const [id, s] of Object.entries(this.store.slots)) if (!best || s.savedAt > best[1].savedAt) best = [id, s];
    return best;
  }

  /** '' when saving is allowed now, else the reason. */
  canSave() {
    const g = this.game;
    if (g.missions?.active) return 'You cannot save during a mission.';
    if (g.player.dead || g.state === 'dead') return 'You cannot save right now.';
    return '';
  }

  // ---------------------------------------------------------------- capture / apply
  capture(id) {
    const g = this.game, p = g.player;
    const posOfPlayer = (pl) => {
      const v = pl.vehicle;
      const P = (v && posOf(v)) || pl.pos;
      return { x: r2(P.x), y: v ? 0 : r2(pl.pos.y), z: r2(P.z), heading: r2(v ? v.heading ?? pl.heading : pl.heading) };
    };
    const players = g.players.map((pl) => ({ ...posOfPlayer(pl), health: Math.round(Math.max(10, pl.health)), armour: Math.round(pl.armour) }));
    const here = players[g.current];
    const W = g.weapons;
    const data = {
      current: g.current,
      players,
      weapons: W ? { inventory: JSON.parse(JSON.stringify(W.inventory)), current: W.current } : null,
      cash: Math.round(g.cash),
      stats: { ...g.stats },
      missions: { passed: [...(g.missions?.passed || [])], passedCount: g.missions?.passedCount ?? 0 },
      wanted: 0,
      hour: r2(g.atmosphere.hour),
      settings: { ...g.settings },
    };
    const summary = {
      character: p.def.name, charId: p.def.id, place: whereText(g.world, here.x, here.z),
      cash: data.cash, playTime: Math.round(g.stats.playTime), missions: data.missions.passedCount,
    };
    return { id, v: VERSION, savedAt: Date.now(), summary, data };
  }

  apply(data) {
    const g = this.game;
    if (g.missions?.active) g.missions.end();
    g.wanted?.setLevel?.(0);
    g.waypoint = null;
    data.players?.forEach((s, i) => {
      const p = g.players[i];
      if (!p || !s) return;
      if (p.vehicle) g.vehicles?.exit?.(p, true);
      let { x, z } = s;
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      const r = g.world.collision.resolve(x, z, 0.5);
      if (r?.hit) { x = r.x; z = r.z; }
      p.dead = false;
      p.setEnabled(true);
      p.health = Math.max(10, Math.min(100, +s.health || 100));
      p.armour = Math.max(0, Math.min(100, +s.armour || 0));
      p.place(x, z, +s.heading || 0, Math.max(0, +s.y || 0));
    });
    g.current = Math.max(0, Math.min(g.players.length - 1, data.current | 0));
    g.cam.yaw = g.player.heading;
    g.cam.pitch = -0.18;
    const W = g.weapons;
    if (W && data.weapons?.inventory) {
      const inv = {};
      for (const [id, v] of Object.entries(data.weapons.inventory)) {
        if (W.defs[id]) inv[id] = { clip: Math.max(0, v.clip | 0), ammo: Math.max(0, v.ammo | 0) };
      }
      inv.fists ||= { clip: 0, ammo: 0 };
      W.inventory = inv;
      W.current = '';
      W.select(inv[data.weapons.current] ? data.weapons.current : 'fists'); // also puts the model in the (new) player's hand
    }
    if (Number.isFinite(data.cash)) g.cash = data.cash;
    if (data.stats) for (const k of Object.keys(g.stats)) if (Number.isFinite(data.stats[k])) g.stats[k] = data.stats[k];
    if (g.missions && data.missions) {
      g.missions.passed = new Set(data.missions.passed || []);
      g.missions.passedCount = data.missions.passedCount | 0;
    }
    this.lastPassed = g.missions?.passedCount ?? 0;
    if (Number.isFinite(data.hour)) g.atmosphere.set(data.hour);
    if (data.settings) {
      for (const k of CARRY) {
        if (data.settings[k] === undefined) continue;
        g.settings[k] = data.settings[k];
        g.menu?.apply?.(k, data.settings[k]);
      }
      saveSettings(g.settings);
    }
    if (g.hud) g.hud.lastCash = Math.round(g.cash); // no "+Rs." flash for the restored balance
    g.hud?.gps?.update(0, g);
    this.playT = 0;
  }

  // ---------------------------------------------------------------- storage
  write(id, { quiet = false } = {}) {
    const s = this.capture(id);
    this.store.slots[id] = s;
    persist(this.store);
    this.cloud.write(id, s);
    this.spin();
    if (!quiet) this.game.hudApi?.feed?.(`Game saved · ${slotName(id)}`);
    return s;
  }

  load(id) {
    const s = this.get(id);
    if (!s?.data) return false;
    this.apply(s.data);
    return true;
  }

  /** Fade to black, load, fade back in, then play. */
  async loadWithFade(id) {
    const g = this.game;
    g.state = 'paused'; // freeze the world under the fade
    await fadeTo(1, 450);
    const ok = this.load(id);
    g.state = 'play';
    await fadeTo(0, 600);
    if (ok) g.notify?.(`Loaded <b>${slotName(id)}</b>.`, 3500);
    return ok;
  }

  remove(id) {
    delete this.store.slots[id];
    persist(this.store);
    this.cloud.remove(id);
  }

  spin() {
    this.game.hudApi?.saving?.(1800);
  }

  // ---------------------------------------------------------------- autosave
  update(dt, game) {
    if (game.state !== 'play') return;
    this.playT += dt;
    const passed = game.missions?.passedCount ?? 0;
    if (passed > this.lastPassed) {
      this.lastPassed = passed;
      this.autoDue = 3; // after the MISSION PASSED banner has had a moment
    }
    if (this.autoDue >= 0) {
      this.autoDue -= dt;
      if (this.autoDue < 0) this.autosave();
    }
    if (this.playT >= AUTOSAVE_EVERY) this.autosave();
  }

  autosave() {
    if (this.canSave()) { this.playT = AUTOSAVE_EVERY - 20; return; } // try again in 20 s
    this.playT = 0;
    this.autoDue = -1;
    this.write(AUTO, { quiet: true });
  }

  // ---------------------------------------------------------------- cloud
  async signIn() {
    await this.cloud.signIn();
  }

  async signOut() {
    await this.cloud.signOut();
    this.mergedUid = null;
  }

  onCloud() {
    const c = this.cloud;
    if (c.user && this.mergedUid !== c.user.uid) this.merge();
    if (this.game.menu?.isOpen && this.game.menu.tab === 'game') this.game.menu.select('game', true);
    this.game.startup?.refresh?.();
  }

  /** Newest save per slot wins; the other copy is kept as '<slot>-backup'. Both sides end up equal. */
  async merge() {
    const c = this.cloud, uid = c.user.uid;
    this.mergedUid = uid;
    let remote;
    try {
      remote = await c.list();
    } catch (e) {
      this.mergedUid = null;
      c.set('error', String(e?.code || e?.message || e).slice(0, 80));
      return;
    }
    const local = this.store.slots, push = [];
    const ids = new Set([...Object.keys(local), ...Object.keys(remote)].filter((k) => !k.endsWith('-backup')));
    for (const id of ids) {
      const L = local[id], R = remote[id];
      if (L && R) {
        if (L.savedAt === R.savedAt) continue;
        const [newer, older] = L.savedAt > R.savedAt ? [L, R] : [R, L];
        local[id] = { ...newer, id };
        local[`${id}-backup`] = { ...older, id: `${id}-backup` };
        if (newer === L) push.push(id);
        push.push(`${id}-backup`);
      } else if (L) push.push(id);
      else local[id] = R;
    }
    // backups that exist only on one side
    for (const id of Object.keys(remote).filter((k) => k.endsWith('-backup'))) {
      if (!local[id] || (remote[id].savedAt > local[id].savedAt && !push.includes(id))) local[id] = remote[id];
    }
    for (const id of Object.keys(local).filter((k) => k.endsWith('-backup'))) if (!remote[id] && !push.includes(id)) push.push(id);
    persist(this.store);
    for (const id of push) c.write(id, local[id]);
    if (!push.length) c.set('synced');
    if (this.game.menu?.isOpen && this.game.menu.tab === 'game') this.game.menu.select('game', true);
    this.game.startup?.refresh?.();
  }

  // ---------------------------------------------------------------- pause menu GAME tab
  tabGame(main, menu) {
    const g = this.game, c = this.cloud;
    const why = this.canSave();
    const btn = (act, id, text, cls = '') => `<button class="btn small ${cls}" data-act="${act}" data-id="${id}">${text}</button>`;
    const manual = MANUAL.map((id) => {
      const s = this.get(id);
      return slotCard(id, s, `<div class="sc-btns">${btn('save', id, s ? 'Overwrite' : 'Save here', why ? 'off' : '')}${s ? btn('load', id, 'Load') + btn('del', id, 'Delete', 'ghost') : ''}</div>`);
    }).join('');
    const others = this.slots().filter(([id, s]) => s && !MANUAL.includes(id))
      .map(([id, s]) => slotCard(id, s, `<div class="sc-btns">${btn('load', id, 'Load')}${btn('del', id, 'Delete', 'ghost')}</div>`)).join('');
    main.innerHTML = `<div class="tab savetab">
      <h2>Game</h2>
      <div class="profilebar">${profileChip(c)}${c.user || !c.configured ? authBox(c) : ''}</div>
      ${c.configured && !c.user ? `<details class="signin" ${c.notice || c.status === 'signing-in' ? 'open' : ''}><summary>Sign in to keep your saves in the cloud</summary>${authBox(c)}</details>` : ''}
      <h3>Save game</h3>
      ${why ? `<p class="note">${why}</p>` : '<p class="note">Saves the position, health and armour of all three characters, weapons, cash, stats, missions and the time of day.</p>'}
      <div class="slots">${manual}</div>
      ${others ? `<h3>Autosave and backups</h3><div class="slots">${others}</div>` : ''}
      <p class="note">Autosaves every 3 minutes of play and after each mission passed.</p>
    </div>`;
    bindAuth(main, this);
    main.querySelector('.savetab').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b || b.disabled) return;
      const { act, id } = b.dataset;
      if (act === 'save') {
        if (why) return g.audio?.play('ui-back');
        if (this.get(id) && b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Overwrite?'; return g.audio?.play('ui-move'); }
        this.write(id);
        g.audio?.play('ui-select');
        menu.select('game', true);
      } else if (act === 'load') {
        g.audio?.play('ui-select');
        menu.close(true);
        this.loadWithFade(id);
      } else if (act === 'del') {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Delete?'; return g.audio?.play('ui-move'); }
        this.remove(id);
        g.audio?.play('ui-back');
        menu.select('game', true);
      }
    });
  }
}

/** Sign-in panel: Google button plus an email + password form (or Sign out when signed in). */
export function authBox(cloud) {
  if (!cloud.configured) return '<button class="btn small off" disabled title="Cloud saves are not set up (src/core/firebase-config.js is null). Saves stay in this browser.">Sign in (not set up)</button>';
  if (cloud.user) return '<div class="authbox"><button class="btn small" data-auth="signout">Sign out</button></div>';
  const busy = cloud.status === 'signing-in';
  return `<form class="authbox" autocomplete="on" onsubmit="return false">
    <button type="button" class="btn small google" data-auth="google" ${busy ? 'disabled' : ''}>Sign in with Google</button>
    <div class="or">or with email</div>
    <input type="email" name="email" placeholder="Email" autocomplete="email" value="${esc(cloud.lastEmail || '')}">
    <input type="password" name="password" placeholder="Password (6+ characters)" autocomplete="current-password">
    <div class="authbtns">
      <button type="submit" class="btn small" data-auth="signin" ${busy ? 'disabled' : ''}>Sign in</button>
      <button type="button" class="btn small ghost" data-auth="create" ${busy ? 'disabled' : ''}>Create account</button>
      <button type="button" class="linkbtn" data-auth="reset">Forgot password?</button>
    </div>
    <p class="authmsg">${esc(cloud.notice)}</p>
  </form>`;
}

/** Wire the buttons of an authBox inside root. Typing in the fields never reaches the game's keys. */
export function bindAuth(root, save) {
  const box = root.querySelector('.authbox');
  if (!box) return;
  for (const inp of box.querySelectorAll('input')) {
    inp.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); box.querySelector('[data-auth=signin]')?.click(); }
      if (e.key === 'Escape') inp.blur();
    });
    inp.addEventListener('keyup', (e) => e.stopPropagation());
  }
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-auth]');
    if (!b || b.disabled) return;
    e.preventDefault();
    const c = save.cloud, act = b.dataset.auth;
    const email = box.querySelector('[name=email]')?.value || '';
    const pw = box.querySelector('[name=password]')?.value || '';
    const msg = box.querySelector('.authmsg');
    c.lastEmail = email; // the panel re-renders on status changes: keep what was typed
    save.game.audio?.play(act === 'signout' ? 'ui-back' : 'ui-select');
    if (act === 'signout') return save.signOut();
    if (act === 'google') return save.signIn();
    if (act === 'reset') {
      if (!email) { msg.textContent = 'Type your email address, then press Forgot password.'; return; }
      return c.resetPassword(email);
    }
    if (!email || !pw) { msg.textContent = 'Type your email and password.'; return; }
    return c.signInEmail(email, pw, act === 'create');
  });
}

/** The profile chip: avatar (photo or initial), name, sync state. */
export function profileChip(cloud) {
  const u = cloud.user;
  const name = u ? u.name : 'Guest';
  const av = u?.photo ? `<img src="${esc(u.photo)}" alt="" referrerpolicy="no-referrer">` : `<span>${esc(name[0] || '?').toUpperCase()}</span>`;
  return `<div class="profilechip ${cloud.status}"><i class="av">${av}</i><div><b>${esc(name)}</b><small>${esc(cloud.label())}</small></div></div>`;
}

function read() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && s.slots && typeof s.slots === 'object') return s;
  } catch { /* fall through to an empty store */ }
  return { v: VERSION, slots: {} };
}

function persist(store) {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch { /* private mode or full: the cloud copy (if any) still gets written */ }
}
