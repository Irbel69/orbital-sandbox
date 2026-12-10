import type { TemplateId } from '../scenarios/templates';
import type { Vec3 } from '../sim/protocol';

/**
 * Placing a new body: idle → placing (a template is chosen; a ghost follows the pointer on the
 * placement plane) → aiming (pointer down fixed the position; dragging sets the velocity) → idle (release
 * or C commits, Esc cancels). Pure: `App`/`placementInput` feed it pointer and key events and carry out
 * the commits.
 *
 * Positions and velocities are relative to the reference body `refId` (the focus when placement started):
 * the placement plane passes through it, and the worker resolves them against its state when the command
 * arrives (`relativeTo`), so time can keep running while the user aims.
 */

/** Pixels of drag that give the circular speed at the placed position (at any zoom). */
export const PX_PER_CIRCULAR = 100;
/** Below this sine of the angle between the ray and the plane, the ray counts as parallel to it. */
const MIN_RAY_SINE = 1e-9;

/** What a drag is measured against. */
export interface AimFrame {
  /** The velocity of no drag (m/s, relative to the reference body; the glue uses 0: at rest relative to it). */
  baseVelocity: Vec3;
  /** Speed of a circular orbit around the dominant body at the placed position (m/s), from the worker. */
  circularSpeed: number;
}

export type Placement =
  | { mode: 'idle' }
  | {
    mode: 'placing'; template: TemplateId; refId: number | null; ghost: Vec3 | null;
    /** The pointer is over the scene but its ray misses the placement plane: the hint says why nothing happens. */
    missed: boolean;
  }
  | {
    mode: 'aiming'; template: TemplateId; refId: number | null; position: Vec3;
    /** From the position to the pointer on the plane (m). */
    drag: Vec3;
    /** Metres per screen pixel at the position (the latest, so a wheel zoom while aiming counts). */
    metresPerPx: number;
    /** Null until the worker's answer arrives. */
    frame: AimFrame | null;
    /** Released before `frame` arrived (a quick flick): the throw is fixed and commits when it does. */
    released: boolean;
  };

export type Aiming = Extract<Placement, { mode: 'aiming' }>;

export type PlacementEvent =
  /** A palette button (or N): place a body from `template` relative to `refId`. */
  | { type: 'start'; template: TemplateId; refId: number | null }
  /** The pointer moved; `point` is where it meets the placement plane (null: it does not). */
  | { type: 'move'; point: Vec3 | null; metresPerPx: number }
  | { type: 'down'; point: Vec3 | null; metresPerPx: number }
  /** The pointer left the scene (over a panel, or out of the window): no ghost, but not a miss. */
  | { type: 'leave' }
  | { type: 'up' }
  /** The circular-orbit answer for the aimed position arrived. */
  | { type: 'frame'; frame: AimFrame }
  /**
   * C: commit a circular orbit at once, at the ghost, the aimed position, or else `fallback` (the glue's
   * default position near the reference body, so placement works from the keyboard alone).
   */
  | { type: 'circular'; fallback?: Vec3 | null }
  /** A held release waited too long for the circular-speed answer. */
  | { type: 'timeout' }
  /** Body `id` vanished: merged into `survivorId`, or deleted (null). */
  | { type: 'refGone'; id: number; survivorId: number | null }
  /** Esc. */
  | { type: 'cancel' };

/** An `addBody` to send: position and velocity relative to `refId`. */
export interface Commit {
  template: TemplateId;
  refId: number | null;
  position: Vec3;
  velocity: Vec3 | 'circular';
}

export const IDLE: Placement = { mode: 'idle' };

/** The notice shown when placement is cancelled because its reference body was deleted. */
export const REF_GONE_NOTICE = 'The body you were placing around is gone; placement was cancelled.';

/**
 * The next state, the body to create if the event commits one, and a notice for the user if the
 * placement was cancelled by something other than the user. Events that do not apply are ignored.
 */
export function placementStep(
  s: Placement, ev: PlacementEvent,
): { state: Placement; commit: Commit | null; notice?: string } {
  const same = { state: s, commit: null };
  switch (ev.type) {
    case 'start':
      return { state: { mode: 'placing', template: ev.template, refId: ev.refId, ghost: null, missed: false }, commit: null };
    case 'cancel':
      return { state: IDLE, commit: null };
    case 'move':
      if (s.mode === 'placing') return { state: { ...s, ghost: ev.point, missed: ev.point === null }, commit: null };
      if (s.mode === 'aiming') {
        if (s.released) return same;
        const drag: Vec3 = ev.point
          ? [ev.point[0] - s.position[0], ev.point[1] - s.position[1], ev.point[2] - s.position[2]]
          : s.drag;
        return { state: { ...s, drag, metresPerPx: ev.metresPerPx }, commit: null };
      }
      return same;
    case 'leave':
      return s.mode === 'placing' ? { state: { ...s, ghost: null, missed: false }, commit: null } : same;
    case 'down':
      if (s.mode !== 'placing') return same;
      if (!ev.point) return { state: { ...s, ghost: null, missed: true }, commit: null };
      return {
        state: {
          mode: 'aiming', template: s.template, refId: s.refId, position: ev.point, drag: [0, 0, 0],
          metresPerPx: ev.metresPerPx, frame: null, released: false,
        },
        commit: null,
      };
    case 'frame': {
      if (s.mode !== 'aiming') return same;
      const aimed = { ...s, frame: ev.frame };
      // A held release commits as soon as the scale is known.
      if (s.released) return { state: IDLE, commit: { ...commitBase(s, s.position), velocity: aimVelocity(aimed)! } };
      return { state: aimed, commit: null };
    }
    case 'up': {
      if (s.mode !== 'aiming' || s.released) return same;
      const v = aimVelocity(s);
      // Released before the circular speed was known (a quick flick): hold the throw until it arrives.
      if (!v) return { state: { ...s, released: true }, commit: null };
      return { state: IDLE, commit: { ...commitBase(s, s.position), velocity: v } };
    }
    case 'timeout':
      // No answer in time (or an invalid one): there is no scale, so a circular orbit at the position.
      if (s.mode !== 'aiming' || !s.released) return same;
      return { state: IDLE, commit: { ...commitBase(s, s.position), velocity: 'circular' } };
    case 'circular': {
      const position = s.mode === 'aiming' ? s.position : s.mode === 'placing' ? (s.ghost ?? ev.fallback ?? null) : null;
      if (s.mode === 'idle' || !position) return same;
      return { state: IDLE, commit: { ...commitBase(s, position), velocity: 'circular' } };
    }
    case 'refGone':
      if (s.mode === 'idle' || s.refId !== ev.id) return same;
      if (ev.survivorId === null) return { state: IDLE, commit: null, notice: REF_GONE_NOTICE };
      // Merged: carry on around the survivor. An aimed position was relative to the absorbed body, so the
      // aim starts over (the ghost follows the next pointer move).
      return {
        state: { mode: 'placing', template: s.template, refId: ev.survivorId, ghost: null, missed: false }, commit: null,
      };
  }
}

function commitBase(s: Exclude<Placement, { mode: 'idle' }>, position: Vec3): Omit<Commit, 'velocity'> {
  return { template: s.template, refId: s.refId, position };
}

/**
 * The default position for a body placed from the keyboard (C with no ghost), relative to the reference
 * body: `distance` away on the placement plane, towards the camera (`cameraRel`, the camera relative to the
 * reference body) so it is in front; along +x when the camera looks straight down.
 */
export function defaultPlacementOffset(cameraRel: Vec3, distance: number): Vec3 {
  const h = Math.hypot(cameraRel[0], cameraRel[1]);
  if (!(h > 1e-9 * Math.hypot(cameraRel[0], cameraRel[1], cameraRel[2]))) return [distance, 0, 0];
  return [(cameraRel[0] / h) * distance, (cameraRel[1] / h) * distance, 0];
}

/** The highest template hotkey. */
export const MAX_TEMPLATE_HOTKEY = 8;

/** The quick bar's template on hotkey `n` (1 = the first … 8), or null if there is none. */
export function templateForHotkey(n: number, bar: readonly TemplateId[]): TemplateId | null {
  if (!Number.isInteger(n) || n < 1 || n > MAX_TEMPLATE_HOTKEY) return null;
  return bar[n - 1] ?? null;
}

/**
 * The velocity of a drag: the base velocity plus the drag vector scaled so that PX_PER_CIRCULAR pixels
 * (at `metresPerPx`) give the circular speed. Same direction as the drag.
 */
export function dragVelocity(drag: Vec3, metresPerPx: number, frame: AimFrame): Vec3 {
  const k = frame.circularSpeed / (PX_PER_CIRCULAR * metresPerPx);
  const c = frame.baseVelocity;
  return [c[0] + drag[0] * k, c[1] + drag[1] * k, c[2] + drag[2] * k];
}

/** The velocity being aimed, or null until the frame is known. */
export function aimVelocity(a: Aiming): Vec3 | null {
  return a.frame ? dragVelocity(a.drag, a.metresPerPx, a.frame) : null;
}

/**
 * Where the ray `origin + t · dir` (t > 0) meets the horizontal plane z = `planeZ` (float64). Null if the
 * ray is parallel to the plane (or within 1e-9 rad of it), points away from it (the plane is behind the
 * camera), or meets it further than `maxDistance` from the origin. `dir` need not be normalized.
 */
export function rayPlaneZ(origin: Vec3, dir: Vec3, planeZ: number, maxDistance = Infinity): Vec3 | null {
  const len = Math.hypot(dir[0], dir[1], dir[2]);
  if (!(len > 0) || Math.abs(dir[2]) < MIN_RAY_SINE * len) return null;
  const t = (planeZ - origin[2]) / dir[2];
  if (!(t > 0) || t * len > maxDistance) return null;
  return [origin[0] + t * dir[0], origin[1] + t * dir[1], planeZ];
}
