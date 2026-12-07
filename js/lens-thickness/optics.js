/**
 * Lens optics helpers.
 *
 * Follows the "Kalkulator - Lensa HI Index" spreadsheet (tabs "Rimba" and
 * "Detail Rumus"). Minus cylinder, power in dioptres, sizes in mm.
 *
 *   Fixed standards (Standar Perhitungan):
 *     Lens diameter 70 · PD 64 · Frame width 52 · Bridge 20
 *     Decentration = (Frame width + Bridge − PD) / 2 = 4 mm
 *     y = Frame width / 2 + Decentration = 30 mm  (optical centre → furthest edge)
 *
 *   Kombinasi (power in the horizontal 180° meridian)
 *     = Sphere + Cyl · sin²(Axis)
 *   Combine Formula (strongest meridian, sets the maximum thickness)
 *     = Sphere or Sphere + Cyl, whichever has the larger absolute value
 *
 *   Sagitta at distance y for power F:
 *     R = (n − 1) · 1000 / |F|       sag = R − √(R² − y²)
 *
 *   Centre:  minus / plano lens → Center Thickness for the index (table)
 *            plus lens → Edge Min (1.0 mm) + sag at half the lens diameter (35 mm)
 *   Edge:    minus lens → Centre + sag(y)   plus lens → Centre − sag(y)   plano → Centre
 *
 * The 3D lens uses the same sagitta at every point: the thickness at distance r
 * in meridian φ is Centre ± sag(r) for the power in that meridian,
 *   F(φ) = Sphere + Cyl · sin²(φ − Axis).
 * The front surface curve (base curve) only changes the look of the lens, not its thickness.
 *
 * A visual guide, not a substitute for a lab's surfacing software.
 */

/** Refractive indices offered in the UI. */
export const INDICES = [1.5, 1.56, 1.6, 1.67, 1.74];

/** Standar Perhitungan (fixed values from the spreadsheet). */
export const STANDARD = {
  diameter: 70, // Diameter Lensa (mm)
  pd: 64, // PD (mm)
  frameWidth: 52, // Lebar Frame (mm)
  bridge: 20, // Bridge (mm)
};
/** Desentrasi per lens (mm): (52 + 20 − 64) / 2 = 4. */
export const DECENTRATION = (STANDARD.frameWidth + STANDARD.bridge - STANDARD.pd) / 2;
/** Distance from the optical centre to the outermost edge (mm): 52 / 2 + 4 = 30. */
export const EDGE_DISTANCE = STANDARD.frameWidth / 2 + Math.abs(DECENTRATION);

/** Center Thickness per index for minus / plano lenses (mm). */
const CENTER_THICKNESS = {
  1.5: 1.7,
  1.56: 1.5,
  1.6: 1.4,
  1.67: 1.3,
  1.74: 1.2,
};

/** Edge Min Lensa Plus (mm): minimum edge thickness of a plus lens. */
const PLUS_EDGE_MIN = 1.0;

/** Base curves are specified in "tooling index" 1.53 dioptres (industry convention). */
const TOOLING_INDEX = 1.53;

/** Default cylinder axis (degrees, TABO 0–180). */
export const DEFAULT_AXIS = 180;

/**
 * Pick a front base curve (D, tooling index) for a given sphere power.
 * Flatter fronts for stronger minus powers – a common rule of thumb.
 */
export function baseCurveFor(sphere) {
  return Math.max(1, 6 + sphere / 2);
}

/** Radius of curvature (mm) for power F (D) in index n:  R = (n − 1) · 1000 / |F|. */
export function curveRadius(F, n) {
  return ((n - 1) * 1000) / Math.abs(F);
}

/**
 * Sagitta (mm) of power F (D) at distance y (mm):  sag = R − √(R² − y²).
 * If y is larger than R (impossible lens) the depth is capped at R.
 */
export function sagitta(F, y, n) {
  if (!F) return 0;
  const R = curveRadius(F, n);
  return R - Math.sqrt(Math.max(0, R * R - y * y));
}

/** Kombinasi: power in the horizontal (180°) meridian = Sphere + Cyl · sin²(Axis). */
export function kombinasi(sphere, cylinder, axis) {
  const s = Math.sin((axis * Math.PI) / 180);
  return sphere + (cylinder || 0) * s * s;
}

/** Combine Formula: power of the strongest meridian (Sphere or Sphere + Cyl). */
export function strongestPower(sphere, cylinder = 0) {
  const sc = sphere + (cylinder || 0);
  return Math.abs(sc) > Math.abs(sphere) ? sc : sphere;
}

/** Centre thickness (mm), spreadsheet column J. */
export function centerThickness(index, H, diameter = STANDARD.diameter) {
  if (H > 0) return PLUS_EDGE_MIN + sagitta(H, diameter / 2, index);
  return CENTER_THICKNESS[index] ?? 1.7;
}

/** Edge thickness (mm) at distance y from the optical centre, spreadsheet column I. */
export function edgeThickness(ct, H, y, n) {
  if (!H) return ct;
  return H < 0 ? ct + sagitta(H, y, n) : ct - sagitta(H, y, n);
}

/**
 * Build a lens description for a given prescription.
 * @param {number} sphere     e.g. -5.0 (dioptres)
 * @param {number} index      e.g. 1.74
 * @param {number} [cylinder] e.g. -1.5 (dioptres, minus cylinder)
 * @param {number} [axis]     degrees 0–180
 * @returns {{sphere:number,cylinder:number,axis:number,index:number,H:number,ct:number,edge:number,F1:number,
 *            powerAt:(dx:number, dy:number)=>number,
 *            frontZ:(d:number)=>number, backZ:(dx:number, dy:number)=>number,
 *            thicknessAt:(dx:number, dy:number)=>number}}
 *   H = Combine Formula, ct = Center (mm), edge = Edge (mm) at EDGE_DISTANCE, as in the spreadsheet.
 *   frontZ takes the distance from the optical centre (the front is rotationally symmetric);
 *   powerAt / backZ / thicknessAt take the x / y offset (mm) from the optical centre,
 *   as seen from the front of the lens (+x = viewer's right, +y = up).
 */
export function makeLens(sphere, index, cylinder = 0, axis = DEFAULT_AXIS) {
  const n = index;
  const H = strongestPower(sphere, cylinder);
  const ct = centerThickness(index, H);
  const edge = edgeThickness(ct, H, EDGE_DISTANCE, n);

  // Front surface power in this material, from the base curve (tooling index).
  // It only sets how curved the lens looks; thickness comes from the sagitta formula.
  const bc = baseCurveFor(sphere);
  const F1 = (bc * (n - 1)) / (TOOLING_INDEX - 1);
  const axisRad = (axis * Math.PI) / 180;

  /** Total power F (D) in the direction of the point (dx, dy). */
  const powerAt = (dx, dy) => {
    if (!cylinder || (dx === 0 && dy === 0)) return sphere;
    const s = Math.sin(Math.atan2(dy, dx) - axisRad);
    return sphere + cylinder * s * s;
  };

  /** Thickness at (dx, dy): Centre ± sagitta for the power in that meridian. */
  const thicknessAt = (dx, dy) => Math.max(0.3, edgeThickness(ct, powerAt(dx, dy), Math.hypot(dx, dy), n));

  // z = 0 at the front vertex; +z points towards the viewer (away from the eye).
  const frontZ = (d) => -sagitta(F1, d, n);
  const backZ = (dx, dy) => frontZ(Math.hypot(dx, dy)) - thicknessAt(dx, dy);

  /** Edge (mm) at distance y from the optical centre, strongest meridian (spreadsheet formula). */
  const edgeAt = (y) => edgeThickness(ct, H, y, n);

  return { sphere, cylinder, axis, index, H, ct, edge, edgeAt, F1, powerAt, frontZ, backZ, thicknessAt };
}

/** Format a minus power: always show the minus sign, as in the design ("-0.00", "-5.00"). */
export function formatSphere(v) {
  return '-' + Math.abs(v).toFixed(2);
}

/** Format an axis: "180°". */
export function formatAxis(v) {
  return `${Math.round(v)}°`;
}
