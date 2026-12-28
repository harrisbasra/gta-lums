// Enterable building interiors: the PDC food court, the Library ground floor, an Academic Block
// corridor and lecture room, the SSE atrium and a lab, an M5 hostel room (a save point) and the
// Masjid prayer hall. Researched from photos of the real rooms (docs/INTERIORS.md).
//
// How it works: every interior is a "pocket" built on its own above its building, at
// y = POCKET_Y + 30 m x index, with its own floor, walls, colliders and lights. Walk into the
// glowing marker at a building's door (or call enter()) and, behind a short fade, you are placed in
// the pocket; walk into the marker inside the door and you are back outside. While inside, the
// camera renders only the interior's layer (kit.LAYER), so the campus costs no draw calls, the
// follow camera collides with the interior walls, and the HUD shows the room's name and floor plan.
// Pockets are built on first entry and dropped (geometry, textures, colliders, people) a while
// after you leave. Outdoors the system costs the doors' four draw calls and a distance check.
//
// Being inside is decided by where the player is (y above POCKET_Y - 50 and within a pocket), so
// loading a save made in the hostel room, switching characters or respawning all just work.
//
// API (game.interiors): list [{id, name, building}], current (id | null), enter(id, spotName?,
// {fade}) -> Promise, exit({fade}) -> Promise, spot(id, name) or spot('id.name') ->
// {x, y, z, heading} in world space, onEnter(cb(id)), onExit(cb(id)), doors [{id, x, z, heading}],
// inside(id?) -> bool. Masjid: weapons are holstered, attacks disabled and the wanted level frozen.
import * as THREE from 'three';
import { Builder, Materials, LAYER } from '../interiors/kit.js';
import { doorFor, exteriorDoors } from '../interiors/doors.js';
import { G, groups } from '../core/physics.js';
import { Character } from '../player/character.js';
import { civilianLook } from '../combat/looks.js';
import { fadeTo } from '../ui/startup.js';
import pdc from '../interiors/pdc.js';
import library from '../interiors/library.js';
import academic from '../interiors/academic.js';
import sse from '../interiors/sse.js';
import hostel from '../interiors/hostel.js';
import masjid from '../interiors/masjid.js';

const DEFS = [pdc, library, academic, sse, hostel, masjid];
const POCKET_Y = 300; // m: above everything on campus (the tallest building is 27.6 m)
const STEP_Y = 30;
const DROP_AFTER = 90; // s after leaving before a pocket is disposed
const DOOR_R = 0.85; // m: walk this close to a marker to go through
const PLAN_COLOURS = { floor: '#4a4e55', counter: '#8a6a45', table: '#6a6e75', block: '#2a2c30', stair: '#7c8796', water: '#3a6a8a', seat: '#5a6f8f' };
const ANIM = { speed: 0, sitting: false }; // reused every frame

export default class Interiors {
  constructor(game) {
    this.game = game;
    this.defs = DEFS;
    this.list = DEFS.map((d) => ({ id: d.id, name: d.name, building: d.building }));
    this.current = null;
    this.pockets = new Map(); // id -> built pocket
    this.enterCbs = new Set();
    this.exitCbs = new Set();
    this.busy = false;
    this.armed = true;
    this.t = 0;
  }

  init(game) {
    const data = game.world.data;
    this.doors = [];
    DEFS.forEach((def, i) => {
      const d = doorFor(def, data);
      def.index = i;
      def.doorPt = d;
      const c = d ? d.building : data.buildings.find((b) => b.id === def.building);
      // pocket origin: above the building's door (so the HUD, saves and the map name the right place)
      const ox = d ? d.x - d.nx * 12 : 0, oz = d ? d.z - d.nz * 12 : 0;
      def.origin = new THREE.Vector3(ox, POCKET_Y + i * STEP_Y, oz);
      if (d) this.doors.push({ id: def.id, x: d.x, z: d.z, nx: d.nx, nz: d.nz, heading: d.heading, w: d.w, mx: d.x + d.nx * 1.0, mz: d.z + d.nz * 1.0, def, name: c?.name });
    });
    this.doorGroup = exteriorDoors(this.doors);
    game.scene.add(this.doorGroup);
    this.wrapWeapons(game);
    this.buildOverlay(game);
  }

  // ------------------------------------------------------------------ public API
  onEnter(cb) { this.enterCbs.add(cb); return () => this.enterCbs.delete(cb); }
  onExit(cb) { this.exitCbs.add(cb); return () => this.exitCbs.delete(cb); }
  inside(id) { return id ? this.current === id : !!this.current; }
  def(id) { return DEFS.find((d) => d.id === id) || null; }

  /** A named spot in world space: spot('pdc', 'counter') or spot('pdc.counter'). */
  spot(id, name) {
    if (name === undefined && typeof id === 'string' && id.includes('.')) [id, name] = [id.slice(0, id.indexOf('.')), id.slice(id.indexOf('.') + 1)];
    const def = this.def(id);
    if (!def?.origin) return null; // not placed until init (systems that init earlier get null)
    const s = def.spots?.[name || 'entrance'] || this.pockets.get(id)?.B.spots[name];
    if (!s) return null;
    return { x: def.origin.x + s.x, y: def.origin.y + (s.y || 0), z: def.origin.z + s.z, heading: s.heading || 0 };
  }

  /** Go inside (from anywhere): fade, build if needed, place the player at the spot (default: the entrance). */
  async enter(id, spotName = 'entrance', { fade = true } = {}) {
    const def = this.def(id);
    if (!def || this.busy) return false;
    const g = this.game, p = g.player;
    this.busy = true;
    const hold = fade && g.state === 'play';
    if (hold) g.state = 'cutscene';
    if (fade) await fadeTo(1, 380);
    if (p.vehicle) g.vehicles?.exit?.(p, true);
    this.activate(def);
    const s = this.spot(id, spotName) || this.spot(id, 'entrance');
    p.place(s.x, s.z, s.heading, s.y + 0.02);
    g.cam.yaw = s.heading;
    g.cam.pitch = -0.12;
    this.armed = false;
    if (hold) g.state = 'play';
    if (fade) fadeTo(0, 450);
    this.busy = false;
    return true;
  }

  /** Leave the current interior through its door. */
  async exit({ fade = true } = {}) {
    const def = this.def(this.current);
    if (!def || this.busy) return false;
    const g = this.game, p = g.player;
    this.busy = true;
    const hold = fade && g.state === 'play';
    if (hold) g.state = 'cutscene';
    if (fade) await fadeTo(1, 380);
    const d = def.doorPt;
    const x = d ? d.x + d.nx * 2.4 : 0, z = d ? d.z + d.nz * 2.4 : 0;
    p.place(x, z, d ? d.heading : 0, 0);
    g.cam.yaw = d ? d.heading : 0;
    g.cam.pitch = -0.16;
    this.deactivate();
    this.armed = false;
    if (hold) g.state = 'play';
    if (fade) fadeTo(0, 450);
    this.busy = false;
    return true;
  }

  // ------------------------------------------------------------------ pockets
  build(def) {
    const g = this.game;
    this.mats ||= new Materials(g.renderer);
    const B = new Builder(this.mats);
    def.build(B, { M: this.mats, game: g });
    const group = B.finish(def.origin);
    g.scene.add(group);
    const dropColliders = B.colliders(def.origin, g.physics, G, groups);
    // exit marker inside the door
    const ex = def.exitAt;
    const marker = this.markerMesh();
    marker.position.set(def.origin.x + ex.x, def.origin.y + 0.03, def.origin.z + ex.z);
    group.parent.add(marker);
    // camera blockers and walkable air in world space
    const o = def.origin;
    const cam = B.cam.map((b) => ({ x0: b.x0 + o.x, y0: b.y0 + o.y, z0: b.z0 + o.z, x1: b.x1 + o.x, y1: b.y1 + o.y, z1: b.z1 + o.z }));
    const air = B.air.map((b) => ({ x0: b.x0 + o.x, y0: b.y0 + o.y, z0: b.z0 + o.z, x1: b.x1 + o.x, y1: b.y1 + o.y, z1: b.z1 + o.z }));
    const people = B.people.map((s) => this.makePerson(s, o));
    for (const pp of people) group.parent.add(pp.char.root);
    const pocket = { def, B, group, marker, dropColliders, cam, air, people, idle: 0 };
    this.pockets.set(def.id, pocket);
    return pocket;
  }

  dispose(pocket) {
    const g = this.game;
    pocket.dropColliders?.();
    pocket.dropColliders = null;
    g.scene.remove(pocket.group);
    g.scene.remove(pocket.marker);
    pocket.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    for (const pp of pocket.people) {
      g.scene.remove(pp.char.root);
      // body geometry is shared by every character: keep it
      pp.char.material?.dispose?.();
      pp.char.mixer.stopAllAction();
    }
    this.pockets.delete(pocket.def.id);
    // materials are shared: drop them when no pocket is left
    if (!this.pockets.size && this.mats) { this.mats.dispose(); this.mats = null; }
  }

  makePerson(s, o) {
    let look = s.look;
    if (look === 'civ') look = civilianLook();
    else if (look === 'male') { do look = civilianLook(); while (look.female); }
    else if (look === 'staff') look = { sex: 'm', outfit: 'kameez', shirt: '#ecebe4', pants: '#ecebe4', shoes: '#2a2a2a', cap: true, capColor: '#f2f2f0', hairCut: 'buzzed', beard: Math.random() < 0.6, bag: null, skin: ['#9c6b4a', '#a97a56', '#8d5a3b', '#b07c58'][Math.floor(Math.random() * 4)] };
    const char = new Character(look);
    char.root.position.set(o.x + s.x, o.y + (s.y || 0), o.z + s.z);
    char.root.rotation.y = s.heading + Math.PI;
    char.root.traverse((m) => m.layers.set(LAYER));
    const seated = s.pose === 'sit' || s.pose === 'sitTalk';
    if (s.pose !== 'idle' && s.pose !== 'sit') char.play(s.pose, { loop: true, fade: 0 });
    // standing people are solid
    return { char, pose: s.pose, seated, phase: Math.random() * 3 };
  }

  markerMesh() {
    if (!this.markerGeo) {
      const ring = this.doorGroup.children.find((c) => c.isInstancedMesh);
      this.markerGeo = ring.geometry;
      this.markerMat = ring.material;
    }
    const m = new THREE.Mesh(this.markerGeo, this.markerMat);
    m.layers.set(LAYER);
    m.renderOrder = 5;
    return m;
  }

  /** Make def the active pocket (build if needed) and switch the view, HUD and rules to it. */
  activate(def) {
    if (this.current === def.id) return;
    if (this.current) this.deactivate(true);
    const g = this.game;
    let pocket = this.pockets.get(def.id);
    if (!pocket) pocket = this.build(def);
    else if (!pocket.dropColliders) pocket.dropColliders = pocket.B.colliders(def.origin, g.physics, G, groups);
    pocket.group.visible = pocket.marker.visible = true;
    for (const pp of pocket.people) pp.char.root.visible = true;
    pocket.idle = 0;
    this.current = def.id;
    this.pocket = pocket;
    // render only the interior (and the player, whose meshes get the layer too)
    g.camera.layers.set(LAYER);
    this.tagPlayer(true);
    // the follow camera collides with the interior's walls
    this.camProxy ||= { inside: (x, y, z) => this.camBlocked(x, y, z) };
    if (g.cam.collision !== this.camProxy) this.camSaved = g.cam.collision;
    g.cam.collision = this.camProxy;
    this.masjid = def.id === 'masjid';
    if (this.masjid) { this.heldWeapon = g.weapons?.current; g.weapons?.select?.('fists'); this.frozenStars = g.wanted?.level ?? 0; }
    this.showOverlay(def);
    for (const cb of this.enterCbs) { try { cb(def.id); } catch (e) { console.error(e); } }
  }

  deactivate(switching = false) {
    const g = this.game, pocket = this.pocket;
    const id = this.current;
    this.current = null;
    this.pocket = null;
    if (pocket) {
      pocket.group.visible = pocket.marker.visible = false;
      for (const pp of pocket.people) pp.char.root.visible = false;
      pocket.dropColliders?.();
      pocket.dropColliders = null;
    }
    if (!switching) {
      g.camera.layers.set(0);
      if (this.camSaved) g.cam.collision = this.camSaved;
      this.tagPlayer(false);
      this.hideOverlay();
    }
    if (this.masjid && this.heldWeapon && g.weapons?.has?.(this.heldWeapon)) g.weapons.select(this.heldWeapon); // draw it again outside
    this.masjid = false;
    for (const cb of this.exitCbs) { try { cb(id); } catch (e) { console.error(e); } }
  }

  /** Give every playable character's meshes the interior layer (as well as layer 0), or take it away. */
  tagPlayer(on) {
    for (const pl of this.game.players) pl.obj.traverse((o) => (on ? o.layers.enable(LAYER) : o.layers.disable(LAYER)));
  }

  /** Camera blocked: outside every walkable volume of the current pocket, or inside a wall / column. */
  camBlocked(x, y, z) {
    const P = this.pocket;
    if (!P) return this.camSaved && this.camSaved !== this.camProxy ? this.camSaved.inside(x, y, z) : null;
    let inAir = false;
    for (const a of P.air) if (x > a.x0 + 0.15 && x < a.x1 - 0.15 && z > a.z0 + 0.15 && z < a.z1 - 0.15 && y > a.y0 + 0.1 && y < a.y1 - 0.15) { inAir = true; break; }
    if (!inAir) return true;
    for (const b of P.cam) if (x > b.x0 - 0.1 && x < b.x1 + 0.1 && z > b.z0 - 0.1 && z < b.z1 + 0.1 && y > b.y0 && y < b.y1) return true;
    return null;
  }

  /** Which pocket a point is in (y and the pocket's extent), or null. */
  pocketAt(p) {
    if (p.y < POCKET_Y - 50) return null;
    for (const d of DEFS) {
      const e = d.extent, o = d.origin;
      if (p.y < o.y - 4 || p.y > o.y + e[4] + 2) continue;
      if (p.x >= o.x + e[0] - 1 && p.x <= o.x + e[2] + 1 && p.z >= o.z + e[1] - 1 && p.z <= o.z + e[3] + 1) return d;
    }
    return null;
  }

  // ------------------------------------------------------------------ frame
  update(dt, game) {
    this.t += dt;
    const p = game.player;
    // where are we? (saves, switches and respawns can move the player in or out)
    if (!this.busy) {
      const here = p.vehicle ? null : this.pocketAt(p.pos);
      if (here && here.id !== this.current) this.activate(here);
      else if (!here && this.current) this.deactivate();
    }
    // drop pockets nobody has been in for a while
    for (const pk of this.pockets.values()) {
      if (pk === this.pocket) continue;
      pk.idle += dt;
      if (pk.idle > DROP_AFTER) this.dispose(pk);
    }
    if (this.current) this.updateInside(dt, game);
    else this.updateOutside(dt, game);
  }

  updateOutside(dt, game) {
    const sm = this.doorGroup.userData.shaftMat;
    sm.uniforms.t.value = this.t;
    const p = game.player;
    if (this.busy || game.state !== 'play' || p.vehicle || p.dead) return;
    let near = null, nd = Infinity;
    for (const d of this.doors) {
      const dist = Math.hypot(p.pos.x - d.mx, p.pos.z - d.mz);
      if (dist < nd) { nd = dist; near = d; }
    }
    if (!near) return;
    if (nd > 1.8) this.armed = true;
    // a hint once each time you come up to a door
    if (nd < 6 && this.hinted !== near.id) {
      this.hinted = near.id;
      game.notify?.(`<b>${near.def.name}</b>: walk into the marker to go inside.`, 2500);
    } else if (nd > 12 && this.hinted === near.id) this.hinted = null;
    if (this.armed && nd < DOOR_R && p.pos.y < 1.5) this.enter(near.id);
  }

  updateInside(dt, game) {
    const P = this.pocket, p = game.player, def = P.def;
    P.B.spinFans(this.t);
    // people
    for (const pp of P.people) { ANIM.sitting = pp.pose === 'sit'; pp.char.animate(dt, ANIM); }
    // the player's held weapon may have changed: keep the layer on everything they carry
    if ((this.tagT = (this.tagT || 0) + 1) % 20 === 0) this.tagPlayer(true);
    // masjid rules: no weapons drawn, wanted level frozen, nobody comes in after you
    if (this.masjid) {
      const W = game.weapons;
      if (W && W.current !== 'fists') W.select('fists');
      if (game.wanted) { game.wanted.evadeT = 0; if (game.wanted.level !== this.frozenStars) game.wanted.setLevel?.(this.frozenStars); }
    }
    game.vehicles?.securityHeli?.want?.(false); // the helicopter cannot follow you indoors
    this.drawPlan(dt, game);
    if (this.busy || game.state !== 'play' || p.dead) return;
    // the way out
    const ex = def.exitAt, o = def.origin;
    const de = Math.hypot(p.pos.x - (o.x + ex.x), p.pos.z - (o.z + ex.z));
    if (de > 1.6) this.armed = true;
    if (this.armed && de < DOOR_R) { this.exit(); return; }
    // interactions: press F (or E) near one
    let best = null, bd = Infinity;
    for (const it of P.B.interacts) {
      const d = Math.hypot(p.pos.x - (o.x + it.x), p.pos.z - (o.z + it.z));
      if (d < it.r && d < bd) { bd = d; best = it; }
    }
    if (best !== this.near) {
      this.near = best;
      if (best) game.notify?.(`Press <kbd>F</kbd> to ${best.label}.`, 3000);
    }
    if (best && (game.input.hit('enter') || game.input.pressed.has('KeyE'))) best.run(game, this);
  }

  // ------------------------------------------------------------------ helpers for interactions
  /** Pay for food or a drink: heal, take the money, say what it was. */
  buy(game, price, heal, text, stamina = false) {
    const p = game.player;
    if (game.cash < price) { game.notify?.(`You need Rs ${price}. You have Rs ${Math.floor(game.cash)}.`, 3000); return false; }
    if (p.health >= 100 && !stamina) { game.notify?.('You are not hungry.', 2200); return false; }
    game.cash -= price;
    p.health = Math.min(100, p.health + heal);
    if (stamina) p.stamina = 1;
    game.hudApi?.feed?.(`${text} · -Rs ${price}`);
    game.audio?.play?.('pickup');
    return true;
  }

  /** Sleep in the hostel bed: fade, six hours pass, full health, then the save menu opens. */
  async sleep(game) {
    if (this.busy) return;
    const why = game.save?.canSave?.();
    if (why) { game.notify?.(why, 3000); return; }
    this.busy = true;
    game.state = 'cutscene';
    await fadeTo(1, 600);
    game.atmosphere.set((game.atmosphere.hour + 6) % 24);
    game.player.health = 100;
    game.player.stamina = 1;
    await new Promise((r) => setTimeout(r, 500));
    game.state = 'play';
    await fadeTo(0, 600);
    this.busy = false;
    game.hudApi?.feed?.(`Slept until ${game.atmosphere.clock?.() || 'later'}. Health full.`);
    if (game.menu?.open) game.menu.open('game');
    else game.save?.write?.('slot1');
  }

  // ------------------------------------------------------------------ masjid: no fighting
  wrapWeapons(game) {
    const W = game.weapons;
    if (!W || W._interiorWrapped) return;
    W._interiorWrapped = true;
    const orig = W.update.bind(W);
    W.update = (dt, g) => {
      if (!this.masjid) return orig(dt, g);
      // holstered: keep projectiles flying and the reticle off, but no aiming, shooting or punching
      W.projectiles?.update?.(dt);
      W.aiming = W.twoHanded = W.scoped = false;
      if (W.reticle) W.reticle.visible = false;
      if (W.arc) W.arc.visible = false;
      if (W.arcRing) W.arcRing.visible = false;
      if (W.scopeEl) W.scopeEl.style.display = 'none';
    };
  }

  // ------------------------------------------------------------------ HUD: name and floor plan
  buildOverlay(game) {
    const root = game.hudEl || document.body;
    const wrap = document.createElement('div');
    wrap.className = 'interior-hud';
    wrap.style.cssText = 'position:absolute;inset:0;pointer-events:none;display:none;z-index:3';
    wrap.innerHTML = `<canvas style="position:absolute;left:28px;bottom:28px;width:250px;height:170px;border-radius:12px;box-shadow:0 0 0 3px rgba(0,0,0,.7),0 6px 18px rgba(0,0,0,.45);background:#15171a"></canvas>
      <div class="location" style="opacity:0"><div class="a"></div><div class="b"></div></div>`;
    root.appendChild(wrap);
    this.hud = { wrap, cv: wrap.querySelector('canvas'), loc: wrap.querySelector('.location'), a: wrap.querySelector('.location .a'), b: wrap.querySelector('.location .b') };
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.hud.cv.width = 250 * dpr;
    this.hud.cv.height = 170 * dpr;
    this.hud.dpr = dpr;
  }

  showOverlay(def) {
    const H = this.hud;
    if (!H) return;
    H.wrap.style.display = 'block';
    H.a.textContent = def.name;
    H.b.textContent = def.sub || '';
    H.loc.style.transition = 'opacity 1s';
    H.loc.style.opacity = 1;
    clearTimeout(this.locTimer);
    this.locTimer = setTimeout(() => { H.loc.style.opacity = 0; }, 5000);
    // hide the campus minimap and location banner under ours
    const hudEl = this.game.hudEl;
    this.hidden = [...(hudEl?.querySelectorAll('.minimap, .hudroot > .location, .location') || [])].filter((e) => !H.wrap.contains(e));
    for (const e of this.hidden) e.style.visibility = 'hidden';
    this.planT = 1;
  }

  hideOverlay() {
    const H = this.hud;
    if (H) H.wrap.style.display = 'none';
    for (const e of this.hidden || []) e.style.visibility = '';
    this.hidden = null;
  }

  /** The interior's floor plan, north up, the player as an arrow (redrawn ~15 times a second). */
  drawPlan(dt, game) {
    const H = this.hud, P = this.pocket;
    if (!H || !P || (this.planT += dt) < 1 / 15) return;
    this.planT = 0;
    const show = game.state === 'play' || game.state === 'wheel';
    H.wrap.style.visibility = show ? 'visible' : 'hidden';
    if (!show) return;
    const ctx = H.ctx || (H.ctx = H.cv.getContext('2d')), dpr = H.dpr, w = 250, h = 170;
    const e = P.def.extent, o = P.def.origin;
    const sx = (w - 24) / (e[2] - e[0]), sz = (h - 24) / (e[3] - e[1]);
    const k = Math.min(sx, sz);
    const cx = (e[0] + e[2]) / 2, cz = (e[1] + e[3]) / 2;
    const X = (x) => (w / 2 + (x - cx) * k) * dpr, Z = (z) => (h / 2 + (z - cz) * k) * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#15171a';
    ctx.fillRect(0, 0, w * dpr, h * dpr);
    for (const r of P.B.plan) {
      ctx.fillStyle = PLAN_COLOURS[r.kind] || '#555';
      ctx.fillRect(X(r.x0), Z(r.z0), (r.x1 - r.x0) * k * dpr, (r.z1 - r.z0) * k * dpr);
    }
    // the door
    const ex = P.def.exitAt;
    ctx.fillStyle = '#ffd65a';
    ctx.beginPath();
    ctx.arc(X(ex.x), Z(ex.z), 4 * dpr, 0, 7);
    ctx.fill();
    // people
    ctx.fillStyle = '#c9ced6';
    for (const pp of P.people) {
      const r = pp.char.root.position;
      ctx.fillRect(X(r.x - o.x) - 1.5 * dpr, Z(r.z - o.z) - 1.5 * dpr, 3 * dpr, 3 * dpr);
    }
    // the player
    const pl = game.player;
    const px = X(pl.pos.x - o.x), pz = Z(pl.pos.z - o.z);
    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(-pl.heading);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -7 * dpr);
    ctx.lineTo(5 * dpr, 6 * dpr);
    ctx.lineTo(0, 3 * dpr);
    ctx.lineTo(-5 * dpr, 6 * dpr);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = `bold ${11 * dpr}px Arial, sans-serif`;
    ctx.fillText(P.def.name.toUpperCase(), 10 * dpr, 16 * dpr);
  }
}
