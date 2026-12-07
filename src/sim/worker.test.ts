import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FromWorker, LoadedMessage, ToWorker } from './protocol';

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
});
