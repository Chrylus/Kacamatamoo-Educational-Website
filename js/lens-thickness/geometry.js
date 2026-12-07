import * as THREE from 'three';
import { STANDARD } from './optics.js';

/* ------------------------------------------------------------------ *
 * Frame shapes
 * Each shape is a polar outline r(θ) in mm, measured from the box
 * centre of the lens. Canonical orientation: +x = temporal (towards
 * the ear), -x = nasal, +y = up. Mirroring handles the other eye.
 * ------------------------------------------------------------------ */

const superellipse = (a, b, n) => (t) => {
  const c = Math.abs(Math.cos(t)) / a;
  const s = Math.abs(Math.sin(t)) / b;
  return Math.pow(Math.pow(c, n) + Math.pow(s, n), -1 / n);
};

const lobe = (t, dir, power) => Math.pow(Math.max(0, Math.cos(t - dir)), power);

/** Diameter (mm) of the round lens shown in Lens Only mode: the fixed lens diameter (70). */
export const LENS_ONLY_DIAMETER = STANDARD.diameter;

export const SHAPES = {
  // Lens-only mode: plain round lens of LENS_ONLY_DIAMETER.
  blank: () => LENS_ONLY_DIAMETER / 2,

  round: () => 23,

  // width 26, height 20; the last number sets corner roundness (lower = rounder)
  square: superellipse(26, 20, 3.2),

  // soft cat-eye: rounded oval with a lifted upper-temporal corner and a bowl-shaped bottom
  cateye: (() => {
    const base = superellipse(25.5, 20.5, 2.3);
    const deg = THREE.MathUtils.degToRad;
    return (t) => base(t)
      * (1 + 0.26 * lobe(t, deg(32), 6))     // lifted upper-temporal corner (the "wing")
      * (1 - 0.08 * lobe(t, deg(140), 5))    // lower, rounder nasal top
      * (1 - 0.08 * lobe(t, deg(-125), 3));  // bottom narrows towards the nose
  })(),

  // navigator-style aviator: flat top with squared corners, rounder bottom,
  // nasal side slanting in towards the bottom
  aviator: (() => {
    const top = superellipse(26, 19, 5);    // upper half: flat brow, squared corners
    const bottom = superellipse(26, 24, 2.4); // lower half: deeper and rounder
    const nasal = THREE.MathUtils.degToRad(-145);
    return (t) => (Math.sin(t) >= 0 ? top(t) : bottom(t)) * (1 - 0.14 * lobe(t, nasal, 3));
  })(),
};

/** Distance helper in canonical lens coordinates. */
const dist = (x, y, oc) => Math.hypot(x - oc.x, y - oc.y);

/** Reverse the winding of every triangle in an index array (needed after mirroring). */
function flipWinding(indices) {
  for (let i = 0; i < indices.length; i += 3) {
    const tmp = indices[i + 1];
    indices[i + 1] = indices[i + 2];
    indices[i + 2] = tmp;
  }
}

/**
 * Build a 3D lens with real front/back curvature.
 *
 * @param {object} opts
 * @param {(t:number)=>number} opts.outline   polar outline r(θ) in mm
 * @param {ReturnType<import('./optics.js').makeLens>} opts.lens
 * @param {{x:number,y:number}} [opts.oc]     optical centre (canonical coords)
 * @param {1|-1} [opts.mirror]                -1 for the lens on the -x side
 * @returns {{geometry:THREE.BufferGeometry, frontRim:THREE.Vector3[], backRim:THREE.Vector3[],
 *            maxEdge:{t:number,theta:number,point:THREE.Vector3}, minEdge:{t:number}}}
 *   geometry groups: 0 = front/back faces, 1 = edge wall
 */
export function buildLens({ outline, lens, oc = { x: 0, y: 0 }, mirror = 1, segs = 160, rings = 28 }) {
  const pos = [];
  const idx = [];
  const s = mirror;

  const ringPts = []; // [ring][seg] -> [x, y] canonical
  for (let i = 1; i <= rings; i++) {
    const row = [];
    const k = i / rings;
    for (let j = 0; j < segs; j++) {
      const t = (j / segs) * Math.PI * 2;
      const r = outline(t) * k;
      row.push([r * Math.cos(t), r * Math.sin(t)]);
    }
    ringPts.push(row);
  }

  // Surface heights at a canonical point (x, y). The back surface may be toric
  // (cylinder), so it gets the offset from the optical centre as seen from the
  // front (mirrored lenses flip x back to the real side).
  const frontAt = (x, y) => lens.frontZ(dist(x, y, oc));
  const backAt = (x, y) => lens.backZ(s * (x - oc.x), y - oc.y);

  // --- surface builder (front: +1, back: -1) ---
  const addSurface = (zf, facing) => {
    const base = pos.length / 3;
    pos.push(0, 0, zf(0, 0));
    for (const row of ringPts) for (const [x, y] of row) pos.push(x, y, zf(x, y));
    const v = (ring, j) => base + 1 + ring * segs + (j % segs);
    const tri = (a, b, c) => (facing > 0 ? idx.push(a, b, c) : idx.push(a, c, b));
    for (let j = 0; j < segs; j++) tri(base, v(0, j), v(0, j + 1));
    for (let i = 0; i < rings - 1; i++) {
      for (let j = 0; j < segs; j++) {
        const a = v(i, j), b = v(i, j + 1), c = v(i + 1, j + 1), d = v(i + 1, j);
        tri(a, d, c);
        tri(a, c, b);
      }
    }
  };

  addSurface(frontAt, +1);
  addSurface(backAt, -1);
  const faceCount = idx.length;

  // --- edge wall ---
  const outer = ringPts[rings - 1];
  const frontRim = [], backRim = [];
  const wallBase = pos.length / 3;
  let maxEdge = { t: -Infinity, theta: 0, point: null };
  let minEdge = { t: Infinity };
  outer.forEach(([x, y], j) => {
    const zf = frontAt(x, y), zb = backAt(x, y);
    pos.push(x, y, zf, x, y, zb);
    frontRim.push(new THREE.Vector3(s * x, y, zf));
    backRim.push(new THREE.Vector3(s * x, y, zb));
    const t = zf - zb;
    if (t > maxEdge.t) maxEdge = { t, theta: (j / segs) * Math.PI * 2, point: new THREE.Vector3(s * x, y, zf) };
    if (t < minEdge.t) minEdge = { t };
  });
  for (let j = 0; j < segs; j++) {
    const F = (k) => wallBase + (k % segs) * 2;
    const B = (k) => wallBase + (k % segs) * 2 + 1;
    idx.push(F(j), B(j), B(j + 1));
    idx.push(F(j), B(j + 1), F(j + 1));
  }

  if (s < 0) {
    for (let i = 0; i < pos.length; i += 3) pos[i] = -pos[i];
    flipWinding(idx);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setIndex(idx);
  geometry.addGroup(0, faceCount, 0);
  geometry.addGroup(faceCount, idx.length - faceCount, 1);
  geometry.computeVertexNormals();

  return { geometry, frontRim, backRim, maxEdge, minEdge };
}

/** Frame material presets (mm). */
export const FRAME_STYLES = {
  // rim = front width, depth = front-to-back thickness, bridgeLift = how far the bridge arches up
  acetate: { rim: 3.0, depth: 3.6, lip: 0.8, bevel: 0.6, temple: 1.5, bridge: 1.8, bridgeLift: 1.2 },
  titanium: { rim: 1.3, depth: 2.0, lip: 0.5, bevel: 0.35, temple: 0.75, bridge: 0.8, bridgeLift: 5 },
};

/**
 * The frame front has its own fixed curve (like a real frame), so it does
 * not change shape when the prescription changes. Lenses are fitted into it.
 * Base 4 (tooling index 1.53) is a typical optical frame curve.
 */
export const FRAME_BASE_CURVE = 4;
const FRAME_RADIUS = ((1.53 - 1) / FRAME_BASE_CURVE) * 1000; // mm

/** Height (z) of the frame's front curve at distance d (mm) from the lens box centre. */
export function frameFrontZ(d) {
  const r = FRAME_RADIUS;
  return -(r - Math.sqrt(r * r - Math.min(d * d, r * r * 0.998)));
}

/**
 * How far (z) to move a lens so its edge sits in the frame's rim:
 * the average gap between the frame curve and the lens front around the outline.
 */
export function lensSeatOffset({ outline, lens, oc, segs = 72 }) {
  let sum = 0;
  for (let j = 0; j < segs; j++) {
    const t = (j / segs) * Math.PI * 2;
    const r = outline(t);
    const x = r * Math.cos(t), y = r * Math.sin(t);
    sum += frameFrontZ(Math.hypot(x, y)) - lens.frontZ(dist(x, y, oc));
  }
  return sum / segs;
}

/**
 * Build a frame rim on the fixed frame curve (independent of the lenses).
 * Returns the geometry plus a helper to read rim positions.
 */
export function buildRim({ outline, mirror = 1, style, segs = 160 }) {
  const shape = new THREE.Shape();
  const hole = new THREE.Path();
  for (let j = 0; j <= segs; j++) {
    const t = (j / segs) * Math.PI * 2;
    const r = outline(t);
    const ro = r + style.rim, ri = r - style.lip;
    const ox = mirror * ro * Math.cos(t), oy = ro * Math.sin(t);
    const ix = mirror * ri * Math.cos(t), iy = ri * Math.sin(t);
    j === 0 ? shape.moveTo(ox, oy) : shape.lineTo(ox, oy);
    j === 0 ? hole.moveTo(ix, iy) : hole.lineTo(ix, iy);
  }
  shape.holes.push(hole);

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: style.depth,
    bevelEnabled: true,
    bevelThickness: style.bevel,
    bevelSize: style.bevel,
    bevelSegments: 3,
    curveSegments: 1,
  });

  // Put the front of the rim ~0.8 mm ahead of the lens seat and bend it
  // along the frame's fixed front curve.
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setZ(i, z - style.depth + 0.8 + frameFrontZ(Math.hypot(x, y)));
  }
  p.needsUpdate = true;
  geometry.computeVertexNormals();

  /** Point on the rim at angle t (canonical), `along` 0=lens edge … 1=outer edge, on the front face. */
  const pointAt = (t, along = 0.5, face = 'front') => {
    const r = outline(t) + style.rim * along;
    const x = mirror * r * Math.cos(t), y = r * Math.sin(t);
    const zFront = frameFrontZ(Math.hypot(x, y)) + 0.8 + style.bevel;
    const z = face === 'front' ? zFront : zFront - style.depth - 2 * style.bevel;
    return new THREE.Vector3(x, y, z);
  };

  return { geometry, pointAt };
}
