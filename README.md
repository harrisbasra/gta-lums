# GTA LUMS

A fan-made open-world game set on the **LUMS campus in Lahore**, built in the browser with three.js and real physics. Walk it, drive it, wreck it.

**Play:** https://harrisbasra.github.io/gta-lums/ (desktop Chrome, Edge or Firefox; keyboard and mouse or a gamepad)

> Not affiliated with LUMS or Rockstar Games. "LUMS" and building names are used descriptively; no logos or official artwork are included. Characters are made up.

## What's in it

- **The real campus.** Every building, lawn, pitch, car park, walkway and road comes from [OpenStreetMap](https://www.openstreetmap.org). Heights come from mapped floor counts and are checked against photos. About 1,600 trees are traced from aerial imagery. The DHA streets outside are visible over the boundary wall.
- **Real sun.** Shadows follow the actual sun position for Lahore (31.47° N) at any hour, through the haze.
- **Physics.** [Rapier](https://rapier.rs) rigid bodies at 120 Hz. Cars have raycast suspension, a Pacejka tyre model, and engines and gearboxes from published specs of cars you'll see in Lahore. There are ragdolls, explosions that push things around, and loose props.
- **The GTA things.** Three playable characters with a sky-cam switch, an item wheel, a pause menu with a full campus map and waypoints, a minimap with GPS, wanted stars and campus security, weapons, missions and a car radio.

## Controls

| | Keyboard / mouse | Gamepad |
|---|---|---|
| Move / look | WASD / mouse | Left / right stick |
| Sprint, jump, walk | Shift, Space, Alt | B / L3, A |
| Enter / exit vehicle | F | Y |
| Aim, fire, reload | Right / left mouse, R | LT, RT, X |
| Item wheel | Hold Tab | Hold LB |
| Switch character | Hold Q | LB + RB |
| Map, pause | M, Esc | Back, Start |
| Time of day | T | |
| Building inspector | ` (backtick) or `?debug` | |

## Run it locally

```sh
npm install
npm run dev        # http://localhost:5173
npm run check      # what CI runs
npm run build      # static site in dist/
```

Node 20+.

## How the map is made

```
OpenStreetMap ─ npm run data:fetch ─> data/osm/lums-area.osm.json ─┐
aerial imagery ─ npm run data:trees ─> data/trees.json ─────────────┼─ npm run data:build ─> public/data/campus.json
you ─────────────────────────────────> data/buildings.json ─────────┘
```

**The easiest way to help is `data/buildings.json`.** Each building is keyed by its OSM id (`w123` = way 123). You can set its name, storeys, height, style and roof, and say where the number came from. To find a building's id, press <kbd>`</kbd> in the game and click the building. Then run `npm run data:build`.

If a building's footprint is wrong or missing, fix it on [openstreetmap.org](https://www.openstreetmap.org/way/70017485) so everyone benefits, then run `npm run data:fetch && npm run data:build`.

More: [CONTRIBUTING.md](CONTRIBUTING.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/REFERENCE.md](docs/REFERENCE.md).

## Credits and licences

- Code: [MIT](LICENSE).
- Map data: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/). Everything under `data/` and `public/data/` is a derived database under the ODbL.
- Tree positions traced from Esri World Imagery. The imagery itself is not included.
- Built with [three.js](https://threejs.org) (MIT), [Rapier](https://rapier.rs) (Apache 2.0) and [Vite](https://vite.dev) (MIT).
- People are the CC0 [Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) mannequin by Quaternius, dressed in code. Every other texture, model and sound is generated in code.
