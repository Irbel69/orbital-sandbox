# CLAUDE.md

## What this is

A 2D Newtonian N-body simulator of the Solar System that runs in the browser. The owner wrote it in high school (commits from Dec 2022 to Nov 2023), before AI coding tools existed. It is plain HTML, CSS and JavaScript with no build step and no dependencies apart from Bootstrap 5 and Google Fonts, both loaded from CDNs.

**Status:** legacy. The plan is to build a 3D sandbox in the style of Universe Sandbox and keep this code in the repo as a preserved original (see `docs/plans/` once it exists). Do not refactor the legacy code; it stays as it is for historical value.

## Running

Open `index.html` in a browser, or serve the folder (for example `npx serve .`). There are no tests, no linter and no package.json.

## Files

| File | Role |
|---|---|
| `index.html` | Canvas, slide-out side menu, speed slider, play/pause, "Colider" and "Real Size Radius" checkboxes, zoom buttons. `<body onload="main()">` starts the loop. |
| `app.js` | Everything core: constants (`G`, `AU`, `SCALE = 200/AU` px per metre), the `Planet` class (physics and drawing), the 9 bodies, the render loop, pan and zoom via `ctx.translate/scale`. |
| `menu.js` | Builds a Bootstrap accordion per planet (mass input with a unit selector in kg or other planets' masses, speed input in km/s), play/pause, checkbox handlers. |
| `generalFunction.js` | Hold-to-repeat for the +/- buttons (`start`/`end`). |
| `frameCounter.js` | Every 200 ms, refreshes the "1 second = N days" label from `FPS` and `TIMESTEP`. |
| `styles.css` | Page layout, menu and a CSS parallax starfield (`#stars`, `#stars2`, `#stars3`). |
| `panelStyles.css` | Accordion and input styling. |

Scripts are classic globals loaded in order: `app.js` → `menu.js` → `generalFunction.js` → `frameCounter.js`. They share state through globals (`planets`, `TIMESTEP`, `FPS`, `colider`, `scale`, `posX/posY`).

## Physics model (as implemented)

- SI units throughout (m, kg, s). Pairwise Newtonian gravity, O(n²), one `TIMESTEP` (default 86400 s) **per animation frame**, so simulated speed depends on the frame rate.
- Integration is semi-implicit Euler, applied body by body **in place**: later bodies in the array see positions already updated this frame, so the step is not symmetric and energy drifts.
- Initial state: every body sits on the x-axis with a circular velocity from Kepler's third law, `T = sqrt(4π²|x|³ / (G·M))`. `M` is hardcoded as `1.968e30`, which is not the `1.98892e30` used for the Sun.
- Collisions (when "Colider" is checked): when distance < `(r1 + r2)^1.15`, the heavier body absorbs the lighter body's mass. Momentum is not conserved, and the body is spliced out of `planets` during iteration.
- Display radius is log-scaled from mass; "Real Size Radius" switches to `SCALE * radius`.

## Known quirks (leave them alone in the legacy code)

- `<title>` is "Document"; there is no README.
- `menu.js` `values.Uranus` is `8681e25` (it should be `8.681e25`).
- The `FPS` global starts out `undefined`.
- Window resize handling is commented out.
- The planet velocity in the UI is written to the DOM inside the physics loop (`updatePosition`).

## Conventions for new work

- The new simulator lives apart from the legacy code; never mix the two.
- Commit and push only when asked. The default branch is `master`.
