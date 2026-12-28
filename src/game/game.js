// The game: owns the loop and wires every system together.
// Systems are plain objects with optional init(game), update(dt, game), lateUpdate(dt, game).
import * as THREE from 'three';
import { Physics } from '../core/physics.js';
import { Input } from '../core/input.js';
import { Player } from '../player/player.js';
import { CAST, preloadHumans } from '../player/character.js';
import { FollowCamera } from '../player/camera.js';
import { flatToRing } from '../core/geom.js';
import { buildingAt } from '../world/buildings.js';

export class Game {
  constructor({ renderer, scene, camera, atmosphere, world, settings, quality, startup }) {
    Object.assign(this, { renderer, scene, camera, atmosphere, world, settings, quality, startup });
    this.pixelCap = renderer.getPixelRatio();
    this.frameMs = 16;
    this.lastScale = 0;
    this.clock = new THREE.Clock();
    this.systems = [];
    this.timeScale = 1;
    this.state = 'title'; // title | play | paused | wheel | switching | dead | cutscene
    this.cinematic = null; // (dt) => {} moves the camera instead of the follow camera (intro cuts)
    this.hudEl = document.getElementById('hud');
    this.stats = { distanceFoot: 0, distanceDriven: 0, shots: 0, hits: 0, kills: 0, carsStolen: 0, crashes: 0, explosions: 0, deaths: 0, busted: 0, playTime: 0, maxStars: 0, jumps: 0 };
    this.cash = 2500;
  }

  async init() {
    this.physics = await Physics.create();
    this.physics.buildStatic(this.world);
    await preloadHumans();
    this.input = new Input(this.renderer.domElement);
    this.cam = new FollowCamera(this.camera, this.world.collision);
    this.cam.sens = 0.0022 * this.settings.sensitivity;

    // the three playable characters, each somewhere on campus
    this.players = CAST.map((def) => {
      const p = new Player(def, this.world, this.physics);
      this.scene.add(p.obj);
      return p;
    });
    // you start just inside the main gate; the other two are elsewhere on campus
    const spots = [this.mainGateSpot(), this.spawnNear('SDSB', 1), this.spawnNear('Male Hostel 7', 2)];
    this.players.forEach((p, i) => p.place(spots[i].x, spots[i].z, spots[i].h));
    this.current = 0;
    this.cam.yaw = this.player.heading;

    // optional systems: loaded if present so the game still runs while they are being built
    const modules = import.meta.glob('./*.js');
    const core = new URLSearchParams(location.search).has('core'); // ?core: world and player only
    for (const mod of core ? [] : ['audio', 'effects', 'vehicles', 'weapons', 'peds', 'wanted', 'hud', 'menu', 'wheel', 'switcher', 'missions', 'save', 'cheats', 'minigames', 'interiors']) {
      const load = modules[`./${mod}.js`];
      if (!load) continue;
      const m = await load();
      if (m.default) {
        const sys = new m.default(this);
        this[mod] = sys;
        this.systems.push(sys);
      }
    }
    for (const s of this.systems) await s.init?.(this);
    this.debug = new URLSearchParams(location.search).has('debug');
    if (this.debug) this.setupInspector();
  }

  get player() { return this.players[this.current]; }

  /**
   * A free spot just inside the main gate (campus.json gates[].main), on the kerb beside the
   * entrance road, facing into campus. Used for the start and for WASTED/BUSTED respawns.
   */
  mainGateSpot() {
    const gates = this.world.data.gates || [];
    const g = gates.find((x) => x.main) || gates[0];
    if (!g) return this.spawnNear('Khoka', 0);
    const [dx, dz] = g.in || [0, 1];
    const side = (g.w || 7) / 2 + 2.5; // off the carriageway, on the right-hand verge
    const h = Math.atan2(-dx, -dz);
    // 2.5 m clear all round, so the follow camera is not jammed against the guard house
    for (let along = 18; along < 70; along += 3)
      for (const s of [side, -side, side + 2, -side - 2]) {
        const x = g.x + dx * along - dz * s, z = g.z + dz * along + dx * s;
        if (!this.world.inCampus(x, z) || this.world.collision.inside(x, 1, z)) continue;
        if (this.world.collision.resolve(x, z, 2.5).hit) continue;
        return { x, z, h };
      }
    return this.spawnNear('Khoka', 0);
  }

  /** A free spot near a named place (falls back to the middle of campus). */
  spawnNear(name, seed = 0) {
    const pl = this.world.places.find((p) => p.name.toLowerCase().includes(name.toLowerCase()));
    const [cx, cz] = pl ? pl.c : [0, 0];
    for (let r = 3; r < 120; r += 2) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2 + seed;
        const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        if (!this.world.inCampus(x, z) || this.world.collision.inside(x, 1, z)) continue;
        if (this.world.collision.resolve(x, z, 0.8).hit) continue;
        return { x, z, h: Math.atan2(-(cx - x), -(cz - z)) }; // facing the place
      }
    }
    return { x: 0, z: 0, h: 0 };
  }

  start() {
    // the GTA-style startup (src/ui/startup.js) owns the title flow; the plain title is a fallback
    if (this.startup) this.startup.ready(this);
    else this.showTitle();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  showTitle() {
    const t = document.createElement('div');
    t.className = 'title';
    t.innerHTML = `<div class="logo"><span class="g">GTA</span><span class="l">LUMS</span></div>
      <div class="press">CLICK TO PLAY</div>`;
    document.body.appendChild(t);
    document.getElementById('loading')?.classList.add('done');
    document.getElementById('legal')?.remove();
    this.titleCam = 0;
    t.addEventListener('click', () => {
      t.remove();
      this.state = 'play';
      this.input.lock();
      this.audio?.unlock?.();
      this.notify?.('Welcome to LUMS. Press <kbd>Esc</kbd> for the map and menu.');
    }, { once: true });
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const input = this.input;
    if (this.state === 'title') {
      // no simulation behind the title: the startup flies the camera and says when to draw (30 fps)
      let draw = true;
      if (this.startup) draw = this.startup.frame(dt);
      else {
        this.titleCam += dt * 0.04;
        this.camera.position.set(Math.cos(this.titleCam) * 150 - 40, 60, Math.sin(this.titleCam) * 150);
        this.camera.lookAt(-40, 5, 0);
      }
      if (draw) {
        this.atmosphere.update(this.startup?.centre || this.titleFocus || (this.titleFocus = new THREE.Vector3()), this.camera);
        this.world.streamer.update(this.camera.position);
        this.renderer.render(this.scene, this.camera);
      }
      this.hud?.afterRender(dt, this); // hides itself in the title
      input.endFrame();
      return;
    }
    if (this.state === 'play' && input.hit('pause')) this.menu ? this.menu.open() : null;
    if (this.state === 'play' && input.hit('map')) this.menu ? this.menu.open('map') : null;
    if (this.state === 'play' && !input.locked && input.mouse.leftPressed) input.lock();
    if (input.hit('time')) this.atmosphere.set(this.atmosphere.hour + 1);
    if (input.hit('debug')) this.toggleDebug();

    const sdt = dt * this.timeScale;
    const playing = this.state === 'play' || this.state === 'wheel';
    if (this.state !== 'paused') {
      if (playing) {
        const look = input.look();
        // flying a helicopter the mouse is the cyclic; hold the right button to look around
        const still = this.state === 'wheel' || (this.player.vehicle?.heli && !input.aim()) ? 0 : 1;
        this.cam.look(look.dx * still, look.dy * (this.settings.invertY ? -1 : 1) * still);
      }
      for (const s of this.systems) s.update?.(sdt, this);
      const p = this.player;
      const aiming = this.weapons?.aiming ?? false;
      if (playing && !p.vehicle) {
        const before = p.pos.clone();
        p.update(sdt, this.state === 'play' ? input : null, this.cam.yaw, aiming, this.weapons?.twoHanded ?? false, this.cam.pitch);
        this.stats.distanceFoot += before.distanceTo(p.pos);
      }
      for (const o of this.players) if (o !== p && !o.vehicle) o.idle(sdt);
      this.physics.step(dt, this.timeScale);
      for (const s of this.systems) s.lateUpdate?.(sdt, this);
      if (this.cinematic) this.cinematic(dt);
      else if (this.state !== 'switching') {
        const target = p.vehicle ? p.vehicle.cameraTarget() : p.pos;
        const mode = p.vehicle ? (p.vehicle.heli ? 'heli' : 'drive') : aiming ? 'aim' : 'foot';
        this.cam.update(dt, target, mode, p.vehicle ? p.vehicle.heading : p.heading, p.vehicle ? p.vehicle.speed : p.speed);
      }
      this.stats.playTime += dt;
    }
    this.atmosphere.update(this.player.pos, this.camera);
    this.wideView(this.state === 'switching');
    this.world.streamer.update(this.camera.position);
    this.cullVehicles();
    this.renderer.render(this.scene, this.camera);
    for (const s of this.systems) s.afterRender?.(dt, this);
    this.adaptResolution(dt);
    input.endFrame();
  }

  /** The character-switch sky cam needs to see the whole campus: thin the fog and push the far plane out. */
  wideView(on) {
    if (on === !!this.wide) return;
    this.wide = on;
    const Q = this.quality || { draw: 330, fog: 0.0062 };
    this.scene.fog.density = on ? Q.fog * 0.3 : Q.fog;
    this.camera.far = on ? 1400 : Q.draw + 60;
    this.camera.updateProjectionMatrix();
    this.world.streamer.draw = on ? 1000 : Q.draw;
    this.atmosphere.sky.scale.setScalar(on ? 1300 : Q.draw);
    if (on) for (const c of this.world.streamer.chunks) c.visible = true;
  }

  /** Vehicles are 10-25 meshes each: draw only the ones near the camera (and always your own). */
  cullVehicles() {
    const list = this.vehicles?.list;
    if (!list || (this.cullTick = (this.cullTick || 0) + 1) % 6) return;
    const max = (this.quality?.draw || 330) * 0.45, c = this.camera.position;
    for (const v of list) {
      const p = v.obj.position;
      v.obj.visible = v === this.player.vehicle || Math.hypot(p.x - c.x, p.z - c.z) < max;
    }
  }

  /** Drop the render resolution when frames run long, and bring it back when there is headroom. */
  adaptResolution(dt) {
    this.frameMs = this.frameMs * 0.95 + dt * 1000 * 0.05;
    const now = performance.now();
    if (now - this.lastScale < 1500) return;
    const pr = this.renderer.getPixelRatio();
    if (this.frameMs > 21 && pr > 0.6) this.renderer.setPixelRatio(Math.max(0.6, pr - 0.1));
    else if (this.frameMs < 14 && pr < this.pixelCap) this.renderer.setPixelRatio(Math.min(this.pixelCap, pr + 0.05));
    else return;
    this.lastScale = now;
  }

  toggleDebug() {
    this.debugOn = !this.debugOn;
    if (this.debugOn && !this.inspectorReady) this.setupInspector();
  }

  /** ?debug or the ` key: click a building to see its OSM id, height and where the height came from. */
  setupInspector() {
    this.inspectorReady = true;
    const box = document.createElement('div');
    box.className = 'inspect';
    box.style.display = 'none';
    this.hudEl.appendChild(box);
    const ray = new THREE.Raycaster();
    this.renderer.domElement.addEventListener('click', () => {
      if (!this.debugOn && !this.debug) return;
      ray.setFromCamera(new THREE.Vector2(0, 0), this.camera);
      const hit = ray.intersectObjects(this.world.pickables, false)[0];
      if (!hit) return;
      const bi = buildingAt(hit);
      const b = this.world.data.buildings[bi];
      if (!b) return;
      const key = b.id;
      const osm = `https://www.openstreetmap.org/${key[0] === 'w' ? 'way' : 'relation'}/${key.slice(1)}`;
      box.style.display = 'block';
      box.innerHTML = `<b>${b.name || '(unnamed)'}</b> · ${key} · style ${b.style} · ${b.h} m (${b.src})<br>Edit <code>data/buildings.json</code> → "${key}" · <a href="${osm}" target="_blank">OSM</a>`;
    });
  }

  notify(html, ms = 6000) {
    this.hudApi?.help(html, ms);
  }
}

export { flatToRing };
