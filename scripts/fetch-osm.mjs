// Downloads a fresh OpenStreetMap snapshot of the LUMS campus and its surroundings from the Overpass API.
//
//   npm run data:fetch            -> data/osm/lums-area.osm.json
//
// The snapshot is committed so that `npm run data:build` is reproducible and CI can check that
// public/data/campus.json matches it. Refresh it when the map on openstreetmap.org improves.
// Data © OpenStreetMap contributors, ODbL 1.0.
import { writeFileSync } from 'node:fs';
import { BBOX } from './geo.mjs';

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const { south, west, north, east } = BBOX;
const b = `${south},${west},${north},${east}`;
const query = `[out:json][timeout:180];(way(${b});rel(${b})["type"="multipolygon"];node(${b})[~"."~"."];);out geom;`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let attempt = 0; attempt < 6; attempt++) {
  const url = ENDPOINTS[attempt % ENDPOINTS.length];
  try {
    const res = await fetch(url, {
      method: 'POST',
      body: new URLSearchParams({ data: query }),
      headers: { 'User-Agent': 'gta-lums-data-fetch' },
    });
    const text = await res.text();
    if (!res.ok || !text.startsWith('{')) throw new Error(`${res.status} ${text.slice(0, 80)}`);
    const json = JSON.parse(text);
    // keep the file small and diff-friendly: round coordinates to 7 decimals (~1 cm)
    const r = (v) => Math.round(v * 1e7) / 1e7;
    for (const e of json.elements) {
      if (e.lat != null) { e.lat = r(e.lat); e.lon = r(e.lon); }
      for (const g of [e.geometry, ...(e.members || []).map((m) => m.geometry)]) {
        if (g) for (const p of g) if (p) { p.lat = r(p.lat); p.lon = r(p.lon); }
      }
    }
    writeFileSync('data/osm/lums-area.osm.json', JSON.stringify(json));
    console.log(`saved ${json.elements.length} elements from ${url}`);
    process.exit(0);
  } catch (err) {
    console.warn(`attempt ${attempt + 1} via ${url} failed: ${err.message}`);
    await sleep(5000 * 2 ** attempt);
  }
}
console.error('Overpass is busy; try again later.');
process.exit(1);
