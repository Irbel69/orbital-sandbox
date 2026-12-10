# Review follow-ups

These items came up in code reviews and were deferred on purpose. Fold each one into the plan of the milestone it names.

## M2 (done)

- **Worker transfer:** done. `packFrame` (`src/sim/protocol.ts`) copies exactly `count` entries per field into fresh typed arrays and transfers their buffers; the messages are plain data, with no prototypes or private fields.
- **Worker typing:** done, with a minimal `WorkerScope` cast in `src/sim/worker.ts` (the project lib stays DOM) plus `worker: { format: 'es' }` in `vite.config.ts`.

## M3/M4 (carried over from M2)

- **Invalidation:** done in M4 for edits: `BodyState.setMass`/`setRadius`/`setVelocity` validate and call `invalidate()`. Any other external write to positions, masses or kinds must still call it.
- **Lookups:** done in M4: `BodyState` keeps an id → index `Map`, so `indexOf` is O(1).
- **`computeParents`:** O(n²) `Math.hypot`. Done in M4: the worker runs it at most every 500 ms (`LivePublisher`), plus once per edit. Possible optimization: compare squared distances against cached hill².
- **Profiling:** done in M5: profiling showed it matters with debris. `computeAccelerations` packs the massive bodies' x/y/z and G·m into contiguous scratch arrays each call, so the test-particle loop reads sequential memory and no longer recomputes G·m per pair (bit-identical to the plain kernel, tested). Yoshida-4 at Solar System + 5000 debris: 8.5 → 4.1 ms on the dev machine.
- **Benchmark:** add a gravity-kernel benchmark to CI (design §6).
- **Snapshot memory:** for the M6 ring buffer, store packed snapshots without accelerations.
- **Restore:** `restore()` replaces the `sim.state` object, so the worker must read `sim.state` again afterwards.
- **Start time:** `Simulation.time` is now a getter derived from the step epoch. Add `setTime(t)`, which resets the epoch, if a scenario needs a non-zero start time. `Snapshot.time` is informational only, and `restore()` uses the epoch fields.

From the final M2 review:

- **Picking inside a disc:** done in M4 (`pickBody`): when the click falls on drawn discs, the front-most of them hides every body behind it; it and the bodies in front of it (within the pick radius) then compete by nearest centre. A large planet in front wins over a moon behind it, and a small moon in front of the planet stays pickable.
- **Per-frame allocations (render side):** partly done in M3: `SceneView.render` reuses its id → index `Map` and sun-direction vector. Still open: `interpolateFrames` allocates a new `Float64Array` and index `Map`s every frame (since M4 also a curr-index `Map` and a state array when the hierarchy is known); `pickAndFocus` allocates its candidate list per click (fine). Reuse buffers (see also M5/M6 below).
- **Interpolation chord at high warp:** done in M4: `interpolateFrames` takes the parent map (`SimClient` keeps the latest hierarchy) and blends a body with a known parent along the arc around it (direction rotated uniformly, distance linear), recursively up the hierarchy. Above 120° between the offsets (a frame spanning more than a third of an orbit) it falls back to the straight blend rather than risk sweeping backwards, so a very fast moon still cuts the chord; Hermite with velocities in the frame would not fix that either. Test particles have no parent and still blend linearly.
- **Minimum on-screen radius:** done in M3: 3 px radius (`MIN_RADIUS_PX`), a 6 px diameter; design §4 now says "diameter".
- **Resize and DPR:** done in M4: `SceneView` observes its canvas with a `ResizeObserver` (App's `window.resize` listener is gone) and re-arms a `(resolution: Xdppx)` `matchMedia` listener on every change; `resize()` re-reads the pixel ratio (capped at 2).
- **HUD accessibility:** partly done in M3: `title`s (with keys) on every button, `aria-pressed` on the display toggles, and a clearer hint line ("< > speed"). Done in M4: `aria-pressed` on Pause, a `:focus-visible` style, and a narrow-screen layout (below 720 px, `src/ui/layout.ts` + an `@media` block: the tree and the inspector start collapsed, the toggles go below the title, the time bar spans the width and wraps, the key hint is hidden).
- **Touch:** done in M4 (M7 adds on-screen buttons for the keyboard-only actions and a 390 px layout pass): `OrbitController` tracks up to two pointers; two pinch to zoom (`pinchDistance` in `cameraMath.ts`, relative to the gesture's start), and lifting one hands rotation to the other without a click.

## M4 (inspector)

- **Trail sampling at high warp (done 2026-12-10, `sim/trailSampler.ts`):** trails are sampled on the main thread from interpolated frames, at most once per rendered frame. At 1 yr/s Mercury does ~4 orbits per second, so a 60 Hz display gets ~15 samples per orbit (fewer on a slow frame) and the trail is a jagged polygon. Sample in the worker at sim-step resolution (by the same `shouldSample` rule) and ship new trail points with each frame.

- **Display rules:** done in M4 (`src/sim/inspect.ts`): hyperbolic true anomaly in (−π, π]; ω is NaN ("—") when e < 1e-6, and the anomaly is then the argument of latitude.
- **Hill radius:** done in M4: capped at d/2 (`computeParents`). The Eggleton Roche lobe would be more accurate for very unequal close binaries if it ever matters.
- **Test particles:** they have no Hill parent. Add a `parentOf` that classifies any body against the computed Hill radii, and return the hill array so the UI can draw the spheres.
- **Achieved-warp readout:** done in M4: an EMA (α = 0.3) in the store, restarted on warp and pause changes, sampling only new frames received ≥ 100 ms after a change (`acceptSample`). `nextWarp` moves an off-ladder warp to the nearest rung in the direction.

## From the M4 UI review (open)

- **Component tests:** the React components (`TimeBar`, `BodyTree`, `Inspector`) are verified by lint, typecheck, build and browser checks only. They read the singleton `simStore`; to test them, let them take a store from context (`createSimStore()` per test) and add a DOM test environment.
- **Disabled-input tooltips:** the explanation on a disabled field (mass of a test particle, speed without a parent) is a `title` on the disabled `<input>`, which many browsers do not show and screen readers may skip. Show it as visible helper text, or on a wrapper.
- **Time bar width:** done in M7: the bar wraps instead of overflowing (below 1100 px its separators are hidden), and the focus name is cut at 16 em with an ellipsis (full name in its `title`).

## M5 and M6 (collisions, scenarios)

- **Per-frame allocation (still open):** interpolation and render allocate every frame (a `Float64Array` and `Map`s, plus the label candidate lists). Debris is now drawn (M5: one reused `Float32Array`), so this grows with it. Add a fast path for when ids match in order, and reuse buffers.
- **Chained merges:** done in M5 (Task 1): every event of a chain reports the final survivor.
- **Galaxy scenario:** run it with `collisions: false`, because softened stars should not merge.
- **Collision broadphase:** done in M5 (Task 2): sort-and-sweep, 37× faster than brute force for the collision pass at 2000 massive + 5000 debris (13 ms). The whole step is still dominated by O(M² + N·M) gravity, far above the design's 8 ms per frame at 2000 massive bodies. Revisit the '2000 massive' target, or allow a step to span several frames.
- **Debris step cost:** done in M5 (perf pass). The broadphase keeps each state's test-particle order between steps (by id, with the old index as a fast path, in a `WeakMap` keyed by the state) and re-sorts it by insertion sort, falling back to the library sort when the order is far off; it returns a reused pair buffer instead of calling a closure per pair. Measured on the dev machine (dt = 1 h, a debris cloud around Earth, mean of 200 steps, before → after): Solar System + 500 debris: step 1.3 → 0.9 ms (collisions 0.27 → 0.10, Yoshida-4 0.85 → 0.37); + 5000 debris: step 12.6 → 5.2 ms (collisions 3.3 → 1.2, Yoshida-4 8.5 → 4.1). This machine is slower than the reviewer's (who measured 5.5 ms before); the ratio is what carries over. Remaining: gravity is now ~80 % of the step; further gains need fewer force evaluations per step for debris (e.g. a cheaper integrator for test particles) or SIMD/WASM.

## From M5 (create, throw, collide; open)

- **Impact speed at a coarse step:** the adaptive step near a close encounter distorts the impact speed by several per cent (±several %): a 50 km/s throw at Earth merged at 48.35 km/s, because the merge uses the velocity at the start of a 1,440 s step whose first Yoshida-4 sub-drift overshoots deep into Earth's well. Impact energy and debris counts inherit it. Fix with a step limited near close encounters (e.g. dt below a fraction of the time to contact), or by integrating the pair to the contact time before merging.
- **Prediction horizon:** a prediction is capped by a work budget (1e6 pair evaluations, ~4,760 steps in the Solar System), so a path around the Sun covers ~6.5 months, not two orbits; above ~260 massive bodies it is `tooExpensive` and nothing is drawn (the UI shows no message yet). Spread the prediction over ticks, or run it in a second worker.
- **Prediction vs. reality:** the prediction does not merge other bodies and ignores debris, and it starts from the worker's state when the request arrives; the body is created a little later (one throttle interval at most), so at high warp the committed path can differ from the last drawn one.
- **Flashes behind bodies:** flashes are depth-tested and pulled one drawn radius towards the camera, so a far-side impact shows only as a glow around the limb; a body between the camera and the flash hides it (as it should).
- **Drag reference:** the drag velocity is relative to the focus (the reference body), and the scale is the circular speed around the dominant body there. Outside the focus's Hill sphere that scale can be large (30 km/s per 100 px near Earth but outside its Hill sphere). A drag readout (speed in km/s next to the cursor) would help.
- **Placement plane:** the plane is z = const through the reference body; viewed edge-on (elevation near 0) the ray misses it or hits it far away (capped at 1000 camera distances). The hint then says "can't place here"; consider the plane facing the camera when the ecliptic is nearly edge-on.
- **HUD text is not selectable** (`user-select: none`, so drags never select it), except the inputs and the inspector's values.
- **Reference body race:** the UI does not send an `addBody` whose reference body is missing from the last frame, but one that vanishes between that frame and the worker's tick is still ignored silently by the worker. An `addRejected` reply would close it.
- **Fallback focus for a new body:** `SceneView` waits up to 1 s for an added body to appear in the frames before the "focused body vanished" fallback applies; a worker stalled longer than that would still fly to the largest body.
- **Component tests:** `Palette` and the glue in `placementInput.ts` are verified by browser checks only (see "Component tests" above).

## Design deviations

- **Runner over budget:** `SimRunner` drops the backlog when a tick runs out of budget, instead of growing `dt` up to the stability cap (period/200). Revisit with a `maxStableDt` in M4/M5.

## From the final M3 review

These went to M4 (performance and polish); all but the trail mode label are done:

- **Trail uploads:** done in M4 (`trailLine.ts`): a frame without a new sample uploads only the live vertex (`addUpdateRange`), and nothing when it did not move (paused); a new sample uploads the whole buffer (a full ring shifts every point); colours are rewritten only when the length changes, so never once the buffer is full; `TrailBuffer.lastInto(out)` replaces the per-frame tuple. A live range is not added while a whole-buffer upload is still pending (cleared in `onAfterRender`), which would shrink it to the range.
- **Sky texture retry:** done in M4: `SceneView.requestSky()` runs in the constructor and again in every `setBodies` while the sky has no texture (`TextureCache` forgets failed loads, so the next scenario retries).
- **Keys:** done in M4 (`src/ui/keys.ts`): the modifier check covers Space, and every key is matched by `e.key`.
- **Label declutter:** done in M4: `declutter` takes optional per-label `width`/`height` and tests box overlap with a 2 px gap (anchor distance stays the fallback for labels without a box). `SceneView` places each box at its offset corner (`labelOffsetPx`), estimates its size from the name (7.6 px per character, 15 px tall) and measures it once (`offsetWidth`/`offsetHeight`) after it is first shown.
- **Trail mode label:** done (checked in M7): the toggle reads "Trails: star".

## M6 batch 1–4 review (2026-12-08), for Tasks 5–7

- Rewind same-time push: done in Task 5. `RewindBuffer.push` skips a push whose time and step count equal the last entry's (returns false).
- Rewind restore clones the state twice (`RewindBuffer.restore` and `Simulation.restore`): left as is, ~30 KB at 401 bodies.
- small-galaxy: done. 400 points of 5e6 M☉ around a 4e9 M☉ core (disk = half the core). Heavier points (1e7 around 1e9) made the cold disk fragment into clumps; drift and step time re-measured (see the M6 plan, Task 6).
- Duplicate names: done in Task 5. `view.focus` resolves to the first body with that name.

## From M6 (open)

- **Galaxy dynamics:** the disk is stable but shows no spiral arms (N = 400, 5% dispersion). More points need a faster gravity (tree code, WASM) or a step spread over frames.
- **Undo after a rewind:** undo restores the pre-rewind state, but the rewind entries after the rewound moment are gone (the buffer discards them on restore), so the scrubber cannot go forward again.
- **Rewind memory:** each entry is 256 + 68·n bytes; at the galaxy (401 bodies) 600 entries are ~16 MB. Snapshots are taken per second of wall time, so at 10 Myr/s they are 10 Myr apart.
- **Trails in multi-star systems:** trails follow the largest star (Star A in the binary), so the planet's trail curls with the binary's motion; a barycentre frame would read better.
- **Share link size:** the galaxy encodes to ~42 K characters (limit 60 K). More bodies need Export.
- **Save slots in two tabs:** each save or delete reads, changes and writes the whole localStorage entry without locking, so two tabs writing at the same moment can lose one change (last write wins). Documented on `SaveSlots`. M7: an open Scene menu now refreshes its list on the `storage` event, so a change made in another tab shows up; the lost-write race itself remains.
- **Component tests:** `ScenarioMenu`, `SceneMenu` and the scrubber are verified by browser checks only.
