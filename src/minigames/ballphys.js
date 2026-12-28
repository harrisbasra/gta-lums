// Ball flight for the minigames: gravity, quadratic drag, Magnus lift from spin and (for a cricket
// ball) seam swing, integrated with small fixed steps. Plain numbers, no allocation per step.
//
// Sources for the constants:
// - cricket ball: 155.9-163 g, circumference 224-229 mm (MCC Laws of Cricket, Law 4) -> d 72 mm.
//   Drag coefficient ~0.4-0.5 below the drag crisis; seam side-force coefficient up to ~0.3 around
//   30 m/s, collapsing above ~36 m/s as the boundary layer goes turbulent on both sides (Mehta,
//   "Cricket ball aerodynamics: myth versus science", 2000). Pitch: vertical coefficient of
//   restitution ~0.5, pace balls lose roughly 10-20 % of their horizontal speed off the pitch
//   (Carré et al., "The dynamic behaviour of cricket balls during impact", 2004).
// - football: size 5, 410-450 g, circumference 68-70 cm (IFAB Laws of the Game, Law 2); Cd ~0.25
//   above the drag crisis (Goff & Carré 2009).
// - basketball: size 7, 567-650 g, circumference 74.9-78 cm (FIBA Official Basketball Rules);
//   Cd ~0.5. Bounce from 1.8 m to 1.2-1.4 m on the floor (FIBA) -> e ~0.8.
import * as THREE from 'three';

export const RHO = 1.2; // kg/m^3, air near Lahore in winter (guess within the usual 1.18-1.25)
export const G = 9.81;

export const BALLS = {
  cricket: { m: 0.16, r: 0.036, cd: 0.45 },
  football: { m: 0.43, r: 0.11, cd: 0.25 },
  basketball: { m: 0.6, r: 0.12, cd: 0.5 },
};

/**
 * A ball in flight. pos/vel in metres (any frame with y up), spin as an angular velocity vector
 * (rad/s). swing: a constant side-force direction (unit vector, set by the seam) and strength 0..1.
 */
export class Ball {
  constructor(kind = 'cricket') {
    const b = BALLS[kind];
    this.kind = kind;
    this.m = b.m;
    this.r = b.r;
    this.area = Math.PI * b.r * b.r;
    // per-mass coefficients
    this.kDrag = (0.5 * RHO * b.cd * this.area) / b.m;
    this.kMagnus = (0.5 * RHO * this.area * b.r) / b.m; // times (spin x vel) times CL'
    this.kSwing = (0.5 * RHO * this.area) / b.m; // times Cs v^2
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.spin = new THREE.Vector3();
    this.swingDir = new THREE.Vector3();
    this.swing = 0; // side force coefficient Cs (0..0.3)
    this.magnus = 1;
    this.t = 0;
  }

  /** Acceleration into out (no allocation). */
  accel(out) {
    const v = this.vel, s = this.spin;
    const sp = v.length();
    // drag
    out.copy(v).multiplyScalar(-this.kDrag * sp);
    out.y -= G;
    // Magnus: spin x velocity
    if (this.magnus) {
      const cx = s.y * v.z - s.z * v.y, cy = s.z * v.x - s.x * v.z, cz = s.x * v.y - s.y * v.x;
      const k = this.kMagnus * this.magnus;
      out.x += cx * k; out.y += cy * k; out.z += cz * k;
    }
    // seam swing: strongest at 28-34 m/s, gone above ~38 m/s and weak when slow
    if (this.swing) {
      const f = sp < 20 ? sp / 20 : sp < 34 ? 1 : Math.max(0, 1 - (sp - 34) / 6);
      const a = this.kSwing * this.swing * sp * sp * f;
      out.addScaledVector(this.swingDir, a);
    }
    return out;
  }

  /** Semi-implicit Euler at the given step. */
  step(h) {
    this.accel(_a);
    this.vel.addScaledVector(_a, h);
    this.pos.addScaledVector(this.vel, h);
    this.t += h;
    // spin decays slowly in the air
    this.spin.multiplyScalar(1 - 0.02 * h);
  }

  /**
   * Bounce off a horizontal surface at height y0. e: vertical restitution, mu: friction coefficient.
   * Friction acts at the contact point (velocity plus spin), up to the impulse that would make the
   * ball roll (solid sphere: 2/7 of the slip), so a spinning ball grips and turns.
   * Returns the speed of the contact point before the bounce (for sound and wear).
   */
  bounce(y0, e, mu, grip = 1) {
    const v = this.vel, s = this.spin, r = this.r;
    this.pos.y = y0 + r;
    const vn = -v.y;
    if (vn <= 0) return 0;
    v.y = vn * e;
    // contact point velocity: v + spin x (0, -r, 0)
    const cx = v.x + s.z * r, cz = v.z - s.x * r;
    const slip = Math.hypot(cx, cz);
    if (slip > 1e-4) {
      const jn = (1 + e) * vn; // normal impulse per mass
      const dv = Math.min(mu * jn * grip, (2 / 7) * slip);
      const ux = cx / slip, uz = cz / slip;
      v.x -= ux * dv;
      v.z -= uz * dv;
      // spin change from the same impulse (I = 2/5 m r^2): dw = (0,-r,0) x (-u dv) / (2/5 r^2)
      const k = (dv * 5) / (2 * r);
      s.x += uz * k;
      s.z -= ux * k;
    }
    return vn;
  }
}

const _a = new THREE.Vector3();

/** Point-in-polygon for a flat [x, z, ...] ring. */
export function insideFlat(flat, x, z) {
  let inside = false;
  for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) {
    const xi = flat[i], zi = flat[i + 1], xj = flat[j], zj = flat[j + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
