import { clickSlopPx, doubleClickPx, rotatePerPx, sharedMotion } from './gestures';
import type { PerspectiveCamera } from 'three';
import { clampElevation, logLerp, pinchDistance, smoothstep, worldPerPixel, zoomDistance } from './cameraMath';
import {
  FLY_BOOST, FLY_TAU_S, MAX_LANDED_PITCH, approachBlend, blendCentre, blendOffset, cameraBasis, clampDolly, flySpeed, flyStep, frameStep, freeLook,
  headingOf, heldTurn, isDoubleClick, landedPose, latLonOf, limitApproach, lockFromPose, measuredNormal, orbitFrame, orbitPose, orbitTurn, parentBlendTarget,
  quatMultiply, quatSlerp, rollBy, rotateVec, smoothNormal, surfaceFrame, type NearBody, type Quat, type Vec3,
} from './cameraModes';
import { fieldOwnsKey } from '../ui/keys';

/**
 * - `locked`: orbits a body, which is the floating origin (as the M2 orbit camera).
 * - `free`: flies on its own; the origin is the camera's float64 world position, kept relative to an anchor
 *   body (the last locked one), so the camera moves along with it as time runs.
 * - `landed`: stands on a body's surface, turning with it, and looks around.
 */
export type CameraMode = 'locked' | 'free' | 'landed';

/** What the controller needs to know about the bodies of the last frame (float64 world metres). */
export interface CameraWorld {
  position(id: number): Vec3 | null;
  /** Real radius (m). */
  radius(id: number): number | null;
  /** The body's rotating frame now: unit pole and prime-meridian directions. */
  axes(id: number): { pole: Vec3; primeMeridian: Vec3 } | null;
  /** The body whose surface is nearest to `p` (its centre, radius and surface distance); null without bodies. */
  nearestBody(p: Vec3): NearBody | null;
  /** The body's Hill parent, for the rotating frame (K) and the parent blend; null for none. */
  parent?(id: number): number | null;
  /** The displayed simulation time (s): the parent blend measures only while it advances. */
  time?(): number;
}

export interface CameraControllerOptions {
  /** A click (left button or tap, moved less than `clickSlopPx`); the second click of a double click is not one. */
  onClick?: (clientX: number, clientY: number) => void;
  onDoubleClick?: (clientX: number, clientY: number) => void;
  /** Every wheel or pinch zoom. */
  onZoom?: () => void;
  onModeChange?: (mode: CameraMode) => void;
  /** The rotating frame (K) was turned on or off (off also when the camera leaves locked mode). */
  onRotatingChange?: (on: boolean) => void;
  /** Where held keys are read from (the window); null for none. */
  keyTarget?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
  /** The vertical field of view (rad) and the viewport height (CSS px), for pan scaling. */
  viewport?: () => { fovY: number; heightPx: number };
}

const FLY_MS = 1500;
/** Duration of the landing and take-off transitions. */
const LAND_MS = 1200;
/** Arrow keys: orbit/look speed (rad/s) and zoom rate (e-folds/s); Q/E roll speed (rad/s). */
const ARROW_TURN_RATE = 1;
const ARROW_ZOOM_RATE = 1.5;
const ROLL_RATE = 1;
/** The longest frame step the keys integrate (s): a stalled tab does not fling the camera. */
const MAX_DT_S = 0.1;
/** Fraction of the nearest-surface distance one wheel unit dollies in free mode (as the locked zoom). */
const DOLLY_PER_WHEEL_UNIT = 0.0015;
/** A lock on a body that is not in the frames yet (just placed) waits this long (ms) for it to appear. */
const PENDING_LOCK_MS = 2000;

/**
 * Held keys by `KeyboardEvent.code`, the physical key: WASD stays where it is on AZERTY or Dvorak too.
 * The values are the names the controller uses.
 */
const MOVE_CODES: Readonly<Record<string, string>> = {
  KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', KeyR: 'r', KeyF: 'f', KeyQ: 'q', KeyE: 'e',
  ArrowUp: 'arrowup', ArrowDown: 'arrowdown', ArrowLeft: 'arrowleft', ArrowRight: 'arrowright',
};

/**
 * The rotating frame (K): `r` is the accumulated turn of the orbit frame (radial from the parent, normal
 * along the relative angular momentum) since it was turned on; the locked pose is rotated by it.
 */
interface RotatingFrame {
  r: Quat;
  /** The frame of the last update, the body and parent it was measured for, and the smoothed normal. */
  qPrev: Quat | null;
  relPrev: Vec3 | null;
  bodyId: number | null;
  parentId: number | null;
  normal: Vec3 | null;
}

/**
 * The parent blend: at extreme warp, zoomed out, the locked camera's centre slides from the body towards its
 * Hill parent (`blendCentre`), so the parent stops whirling around the screen. `w` is the low-passed weight.
 */
interface ParentBlend {
  bodyId: number | null;
  /** The parent the centre slides to; it changes only once `w` is back at 0. */
  parentId: number | null;
  /** body − parent at the last update (kept while the parent is gone, so `w` fades out without a jump). */
  rel: Vec3 | null;
  /** body − parent at the last update that advanced the time, and that time. */
  relPrev: Vec3 | null;
  timePrev: number | null;
  /** Simulated seconds between the last two measurements (null before two). */
  simStep: number | null;
  /** The held turn per frame (rad, `heldTurn`). */
  turn: number;
  w: number;
}

const freshBlend = (bodyId: number | null): ParentBlend => (
  { bodyId, parentId: null, rel: null, relPrev: null, timePrev: null, simStep: null, turn: 0, w: 0 }
);

interface Flight {
  /** The look point at the start (world m); it blends onto the target body. */
  fromLook: Vec3;
  start: number;
  d0: number;
  d1: number;
  roll0: number;
  /** Cleared when the user zooms during the flight: the distance is theirs again, the look point still blends. */
  zoom: boolean;
}

interface FreeState {
  anchorId: number | null;
  /** Camera position relative to the anchor (world m; absolute without an anchor). */
  offset: Vec3;
  velocity: Vec3;
  q: Quat;
}

interface LockedView {
  lockedId: number | null;
  distance: number;
  azimuth: number;
  elevation: number;
  roll: number;
}

interface LandedState {
  bodyId: number;
  lat: number;
  lon: number;
  heading: number;
  pitch: number;
  /** The view before landing, restored by the second C. */
  previous: { mode: 'locked'; view: LockedView } | { mode: 'free'; free: FreeState };
}

/** A blend from a captured pose into the live pose of the current mode, relative to the body `refId`. */
interface Transition {
  refId: number | null;
  startOffset: Vec3;
  startQ: Quat;
  start: number;
}

/** The camera pose of the last update: relative to body `refId` (at `refPos` then), or absolute. */
interface LastPose {
  refId: number | null;
  refPos: Vec3;
  offset: Vec3;
  q: Quat;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const ZERO: Vec3 = [0, 0, 0];

/**
 * The camera, with Universe Sandbox's bindings: left or right drag orbits (locked) or looks around (free,
 * landed); middle drag pans and unlocks; the wheel zooms (locked) or dollies (free); W/S, A/D, R/F move and
 * unlock; Q/E roll; ↑/↓ zoom, ←/→ orbit (yaw when free). Two-finger pinch zooms. Held keys are integrated
 * once per frame in `update`; the floating origin it returns is the locked body or the camera itself.
 */
export class CameraController {
  distance = 1e11;
  azimuth = -Math.PI / 2;
  elevation = 0.4;
  /** Roll about the view axis in locked mode (Q/E). */
  roll = 0;
  minDistance = 1;
  maxDistance = 1e15;

  private modeValue: CameraMode = 'locked';
  /** The locked body; in free mode the last one locked (Esc returns to it). */
  lockedId: number | null = null;
  private flight: Flight | null = null;
  private free: FreeState | null = null;
  private landed: LandedState | null = null;
  private transition: Transition | null = null;
  private last: LastPose | null = null;
  private lastNow: number | null = null;
  /** The locked look point (world m). */
  private look: Vec3 = [0, 0, 0];
  private nearest = Infinity;
  /** Free mode: metres of wheel or pinch dolly requested but not travelled yet (see `clampDolly`). */
  private pendingDolly = 0;
  /** A lock requested on a body missing from the frames; applied by the first update that has it. */
  private pendingLock: { id: number; d1: number; since: number } | null = null;
  private world: CameraWorld | null = null;
  private rot: RotatingFrame | null = null;
  private blend: ParentBlend = freshBlend(null);

  /** The floating origin (world m) and the camera relative to it, from the last update. */
  origin: Vec3 = [0, 0, 0];
  private camLocal: Vec3 = [0, 0, 0];
  private camQ: Quat = orbitPose(1, this.azimuth, this.elevation, 0).quaternion;

  private readonly keys = new Set<string>();
  private shift = false;

  /** Pointers down on the element (at most two), by id: their latest client position. */
  private readonly pointers = new Map<number, { x: number; y: number }>();
  /** The pointer that drags and how; null while pinching or when none is down. */
  private dragId: number | null = null;
  private dragKind: 'rotate' | 'pan' = 'rotate';
  private lastX = 0;
  private lastY = 0;
  private moved = 0;
  /** Set while two pointers are down: the spread and distance when the pinch began, and the latest spread. */
  private pinch: {
    spread: number; distance: number; last: number;
    /** The latest step (px) of a finger whose partner has not moved since (see `moveTwoFinger`). */
    steps: { id: number; step: [number, number] }[];
  } | null = null;
  private gestures = true;
  private lastClick: { t: number; x: number; y: number } | null = null;
  /** The pointer type of the gesture under way ('touch', 'mouse', 'pen'; undefined in tests): sets the slop and rate. */
  private pointerType: string | undefined = undefined;

  private readonly onClick: (x: number, y: number) => void;
  private readonly onDoubleClick: (x: number, y: number) => void;
  private readonly onZoom: () => void;
  private readonly keyTarget: CameraControllerOptions['keyTarget'];
  private readonly viewport: () => { fovY: number; heightPx: number };
  onModeChange: ((mode: CameraMode) => void) | null;
  onRotatingChange: ((on: boolean) => void) | null;

  constructor(private readonly el: HTMLElement, opts: CameraControllerOptions = {}) {
    this.onClick = opts.onClick ?? (() => {});
    this.onDoubleClick = opts.onDoubleClick ?? (() => {});
    this.onZoom = opts.onZoom ?? (() => {});
    this.onModeChange = opts.onModeChange ?? null;
    this.onRotatingChange = opts.onRotatingChange ?? null;
    this.keyTarget = opts.keyTarget ?? null;
    this.viewport = opts.viewport ?? (() => ({ fovY: Math.PI / 4, heightPx: 1 }));
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onCancel);
    el.addEventListener('lostpointercapture', this.onCancel);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('contextmenu', this.onContextMenu);
    el.addEventListener('mousedown', this.onMouseDown);
    this.keyTarget?.addEventListener('keydown', this.onKeyDown as EventListener);
    this.keyTarget?.addEventListener('keyup', this.onKeyUp as EventListener);
    this.keyTarget?.addEventListener('blur', this.clearKeys);
  }

  get mode(): CameraMode {
    return this.modeValue;
  }

  /** The body the camera stands on in landed mode, else null. */
  get landedId(): number | null {
    return this.modeValue === 'landed' && this.landed ? this.landed.bodyId : null;
  }

  /**
   * Rotation, pan, pinch and click by pointer; on by default. Off while the pointer places a body: turning
   * it off forgets the pointers that are down (no rotation, no click). The wheel and the keys still work.
   */
  set pointerGestures(on: boolean) {
    this.gestures = on;
    if (!on) {
      this.pointers.clear();
      this.dragId = null;
      this.pinch = null;
    }
  }

  get pointerGestures(): boolean {
    return this.gestures;
  }

  /** A length scale of the view (m): the locked distance, else the distance to the anchor or nearest surface. */
  get viewDistance(): number {
    if (this.modeValue === 'locked') return this.distance;
    const d = this.free && this.free.anchorId !== null && this.modeValue === 'free'
      ? Math.hypot(...this.free.offset) : this.nearest;
    return Number.isFinite(d) && d > 0 ? d : this.distance;
  }

  /** The rotating frame (K) is on. */
  get rotating(): boolean {
    return this.rot !== null;
  }

  /**
   * K: the locked camera co-rotates with the line from the locked body's parent to it (Universe Sandbox's
   * Rotating Camera), so the parent stays fixed on screen. Only in locked mode; returns whether it is on.
   * Turning it off keeps the current view: the frame's turn is folded into the orbit angles and roll.
   */
  setRotating(on: boolean): boolean {
    if (on === this.rotating) return on;
    if (on) {
      if (this.modeValue !== 'locked') return false;
      this.rot = { r: [0, 0, 0, 1], qPrev: null, relPrev: null, bodyId: null, parentId: null, normal: null };
    } else {
      const l = this.last;
      if (l && this.modeValue === 'locked' && !this.transition) {
        const lock = lockFromPose(l.offset, l.q);
        this.azimuth = lock.azimuth;
        this.elevation = lock.elevation;
        this.roll = lock.roll;
      }
      this.rot = null;
    }
    this.onRotatingChange?.(on);
    return on;
  }

  /** Jumps (no animation) to orbit body `id` at `distance`. */
  jumpTo(id: number | null, distance: number): void {
    this.setRotating(false);
    this.lockedId = id;
    this.pendingLock = null;
    this.distance = distance;
    this.roll = 0;
    this.flight = null;
    this.transition = null;
    this.free = null;
    this.landed = null;
    this.blend = freshBlend(id);
    this.setMode('locked');
  }

  /** The parent blend's weight now (0: centred on the locked body, 1: on its parent). */
  get parentBlend(): number {
    return this.blend.w;
  }

  /**
   * Locks on body `id` and flies there: the look point blends onto it and the distance log-interpolates
   * to `d1` over FLY_MS. From free or landed mode the flight starts at the camera's exact pose.
   */
  lockOn(id: number, d1: number): void {
    const target = this.world?.position(id) ?? null;
    const now = this.lastNow ?? 0;
    this.pendingLock = null;
    const fromPose = this.modeValue !== 'locked' || this.transition !== null;
    if (fromPose && !target && this.last) {
      // Not in the frames yet (a body just placed): keep the camera where it is until it shows up.
      this.pendingLock = { id, d1, since: now };
      this.lockedId = id;
      return;
    }
    if (!fromPose) {
      this.flight = { fromLook: [...this.look], start: now, d0: this.distance, d1, roll0: this.roll, zoom: true };
    } else if (target && this.last) {
      const camWorld = add(this.last.refPos, this.last.offset);
      const lock = lockFromPose(sub(camWorld, target), this.last.q);
      this.azimuth = lock.azimuth;
      this.elevation = lock.elevation;
      this.roll = lock.roll;
      this.distance = lock.distance;
      this.flight = {
        fromLook: add(target, lock.lookOffset), start: now, d0: lock.distance, d1, roll0: lock.roll, zoom: true,
      };
    } else {
      this.distance = d1;
      this.flight = null;
    }
    this.lockedId = id;
    this.transition = null;
    this.free = null;
    this.landed = null;
    // The flight starts from the current centre (this.look) and ends on the new body's own centre.
    this.blend = freshBlend(id);
    this.setMode('locked');
  }

  /** Changes the lock target without moving the camera (free or landed mode keeps flying). */
  setLockTarget(id: number | null): void {
    this.lockedId = id;
    if (this.pendingLock && this.pendingLock.id !== id) this.pendingLock = null;
  }

  /**
   * A merge absorbed body `absorbedId` into `survivorId` (call it for every merge, before the frame without
   * the absorbed body). A free camera anchored on the absorbed body stays where it is, anchored on the
   * survivor from now on; a camera landed on it takes off into free mode at its current pose, anchored on
   * the survivor. A pending lock moves to the survivor. The locked body itself is the caller's to change.
   */
  reanchor(absorbedId: number, survivorId: number): void {
    const w = this.world;
    const survivor = w?.position(survivorId) ?? null;
    if (this.pendingLock?.id === absorbedId) this.pendingLock.id = survivorId;
    if (!survivor) return;
    if (this.modeValue === 'free' && this.free?.anchorId === absorbedId) {
      const old = w?.position(absorbedId) ?? (this.last?.refId === absorbedId ? this.last.refPos : null);
      if (!old) return;
      this.free.offset = add(this.free.offset, sub(old, survivor));
      this.free.anchorId = survivorId;
    } else if (this.modeValue === 'landed' && this.landed?.bodyId === absorbedId && this.last) {
      const camWorld = add(this.last.refPos, this.last.offset);
      this.free = { anchorId: survivorId, offset: sub(camWorld, survivor), velocity: [0, 0, 0], q: this.last.q };
      this.landed = null;
      this.transition = null;
      this.flight = null;
      this.pendingDolly = 0;
      this.setMode('free');
    }
  }

  /**
   * C: lands on body `id` (a short transition from the current pose), or, when landed, returns to the view
   * before landing. Returns false if there is nothing to land on.
   */
  toggleLanding(id: number | null): boolean {
    if (this.modeValue === 'landed') {
      this.takeOff();
      return true;
    }
    const w = this.world;
    if (id === null || !w || !this.last) return false;
    this.pendingLock = null;
    const pos = w.position(id);
    const axes = w.axes(id);
    if (!pos || !axes || w.radius(id) === null) return false;
    const camWorld = add(this.last.refPos, this.last.offset);
    let dir = sub(camWorld, pos);
    if (dir[0] === 0 && dir[1] === 0 && dir[2] === 0) dir = axes.primeMeridian;
    const { lat, lon } = latLonOf(axes.pole, axes.primeMeridian, dir);
    const frame = surfaceFrame(axes.pole, axes.primeMeridian, lat, lon);
    const heading = headingOf(frame, cameraBasis(this.last.q).forward);
    const previous: LandedState['previous'] = this.modeValue === 'free' && this.free
      ? { mode: 'free', free: { ...this.free, velocity: [0, 0, 0] } }
      : { mode: 'locked', view: this.lockedView() };
    this.startTransition(id);
    this.landed = { bodyId: id, lat, lon, heading, pitch: 0, previous };
    this.flight = null;
    this.free = null;
    this.setMode('landed');
    return true;
  }

  /** Esc: from free or landed mode back to the last locked body (a fly-to). False if already locked. */
  returnToLocked(d1: (id: number) => number): boolean {
    if (this.modeValue === 'locked' || this.lockedId === null) return false;
    this.lockOn(this.lockedId, d1(this.lockedId));
    return true;
  }

  /**
   * Once per frame, after the world (positions of this frame) is known: integrates held keys, follows the
   * mode's body, runs flights and transitions, and sets `origin` and the camera pose relative to it.
   */
  update(now: number, world: CameraWorld): void {
    this.world = world;
    const dt = this.lastNow === null ? 0 : Math.min(MAX_DT_S, Math.max(0, (now - this.lastNow) / 1000));
    this.lastNow = now;
    this.pendingDolly *= Math.exp(-dt / FLY_TAU_S);
    const pl = this.pendingLock;
    if (pl) {
      if (world.position(pl.id)) this.lockOn(pl.id, pl.d1);
      else if (now - pl.since > PENDING_LOCK_MS) this.pendingLock = null;
    }
    this.applyKeys(dt);

    let refId: number | null;
    let refPos: Vec3;
    let camWorld: Vec3;
    let q: Quat;
    let lockedLocal: Vec3 | null = null;

    if (this.modeValue === 'landed') this.updateLanded(world);
    if (this.modeValue === 'landed' && this.landed) {
      const l = this.landed;
      const pos = world.position(l.bodyId) as Vec3;
      const axes = world.axes(l.bodyId) as { pole: Vec3; primeMeridian: Vec3 };
      const pose = landedPose(axes.pole, axes.primeMeridian, l.lat, l.lon, world.radius(l.bodyId) as number, l.heading, l.pitch);
      refId = l.bodyId;
      refPos = pos;
      camWorld = add(pos, pose.offset);
      q = pose.quaternion;
      this.nearest = world.nearestBody(camWorld)?.distance ?? Infinity;
    } else if (this.modeValue === 'free' && this.free) {
      const f = this.free;
      let base: Vec3 = ZERO;
      if (f.anchorId !== null) {
        const p = world.position(f.anchorId);
        if (p) base = p;
        else {
          // The anchor is gone (merged, deleted): keep the camera where it was, in absolute coordinates.
          f.offset = this.last ? add(this.last.refPos, f.offset) : f.offset;
          f.anchorId = null;
        }
      }
      const near = world.nearestBody(add(base, f.offset));
      this.nearest = near?.distance ?? Infinity;
      const target = this.flyTarget(f.q, flySpeed(this.nearest, this.shift));
      const s = flyStep({ position: f.offset, velocity: f.velocity }, target, dt);
      let next = s.position;
      let velocity = s.velocity;
      if (near) {
        // Relative to the anchor, so no large world coordinates are subtracted.
        const limited = limitApproach(f.offset, s.position, sub(near.center, base), near.radius);
        if (limited !== s.position) {
          // Braked: the velocity is what was actually travelled, so it does not keep pushing into the body.
          if (dt > 0) velocity = [0, 1, 2].map((k) => (limited[k] - f.offset[k]) / dt) as Vec3;
          next = limited;
        }
      }
      f.offset = next;
      f.velocity = velocity;
      refId = f.anchorId;
      refPos = base;
      camWorld = add(base, f.offset);
      q = f.q;
    } else {
      const pos = this.lockedId === null ? null : world.position(this.lockedId);
      const centre = pos ? this.advanceBlend(world, pos, dt) : null;
      let look: Vec3 = centre ?? this.look;
      if (this.flight) {
        const fl = this.flight;
        const t = smoothstep((now - fl.start) / FLY_MS);
        look = [0, 1, 2].map((k) => fl.fromLook[k] + (look[k] - fl.fromLook[k]) * t) as Vec3;
        if (fl.zoom) this.distance = logLerp(fl.d0, fl.d1, t);
        this.roll = fl.roll0 * (1 - t);
        if (t >= 1) this.flight = null;
      }
      this.look = look;
      const pose = orbitPose(this.distance, this.azimuth, this.elevation, this.roll);
      let position = pose.position;
      q = pose.quaternion;
      if (this.rot && pos) {
        this.advanceFrame(this.rot, world, pos, dt, 1 - this.blend.w);
        position = rotateVec(this.rot.r, position);
        q = quatMultiply(this.rot.r, q);
      }
      refId = pos ? this.lockedId : null;
      refPos = pos ?? look;
      camWorld = add(look, position);
      lockedLocal = position;
      this.nearest = world.nearestBody(camWorld)?.distance ?? Infinity;
    }

    const tr = this.transition;
    if (tr) {
      const ref = tr.refId === null ? ZERO : world.position(tr.refId);
      if (!ref || tr.refId !== refId) {
        this.transition = null;
      } else {
        const t = smoothstep((now - tr.start) / LAND_MS);
        camWorld = add(ref, blendOffset(tr.startOffset, sub(camWorld, ref), t));
        q = quatSlerp(tr.startQ, q, t);
        if (t >= 1) this.transition = null;
      }
    }

    if (lockedLocal && !tr) {
      this.origin = this.look;
      this.camLocal = lockedLocal;
    } else {
      this.origin = camWorld;
      this.camLocal = [0, 0, 0];
    }
    this.camQ = q;
    this.last = { refId, refPos, offset: sub(camWorld, refPos), q };
  }

  applyTo(camera: PerspectiveCamera): void {
    camera.position.set(this.camLocal[0], this.camLocal[1], this.camLocal[2]);
    camera.quaternion.set(this.camQ[0], this.camQ[1], this.camQ[2], this.camQ[3]);
  }

  dispose(): void {
    this.el.removeEventListener('pointerdown', this.onDown);
    this.el.removeEventListener('pointermove', this.onMove);
    this.el.removeEventListener('pointerup', this.onUp);
    this.el.removeEventListener('pointercancel', this.onCancel);
    this.el.removeEventListener('lostpointercapture', this.onCancel);
    this.el.removeEventListener('wheel', this.onWheel);
    this.el.removeEventListener('contextmenu', this.onContextMenu);
    this.el.removeEventListener('mousedown', this.onMouseDown);
    this.keyTarget?.removeEventListener('keydown', this.onKeyDown as EventListener);
    this.keyTarget?.removeEventListener('keyup', this.onKeyUp as EventListener);
    this.keyTarget?.removeEventListener('blur', this.clearKeys);
    this.keys.clear();
  }

  // --- modes ----------------------------------------------------------------------------------------------

  /**
   * Advances the rotating frame to this update: the radial direction from the locked body's parent, and the
   * orbit normal measured from the motion since the last update (r × Δr) and low-passed. A new body or parent
   * starts the measurement over without a jump (`r` is kept); without a parent `r` stays as it is.
   */
  private advanceFrame(rot: RotatingFrame, world: CameraWorld, pos: Vec3, dt: number, fraction: number): void {
    const id = this.lockedId;
    const pid = id === null ? null : (world.parent?.(id) ?? null);
    const ppos = pid === null ? null : world.position(pid);
    if (!ppos || rot.bodyId !== id || rot.parentId !== pid) {
      rot.bodyId = id;
      rot.parentId = pid;
      rot.qPrev = null;
      rot.relPrev = null;
      rot.normal = null;
      if (!ppos) return;
    }
    const rel = sub(pos, ppos);
    const measured = rot.relPrev ? measuredNormal(rot.relPrev, rel) : null;
    // While nothing moves (paused), keep the last offset: the next motion is measured from it.
    if (measured || !rot.relPrev) rot.relPrev = rel;
    rot.normal = smoothNormal(rot.normal, measured, dt);
    const qNow = rot.normal ? orbitFrame(rel, rot.normal) : null;
    if (!qNow) return;
    if (rot.qPrev) rot.r = frameStep(rot.r, rot.qPrev, qNow, fraction);
    rot.qPrev = qNow;
  }

  /**
   * Advances the parent blend to this update and returns the locked camera's centre (world m): the body
   * itself (exactly) while `w` is 0. The turn of the body around its parent per frame is measured only
   * while the displayed time advances (paused, the blend holds); the target weight is
   * `parentBlendTarget(turn, distance, |body − parent|)`, approached with a low-pass. A new parent is
   * taken only once `w` is back at 0; while the parent is gone, or not the parent any more, `w` fades to 0
   * around the last offset (kept relative to the body), so the centre never jumps.
   */
  private advanceBlend(world: CameraWorld, pos: Vec3, dt: number): Vec3 {
    if (this.blend.bodyId !== this.lockedId) this.blend = freshBlend(this.lockedId);
    const b = this.blend;
    const id = this.lockedId;
    const hillParent = id === null ? null : (world.parent?.(id) ?? null);
    if (b.parentId !== hillParent && b.w === 0) {
      b.parentId = hillParent;
      b.rel = null;
      b.relPrev = null;
      b.timePrev = null;
      b.simStep = null;
      b.turn = 0;
    }
    const ppos = b.parentId === null ? null : world.position(b.parentId);
    const live = ppos !== null && b.parentId === hillParent;
    if (ppos) b.rel = sub(pos, ppos);
    let target = 0;
    if (live && b.rel) {
      const time = world.time?.() ?? null;
      const advanced = time === null || b.timePrev === null || time > b.timePrev;
      if (time !== null && b.timePrev !== null && time < b.timePrev) b.relPrev = null; // rewound
      if (advanced) {
        const step = time !== null && b.timePrev !== null ? time - b.timePrev : null;
        const ratio = step !== null && b.simStep !== null && b.simStep > 0 ? step / b.simStep : 1;
        if (b.relPrev) b.turn = heldTurn(b.turn, orbitTurn(b.relPrev, b.rel), dt, undefined, ratio);
        b.relPrev = b.rel;
        b.simStep = step;
      }
      if (time !== null) b.timePrev = time;
      target = parentBlendTarget(b.turn, this.distance, Math.hypot(b.rel[0], b.rel[1], b.rel[2]));
    }
    b.w = approachBlend(b.w, target, dt);
    if (b.w === 0 || !b.rel) return pos;
    return blendCentre(pos, sub(pos, b.rel), b.w);
  }

  private setMode(mode: CameraMode): void {
    if (mode === this.modeValue) return;
    // The parent blend belongs to the locked camera; it starts over when the camera locks again.
    if (mode !== 'locked') this.blend = freshBlend(this.lockedId);
    // Unlocking (free flight, landing) turns the rotating frame off; the pose of the last update is kept.
    if (mode !== 'locked' && this.rot) {
      this.rot = null;
      this.onRotatingChange?.(false);
    }
    this.modeValue = mode;
    this.onModeChange?.(mode);
  }

  private lockedView(): LockedView {
    return {
      lockedId: this.lockedId, distance: this.distance, azimuth: this.azimuth, elevation: this.elevation, roll: this.roll,
    };
  }

  /** Free mode at the exact pose of the last update: no jump. */
  private unlock(): void {
    if (this.modeValue === 'free' || !this.last) return;
    const l = this.last;
    this.free = { anchorId: l.refId, offset: [...l.offset], velocity: [0, 0, 0], q: l.q };
    this.pendingDolly = 0;
    this.flight = null;
    this.transition = null;
    this.landed = null;
    this.setMode('free');
  }

  /** The landed body or its frame is gone: fly on from where the camera is. */
  private updateLanded(world: CameraWorld): void {
    const l = this.landed;
    if (!l || !world.position(l.bodyId) || !world.axes(l.bodyId) || world.radius(l.bodyId) === null) this.unlock();
  }

  /** The second C: back to the view before landing, blended from the current pose. */
  private takeOff(): void {
    const prev = this.landed?.previous;
    const w = this.world;
    if (!prev || !w) {
      this.unlock();
      return;
    }
    if (prev.mode === 'locked' && prev.view.lockedId !== null && w.position(prev.view.lockedId)) {
      const v = prev.view;
      this.startTransition(v.lockedId);
      this.lockedId = v.lockedId;
      this.distance = v.distance;
      this.azimuth = v.azimuth;
      this.elevation = v.elevation;
      this.roll = v.roll;
      this.landed = null;
      this.flight = null;
      this.setMode('locked');
    } else if (prev.mode === 'free' && (prev.free.anchorId === null || w.position(prev.free.anchorId))) {
      this.startTransition(prev.free.anchorId);
      this.free = { ...prev.free, offset: [...prev.free.offset], velocity: [0, 0, 0] };
      this.landed = null;
      this.setMode('free');
    } else {
      this.unlock();
    }
  }

  /** Captures the current pose relative to body `refId`, to blend from it into the next mode's pose. */
  private startTransition(refId: number | null): void {
    const w = this.world;
    const ref = refId === null ? ZERO : w?.position(refId);
    if (!this.last || !ref) {
      this.transition = null;
      return;
    }
    const camWorld = add(this.last.refPos, this.last.offset);
    this.transition = { refId, startOffset: sub(camWorld, ref), startQ: this.last.q, start: this.lastNow ?? 0 };
  }

  // --- keys -----------------------------------------------------------------------------------------------

  private axis(pos: string, neg: string): number {
    return (this.keys.has(pos) ? 1 : 0) - (this.keys.has(neg) ? 1 : 0);
  }

  /** The world velocity the held W/S, A/D, R/F (and ↑/↓ when free) ask for, at `speed`. */
  private flyTarget(q: Quat, speed: number): Vec3 {
    const right = this.axis('d', 'a');
    const up = this.axis('r', 'f');
    const forward = this.axis('w', 's') + (this.modeValue === 'free' ? this.axis('arrowup', 'arrowdown') : 0);
    const n = Math.hypot(right, up, forward);
    if (n === 0) return [0, 0, 0];
    const local: Vec3 = [(right / n) * speed, (up / n) * speed, (-forward / n) * speed];
    return rotateVec(q, local);
  }

  private applyKeys(dt: number): void {
    if (this.keys.size === 0) return;
    const boost = this.shift ? FLY_BOOST : 1;
    if (this.axis('d', 'a') !== 0 || this.axis('r', 'f') !== 0 || this.axis('w', 's') !== 0) this.unlock();
    const roll = this.axis('q', 'e') * ROLL_RATE * dt;
    const turn = this.axis('arrowleft', 'arrowright') * ARROW_TURN_RATE * boost * dt;
    const updown = this.axis('arrowup', 'arrowdown');
    if (this.modeValue === 'locked') {
      this.roll += roll;
      this.azimuth -= turn;
      if (updown !== 0) {
        this.distance = Math.min(this.maxDistance, Math.max(this.minDistance,
          this.distance * Math.exp(-updown * ARROW_ZOOM_RATE * boost * dt)));
        if (this.flight) this.flight.zoom = false;
      }
    } else if (this.modeValue === 'free' && this.free) {
      if (roll !== 0) this.free.q = rollBy(this.free.q, roll);
      if (turn !== 0) this.free.q = freeLook(this.free.q, turn, 0);
    } else if (this.modeValue === 'landed' && this.landed) {
      this.landed.heading -= turn;
      this.landed.pitch = clampPitch(this.landed.pitch + updown * ARROW_TURN_RATE * dt);
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    this.shift = e.shiftKey;
    // macOS sends no keyup for keys released while Meta is held: forget them all now.
    if (e.metaKey || e.key === 'Meta') {
      this.clearKeys();
      return;
    }
    if (e.ctrlKey || e.altKey || e.defaultPrevented) return;
    const target = typeof Element !== 'undefined' && e.target instanceof Element ? e.target : null;
    // A text field keeps every key; a focused slider only its arrows (WASD still move the camera).
    if (fieldOwnsKey(target, e.key)) return;
    const key = MOVE_CODES[e.code];
    if (!key) return;
    // Arrows would scroll the page (or move a focused slider); the camera takes them.
    if (key.startsWith('arrow')) e.preventDefault();
    this.keys.add(key);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.shift = e.shiftKey;
    const key = MOVE_CODES[e.code];
    if (key) this.keys.delete(key);
  };

  /** Focus left the window: a key released elsewhere would never report its keyup. */
  private clearKeys = (): void => {
    this.keys.clear();
    this.shift = false;
  };

  // --- pointers -------------------------------------------------------------------------------------------

  private onDown = (e: PointerEvent): void => {
    if (!this.gestures || this.pointers.has(e.pointerId)) return;
    // Left (every touch) or right rotates, middle pans; a second touch pinches, a third is ignored.
    const primary = e.button === 0;
    if (e.button === 1) e.preventDefault(); // no auto-scroll
    if (e.button > 2 || this.pointers.size >= 2 || (this.pointers.size === 1 && (!primary || this.dragKind !== 'rotate'))) return;
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      return; // the pointer is no longer active (NotFoundError): never track one without capture
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 1) {
      this.pointerType = e.pointerType;
      this.dragKind = e.button === 1 ? 'pan' : 'rotate';
      this.startDrag(e.pointerId, e.clientX, e.clientY);
      // Only the left button (or a tap) clicks.
      this.moved = primary ? 0 : Infinity;
    } else {
      // A second finger: the gesture is a pinch now, and never a click.
      this.dragId = null;
      this.lastClick = null;
      const spread = this.spread();
      this.pinch = { spread, distance: this.distance, last: spread, steps: [] };
    }
  };

  private onMove = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const step: [number, number] = [e.clientX - p.x, e.clientY - p.y];
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pinch) {
      this.movePinch();
      this.moveTwoFinger(e.pointerId, step);
      return;
    }
    if (e.pointerId !== this.dragId) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.moved += Math.abs(dx) + Math.abs(dy);
    // A gesture, not a click: the next click cannot complete a double click with the one before.
    if (this.moved >= clickSlopPx(this.pointerType)) this.lastClick = null;
    if (this.dragKind === 'pan') this.pan(dx, dy);
    else this.rotate(dx, dy);
  };

  /** The content follows the pointer: orbit around the locked body, or turn the camera itself. */
  private rotate(dx: number, dy: number): void {
    const k = rotatePerPx(this.pointerType, Math.min(this.el.clientWidth, this.el.clientHeight));
    if (this.modeValue === 'locked') {
      this.azimuth -= dx * k;
      this.elevation = clampElevation(this.elevation + dy * k);
    } else if (this.modeValue === 'free' && this.free) {
      this.free.q = freeLook(this.free.q, dx * k, dy * k);
    } else if (this.modeValue === 'landed' && this.landed) {
      this.landed.heading -= dx * k;
      this.landed.pitch = clampPitch(this.landed.pitch + dy * k);
    }
  }

  /** Middle drag: moves the camera sideways so the content at the view distance follows the pointer. */
  private pan(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    // Free: the anchor's distance, but no more than the nearest surface, so a pan close to a moon is not
    // scaled by the distance to the planet it was locked on.
    let scaleDistance = this.viewDistance;
    if (this.modeValue === 'free' && Number.isFinite(this.nearest) && this.nearest > 0) {
      scaleDistance = Math.min(scaleDistance, this.nearest);
    }
    this.unlock();
    const f = this.free;
    if (!f) return;
    const { fovY, heightPx } = this.viewport();
    const k = worldPerPixel(scaleDistance, fovY, heightPx);
    const { right, up } = cameraBasis(f.q);
    for (let i = 0; i < 3; i++) f.offset[i] += (-right[i] * dx + up[i] * dy) * k;
  }

  /**
   * Two fingers: the motion both share (a two-finger drag, not the spreading of a pinch) turns the view like a
   * one-finger drag, so a pinch can be steered without lifting a finger. Each finger's last step is kept, and
   * the shared part of the two latest steps is applied once, when the second of them arrives.
   */
  private moveTwoFinger(id: number, step: [number, number]): void {
    const pinch = this.pinch;
    if (!pinch) return;
    const other = pinch.steps.find((s) => s.id !== id);
    if (!other) {
      // The same finger again (its partner is still): its steps add up until the partner moves.
      const own = pinch.steps.find((s) => s.id === id);
      pinch.steps = [{ id, step: own ? [own.step[0] + step[0], own.step[1] + step[1]] : step }];
      return;
    }
    const [dx, dy] = sharedMotion(other.step, step);
    pinch.steps = [];
    if (dx !== 0 || dy !== 0) this.rotate(dx, dy);
  }

  private movePinch(): void {
    const pinch = this.pinch;
    if (!pinch) return;
    const spread = this.spread();
    if (pinch.spread === 0) {
      // Both fingers started on one spot: the first spread becomes the reference, with no zoom.
      this.pinch = { spread, distance: this.distance, last: spread, steps: [] };
      return;
    }
    if (this.modeValue === 'free' && this.free) {
      // Dolly by the change of spread since the last move: spreading twice as far halves the way to the surface.
      if (spread > 0 && pinch.last > 0) this.dolly((1 - pinch.last / spread) * this.dollyRoom());
    } else if (this.modeValue === 'locked') {
      this.distance = pinchDistance(pinch.distance, pinch.spread, spread, this.minDistance, this.maxDistance);
      if (this.flight) this.flight.zoom = false;
    }
    pinch.last = spread;
    this.onZoom();
  }

  private onUp = (e: PointerEvent): void => {
    if (!this.pointers.has(e.pointerId)) return;
    const click = this.pointers.size === 1 && this.pinch === null && this.moved < clickSlopPx(this.pointerType);
    this.release(e.pointerId);
    if (this.el.hasPointerCapture(e.pointerId)) this.el.releasePointerCapture(e.pointerId);
    if (!click) return;
    const cur = { t: e.timeStamp ?? 0, x: e.clientX, y: e.clientY };
    if (isDoubleClick(this.lastClick, cur, doubleClickPx(this.pointerType))) {
      this.lastClick = null;
      this.onDoubleClick(e.clientX, e.clientY);
    } else {
      this.lastClick = cur;
      this.onClick(e.clientX, e.clientY);
    }
  };

  /** The browser took the pointer away (touch turned into a gesture, capture lost): end it, no click. */
  private onCancel = (e: PointerEvent): void => {
    if (this.pointers.has(e.pointerId)) this.release(e.pointerId);
  };

  /** Forgets a pointer. Lifting one finger of a pinch hands the rotation to the other, without a click. */
  private release(id: number): void {
    this.pointers.delete(id);
    if (this.dragId === id) this.dragId = null;
    if (this.pinch && this.pointers.size === 1) {
      this.pinch = null;
      const [[rest, p]] = this.pointers;
      this.dragKind = 'rotate';
      this.startDrag(rest, p.x, p.y);
      this.moved = Infinity;
    }
  }

  private startDrag(id: number, x: number, y: number): void {
    this.dragId = id;
    this.lastX = x;
    this.lastY = y;
  }

  /** Distance in px between the two pointers. */
  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private nearestOrDistance(): number {
    return Number.isFinite(this.nearest) && this.nearest > 0 ? this.nearest : this.distance;
  }

  /** What is left to dolly through: the nearest-surface distance minus the dolly still pending. */
  private dollyRoom(): number {
    return Math.max(0, this.nearestOrDistance() - Math.max(0, this.pendingDolly));
  }

  /**
   * Free mode: moves `step` metres along the view, smoothly (an impulse the damping turns into that
   * distance). Forward steps are limited by `clampDolly`, counting the dolly not travelled yet.
   */
  private dolly(step: number): void {
    const f = this.free;
    if (!f || step === 0) return;
    const s = clampDolly(step, this.nearestOrDistance(), this.pendingDolly);
    if (s === 0) return;
    this.pendingDolly += s;
    const { forward } = cameraBasis(f.q);
    for (let i = 0; i < 3; i++) f.velocity[i] += (forward[i] * s) / FLY_TAU_S;
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (this.modeValue === 'landed') return; // standing on the surface: nothing to zoom
    if (this.modeValue === 'free') {
      this.dolly((1 - Math.exp(e.deltaY * DOLLY_PER_WHEEL_UNIT)) * this.dollyRoom());
    } else {
      this.distance = zoomDistance(this.distance, e.deltaY, this.minDistance, this.maxDistance);
      if (this.flight) this.flight.zoom = false;
    }
    this.onZoom();
  };

  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  /** Middle-button auto-scroll is the default action of mousedown. */
  private onMouseDown = (e: MouseEvent): void => {
    if (e.button === 1) e.preventDefault();
  };
}

function clampPitch(p: number): number {
  return Math.max(-MAX_LANDED_PITCH, Math.min(MAX_LANDED_PITCH, p));
}
