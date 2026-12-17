import {
  INDICES, DEFAULT_AXIS, STANDARD, DECENTRATION, EDGE_DISTANCE,
  makeLens, curveRadius, sagitta, kombinasi, formatSphere, formatAxis,
} from './optics.js';
import { DualLensViewer, FrameViewer, frameSize } from './viewers.js';
import { LENS_ONLY_DIAMETER } from './geometry.js';

/* ------------------------------------------------------------------ *
 * State
 * ------------------------------------------------------------------ */

const POWER_STEP = 0.25; // slider value × 0.25 = dioptres (sphere and cylinder)

/** How each slider maps to its value (data-key on the input). */
const SLIDERS = {
  sphere: { toValue: (s) => -s * POWER_STEP, toSlider: (v) => Math.round(-v / POWER_STEP), format: formatSphere, unit: 'dioptres' },
  cylinder: { toValue: (s) => -s * POWER_STEP, toSlider: (v) => Math.round(-v / POWER_STEP), format: formatSphere, unit: 'dioptres' },
  axis: { toValue: (s) => s, toSlider: (v) => v, format: formatAxis, unit: 'degrees' },
  pd: { toValue: (s) => s, toSlider: (v) => v, format: (v) => `${Math.round(v)} mm`, unit: '' },
};

const state = {
  mode: 'lens', // 'lens' | 'frame'
  material: 'acetate',
  shape: 'round',
  pd: STANDARD.pd, // In a Frame only; Lens Only keeps the fixed PD 64
  eyes: {
    left: { sphere: -5.0, cylinder: 0, axis: DEFAULT_AXIS, index: 1.74 },
    right: { sphere: -2.5, cylinder: 0, axis: DEFAULT_AXIS, index: 1.5 },
  },
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const mm = (v) => `${v.toFixed(2)} mm`;

/* ------------------------------------------------------------------ *
 * Viewers
 * ------------------------------------------------------------------ */

const layout = $('#layout');
const lensViewer = new DualLensViewer($('#lensCanvas'));
const frameViewer = new FrameViewer($('#frameCanvas'), {
  right: $('#labelRight'),
  left: $('#labelLeft'),
});

/* ------------------------------------------------------------------ *
 * Prescription controls
 * ------------------------------------------------------------------ */

for (const card of $$('.rx[data-eye]')) {
  const eye = card.dataset.eye;
  const group = $('.index-group', card);

  // index buttons
  for (const n of INDICES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'index-btn';
    b.textContent = n.toFixed(2);
    b.dataset.value = n;
    b.setAttribute('role', 'radio');
    b.addEventListener('click', () => {
      state.eyes[eye].index = n;
      syncIndexButtons(group, n);
      update();
    });
    group.appendChild(b);
  }
  syncIndexButtons(group, state.eyes[eye].index);

  // sliders (sphere, cylinder, axis) – data-key says which value each one sets
  for (const slider of $$('input.power', card)) {
    const key = slider.dataset.key;
    const conf = SLIDERS[key];
    const bubble = $(`.slider-bubble[for="${slider.id}"]`, card);
    slider.value = conf.toSlider(state.eyes[eye][key]);
    slider.addEventListener('input', () => {
      state.eyes[eye][key] = conf.toValue(Number(slider.value));
      positionBubble(slider, bubble, conf);
      update();
    });
    positionBubble(slider, bubble, conf);
  }
}

// PD slider (In a Frame): moves the optical centres, so the thickest edge changes
{
  const slider = $('#pd');
  const bubble = $('.slider-bubble[for="pd"]');
  const conf = SLIDERS.pd;
  slider.value = state.pd;
  slider.addEventListener('input', () => {
    state.pd = Number(slider.value);
    positionBubble(slider, bubble, conf);
    update();
  });
  positionBubble(slider, bubble, conf);
}

function syncIndexButtons(group, value) {
  for (const b of $$('.index-btn', group)) {
    const on = Number(b.dataset.value) === value;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-checked', on);
  }
}

function positionBubble(slider, bubble, conf) {
  const min = Number(slider.min), max = Number(slider.max);
  const pct = (Number(slider.value) - min) / (max - min);
  const thumb = 16;
  bubble.style.left = `calc(${pct * 100}% + ${thumb / 2 - pct * thumb}px)`;
  const v = conf.format(conf.toValue(Number(slider.value)));
  bubble.textContent = v;
  slider.setAttribute('aria-valuetext', `${v} ${conf.unit}`);
}

/* ------------------------------------------------------------------ *
 * Segmented toggles (mode / material / shape)
 * ------------------------------------------------------------------ */

for (const seg of $$('.seg[data-group]')) {
  const key = seg.dataset.group;
  for (const btn of $$('.seg-btn', seg)) {
    btn.addEventListener('click', () => {
      state[key] = btn.dataset.value;
      $$('.seg-btn', seg).forEach((b) => b.classList.toggle('is-active', b === btn));
      if (key === 'mode') applyMode();
      update();
    });
  }
}

function applyMode() {
  layout.dataset.mode = state.mode;
  // wait one frame so the newly visible container has a size
  requestAnimationFrame(() => {
    lensViewer.setActive(state.mode === 'lens');
    frameViewer.setActive(state.mode === 'frame');
  });
}

/* ------------------------------------------------------------------ *
 * Rebuild 3D + readouts
 * ------------------------------------------------------------------ */

let pending = false;
function update() {
  // coalesce rapid slider events into one rebuild per frame
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    render();
  });
}

function render() {
  const lensFor = ({ sphere, index, cylinder, axis }) => makeLens(sphere, index, cylinder, axis);
  const left = lensFor(state.eyes.left);
  const right = lensFor(state.eyes.right);
  writeInfoExample({ left, right });

  if (state.mode === 'lens') {
    const [l, r] = lensViewer.setLenses([left, right]);
    writeLensInfo('left', state.eyes.left, l);
    writeLensInfo('right', state.eyes.right, r);
  } else {
    const info = frameViewer.setConfig({ left, right, material: state.material, shape: state.shape, pd: state.pd });
    writeFrameSize();
    for (const eye of ['left', 'right']) {
      const { index } = state.eyes[eye];
      $(`.frame-readout [data-eye="${eye}"] strong`).textContent =
        `${rxText(state.eyes[eye])} · ${index.toFixed(2)} → edge up to ${mm(info[eye].maxEdge)}`;
    }
  }
}

/** Frame size "A □ DBL", lens height, and the decentration the chosen PD gives. */
function writeFrameSize() {
  const { a, b, dbl } = frameSize(state.shape);
  const A = Math.round(a), DBL = Math.round(dbl);
  const dec = (A + DBL - state.pd) / 2; // per lens; positive = optical centre moved towards the nose
  const decText = dec === 0 ? 'centred' : `${Math.abs(dec)} mm ${dec > 0 ? 'nasal' : 'temporal'}`;
  $('#frameSize').textContent = `${A} x ${DBL}`;
  $('#frameSizeNote').textContent = `Height ${Math.round(b)} mm · optical centre ${decText}`;
}

function writeLensInfo(eye, rx, thick) {
  const box = $(`.lens-info[data-eye="${eye}"]`);
  $('.lens-index', box).textContent = `${rx.index.toFixed(2)} · INDEX · Ø ${LENS_ONLY_DIAMETER} MM`;
  $('.lens-sphere', box).textContent = rx.cylinder
    ? `${formatSphere(rx.sphere)} Sph  ${formatSphere(rx.cylinder)} Cyl`
    : `${formatSphere(rx.sphere)}  Sphere`;
  $('.lens-thick', box).textContent = `Edge Ø ${LENS_ONLY_DIAMETER} ${mm(thick.edge)} · Centre ${mm(thick.center)}`;
  $('.lens-ring', box).lastChild.textContent = `At ${EDGE_DISTANCE} mm ${mm(thick.ring)}`;
}

/** "-5.00" or, with cylinder, "-5.00 / -1.50 × 180" (standard Rx notation). */
function rxText({ sphere, cylinder, axis }) {
  return cylinder
    ? `${formatSphere(sphere)} / ${formatSphere(cylinder)} × ${Math.round(axis)}`
    : formatSphere(sphere);
}

/* ------------------------------------------------------------------ *
 * Formula panel ("i" button): how edge & centre thickness are calculated,
 * with a worked example using the current prescriptions.
 * ------------------------------------------------------------------ */

const infoBtn = $('#infoBtn');
const infoPanel = $('#infoPanel');

function setInfoOpen(on) {
  infoPanel.hidden = !on;
  infoBtn.setAttribute('aria-expanded', on);
  infoBtn.classList.toggle('is-active', on);
}
infoBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  setInfoOpen(infoPanel.hidden);
});
$('#infoClose').addEventListener('click', () => setInfoOpen(false));
document.addEventListener('click', (e) => {
  if (!infoPanel.hidden && !infoPanel.contains(e.target)) setInfoOpen(false);
});

/** Worked example with the current prescriptions, step by step as in the spreadsheet. */
function writeInfoExample(lenses) {
  const y = EDGE_DISTANCE;
  const yEdge = LENS_ONLY_DIAMETER / 2;
  const f2 = (v) => v.toFixed(2);
  const rows = ['left', 'right'].map((eye) => {
    const L = lenses[eye];
    const n = L.index;
    const name = eye === 'left' ? 'Left' : 'Right';
    const lines = [];
    if (L.cylinder) {
      lines.push(`Power at 180° = ${f2(L.sphere)} + ${f2(L.cylinder)} × sin²(${Math.round(L.axis)}°) = ${f2(kombinasi(L.sphere, L.cylinder, L.axis))} D`);
    }
    lines.push(`F (strongest meridian) = ${f2(L.H)} D`);
    if (L.H) {
      const R = curveRadius(L.H, n);
      const sag = sagitta(L.H, y, n);
      lines.push(`R = (${n.toFixed(2)} − 1) × 1000 ÷ ${f2(Math.abs(L.H))} = ${f2(R)} mm`);
      lines.push(`sag = ${f2(R)} − √(${f2(R)}² − ${y}²) = ${f2(sag)} mm`);
      const sign = L.H < 0 ? '+' : '−';
      lines.push(`Edge at ${y} mm = ${f2(L.ct)} ${sign} ${f2(sag)} = <b>${f2(L.edge)} mm</b> (spreadsheet Edge)`);
      const sag70 = sagitta(L.H, yEdge, n);
      lines.push(`Edge Ø ${LENS_ONLY_DIAMETER} (y = ${yEdge}) = ${f2(L.ct)} ${sign} ${f2(sag70)} = <b>${f2(L.edgeAt(yEdge))} mm</b>`);
    } else {
      lines.push(`Plano: Edge = Centre = <b>${f2(L.ct)} mm</b>`);
    }
    return `<p><b>${name}</b> · ${rxText(L)} · n ${n.toFixed(2)} · Centre ${f2(L.ct)} mm<br>${lines.join('<br>')}</p>`;
  });
  $('#infoExample').innerHTML =
    `<h5>Your lenses (PD ${STANDARD.pd} · Ø ${STANDARD.diameter} mm · decentration ${DECENTRATION} mm · y = ${y} mm, the red ring)</h5>${rows.join('')}` +
    `<p class="info-note">In a Frame uses the same formula at every point of the frame shape; the thickest point is marked with a red dot.</p>`;
}

/* ------------------------------------------------------------------ *
 * Expand the 3D viewer (fills the window below the navbar).
 * Browser full screen lives in js/navbar.js (shared by every page).
 * ------------------------------------------------------------------ */

const viewer = $('.viewer');
const expandBtn = $('#expandBtn');

function placeBelowNavbar() {
  const nav = $('.navbar');
  const top = (nav ? nav.getBoundingClientRect().bottom : 0) + 16;
  viewer.style.setProperty('--expand-top', `${Math.round(top)}px`);
}

function setExpanded(on) {
  if (on) placeBelowNavbar();
  viewer.classList.toggle('is-expanded', on);
  document.body.classList.toggle('viewer-expanded', on);
  expandBtn.setAttribute('aria-pressed', on);
  expandBtn.setAttribute('aria-label', on ? 'Collapse 3D view' : 'Expand 3D view');
  expandBtn.title = on ? 'Collapse' : 'Expand';
}

expandBtn.addEventListener('click', () => setExpanded(!viewer.classList.contains('is-expanded')));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!infoPanel.hidden) setInfoOpen(false); // close the formula panel first
  else if (viewer.classList.contains('is-expanded')) setExpanded(false);
});
window.addEventListener('resize', () => {
  if (viewer.classList.contains('is-expanded')) placeBelowNavbar();
});

/* ------------------------------------------------------------------ *
 * Go
 * ------------------------------------------------------------------ */

applyMode();
render();
