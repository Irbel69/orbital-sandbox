# CLAUDE.md

## What this is

**Orbital Sandbox** is a 3D Newtonian gravity sandbox for the browser, in the spirit of Universe Sandbox. It is being rebuilt from a 2D simulator that the owner wrote in high school (2022–2023, before AI tools).

- `legacy/` holds the original 2D simulator. **Never modify anything in it.** It is a historical artifact (tag `v1-legacy`), deployed as is at `/legacy/`.
- Everything else is the new app. The design is in `docs/plans/2026-12-07-orbital-sandbox-design.md`, with one plan per milestone in `docs/plans/`.

## Commands

```bash
npm run dev         # Vite dev server; /legacy/index.html also works
npm test            # Vitest, run once
npm run test:watch
npm run lint
npm run typecheck
npm run build       # tsc + vite build; copies legacy/ to dist/legacy/
```

## Architecture

- `src/physics/`: pure TypeScript N-body engine. It **must not import** DOM, Three.js, React, or anything from `sim/`, `render/` or `ui/`.
  - SI units (m, kg, s); the frame is ecliptic J2000 with z up.
  - `BodyState`: a float64 structure of arrays. Indices change on removal; ids are stable.
  - `Simulation`: fixed `dt`; each step resolves collisions, then spawns or expires debris, then runs one Yoshida-4 step.
  - Debris is massless `Kind.Test` particles.
- `src/scenarios/`: initial conditions. `ScenarioBody` = `BodyInit` + name, colour and the star flag.
- `src/sim/` (M2, M4): Web Worker (`worker.ts`) that owns a `Simulation`, drives it with `SimRunner` (adaptive dt, per-tick budget) and streams packed, transferable frames (`protocol.ts`). The worker owns all simulation state.
  - Commands: `load`, `setWarp`, `setPaused`, `setHidden`, `select`, `setBody` (mass/radius/speed, relative to the parent), `removeBody`. An id that no longer exists is ignored; an invalid value is an `error` that stops the simulation, so the UI validates first.
  - Messages besides frames: `loaded`, `hierarchy` (parents, ≤ 2 Hz, only when changed), `inspect` (the selection's mass, radius, density, distance/speed to the parent and orbital elements, 4 Hz while time moves; `null` when gone), `bodyRemoved`, `error`. `LivePublisher` (`publisher.ts`) schedules them; `inspect.ts` computes them (pure).
  - `SimClient` on the main thread interpolates between the last two frames, each body along the arc around its parent from the latest hierarchy.
- `src/render/` (M2–M4): Three.js with a floating origin and a log depth buffer (`SceneView`), plus a custom `OrbitController` with fly-to.
  - Each body is a `THREE.Group` (`bodyVisual.ts`) scaled to its displayed radius: the textured sphere oriented by IAU pole and spin, Earth's clouds and night lights, an atmosphere shell, Saturn's rings, and a `CSS2DObject` label. `scaleMode` 'visual' keeps a 3 px minimum radius; 'real' draws true radii.
  - **Every custom `ShaderMaterial` must include the log-depth chunks** (`common`, `logdepthbuf_pars_vertex`, `logdepthbuf_vertex`, `logdepthbuf_pars_fragment`, `logdepthbuf_fragment`), or it writes linear depth and is hidden or shows through. Built-in materials have them.
  - The Milky Way is a camera-centred inverted sphere drawn first without depth (`sky.ts` has its galactic orientation), not `scene.background`, which would cost a large cube render target.
  - Trails (`trails.ts`, `trailLine.ts`) are stored in float64 relative to the reference body and drawn at `ref − origin`.
  - Bloom: `EffectComposer` → `UnrealBloomPass` (threshold 1, so only the Sun) → `OutputPass` (ACES, sRGB).
  - Pure render math (`orientation`, `sky`, `declutter`, `labels`, `picking`, `rings`, `trails`, `cameraMath`) is unit-tested, and so are `TrailLine`'s uploads and `OrbitController`'s pointers (mouse drag, two-finger pinch).
- `public/textures/`: Solar System Scope textures, CC BY 4.0. Keep `ATTRIBUTION.md` in sync, including any change made to a file (the 4k sky is resized).
- `src/ui/` (M4): React HUD; never touches the scene per frame. UI state lives in a zustand store (`store.ts`) that `App` bridges with `SimClient` and `SceneView`: store changes become worker commands and view setters; worker messages, `SceneView.onFocusChange` and a 4 Hz frame sample go into the store.
  - `TimeBar` (log warp slider, achieved warp, date), `BodyTree` (hierarchy), `Inspector` (live elements; edits mass in kg/M⊕/M♃/M☉, radius and speed; delete with a two-click confirm), `Hud` (display toggles).
  - Pure, tested helpers: `units`, `warp`, `format`, `keys`, `tree`, `inspectorInput`, `layout` (below 720 px the panels start collapsed and the time bar wraps).

## Conventions

- Physics is built with TDD, and the tests assert physical invariants: energy, momentum, Kepler, and JPL Horizons fixtures. Every tolerance is justified by a measurement. Never loosen one to make a test pass.
- Commit or push only when asked. Work on feature branches; `master` is the default branch.
- The UI and the docs for users are in English.
