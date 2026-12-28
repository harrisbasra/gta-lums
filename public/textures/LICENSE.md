# Textures

Every texture here comes from [Poly Haven](https://polyhaven.com) and is released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain). The 2k JPG maps
(albedo `Diffuse`, OpenGL normal `nor_gl`, and `arm` = ambient occlusion / roughness / metalness
in R / G / B) were resized to 1024 px (and 2048 px for the albedo of the bricks, asphalt, pavers
and lawn, and the normals of the bricks; 512 px normal and ARM maps, `_05k`, for medium quality)
and re-encoded as WebP. Nothing else was changed; colour
corrections happen in the shaders (src/world/surface.js).

Files are named `<key>_<map>_<size>.webp` with map `col` (sRGB albedo), `nrm` (normal) or `arm`.

| Key | Poly Haven asset | Real size of one tile | Author | Used for |
|---|---|---|---|---|
| `brick_a` | [red_brick](https://polyhaven.com/a/red_brick) | 1.4 m | Rob Tuytel | 1990s campus brick (Academic Block, Library, PDC) |
| `brick_b` | [large_red_bricks](https://polyhaven.com/a/large_red_bricks) | 2.0 m (drawn at 1.3 m) | Rob Tuytel | newer, warmer brick (SDSB, Shirazi, sports) |
| `brick_c` | [red_bricks_04](https://polyhaven.com/a/red_bricks_04) | 2.5 m | Rob Tuytel | older dark hostel brick, boundary wall |
| `brickpave` | [red_brick_floor](https://polyhaven.com/a/red_brick_floor) | 1.92 m | Charlotte Baglioni | brick-paved lanes |
| `pavers` | [pavement_04](https://polyhaven.com/a/pavement_04) | 3.1 m | Jan Burghardt | grey concrete pavers (campus default ground, footways) |
| `asphalt` | [asphalt_02](https://polyhaven.com/a/asphalt_02) | 3.0 m | Rob Tuytel | roads and parking |
| `grass` | [sparse_grass](https://polyhaven.com/a/sparse_grass) | 2.0 m | Amal Kumar | lawns and pitches |
| `grass_leafy` | [leafy_grass](https://polyhaven.com/a/leafy_grass) | 2.0 m | Charlotte Baglioni | grass under trees, reed banks |
| `dust` | [dry_ground_01](https://polyhaven.com/a/dry_ground_01) | 4.0 m | Rob Tuytel | dry DHA plots and verges |
| `dirt` | [dirt](https://polyhaven.com/a/dirt) | 2.0 m | Charlotte Baglioni | dirt paths, fields, the running track |
| `concrete` | [concrete_floor_worn_001](https://polyhaven.com/a/concrete_floor_worn_001) | 3.0 m | Dimitrios Savva, Rico Cilliers | kerbs, plazas, copings, frames |
| `roof` | [tarred_gravel](https://polyhaven.com/a/tarred_gravel) | 2.2 m | Dimitrios Savva | flat bitumen roofs |
| `plaster` | [plastered_wall_04](https://polyhaven.com/a/plastered_wall_04) | 3.2 m | Rob Tuytel | plastered DHA houses, kiosks, the Academic Block court |
| `bark` | [bark_brown_02](https://polyhaven.com/a/bark_brown_02) | 1.0 m | Rob Tuytel | tree trunks |
