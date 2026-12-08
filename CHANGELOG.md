# Changelog

## v2.0.0 — Orbital Sandbox (2026-12-08)

A rewrite from scratch: a 3D gravity sandbox in TypeScript, Three.js and React. The 2022 original stays playable at `/legacy/`.

### Physics (M1)
- N-body engine in SI units, ecliptic J2000 frame, Yoshida fourth-order symplectic integrator with an adaptive step.
- Solar System at J2000 from JPL's approximate elements, tested against a JPL Horizons fixture.
- Hill-sphere hierarchy (every body's gravitational parent) and osculating orbital elements.

### 3D view (M2, M3)
- The simulation runs in a Web Worker and streams transferable frames; the main thread interpolates along orbital arcs.
- Floating origin and logarithmic depth buffer, from a landed camera to galactic distances.
- Textured bodies with IAU orientation, Earth's clouds and night lights, atmospheres, Saturn's rings, bloom, a Milky Way sky, labels, trails, icon and true scale.

### Control (M4, M5b)
- Time bar (1 s/s to 10 Myr/s), body tree, inspector with live elements and editable mass, radius and speed.
- Camera modes: locked orbit with fly-to, free flight (WASD), landing on a surface.
- Overlays: orbits, habitable zones, polar grid. Undo and redo. Universe Sandbox–style key bindings and a help overlay.

### Create and collide (M5)
- Place bodies from six templates; drag to throw, with a predicted trajectory and impact marker.
- Merging collisions with a sort-and-sweep broadphase, impact flashes and debris particles.

### Scenarios, rewind, share (M6)
- Scenarios: Solar System, Earth and Moon, binary star, rogue planet, small galaxy (400 star clouds), and the 2022 layout.
- Rewind scrubber over one snapshot per second of play.
- Share a scene as a link, save it in the browser, export and import JSON.

### Polish (M7)
- Responsive layout from 390 px phones to desktop, safe-area insets, touch buttons for keyboard-only actions.
- Page metadata, Open Graph preview, favicon, loading indicator.
- Portfolio README with screenshots and a GIF; this changelog.

## v1-legacy — the original 2D simulator (2022–2023)

Tag `v1-legacy` (last commit 2023-11-12). Written in high school, before AI coding tools, in plain JavaScript on a 2D canvas.

- Newtonian gravity for the Sun and the eight planets.
- Edit each planet's mass (in kg or in other planets' masses) and speed.
- Time speed control, pan and zoom, optional collisions and real-size radii.

Kept unmodified in [`legacy/`](legacy/).
