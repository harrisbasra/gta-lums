// What CI runs (npm run check): the generated map must match its inputs, credits must be present,
// curated data must be valid, and every style a building asks for must exist.
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fail = [];
const tmp = join(mkdtempSync(join(tmpdir(), 'gta-lums-')), 'campus.json');
execFileSync('node', ['scripts/build-campus.mjs', '--out', tmp], { stdio: 'ignore' });
const fresh = readFileSync(tmp, 'utf8');
const committed = readFileSync('public/data/campus.json', 'utf8');
if (fresh !== committed) fail.push('public/data/campus.json is out of date: run `npm run data:build` and commit it.');

const campus = JSON.parse(committed);
if (!/OpenStreetMap contributors/.test(campus.credit)) fail.push('campus.json lost its OpenStreetMap credit.');
for (const f of ['README.md', 'src/game/menu.js']) {
  try { if (!/OpenStreetMap/.test(readFileSync(f, 'utf8'))) fail.push(`${f} must credit OpenStreetMap contributors.`); } catch { /* menu may not exist yet */ }
}

let curated;
try { curated = JSON.parse(readFileSync('data/buildings.json', 'utf8')); } catch (e) { fail.push(`data/buildings.json is not valid JSON: ${e.message}`); }
if (curated) {
  const { STYLES } = await import('../src/world/styles.js');
  const SPECIAL = ['canopy']; // built by buildings.js itself, not from a facade style
  for (const [k, v] of Object.entries(curated.buildings)) {
    if (!/^[wrx]\d+$/.test(k) && !/^x[\w-]+$/.test(k)) fail.push(`data/buildings.json: bad key "${k}" (use w123 for ways, r123 for relations, x... for buildings not in OSM).`);
    if (v.style && !STYLES[v.style] && !SPECIAL.includes(v.style)) fail.push(`data/buildings.json: ${k} uses unknown style "${v.style}".`);
    if (v.height != null && !(v.height > 0 && v.height < 120)) fail.push(`data/buildings.json: ${k} height ${v.height} looks wrong.`);
  }
}
if (fail.length) {
  console.error(fail.map((f) => `✗ ${f}`).join('\n'));
  process.exit(1);
}
console.log(`✓ map data up to date (${campus.buildings.filter((b) => b.campus).length} campus buildings, ${campus.trees.length / 3} trees), credits present, curated data valid`);
