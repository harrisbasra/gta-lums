<div align="center">

# GTA LUMS

**The whole LUMS campus in Lahore as a GTA-style open world, in your browser. Walk it, drive it, wreck it.**

Built from real map data, with a real sun, real physics and three made-up students who should be in class.

[![Play now](https://img.shields.io/badge/▶_Play_now-b3582f?style=for-the-badge)](https://harrisbasra.github.io/gta-lums/)

[![CI](https://github.com/harrisbasra/gta-lums/actions/workflows/ci.yml/badge.svg)](https://github.com/harrisbasra/gta-lums/actions/workflows/ci.yml)
[![Deploy](https://github.com/harrisbasra/gta-lums/actions/workflows/pages.yml/badge.svg)](https://github.com/harrisbasra/gta-lums/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-3d4733.svg)](LICENSE)
[![Map data: ODbL](https://img.shields.io/badge/map_data-ODbL-7ebc6f.svg)](https://www.openstreetmap.org/copyright)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-f0c25a.svg)](CONTRIBUTING.md)

<img src="docs/poster.jpg" alt="GTA LUMS cover art: a grid of illustrated panels around the logo, showing a student with a pistol outside SSE, another with an RPG, a rider on his bike, a car chase, the Library, the Khoka and the campus from the air" width="720">

<sub>Fan-made. Not affiliated with LUMS or Rockstar Games.</sub>

</div>

---

## Features

- **The real campus.** Every building, lawn, pitch, car park, walkway and road comes from [OpenStreetMap](https://www.openstreetmap.org). Where OSM is wrong (SBASSE was a sliver on the road), outlines are traced from aerial imagery. About 1,500 trees are traced from satellite images. Facades follow the campus photos: the Academic Block porticos, the Library's round windows, SSE's stone grid, the masjid's dome and minarets, the octagonal Sports Complex.
- **Three playable characters** and a GTA-V-style sky-cam switch between them: Harris (SSE, final year), Zuri (SDSB) and you, the new student (unlocks when you sign in with Google).
- **Physics you can feel.** Rapier rigid bodies at 120 Hz.
  - **Cars:** raycast suspension, a Pacejka tyre model, torque curves and gearboxes from published specs of cars you'll see in Lahore. A Mehran-alike, Corolla, Civic, Hilux, CD 70 and rickshaw do 0–100 km/h and top speed close to the real figures.
  - **Bikes** lean into corners.
  - **A helicopter** on the cricket ground, flown on a Bell 206-class rotor model with ground effect and autorotation, plus an auto-level assist so it flies like GTA.
  - **People** ragdoll when hit.
- **The GTA things.**
  - weapons from a cricket bat to an RPG, with a weapon wheel;
  - wanted stars and campus security in pickups;
  - pedestrians;
  - missions;
  - a minimap with GPS, and a pause menu with a full campus map and waypoints;
  - a synthesised car radio.
- **Real sun.** Shadows follow the actual sun position over Lahore (31.47° N) at any hour, through the winter haze. Nights get moonlight.
- **Real people.** Every student, guard and driver is a rigged, animated person with a face, hair and clothes: shalwar kameez, kurtas, hijabs, jeans and tees. About 40 people are around you at once, and they ragdoll when hit.
- **Sign in with Google to play.** Your progress (all three characters, weapons, cash, stats, missions) syncs to the cloud, and the third student takes your name.
- **Cheat codes.** 32 of them, from `ROCKET` and `BAZOOKA` to `DEANSAYSOK`: [docs/CHEATS.md](docs/CHEATS.md).
- **Runs on a laptop.** Like the PS2 GTAs it only draws what's near you, with low/medium/high presets and resolution that adapts to your frame rate.

## Screenshots

<p align="center"><img src="docs/screenshots/menu.jpg" alt="The main menu over an aerial flyover of campus, with Story Mode open" width="900"></p>

| | |
|:---:|:---:|
| <img src="docs/screenshots/foot.jpg" alt="Harris walking past the Academic Block with the minimap and HUD"> | <img src="docs/screenshots/drive.jpg" alt="Driving a Corolla down the campus loop road with the speedometer"> |
| <img src="docs/screenshots/map.jpg" alt="The pause menu map of campus with a waypoint set"> | <img src="docs/screenshots/wheel.jpg" alt="The weapon wheel open, with the game slowed down behind it"> |
| <img src="docs/screenshots/library.jpg" alt="The Library, with its stacked round windows and ivy"> | <img src="docs/screenshots/aerial.jpg" alt="The campus from the air in the afternoon haze"> |

## Controls

| | Keyboard / mouse | Gamepad |
|---|---|---|
| Move / look | WASD / mouse | Left / right stick |
| Sprint, jump, walk | Shift, Space, Alt | B / L3, A |
| Enter / exit vehicle | F | Y |
| Aim, fire, reload | Right / left mouse, R | LT, RT, X |
| Weapons | Hold Tab for the wheel, 1–8 by type, scroll to cycle | Hold LB |
| Switch character | Hold Q | LB + RB |
| Map, pause | M, Esc | Back, Start |
| Time of day | T | |
| Building inspector | ` (backtick), or add `?debug` to the URL | |
| Cheat codes | Type a code while playing, or F1 for the cheat console ([list](docs/CHEATS.md)) | |

## Run it locally

```sh
npm install
npm run dev        # http://localhost:5173
npm run check      # what CI runs
npm run build      # static site in dist/
```

Node 20+. Add `?offline` to the URL to skip Google sign-in while developing. Cloud saves use Firebase. See [docs/FIREBASE.md](docs/FIREBASE.md) to point a fork at your own project.

## How the map is made

```
OpenStreetMap ─ npm run data:fetch ─> data/osm/lums-area.osm.json ─┐
aerial imagery ─ npm run data:trees ─> data/trees.json ─────────────┼─ npm run data:build ─> public/data/campus.json
you ─────────────────────────────────> data/buildings.json ─────────┘
```

**The easiest way to help is `data/buildings.json`.** Each building is keyed by its OSM id (`w123` = way 123). You can set its name, storeys, height, style and roof, give it a corrected `footprint`, and say where the numbers came from. To find a building's id, press <kbd>`</kbd> in the game and click the building. Then run `npm run data:build`.

If a footprint is wrong or missing, fix it on [openstreetmap.org](https://www.openstreetmap.org/way/70017485) too, so everyone benefits.

More: [CONTRIBUTING.md](CONTRIBUTING.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/REFERENCE.md](docs/REFERENCE.md).

## Credits and licences

- Code: [MIT](LICENSE).
- Map data: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/). Everything under `data/` and `public/data/` is a derived database under the ODbL.
- Tree positions and corrected outlines traced from Esri World Imagery. The imagery itself is not included.
- People are built from Quaternius's CC0 [Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html) and [Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) 1 and 2 (rebuild scripts in `scripts/models/`). The menu font is Oswald (SIL OFL). Every other texture, model and sound is generated in code. Screenshots are rendered from the game.
- Built with [three.js](https://threejs.org) (MIT), [Rapier](https://rapier.rs) (Apache 2.0), [Vite](https://vite.dev) (MIT) and [Firebase](https://firebase.google.com).
