// Tyre forces: Pacejka's Magic Formula in a normalised form, combined slip by the similarity method,
// load sensitivity, and first-order relaxation (transient slip) so the model behaves at walking
// pace and standstill as well as at speed.
//
// References: H.B. Pacejka, "Tyre and Vehicle Dynamics" (2nd ed., 2006): ch. 4 (Magic Formula),
// ch. 4.3.2 (combined slip, similarity), ch. 7 (relaxation length, low-speed damping).
// Cossalter, "Motorcycle Dynamics" (2006), ch. 2 for camber thrust of motorcycle tyres.
//
// Normalised curve: f(r) = sin(C atan(B r - E (B r - atan(B r)))), with B chosen so the peak
// (f = 1) falls exactly at r = 1. Slip is normalised by its peak value (kappa_peak for the
// longitudinal direction, tan(alpha_peak) laterally), so the friction ellipse is at r = 1.
// The tail (locked wheel / full slide) tends to sin(C pi/2): C picks the sliding/peak ratio.

/** Solve B so that the normalised MF peaks at r = 1 for shape C and curvature E. */
export function solveB(C, E) {
  const T = Math.tan(Math.PI / (2 * C)); // need B - E(B - atan B) = T
  let lo = 0.01, hi = 50;
  for (let i = 0; i < 60; i++) {
    const B = (lo + hi) / 2;
    const v = B - E * (B - Math.atan(B));
    if (v < T) lo = B; else hi = B;
  }
  return (lo + hi) / 2;
}

// Shape factors. Longitudinal C = 1.5 gives a locked-wheel friction of ~0.7 of peak; lateral C = 1.4
// gives ~0.8 of peak in a full slide (typical dry asphalt passenger tyres, Pacejka table 4.2 ranges).
export const SHAPE = {
  x: { C: 1.5, E: 0.0 },
  y: { C: 1.4, E: -0.5 },
};
SHAPE.x.B = solveB(SHAPE.x.C, SHAPE.x.E);
SHAPE.y.B = solveB(SHAPE.y.C, SHAPE.y.E);

export function mf(r, s) {
  const Br = s.B * r;
  return Math.sin(s.C * Math.atan(Br - s.E * (Br - Math.atan(Br))));
}

/**
 * Tyre parameters for a spec. Cornering stiffness that falls out of this, per unit load:
 * C_alpha/Fz = mu * B_y C_y / tan(alpha_peak) (~17 /rad at 8 deg: in the 12-20 range measured on
 * passenger tyres), C_kappa/Fz = mu * B_x C_x / kappa_peak (~21).
 */
export function tyreParams(spec) {
  const t = spec.tyre;
  return {
    mu: t.mu, // peak friction on dry asphalt at nominal load
    kp: t.kappaPeak,
    tap: Math.tan((t.alphaPeak * Math.PI) / 180),
    loadSens: -0.1, // mu falls ~10 % per +100 % load (Pacejka pDx2/pDy2 ~ -0.05..-0.15)
    camber: t.camber || 0, // camber thrust coefficient per rad (bikes)
  };
}

/**
 * Combined-slip force from the transient slips.
 * kappa: longitudinal slip (+ = driving), ta: tan(slip angle) (+ = contact sliding to the right),
 * gamma: camber (rad, + = top leaning right), Fz load (N), Fz0 nominal load, muS surface factor.
 * Returns into out: fx (+ forward), fy (+ right), mu (the peak used), sat (0..1+: how far past peak).
 */
export function tyreForce(p, kappa, ta, gamma, Fz, Fz0, muS, out) {
  if (Fz <= 0) { out.fx = out.fy = 0; out.mu = 0; out.sat = 0; return out; }
  const dfz = (Fz - Fz0) / Fz0;
  const mu = p.mu * muS * Math.max(0.6, 1 + p.loadSens * dfz);
  // peak slip angle grows with load (cornering stiffness saturates with load)
  const tap = p.tap * Math.min(1.6, Math.max(0.7, 1 + 0.25 * dfz));
  // camber thrust as an equivalent slip angle (a tyre leaned right pushes right)
  let taEq = ta;
  if (p.camber && gamma) {
    const cAlpha = (SHAPE.y.B * SHAPE.y.C) / tap; // per unit mu*Fz
    taEq = ta - (p.camber * gamma) / cAlpha;
  }
  const sx = kappa / p.kp, sy = taEq / tap;
  const r = Math.hypot(sx, sy);
  if (r < 1e-9) { out.fx = out.fy = 0; out.mu = mu; out.sat = 0; return out; }
  const F = mu * Fz;
  out.fx = (F * mf(r, SHAPE.x) * sx) / r;
  out.fy = (-F * mf(r, SHAPE.y) * sy) / r;
  out.mu = mu;
  out.sat = r;
  return out;
}

/**
 * Relaxation: the contact patch deflection u follows the slip velocity s with time constant sigma/|V|.
 * du/dt = s - |V| u / sigma, integrated exactly over h (stable at any speed). At standstill u is a
 * spring: the tyre holds the car on a slope and stops the creep of a naive slip-ratio model.
 */
export function relax(u, s, V, sigma, h) {
  const a = Math.abs(V);
  if (a < 1e-3) return u + s * h;
  const uss = (sigma * s) / a;
  return uss + (u - uss) * Math.exp((-a * h) / sigma);
}
