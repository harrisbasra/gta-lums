# What the campus is based on

This note sums up what each modelled building and detail is based on, and how sure we are. It is written in our own words. The repo ships no photos: the reference images used while modelling stay outside version control. Building outlines come from OpenStreetMap (© OpenStreetMap contributors, ODbL). The numbers live in `data/buildings.json`, the facade recipes in `src/world/styles.js`, and the hand-modelled pieces in `src/world/landmarks.js`.

## The overall look

Habib Fida Ali planned the original campus in the late 1980s. It has a reinforced-concrete frame clad in local brick, flat roofs behind brick parapets, and low, tightly grouped blocks on very flat lawns. The openings are deep-set rectangles. Arches hardly appear, so the facades have none. Later buildings (the Library, SDSB, SSE and the newer hostels) keep the brick but are taller, and their brick is warmer and more orange. Many walls carry creeper. Most roofs now hold rows of grey-blue solar panels.

- Architecture and master plan: MIMAR 37 (1990), "Lahore University of Management Sciences", https://s3.amazonaws.com/media.archnet.org/system/publications/contents/2985/original/DPT0671.pdf ; Archnet site page https://archnet.org/sites/1317
- Campus history and building list: https://lums.edu.pk/history , https://old.lums.edu.pk/node/36 , https://www.lums.edu.pk/news/lums-legacy
- Walking views of paths, paving, lamps and benches: the official virtual walk, https://orientation.lums.edu.pk/walk1.php (walks 1-4)
- Footprints, heights and positions on the ground: OpenStreetMap; Esri World Imagery, read by eye (not redistributed)

Palette, sampled by eye from photos:
- 1990s brick: #844831, #955238 and #a7552c.
- Newer brick: #9b572f, #a95d33 and #c67832.
- Mortar: about #bdb4a6.
- Fair-faced concrete: about #a9a59c.
- SSE stone: #cec4ba to #deddcd.
- Walkway pavers: #9e9488.
- Lawn: about #718239.

## Buildings

| Building | Modelled as | Based on | Confidence |
|---|---|---|---|
| Academic Block | Two tall storeys (10.5 m) with square-ish punched windows, a concrete sill band on the ground floor and ivy. The inner court has white plaster gallery walls. Four entrance gateways (14.5 m) sit on the short walls facing the central court: brick piers, a concrete door frame with a blue roundel, and a concrete lattice above. The octagonal court has a square fountain, corner planters and a tiled floor. | MIMAR 37 (plan, elevations, "four gates" idea); LUMS facilities page (two storeys); campus photos of the entrances; the court fountain from LUMS news (2019) | high |
| Library | Five storeys. Groups of three tall narrow windows, a column of round windows, a projecting brick course at each floor, heavy ivy. | LUMS photos of the Library; https://lums.edu.pk/history | high |
| SSE | Five storeys of 4.6 m. Cream stone columns carry one window per floor, with blank brick panels between them. A tall stone parapet band runs along the top. A double-height stone colonnade with the school's name stands on the wall facing the campus centre. | https://old.lums.edu.pk/node/36 ("5-tiered"); https://sbasse.lums.edu.pk/sbasse-history-of-the-school ; LUMS photos. The colonnade's position is inferred from the footprint. | high (look), low (colonnade position) |
| SDSB | Five storeys. Small deep square windows, brick string courses and tall glazed slots. | https://old.lums.edu.pk/node/36 ; SDSB website banner images | medium |
| Law School | Three storeys (14.1 m) with runs of narrow vertical slit windows in pinkish brick. The OSM height of 25 m is not used. | https://tribune.com.pk/story/955818/legal-studies-new-school-building-inaugurated-at-lums ; https://thenews.com.pk/print/62643-lums-inaugurates-shaikh-ahmad-hassan-school-of-law-building ; https://lums.edu.pk/node/11522 | high |
| REDC | Two storeys in the Academic Block style with a pinker brick. No clear exterior photo, so this is a guess. | MIMAR 37 master plan; https://lums.edu.pk/news/redc-lums-leading-executives-today-and-tomorrow | low |
| PDC | Two storeys. A deep ground-floor loggia of rectangular openings between brick piers, with punched windows above. | Virtual walk 4; https://lums.edu.pk/news/pepsico-supports-infrastructure-lums ; https://orientation.lums.edu.pk/blog-02.php | medium |
| Masjid | A single tall hall. A white frame with brick infill and one tall slit window per bay, under a deep white fascia. A faceted white dome sits on a drum. Two white fluted minarets (23 m) have a balcony, a fluted lantern and a small dome. | Old LUMS orientation photo of the mosque; dome position and size from the satellite view; minaret count from an aerial photo. The minarets' exact spots beside the entrance path are a guess. | medium (hall, dome), low (minaret spots) |
| Sports Complex | An 8 m perimeter with a grey concrete frame, brick infill and strip windows. Above it rises an octagonal clerestory drum and a low eight-sided light metal roof (apex about 16 m), fitted to the OSM outline. | Virtual walks 2 and 3; interior photo (clerestory, trusses); satellite view of the roof | high |
| Aquatic Centre | The same frame with two rows of strip windows, under a low square pyramid roof (eaves 8 m, apex 13 m). | Virtual walk 2 entrance view; https://propakistani.pk/2017/04/05/first-global-standard-aquatic-center-set-lums/ ; https://old.lums.edu.pk/node/6307 | medium |
| Hostels M1-M4 | Three storeys. Small square room windows, split AC units, ivy. | MIMAR 37 (phase-1 housing); OSM levels; aerial photo | medium |
| Hostels M5-M7 | Five storeys. A tight grid of landscape windows with pale sills. | OSM levels; LUMS hostel photo (https://old.lums.edu.pk/node/14816) | medium |
| Hostels F1-F4 | Three and five storeys with cream bands at each floor. | OSM levels; https://old.lums.edu.pk/node/6394 | low |
| Hostels F5/F6 ("Three Sisters") | Seven and eight storeys of red brick, with windows in grey concrete surrounds. | https://lums.edu.pk/news/female-hostel-funded-babar-ali-foundation-inaugurated-lums ; https://lums.edu.pk/node/10244 | low |
| Faculty apartments, VC House | Three-storey brick blocks with sunshades and ivy. | Aerial photo; OSM | low |
| Yusuf H. Shirazi Complex | Four storeys of warm brick with cream trim. Ground was broken in 2023 and no finished photos exist, so this is a guess. | https://lums.edu.pk/news/yusuf-h-shirazi-complex-lums-herald-new-era-research-and-learning | low |
| Main gate | A small brick guard house beside the entry road, a boom barrier, jersey barriers on the verge, and concrete bridge parapets where the road crosses the drain. | OSM gate node; satellite view of the north gate. No photo was found, so the gate's look is a guess. | low |
| Khoka | A tea stall: a brick room under a sheet-metal awning, white plastic tables, and mostly white chairs, in the tree-shaded plaza north-west of PDC. | OSM node; student guide https://orientation.lums.edu.pk/blog-02.php ; satellite view of the plaza. The stall's look is a guess. | low |

## Ground, planting and furniture

- **Paving.** The campus is hard-paved by default with grey interlocking concrete pavers. Lawns are drawn only where OSM maps grass, a park or a garden, with low concrete edging around them. Footways have buff-grey pavers with red edge bands, after the SDSB promenade and walk photos. They are drawn at least 4.5 m wide. Campus lanes mapped as paths use brick paving. Mapped plazas get grey and white tiles in red-brick bands, as in the Academic Block court.
- **Roads.** Campus service roads are drawn at least 6.5 m wide. They have 15 cm kerbs, a dashed centre line, and zebra crossings where footways cross.
- **Trees.** About 1,600 crowns come from the aerial tracing. They are split into broad shade trees (sheesham, neem, siris), round dense trees (pipal, jaman), tall trees (eucalyptus, ashoka) and date palms, with a few amaltas in yellow bloom. The species mix is a guess from the walk photos. Clipped hedges line some footways.
- **Furniture.** Slim grey street lamps with an angled head, black bollard lights about every 10 m, pale teal benches and dark green octagonal picnic tables. All are taken from the walk photos.
- **Haze and horizon.** Lahore is usually hazy, with a whitish-grey sky. Beyond the area OSM covers, a band of low plastered boxes with a few taller blocks and minaret silhouettes fills the view, after the horizon in the aerial photo.
- **The drain.** The Rohi Nala drain on the north boundary is drawn about 12 m wide with reed banks, after the satellite view. OSM tags it as 4 m.

## Signs

Name boards use plain bold capitals on pale concrete, in our own layout. The names are the buildings' public names. No logos are reproduced. The Academic Block roundel is an original abstract pattern, not real calligraphy.
