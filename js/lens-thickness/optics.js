/**
 * Lens optics helpers.
 *
 * Edge thickness uses the standard optician's formula (RUMUS):
 *
 *     ET = CT − (F · r · r) / 2(n − 1)
 *
 *   CT = centre thickness (mm), n = index, F = power (D) in that direction,
 *   r = distance from the optical centre to the edge. With r in mm the
 *   denominator becomes 2000 · (n − 1).
 *
 * With minus cylinder (astigmatism) the power depends on direction:
 *       along the cylinder axis        F = sphere
 *       90° away from the axis         F = sphere + cylinder
 *       in between (meridian φ)        F = sphere + cylinder · sin²(φ − axis)
 *
 * The 3D lens follows the same formula exactly: its front and back surfaces use
 * the formula's (paraxial) curve depth  s = F · r² / 2000(n − 1), so the
 * thickness at every point of the 3D model equals ET at that point.
 * The front surface power (base curve) only changes the look of the lens, not its thickness.
 *
 * A visual guide, not a substitute for a lab's surfacing software.
 */

/** Refractive indices offered in the UI. */
export const INDICES = [1.5, 1.56, 1.6, 1.67, 1.74];

/**
 * Minimum centre thickness (mm) per index for minus lenses.
 * Higher-index materials can be surfaced thinner in the centre.
 */
const CENTER_THICKNESS = {
  1.5: 2.0,
  1.56: 1.8,
  1.6: 1.5,
  1.67: 1.4,
  1.74: 1.3,
};

/** Base curves are specified in "tooling index" 1.53 dioptres (industry convention). */
const TOOLING_INDEX = 1.53;

export function centerThickness(index) {
  return CENTER_THICKNESS[index] ?? 2.0;
}

/**
 * Pick a front base curve (D, tooling index) for a given sphere power.
 * Flatter fronts for stronger minus powers – a common rule of thumb.
 */
export function baseCurveFor(sphere) {
  return Math.max(1, 6 + sphere / 2);
}

/**
 * RUMUS: edge thickness (mm) at distance r (mm) from the optical centre.
 *   ET = CT − (F · r · r) / 2000(n − 1)
 * @param {number} ct     centre thickness, mm
 * @param {number} power  F, dioptres in that direction (negative for minus lenses)
 * @param {number} r      mm
 * @param {number} n      index
 */
export function edgeThickness(ct, power, r, n) {
  return ct - (power * r * r) / (2000 * (n - 1));
}

/** Curve depth (mm) of a surface of power F (D) at distance r (mm), as used by the formula. */
function surfaceDepth(F, r, n) {
  return (F * r * r) / (2000 * (n - 1));
}

/**
 * Cylinder axis in degrees (TABO notation: 0–180, measured from the
 * wearer's horizontal). Fixed for now – there is no axis control in the UI.
 * At 180 the extra (cylinder) power sits in the vertical meridian,
 * so the top and bottom of the lens get thicker.
 */
export const CYL_AXIS = 180;

/**
 * Build a lens description for a given prescription.
 * @param {number} sphere    e.g. -5.0 (dioptres, <= 0)
 * @param {number} index     e.g. 1.74
 * @param {number} [cylinder] e.g. -1.5 (dioptres, <= 0, minus cylinder)
 * @param {number} [axis]     degrees, defaults to CYL_AXIS
 * @returns {{sphere:number,cylinder:number,axis:number,index:number,ct:number,F1:number,
 *            powerAt:(dx:number, dy:number)=>number,
 *            frontZ:(d:number)=>number, backZ:(dx:number, dy:number)=>number,
 *            thicknessAt:(dx:number, dy:number)=>number}}
 *   frontZ takes the distance from the optical centre (the front is rotationally symmetric);
 *   powerAt / backZ / thicknessAt take the x / y offset (mm) from the optical centre,
 *   as seen from the front of the lens (+x = viewer's right, +y = up).
 */
export function makeLens(sphere, index, cylinder = 0, axis = CYL_AXIS) {
  const n = index;
  const ct = centerThickness(index);

  // Front surface power in this material, from the base curve (tooling index).
  // It only sets how curved the lens looks; thickness depends on the total power.
  const bc = baseCurveFor(sphere);
  const F1 = (bc * (n - 1)) / (TOOLING_INDEX - 1);
  const axisRad = (axis * Math.PI) / 180;

  /** Total power F (D) in the direction of the point (dx, dy). */
  const powerAt = (dx, dy) => {
    if (!cylinder || (dx === 0 && dy === 0)) return sphere;
    const s = Math.sin(Math.atan2(dy, dx) - axisRad);
    return sphere + cylinder * s * s;
  };

  // z = 0 at the front vertex; +z points towards the viewer (away from the eye).
  // Front curve depth uses F1; the back is whatever makes front + back = total power,
  // so thickness = ct − F·r² / 2000(n − 1), exactly the RUMUS formula.
  const frontZ = (d) => -surfaceDepth(F1, d, n);
  const backZ = (dx, dy) => {
    const d2 = dx * dx + dy * dy;
    const backPower = powerAt(dx, dy) - F1; // negative for minus lenses
    return -ct + (backPower * d2) / (2000 * (n - 1));
  };
  const thicknessAt = (dx, dy) => frontZ(Math.hypot(dx, dy)) - backZ(dx, dy);

  return { sphere, cylinder, axis, index, ct, F1, powerAt, frontZ, backZ, thicknessAt };
}

/** Format a minus power: always show the minus sign, as in the design ("-0.00", "-5.00"). */
export function formatSphere(v) {
  return '-' + Math.abs(v).toFixed(2);
}