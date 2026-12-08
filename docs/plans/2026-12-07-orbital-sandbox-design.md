# Orbital Sandbox — Design

**Date:** 2026-12-07
**Status:** Approved (brainstorming complete)

## 1. Goal

Turn this repo, a 2D Newtonian Solar System simulator written in high school in 2022 before AI tools existed, into **Orbital Sandbox**: a 3D Newtonian gravity sandbox in the spirit of Universe Sandbox that runs in the browser. Keep the original code in the repo, untouched and playable.

### Decisions

| Topic | Decision |
|---|---|
| Legacy preservation | Same repo, renamed `orbital-sandbox` on GitHub (old links redirect). Tag `v1-legacy` on the last original commit. `git mv` the original into `legacy/` so its history follows it. The new app lives at the root. |
| Scope of v1 | "Solid sandbox": accurate N-body, real Solar System, create and throw bodies, collisions with merging and debris, scenarios, rewind, share by URL. **Out of scope:** climate, temperature, materials, stellar evolution, Roche disruption, black hole visuals. |
| Stack | Vite + TypeScript. Imperative Three.js for the scene, React for the UI only, zustand for UI state, Vitest and Playwright for tests. |
| Visual style | Realistic: Solar System Scope textures (CC BY 4.0, attributed), atmosphere shaders, bloom, Milky Way skybox. |
| UI language | English. |
| Hosting | GitHub Pages: `/` is the 3D sandbox, `/legacy/` the 2022 original. |

## 2. Repository layout and architecture

```
orbital-sandbox/
├─ legacy/              original 2022 code, unchanged, plus a short README
├─ src/
│  ├─ physics/          pure TS, no DOM or Three.js; unit-tested
│  ├─ sim/              Web Worker that owns and steps the physics state
│  ├─ render/           Three.js scene, camera, trails, materials
│  ├─ ui/               React panels, time bar, scenario menu
│  ├─ scenarios/        scenario definitions (Solar System J2000, binary, ...)
│  └─ main.tsx
├─ public/textures/     CC BY 4.0 textures
├─ docs/plans/
├─ .github/workflows/   CI + Pages deploy
└─ README.md            demo, GIF, "Origin" section linking to /legacy/
```

### Data flow

1. **The physics worker** owns the state (SI-unit `Float64Array`s) and steps it with fixed sub-steps, so simulated time no longer depends on frame rate. In the legacy code it does.
2. **Each frame** the worker posts a snapshot as a transferable buffer, with no copy. The main thread interpolates between the last two snapshots.
3. **The UI sends commands** to the worker: `addBody`, `removeBody`, `setBodyProps`, `setTimeScale`, `loadScenario`, `rewindTo`, `predictTrajectory`.
4. **The renderer** only reads snapshots. It never mutates simulation state.
5. **React** holds UI state only (selection, time scale, toggles) and never touches the scene per frame.

## 3. Physics engine (`src/physics/`)

- **State:** structure of arrays (`x, y, z, vx, vy, vz, mass, radius` as `Float64Array`, plus `id` and `flags`). SI units, `G = 6.67430e-11` (CODATA 2018).
- **Body kinds:**
  - *Massive* bodies attract each other.
  - *Test particles* (debris) feel gravity from massive bodies but exert none, which costs O(N·M).
- **Integrator:** leapfrog kick-drift-kick (symplectic), with Yoshida 4th-order composition. Direct pairwise gravity, each pair computed once and applied as ±F, with a target of about 2,000 massive bodies. Each scenario can set a softening length ε (used by the galaxy).
- **Time stepping:**
  - Each scenario sets a base `dt` (for example 1 h for the Solar System with the Moon).
  - Time warp sets the number of sub-steps per frame, within a budget of about 8 ms per frame.
  - When the budget is not enough, `dt` grows up to a stability cap: `dt ≤ shortest orbital period / 200`.
  - The UI always shows the **achieved** warp, not the requested one.
- **Collisions:**
  - Detected each sub-step with a swept closest-approach test, so fast bodies can't tunnel through each other.
  - **Merge:** conserves mass and linear momentum (centre-of-mass position and velocity), with `r = ∛(r₁³ + r₂³)`.
  - **Debris:** when impact energy is above a threshold, spawn K test particles (K grows with log(energy), with a global cap of about 5,000).
    - They are ejected in a cone around the impact normal at roughly the escape velocity of the merged body.
    - They are removed on impact or when their lifetime ends.
    - They are not counted in the mass budget.
- **Rewind:** a ring buffer of full-state snapshots, one per real second, about 300 at most. Rewinding restores a snapshot; there is no backward integration, because collisions are irreversible.
- **Diagnostics:** total energy, linear momentum and angular momentum, shown in a debug overlay and checked by the tests.
- **Ephemerides:** J2000 Keplerian elements (JPL approximate elements for the planets, published elements for the major moons) converted to barycentric state vectors.

## 4. Rendering and camera (`src/render/`)

- **Depth and precision:**
  - Three.js `WebGLRenderer` with a **logarithmic depth buffer**.
  - **Floating origin:** body minus focus is computed in float64 on the CPU each frame and only then written to float32, so the camera stays near the origin.
- **Known bodies:**
  - Real textures, axial tilt and sidereal rotation.
  - Earth has day, night, cloud and specular maps.
  - Saturn has alpha-textured rings.
  - Fresnel atmosphere shader on Earth, Venus, Mars and the gas giants.
- **Stars:** emissive material, UnrealBloomPass, and one point light per star (4 at most).
- **User-created bodies:** procedural material by type (rocky, icy, gaseous or star), inferred from mass and density.
- **Debris and galaxy:** `Points` or `InstancedMesh` with a custom shader, drawn in a single draw call.
- **Scale modes:**
  - *Real*: true radii.
  - *Visual* (the default): a minimum on-screen diameter of about 6 px (a 3 px radius), with markers and labels. Labels use CSS2DRenderer, with decluttering that hides moons when their parent is tiny on screen.
- **Trails:**
  - A per-body ring buffer with an alpha gradient.
  - **Selectable reference frame:** the Sun, or the focused body.
  - Points are stored relative to an anchor and only the mesh offset moves each frame.
- **Camera:**
  - Custom orbit controller around the focus, with exponential zoom.
  - Minimum distance 1.5 × body radius, maximum about 1e15 m.
  - Smooth fly-to with log-interpolated distance.
  - Following a body comes free with the floating origin.
- **Background:** Milky Way skybox (Solar System Scope, 8K).

## 5. UI and interaction (`src/ui/`)

- **Top bar:** scenarios, Share, Save/Load, Settings (scale mode, trails, labels, trail reference frame).
- **Bottom time bar:**
  - Play/pause.
  - Logarithmic warp slider, from 1 s/s to about 100 yr/s.
  - Achieved-warp readout, a nod to the legacy "1 second = N days".
  - Simulated date.
  - Rewind scrubber.
- **Left panel:** hierarchical body tree. Each body's parent is the one whose Hill sphere contains it, so the tree updates by itself on capture or escape.
- **Right panel (inspector):**
  - Name, mass, radius, density, velocity relative to the parent.
  - Live orbital elements (a, e, i, period).
  - The mass unit can be kg, M⊕, M♃ or M☉, a nod to the legacy unit selector.
  - Actions: focus, duplicate, delete.
- **Create and throw:**
  1. Pick a template: asteroid, moon, rocky planet, Jupiter, red dwarf, Sun-like star or custom.
  2. Click to place it. A grid on the focused body's orbital plane is shown while placing.
  3. Drag to set the velocity vector, with a **live predicted trajectory** computed by the worker.
  4. A "Circular orbit" button sets the circular velocity around the dominant body.
- **Scenarios:**
  - Solar System (J2000, with the major moons).
  - Earth–Moon.
  - Binary star with a circumbinary planet.
  - Rogue planet (5 M♃) crossing the Solar System.
  - Small galaxy (about 1,500 softened stars around a massive core).
  - **Legacy 2022**: the original initial conditions (all planets on the x-axis, circular Kepler velocities).
- **Persistence:** state (bodies, settings, camera) serialized to JSON, compressed with lz-string into the URL `#hash`. Also saved to localStorage and available as JSON export and import.
- **Shortcuts:** `Space` pause, `,` and `.` warp, `F` focus, `Delete` remove, `Esc` cancel.
- **Touch:** orbit and pinch-zoom. Panels collapse on mobile.

## 6. Testing and deployment

### Physics unit tests (Vitest)

- Circular two-body period matches Kepler (relative error < 1e-6 after 100 orbits).
- Energy drift < 1e-8 after 1,000 orbits.
- Linear and angular momentum conserved to machine precision.
- Merging conserves mass and momentum.
- Anti-tunneling: a projectile at 100 km/s cannot pass through Earth.
- Earth's J2000 state matches JPL Horizons fixtures, which are stored as JSON in the repo.
- Earth stays close to its Horizons position after one simulated year.
- URL serialization round-trips.
- The Hill hierarchy is correct (the Moon belongs to Earth).

### End-to-end smoke tests (Playwright)

- The app loads and the canvas is not blank.
- Switching scenario works.
- Adding a body works.
- A shared URL restores the scene.

### CI and deployment

- **CI (GitHub Actions):** `eslint`, `tsc --noEmit`, `vitest`, `vite build`.
- **Deploy:** on `master`, deploy to Pages, with `legacy/` copied as is into `dist/legacy/`.
- **Performance:** 60 fps on the Solar System scenario on a mid-range laptop. A gravity-kernel benchmark in CI flags regressions.

## 7. Milestones

Each milestone can be deployed on its own.

| # | Milestone | Visible result |
|---|---|---|
| M0 | Tag `v1-legacy`, `git mv` to `legacy/`, Vite/TS/React scaffold, CI, Pages | Original playable at `/legacy/` |
| M1 | Physics engine and its full test suite | `npm test` green |
| M2 | Worker, spheres, floating origin, camera, Solar System J2000 | First playable 3D build |
| M3 | Textures, atmospheres, bloom, skybox, labels, trails, scale modes | Universe Sandbox look |
| M4 | Time bar, body tree, inspector with units | Full control |
| M5 | Create and throw with trajectory preview, collisions and debris | The fun part |
| M6 | Scenarios, rewind, URL share, save/load | Feature-complete |
| M7 | README with GIF, mobile, attributions, release `v2.0.0` | Portfolio-ready |
