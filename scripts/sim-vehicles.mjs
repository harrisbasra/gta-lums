// Headless check of the vehicle dynamics against published figures. Runs the real game code
// (Rapier world at 120 Hz, src/vehicles/vehicle.js, the same tyre and drivetrain models) on a flat
// asphalt slab: 0-100 km/h, top speed, 100-0 braking, steady-state lateral grip, peak power check.
//   node scripts/sim-vehicles.mjs [specId ...]
// Driving manoeuvres (slalom, junction, handbrake turn, kerbs, ...): add --handling (scripts/handling.mjs).
import { Physics, G, groups } from '../src/core/physics.js';
import { Vehicle } from '../src/vehicles/vehicle.js';
import { SPECS } from '../src/vehicles/specs.js';
import { buildModel } from '../src/vehicles/models.js';
import { torqueCurve, RPM } from '../src/vehicles/drivetrain.js';

const argv = process.argv.slice(2);
const onlyArg = argv.indexOf('--only');
const only = onlyArg >= 0 ? argv.splice(onlyArg, 2)[1].split(',') : null;
const handlingMode = argv.includes('--handling');
const ids = argv.filter((a) => !a.startsWith('--')).length ? argv.filter((a) => !a.startsWith('--')) : Object.keys(SPECS);
if (handlingMode) {
  const { handling } = await import('./handling.mjs');
  await handling(ids, { only });
  process.exit(0);
}
const DT = 1 / 120;

async function world() {
  const P = await Physics.create();
  const R = P.R;
  const fixed = P.world.createRigidBody(R.RigidBodyDesc.fixed());
  P.world.createCollider(R.ColliderDesc.cuboid(20000, 1, 20000).setTranslation(0, -1, 0).setCollisionGroups(groups(G.STATIC, 0xffff)), fixed);
  return P;
}

async function make(id) {
  const P = await world();
  const spec = SPECS[id];
  const model = buildModel(spec, { color: '#ffffff', plate: 'LEA-1234' });
  const v = new Vehicle({ physics: P }, id, spec, model, 0, 0, 0, {});
  v.driver = { sim: true };
  v.setRider?.(true);
  const step = (n = 1) => { for (let i = 0; i < n; i++) { for (const f of P.beforeStep) f(DT); v.step(DT); P.world.step(P.events); } const t = v.body.translation(); v.pos.set(t.x, t.y, t.z); };
  step(120); // settle on the springs
  return { P, v, step };
}

function peakPower(spec) {
  const c = torqueCurve(spec.engine);
  let best = 0, at = 0;
  for (let n = 500; n < spec.engine.limiter; n += 10) { const p = (c(n) * n) / RPM / 1000; if (p > best) { best = p; at = n; } }
  return [best, at];
}

const rows = [];
for (const id of ids) {
  const spec = SPECS[id];
  const [pk, pkAt] = peakPower(spec);
  // settle check
  let { v, step } = await make(id);
  const sag = v.pos.y;
  // 0-100 (or 0-50 for slow things) and top speed
  v.ctl.y = 1;
  let t = 0, t100 = null, t50 = null, vmax = 0, last = 0, flat = 0, maxPitch = 0, maxLean = 0;
  const target = spec.published.zeroTo100 ? 100 : 50;
  while (t < 150) {
    step();
    t += DT;
    const kmh = v.speed * 3.6;
    if (t50 == null && kmh >= 50) t50 = t;
    if (t100 == null && kmh >= 100) t100 = t;
    vmax = Math.max(vmax, kmh);
    maxPitch = Math.max(maxPitch, Math.abs(v.pitch));
    maxLean = Math.max(maxLean, Math.abs(v.lean));
    if (Math.floor(t) !== Math.floor(t - DT)) { if (kmh - last < 0.05) flat++; else flat = 0; last = kmh; if (flat > 4) break; }
  }
  const gearsAtTop = `${v.gearLabel} @ ${Math.round(v.rpm)} rpm`;
  // braking from 100 (or from 50)
  // accelerate naturally to the test speed, then stamp on the brake
  ({ v, step } = await make(id));
  const vb = Math.min(target, vmax * 0.9) / 3.6;
  v.ctl.y = 1;
  for (let q = 0; q < 120 * 60 && v.speed < vb; q++) step();
  v.ctl.y = -1;
  const z0 = v.body.translation().z, v0 = v.speed;
  let tb = 0;
  while (v.speed > 0.3 && tb < 20) { step(); tb += DT; }
  const dist = Math.abs(v.body.translation().z - z0);
  // skidpad: 40 m radius, steer for it and raise speed slowly; record max lateral accel
  ({ v, step } = await make(id));
  let latMax = 0;
  if (!v.bike) {
    let tt = 0;
    const Rk = 40;
    while (tt < 60) {
      const vt = Math.min(4 + tt * 0.6, 40);
      const err = vt - v.speed;
      v.ctl.y = Math.max(-1, Math.min(1, err * 0.5));
      const yaw = v.body.angvel().y;
      const want = -v.speed / Rk;
      v.ctl.x = Math.max(-1, Math.min(1, (v.ctl.x || 0) + (yaw - want) * 0.08));
      step();
      tt += DT;
      const lat = Math.abs(v.speed * yaw) / 9.81;
      if (tt > 3 && Math.abs(v.lean) < 0.6) latMax = Math.max(latMax, lat);
      if (v.wheels.some((w) => w.sat > 1.4) && tt > 5) break;
    }
  }
  rows.push({
    id, name: spec.name,
    'P kW (pub)': `${pk.toFixed(1)}@${pkAt} (${spec.engine.power[0]}@${spec.engine.power[1]})`,
    'sag m': sag.toFixed(3),
    '0-50 s': t50?.toFixed(1) ?? '-',
    '0-100 s': t100?.toFixed(1) ?? '-',
    'pub 0-100': spec.published.zeroTo100 ?? '-',
    'top km/h': vmax.toFixed(0),
    'pub top': spec.published.topSpeed,
    'at top': gearsAtTop,
    [`brake m`]: `${dist.toFixed(1)} from ${Math.round(v0 * 3.6)}`,
    'lat g': latMax ? latMax.toFixed(2) : '-',
    'max pitch/lean deg': `${((maxPitch * 180) / Math.PI).toFixed(1)}/${((maxLean * 180) / Math.PI).toFixed(1)}`,
  });
  console.error(`done ${id}`);
}
console.table(rows);
