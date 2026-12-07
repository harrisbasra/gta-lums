# Contributing

Thanks for helping build LUMS in the browser. Every kind of help counts: a corrected building height, a better tree, a new mission, a bug report.

## Quick start

```sh
git clone https://github.com/harrisbasra/gta-lums.git
cd gta-lums
npm install
npm run dev
```

Open http://localhost:5173. Add `?debug` to the URL, or press <kbd>`</kbd>, to click buildings and see their ids.

## Good first contributions

1. **Fix a building** in `data/buildings.json`: storeys, height, style, roof. Say where the number came from in `source` ("counted floors in my photo", "OSM", "LUMS website"), then run `npm run data:build`.
2. **Map on OpenStreetMap.** Missing benches, lamps, paths, building levels: add them on [openstreetmap.org](https://www.openstreetmap.org), then `npm run data:fetch && npm run data:build`. That improves the real map as well as the game.
3. **Tune a style** in `src/world/styles.js` so a facade looks more like the real thing.
4. **Write a mission** in `src/game/missions.js`.

Issues labelled `good first issue` are a good place to start.

## Ground rules

- **Real places, accurate data.** Positions come from OSM, numbers from somewhere you can point to. Mark guesses as guesses. The same goes for vehicle specs and weapon ballistics.
- **Third-party assets: CC0 only.** Most textures, models and sounds are generated in code. A CC0 asset is fine if you add a line to the folder's `LICENSE.md` saying where it came from. Don't commit photos, logos, fonts or audio you don't have the rights to, and no real brand logos or liveries. Reference photos stay on your own machine (`reference/` is git-ignored).
- **Keep the OSM credit.** `npm run check` fails without it.
- **Performance matters.** Aim for 60 fps on a mid-range laptop. Merge and instance geometry, pool particles, avoid per-frame allocations in hot loops.
- **People in the game are made up.** Don't put real students or staff in it.

## Code

- Plain JavaScript ES modules, three.js and Rapier. No framework.
- 2-space indent, single quotes, semicolons. `npm run format` runs Prettier and `npm run lint` runs ESLint.
- Comments say *why*, and where a number comes from.
- Systems live in `src/game/<name>.js` and talk through the `game` object. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Pull requests

1. Branch from `main`.
2. Run `npm run check` and `npm run build`, and fix anything they report.
3. Describe what changed and how you tested it. Add a screenshot or clip for anything visual.
4. Keep PRs focused. Two small PRs are easier to review than one big one.

By contributing you agree that code is licensed under MIT and map data under ODbL 1.0.
