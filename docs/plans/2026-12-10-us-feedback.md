# Owner feedback 2–6: trails, orbits, hover, moving stars, rotating camera

Branch `feat/us-feedback`. One commit per item, pushed after lint, typecheck, tests and build pass.

## Research: how Universe Sandbox (US) does it

From its wiki, blog and changelog:

- **Trails.** Generated from the simulation with a smoothing stage ("Object trails at high simulation speeds are now significantly smoother", Update 27). Trail modes are relative to the Simulation Origin (the default) or to each body's Orbital Parent.
- **Orbits.** The osculating conic around the orbital parent (the strongest attractor), with no documented smoothing. They are complemented by Predicted Paths (an integrated future path, yellow or red when a collision is predicted, Update 36), orbits for "selected only", and a fading tail.
- **Hover.** Hovering a body draws a ring around it and shows its label. Clicking a selected body flies to it (Update 35.4: "Clicking on a selected object now flies you to the object").
- **Binary placement** balances momentum: the system gets the opposite momentum, so nothing drifts. **Position Lock** (Properties > Motion) keeps a body in place; it still attracts the others.
- **Rotating Camera** (Update 36.2): the camera co-rotates with the line from the parent to the followed body, so the parent stays fixed on screen.

## Plan

### Item 2: trails from the simulation

- `src/sim/trailSampler.ts` (pure, tested): after every physics step (a `SimRunner.afterStep` hook), each trailed body (massive, not a point body, not the reference) records a point. It records one when its velocity in the trail frame has turned by at least the threshold since the last point (0.5°, which gives about 720 points per orbit, as before). A body that does not turn still gets a point every 64 steps. Each body records at most 192 points per tick. The threshold doubles after a tick that hit the cap and halves after a quiet one, so memory and transfer stay bounded at any warp.
- The records `[id, time, refId, x, y, z]` (positions relative to the reference; absolute in 'origin' mode) ride with each frame (`FrameSnapshot.trail`, transferred).
- Main thread (`TrailFeed`, pure, tested): the records wait until the displayed (interpolated) time reaches them, then go into each body's `TrailBuffer`. The trail then never runs ahead of the drawn body. The pending queue is capped.
- Modes: `origin` (new default: the world frame, so stars that move show it), `parent` (each body's Hill parent; a parent change restarts that trail), `focus` (the locked body) and `off`. T cycles through them. The worker is told by `setTrails {mode, focusId, epoch}`; records from an older epoch are dropped.

### Item 3: orbit lines in chaotic systems

- (a) `ParentHysteresis` (in `src/sim/orbits.ts`, pure, tested): the parent used for the orbit display is kept until a new Hill parent has won 3 orbits updates in a row. It switches at once when the old parent is gone, or when the body is unbound from the old parent but bound to the new one.
- (b) `orbitChange` and `orbitAlpha` (`src/render/overlays.ts`, pure, tested): the relative change of p plus the change of e between two orbits messages, smoothed by an EMA (α 0.3). The line opacity is 0.4 / (1 + (s / 0.05)²), with a floor of 0.04. A change of parent counts as a full change.
- (c) O cycles: all → selected → off.
- (d) Predicted path of the selected body: shown while O is not off (no extra toggle: it belongs to the orbit display). `predictPath {requestId, id}` integrates a clone without that body, through `predictTrajectory`, for one period around its parent (`predictionSettings`, so the work is capped and it answers `tooExpensive` when there are too many bodies). The answer is relative to the parent. The client requests it through its own `PredictionThrottle`, at most every 500 ms while time runs. It is drawn dashed and yellow, with a red marker at an impact.

### Item 4: hover

- `SceneView` tracks the mouse over the canvas (not touch, not while a button is down, not while placing). Each frame it picks the hovered body with the screen-space `pickBody`. A CSS ring (`.hover-ring`) is centred on the body and sized max(disc + 4 px, 10 px). It fades out once the disc is larger than 35% of the smaller viewport side. The body's label shows even with labels off, and its trail is drawn brighter.
- A click selects. A click on the selected body flies to it and locks the camera. The cursor is `zoom-in` over the selected body (unless it is already the locked body), else `pointer` over a body. A double click still locks.

### Item 5: the star can move

- 'origin' trails (item 2) show the Sun's motion.
- (a) Balance momentum (`balanceAdd` in `src/physics/momentum.ts`, tested): a body of mass m and velocity v added to bodies of mass M whose barycentre moves at V. With u = v − V, the new body gets V + u·M/(M+m), and every other body (debris included, locked bodies excluded) gets −u·m/(M+m). The barycentre velocity and the velocity of the new body relative to any other body stay as they were. It is a toggle in the placement hint (key M), on by default for star templates. Predictions use it too.
- (b) Position lock: `BodyState.locked` (a Uint8Array). The integrator leaves a locked body's position alone and keeps its velocity at zero; it still attracts the others. Momentum is not conserved while one is locked, because the forces on it are cancelled by an external constraint. It is in the inspector, in `setBody {locked}`, in undo/rewind packs and in scene documents (optional `locked`).

### Item 6: rotating camera

- `cameraModes.ts` (pure, tested): `orbitFrame(rel, normal)` gives the quaternion of the frame (x radial, y tangential, z normal) and `smoothNormal` low-passes the normal. A step uses the incremental rotation ΔQ = Q(t)·Q(t−1)⁻¹, accumulated into R.
- The normal is r × Δr between successive frames, which is the direction of the relative angular momentum, smoothed with τ = 0.3 s. While nothing moves it is kept. Radial is exact, so the parent stays fixed on screen.
- K toggles it (K is free in `keys.ts` and in the camera's held keys), and so does a HUD button. The locked pose is rotated by R. Turning it off folds R into azimuth, elevation and roll (`lockFromPose`), so nothing jumps. Unlocking (free or landed mode) turns it off. Without a parent (the root body), R stays as it is.
- 'focus' trails do not rotate with the frame: their points are kept in world axes. Rotating them would need the frame at every sample time. Documented.

## Implemented as

- **Item 2:** as planned. The adaptive threshold counts every point that is due, even past the cap, so the next tick knows the whole turn (the cap alone would underestimate it). The live vertex is dropped when it is more than 3 point spacings from the newest point: at 14 yr/s a frame spans most of Mercury's orbit, and the interpolated body cuts the chord (a known limit of `interpolateFrames`), which drew a line across the ellipse. Smoothness comes from dense samples (about 1.5–2.5° apart at 14 yr/s), not from a spline. Checked in the browser at 14 yr/s: smooth ellipses in the 'origin' and 'parent' modes.
- **Item 3:** as planned, with two changes. The fade's half-point is 0.05, not 0.02: at 0.5 yr/s the Sun perturbs the Moon's geocentric elements by about 0.025 per update, and at 0.02 the Moon faded to 0.15 in the plain Solar System. It now keeps about 80%. The path is stepped at period/200 (`predictionSettings({ periodDt })`) within `PATH_WORK_BUDGET` = 2.5e5 pair evaluations (about 17 ms), refreshed at most once a second. At the scenario's 1 h dt the budget covered only 2 months of Mars. Checked in the browser with a red dwarf placed at 1.4 AU: every heliocentric orbit fades to the floor (the Sun itself now swings by several km/s), the dwarf's own orbit stays visible, and Mars's two-period path is drawn dashed in yellow.
- **Item 4:** as planned. A label the mouse is over counts as hovering its body: the label sits above the canvas and takes the pointer. The hovered label always wins the declutter. Checked in the browser: hovering showed the ring, the label (with labels off) and the brighter trail. A click selected the body and the cursor turned `zoom-in`. A second click flew to the body and locked the camera on it.
- **Item 5:** as planned. A locked survivor of a merge stays where it is, at rest. The balanced prediction runs on a boosted copy of the state. The balance button sits next to Circular orbit/Cancel in the placement actions. Checked in the browser: a balanced Sun-like star placed at 2 AU on a circular orbit forms a binary with e = 0.004, and with 'origin' trails the Sun draws its own loop around the barycentre. Position lock (the inspector checkbox) kept the Sun exactly in place.
- **Item 6:** as planned, with K and a HUD toggle (`K Rotating`, disabled unless the camera is locked; a toast explains it if K is pressed while unlocked). Checked in the browser, locked on Earth with the Sun in view: the Sun stayed on the same pixel (548, 169) for 3 s at 1 yr/s and at 14 yr/s (12.5 achieved). Without the frame it swept across and behind the camera. 'focus' trails are not rotated (documented).

## Review follow-ups (after 45c4d8b..ac08814 and the telemetry restyle)

- **Path and position lock:** a locked body gets an empty `path` (it stays put); a locked body elsewhere is kept locked on the path's copy (`clone`).
- **Merges keep a lock held by either body:** if only the lighter one is locked, the survivor moves to its place, at rest, and becomes locked (`collisions.ts`, tested).
- **'parent' trails:** the sampler reads Hill parents through its own `ParentHysteresis` (`trailParents` in the worker), updated once per recomputation of the Hill parents (the publisher's ≤ 2 Hz cadence, like the orbit lines; updating it on every 60 Hz publish would confirm a flap in 50 ms and smooth nothing). Both hysteresis instances are reset on load, undo, redo and rewind (a worker test: after an undo the Moon is drawn around the Earth at once, not after 3 updates).
- **Path prediction in slices:** `TrajectoryStepper` (`predict.ts`; `predictTrajectory` is one call of it; a test checks that slices give the identical result) lets the worker integrate the path `PATH_SLICE_WORK` = 4e4 pair evaluations at a time: one slice on the request, one per tick after the physics. The budget (`PATH_WORK_BUDGET` = 2.5e5) and so the quality (two periods at period/200) are unchanged; the answer takes at most 7 ticks (~115 ms) instead of one stall. Measured in Chromium on this machine: the whole budget took 4.8 ms with 11 bodies and 2.8 ms with 30 (11–23 ns per pair; the dev machine's 70 ns gives the 17 ms of the review); one slice 0.9 ms and 0.4 ms (≤ 2.8 ms at 70 ns). A newer request or a load answers the one in progress with an empty path, so the client's one-in-flight throttle never waits.
- **Smaller ones:** a speed edit on a locked body is ignored by the worker and the inspector disables the field; the lock's integrator test also asserts energy conservation around a locked Sun (worst relative drift measured 4.7e-11 over 10 orbits at T/400, bound 1e-9); `TrailSampler` forgets the tracks not seen during a tick that sampled; `TRAIL_TICK_CAP` = `TRAIL_CAPACITY` / 4 = 180 (one frame never fills more than a quarter of the 720-point ring; the capacity now lives in `trailSampler.ts`); `measuredNormal` returns null when the body turned by more than 90° between frames (aliased at extreme warp); the hover pick uses the canvas offset cached in `resize` instead of a layout query per frame.
- **UI nits:** the fonts' subsets have no ⊕ ♃ ☉ (nor ⁹), so the mass unit is now four joined toggles (kg, then M with an SVG subscript symbol from `icons.tsx`), and the scenario descriptions spell out "solar masses" and "Jupiter masses". The density and distances in AU use `compactNumber` (`format.ts`, tested): 4 significant figures with separators while ≤ 9 characters, else "5.64×10¹⁷" with a `<sup>` exponent. The key hint drops its priority-3 entries (scroll, rewind, hide UI) below 1100 px and priority-2 (click again, WASD) below 900 px: at 1024 px it is one line (it was 1041 px wide for 993 px).
