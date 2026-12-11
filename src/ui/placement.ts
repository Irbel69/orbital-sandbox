import type { TemplateId } from '../scenarios/templates';
import type { Vec3 } from '../sim/protocol';

/**
 * Placing a new body: idle → placing (a template is chosen; a ghost follows the pointer on the
 * placement plane) → aiming (pointer down fixed the position; dragging sets the velocity) → idle (release
 * or C commits, Esc cancels). A release without a drag (a plain click) commits a circular orbit, like C. Pure: `App`/`placementInput` feed it pointer and key events and carry out
 * the commits.
 *
 * Positions and velocities are relative to the reference body `refId` (the focus when placement started):
 * the placement plane passes through it, and the worker resolves them against its state when the command
 * arrives (`relativeTo`), so time can keep running while the user aims.
 */

/**
 * Screen pixels of drag that give the circular speed at the placed position, at any zoom and view angle:
 * the speed comes from the drag's length on the screen, only its direction from the placement plane.
 */
export const PX_PER_CIRCULAR = 100;
/** A drag shorter than this (screen px) is a click: a circular orbit. */
export const DRAG_DEAD_ZONE_PX = 4;
/** The same for a finger: a tap moves a few px between down and up, and must still be a tap. */
export const TOUCH_DRAG_DEAD_ZONE_PX = 12;

/** The click/drag threshold for a pointer type (`PointerEvent.pointerType`). */
export function dragDeadZonePx(pointerType: string | undefined): number {
  return pointerType === 'touch' ? TOUCH_DRAG_DEAD_ZONE_PX : DRAG_DEAD_ZONE_PX;
}
/** Below this sine of the angle between the ray and the plane, the ray counts as parallel to it. */
const MIN_RAY_SINE = 1e-9;

/** A point on the screen (CSS px, client coordinates). */
export type ScreenPoint = readonly [number, number];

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
    /** Where the pointer went down on the screen. */
    screen: ScreenPoint;
    /**
     * From the position to the pointer on the plane (m): only its direction is used (the last one on the
     * plane when the pointer leaves it).
     */
    drag: Vec3;
    /** The drag's length on the screen (px): sets the speed. */
    dragPx: number;
    /** A drag shorter than this (px) is a click; by pointer type (`dragDeadZonePx`), DRAG_DEAD_ZONE_PX if unset. */
    deadZonePx?: number;
    /** Null until the worker's answer arrives. */
    frame: AimFrame | null;
    /** Released before `frame` arrived (a quick flick): the throw is fixed and commits when it does. */
    released: boolean;
  };

export type Aiming = Extract<Placement, { mode: 'aiming' }>;

export type PlacementEvent =
  /** A palette button (or N): place a body from `template` relative to `refId`. */
  | { type: 'start'; template: TemplateId; refId: number | null }
  /** The pointer moved to `screen`; `point` is where it meets the placement plane (null: it does not). */
  | { type: 'move'; point: Vec3 | null; screen: ScreenPoint }
  | { type: 'down'; point: Vec3 | null; screen: ScreenPoint; deadZonePx?: number }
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
        const dragPx = Math.hypot(ev.screen[0] - s.screen[0], ev.screen[1] - s.screen[1]);
        return { state: { ...s, drag, dragPx }, commit: null };
      }
      return same;
    case 'leave':
      return s.mode === 'placing' ? { state: { ...s, ghost: null, missed: false }, commit: null } : same;
    case 'down':
      if (s.mode !== 'placing') return same;
      if (!ev.point) return { state: { ...s, ghost: null, missed: true }, commit: null };
      return {
        state: {
          mode: 'aiming', template: s.template, refId: s.refId, position: ev.point, screen: ev.screen,
          drag: [0, 0, 0], dragPx: 0, frame: null, released: false,
          ...(ev.deadZonePx === undefined ? {} : { deadZonePx: ev.deadZonePx }),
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
      // A click (no drag) is a circular orbit at once; a throw needs the circular speed.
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
 * The velocity of a drag: the base velocity plus (dragPx / PX_PER_CIRCULAR) × the circular speed along the
 * direction of `drag` on the plane. The speed depends on the screen length only, so foreshortening of an
 * oblique view does not inflate it. A zero `drag` adds nothing.
 */
export function dragVelocity(drag: Vec3, dragPx: number, frame: AimFrame): Vec3 {
  const len = Math.hypot(drag[0], drag[1], drag[2]);
  const k = len > 0 ? (frame.circularSpeed * dragPx) / (PX_PER_CIRCULAR * len) : 0;
  const c = frame.baseVelocity;
  return [c[0] + drag[0] * k, c[1] + drag[1] * k, c[2] + drag[2] * k];
}

/** True while the aim is a click, not a throw: a drag inside the dead zone, or with no direction on the plane. */
export function isClickAim(a: Aiming): boolean {
  return a.dragPx < (a.deadZonePx ?? DRAG_DEAD_ZONE_PX) || !(Math.hypot(a.drag[0], a.drag[1], a.drag[2]) > 0);
}

/** The velocity being aimed: 'circular' for a click, else the throw, or null until the frame is known. */
export function aimVelocity(a: Aiming): Vec3 | 'circular' | null {
  if (isClickAim(a)) return 'circular';
  return a.frame ? dragVelocity(a.drag, a.dragPx, a.frame) : null;
}

/** What the worker's prediction says about the aimed body (see the `prediction` message). */
export interface AimForecast {
  /** The dominant body at the position, or null. */
  centerId: number | null;
  /** Bound to it (two-body energy < 0). */
  bound: boolean;
  /** The body the path hits first, or null. */
  impactId: number | null;
}

/**
 * The aim's outcome in a few words for the hint: "hits Mars", "orbit around Earth", "escapes Earth"; null if
 * nothing is known. `nameOf` gives a body's name (undefined if unknown).
 */
export function forecastLabel(f: AimForecast | null, nameOf: (id: number) => string | undefined): string | null {
  if (!f) return null;
  if (f.impactId !== null) return `hits ${nameOf(f.impactId) ?? 'a body'}`;
  if (f.centerId === null) return null;
  const center = nameOf(f.centerId) ?? 'the dominant body';
  return f.bound ? `orbit around ${center}` : `escapes ${center}`;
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

/**
 * A predicted path in the co-moving frame of the body it was tracked against: `points` − `tracked`, point by
 * point (both x, y, z per point, in the same frame). Null if they do not match (no tracked body).
 */
export function comovingPath(points: Float64Array, tracked: Float64Array): Float64Array | null {
  if (tracked.length === 0 || tracked.length !== points.length) return null;
  const out = new Float64Array(points.length);
  for (let i = 0; i < points.length; i++) out[i] = points[i] - tracked[i];
  return out;
}
