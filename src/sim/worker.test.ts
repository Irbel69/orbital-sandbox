import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEMPLATES } from '../scenarios/templates';
import type { FromWorker, LoadedMessage, ToWorker } from './protocol';
import { decodeDoc, encodeDoc, validateDoc } from './sceneDoc';

const calls = vi.hoisted(() => ({ parents: 0 }));
vi.mock('../physics/hill', async (importOriginal) => {
  const hill = await importOriginal<typeof import('../physics/hill')>();
  return {
    ...hill,
    computeParents: (s: Parameters<typeof hill.computeParents>[0]) => {
      calls.parents++;
      return hill.computeParents(s);
    },
  };
});

/** Loads worker.ts against a fake `self` and fake timers; returns a sender and the posted messages. */
async function startWorker() {
  const posted: FromWorker[] = [];
  const scope: { onmessage: ((e: { data: ToWorker }) => void) | null; postMessage: (m: FromWorker) => void } = {
    onmessage: null,
    postMessage: (m) => posted.push(m),
  };
  vi.stubGlobal('self', scope);
  vi.resetModules();
  await import('./worker');
  const send = (msg: ToWorker) => scope.onmessage!({ data: msg });
  const take = () => posted.splice(0);
  return { send, take };
}

const ofType = <T extends FromWorker['type']>(msgs: FromWorker[], type: T) =>
  msgs.filter((m): m is Extract<FromWorker, { type: T }> => m.type === type);

describe('worker commands', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('loads, then streams the hierarchy and inspection, and applies edits and removals', async () => {
    const { send, take } = await startWorker();
    send({ type: 'setPaused', paused: true });
    send({ type: 'load', scenario: 'solar-system' });
    const loadMsgs = take();
    const loaded = ofType(loadMsgs, 'loaded')[0] as LoadedMessage;
    const id = (name: string) => loaded.bodies.find((b) => b.name === name)!.id;
    const [hierarchy] = ofType(loadMsgs, 'hierarchy');
    expect(new Map(hierarchy.entries).get(id('Moon'))).toBe(id('Earth'));
    expect(new Map(hierarchy.entries).get(id('Sun'))).toBeNull();

    send({ type: 'select', id: id('Moon') });
    const [inspect] = ofType(take(), 'inspect');
    expect(inspect.data?.id).toBe(id('Moon'));
    expect(inspect.data?.parentId).toBe(id('Earth'));

    calls.parents = 0;
    send({ type: 'setBody', id: id('Moon'), mass: 1e23, radius: 2e6, speed: 1500 });
    expect(calls.parents).toBe(1);
    const edited = ofType(take(), 'inspect')[0].data!;
    expect(edited.mass).toBe(1e23);
    expect(edited.radius).toBe(2e6);
    expect(edited.speedRelParent).toBeCloseTo(1500, 6);

    // A frame follows on the next tick, even while paused.
    vi.advanceTimersByTime(20);
    expect(ofType(take(), 'frame')).toHaveLength(1);
    // Paused: no timed hierarchy recompute.
    calls.parents = 0;
    vi.advanceTimersByTime(2000);
    expect(calls.parents).toBe(0);

    send({ type: 'removeBody', id: id('Moon') });
    const removed = take();
    expect(ofType(removed, 'bodyRemoved')).toEqual([{ type: 'bodyRemoved', id: id('Moon') }]);
    expect(ofType(removed, 'inspect')).toEqual([{ type: 'inspect', data: null }]);
    expect(new Map(ofType(removed, 'hierarchy')[0].entries).has(id('Moon'))).toBe(false);

    // Stale ids are ignored, not errors.
    send({ type: 'setBody', id: id('Moon'), mass: 1 });
    send({ type: 'removeBody', id: id('Moon') });
    expect(ofType(take(), 'error')).toEqual([]);
  });

  it('measures the speed from the parent the edit itself produces, the one the inspector shows', async () => {
    const { send, take } = await startWorker();
    send({ type: 'setPaused', paused: true });
    send({ type: 'load', scenario: 'solar-system' });
    const loaded = ofType(take(), 'loaded')[0];
    const id = (name: string) => loaded.bodies.find((b) => b.name === name)!.id;
    send({ type: 'select', id: id('Moon') });
    take();
    // 1e25 kg outweighs Earth, so the Moon's parent becomes the Sun.
    send({ type: 'setBody', id: id('Moon'), mass: 1e25, speed: 30_000 });
    const msgs = take();
    const data = ofType(msgs, 'inspect')[0].data!;
    expect(new Map(ofType(msgs, 'hierarchy')[0].entries).get(id('Moon'))).toBe(id('Sun'));
    expect(data.parentId).toBe(id('Sun'));
    expect(data.speedRelParent).toBeCloseTo(30_000, 6);
  });

  it('reports an invalid edit as an error', async () => {
    const { send, take } = await startWorker();
    send({ type: 'load', scenario: 'solar-system' });
    const loaded = ofType(take(), 'loaded')[0];
    send({ type: 'setBody', id: loaded.bodies[0].id, mass: -1 });
    expect(ofType(take(), 'error')).toHaveLength(1);
  });

  /** Loads the Solar System paused and returns helpers. */
  async function solar() {
    const w = await startWorker();
    w.send({ type: 'setPaused', paused: true });
    w.send({ type: 'load', scenario: 'solar-system' });
    const loaded = ofType(w.take(), 'loaded')[0];
    const id = (name: string) => loaded.bodies.find((b) => b.name === name)!.id;
    // Earth's position, from the first frame.
    vi.advanceTimersByTime(20);
    const frame = ofType(w.take(), 'frame')[0].frame;
    const k = Array.from(frame.ids).indexOf(id('Earth'));
    const earth: [number, number, number] = [frame.positions[3 * k], frame.positions[3 * k + 1], frame.positions[3 * k + 2]];
    return { ...w, id, earth };
  }

  it('adds bodies from templates with unique names, on a circular orbit around the dominant body', async () => {
    const { send, take, id, earth } = await solar();
    const position: [number, number, number] = [earth[0] + 1e8, earth[1], earth[2]];
    send({ type: 'addBody', template: 'moon', position, velocity: 'circular' });
    const msgs = take();
    const [added] = ofType(msgs, 'bodyAdded');
    expect(added.info).toMatchObject({ name: 'Moon 1', style: 'Moon', star: false, color: '#bfbfbf', radius: 1.7374e6 });
    expect(new Map(ofType(msgs, 'hierarchy')[0].entries).get(added.info.id)).toBe(id('Earth'));

    send({ type: 'select', id: added.info.id });
    const data = ofType(take(), 'inspect')[0].data!;
    expect(data.parentId).toBe(id('Earth'));
    expect(data.distanceToParent / 1e8).toBeCloseTo(1, 9);
    // Exactly circular relative to Earth at the moment it is added (rounding only).
    expect(data.elements!.e).toBeLessThan(1e-9);

    send({ type: 'addBody', template: 'moon', position: [earth[0] - 1e8, earth[1], earth[2]], velocity: [0, 0, 0] });
    expect(ofType(take(), 'bodyAdded')[0].info.name).toBe('Moon 2');
    send({ type: 'addBody', template: 'red-dwarf', position: [50 * 1.496e11, 0, 0], velocity: [0, 0, 0] });
    expect(ofType(take(), 'bodyAdded')[0].info).toMatchObject({ name: 'Red dwarf 1', star: true, style: undefined });
  });

  it('adds every catalog template, keeps its look through a scene document and an undo', async () => {
    const { send, take, earth } = await solar();
    // Far apart (1,000 AU steps), so nothing merges: even Sgr A*'s 0.085 AU horizon stays clear of the rest.
    TEMPLATES.forEach((t, k) => {
      send({ type: 'addBody', template: t.id, position: [earth[0], earth[1], 1.5e14 * (k + 1)], velocity: [0, 0, 0] });
    });
    const added = ofType(take(), 'bodyAdded').map((m) => m.info);
    expect(added.map((i) => i.name)).toEqual(TEMPLATES.map((t) => `${t.name} 1`));
    added.forEach((info, k) => {
      const t = TEMPLATES[k];
      expect(info).toMatchObject({ color: t.color, radius: t.radius, star: t.star ?? false, style: t.style });
    });

    send({ type: 'requestDoc', requestId: 3 });
    const doc = ofType(take(), 'doc')[0].doc!;
    const back = validateDoc(decodeDoc(encodeDoc(doc)));
    for (const t of TEMPLATES) {
      const b = back.bodies.find((x) => x.name === `${t.name} 1`)!;
      expect(b, t.id).toMatchObject({ mass: t.mass, radius: t.radius, color: t.color });
      expect(b.style, t.id).toBe(t.style);
      expect(b.star ?? false, t.id).toBe(t.star ?? false);
    }

    // Undo the last add, redo it: the restored info keeps the style.
    send({ type: 'undo' });
    send({ type: 'redo' });
    const restored = ofType(take(), 'restored').at(-1)!.bodies!;
    expect(restored.find((i) => i.name === 'Tool bag 1')).toMatchObject({ style: 'Spacecraft', color: '#e6e6e0' });
  });

  it('predicts a trajectory, echoing the request id and the resolved velocity, and reports an impact', async () => {
    const { send, take, id, earth } = await solar();
    const position: [number, number, number] = [earth[0] + 1e8, earth[1], earth[2]];
    send({ type: 'predict', requestId: 7, template: 'asteroid', position, velocity: 'circular' });
    const [circ] = ofType(take(), 'prediction');
    expect(circ.requestId).toBe(7);
    expect(circ.impactId).toBeNull();
    expect(circ.points.length % 3).toBe(0);
    expect(Array.from(circ.points.subarray(0, 3))).toEqual(position);
    // Earth dominates there: two periods of 3.6 d at period/200, every step sampled, plus the start.
    // (Around the Sun it would be the work-budget cap at ~4,760 steps, sampled every 8.)
    expect(circ.points.length / 3).toBe(401);
    // It names the dominant body, and the orbit around it is bound.
    expect(circ.centerId).toBe(id('Earth'));
    expect(circ.bound).toBe(true);
    // Earth's positions at the same samples: in Earth's co-moving frame the circle stays a circle (in the
    // world frame Earth moves ~1.9e10 m in the two periods drawn, 190 times the radius).
    expect(circ.centerPoints.length).toBe(circ.points.length);
    expect(Array.from(circ.centerPoints.subarray(0, 3))).toEqual(earth);
    let maxDev = 0;
    for (let k = 0; k < circ.points.length; k += 3) {
      const r = Math.hypot(
        circ.points[k] - circ.centerPoints[k], circ.points[k + 1] - circ.centerPoints[k + 1],
        circ.points[k + 2] - circ.centerPoints[k + 2],
      );
      maxDev = Math.max(maxDev, Math.abs(r / 1e8 - 1));
    }
    // Measured at 9.3e-4 (the Sun's tide and the Moon perturb the circle); 2e-3 keeps a 2× margin, while a
    // world-frame path would be off by ~190.
    expect(maxDev).toBeLessThan(2e-3);

    // The same velocity with 50 km/s added straight at Earth: it hits Earth. (The 2 km/s circular speed
    // left over gives an impact parameter of 1e8 · 2/50 = 4,000 km, inside Earth's radius.)
    const v = circ.velocity;
    send({ type: 'predict', requestId: 8, template: 'asteroid', position, velocity: [v[0] - 5e4, v[1], v[2]] });
    const [hit] = ofType(take(), 'prediction');
    expect(hit.requestId).toBe(8);
    expect(hit.velocity).toEqual([v[0] - 5e4, v[1], v[2]]);
    expect(hit.impactId).toBe(id('Earth'));
    expect(hit.centerId).toBe(id('Earth'));
    // 50 km/s at 100,000 km from Earth is far above its escape speed (2.8 km/s).
    expect(hit.bound).toBe(false);
    // A prediction adds nothing.
    send({ type: 'select', id: id('Earth') });
    expect(ofType(take(), 'bodyAdded')).toEqual([]);
  });

  it('publishes collisions with the impact site, once the bodies meet', async () => {
    const { send, take, id, earth } = await solar();
    const position: [number, number, number] = [earth[0] + 1e8, earth[1], earth[2]];
    send({ type: 'predict', requestId: 1, template: 'asteroid', position, velocity: 'circular' });
    const v = ofType(take(), 'prediction')[0].velocity;
    send({ type: 'addBody', template: 'asteroid', position, velocity: [v[0] - 5e4, v[1], v[2]] });
    const rock = ofType(take(), 'bodyAdded')[0].info.id;
    send({ type: 'setPaused', paused: false });
    let events: Extract<FromWorker, { type: 'collisions' }>['events'] = [];
    for (let t = 0; t < 200 && events.length === 0; t++) {
      vi.advanceTimersByTime(20);
      events = ofType(take(), 'collisions').flatMap((m) => m.events);
    }
    expect(events).toHaveLength(1);
    const [ev] = events;
    expect(ev.survivorId).toBe(id('Earth'));
    expect(ev.absorbedId).toBe(rock);
    // The impact normal is a unit vector, and the impact speed is about the 50 km/s throw. Measured 48.35 km/s,
    // not the ~51 km/s of the fall: the merge uses the velocity at the start of the step, after one step of
    // 1,440 s whose first Yoshida-4 sub-drift (1.35·dt) overshoots to ~3,000 km from Earth's centre and
    // samples a huge force there. That is the integrator at a too-coarse dt, not this code; ±10 % here.
    expect(Math.hypot(ev.nx, ev.ny, ev.nz)).toBeCloseTo(1, 12);
    expect(ev.impactSpeed).toBeGreaterThan(4.5e4);
    expect(ev.impactSpeed).toBeLessThan(5.5e4);
    // About asteroid mass × (50 km/s)² / 2 ≈ 1.2e30 J.
    expect(ev.energy).toBeGreaterThan(1e29);
    // On Earth's surface, within a step's motion of where Earth was.
    expect(Math.hypot(ev.x - earth[0], ev.y - earth[1], ev.z - earth[2])).toBeLessThan(1e9);
  });

  it('rejects an invalid addBody with a clear error', async () => {
    const cases: [unknown, unknown, unknown, RegExp][] = [
      ['nope', [0, 0, 0], 'circular', /unknown template "nope"/],
      ['moon', [0, NaN, 0], 'circular', /position/],
      ['moon', [0, 0], 'circular', /position/],
      ['moon', [1e12, 0, 0], [0, Infinity, 0], /velocity/],
      ['moon', [1e12, 0, 0], 'fast', /velocity/],
    ];
    for (const [template, position, velocity, message] of cases) {
      const { send, take } = await solar();
      send({ type: 'addBody', template, position, velocity } as never);
      const msgs = take();
      expect(ofType(msgs, 'bodyAdded')).toEqual([]);
      const errors = ofType(msgs, 'error');
      expect(errors).toHaveLength(1);
      expect(errors[0].message).toMatch(/^addBody: /);
      expect(errors[0].message).toMatch(message);
    }
  });

  it('answers an invalid predict with an empty prediction, and keeps running', async () => {
    const { send, take, earth } = await solar();
    const bad: [unknown, unknown, unknown][] = [
      ['nope', [0, 0, 0], 'circular'],
      ['moon', [NaN, 0, 0], 'circular'],
      ['moon', [1e12, 0, 0], [0, 0, -Infinity]],
      ['moon', [1e12, 0, 0], null],
    ];
    send({ type: 'predict', requestId: 9, template: 'moon', position: [1e8, 0, 0], velocity: 'circular', relativeTo: NaN });
    expect(ofType(take(), 'prediction')[0]).toMatchObject({ requestId: 9, points: new Float64Array(0) });
    bad.forEach(([template, position, velocity], k) => {
      send({ type: 'predict', requestId: 10 + k, template, position, velocity } as never);
      const msgs = take();
      expect(ofType(msgs, 'error')).toEqual([]);
      expect(ofType(msgs, 'prediction')).toEqual([
        {
          type: 'prediction', requestId: 10 + k, velocity: [0, 0, 0], centerVelocity: [0, 0, 0], centerId: null,
          bound: false, points: new Float64Array(0), centerPoints: new Float64Array(0), impactId: null,
          tooExpensive: false,
        },
      ]);
    });
    // Still alive: a valid prediction works.
    send({ type: 'predict', requestId: 20, template: 'moon', position: [earth[0] + 1e8, earth[1], earth[2]], velocity: 'circular' });
    expect(ofType(take(), 'prediction')[0].points.length).toBeGreaterThan(0);
  });

  it('resolves positions and velocities relative to a body (relativeTo), and answers relative to it', async () => {
    const { send, take, id, earth } = await solar();
    const offset: [number, number, number] = [1e8, 0, 0];
    send({ type: 'predict', requestId: 1, template: 'moon', position: [earth[0] + 1e8, earth[1], earth[2]], velocity: 'circular' });
    const abs = ofType(take(), 'prediction')[0];
    // Absolute: the dominant body there is Earth, so centerVelocity is Earth's (about 30 km/s).
    expect(Math.hypot(...abs.centerVelocity)).toBeGreaterThan(2.9e4);
    const vEarth = abs.centerVelocity;

    send({ type: 'predict', requestId: 2, template: 'moon', position: offset, velocity: 'circular', relativeTo: id('Earth') });
    const rel = ofType(take(), 'prediction')[0];
    expect(rel.centerVelocity).toEqual([0, 0, 0]);
    // The same orbit, seen from Earth: velocity and path shifted by Earth's state (rounding of the shift only).
    for (let k = 0; k < 3; k++) {
      expect(rel.velocity[k]).toBeCloseTo(abs.velocity[k] - vEarth[k], 6);
      expect(rel.points[k]).toBeCloseTo(offset[k], 0);
    }
    expect(rel.points.length).toBe(abs.points.length);
    const n = rel.points.length;
    expect(rel.points[n - 3]).toBeCloseTo(abs.points[n - 3] - earth[0], 0);
    // A circular orbit of radius 1e8 m around Earth: about 2 km/s relative to it.
    expect(Math.hypot(...rel.velocity)).toBeCloseTo(Math.sqrt((3.986004418e14 + 4.9028e12) / 1e8), 0);

    // addBody relative to Earth, with that relative velocity: a circular orbit around Earth at 1e8 m.
    send({ type: 'addBody', template: 'moon', position: offset, velocity: rel.velocity, relativeTo: id('Earth') });
    const added = ofType(take(), 'bodyAdded')[0].info.id;
    send({ type: 'select', id: added });
    const data = ofType(take(), 'inspect')[0].data!;
    expect(data.parentId).toBe(id('Earth'));
    expect(data.distanceToParent / 1e8).toBeCloseTo(1, 9);
    expect(data.elements!.e).toBeLessThan(1e-9);

    // A reference body that is gone: predict answers empty, addBody is ignored (like any stale id).
    send({ type: 'removeBody', id: id('Mars') });
    take();
    send({ type: 'predict', requestId: 3, template: 'moon', position: offset, velocity: 'circular', relativeTo: id('Mars') });
    expect(ofType(take(), 'prediction')[0]).toMatchObject({ requestId: 3, points: new Float64Array(0) });
    send({ type: 'addBody', template: 'moon', position: offset, velocity: 'circular', relativeTo: id('Mars') });
    const msgs = take();
    expect(ofType(msgs, 'bodyAdded')).toEqual([]);
    expect(ofType(msgs, 'error')).toEqual([]);
    // An invalid one is an error for addBody.
    send({ type: 'addBody', template: 'moon', position: offset, velocity: 'circular', relativeTo: 1.5 });
    expect(ofType(take(), 'error')[0].message).toMatch(/^addBody: relativeTo/);
  });

  it('predicts the path of an existing body relative to its parent (predictPath)', async () => {
    const { send, take } = await startWorker();
    send({ type: 'setPaused', paused: true });
    send({ type: 'load', scenario: 'solar-system' });
    const loaded = ofType(take(), 'loaded')[0] as LoadedMessage;
    const id = (name: string) => loaded.bodies.find((b) => b.name === name)!.id;
    send({ type: 'predictPath', requestId: 7, id: id('Earth') });
    const msgs = take();
    expect(ofType(msgs, 'frame')).toHaveLength(0); // advisory: no frame, no orbits forced
    // 400 steps × 176 pairs is more than one slice: the rest comes with the next tick.
    expect(ofType(msgs, 'path')).toHaveLength(0);
    vi.advanceTimersByTime(20);
    const [path] = ofType(take(), 'path');
    expect(path.requestId).toBe(7);
    expect(path.parentId).toBe(id('Sun'));
    expect(path.impactId).toBeNull();
    expect(path.points.length).toBeGreaterThan(30);
    // Relative to the Sun: every point about 1 AU away.
    for (let k = 0; k < path.points.length; k += 3) {
      const r = Math.hypot(path.points[k], path.points[k + 1], path.points[k + 2]) / 1.496e11;
      expect(r).toBeGreaterThan(0.97);
      expect(r).toBeLessThan(1.03);
    }
    send({ type: 'predictPath', requestId: 8, id: 99999 });
    const [gone] = ofType(take(), 'path');
    expect(gone.points).toHaveLength(0);

    // A position-locked body has no path (it stays put); a locked Sun still holds the Earth's path.
    send({ type: 'setBody', id: id('Mars'), locked: true });
    take();
    send({ type: 'predictPath', requestId: 9, id: id('Mars') });
    const [locked] = ofType(take(), 'path');
    expect(locked.requestId).toBe(9);
    expect(locked.points).toHaveLength(0);
  });

  it('integrates a path in slices of at most PATH_SLICE_WORK pairs, one per tick', async () => {
    const { send, take } = await startWorker();
    const { TrajectoryStepper } = await import('../physics/predict');
    const { PATH_SLICE_WORK, pairsPerStep } = await import('./prediction');
    const advance = vi.spyOn(TrajectoryStepper.prototype, 'advance');
    send({ type: 'setPaused', paused: true });
    send({ type: 'load', scenario: 'solar-system' });
    const loaded = ofType(take(), 'loaded')[0] as LoadedMessage;
    const id = (name: string) => loaded.bodies.find((b) => b.name === name)!.id;
    // 20 more planets, so the whole budget is needed.
    for (let k = 0; k < 20; k++) {
      send({ type: 'addBody', template: 'rocky-planet', position: [(2 + 0.1 * k) * 1.496e11, 0, 0], velocity: 'circular' });
    }
    take();
    send({ type: 'predictPath', requestId: 1, id: id('Earth') });
    let ticks = 0;
    let path: Extract<FromWorker, { type: 'path' }> | undefined;
    while (!path && ticks < 50) {
      [path] = ofType(take(), 'path');
      if (!path) {
        vi.advanceTimersByTime(17);
        ticks++;
      }
    }
    expect(path?.points.length).toBeGreaterThan(30);
    expect(ticks).toBeGreaterThan(2);
    const others = loaded.bodies.length + 20 - 1;
    for (const [n] of advance.mock.calls) expect(n * pairsPerStep(others)).toBeLessThanOrEqual(PATH_SLICE_WORK);
    // A newer request answers the one in progress (empty), so the client's one-in-flight throttle moves on.
    send({ type: 'predictPath', requestId: 2, id: id('Earth') });
    send({ type: 'predictPath', requestId: 3, id: id('Earth') });
    const superseded = ofType(take(), 'path');
    expect(superseded.map((m) => [m.requestId, m.points.length])).toEqual([[2, 0]]);
    advance.mockRestore();
  });

  it('balances the momentum of an added star, and locks a body in place (setBody locked)', async () => {
    const { send, take } = await startWorker();
    send({ type: 'setPaused', paused: true });
    send({ type: 'load', scenario: 'earth-moon' });
    const loaded = ofType(take(), 'loaded')[0] as LoadedMessage;
    const earth = loaded.bodies.find((b) => b.name === 'Earth')!.id;
    const momentum = async () => {
      send({ type: 'requestDoc', requestId: 1 });
      const [doc] = ofType(take(), 'doc');
      const p = [0, 0, 0];
      let m = 0;
      for (const b of doc.doc!.bodies) {
        m += b.mass;
        for (let k = 0; k < 3; k++) p[k] += b.mass * b.v[k];
      }
      return { p, m, doc: doc.doc! };
    };
    const before = await momentum();
    send({ type: 'addBody', template: 'red-dwarf', position: [1e9, 0, 0], velocity: [0, 3e4, 0], relativeTo: earth, balance: true });
    take();
    const after = await momentum();
    // The barycentre velocity stays what it was (rounding of ~1e33 kg·m/s momenta only).
    for (let k = 0; k < 3; k++) expect(after.p[k] / after.m - before.p[k] / before.m).toBeCloseTo(0, 6);
    // Without balance it drifts: the dwarf carries 0.2 M☉ × 30 km/s (out of the plane, where nothing moved yet).
    send({ type: 'addBody', template: 'red-dwarf', position: [-1e9, 0, 0], velocity: [0, 0, 3e4], relativeTo: earth });
    take();
    const drift = await momentum();
    expect(Math.abs(drift.p[2] / drift.m - after.p[2] / after.m)).toBeGreaterThan(1000);

    send({ type: 'setBody', id: earth, locked: true });
    send({ type: 'select', id: earth });
    const [inspect] = ofType(take(), 'inspect');
    expect(inspect.data?.locked).toBe(true);
    const e = (await momentum()).doc.bodies.find((b) => b.name === 'Earth')!;
    expect(e.locked).toBe(true);
    expect(e.v).toEqual([0, 0, 0]);
  });

  it('does not force a frame for a predict', async () => {
    const { send, take, earth } = await solar();
    vi.advanceTimersByTime(20);
    take();
    send({ type: 'predict', requestId: 1, template: 'moon', position: [earth[0] + 1e8, earth[1], earth[2]], velocity: 'circular' });
    take();
    vi.advanceTimersByTime(100);
    expect(ofType(take(), 'frame')).toEqual([]);
    // Any other command still does (paused, so only a forced frame can appear).
    send({ type: 'select', id: null });
    vi.advanceTimersByTime(20);
    expect(ofType(take(), 'frame')).toHaveLength(1);
  });

  it('can choose a body added a moment ago as the dominant body', async () => {
    const { send, take } = await solar();
    const giant: [number, number, number] = [50 * 1.496e11, 0, 0];
    send({ type: 'addBody', template: 'gas-giant', position: giant, velocity: 'circular' });
    const id = ofType(take(), 'bodyAdded')[0].info.id;
    // No tick in between: the hierarchy must already include the giant (its Hill sphere is ~3.5 AU).
    send({ type: 'predict', requestId: 1, template: 'asteroid', position: [giant[0] + 1e9, 0, 0], velocity: 'circular' });
    const [p] = ofType(take(), 'prediction');
    // Around the giant: a 6.5 d orbit, 400 steps at period/200, every one sampled. Around the Sun it would
    // be the budget cap (~4,000 steps), sampled every 7.
    expect(p.points.length / 3).toBe(401);
    expect(p.impactId).toBeNull();
    // And addBody 'circular' there picks it too: the hierarchy posted shows the new moon around the giant.
    send({ type: 'addBody', template: 'moon', position: [giant[0] + 1e9, 0, 0], velocity: 'circular' });
    const msgs = take();
    const moon = ofType(msgs, 'bodyAdded')[0].info.id;
    expect(new Map(ofType(msgs, 'hierarchy')[0].entries).get(moon)).toBe(id);
  });

  it('declines a prediction that would be too expensive', async () => {
    const { send, take } = await solar();
    // 300 more massive bodies: fewer than 10 steps fit in the work budget. Each addBody recomputes the
    // O(n²) hierarchy, ~1 s in all here, so the default 5 s timeout is too tight under a parallel run.
    for (let k = 0; k < 300; k++) {
      send({ type: 'addBody', template: 'asteroid', position: [(10 + k) * 1.496e11, 0, 0], velocity: [0, 0, 0] });
    }
    take();
    send({ type: 'predict', requestId: 3, template: 'moon', position: [5e11, 0, 0], velocity: [0, 1e4, 0] });
    const [p] = ofType(take(), 'prediction');
    expect(p).toMatchObject({ requestId: 3, velocity: [0, 1e4, 0], impactId: null, tooExpensive: true });
    expect(p.points.length).toBe(0);
  }, 30_000);

  it('starts the clock at the scenario start time', async () => {
    const { solarSystemScenario } = await import('../scenarios/solarSystem');
    vi.doMock('../scenarios', () => ({
      loadScenario: () => ({ ...solarSystemScenario(), startTime: 1.25e9 }),
    }));
    try {
      const { send, take } = await startWorker();
      send({ type: 'setPaused', paused: true });
      send({ type: 'load', scenario: 'solar-system' });
      take();
      vi.advanceTimersByTime(20);
      expect(ofType(take(), 'frame')[0].frame.time).toBe(1.25e9);
    } finally {
      vi.doUnmock('../scenarios');
    }
  });

  it('applies the scenario collisions setting', async () => {
    const overlapping = (collisions?: boolean) => ({
      id: 'solar-system', name: 'Overlap', dt: 60, collisions,
      bodies: [
        { name: 'A', color: '#ffffff', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 6e24, radius: 6.4e6 },
        { name: 'B', color: '#ffffff', x: 1e6, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 7e22, radius: 1.7e6 },
      ],
      initialView: { focus: 'A', distance: 1e8 },
    });
    for (const [collisions, count] of [[false, 2], [undefined, 1]] as const) {
      vi.doMock('../scenarios', () => ({ loadScenario: () => overlapping(collisions) }));
      try {
        const { send, take } = await startWorker();
        send({ type: 'load', scenario: 'solar-system' });
        vi.advanceTimersByTime(100);
        const frames = ofType(take(), 'frame');
        const last = frames[frames.length - 1].frame;
        expect(last.time).toBeGreaterThan(0);
        // Massive bodies only: a merge also spawns debris.
        expect(last.kinds.filter((k) => k === 0).length).toBe(count);
      } finally {
        vi.doUnmock('../scenarios');
      }
    }
  });

  it('forgets the parent hysteresis on undo, so a restored body is drawn around its parent at once', async () => {
    const { send, take } = await startWorker();
    send({ type: 'setPaused', paused: true });
    send({ type: 'load', scenario: 'solar-system' });
    const loaded = ofType(take(), 'loaded')[0];
    const id = (name: string) => loaded.bodies.find((b) => b.name === name)!.id;
    send({ type: 'watchOrbits', on: true });
    const moonParent = () => ofType(take(), 'orbits').at(-1)!.orbits.find((o) => o.id === id('Moon'))!.parentId;
    expect(moonParent()).toBe(id('Earth'));
    // Without the Earth the Moon goes round the Sun (at once: its old parent is gone).
    send({ type: 'removeBody', id: id('Earth') });
    expect(moonParent()).toBe(id('Sun'));
    // The undo brings the Earth back; the Moon is bound to both, so a hysteresis that remembered the Sun
    // would keep it for PARENT_CONFIRM updates.
    send({ type: 'undo' });
    expect(moonParent()).toBe(id('Earth'));
  });

  it('streams orbits for every massive body at about 2 Hz while watched', async () => {
    const { send, take } = await startWorker();
    send({ type: 'load', scenario: 'solar-system' });
    const loaded = ofType(take(), 'loaded')[0];
    const id = (name: string) => loaded.bodies.find((b) => b.name === name)!.id;
    vi.advanceTimersByTime(1000);
    expect(ofType(take(), 'orbits')).toHaveLength(0); // not watched

    send({ type: 'watchOrbits', on: true });
    const [first] = ofType(take(), 'orbits'); // at once
    expect(first.orbits).toHaveLength(loaded.bodies.length);
    const moon = first.orbits.find((o) => o.id === id('Moon'))!;
    expect(moon.parentId).toBe(id('Earth'));
    expect(moon.orbit!.p).toBeGreaterThan(3.5e8);
    expect(moon.orbit!.p).toBeLessThan(4.1e8);
    const sun = first.orbits.find((o) => o.id === id('Sun'))!;
    expect(sun.orbit).toBeNull();
    expect(sun.mass).toBeGreaterThan(1.9e30);

    vi.advanceTimersByTime(2000);
    const n = ofType(take(), 'orbits').length;
    expect(n).toBeGreaterThanOrEqual(3);
    expect(n).toBeLessThanOrEqual(5);

    // Paused: nothing moves, so nothing is sent until a command changes something.
    send({ type: 'setPaused', paused: true });
    take();
    vi.advanceTimersByTime(2000);
    expect(ofType(take(), 'orbits')).toHaveLength(0);

    send({ type: 'watchOrbits', on: false });
    send({ type: 'setPaused', paused: false });
    vi.advanceTimersByTime(2000);
    expect(ofType(take(), 'orbits')).toHaveLength(0);
  });

  it('undoes and redoes deletes, additions and edits, answering with the bodies that exist', async () => {
    const { send, take } = await startWorker();
    send({ type: 'setPaused', paused: true });
    send({ type: 'load', scenario: 'solar-system' });
    const loaded = ofType(take(), 'loaded')[0];
    const id = (name: string) => loaded.bodies.find((b) => b.name === name)!.id;
    const restored = () => ofType(take(), 'restored');

    send({ type: 'undo' });
    expect(restored()).toEqual([{ type: 'restored', action: 'undo', bodies: null }]);

    send({ type: 'removeBody', id: id('Jupiter') });
    take();
    send({ type: 'undo' });
    const [back] = restored();
    expect(back.bodies!.find((b) => b.id === id('Jupiter'))).toEqual(loaded.bodies.find((b) => b.name === 'Jupiter'));
    expect(back.bodies).toHaveLength(loaded.bodies.length);
    vi.advanceTimersByTime(20);
    expect([...ofType(take(), 'frame')[0].frame.ids]).toContain(id('Jupiter'));

    send({ type: 'redo' });
    expect(restored()[0].bodies!.some((b) => b.id === id('Jupiter'))).toBe(false);
    send({ type: 'redo' });
    expect(restored()[0].bodies).toBeNull();

    // An addition, then an edit: undone in reverse order; a new edit clears redo.
    send({ type: 'addBody', template: 'moon', position: [1e9, 0, 0], velocity: 'circular', relativeTo: id('Earth') });
    const added = ofType(take(), 'bodyAdded')[0].info;
    send({ type: 'setBody', id: id('Mars'), mass: 1e25 });
    take();
    send({ type: 'select', id: id('Mars') });
    take();
    send({ type: 'undo' });
    const afterEdit = take();
    expect(ofType(afterEdit, 'restored')[0].bodies!.some((b) => b.id === added.id)).toBe(true);
    expect(ofType(afterEdit, 'inspect')[0].data!.mass).not.toBe(1e25);
    send({ type: 'undo' });
    expect(restored()[0].bodies!.some((b) => b.id === added.id)).toBe(false);
    send({ type: 'removeBody', id: id('Venus') });
    take();
    send({ type: 'redo' });
    expect(restored()[0].bodies).toBeNull();
  });

  it('takes a rewind snapshot at load and every second of wall time while time runs', async () => {
    const { send, take } = await startWorker();
    send({ type: 'load', scenario: 'solar-system' });
    const lists = () => ofType(take(), 'rewindList');
    const [first] = lists();
    expect(first.entries).toHaveLength(1);
    expect(first.entries[0].time).toBe(0);

    vi.advanceTimersByTime(3050);
    const running = lists();
    expect(running).toHaveLength(3);
    const last = running[running.length - 1].entries;
    expect(last).toHaveLength(4);
    for (let k = 1; k < last.length; k++) expect(last[k].time).toBeGreaterThan(last[k - 1].time);

    // Paused or hidden: no snapshots.
    send({ type: 'setPaused', paused: true });
    take();
    vi.advanceTimersByTime(3000);
    expect(lists()).toHaveLength(0);
    send({ type: 'setPaused', paused: false });
    send({ type: 'setHidden', hidden: true });
    take();
    vi.advanceTimersByTime(3000);
    expect(lists()).toHaveLength(0);
  });

  it('rewinds to an entry, pauses, brings back removed bodies, and can undo the rewind', async () => {
    const { send, take } = await startWorker();
    send({ type: 'load', scenario: 'solar-system' });
    const loaded = ofType(take(), 'loaded')[0];
    const id = (name: string) => loaded.bodies.find((b) => b.name === name)!.id;
    vi.advanceTimersByTime(2050);
    send({ type: 'removeBody', id: id('Jupiter') });
    vi.advanceTimersByTime(1000);
    const msgs = take();
    const entries = ofType(msgs, 'rewindList').at(-1)!.entries;
    expect(entries).toHaveLength(4);
    const frames = ofType(msgs, 'frame');
    const timeBefore = frames[frames.length - 1].frame.time;

    send({ type: 'rewindTo', index: entries[1].index });
    const after = take();
    const [restored] = ofType(after, 'restored');
    expect(restored.action).toBe('rewind');
    expect(restored.bodies).toHaveLength(loaded.bodies.length);
    expect(restored.bodies!.find((b) => b.id === id('Jupiter'))).toEqual(loaded.bodies.find((b) => b.name === 'Jupiter'));
    expect(ofType(after, 'rewindList')[0].entries).toEqual(entries.slice(0, 2));
    vi.advanceTimersByTime(20);
    expect(ofType(take(), 'frame')[0].frame.time).toBe(entries[1].time);
    // Paused: time stands still and no snapshot is taken, so the list stays valid.
    vi.advanceTimersByTime(2000);
    const still = take();
    expect(ofType(still, 'frame')).toHaveLength(0);
    expect(ofType(still, 'rewindList')).toHaveLength(0);

    // A gone index is ignored.
    send({ type: 'rewindTo', index: entries[3].index });
    expect(ofType(take(), 'restored')).toHaveLength(0);

    // Undo returns to the moment of the rewind.
    send({ type: 'undo' });
    const [undone] = ofType(take(), 'restored');
    expect(undone.bodies!.some((b) => b.id === id('Jupiter'))).toBe(false);
    vi.advanceTimersByTime(20);
    expect(ofType(take(), 'frame')[0].frame.time).toBe(timeBefore);
  });

  it('after an undo or redo, reposts the rewind list without the entries later than the restored time', async () => {
    const { send, take } = await startWorker();
    send({ type: 'load', scenario: 'solar-system' });
    const loaded = ofType(take(), 'loaded')[0];
    vi.advanceTimersByTime(1550);
    send({ type: 'removeBody', id: loaded.bodies.find((b) => b.name === 'Jupiter')!.id });
    vi.advanceTimersByTime(1500);
    send({ type: 'setPaused', paused: true });
    vi.advanceTimersByTime(20);
    const before = take();
    const full = ofType(before, 'rewindList').at(-1)!.entries;
    expect(full).toHaveLength(4);
    const timeBefore = ofType(before, 'frame').at(-1)!.frame.time;

    // Undo goes back to the moment of the delete, between the second and the third entry.
    send({ type: 'undo' });
    const undone = take();
    vi.advanceTimersByTime(20);
    const t = ofType(take(), 'frame')[0].frame.time;
    expect(t).toBeGreaterThan(full[1].time);
    expect(t).toBeLessThan(full[2].time);
    expect(ofType(undone, 'rewindList')[0].entries).toEqual(full.slice(0, 2));

    // Redo returns to the later time: every entry is in the past again.
    send({ type: 'redo' });
    expect(ofType(take(), 'rewindList')[0].entries).toEqual(full);
    vi.advanceTimersByTime(20);
    expect(ofType(take(), 'frame')[0].frame.time).toBe(timeBefore);

    // Nothing to undo or redo: no list.
    send({ type: 'redo' });
    expect(ofType(take(), 'rewindList')).toHaveLength(0);
  });

  it('focuses view.focus only on a body that is not a point', async () => {
    const { send, take } = await startWorker();
    send({ type: 'setPaused', paused: true });
    send({ type: 'load', scenario: 'earth-moon' });
    take();
    send({ type: 'requestDoc', requestId: 1, view: { focus: 'Moon' } });
    const doc = ofType(take(), 'doc')[0].doc!;
    // A point body named Moon comes first; the focus is the real Moon after it.
    const pointMoon = { ...doc.bodies[1], point: true, p: [-4e8, 0, 0] as [number, number, number] };
    send({ type: 'loadDoc', doc: { ...doc, bodies: [doc.bodies[0], pointMoon, doc.bodies[1]] } });
    const loaded = ofType(take(), 'loaded')[0];
    expect(loaded.initialFocusId).toBe(loaded.bodies[2].id);

    // Only point bodies by that name: the base scenario's focus (Earth).
    send({ type: 'loadDoc', doc: { ...doc, bodies: [doc.bodies[0], pointMoon] } });
    const again = ofType(take(), 'loaded')[0];
    expect(again.initialFocusId).toBe(again.bodies[0].id);
  });

  it('serializes the scene (requestDoc) and loads it back (loadDoc)', async () => {
    const { send, take } = await startWorker();
    send({ type: 'setPaused', paused: true });
    send({ type: 'load', scenario: 'earth-moon' });
    const loaded = ofType(take(), 'loaded')[0];
    expect(loaded.scenario).toBe('earth-moon');

    send({ type: 'requestDoc', requestId: 7, view: { focus: 'Moon', distance: 5e8 } });
    const [answer] = ofType(take(), 'doc');
    expect(answer.requestId).toBe(7);
    const doc = answer.doc!;
    expect(doc).toMatchObject({ v: 1, scenario: 'earth-moon', time: 0, view: { focus: 'Moon', distance: 5e8 } });
    expect(doc.bodies.map((b) => b.name)).toEqual(['Earth', 'Moon']);

    // Two bodies named Moon: the first is the focus. The time and the base scenario's dt carry over.
    const moon2 = { ...doc.bodies[1], name: 'Moon', p: [-4e8, 0, 0] as [number, number, number] };
    send({ type: 'loadDoc', doc: { ...doc, time: 1e8, bodies: [...doc.bodies, moon2] } });
    const msgs = take();
    const again = ofType(msgs, 'loaded')[0];
    expect(again.scenario).toBe('earth-moon');
    expect(again.bodies.map((b) => b.name)).toEqual(['Earth', 'Moon', 'Moon']);
    expect(again.initialFocusId).toBe(again.bodies[1].id);
    expect(again.initialDistance).toBe(5e8);
    expect(ofType(msgs, 'rewindList')[0].entries).toEqual([{ index: expect.any(Number), time: 1e8 }]);
    vi.advanceTimersByTime(20);
    const frame = ofType(take(), 'frame')[0].frame;
    expect(frame.time).toBe(1e8);
    expect(frame.count).toBe(3);

    // Undo history does not survive a load.
    send({ type: 'undo' });
    expect(ofType(take(), 'restored')[0].bodies).toBeNull();

    // Round trip of the loaded scene: exact.
    send({ type: 'requestDoc', requestId: 8 });
    const back = ofType(take(), 'doc')[0].doc!;
    expect(back.bodies).toEqual([...doc.bodies, moon2]);
    expect(back.view).toBeUndefined();
  });

  it('passes star, style and point hints from scenarios and documents into the body infos', async () => {
    const { send, take } = await startWorker();
    send({ type: 'setPaused', paused: true });
    send({ type: 'load', scenario: 'binary-star' });
    const loaded = ofType(take(), 'loaded')[0];
    expect(loaded.bodies[0]).toMatchObject({ name: 'Star A', star: true, style: 'Sun' });
    send({ type: 'requestDoc', requestId: 1 });
    const doc = ofType(take(), 'doc')[0].doc!;
    doc.bodies[2].point = true;
    send({ type: 'loadDoc', doc });
    const again = ofType(take(), 'loaded')[0];
    expect(again.bodies[0]).toMatchObject({ star: true, style: 'Sun' });
    expect(again.bodies[2].point).toBe(true);
    expect(again.bodies[0].point).toBeUndefined();
  });

  it('stops with an error on an invalid document', async () => {
    const { send, take } = await startWorker();
    send({ type: 'loadDoc', doc: { v: 1, scenario: 'solar-system', time: 0, bodies: [] } });
    expect(ofType(take(), 'error')[0].message).toMatch(/bodies/);
  });
});
