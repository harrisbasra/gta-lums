// Saves: three manual slots plus an autosave, kept in localStorage ('gta-lums-saves-v1') and, when
// signed in, mirrored to Firestore through src/core/cloud.js. Autosaves every 3 minutes of play and
// shortly after a mission is passed, with the spinning save icon in the HUD.
//
// A save is { id, v, savedAt (ms), summary {character, charId, place, cash, playTime, missions, thumb (small JPEG data URL)},
// data {current, players [{x, y, z, heading, health, armour}], weapons {inventory, current}, cash,
// stats, missions {passed [ids], passedCount}, story {passed [ids], pending [call ids]}, wanted (always 0), hour, settings} }.
//
// API: slots() (cards in display order), get(id), latest(), write(id), load(id), loadWithFade(id),
// remove(id), canSave() -> '' or the reason it cannot, cloud (Cloud), tabGame(main, menu).
//
// Identity: signing in with Google unlocks the third playable character (the CAST member with
// id 'player', or any with a `locked` field) and names them after the player's first name; signing
// out locks them again. See unlockSlot() and docs/FIREBASE.md.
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
const THUMB_W = 256, THUMB_H = 144;
const ART = (n) => `${import.meta.env.BASE_URL}art/loading-${n}.jpg`;

/** The CAST member that sign-in unlocks (the third character), or null with an older cast. */
export const unlockSlot = () => CAST.find((c) => c.id === 'player' || 'locked' in c) || null;
let slotDefault = null; // the third character's name and lock as CAST declares them, kept for sign-out

/** Unlock the third character under name, or lock it again (name null). Updates the live Player too. */
export function setPlayerIdentity(game, name) {
  const def = unlockSlot();
  if (!def) return;
  slotDefault ||= { name: def.name, locked: !!def.locked, tag: def.tag };
  def.name = name || slotDefault.name;
  def.locked = name ? false : slotDefault.locked;
  def.tag = name && /sign in/i.test(slotDefault.tag || '') ? 'New on campus' : slotDefault.tag; // "Unlocks when you sign in" no longer applies
  const i = CAST.indexOf(def);
  const p = game?.players?.[i];
  if (p && p.def !== def) Object.assign(p.def, { name: def.name, locked: def.locked, tag: def.tag });
  game?.switcher?.syncLocked?.(game);
}

/** A thumbnail for a slot: the captured frame, or a piece of loading artwork picked from the slot. */
export function slotThumb(id, s) {
  if (s?.summary?.thumb) return s.summary.thumb;
  let h = 0;
  for (const ch of `${id}${s?.summary?.place || ''}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return ART((h % 6) + 1);
}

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

/** The HTML of one slot card (pause menu GAME tab and the title's Load Game): thumbnail, who, where, stats. */
export function slotCard(id, s, buttons = '', big = false) {
  if (!s) return `<div class="slotcard empty"><div class="sc-thumb"><div class="sc-cap"><b>${slotName(id)}</b><span>Empty</span></div></div>${buttons}</div>`;
  const m = s.summary || {};
  const def = CAST.find((c) => c.id === m.charId) || CAST[0];
  return `<div class="slotcard ${big ? 'sc-big' : ''}">
    <div class="sc-thumb" style="background-image:url('${esc(slotThumb(id, s))}')"><div class="sc-cap"><b>${slotName(id)}</b><span>${savedDate(s.savedAt)}</span></div></div>
    <div class="sc-info">
      <img src="${portrait(def, 96)}" alt="">
      <div><div class="sc-who">${esc(m.character || def.name)}</div><div class="sc-where">${esc(m.place || 'LUMS campus')}</div></div>
    </div>
    <div class="sc-meta"><span class="sc-cash">Rs. ${Math.round(m.cash || 0).toLocaleString('en-US')}</span><span>${playTime(m.playTime)}</span><span>${m.missions || 0} missions</span></div>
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
      story: g.story?.serialize?.() ?? null, // story progress (src/story/story.js)
      wanted: 0,
      hour: r2(g.atmosphere.hour),
      settings: { ...g.settings },
    };
    const summary = {
      character: p.def.name, charId: p.def.id, place: whereText(g.world, here.x, here.z),
      cash: data.cash, playTime: Math.round(g.stats.playTime), missions: data.missions.passedCount,
    };
    const thumb = this.thumb();
    if (thumb) summary.thumb = thumb;
    return { id, v: VERSION, savedAt: Date.now(), summary, data };
  }

  /** A small JPEG of the current view: render once more and copy it before the browser clears it. */
  thumb() {
    const g = this.game;
    try {
      g.renderer.render(g.scene, g.camera);
      const src = g.renderer.domElement;
      const cv = document.createElement('canvas');
      cv.width = THUMB_W;
      cv.height = THUMB_H;
      let w = src.width, h = (src.width * THUMB_H) / THUMB_W;
      if (h > src.height) { h = src.height; w = (h * THUMB_W) / THUMB_H; }
      cv.getContext('2d').drawImage(src, (src.width - w) / 2, (src.height - h) / 2, w, h, 0, 0, THUMB_W, THUMB_H);
      const url = cv.toDataURL('image/jpeg', 0.62);
      return url.length < 40000 ? url : '';
    } catch {
      return '';
    }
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
    if (g.player.def.locked) g.current = 0; // saved as the third character, now signed out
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
    g.story?.restore?.(data.story || null);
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
    this.identity();
    if (c.user && this.mergedUid !== c.user.uid) this.merge();
    if (this.game.menu?.isOpen && this.game.menu.tab === 'game') this.game.menu.select('game', true);
    this.game.startup?.refresh?.();
  }

  /** Signed in: unlock the third character under the player's first name (stored in the profile). */
  async identity() {
    const c = this.cloud, u = c.user;
    if (!u) {
      if (this.namedUid) { this.namedUid = null; setPlayerIdentity(this.game, null); }
      return;
    }
    if (this.namedUid === u.uid) return;
    this.namedUid = u.uid;
    setPlayerIdentity(this.game, u.first);
    const prof = await c.profile();
    if (c.user?.uid !== u.uid) return;
    const stored = typeof prof?.charName === 'string' && prof.charName.trim();
    if (stored) setPlayerIdentity(this.game, stored.slice(0, 16));
    else c.saveProfile(u.first);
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
      <div class="profilebar">${profileChip(c, true)}${authBox(c)}</div>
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

/** Google's "G", for the sign-in button (Google sign-in branding guidelines). */
export const GOOGLE_G = `<svg class="gg" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`;

/** The Google button (white, the G, "Sign in with Google"). */
export function googleButton(cloud, cls = '') {
  const busy = cloud.status === 'signing-in';
  return `<button type="button" class="gsi ${cls}" data-auth="google" ${busy ? 'disabled' : ''}>${GOOGLE_G}<span>${busy ? 'Signing in…' : 'Sign in with Google'}</span></button>`;
}

/** Pause menu GAME tab: Sign out when signed in, the Google button when playing offline. */
export function authBox(cloud) {
  if (!cloud.configured) return '';
  if (cloud.user) return '<div class="authbox"><button class="btn small ghost" data-auth="signout">Sign out</button></div>';
  return `<div class="authbox">${googleButton(cloud, 'gsi-sm')}<p class="authmsg">${esc(cloud.notice)}</p></div>`;
}

/** Wire the buttons of an authBox inside root. Signing out from the pause menu returns to the sign-in screen. */
export function bindAuth(root, save) {
  const box = root.querySelector('.authbox');
  if (!box) return;
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-auth]');
    if (!b || b.disabled) return;
    e.preventDefault();
    const act = b.dataset.auth;
    save.game.audio?.play(act === 'signout' ? 'ui-back' : 'ui-select');
    if (act === 'google') return save.signIn();
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Sign out and quit to the title?'; return; }
    if (!save.canSave()) save.write(AUTO, { quiet: true });
    await save.cloud.flush();
    await save.signOut();
    await fadeTo(1, 500);
    location.reload(); // back through the loading screen to the sign-in screen
  });
}

/** The profile chip: Google photo (or initial), name, sync state. */
export function profileChip(cloud, wide = false) {
  const u = cloud.user;
  const name = u ? u.name : cloud.configured ? 'Guest' : 'Offline';
  const av = u?.photo ? `<img src="${esc(u.photo)}" alt="" referrerpolicy="no-referrer">` : `<span>${esc(name[0] || '?').toUpperCase()}</span>`;
  return `<div class="profilechip ${cloud.status} ${wide ? 'wide' : ''}"><i class="av">${av}</i><div><b>${esc(name)}</b><small><i class="dot"></i>${esc(cloud.label())}</small></div></div>`;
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
