# Models

Everything in this folder is built from public-domain ([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/))
sources by the scripts in `scripts/models/` (see its README).

`people_m.glb`, `people_f.glb`: the people.

- Bodies, skin, eyes, brows, lashes, teeth, tongue and hair: **MakeHuman** (CC0, released as such
  in September 2020 by Data Collection AB, Joel Palmius and Jonas Hauquier;
  <http://www.makehumancommunity.org>). The hm08 base mesh, macro and expression targets, the
  game_engine rig weights and mesh metadata come from the MPFB2 repository
  (<https://github.com/makehumancommunity/mpfb2>, `src/mpfb/data`, CC0 assets); skins
  (`young_caucasian_male2`, `young_caucasian_female2`), eyes, eyebrows (`eyebrow009`, `eyebrow001`,
  `eyebrow006`, `eyebrow010`), `eyelashes01`, `teeth_base`, `tongue01` and hair (`short01`-`short04`,
  `long01`, `ponytail01`, `braid01`, `bob01`) come from the MakeHuman system assets pack
  (`makehuman_system_assets_cc0.zip`, <http://files.makehumancommunity.org/asset_packs/>).
  The bodies are shaped by macro targets (a young man and woman, race mix a guess for Punjab),
  posed onto the rig below, dressed by the build script (clothes are the body surface, smoothed and
  offset, closed with hem strips; kameez skirts, dupatta, hijab, cap, bag, watch and glasses are
  generated), simplified to near / hd / far versions, textures resized to webp. Seven expression
  units are kept as morph targets on the head (mouth open, blink, smile, brows down, brows up,
  pucker, frown).
- Rig: the **Universal Base Characters** skeleton by [Quaternius](https://quaternius.com) (CC0,
  <https://quaternius.itch.io/universal-base-characters>), saved in `scripts/models/ubc-rig.json`,
  with joint positions moved to the MakeHuman proportions and two eye bones added. Each vertex carries
  a `_REGION` code that `src/player/character.js` uses to colour clothes per person.

`anims.glb`: animation clips from the **Universal Animation Library** and **Universal Animation
Library 2** by Quaternius (CC0, <https://opengameart.org/content/universal-animation-library>,
<https://opengameart.org/content/universal-animation-library-2>), with the bones of the first
library renamed to the Universal Base Characters rig (the rest poses are identical), rotation tracks
for every bone and translation for the pelvis only, resampled and meshopt-compressed with
gltf-transform. Conversation gestures (pointing, hands on hips, talking hands, checking a phone,
shrugging, sitting at a table) are built in `src/player/character.js` from the idle clip.
