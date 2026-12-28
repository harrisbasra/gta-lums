// Procedural cars at real dimensions, shaped after side, front and rear photos of each model.
//
// The body is lofted: rows of cross-sections from the front bumper (u = 0) to the rear (u = 1). Each
// section is an 18-point half curve (underbody, rocker, a side that bows out and rolls into the
// shoulder, then either the bonnet/boot deck or the glasshouse with tumblehome and a crowned roof),
// mirrored. Plan-view corners are real arcs, arches are cut round the tyres and flared where the car
// has flares. Glass panes and the driver's door are cut from the same surface, so they line up and
// can crack, shatter, dent or swing open.
//
// Details are projected onto that surface from the front, back or side, the way a decal is applied:
// headlamps and tail lamps are their real outlines (traced from photos, in fractions of the car's
// half-width and height) wrapped over the nose and tail with a slight lens bulge; grilles likewise.
// Panel gaps, the black B-pillars, window seals, underbody and bumper intakes are painted into a
// per-style detail texture (colour multiplier + clear coat / roughness / metalness) mapped by the
// surface parameters (u along the car, j around the section), so they cost nothing to draw.
//
// Draw calls for a car close up: body (+ mirrors, handles, caps), inner shell, trim (one atlas
// material: grilles, seals, interior, wipers, arch liners ...), door, each glass pane, 2 bumpers (+ the
// plates riding on them), head lamps, tail lamps, steering wheel, 4 wheels. Far away (see lod())
// a parked car is two draw calls.
//
// Vehicle-local frame: x right, y up, z back (forward is -z), ground at y = 0, origin midway between
// the axles. Pakistan drives on the left, so cars are right-hand drive: the driver sits at +x.
import * as THREE from 'three';
import { HAS_DOM, mats, paintMaterial, lampMaterial, plateMaterial, wheelObject, WHEELS, inCell, mergeParts, roundedBox, lampRect, patRect, cellUV, lampChannel, LAMP_CH } from './look.js';

const lerp = THREE.MathUtils.lerp;
const clamp = THREE.MathUtils.clamp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Piecewise interpolation over [[u, v], ...], smoothed (monotone cubic-ish) between knots. */
function interp(knots, u, smoothK = true) {
  if (u <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) {
    if (u <= knots[i][0]) {
      const [a, va] = knots[i - 1], [b, vb] = knots[i];
      let t = (u - a) / (b - a || 1);
      if (smoothK) {
        // blend linear with smoothstep so knots round off a little (no visible kinks in the roof line)
        const s = t * t * (3 - 2 * t);
        t = lerp(t, s, 0.35);
      }
      return va + (vb - va) * t;
    }
  }
  return knots[knots.length - 1][1];
}

// ------------------------------------------------------------------------------------- styles
// Side profiles: u runs 0 (front bumper) to 1 (rear bumper); heights are fractions of overall height.
// a0 windscreen base, a1 windscreen top, b B-pillar, c1 rear-glass top, c0 rear-glass base, pillars:
// window dividers, doors: [front edge, rear edge] of each door, corner: plan radii front/rear (m),
// bow: how far the side bows out below the shoulder (m), sh: shoulder inset (m), tumble: glasshouse
// lean-in, crown: roof crown (m), flare: wheel-arch flare (m). Lamp and grille outlines are
// [x / half-width, y / height] seen from the front (or back), right side; drawn from photos of the
// cars scaled to the published width and height.
const STYLES = {
  // Suzuki Mehran: upright 1980s box. Flat bonnet, rectangular lamps either side of a black slatted
  // grille, black bumpers, small rectangular stacked tail lamps, black steel wheels with small caps.
  mehran: {
    top: [[0, 0.36], [0.004, 0.42], [0.01, 0.48], [0.02, 0.505], [0.05, 0.52], [0.15, 0.535], [0.25, 0.56], [0.385, 0.975], [0.42, 1], [0.83, 0.996], [0.86, 0.975], [0.935, 0.66], [0.97, 0.64], [0.99, 0.58], [1, 0.44]],
    belt: [[0, 0.47], [0.25, 0.535], [0.27, 0.6], [1, 0.62]],
    a0: 0.26, a1: 0.385, b: 0.585, c1: 0.865, c0: 0.93, pillars: [0.585], s1: 0.905,
    doors: [[0.265, 0.575], [0.595, 0.73]], hatch: 0.935, hoodEnd: 0.25,
    corner: [0.12, 0.1], bow: 0.012, sh: 0.025, tumble: 0.08, crown: 0.03, flare: 0, deckCrown: 0.025,
    bumper: { f: [0.19, 0.31], r: [0.19, 0.31], black: true, wrapF: 0.06, wrapR: 0.06 },
    head: { tex: 'mehranH', shape: [[0.47, 0.395], [0.88, 0.395], [0.88, 0.475], [0.47, 0.475]] },
    grille: { pat: 'slats', shape: [[0, 0.4], [0.43, 0.4], [0.43, 0.47], [0, 0.47]] },
    tail: { tex: 'mehranT', shape: [[0.76, 0.40], [0.95, 0.40], [0.95, 0.57], [0.76, 0.57]] },
    indF: [[0.6, 0.345], [0.75, 0.345], [0.75, 0.375], [0.6, 0.375]],
    indR: [[0.765, 0.435], [0.945, 0.435], [0.945, 0.475], [0.765, 0.475]], rev: [[0.765, 0.405], [0.945, 0.405], [0.945, 0.433], [0.765, 0.433]],
    plateF: 0.25, plateR: 0.45, wheel: 'steel', handles: 'black', mirrors: 'black', seals: 'black', blackPillar: false, wipers: 2,
  },
  // Suzuki Alto (8th gen HA36, Pak Suzuki 2019-): a small five-door hatch, not a box. Short sloping
  // bonnet, windscreen steeper than a sedan's, roof that falls away behind the rear doors into a raked
  // hatch, a thick body-coloured C-pillar with no quarter glass, belt rising towards the back, black
  // mirrors and handles on the VXR, big swept lamps, wide black lower grille, vertical tail lamps.
  // Traced from Pak Suzuki brochure side/front/rear views scaled to 3395 x 1475 mm.
  alto: {
    top: [[0, 0.37], [0.005, 0.43], [0.012, 0.49], [0.025, 0.535], [0.06, 0.565], [0.14, 0.595], [0.255, 0.635], [0.43, 0.975], [0.48, 1], [0.62, 0.995], [0.76, 0.975], [0.84, 0.935], [0.9, 0.86], [0.95, 0.755], [0.975, 0.70], [0.99, 0.62], [1, 0.46]],
    belt: [[0, 0.48], [0.255, 0.62], [0.28, 0.635], [0.76, 0.665], [0.9, 0.675], [1, 0.65]],
    a0: 0.26, a1: 0.43, b: 0.605, c1: 0.84, c0: 0.955, pillars: [0.605], s1: 0.775,
    doors: [[0.265, 0.598], [0.612, 0.78]], hatch: 0.95, hoodEnd: 0.255,
    corner: [0.22, 0.12], bow: 0.018, sh: 0.03, tumble: 0.12, crown: 0.03, flare: 0.006, deckCrown: 0.035,
    bumper: { f: [0.13, 0.43], r: [0.14, 0.42], wrapF: 0.09, wrapR: 0.07, intakeF: [[0, 0.18], [0.5, 0.18], [0.56, 0.33], [0, 0.33]] },
    head: { tex: 'altoH', shape: [[0.42, 0.455], [0.72, 0.45], [0.94, 0.47], [0.985, 0.52], [0.97, 0.585], [0.86, 0.575], [0.62, 0.535], [0.44, 0.505]] },
    grille: { pat: 'mesh', shape: [[0, 0.475], [0.4, 0.468], [0.41, 0.5], [0, 0.505]] },
    tail: { tex: 'altoT', shape: [[0.8, 0.5], [0.98, 0.5], [0.985, 0.72], [0.9, 0.79], [0.8, 0.79]] },
    indF: [[0.45, 0.476], [0.57, 0.474], [0.57, 0.51], [0.45, 0.505]],
    indR: [[0.82, 0.622], [0.965, 0.622], [0.965, 0.668], [0.82, 0.668]], rev: [[0.82, 0.575], [0.965, 0.575], [0.965, 0.61], [0.82, 0.61]],
    plateF: 0.36, plateR: 0.52, wheel: 'cover', handles: 'black', mirrors: 'black', seals: 'black', blackPillar: true, wipers: 2,
  },
  // Toyota Corolla E210 sedan: low swept nose, slim lamps with an LED line, narrow upper grille,
  // big trapezoid lower grille, coupe-like roof, short boot with a lip, slim wrap-round tail lamps.
  sedan: {
    // E210: the roof peaks over the front seats and runs down a long raked rear screen to a short,
    // high boot (deck ~0.7 m) with a lip; boot top ~0.72 H, falling at the very end (Toyota side view)
    top: [[0, 0.39], [0.005, 0.44], [0.012, 0.49], [0.025, 0.525], [0.06, 0.555], [0.15, 0.585], [0.295, 0.645], [0.47, 0.97], [0.52, 1], [0.6, 0.993], [0.68, 0.95], [0.76, 0.84], [0.835, 0.735], [0.87, 0.725], [0.94, 0.718], [0.975, 0.712], [0.99, 0.67], [1, 0.5]],
    belt: [[0, 0.5], [0.295, 0.635], [0.8, 0.71], [1, 0.70]],
    a0: 0.3, a1: 0.47, b: 0.555, c1: 0.665, c0: 0.835, pillars: [0.555], s1: 0.73,
    doors: [[0.305, 0.548], [0.562, 0.72]], boot: 0.85, hoodEnd: 0.29,
    corner: [0.42, 0.32], bow: 0.03, sh: 0.04, tumble: 0.17, crown: 0.045, flare: 0.012, deckCrown: 0.04,
    bumper: { f: [0.1, 0.44], r: [0.12, 0.47], wrapF: 0.13, wrapR: 0.11, intakeF: [[0, 0.16], [0.52, 0.16], [0.62, 0.37], [0, 0.37]], pat: 'honey', lipF: true, lowerR: true },
    head: { tex: 'sedanH', shape: [[0.34, 0.455], [0.62, 0.44], [0.86, 0.445], [0.97, 0.47], [0.995, 0.505], [0.9, 0.525], [0.62, 0.508], [0.36, 0.49]] },
    grille: { pat: 'honey', shape: [[0, 0.448], [0.33, 0.455], [0.345, 0.488], [0, 0.49]] },
    tail: { tex: 'sedanT', shape: [[0.4, 0.6], [0.8, 0.59], [0.975, 0.585], [0.99, 0.64], [0.85, 0.685], [0.42, 0.68]] },
    indF: [[0.875, 0.458], [0.94, 0.47], [0.945, 0.494], [0.875, 0.498]],
    indR: [[0.45, 0.6], [0.6, 0.598], [0.6, 0.635], [0.45, 0.637]], rev: [[0.62, 0.597], [0.78, 0.594], [0.78, 0.628], [0.62, 0.631]],
    plateF: 0.3, plateR: 0.5, wheel: 'corolla', handles: 'body', mirrors: 'body', seals: 'black', blackPillar: true, chromeBelt: false, wipers: 2, fins: true,
  },
  // Honda Civic (11th gen, FE): long flat bonnet, slim horizontal lamps joined by a black mesh grille,
  // wide lower intake, long fastback roof into a short deck, C-shaped tail lamps.
  fastback: {
    // FE: fastback roof, the rear screen running almost to the end, a short deck with a ducktail lip
    top: [[0, 0.39], [0.005, 0.44], [0.012, 0.485], [0.025, 0.515], [0.07, 0.545], [0.18, 0.585], [0.31, 0.64], [0.5, 0.972], [0.56, 1], [0.63, 0.99], [0.71, 0.93], [0.8, 0.82], [0.885, 0.725], [0.94, 0.715], [0.975, 0.718], [0.99, 0.675], [1, 0.5]],
    belt: [[0, 0.5], [0.31, 0.63], [0.86, 0.70], [1, 0.70]],
    a0: 0.31, a1: 0.5, b: 0.575, c1: 0.645, c0: 0.885, pillars: [0.575], s1: 0.745,
    doors: [[0.315, 0.568], [0.582, 0.73]], boot: 0.895, hoodEnd: 0.305,
    corner: [0.4, 0.3], bow: 0.025, sh: 0.04, tumble: 0.18, crown: 0.04, flare: 0.01, deckCrown: 0.035,
    bumper: { f: [0.1, 0.43], r: [0.12, 0.47], wrapF: 0.13, wrapR: 0.11, intakeF: [[0, 0.14], [0.66, 0.14], [0.72, 0.29], [0, 0.29]], pat: 'mesh', lipF: true, lowerR: true },
    head: { tex: 'civicH', shape: [[0.4, 0.462], [0.88, 0.457], [0.975, 0.47], [0.99, 0.505], [0.9, 0.515], [0.42, 0.5]] },
    grille: { pat: 'mesh', shape: [[0, 0.405], [0.36, 0.405], [0.4, 0.465], [0.405, 0.495], [0, 0.495]] },
    tail: { tex: 'civicT', shape: [[0.38, 0.655], [0.8, 0.645], [0.99, 0.64], [0.995, 0.685], [0.6, 0.695], [0.4, 0.69]] },
    indF: [[0.89, 0.465], [0.96, 0.472], [0.965, 0.497], [0.89, 0.502]],
    indR: [[0.42, 0.66], [0.58, 0.657], [0.58, 0.685], [0.42, 0.688]], rev: [[0.6, 0.656], [0.75, 0.653], [0.75, 0.68], [0.6, 0.684]],
    plateF: 0.3, plateR: 0.5, wheel: 'civic', handles: 'body', mirrors: 'body', seals: 'black', blackPillar: true, wipers: 2, fins: true,
  },
  // Civic Type R (FL5): the hatchback body, wide flared arches, big honeycomb mouth, black splitter,
  // side skirts and diffuser, rear wing, black 19-inch ten-spokes with red calipers.
  typer: {
    top: [[0, 0.38], [0.005, 0.43], [0.012, 0.475], [0.025, 0.505], [0.07, 0.54], [0.18, 0.58], [0.31, 0.64], [0.5, 0.972], [0.56, 1], [0.66, 0.985], [0.76, 0.9], [0.9, 0.735], [0.955, 0.71], [0.985, 0.675], [0.995, 0.62], [1, 0.48]],
    belt: [[0, 0.5], [0.31, 0.63], [0.86, 0.70], [1, 0.69]],
    a0: 0.31, a1: 0.5, b: 0.575, c1: 0.68, c0: 0.9, pillars: [0.575], s1: 0.745,
    doors: [[0.315, 0.568], [0.582, 0.712]], hatch: 0.905, hoodEnd: 0.305,
    corner: [0.38, 0.28], bow: 0.03, sh: 0.04, tumble: 0.2, crown: 0.04, flare: 0.04, deckCrown: 0.035,
    bumper: { f: [0.08, 0.43], r: [0.1, 0.47], wrapF: 0.13, wrapR: 0.11, intakeF: [[0, 0.16], [0.46, 0.16], [0.5, 0.36], [0, 0.36]], pat: 'grilleTR', sideF: [[0.66, 0.15], [0.88, 0.15], [0.86, 0.3], [0.7, 0.3]], lipF: true, lowerR: true, diffuser: true },
    head: { tex: 'civicH', shape: [[0.42, 0.462], [0.88, 0.457], [0.975, 0.47], [0.99, 0.505], [0.9, 0.515], [0.44, 0.5]] },
    grille: { pat: 'honey', shape: [[0, 0.44], [0.4, 0.445], [0.42, 0.49], [0, 0.49]] },
    tail: { tex: 'civicT', shape: [[0.42, 0.66], [0.8, 0.65], [0.99, 0.645], [0.995, 0.69], [0.6, 0.7], [0.44, 0.695]] },
    indF: [[0.89, 0.465], [0.96, 0.472], [0.965, 0.497], [0.89, 0.502]],
    indR: [[0.45, 0.665], [0.6, 0.662], [0.6, 0.69], [0.45, 0.693]], rev: [[0.62, 0.661], [0.76, 0.658], [0.76, 0.685], [0.62, 0.688]],
    plateF: 0.3, plateR: 0.52, wheel: 'typer', handles: 'body', mirrors: 'black', seals: 'black', blackPillar: true, wipers: 2, wing: true, skirts: true, exhaust: 'triple', fins: true,
  },
  // Toyota Hilux Revo double cab: tall blunt nose, huge chrome-barred grille between swept lamps,
  // cab with a vertical back, open load bed, tall vertical tail lamps at the bed corners, side step.
  pickup: {
    top: [[0, 0.44], [0.005, 0.5], [0.012, 0.56], [0.025, 0.6], [0.07, 0.615], [0.15, 0.63], [0.26, 0.655], [0.37, 0.975], [0.4, 1], [0.612, 1], [0.622, 0.985], [0.63, 0.72], [0.64, 0.68], [0.982, 0.665], [0.992, 0.655], [1, 0.6]],
    belt: [[0, 0.55], [0.26, 0.645], [0.64, 0.66], [1, 0.655]],
    a0: 0.265, a1: 0.37, b: 0.5, c1: 0.62, c0: 0.632, pillars: [0.5], s1: 0.608, bed: [0.645, 0.98],
    doors: [[0.27, 0.493], [0.507, 0.61]], hoodEnd: 0.26, tailgate: 0.98,
    corner: [0.26, 0.08], bow: 0.03, sh: 0.035, tumble: 0.12, crown: 0.04, flare: 0.035, deckCrown: 0.04,
    bumper: { f: [0.12, 0.42], r: [0.17, 0.33], wrapF: 0.1, wrapR: 0.04, intakeF: [[0, 0.17], [0.42, 0.17], [0.5, 0.3], [0, 0.3]], pat: 'mesh', fogF: [[0.66, 0.22], [0.86, 0.22], [0.86, 0.3], [0.66, 0.3]], black: false, rearStep: true },
    head: { tex: 'hiluxH', shape: [[0.55, 0.55], [0.8, 0.545], [0.96, 0.56], [0.99, 0.595], [0.94, 0.615], [0.72, 0.6], [0.56, 0.595]] },
    grille: { pat: 'bars', shape: [[0, 0.38], [0.36, 0.38], [0.5, 0.48], [0.55, 0.6], [0, 0.61]] },
    tail: { tex: 'hiluxT', shape: [[0.8, 0.42], [0.955, 0.42], [0.955, 0.63], [0.8, 0.63]] },
    indF: [[0.76, 0.567], [0.8, 0.567], [0.8, 0.592], [0.76, 0.592]],
    indR: [[0.805, 0.5], [0.95, 0.5], [0.95, 0.535], [0.805, 0.535]], rev: [[0.805, 0.463], [0.95, 0.463], [0.95, 0.498], [0.805, 0.498]],
    plateF: 0.27, plateR: 0.27, wheel: 'hilux', handles: 'chrome', mirrors: 'chrome', seals: 'black', blackPillar: true, wipers: 2, steps: true, chromeBelt: true,
  },
  // Toyota Fortuner (AN160): high flat bonnet, chrome grille joining the slim swept lamps, roof rails,
  // a kinked chrome belt line rising at the D-pillar, rear quarter window, horizontal tail lamps.
  suv: {
    top: [[0, 0.44], [0.005, 0.5], [0.012, 0.555], [0.025, 0.595], [0.07, 0.615], [0.15, 0.635], [0.275, 0.665], [0.4, 0.975], [0.44, 1], [0.9, 0.996], [0.94, 0.975], [0.975, 0.82], [0.99, 0.7], [0.996, 0.62], [1, 0.5]],
    belt: [[0, 0.55], [0.275, 0.655], [0.7, 0.665], [0.78, 0.69], [1, 0.70]],
    a0: 0.28, a1: 0.4, b: 0.565, c1: 0.935, c0: 0.982, pillars: [0.565, 0.79], s1: 0.93,
    doors: [[0.285, 0.557], [0.573, 0.69]], hatch: 0.97, hoodEnd: 0.275,
    corner: [0.3, 0.2], bow: 0.03, sh: 0.035, tumble: 0.12, crown: 0.04, flare: 0.03, deckCrown: 0.04,
    bumper: { f: [0.12, 0.43], r: [0.13, 0.42], wrapF: 0.11, wrapR: 0.09, intakeF: [[0, 0.16], [0.48, 0.16], [0.55, 0.32], [0, 0.32]], pat: 'mesh', fogF: [[0.72, 0.2], [0.9, 0.2], [0.88, 0.3], [0.72, 0.3]], lowerR: true },
    head: { tex: 'suvH', shape: [[0.52, 0.548], [0.8, 0.54], [0.96, 0.555], [0.99, 0.59], [0.92, 0.61], [0.7, 0.6], [0.54, 0.592]] },
    grille: { pat: 'bars', shape: [[0, 0.44], [0.4, 0.44], [0.5, 0.5], [0.53, 0.6], [0, 0.605]] },
    tail: { tex: 'suvT', shape: [[0.5, 0.63], [0.88, 0.625], [0.99, 0.63], [0.99, 0.7], [0.9, 0.715], [0.52, 0.69]] },
    indF: [[0.9, 0.566], [0.97, 0.572], [0.975, 0.598], [0.9, 0.6]],
    indR: [[0.75, 0.66], [0.9, 0.66], [0.9, 0.69], [0.75, 0.69]], rev: [[0.57, 0.637], [0.72, 0.635], [0.72, 0.656], [0.57, 0.658]],
    plateF: 0.27, plateR: 0.5, wheel: 'suv', handles: 'chrome', mirrors: 'body', seals: 'black', blackPillar: true, wipers: 2, rails: true, steps: true, chromeBelt: true,
  },
  // Honda City (GM6, the Pakistani "6th gen" 2021-): a compact notchback with a tall cabin and a short
  // high boot, thick chrome brow over the grille joining the lamps, horizontal slats below, wrap-round
  // tail lamps with a chrome strip on the boot lid. Honda Atlas: 4440 x 1694 x 1477 mm.
  city: {
    top: [[0, 0.39], [0.005, 0.445], [0.012, 0.495], [0.025, 0.53], [0.06, 0.56], [0.15, 0.59], [0.29, 0.645], [0.46, 0.97], [0.51, 1], [0.63, 0.99], [0.71, 0.93], [0.79, 0.79], [0.84, 0.74], [0.93, 0.73], [0.975, 0.722], [0.99, 0.67], [1, 0.5]],
    belt: [[0, 0.5], [0.29, 0.635], [0.8, 0.715], [1, 0.705]],
    a0: 0.295, a1: 0.46, b: 0.565, c1: 0.7, c0: 0.835, pillars: [0.565, 0.74], s1: 0.785,
    doors: [[0.3, 0.558], [0.572, 0.745]], boot: 0.845, hoodEnd: 0.285,
    corner: [0.36, 0.28], bow: 0.025, sh: 0.035, tumble: 0.15, crown: 0.04, flare: 0.008, deckCrown: 0.04,
    bumper: { f: [0.11, 0.44], r: [0.12, 0.47], wrapF: 0.12, wrapR: 0.1, intakeF: [[0, 0.17], [0.5, 0.17], [0.58, 0.33], [0, 0.33]], pat: 'mesh', fogF: [[0.7, 0.21], [0.86, 0.21], [0.86, 0.28], [0.7, 0.28]], lowerR: true },
    head: { tex: 'cityH', shape: [[0.4, 0.46], [0.66, 0.452], [0.9, 0.46], [0.985, 0.49], [0.98, 0.53], [0.86, 0.54], [0.6, 0.522], [0.42, 0.5]] },
    grille: { pat: 'slats', shape: [[0, 0.44], [0.38, 0.445], [0.4, 0.5], [0, 0.505]] },
    tail: { tex: 'cityT', shape: [[0.45, 0.6], [0.8, 0.592], [0.975, 0.59], [0.99, 0.65], [0.86, 0.69], [0.47, 0.684]] },
    indF: [[0.89, 0.468], [0.96, 0.48], [0.965, 0.507], [0.89, 0.512]],
    indR: [[0.5, 0.61], [0.64, 0.607], [0.64, 0.64], [0.5, 0.643]], rev: [[0.66, 0.606], [0.8, 0.602], [0.8, 0.632], [0.66, 0.636]],
    plateF: 0.3, plateR: 0.5, wheel: 'city', handles: 'body', mirrors: 'body', seals: 'black', blackPillar: true, wipers: 2, fins: true, chromeBelt: true,
  },
  // Suzuki Bolan (Carry ST308): one-box cab-over van. Flat upright front with two square sealed-beam
  // lamps and a small black grille, the windscreen starting just above the lamps, flat roof, vertical
  // back with a top-hinged tailgate, sliding side door, black bumpers, mirrors and handles, 10-inch
  // steel wheels. Pak Suzuki brochure: 3255 x 1395 x 1845 mm, wheelbase 1840 mm.
  van: {
    top: [[0, 0.2], [0.004, 0.3], [0.01, 0.4], [0.02, 0.5], [0.03, 0.54], [0.05, 0.56], [0.2, 0.97], [0.24, 1], [0.97, 1], [0.985, 0.985], [0.995, 0.95], [1, 0.62]],
    belt: [[0, 0.5], [0.05, 0.56], [0.3, 0.57], [1, 0.58]],
    a0: 0.05, a1: 0.2, b: 0.34, c1: 0.975, c0: 0.995, pillars: [0.34, 0.66], s1: 0.93, s0: 0.11, seatU: 0.2,
    doors: [[0.08, 0.33], [0.36, 0.62]], hatch: 0.99, hoodEnd: 0.03,
    corner: [0.12, 0.08], bow: 0.012, sh: 0.02, tumble: 0.06, crown: 0.03, flare: 0, deckCrown: 0.02,
    bumper: { f: [0.12, 0.25], r: [0.12, 0.24], black: true, wrapF: 0.05, wrapR: 0.04 },
    head: { tex: 'vanH', shape: [[0.62, 0.36], [0.9, 0.36], [0.9, 0.46], [0.62, 0.46]] },
    grille: { pat: 'slats', shape: [[0, 0.37], [0.56, 0.37], [0.56, 0.45], [0, 0.45]] },
    tail: { tex: 'vanT', shape: [[0.8, 0.28], [0.95, 0.28], [0.95, 0.5], [0.8, 0.5]] },
    indF: [[0.62, 0.3], [0.9, 0.3], [0.9, 0.34], [0.62, 0.34]],
    indR: [[0.805, 0.345], [0.945, 0.345], [0.945, 0.39], [0.805, 0.39]], rev: [[0.805, 0.285], [0.945, 0.285], [0.945, 0.335], [0.805, 0.335]],
    plateF: 0.18, plateR: 0.35, wheel: 'van', handles: 'black', mirrors: 'black', seals: 'black', blackPillar: true, wipers: 2, rubberSill: true,
  },
  // Toyota Hiace (H200 commuter, high roof): semi-bonnet nose, tall raked screen, high flat roof, a long
  // run of side windows, vertical back, big swept lamps, chrome-barred grille, steel wheels with caps.
  // Toyota spec: 5380 x 1880 x 2285 mm, wheelbase 3110 mm.
  hiace: {
    top: [[0, 0.26], [0.005, 0.3], [0.012, 0.35], [0.025, 0.39], [0.06, 0.42], [0.1, 0.44], [0.13, 0.455], [0.25, 0.97], [0.28, 1], [0.975, 1], [0.99, 0.985], [0.997, 0.95], [1, 0.6]],
    belt: [[0, 0.36], [0.13, 0.445], [0.3, 0.46], [1, 0.47]],
    a0: 0.135, a1: 0.25, b: 0.3, c1: 0.98, c0: 0.996, pillars: [0.3, 0.47, 0.63, 0.8], s1: 0.96, s0: 0.16, seatU: 0.22,
    doors: [[0.14, 0.295], [0.31, 0.46]], hatch: 0.995, hoodEnd: 0.125,
    corner: [0.2, 0.08], bow: 0.015, sh: 0.025, tumble: 0.06, crown: 0.035, flare: 0.01, deckCrown: 0.03,
    bumper: { f: [0.1, 0.25], r: [0.1, 0.22], wrapF: 0.06, wrapR: 0.04, intakeF: [[0, 0.11], [0.6, 0.11], [0.64, 0.19], [0, 0.19]], pat: 'mesh' },
    head: { tex: 'hiaceH', shape: [[0.5, 0.32], [0.82, 0.32], [0.97, 0.34], [0.99, 0.38], [0.93, 0.41], [0.7, 0.4], [0.52, 0.37]] },
    grille: { pat: 'bars', shape: [[0, 0.27], [0.45, 0.27], [0.5, 0.36], [0, 0.37]] },
    tail: { tex: 'hiaceT', shape: [[0.84, 0.25], [0.97, 0.25], [0.97, 0.46], [0.84, 0.46]] },
    indF: [[0.9, 0.335], [0.97, 0.343], [0.985, 0.378], [0.92, 0.395]],
    indR: [[0.845, 0.33], [0.965, 0.33], [0.965, 0.37], [0.845, 0.37]], rev: [[0.845, 0.295], [0.965, 0.295], [0.965, 0.328], [0.845, 0.328]],
    plateF: 0.17, plateR: 0.3, wheel: 'hiace', handles: 'black', mirrors: 'black', seals: 'black', blackPillar: true, wipers: 2,
  },
  // Toyota Coaster (B50/B60), the LUMS bus: a flat front with a big two-piece screen, twin round lamps
  // in a black panel, long rows of side windows, rear window, entrance door on the kerb (left) side.
  // Toyota spec: 6990 x 2025 x 2620 mm (approx; Pakistani buses vary), wheelbase 3935 mm.
  coaster: {
    top: [[0, 0.2], [0.004, 0.28], [0.01, 0.33], [0.02, 0.36], [0.035, 0.38], [0.075, 0.93], [0.1, 0.985], [0.13, 1], [0.97, 1], [0.985, 0.985], [0.995, 0.95], [1, 0.6]],
    belt: [[0, 0.33], [0.035, 0.37], [0.2, 0.43], [1, 0.45]],
    a0: 0.04, a1: 0.085, b: 0.16, c1: 0.97, c0: 0.993, pillars: [0.16, 0.27, 0.38, 0.49, 0.6, 0.71, 0.82], s1: 0.95, s0: 0.09, seatU: 0.07,
    doors: [[0.07, 0.15], [0.17, 0.26]], hatch: 0.99, hoodEnd: 0.03,
    corner: [0.2, 0.15], bow: 0.012, sh: 0.025, tumble: 0.05, crown: 0.05, flare: 0, deckCrown: 0.03,
    bumper: { f: [0.08, 0.2], r: [0.08, 0.18], black: true, wrapF: 0.04, wrapR: 0.03 },
    head: { tex: 'coasterH', shape: [[0.55, 0.23], [0.93, 0.23], [0.93, 0.3], [0.55, 0.3]] },
    grille: { pat: 'slats', shape: [[0, 0.22], [0.5, 0.22], [0.5, 0.31], [0, 0.31]] },
    tail: { tex: 'coasterT', shape: [[0.62, 0.22], [0.95, 0.22], [0.95, 0.3], [0.62, 0.3]] },
    indF: [[0.55, 0.315], [0.75, 0.315], [0.75, 0.335], [0.55, 0.335]],
    indR: [[0.85, 0.225], [0.94, 0.225], [0.94, 0.295], [0.85, 0.295]], rev: [[0.62, 0.31], [0.8, 0.31], [0.8, 0.33], [0.62, 0.33]],
    plateF: 0.14, plateR: 0.36, wheel: 'coaster', handles: 'black', mirrors: 'black', seals: 'black', blackPillar: true, wipers: 2, busMirrors: true,
  },
};

/** The style table entry for a spec (the Type R borrows the Civic's but is its own). */
function styleOf(spec) {
  if (spec.look && STYLES[spec.look]) return { key: spec.look, st: STYLES[spec.look] };
  return { key: spec.style, st: STYLES[spec.style] || STYLES.sedan };
}

// ---------------------------------------------------------------------------- legacy hull
// The collision hull is exactly the one the handling was tuned with (a few stations of the old
// six-style loft), so changing the looks never changes how a car drives, rolls or flips.
const HULL_STYLES = {
  sedan: { top: [[0, 0.40], [0.02, 0.5], [0.06, 0.56], [0.12, 0.59], [0.29, 0.655], [0.46, 0.97], [0.52, 1], [0.66, 0.985], [0.80, 0.73], [0.86, 0.705], [0.96, 0.69], [0.99, 0.6], [1, 0.46]], belt: [[0, 0.55], [0.3, 0.64], [0.8, 0.70], [1, 0.69]], a0: 0.30, a1: 0.47, b: 0.555, c1: 0.67, c0: 0.80, tumble: 0.17 },
  fastback: { top: [[0, 0.40], [0.02, 0.5], [0.07, 0.55], [0.30, 0.63], [0.50, 0.975], [0.56, 1], [0.64, 0.985], [0.86, 0.715], [0.97, 0.70], [0.995, 0.6], [1, 0.46]], belt: [[0, 0.54], [0.3, 0.63], [0.86, 0.70], [1, 0.69]], a0: 0.31, a1: 0.50, b: 0.575, c1: 0.65, c0: 0.85, tumble: 0.18 },
  mehran: { top: [[0, 0.42], [0.02, 0.55], [0.05, 0.6], [0.2, 0.63], [0.26, 0.655], [0.38, 0.98], [0.42, 1], [0.80, 1], [0.84, 0.97], [0.90, 0.68], [0.98, 0.665], [1, 0.45]], belt: [[0, 0.57], [0.26, 0.62], [1, 0.64]], a0: 0.27, a1: 0.40, b: 0.6, c1: 0.82, c0: 0.89, tumble: 0.1 },
  alto: { top: [[0, 0.42], [0.02, 0.52], [0.08, 0.58], [0.2, 0.6], [0.24, 0.62], [0.40, 0.97], [0.45, 1], [0.88, 0.995], [0.95, 0.9], [0.985, 0.6], [1, 0.45]], belt: [[0, 0.52], [0.24, 0.6], [0.95, 0.64], [1, 0.62]], a0: 0.235, a1: 0.42, b: 0.62, c1: 0.9, c0: 0.97, tumble: 0.12 },
  suv: { top: [[0, 0.45], [0.02, 0.58], [0.06, 0.64], [0.24, 0.67], [0.27, 0.69], [0.40, 0.97], [0.44, 1], [0.92, 0.995], [0.97, 0.93], [0.995, 0.7], [1, 0.5]], belt: [[0, 0.58], [0.27, 0.66], [1, 0.68]], a0: 0.27, a1: 0.41, b: 0.58, c1: 0.93, c0: 0.985, tumble: 0.12 },
  pickup: { top: [[0, 0.45], [0.02, 0.58], [0.06, 0.63], [0.22, 0.66], [0.26, 0.68], [0.37, 0.97], [0.40, 1], [0.615, 1], [0.63, 0.97], [0.645, 0.67], [0.99, 0.66], [1, 0.5]], belt: [[0, 0.58], [0.26, 0.65], [1, 0.66]], a0: 0.255, a1: 0.38, b: 0.51, c1: 0.628, c0: 0.643, tumble: 0.1 },
};
function legacyHull(spec) {
  // styles added after the handling was tuned (vans, buses, the City) use their own visual profile
  const st = HULL_STYLES[spec.style] || STYLES[spec.style] || HULL_STYLES.sedan;
  const { length: L, width: W, height: H, wheelbase: WB, overhangF: oF, clearance: cl } = spec.dims;
  const zOf = (u) => u * L - oF - WB / 2;
  const RF = spec.tyres.rF, RRr = spec.tyres.rR;
  const arches = [[-WB / 2, RF + 0.045], [WB / 2, RRr + 0.045]];
  const radii = [RF, RRr];
  const top = (u) => interp(st.top, u, false) * H;
  const belt = (u) => Math.min(interp(st.belt, u, false) * H, top(u) - 0.015);
  const bottom = (u) => {
    let y = cl;
    const e = Math.min(u, 1 - u);
    if (e < 0.06) y += ((0.06 - e) / 0.06) * 0.14;
    arches.forEach(([zc, Ra], i) => { const dz = zOf(u) - zc; if (Math.abs(dz) < Ra) y = Math.max(y, radii[i] + Math.sqrt(Ra * Ra - dz * dz)); });
    return Math.min(y, belt(u) - 0.14);
  };
  const halfW = (u) => { const e = Math.min(u, 1 - u); let p = 1; if (e < 0.09) p -= 0.1 * ((0.09 - e) / 0.09) ** 2; return (W / 2) * p; };
  const section = (u) => {
    const yb = bottom(u), yB = belt(u), yt = top(u), hw = halfW(u);
    const gh = Math.max(0.015, yt - yB);
    const tum = st.tumble * clamp(gh / 0.35, 0, 1);
    const hwT = hw * (1 - tum) - 0.02 * clamp(gh / 0.1, 0, 1);
    const p = [[0, yb], [hw - 0.05, yb], [hw * 0.985, yb + 0.05]];
    for (let k = 1; k <= 4; k++) { const f = k / 4; p.push([hw * (1 - 0.02 * (1 - f)), lerp(yb + 0.05, yB, f)]); }
    p.push([hw - 0.012, yB + Math.min(0.02, gh * 0.25)]);
    for (const f of [0.15, 0.55, 0.92]) p.push([lerp(hw - 0.02, hwT, f), lerp(yB + 0.02, yt - Math.min(0.035, gh * 0.3), f)]);
    p.push([hwT * 0.97, yt - Math.min(0.012, gh * 0.1)]);
    p.push([hwT * 0.55, yt + 0.004]);
    p.push([0, yt + 0.008]);
    return p;
  };
  const hull = [];
  for (const u of [0.0, 0.03, 0.12, st.a0, st.a1, (st.a1 + st.c1) / 2, st.c1, st.c0, 0.9, 0.97, 1.0]) {
    const s = section(u), z = zOf(u), yb = Math.min(cl + 0.04 + (Math.min(u, 1 - u) < 0.04 ? 0.08 : 0), belt(u) - 0.1);
    for (const sg of [-1, 1]) {
      hull.push(sg * s[2][0], yb, z);
      hull.push(sg * s[6][0], s[6][1], z);
      hull.push(sg * s[11][0], s[11][1], z);
    }
  }
  return new Float32Array(hull);
}

// ------------------------------------------------------------------------------------ the loft
const JN = 17; // half-section points j = 0..17 (0 underbody centre, 17 roof centre)
const NC = 2 * JN; // ring: right j0..j17, left j16..j1
const ringJ = (c) => (c <= JN ? c : NC - c);
// texture space of the detail map: loft in v 0.15..1, bumpers in v 0..0.12, odd paint spots at v 0.135
const vOfJ = (j) => 0.15 + 0.85 * (j / JN);
const SPOT = { paint: [0.6, 0.135], black: [0.7, 0.135], gloss: [0.8, 0.135], grey: [0.9, 0.135] };

/** Geometry functions of one car: profiles, sections, surface sampling. */
function shapeOf(spec, st) {
  const d = spec.dims;
  const { length: L, width: W, height: H, wheelbase: WB, overhangF: oF, clearance: cl } = d;
  const zOf = (u) => u * L - oF - WB / 2;
  const uOf = (z) => (z + oF + WB / 2) / L;
  const RF = spec.tyres.rF, RRr = spec.tyres.rR;
  const gap = spec.style === 'mehran' ? 0.035 : spec.style === 'suv' || spec.style === 'pickup' ? 0.06 : 0.045;
  const arches = [[-WB / 2, RF + gap], [WB / 2, RRr + gap]];
  const radii = [RF, RRr];
  const dc = st.deckCrown ?? 0.04;
  const top = (u) => interp(st.top, u) * H;
  const belt = (u) => Math.min(interp(st.belt, u) * H, top(u) - dc);
  const bottom = (u) => {
    let y = cl;
    const em = Math.min(u, 1 - u) * L;
    if (em < 0.32) y += ((0.32 - em) / 0.32) ** 1.5 * 0.13; // bumper undercut / approach angle
    arches.forEach(([zc, Ra], i) => {
      const dz = zOf(u) - zc;
      if (Math.abs(dz) < Ra) y = Math.max(y, radii[i] + Math.sqrt(Ra * Ra - dz * dz));
    });
    return Math.min(y, belt(u) - 0.16);
  };
  const halfW = (u) => {
    const em = Math.min(u, 1 - u) * L;
    const rc = u < 0.5 ? st.corner[0] : st.corner[1];
    let hw = W / 2 - 0.004;
    if (em < rc) hw -= rc - Math.sqrt(Math.max(0, rc * rc - (rc - em) ** 2));
    return hw;
  };
  // wheel-arch flare: a bulge of the lower side round each arch
  const flareAt = (u, y) => {
    if (!st.flare) return 0;
    let f = 0;
    const z = zOf(u);
    arches.forEach(([zc, Ra]) => {
      const dz = Math.abs(z - zc) / (Ra + 0.16);
      if (dz < 1) f = Math.max(f, Math.cos(dz * Math.PI / 2) ** 2);
    });
    const yf = 1 - smooth(belt(u) - 0.25, belt(u) - 0.04, y);
    return st.flare * f * yf;
  };
  const section = (u) => {
    const yb = bottom(u), yB = belt(u), yt = top(u), hw = halfW(u);
    const gh = yt - yB;
    const gF = clamp((gh - 0.08) / 0.22, 0, 1); // 0 on the bonnet and boot, 1 in the cabin
    const bow = st.bow, sh = st.sh;
    const p = [];
    p.push([0, yb]);
    p.push([hw * 0.82, yb]);
    p.push([hw - 0.045, yb + 0.01]);
    const y3 = Math.min(yb + 0.05, yB - 0.12);
    p.push([hw - 0.014 + flareAt(u, y3) * 0.7, y3]);
    const ys = Math.max(y3 + 0.05, yB - 0.045);
    for (let k = 1; k <= 5; k++) {
      const f = k / 5;
      const y = lerp(y3, ys, f);
      const inset = f < 0.4 ? 0.014 * (1 - f / 0.4) ** 2 : bow * ((f - 0.4) / 0.6) ** 2;
      p.push([hw - inset + flareAt(u, y), y]);
    }
    p.push([hw - bow - sh * 0.3, yB - 0.012]);
    const x10 = hw - bow - sh;
    p.push([x10, yB]);
    const crownR = lerp(dc * 0.9, st.crown, gF);
    const yEdge = yt - crownR;
    const hwT = lerp(x10, x10 * (1 - st.tumble), gF);
    const rr = 0.02 + 0.05 * gF;
    const ax = x10 - 0.006 * gF, ay = yB + 0.004 + 0.004 * gF;
    const bx = hwT + 0.004 * gF, by = Math.max(ay + 0.002, yEdge - rr * 0.7 * gF);
    for (let k = 0; k < 4; k++) {
      const f = k / 3;
      p.push([lerp(ax, bx, f) + 0.014 * Math.sin(Math.PI * f) * gF, lerp(ay, by, f)]);
    }
    p.push([hwT - rr * 0.55, Math.max(by + 0.001, yEdge - rr * 0.08)]);
    p.push([hwT * 0.55, yt - crownR * 0.28]);
    p.push([0, yt]);
    return p;
  };
  /** x of the side at height y in row u (outer surface, right side). */
  const sideX = (u, y) => {
    const s = section(u);
    for (let j = 3; j < 10; j++) {
      const [x0, y0] = s[j], [x1, y1] = s[j + 1];
      if (y >= y0 && y <= y1) return lerp(x0, x1, (y - y0) / (y1 - y0 || 1));
    }
    return y < s[3][1] ? s[3][0] : s[10][0];
  };
  return { L, W, H, WB, oF, cl, zOf, uOf, RF, RRr, arches, radii, top, belt, bottom, halfW, section, sideX };
}

// --------------------------------------------------------------------------------- templates
// Everything that does not depend on the colour or the plate is built once per style and shared:
// geometry of the trim, lamps, bumpers and wheels, and the loft's vertex data (cloned per car, as
// each car dents on its own).
const TEMPLATES = new Map();

function buildTemplate(spec, key, st, security) {
  const S = shapeOf(spec, st);
  const { L, W, H, zOf, top, belt, halfW, section, sideX } = S;
  // rows: uniform, the cabin stations, dense round the ends (plan corners) and the arches
  const set = new Set();
  const N = 52;
  for (let i = 0; i < N; i++) set.add(+(i / (N - 1)).toFixed(5));
  for (const k of [st.a0, st.a1, st.b, st.c1, st.c0, ...(st.pillars || []), ...(st.bed || []), ...st.doors.flat()]) set.add(+k.toFixed(5));
  for (const p of st.pillars || []) for (const s of [-0.014, 0.014]) set.add(+(p + s).toFixed(5));
  for (const em of [0.002, 0.006, 0.012, 0.02, 0.03, 0.045, 0.065, 0.09, 0.12, 0.16, 0.21, 0.27, 0.34]) { set.add(+(em / L).toFixed(5)); set.add(+(1 - em / L).toFixed(5)); }
  for (const [zc, Ra] of S.arches) for (let s = -1; s <= 1.001; s += 0.125) set.add(+((zc + s * Ra + S.oF + S.WB / 2) / L).toFixed(5));
  const us = [...set].filter((u) => u >= 0 && u <= 1).sort((a, b) => a - b);
  const nr = us.length;
  const secs = us.map(section);

  // vertex buffers (JS arrays; the loft first, then appended parts with their own vertices)
  const P = [], UV = [];
  us.forEach((u, r) => {
    const s = secs[r], z = zOf(u);
    for (let c = 0; c < NC; c++) {
      const j = ringJ(c);
      const [x, y] = s[j];
      P.push(c <= JN ? x : -x, y, z);
      UV.push(u, vOfJ(j));
    }
  });
  const loftVerts = nr * NC;
  const stripJ = (c) => (c < JN ? c : NC - c - 1); // lower j of the strip from c to c+1
  const rightSide = (c) => c < JN;
  const pillars = st.pillars || [st.b];
  const s0 = st.s0 ?? st.a0 + (st.a1 - st.a0) * 0.42;
  const s1 = st.s1 ?? st.c0 - (st.c0 - st.c1) * 0.42;
  const glassOf = (um, c) => {
    const j = stripJ(c);
    if ((j === 15 || j === 16) && um > st.a0 + 0.006 && um < st.a1 - 0.004) return 'front';
    if ((j === 15 || j === 16) && um > st.c1 + 0.004 && um < st.c0 - 0.006) return 'rear';
    if (j >= 11 && j <= 13 && um > s0 && um < s1) {
      if (pillars.some((p) => Math.abs(um - p) < 0.014)) return null;
      const k = pillars.filter((p) => um > p).length;
      return (rightSide(c) ? 'R' : 'L') + (['f', 'r', 'q'][k] ?? `w${k}`);
    }
    return null;
  };
  const [doorU0, doorU1] = st.doors[0];
  const isDoor = (um, c) => rightSide(c) && stripJ(c) >= 3 && stripJ(c) <= 13 && um > doorU0 && um < doorU1;
  const inBed = (um, c) => st.bed && um > st.bed[0] && um < st.bed[1] && stripJ(c) >= 10;
  const bodyIdx = [], fullIdx = [], glassIdx = {}, doorQuads = [], innerIdx = [];
  // the inside of the shell only matters where you can see it: through the glass, and in the bed
  const inner0 = st.a0 - 0.03, inner1 = st.bed ? st.bed[1] + 0.01 : st.c0 + 0.03;
  for (let r = 0; r < nr - 1; r++) {
    const um = (us[r] + us[r + 1]) / 2;
    for (let c = 0; c < NC; c++) {
      const a = r * NC + c, b = r * NC + ((c + 1) % NC), a2 = (r + 1) * NC + c, b2 = (r + 1) * NC + ((c + 1) % NC);
      const tri = [a, b, b2, a, b2, a2];
      if (inBed(um, c)) continue;
      fullIdx.push(...tri);
      const g = glassOf(um, c);
      if (isDoor(um, c)) { doorQuads.push([a, b, b2, a2, g]); continue; }
      if (g) { (glassIdx[g] ||= []).push(...tri); continue; }
      bodyIdx.push(...tri);
      if (um > inner0 && um < inner1 && stripJ(c) >= 2) innerIdx.push(...tri);
    }
  }
  // end caps: a fan from the ring's centroid, own vertices (flat)
  const capIdx = [];
  for (const [r, front] of [[0, true], [nr - 1, false]]) {
    const base = P.length / 3;
    let cy = 0;
    for (let c = 0; c < NC; c++) cy += P[(r * NC + c) * 3 + 1];
    cy /= NC;
    const z = P[r * NC * 3 + 2];
    P.push(0, cy, z); UV.push(...SPOT.paint);
    for (let c = 0; c < NC; c++) { P.push(P[(r * NC + c) * 3], P[(r * NC + c) * 3 + 1], z); UV.push(...SPOT.paint); }
    for (let c = 0; c < NC; c++) {
      const p = base + 1 + c, q = base + 1 + ((c + 1) % NC);
      if (front) capIdx.push(base, q, p); else capIdx.push(base, p, q);
    }
  }
  fullIdx.push(...capIdx);
  bodyIdx.push(...capIdx);

  // ---- body-coloured extras: mirrors (the right one rides on the door), rear door handles
  const appendTo = (idx, geo, spot) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const base = P.length / 3, p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { P.push(p.getX(i), p.getY(i), p.getZ(i)); UV.push(...(spot || SPOT.paint)); }
    for (let i = 0; i < p.count; i++) { idx.push(base + i); fullIdx.push(base + i); }
  };
  const mirrorAt = (side) => {
    const u = st.a0 + 0.03, z = zOf(u), y = belt(u) + 0.075;
    const x = side * (halfW(u) - st.sh + 0.1);
    const cap = new THREE.SphereGeometry(0.1, 18, 12, 0, Math.PI * 2, 0, Math.PI);
    cap.scale(1.0, 0.55, 0.6);
    cap.translate(x, y, z + 0.02);
    return cap;
  };
  const mirrorBase = (side) => {
    const u = st.a0 + 0.03, z = zOf(u), y = belt(u) + 0.05;
    const x0 = halfW(u) - st.sh - st.bow, x1 = halfW(u) - st.sh + 0.07;
    const g = new THREE.BoxGeometry(x1 - x0, 0.035, 0.07);
    g.translate(side * (x0 + x1) / 2, y, z + 0.03);
    // the mirror glass on the back of the housing
    const gl = new THREE.CircleGeometry(0.075, 10);
    gl.scale(1.15, 0.6, 1);
    gl.translate(side * (halfW(u) - st.sh + 0.1), belt(u) + 0.075, z + 0.083);
    return [g, gl];
  };
  const handleGeo = (u, side) => {
    const y = belt(u) - 0.07;
    const g = roundedBox(0.02, 0.028, 0.15, 0.01);
    g.translate(side * (sideX(u, y) + 0.008), y, zOf(u));
    return g;
  };
  // mirror caps: body colour, or black plastic (Mehran, Alto VXR, vans, buses); chrome ones go in the trim
  const capSpot = st.mirrors === 'black' ? SPOT.gloss : SPOT.paint;
  if (st.mirrors !== 'chrome') appendTo(bodyIdx, mirrorAt(-1), capSpot);
  for (const g of mirrorBase(-1)) appendTo(bodyIdx, g, SPOT.gloss);
  const rearDoor = st.doors[1];
  if (st.handles !== 'chrome') {
    for (const s of [-1, 1]) if (rearDoor) appendTo(bodyIdx, handleGeo(rearDoor[1] - 0.035, s), st.handles === 'black' ? SPOT.black : SPOT.paint);
    appendTo(bodyIdx, handleGeo(doorU1 - 0.03, -1), st.handles === 'black' ? SPOT.black : SPOT.paint);
  }

  // ---- door: own vertices relative to the hinge at its front edge, plus the right mirror and handle
  const hingeZ = zOf(doorU0), hingeX = halfW(doorU0) - 0.01;
  const dv = [], duv = [], dg = [], dguv = [];
  for (const [a, b, b2, a2, g] of doorQuads) {
    for (const i of [a, b, b2, a, b2, a2]) {
      (g ? dg : dv).push(P[i * 3] - hingeX, P[i * 3 + 1], P[i * 3 + 2] - hingeZ);
      (g ? dguv : duv).push(UV[i * 2], UV[i * 2 + 1]);
    }
  }
  const addToDoor = (geo, spot) => {
    const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { dv.push(p.getX(i) - hingeX, p.getY(i), p.getZ(i) - hingeZ); duv.push(...(spot || SPOT.paint)); }
  };
  if (st.mirrors !== 'chrome') addToDoor(mirrorAt(1), capSpot);
  for (const g of mirrorBase(1)) addToDoor(g, SPOT.gloss);
  if (st.handles !== 'chrome') addToDoor(handleGeo(doorU1 - 0.03, 1), st.handles === 'black' ? SPOT.black : SPOT.paint);
  const doorGeo = new THREE.BufferGeometry();
  doorGeo.setAttribute('position', new THREE.Float32BufferAttribute(dv, 3));
  doorGeo.setAttribute('uv', new THREE.Float32BufferAttribute(duv, 2));
  doorGeo.computeVertexNormals();
  let doorGlassGeo = null;
  if (dg.length) {
    doorGlassGeo = new THREE.BufferGeometry();
    doorGlassGeo.setAttribute('position', new THREE.Float32BufferAttribute(dg, 3));
    doorGlassGeo.setAttribute('uv', new THREE.Float32BufferAttribute(dguv, 2));
    doorGlassGeo.computeVertexNormals();
  }

  // template normals (for the decal projection and as the per-car starting point)
  const tmpGeo = new THREE.BufferGeometry();
  tmpGeo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  tmpGeo.setIndex(fullIdx);
  tmpGeo.computeVertexNormals();
  const NRM = tmpGeo.attributes.normal.array;

  // ---- bumpers: a skin shrink-wrapped onto the nose / tail round the corners, tucked under at the
  // bottom; it is its own mesh (it can fall off), so it sits a few millimetres proud of the body
  const zFront = zOf(0), zRear = zOf(1);
  const bodyTris = buildTris(P, NRM, fullIdx, []);
  const bump = (front) => {
    const B = st.bumper;
    const wrapU = ((front ? B.wrapF : B.wrapR) ?? 0.1) + 0.06;
    const near = bodyTris.filter((T) => (front ? T[22] < zOf(wrapU) : T[23] > zOf(1 - wrapU)));
    const [f0, f1] = front ? B.f : B.r;
    const y0 = Math.max(S.cl + 0.04, f0 * H), y1 = f1 * H;
    const wrap = (front ? B.wrapF : B.wrapR) ?? 0.1;
    // plan polyline: right side from the wrap end round the corner, across, and back down the left
    const plan = [];
    const nS = 14;
    for (let i = 0; i <= nS; i++) {
      const t = 1 - i / nS;
      const u = front ? t * wrap : 1 - t * wrap;
      plan.push([halfW(u), zOf(u)]);
    }
    const hw0 = plan[plan.length - 1][0];
    const nF = 12;
    for (let i = 1; i < nF; i++) plan.push([hw0 * (1 - (2 * i) / nF), front ? zFront : zRear]);
    for (let i = nS; i >= 0; i--) plan.push([-plan[i][0], plan[i][1]]);
    // arc length for UVs
    const sl = [0];
    for (let i = 1; i < plan.length; i++) sl.push(sl[i - 1] + Math.hypot(plan[i][0] - plan[i - 1][0], plan[i][1] - plan[i - 1][1]));
    const total = sl[sl.length - 1];
    // vertical profile: [fraction of height, outset (m)], tucked under and rolled in at the top
    const prof = [[0, -0.05], [0.07, -0.014], [0.2, 0.0], [0.5, 0.006], [0.82, 0.004], [0.95, 0.0], [1, -0.008]];
    const pos = [], uv = [], idx = [];
    const cols = plan.length;
    for (let i = 0; i < cols; i++) {
      const prev = plan[Math.max(0, i - 1)], next = plan[Math.min(cols - 1, i + 1)];
      let nx = next[1] - prev[1], nz = -(next[0] - prev[0]);
      const nl = Math.hypot(nx, nz) || 1;
      nx /= nl; nz /= nl;
      if (front) { nx = -nx; nz = -nz; }
      if ((front && nz > 0) || (!front && nz < 0)) { nx = -nx; nz = -nz; }
      for (const [fy, out] of prof) {
        const y = lerp(y0, y1, fy);
        const h = rayHit(near, plan[i][0] + nx * 0.6, y, plan[i][1] + nz * 0.6, -nx, 0, -nz);
        if (h && Math.hypot(h.x - plan[i][0], h.z - plan[i][1]) < 0.4) pos.push(h.x + h.nx * 0.006 + nx * Math.min(0, out), y, h.z + h.nz * 0.006 + nz * Math.min(0, out));
        else pos.push(plan[i][0] + nx * (out + 0.006), y, plan[i][1] + nz * (out + 0.006));
        const s = sl[i] / total;
        uv.push((front ? 0.005 : 0.505) + 0.49 * s, 0.005 + 0.11 * fy);
      }
    }
    const np = prof.length;
    for (let i = 0; i < cols - 1; i++) for (let k = 0; k < np - 1; k++) {
      const a = i * np + k, b = (i + 1) * np + k;
      if (front) idx.push(a, a + 1, b, b, a + 1, b + 1); else idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // orient: normals should point away from the car centre
    const n = g.attributes.normal, mid = Math.floor(cols / 2) * np + 3;
    if ((front && n.getZ(mid) > 0) || (!front && n.getZ(mid) < 0)) {
      const ix = g.index.array;
      for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
      g.computeVertexNormals();
    }
    g.computeBoundingBox();
    const centre = g.boundingBox.getCenter(new THREE.Vector3());
    // map from front-view x to the bumper's texture u, for painting intakes
    const xToS = (x) => {
      const a = sl[nS], b = sl[nS + nF];
      return (lerp(a, b, (hw0 - x) / (2 * hw0))) / total;
    };
    return { geo: g, centre, y0, y1, xToS, front };
  };
  const bumpF = bump(true), bumpR = bump(false);

  // ---- projection of decals onto the body (and bumpers)
  const tris = buildTris(P, NRM, fullIdx, [bumpF.geo, bumpR.geo]);
  const project = (x, y, z, dx, dy, dz) => rayHit(tris, x, y, z, dx, dy, dz);
  /**
   * A decal from a front- or rear-view outline: triangulated, subdivided, each vertex dropped onto the
   * surface along the view axis and lifted off it along the surface normal (more in the middle: a lens).
   */
  const decal = (shape, view, uvRect, lift = 0.004, bulge = 0, mirror = true) => {
    const out = [];
    for (const side of Array.isArray(mirror) ? mirror : mirror ? [1, -1] : [1]) {
      const pts = shape.map(([xf, yf]) => new THREE.Vector2(side * xf * (W / 2), yf * H));
      if (side < 0) pts.reverse();
      const tri = THREE.ShapeUtils.triangulateShape(pts, []);
      let T = [];
      for (const [a, b, c] of tri) T.push([pts[a], pts[b], pts[c]]);
      T = subdivide(T, 0.035);
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
      const pos = [], nrm = [], uv = [];
      const z0 = view === 'front' ? zFront - 1 : zRear + 1, dz = view === 'front' ? 1 : -1;
      for (const t of T) {
        const hits = t.map((p) => project(p.x, p.y, z0, 0, 0, dz));
        // drop what would land on a surface seen edge-on (it would smear along the side)
        if (hits.some((h) => !h || Math.abs(h.nz) < 0.3)) continue;
        for (let k = 0; k < 3; k++) {
          const h = hits[k], p = t[k];
          let fu = (p.x - minX) / (maxX - minX || 1), fv = (p.y - minY) / (maxY - minY || 1);
          if (side < 0) fu = 1 - fu;
          const lens = lift + bulge * Math.sin(Math.PI * clamp(fu, 0, 1)) * Math.sin(Math.PI * clamp(fv, 0, 1));
          pos.push(h.x + h.nx * lens, h.y + h.ny * lens, h.z + h.nz * lens);
          nrm.push(h.nx, h.ny, h.nz);
          if (view === 'rear') fu = 1 - fu;
          uv.push(lerp(uvRect[0], uvRect[2], fu), lerp(uvRect[1], uvRect[3], fv));
        }
      }
      // keep the winding facing out
      for (let i = 0; i < pos.length; i += 9) {
        const ax = pos[i + 3] - pos[i], ay = pos[i + 4] - pos[i + 1], az = pos[i + 5] - pos[i + 2];
        const bx = pos[i + 6] - pos[i], by = pos[i + 7] - pos[i + 1], bz = pos[i + 8] - pos[i + 2];
        const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
        if (cx * nrm[i] + cy * nrm[i + 1] + cz * nrm[i + 2] < 0) {
          for (const arr of [pos, nrm]) for (let k = 0; k < 3; k++) { const tmp = arr[i + 3 + k]; arr[i + 3 + k] = arr[i + 6 + k]; arr[i + 6 + k] = tmp; }
          const o = (i / 9) * 6;
          for (let k = 0; k < 2; k++) { const tmp = uv[o + 2 + k]; uv[o + 2 + k] = uv[o + 4 + k]; uv[o + 4 + k] = tmp; }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      out.push(g);
    }
    return mergeParts(out);
  };
  const cellRect = (cell) => { const [u, v] = cellUV(cell); return [u, v, u, v]; };

  // lamps
  // every lamp is one mesh: head (channel 0, low beam + DRL), tail/brake (1), reverse (2), indicators
  // left (3) and right (4), each a decal; the small ones ride a few mm proud of the unit they sit in
  const headGeo = mergeParts([decal(st.head.shape, 'front', lampRect(st.head.tex), 0.004, 0.012), st.bumper.fogF ? decal(st.bumper.fogF, 'front', lampRect('fogH'), 0.016, 0.004) : null]);
  const tailGeo = decal(st.tail.shape, 'rear', lampRect(st.tail.tex), 0.004, 0.01);
  const lampParts = [lampChannel(headGeo.clone(), LAMP_CH.head), lampChannel(tailGeo.clone(), LAMP_CH.tail)];
  if (st.indF) for (const [sd, ch] of [[-1, LAMP_CH.left], [1, LAMP_CH.right]]) lampParts.push(lampChannel(decal(st.indF, 'front', lampRect('indA'), 0.014, 0.008, [sd]), ch));
  if (st.indR) for (const [sd, ch] of [[-1, LAMP_CH.left], [1, LAMP_CH.right]]) lampParts.push(lampChannel(decal(st.indR, 'rear', lampRect('indA'), 0.013, 0.006, [sd]), ch));
  if (st.rev) lampParts.push(lampChannel(decal(st.rev, 'rear', lampRect('revW'), 0.013, 0.006), LAMP_CH.reverse));
  const lampGeo = mergeParts(lampParts);

  // ---- trim: one mesh, one atlas material
  const T = [];
  T.push(decal(st.grille.shape, 'front', patRect(st.grille.pat), 0.003, 0.004));
  // side lamp lenses that wrap round the corner read as one lamp; add a thin dark bezel round the head lamps
  T.push(decal(outline(st.head.shape, 0.018), 'front', cellRect('gloss'), 0.002, 0));
  // wipers parked at the screen base
  if (st.wipers) {
    const u = st.a0 + 0.012, z = zOf(u) - 0.02, y = belt(u) + 0.02;
    for (const x of [-0.02, 0.5]) {
      const g = new THREE.BoxGeometry(0.56, 0.012, 0.02);
      g.rotateZ(0.06);
      g.translate(x - 0.25 + (W / 2 - 0.62) * 0.2, y + 0.01, z);
      T.push(inCell(g, 'black'));
    }
  }
  // window seals / chrome belt: a ribbon along the sill line, both sides
  const ribbon = (uA, uB, j, w, cell, out = 0.006) => {
    const parts = [];
    for (const side of [-1, 1]) {
      const pos = [];
      const n = 24;
      for (let i = 0; i < n; i++) {
        const ua = lerp(uA, uB, i / n), ub = lerp(uA, uB, (i + 1) / n);
        const pa = section(ua)[j], pb = section(ub)[j];
        const xa = side * (pa[0] + out), xb = side * (pb[0] + out);
        const za = zOf(ua), zb = zOf(ub);
        const q = [[xa, pa[1] - w / 2, za], [xb, pb[1] - w / 2, zb], [xb, pb[1] + w / 2, zb], [xa, pa[1] + w / 2, za]];
        const order = side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        for (const o of order) pos.push(...q[o]);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      parts.push(inCell(g, cell));
    }
    return parts;
  };
  T.push(...ribbon(s0 - 0.01, (st.s1 ?? s1) + 0.005, 10, 0.016, st.chromeBelt ? 'chrome' : 'gloss', 0.004));
  // door handles in chrome where the car has them
  if (st.handles === 'chrome') {
    for (const [, u1] of st.doors) for (const s of [-1, 1]) {
      const g = handleGeo(u1 - 0.035, s);
      T.push(inCell(g, 'chrome'));
    }
  }
  // arch liners: black half-drums in the wheel wells, so you never see into the body (near model only)
  const liners = [];
  for (const [zc, Ra] of S.arches) for (const s of [-1, 1]) {
    const g = new THREE.CylinderGeometry(Ra - 0.005, Ra - 0.005, 0.32, 16, 1, true, 0, Math.PI);
    g.rotateZ(Math.PI / 2); // axis along x, the half drum over the wheel
    g.translate(s * (W / 2 - 0.2), zc < 0 ? S.RF : S.RRr, zc);
    liners.push(inCell(g, 'black'));
  }
  // side steps (pickup, SUV)
  if (st.steps) {
    const u0 = st.doors[0][0] - 0.005, u1 = st.doors[1][1] + 0.01;
    for (const s of [-1, 1]) {
      const g = roundedBox(0.16, 0.04, zOf(u1) - zOf(u0), 0.03);
      g.translate(s * (W / 2 - 0.02), S.cl + 0.12, (zOf(u0) + zOf(u1)) / 2);
      T.push(inCell(g, 'grey'));
      const c = new THREE.BoxGeometry(0.012, 0.03, zOf(u1) - zOf(u0) - 0.04);
      c.translate(s * (W / 2 + 0.06), S.cl + 0.12, (zOf(u0) + zOf(u1)) / 2);
      T.push(inCell(c, 'chrome'));
    }
  }
  // side skirts (Type R)
  if (st.skirts) {
    const u0 = 0.29, u1 = 0.7;
    for (const s of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.05, 0.07, zOf(u1) - zOf(u0));
      g.translate(s * (W / 2 - 0.02), S.cl + 0.05, (zOf(u0) + zOf(u1)) / 2);
      T.push(inCell(g, 'gloss'));
    }
  }
  // roof rails (Fortuner)
  if (st.rails) {
    const u0 = st.a1 + 0.04, u1 = st.c1 - 0.01;
    for (const s of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= 10; i++) {
        const u = lerp(u0, u1, i / 10), sec = section(u);
        const h = i === 0 || i === 10 ? 0.005 : 0.05;
        pts.push(new THREE.Vector3(s * sec[15][0] * 0.94, sec[15][1] + h, zOf(u)));
      }
      T.push(inCell(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.016, 5), 'gunmetal'));
    }
  }
  // shark-fin aerial
  if (spec.style !== 'mehran') {
    const u = (st.c1 ?? 0.7) - 0.02;
    const g = new THREE.SphereGeometry(0.06, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(0.35, 0.8, 1.4);
    g.translate(0, top(u) - 0.004, zOf(u));
    T.push(inCell(g, 'gloss'));
  } else {
    const g = new THREE.CylinderGeometry(0.003, 0.003, 0.7, 3);
    g.rotateX(0.5);
    g.translate(-W / 2 + 0.1, belt(st.a0) + 0.3, zOf(st.a0) + 0.15);
    T.push(inCell(g, 'black'));
  }
  // Type R wing on stilts, splitter and diffuser
  if (st.wing) {
    const u = 0.975, y = top(0.95) + 0.1, z = zOf(u);
    const wing = roundedBox(W * 0.82, 0.025, 0.24, 0.03);
    wing.rotateX(0.08);
    wing.translate(0, y, z);
    T.push(inCell(wing, 'gloss'));
    for (const s of [-1, 1]) {
      const p = new THREE.BoxGeometry(0.02, 0.12, 0.1);
      p.translate(s * W * 0.3, y - 0.06, z);
      T.push(inCell(p, 'gloss'));
    }
  }
  // exhausts
  const exY = bumpR.y0 + 0.04;
  if (st.exhaust === 'triple') {
    for (const x of [-0.11, 0, 0.11]) T.push(inCell(new THREE.CylinderGeometry(x ? 0.04 : 0.032, x ? 0.04 : 0.032, 0.12, 12, 1, true).rotateX(Math.PI / 2).translate(x, exY + (x ? 0 : 0.012), zRear - 0.02), 'chrome'));
  } else T.push(inCell(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 10, 1, true).rotateX(Math.PI / 2).translate(-W * 0.3, S.cl + 0.06, zRear - 0.06), 'grey'));
  // pickup: bed floor, rail caps, bed liner walls, tailgate handle
  if (st.bed) {
    const za = zOf(st.bed[0]), zb = zOf(st.bed[1]);
    const yr = belt(0.8);
    const floorY = yr - 0.47;
    const f = new THREE.BoxGeometry(W - 0.16, 0.02, zb - za);
    f.translate(0, floorY, (za + zb) / 2);
    T.push(inCell(f, 'bedliner'));
    for (const s of [-1, 1]) {
      const c = roundedBox(0.07, 0.02, zb - za, 0.02);
      c.translate(s * (halfW(0.8) - st.bow - st.sh * 0.6), yr + 0.012, (za + zb) / 2);
      T.push(inCell(c, 'black'));
      const wall = new THREE.BoxGeometry(0.02, yr - floorY, zb - za);
      wall.translate(s * (halfW(0.8) - 0.09), (yr + floorY) / 2, (za + zb) / 2);
      T.push(inCell(wall, 'bedliner'));
      // wheel-arch hump inside the bed
      const hump = new THREE.BoxGeometry(0.25, 0.22, 0.85);
      hump.translate(s * (halfW(0.8) - 0.22), floorY + 0.11, S.arches[1][0]);
      T.push(inCell(hump, 'bedliner'));
    }
    const fw = new THREE.BoxGeometry(W - 0.16, yr - floorY, 0.02);
    fw.translate(0, (yr + floorY) / 2, za + 0.02);
    T.push(inCell(fw, 'bedliner'));
    const tg = new THREE.BoxGeometry(W - 0.16, yr - floorY, 0.02);
    tg.translate(0, (yr + floorY) / 2, zb - 0.02);
    T.push(inCell(tg, 'bedliner'));
    const hd = roundedBox(0.24, 0.05, 0.03, 0.012);
    hd.translate(0, yr - 0.08, zRear + 0.012);
    T.push(inCell(hd, 'chrome'));
  }
  // chrome mirror caps (Hilux) and the Coaster's big bus mirrors on stalks
  if (st.mirrors === 'chrome') for (const sd of [-1, 1]) { const g = mirrorAt(sd); T.push(inCell(g, 'chrome')); }
  if (st.busMirrors) {
    for (const sd of [-1, 1]) {
      const z0 = zOf(0) + 0.05, x0 = sd * (W / 2 - 0.05), y0 = belt(0.05) + 0.25;
      T.push(inCell(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(x0, y0, z0 + 0.3), new THREE.Vector3(x0 + sd * 0.25, y0 + 0.2, z0), new THREE.Vector3(x0 + sd * 0.3, y0 + 0.35, z0 - 0.15)]), 8, 0.015, 5), 'gloss'));
      T.push(inCell(roundedBox(0.2, 0.36, 0.06, 0.03).translate(x0 + sd * 0.3, y0 + 0.5, z0 - 0.18), 'gloss'));
    }
  }
  const nExt = T.length; // exterior trim ends here (the far LOD keeps only that)
  // ---- interior, seen through the glass: dashboard with instrument binnacle and centre stack, the
  // shell's own inside (dark headliner and door cards), seats with head restraints, centre console,
  // gear lever (stick for manuals, a gate for automatics/CVTs), rear-view mirror. Right-hand drive.
  const zSeatDef = zOf(st.b) + 0.05;
  const zDash = zOf(st.a0 + 0.02), zSeat = st.seatU != null ? zOf(st.seatU) : zSeatDef;
  const floor = S.cl + 0.18;
  const roofAt = (z) => top(S.uOf(z)) - st.crown - 0.07;
  const bus = spec.seats > 8;
  {
    // the inside of the shell, flipped to face inwards (never dented: it is only seen from inside)
    const ip = [];
    for (let i = 0; i < innerIdx.length; i += 3) for (const k of [0, 2, 1]) { const q = innerIdx[i + k] * 3; ip.push(P[q], P[q + 1], P[q + 2]); }
    const ig = new THREE.BufferGeometry();
    ig.setAttribute('position', new THREE.Float32BufferAttribute(ip, 3));
    ig.computeVertexNormals();
    T.push(inCell(ig, 'dash'));
    const zd0 = zOf(st.a0) + 0.1, zd1 = Math.min(zOf(st.a0 + 0.02) + 0.5, zSeat - 0.45);
    const dashTop = Math.min(belt(st.a0 + 0.03), top(S.uOf(zd0))) - 0.015;
    const dash = roundedBox(W * 0.86, 0.2, Math.max(0.2, zd1 - zd0), 0.06);
    dash.translate(0, dashTop - 0.1, (zd0 + zd1) / 2);
    T.push(inCell(dash, 'dash'));
    // instrument binnacle hood in front of the driver, centre stack with a screen
    const bin = roundedBox(0.34, 0.07, 0.16, 0.05);
    bin.translate(W * 0.22, dashTop + 0.03, zd1 - 0.1);
    T.push(inCell(bin, 'gloss'));
    const scr = new THREE.BoxGeometry(0.2, 0.12, 0.02);
    scr.rotateX(-0.25);
    scr.translate(0, dashTop - 0.06, zd1 + 0.01);
    T.push(inCell(scr, spec.style === 'mehran' || spec.style === 'van' ? 'grey' : 'glassLod'));
    for (const sd of [-1, 1]) { const vent = new THREE.BoxGeometry(0.08, 0.04, 0.01); vent.translate(sd * 0.07, dashTop - 0.02, zd1 + 0.012); T.push(inCell(vent, 'grey')); }
    // rear-view mirror on its stalk at the top of the windscreen
    const ym = top(st.a1) - 0.09, zm = zOf(st.a1) + 0.1;
    T.push(inCell(roundedBox(0.24, 0.06, 0.03, 0.02).translate(0, ym, zm), 'gloss'));
    T.push(inCell(new THREE.CylinderGeometry(0.008, 0.008, 0.07, 5).translate(0, ym + 0.05, zm - 0.02), 'gloss'));
    // front seats: cushion, raked back, head restraint
    for (const sd of [-1, 1]) {
      const cush = roundedBox(0.5, 0.12, 0.52, 0.05);
      cush.translate(sd * W * 0.22, floor + 0.24, zSeat);
      T.push(inCell(cush, 'fabric'));
      const yTop = Math.min(floor + 1.0, roofAt(zSeat + 0.38) - 0.1);
      const bh = yTop - 0.12 - (floor + 0.3);
      const back = roundedBox(0.5, bh, 0.12, 0.05);
      back.rotateX(-0.2);
      back.translate(sd * W * 0.22, floor + 0.3 + bh / 2, zSeat + 0.3);
      T.push(inCell(back, 'fabric'));
      const rest = roundedBox(0.26, 0.16, 0.09, 0.04);
      rest.translate(sd * W * 0.22, yTop - 0.04, zSeat + 0.38);
      T.push(inCell(rest, 'fabric'));
    }
    // centre console and gear lever between the seats
    if (!bus && spec.style !== 'van') {
      const con = roundedBox(0.18, 0.16, 0.6, 0.04);
      con.translate(0, floor + 0.18, zSeat - 0.15);
      T.push(inCell(con, 'dash'));
      const auto = spec.trans && spec.trans.type !== 'manual';
      const lever = new THREE.CylinderGeometry(0.008, 0.01, auto ? 0.1 : 0.2, 6);
      lever.rotateX(0.25);
      lever.translate(0, floor + 0.3 + (auto ? 0.05 : 0.1), zSeat - 0.35);
      T.push(inCell(lever, 'chrome'));
      T.push(inCell(new THREE.SphereGeometry(auto ? 0.03 : 0.025, 8, 6).scale(1, auto ? 1.4 : 1, 1).translate(0, floor + 0.3 + (auto ? 0.11 : 0.2), zSeat - 0.38), 'gloss'));
    } else {
      // cab-over vans and buses: the lever comes up through the floor beside the driver
      const lever = new THREE.CylinderGeometry(0.009, 0.012, 0.5, 6);
      lever.rotateX(-0.3);
      lever.translate(W * 0.02, floor + 0.25, zSeat - 0.2);
      T.push(inCell(lever, 'chrome'));
      T.push(inCell(new THREE.SphereGeometry(0.028, 8, 6).translate(W * 0.02, floor + 0.49, zSeat - 0.28), 'gloss'));
    }
    if (bus) {
      // rows of two-plus-one (Coaster) or bench rows (Hiace) back to the rear
      const zEnd = zOf(st.c1) - 0.35;
      const pitch = spec.style === 'coaster' ? 0.78 : 0.88;
      for (let z = zSeat + 0.85; z < zEnd; z += pitch) {
        const cols = spec.style === 'coaster' ? [[-W * 0.2, 0.78], [W * 0.29, 0.4]] : [[0, W * 0.78]];
        for (const [x, w] of cols) {
          T.push(inCell(roundedBox(w, 0.12, 0.45, 0.05).translate(x, floor + 0.26, z), 'fabric'));
          const yTop = Math.min(floor + 1.0, roofAt(z + 0.3) - 0.08);
          const bh = Math.max(0.3, yTop - (floor + 0.32));
          const bb = roundedBox(w, bh, 0.1, 0.04);
          bb.rotateX(-0.15);
          bb.translate(x, floor + 0.32 + bh / 2, z + 0.24);
          T.push(inCell(bb, 'fabric'));
        }
      }
    } else if (spec.seats >= 4) {
      const zLim = st.bed ? zOf(st.c1) - 0.06 : zOf(Math.min(st.c0, st.pillars?.[1] ?? st.c0));
      const zr = Math.min(zLim - 0.42, zSeat + 0.95);
      const b = roundedBox(W * 0.8, 0.14, 0.48, 0.05);
      b.translate(0, floor + 0.24, zr);
      T.push(inCell(b, 'fabric'));
      const yTop = Math.min(floor + 0.95, roofAt(zr + 0.3) - 0.06, st.bed ? 9 : top(S.uOf(zr + 0.36)) - 0.08);
      const bh = Math.max(0.2, yTop - (floor + 0.3));
      const bb = roundedBox(W * 0.8, bh, 0.12, 0.05);
      bb.rotateX(-0.2);
      bb.translate(0, floor + 0.3 + bh / 2, zr + 0.26);
      T.push(inCell(bb, 'fabric'));
      for (const sd of [-1, 1]) { const hr = roundedBox(0.24, 0.13, 0.08, 0.04); hr.translate(sd * W * 0.26, floor + 0.3 + bh + 0.02, zr + 0.3); T.push(inCell(hr, 'fabric')); }
    }
  }
  const trimGeo = mergeParts([...T, ...liners]);

  // ---- far LOD: one geometry, group 0 painted (coarse loft, door skin, bumpers), group 1 atlas
  // (glass as opaque dark glass, lamps as plain lit-looking cells, exterior trim, 10-sided wheels)
  const lodGeo = (() => {
    const keep = new Set([st.a0, st.a1, st.b, st.c1, st.c0, ...(st.pillars || []), ...(st.bed || []), ...st.doors.flat()].map((k) => +k.toFixed(5)));
    const ul = us.filter((u, i) => i % 4 === 0 || i === us.length - 1 || keep.has(u) || ((u < 0.03 || u > 0.97) && i % 2 === 0));
    const sl = ul.map(section);
    const lp = [], luv = [];
    ul.forEach((u, r) => {
      for (let c = 0; c < NC; c++) {
        const j = ringJ(c), [x, y] = sl[r][j];
        lp.push(c <= JN ? x : -x, y, zOf(u));
        luv.push(u, vOfJ(j));
      }
    });
    const pi = [], gi = [];
    for (let r = 0; r < ul.length - 1; r++) {
      const um = (ul[r] + ul[r + 1]) / 2;
      for (let c = 0; c < NC; c++) {
        if (inBed(um, c)) continue;
        const a = r * NC + c, b = r * NC + ((c + 1) % NC), a2 = (r + 1) * NC + c, b2 = (r + 1) * NC + ((c + 1) % NC);
        (glassOf(um, c) ? gi : pi).push(a, b, b2, a, b2, a2);
      }
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
    lg.setAttribute('uv', new THREE.Float32BufferAttribute(luv, 2));
    lg.setIndex([...pi, ...gi]);
    lg.computeVertexNormals();
    const nl = lg.toNonIndexed();
    const split = (from, count) => {
      const g = new THREE.BufferGeometry();
      for (const k of ['position', 'normal', 'uv']) {
        const a = nl.attributes[k];
        g.setAttribute(k, new THREE.BufferAttribute(a.array.slice(from * a.itemSize, (from + count) * a.itemSize), a.itemSize));
      }
      return g;
    };
    const paintPart = split(0, pi.length), glassPart = inCell(split(pi.length, gi.length), 'glassLod');
    // caps
    const caps = new THREE.BufferGeometry();
    const cp = [];
    for (const [r, front] of [[0, true], [ul.length - 1, false]]) {
      const ring = [];
      for (let c = 0; c < NC; c++) ring.push([lp[(r * NC + c) * 3], lp[(r * NC + c) * 3 + 1], lp[(r * NC + c) * 3 + 2]]);
      const cy = ring.reduce((acc, q) => acc + q[1], 0) / NC;
      for (let c = 0; c < NC; c++) {
        const q0 = ring[c], q1 = ring[(c + 1) % NC];
        if (front) cp.push(0, cy, q0[2], ...q1, ...q0); else cp.push(0, cy, q0[2], ...q0, ...q1);
      }
    }
    caps.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
    caps.computeVertexNormals();
    const capUV = new Float32Array((cp.length / 3) * 2);
    for (let i = 0; i < capUV.length; i += 2) { capUV[i] = SPOT.paint[0]; capUV[i + 1] = SPOT.paint[1]; }
    caps.setAttribute('uv', new THREE.BufferAttribute(capUV, 2));
    const wheelsLod = [];
    for (const [x, z, R] of [[-spec.dims.trackF / 2, -S.WB / 2, S.RF], [spec.dims.trackF / 2, -S.WB / 2, S.RF], [-spec.dims.trackR / 2, S.WB / 2, S.RRr], [spec.dims.trackR / 2, S.WB / 2, S.RRr]]) {
      const w = spec.tyres.width;
      const ty = new THREE.CylinderGeometry(R, R, w, 10, 1, true).rotateZ(Math.PI / 2).translate(x, R, z);
      wheelsLod.push(inCell(ty, 'rubber'));
      const rim = new THREE.CircleGeometry(R * 0.66, 10).rotateY(Math.sign(x) * Math.PI / 2).translate(x + Math.sign(x) * w * 0.45, R, z);
      wheelsLod.push(inCell(rim, st.wheel === 'steel' ? 'steel' : st.wheel === 'typer' ? 'blackAlloy' : 'alloy'));
    }
    const paintAll = mergeParts([paintPart, caps, bumpF.geo]);
    const rear = mergeParts([bumpR.geo]);
    const atlasAll = mergeParts([glassPart, inCell(headGeo.clone(), 'headLod'), inCell(tailGeo.clone(), 'tailLod'), ...T.slice(0, nExt).map((g) => g.clone()), ...wheelsLod]);
    const g = mergeParts([mergeParts([paintAll, rear]), atlasAll], true);
    g.computeBoundingSphere();
    return g;
  })();

  // ---- detail texture (panel gaps, black pillars and seals, underbody, bumper intakes)
  const detail = HAS_DOM ? detailTextures(spec, st, S, { us, secs, s0, s1, bumpF, bumpR, security, key }) : null;

  // plates
  const plateF = plateSpot(project, 0, st.plateF * H, zFront - 1, 1);
  const plateR = plateSpot(project, 0, st.plateR * H, zRear + 1, -1);

  return {
    S, us, nr, P: new Float32Array(P), UV: new Float32Array(UV), NRM: new Float32Array(NRM), loftVerts,
    bodyIdx, fullIdx, glassIdx, innerIdx, lodGeo, doorGeo, doorGlassGeo, hingeX, hingeZ, doorU0, doorU1,
    bumpF, bumpR, headGeo, tailGeo, lampGeo, trimGeo, detail, plateF, plateR, livery: detail?.livery || null,
    zDash, zSeat, floor, zFront, zRear,
  };
}

/** A thin ring just outside an outline (lamp bezel). */
function outline(shape, grow) {
  let cx = 0, cy = 0;
  for (const [x, y] of shape) { cx += x; cy += y; }
  cx /= shape.length; cy /= shape.length;
  return shape.map(([x, y]) => {
    const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1;
    return [x + (dx / l) * grow, y + (dy / l) * grow * 0.7];
  });
}

/** Split triangles until no edge is longer than maxLen (2D points). */
function subdivide(T, maxLen) {
  const out = [];
  const stack = T.slice();
  let guard = 0;
  while (stack.length && guard++ < 20000) {
    const [a, b, c] = stack.pop();
    const ab = a.distanceTo(b), bc = b.distanceTo(c), ca = c.distanceTo(a);
    const m = Math.max(ab, bc, ca);
    if (m <= maxLen) { out.push([a, b, c]); continue; }
    if (m === ab) { const d = a.clone().lerp(b, 0.5); stack.push([a, d, c], [d, b, c]); }
    else if (m === bc) { const d = b.clone().lerp(c, 0.5); stack.push([a, b, d], [a, d, c]); }
    else { const d = c.clone().lerp(a, 0.5); stack.push([a, b, d], [d, b, c]); }
  }
  return out;
}

/** Flat triangle list (with vertex normals) of the loft and extra geometries, for ray casts. */
function buildTris(P, N, idx, extra) {
  const t = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    t.push([P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2], N[a], N[a + 1], N[a + 2], N[b], N[b + 1], N[b + 2], N[c], N[c + 1], N[c + 2]]);
  }
  for (const T of t) T.push(Math.min(T[0], T[3], T[6]), Math.max(T[0], T[3], T[6]), Math.min(T[1], T[4], T[7]), Math.max(T[1], T[4], T[7]), Math.min(T[2], T[5], T[8]), Math.max(T[2], T[5], T[8]));
  for (const g of extra) {
    const p = g.attributes.position.array, n = g.attributes.normal.array, ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) {
      const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
      const T = [p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2], n[a], n[a + 1], n[a + 2], n[b], n[b + 1], n[b + 2], n[c], n[c + 1], n[c + 2]];
      T.push(Math.min(T[0], T[3], T[6]), Math.max(T[0], T[3], T[6]), Math.min(T[1], T[4], T[7]), Math.max(T[1], T[4], T[7]), Math.min(T[2], T[5], T[8]), Math.max(T[2], T[5], T[8]));
      t.push(T);
    }
  }
  // bucket by x/y cells, for the axis-aligned (front/rear view) rays
  const C = 0.08, grid = new Map();
  for (const T of t) {
    for (let ix = Math.floor(T[18] / C); ix <= Math.floor(T[19] / C); ix++) for (let iy = Math.floor(T[20] / C); iy <= Math.floor(T[21] / C); iy++) {
      const k = ix * 4096 + iy;
      let b = grid.get(k);
      if (!b) grid.set(k, (b = []));
      b.push(T);
    }
  }
  t.grid = grid;
  t.cell = C;
  return t;
}

/** Nearest hit of a ray on the triangle list: { x, y, z, nx, ny, nz } (interpolated normal) or null. */
function rayHit(tris, ox, oy, oz, dx, dy, dz) {
  let best = Infinity, hit = null;
  const axis = dx === 0 && dy === 0 ? 'z' : dx !== 0 && dy === 0 && dz === 0 ? 'x' : null;
  const list = axis === 'z' && tris.grid ? tris.grid.get(Math.floor(ox / tris.cell) * 4096 + Math.floor(oy / tris.cell)) || [] : tris;
  for (const T of list) {
    if (axis === 'z' && (ox < T[18] - 1e-6 || ox > T[19] + 1e-6 || oy < T[20] - 1e-6 || oy > T[21] + 1e-6)) continue;
    if (axis === 'x' && (oy < T[20] - 1e-6 || oy > T[21] + 1e-6 || oz < T[22] - 1e-6 || oz > T[23] + 1e-6)) continue;
    const e1x = T[3] - T[0], e1y = T[4] - T[1], e1z = T[5] - T[2];
    const e2x = T[6] - T[0], e2y = T[7] - T[1], e2z = T[8] - T[2];
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det;
    const tx = ox - T[0], ty = oy - T[1], tz = oz - T[2];
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) * inv;
    if (v < -1e-6 || u + v > 1 + 1e-6) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (t <= 0 || t >= best) continue;
    best = t;
    const w = 1 - u - v;
    let nx = T[9] * w + T[12] * u + T[15] * v, ny = T[10] * w + T[13] * u + T[16] * v, nz = T[11] * w + T[14] * u + T[17] * v;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    // the normal must face the ray's origin
    if (nx * dx + ny * dy + nz * dz > 0) { nx = -nx; ny = -ny; nz = -nz; }
    hit = { x: ox + dx * t, y: oy + dy * t, z: oz + dz * t, nx, ny, nz };
  }
  return hit;
}

function plateSpot(project, x, y, z0, dz) {
  const h = project(x, y, z0, 0, 0, dz);
  if (!h) return null;
  return { x: 0, y, z: h.z - dz * 0.006 };
}

// ---------------------------------------------------------------------------- detail textures
const DETAIL_CACHE = new Map();
/**
 * The style's detail map: colour multiplier (white = paint, dark lines = panel gaps, black = trim)
 * and an ORM map (R: clear coat, G: roughness, B: metalness, scaled by the paint material).
 */
function detailTextures(spec, st, S, t) {
  const key = t.key + (t.security ? '+sec' : '');
  if (DETAIL_CACHE.has(key)) return DETAIL_CACHE.get(key);
  const Wd = 1024, Hd = 512;
  const c = document.createElement('canvas'), o = document.createElement('canvas');
  c.width = o.width = Wd; c.height = o.height = Hd;
  const g = c.getContext('2d'), h = o.getContext('2d');
  // texture coordinates -> pixels
  const X = (u) => u * Wd, Y = (v) => (1 - v) * Hd;
  const JY = (u, x) => jAtX(S.section(u), x); // fractional j where the deck reaches |x|
  const paintORM = 'rgb(255,90,255)'; // clear coat on, base roughness ~0.35 (scaled), metal flake on
  const matte = 'rgb(0,215,0)', glossB = 'rgb(255,50,0)', semi = 'rgb(60,150,0)';
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, Wd, Hd);
  h.fillStyle = paintORM; h.fillRect(0, 0, Wd, Hd);
  const rect = (u0, v0, u1, v1, col, orm) => {
    g.fillStyle = col; g.fillRect(X(u0), Y(v1), X(u1) - X(u0), Y(v0) - Y(v1));
    h.fillStyle = orm; h.fillRect(X(u0), Y(v1), X(u1) - X(u0), Y(v0) - Y(v1));
  };
  const line = (pts, w, col = '#3c3c3c', orm = semi) => {
    for (const [ctx, cc] of [[g, col], [h, orm]]) {
      ctx.strokeStyle = cc; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
      ctx.beginPath(); pts.forEach(([u, v], i) => (i ? ctx.lineTo(X(u), Y(v)) : ctx.moveTo(X(u), Y(v)))); ctx.stroke();
    }
  };
  const vj = vOfJ;
  // underbody and rocker underside: black
  rect(0, vj(0), 1, vj(2.4), '#141414', matte);
  // odd spots
  rect(0.55, 0.125, 0.65, 0.145, '#ffffff', paintORM);
  rect(0.65, 0.125, 0.75, 0.145, '#121212', matte);
  rect(0.75, 0.125, 0.85, 0.145, '#0a0a0a', glossB);
  rect(0.85, 0.125, 0.95, 0.145, '#303234', semi);
  // lower cladding on the SUV / pickup sills
  if (st.steps || st.skirts) rect(0, vj(2.4), 1, vj(3.6), '#161616', matte);
  // door gaps: front edge, rear edge, from the sill up to the belt; the window frame above is black
  const jTop = 10.7;
  for (const [u0, u1] of st.doors) {
    for (const u of [u0, u1]) line([[u, vj(3.2)], [u, vj(jTop)]], 2.2);
    line([[u0, vj(3.2)], [u1, vj(3.2)]], 1.6);
  }
  // bonnet shut lines: across at the cowl, and along each side where the deck meets the wing
  const hEnd = st.hoodEnd ?? st.a0 - 0.01;
  const xs = (S.W / 2) - 0.1;
  const side = [];
  for (let i = 0; i <= 20; i++) { const u = lerp(0.008, hEnd, i / 20); side.push([u, vj(JY(u, xs))]); }
  line(side, 2);
  line([[hEnd, vj(JY(hEnd, xs))], [hEnd, vj(17)]], 2);
  // boot lid or hatch / tailgate
  if (st.boot) {
    const side2 = [];
    for (let i = 0; i <= 14; i++) { const u = lerp(st.boot, 0.992, i / 14); side2.push([u, vj(JY(u, xs - 0.02))]); }
    line(side2, 2);
    line([[st.boot, vj(JY(st.boot, xs - 0.02))], [st.boot, vj(17)]], 2);
  }
  if (st.hatch) {
    // the hatch shut line runs round the rear glass: across the roof and down the D-pillars
    line([[st.hatch - 0.06, vj(16.4)], [st.hatch - 0.06, vj(17)]], 2);
    line([[st.hatch - 0.06, vj(14.6)], [st.hatch - 0.06, vj(16.4)]], 2);
    line([[st.hatch - 0.06, vj(14.6)], [0.996, vj(10.2)]], 2);
  }
  if (st.tailgate) line([[st.tailgate - 0.004, vj(3.4)], [st.tailgate - 0.004, vj(10.4)]], 2);
  // fuel flap (Pakistani-market cars have it on the left rear; the map is mirrored, so draw it small)
  // window frames: black seal along the bottom and top of the side glass, B-pillar (and C/D) black
  const s0 = t.s0, s1 = t.s1;
  rect(s0 - 0.004, vj(10.55), s1 + 0.004, vj(11), '#0b0b0b', glossB);
  rect(s0 - 0.004, vj(14), s1 + 0.004, vj(14.45), '#0b0b0b', glossB);
  if (st.blackPillar) for (const p of st.pillars || [st.b]) rect(p - 0.016, vj(10.6), p + 0.016, vj(14.45), '#0a0a0a', glossB);
  // windscreen and rear-glass surrounds (thin black ceramic band)
  rect(st.a0 - 0.002, vj(14.5), st.a0 + 0.008, vj(17), '#0b0b0b', glossB);
  rect(st.a1 - 0.006, vj(14.5), st.a1 + 0.002, vj(17), '#0b0b0b', glossB);
  rect(st.c1 - 0.002, vj(14.5), st.c1 + 0.008, vj(17), '#0b0b0b', glossB);
  rect(st.c0 - 0.008, vj(14.5), st.c0 + 0.002, vj(17), '#0b0b0b', glossB);
  // A-pillar trim (seal between the pillar and the side glass)
  rect(st.a0, vj(13.6), st.a1, vj(14.5), '#0b0b0b', glossB);
  // Type R: red pinstripe on the front lip is geometry; black roof edge spoiler
  if (st.fins) rect(0.6, vj(16.9), 0.66, vj(17), '#0b0b0b', glossB);
  // campus security livery: white reflective "CAMPUS SECURITY" across the doors and a double stripe the
  // length of the car, on navy paint. Drawn at alpha 0.5 = "use this colour, not a tint of the paint"
  // (see paintLayers); the text is drawn mirrored because u runs front-to-back, which reads backwards
  // on the right flank, and the shader mirrors the livery box again on the left flank.
  let livery = null;
  if (t.security) {
    const busy = t.security === 'lums';
    const u0 = busy ? 0.3 : st.doors[0][0] + 0.012, u1 = busy ? 0.8 : (st.doors[1] || st.doors[0])[1] - 0.012;
    const v0 = vj(busy ? 6.2 : 5.4), v1 = vj(busy ? 9.2 : 8.6);
    livery = [u0, v0, u1, v1];
    const lums = t.security === 'lums';
    const W2 = lums ? 'rgba(18,52,128,0.5)' : 'rgba(255,255,255,0.5)';
    const text = lums ? 'LUMS  SHUTTLE' : 'CAMPUS SECURITY';
    g.save();
    g.fillStyle = W2;
    g.fillRect(0, Y(vj(4.95)), Wd, Y(vj(4.4)) - Y(vj(4.95)));
    g.fillRect(0, Y(vj(4.25)), Wd, Y(vj(4.1)) - Y(vj(4.25)));
    g.restore();
    g.save();
    g.beginPath(); g.rect(X(u0), Y(v1), X(u1) - X(u0), Y(v0) - Y(v1)); g.clip();
    g.fillStyle = 'rgba(255,255,255,1)';
    g.fillRect(X(u0), Y(v1), X(u1) - X(u0), Y(v0) - Y(v1)); // plain paint under the lettering
    g.translate(X((u0 + u1) / 2), Y((v0 + v1) / 2));
    g.scale(-1, 1);
    const boxW = X(u1) - X(u0), boxH = Y(v0) - Y(v1);
    g.font = `bold ${Math.round(boxH * 0.42)}px Arial Black, Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const tw = g.measureText(text).width;
    g.scale(Math.min(1, (boxW * 0.94) / tw), 1);
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    g.fillText(text, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = W2;
    g.fillText(text, 0, 0);
    g.restore();
    h.fillStyle = 'rgb(255,60,0)';
    h.fillRect(X(u0), Y(v1), X(u1) - X(u0), Y(v0) - Y(v1));
  }
  // ---- bumpers (v 0.005..0.115): intakes, black lower lips, plate recess
  const B = st.bumper;
  const bump = (bp, front) => {
    const u0 = front ? 0.005 : 0.505;
    const fy = (y) => (y - bp.y0) / (bp.y1 - bp.y0);
    const toUV = ([xf, yf], side) => [u0 + 0.49 * bp.xToS(side * xf * (S.W / 2)), 0.005 + 0.11 * clamp(fy(yf * S.H), 0, 1)];
    if (B.black) rect(u0, 0, u0 + 0.49, 0.12, '#191a1b', matte);
    // lower lip: black
    rect(u0, 0, u0 + 0.49, 0.005 + 0.11 * 0.08, '#111111', matte);
    const poly = (shape, fill, orm, pat) => {
      for (const side of [1, -1]) {
        const pts = shape.map((p) => toUV(p, side));
        for (const [ctx, cc] of [[g, fill], [h, orm]]) {
          ctx.fillStyle = cc; ctx.beginPath(); pts.forEach(([u, v], i) => (i ? ctx.lineTo(X(u), Y(v)) : ctx.moveTo(X(u), Y(v)))); ctx.closePath(); ctx.fill();
        }
        if (pat) {
          g.save(); g.beginPath(); pts.forEach(([u, v], i) => (i ? g.lineTo(X(u), Y(v)) : g.moveTo(X(u), Y(v)))); g.closePath(); g.clip();
          g.strokeStyle = '#2b2d30'; g.lineWidth = 1.5;
          const [ua, va] = pts[0];
          for (let k = -40; k < 40; k++) { g.beginPath(); g.moveTo(X(ua) + k * 6, Y(va) - 60); g.lineTo(X(ua) + k * 6 + 60, Y(va) + 60); g.stroke(); g.beginPath(); g.moveTo(X(ua) + k * 6 + 60, Y(va) - 60); g.lineTo(X(ua) + k * 6, Y(va) + 60); g.stroke(); }
          g.restore();
        }
      }
    };
    if (front) {
      if (st.wing) rect(u0 + 0.49 * 0.25, 0.005 + 0.11 * 0.02, u0 + 0.49 * 0.75, 0.005 + 0.11 * 0.055, '#c8102e', glossB); // red pinstripe on the splitter
      if (B.intakeF) poly(B.intakeF, '#0a0a0a', matte, true);
      if (B.sideF) poly(B.sideF, '#0a0a0a', matte, true);
      if (B.fogF) poly(outline(B.fogF, 0.03), '#0d0d0d', glossB, false);
    } else {
      if (B.lowerR) rect(u0, 0, u0 + 0.49, 0.005 + 0.11 * 0.3, '#121212', matte);
      if (B.diffuser) {
        rect(u0, 0, u0 + 0.49, 0.005 + 0.11 * 0.4, '#0b0b0b', glossB);
        for (let k = 1; k < 8; k++) rect(u0 + 0.49 * (0.3 + k * 0.05), 0, u0 + 0.49 * (0.3 + k * 0.05) + 0.003, 0.04, '#2a2a2a', matte);
      }
      // reflectors at the corners
      for (const s of [0.04, 0.92]) rect(u0 + 0.49 * s, 0.05, u0 + 0.49 * (s + 0.04), 0.06, '#6e0a0a', glossB);
      if (B.rearStep) rect(u0 + 0.49 * 0.3, 0.07, u0 + 0.49 * 0.7, 0.115, '#1a1a1a', semi);
    }
  };
  bump(t.bumpF, true);
  bump(t.bumpR, false);
  const tm = new THREE.CanvasTexture(c), to = new THREE.CanvasTexture(o);
  tm.colorSpace = THREE.SRGBColorSpace;
  tm.anisotropy = to.anisotropy = 8;
  const out = { map: tm, orm: to, livery };
  DETAIL_CACHE.set(key, out);
  return out;
}

/** Fractional j (10..17) at which a section's deck reaches |x| (for drawing lines on the bonnet). */
function jAtX(sec, x) {
  for (let j = 10; j < 17; j++) {
    const [x0] = sec[j], [x1] = sec[j + 1];
    if (x <= x0 && x >= x1) return j + (x0 - x) / (x0 - x1 || 1);
  }
  return x > sec[10][0] ? 10 : 17;
}

// --------------------------------------------------------------------------------- the model
/** Build a car. Returns the model description used by Vehicle and the vehicles system. */
export function buildCar(spec, opts) {
  const { key, st } = styleOf(spec);
  // livery: 'security' (campus security pickups), 'lums' (the university's buses and shuttles) or none
  const security = opts.security ? 'security' : opts.livery || false;
  const tkey = `${spec.style}|${key}|${spec.dims.length}|${spec.dims.width}|${security}`;
  let t = TEMPLATES.get(tkey);
  if (!t) { t = buildTemplate(spec, key, st, security); TEMPLATES.set(tkey, t); }
  const S = t.S;
  const { W, zOf, belt, top } = S;
  const d = spec.dims;
  const m = mats();

  // per-car vertex data (dents are per car)
  const pos = t.P.slice();
  const posAttr = new THREE.BufferAttribute(pos, 3);
  const uvAttr = new THREE.BufferAttribute(t.UV, 2);
  const normAttr = new THREE.BufferAttribute(t.NRM.slice(), 3);
  const full = new THREE.BufferGeometry();
  full.setAttribute('position', posAttr);
  full.setAttribute('normal', normAttr);
  full.setIndex(t.fullIdx);
  const sub = (idx) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', posAttr);
    g.setAttribute('normal', normAttr);
    g.setAttribute('uv', uvAttr);
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, d.height / 2, 0), d.length * 0.6);
    return g;
  };
  // dust: every Lahore car wears some; older and working vehicles more (opts.dirt overrides)
  const dirt = opts.dirt ?? Math.min(0.7, Math.random() ** 2 * 0.4 + ({ mehran: 0.15, van: 0.2, coaster: 0.12, hiace: 0.12, pickup: 0.08 }[spec.style] || 0.02));
  const paint = paintMaterial(opts.color, t.detail, { dirt, livery: t.livery });
  const root = new THREE.Group();
  const detail = new THREE.Group(); // everything close up; swapped for the LOD far away
  root.add(detail);
  const bodyGeo = sub(t.bodyIdx);
  const body = new THREE.Mesh(bodyGeo, paint);
  body.castShadow = true;
  detail.add(body);
  // glass: while every pane is whole they draw as one mesh (glassAll); the per-pane meshes take over
  // when one cracks or shatters (see splitGlass in the vehicles system)
  const glass = [];
  const allIdx = [];
  for (const [k, idx] of Object.entries(t.glassIdx)) {
    const mesh = new THREE.Mesh(sub(idx), m.glass);
    mesh.userData.pane = k;
    mesh.renderOrder = 1;
    mesh.visible = false;
    detail.add(mesh);
    glass.push({ mesh, kind: k, state: 0 });
    allIdx.push(...idx);
  }
  const glassAll = new THREE.Mesh(sub(allIdx), m.glass);
  glassAll.renderOrder = 1;
  detail.add(glassAll);
  // driver's door
  const doorPivot = new THREE.Group();
  doorPivot.position.set(t.hingeX, 0, t.hingeZ);
  detail.add(doorPivot);
  const doorGeo = t.doorGeo.clone();
  const doorPaint = paint; // shared with the body: no extra material
  const doorMesh = new THREE.Mesh(doorGeo, doorPaint);
  doorMesh.castShadow = true;
  doorPivot.add(doorMesh);
  if (t.doorGlassGeo) {
    const mesh = new THREE.Mesh(t.doorGlassGeo, m.glass);
    mesh.renderOrder = 1;
    doorPivot.add(mesh);
    glass.push({ mesh, kind: 'Rf', state: 0 });
  }
  // the inside of the door skin (seen when it swings open; drawn only then, see the vehicles system)
  const doorInner = new THREE.Mesh(doorGeo, m.interior);
  doorInner.visible = false;
  doorPivot.add(doorInner);

  // bumpers (paint, or black for the Mehran: its detail map paints them black), plates ride on them
  const bumperMat = paint;
  const fb = new THREE.Mesh(t.bumpF.geo.clone().translate(-t.bumpF.centre.x, -t.bumpF.centre.y, -t.bumpF.centre.z), bumperMat);
  fb.position.copy(t.bumpF.centre);
  const rb = new THREE.Mesh(t.bumpR.geo.clone().translate(-t.bumpR.centre.x, -t.bumpR.centre.y, -t.bumpR.centre.z), bumperMat);
  rb.position.copy(t.bumpR.centre);
  detail.add(fb, rb);
  for (const b of [fb, rb]) b.castShadow = true;

  const trimMesh = new THREE.Mesh(t.trimGeo, m.atlas);
  detail.add(trimMesh);
  const sw = new THREE.Mesh(steeringWheelGeo(), m.atlas);
  const swPivot = new THREE.Group();
  if (st.seatU != null) {
    // cab-over vans and buses: a big, flatter wheel in front of the seat
    swPivot.position.set(W * 0.22, t.floor + 0.82, t.zSeat - 0.42);
    swPivot.rotation.x = -0.75;
    if (spec.seats > 8) swPivot.scale.setScalar(1.25);
  } else {
    swPivot.position.set(W * 0.22, belt(st.a0) + 0.08, Math.min(t.zDash + 0.42, t.zSeat - 0.42));
    swPivot.rotation.x = -1.15;
  }
  swPivot.add(sw);
  detail.add(swPivot);

  // lamps
  const lampMat = lampMaterial();
  const lamps = new THREE.Mesh(t.lampGeo, lampMat);
  detail.add(lamps);
  const L2 = { head: lampMat, tail: lampMat };
  const head = lamps, tail = lamps;

  // plates: front on the front bumper (falls off with it), rear on the tailgate / boot or bumper
  const pm = plateMaterial(opts.plate);
  const pg = new THREE.PlaneGeometry(0.42, 0.11);
  const pf = new THREE.Mesh(pg, pm);
  const pF = t.plateF || { y: t.bumpF.centre.y, z: t.zFront - 0.03 };
  pf.position.set(0, pF.y - fb.position.y, pF.z - fb.position.z);
  pf.rotation.y = Math.PI;
  fb.add(pf);
  const pr = new THREE.Mesh(pg, pm);
  const pR = t.plateR || { y: d.clearance + 0.42, z: t.zRear + 0.01 };
  const rOnBumper = pR.y < t.bumpR.y1 && pR.y > t.bumpR.y0;
  if (rOnBumper) { pr.position.set(0, pR.y - rb.position.y, pR.z - rb.position.z); rb.add(pr); }
  else { pr.position.set(0, pR.y, pR.z); detail.add(pr); }

  if (security === 'security') {
    // campus security: roof light bar (black base, amber lenses); the lettering is in the detail map
    const bar = new THREE.Mesh(lightbarGeo(), m.amber);
    const u = (st.a1 + st.b) / 2;
    bar.position.set(0, top(u) + 0.035, zOf(u));
    detail.add(bar);
    opts.lightbar = bar;
  }

  // wheels FL, FR, RL, RR
  const wheels = [];
  const design = WHEELS[st.wheel] || WHEELS.corolla;
  for (const [x, z, R] of [[-d.trackF / 2, -d.wheelbase / 2, S.RF], [d.trackF / 2, -d.wheelbase / 2, S.RF], [-d.trackR / 2, d.wheelbase / 2, S.RRr], [d.trackR / 2, d.wheelbase / 2, S.RRr]]) {
    const rimR = rimRadius(spec, R);
    const w = wheelObject(R, spec.tyres.width, rimR, { design });
    if (x < 0) w.mesh.rotation.y = Math.PI;
    w.pivot.position.set(x, R, z);
    detail.add(w.pivot);
    wheels.push(w);
  }

  // far away: the whole car in two draw calls (toggled by the vehicles system)
  const lod = new THREE.Mesh(t.lodGeo, [paint, m.atlas]);
  lod.visible = false;
  root.add(lod);

  const { zSeat, floor } = t;
  return {
    root, body, paint, glass, door: { pivot: doorPivot, mesh: doorMesh, angle: 0, max: 1.15 },
    wheels, head, tail, lamps, lights: L2, bumpers: [fb, rb], trim: trimMesh, steeringWheel: swPivot, doorInner,
    hull: legacyHull(spec),
    deform: [{ mesh: body, geo: full, orig: pos.slice() }, { mesh: doorMesh, geo: doorMesh.geometry, orig: doorMesh.geometry.attributes.position.array.slice() }],
    seat: new THREE.Vector3(W * 0.22, floor + 0.3, zSeat),
    doorLocal: new THREE.Vector3(W / 2 + 0.55, 0, (zOf(t.doorU0) + zOf(t.doorU1)) / 2),
    shadow: [body, doorMesh, fb, rb, lod],
    detail, lod, glassAll,
    lightbar: opts.lightbar || null,
    tailZ: t.zRear,
    headZ: t.zFront,
    lodKey: tkey,
  };
}

/** Rim radius from the tyre: R = rim/2 + sidewall, so rim = R - section height (from the spec's size code where known). */
function rimRadius(spec, R) {
  // the specs carry the overall radius; recover the rim from typical aspect ratios per style
  const rimIn = { mehran: 12, alto: 13, sedan: 16, fastback: spec.tyres.rF > 0.32 && spec.dims.width > 1.85 ? 19 : 17, pickup: 17, suv: 18, city: 15, van: 10, hiace: 15, coaster: 17.5 }[spec.style];
  if (rimIn) return rimIn * 0.0127 + 0.012;
  return R - Math.max(0.07, R * 0.32);
}

function steeringWheelGeo() {
  const parts = [inCell(new THREE.TorusGeometry(0.185, 0.02, 6, 20), 'black')];
  const hub = new THREE.CylinderGeometry(0.06, 0.07, 0.05, 10);
  hub.rotateX(Math.PI / 2);
  parts.push(inCell(hub, 'black'));
  for (const a of [0, Math.PI * 0.85, -Math.PI * 0.85]) {
    const s = new THREE.BoxGeometry(0.03, 0.14, 0.015);
    s.translate(0, 0.1, 0);
    s.rotateZ(a + Math.PI);
    parts.push(inCell(s, 'black'));
  }
  return mergeParts(parts);
}

function lightbarGeo() {
  const g = roundedBox(1.15, 0.07, 0.24, 0.05);
  return g;
}
