import { describe, expect, it } from 'vitest';
import { sphericalToCartesian } from './cameraMath';
import {
  DOLLY_MAX_FRACTION, LANDED_ALTITUDE, MAX_APPROACH_FRACTION, blendOffset, clampDolly, limitApproach, nearestBodyIndex, cameraBasis, flySpeed, flyStep, freeLook, isDoubleClick, landedPose, latLonOf,
  lockFromPose, nearestSurfaceDistance, orbitPose, quatFromAxisAngle, quatMultiply, quatSlerp, rollBy, rotateVec,
  ROTATING_TAU_S, frameStep, measuredNormal, orbitFrame, smoothNormal, type Quat, type Vec3,
  PARENT_BLEND_ANGLE, PARENT_BLEND_DISTANCE, PARENT_BLEND_HOLD_S, PARENT_BLEND_SNAP, PARENT_BLEND_TAU_S,
  approachBlend, blendCentre, heldTurn, orbitTurn, parentBlendTarget,
} from './cameraModes';

const len = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
function expectVec(a: Vec3, b: Vec3, digits = 9) {
  for (let k = 0; k < 3; k++) expect(a[k]).toBeCloseTo(b[k], digits);
}
/** q and −q are the same rotation. */
function expectSameRotation(a: Quat, b: Quat, digits = 9) {
  const s = Math.sign(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]) || 1;
  for (let k = 0; k < 4; k++) expect(a[k]).toBeCloseTo(s * b[k], digits);
}

describe('quaternions', () => {
  it('rotates a vector about an axis, right-handed', () => {
    const q = quatFromAxisAngle([0, 0, 1], Math.PI / 2);
    expectVec(rotateVec(q, [1, 0, 0]), [0, 1, 0]);
    expectVec(rotateVec(q, [0, 0, 5]), [0, 0, 5]);
  });

  it('multiplies as composition: (a·b) v = a (b v)', () => {
    const a = quatFromAxisAngle([1, 0, 0], 0.7);
    const b = quatFromAxisAngle([0, 1, 0], -1.1);
    const v: Vec3 = [0.3, -2, 1.5];
    expectVec(rotateVec(quatMultiply(a, b), v), rotateVec(a, rotateVec(b, v)));
  });

  it('slerps between rotations, ending exactly at both ends', () => {
    const a = quatFromAxisAngle([0, 0, 1], 0);
    const b = quatFromAxisAngle([0, 0, 1], 1);
    expectSameRotation(quatSlerp(a, b, 0), a);
    expectSameRotation(quatSlerp(a, b, 1), b);
    expectSameRotation(quatSlerp(a, b, 0.5), quatFromAxisAngle([0, 0, 1], 0.5));
  });
});

describe('orbitPose (locked camera)', () => {
  it('sits on the sphere around the body and looks at it, with z up and no roll', () => {
    const { position, quaternion } = orbitPose(100, 0.4, 0.3, 0);
    expectVec(position, sphericalToCartesian(100, 0.4, 0.3));
    const { forward, up, right } = cameraBasis(quaternion);
    expectVec(forward, position.map((x) => -x / 100) as Vec3);
    expect(up[2]).toBeGreaterThan(0);
    expect(right[2]).toBeCloseTo(0, 12); // horizon level
  });

  it('rolls counter-clockwise for a positive roll: the camera up tilts to its left', () => {
    const base = cameraBasis(orbitPose(1, 0, 0, 0).quaternion);
    const rolled = cameraBasis(orbitPose(1, 0, 0, 0.2).quaternion);
    expectVec(rolled.forward, base.forward);
    expect(dot(rolled.up, base.right)).toBeCloseTo(-Math.sin(0.2), 12);
  });
});

describe('free-look', () => {
  it('a positive yaw turns left, a positive pitch looks up; roll keeps the view axis', () => {
    const q0 = orbitPose(1, 0, 0, 0).quaternion;
    const b0 = cameraBasis(q0);
    const yawed = cameraBasis(freeLook(q0, 0.1, 0));
    expect(dot(yawed.forward, b0.right)).toBeLessThan(0);
    const pitched = cameraBasis(freeLook(q0, 0, 0.1));
    expect(dot(pitched.forward, b0.up)).toBeGreaterThan(0);
    const rolled = cameraBasis(rollBy(q0, 0.3));
    expectVec(rolled.forward, b0.forward);
  });
});

describe('free-fly integration', () => {
  it('accelerates towards the target velocity and damps to rest when released', () => {
    let s = { position: [0, 0, 0] as Vec3, velocity: [0, 0, 0] as Vec3 };
    for (let i = 0; i < 120; i++) s = flyStep(s, [10, 0, 0], 1 / 60);
    expect(s.velocity[0]).toBeCloseTo(10, 3); // 2 s ≫ the time constant
    for (let i = 0; i < 120; i++) s = flyStep(s, [0, 0, 0], 1 / 60);
    expect(Math.abs(s.velocity[0])).toBeLessThan(1e-3);
  });

  it('is independent of the frame rate (exact for the exponential approach)', () => {
    let a = { position: [0, 0, 0] as Vec3, velocity: [0, 0, 0] as Vec3 };
    let b = { ...a };
    a = flyStep(a, [3, -1, 2], 0.1);
    for (let i = 0; i < 10; i++) b = flyStep(b, [3, -1, 2], 0.01);
    expectVec(a.position, b.position, 12);
    expectVec(a.velocity, b.velocity, 12);
  });

  it('covers about one target speed per second once up to speed', () => {
    let s = { position: [0, 0, 0] as Vec3, velocity: [0, 0, 0] as Vec3 };
    for (let i = 0; i < 60; i++) s = flyStep(s, [0, 0, 1], 1 / 60);
    // Lagging the target by the time constant at most.
    expect(s.position[2]).toBeGreaterThan(0.8);
    expect(s.position[2]).toBeLessThan(1);
  });

  it('scales speed with the distance to the nearest surface, ×4 with Shift', () => {
    expect(flySpeed(1e7, false)).toBe(1e7);
    expect(flySpeed(1e7, true)).toBe(4e7);
    expect(flySpeed(0, false)).toBeGreaterThan(0); // never stuck on a surface
    expect(flySpeed(Infinity, false)).toBeLessThan(Infinity);
  });

  it('measures the distance to the nearest body surface', () => {
    const positions = new Float64Array([0, 0, 0, 100, 0, 0]);
    const radii = new Float64Array([10, 1]);
    expect(nearestSurfaceDistance([50, 0, 0], positions, radii, 2)).toBe(40);
    expect(nearestSurfaceDistance([97, 0, 0], positions, radii, 2)).toBe(2);
    expect(nearestSurfaceDistance([0, 0, 0], positions, radii, 0)).toBe(Infinity);
    // Debris and other excluded entries do not count.
    expect(nearestSurfaceDistance([97, 0, 0], positions, radii, 2, (i) => i !== 1)).toBe(87);
  });
});

describe('continuous unlock and lock', () => {
  it('unlocking keeps the exact camera world position and orientation', () => {
    const body: Vec3 = [1.5e11, -2e10, 3e9];
    const distance = 5e7, az = 1.2, el = -0.4, roll = 0.25;
    // Locked: origin = body, camera at the orbit pose.
    const locked = orbitPose(distance, az, el, roll);
    const lockedWorld = add(body, locked.position);
    // Free: the controller keeps the camera's offset from its anchor (the same body) and its quaternion.
    const free = { offset: locked.position, quaternion: locked.quaternion };
    expectVec(add(body, free.offset), lockedWorld, 0);
    expect(len(sub(add(body, free.offset), lockedWorld))).toBe(0);
    expectSameRotation(free.quaternion, locked.quaternion, 15);
  });

  it('locking from a free pose starts where the camera is, looking where it looks', () => {
    let q = orbitPose(1, 0.3, 0.2, 0).quaternion;
    q = freeLook(q, 0.4, -0.2);
    q = rollBy(q, 0.3);
    const offset: Vec3 = [3e8, -1e8, 5e7]; // camera relative to the body to lock on
    const lock = lockFromPose(offset, q);
    expect(lock.distance).toBeCloseTo(len(offset), 0);
    const pose = orbitPose(lock.distance, lock.azimuth, lock.elevation, lock.roll);
    // Camera position: look point + orbit offset; orientation unchanged.
    expectVec(add(lock.lookOffset, pose.position), offset, 0);
    expectSameRotation(pose.quaternion, q, 9);
  });
});

describe('landed camera', () => {
  const pole: Vec3 = [0, 0, 1];
  const pm: Vec3 = [1, 0, 0];

  it('stands 1.002 R above the surface point at (lat, lon) and looks at the horizon', () => {
    const R = 6.4e6;
    const { offset, quaternion } = landedPose(pole, pm, 0.5, 1.2, R, 0.3, 0);
    expect(LANDED_ALTITUDE).toBe(1.002);
    expect(len(offset)).toBeCloseTo(1.002 * R, 3);
    const normal = offset.map((x) => x / len(offset)) as Vec3;
    expect(Math.asin(normal[2])).toBeCloseTo(0.5, 12);
    expect(Math.atan2(normal[1], normal[0])).toBeCloseTo(1.2, 12);
    const { forward, up } = cameraBasis(quaternion);
    expect(dot(forward, normal)).toBeCloseTo(0, 12); // horizontal
    expect(dot(up, normal)).toBeCloseTo(1, 12); // upright
  });

  it('heading 0 looks north, heading π/2 east; pitch tilts up', () => {
    const north = cameraBasis(landedPose(pole, pm, 0, 0, 1, 0, 0).quaternion).forward;
    expectVec(north, [0, 0, 1]);
    const east = cameraBasis(landedPose(pole, pm, 0, 0, 1, Math.PI / 2, 0).quaternion).forward;
    expectVec(east, [0, 1, 0]);
    const up = cameraBasis(landedPose(pole, pm, 0, 0, 1, 0, 0.3).quaternion).forward;
    expect(up[0]).toBeCloseTo(Math.sin(0.3), 12);
  });

  it('turns with the body: the same site follows the rotating prime meridian', () => {
    const turned: Vec3 = [0, 1, 0]; // the body spun 90°
    const a = landedPose(pole, pm, 0, 0, 1, 0, 0).offset;
    const b = landedPose(pole, turned, 0, 0, 1, 0, 0).offset;
    expectVec(a, [LANDED_ALTITUDE, 0, 0]);
    expectVec(b, [0, LANDED_ALTITUDE, 0]);
  });

  it('latLonOf inverts the surface point, for any pole', () => {
    const p: Vec3 = [0.3, -0.2, 0.93];
    const n = len(p);
    const P = p.map((x) => x / n) as Vec3;
    const M0: Vec3 = [1, 0, 0];
    const d = dot(M0, P);
    const M = sub(M0, P.map((x) => x * d) as Vec3);
    const m = len(M);
    const Mn = M.map((x) => x / m) as Vec3;
    const site = landedPose(P, Mn, -0.7, 2.5, 1, 0, 0).offset;
    const { lat, lon } = latLonOf(P, Mn, site);
    expect(lat).toBeCloseTo(-0.7, 12);
    expect(lon).toBeCloseTo(2.5, 12);
  });
});

describe('blendOffset (landing transition)', () => {
  it('ends exactly at both ends and interpolates the distance logarithmically', () => {
    const a: Vec3 = [1e9, 0, 0];
    const b: Vec3 = [0, 1e6, 0];
    expectVec(blendOffset(a, b, 0), a, 0);
    expectVec(blendOffset(a, b, 1), b, 3);
    expect(len(blendOffset(a, b, 0.5))).toBeCloseTo(Math.sqrt(1e9 * 1e6), -1);
  });
});

describe('isDoubleClick', () => {
  it('two clicks close in time and space', () => {
    expect(isDoubleClick(null, { t: 0, x: 0, y: 0 })).toBe(false);
    expect(isDoubleClick({ t: 0, x: 10, y: 10 }, { t: 300, x: 13, y: 12 })).toBe(true);
    expect(isDoubleClick({ t: 0, x: 10, y: 10 }, { t: 600, x: 10, y: 10 })).toBe(false);
    expect(isDoubleClick({ t: 0, x: 10, y: 10 }, { t: 100, x: 40, y: 10 })).toBe(false);
  });
});

describe('limitApproach', () => {
  const c: Vec3 = [1e11, 0, 0];
  const R = 1000;
  it('passes a move that closes less than half the distance to the surface', () => {
    const to: Vec3 = [1e11 + 5000, 10, 0];
    expect(limitApproach([1e11 + 6000, 0, 0], to, c, R)).toBe(to);
  });

  it('cuts the inward part of a move to half the surface distance, keeping the sideways part', () => {
    const out = limitApproach([1e11 + 11000, 0, 0], [1e11 - 5e6, 70, 0], c, R);
    expect(out[0] - c[0]).toBeCloseTo(11000 - MAX_APPROACH_FRACTION * 10000, 3);
    expect(out[1]).toBeCloseTo(70, 9);
  });

  it('never ends below the landed altitude, and does not eject a camera already below it', () => {
    const out = limitApproach([1e11 + 1003, 0, 0], [1e11 + 900, 0, 0], c, R);
    expect(len(sub(out, c))).toBeGreaterThanOrEqual(LANDED_ALTITUDE * R - 1e-6);
    const inside = limitApproach([1e11 + 500, 0, 0], [1e11 + 400, 0, 0], c, R);
    expect(len(sub(inside, c))).toBeCloseTo(500, 6);
  });

  it('from 1e7 m, any number of huge steps converges on the surface without ever crossing it', () => {
    let p: Vec3 = [1e11 + R + 1e7, 0, 0];
    for (let k = 0; k < 200; k++) {
      p = limitApproach(p, [p[0] - 1e12, p[1], p[2]], c, R);
      expect(len(sub(p, c))).toBeGreaterThanOrEqual(LANDED_ALTITUDE * R - 1e-6);
    }
    expect(len(sub(p, c))).toBeLessThan(LANDED_ALTITUDE * R + 1);
  });
});

describe('clampDolly', () => {
  it('keeps the requested plus the pending dolly below the nearest surface, however many requests', () => {
    let pending = 0;
    for (let k = 0; k < 10; k++) {
      const step = clampDolly(1e9, 1000, pending);
      expect(step).toBeLessThanOrEqual(DOLLY_MAX_FRACTION * (1000 - pending) + 1e-9);
      pending += step;
      expect(pending).toBeLessThan(1000);
    }
  });

  it('leaves small and backward steps alone', () => {
    expect(clampDolly(10, 1000, 0)).toBe(10);
    expect(clampDolly(-1e9, 1000, 900)).toBe(-1e9);
    expect(clampDolly(10, Infinity, 0)).toBe(10);
  });
});

describe('nearestBodyIndex', () => {
  it('finds the body with the nearest surface, honouring the filter', () => {
    const positions = [0, 0, 0, 100, 0, 0];
    const radii = [10, 1];
    expect(nearestBodyIndex([50, 0, 0], positions, radii, 2)).toBe(0);
    expect(nearestBodyIndex([97, 0, 0], positions, radii, 2)).toBe(1);
    expect(nearestBodyIndex([97, 0, 0], positions, radii, 2, (i) => i !== 1)).toBe(0);
    expect(nearestBodyIndex([0, 0, 0], positions, radii, 0)).toBe(-1);
  });
});

describe('rotating frame', () => {
  const close = (a: readonly number[], b: readonly number[], digits = 9) => a.forEach((v, k) => expect(v).toBeCloseTo(b[k], digits));

  it('orbitFrame maps x to the radial direction and z to the normal made perpendicular', () => {
    const q = orbitFrame([0, 5, 0], [0.1, 0.2, 1])!;
    close(rotateVec(q, [1, 0, 0]), [0, 1, 0]);
    const z = rotateVec(q, [0, 0, 1]);
    expect(z[1]).toBeCloseTo(0, 12);
    expect(Math.hypot(...z)).toBeCloseTo(1, 12);
    close(rotateVec(q, [0, 1, 0]), [-z[2], 0, z[0]]); // y = z × x, tangential
    expect(orbitFrame([0, 0, 0], [0, 0, 1])).toBeNull();
    expect(orbitFrame([0, 0, 2], [0, 0, 1])).toBeNull();
  });

  it('measuredNormal is the unit angular momentum direction, null without motion', () => {
    close(measuredNormal([1, 0, 0], [Math.cos(0.1), Math.sin(0.1), 0])!, [0, 0, 1], 12);
    close(measuredNormal([1, 0, 0], [Math.cos(0.1), -Math.sin(0.1), 0])!, [0, 0, -1], 12);
    expect(measuredNormal([1, 0, 0], [1, 0, 0])).toBeNull();
    expect(measuredNormal([1, 0, 0], [2, 0, 0])).toBeNull(); // radial
  });

  it('measuredNormal ignores a turn of more than 90° between frames (aliased: the Moon at 14 yr/s)', () => {
    // Up to 90° the direction is measured; past it the sampled turn cannot be told from its opposite.
    close(measuredNormal([1, 0, 0], [Math.cos(1.5), Math.sin(1.5), 0])!, [0, 0, 1], 12);
    expect(measuredNormal([1, 0, 0], [Math.cos(1.7), Math.sin(1.7), 0])).toBeNull();
    expect(measuredNormal([1, 0, 0], [Math.cos(3), -Math.sin(3), 0])).toBeNull();
  });

  it('smoothNormal starts at the first measurement, follows with the time constant and keeps it without one', () => {
    expect(smoothNormal(null, [0, 0, 1], 0.016)).toEqual([0, 0, 1]);
    expect(smoothNormal([0, 0, 1], null, 0.016)).toEqual([0, 0, 1]);
    const n = smoothNormal([0, 0, 1], [0, 1, 0], ROTATING_TAU_S)!;
    // One time constant: 63% of the way (before renormalising), i.e. atan(0.632 / 0.368) from z.
    expect(Math.atan2(n[1], n[2])).toBeCloseTo(Math.atan2(1 - Math.exp(-1), Math.exp(-1)), 12);
  });

  it('frameStep turns an offset with the frame: the parent stays in the same direction from the camera', () => {
    const normal: Vec3 = [0, 0, 1];
    let r: Quat = [0, 0, 0, 1];
    let qPrev = orbitFrame([1, 0, 0], normal)!;
    // A camera behind the body, looking past it at the parent: offset (+x, +z) from the body at angle 0.
    const offset: Vec3 = [2, 0, 1];
    for (let k = 1; k <= 90; k++) {
      const a = (k * Math.PI) / 180;
      const qNow = orbitFrame([Math.cos(a), Math.sin(a), 0], normal)!;
      r = frameStep(r, qPrev, qNow);
      qPrev = qNow;
    }
    // A quarter orbit later the offset has turned a quarter turn about the normal, like the radial direction.
    close(rotateVec(r, offset), [0, 2, 1]);
  });
});

describe('parent blend (locked camera at extreme warp)', () => {
  const DEG = Math.PI / 180;

  it('orbitTurn is the angle between two offsets from the parent, folded into [0, π]', () => {
    expect(orbitTurn([1, 0, 0], [Math.cos(0.3), Math.sin(0.3), 0])).toBeCloseTo(0.3, 12);
    expect(orbitTurn([1, 0, 0], [Math.cos(0.3), -Math.sin(0.3), 0])).toBeCloseTo(0.3, 12);
    expect(orbitTurn([2, 0, 0], [-5, 0, 0])).toBeCloseTo(Math.PI, 12);
    // 350° looks like 10°: a fold can only make a turn look smaller, never larger.
    expect(orbitTurn([1, 0, 0], [Math.cos(350 * DEG), Math.sin(350 * DEG), 0])).toBeCloseTo(10 * DEG, 12);
    expect(orbitTurn([1e11, 0, 0], [1e11, 1, 0])).toBeCloseTo(1e-11, 20); // tiny turns at large radii
    expect(orbitTurn([0, 0, 0], [1, 0, 0])).toBe(0);
  });

  it('heldTurn takes a larger measurement at once and lets a smaller one decay with the hold time', () => {
    expect(heldTurn(0.1, 0.5, 0.016)).toBe(0.5);
    expect(heldTurn(0.5, 0.1, PARENT_BLEND_HOLD_S)).toBeCloseTo(0.5 * Math.exp(-1), 12);
    expect(heldTurn(0.5, 0.4, 0.016)).toBeCloseTo(0.5 * Math.exp(-0.016 / PARENT_BLEND_HOLD_S), 12);
    expect(heldTurn(0.5, 0.1, 0)).toBe(0.5);
  });

  it('heldTurn scales the held turn down at once when the simulated time per frame drops (lower warp)', () => {
    expect(heldTurn(Math.PI, 0.01, 0, PARENT_BLEND_HOLD_S, 0.01)).toBeCloseTo(0.01 * Math.PI, 12);
    expect(heldTurn(0.5, 0.6, 0, PARENT_BLEND_HOLD_S, 0.01)).toBe(0.6);
    // More time per frame never raises the held value: only a measurement does.
    expect(heldTurn(0.5, 0.1, 0, PARENT_BLEND_HOLD_S, 10)).toBe(0.5);
  });

  it('parentBlendTarget is 0 for slow orbits or a close camera, 1 when the orbit is both too fast and in view', () => {
    const [a0, a1] = PARENT_BLEND_ANGLE;
    const [d0, d1] = PARENT_BLEND_DISTANCE;
    const r = 1.5e11;
    expect(a0).toBeCloseTo(20 * DEG, 12);
    expect(a1).toBeCloseTo(30 * DEG, 12);
    // Slow: never, at any distance.
    expect(parentBlendTarget(a0, 100 * r, r)).toBe(0);
    expect(parentBlendTarget(1 * DEG, 100 * r, r)).toBe(0);
    // Close: never, at any speed.
    expect(parentBlendTarget(Math.PI, d0 * r, r)).toBe(0);
    expect(parentBlendTarget(Math.PI, 0.01 * r, r)).toBe(0);
    // Fast and far.
    expect(parentBlendTarget(a1, d1 * r, r)).toBe(1);
    expect(parentBlendTarget(Math.PI, 10 * r, r)).toBe(1);
    // In between: the product of two smoothsteps, monotonic in both.
    const mid = parentBlendTarget((a0 + a1) / 2, ((d0 + d1) / 2) * r, r);
    expect(mid).toBeCloseTo(0.25, 12);
    expect(parentBlendTarget(25 * DEG, 1.5 * r, r)).toBeGreaterThan(parentBlendTarget(22 * DEG, 1.5 * r, r));
    expect(parentBlendTarget(25 * DEG, 1.5 * r, r)).toBeGreaterThan(parentBlendTarget(25 * DEG, 1.2 * r, r));
    // No orbit to see.
    expect(parentBlendTarget(Math.PI, 10 * r, 0)).toBe(0);
    expect(parentBlendTarget(NaN, 10 * r, r)).toBe(0);
  });

  it('parentBlendTarget keeps the locked body on screen: its offset from the centre stays below 0.6 × distance', () => {
    // The landscape half-width at a 45° field of view is ~0.74 × distance.
    for (let x = 0.1; x < 5; x += 0.01) expect(parentBlendTarget(Math.PI, x, 1)).toBeLessThanOrEqual(0.6 * x + 1e-12);
  });

  it('approachBlend low-passes with the time constant, never overshoots, and snaps to exactly 0 or 1', () => {
    expect(approachBlend(0, 1, PARENT_BLEND_TAU_S)).toBeCloseTo(1 - Math.exp(-1), 12);
    expect(approachBlend(1, 0, PARENT_BLEND_TAU_S)).toBeCloseTo(Math.exp(-1), 12);
    expect(approachBlend(0.3, 0.7, 0)).toBe(0.3);
    expect(approachBlend(PARENT_BLEND_SNAP / 2, 0, 0.016)).toBe(0);
    expect(approachBlend(1 - PARENT_BLEND_SNAP / 2, 1, 0.016)).toBe(1);
    // A long stall does not jump past the target.
    expect(approachBlend(0, 1, 100)).toBe(1);
    // A few seconds after the target drops to 0, the blend is exactly 0 again (today's camera).
    let w = 1;
    for (let k = 0; k < 600; k++) w = approachBlend(w, 0, 1 / 60);
    expect(w).toBe(0);
  });

  it('blendCentre slides from the body (exactly, at w = 0) to the parent', () => {
    const body: Vec3 = [1.4e11, 5e10, 1e3];
    const parent: Vec3 = [1e6, -2e6, 0];
    expect(blendCentre(body, parent, 0)).toEqual(body);
    expect(blendCentre(body, parent, 1)).toEqual(parent);
    expectVec(blendCentre(body, parent, 0.25), [0, 1, 2].map((k) => body[k] + 0.25 * (parent[k] - body[k])) as Vec3, 0);
  });

  it('frameStep with a fraction applies only that share of the frame turn (the rotating frame fades out)', () => {
    const normal: Vec3 = [0, 0, 1];
    const q0 = orbitFrame([1, 0, 0], normal)!;
    const q1 = orbitFrame([Math.cos(0.4), Math.sin(0.4), 0], normal)!;
    const id: Quat = [0, 0, 0, 1];
    expectSameRotation(frameStep(id, q0, q1, 1), frameStep(id, q0, q1));
    expectSameRotation(frameStep(id, q0, q1, 0), id);
    expectSameRotation(frameStep(id, q0, q1, 0.25), quatFromAxisAngle([0, 0, 1], 0.1));
  });
});
