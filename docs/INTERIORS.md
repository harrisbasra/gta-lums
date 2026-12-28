# Interiors

Six buildings can be entered: the PDC food court, the Library, the Academic Block, the SSE atrium, an M5 hostel room and the Masjid. Walk into the glowing yellow marker at a building's front door. The screen fades and you are inside. Walk into the marker inside the door to leave. Vehicles cannot come in.

The code is `src/game/interiors.js` (the system) and `src/interiors/` (one file per interior, plus the builder kit, furniture, textures and door placement).

## How it works

- **Pockets.** Each interior is built on its own, high above its building: y = 300 m + 30 m × index, at x/z 12 m inside the front door. It has its own floor, walls, colliders and lights. Interiors are built the first time you go in and disposed of 90 s after you leave (geometry, textures, colliders and people).
- **Rendering.** Everything in an interior is on layer 7 (`LAYER` in `src/interiors/kit.js`). While you are inside, the camera renders only that layer, so the campus, the sky and the sun cost nothing. Every playable character's meshes get the layer too. Furniture is merged into one mesh per material. One interior is 19-80 draw calls including its people (measured in headless Chrome: PDC 26-33, Library 24, Academic Block 79, SSE 53, M5 34, Masjid 19; the campus outdoors is 540-600).
- **Outdoors** the system costs four draw calls (merged door leaves, glass, instanced ground rings and light shafts) and a distance check to six points.
- **Physics.** Walls, floors and big furniture are Rapier cuboids on one fixed body. They are created on entry and removed on exit, so nothing invisible is left in the sky for helicopters to hit. The campus building colliders are not touched.
- **Camera.** While you are inside, `game.cam.collision` is swapped for a proxy. It blocks the camera outside the interior's walkable volumes and inside its walls, columns, shelves and cupboards, so the follow camera pulls in against interior walls. The real collision world is put back on exit.
- **Being inside** is worked out from where the player is: above y = 250 and within a pocket's extent. Loading a save made in the hostel room, switching characters, dying and respawning all just work. Saves store the position, and the save summary names the building because the pocket sits above it.
- **HUD.** On entry the interior's name and subtitle appear in the location style. The campus minimap is hidden under a floor plan of the interior: rooms, counters, tables, stairs, the door, people and you.
- **Masjid rules.** Weapons are holstered (`weapons.update` is wrapped: no aiming, shooting or punching). The wanted level is frozen at the value you came in with. Nothing can follow you in. In every interior, the security helicopter is told to stand down while you are inside.
- **Interactions** (press F or E near them): the PDC Chai Khana (doodh patti and paratha, Rs 150, +35 health), Tikka Corner (Rs 420, +60) and vending machine (Rs 100, +10 and full stamina); the Library OPAC (catalogue search) and circulation counter; the Academic Block lectern; the SSE guard and oscilloscope; the hostel bed (sleep: six hours pass, health refills, then the save menu opens) and the roommate; a quiet sit in the Masjid (+15 health, once a visit).

## API (`game.interiors`)

| Member | Meaning |
|---|---|
| `list` | `[{ id, name, building }]` (building = campus.json / OSM id) |
| `current` | id of the interior you are in, or `null` |
| `enter(id, spotName = 'entrance', { fade = true })` | Go inside from anywhere (gets out of a vehicle first). Returns a Promise once you are inside. |
| `exit({ fade = true })` | Leave through the front door. Returns a Promise. |
| `spot(id, name)` or `spot('id.name')` | World position `{ x, y, z, heading }` of a named spot. Works before the interior is built. |
| `onEnter(cb)`, `onExit(cb)` | `cb(id)` on entering or leaving. Each returns an unsubscribe function. |
| `inside(id?)` | true if inside (that) interior |
| `doors` | `[{ id, x, z, heading (facing out), nx, nz, name }]`: the front doors on campus |
| `def(id)` | the interior's definition: `name`, `sub`, `origin`, `extent`, `spots`, `views` |

Named spots (heading 0 = north; people use them facing that way):

| Interior | Spots |
|---|---|
| `pdc` | `entrance`, `counter` (at the Chai Khana counter), `kitchen` (behind it), `bar`, `table1`, `table2`, `table3`, `vending` |
| `library` | `entrance`, `desk` (circulation counter, visitor side), `reception`, `opac`, `table1`, `table2`, `stacks`, `lounge`, `stairs` |
| `academic` | `entrance`, `corridor`, `bench`, `door` (Lecture Room A-4), `lectern`, `board`, `seat1` ... `seat60` (rows from the front) |
| `sse-atrium` | `entrance`, `desk`, `stairs`, `gallery`, `lab`, `bench`, `panel` |
| `hostel-room` | `entrance`, `corridor`, `door`, `bed`, `desk`, `window` |
| `masjid` | `entrance`, `shoes`, `mihrab`, `row1`, `row2`, `chairs`, `dome` |

Example (a cutscene at the PDC counter):

```js
await game.interiors.enter('pdc', 'counter');
const s = game.interiors.spot('pdc.kitchen'); // where the cook stands
```

## Adding an interior

Write `src/interiors/<name>.js` exporting `{ id, name, sub, building, door, extent, entry, exitAt, spots, views, build(B, { M }) }` and add it to `DEFS` in `src/game/interiors.js`.

- `door` says how to find the front door on the outline: `{ mode: 'target', target: [x, z] }` (the edge nearest the point that faces it), `'portico'` (the Academic Block gateway rule from `landmarks.js`) or `'colonnade'` (the SSE colonnade rule).
- `build` uses the `Builder` in `kit.js`:
  - `box`, `wall` (with openings), `slab`, `quad`, `windowIn` and `room` (walkable volume, also drawn on the floor plan);
  - `point` and `hemi` lights, `spot`, `interact`, `person` (pose `sit` / `sitTalk` / `idle` / `talk` / `phone` / `foldArms`), `fan` and `planMark`;
  - the pieces in `furniture.js`.
  
  Materials come from the recipes in `kit.js`, as procedural canvas textures from `textures.js`. Signs and posters use `M.picture(key, () => canvasTexture)`. Keep each interior under about 100 draw calls and 8 point lights.

## Research: what each room is based on

Reference images are in `reference/interiors/`, which is git-ignored and never committed. All of them are © their owners (mostly LUMS). They were used for understanding only. Every layout below is our own reading of them. All sign text, menus, posters and patterns in the game are original.

### PDC food court

Based on the PDC as renovated in November 2023 (it now seats about 660). The interior has:

- exposed brick walls;
- an open black ceiling with round ducts, long LED strip lights and black dome pendants;
- a row of food counters along one wall, clad in light oak with stainless-steel tops and sneeze guards, under oak canopies, with TV menu boards behind and teal glazed-tile piers between them;
- queue posts with red ropes;
- grey random-checker floor tiles;
- round white tables with blue tub chairs, and a long oak planter bar with stools.

Stall names are invented: Tikka Corner, Desi Handi, Slice Lab, Chai Khana and Juice Junction. The real food stalls (named in the orientation blog) are not used.

- `pdc_ar24_gas_01..05.png`: https://lums.edu.pk/academic-report/ar2024/office-gas.php (images under `.../ar2024/images/offices/gas/gas_0N.png`). These show the counters, canopy, pendants, ducts, tub chairs, planter bar, queue posts and teal tiles.
- `reference/photos/pdc_01.jpg` shows the old PDC; not used for this layout.
- Capacity and dates: the same page, and https://lums.edu.pk/news/pepsico-supports-infrastructure-lums

### Library (Gad and Birgit Rausing Library), ground floor

The layout follows the library's own ground-floor map:

- the entrance in the middle of one side, with the reception desk and the circulation counter beside it;
- toilets and the photocopy and self-check kiosks on the other side;
- study tables in the middle around the octagonal OPAC station;
- Economics & Business stacks down one side and Science & Engineering down the other;
- current periodicals on a wall, a sitting lounge, and the stairs to the KIC floor at the back.

The look:

- dark red-brown wooden shelves with pink spine labels;
- grey carpet and round grey columns;
- wooden chairs and lounge seats with blue cushions;
- a steel-clad octagonal terminal desk.

The round windows (seen on the facade in `reference/photos/library_02.jpg`) are shown from inside, above the entrance doors.

- `library_map_ground.jpg`, `library_map_first.jpg`: https://library.lums.edu.pk/library-map (images `/themes/contrib/library/images/GroundFloor_LUMS_Library.jpg`, `1stFloor_LUMS_Library.jpg`)
- `library_ar24_01..04.png`: https://lums.edu.pk/academic-report/ar2024/office-library.php (stacks, OPAC terminals, lounge chairs)
- `library_meet.jpg`, `library_ref.jpg`, `library_pop.jpg`: https://library.lums.edu.pk/ (reading hall with blue lounge seats, reference terminals)
- `orient_blog04.jpg`: https://orientation.lums.edu.pk/images/blog-04.jpg (reading tables)

### Academic Block: gallery and Lecture Room A-4

The gallery follows a virtual-walk frame of the Academic Block hall:

- white plaster walls and a grey polished floor;
- round grey concrete columns, one ringed by a circular wooden bench;
- a coffered concrete soffit;
- charcoal doors with small room plates.

The lecture room follows the photos from the opening of the Mubarak Begum Lecture Room in the Academic Block (2026): charcoal doors with plates like "A-4", white walls, a lay-in ceiling with recessed lights, a wooden lectern, a green board and whiteboards, a projector screen and blue carpet. The number of tiers and seats is a guess. The door into the building is the court-side gateway (the same rule as the porticos in `landmarks.js`, from MIMAR 37's "four gates").

- `walk1_frame_019.jpg`: https://orientation.lums.edu.pk/walk/n1/c%20%2860%29.jpg (gallery: columns, round bench, coffers)
- `walk1_frame_002.jpg`, `walk1_frame_005.jpg`: https://orientation.lums.edu.pk/walk/n1/a%20%2815%29.jpg , .../a%20%2855%29.jpg (stairs, glazed doors with black frames)
- `academic_naming_24704641..24704790.jpg`, `academic_naming_banner.jpg`: https://lums.edu.pk/node/27061 (Lecture Room door, plate, lectern, boards, carpet)
- `classroom_ist_45.jpg`: https://ist.lums.edu.pk/classrooms ; `sse_cloud_classroom.jpg`: https://lums.edu.pk/news/syed-babar-ali-school-science-and-engineering-introduces-cloud-classrooms-interactive-online (blue seating)

### SSE atrium and the Physics Teaching Lab

The atrium has:

- tall cream stone piers and a glass entrance wall with black mullions;
- a pale polished stone floor with darker border bands;
- an ornamental panel over the inner doors (the real one carries calligraphy; ours is an original eight-point star lattice);
- a wide stone stair to a gallery with a glass balustrade and the school's name on its fascia.

The lab is behind a glass partition. It has pale wood cabinets with black epoxy tops, monitors, stools, instruments, a fume hood and a whiteboard. The 4.6 m storey comes from the building (five storeys in 25.6 m). The double-height atrium is a guess. The door is between two columns of the colonnade (the same rule as `landmarks.js`).

- `sse_visit_01..14.jpg`: https://sbasse.lums.edu.pk/visits-to-SBASSE (images under `/sites/default/files/inline-images/`). These show the entrance steps, stone piers, glass doors, the panel over the door, and labs.
- `sse_kaargah_k1..k4.png`: https://sbasse.lums.edu.pk/kaargah (stone floors, glazed partitions with black frames)
- `sse_old6_workshop.jpg`: https://sbasse.lums.edu.pk/sbasse-history-of-the-school

### M5 hostel room (save point)

A stretch of corridor with bare brick walls, a polished terrazzo floor, small ceiling lights and teak doors in concrete frames. It leads to room 214, a two-person room with:

- two steel beds, two desks under the window, two built-in cupboards;
- a ceiling fan, a split AC and a tube light;
- a whiteboard, a rug, curtains, a laptop, a kettle and books;
- four original posters.

LUMS allows at most two residents per room. The room's size and the details are a guess for a Pakistani university hostel. Harris lives in M5 (the cast in `character.js`).

- `summer_hos.jpg`: https://summer.lums.edu.pk/public/custom/img/hos.jpg (page https://summer.lums.edu.pk/summerschool-facilities.html): the brick corridor
- `hostel_f_aaj_1/2.jpg`: https://english.aaj.tv/news/30293569 (hostel exteriors; the article mentions air-conditioned rooms with whiteboards)
- Residence facts: https://osa.lums.edu.pk/node/793

### Masjid prayer hall

No photo of the inside was found: the web searches turned up only the 2008 masjid policy, https://hr.lums.edu.pk/sites/default/files/2025-11/masjid_policy.pdf. So the hall carries the exterior's language inside: a white frame of piers and a deep fascia with brick infill, one tall slit window per bay, and the faceted dome on its drum over the middle (`reference/photos/masjid_01.jpg`, docs/REFERENCE.md).

The fittings are common to Pakistani mosques:

- wall-to-wall prayer carpet in rows facing the qibla;
- a mihrab niche with a pointed-arch surround, and a stepped wooden minbar to its right;
- ceiling fans on long rods and a brass chandelier under the dome;
- chairs at the back, Quran stands and a shelf;
- shoe racks in the entrance lobby.

The qibla from Lahore is about 260°. The real hall's long west wall faces about 263°, so the mihrab is on the west wall. Everything here is a guess and should be replaced if a photo turns up.

### Front doors

| Interior | Door rule | Why |
|---|---|---|
| PDC | edge facing Ejaz Bhai's and the Khoka | the terrace with umbrellas is on that side (summer_fac, walk 4) |
| Library | edge facing the Academic Block and the Library outdoor classroom | the symmetrical entrance front with the round windows (library_02) faces the campus core |
| Academic Block | court-side portico nearest the court centre | the four gateways ("four gates", MIMAR 37) open onto the court |
| SSE | between two columns of the colonnade | the glazed lobby is behind the colonnade (sse_03, sse_visit_12) |
| M5 | edge facing the hostel road to the south-west | a guess: the hostel photo shows a central entrance; the side is not confirmed |
| Masjid | east side of the lobby wing | mosques are entered away from the qibla wall; the east wing is the lobby (outline) |

### Searches that found nothing usable

Searches for LUMS hostel room photos and YouTube room tours, the SSE atrium, the masjid interior and Academic Block tiered rooms found no images beyond those listed above. Wikimedia Commons was not reachable earlier (see `reference/sources.md`).
