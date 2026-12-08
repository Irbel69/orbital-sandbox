# M5b: Universe Sandbox Controls — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** Match the controls of the modern Universe Sandbox (Steam) exactly, as the user asked.

**Sources** (researched 2026-12-08):
- Official wiki, [Keyboard Controls](https://universesandbox.fandom.com/wiki/Keyboard_Controls) and [Camera](https://universesandbox.fandom.com/wiki/Camera): the most authoritative modern lists.
- [Official blog, "Exploring some lesser-known features"](https://universesandbox.com/blog/2016/03/exploring-features/): WASD flight, C to land, Tab to hide the UI, Ctrl+Z to undo.
- [Steam guide](https://steamcommunity.com/sharedfiles/filedetails/?id=3339515927): right-click rotates, middle-click moves the camera, the wheel zooms.

The legacy (2011) bindings are **not** used.

## Target bindings

| Input | Action |
|---|---|
| Left click on a body | **Select**: opens the inspector. No camera move. |
| Double-click on a body | **Lock the camera** to it: fly-to, then follow. |
| Left or right drag | Locked: orbit around the locked body. Free: look around (rotate the camera itself). |
| Middle drag | Pan or move the camera. This unlocks it into free mode. |
| Wheel | Locked: zoom (distance). Free: dolly forward or back along the view. |
| W / S | Move the camera forward / backward. This unlocks into free mode. |
| A / D | Move left / right (unlocks). |
| R / F | Move up / down (unlocks). |
| Q / E | Roll the camera counter-clockwise / clockwise. |
| ↑ / ↓ | Zoom in / out on the locked body. |
| ← / → | Rotate around the locked body. When free, yaw the camera. |
| C | Land the camera on the surface of the selected body. Press C again to return to the previous view. |
| G | Toggle the simulation grid. |
| H | Toggle habitable zones. |
| I | Toggle icons: the minimum-size markers, i.e. visual vs real scale. **R moves from scale to camera-up.** |
| L | Toggle labels. |
| O | Toggle orbits: osculating Kepler ellipses. |
| T | Toggle trails (cycles off / Sun / focus, as today). |
| , / . | Slower / faster. `<` and `>` also work. |
| Space | Pause and resume. |
| 1–8 | Start placing the template with that hotkey (1 = Asteroid … 6 = Sun-like star). **This replaces N.** |
| Backspace / Delete | Remove the selected body **immediately**. It can be undone. |
| Ctrl+Z / Ctrl+Shift+Z (and Ctrl+Y) | Undo / redo user edits: add, delete, property edits. |
| Tab | Hide or show the whole UI. Keep it reachable from the keyboard: when the UI is hidden, Tab shows it again. Use `preventDefault` only when the canvas or body has focus, so Tab navigation still works inside the panels. |
| F10 | Save a screenshot (PNG of the canvas, including post-processing). |
| Esc | Cancel placement, otherwise deselect, otherwise leave free or landed mode. |
| F1 or ? | Show a help overlay listing these controls. |

**Movement speed:** WASD/RF speed scales with the distance to the nearest body, or the locked distance before unlocking: about 1 distance per second. Holding Shift moves 4× faster. Movement is smooth, with acceleration and damping, and runs per frame on the main thread.

## Architecture

The `OrbitController` currently assumes origin = focus. It becomes a `CameraController` with three modes:
- **`locked`:** as today. Origin = the body.
- **`free`:** the origin is the camera's own world position, a float64 kept by the controller. Orientation is a quaternion, and movement is integrated in float64.
- **`landed`:** the camera is attached to the body's surface at 1.002 R in the body's rotating frame, using the existing `bodyAxes` and spin, and looks at the horizon. Drag looks around.

The pure math lives in `src/render/cameraModes.ts` with tests:
- the free-fly integration;
- quaternion yaw, pitch and roll;
- unlocking that keeps the view continuous, so the camera does not jump;
- the landed camera's frame;
- distance-scaled speed.

## Tasks

1. **CameraController modes** (pure math with TDD, then glue):
   - locked/free/landed, with WASD/RF/QE, arrows, middle-drag pan, right-drag, and the wheel in each mode;
   - double-click locks; a single click selects;
   - floating origin in free mode;
   - unlock and lock transitions without a visual jump (test);
   - picking and labels keep working in every mode.

   **Commit:** `feat(render): free, locked and landed camera modes with Universe Sandbox bindings`

   **Implemented as:** `cameraModes.ts` (pure, tested): quaternion helpers, `orbitPose` (locked pose with roll), `freeLook`/`rollBy` (local axes, spacecraft-style), `flyStep` (exponential approach, time constant 0.15 s, integrated exactly so it does not depend on the frame rate), `flySpeed` (1 nearest-surface distance per second, Shift ×4), `nearestSurfaceDistance`, `lockFromPose` (free → locked without a jump), `landedPose`/`latLonOf`/`surfaceFrame`/`headingOf` (1.002 R in the body's rotating frame from `BodyVisual.axes`), `blendOffset` (log-distance blend for the landing transition) and `isDoubleClick`. `CameraController.ts` replaces `OrbitController`: it owns the mode, the fly-to, the held keys (read per frame, cleared on blur, ignored with Ctrl/Meta/Alt, in form fields or when a handler already used the key), and the floating origin (the look point when locked, else the camera itself). `SceneView` passes it a `CameraWorld` over the last frame. Decisions:
   - The free camera stays relative to an anchor body (the last locked one), so it moves along with it while time runs; at 1 d/s an inertial camera would lose Earth at once. If the anchor vanishes, the camera switches to absolute coordinates where it is.
   - The drag follows "grab" semantics in every mode: the content follows the pointer, as the locked orbit already did.
   - Free mode: ↑/↓ dolly and ←/→ yaw. Landed mode: arrows look around; the wheel does nothing; W/A/S/D/R/F take off into free mode from the landed pose.
   - C lands with a 1.2 s blend, starting at the point below the camera and facing along its heading. C again blends back to the saved view (locked or free). Esc returns from free or landed mode to the last locked body.
   - Q/E roll also applies in locked mode, and the roll fades out during a fly-to.
   - I toggles scale and R is camera-up; N is unchanged.
2. **Selection vs lock:** the store separates `selectedId` (inspector) from `lockedId` (camera). Wire canvas click, double-click, label click (select) and label double-click (lock). The tree row keeps its current fly-to and lock on click; Enter on a row also locks.

   **Commit:** `feat(ui): single click selects, double click locks the camera`

   **Implemented as:** the store's `focusId` became `lockedId`. `lock(id)` is the user's request: it selects the body and bumps `lockRequest`, which `App` turns into `view.focusOn`, so a double-click on the anchor body re-locks from free mode. `locked(id, auto)` is the view's report, with the old fallback selection rule. `cameraMode` mirrors the view (the tree's ◎ and the inspector's "Lock camera" button show the lock only while locked). `SceneView.onBodyClick(id, double)` serves both the canvas (the controller detects a double click: two clicks within 400 ms and 8 px) and the labels (`click`/`dblclick`). Tree rows and the inspector button lock; Enter or Space on a row activates its button, so it locks too. A new body is locked on. Esc cancels the placement, else deselects, else returns to the last locked body. While placing, C still commits a circular orbit.

   **Review fixes** (`fix(render): camera review fixes`): free flight is braked by `limitApproach` (one frame closes at most half the distance to the nearest surface and never ends below 1.002 R; the velocity becomes what was travelled), and the minimum fly speed is 0.5 m/s; the wheel and pinch dolly is clamped by `clampDolly` with the dolly still pending (decaying with τ); `reanchor(absorbed, survivor)` for every merge keeps a free camera in place anchored on the survivor and takes a landed one off into free mode; a lock on a body missing from the frames waits up to 2 s for it without moving the camera. A drag clears the last click (no false double clicks); held keys use `e.code`, and Meta clears them; the wheel returns early when landed; free pans scale by min(anchor distance, nearest surface); a click on empty space deselects; the landed body is drawn with a 256 × 128 sphere.
3. **Display overlays:**
   - **G grid:** a polar grid on the plane parallel to the ecliptic through the locked body. Rings are spaced at 1-2-5 × 10ⁿ m, chosen by camera distance, and fade with distance.
   - **H habitable zone:** for every star, an annulus from 0.95 to 1.67 AU × √(L/L☉), with L/L☉ = (M/M☉)^3.5 for main-sequence stars. Show it as a translucent green ring in the star's equatorial plane (or the ecliptic). The pure L and HZ helpers get tests.
   - **O orbits:** osculating ellipses for every massive body relative to its Hill parent. The worker publishes elements for all massive bodies (not only the selected one) at 2 Hz in an `orbits` message. The ellipse is sampled at 256 points, in the body's colour at low alpha, and positioned at parent − origin. Hyperbolic orbits draw the near branch out to about 3 times the periapsis distance.
   - **I icons:** the existing visual/real scale toggle, now on I.

   **Commit:** one per overlay.

   **Implemented as:** one commit for the three overlays, since they share the worker message and the overlay module. `overlays.ts` (pure, tested): `gridStep` (the 1-2-5 step ≥ a quarter of the camera distance), `luminosity`, `habitableZone`, `orbitPoints` (ellipse: 257 points from a given true anomaly, closed; parabola and hyperbola: 256 points between r = 3 q on both sides, always inside the asymptotes) and `trueAnomalyOf`. The worker's `orbits` message (`watchOrbits` on while O or H is on; ~2 Hz while time moves, at once after any command but select/predict) carries every massive body's mass and `p = h²/μ, e, i, node, argPeri` around its Hill parent (`sim/orbits.ts`, tested). `overlayObjects.ts` draws: a 10-ring, 12-spoke grid with per-vertex alpha fading outwards; one shared annulus geometry (0.95–1.67) scaled by AU·√L per star, translucent green in the ecliptic plane; one line per orbit in the body's colour at 0.4 alpha, at parent − origin, resampled so that a point sits on the body (a chord of a 256-point 1 AU circle cuts ~11 000 km inside, which visibly missed Earth). The HUD toggles show the key and state of G, H, O, I (Icons = visual scale), L and T.
4. **Undo/redo:** the worker keeps an undo stack of up to 30 packed snapshots, reusing the M6 `RewindBuffer` packing.
   - Push before each user mutation (`addBody`, `setBody`, `removeBody`).
   - `undo` restores the top entry and pushes the current state onto a redo stack. Any new mutation clears redo.
   - Undo restores the full state (bodies and time) as it was right before the edit. This matches Universe Sandbox, and the time jump is acceptable.
   - Delete becomes immediate: the inspector's two-click confirm goes away, and Backspace/Delete remove the selected body.
   - Toast messages: "Deleted Jupiter · Ctrl+Z to undo".

   **Commit:** `feat: undo/redo for edits; immediate delete`

   **Implemented as:** `packState`/`restoreState` were extracted from `RewindBuffer` (which drops entries at or after a new entry's time, so it cannot hold several edits made while paused); `undo.ts` `UndoStack` (≤ 30, tested) uses them. The worker records before a mutation only when it will happen (the id exists, the reference body exists), keeps every body's `BodyInfo`, and answers `undo`/`redo` with `restored` (the bodies that exist now, or null). The client does not blend the next frame with the one before; `SceneView.syncBodies` adds unknown bodies (ids that come back reuse their hidden visuals) and restarts trails, flashes and the prediction; the store learns the infos and drops a selection that is gone; a placement around a body that vanished ends. Toasts: "Deleted Jupiter · Ctrl+Z to undo", "Undone · Ctrl+Shift+Z to redo", "Nothing to undo".
5. **Keys and UI:** 1–8 template hotkeys (shown on the palette buttons), Tab hides the UI, F10 screenshot, F1/? help overlay, Esc cascade. Keep all existing guards: modifiers, form fields, auto-repeat. Remove N, and move R to camera-up.

   **Commit:** `feat(ui): Universe Sandbox key bindings, hide UI, screenshot, help overlay`

   **Implemented as:** `templateHotkey` reads 1–8 by `e.code` (digit row or keypad, so AZERTY works) and `templateForHotkey` maps it to the palette (6 templates today); the same key again cancels (`toggleTemplate`, as the palette button). `nextTemplate` and N are gone. Tab (`hideUi`) toggles `uiHidden` only when the focus is on the body or the canvas and Shift is not held; `.hud[hidden]` hides every panel (the labels stay, they are L's). F10: `SceneView.requestScreenshot` reads `toDataURL` right after the next `composer.render()`, in the same task, so `preserveDrawingBuffer` stays off. F1 or ? toggles `Help` (outside the HUD, from `bindings.ts`, which the README table mirrors); while it is open only Esc and F1/? act. Esc: help → placement → selection → back to the locked body.
6. **Docs:** a README controls table and `CLAUDE.md`.

   **Commit:** `docs: controls`

   **Implemented as:** a README controls table and CLAUDE.md (CameraController, cameraModes, overlays, undo, lockedId/cameraMode, keys).

**Rules:**
- TDD for the pure parts. Never loosen tolerances.
- Run checks one after another; memory on this machine is tight.
- Never use port 5180, which is the user's dev server. Use 5181 for your own browser checks and kill it afterwards.

**Controller browser checks:**
- WASD flight with no jumps;
- double-click locks and single click selects;
- landing on Earth with C;
- G, H, O, I, T and L;
- 1–6 to place;
- Delete followed by Ctrl+Z restores the body;
- Tab, F10 and F1.
