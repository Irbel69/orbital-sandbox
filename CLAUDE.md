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
  - Collisions (M5): a sort-and-sweep broadphase on the swept x interval (`broadphase.ts`: test particles keep their sorted order between steps and are re-sorted by insertion sort; `resolveCollisionsBruteForce` is the test reference). A chained merge reports the final survivor; `CollisionEvent` carries the impact site on the survivor's surface.
  - `predictTrajectory` (`predict.ts`): the path of a new body on a clone without debris, stopping at the first contact.
- `src/scenarios/`: initial conditions. `ScenarioBody` = `BodyInit` + name, colour and the star flag. `templates.ts` (M5): the palette's templates and `nextName` ("Rocky planet 1", 2, …).
- `src/sim/` (M2, M4, M5): Web Worker (`worker.ts`) that owns a `Simulation`, drives it with `SimRunner` (adaptive dt, per-tick budget) and streams packed, transferable frames (`protocol.ts`). The worker owns all simulation state.
  - Commands: `load`, `setWarp`, `setPaused`, `setHidden`, `select`, `setBody` (mass/radius/speed, relative to the parent), `removeBody`, `addBody` (template, position, velocity or `'circular'` around the dominant body there, optional `relativeTo` body id: position and velocity relative to its state when the command arrives) and `predict` (the same plus a `requestId`; never an error, invalid input gets an empty answer). An id that no longer exists is ignored (also a gone `relativeTo`); an invalid value is an `error` that stops the simulation, so the UI validates first.
  - Messages besides frames: `loaded`, `hierarchy` (parents, ≤ 2 Hz, only when changed), `inspect` (the selection's mass, radius, density, distance/speed to the parent and orbital elements, 4 Hz while time moves; `null` when gone), `bodyRemoved`, `bodyAdded` (its `BodyInfo`), `prediction` (resolved `velocity`, the dominant body's `centerVelocity`, `points`, `impactId`, `tooExpensive`; relative to `relativeTo` when given), `collisions` (merges of the last tick: impact site, normal, energy, speed, survivor and absorbed ids), `error`. `LivePublisher` (`publisher.ts`) schedules them; `inspect.ts` computes them (pure); `prediction.ts` sizes a prediction (dt, steps, work budget) and has the client's `PredictionThrottle` (one in flight, ≥ 100 ms apart, stale answers dropped).
  - `BodyInfo`: id, name, colour, radius, star flag and an optional `style` (the `BODY_STYLES` key of a body made from a template; otherwise its name is the key).
  - `SimClient` on the main thread interpolates between the last two frames, each body along the arc around its parent from the latest hierarchy.
- `src/render/` (M2–M5): Three.js with a floating origin and a log depth buffer (`SceneView`), plus a custom `OrbitController` with fly-to.
  - Each body is a `THREE.Group` (`bodyVisual.ts`) scaled to its displayed radius: the textured sphere oriented by IAU pole and spin, Earth's clouds and night lights, an atmosphere shell, Saturn's rings, and a `CSS2DObject` label. `scaleMode` 'visual' keeps a 3 px minimum radius; 'real' draws true radii.
  - **Every custom `ShaderMaterial` must include the log-depth chunks** (`common`, `logdepthbuf_pars_vertex`, `logdepthbuf_vertex`, `logdepthbuf_pars_fragment`, `logdepthbuf_fragment`), or it writes linear depth and is hidden or shows through. Built-in materials have them.
  - The Milky Way is a camera-centred inverted sphere drawn first without depth (`sky.ts` has its galactic orientation), not `scene.background`, which would cost a large cube render target.
  - Trails (`trails.ts`, `trailLine.ts`) are stored in float64 relative to the reference body and drawn at `ref − origin`.
  - Bloom: `EffectComposer` → `UnrealBloomPass` (threshold 1, so only the Sun and impact flashes) → `OutputPass` (ACES, sRGB).
  - M5: `addBody(info)` adds one body without a reload (the fallback focus waits up to 1 s for it to appear in the frames). Debris (`Kind.Test`, no `BodyInfo`: never picked, labelled, trailed or listed) is one `THREE.Points`. Impact flashes are additive, depth-tested sprites on the survivor's drawn surface, pulled one drawn radius towards the camera (log(energy) size, 1.5 s fade, at most 16); if the focused body is absorbed, the focus moves to the survivor. The prediction is a dashed cyan line relative to its reference body, with a red marker at an impact. A translucent ghost shows a body being placed; `planePoint` intersects the pointer ray with the plane through the reference body parallel to the ecliptic.
  - Pure render math (`orientation`, `sky`, `declutter`, `labels`, `picking`, `rings`, `trails`, `cameraMath`, `effects`) is unit-tested, and so are `TrailLine`'s uploads and `OrbitController`'s pointers (mouse drag, two-finger pinch, gestures off while placing).
- `public/textures/`: Solar System Scope textures, CC BY 4.0. Keep `ATTRIBUTION.md` in sync, including any change made to a file (the 4k sky is resized).
- `src/ui/` (M4, M5): React HUD; never touches the scene per frame. UI state lives in a zustand store (`store.ts`) that `App` bridges with `SimClient` and `SceneView`: store changes become worker commands and view setters; worker messages, `SceneView.onFocusChange` and a 4 Hz frame sample go into the store.
  - `TimeBar` (log warp slider, achieved warp, date), `BodyTree` (hierarchy), `Inspector` (live elements; edits mass in kg/M⊕/M♃/M☉, radius and speed; delete with a two-click confirm), `Hud` (display toggles), `Palette` (M5: one button per template, N starts or cycles; the mode hint while placing).
  - Placing a body (M5): the pure state machine `placement.ts` (idle → placing → aiming → idle; `rayPlaneZ`; `dragVelocity`: 100 px of drag = the circular speed, relative to the focus) lives in the store; `placementInput.ts` is the glue (canvas pointers, ghost, predictions while aiming, `addBody` with `relativeTo` on release or C, Esc cancels; `html.is-placing` dims the tree and inspector and lets the pointer through them). A miss of the placement plane shows "can't place here". A new body is selected and focused. HUD text is `user-select: none` (inputs excepted).
  - Pure, tested helpers: `units`, `warp`, `format`, `keys`, `tree`, `inspectorInput`, `layout` (below 720 px the panels start collapsed and the time bar wraps), `placement`.
  - Dev builds expose `window.__orbital = { client, view, store }` for browser checks.

## Conventions

- Physics is built with TDD, and the tests assert physical invariants: energy, momentum, Kepler, and JPL Horizons fixtures. Every tolerance is justified by a measurement. Never loosen one to make a test pass.
- Commit or push only when asked. Work on feature branches; `master` is the default branch.
- The UI and the docs for users are in English.
