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
- `src/scenarios/`: initial conditions. `ScenarioBody` = `BodyInit` + name, colour, the star flag and optional `style` and `point` (render hints). Scenarios (M6): `solar-system`, `earth-moon`, `binary-star`, `rogue-planet`, `small-galaxy` (400 points of 5e6 M☉ around a 4e9 M☉ core, collisions off, dt 1e5 yr), `legacy-2022`; `SCENARIO_IDS` in `types.ts`; `catalog.ts`: menu name, one line and `defaultWarp` per scenario. `templates.ts` (M5): the palette's templates and `nextName` ("Rocky planet 1", 2, …).
- `src/sim/` (M2, M4, M5, M5b, M6): Web Worker (`worker.ts`) that owns a `Simulation`, drives it with `SimRunner` (adaptive dt, per-tick budget) and streams packed, transferable frames (`protocol.ts`). The worker owns all simulation state.
  - Commands: `load`, `loadDoc` (a scene document; dt/softening/collisions from its base scenario; focus = the first non-point body with `view.focus` as its name), `rewindTo` (a rewind entry's stable index; pauses; undoable), `requestDoc` (answered by `doc`), `setWarp`, `setPaused`, `setHidden`, `select`, `watchOrbits`, `undo`, `redo`, `setBody` (mass/radius/speed, relative to the parent), `removeBody`, `addBody` (template, position, velocity or `'circular'` around the dominant body there, optional `relativeTo` body id: position and velocity relative to its state when the command arrives) and `predict` (the same plus a `requestId`; never an error, invalid input gets an empty answer). An id that no longer exists is ignored (also a gone `relativeTo`); an invalid value is an `error` that stops the simulation, so the UI validates first.
  - Messages besides frames: `loaded`, `hierarchy` (parents, ≤ 2 Hz, only when changed), `inspect` (the selection's mass, radius, density, distance/speed to the parent and orbital elements, 4 Hz while time moves; `null` when gone), `bodyRemoved`, `bodyAdded` (its `BodyInfo`), `prediction` (resolved `velocity`, the dominant body's `centerVelocity`, `points`, `impactId`, `tooExpensive`; relative to `relativeTo` when given), `collisions` (merges of the last tick: impact site, normal, energy, speed, survivor and absorbed ids), `orbits` (M5b: mass and osculating conic `p, e, i, node, argPeri` of every massive body around its Hill parent, `orbits.ts`; ~2 Hz while watched and time moves, at once after a command), `restored` (the answer to undo/redo/rewind, `action` says which: every existing body's `BodyInfo`, or null if nothing changed), `rewindList` (after a load, a rewind, an undo or redo, and each snapshot; only entries up to the current time), `doc`, `error`. `LivePublisher` (`publisher.ts`) schedules them; `inspect.ts` computes them (pure); `prediction.ts` sizes a prediction (dt, steps, work budget) and has the client's `PredictionThrottle` (one in flight, ≥ 100 ms apart, stale answers dropped).
  - Scene documents (M6, `sceneDoc.ts`): `SceneDoc` v1 (base scenario, time, massive bodies with info, optional view), `docFromState`, `validateDoc` (untrusted input: links, files, slots), `encodeDoc`/`decodeDoc` (lz-string, URL-safe).
  - Rewind (M6, `rewind.ts`): `RewindBuffer` (64 MB, 600 entries) of packed states; the worker pushes one at load and one per second of wall time while running (not paused or hidden); a push at the last entry's time and step is skipped; restoring discards newer entries. No debris is kept.
  - Undo (M5b, `undo.ts`): `UndoStack` keeps ≤ 30 packed states (`packState`/`restoreState` in `rewind.ts`, shared with `RewindBuffer`: massive bodies and clock, no debris) recorded before every `addBody`, `setBody`, `removeBody` and `rewindTo` (so Ctrl+Z undoes a rewind); `load`/`loadDoc` clear it; undo restores the whole state, time included; a new edit clears redo. The worker keeps every body's `BodyInfo` so ids that come back keep theirs.
  - `BodyInfo`: id, name, colour, radius, star flag, an optional `style` (the `BODY_STYLES` key; otherwise its name is the key) and `point` (galaxy stars).
  - `SimClient` also has `requestDoc(view)` → `Promise<SceneDoc>` and `onRewindList`.
  - `SimClient` on the main thread interpolates between the last two frames, each body along the arc around its parent from the latest hierarchy.
- `src/render/` (M2–M6): Three.js with a floating origin and a log depth buffer (`SceneView`), plus `CameraController` (M5b).
  - `CameraController` has three modes (`CameraMode`): `locked` (orbits the locked body, which is the floating origin; fly-to), `free` (WASD/RF flight, a float64 pose relative to an anchor body so it moves with it; the origin is the camera) and `landed` (C: 1.002 R in the body's rotating frame). The pure math is in `cameraModes.ts` (quaternions, `orbitPose`, `freeLook`, `flyStep`, `flySpeed`, `limitApproach`: one frame closes at most half the distance to the nearest surface and never goes below 1.002 R, `clampDolly`, `lockFromPose`, `landedPose`, `blendOffset`, `isDoubleClick`). Held keys are read by `KeyboardEvent.code`. `SceneView` gives it a `CameraWorld` over the last frame, calls `reanchor` for every merge, and draws the landed body with a 256-segment sphere. A lock on a body not in the frames yet waits for it.
  - Overlays (M5b, `overlays.ts` pure, `overlayObjects.ts`): G polar grid through the locked body (`gridStep`, 1-2-5 × 10ⁿ), H habitable zones (0.95–1.67 AU × √L, L = M^3.5), O orbits (256-point conics from `orbits`, phased on the body; hyperbolas to 3 q).
  - Each body is a `THREE.Group` (`bodyVisual.ts`) scaled to its displayed radius: the textured sphere oriented by IAU pole and spin, Earth's clouds and night lights, an atmosphere shell, Saturn's rings, and a `CSS2DObject` label. `scaleMode` 'visual' keeps a 3 px minimum radius; 'real' draws true radii.
  - **Every custom `ShaderMaterial` must include the log-depth chunks** (`common`, `logdepthbuf_pars_vertex`, `logdepthbuf_vertex`, `logdepthbuf_pars_fragment`, `logdepthbuf_fragment`), or it writes linear depth and is hidden or shows through. Built-in materials have them.
  - The Milky Way is a camera-centred inverted sphere drawn first without depth (`sky.ts` has its galactic orientation), not `scene.background`, which would cost a large cube render target.
  - Trails (`trails.ts`, `trailLine.ts`) are stored in float64 relative to the reference body and drawn at `ref − origin`.
  - Bloom: `EffectComposer` → `UnrealBloomPass` (threshold 1, so only the Sun and impact flashes) → `OutputPass` (ACES, sRGB).
  - M5: `addBody(info)` adds one body without a reload (the fallback focus waits up to 1 s for it to appear in the frames). Debris (`Kind.Test`, no `BodyInfo`: never picked, labelled, trailed or listed) is one `THREE.Points`. Impact flashes are additive, depth-tested sprites on the survivor's drawn surface, pulled one drawn radius towards the camera (log(energy) size, 1.5 s fade, at most 16); if the locked body is absorbed, the lock moves to the survivor. The prediction is a dashed cyan line relative to its reference body, with a red marker at an impact. A translucent ghost shows a body being placed; `planePoint` intersects the pointer ray with the plane through the reference body parallel to the ecliptic.
  - Point bodies (M6): `BodyInfo.point` bodies have no visual, label, trail, tree row, orbit line or picking; they are one additive `THREE.Points` with per-point colours (`packPointBodies` in `effects.ts`). Far plane 1e23 m; `maxDistance` = max(1e15, 20 × the scenario's view distance).
  - Pure render math (`orientation`, `sky`, `declutter`, `labels`, `picking`, `rings`, `trails`, `cameraMath`, `cameraModes`, `effects`, `overlays`) is unit-tested, and so are `TrailLine`'s uploads and `CameraController` (pointers, pinch, keys, modes, merges).
  - `requestScreenshot` (F10) reads the canvas right after the next composed frame.
- `public/textures/`: Solar System Scope textures, CC BY 4.0. Keep `ATTRIBUTION.md` in sync, including any change made to a file (the 4k sky is resized).
- `src/ui/` (M4, M5, M5b, M6): React HUD; never touches the scene per frame. UI state lives in a zustand store (`store.ts`) that `App` bridges with `SimClient` and `SceneView`: store changes become worker commands and view setters; worker messages, `SceneView.onFocusChange` and a 4 Hz frame sample go into the store.
  - Selection vs lock (M5b): `selectedId` is the inspector's body (click, label click); `lockedId` is the camera's (double click, tree row, inspector button, a new body); `lock(id)` bumps `lockRequest`, which `App` turns into `view.focusOn`. `cameraMode` mirrors the view. A click on empty space deselects.
  - Keys (M5b, `keys.ts`, all listed in `bindings.ts` for the F1 help overlay): Space, `,` `.` `<` `>`, G H O I L T, B (M6: rewind one snapshot), C (land; circular orbit while placing), Esc (help → placement → selection → back to locked), Delete/Backspace, Tab (hides the UI only when the focus is on the scene), F10, F1/?; `editAction` (Ctrl/Cmd+Z, Ctrl+Shift+Z, Ctrl+Y) and `templateHotkey` (1–8 by `e.code`). Guards: form fields (`fieldOwnsKey`: a range slider keeps only arrows, Home, End and Page keys; the scrubber also drops the focus after a drag), Ctrl/Meta/Alt, auto-repeat.
  - M6: `ScenarioMenu` and `SceneMenu` (share link, save slots, export/import; helpers in `sceneIO.ts`) in the title row; `#scene=` links are read at startup and on `hashchange` (percent-decoded; an invalid one shows an overlay with "Load the Solar System", cleared by any load); Import refuses files over 8 MB. The store keeps `scenario`, `rewind` and `linkError`; after an undo it re-selects a selected body that a delete took away.
  - `TimeBar` (log warp slider 1 s/s to 10 Myr/s, achieved warp, the ⟲ rewind scrubber, date), `BodyTree` (hierarchy), `Inspector` (live elements; edits mass in kg/M⊕/M♃/M☉, radius and speed; immediate delete, undoable), `Hud` (display toggles with their keys), `Palette` (one button per template with its 1–8 hotkey; the mode hint while placing), `Toast` ("Deleted Jupiter · Ctrl+Z to undo"), `Help` (F1).
  - Placing a body (M5): the pure state machine `placement.ts` (idle → placing → aiming → idle; `rayPlaneZ`; `dragVelocity`: 100 px of drag = the circular speed, relative to the locked body) lives in the store; `placementInput.ts` is the glue (canvas pointers, ghost, predictions while aiming, `addBody` with `relativeTo` on release or C, Esc cancels; `html.is-placing` dims the tree and inspector and lets the pointer through them). A miss of the placement plane shows "can't place here". A new body is selected and locked. HUD text is `user-select: none` (inputs excepted).
  - Pure, tested helpers: `units`, `warp`, `format`, `keys`, `tree`, `inspectorInput`, `layout` (below 720 px the panels start collapsed and the time bar wraps), `placement`, `sceneIO`.
  - Dev builds expose `window.__orbital = { client, view, store }` for browser checks.

## Conventions

- Physics is built with TDD, and the tests assert physical invariants: energy, momentum, Kepler, and JPL Horizons fixtures. Every tolerance is justified by a measurement. Never loosen one to make a test pass.
- Commit or push only when asked. Work on feature branches; `master` is the default branch.
- The UI and the docs for users are in English.
