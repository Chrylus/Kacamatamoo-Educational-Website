# Kacamatamoo Educational Website

Interactive tools that explain eyeglasses. Each tool is its own page with a shared navbar.

| Tool | Page |
|---|---|
| Lens Thickness – compare lens thickness by sphere, cylinder and index, in 3D | `lens_thickness.html` |

## Live site

**https://edu.kacamatamoo.co.id/lens_thickness**

Hosted on GitHub Pages (repository `Chrylus/Kacamatamoo-Educational-Website`, branch `main`, root folder).
The `CNAME` file holds the domain; Cloudflare DNS has `CNAME edu → chrylus.github.io`.
To update the live site: commit and push to `main` (e.g. with GitHub Desktop); it goes live in 1–2 minutes.
Pages are linked without `.html` (`lens_thickness`); `js/navbar.js` adds `.html` automatically when running locally.

## Run it locally

The pages use JavaScript modules, so they must be served over `http://`; opening an `.html` file by double-click won't work.

**VS Code (easiest):** install the **Live Server** extension, then click **Go Live** in the bottom bar.
The workspace's `.vscode/settings.json` points Live Server at this folder.

Or, from this folder, run **one** of these and open http://localhost:8000:

```bash
python3 -m http.server 8000   # Python
npx serve .                   # Node
```

No install or build step needed. Three.js is included in `vendor/`, so it works offline
(only the Google Fonts need internet; it falls back to system fonts without it).

## Project structure

```
index.html                 entry point (currently redirects to lens_thickness.html)
lens_thickness.html        Lens Thickness page
_template.html             starter for a new feature page (copy it)

css/base.css               shared: brand colours (:root), fonts, navbar, page, cards, buttons
css/lens-thickness.css     Lens Thickness page only

js/navbar.js               shared navbar for every page (nav links list + full screen button)
js/lens-thickness/
  main.js                  UI state, sliders, toggles
  optics.js                thickness maths (sphere + cylinder + index -> lens surfaces)
  geometry.js              3D lens mesh, frame shapes (round/square/cateye/aviator), rims
  viewers.js               Three.js scenes: side-by-side lenses and glasses-in-frame

assets/                    logo and images
vendor/three/              Three.js r187 (+ OrbitControls, RoomEnvironment)
```

## Adding a new feature page

1. Copy `_template.html` to e.g. `uv-protection.html`, and replace `my-feature` with `uv-protection`.
2. Create `css/uv-protection.css` and `js/uv-protection/main.js` for that page's own styles and code.
3. Add one line to `NAV_LINKS` in `js/navbar.js`:
   `{ id: 'uv-protection', label: 'UV Protection', href: 'uv-protection.html' }`

Every page shows the new tab automatically.

**Screen sizes:** the site is designed for desktop at 1920×1080 and 1366×768 with no page scrollbar.
Pages opt in with `<body class="fit-screen">` (rules in `css/base.css`); shorter screens get a slimmer
navbar and tighter spacing via `max-height` media queries. Phones and small windows scroll normally. Put anything more than one page needs in
`css/base.css`, or in a shared file under `js/`.

## Lens Thickness: how thickness is calculated (simplified)

Edge thickness uses the standard optician's formula (RUMUS), `edgeThickness` in `optics.js`:

```
ET = CT − (F × r × r) ÷ 2(n − 1)        (r in metres)
ET = CT − (F × r × r) ÷ 2000(n − 1)     (r in mm, as used in the code)
```

- **CT**: centre thickness per index: 1.50 → 2.0 mm, 1.56 → 1.8, 1.60 → 1.5, 1.67 → 1.4, 1.74 → 1.3 (edit `CENTER_THICKNESS`).
- **n**: lens index.
- **F**: power in that direction. Along the cylinder axis F = sphere; 90° away F = sphere + cylinder;
  in between `sphere + cylinder · sin²(direction − axis)`. The axis is fixed at 180 (`CYL_AXIS`), so
  left/right edges use the sphere and top/bottom edges use sphere + cylinder.
- **r**: distance from the optical centre to the edge (mm).

Example (matches the RUMUS spreadsheet): -8.00 / -4.00 × 180, n 1.67, CT 1.30, frame size 55, bridge 15, PD 64.
Decentration = (55 + 15 − 64) ÷ 2 = 3 mm, so temporal r = 27.5 + 3 = 30.5 and nasal r = 27.5 − 3 = 24.5.
Temporal ET = 1.30 + 8 × 30.5² ÷ 1340 = 6.85 mm; nasal ET = 1.30 + 8 × 24.5² ÷ 1340 = 4.88 mm.

The 3D model follows the same formula: its surfaces use the formula's curve depth `F × r² ÷ 2000(n − 1)`,
so the thickness at every point of the model equals ET there. The front base curve (`baseCurveFor`)
only changes how curved the lens looks, not its thickness.

Lens Only mode uses a 70 mm round lens (`LENS_ONLY_DIAMETER` in `geometry.js`), so its edge thickness
is measured 35 mm from the centre. In a Frame mode uses the actual frame shape with the optical
centre 3 mm nasal (PD 62 mm), so the temporal edge is the thickest – marked with a red dot.
This is a visual guide, not lab surfacing software.

## Easy things to tweak

Paths under `js/lens-thickness/` are shortened to `lt/`.

| What | Where |
|---|---|
| Add a page to the navbar | `NAV_LINKS` in `js/navbar.js` |
| Brand colours, fonts | `:root` in `css/base.css` |
| Default prescriptions | `state` in `lt/main.js` (+ slider `value` in `lens_thickness.html`) |
| Sphere / cylinder range / step | slider `min`/`max` in `lens_thickness.html`, `POWER_STEP` in `lt/main.js` |
| Cylinder axis | `CYL_AXIS` in `lt/optics.js` |
| Frame shapes & sizes | `SHAPES` in `lt/geometry.js` |
| Which shapes have a double bridge (top bar) | `DOUBLE_BRIDGE_SHAPES` in `lt/viewers.js` |
| Acetate vs titanium thickness, bridge curve | `FRAME_STYLES` in `lt/geometry.js` |
| Frame front curve (fixed, lenses are fitted into it) | `FRAME_BASE_CURVE` in `lt/geometry.js` |
| Lens / frame colours | `COLORS` in `lt/viewers.js` |
| Which lens sits on which side in frame view | `sides` in `FrameViewer.setConfig` (`lt/viewers.js`) |
