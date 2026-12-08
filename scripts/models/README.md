# Rebuilding the people models

`public/models/people_m.glb`, `people_f.glb` and `anims.glb` are built from Quaternius's CC0
**Universal Base Characters** and **Universal Animation Library 1 and 2** (see
`public/models/LICENSE.md`). The source packs are not in the repo (they are large); download the
Standard versions from quaternius.com / itch.io, then:

```sh
cd scripts/models
npm install three @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer sharp
node build-people.mjs <path to the base character .glb files> ../../public/models
node build-anims.mjs <path to the animation library .glb files> ../../public/models/anims.glb
```

`build-people.mjs` cuts the base bodies into outfit parts (near and far detail), retextures skin and
clothes, and writes one glb per sex. `build-anims.mjs` renames the animation library's bones to the
base characters' rig (same rest pose) and keeps the clips the game uses.
