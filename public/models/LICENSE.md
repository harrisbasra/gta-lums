# Models

All third-party models here are by [Quaternius](https://quaternius.com) and released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain).

`people_m.glb`, `people_f.glb`: built from the free (Standard) **Universal Base Characters**
(<https://quaternius.itch.io/universal-base-characters>): the superhero male and female base
bodies with their painted face and skin textures, eyes, brows and the hair cards (buzzed,
side parting, beard, long, buns). The bodies were re-dressed by a build script: arms slimmed,
clothes made from a smoothed copy of the body surface cut along clean lines (tee and jeans,
shirt and trousers, kurta, shalwar, guard uniform, top, kurti), hem strips, kameez and kurta
skirts with side slits, hijab, dupatta, cap, backpack and glasses generated on the same rig,
every part simplified to a near and a far (LOD) version, textures resized to 1024 / 512 / 128
px webp, and meshopt-compressed with gltf-transform. Each vertex carries a `_REGION` code that
`src/player/character.js` uses to colour clothes per person.

`anims.glb`: animation clips from the **Universal Animation Library** and **Universal Animation
Library 2** (<https://quaternius.itch.io/universal-animation-library>), with the bones of the
first library renamed to the Universal Base Characters rig (the rest poses are identical),
rotation tracks for every bone and translation for the pelvis only, resampled and
meshopt-compressed with gltf-transform.
