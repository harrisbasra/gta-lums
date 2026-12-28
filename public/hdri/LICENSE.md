# Skies

Every sky here is built from a [Poly Haven](https://polyhaven.com) HDRI released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain). Each 2k `.hdr` was
cropped to its upper hemisphere, the photographed sun disc was flattened into its glow (the game
draws its own sun at the real solar position for Lahore), and the result was scaled by `scale`
(recorded in `skies.json`) and stored as sRGB JPEG at 2048 x 512 (`-2k`) and 1024 x 256 (`-1k`).
`skies.json` also records where the photographed sun was (`sunU` across the image, `sunEl`
degrees up) so src/world/sky.js can turn each sky to put its glow behind the real sun, and
average zenith / horizon colours used for the fog and ambient light.

| Name | Poly Haven HDRI | Authors | Used |
|---|---|---|---|
| `day` | [kloofendal_48d_partly_cloudy_puresky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | Greg Zaal | clear day, sun above ~25 degrees |
| `late` | [qwantani_late_afternoon_puresky](https://polyhaven.com/a/qwantani_late_afternoon_puresky) | Greg Zaal, Jarod Guest | morning and late afternoon |
| `sunset` | [qwantani_sunset_puresky](https://polyhaven.com/a/qwantani_sunset_puresky) | Greg Zaal, Jarod Guest | sunrise and sunset |
| `dusk` | [qwantani_dusk_2_puresky](https://polyhaven.com/a/qwantani_dusk_2_puresky) | Greg Zaal, Jarod Guest | civil twilight |
| `night` | [qwantani_night_puresky](https://polyhaven.com/a/qwantani_night_puresky) | Greg Zaal, Jarod Guest | night (the glow on its horizon stands in for Lahore's) |
| `smog` | [kloofendal_28d_misty_puresky](https://polyhaven.com/a/kloofendal_28d_misty_puresky) | Greg Zaal, Jenelle van Heerden | winter smog weather |
| `overcast` | [kloofendal_overcast_puresky](https://polyhaven.com/a/kloofendal_overcast_puresky) | Greg Zaal | rain weather |
