// Builds public/data/campus.json, the only map file the game loads.
//
//   npm run data:build
//
// Inputs (all committed):
//   data/osm/lums-area.osm.json  OSM snapshot (npm run data:fetch)          © OpenStreetMap contributors, ODbL
//   data/buildings.json          hand-curated heights, styles, roofs per OSM id (edit this one!)
//   data/trees.json              tree crowns traced from aerial imagery (npm run data:trees)
//
// Building height, in order of preference:
//   1. `height` in data/buildings.json   2. OSM `height`   3. storeys (buildings.json, then OSM building:levels)
//   x storey height + parapet   4. a typical value for the kind of building, marked as a guess.
import { readFileSync, writeFileSync } from 'node:fs';
import { CAMPUS_WAY_ID, REF, project } from './geo.mjs';

const osm = JSON.parse(readFileSync('data/osm/lums-area.osm.json', 'utf8')).elements;
const curated = JSON.parse(readFileSync('data/buildings.json', 'utf8'));
const treesLL = JSON.parse(readFileSync('data/trees.json', 'utf8'));
const OVR = curated.buildings;

// ---------- geometry helpers (metres) ----------
const ringOf = (geom) => {
  let p = geom.filter(Boolean).map((g) => project(g.lat, g.lon));
  if (p.length > 1 && p[0][0] === p.at(-1)[0] && p[0][1] === p.at(-1)[1]) p = p.slice(0, -1);
  return p;
};
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const dist = (p, a, b) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    return Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / l;
  };
  let idx = 0, max = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const v = dist(pts[i], pts[0], pts.at(-1));
    if (v > max) { max = v; idx = i; }
  }
  if (max <= tol) return [pts[0], pts.at(-1)];
  return simplify(pts.slice(0, idx + 1), tol).slice(0, -1).concat(simplify(pts.slice(idx), tol));
}
// closed ring: split at the vertex farthest from the first, simplify both halves
function simplifyRing(p, tol) {
  if (p.length <= 4) return p;
  let far = 1, best = 0;
  for (let i = 1; i < p.length; i++) {
    const d = Math.hypot(p[i][0] - p[0][0], p[i][1] - p[0][1]);
    if (d > best) { best = d; far = i; }
  }
  const a = simplify(p.slice(0, far + 1), tol), b = simplify([...p.slice(far), p[0]], tol);
  return a.slice(0, -1).concat(b.slice(0, -1));
}
const signedArea = (p) => {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
  return a / 2;
};
const area = (p) => Math.abs(signedArea(p));
const centroid = (p) => {
  let x = 0, z = 0;
  for (const v of p) { x += v[0]; z += v[1]; }
  return [x / p.length, z / p.length];
};
function inPoly(x, z, p) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i], [xj, zj] = p[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function distToPoly(x, z, p) {
  let d = Infinity;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, az] = p[j], [bx, bz] = p[i];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    d = Math.min(d, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return d;
}
const flat = (p) => p.flatMap(([x, z]) => [x, z]);
const r1 = (v) => Math.round(v * 10) / 10;
// stable 0..1 pseudo-random from an id, for backdrop variety
const hash01 = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 10000) / 10000; };

// polygons (outer rings with holes) of a way or multipolygon relation
function polygonsOf(e) {
  if (e.type === 'way') return e.geometry && e.geometry.length > 3 ? [{ outer: ringOf(e.geometry), holes: [] }] : [];
  const join = (role) => {
    // stitch member ways into closed rings
    const parts = (e.members || []).filter((m) => m.role === role && m.geometry).map((m) => ringOf(m.geometry).concat());
    const raw = (e.members || []).filter((m) => m.role === role && m.geometry).map((m) => m.geometry.map((g) => project(g.lat, g.lon)));
    const rings = [];
    const same = (a, b) => Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.05;
    const pool = raw.slice();
    while (pool.length) {
      let cur = pool.shift();
      let grew = true;
      while (!same(cur[0], cur.at(-1)) && grew) {
        grew = false;
        for (let i = 0; i < pool.length; i++) {
          const w = pool[i];
          if (same(cur.at(-1), w[0])) cur = cur.concat(w.slice(1));
          else if (same(cur.at(-1), w.at(-1))) cur = cur.concat(w.slice(0, -1).reverse());
          else continue;
          pool.splice(i, 1); grew = true; break;
        }
      }
      if (same(cur[0], cur.at(-1))) cur = cur.slice(0, -1);
      if (cur.length >= 3) rings.push(cur);
    }
    return rings.length ? rings : parts;
  };
  const outers = join('outer'), inners = join('inner');
  return outers.map((o) => ({ outer: o, holes: inners.filter((h) => inPoly(...centroid(h), o)) }));
}

// ---------- campus outline ----------
const campusWay = osm.find((e) => e.type === 'way' && e.id === CAMPUS_WAY_ID);
if (!campusWay) throw new Error('campus outline missing from the OSM snapshot');
const campus = ringOf(campusWay.geometry);
const inCampus = (x, z) => inPoly(x, z, campus);

// ---------- buildings ----------
const STOREY = 3.6; // floor-to-floor on campus (teaching blocks run 3.6-4.2 m; hostels nearer 3.3 m)
const solarWays = [];
const buildings = [];
const issues = [];
for (const e of osm) {
  const t = e.tags || {};
  if (t.power === 'generator' && (t['generator:source'] === 'solar' || t['plant:source'] === 'solar' || t['generator:method'] === 'photovoltaic')) {
    if (e.type === 'way' && e.geometry) solarWays.push({ id: e.id, ring: ringOf(e.geometry) });
  }
  if (!t.building || t.building === 'no') continue;
  const key = `${e.type[0]}${e.id}`;
  const o = OVR[key] || {};
  if (o.hide) continue; // a stray OSM fragment of a building that has a corrected footprint
  // a corrected footprint traced from imagery replaces OSM's outline (fix OSM upstream too!)
  const polys = o.footprint ? [{ outer: o.footprint.map(([lat, lon]) => project(lat, lon)), holes: [] }] : polygonsOf(e);
  for (const poly of polys) {
    const [cx, cz] = centroid(poly.outer);
    const onCampus = inCampus(cx, cz);
    if (!onCampus && distToPoly(cx, cz, campus) > 420) continue; // keep a ring of DHA you can see over the wall
    const a = area(poly.outer);
    if (a < 6) continue;
    let h, src;
    const levels = o.storeys ?? (t['building:levels'] != null ? +t['building:levels'] : null);
    if (o.height != null) { h = o.height; src = o.source || 'curated'; }
    else if (t.height && !isNaN(parseFloat(t.height))) { h = parseFloat(t.height); src = 'osm:height'; }
    else if (levels) { h = levels * (o.storeyHeight || STOREY) + 1.2; src = o.storeys != null ? 'curated:storeys' : 'osm:levels'; }
    else if (onCampus) {
      h = a < 40 ? 3.2 : a < 200 ? 4.5 : a < 600 ? 7.5 : 11; src = 'guess';
      issues.push(`${key} ${t.name || '(unnamed)'} ${Math.round(a)} m² has no height, guessed ${h} m`);
    } else {
      // DHA: mostly two-storey houses with a parapet or mumty; plazas on main roads run 4-6 storeys
      const commercial = t.building === 'commercial' || t.building === 'retail' || t.shop || t.amenity === 'bank' || a > 900;
      h = commercial ? 12 + Math.round(hash01(e.id) * 8) : 7 + Math.round(hash01(e.id) * 4); src = 'guess:dha';
    }
    const kind = o.style || (onCampus
      ? (t.building === 'roof' ? 'canopy' : 'campus')
      : (t.building === 'commercial' || t.building === 'retail' || t.shop || a > 900 ? 'dha-commercial' : 'dha-house'));
    buildings.push({
      id: key,
      name: o.name || t.name || '',
      campus: onCampus,
      style: kind,
      roof: o.roof || (t['roof:shape'] === 'pyramidal' ? 'pyramid' : t['roof:shape'] === 'dome' ? 'dome' : 'flat'),
      roofHeight: o.roofHeight || 0,
      h: r1(h),
      minH: o.minHeight ?? (t.min_height ? parseFloat(t.min_height) : 0),
      src,
      outer: flat(simplifyRing(poly.outer, onCampus ? 0.25 : 0.8)),
      holes: poly.holes.map((hh) => flat(simplifyRing(hh, 0.25))),
      ...(o.features ? { features: o.features } : {}),
      ...(o.tint ? { tint: o.tint } : {}),
    });
  }
}
// curated buildings that OSM does not have yet (footprint given in data/buildings.json as lat/lon)
for (const [key, o] of Object.entries(OVR)) {
  if (!key.startsWith('x') || !o.footprint) continue;
  const outer = o.footprint.map(([lat, lon]) => project(lat, lon));
  buildings.push({ id: key, name: o.name || '', campus: true, style: o.style || 'campus', roof: o.roof || 'flat', roofHeight: o.roofHeight || 0, h: o.height, minH: o.minHeight || 0, src: o.source || 'curated', outer: flat(outer), holes: [], ...(o.features ? { features: o.features } : {}) });
}
const unknownOverrides = Object.keys(OVR).filter((k) => !k.startsWith('x') && !buildings.some((b) => b.id === k));
if (unknownOverrides.length) issues.push(`data/buildings.json entries not found in OSM: ${unknownOverrides.join(', ')}`);

// solar arrays: OSM's solar polygons on campus are traced a few metres off the building outlines
// (compare reference/satellite: the panels sit on the roofs, the polygons straddle the edge), so
// the host is the campus building the array overlaps most, else the nearest within 8 m whose roof
// is big enough. The array is then slid (up to 10 m) to sit inside that roof clear of the parapet;
// world.js also clips the panels to the roof. With no host it is dropped: LUMS has no ground-mounted
// arrays (checked against the satellite mosaics).
const ringPts = (f) => { const p = []; for (let i = 0; i < f.length; i += 2) p.push([f[i], f[i + 1]]); return p; };
const solar = [];
const solarDropped = [];
{
  const hosts = buildings.filter((b) => b.campus && b.style !== 'canopy' && b.roof !== 'pyramid')
    .map((b) => ({ b, outer: ringPts(b.outer), holes: b.holes.map(ringPts) }));
  const onRoof = (x, z, H, margin) => inPoly(x, z, H.outer) && !H.holes.some((h) => inPoly(x, z, h))
    && distToPoly(x, z, H.outer) >= margin && H.holes.every((h) => distToPoly(x, z, h) >= margin);
  for (const s of solarWays) {
    const [cx, cz] = centroid(s.ring);
    if (!inCampus(cx, cz)) continue;
    // sample the array every metre
    const xs = s.ring.map((p) => p[0]), zs = s.ring.map((p) => p[1]);
    const samples = [];
    for (let x = Math.min(...xs) + 0.5; x < Math.max(...xs); x += 1)
      for (let z = Math.min(...zs) + 0.5; z < Math.max(...zs); z += 1) if (inPoly(x, z, s.ring)) samples.push([x, z]);
    if (!samples.length) continue;
    let host = null, best = 0;
    for (const H of hosts) {
      const f = samples.filter(([x, z]) => onRoof(x, z, H, 0)).length / samples.length;
      if (f > best) { best = f; host = H; }
    }
    if (!host) {
      let nd = 8;
      for (const H of hosts) {
        if (area(H.outer) < area(s.ring) * 0.5) continue; // a big array cannot belong to a hut
        const d = Math.min(...s.ring.map(([x, z]) => distToPoly(x, z, H.outer)));
        if (d < nd) { nd = d; host = H; }
      }
    }
    if (!host) { solarDropped.push(`w${s.id} at ${Math.round(cx)},${Math.round(cz)} (${Math.round(area(s.ring))} m²)`); continue; }
    // slide the array to the offset that puts most of it on the roof, 1 m inside the parapet
    const fit = (dx, dz) => samples.reduce((n, [x, z]) => n + onRoof(x + dx, z + dz, host, 1), 0);
    let bx = 0, bz = 0, bn = fit(0, 0);
    if (bn < samples.length) {
      for (let dx = -10; dx <= 10; dx += 0.5)
        for (let dz = -10; dz <= 10; dz += 0.5) {
          const n = fit(dx, dz);
          if (n > bn || (n === bn && Math.hypot(dx, dz) < Math.hypot(bx, bz))) { bn = n; bx = dx; bz = dz; }
        }
    }
    if (bn < 4) { solarDropped.push(`w${s.id} at ${Math.round(cx)},${Math.round(cz)}: no room on ${host.b.id}`); continue; }
    const moved = s.ring.map(([x, z]) => [x + bx, z + bz]);
    solar.push({ y: host.b.h, host: host.b.id, pts: flat(simplifyRing(moved, 0.2)) });
  }
}

// ---------- ground: areas, roads, paths ----------
const areas = [];
const AREA_KIND = (t) => {
  if (t.leisure === 'pitch') return 'pitch';
  if (t.leisure === 'track') return 'track';
  if (t.natural === 'water' || t.waterway === 'riverbank' || t.water) return 'water';
  if (t.amenity === 'parking') return 'parking';
  if (t.leisure === 'swimming_pool') return 'pool';
  if (t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'grass' || t.landuse === 'recreation_ground') return 'grass';
  if (t.landuse === 'meadow' || t.landuse === 'farmland' || t.landuse === 'orchard' || t.landuse === 'village_green') return 'field';
  if (t.natural === 'wood' || t.landuse === 'forest' || t.natural === 'scrub') return 'wood';
  if (t['area:highway'] || (t.highway === 'pedestrian' && t.area === 'yes') || t.place === 'square') return 'plaza';
  return null;
};
const PRIORITY = { field: 0, wood: 1, grass: 2, plaza: 3, parking: 4, pitch: 5, track: 6, water: 7, pool: 8 };
for (const e of osm) {
  const t = e.tags || {};
  const kind = AREA_KIND(t);
  if (!kind || t.building) continue;
  for (const poly of polygonsOf(e)) {
    const [cx, cz] = centroid(poly.outer);
    const onCampus = inCampus(cx, cz);
    if (!onCampus && distToPoly(cx, cz, campus) > 450) continue;
    if (area(poly.outer) < 4) continue;
    areas.push({
      kind, campus: onCampus, name: t.name || '', sport: t.sport || '', surface: t.surface || '',
      outer: flat(simplifyRing(poly.outer, 0.3)), holes: poly.holes.map((h) => flat(simplifyRing(h, 0.3))),
    });
  }
}
areas.sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind]);

const ROAD_W = { primary: 14, secondary: 11, secondary_link: 7, tertiary: 9, tertiary_link: 6, unclassified: 7, residential: 7, living_street: 5, service: 6.5, track: 3.5, pedestrian: 5, footway: 4.5, path: 3, cycleway: 2.5, steps: 3 };
const roads = [];
for (const e of osm) {
  const t = e.tags || {};
  if (e.type !== 'way' || !t.highway || !e.geometry || t.area === 'yes') continue;
  const w0 = ROAD_W[t.highway];
  if (!w0) continue;
  let pts = e.geometry.map((g) => project(g.lat, g.lon));
  const near = pts.some(([x, z]) => inCampus(x, z) || distToPoly(x, z, campus) < 450);
  if (!near) continue;
  const onCampus = pts.filter(([x, z]) => inCampus(x, z)).length > pts.length / 2;
  pts = simplify(pts, 0.3);
  const width = t.width && !isNaN(parseFloat(t.width)) ? parseFloat(t.width)
    : t.lanes ? Math.max(w0, +t.lanes * 3.4) : w0;
  roads.push({
    kind: t.highway, campus: onCampus, name: t.name || '', w: width,
    surface: t.surface || (onCampus && (t.highway === 'footway' || t.highway === 'path') ? 'paving_stones' : ''),
    oneway: t.oneway === 'yes', pts: flat(pts),
  });
}
// canals and other waterways as ribbons
const waterways = [];
for (const e of osm) {
  const t = e.tags || {};
  if (e.type !== 'way' || !t.waterway || !e.geometry || t.waterway === 'riverbank') continue;
  const pts = e.geometry.map((g) => project(g.lat, g.lon));
  if (!pts.some(([x, z]) => distToPoly(x, z, campus) < 450)) continue;
  waterways.push({ kind: t.waterway, name: t.name || '', w: t.width ? parseFloat(t.width) : t.waterway === 'canal' ? 20 : 4, pts: flat(simplify(pts, 0.5)) });
}

// ---------- gates: where a road crosses the campus outline, or an OSM gate node near it ----------
const PATH_ROADS = ['footway', 'path', 'cycleway', 'steps', 'pedestrian'];
const gates = [];
for (const e of osm) {
  const t = e.tags || {};
  if (e.type === 'node' && (t.barrier === 'gate' || t.barrier === 'lift_gate' || t.entrance)) {
    const [x, z] = project(e.lat, e.lon);
    if (distToPoly(x, z, campus) < 12) gates.push({ x: r1(x), z: r1(z), w: 7, name: t.name || '' });
  }
}
for (const r of roads) {
  if (!['secondary', 'tertiary', 'residential', 'service', 'unclassified', 'living_street', 'footway', 'path'].includes(r.kind)) continue;
  for (let i = 2; i < r.pts.length; i += 2) {
    const a = [r.pts[i - 2], r.pts[i - 1]], b = [r.pts[i], r.pts[i + 1]];
    if (inCampus(...a) === inCampus(...b)) continue;
    // bisect to the crossing point
    let lo = a, hi = b;
    for (let k = 0; k < 20; k++) {
      const m = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
      if (inCampus(...m) === inCampus(...lo)) lo = m; else hi = m;
    }
    if (!gates.some((g) => Math.hypot(g.x - lo[0], g.z - lo[1]) < 10)) gates.push({ x: r1(lo[0]), z: r1(lo[1]), w: Math.max(4, r.w + 1), name: r.name });
  }
}

// The main gate is the north gate on the road in from DHA Phase 5, beside the OSM node named
// "LUMS Entrance Gate" (node 4387295089). It goes first, with `main: true` and `in`: the unit
// direction of its road heading into campus (the player starts and respawns just inside it).
{
  const sign = osm.find((e) => e.type === 'node' && (e.tags || {}).name === 'LUMS Entrance Gate');
  const [sx, sz] = sign ? project(sign.lat, sign.lon) : [-36, -281];
  const g = gates.reduce((a, b) => (Math.hypot(b.x - sx, b.z - sz) < Math.hypot(a.x - sx, a.z - sz) ? b : a), gates[0]);
  if (g && Math.hypot(g.x - sx, g.z - sz) < 80) {
    let dir = null, nd = 15;
    for (const r of roads) {
      if (PATH_ROADS.includes(r.kind)) continue;
      for (let i = 2; i < r.pts.length; i += 2) {
        const ax = r.pts[i - 2], az = r.pts[i - 1], bx = r.pts[i], bz = r.pts[i + 1];
        const d = distToPoly(g.x, g.z, [[ax, az], [bx, bz]]);
        if (d >= nd) continue;
        const L = Math.hypot(bx - ax, bz - az) || 1;
        nd = d;
        dir = [(bx - ax) / L, (bz - az) / L];
      }
    }
    if (dir && !inCampus(g.x + dir[0] * 10, g.z + dir[1] * 10)) dir = [-dir[0], -dir[1]];
    g.name = 'Main Gate';
    g.main = true;
    if (dir) g.in = [Math.round(dir[0] * 1000) / 1000, Math.round(dir[1] * 1000) / 1000];
    gates.splice(gates.indexOf(g), 1);
    gates.unshift(g);
  } else issues.push('main gate: no gate near the "LUMS Entrance Gate" node');
}

// ---------- points of interest for labels and the minimap ----------
const pois = [];
for (const e of osm) {
  const t = e.tags || {};
  if (!t.name || t.building || t.highway) continue;
  const kind = t.amenity || t.leisure || t.shop || t.tourism || t.landuse;
  if (!kind || kind === 'university') continue;
  let x, z;
  if (e.type === 'node') [x, z] = project(e.lat, e.lon);
  else { const ps = polygonsOf(e); if (!ps.length) continue; [x, z] = centroid(ps[0].outer); }
  if (!inCampus(x, z)) continue;
  pois.push({ name: t.name, kind, x: r1(x), z: r1(z) });
}
for (const [key, p] of Object.entries(curated.pois || {})) {
  const [x, z] = project(p.lat, p.lon);
  pois.push({ name: p.name, kind: p.kind || 'landmark', x: r1(x), z: r1(z), id: key });
}

// ---------- street furniture mapped as nodes ----------
const FURNITURE = { picnic_table: 'picnic', bench: 'bench', waste_basket: 'bin', street_lamp: 'lamp', drinking_water: 'water', bicycle_parking: 'cycles' };
const furniture = [];
for (const e of osm) {
  if (e.type !== 'node') continue;
  const t = e.tags || {};
  const kind = FURNITURE[t.leisure] || FURNITURE[t.amenity] || FURNITURE[t.highway];
  if (!kind) continue;
  const [x, z] = project(e.lat, e.lon);
  if (inCampus(x, z)) furniture.push({ kind, x: r1(x), z: r1(z) });
}

// ---------- trees ----------
// The crowns in data/trees.json were traced from imagery, so a crown that overhangs a road puts its
// centre (= the trunk here) on the asphalt. Keep the canopy over roads but no trunk on them: drop a
// tree whose trunk is within half the road width + 1 m of a road centreline, half the width + 0.4 m
// of a footway or path, inside a parking lot, pitch, track, pool or water, or within 1.5 m of a
// building wall. Widths as drawn by src/world/ground.js (roadWidth: campus minimums).
const MIN_W = { footway: 4.5, path: 3, pedestrian: 6, service: 6.5, living_street: 6 };
const drawnW = (r) => (r.campus && MIN_W[r.kind] ? Math.max(r.w, MIN_W[r.kind]) : r.w);
const treeBlockers = roads.map((r) => {
  const path = PATH_ROADS.includes(r.kind);
  return { pts: ringPts(r.pts), clear: drawnW(r) / 2 + (path ? 0.4 : 1.0), kind: path ? 'path' : 'road' };
});
const distToLine = (x, z, p) => {
  let d = Infinity;
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], [bx, bz] = p[i];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    d = Math.min(d, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return d;
};
const noTreeAreas = areas.filter((a) => ['parking', 'pitch', 'track', 'pool', 'water'].includes(a.kind))
  .map((a) => ({ outer: ringPts(a.outer), holes: a.holes.map(ringPts) }));
const treeBuildings = buildings.filter((b) => b.campus).map((b) => ringPts(b.outer));
const trees = [];
const treeDrops = { road: 0, path: 0, area: 0, building: 0 };
for (const [lat, lon, r] of treesLL) {
  const [x, z] = project(lat, lon);
  if (!inCampus(x, z)) continue;
  if (treeBuildings.some((ring) => inPoly(x, z, ring) || distToPoly(x, z, ring) < 1.5)) { treeDrops.building++; continue; }
  const blk = treeBlockers.find((b) => distToLine(x, z, b.pts) < b.clear);
  if (blk) { treeDrops[blk.kind]++; continue; }
  if (noTreeAreas.some((a) => inPoly(x, z, a.outer) && !a.holes.some((h) => inPoly(x, z, h)))) { treeDrops.area++; continue; }
  trees.push(r1(x), r1(z), r);
}

const out = {
  credit: '© OpenStreetMap contributors (ODbL 1.0). Trees traced from Esri World Imagery. Heights and styles curated in data/buildings.json.',
  generated: 'scripts/build-campus.mjs - do not edit by hand',
  ref: REF,
  campus: flat(simplifyRing(campus, 0.2)),
  gates,
  buildings,
  solar,
  areas,
  roads,
  waterways,
  pois,
  furniture,
  trees,
};
const outArg = process.argv.indexOf('--out');
writeFileSync(outArg > 0 ? process.argv[outArg + 1] : 'public/data/campus.json', JSON.stringify(out));
const nc = buildings.filter((b) => b.campus).length;
console.log(`campus.json: ${nc} campus buildings, ${buildings.length - nc} around it, ${areas.length} areas, ${roads.length} roads/paths, ${trees.length / 3} trees, ${solar.length} solar arrays, ${gates.length} gates, ${pois.length} POIs`);
console.log(`trees dropped: ${treeDrops.road} on roads, ${treeDrops.path} on paths, ${treeDrops.area} in parking/pitches/water, ${treeDrops.building} in or against buildings`);
if (solarDropped.length) console.log(`solar arrays dropped (no roof under them): ${solarDropped.join('; ')}`);
if (issues.length && process.argv.includes('--verbose')) console.log(issues.join('\n'));
else if (issues.length) console.log(`${issues.length} notes (run with --verbose to list buildings whose height is a guess)`);
