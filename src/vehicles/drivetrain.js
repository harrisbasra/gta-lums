// Engine, coupling (clutch / torque converter), gearbox (manual-robotised, automatic, CVT, direct
// electric) and an open differential. Pure maths, no three.js, so scripts/sim-vehicles.mjs can run it.
//
// Torque curve: built from the two published figures, peak torque (with its rpm band) and peak
// power (with its rpm). Anchors: idle (a fraction of peak torque), the peak-torque band, P/omega at
// the power peak, then falling so power at the limiter is ~85 % of peak. Between anchors it is
// linear in rpm; the slopes guarantee that power peaks at the published rpm with the published value
// (checked in the sim script).
//
// Coupled dynamics with an open differential (n driven wheels, each inertia Iw, external torque
// tau_i from the tyre), engine inertia Ie, overall ratio r (signed, includes final drive):
//   locked clutch:  (n Iw + Ie r^2) d(omega_c)/dt = r eta Te + sum(tau_i)      (omega_e = r omega_c)
//   slipping:       Ie d(omega_e)/dt = Te - Tcl ;  n Iw d(omega_c)/dt = r eta Tcl + sum(tau_i)
//   differential:   Iw d(delta)/dt = (tau_0 - tau_1) / 2,  omega_0,1 = omega_c +- delta
// The open diff splits torque equally; the inside wheel can spin up on a lifted wheel (realistic).

const RPM = 60 / (2 * Math.PI);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

export function torqueCurve(e) {
  const [T, rT1, rT2] = e.torque;
  const [PkW, rP] = e.power;
  const Tp = (PkW * 1000) / (rP / RPM); // torque at the power peak
  const pts = [];
  if (e.fuel === 'electric') {
    // constant torque to base speed, then constant power, cut at the governor
    pts.push([0, T], [rT2, T], [e.limiter, (PkW * 1000) / (e.limiter / RPM)]);
  } else {
    const idle = e.idle;
    pts.push([0, T * e.lowEnd * 0.5], [idle, T * e.lowEnd]);
    if (rT1 > idle) pts.push([rT1, T]);
    if (rT2 > rT1) pts.push([rT2, T]);
    pts.push([rP, Tp]);
    pts.push([e.limiter, Tp * (rP / e.limiter) * 0.85]);
    pts.push([e.limiter + 500, 0]);
  }
  return (rpm) => {
    if (rpm <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      if (rpm <= pts[i][0]) {
        const [a, ta] = pts[i - 1], [b, tb] = pts[i];
        return ta + ((tb - ta) * (rpm - a)) / (b - a);
      }
    }
    return 0;
  };
}

const g1Now = (d, c) => d.gear > 1 && Math.abs(c.speed) < 2.5 && c.thr > 0.3;

export class Drivetrain {
  constructor(spec) {
    this.spec = spec;
    const e = (this.e = spec.engine), tr = (this.t = spec.trans);
    this.curve = torqueCurve(e);
    this.Tmax = e.torque[0];
    this.Ie = e.inertia;
    this.eta = tr.eff;
    this.primary = tr.primary || 1;
    this.we = e.fuel === 'electric' ? 0 : e.idle / RPM;
    this.gear = 1; // -1 reverse, 0 neutral, 1..n
    this.cvt = tr.type === 'cvt' ? tr.cvt[0] : 0;
    this.locked = tr.coupling === 'none';
    this.engage = 1; // clutch engagement 0..1 (capacity fraction)
    this.capacity = 1.6 * this.Tmax; // clutches are sized ~1.3-1.7 x peak engine torque
    this.shiftT = 0; // time left in a shift
    this.sinceShift = 9;
    this.pendingGear = 0;
    this.lockup = false; // torque-converter lockup clutch
    this.throttle = 0;
    this.clutchIn = false; // rider holding the clutch (bike clutch dumps)
    this.onShift = null; // callback(gear)
    this.stalled = false;
    this.Tc = 0; // torque delivered to the carrier, for telemetry
    if (tr.coupling === 'tc') {
      // K-factor from the stall speed: at stall the engine makes full torque at the stall rpm.
      const ws = tr.stall / RPM;
      this.K = ws / Math.sqrt(this.curve(tr.stall));
    }
    this.buildShiftMap();
  }

  get rpm() { return this.we * RPM; }
  get nGears() { return this.t.type === 'cvt' ? 1 : this.t.ratios.length; }
  get gearLabel() {
    if (this.gear < 0) return 'R';
    if (this.gear === 0) return 'N';
    return this.t.type === 'cvt' || this.t.type === 'direct' ? 'D' : String(this.gear);
  }

  /** Overall ratio engine:carrier for a gear, signed (reverse negative). */
  ratio(g = this.gear) {
    const t = this.t;
    if (g === 0) return 0;
    if (g < 0) return -(t.reverse || 1) * t.final * this.primary;
    if (t.type === 'cvt') return this.cvt * t.final;
    return t.ratios[g - 1] * t.final * this.primary;
  }

  /**
   * Full-throttle upshift points from the torque curve: change up when the wheel torque in the
   * next gear (at the rpm you would drop to) matches the current one, i.e. T(n) r_g = T(n r_{g+1}/r_g) r_{g+1}.
   * That is the textbook optimum for acceleration; capped just below the limiter.
   */
  buildShiftMap() {
    const t = this.t, e = this.e;
    this.upFull = [];
    if (t.type === 'cvt' || !t.ratios) return;
    for (let g = 1; g < t.ratios.length; g++) {
      const k = t.ratios[g] / t.ratios[g - 1];
      let up = e.limiter - 150;
      for (let n = e.torque[1]; n < e.limiter - 150; n += 25) {
        if (this.curve(n) * t.ratios[g - 1] <= this.curve(n * k) * t.ratios[g]) { up = n; break; }
      }
      // never above the point where the engine can still pull against the curve's fall-off
      this.upFull[g] = Math.min(up, (e.power[1] + e.limiter) / 2);
    }
    // light-throttle shifts: ~2000 rpm petrol, ~1600 diesel, higher for small bikes (guesses)
    const r = e.limiter;
    this.upEco = e.fuel === 'diesel' ? 1600 : r > 7500 ? 0.5 * r : 2100;
  }
  upRpm(g, thr) { return lerp(this.upEco, this.upFull[g] || this.e.limiter, clamp(thr, 0, 1) ** 1.3); }

  /** Engine net torque: full-load curve times throttle, minus friction and pumping when closed. */
  engineTorque(we, thr) {
    const e = this.e;
    const rpm = we * RPM;
    if (e.fuel === 'electric') {
      if (rpm > e.limiter) thr = 0;
      return thr * this.curve(Math.abs(rpm)) - 0.03 * this.Tmax * Math.sign(we);
    }
    if (rpm > e.limiter) thr = 0; // fuel cut
    // motoring (friction + pumping) torque: ~6 % of peak torque at 0 rpm rising to ~20 % at the
    // limiter (petrol fmep 2-3 bar at high revs); diesels pump less with no throttle plate. Approx.
    const fr = e.fuel === 'diesel' ? [0.05, 0.12] : [0.06, 0.14];
    const Tf = this.Tmax * (fr[0] + (fr[1] * rpm) / e.limiter);
    // idle governor: opens the throttle to hold idle (P-controller plus the friction feed-forward)
    if (!this.stalled && rpm < e.idle * 1.15) {
      const ff = Tf / Math.max(1, this.curve(e.idle));
      const idleThr = clamp(ff + (e.idle * 1.05 - rpm) / (e.idle * 0.3), 0, 0.6);
      thr = Math.max(thr, idleThr);
    }
    if (rpm < 50) return thr * this.curve(0) * 0.5; // starter / crank region
    return thr * this.curve(rpm) - (1 - thr) * Tf;
  }

  /**
   * Once per physics step: gear selection, clutch engagement, CVT ratio, lockup.
   * c: { thr (0..1), speed (m/s, signed forward), omegaC (driven carrier speed), braking (0..1), dt }
   */
  control(dt, c) {
    const t = this.t, e = this.e;
    this.sinceShift += dt;
    this.throttle = c.thr;
    // carrier speed in the gear's own direction (rolling backwards in first is not "revving")
    const absC = this.gear > 0 ? Math.max(0, c.omegaC) : Math.abs(c.omegaC);
    // gear selection (reverse requests come from the vehicle)
    if (this.gear > 0 && t.type !== 'cvt' && t.type !== 'direct') {
      if (this.shiftT > 0) {
        this.shiftT -= dt;
        if (this.pendingGear && this.shiftT < (t.shiftTime || 0.3) * 0.5) { this.gear = this.pendingGear; this.pendingGear = 0; }
      } else if (g1Now(this, c)) {
        this.select(1); // nearly stopped with the throttle open: straight into first, as a driver would
      } else if (this.sinceShift > 0.8) {
        const g = this.gear;
        const rpmIn = absC * Math.abs(this.ratio(g)) * RPM;
        if (g < this.nGears && rpmIn > this.upRpm(g, c.thr)) this.shift(g + 1);
        else if (g > 1) {
          const lower = rpmIn * (this.ratio(g - 1) / this.ratio(g));
          const down = this.upRpm(g - 1, c.thr) * 0.72;
          if ((lower < down && lower < e.limiter * 0.9) || Math.abs(c.speed) < 1.2) this.shift(Math.abs(c.speed) < 1.2 ? 1 : g - 1);
        }
      }
    }
    // CVT: the belt holds the engine where the throttle asks (max power at full throttle)
    if (t.type === 'cvt') {
      const rpmT = lerp(1300, e.power[1], clamp(c.thr, 0, 1) ** 0.8);
      const want = clamp(rpmT / RPM / Math.max(absC * t.final, 1e-3), t.cvt[1], t.cvt[0]);
      const rate = 1.4 * dt; // ratio units per second (approx belt speed)
      this.cvt += clamp(want - this.cvt, -rate, rate);
    }
    // coupling
    const rpm = this.rpm;
    if (t.coupling === 'clutch' || t.coupling === 'centrifugal') {
      let eng;
      if (t.coupling === 'centrifugal') eng = smooth((rpm - 1900) / 1700); // shoes bite ~1900, full ~3600 (guess)
      else {
        const launch = Math.abs(c.speed) < 4 && Math.abs(this.gear) === 1;
        // a driver launching hard lets the revs rise towards peak torque before the clutch bites
        const th = clamp(c.thr, 0, 1);
        const lo = e.idle + 150 + 400 * th, hi = Math.max(e.idle + 900, e.torque[1] * (0.55 + 0.35 * th));
        eng = launch ? smooth((rpm - lo) / (hi - lo)) : 1;
        if (eng > 0.97) eng = 1;
        // coasting to a stop or braking at walking pace: clutch down so it does not stall
        if (Math.abs(c.speed) < 2.5 && c.thr < 0.05) eng = 0;
      }
      if (this.shiftT > 0) eng = 0;
      if (this.clutchIn || this.gear === 0) eng = 0;
      this.engage = eng;
      if (eng < 0.99 && this.locked) this.locked = false;
    } else if (t.coupling === 'tc') {
      // lockup clutch in the higher gears once the converter is nearly coupled
      const r = this.ratio();
      const sr = this.we > 1 ? (r * c.omegaC) / this.we : 0;
      const can = this.gear > 0 && this.shiftT <= 0 && (t.type === 'cvt' ? c.speed > 6 : this.gear >= 3) && c.thr < 0.95 && !(c.braking > 0.05);
      if (!this.lockup && can && sr > 0.92 && sr < 1.08) { this.lockup = true; this.locked = true; }
      if (this.lockup && (!can || rpm < e.idle * 1.05)) { this.lockup = false; this.locked = false; }
      this.engage = this.lockup ? 1 : 0;
    }
    if (this.gear === 0) this.locked = false;
  }

  shift(g) {
    if (g === this.gear) return;
    const t = this.t;
    this.sinceShift = 0;
    if (t.coupling === 'tc') {
      this.gear = g;
      this.shiftT = t.shiftTime || 0.35;
      this.lockup = false;
      this.locked = false;
    } else {
      this.pendingGear = g;
      this.shiftT = t.shiftTime || 0.4;
      this.locked = false;
    }
    this.onShift?.(g);
  }

  /** Put the box in a gear directly (reverse / drive selection, no shift time). */
  select(g) {
    if (g === this.gear) return;
    this.gear = g;
    this.pendingGear = 0;
    this.shiftT = 0;
    this.locked = this.t.coupling === 'none';
    this.lockup = false;
    this.sinceShift = 0;
    this.onShift?.(g);
  }

  /**
   * One substep. ws: driven wheels [{omega, I, tau}] (tau = torque from the tyre on the wheel).
   * Updates omega in place and the engine speed. Brakes are applied by the caller afterwards.
   */
  integrate(h, ws, thr) {
    const n = ws.length;
    const r = this.ratio();
    let I = 0, tau = 0, wc = 0;
    for (const w of ws) { I += w.I; tau += w.tau; wc += w.omega; }
    wc /= n;
    // torque cut during an automatic's shift (ignition retard), throttle cut for a robotised manual
    const shifting = this.shiftT > 0;
    const thrE = shifting && this.t.coupling === 'tc' ? thr * 0.5 : shifting ? 0 : thr;
    const Te = this.engineTorque(this.we, thrE);
    const Ie = this.Ie, eta = this.eta;
    let dwc;
    if (r !== 0 && this.locked) {
      dwc = (r * eta * Te + tau) / (I + Ie * r * r);
      // torque the clutch must carry: if it exceeds capacity the clutch slips
      const Tc = Te - Ie * r * dwc;
      this.Tc = r * eta * Tc;
      const cap = this.t.coupling === 'none' ? Infinity : this.capacity * (this.lockup ? 1.5 : Math.max(this.engage, 0.01));
      if (Math.abs(Tc) > cap) this.locked = false;
      else {
        wc += dwc * h;
        this.we = r * wc;
        this.stalled = false;
      }
    }
    if (r === 0 || !this.locked) {
      let Tcl = 0; // torque through the coupling, engine side
      let Tout = 0; // torque into the gearbox input
      const wt = r * wc; // gearbox input (turbine / clutch plate) speed
      if (r !== 0 && this.t.coupling === 'tc') {
        [Tcl, Tout] = this.converter(this.we, wt);
      } else if (r !== 0 && (this.t.coupling === 'clutch' || this.t.coupling === 'centrifugal')) {
        const slip = this.we - wt;
        const cap = this.capacity * this.engage;
        // Coulomb friction clutch, solved implicitly: the torque that would bring the plates to the
        // same speed by the end of this substep, limited by capacity. Stable at any stiffness.
        const Tlock = (slip / h + Te / Ie - (r * tau) / I) / (1 / Ie + (r * r * eta) / I);
        Tcl = clamp(Tlock, -cap, cap);
        Tout = Tcl;
      }
      const we0 = this.we, wt0 = wt;
      this.we += ((Te - Tcl) / Ie) * h;
      if (this.e.fuel !== 'electric' && this.we < 0) this.we = 0;
      dwc = (r * eta * Tout + tau) / I;
      wc += dwc * h;
      this.Tc = r * eta * Tout;
      // lock when the plates reach the same speed with the clutch fully home
      if (r !== 0 && this.t.coupling !== 'tc' && this.engage > 0.98) {
        const s0 = we0 - wt0, s1 = this.we - r * wc;
        if (Math.sign(s0) !== Math.sign(s1) || Math.abs(s1) < 0.3) {
          // conserve angular momentum referred to the carrier
          const wl = (Ie * r * this.we + I * wc) / (Ie * r * r + I);
          wc = wl;
          this.we = r * wl;
          this.locked = true;
        }
      }
      if (this.t.coupling === 'tc' && this.lockup) {
        if (Math.abs(this.we - r * wc) < 2) { this.locked = true; this.we = r * wc; }
      }
    }
    // differential mode
    if (n === 2) {
      const d0 = (ws[0].omega - ws[1].omega) / 2;
      const d = d0 + ((ws[0].tau - ws[1].tau) / 2 / ws[0].I) * h;
      ws[0].omega = wc + d;
      ws[1].omega = wc - d;
    } else ws[0].omega = wc;
    // engine stall (manual box locked at too low revs): let the clutch go instead of stalling
    if (this.locked && this.t.coupling !== 'none' && this.rpm < this.e.idle * 0.75 && !this.lockup) this.locked = false;
  }

  /**
   * Torque converter: pump torque (omega_e / K)^2 until the coupling point (speed ratio 0.85),
   * then falling to zero at 1; torque ratio 2.0 at stall falling to 1.0 at coupling (typical
   * passenger-car converter figures). Overrun (wheels driving the engine) transmits about half as well.
   */
  converter(we, wt) {
    const K = this.K;
    if (we < 1 && wt < 1) return [0, 0];
    const sr = we > 1e-3 ? wt / we : 2;
    if (sr <= 1) {
      const cap = sr < 0.8 ? 1 : Math.max(0, (1 - sr) / 0.2);
      const Tp = (we / K) ** 2 * cap;
      const TR = sr < 0.85 ? 2.0 - sr / 0.85 : 1.0;
      return [Tp, Tp * TR];
    }
    const Tp = -((wt / K) ** 2) * Math.min(1, (sr - 1) * 5) * 0.5;
    return [Tp, Tp];
  }
}

export { RPM, clamp, lerp, smooth };
