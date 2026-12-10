import type { BodyState } from '../physics/state';
import type { TemplateId } from '../scenarios/templates';
import type { ScenarioId } from '../scenarios/types';
import type { HierarchyEntry, InspectData } from './inspect';
import type { OrbitInfo } from './orbits';
import type { RewindEntryInfo } from './rewind';
import type { SceneDoc, SceneView } from './sceneDoc';
import type { TrailMode } from './trailSampler';

/** Static, per-body data sent once when a scenario loads. */
export interface BodyInfo {
  id: number;
  name: string;
  color: string;
  radius: number;
  star: boolean;
  /** Key into BODY_STYLES (texture, pole, spin) for a body created from a template; else the name is the key. */
  style?: string;
  /** Render hint: drawn as a point sprite, without label, trail or tree row (galaxy stars). */
  point?: boolean;
}

export type Vec3 = [number, number, number];

/** What restored a whole state: an undo, a redo, or a rewind. */
export type RestoreAction = 'undo' | 'redo' | 'rewind';

/** A merge, as published to the main thread. */
export interface CollisionInfo {
  /** Impact site (m): the survivor's surface along the impact normal, right after the merge. */
  x: number;
  y: number;
  z: number;
  /** Unit vector from the survivor's centre towards the absorbed body at first contact. */
  nx: number;
  ny: number;
  nz: number;
  /** Kinetic energy of the relative motion (J). */
  energy: number;
  /** Relative speed at the merge (m/s). */
  impactSpeed: number;
  survivorId: number;
  absorbedId: number;
}

/** One instant of the simulation, packed into exactly-sized arrays that can be transferred. */
export interface FrameSnapshot {
  /** Simulated seconds since the scenario epoch. */
  time: number;
  /** Simulated seconds per real second actually achieved. */
  achievedWarp: number;
  count: number;
  ids: Uint32Array;
  kinds: Uint8Array;
  radii: Float64Array;
  /** x0, y0, z0, x1, ... in metres. */
  positions: Float64Array;
  /**
   * Trail points recorded since the last frame, after every physics step (`TrailSampler`): records of
   * `TRAIL_RECORD` values (id, time, reference id or 0, x, y, z relative to the reference), oldest first.
   */
  trail: Float64Array;
  /** The epoch of the `setTrails` the trail points were recorded under. */
  trailEpoch: number;
}

export type ToWorker =
  | { type: 'load'; scenario: ScenarioId }
  /**
   * Loads a scene document (validated again in the worker; an invalid one is an error). dt, softening and
   * collisions come from its base scenario. The focus is the first body that is not a point with `view.focus`
   * as its name.
   */
  | { type: 'loadDoc'; doc: SceneDoc }
  /**
   * Restores rewind entry `index` (from `rewindList`) and pauses. Newer entries are discarded. Undoable
   * like an edit. Answered by `restored` (action 'rewind'); an index that is gone is ignored.
   */
  | { type: 'rewindTo'; index: number }
  /** Serializes the current scene (massive bodies; no debris) with `view`. Answered by `doc`. */
  | { type: 'requestDoc'; requestId: number; view?: SceneView }
  /**
   * The trail frame (see `TrailMode`) and, for 'focus', the locked body. Every trail starts over; the points
   * then carry `epoch`, so the main thread can drop those recorded under an earlier setting.
   */
  | { type: 'setTrails'; mode: TrailMode; focusId: number | null; epoch: number }
  /**
   * The predicted path of existing body `id` (O, selected): integrated on a copy without debris, at most
   * two periods around its Hill parent within PATH_WORK_BUDGET, in slices of PATH_SLICE_WORK per worker tick.
   * Always answered by `path` (empty when the body is gone, position-locked or it is too expensive, or when a
   * newer request or a load supersedes it).
   */
  | { type: 'predictPath'; requestId: number; id: number }
  | { type: 'setWarp'; warp: number }
  | { type: 'setPaused'; paused: boolean }
  /** The page is hidden: stop stepping without touching the user's paused setting. */
  | { type: 'setHidden'; hidden: boolean }
  /** Stream `orbits` messages (about 2 Hz while time moves, and after every change) or stop them. */
  | { type: 'watchOrbits'; on: boolean }
  /** The body to stream `inspect` messages for, or null for none. */
  | { type: 'select'; id: number | null }
  /**
   * Edits a body; omitted fields are kept. `speed` (m/s) is relative to the parent, keeping the direction
   * (see `velocityForSpeed`). An id that no longer exists is ignored; an invalid value is an error.
   */
  | { type: 'setBody'; id: number; mass?: number; radius?: number; speed?: number; locked?: boolean }
  /** Deletes a body; an id that no longer exists is ignored. */
  | { type: 'removeBody'; id: number }
  /**
   * Undo the last user edit (addBody, setBody, removeBody): restores the whole state right before it, its
   * simulated time included (debris is dropped). Redo restores the state the last undo left. A new edit
   * clears redo. Answered by `restored`.
   */
  | { type: 'undo' }
  | { type: 'redo' }
  /**
   * Creates a body from a template at `position` (m). 'circular' puts it on a circular orbit around the
   * dominant body there (see `dominantBodyAt`, `circularVelocity`). Answered by `bodyAdded`.
   * An unknown template or a non-finite value is an error that stops the simulation ("addBody: …").
   * With `relativeTo`, `position` and a `velocity` vector are relative to that body's state when the command
   * arrives (so time may run while the user aims); a `relativeTo` that no longer exists ignores the command.
   * With `balance`, the rest of the system takes the opposite momentum (`balanceMomentum`), so nothing drifts;
   * the velocity relative to every other body is kept.
   */
  | {
    type: 'addBody'; template: TemplateId; position: Vec3; velocity: Vec3 | 'circular'; relativeTo?: number;
    balance?: boolean;
  }
  /**
   * Predicts the path of the body `addBody` would create, without creating it. Always answered by
   * `prediction`; invalid input (or a `relativeTo` that is gone) gets an empty one (not an error). Does not
   * force a frame. `relativeTo` as for addBody; the answer is then relative to that body too.
   */
  | {
    type: 'predict'; requestId: number; template: TemplateId; position: Vec3; velocity: Vec3 | 'circular';
    relativeTo?: number; balance?: boolean;
  };

export interface LoadedMessage {
  type: 'loaded';
  /** The scenario, or the base scenario of a loaded document. */
  scenario: ScenarioId;
  bodies: BodyInfo[];
  initialFocusId: number;
  initialDistance: number;
}

export type FromWorker =
  | LoadedMessage
  | { type: 'frame'; frame: FrameSnapshot }
  /** Every massive body and its Hill parent; posted when it changes (checked about every 500 ms). */
  | { type: 'hierarchy'; entries: HierarchyEntry[] }
  /** The selected body, about every 250 ms while time moves and at once after a change; null once it is gone. */
  | { type: 'inspect'; data: InspectData | null }
  /**
   * Every massive body's mass and osculating orbit around its Hill parent, while `watchOrbits` is on: about
   * every 500 ms while time moves, and at once after a command that may change them.
   */
  | { type: 'orbits'; orbits: OrbitInfo[] }
  /** A removeBody command deleted this body. */
  | { type: 'bodyRemoved'; id: number }
  /**
   * The answer to `undo`, `redo` or `rewindTo` (the worker is then paused): the `BodyInfo` of every body that exists now (ids that come back keep
   * their info), or null if there was nothing to undo or redo (nothing changed).
   */
  | { type: 'restored'; action: RestoreAction; bodies: BodyInfo[] | null }
  /**
   * The rewind entries, oldest first: after a load, a rewind, and whenever a snapshot is taken (every
   * second of wall time while time runs).
   */
  | { type: 'rewindList'; entries: RewindEntryInfo[] }
  /** The answer to `requestDoc`; null before a scenario is loaded. */
  | { type: 'doc'; requestId: number; doc: SceneDoc | null }
  /** An addBody command created this body. */
  | { type: 'bodyAdded'; info: BodyInfo }
  /**
   * The answer to `predict`: the resolved velocity (m/s, so the UI can commit exactly it), the path
   * (x, y, z per point, m; transferred) and the id of the body it hits, or null. On an impact the last
   * point is the position at first contact. Empty points: invalid input (velocity [0, 0, 0]), no scenario,
   * or `tooExpensive` (too many massive bodies to predict within the worker's work budget).
   * `centerVelocity` is the velocity of the dominant body at the position ([0, 0, 0] if none or invalid),
   * so the UI can measure a drag against the circular speed there. With `relativeTo`, `velocity`,
   * `centerVelocity` and `points` are relative to that body's state at the time of the prediction.
   * `centerId` is that dominant body (null if none or invalid), and `bound` says whether the new body's
   * two-body orbit around it is bound (negative energy; false when there is none), so the UI can say what
   * the aimed body will orbit. `centerPoints` (transferred) are the dominant body's positions at the same
   * samples, in the same frame as `points` (empty when there is none), so the path can be drawn in its
   * co-moving frame: a moon's orbit stays a loop instead of smearing along the planet's own orbit.
   */
  | {
    type: 'prediction'; requestId: number; velocity: Vec3; centerVelocity: Vec3; centerId: number | null;
    bound: boolean; points: Float64Array; centerPoints: Float64Array; impactId: number | null; tooExpensive: boolean;
  }
  /**
   * The answer to `predictPath`: points (x, y, z, m; transferred) relative to `parentId`'s position at the
   * time of the prediction (absolute when null), and the body it hits first, or null.
   */
  | {
    type: 'path'; requestId: number; id: number; parentId: number | null; points: Float64Array; impactId: number | null;
  }
  /** Merges since the last tick; posted only when there are any. */
  | { type: 'collisions'; events: CollisionInfo[] }
  /** Something in the worker threw; the simulation has stopped. */
  | { type: 'error'; message: string };

export function packFrame(
  s: BodyState, time: number, achievedWarp: number, trail: Float64Array = new Float64Array(0), trailEpoch = 0,
): FrameSnapshot {
  const n = s.count;
  const positions = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) {
    positions[3 * i] = s.x[i];
    positions[3 * i + 1] = s.y[i];
    positions[3 * i + 2] = s.z[i];
  }
  return {
    time,
    achievedWarp,
    count: n,
    ids: s.id.slice(0, n),
    kinds: s.kind.slice(0, n),
    radii: s.radius.slice(0, n),
    positions,
    trail,
    trailEpoch,
  };
}

export function frameTransferables(f: FrameSnapshot): ArrayBuffer[] {
  return [f.ids.buffer, f.kinds.buffer, f.radii.buffer, f.positions.buffer, f.trail.buffer] as ArrayBuffer[];
}
