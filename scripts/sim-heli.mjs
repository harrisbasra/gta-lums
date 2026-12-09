// Headless check of the helicopter flight model against published Bell 206B-3 figures. Runs the real
// game code (Rapier at 120 Hz, src/vehicles/heli.js) over a flat slab with the GTA assists flying it
// from scripted stick inputs: hover hold, climb, level speed, power figures, autorotation, landing.
//   node scripts/sim-heli.mjs
import { Physics, G, groups } from '../src/core/physics.js';
import { Heli, HELI_SPECS, prepHeli, hoverPower, ELEV } from '../src/vehicles/heli.js';

const DT = 1 / 120, SHP = 745.7, KT = 0.514444;
const spec = prepHeli(HELI_SPECS.jetrunner);

async function make() {
  const P = await Physics.create();
  const R = P.R;
  const fixed = P.world.createRigidBody(R.RigidBodyDesc.fixed());
  P.world.createCollider(R.ColliderDesc.cuboid(20000, 1, 20000).setTranslation(0, -1, 0).setCollisionGroups(groups(G.STATIC, 0xffff)), fixed);
  const h = new Heli({ physics: P }, 'jetrunner', spec, null, 0, 0, 0, {});
  const log = { touch: [] };
  h.events = { touchdown: (v, s) => log.touch.push(s), engineOut: () => {}, damage: () => {}, explode: () => { log.exploded = true; } };
  h.driver = { def: { id: 'sim' } };
  const step = (sec, fn) => { for (let i = 0; i < Math.round(sec / DT); i++) { fn?.(i * DT); h.step(DT); P.world.step(P.events); } const t = h.body.translation(); h.pos.set(t.x, t.y, t.z); };
  return { P, h, step, log };
}
const f = (x, n = 1) => x.toFixed(n);
const rows = [];
const row = (k, sim, pub) => rows.push([k, sim, pub ?? '']);

// published-figure checks straight from the coefficients
row('losses engine -> main rotor (from HOGE)', `x${f(spec.kLoss, 3)}`, 'tail rotor + gearbox ~10-15 %');
row('hover power OGE, max gross, Lahore', `${f(hoverPower(spec, spec.mtow, ELEV) / SHP, 0)} shp`, `<= ${spec.engine.trans} shp transmission`);
row('hover power OGE, game load ' + spec.mass + ' kg', `${f(hoverPower(spec, spec.mass, ELEV) / SHP, 0)} shp`, '');
row('tip speed', `${f(spec.Vtip, 0)} m/s`, '~210 m/s (394 rpm)');

// 1. start, take off, hover hold
{
  const { h, step } = await make();
  h.startEngine();
  let t95 = null;
  step(8, (t) => { if (t95 == null && h.omega > 0.95 * spec.Om0) t95 = t; });
  row('engine start to 95 % rotor rpm', `${f(t95)} s`, '~4 s (game; real ~40 s)');
  h.ctl.coll = 1;
  step(3);
  h.ctl.coll = 0;
  step(4);
  const y0 = h.body.translation().y;
  let ymin = 1e9, ymax = -1e9;
  const x0 = h.body.translation();
  step(20, () => { const t = h.body.translation(); ymin = Math.min(ymin, t.y); ymax = Math.max(ymax, t.y); });
  const t1 = h.body.translation();
  const drift = Math.hypot(t1.x - x0.x, t1.z - x0.z);
  row('hover hold 20 s at ' + f(y0) + ' m', `height ${f(ymin)}..${f(ymax)} m, drift ${f(drift)} m, bank ${f(h.lean * 57.3)} deg`, 'within a few m');
  row('hover engine power (IGE/OGE by height)', `${f(h.Peng / SHP, 0)} shp, rpm ${f(h.rpm * 100)} %`, '');
  // climb
  h.ctl.coll = 1;
  let vsMax = 0;
  step(8, () => { vsMax = Math.max(vsMax, h.vs); });
  row('vertical climb (W held)', `${f(vsMax)} m/s, ${f(h.Peng / SHP, 0)} shp`, `${spec.perf.rocFpm} ft/min = ${f(spec.perf.rocFpm * 0.00508)} m/s (best-rate, MTOW)`);
  h.ctl.coll = 0;
  step(4);
  // forward flight, full stick
  h.ctl.pitch = 1;
  let vmax = 0, t180 = null, ymin2 = 1e9, ymax2 = -1e9;
  step(40, (t) => { vmax = Math.max(vmax, h.speed); if (t180 == null && h.speed > 50) t180 = t; const y = h.body.translation().y; ymin2 = Math.min(ymin2, y); ymax2 = Math.max(ymax2, y); });
  row('full forward stick: top speed', `${f(vmax * 3.6, 0)} km/h (${f(vmax / KT, 0)} kt), pitch ${f(h.pitch * 57.3)} deg, ${f(h.Peng / SHP, 0)} shp, rpm ${f(h.rpm * 100)} %`, `Vne 130 kt, max cruise ~115 kt`);
  row('  0 to 180 km/h', t180 == null ? 'not reached' : `${f(t180)} s`, '');
  row('  height band while accelerating', `${f(ymin2)}..${f(ymax2)} m`, '');
  // turn
  h.ctl.pitch = 0.5; h.ctl.roll = 1;
  let turned = 0, last = h.heading;
  step(10, () => { let d = h.heading - last; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; turned += d; last = h.heading; });
  row('full right stick 10 s at ' + f(h.speed * 3.6, 0) + ' km/h', `turned ${f(-turned * 57.3, 0)} deg, bank ${f(h.lean * 57.3)} deg`, '');
  h.ctl.roll = 0; h.ctl.pitch = 0;
  step(15);
  row('stick released 15 s', `speed ${f(h.speed * 3.6, 0)} km/h, pitch ${f(h.pitch * 57.3)}, bank ${f(h.lean * 57.3)}`, 'levels and slows');
  // descend and land
  h.ctl.coll = -1;
  let vsMin = 0;
  step(30, () => { vsMin = Math.min(vsMin, h.vs); });
  row('descent (S held) and landing', `max sink ${f(-vsMin)} m/s, grounded ${h.grounded}, health ${f(h.health, 0)}`, 'gentle touchdown');
}
// 2. power-limited level speed (manual: hold height with the assist, stick forward)
// 3. autorotation from 120 m at ~60 kt
{
  const { h, step, log } = await make();
  h.setFlying(120);
  h.ctl.pitch = 0.6;
  step(12);
  h.ctl.pitch = 0.45;
  step(6);
  row('cruise before failure', `${f(h.speed * 3.6, 0)} km/h, ${f(h.Peng / SHP, 0)} shp`, '');
  h.failEngine();
  let rmin = 9, rmax = 0, vsS = [], tLand = null, spd = 0;
  step(60, (t) => {
    if (!h.grounded && h.agl > 3) { rmin = Math.min(rmin, h.rpm); rmax = Math.max(rmax, h.rpm); }
    if (t > 6 && h.agl > 30) vsS.push(h.vs);
    // flare: stick back and lever up near the ground
    if (t > 6 && h.agl > 30) spd = h.speed;
    if (h.agl < 20 && h.agl > 5) { h.ctl.pitch = -0.7; h.ctl.coll = 0; }
    if (h.agl <= 5) { h.ctl.pitch = 0; h.ctl.coll = h.vs < -0.5 ? 1 : 0; }
    if (h.grounded && tLand == null) tLand = t;
  });
  const vsAvg = vsS.reduce((a, b) => a + b, 0) / Math.max(1, vsS.length);
  row('autorotation: steady descent', `${f(-vsAvg)} m/s (${f(-vsAvg / 0.00508, 0)} ft/min) at ~${f(spd * 3.6, 0)} km/h`, '206B: ~1,500-1,900 ft/min');
  row('autorotation: rotor rpm band', `${f(rmin * 100)}..${f(rmax * 100)} %`, 'green arc 90-107 %');
  row('autorotation landing', `touchdown ${log.touch.map((x) => f(x)).join(', ')} m/s, health ${f(h.health, 0)}${log.exploded ? ', EXPLODED' : ''}`, 'limit 2.56 m/s (14 CFR 27.725)');
}
// 4. vortex ring: a vertical descent at ~1.2 vh with the lever fixed
{
  const { h, step } = await make();
  h.setFlying(140);
  step(3);
  h.ctl.coll = -1;
  let vrs = 0;
  step(12, () => { vrs = Math.max(vrs, h.vrs); });
  row('vertical descent, S held', `sink ${f(-h.vs)} m/s, vortex-ring index ${f(vrs, 2)}`, 'roughness, not a death trap');
}
// 5. ceiling
{
  const { h, step } = await make();
  h.setFlying(100);
  h.ctl.coll = 1;
  let ymax = 0;
  step(40, () => { ymax = Math.max(ymax, h.body.translation().y); });
  row('climb into the ceiling', `max ${f(ymax, 0)} m`, '~150 m');
}
const w = Math.max(...rows.map((r) => r[0].length));
for (const [k, a, b] of rows) console.log(`${k.padEnd(w)}  ${a}${b ? `   [${b}]` : ''}`);
