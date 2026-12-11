import { describe, expect, it, vi } from 'vitest';
import { CameraController, type CameraWorld } from './CameraController';
import { LANDED_ALTITUDE, cameraBasis, type Quat, type Vec3 } from './cameraModes';

type Handler = (e: unknown) => void;

/** A stand-in element (and window for keys) that records listeners, so events can be fired without a DOM. */
function setup(captureFails: (id: number) => boolean = () => false) {
  const handlers = new Map<string, Handler>();
  const keyHandlers = new Map<string, Handler>();
  const captured = new Set<number>();
  const el = {
    addEventListener: (type: string, fn: Handler) => handlers.set(type, fn),
    removeEventListener: (type: string) => handlers.delete(type),
    setPointerCapture: (id: number) => {
      // Like the DOM's NotFoundError for a pointer that is no longer active.
      if (captureFails(id)) throw new Error('NotFoundError');
      captured.add(id);
    },
    releasePointerCapture: (id: number) => captured.delete(id),
    hasPointerCapture: (id: number) => captured.has(id),
  };
  const keyTarget = {
    addEventListener: (type: string, fn: Handler) => keyHandlers.set(type, fn),
    removeEventListener: (type: string) => keyHandlers.delete(type),
  };
  const onClick = vi.fn();
  const onDoubleClick = vi.fn();
  const onZoom = vi.fn();
  const onModeChange = vi.fn();
  const c = new CameraController(el as unknown as HTMLElement, {
    onClick, onDoubleClick, onZoom, onModeChange,
    keyTarget: keyTarget as unknown as Window,
    viewport: () => ({ fovY: Math.PI / 2, heightPx: 2 }), // 1 px = 1 world unit at distance 1
  });
  c.distance = 1000;
  c.minDistance = 1;
  c.maxDistance = 1e6;
  let t = 0;
  const fire = (type: string, pointerId: number, x: number, y = 0, button = 0, pointerType?: string) =>
    handlers.get(type)?.({ pointerId, clientX: x, clientY: y, button, pointerType, timeStamp: (t += 1000), preventDefault: () => {} });
  const tap = (x: number, y: number, timeStamp: number) => {
    handlers.get('pointerdown')?.({ pointerId: 9, clientX: x, clientY: y, button: 0, timeStamp, preventDefault: () => {} });
    handlers.get('pointerup')?.({ pointerId: 9, clientX: x, clientY: y, button: 0, timeStamp, preventDefault: () => {} });
  };
  const wheel = (deltaY: number) => handlers.get('wheel')?.({ deltaY, preventDefault: () => {} });
  const key = (type: 'keydown' | 'keyup', k: string, mods: Record<string, unknown> = {}) =>
    keyHandlers.get(type)?.({ key: k, code: /^[a-z]$/.test(k) ? `Key${k.toUpperCase()}` : k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: () => {}, ...mods });
  const blur = () => keyHandlers.get('blur')?.({});
  return { c, fire, tap, onClick, onDoubleClick, onZoom, onModeChange, wheel, key, blur };
}

/** One body (id 1) at `pos`, radius `radius`, its pole along z and prime meridian along x. */
function world(pos: Vec3 = [1e11, 2e10, -3e9], radius = 10): CameraWorld {
  return {
    position: (id) => (id === 1 ? pos : null),
    radius: (id) => (id === 1 ? radius : null),
    axes: (id) => (id === 1 ? { pole: [0, 0, 1], primeMeridian: [1, 0, 0] } : null),
    nearestBody: (p) => ({
      center: pos, radius, distance: Math.max(0, Math.hypot(p[0] - pos[0], p[1] - pos[1], p[2] - pos[2]) - radius),
    }),
  };
}

/** The camera's world position and orientation after the last update. */
function pose(c: CameraController, camera = fakeCamera()): { world: Vec3; q: Quat } {
  c.applyTo(camera as never);
  const o = c.origin;
  return {
    world: [o[0] + camera.position.x, o[1] + camera.position.y, o[2] + camera.position.z],
    q: [camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w],
  };
}

function fakeCamera() {
  const position = { x: 0, y: 0, z: 0, set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; } };
  const quaternion = {
    x: 0, y: 0, z: 0, w: 1,
    set(x: number, y: number, z: number, w: number) { this.x = x; this.y = y; this.z = z; this.w = w; },
  };
  return { position, quaternion };
}

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('CameraController pointers', () => {
  it('with pointer gestures off (placing a body), neither rotates nor clicks, but the wheel still zooms', () => {
    const { c, fire, onClick, onZoom, wheel } = setup();
    c.pointerGestures = false;
    const az = c.azimuth;
    fire('pointerdown', 1, 10);
    fire('pointermove', 1, 80);
    fire('pointerup', 1, 80);
    fire('pointerdown', 1, 10);
    fire('pointerup', 1, 10);
    expect(c.azimuth).toBe(az);
    expect(onClick).not.toHaveBeenCalled();
    wheel(100);
    expect(onZoom).toHaveBeenCalledTimes(1);
    expect(c.distance).toBeGreaterThan(1000);
    // Back on: a tap is a click again.
    c.pointerGestures = true;
    fire('pointerdown', 1, 10);
    fire('pointerup', 1, 10);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('turning pointer gestures off mid-drag ends the drag', () => {
    const { c, fire, onClick } = setup();
    fire('pointerdown', 1, 10);
    c.pointerGestures = false;
    const az = c.azimuth;
    fire('pointermove', 1, 80);
    fire('pointerup', 1, 80);
    expect(c.azimuth).toBe(az);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('a tap is a click; a drag rotates and is not', () => {
    const { c, fire, onClick } = setup();
    fire('pointerdown', 1, 10);
    fire('pointerup', 1, 11);
    expect(onClick).toHaveBeenCalledTimes(1);
    const az = c.azimuth;
    fire('pointerdown', 1, 10);
    fire('pointermove', 1, 60);
    fire('pointerup', 1, 60);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(c.azimuth).not.toBe(az);
  });

  it('a right drag orbits too, and a right click is not a click', () => {
    const { c, fire, onClick } = setup();
    const az = c.azimuth;
    fire('pointerdown', 1, 10, 0, 2);
    fire('pointermove', 1, 60, 0, 2);
    fire('pointerup', 1, 60, 0, 2);
    expect(c.azimuth).not.toBe(az);
    fire('pointerdown', 1, 10, 0, 2);
    fire('pointerup', 1, 10, 0, 2);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('two quick taps on one spot: a click, then a double click', () => {
    const { tap, onClick, onDoubleClick } = setup();
    tap(50, 50, 1000);
    tap(52, 51, 1250);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
    // A third tap starts over: a click.
    tap(52, 51, 1400);
    expect(onClick).toHaveBeenCalledTimes(2);
    // Too slow, or too far apart: two clicks.
    tap(10, 10, 5000);
    tap(10, 10, 5600);
    tap(100, 10, 5700);
    expect(onClick).toHaveBeenCalledTimes(5);
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
  });

  it('two pointers pinch: doubling the spread halves the distance, without rotating', () => {
    const { c, fire, onZoom } = setup();
    const az = c.azimuth;
    fire('pointerdown', 1, 100);
    fire('pointerdown', 2, 200);
    fire('pointermove', 2, 300); // spread 100 → 200
    expect(c.distance).toBe(500);
    expect(onZoom).toHaveBeenCalled();
    expect(c.azimuth).toBe(az);
  });

  it('two fingers dragged together turn the view (a pinch does not); a pinch can be steered', () => {
    const { c, fire } = setup();
    const az = c.azimuth;
    fire('pointerdown', 1, 100, 100);
    fire('pointerdown', 2, 200, 100);
    // Both fingers 40 px right, one after the other (as touch events arrive): one 40 px orbit, no zoom.
    fire('pointermove', 1, 140, 100);
    fire('pointermove', 2, 240, 100);
    expect(c.distance).toBe(1000);
    expect(c.azimuth).toBeCloseTo(az - 40 * 0.005, 12);
    // Spreading apart: the fingers share no motion, so it zooms without turning.
    fire('pointermove', 1, 130, 100);
    fire('pointermove', 2, 260, 100);
    expect(c.azimuth).toBeCloseTo(az - 40 * 0.005, 12);
    expect(c.distance).toBeLessThan(1000);
  });

  it('a touch tap that wobbles a few px is still a tap; a mouse press is a drag', () => {
    const { fire, onClick } = setup();
    const touch = (type: string, x: number, pointerType: string) =>
      fire(type, 1, x, 0, 0, pointerType);
    touch('pointerdown', 10, 'touch');
    touch('pointermove', 17, 'touch');
    touch('pointerup', 17, 'touch');
    expect(onClick).toHaveBeenCalledTimes(1);
    touch('pointerdown', 10, 'mouse');
    touch('pointermove', 17, 'mouse');
    touch('pointerup', 17, 'mouse');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('lifting one finger of a pinch hands rotation to the other, and no click follows', () => {
    const { c, fire, onClick } = setup();
    fire('pointerdown', 1, 100);
    fire('pointerdown', 2, 200);
    fire('pointerup', 2, 200);
    const az = c.azimuth;
    fire('pointermove', 1, 150);
    expect(c.azimuth).not.toBe(az);
    fire('pointerup', 1, 150);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('ignores a third pointer, and a cancelled pointer ends its part of the gesture', () => {
    const { c, fire, onClick } = setup();
    fire('pointerdown', 1, 100);
    fire('pointerdown', 2, 200);
    fire('pointerdown', 3, 900);
    fire('pointermove', 3, 2000);
    expect(c.distance).toBe(1000);
    fire('pointercancel', 2, 200);
    fire('pointercancel', 1, 100);
    fire('pointerdown', 4, 50);
    fire('pointerup', 4, 50);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('a pinch that starts with both fingers on one spot re-bases once they move apart', () => {
    const { c, fire } = setup();
    fire('pointerdown', 1, 100);
    fire('pointerdown', 2, 100); // spread 0
    fire('pointermove', 2, 150); // spread 50: the new start, no zoom yet
    expect(c.distance).toBe(1000);
    fire('pointermove', 2, 200); // spread 100: doubled
    expect(c.distance).toBe(500);
  });

  it('skips a pointer whose capture fails', () => {
    const { c, fire, onClick } = setup((id) => id === 2);
    fire('pointerdown', 1, 100);
    fire('pointerdown', 2, 200); // not tracked: no pinch
    fire('pointermove', 2, 400);
    expect(c.distance).toBe(1000);
    fire('pointerup', 1, 100);
    expect(onClick).toHaveBeenCalledTimes(1); // still a plain tap
    expect(() => fire('pointerdown', 2, 10)).not.toThrow();
  });
});

describe('CameraController modes', () => {
  it('W unlocks into free mode without moving the camera, then flies forward', () => {
    const { c, key, onModeChange } = setup();
    const w = world();
    c.jumpTo(1, 1000);
    c.update(0, w);
    const before = pose(c);
    key('keydown', 'w');
    c.update(0, w); // no time passed: the unlock alone must not move anything
    expect(c.mode).toBe('free');
    expect(onModeChange).toHaveBeenCalledWith('free');
    const after = pose(c);
    expect(dist(after.world, before.world)).toBe(0);
    for (let k = 0; k < 4; k++) expect(after.q[k]).toBeCloseTo(before.q[k], 15);
    // One second of W: about one nearest-surface distance (990 m) forward, towards the body.
    for (let i = 1; i <= 60; i++) c.update((i * 1000) / 60, w);
    const flown = pose(c).world;
    expect(dist(flown, w.position(1) as Vec3)).toBeLessThan(1000 - 300);
    // The free origin is the camera itself.
    expect(dist(c.origin, flown)).toBe(0);
  });

  it('ignores movement keys with Ctrl or Meta held, and forgets held keys on blur', () => {
    const { c, key, blur } = setup();
    const w = world();
    c.jumpTo(1, 1000);
    c.update(0, w);
    key('keydown', 'w', { ctrlKey: true });
    c.update(16, w);
    expect(c.mode).toBe('locked');
    key('keydown', 'w');
    blur();
    c.update(32, w);
    expect(c.mode).toBe('locked');
  });

  it('the free camera moves along with its anchor body', () => {
    const { c, key } = setup();
    let pos: Vec3 = [0, 0, 0];
    const w: CameraWorld = { ...world(), position: (id) => (id === 1 ? pos : null) };
    c.jumpTo(1, 1000);
    c.update(0, w);
    key('keydown', 'q'); // roll: does not unlock
    c.update(0, w);
    expect(c.mode).toBe('locked');
    key('keyup', 'q');
    key('keydown', 'd');
    c.update(0, w);
    key('keyup', 'd');
    const a = pose(c).world;
    pos = [5e9, 0, 0];
    c.update(0, w);
    const b = pose(c).world;
    expect(b[0] - a[0]).toBe(5e9);
  });

  it('a middle drag pans and unlocks; the wheel then dollies along the view', () => {
    const { c, fire, wheel } = setup();
    const w = world([0, 0, 0], 10);
    c.jumpTo(1, 1000);
    c.update(0, w);
    const before = pose(c);
    fire('pointerdown', 1, 100, 100, 1);
    fire('pointermove', 1, 110, 100, 1);
    expect(c.mode).toBe('free');
    c.update(0, w);
    const after = pose(c);
    // 10 px at 1000 m with 1 px = 1 m per metre of distance: the camera moved 10 km to its left.
    const { right } = cameraBasis(before.q);
    const moved: Vec3 = [0, 1, 2].map((k) => after.world[k] - before.world[k]) as Vec3;
    expect(moved[0] * right[0] + moved[1] * right[1] + moved[2] * right[2]).toBeCloseTo(-10 * 1000, 6);
    fire('pointerup', 1, 110, 100, 1);
    const d0 = c.distance;
    wheel(-100);
    expect(c.distance).toBe(d0); // no locked zoom in free mode
    for (let i = 1; i <= 120; i++) c.update((i * 1000) / 60, w);
    const { forward } = cameraBasis(after.q);
    const dolly: Vec3 = [0, 1, 2].map((k) => pose(c).world[k] - after.world[k]) as Vec3;
    expect(dolly[0] * forward[0] + dolly[1] * forward[1] + dolly[2] * forward[2]).toBeGreaterThan(0);
  });

  it('locking on from free mode starts at the exact camera pose', () => {
    const { c, key } = setup();
    const w = world();
    c.jumpTo(1, 1000);
    c.update(0, w);
    key('keydown', 'a');
    for (let i = 1; i <= 30; i++) c.update((i * 1000) / 60, w);
    key('keyup', 'a');
    const before = pose(c);
    c.lockOn(1, 80);
    expect(c.mode).toBe('locked');
    c.update(500, w); // the flight starts at the last update's time
    const start = pose(c);
    expect(dist(start.world, before.world)).toBeLessThan(1e-3);
    c.update(500 + 2000, w);
    expect(dist(pose(c).world, w.position(1) as Vec3)).toBeCloseTo(80, 6);
  });

  it('C lands on the body at 1.002 R looking at the horizon, and C again returns to the view before', () => {
    const { c } = setup();
    const R = 6.4e6;
    const w = world([1e11, 0, 0], R);
    c.jumpTo(1, 8 * R);
    c.update(0, w);
    const before = pose(c);
    expect(c.toggleLanding(1)).toBe(true);
    expect(c.mode).toBe('landed');
    c.update(0, w);
    expect(dist(pose(c).world, before.world)).toBeLessThan(1e-3); // the transition starts where the camera is
    c.update(5000, w);
    const landed = pose(c);
    const body = w.position(1) as Vec3;
    expect(dist(landed.world, body)).toBeCloseTo(LANDED_ALTITUDE * R, 3);
    const normal = [0, 1, 2].map((k) => (landed.world[k] - body[k]) / (LANDED_ALTITUDE * R)) as Vec3;
    const { forward } = cameraBasis(landed.q);
    expect(forward[0] * normal[0] + forward[1] * normal[1] + forward[2] * normal[2]).toBeCloseTo(0, 9);
    c.toggleLanding(1);
    expect(c.mode).toBe('locked');
    c.update(10000, w);
    expect(dist(pose(c).world, before.world)).toBeLessThan(1e-3);
  });

  it('Esc-style return: from free mode back to the last locked body', () => {
    const { c, key } = setup();
    const w = world();
    c.jumpTo(1, 1000);
    c.update(0, w);
    key('keydown', 's');
    c.update(100, w);
    key('keyup', 's');
    expect(c.returnToLocked(() => 80)).toBe(true);
    expect(c.mode).toBe('locked');
    expect(c.returnToLocked(() => 80)).toBe(false);
  });
});

describe('CameraController review fixes', () => {
  const R = 6.371e6;

  it('holding Shift+W at 60 fps from 1e7 m above a surface never goes below the landed altitude', () => {
    const { c, key } = setup();
    const body: Vec3 = [1e11, 0, 0];
    const w = world(body, R);
    c.maxDistance = 1e15;
    c.jumpTo(1, R + 1e7);
    c.update(0, w);
    key('keydown', 'w', { shiftKey: true });
    let lowest = Infinity;
    for (let i = 1; i <= 60 * 20; i++) {
      c.update((i * 1000) / 60, w);
      lowest = Math.min(lowest, dist(pose(c).world, body));
    }
    expect(c.mode).toBe('free');
    expect(lowest).toBeGreaterThanOrEqual(LANDED_ALTITUDE * R * (1 - 1e-12));
    // It did get close: within 1 km of the floor after 20 s.
    expect(dist(pose(c).world, body)).toBeLessThan(LANDED_ALTITUDE * R + 1e3);
  });

  it('a burst of wheel events in free mode cannot dolly through the nearest surface', () => {
    const { c, key, wheel } = setup();
    const body: Vec3 = [0, 0, 0];
    const w = world(body, R);
    c.maxDistance = 1e15;
    c.jumpTo(1, R + 1e7);
    c.update(0, w);
    key('keydown', 's');
    c.update(0, w); // unlock into free mode without moving
    key('keyup', 's');
    const start = dist(pose(c).world, body);
    for (let k = 0; k < 50; k++) wheel(-500); // many fast notches between two frames
    let lowest = Infinity;
    for (let i = 1; i <= 120; i++) {
      c.update((i * 1000) / 60, w);
      lowest = Math.min(lowest, dist(pose(c).world, body));
    }
    expect(lowest).toBeGreaterThan(R);
    expect(lowest).toBeLessThan(start); // it did move in
  });

  it('reanchor: a free camera anchored on an absorbed body stays put and follows the survivor', () => {
    const { c, key } = setup();
    let a: Vec3 | null = [0, 0, 0];
    let b: Vec3 = [1e9, 0, 0];
    const w: CameraWorld = {
      position: (id) => (id === 1 ? a : id === 2 ? b : null),
      radius: () => 10,
      axes: () => ({ pole: [0, 0, 1], primeMeridian: [1, 0, 0] }),
      nearestBody: () => null,
    };
    c.jumpTo(1, 1000);
    c.update(0, w);
    key('keydown', 'd');
    c.update(0, w);
    key('keyup', 'd');
    const before = pose(c).world;
    c.reanchor(1, 2);
    a = null;
    c.update(0, w);
    expect(dist(pose(c).world, before)).toBeLessThan(1e-6);
    b = [2e9, 0, 0];
    c.update(0, w);
    expect(pose(c).world[0] - before[0]).toBeCloseTo(1e9, 3);
  });

  it('reanchor: a camera landed on an absorbed body takes off into free mode at its pose, on the survivor', () => {
    const { c } = setup();
    let a: Vec3 | null = [0, 0, 0];
    const b: Vec3 = [1e9, 0, 0];
    const w: CameraWorld = {
      position: (id) => (id === 1 ? a : id === 2 ? b : null),
      radius: () => R,
      axes: () => ({ pole: [0, 0, 1], primeMeridian: [1, 0, 0] }),
      nearestBody: () => null,
    };
    c.jumpTo(1, 8 * R);
    c.update(0, w);
    c.toggleLanding(1);
    c.update(5000, w);
    const before = pose(c);
    c.reanchor(1, 2);
    expect(c.mode).toBe('free');
    a = null;
    c.update(5000, w);
    const after = pose(c);
    expect(dist(after.world, before.world)).toBeLessThan(1e-6);
    for (let k = 0; k < 4; k++) expect(after.q[k]).toBeCloseTo(before.q[k], 12);
  });

  it('locking on a body that is not in the frames yet waits for it without moving the camera', () => {
    const { c, key } = setup();
    let other: Vec3 | null = null;
    const base = world([0, 0, 0], 10);
    const w: CameraWorld = { ...base, position: (id) => (id === 2 ? other : base.position(id)) };
    c.jumpTo(1, 1000);
    c.update(0, w);
    key('keydown', 'd');
    c.update(0, w);
    key('keyup', 'd');
    const before = pose(c).world;
    c.lockOn(2, 50);
    c.update(16, w);
    expect(c.mode).toBe('free');
    expect(dist(pose(c).world, before)).toBeLessThan(1e-6);
    other = [5e5, 0, 0];
    c.update(32, w);
    expect(c.mode).toBe('locked');
    expect(dist(pose(c).world, before)).toBeLessThan(1e-3); // the flight starts where the camera is
    c.update(32 + 2000, w);
    expect(dist(pose(c).world, other)).toBeCloseTo(50, 6);
  });

  it('a drag between two clicks breaks the double click', () => {
    const { fire, tap, onClick, onDoubleClick } = setup();
    tap(10, 10, 0);
    fire('pointerdown', 1, 10, 10);
    fire('pointermove', 1, 60, 10);
    fire('pointerup', 1, 10, 10);
    tap(10, 10, 100);
    expect(onDoubleClick).not.toHaveBeenCalled();
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('movement keys follow the physical key (code), and Meta forgets held keys', () => {
    const { c, key } = setup();
    const w = world();
    c.jumpTo(1, 1000);
    c.update(0, w);
    // AZERTY: the key printed Z sits where W is; it reports key 'z' and code 'KeyW'.
    key('keydown', 'z', { code: 'KeyW' });
    key('keydown', 'Meta', { code: 'MetaLeft', metaKey: true });
    c.update(16, w);
    expect(c.mode).toBe('locked');
    key('keydown', 'z', { code: 'KeyW' });
    c.update(32, w);
    expect(c.mode).toBe('free');
  });

  it('the wheel does nothing when landed (and reports no zoom)', () => {
    const { c, wheel, onZoom } = setup();
    const w = world([0, 0, 0], R);
    c.jumpTo(1, 8 * R);
    c.update(0, w);
    c.toggleLanding(1);
    wheel(-100);
    expect(onZoom).not.toHaveBeenCalled();
  });
});

describe('CameraController rotating frame (K)', () => {
  /** Body 1 on a circle of radius 1e11 around body 2 at the origin, at angle `a()` (counter-clockwise). */
  function orbiting(a: () => number): CameraWorld {
    const at = (): Vec3 => [1e11 * Math.cos(a()), 1e11 * Math.sin(a()), 0];
    return {
      position: (id) => (id === 1 ? at() : id === 2 ? [0, 0, 0] : null),
      radius: () => 1,
      axes: () => ({ pole: [0, 0, 1], primeMeridian: [1, 0, 0] }),
      nearestBody: (p) => ({ center: at(), radius: 1, distance: dist(p, at()) - 1 }),
      parent: (id) => (id === 1 ? 2 : null),
    };
  }
  /** The parent's direction as the camera sees it (camera axes). */
  function parentInView(c: CameraController): Vec3 {
    const p = pose(c);
    const d: Vec3 = [-p.world[0], -p.world[1], -p.world[2]];
    const n = Math.hypot(...d);
    const { right, up, forward } = cameraBasis(p.q);
    const dot = (u: Vec3) => (u[0] * d[0] + u[1] * d[1] + u[2] * d[2]) / n;
    return [dot(right), dot(up), dot(forward)];
  }

  it('keeps the parent fixed on screen while the locked body orbits, and folds the turn in when turned off', () => {
    const { c } = setup();
    const onRotating = vi.fn();
    c.onRotatingChange = onRotating;
    let angle = 0;
    const w = orbiting(() => angle);
    c.jumpTo(1, 1e9);
    c.update(0, w);
    expect(c.setRotating(true)).toBe(true);
    expect(onRotating).toHaveBeenLastCalledWith(true);
    c.update(16, w);
    angle = 0.001;
    c.update(32, w);
    const start = parentInView(c);
    for (let k = 1; k <= 120; k++) {
      angle = 0.001 + (k * Math.PI) / 240; // half an orbit over 2 s
      c.update(32 + 16 * k, w);
    }
    const end = parentInView(c);
    for (let k = 0; k < 3; k++) expect(end[k]).toBeCloseTo(start[k], 6);
    const before = pose(c);
    c.setRotating(false);
    expect(onRotating).toHaveBeenLastCalledWith(false);
    c.update(32 + 16 * 121, w);
    const after = pose(c);
    for (let k = 0; k < 3; k++) expect(after.world[k]).toBeCloseTo(before.world[k], -2); // m, at 1e11 m: no jump
    for (let k = 0; k < 4; k++) expect(Math.abs(after.q[k])).toBeCloseTo(Math.abs(before.q[k]), 6);
  });

  it('is off outside locked mode, and turns off when the camera unlocks', () => {
    const { c, key } = setup();
    const w = orbiting(() => 0);
    c.jumpTo(1, 1e9);
    c.update(0, w);
    c.setRotating(true);
    key('keydown', 'w'); // flying unlocks
    c.update(16, w);
    key('keyup', 'w');
    expect(c.mode).toBe('free');
    expect(c.rotating).toBe(false);
    expect(c.setRotating(true)).toBe(false);
  });
});

describe('CameraController parent blend (extreme warp)', () => {
  const R = 1e11;
  const DEG = Math.PI / 180;
  /** Body 1 (radius 1e6) on a circle of radius R around body 2 at the origin; `state` drives angle and time. */
  function system(state: { angle: number; time: number; parent: boolean }): CameraWorld {
    const at = (): Vec3 => [R * Math.cos(state.angle), R * Math.sin(state.angle), 0];
    return {
      position: (id) => (id === 1 ? at() : id === 2 && state.parent ? [0, 0, 0] : null),
      radius: (id) => (id === 1 ? 1e6 : id === 2 ? 7e8 : null),
      axes: () => ({ pole: [0, 0, 1], primeMeridian: [1, 0, 0] }),
      nearestBody: (p) => ({ center: at(), radius: 1e6, distance: dist(p, at()) - 1e6 }),
      parent: (id) => (id === 1 && state.parent ? 2 : null),
      time: () => state.time,
    };
  }
  /** Runs `frames` updates 16 ms apart; each turns the body by `turn` rad and advances the time by 1 s. */
  function run(c: CameraController, w: CameraWorld, state: { angle: number; time: number }, frames: number,
    turn: number, t0: number, each?: () => void): number {
    let t = t0;
    for (let k = 0; k < frames; k++) {
      state.angle += turn;
      state.time += turn === 0 ? 0 : 1;
      t += 16;
      c.update(t, w);
      each?.();
    }
    return t;
  }

  it('slides the centre to the parent when the orbit is too fast to follow and in view; the lock stays', () => {
    const { c } = setup();
    const state = { angle: 0, time: 0, parent: true };
    const w = system(state);
    c.maxDistance = 1e15;
    c.jumpTo(1, 3 * R);
    c.update(0, w);
    let maxStep = 0;
    let prev = c.parentBlend;
    expect(prev).toBe(0);
    run(c, w, state, 300, 137 * DEG, 0, () => {
      maxStep = Math.max(maxStep, Math.abs(c.parentBlend - prev));
      prev = c.parentBlend;
    });
    expect(c.parentBlend).toBe(1);
    expect(c.lockedId).toBe(1);
    expect(c.mode).toBe('locked');
    expect(Math.hypot(...c.origin)).toBeLessThan(1e-6 * R); // centred on the parent
    expect(c.distance).toBe(3 * R);
    // Never a jump: the weight moves at most dt / τ per frame (the low-pass).
    expect(maxStep).toBeLessThanOrEqual(0.016 / 0.5 + 1e-12);
    // The camera keeps looking at the parent, which stays put on screen while the body circles.
    const p = pose(c);
    expect(dist(p.world, [0, 0, 0])).toBeCloseTo(3 * R, -3);
  });

  it('stays exactly on the body at slow warp, even zoomed far out', () => {
    const { c } = setup();
    const state = { angle: 0, time: 0, parent: true };
    const w = system(state);
    c.jumpTo(1, 10 * R);
    c.update(0, w);
    run(c, w, state, 200, 2 * DEG, 0, () => {
      expect(c.origin).toEqual([R * Math.cos(state.angle), R * Math.sin(state.angle), 0]);
    });
  });

  it('stays exactly on the body at extreme warp when zoomed in close', () => {
    const { c } = setup();
    const state = { angle: 0, time: 0, parent: true };
    const w = system(state);
    c.jumpTo(1, 0.1 * R);
    c.update(0, w);
    run(c, w, state, 200, 137 * DEG, 0, () => {
      expect(c.origin).toEqual([R * Math.cos(state.angle), R * Math.sin(state.angle), 0]);
    });
  });

  it('holds while time stands still, and slides back to the body after the warp drops', () => {
    const { c } = setup();
    const state = { angle: 0, time: 0, parent: true };
    const w = system(state);
    c.jumpTo(1, 3 * R);
    c.update(0, w);
    let t = run(c, w, state, 300, 137 * DEG, 0);
    t = run(c, w, state, 200, 0, t); // paused
    expect(Math.hypot(...c.origin)).toBeLessThan(1e-6 * R);
    run(c, w, state, 600, 1 * DEG, t);
    expect(c.origin).toEqual([R * Math.cos(state.angle), R * Math.sin(state.angle), 0]);
  });

  it('does not slide when zooming out right after the warp drops (the held turn follows the warp)', () => {
    const { c } = setup();
    const state = { angle: 0, time: 0, parent: true };
    const w = system(state);
    c.jumpTo(1, 0.1 * R); // close: no blend, but the fast turn is measured and held
    c.update(0, w);
    let t = run(c, w, state, 100, 137 * DEG, 0);
    expect(c.parentBlend).toBe(0);
    c.distance = 3 * R;
    // 100 times less simulated time per frame.
    for (let k = 0; k < 300; k++) {
      state.angle += 1.37 * DEG;
      state.time += 0.01;
      t += 16;
      c.update(t, w);
      expect(c.parentBlend).toBe(0);
    }
  });

  it('slides back without a jump when the parent disappears', () => {
    const { c } = setup();
    const state = { angle: 0, time: 0, parent: true };
    const w = system(state);
    c.jumpTo(1, 3 * R);
    c.update(0, w);
    let t = run(c, w, state, 300, 137 * DEG, 0);
    state.parent = false;
    const before = [...c.origin] as Vec3;
    t += 16;
    c.update(t, w); // the body stands still this frame
    expect(dist(c.origin, before)).toBeLessThan(0.05 * R);
    run(c, w, state, 600, 137 * DEG, t);
    expect(c.origin).toEqual([R * Math.cos(state.angle), R * Math.sin(state.angle), 0]);
  });

  it('unlocking keeps the exact pose while the centre is on the parent; zoom limits are unchanged', () => {
    const { c, key, wheel } = setup();
    const state = { angle: 0, time: 0, parent: true };
    const w = system(state);
    c.maxDistance = 1e15;
    c.jumpTo(1, 3 * R);
    c.update(0, w);
    const t = run(c, w, state, 300, 137 * DEG, 0);
    const before = pose(c);
    key('keydown', 'q'); // roll only: stays locked
    key('keyup', 'q');
    key('keydown', 'w'); // flying unlocks, from the current pose
    c.update(t, w); // dt = 0: no motion this update
    key('keyup', 'w');
    expect(c.mode).toBe('free');
    const after = pose(c);
    expect(dist(after.world, before.world)).toBeLessThan(1);
    // Locked zoom still stops at minDistance from the locked body.
    c.jumpTo(1, 2e6);
    c.minDistance = 1.5e6;
    for (let k = 0; k < 50; k++) wheel(-500);
    expect(c.distance).toBe(1.5e6);
  });

  it('fades the rotating frame out: with the centre on the parent the view no longer co-rotates', () => {
    const { c } = setup();
    const state = { angle: 0, time: 0, parent: true };
    const w = system(state);
    c.jumpTo(1, 3 * R);
    c.update(0, w);
    c.setRotating(true);
    // 45°/frame: the rotating frame can still measure it, but it is too fast to follow.
    const t = run(c, w, state, 300, 45 * DEG, 0);
    const q0 = pose(c).q;
    run(c, w, state, 20, 45 * DEG, t);
    const q1 = pose(c).q;
    for (let k = 0; k < 4; k++) expect(q1[k]).toBeCloseTo(q0[k], 9);
    expect(Math.hypot(...c.origin)).toBeLessThan(1e-6 * R);
    expect(c.rotating).toBe(true);
  });
});
