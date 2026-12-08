# M5: Create, Throw and Collide — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** The user can create bodies from templates. Placing one is two gestures: click to place, then drag to set the velocity. While dragging, a live predicted trajectory is shown. A "circular orbit" shortcut is available.

Collisions become visible: merges, a brief impact flash, and debris drawn as particles. Physics stays fast enough with many debris particles.

**Architecture:**
- **Physics:**
  - chained-merge debris is fixed;
  - a sort-and-sweep broadphase is added for collisions;
  - a pure `predictTrajectory` runs on a cloned state without debris.
- **Worker:** adds the `addBody` and `predict` commands, and the `bodyAdded`, `prediction` and `collisions` messages.
- **Render:**
  - `SceneView.addBody(info)` adds a body incrementally;
  - debris is drawn as one `THREE.Points`;
  - impact flashes are additive sprites that bloom;
  - a dashed prediction line.
- **UI:** a template palette and a placement controller. The controller is a state machine: idle → placing → aiming → idle. Its pure logic is in `src/ui/placement.ts`.

**Read first:**
- `CLAUDE.md`
- design §3 and §5
- `docs/plans/review-followups.md` (M5 items)
- `src/physics/{collisions,debris,simulation,state}.ts`
- `src/sim/{worker,publisher,protocol,client,inspect}.ts`
- `src/render/SceneView.ts`
- `src/ui/{store,Inspector}.tsx`

**Rules:**
- TDD for every pure module. Never loosen a tolerance. One commit per task. Keep this plan in sync, adding "Implemented as" notes under each task's requirements.
- **This machine is low on memory.** Run lint, then typecheck, then test, then build, one after another. Don't copy `node_modules`.
- The controller does the browser checks after Tasks 6 and 8.

---

## Task 1: Chained-merge debris

When a merge survivor is absorbed later in the same `resolveCollisions` pass, its event must point to the **final** survivor. Do this with an `absorbedId → survivorId` map resolved at the end of the pass. Then `spawnDebris` gets an id that still exists.

**Test:** in a three-body chain (A absorbs B, then C absorbs A), both events end up with `survivorId = C`, and debris spawns for both.

**Implemented as:** `finalSurvivors` in `collisions.ts` runs at the end of `resolveCollisions` and rewrites each event's `survivorId` by following the `absorbedId → survivorId` map (chains are acyclic: an absorbed body never absorbs again). `absorbedId` and the impact normal are unchanged, so debris for an earlier link of the chain ejects from the final survivor along the original normal. The two existing chain tests in `collisions.test.ts` now expect the final survivor; the new test is in `simulation.test.ts` (debris count equals the sum of both events' expected counts).

**Commit:** `fix(physics): chained merges report the final survivor`

## Task 2: Sort-and-sweep broadphase (`src/physics/broadphase.ts`)

**Requirements:**
- For each body, build the swept AABB of the step on the x axis: [min(x, x + vx·dt) − r, max(x, x + vx·dt) + r].
- Sort by the minimum (reusing a scratch index array), sweep, and run only the existing narrow-phase swept test on overlapping pairs.
- Skip test–test pairs, as today.

**Tests:**
- identical events and resulting state against the current brute-force path, on 200 random scenes of mixed massive and test bodies (seeded `Mulberry32`);
- a benchmark-style test that a step at 2000 massive + 5000 test bodies is faster than brute force. Assert only a relative speedup (at least 3×) so CI timing doesn't make it flaky. Record the absolute times in the commit message.

**Implemented as:** `sweepPairs(s, dt, visit)` in `broadphase.ts` builds the padded swept x interval of every body (padding 1e-9 of r + sweep length, plus 1e-12 of |x|: it only adds candidates, so a pair touching at the rounding limit is never dropped), sorts massive bodies and test particles **separately** by the minimum (scratch `Int32Array`s, grown like `gravity.ts`), sweeps massive × massive, and gets test × massive from a merge of the two sorted lists. Sorting the lists separately matters: in one shared list a cloud of 5000 debris overlapping in x would still be scanned pair by pair (O(N²) test–test skips) even though those pairs are never tested. `resolveCollisions` uses the broadphase; the old loops are kept as `resolveCollisionsBruteForce` (`@internal`, the test reference). Both feed `resolveContacts`, which sorts contacts by (tc, i, j), so the result does not depend on discovery order.

Tests (`broadphase.test.ts`): every pair is visited once (including a test–massive pair with identical interval keys, which exactly one of the two merge passes must claim), never test–test, and every pair that touches is a candidate (200 scenes); events and full state equal brute force on 200 seeded scenes (some on a grid with exact ties, some at rest), asserted non-vacuous (>500 merges, >100 removals, >20 multi-merge survivors).

**Deviation:** the benchmark times the **collision pass**, not a whole step. A whole step at 2000 + 5000 is dominated by O(M² + N·M) gravity (three force evaluations), so no collision broadphase can make it 3× faster. Measured on the dev machine (best of 3): brute force 498 ms, sort-and-sweep 13.4 ms (37×). Gravity remains the bottleneck for the '2000 massive' target (see review-followups).

**Commit:** `perf(physics): sort-and-sweep collision broadphase`

## Task 3: Trajectory prediction (`src/physics/predict.ts`)

**Signature:** `predictTrajectory(state, body: BodyInit, opts: { dt, steps, sampleEvery, softening? })` returns `{ points: Float64Array, impactId: number | null, impactIndex: number }`.

**Requirements:**
- Clone the massive bodies only (no debris) and add the body.
- Integrate with `yoshida4`.
- After each step, check with the swept test whether the new body hits a massive body. On a hit, stop and report the hit body's id.
- Sample the new body's position every `sampleEvery` steps.
- Never modify the input state.

**Tests:**
- prediction in a two-body circular setup closes the orbit, with the end within 1e-3 of a relative error of the start after one period;
- a body aimed at Earth reports Earth's id and stops early;
- the input state is unchanged (deep-compare the arrays).

**Implemented as:** `predict.ts`. The state is cloned and its test particles removed (rather than copying the massive bodies into a new state), so the massive bodies keep their ids and `impactId` is an id of the input state. The contact check runs **before** each step, as in `Simulation.step` (so a body placed inside another reports an impact at once), using `contactTime` from `collisions.ts` (now exported, `@internal`) against every massive body; the first contact wins. `points` holds the start, a sample every `sampleEvery` steps, and the end if `steps` is not a multiple; on an impact the last point is the body's position at first contact and `impactIndex` is its point index (−1 without an impact). Other massive bodies do not merge during a prediction. Invalid `dt`/`steps`/`sampleEvery` throw `RangeError`.

Tolerance: the orbit closes to 5.7e-6 of the radius after one period at T/200 (Yoshida-4's phase error); the test asserts 1e-4 (17× margin), tighter than the 1e-3 above. Extra tests: an immediate impact, and debris that neither pulls nor stops the prediction.

**Commit:** `feat(physics): trajectory prediction on a cloned state`

## Task 4: Templates (`src/scenarios/templates.ts`)

Each template has: id, name, mass, radius, colour, `star?`, and `style?` (the body style key for the texture).

| Template | Mass | Radius | Style |
|---|---|---|---|
| asteroid (Ceres-like) | 9.4e20 kg | 4.7e5 m | none, grey |
| moon | Moon's | Moon's | 'Moon' |
| rocky planet | Earth's | Earth's | 'Earth'? Don't use Earth's texture, it would be confusing. Use 'Mars'-style rocky with a distinct colour, or no texture. **Decide, and note the decision here.** |
| gas giant | Jupiter's | Jupiter's | 'Jupiter' |
| red dwarf | 0.2 M☉ | 0.2 R☉ | star, '#ff6b4a' |
| Sun-like star | 1 M☉ | 1 R☉ | star, 'Sun' |

- New bodies get unique names: "Rocky planet 1", then "Rocky planet 2", and so on, from a pure `nextName` helper.
- `BodyInfo` gains `style?: string`. `bodyVisual` uses `styleFor(info.style ?? info.name)`.

**Tests:** template sanity checks (density in a plausible range for each kind), and `nextName`.

**Implemented as:** `TEMPLATES` (palette order), `templateById` and `nextName(base, existingNames)` in `templates.ts`. `nextName` continues after the highest `n` among names of exactly the form "<base> <n>" (gaps are not filled; "Moon" itself and "Moon 2b" do not count). Masses and radii: Ceres 9.4e20 kg / 470 km; the Moon and Earth with the scenario's GM and radii; Jupiter's planet-only GM (1.26686534e17, not the system GM of the ephemeris) and mean radius 69,911 km; the IAU nominal Sun (`GM_SUN`, `R_SUN` from `ephemeris.ts`); the red dwarf at 0.2 of each. `BodyInfo.style?` is added; `bodyStyles.ts` gains a pure `styleOfBody(info)` = `styleFor(info.style ?? info.name)`, which `createBodyVisual` uses.

**Decision (rocky planet):** no texture, a terracotta colour `#b07a52`. A texture replaces the colour (`m.color` is set to white when the map loads), so any planet's texture would make the new body a visual copy of that planet: Earth's a second Earth, Mars's a second Mars. Untextured, it also gets no atmosphere (the default style has none). The asteroid is also untextured (grey `#8a8580`); the red dwarf is an untextured star (`#ff6b4a`, the star fallback gain makes it bloom).

**Commit:** `feat(scenarios): body templates and unique naming`

## Task 5: Worker commands

**Protocol additions:**
- `ToWorker`:
  - `{type:'addBody', template, position:[x,y,z], velocity:[vx,vy,vz] | 'circular'}`
  - `{type:'predict', requestId, template, position, velocity | 'circular'}`
- `FromWorker`:
  - `{type:'bodyAdded', info}`
  - `{type:'prediction', requestId, velocity:[...], points, impactId}`, with the resolved velocity included so the UI can use it
  - `{type:'collisions', events:[{x,y,z,energy,survivorId,absorbedId}]}`

**Requirements:**
- **`'circular'`:** find the dominant body at that position. Use a pure helper in `inspect.ts`: the body whose Hill sphere contains the point, using the published parents and Hill radii, or the root. Set the velocity to that body's velocity plus √(GM/r) along ẑ × r̂, or along the parent's orbit normal × r̂ when the parent has its own orbit.
- **Prediction settings:** dt is the scenario dt. Use about 2 parent-orbit periods with ~600 points, capped at 20,000 steps. Throttle: at most one prediction in flight. Drop stale `requestId`s on the client.
- **Collisions:** drain the simulation's events each tick and post `collisions` when there are any. Include the position of the survivor right after the merge.

**Tests:** the pure helpers (dominant body, circular velocity).

**Implemented as:**
- **Protocol** (`protocol.ts`): `Vec3`, `CollisionInfo`, the two commands and three messages as above; `template` is a `TemplateId`. `prediction.points` is transferred; on an impact its last point is the position at first contact.
- **Pure helpers** (`inspect.ts`): `dominantBodyAt(s, parents, x, y, z)` (smallest containing Hill sphere, radii recomputed from current positions with `hillRadius`, now exported from `hill.ts` and used by `computeParents`; stale entries skipped; root, else the heaviest massive body, else null) and `circularVelocity(s, parents, centerId, x, y, z, mass)`. The prograde-direction rule (parent's orbit normal × r, else ẑ × r, else x̂ × r) is now shared with `velocityForSpeed` (`progradeDirection`).
- **Deviation:** the circular speed is √(G(M + m)/r), not √(GM/r), so the *relative* orbit is circular for a heavy new body too (a Sun-like star next to a planet); for a light body they agree.
- **Worker:** `addBody` names the body with `nextName` over every name used in the scenario (removed bodies included, so a name is never reused), posts `bodyAdded` with `style`, and invalidates the publisher (the hierarchy follows at once). `'circular'` uses the publisher's latest parents (≤ 500 ms old), so `predict` at 10 Hz does not recompute the O(n²) hierarchy. `predict` always answers (an empty path when no scenario is loaded), so the throttle cannot stall. Collisions are drained each tick and posted before the frame.
- **Impact site** (physics): `CollisionEvent` gained `x, y, z`, the final survivor's surface point along the impact normal after the pass, so a flash is not hidden inside the planet. `collisions` carries it as the event position (the plan said "the position of the survivor"; the surface point is what Task 6 needs for "a sprite at the impact point"; `survivorId` is there if the renderer wants to follow the body instead).
- **Prediction settings** (`prediction.ts`, pure, tested): dt = min(scenario dt, period/200) with the period of the osculating orbit around the dominant body (`orbitPeriod`, Infinity if unbound); steps = min(⌈2·period/dt⌉, 20,000, work budget); `sampleEvery` = ⌈steps/600⌉. The budget always wins: when it allows fewer than 10 steps (more than ~260 massive bodies) the worker computes nothing and answers with an empty prediction marked `tooExpensive`. (A 100-step minimum in the first version overrode the budget above ~80 bodies: about 40 s of frozen worker at 2000 bodies.) **Deviation / plan bug:** 20,000 steps are far too slow for the worker thread: measured ~300 ms for one 20,000-step prediction in the Solar System on the dev machine (~70 ns per pair evaluation), which at 10 Hz would starve the simulation. A work budget of 1e6 pair evaluations (3·M(M−1)/2 + M per step) caps it at ~4,760 steps (~70 ms here, ~6.5 months at dt = 1 h) in the Solar System; two lunar orbits (1,311 steps) fit easily. Longer horizons need an incremental prediction spread over ticks (or a second worker). dt = period/200 for tight orbits fixes a low orbit, which at the scenario dt (1 h > the 90 min period) would be garbage.
- **Validation:** `addBody` and `predict` first check the template id and that `position` (and `velocity` unless `'circular'`) are 3 finite numbers. An invalid `addBody` stops the simulation with an error naming the command and field (`addBody: position must be …`); an invalid `predict` gets an empty prediction with velocity [0, 0, 0] and the simulation keeps running. `predict` does not set the worker's `dirty` flag, so it forces no frame.
- **Dominant body:** looked up once per `predict`/`addBody` and passed to both the velocity and the period. The publish that follows every message recomputes the parents after an `addBody` (`invalidate`), so a body added by one message can be the dominant body for the next (tested); no extra `refresh` is needed.
- **`CollisionInfo`** also carries the impact normal (`nx, ny, nz`) and `impactSpeed`.
- **Client:** `SimClient.predict(template, position, velocity)` / `cancelPrediction()` and `onBodyAdded`, `onPrediction`, `onCollisions`. The one-in-flight rule is the pure `PredictionThrottle` (injectable clock and timer): a request made while one is in flight, or within 100 ms of the last send, is held (latest wins) and sent when the answer has arrived and the interval has passed (one timer at most); an answer is delivered only if newer than any delivered and than the last cancel (dropping only "older than the latest *request*" would deliver nothing during a continuous drag, since a newer request is always held). `loaded` and `error` reset it.

**Commit:** `feat(sim): add bodies, predict trajectories, publish collisions`

## Task 6: Render additions

1. **`SceneView.addBody(info)`:** incremental, so no full `setBodies`. It creates the visual, the label and the trail.
2. **Debris:** bodies with `kind === Test` in the frame are excluded from the body groups. Draw them as one `THREE.Points` with a fixed 2 px size and a warm grey colour, reusing a growable `Float32Array` with the positions made relative to the origin. They are not pickable and have no labels.
3. **Impact flash:**
   - On each collision, add a sprite at the impact point. Its size scales with log(energy), and it is relative to the origin each frame.
   - The colour is above 1 so it blooms.
   - It fades over 1.5 s of wall time, and there are at most 16 at once.
4. **Prediction line:**
   - A dashed line (`LineDashedMaterial`, call `computeLineDistances`), relative to the origin.
   - The line is cyan.
   - If the prediction hits a body, draw a red marker at the impact point.

**Implemented as:**
- **`addBody`:** `setBodies` now clears and calls `addBody` per body, so both paths build the same visual, label and trail (a known id is ignored). `App` calls it on `bodyAdded`, and the store gains `bodyAdded(info)` (lists the body; the tree's row follows with the next hierarchy).
- **Debris:** test particles never had a `BodyInfo`, so they already had no group, label, trail or pick. They are now one `THREE.Points` (2 px, `#b3a594`, `sizeAttenuation: false`, not frustum-culled) whose float32 buffer is filled by the pure `packDebris` (`effects.ts`: relative to the origin, grown by doubling; a grown buffer gets a new geometry so the old GPU buffer is freed) with an update range of the live count.
- **Flashes:** additive sprites with a shared radial-gradient `CanvasTexture`, colour (4, 2.9, 1.7) so the bloom picks them up while bright. Pure helpers in `effects.ts`: `flashSizePx` (12 px per decade of energy above 1e24 J, clamped to 16–200 px: an asteroid strike ~48 px, Jupiter into Earth ~125 px), `flashAlpha` ((1 − t)², 0 at 1.5 s), `flashGrowth` (half to full size, ease-out) and `addCapped` (16 at most, the oldest is disposed). A flash sits on the survivor's *drawn* surface along the impact normal (centre + n · drawn radius), so it follows the body and stays on the visible disc in 'visual' scale; once the survivor is gone it stays at the reported site. First drawn without depth test (a far-side flash showed through the planet); since the fix after the controller's check, depth-tested and pulled one drawn radius towards the camera (see that section).
- **Prediction line:** `setPrediction({ points, refId, impact } | null)`. Points are relative to body `refId` (absolute when null) and the line is placed at that body's current position each frame (hidden while it is missing), so it stays attached to it while time runs. A new geometry per path (disposing the old one; replacing only the attribute would leak a GPU buffer per prediction); dashes are 1/100 of the path length (`dashLength`), cyan `#4fd8ff`. With `impact`, a red 14 px sprite marks the last point (the first contact).
- **Addition:** when the focused body is absorbed, `addCollisions` moves the focus to the survivor (an automatic focus, as the fallback). Without it the fallback picked the largest body left, the Sun, and flew there. The events arrive before the frame without the absorbed body, so the fallback never runs first.
- **Dev hook:** `window.__orbital = { client, view, store }` in dev builds only (`import.meta.env.DEV`); kept for the browser checks of Tasks 6–8.
- **Browser check (dev, headless Chromium):** a gas giant thrown at Earth merged (survivor the giant, 1.9e34 J, ~80 km/s), 722 debris particles drawn as dots around it, the focus followed the survivor; a Moon thrown at Earth seen from the initial view bloomed at Earth; ~100 fps headless.

**Controller browser check:** use a temporary dev hook, `window.__orbital` in dev only, to send `addBody` aimed at Earth. The check passes when:
- a merge happens and debris appears;
- the flash blooms;
- the frame rate stays smooth.

**Commit:** `feat(render): incremental bodies, debris particles, impact flashes, prediction line`

## Task 7: Placement controller (`src/ui/placement.ts` is pure; wiring is glue)

**Pure state machine:**
- **Start:** `idle → placing(template)` when a palette button is pressed.
- **Placing:** pointer move computes the ghost position on the placement plane. The plane is the ecliptic-parallel plane through the focus body. Do the ray-plane intersection in float64 world coordinates, with a pure helper and tests, including ray parallel to the plane and plane behind the camera.
- **Aiming:** pointer down fixes the position and enters `aiming`. Pointer move sets the velocity: the drag vector on the plane, multiplied by `circularSpeedAtPosition / (100 px of drag)`. That makes 100 px equal the circular speed there, so the scale works at any zoom.
- **Release:** pointer up commits with `addBody`.
- **Keys:** `C` commits a circular orbit immediately; `Esc` cancels at any stage.
- **Disabled gestures:** while placing or aiming, camera orbit-drag and click-to-focus are off. Wheel zoom still works.

**Wiring:**
- In `placing`, show a ghost sphere.
- In `aiming`, send `predict` requests, throttled to about 10 Hz.
- On commit, select and focus the new body.

**Tests:** state transitions, the ray-plane helper, and the drag → velocity scaling.

**Implemented as:**
- **Pure state machine** (`placement.ts`): `placementStep(state, event)` returns the next state and, for a release or C, a `Commit` (template, `refId`, position, velocity or `'circular'`). States: `idle`, `placing { template, refId, ghost }`, `aiming { template, refId, position, drag, metresPerPx, frame }`. Events: `start` (also restarts from placing or aiming with another template), `move` / `down` (a plane point, or null when the ray misses: the ghost hides, a down does nothing, the drag keeps its last value), `up`, `frame`, `circular` (no-op without a ghost), `cancel` (from any state). Events that do not apply are ignored. The store holds the state (`placement`, `placementEvent`, `startPlacement(template)` with the focus as `refId`, `cancelPlacement`; `loaded` resets it).
- **Relative to the focus:** positions and velocities are relative to the reference body (the focus when placement started), and the worker resolves them against its *current* state. New optional `relativeTo` on `addBody` and `predict` (a non-integer is an `addBody` error / an empty prediction; a body that is gone ignores the `addBody` and answers the `predict` empty); with it, the prediction's `velocity`, `centerVelocity` and `points` are relative too. Without this, time running while the user aims would leave the clicked position behind (Earth moves 2.6e9 m per second of wall time at 1 d/s), and the client's last frame lags the worker by up to one tick.
- **`centerVelocity`** (new in `prediction`): the dominant body's velocity, so the UI can get the circular speed |velocity − centerVelocity| from the `'circular'` prediction made when aiming starts.
- **Drag → velocity:** `dragVelocity(drag, metresPerPx, frame)` = base + drag · circularSpeed / (100 px · metres per px at the position); `aimVelocity` is null until the circular answer arrives, and a release before that commits `'circular'`. The metres per pixel are re-read at the position on every move, so a wheel zoom while aiming rescales. **Decision:** the base velocity is the *reference body's* (no drag = at rest relative to the focus), not the dominant body's. They differ only outside the focus's Hill sphere, and there the dominant-body frame was wrong for the plan's own check: a gas giant thrown "at Earth" from 3e9 m (the Sun dominates there) kept the Sun frame, Earth moved away at 30 km/s and the giant hit the Moon instead. The scale still comes from the circular speed around the dominant body (30 km/s per 100 px there). A pure click (no drag) drops the body at rest relative to the focus; C gives the circular orbit.
- **Ray–plane** (`rayPlaneZ`, float64): null when parallel (within 1e-9 rad), behind the camera, or beyond a max distance (`SceneView` uses 1000 camera distances). `SceneView.planePoint(x, y, refId)` builds the ray in camera space and rotates it to world (no large-number subtraction), offsets the camera by `origin − ref`, and intersects z = 0 relative to the reference body; `metresPerPxAt(refId, offset)` gives the scale.
- **Gestures:** `OrbitController.pointerGestures` (off: forgets the pointers that are down, ignores new ones, so no rotation, pinch or click-focus; the wheel still zooms). Tested.
- **Glue** (`placementInput.ts`): canvas pointer listeners (move → ghost or drag, down → aim with pointer capture, up → commit, pointercancel → back to placing), and a store subscription that toggles the gestures and a crosshair cursor, shows the ghost (`SceneView.setGhost`: translucent sphere at the displayed radius), asks for the circular prediction when aiming starts and a prediction on every drag change (the client's throttle keeps it to ~10 Hz, one in flight), and clears the line on leaving. Keys: `c` and `Escape` in `keys.ts` (`circular`, `cancel`).
- **On `bodyAdded`:** `App` adds the body to the view and the store, then focuses (and selects) it. **Bug found and fixed:** `bodyAdded` arrives before the first frame that contains the body, so the view's fallback ("the focused body vanished") flew to the Sun at once. `SceneView` now waits up to 1 s for a body added by `addBody` to appear before the fallback applies.
- **Browser check (dev, headless):** with Earth focused, C placed "Rocky planet 1" around Earth, selected and focused. A gas giant aimed by dragging towards Earth showed the dashed path with the red impact marker, merged with Earth on release (flash, ~700 debris), and the focus stayed on the giant; the camera did not rotate during the drag; Esc while placing returned to idle with the gestures back on.

**Commit:** `feat(ui): place and throw bodies with live trajectory prediction`

## Task 8: Template palette and docs

1. **Palette:** a compact bar with one button per template (icon dot plus name), and a hint line for the active mode ("click to place · drag to throw · C circular orbit · Esc cancel"). Use the existing panel styling and make it keyboard accessible.
2. **Keyboard shortcut:** `N` opens the palette or cycles through the templates.
3. **Docs:** update `CLAUDE.md` and `review-followups.md`.

**Controller browser check:**
- place a rocky planet on a circular orbit;
- throw a Jupiter at Earth: the prediction shows the impact, and it merges with debris;
- `Esc` cancels.

**Implemented as:**
- **Palette** (`Palette.tsx`): a `role="toolbar"` panel centred above the time bar, one button per template (dot plus name, `aria-pressed` on the active one; pressing the active one cancels), Left/Right/Home/End between the buttons besides Tab. Below 720 px it spans the width and wraps to two rows. While placing, the general key hint gives way to the mode hint ("click to place · drag to throw · C circular orbit · Esc cancel"; while aiming: "drag to set the speed (100 px = circular orbit) · release to throw · …", `role="status"`), which stays visible on narrow screens.
- **N:** the palette is always shown (it is compact), so N does not open it: from idle it starts placing the first template, while placing or aiming it switches to the next one (pure `nextTemplate`, store `cycleTemplate`, `keys.ts` `newBody`; tested). The general hint lists "N new body".
- **Docs:** `CLAUDE.md` (physics broadphase/prediction, templates, the new commands, messages and `BodyInfo.style`, render and UI additions, the dev hook) and `review-followups.md` (M5 items done; open: impact speed at a coarse step, prediction horizon, prediction vs. reality, flashes through bodies, drag reference, edge-on placement plane, fallback wait, component tests).
- **Browser check (dev, headless):** Earth focused through the tree; the Rocky planet button + C placed "Rocky planet 1" around Earth (focused, selected, e ≈ 0.005 after 2.5 s next to the Moon); N N → Moon; Esc → idle; keyboard: focus Asteroid, → , Enter → placing a Moon; the narrow layout wraps the palette. The throw of a gas giant at Earth (prediction with impact marker, merge, flash, debris) was checked in Task 7 with the same code path.

**Commit:** `feat(ui): template palette; docs: M5 status`

## Fix after the controller's browser check

The check (1366 × 820: Earth focused and zoomed out, Gas giant, press at (1100, 250), drag, release) found two bugs:
1. **The drag selected all the page's text.** The press landed on the inspector panel, not the canvas, and the drag selected the HUD text. Fixed: the HUD and the label layer are `user-select: none` (inputs and text areas stay selectable).
2. **No body was added.** Same cause: the press went to the panel, so the placement never left `placing` (and the ghost was hidden while the pointer was over the panel). Fixed: while placing, the tree, the inspector and the labels are dimmed and let the pointer through (`html.is-placing`), so the whole scene can be placed in; the palette, toggles and time bar stay usable. When the pointer is over the scene but its ray misses the placement plane (edge-on view, beyond 1000 camera distances, or a press there), the placing state records `missed` and the hint turns orange: "can't place here: the placement plane … is not under the pointer · point nearer the focus · Esc cancel". A pointer that leaves the canvas (`leave` event) hides the ghost without counting as a miss. Pure and tested (`placement.test.ts`).
3. **Flashes:** now depth-tested, pulled one drawn radius towards the camera from the surface point. A flash on the near side or at the limb is never covered; one on the far side sits at the centre's depth, so only its glow around the limb shows.

Re-verified with the same Playwright steps on port 5181: aiming started at (1100, 250), no text selected, the body was added on release (11 bodies, focus "Gas giant 1"); a Moon thrown at Earth's limb flashed visibly.

**Commit:** `fix(ui): no text selection while dragging; reliable placement`

## Fixes after the review of Tasks 6–8

1. **Vanished reference body:** new event `refGone { id, survivorId }`. If the reference body merges, the placement follows the survivor (an aim starts over, since its position was relative to the absorbed body); if it is deleted, the placement is cancelled with a notice ("The body you were placing around is gone…", the store's `placementNotice`, shown in the status line for 5 s, cleared by the next start). `App` feeds `collisions` and `bodyRemoved` to the glue. The worker keeps ignoring an `addBody` whose `relativeTo` is gone (as any stale id); the UI never sends one: a commit whose reference body is not in the last frame shows the same notice instead. (A body that vanishes between that frame and the worker's tick is still dropped silently: one tick at most.)
2. **Keyboard placement:** C while placing without a ghost (pointer off the scene, or never moved: N then C) places the circular orbit at `defaultPlacementOffset`: 4 drawn radii of the focus (at least 4 real radii) on the placement plane towards the camera (+x when looking straight down). Pure and tested; `SceneView.defaultPlacement` supplies the camera and radius.
3. Task 6's note about the flash depth test is corrected.
4. **Palette a11y:** the `role="status"` line is always mounted (empty when idle) and only its text changes; the toolbar has a roving tab stop (the active template, else the last focused button; Left/Right wrap, Home/End) and `aria-keyshortcuts="N"`.
5. **Quick flick:** a release before the circular-speed answer no longer commits a circular orbit. The aim is held (`released`: later moves are ignored) and commits the drag as soon as the answer arrives; after 300 ms without one (`timeout`) it commits the circular orbit. Tested.
6. **Pointer capture** is released however the aim ends (release, commit, Esc, a vanished reference).
7. **Inspector values** (name, parent line, readouts) can be selected and copied again; the rest of the HUD stays unselectable.

**Commit:** `fix(ui): placement survives vanished reference, keyboard placement, a11y polish`
