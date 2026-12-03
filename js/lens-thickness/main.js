import { INDICES, CYL_AXIS, makeLens, edgeThickness, formatSphere } from './optics.js';
import { DualLensViewer, FrameViewer } from './viewers.js';
import { LENS_ONLY_DIAMETER } from './geometry.js';

/* ------------------------------------------------------------------ *
 * State
 * ------------------------------------------------------------------ */

const POWER_STEP = 0.25; // slider value × 0.25 = dioptres (sphere and cylinder)

const state = {
  mode: 'lens', // 'lens' | 'frame'
  material: 'acetate',
  shape: 'round',
  eyes: {
    left: { sphere: -5.0, cylinder: 0, index: 1.74 },
    right: { sphere: -2.5, cylinder: 0, index: 1.5 },
  },
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const mm = (v) => `${v.toFixed(1)} mm`;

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

for (const card of $$('.rx')) {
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

  // power sliders (sphere, cylinder) – data-key says which value each one sets
  for (const slider of $$('input.power', card)) {
    const key = slider.dataset.key;
    const bubble = $(`.slider-bubble[for="${slider.id}"]`, card);
    slider.value = Math.round(-state.eyes[eye][key] / POWER_STEP);
    slider.addEventListener('input', () => {
      state.eyes[eye][key] = -Number(slider.value) * POWER_STEP;
      positionBubble(slider, bubble);
      update();
    });
    positionBubble(slider, bubble);
  }
}

function syncIndexButtons(group, value) {
  for (const b of $$('.index-btn', group)) {
    const on = Number(b.dataset.value) === value;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-checked', on);
  }
}

function positionBubble(slider, bubble) {
  const min = Number(slider.min), max = Number(slider.max);
  const pct = (Number(slider.value) - min) / (max - min);
  const thumb = 16;
  bubble.style.left = `calc(${pct * 100}% + ${thumb / 2 - pct * thumb}px)`;
  const v = formatSphere(-Number(slider.value) * POWER_STEP);
  bubble.textContent = v;
  slider.setAttribute('aria-valuetext', `${v} dioptres`);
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
  const lensFor = ({ sphere, index, cylinder }) => makeLens(sphere, index, cylinder);
  const left = lensFor(state.eyes.left);
  const right = lensFor(state.eyes.right);
  writeInfoExample({ left, right });

  if (state.mode === 'lens') {
    const [l, r] = lensViewer.setLenses([left, right]);
    writeLensInfo('left', state.eyes.left, l);
    writeLensInfo('right', state.eyes.right, r);
  } else {
    const info = frameViewer.setConfig({ left, right, material: state.material, shape: state.shape });
    for (const eye of ['left', 'right']) {
      const { index } = state.eyes[eye];
      $(`.frame-readout [data-eye="${eye}"] strong`).textContent =
        `${rxText(state.eyes[eye])} · ${index.toFixed(2)} → edge up to ${mm(info[eye].maxEdge)}`;
    }
  }
}

function writeLensInfo(eye, rx, thick) {
  const box = $(`.lens-info[data-eye="${eye}"]`);
  $('.lens-index', box).textContent = `${rx.index.toFixed(2)} · INDEX · Ø ${LENS_ONLY_DIAMETER} MM`;
  $('.lens-sphere', box).textContent = rx.cylinder
    ? `${formatSphere(rx.sphere)} Sph  ${formatSphere(rx.cylinder)} Cyl`
    : `${formatSphere(rx.sphere)}  Sphere`;
  $('.lens-thick', box).textContent = `Edge ${mm(thick.edge)} · Centre ${mm(thick.center)}`;
}

/** "-5.00" or, with cylinder, "-5.00 / -1.50 × 180" (standard Rx notation). */
function rxText({ sphere, cylinder }) {
  return cylinder
    ? `${formatSphere(sphere)} / ${formatSphere(cylinder)} × ${CYL_AXIS}`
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

/** Worked example for the round Lens Only lens, at its edge (r = diameter / 2). */
function writeInfoExample(lenses) {
  const r = LENS_ONLY_DIAMETER / 2;
  const f2 = (v) => v.toFixed(2);
  const sum = (ct, F, n) =>
    `${f2(ct)} − (${f2(F)} × ${r} × ${r}) ÷ 2000(${n.toFixed(2)} − 1) = <b>${f2(edgeThickness(ct, F, r, n))} mm</b>`;
  const rows = ['left', 'right'].map((eye) => {
    const L = lenses[eye];
    const n = L.index;
    const name = eye === 'left' ? 'Left' : 'Right';
    const lines = [`ET = ${sum(L.ct, L.sphere, n)}${L.cylinder ? ' (left/right edge, F = Sphere)' : ''}`];
    if (L.cylinder) {
      lines.push(`ET = ${sum(L.ct, L.sphere + L.cylinder, n)} (top/bottom edge, F = Sphere + Cylinder)`);
    }
    return `<p><b>${name}</b> · ${rxText(state.eyes[eye])} · n ${n.toFixed(2)} · CT ${f2(L.ct)} mm<br>${lines.join('<br>')}</p>`;
  });
  $('#infoExample').innerHTML =
    `<h5>Your lenses, ${LENS_ONLY_DIAMETER} mm round (r = ${r} mm)</h5>${rows.join('')}` +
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
