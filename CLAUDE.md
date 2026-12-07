# GTA LUMS: notes for Claude Code

Owner: Harris Khalid (@harrisbasra).

- Commit as the repo owner. Never add `Co-Authored-By`, "Generated with Claude Code" or any other AI attribution to commits, PRs, code comments or docs.
- Read docs/ARCHITECTURE.md before changing systems. Units are metres, x east, y up, z south; heading 0 faces north (-z).
- Map data: edit `data/buildings.json` or upstream OSM, then `npm run data:build`. Never hand-edit `public/data/campus.json`.
- `npm run check` and `npm run build` must pass before pushing.
- Performance budget: the owner plays on a laptop. Keep draw calls low (chunked, merged, instanced), no per-frame allocations in hot paths, respect `window.__lumsQuality`.
- Real-world numbers come from data or published figures, with the source in a comment. No third-party assets except CC0 ones with a note in the folder's LICENSE.md.
