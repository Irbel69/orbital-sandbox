# M6: Scenarios, Rewind, Share, Save/Load — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Ship the full scenario list and a time scrubber to rewind. A scene can be shared as a URL, saved to and loaded from the browser, and exported and imported as JSON.

**Architecture:**
- **Pure scenario builders** in `src/scenarios/`.
- **Pure serialization** of a "scene document" in `src/sim/sceneDoc.ts`, versioned and validated.
- **A rewind ring buffer** in `src/sim/rewind.ts`. It stores packed snapshots without accelerations, under a byte budget.
- **Worker commands:**
  - `loadDoc`: load a scene document;
  - `rewindTo`;
  - `requestDoc`: serialize the current state.
- **The client** gains matching callbacks.
- **The UI** gains a scenario menu, a rewind scrubber in the time bar, and a Share / Save / Load menu.
- **Galaxy rendering:** each body carries a render hint, `BodyInfo.point`. Point bodies are drawn as one `THREE.Points`, like debris, but massive, and they have no labels, trails or tree rows. This lets the galaxy run 1000 stars.

**Read first:**
- `CLAUDE.md`
- design §5
- `docs/plans/review-followups.md`, especially the "Start time", "Snapshot memory" and "Restore" items
- `src/physics/simulation.ts`
- `src/sim/{worker,publisher,protocol,client}.ts`
- `src/scenarios/*`
- `src/render/SceneView.ts`
- `src/ui/{store,TimeBar,Hud}.tsx`
- `src/App.tsx`

**Rules:**
- TDD for every pure module. Never loosen tolerances. One commit per task. Keep this plan in sync with "Implemented as" notes.
- **Memory on this machine is tight.** Run lint, typecheck, test and build one after another.
- **Port 5180 is the user's dev server; never use it.** Use 5181 for your own checks and kill that server afterwards.

---

## Task 1: `Simulation.setTime` and scenario start time

- Add `setTime(t)` to `Simulation`. It resets the step epoch so that `time === t` and keeps time continuous afterwards.
- `Scenario` gains an optional `startTime` (seconds since J2000). It defaults to 0.

**Tests:** after `setTime`, `time` equals `t`; `advance` continues from `t`; snapshot and restore keep `t`.

**Implemented as:** `setTime(t)` starts a new epoch at `t` (with the current `dt`) and also discards the unstepped remainder of `advance()`; the step count, bodies and RNG are untouched; a non-finite `t` throws `RangeError` and changes nothing. The worker's `load` calls `sim.setTime(scenario.startTime ?? 0)` (tested with a mocked scenario registry). 5 tests (4 physics, 1 worker).

**Commit:** `feat(physics): Simulation.setTime for scenario start times`

## Task 2: Scenarios

Add each scenario as a pure builder with physics tests, and register it in `index.ts`. `ScenarioId` grows accordingly. Builders that use randomness take a seed, and their tests assert the output is deterministic.

1. **`earth-moon`:** only the Earth and the Moon, from the J2000 split, re-centred on their barycentre. Focus on Earth. dt 60 s.

   **Test:** the Moon stays bound for 1 year, between 3.5e8 and 4.1e8 m.

   **Implemented as:** `earthMoon.ts` copies Earth and the Moon from `solarSystemScenario()` and subtracts their barycentre's position and velocity; initial view 1.2e9 m. Measured over 1 year (hourly samples): 3.633e8–4.055e8 m, the two-body Kepler range of a = 3.844e8 m, e = 0.0549. Barycentre residual 1.1e-5 m and momentum 2.3e13 kg·m/s (rounding of the heliocentric positions).

2. **`binary-star`:** two 0.8 M☉ stars on a 0.2 AU circular mutual orbit. A circumbinary rocky planet at 1.2 AU, outside the stability limit of about 2.5 × the separation, on a circular orbit around the barycentre. dt 1 h. `star: true` for both stars.

   **Test:** after 5 years the planet stays between 1.0 and 1.4 AU from the barycentre.

   **Implemented as:** `binaryStar.ts`: "Star A"/"Star B" (0.8 M☉, radius 0.8^0.8 R☉ ≈ 0.84 R☉) and an Earth-mass "Planet", all counter-clockwise in the ecliptic. The planet and the binary's barycentre are set up as a circular two-body orbit (binary as a point mass), so the planet is exactly 1.2 AU from the total barycentre and the total momentum is zero by construction (measured exactly 0). Focus Star A at 4 AU. Measured over 5 years (daily samples): planet 1.1856–1.2001 AU (the binary's quadrupole makes it slightly eccentric); separation within −4.4e-9…+9.7e-9 AU of 0.2 AU (tested to ±1e-7 AU).

3. **`rogue-planet`:** the Solar System at J2000, plus a 5 M♃ body coming in at 15 km/s from 40 AU. It is aimed to pass about 2 AU from Jupiter's position at its encounter time, or simply through the inner system at an inclination of about 30°. The exact geometry is the implementer's choice; document it.

   **Test:** it is unbound at the start (positive energy relative to the Sun).

   **Implemented as:** `roguePlanet.ts`, the simple geometry: relative to the Sun, a hyperbola with perihelion q = 2 AU (just outside Mars's orbit), i = 30°, Ω = 0 and ω = 0 (the perihelion is at the ascending node: it comes up from below the ecliptic and crosses it at perihelion), starting inbound at 40 AU with 15 km/s (a = −4.94 AU, e = 1.405, v∞ ≈ 13.4 km/s). 5 M♃ (Jupiter's planet-only GM), radius 1 R♃, dt and the other bodies as in the Solar System, initial view the Sun at 60 AU. The Solar System keeps its barycentric frame, so the whole system drifts at ~70 m/s. Measured with all bodies (daily samples): perihelion 2.03 AU after 11.2 years; closest approaches Mars 0.76 AU, Venus 1.60, Mercury 1.69, Jupiter 2.89, Earth 3.00 AU. **The encounter is 11 years in**, so Task 7's `defaultWarp` for this scenario should be about 1 yr/s. Tests: start distance, speed, inbound; unbound; osculating q and i; the N-body perihelion (1.8–2.3 AU, 10.5–12 years).

4. **`small-galaxy`:**
   - **Stars:** N = 1000 point-mass stars, each 1 M☉ with radius R☉, scaled up for visibility through a render hint (not the physics radius).
   - **Core:** around a 1e6 M☉ core, marked `star: true` and *not* a point.
   - **Disk:** exponential disk with scale length 1 kpc, cut at 4 kpc.
   - **Velocities:** circular velocities from the enclosed mass (core + stars inside r), plus 5% dispersion.
   - **Settings:** softening 50 pc, `collisions: false`, dt = 1e5 years in seconds.
   - **Rendering:** `point: true` and colours by a pure function of temperature or radius.

   **Tests:**
   - total momentum is about 0, to rounding;
   - after 20 steps there are no NaNs and the energy drift is below 1%;
   - the builder is deterministic for a given seed.

   **Measure** one step and record the time. If a step takes more than 8 ms, lower N and document the reason.

   **Implemented as:** `smallGalaxy.ts`, `smallGalaxyScenario(seed = 1, starCount = GALAXY.stars)`. **N = 400, not 1000.** Measured one `Simulation.step()` in Node/Vitest on the dev machine (median of 41 steps after 10 warm-up steps; collisions off): N = 1000: 36 ms (24–43); 500: 7.5 ms (p90 9.9); **400: 5.6 ms (p90 7.3)**; 350: 4.1; 300: 3.2. 400 is the largest N whose p90 stays under 8 ms.
   - Radii from p(R) ∝ R·e^(−R/1 kpc) on [0, 4 kpc] by rejection; z Gaussian with σ = 5% of R (the thickness that a 5% vertical dispersion supports around a point mass); temperatures log-uniform 3000–10000 K, colour `starColor(T)` (Helland's black-body fit, tested: red / white near 6500 K / blue).
   - Circular speeds use the softened attraction of the enclosed mass (core + stars at smaller spherical radius): v² = G·M(<r)·r² / (r² + ε²)^(3/2), so the inner stars are circular in the potential actually integrated. Then a Gaussian 5% of v per component. The whole system is re-centred (position and velocity).
   - Core: "Core", 1e6 M☉, radius R☉, `star: true`, no `point`. Stars "Star 1"…, 1 M☉, radius R☉, `point: true`. `Scenario` gained `collisions?` and `ScenarioBody` gained `point?`; the worker's `load` now passes `collisions` (worker test with a mocked scenario). `point` is not yet in `BodyInfo` (Task 5).
   - Measured: |Σp| / Σ|p| = 4.8e-16 (≤ 1.3e-15 over 5 seeds; tested < 1e-13); energy drift over 20 steps 1.4e-14 (≤ 2.5e-12 over 5 seeds; tested < 1e-10 besides the plan's 1%); mean R 1.677 kpc vs 1.678 expected.
   - **Note:** with 400 M☉ of stars around a 1e6 M☉ core, the disk is dynamically negligible: the stars are on nearly Keplerian orbits about the core (v ≈ 1–6 km/s; periods ~0.1 Gyr inside 0.1 kpc to ~25 Gyr at 4 kpc), so no spiral structure or self-gravity will show. At the plan's 1e14 s/s (≈ 3 Myr/s) the inner stars orbit in tens of seconds and the outer ones in hours.

5. **`legacy-2022`:** a tribute to the original. The Sun and 8 planets on the +x/−x axis, at the original distances (0.387, 0.723, 1, 1.524, 5.2, 9.538, 19.8, 30 AU, with the original's signs) and with the original masses (`legacy/app.js` `globalMasses`). Velocities are circular, from Kepler's third law with M☉ = 1.968e30, the original's own constant. No Moon. All bodies lie in the ecliptic plane.

   **Test:** the planets are on the x axis and their speeds match the original formula.

   **Implemented as:** `legacy2022.ts`. Everything is the original's: its AU (149.6e9 m, not the IAU 1.495978707e11), its G (6.67428e-11) in the speed formula, the masses (`globalMasses`), the radii, the colours (rgba → hex) and the body order. vy = −(2π/T)·x with T from Kepler's third law with 1.968e30 (bit-identical to the original formula, tested), vx = 0; the Sun at rest at the origin. Because the Sun's mass is 1.98892e30, the planets are ~0.5% slower than circular around it (as in the original), and the system's momentum is not zero (its barycentre drifts at 15.7 m/s, also as in the original). dt 3600 s, initial view the Sun at 40 AU. Bodies are named like the Solar System's, so they get the same textures (`BodyInfo.style` falls back to the name); flat colours would need a style override (Task 6/7 decision).

**Commit:** one commit per scenario, `feat(scenarios): <name>`.

## Task 3: Scene document (`src/sim/sceneDoc.ts`, pure)

```
SceneDoc v1 = {
  v: 1, scenario: ScenarioId (base, for dt/softening/collisions), time: number,
  bodies: [{ name, color, style?, star?, point?, kind: 'massive', mass, radius, p:[x,y,z], v:[vx,vy,vz] }],
  view?: { focus?: string, distance?: number }
}
```

Debris is excluded.

**Functions:**
- `docFromState(state, infos, scenario, time, view)`
- `validateDoc(unknown)` returns `SceneDoc` or throws with a clear message. It checks finite numbers, mass > 0, known scenario ids and size limits (≤ 5000 bodies).
- `encodeDoc(doc)` returns a string: JSON compressed with `lz-string` `compressToEncodedURIComponent`. Run `npm i lz-string`.
- `decodeDoc(str)`

**Tests:**
- the round trip is exact: float64 survives JSON, because `JSON.stringify` keeps 17 significant digits;
- each invalid field is rejected with the field name in the message;
- the encoded size of the Solar System is under 4 KB.

**Implemented as:** `src/sim/sceneDoc.ts`.
- `docFromState(state, infos: ReadonlyMap<id, BodyInfo>, scenario, time, view?)` skips `Kind.Test`, throws for a massive body without a `BodyInfo`, writes `style`/`star`/`point` only when set, and turns −0 into 0 (JSON would, so the round trip is exact with `toEqual`).
- `validateDoc` returns a clean copy with only the known fields (no extra keys survive into the worker or storage). Errors read `invalid scene: <field> <rule>, got <value>` with the field path (`bodies[3].mass`, `view.distance`). Beyond the plan: 1 to 5000 bodies (an empty scene is rejected); `color` must be `#rrggbb` (it reaches the DOM); `name` 1–100 characters, `style` ≤ 64, `view.focus` ≤ 100; `radius` ≥ 0 (as `BodyState` allows).
- `decodeDoc` rejects strings over 2,000,000 characters before decompressing, and anything that does not decompress to JSON ("the link does not contain a scene").
- The scenario id list is now a run-time constant, `SCENARIO_IDS` in `scenarios/types.ts` (`ScenarioId` is derived from it). `BodyInfo` gained `point?` (set by the worker in Task 5).
- `lz-string` 1.5.0 (ships its own types).
- Measured encoded sizes (characters): Solar System 1854 (JSON 2366; the test bound is the plan's 4 KB), earth-moon 494, binary-star 575, rogue-planet 1957, legacy-2022 957, **small-galaxy 41,655** (N = 400; under Task 7's 60 KB share limit, N = 1000 would not have been).

**Commit:** `feat(sim): versioned scene documents with URL-safe encoding`

## Task 4: Rewind buffer (`src/sim/rewind.ts`, pure)

`RewindBuffer(byteBudget = 64 MB, maxEntries = 600)`:
- `push(sim)` stores a packed snapshot: positions, velocities, masses, radii, kinds, ids, `nextId` and the time/epoch fields. It stores no accelerations and **no debris** (debris after a rewind is a cosmetic loss; document it). It also stores `rngState`.
- When the byte budget or `maxEntries` is exceeded, the oldest entries are dropped.
- `list()` returns `{ index, time }[]`.
- `restore(sim, index)` rebuilds the `BodyState` (through `add`, so the id map is right, and `nextId` is kept) and sets the clock. Entries newer than `index` are discarded.
- `clear()`.

**Tests:**
- restoring an entry and stepping N times gives the same result as the original run from that point, bit for bit, when there is no debris;
- budget eviction;
- ids and `nextId` are preserved, so a body added after the restore gets a fresh id;
- the list is ordered by time.

**Implemented as:** `src/sim/rewind.ts`.
- An entry is one `Float64Array` (x, y, z, vx, vy, vz, mass, radius per massive body) plus a `Uint32Array` of ids, the next id, and `Simulation.clock()` (new: the snapshot's clock, remainder and RNG fields without cloning the state). **No kinds** (only massive bodies are stored) and **no `born`** (only debris uses it). `RewindBuffer.entryBytes(n)` = 256 + 68·n bytes, counted against the budget.
- **Deviation: `index` is a stable entry id**, not the position in the list. Positions shift whenever the oldest entry is evicted, so a `rewindTo` built from a list up to 1 s old could restore the neighbour of the entry the user chose. `restore` returns `false` (changing nothing) for an index that is gone; the worker should ignore it, like other ids that no longer exist.
- `push` first drops entries at or after the current time (a second push at the same time, or time went back), so the list stays strictly increasing in time; then the oldest go until both limits hold. An entry larger than the whole budget is not kept.
- `restore` rebuilds the state with the new `BodyState.addWithId(b, id)` and `reserveIds(n)` (plus a `nextFreeId` getter) and hands it to `Simulation.restore` (so `sim.state` is a new object: re-read it). The next id is the **higher of the saved and the current** one, so an id handed out after the snapshot and rewound away is not reused either (a stale reference on the main thread can never name another body). The restored entry stays; newer ones are discarded.
- Tests: a Solar System run (with a body removed beforehand and a remainder pending) restored and advanced 500 h + 1234 s matches the original bit for bit, clock and next id included; ids and next id; debris dropped and RNG restored; time order and stable indices; same-time and earlier pushes; restore discards newer entries; a gone index; byte-budget and `maxEntries` eviction; an oversize entry; defaults and `clear`.
- Accelerations are recomputed on the first step after a restore; because test particles exert no force and the massive bodies keep their order, they equal the cached ones bit for bit (the replay test covers it).

**Commit:** `feat(sim): rewind ring buffer with byte budget`

## Task 5: Worker and client integration

**Protocol:**
- `ToWorker`: `loadDoc {doc}`, `rewindTo {index}`, `requestDoc {requestId, view}`.
- `FromWorker`: `rewindList {entries}`, sent whenever it changes but at most every 1 s; and `doc {requestId, doc}`.
- `BodyInfo` gains `point?: boolean`.

**Worker:**
- Push a snapshot every 1 s of wall time while running, not while paused or hidden.
- `load` and `loadDoc` clear the buffer.
- `rewindTo` restores, re-posts `loaded`-like body infos if the set of bodies changed (via a `reset` message carrying the full infos, so the UI rebuilds), and pauses.
- Scenario options (dt, softening, collisions) come from the doc's base scenario.

**Client:** matching callbacks.

**Tests:** worker tests with fake timers for snapshot cadence, rewind and loadDoc.

**Implemented as:**
- Protocol: `loadDoc {doc}`, `rewindTo {index}`, `requestDoc {requestId, view?}`; `rewindList {entries}` and `doc {requestId, doc | null}`. **No separate `reset` message:** a rewind answers with the existing `restored` message (`action: 'rewind'`, every live body's `BodyInfo`), which already makes the client skip the blend and `SceneView.syncBodies` rebuild. `loaded` gained `scenario` (the base scenario id). `BodyInfo.point` and `style` are filled from the scenario or document body (`ScenarioBody.style` is new).
- Worker: `load` and `loadDoc` share `start()`, which clears the undo stack and the rewind buffer and pushes one entry at the start time (so the scrubber reaches the start). Then one push per 1 s of wall time while the runner is not paused (paused, or the tab hidden); `rewindList` is posted only when a push stored an entry, plus after a load and a rewind. `loadDoc` validates again (a bad document is an `error`), and takes dt, softening and collisions from `loadScenario(doc.scenario)`. **Duplicate names:** the focus is the first body whose name is `view.focus` (then the base scenario's focus, then the first body).
- Review items: `RewindBuffer.push` now returns whether it stored an entry, and **skips a push whose time and step count equal the last entry's** (pausing right after a rewind no longer replaces the restored entry with a new index). `has(index)` was added. The double clone on restore (`restoreState` builds a state, `Simulation.restore` clones it) was left: ~30 KB at 401 bodies.
- **Undo and rewind:** a rewind is recorded on the undo stack like an edit, so Ctrl+Z after a rewind returns to the moment it was made (and redo goes back). Undo does not touch the rewind buffer (its next push drops entries at or after the undone time). The store mirrors the pause (`setPaused`), keeps the list (`rewind`), and the toast says "Rewound · Ctrl+Z to undo".
- Also: the store re-selects a selected body that a delete (or an undo) took away when an undo or redo brings it back, until the user selects something else.
- `SimClient`: `onRewindList`, `requestDoc(view?)` → `Promise<SceneDoc>` (rejected on a worker error or dispose).
- Tests: snapshot cadence (load, 1 s, none paused or hidden), rewind (restored bodies, truncated list, pause, gone index, undo of a rewind), requestDoc/loadDoc round trip (time, focus on the first of two same-named bodies, distance, undo cleared), hints, invalid doc; rewind same-time push; store re-selection, `setPaused`, `rewind`.

**Commit:** `feat(sim): rewind and scene documents in the worker`

## Task 6: Rendering point bodies

**`SceneView`:**
- Bodies with `point: true` are drawn in one `THREE.Points` with per-vertex colour, a soft round sprite texture and additive blending. Their size is at least 2 px; they stay under the bloom threshold, except the core star.
- Point bodies are excluded from labels, trails, the tree and picking. The core stays a normal body.
- The camera far plane must cover kiloparsec distances: about 1e20 m with the log depth buffer. Raise `maxDistance` accordingly for this scenario. A scenario can set an `initialView` distance of about 2e20.

**Controller browser check:** load the galaxy; it rotates; frame time is acceptable.

**Implemented as:**
- `SceneView.addBody` keeps a point body's info and linear colour (×0.8, so a single point stays under the bloom threshold) but creates no visual, label or trail; picking and labels only look at visuals, so points are never picked or labelled. `packPointBodies` (`effects.ts`, pure, tested) writes their float32 positions relative to the origin every frame and the colours only when the ids or their order change (the arrays grow by doubling); one `THREE.Points` with `vertexColors`, the glow texture as a round sprite, 5 px (`sizeAttenuation: false`), additive blending, no depth write. `buildTree` leaves points out (a child of a point becomes a root); orbit lines (O) skip them; the fallback focus and the trail reference star never pick one. The galaxy's core is a normal star body with the Sun's style.
- Ranges: camera far plane 1e23 m; `setView` sets `maxDistance` to max(1e15, 20 × the scenario's view distance); `MAX_FLY_SPEED` 1e15 → 1e21 m/s.
- H: a star heavier than 150 M☉ gets no habitable zone (`hasHabitableZone`; the 4e9 M☉ core would have drawn a 1e27 m ring).
- **small-galaxy masses (review item):** 400 points of **5e6 M☉** around a **4e9 M☉** core (disk = half the core, so self-gravity matters). Tried in the browser: 1e7 M☉ points around a 1e9 M☉ core (disk 4× the core) broke into clumps within ~300 Myr; 2.5e6 around 1e10 stayed a disk but is nearly Keplerian; 5e6/4e9 stays a rotating disk through 300 Myr. A point at 2 kpc moves at ~106 km/s and orbits in ~116 Myr. Re-measured (Node, 5 seeds): energy drift over 20 steps 4.5e-5–1.45e-4 (test bound 5e-4, the plan's 1% also asserted), over 2000 steps (200 Myr) ≤ 6.3e-4; step median 4.2–4.6 ms, p90 6.0–6.4 ms (N = 400 unchanged, under 8 ms). Commit `fix(scenarios): small-galaxy disk with self-gravity (5e6 M☉ points, 4e9 M☉ core)`.
- Browser (headless Chromium, dev machine): the galaxy renders as a disk of coloured points with a glowing core, runs at 10 Myr/s achieved, **66 fps** (the Solar System: 61–65 fps).

**Commit:** `feat(render): point bodies for many-body scenarios`

## Task 7: UI

1. **Scenario menu.** A button at the top left opens a list of scenarios with one-line descriptions.
   - Loading one resets the trails and the selection, and picks a sensible warp per scenario. A scenario can define `defaultWarp`; the galaxy uses about 1e14 s/s.
   - The warp ladder must reach high enough for the galaxy, so extend `WARP_STEPS` with 100 yr, 1 kyr, 1 Myr and 10 Myr per second. `formatDuration` gains `kyr` and `Myr`, with tests.
2. **Rewind scrubber.** A small second range input in the time bar, over the rewind list.
   - Dragging it previews nothing. Releasing it sends `rewindTo` and pauses.
   - It shows the time of the selected entry, and it is disabled when there are fewer than 2 entries.
3. **Share / Save / Load menu.**
   - **Share:** requests the doc, builds `#scene=<encoded>`, copies the URL to the clipboard and shows "Link copied". If the encoded string is over 60 KB, say it is too big to share and offer Export instead.
   - **Save:** stores the doc in a named slot in `localStorage` (`orbital-sandbox:saves`). Include a list of slots with load and delete, and confirm overwrite inline.
   - **Export:** downloads `scene.json`. **Import:** a file input that validates the file and shows errors inline.
4. **Startup.** If the URL hash has `#scene=`, decode and validate it, then `loadDoc` it instead of the default scenario. On an invalid doc, show the error overlay with a "load default" button.

Pure helpers (hash parsing, slot storage with an injectable storage) are tested.

**Controller browser check:**
- every scenario loads;
- the scrubber rewinds;
- a share URL round-trips in a new tab;
- save, load and delete slots work;
- export and import work.

**Implemented as:**
- **Scenario menu** (`ScenarioMenu`, `Menu`): "Scenarios ▾" after the title lists `SCENARIO_CATALOG` (`scenarios/catalog.ts`: id, name, one line, `defaultWarp`; tested against `SCENARIO_IDS` and the ladder). Picking one sets its warp and sends `load`; the view resets the trails, the selection (to the focus) and the camera (locked on the scenario's focus, `jumpTo`). Default warps: Solar System, Earth–Moon, Legacy 1 d/s; binary star 7 d/s; rogue planet 1 yr/s; galaxy 10 Myr/s. A loaded document gets its base scenario's warp. The store keeps `scenario` (from `loaded.scenario`), marked in the menu.
- **Warp ladder:** `WARP_STEPS` gained 100 yr, 1 kyr, 1 Myr and 10 Myr per second; `formatDuration` has `kyr` and `Myr`; `formatDate` shows "J2000 + 49 Myr" outside the Date range (~270 kyr) instead of "—".
- **Rewind scrubber** (`TimeBar`): ⟲ and a second range over `store.rewind`, disabled below 2 entries, at rest on the newest. Dragging picks an entry (by its stable id) and shows its date in place of the date readout (inserting a readout shifted the centred bar under the pointer); the native `change` event (release, or a key step) sends `rewindTo`, which pauses. **New key B** (free in the M5b table): rewind to the newest snapshot before the current time (`previousRewindEntry`, tested); Ctrl+Z undoes a rewind (Task 5). Added to `bindings.ts` (help overlay), the hint line and the README.
- **Scene menu** (`SceneMenu`, pure helpers in `ui/sceneIO.ts`, tested with an in-memory storage): Share link (requests the doc with the locked body's name and the camera distance, `#scene=<encoded>`, copies it and shows "Link copied"; if the clipboard is refused, a read-only field to copy from; over 60,000 characters it says to use Export); Export (`scene.json`) and Import (a file input; errors inline, e.g. "bad.json: invalid scene: bodies[0].color must be #rrggbb"); Save to a named slot (`orbital-sandbox:saves`, `{ v: 1, slots: [{ name, savedAt, doc }] }`, names trimmed 1–60 characters, inline "Overwrite …? Overwrite / Cancel"), a slot list (newest first, with the scene date) with Load and ×. Unreadable storage counts as empty, damaged slots are skipped, a refused write (quota) shows its message.
- **Startup:** the `#scene=` hash is read once at module load (StrictMode runs effects twice) and then cleared from the address bar. A valid scene is `loadDoc`ed; an invalid one shows the error overlay with the reason and "Load the Solar System" (nothing loads until then).
- Trail button label "Trails: star" (it follows the largest star; followup from M3).
- **Deviation:** one commit instead of one per item, `feat(ui): scenario menu, warp ladder to 10 Myr/s, rewind scrubber, share/save/load and startup links` (the items share `App.tsx`, the store, its tests and the time bar).
- Browser checks (port 5181, headless Chromium): every scenario loads from the menu, locked on its focus with its warp (fps 61–66; galaxy 66 at 10 Myr/s); the scrubber drag rewinds and pauses, B steps back, Ctrl+Z returns; a share link (Mars deleted, Saturn locked, 1.7 K characters) opened in a new tab gives the same 9 bodies, time, focus and distance; an invalid link shows the overlay and its button loads the Solar System; save, overwrite prompt, load from another scenario and delete; export downloads `scene.json`, a bad import shows the field error, the good one loads; the ladder steps to 1 kyr/s and the galaxy shows 10 Myr/s; Delete then Ctrl+Z re-selects Jupiter.

**Commit:** one per item.

## Task 8: Docs

Update `CLAUDE.md` and `review-followups.md`.

**Implemented as:** `CLAUDE.md` (scenarios and catalog, worker commands and messages, scene documents, rewind, undo of a rewind, point bodies, menus, B, store fields), `review-followups.md` (the batch 1–4 items closed, open M6 items), and the README (a Scenes section; B and the scrubber in the controls table).

**Commit:** `docs: M6 status`
