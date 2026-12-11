/**
 * Pure camera math for the three camera modes (locked, free, landed). Vectors are float64 tuples in the
 * ecliptic world frame (z up); quaternions are [x, y, z, w] with three.js's conventions, and a camera looks
 * down its local −z with local +y up and +x right.
 */
import { DOUBLE_CLICK_PX } from './gestures';
import { clampElevation, logLerp, smoothstep, sphericalToCartesian } from './cameraMath';

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

/** The landed camera stands at this many body radii from the centre. */
export const LANDED_ALTITUDE = 1.002;
/** Time constant (s) of the free-fly acceleration and damping. */
export const FLY_TAU_S = 0.15;
/** Shift multiplies the fly speed by this. */
export const FLY_BOOST = 4;
/**
 * Speed bounds (m/s): never stuck on a surface, never infinite in empty space. The floor is low, so close
 * to a small body the speed still follows the distance; `limitApproach` keeps the camera above the surface.
 */
const MIN_FLY_SPEED = 0.5;
const MAX_FLY_SPEED = 1e21; // a kiloparsec (3e19 m) in well under a minute
/** The landed camera's pitch stays this far from straight up or down. */
export const MAX_LANDED_PITCH = Math.PI / 2 - 0.01;
const DOUBLE_CLICK_MS = 400;

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
function normalize(a: Vec3): Vec3 {
  const n = length(a);
  return n > 0 ? scale(a, 1 / n) : [0, 0, 0];
}

export function quatFromAxisAngle(axis: Vec3, angle: number): Quat {
  const a = normalize(axis);
  const s = Math.sin(angle / 2);
  return [a[0] * s, a[1] * s, a[2] * s, Math.cos(angle / 2)];
}

/** a·b: rotating by the product is rotating by b, then by a. */
export function quatMultiply(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function quatNormalize(q: Quat): Quat {
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}

export function rotateVec(q: Quat, v: Vec3): Vec3 {
  const u: Vec3 = [q[0], q[1], q[2]];
  const w = q[3];
  // v + 2w (u × v) + 2 u × (u × v)
  const t = scale(cross(u, v), 2);
  const c = cross(u, t);
  return [v[0] + w * t[0] + c[0], v[1] + w * t[1] + c[1], v[2] + w * t[2] + c[2]];
}

export function quatSlerp(a: Quat, b: Quat, t: number): Quat {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  let bb = b;
  if (d < 0) {
    d = -d;
    bb = [-b[0], -b[1], -b[2], -b[3]];
  }
  if (d > 0.9995) {
    return quatNormalize([
      a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t, a[3] + (bb[3] - a[3]) * t,
    ]);
  }
  const theta = Math.acos(d);
  const s = Math.sin(theta);
  const wa = Math.sin((1 - t) * theta) / s;
  const wb = Math.sin(t * theta) / s;
  return [a[0] * wa + bb[0] * wb, a[1] * wa + bb[1] * wb, a[2] * wa + bb[2] * wb, a[3] * wa + bb[3] * wb];
}

/** The rotation whose columns are the camera's right (x), up (y) and back (z) axes, all unit and orthogonal. */
export function quatFromBasis(x: Vec3, y: Vec3, z: Vec3): Quat {
  const [m00, m10, m20] = x;
  const [m01, m11, m21] = y;
  const [m02, m12, m22] = z;
  const trace = m00 + m11 + m22;
  let q: Quat;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    q = [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  return quatNormalize(q);
}

/** The camera's right, up and forward (view) directions in the world. */
export function cameraBasis(q: Quat): { right: Vec3; up: Vec3; forward: Vec3 } {
  return { right: rotateVec(q, [1, 0, 0]), up: rotateVec(q, [0, 1, 0]), forward: rotateVec(q, [0, 0, -1]) };
}

/** A camera looking along `forward` with its up as close to `upHint` as possible (three's lookAt). */
export function lookRotation(forward: Vec3, upHint: Vec3): Quat {
  const back = normalize(scale(forward, -1));
  const x = normalize(cross(upHint, back));
  const y = cross(back, x);
  return quatFromBasis(x, y, back);
}

/** Rolls about the camera's own view axis; positive is counter-clockwise as the viewer sees it. */
export function rollBy(q: Quat, angle: number): Quat {
  return quatNormalize(quatMultiply(q, quatFromAxisAngle([0, 0, 1], angle)));
}

/**
 * Looks around about the camera's own axes: a positive yaw turns left (about local up), a positive pitch
 * looks up (about local right). Like a spacecraft: Q/E roll corrects the horizon.
 */
export function freeLook(q: Quat, yaw: number, pitch: number): Quat {
  return quatNormalize(
    quatMultiply(quatMultiply(q, quatFromAxisAngle([0, 1, 0], yaw)), quatFromAxisAngle([1, 0, 0], pitch)),
  );
}

/**
 * The locked camera: on the sphere of `distance` around the body (at the origin), looking at it with the
 * ecliptic pole up, then rolled about the view axis.
 */
export function orbitPose(
  distance: number, azimuth: number, elevation: number, roll: number,
): { position: Vec3; quaternion: Quat } {
  const position = sphericalToCartesian(distance, azimuth, elevation);
  const q = lookRotation(scale(position, -1), [0, 0, 1]);
  return { position, quaternion: roll === 0 ? q : rollBy(q, roll) };
}

/**
 * Locking on a body from a free pose without a jump: the orbit angles, roll and distance that put the camera
 * where it is (`offset` from the body), looking where it looks, around a look point `lookOffset` (relative
 * to the body) in front of it; a fly-to then moves the look point onto the body.
 */
export function lockFromPose(
  offset: Vec3, q: Quat,
): { azimuth: number; elevation: number; roll: number; distance: number; lookOffset: Vec3 } {
  const distance = Math.max(length(offset), 1e-9);
  const { forward, up } = cameraBasis(q);
  const back = scale(forward, -1);
  const elevation = clampElevation(Math.asin(Math.max(-1, Math.min(1, back[2]))));
  const azimuth = Math.atan2(back[1], back[0]);
  const base = cameraBasis(orbitPose(1, azimuth, elevation, 0).quaternion);
  const roll = Math.atan2(dot(cross(base.up, up), base.forward.map((x) => -x) as Vec3), dot(base.up, up));
  // The pose's camera sits at lookOffset + spherical(distance, az, el) = offset.
  const s = sphericalToCartesian(distance, azimuth, elevation);
  return { azimuth, elevation, roll, distance, lookOffset: [offset[0] - s[0], offset[1] - s[1], offset[2] - s[2]] };
}

export interface FlyState {
  /** Relative to the camera's anchor body (m). */
  position: Vec3;
  velocity: Vec3;
}

/**
 * One free-fly step: the velocity approaches `target` exponentially (time constant `tau`), and the position
 * integrates that exactly, so the result does not depend on how `dt` is split into frames.
 */
export function flyStep(s: FlyState, target: Vec3, dt: number, tau = FLY_TAU_S): FlyState {
  const decay = Math.exp(-dt / tau);
  const velocity: Vec3 = [0, 0, 0];
  const position: Vec3 = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const dv = s.velocity[k] - target[k];
    velocity[k] = target[k] + dv * decay;
    position[k] = s.position[k] + target[k] * dt + dv * tau * (1 - decay);
  }
  return { position, velocity };
}

/** Fly speed (m/s): about one distance to the nearest surface per second, FLY_BOOST times that with Shift. */
export function flySpeed(nearestSurface: number, boost: boolean): number {
  const base = Math.min(MAX_FLY_SPEED, Math.max(MIN_FLY_SPEED, nearestSurface));
  return boost ? base * FLY_BOOST : base;
}

/**
 * Distance from `p` to the nearest body surface (centre distance − radius, ≥ 0) among the first `count`
 * bodies for which `include(i)` holds; Infinity without any.
 */
export function nearestSurfaceDistance(
  p: Vec3, positions: ArrayLike<number>, radii: ArrayLike<number>, count: number,
  include: (i: number) => boolean = () => true,
): number {
  let best = Infinity;
  for (let i = 0; i < count; i++) {
    if (!include(i)) continue;
    const d = Math.hypot(p[0] - positions[3 * i], p[1] - positions[3 * i + 1], p[2] - positions[3 * i + 2]) - radii[i];
    if (d < best) best = d;
  }
  return Math.max(0, best);
}

/** One body near the camera: its centre (world m), real radius and the distance to its surface (≥ 0). */
export interface NearBody {
  center: Vec3;
  radius: number;
  distance: number;
}

/** The body whose surface is nearest to `p` among the first `count` for which `include(i)` holds, or −1. */
export function nearestBodyIndex(
  p: Vec3, positions: ArrayLike<number>, radii: ArrayLike<number>, count: number,
  include: (i: number) => boolean = () => true,
): number {
  let best = Infinity;
  let at = -1;
  for (let i = 0; i < count; i++) {
    if (!include(i)) continue;
    const d = Math.hypot(p[0] - positions[3 * i], p[1] - positions[3 * i + 1], p[2] - positions[3 * i + 2]) - radii[i];
    if (d < best) {
      best = d;
      at = i;
    }
  }
  return at;
}

/** The largest share of the distance to the nearest surface that one frame of flight may close. */
export const MAX_APPROACH_FRACTION = 0.5;

/**
 * Limits one free-flight move from `from` to `to` near a body (`center`, `radius`): the part of the move
 * towards the body is at most MAX_APPROACH_FRACTION of the distance to its surface (so the approach slows
 * down geometrically, at any speed and frame rate), and the camera never ends closer to the centre than
 * LANDED_ALTITUDE radii (nor closer than it already was, if it somehow started below that). Sideways and
 * outward motion is untouched.
 */
export function limitApproach(from: Vec3, to: Vec3, center: Vec3, radius: number): Vec3 {
  const rel: Vec3 = [from[0] - center[0], from[1] - center[1], from[2] - center[2]];
  const r = length(rel);
  if (r === 0 || !(radius >= 0)) return to;
  const n = scale(rel, 1 / r);
  const move: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const inward = -dot(move, n);
  const maxInward = MAX_APPROACH_FRACTION * Math.max(0, r - radius);
  let out: Vec3 = to;
  if (inward > maxInward) out = [0, 1, 2].map((k) => to[k] + n[k] * (inward - maxInward)) as Vec3;
  const floor = Math.min(LANDED_ALTITUDE * radius, r);
  const rel2: Vec3 = [out[0] - center[0], out[1] - center[1], out[2] - center[2]];
  const r2 = length(rel2);
  if (r2 < floor) {
    const dir = r2 > 0 ? scale(rel2, 1 / r2) : n;
    out = [0, 1, 2].map((k) => center[k] + dir[k] * floor) as Vec3;
  }
  return out;
}

/** A wheel or pinch dolly never asks for more than this share of what is left to the nearest surface. */
export const DOLLY_MAX_FRACTION = 0.9;

/**
 * A forward dolly of `step` metres, limited so that it and the dolly still `pending` (requested, not yet
 * travelled) stay below DOLLY_MAX_FRACTION of the distance to the nearest surface: fast wheel or pinch
 * events between two frames cannot add up to more than that distance. Backward steps are not limited.
 */
export function clampDolly(step: number, nearest: number, pending: number): number {
  if (step <= 0 || !Number.isFinite(nearest)) return step;
  return Math.min(step, Math.max(0, DOLLY_MAX_FRACTION * (nearest - Math.max(0, pending))));
}

/** The local frame at latitude/longitude (rad) of a body with `pole` and `primeMeridian` (unit, orthogonal). */
export function surfaceFrame(pole: Vec3, primeMeridian: Vec3, lat: number, lon: number): { normal: Vec3; east: Vec3; north: Vec3 } {
  const e0 = cross(pole, primeMeridian);
  const cl = Math.cos(lon), sl = Math.sin(lon), cb = Math.cos(lat), sb = Math.sin(lat);
  const normal: Vec3 = [0, 1, 2].map((k) => cb * (cl * primeMeridian[k] + sl * e0[k]) + sb * pole[k]) as Vec3;
  const east: Vec3 = [0, 1, 2].map((k) => -sl * primeMeridian[k] + cl * e0[k]) as Vec3;
  return { normal, east, north: cross(normal, east) };
}

/** Latitude and longitude (rad) of the direction `dir` from a body's centre, in its rotating frame. */
export function latLonOf(pole: Vec3, primeMeridian: Vec3, dir: Vec3): { lat: number; lon: number } {
  const d = normalize(dir);
  const e0 = cross(pole, primeMeridian);
  return { lat: Math.asin(Math.max(-1, Math.min(1, dot(d, pole)))), lon: Math.atan2(dot(d, e0), dot(d, primeMeridian)) };
}

/**
 * The landed camera: LANDED_ALTITUDE radii from the centre above (lat, lon) in the body's rotating frame,
 * upright, looking along `heading` (0 = north, π/2 = east) tilted up by `pitch` (0 = the horizon).
 */
export function landedPose(
  pole: Vec3, primeMeridian: Vec3, lat: number, lon: number, radius: number, heading: number, pitch: number,
): { offset: Vec3; quaternion: Quat } {
  const { normal, east, north } = surfaceFrame(pole, primeMeridian, lat, lon);
  const p = Math.max(-MAX_LANDED_PITCH, Math.min(MAX_LANDED_PITCH, pitch));
  const ch = Math.cos(heading), sh = Math.sin(heading), cp = Math.cos(p), sp = Math.sin(p);
  const forward: Vec3 = [0, 1, 2].map((k) => cp * (ch * north[k] + sh * east[k]) + sp * normal[k]) as Vec3;
  return { offset: scale(normal, LANDED_ALTITUDE * radius), quaternion: lookRotation(forward, normal) };
}

/** Heading (0 = north, π/2 = east) of `forward` projected on the local horizon at `normal`; 0 if vertical. */
export function headingOf(frame: { normal: Vec3; east: Vec3; north: Vec3 }, forward: Vec3): number {
  const n = dot(forward, frame.north), e = dot(forward, frame.east);
  return n === 0 && e === 0 ? 0 : Math.atan2(e, n);
}

/**
 * Offset between two camera offsets from one centre: the distance interpolates on a log scale (from far
 * away to the surface feels uniform), the direction along the great circle.
 */
export function blendOffset(a: Vec3, b: Vec3, t: number): Vec3 {
  if (t <= 0) return [...a];
  if (t >= 1) return [...b];
  const la = length(a), lb = length(b);
  if (la === 0 || lb === 0) return [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t) as Vec3;
  const ua = scale(a, 1 / la), ub = scale(b, 1 / lb);
  const c = Math.max(-1, Math.min(1, dot(ua, ub)));
  const theta = Math.acos(c);
  let dir: Vec3;
  if (theta < 1e-6 || Math.sin(theta) < 1e-6) {
    dir = normalize([0, 1, 2].map((k) => ua[k] + (ub[k] - ua[k]) * t) as Vec3);
    if (length(dir) === 0) dir = ua;
  } else {
    const s = Math.sin(theta);
    const wa = Math.sin((1 - t) * theta) / s, wb = Math.sin(t * theta) / s;
    dir = [0, 1, 2].map((k) => ua[k] * wa + ub[k] * wb) as Vec3;
  }
  return scale(dir, logLerp(la, lb, t));
}

/**
 * True if the click `cur` follows `prev` closely enough in time (ms) and space (px, `maxPx`: a finger's
 * second tap lands farther away, `doubleClickPx`) to be a double click.
 */
export function isDoubleClick(
  prev: { t: number; x: number; y: number } | null, cur: { t: number; x: number; y: number }, maxPx = DOUBLE_CLICK_PX,
): boolean {
  return prev !== null && cur.t - prev.t <= DOUBLE_CLICK_MS && Math.hypot(cur.x - prev.x, cur.y - prev.y) <= maxPx;
}


// --- rotating frame (K) -----------------------------------------------------------------------------------

/** Time constant (s, wall time) of the low-pass on the rotating frame's normal. */
export const ROTATING_TAU_S = 0.3;

/**
 * The orbit frame of a body at `rel` from its parent, as a rotation: x radial (rel), z the orbit normal
 * (`normal` made perpendicular to x), y tangential (z × x, along the motion for a prograde normal). Null when
 * `rel` is zero or `normal` is (anti)parallel to it.
 */
export function orbitFrame(rel: Vec3, normal: Vec3): Quat | null {
  const x = normalize(rel);
  if (length(x) === 0) return null;
  const nDotX = normal[0] * x[0] + normal[1] * x[1] + normal[2] * x[2];
  const z = normalize([normal[0] - nDotX * x[0], normal[1] - nDotX * x[1], normal[2] - nDotX * x[2]]);
  if (length(z) < 0.5) return null;
  return quatFromBasis(x, cross(z, x), z);
}

/**
 * The direction of the relative angular momentum measured from two successive offsets from the parent
 * (prev × curr, unit), or null when the body did not move around it (paused, radial motion) or turned by
 * more than 90° between the two frames (at extreme warp, for example the Moon at 14 yr/s: the sampled turn
 * is aliased, and the cross product could point either way).
 */
export function measuredNormal(prev: Vec3, curr: Vec3): Vec3 | null {
  if (!(prev[0] * curr[0] + prev[1] * curr[1] + prev[2] * curr[2] > 0)) return null;
  const n = cross(prev, curr);
  const scaleSq = (prev[0] ** 2 + prev[1] ** 2 + prev[2] ** 2) * (curr[0] ** 2 + curr[1] ** 2 + curr[2] ** 2);
  // Below ~1e-9 rad of motion the cross product is rounding noise.
  if (!(n[0] ** 2 + n[1] ** 2 + n[2] ** 2 > 1e-18 * scaleSq)) return null;
  return normalize(n);
}

/**
 * Low-passes the frame normal towards `measured` over `dt` seconds (time constant `tau`), so the frame does
 * not jitter. Keeps `prev` while nothing is measured; starts at the first measurement.
 */
export function smoothNormal(prev: Vec3 | null, measured: Vec3 | null, dt: number, tau = ROTATING_TAU_S): Vec3 | null {
  if (!measured) return prev;
  if (!prev) return measured;
  const k = 1 - Math.exp(-Math.max(0, dt) / tau);
  const n = normalize([prev[0] + (measured[0] - prev[0]) * k, prev[1] + (measured[1] - prev[1]) * k, prev[2] + (measured[2] - prev[2]) * k]);
  return length(n) === 0 ? measured : n;
}

/**
 * The accumulated frame rotation `r` advanced by the frame's turn from `qPrev` to `qNow` (Q_now · Q_prev⁻¹ · r),
 * or by only `fraction` of that turn (the rotating frame fades out while the parent blend takes over).
 */
export function frameStep(r: Quat, qPrev: Quat, qNow: Quat, fraction = 1): Quat {
  const inv: Quat = [-qPrev[0], -qPrev[1], -qPrev[2], qPrev[3]];
  let turn = quatMultiply(qNow, inv);
  if (fraction < 1) turn = quatSlerp([0, 0, 0, 1], turn, Math.max(0, fraction));
  return quatNormalize(quatMultiply(turn, r));
}

// --- parent blend (locked camera at extreme warp) ----------------------------------------------------------

/**
 * Turn of the locked body around its parent per rendered frame (rad) over which the camera's centre slides
 * to the parent: from 20° (the parent whirls around the screen ~3 times a second at 60 fps) to 30°. Past
 * ~60° the sampled motion aliases (it looks random or backwards); the rotating frame stops at 90°.
 */
export const PARENT_BLEND_ANGLE: readonly [number, number] = [(20 * Math.PI) / 180, (30 * Math.PI) / 180];
/**
 * Camera distance, in body–parent distances, over which the slide happens. Below 0.4 the parent is behind
 * the edges of the view and the body fills it: the camera stays on the body. By 2 the whole orbit fits a
 * 45° view. In between the body's offset from the centre (w × r) stays below 0.6 × distance, inside the
 * landscape half-width (~0.74 × distance), so the locked body never leaves the screen.
 */
export const PARENT_BLEND_DISTANCE: readonly [number, number] = [0.4, 2];
/** Time constant (s, wall time) of the low-pass on the blend weight: it never jumps. */
export const PARENT_BLEND_TAU_S = 0.5;
/** Hold time (s, wall time) of the measured turn per frame (see `heldTurn`). */
export const PARENT_BLEND_HOLD_S = 0.5;
/** The blend snaps to exactly 0 or 1 this close to it, so a slow or close camera is exactly the old one. */
export const PARENT_BLEND_SNAP = 1e-4;

/**
 * The angle (rad, in [0, π]) between two offsets of a body from its parent. At extreme warp the true turn
 * can be many revolutions per frame; the fold only ever makes it look smaller, so a large value is always
 * genuine. 0 when either offset is zero.
 */
export function orbitTurn(prev: Vec3, curr: Vec3): number {
  if (length(prev) === 0 || length(curr) === 0) return 0;
  return Math.atan2(length(cross(prev, curr)), dot(prev, curr));
}

/**
 * Peak hold on the measured turn per frame: a larger measurement is taken at once, a smaller one lets the
 * held value decay exponentially (time constant `tau`, wall time). Aliased turns at extreme warp scatter
 * over [0, π] from frame to frame; the hold keeps the occasional small one from pulling the camera back.
 * `simRatio` is this frame's simulated time over the last one's: when the warp drops, the held turn drops
 * with it at once (the true turn per frame is proportional to it); it never raises the held value.
 */
export function heldTurn(held: number, measured: number, dt: number, tau = PARENT_BLEND_HOLD_S, simRatio = 1): number {
  const ratio = simRatio >= 0 ? Math.min(1, simRatio) : 1;
  return Math.max(measured, held * ratio * Math.exp(-Math.max(0, dt) / tau));
}

/**
 * How far (0–1) the locked camera's centre should slide from the body to its parent: the product of a
 * speed factor (turn per frame over PARENT_BLEND_ANGLE) and a distance factor (camera distance over
 * PARENT_BLEND_DISTANCE body–parent distances `orbitRadius`), both smoothsteps.
 */
export function parentBlendTarget(turnPerFrame: number, distance: number, orbitRadius: number): number {
  if (!(orbitRadius > 0) || !(turnPerFrame > 0) || !(distance > 0)) return 0;
  const [a0, a1] = PARENT_BLEND_ANGLE;
  const [d0, d1] = PARENT_BLEND_DISTANCE;
  const speed = smoothstep((turnPerFrame - a0) / (a1 - a0));
  const far = smoothstep((distance / orbitRadius - d0) / (d1 - d0));
  return speed * far;
}

/** The blend weight low-passed towards `target` over `dt` s (time constant `tau`), snapped at 0 and 1. */
export function approachBlend(w: number, target: number, dt: number, tau = PARENT_BLEND_TAU_S): number {
  const next = target + (w - target) * Math.exp(-Math.max(0, dt) / tau);
  if (Math.abs(next - target) < PARENT_BLEND_SNAP && (target === 0 || target === 1)) return target;
  if (next < PARENT_BLEND_SNAP && target < PARENT_BLEND_SNAP) return 0;
  return Math.min(1, Math.max(0, next));
}

/** The camera's centre: `body + w (parent − body)` in float64; exactly the body at w = 0, the parent at 1. */
export function blendCentre(body: Vec3, parent: Vec3, w: number): Vec3 {
  if (w <= 0) return [...body];
  if (w >= 1) return [...parent];
  return [body[0] + w * (parent[0] - body[0]), body[1] + w * (parent[1] - body[1]), body[2] + w * (parent[2] - body[2])];
}
