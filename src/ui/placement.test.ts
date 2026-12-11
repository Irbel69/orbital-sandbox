import { describe, expect, it } from 'vitest';
import { TEMPLATES, type TemplateId } from '../scenarios/templates';
import {
  DRAG_DEAD_ZONE_PX, IDLE, TOUCH_DRAG_DEAD_ZONE_PX, dragDeadZonePx, PX_PER_CIRCULAR, aimVelocity, comovingPath, defaultPlacementOffset, dragVelocity, forecastLabel, isClickAim,
  placementStep, rayPlaneZ, templateForHotkey, type AimFrame, type Placement, type PlacementEvent,
} from './placement';

const run = (events: PlacementEvent[], from: Placement = IDLE) => {
  let state = from;
  const commits = [];
  for (const ev of events) {
    const r = placementStep(state, ev);
    state = r.state;
    if (r.commit) commits.push(r.commit);
  }
  return { state, commits };
};

const frame: AimFrame = { baseVelocity: [1000, 2000, 0], circularSpeed: 3000 };
const start: PlacementEvent = { type: 'start', template: 'moon', refId: 4 };

describe('placementStep', () => {
  it('idle → placing on start; the ghost follows the pointer on the plane', () => {
    const { state } = run([start, { type: 'move', point: [5, 6, 0], screen: [0, 0] }]);
    expect(state).toEqual({ mode: 'placing', template: 'moon', refId: 4, ghost: [5, 6, 0], missed: false });
    // Off the plane (null): the ghost is hidden, and the miss is recorded so the hint can say why.
    expect(run([{ type: 'move', point: null, screen: [0, 0] }], state).state).toMatchObject({ ghost: null, missed: true });
  });

  it('a pointer that leaves the scene hides the ghost without counting as a miss', () => {
    const { state } = run([start, { type: 'move', point: null, screen: [0, 0] }, { type: 'leave' }]);
    expect(state).toMatchObject({ mode: 'placing', ghost: null, missed: false });
    // While aiming, leaving keeps the aim (the pointer is captured; the drag ends on release).
    const aiming = run([start, { type: 'down', point: [0, 0, 0], screen: [0, 0] }]).state;
    expect(run([{ type: 'leave' }], aiming).state).toBe(aiming);
  });

  it('a hit after a miss clears the miss', () => {
    const { state } = run([start, { type: 'move', point: null, screen: [0, 0] }, { type: 'move', point: [1, 1, 0], screen: [0, 0] }]);
    expect(state).toMatchObject({ ghost: [1, 1, 0], missed: false });
  });

  it('pointer down fixes the position and aims; moves set the drag; release commits', () => {
    const { state: aiming } = run([start, { type: 'down', point: [10, 0, 0], screen: [300, 200] }]);
    expect(aiming).toEqual({
      mode: 'aiming', template: 'moon', refId: 4, position: [10, 0, 0], screen: [300, 200], drag: [0, 0, 0], dragPx: 0,
      frame: null, released: false,
    });
    const { state, commits } = run([
      { type: 'frame', frame },
      { type: 'move', point: [10, 200, 0], screen: [300, 100] },
      { type: 'up' },
    ], aiming);
    expect(state).toEqual(IDLE);
    // 100 px on the screen: the circular speed, along the drag on the plane (+y), plus the base velocity.
    expect(commits).toEqual([{ template: 'moon', refId: 4, position: [10, 0, 0], velocity: [1000, 5000, 0] }]);
  });

  it('a move off the plane while aiming keeps the last drag', () => {
    const { state } = run([
      start, { type: 'down', point: [0, 0, 0], screen: [0, 0] }, { type: 'move', point: [3, 4, 0], screen: [0, 10] },
      { type: 'move', point: null, screen: [0, 60] },
    ]);
    // The direction stays; the screen length still counts.
    expect(state).toMatchObject({ mode: 'aiming', drag: [3, 4, 0], dragPx: 60 });
  });

  it('a down off the plane does not start aiming, and is a miss', () => {
    const { state } = run([start, { type: 'down', point: null, screen: [0, 0] }]);
    expect(state).toMatchObject({ mode: 'placing', missed: true });
  });

  it('a quick flick (released before the circular speed is known) waits for it, then commits the drag', () => {
    const { state, commits } = run([
      start, { type: 'down', point: [1, 2, 0], screen: [0, 0] }, { type: 'move', point: [1, 102, 0], screen: [0, -100] },
      { type: 'up' },
    ]);
    expect(commits).toEqual([]);
    expect(state).toMatchObject({ mode: 'aiming', released: true, drag: [0, 100, 0] });
    // Moves after the release do not change the throw.
    const moved = run([{ type: 'move', point: [500, 500, 0], screen: [0, 0] }], state).state;
    expect(moved).toBe(state);
    expect(run([{ type: 'frame', frame }], state)).toEqual({
      state: IDLE, commits: [{ template: 'moon', refId: 4, position: [1, 2, 0], velocity: [1000, 5000, 0] }],
    });
  });

  it('a held release that times out without an answer commits a circular orbit', () => {
    const held = run([
      start, { type: 'down', point: [1, 2, 0], screen: [0, 0] }, { type: 'move', point: [1, 9, 0], screen: [0, -30] },
      { type: 'up' },
    ]).state;
    expect(held).toMatchObject({ mode: 'aiming', released: true });
    expect(run([{ type: 'timeout' }], held)).toEqual({
      state: IDLE, commits: [{ template: 'moon', refId: 4, position: [1, 2, 0], velocity: 'circular' }],
    });
    // A timeout while still dragging, or after the commit, does nothing.
    const aiming = run([start, { type: 'down', point: [1, 2, 0], screen: [0, 0] }]).state;
    expect(placementStep(aiming, { type: 'timeout' }).state).toBe(aiming);
    expect(placementStep(IDLE, { type: 'timeout' }).state).toBe(IDLE);
  });

  it('a plain click (no drag) commits a circular orbit at once, without waiting for the frame', () => {
    expect(run([start, { type: 'down', point: [1, 2, 0], screen: [50, 50] }, { type: 'up' }])).toEqual({
      state: IDLE, commits: [{ template: 'moon', refId: 4, position: [1, 2, 0], velocity: 'circular' }],
    });
    // A jitter inside the dead zone is still a click, even with the frame known.
    const jitter = run([
      start, { type: 'down', point: [1, 2, 0], screen: [50, 50] }, { type: 'frame', frame },
      { type: 'move', point: [1, 3, 0], screen: [50 + DRAG_DEAD_ZONE_PX - 1, 50] }, { type: 'up' },
    ]);
    expect(jitter.commits).toEqual([{ template: 'moon', refId: 4, position: [1, 2, 0], velocity: 'circular' }]);
    // Dragged out and back to the start: a click again.
    const back = run([
      start, { type: 'down', point: [1, 2, 0], screen: [50, 50] }, { type: 'frame', frame },
      { type: 'move', point: [1, 40, 0], screen: [50, 0] }, { type: 'move', point: [1, 2, 0], screen: [50, 50] }, { type: 'up' },
    ]);
    expect(back.commits[0].velocity).toBe('circular');
  });

  it('a finger gets a wider dead zone: a 10 px wobble is still a tap, a mouse would throw', () => {
    expect(dragDeadZonePx('touch')).toBe(TOUCH_DRAG_DEAD_ZONE_PX);
    expect(dragDeadZonePx('mouse')).toBe(DRAG_DEAD_ZONE_PX);
    expect(dragDeadZonePx(undefined)).toBe(DRAG_DEAD_ZONE_PX);
    const wobble = (deadZonePx?: number) => run([
      start, { type: 'down', point: [1, 2, 0], screen: [50, 50], deadZonePx }, { type: 'frame', frame },
      { type: 'move', point: [1, 3, 0], screen: [60, 50] }, { type: 'up' },
    ]).commits[0].velocity;
    expect(wobble(TOUCH_DRAG_DEAD_ZONE_PX)).toBe('circular');
    expect(wobble(DRAG_DEAD_ZONE_PX)).not.toBe('circular');
  });

  it('C commits a circular orbit at the ghost or at the aimed position', () => {
    const placing = run([start, { type: 'move', point: [7, 8, 0], screen: [0, 0] }]).state;
    expect(run([{ type: 'circular' }], placing)).toEqual({
      state: IDLE, commits: [{ template: 'moon', refId: 4, position: [7, 8, 0], velocity: 'circular' }],
    });
    const aiming = run([{ type: 'down', point: [9, 9, 0], screen: [0, 0] }, { type: 'frame', frame }], placing).state;
    expect(run([{ type: 'circular' }], aiming).commits).toEqual([
      { template: 'moon', refId: 4, position: [9, 9, 0], velocity: 'circular' },
    ]);
  });

  it('C without a ghost does nothing', () => {
    const placing = run([start]).state;
    expect(run([{ type: 'circular' }], placing)).toEqual({ state: placing, commits: [] });
  });

  it('C without a ghost uses the default position (keyboard placement)', () => {
    const placing = run([start]).state;
    expect(run([{ type: 'circular', fallback: [0, -30, 0] }], placing)).toEqual({
      state: IDLE, commits: [{ template: 'moon', refId: 4, position: [0, -30, 0], velocity: 'circular' }],
    });
    // A ghost wins over the default.
    const ghosted = run([{ type: 'move', point: [7, 8, 0], screen: [0, 0] }], placing).state;
    expect(run([{ type: 'circular', fallback: [0, -30, 0] }], ghosted).commits[0].position).toEqual([7, 8, 0]);
  });

  it('follows the merge survivor when the reference body is absorbed, starting the aim over', () => {
    const aiming = run([start, { type: 'down', point: [1, 2, 0], screen: [0, 0] }]).state;
    expect(placementStep(aiming, { type: 'refGone', id: 4, survivorId: 9 })).toEqual({
      state: { mode: 'placing', template: 'moon', refId: 9, ghost: null, missed: false }, commit: null,
    });
    // Another body's merge changes nothing.
    expect(placementStep(aiming, { type: 'refGone', id: 3, survivorId: 9 }).state).toBe(aiming);
  });

  it('cancels with a notice when the reference body is deleted', () => {
    const placing = run([start]).state;
    const r = placementStep(placing, { type: 'refGone', id: 4, survivorId: null });
    expect(r.state).toEqual(IDLE);
    expect(r.commit).toBeNull();
    expect(r.notice).toMatch(/gone/);
    expect(placementStep(IDLE, { type: 'refGone', id: 4, survivorId: null })).toEqual({ state: IDLE, commit: null });
  });

  it('Esc cancels at any stage', () => {
    const placing = run([start]).state;
    const aiming = run([{ type: 'down', point: [0, 0, 0], screen: [0, 0] }], placing).state;
    for (const s of [IDLE, placing, aiming]) expect(run([{ type: 'cancel' }], s)).toEqual({ state: IDLE, commits: [] });
  });

  it('start while placing or aiming switches the template and starts over', () => {
    const aiming = run([start, { type: 'down', point: [0, 0, 0], screen: [0, 0] }]).state;
    expect(run([{ type: 'start', template: 'asteroid', refId: 2 }], aiming).state).toEqual({
      mode: 'placing', template: 'asteroid', refId: 2, ghost: null, missed: false,
    });
  });

  it('ignores events that do not apply to the mode', () => {
    for (const ev of [
      { type: 'move', point: [1, 1, 0], screen: [0, 0] }, { type: 'down', point: [1, 1, 0], screen: [0, 0] },
      { type: 'up' }, { type: 'frame', frame }, { type: 'circular' }, { type: 'leave' }, { type: 'timeout' },
    ] as PlacementEvent[]) {
      expect(placementStep(IDLE, ev)).toEqual({ state: IDLE, commit: null });
    }
    const placing = run([start]).state;
    expect(placementStep(placing, { type: 'up' }).state).toBe(placing);
    expect(placementStep(placing, { type: 'frame', frame }).state).toBe(placing);
  });
});

describe('dragVelocity', () => {
  it('makes 100 screen px of drag the circular speed, however long the drag is on the plane', () => {
    expect(PX_PER_CIRCULAR).toBe(100);
    // An oblique view foreshortens the plane: the same 100 px can span any distance on it.
    for (const metres of [1e3, 1e6, 7.23e8]) {
      const v = dragVelocity([0, metres, 0], 100, { baseVelocity: [0, 0, 0], circularSpeed: 7 });
      expect(v[0]).toBe(0);
      expect(v[1]).toBeCloseTo(7, 12);
    }
  });

  it('scales linearly with the screen length, takes the plane direction and adds the base velocity', () => {
    const v = dragVelocity([30e6, 40e6, 0], 50, frame);
    // 50 px → half the circular speed (1500 m/s) along (0.6, 0.8).
    expect(v[0]).toBeCloseTo(1000 + 900, 9);
    expect(v[1]).toBeCloseTo(2000 + 1200, 9);
    expect(v[2]).toBe(0);
    expect(dragVelocity([0, 0, 0], 50, frame)).toEqual([1000, 2000, 0]);
  });

  it('reproduces the reported case: an 80 px drag is 0.8 × circular, not 2.6 ×', () => {
    // Locked on Earth, 680,000 km out, the plane seen obliquely: 80 px spanned 7.5e8 m on the plane.
    const v = dragVelocity([1.99e8, 7.23e8, 0], 80, { baseVelocity: [0, 0, 0], circularSpeed: 766 });
    expect(Math.hypot(...v)).toBeCloseTo(0.8 * 766, 9);
  });

  it('aimVelocity: circular for a click, null for a throw until the frame is known', () => {
    const aiming = run([start, { type: 'down', point: [0, 0, 0], screen: [0, 0] }]).state;
    if (aiming.mode !== 'aiming') throw new Error('not aiming');
    expect(isClickAim(aiming)).toBe(true);
    expect(aimVelocity(aiming)).toBe('circular');
    const thrown = run([{ type: 'move', point: [5, 0, 0], screen: [100, 0] }], aiming).state;
    if (thrown.mode !== 'aiming') throw new Error('not aiming');
    expect(isClickAim(thrown)).toBe(false);
    expect(aimVelocity(thrown)).toBeNull();
    expect(aimVelocity({ ...thrown, frame })).toEqual([4000, 2000, 0]);
    // A drag with no direction on the plane (the pointer never met it) is a click too.
    expect(aimVelocity({ ...aiming, dragPx: 80, frame })).toBe('circular');
  });
});

describe('comovingPath', () => {
  it('subtracts the tracked body point by point', () => {
    const points = new Float64Array([10, 0, 0, 40, 5, 0]);
    const tracked = new Float64Array([0, 0, 0, 30, 0, 0]);
    expect(Array.from(comovingPath(points, tracked)!)).toEqual([10, 0, 0, 10, 5, 0]);
  });

  it('is null without a matching track', () => {
    expect(comovingPath(new Float64Array([1, 2, 3]), new Float64Array(0))).toBeNull();
    expect(comovingPath(new Float64Array([1, 2, 3]), new Float64Array([1, 2, 3, 4, 5, 6]))).toBeNull();
  });
});

describe('forecastLabel', () => {
  const names = new Map([[3, 'Earth'], [10, 'Sun']]);
  const nameOf = (id: number) => names.get(id);
  it('says what the aimed body will do', () => {
    expect(forecastLabel({ centerId: 3, bound: true, impactId: null }, nameOf)).toBe('orbit around Earth');
    expect(forecastLabel({ centerId: 3, bound: false, impactId: null }, nameOf)).toBe('escapes Earth');
    expect(forecastLabel({ centerId: 3, bound: true, impactId: 10 }, nameOf)).toBe('hits Sun');
  });

  it('is null when nothing is known', () => {
    expect(forecastLabel(null, nameOf)).toBeNull();
    expect(forecastLabel({ centerId: null, bound: false, impactId: null }, nameOf)).toBeNull();
    expect(forecastLabel({ centerId: 99, bound: true, impactId: null }, nameOf)).toBe('orbit around the dominant body');
  });
});

describe('defaultPlacementOffset', () => {
  it('puts the body towards the camera, on the plane, at the given distance', () => {
    // Camera up and to the -y side: the offset points to -y on the plane.
    const o = defaultPlacementOffset([0, -3, 4], 10);
    expect(o[0]).toBeCloseTo(0, 12);
    expect(o[1]).toBeCloseTo(-10, 12);
    expect(o[2]).toBe(0);
    const d = defaultPlacementOffset([3, 4, 100], 5);
    expect(d).toEqual([3, 4, 0]);
  });

  it('uses +x when the camera looks straight down', () => {
    expect(defaultPlacementOffset([0, 0, 7], 2)).toEqual([2, 0, 0]);
  });
});

describe('rayPlaneZ', () => {
  it('intersects a ray with the horizontal plane z = planeZ', () => {
    expect(rayPlaneZ([0, 0, 10], [0, 0, -1], 0)).toEqual([0, 0, 0]);
    expect(rayPlaneZ([0, 0, 10], [1, 0, -1], 2)).toEqual([8, 0, 2]);
    // From below, looking up.
    expect(rayPlaneZ([1, 1, -5], [0, 0, 2], 0)).toEqual([1, 1, 0]);
  });

  it('works in float64 at astronomical offsets', () => {
    const p = rayPlaneZ([1.5e11, 3, 1e7], [1e-3, 0, -1], 0);
    expect(p).not.toBeNull();
    expect(p![0]).toBe(1.5e11 + 1e4);
    expect(p![1]).toBe(3);
    expect(p![2]).toBe(0);
  });

  it('returns null for a ray parallel to the plane', () => {
    expect(rayPlaneZ([0, 0, 1], [1, 0, 0], 0)).toBeNull();
    expect(rayPlaneZ([0, 0, 0], [1, 1, 0], 0)).toBeNull();
    // Nearly parallel: the hit would be absurdly far.
    expect(rayPlaneZ([0, 0, 1], [1, 0, -1e-15], 0)).toBeNull();
  });

  it('returns null when the plane is behind the camera', () => {
    expect(rayPlaneZ([0, 0, 10], [0, 0, 1], 0)).toBeNull();
    expect(rayPlaneZ([0, 0, -10], [1, 0, -1], 0)).toBeNull();
  });

  it('returns null beyond maxDistance', () => {
    expect(rayPlaneZ([0, 0, 1], [1, 0, -0.001], 0, 100)).toBeNull();
    expect(rayPlaneZ([0, 0, 1], [1, 0, -0.1], 0, 100)).not.toBeNull();
  });
});

describe('templateForHotkey', () => {
  it('maps 1… to the quick bar’s templates in order, and nothing else', () => {
    const bar: TemplateId[] = ['comet', 'black-hole', 'tesla-roadster'];
    bar.forEach((id, k) => expect(templateForHotkey(k + 1, bar)).toBe(id));
    expect(templateForHotkey(0, bar)).toBeNull();
    expect(templateForHotkey(bar.length + 1, bar)).toBeNull();
    expect(templateForHotkey(1, [])).toBeNull();
    expect(templateForHotkey(1.5, bar)).toBeNull();
  });

  it('stops at 8 even on a longer list', () => {
    const all = TEMPLATES.map((t) => t.id);
    expect(templateForHotkey(8, all)).toBe(all[7]);
    expect(templateForHotkey(9, all)).toBeNull();
  });
});
