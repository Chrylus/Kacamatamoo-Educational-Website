import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SHAPES, FRAME_STYLES, LENS_ONLY_DIAMETER, buildLens, buildRim, lensSeatOffset } from './geometry.js';
import { STANDARD, EDGE_DISTANCE } from './optics.js';

/* ------------------------------------------------------------------ *
 * Shared helpers
 * ------------------------------------------------------------------ */

const COLORS = {
  lens: 0x9dbcd5,
  lensEdge: 0x6f96b5,
  rimLine: 0x4f7393,
  navy: 0x141b47,
  marker: 0xe5383b,
  acetate: 0x3b4a54,
  titanium: 0x9aa1a8,
};

function makeRenderer(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor(0x000000, 0);
  container.appendChild(renderer.domElement);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  return { renderer, envMap };
}

function addLights(scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb8c7d3, 1.2));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(60, 120, 140);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xdfefff, 0.8);
  rim.position.set(-120, 40, -80);
  scene.add(rim);
}

function lensMaterials(envMap) {
  const faces = new THREE.MeshPhysicalMaterial({
    color: COLORS.lens,
    roughness: 0.08,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: 0.62,
    side: THREE.DoubleSide,
    depthWrite: false,
    envMap,
    envMapIntensity: 0.9,
  });
  const edge = new THREE.MeshStandardMaterial({
    color: COLORS.lensEdge,
    roughness: 0.35,
    metalness: 0,
    transparent: true,
    opacity: 0.92,
    envMap,
    envMapIntensity: 0.6,
  });
  return [faces, edge];
}

/** Lens mesh + dark outline on the front and back rims, like the design. */
function makeLensObject(built, materials) {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(built.geometry, materials);
  mesh.renderOrder = 2;
  group.add(mesh);
  const lineMat = new THREE.LineBasicMaterial({ color: COLORS.rimLine, transparent: true, opacity: 0.85 });
  group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(built.frontRim), lineMat));
  group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(built.backRim), lineMat));
  return group;
}

/**
 * Transparent red ring at radius r (mm) from the optical centre, on the front and
 * back surfaces. Drawn at y = 30 mm, where the spreadsheet measures its Edge.
 */
function makeMeasureRing(lens, r, mat, segs = 160) {
  const group = new THREE.Group();
  const front = [], back = [];
  for (let j = 0; j < segs; j++) {
    const t = (j / segs) * Math.PI * 2;
    const x = r * Math.cos(t), y = r * Math.sin(t);
    front.push(new THREE.Vector3(x, y, lens.frontZ(r) + 0.05));
    back.push(new THREE.Vector3(x, y, lens.backZ(x, y) - 0.05));
  }
  for (const pts of [front, back]) {
    const curve = new THREE.CatmullRomCurve3(pts, true);
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, segs, 0.45, 8, true), mat);
    mesh.renderOrder = 3;
    group.add(mesh);
  }
  return group;
}

function disposeGroup(group) {
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
  });
  group.clear();
}

function placeCamera(camera, controls, { azimuth, elevation, distance, target }) {
  const az = THREE.MathUtils.degToRad(azimuth);
  const el = THREE.MathUtils.degToRad(elevation);
  controls.target.copy(target);
  camera.position.set(
    target.x + distance * Math.sin(az) * Math.cos(el),
    target.y + distance * Math.sin(el),
    target.z + distance * Math.cos(az) * Math.cos(el)
  );
  camera.lookAt(target);
  controls.update();
}

/** Distance that makes an object of `size` mm fit the view. */
function fitDistance(camera, size) {
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const h = size / 2 / Math.tan(vFov / 2);
  return camera.aspect < 1 ? h / camera.aspect : h;
}

/** Base class: resize handling, render loop that pauses while hidden. */
class Viewer {
  constructor(container) {
    this.container = container;
    const { renderer, envMap } = makeRenderer(container);
    this.renderer = renderer;
    this.envMap = envMap;
    this.active = false;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
  }
  setActive(on) {
    this.active = on;
    if (on) {
      this.resize();
      this.renderer.setAnimationLoop(() => this.tick());
    } else {
      this.renderer.setAnimationLoop(null);
    }
  }
  size() {
    const r = this.container.getBoundingClientRect();
    return { w: Math.max(1, r.width), h: Math.max(1, r.height) };
  }
}

/* ------------------------------------------------------------------ *
 * Lens-only viewer: two lenses side by side, one shared camera,
 * so spinning either lens spins both – easy to compare.
 * ------------------------------------------------------------------ */

export class DualLensViewer extends Viewer {
  constructor(container) {
    super(container);
    this.camera = new THREE.PerspectiveCamera(30, 1, 1, 2000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.minDistance = 80;
    this.controls.maxDistance = 700;
    this.controls.rotateSpeed = 0.8;

    this.materials = lensMaterials(this.envMap);
    this.ringMat = new THREE.MeshBasicMaterial({ color: COLORS.marker, transparent: true, opacity: 0.25, depthWrite: false });
    this.scenes = [new THREE.Scene(), new THREE.Scene()];
    this.groups = [new THREE.Group(), new THREE.Group()];
    this.scenes.forEach((s, i) => {
      s.environment = this.envMap;
      addLights(s);
      s.add(this.groups[i]);
    });
    this.fitted = false;
  }

  /** @param {Array} lenses [leftLens, rightLens] from makeLens() */
  setLenses(lenses) {
    return lenses.map((lens, i) => {
      disposeGroup(this.groups[i]);
      const built = buildLens({ outline: SHAPES.blank, lens });
      const obj = makeLensObject(built, this.materials);
      // centre the lens on the origin so it spins around its middle
      built.geometry.computeBoundingBox();
      obj.position.z = -built.geometry.boundingBox.getCenter(new THREE.Vector3()).z;
      obj.add(makeMeasureRing(lens, EDGE_DISTANCE, this.ringMat));
      this.groups[i].add(obj);
      // readouts use the spreadsheet formula (strongest meridian):
      //   edge  = at the 70 mm lens edge (r = 35 mm)
      //   ring  = at y = 30 mm, the spreadsheet's Edge column
      return { edge: lens.edgeAt(LENS_ONLY_DIAMETER / 2), ring: lens.edge, center: lens.ct };
    });
  }

  resize() {
    const { w, h } = this.size();
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / 2 / h;
    this.camera.updateProjectionMatrix();
    // fit the lens across (plus margin), and keep extra room vertically so the
    // text labels at the top never cover the lens (matters in wide/expanded views)
    const D = LENS_ONLY_DIAMETER;
    const minVertical = (D * 0.8) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const d = Math.max(fitDistance(this.camera, D * 1.24), minVertical);
    if (!this.fitted) {
      placeCamera(this.camera, this.controls, { azimuth: 32, elevation: 10, distance: d, target: new THREE.Vector3() });
      this.fitted = true;
    } else {
      // keep the current viewing angle, just refit the distance
      const dir = this.camera.position.clone().sub(this.controls.target).normalize();
      this.camera.position.copy(this.controls.target).addScaledVector(dir, d);
    }
  }

  tick() {
    this.controls.update();
    const { w, h } = this.size();
    const half = Math.floor(w / 2);
    const r = this.renderer;
    r.setScissorTest(true);
    [0, 1].forEach((i) => {
      const x = i * half;
      r.setViewport(x, 0, half, h);
      r.setScissor(x, 0, half, h);
      r.render(this.scenes[i], this.camera);
    });
    r.setScissorTest(false);
  }
}

/* ------------------------------------------------------------------ *
 * Frame viewer: a full pair of glasses with both lenses mounted.
 * Viewed from the front, so the wearer's RIGHT lens is on the
 * viewer's LEFT (standard optical convention).
 * ------------------------------------------------------------------ */

const LENS_SPACING = 34; // mm from bridge centre to each lens's outline centre
const DOUBLE_BRIDGE_SHAPES = ['aviator']; // shapes that get a second (top) bridge bar

/**
 * Frame size of a shape, measured from its outline (boxing system):
 *   a   = lens width (horizontal box size)
 *   b   = lens height (vertical box size)
 *   dbl = bridge, the distance between the two lenses at their nasal edges
 * Printed on frames as "a □ dbl".
 */
export function frameSize(shape, segs = 720) {
  const outline = SHAPES[shape];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let j = 0; j < segs; j++) {
    const t = (j / segs) * Math.PI * 2;
    const r = outline(t);
    const x = r * Math.cos(t), y = r * Math.sin(t);
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  // canonical coords: -x is nasal, so the nasal edge sits LENS_SPACING + minX from the bridge centre
  return { a: maxX - minX, b: maxY - minY, dbl: 2 * (LENS_SPACING + minX) };
}

export class FrameViewer extends Viewer {
  constructor(container, labels) {
    super(container);
    this.labels = labels; // { right: HTMLElement, left: HTMLElement }
    this.scene = new THREE.Scene();
    this.scene.environment = this.envMap;
    addLights(this.scene);
    this.camera = new THREE.PerspectiveCamera(30, 1, 1, 3000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.minDistance = 150;
    this.controls.maxDistance = 800;
    this.controls.rotateSpeed = 0.8;
    this.glasses = new THREE.Group();
    this.scene.add(this.glasses);
    this.materials = lensMaterials(this.envMap);
    this.frameMats = {
      acetate: new THREE.MeshPhysicalMaterial({
        color: COLORS.acetate, roughness: 0.32, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.2, envMapIntensity: 0.7,
      }),
      titanium: new THREE.MeshStandardMaterial({ color: COLORS.titanium, roughness: 0.28, metalness: 0.9, envMapIntensity: 1 }),
    };
    this.markerMat = new THREE.MeshBasicMaterial({ color: COLORS.marker });
    this.crossMat = new THREE.MeshBasicMaterial({ color: COLORS.navy });
    this.labelAnchors = [];
    this.fitted = false;
    this._v = new THREE.Vector3();
  }

  /**
   * @param {{left:object,right:object,material:'acetate'|'titanium',shape:string,pd?:number}} cfg
   *   pd = pupillary distance (mm); each optical centre sits pd / 2 from the bridge centre
   */
  setConfig({ left, right, material, shape, pd = STANDARD.pd }) {
    disposeGroup(this.glasses);
    const outline = SHAPES[shape];
    const style = FRAME_STYLES[material];
    const frameMat = this.frameMats[material];
    // optical centre relative to the lens outline centre (canonical: -x = nasal)
    const oc = { x: pd / 2 - LENS_SPACING, y: 0 };
    this.labelAnchors = [];

    // wearer's right lens on viewer's left (x < 0, mirrored), left lens on x > 0
    const sides = [
      { key: 'right', lens: right, cx: -LENS_SPACING, mirror: -1 },
      { key: 'left', lens: left, cx: LENS_SPACING, mirror: 1 },
    ];
    const info = {};
    const rims = {};

    for (const side of sides) {
      const g = new THREE.Group();
      g.position.x = side.cx;
      this.glasses.add(g);

      // The frame keeps a fixed shape; each lens is moved forward/back so its edge
      // sits in the rim. Lens and "+" marker live in `seat`, which carries that shift.
      const seat = new THREE.Group();
      seat.position.z = lensSeatOffset({ outline, lens: side.lens, oc });
      g.add(seat);

      const built = buildLens({ outline, lens: side.lens, oc, mirror: side.mirror });
      seat.add(makeLensObject(built, this.materials));

      const rim = buildRim({ outline, mirror: side.mirror, style });
      g.add(new THREE.Mesh(rim.geometry, frameMat));
      rims[side.key] = { rim, group: g, side };

      // "+" optical centre marker on the lens front
      const ocX = side.mirror * oc.x;
      const cross = new THREE.Group();
      const arm = new THREE.BoxGeometry(4.2, 0.45, 0.1);
      cross.add(new THREE.Mesh(arm, this.crossMat));
      const arm2 = new THREE.Mesh(arm, this.crossMat);
      arm2.rotation.z = Math.PI / 2;
      cross.add(arm2);
      cross.position.set(ocX, oc.y, side.lens.frontZ(0) + 0.12);
      seat.add(cross);

      // red dot where the lens edge is thickest
      const dotPos = rim.pointAt(built.maxEdge.theta, 0.5, 'front');
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 12), this.markerMat);
      dot.position.copy(dotPos).add(new THREE.Vector3(0, 0, 0.25));
      g.add(dot);

      // label anchor under the lens
      const bottomR = outline(-Math.PI / 2) + style.rim + 7;
      this.labelAnchors.push({ el: this.labels[side.key], pos: new THREE.Vector3(side.cx, -bottomR, 0) });

      info[side.key] = { maxEdge: built.maxEdge.t, minEdge: built.minEdge.t, center: side.lens.ct };
    }

    const doubleBridge = DOUBLE_BRIDGE_SHAPES.includes(shape);
    this.addBridge(rims, outline, style, frameMat, material, doubleBridge);
    if (doubleBridge) this.addTopBar(rims, outline, style, frameMat, material);
    this.addTemples(rims, outline, style, frameMat);
    if (material === 'titanium') this.addNosePads(rims, outline, frameMat);
    return info;
  }

  /** world-space point on a rim */
  rimPoint(r, t, along, face) {
    return r.rim.pointAt(t, along, face).add(r.group.position);
  }

  /**
   * Nose bridge. With a double bridge (top bar carries the look) it is a
   * thin, almost straight bar, like the metal lower bridge on navigator frames.
   */
  addBridge(rims, outline, style, mat, material, thin = false) {
    const t = THREE.MathUtils.degToRad(160); // upper-nasal, canonical
    const a = this.rimPoint(rims.right, t, 0.7, 'front');
    const b = this.rimPoint(rims.left, t, 0.7, 'front');
    const zMid = (a.z + b.z) / 2 - style.depth / 2;
    a.z = b.z = zMid;
    const lift = thin ? Math.min(style.bridgeLift, 1) : style.bridgeLift;
    const bulge = Math.min(2, lift * 0.4); // forward bow, smaller for flat bridges
    const curve = new THREE.CatmullRomCurve3([
      a,
      new THREE.Vector3(a.x * 0.45, a.y + lift * 0.8, zMid + bulge * 0.75),
      new THREE.Vector3(0, a.y + lift, zMid + bulge),
      new THREE.Vector3(b.x * 0.45, b.y + lift * 0.8, zMid + bulge * 0.75),
      b,
    ]);
    const radius = thin ? Math.min(style.bridge, 0.9) : style.bridge;
    const geo = new THREE.TubeGeometry(curve, 48, radius, 12, false);
    const mesh = new THREE.Mesh(geo, mat);
    if (material === 'acetate' && !thin) mesh.scale.z = 1.6; // flatter, wider acetate bridge
    this.glasses.add(mesh);
  }

  /**
   * Straight brow bar across the top of the rims (double bridge).
   * It sits on the rims' top band, so the top line of the frame runs straight through.
   */
  addTopBar(rims, outline, style, mat, material) {
    const t = THREE.MathUtils.degToRad(120); // upper-nasal corner, canonical
    const a = this.rimPoint(rims.right, t, 0.5, 'front');
    const b = this.rimPoint(rims.left, t, 0.5, 'front');
    const y = outline(Math.PI / 2) + style.rim * 0.5; // middle of the rim's top band
    const zMid = (a.z + b.z) / 2 - style.depth / 2;
    a.set(a.x - 1, y, zMid); // tuck the ends into the rims
    b.set(b.x + 1, y, zMid);
    const curve = new THREE.CatmullRomCurve3([a, new THREE.Vector3(0, y, zMid + 0.8), b]);
    // acetate: as tall as the rim band; titanium: a wire like the rest of the frame
    const radius = material === 'acetate' ? style.rim * 0.5 : style.bridge;
    this.glasses.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 32, radius, 12, false), mat));
  }

  addTemples(rims, outline, style, mat) {
    const t = THREE.MathUtils.degToRad(12); // upper-temporal, canonical
    for (const key of ['right', 'left']) {
      const r = rims[key];
      const sx = r.side.mirror; // +1 on viewer's right, -1 on viewer's left
      const hinge = this.rimPoint(r, t, 0.85, 'back');
      // end piece
      const end = new THREE.Mesh(
        new THREE.BoxGeometry(style.rim + 3, style.temple * 3.2, style.depth + 4),
        mat
      );
      end.position.set(hinge.x + sx * 1.5, hinge.y, hinge.z + 1);
      this.glasses.add(end);
      // temple arm, opened, going back towards the ears and bending down
      const p0 = new THREE.Vector3(hinge.x + sx * 3, hinge.y, hinge.z - 1);
      const pts = [
        p0,
        new THREE.Vector3(p0.x + sx * 4, p0.y, p0.z - 18),
        new THREE.Vector3(p0.x + sx * 7, p0.y - 1, p0.z - 70),
        new THREE.Vector3(p0.x + sx * 7.5, p0.y - 3, p0.z - 100),
        new THREE.Vector3(p0.x + sx * 6, p0.y - 14, p0.z - 118),
        new THREE.Vector3(p0.x + sx * 4, p0.y - 32, p0.z - 130),
      ];
      const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, style.temple, 10, false);
      this.glasses.add(new THREE.Mesh(geo, mat));
    }
  }

  addNosePads(rims, outline, mat) {
    const t = THREE.MathUtils.degToRad(215); // lower-nasal
    for (const key of ['right', 'left']) {
      const r = rims[key];
      const p = this.rimPoint(r, t, -0.6, 'back');
      const pad = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshPhysicalMaterial({
        color: 0xe8eef2, roughness: 0.2, transmission: 0, transparent: true, opacity: 0.85,
      }));
      pad.scale.set(2.2, 4.2, 1);
      pad.position.set(p.x - r.side.mirror * 2, p.y, p.z - 4);
      pad.rotation.y = r.side.mirror * 0.6;
      this.glasses.add(pad);
      const armCurve = new THREE.CatmullRomCurve3([
        this.rimPoint(r, t, 0, 'back'),
        pad.position.clone().add(new THREE.Vector3(r.side.mirror * 1.5, 1, 1)),
      ]);
      this.glasses.add(new THREE.Mesh(new THREE.TubeGeometry(armCurve, 8, 0.35, 6, false), mat));
    }
  }

  resize() {
    const { w, h } = this.size();
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const d = fitDistance(this.camera, 150);
    const target = new THREE.Vector3(0, -6, -32);
    if (!this.fitted) {
      placeCamera(this.camera, this.controls, { azimuth: -42, elevation: 18, distance: d, target });
      this.fitted = true;
    } else {
      const dir = this.camera.position.clone().sub(this.controls.target).normalize();
      this.camera.position.copy(this.controls.target).addScaledVector(dir, d);
    }
  }

  tick() {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    // keep the "Right" / "Left" labels under their lenses
    const { w, h } = this.size();
    for (const { el, pos } of this.labelAnchors) {
      if (!el) continue;
      this._v.copy(pos).project(this.camera);
      el.style.transform = `translate(-50%, -50%) translate(${((this._v.x + 1) / 2) * w}px, ${((1 - this._v.y) / 2) * h}px)`;
    }
  }
}
