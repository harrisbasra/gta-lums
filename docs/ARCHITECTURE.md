# Architecture

GTA LUMS is a browser game: [three.js](https://threejs.org) for rendering, [Rapier](https://rapier.rs) (WASM) for physics, [Vite](https://vite.dev) for the dev server and build. Plain JavaScript ES modules, no framework.

## Units and axes

- Metres, seconds, kilograms, newtons, radians.
- World axes: **x = east, y = up, z = south**. (three.js looks down -z, so north is -z.)
- Origin: `REF` in `scripts/geo.mjs` (31.4704 N, 74.4100 E, near the Academic Block). y = 0 is ground level; campus is flat.
- Headings: `0` faces north (-z) and angles increase anticlockwise seen from above, so forward is `(-sin h, 0, -cos h)`. The camera `yaw` uses the same convention.

## Data flow

```
OpenStreetMap ──fetch-osm──> data/osm/lums-area.osm.json ─┐
aerial imagery ─detect-trees─> data/trees.json ─────────────┼─build-campus─> public/data/campus.json ──> game
hand-curated ───────────────> data/buildings.json ──────────┘
```

`public/data/campus.json` holds: `campus` (outline), `buildings` (outer/holes as flat `[x,z,...]`, `h`, `minH`, `style`, `roof`, `campus`, `src`), `areas` (lawns, pitches, parking, water), `roads` (`kind`, `w`, `pts`, `campus`), `waterways`, `gates`, `pois`, `furniture`, `solar`, `trees` (flat `[x, z, crownRadius, ...]`).

## Source layout

| Path | What |
|---|---|
| `src/main.js` | Renderer, scene, loading screen, starts the `Game`. |
| `src/core/` | Engine pieces with no game rules: `physics.js` (Rapier world, static campus colliders, rays, blasts), `collision.js` (fast 2D grid used by the camera and spawning), `input.js` (keyboard, mouse, gamepad, bindings), `textures.js` (procedural canvas textures), `geom.js`. |
| `src/world/` | Builds the place from `campus.json`: `ground.js`, `buildings.js` + `styles.js`, `surface.js` (CC0 photo PBR materials laid on in world space, rain wetness and puddles, lit windows), `trees.js` + `foliage.js` (species leaf atlases, wind, far versions), `grass.js` (blades, high and ultra), `decals.js` (road wear), `props.js`, `sky.js` (HDRI skies turned to the real Lahore sun, day-night clock, weather, rain, lamp light pools, reflection map), `world.js` (assembles everything). Textures in `public/textures/`, skies in `public/hdri/`. |
| `src/story/` | The story (see [STORY.md](STORY.md)): `script/` (cast and lines), `cutscene.js` (director), `voice.js`, `phone.js`, `runner.js` (mission steps), `actors.js`, `places.js`, `ui.js`, `story.js` (`game.story`). Voices in `public/audio/voice/`, rendered by `scripts/voice/`. |
| `src/minigames/` | Cricket, penalties, basketball and carrom for `src/game/minigames.js` (see [MINIGAMES.md](MINIGAMES.md)). |
| `src/player/` | `character.js` (procedural, animated person, and the playable `CAST`), `player.js` (on-foot movement through Rapier's character controller), `camera.js` (third-person follow camera). |
| `src/game/` | `game.js` (loop and wiring) plus one file per system (below). |
| `src/vehicles/` | Vehicle dynamics: `vehicle.js` (cars and bikes: raycast suspension, tyres, drivetrain), `heli.js` (helicopter flight model and assists), `heli-model.js`, `heli-ai.js` (helipad, security helicopter), `models.js` (bikes, rickshaw, cart, and the entry point `buildModel`), `car-model.js` (cars: lofted bodies, projected lamps and grilles, per-style detail maps, far LOD), `look.js` (shared materials and trim atlas, lamp textures, wheels, plates, the vehicles' sky reflection map), `specs.js`. `node scripts/sim-vehicles.mjs` and `node scripts/sim-heli.mjs` check them against published figures. |
| `src/ui/` | `style.css`, `settings.js`. |
| `src/interiors/` | Enterable interiors for `src/game/interiors.js`: `kit.js` (builder, materials, layer), `furniture.js`, `textures.js`, `doors.js` (front doors on the outlines), one file per room. See [INTERIORS.md](INTERIORS.md). |

## Systems

A system is `src/game/<name>.js` with a default-exported class. `Game.init()` loads, in this order, any of: `audio`, `effects`, `vehicles`, `weapons`, `peds`, `wanted`, `hud`, `menu`, `wheel`, `switcher`, `missions`, `save`, `cheats`, `minigames`, `interiors`, constructs it with `new System(game)`, stores it as `game.<name>`, then calls `await init(game)`. Each frame the game calls `update(dt, game)` on every system, moves the player, steps physics, then `lateUpdate(dt, game)`, moves the camera, renders, and calls `afterRender(dt, game)`. `dt` is already scaled by `game.timeScale` (slow motion in the wheels).

Systems talk through `game.<other>?.method()` and must cope with the other system being absent.

### The `game` object

| Field | Meaning |
|---|---|
| `renderer, scene, camera` | three.js |
| `atmosphere` | `set(hour)`, `hour`, `clock()`, `night` (0..1), `sun` (DirectionalLight), `setWeather('clear' \| 'smog' \| 'rain' \| 'auto', instant)`, `weather`, `setTimeScale(k)`, `envMap` (high and ultra). Settings `timeScale` and `weather`. |
| `world` | `data` (campus.json), `collision` (2D grid: `inside(x,y,z)`, `resolve(x,z,r)`), `places` ([{name, kind, c:[x,z], ring?}]), `inCampus(x,z)`, `pickables`, `props` ({lamps, benches, bins, tables}), `campusRing`, `lamps`, `lampGlowMat` |
| `physics` | see below |
| `input` | `is(action)`, `hit(action)` (pressed this frame), `up(action)`, `move()` → {x,y}, `look()`, `fire()`, `aim()`, `mouse.wheel`, `lock()`, `unlock()`, `locked`. Actions in `BINDINGS` (`src/core/input.js`). |
| `cam` | FollowCamera: `yaw`, `pitch`, `shake` (set > 0 to shake), `update(...)` |
| `players`, `current`, `player` | The three playable characters; `player` is the one you control. |
| `state` | `'title' \| 'play' \| 'paused' \| 'wheel' \| 'switching' \| 'dead' \| 'cutscene' \| 'minigame'`. The player only moves in `'play'` (and `'wheel'`, without input). |
| `timeScale` | 1 normally; wheels set ~0.25. |
| `stats` | Counters shown in the menu (distanceFoot, distanceDriven, shots, hits, kills, carsStolen, crashes, explosions, deaths, busted, playTime, maxStars, jumps). |
| `cash` | Money, in rupees. |
| `waypoint` | `{x, z}` or null, set from the map. |
| `hudApi` | Set by the HUD: `help(html, ms)`, `banner(title, sub, kind)` (kind: `wasted` / `busted` / `passed`), `feed(text)`. Use `game.notify(html)` for help text. |

### Physics (`src/core/physics.js`)

- `physics.R` is the Rapier module, `physics.world` the Rapier world (120 Hz fixed step, gravity 9.81).
- `beforeStep` / `afterStep`: Sets of `(dt) => {}` callbacks run around every fixed step. Apply forces here (vehicles, ragdoll muscles).
- `sync(body, object3d)`: copies the body transform to the object after stepping. `unsync`, `remove(body)`.
- `colliderOwner`: Map from collider handle to the game object that owns it (Player, Vehicle, Ped, Prop). Register your colliders so rays and blasts can find you. Owners may implement `damage(amount, info)` where `info = { point, dir, impulse, attacker, weapon, kind }`.
- `ray(origin, dir, maxDist, { exclude: collider, filter: groups })` → `{ point, normal, toi, collider, owner }` or null.
- `blast(center, radius, impulse, onOwner)`: impulses every dynamic body in range and calls `onOwner(owner)` once per owner.
- Collision groups `G` and `groups(member, filterMask)`: `STATIC, VEHICLE, CHAR, RAGDOLL, PROP, BULLET_ONLY, WHEELRAY`.
- `contactHandlers`: Set of callbacks for contact force events (enable `ActiveEvents.CONTACT_FORCE_EVENTS` on a collider to receive them).

### Player (`src/player/player.js`)

`pos` (Vector3, feet), `vel`, `heading`, `speed`, `grounded`, `health` (0-100), `armour` (0-100), `stamina`, `vehicle` (null or the Vehicle being driven), `dead`, `char` (Character), `obj` (root Object3D), `body`/`collider` (kinematic capsule), `setEnabled(bool)`, `place(x, z, heading, y)`, `hurt(n)`, `def` (`{id, name, tag, blurb, look}`).

`Character` (`src/player/character.js`): `root`, `hold(mesh)` puts a mesh in the right hand, `animate(dt, {speed, air, aiming, aimPitch, driving, twoHanded})`, body pivots `hips, spine, neck, head, arms[{shoulder, elbow, hand}], legs[{hip, knee}]`. Bodies are CC0 MakeHuman meshes on the base rig (`meshes`, `faceMesh` with expression morphs, `bones` Map, `eyes`). Faces: `talk(on, intensity)`, `say(audio | seconds)` → Promise (lip sync), `lookAt(target)`, `expression(name)`, `blink()`, `prop('phone')`. Gesture clips for `play(name)` include `talkGesture1..3`, `point`, `shrug`, `facepalm`, `thinking`, `checkPhone`, `phoneCall`, `sitTable`. Looks with `hd: true` get the detailed face for close-ups.

## Interiors

`src/game/interiors.js` (`game.interiors`) makes six buildings enterable: `pdc`, `library`, `academic`, `sse-atrium`, `hostel-room` and `masjid`. Each interior is a pocket built lazily high above its building (y = 300 m + 30 m × index) with its own colliders and lights. It renders on its own layer (7), so while you are inside, the camera draws only the interior. The follow camera's collision is swapped for the interior's walls. Being inside is decided from the player's position, so saves, character switches and respawns need no special handling.

API: `list`, `current`, `enter(id, spot?, {fade})`, `exit({fade})`, `spot(id, name)` / `spot('id.name')` → `{x, y, z, heading}`, `onEnter(cb)`, `onExit(cb)`, `inside(id?)`, `doors`. In the Masjid, weapons are holstered and the wanted level is frozen. Details, named spots and the research behind each room are in [INTERIORS.md](INTERIORS.md).

## Startup, saves and sign-in

- `src/ui/startup.js` owns everything before play: the legal splash, the loading screen (artwork in `public/art/`, tips, progress), the required Google sign-in screen (skipped with `?offline`), the main menu over the illustrated artwork (Story Mode, Profile, Settings, Credits) and the New Game intro. While it runs, `game.state` is `'title'` (menus) or `'cutscene'` (intro), and `game.cinematic`, when set, drives the camera instead of the follow camera. It ends in `startup.enterPlay()` with `game.state = 'play'`.
- `src/game/save.js` (`game.save`): manual slots `slot1`-`slot3`, `auto` (every 3 minutes of play and after a mission passes), `save(slot)`, `load(slot)`, `list()`. Stored in localStorage (`gta-lums-saves-v1`). A save holds each character's position, health and armour, weapons, cash, stats, missions passed, the hour and settings.
- Signing in unlocks the third character (`CAST` entry with id `player`) under the player's first name (`setPlayerIdentity()` in `save.js`); signing out locks and hides it again.
- `src/game/cheats.js`: typed cheat codes and an F1 console ([CHEATS.md](CHEATS.md)).
- `src/core/cloud.js` syncs saves to Firebase (`players/{uid}/slots/{slotId}`) when you sign in, merging local and cloud copies (newest wins, the other is kept as `<slot>-backup`). The Firebase SDK is only loaded when `src/core/firebase-config.js` has a config. Rules are in `firestore.rules`; setup in [FIREBASE.md](FIREBASE.md).

## Accuracy rules

- Real-world facts (building positions, heights, vehicle specs, weapon ballistics) come from data or published figures; say in a comment where a number comes from, and mark guesses as guesses.
- No real logos, liveries or trademarks on models. Vehicles and weapons get parody names; their specs can follow the real thing.
- OSM-derived data keeps the "© OpenStreetMap contributors" credit.
