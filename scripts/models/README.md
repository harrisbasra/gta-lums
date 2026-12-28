# Rebuilding the people models

`public/models/people_m.glb`, `people_f.glb` and `anims.glb` are built from public-domain (CC0)
sources (see `public/models/LICENSE.md`). The sources are not in the repo (they are large); all are
plain downloads, no account needed:

- MPFB2 (MakeHuman for Blender) data: <https://codeload.github.com/makehumancommunity/mpfb2/tar.gz/master>
  (only `src/mpfb/data` is used: base mesh, targets, rigs, mesh metadata).
- MakeHuman system assets: <http://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip>
  (skins, eyes, brows, lashes, teeth, tongue, hair).
- Universal Animation Library 1 and 2 (Standard): <https://opengameart.org/content/universal-animation-library>
  and <https://opengameart.org/content/universal-animation-library-2>.

The rig is the Universal Base Characters skeleton, kept in `ubc-rig.json` (so the animation clips
play unchanged).

```sh
cd scripts/models
npm install three @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer sharp
node build-people.mjs <mpfb2>/src/mpfb/data <system assets folder> ../../public/models
node build-anims.mjs "<UAL1>/Godot/AnimationLibrary_Godot_Standard.glb" "<UAL2>/Unreal-Godot/UAL2_Standard.glb" ../../public/models/anims.glb
```

`build-people.mjs` (with `mh.mjs` for the MakeHuman formats) shapes the MakeHuman base mesh by
macro targets, poses it onto the rig, fits the MakeHuman assets, cuts the body into outfit parts
(near, hd and far detail), builds the head with its expression morph targets, and writes one glb per
sex. `build-anims.mjs` renames the first animation library's bones to the rig (same rest pose) and
keeps the clips the game uses.
