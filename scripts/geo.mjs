// Shared geography for the data scripts.
// World axes in the game: x = metres east, y = up, z = metres south of REF (three.js: -z is north).

/** OSM way that outlines the campus (amenity=university, "Lahore University of Management Sciences"). */
export const CAMPUS_WAY_ID = 70017485;

/** Area fetched from OSM: the campus plus a ring of DHA streets that you can see over the wall. */
export const BBOX = { south: 31.4625, west: 74.4, north: 31.4775, east: 74.421 };

/** Reference point (world origin), roughly the middle of campus near the Academic Block. */
export const REF = { lat: 31.4704, lon: 74.41 };

const MLAT = 111320;
const MLON = 111320 * Math.cos((REF.lat * Math.PI) / 180);

/** lat/lon -> [x, z] metres, rounded to 10 cm. Equirectangular is exact to millimetres over 2 km. */
export const project = (lat, lon) => [
  Math.round((lon - REF.lon) * MLON * 10) / 10,
  Math.round(-(lat - REF.lat) * MLAT * 10) / 10,
];
export const unproject = (x, z) => ({ lat: REF.lat - z / MLAT, lon: REF.lon + x / MLON });
