import { describe, expect, it } from 'vitest';
import { TEMPLATES, type TemplateId } from '../scenarios/templates';
import {
  IDLE, PX_PER_CIRCULAR, aimVelocity, defaultPlacementOffset, dragVelocity, placementStep, rayPlaneZ, templateForHotkey,
  type AimFrame, type Placement, type PlacementEvent,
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
    const { state } = run([start, { type: 'move', point: [5, 6, 0], metresPerPx: 1 }]);
    expect(state).toEqual({ mode: 'placing', template: 'moon', refId: 4, ghost: [5, 6, 0], missed: false });
    // Off the plane (null): the ghost is hidden, and the miss is recorded so the hint can say why.
    expect(run([{ type: 'move', point: null, metresPerPx: 1 }], state).state).toMatchObject({ ghost: null, missed: true });
  });

  it('a pointer that leaves the scene hides the ghost without counting as a miss', () => {
    const { state } = run([start, { type: 'move', point: null, metresPerPx: 1 }, { type: 'leave' }]);
    expect(state).toMatchObject({ mode: 'placing', ghost: null, missed: false });
    // While aiming, leaving keeps the aim (the pointer is captured; the drag ends on release).
    const aiming = run([start, { type: 'down', point: [0, 0, 0], metresPerPx: 1 }]).state;
    expect(run([{ type: 'leave' }], aiming).state).toBe(aiming);
  });

  it('a hit after a miss clears the miss', () => {
    const { state } = run([start, { type: 'move', point: null, metresPerPx: 1 }, { type: 'move', point: [1, 1, 0], metresPerPx: 1 }]);
    expect(state).toMatchObject({ ghost: [1, 1, 0], missed: false });
  });

  it('pointer down fixes the position and aims; moves set the drag; release commits', () => {
    const { state: aiming } = run([start, { type: 'down', point: [10, 0, 0], metresPerPx: 2 }]);
    expect(aiming).toEqual({
      mode: 'aiming', template: 'moon', refId: 4, position: [10, 0, 0], drag: [0, 0, 0], metresPerPx: 2, frame: null,
      released: false,
    });
    const { state, commits } = run([
      { type: 'frame', frame },
      { type: 'move', point: [10, 200, 0], metresPerPx: 2 },
      { type: 'up' },
    ], aiming);
    expect(state).toEqual(IDLE);
    // 200 m of drag at 2 m/px is 100 px: the circular speed, along +y, plus the base velocity.
    expect(commits).toEqual([{ template: 'moon', refId: 4, position: [10, 0, 0], velocity: [1000, 5000, 0] }]);
  });

  it('a move off the plane while aiming keeps the last drag', () => {
    const { state } = run([
      start, { type: 'down', point: [0, 0, 0], metresPerPx: 1 }, { type: 'move', point: [3, 4, 0], metresPerPx: 1 },
      { type: 'move', point: null, metresPerPx: 1 },
    ]);
    expect(state).toMatchObject({ mode: 'aiming', drag: [3, 4, 0] });
  });

  it('a down off the plane does not start aiming, and is a miss', () => {
    const { state } = run([start, { type: 'down', point: null, metresPerPx: 1 }]);
    expect(state).toMatchObject({ mode: 'placing', missed: true });
  });

  it('a quick flick (released before the circular speed is known) waits for it, then commits the drag', () => {
    const { state, commits } = run([
      start, { type: 'down', point: [1, 2, 0], metresPerPx: 1 }, { type: 'move', point: [1, 102, 0], metresPerPx: 1 },
      { type: 'up' },
    ]);
    expect(commits).toEqual([]);
    expect(state).toMatchObject({ mode: 'aiming', released: true, drag: [0, 100, 0] });
    // Moves after the release do not change the throw.
    const moved = run([{ type: 'move', point: [500, 500, 0], metresPerPx: 1 }], state).state;
    expect(moved).toBe(state);
    expect(run([{ type: 'frame', frame }], state)).toEqual({
      state: IDLE, commits: [{ template: 'moon', refId: 4, position: [1, 2, 0], velocity: [1000, 5000, 0] }],
    });
  });

  it('a held release that times out without an answer commits a circular orbit', () => {
    const held = run([start, { type: 'down', point: [1, 2, 0], metresPerPx: 1 }, { type: 'up' }]).state;
    expect(run([{ type: 'timeout' }], held)).toEqual({
      state: IDLE, commits: [{ template: 'moon', refId: 4, position: [1, 2, 0], velocity: 'circular' }],
    });
    // A timeout while still dragging, or after the commit, does nothing.
    const aiming = run([start, { type: 'down', point: [1, 2, 0], metresPerPx: 1 }]).state;
    expect(placementStep(aiming, { type: 'timeout' }).state).toBe(aiming);
    expect(placementStep(IDLE, { type: 'timeout' }).state).toBe(IDLE);
  });

  it('C commits a circular orbit at the ghost or at the aimed position', () => {
    const placing = run([start, { type: 'move', point: [7, 8, 0], metresPerPx: 1 }]).state;
    expect(run([{ type: 'circular' }], placing)).toEqual({
      state: IDLE, commits: [{ template: 'moon', refId: 4, position: [7, 8, 0], velocity: 'circular' }],
    });
    const aiming = run([{ type: 'down', point: [9, 9, 0], metresPerPx: 1 }, { type: 'frame', frame }], placing).state;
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
    const ghosted = run([{ type: 'move', point: [7, 8, 0], metresPerPx: 1 }], placing).state;
    expect(run([{ type: 'circular', fallback: [0, -30, 0] }], ghosted).commits[0].position).toEqual([7, 8, 0]);
  });

  it('follows the merge survivor when the reference body is absorbed, starting the aim over', () => {
    const aiming = run([start, { type: 'down', point: [1, 2, 0], metresPerPx: 1 }]).state;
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
    const aiming = run([{ type: 'down', point: [0, 0, 0], metresPerPx: 1 }], placing).state;
    for (const s of [IDLE, placing, aiming]) expect(run([{ type: 'cancel' }], s)).toEqual({ state: IDLE, commits: [] });
  });

  it('start while placing or aiming switches the template and starts over', () => {
    const aiming = run([start, { type: 'down', point: [0, 0, 0], metresPerPx: 1 }]).state;
    expect(run([{ type: 'start', template: 'asteroid', refId: 2 }], aiming).state).toEqual({
      mode: 'placing', template: 'asteroid', refId: 2, ghost: null, missed: false,
    });
  });

  it('ignores events that do not apply to the mode', () => {
    for (const ev of [
      { type: 'move', point: [1, 1, 0], metresPerPx: 1 }, { type: 'down', point: [1, 1, 0], metresPerPx: 1 },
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
  it('makes 100 px of drag the circular speed at any zoom', () => {
    expect(PX_PER_CIRCULAR).toBe(100);
    for (const metresPerPx of [1e3, 1e6, 1e9]) {
      const v = dragVelocity([100 * metresPerPx, 0, 0], metresPerPx, { baseVelocity: [0, 0, 0], circularSpeed: 7 });
      expect(v[0]).toBeCloseTo(7, 12);
      expect(v[1]).toBe(0);
    }
  });

  it('scales linearly, keeps the direction and adds the base velocity', () => {
    const v = dragVelocity([30, 40, 0], 1, frame);
    // 50 px → half the circular speed (1500 m/s) along (0.6, 0.8).
    expect(v[0]).toBeCloseTo(1000 + 900, 9);
    expect(v[1]).toBeCloseTo(2000 + 1200, 9);
    expect(v[2]).toBe(0);
    expect(dragVelocity([0, 0, 0], 1, frame)).toEqual([1000, 2000, 0]);
  });

  it('aimVelocity is null until the frame is known', () => {
    const aiming = run([start, { type: 'down', point: [0, 0, 0], metresPerPx: 1 }]).state;
    if (aiming.mode !== 'aiming') throw new Error('not aiming');
    expect(aimVelocity(aiming)).toBeNull();
    expect(aimVelocity({ ...aiming, frame })).toEqual([1000, 2000, 0]);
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
