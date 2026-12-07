import { describe, expect, it } from 'vitest';
import { DAY, YEAR } from '../physics/constants';
import type { InspectData } from '../sim/inspect';
import type { BodyInfo } from '../sim/protocol';
import { createSimStore, INITIAL_WARP } from './store';

const info = (id: number, name: string): BodyInfo => ({ id, name, color: '#fff', radius: 1, star: id === 1 });
const data = (id: number): InspectData => ({
  id, parentId: 1, mass: 1, radius: 1, density: 1, distanceToParent: 1, speedRelParent: 1, elements: null,
});

function loadedStore() {
  const store = createSimStore();
  store.getState().loaded([info(1, 'Sun'), info(2, 'Earth'), info(3, 'Moon')], 2);
  return store;
}

describe('sim store', () => {
  it('starts at 1 d/s, running, with the default display', () => {
    const s = createSimStore().getState();
    expect(s.warp).toBe(INITIAL_WARP);
    expect(INITIAL_WARP).toBe(DAY);
    expect(s.paused).toBe(false);
    expect(s.achievedWarp).toBeNull();
    expect(s.display).toEqual({ labels: true, trails: 'star', scale: 'visual' });
    expect(s.focusId).toBeNull();
    expect(s.selectedId).toBeNull();
  });

  it('snaps and clamps the warp, and steps the ladder', () => {
    const store = createSimStore();
    store.getState().setWarp(DAY * 1.02);
    expect(store.getState().warp).toBe(DAY);
    store.getState().setWarp(1e12);
    expect(store.getState().warp).toBe(10 * YEAR);
    store.getState().stepWarp(-1);
    expect(store.getState().warp).toBe(YEAR);
  });

  it('smooths the achieved warp and restarts it on warp, pause and idle samples', () => {
    const store = createSimStore();
    const st = () => store.getState();
    st().setStats(10, 100);
    expect(st().time).toBe(10);
    expect(st().achievedWarp).toBe(100);
    st().setStats(20, 200);
    expect(st().achievedWarp).toBeCloseTo(130, 12);
    st().setStats(30, 0); // a frame from before the warp took effect, or paused: no sample
    expect(st().achievedWarp).toBeCloseTo(130, 12);
    st().setWarp(YEAR);
    expect(st().achievedWarp).toBeNull();
    st().setStats(40, 500);
    st().togglePause();
    expect(st().paused).toBe(true);
    expect(st().achievedWarp).toBeNull();
    st().setStats(50, 500);
    expect(st().achievedWarp).toBeNull();
  });

  it('toggles and cycles the display', () => {
    const store = createSimStore();
    const st = () => store.getState();
    st().toggleLabels();
    expect(st().display.labels).toBe(false);
    st().cycleTrails();
    expect(st().display.trails).toBe('focus');
    st().cycleTrails();
    expect(st().display.trails).toBe('off');
    st().toggleScale();
    expect(st().display.scale).toBe('real');
  });

  it('loads bodies, focusing and selecting the initial body and clearing old data', () => {
    const store = loadedStore();
    store.getState().receiveHierarchy([[1, null], [2, 1]]);
    store.getState().loaded([info(7, 'A')], 7);
    const s = store.getState();
    expect([...s.bodies.keys()]).toEqual([7]);
    expect(s.focusId).toBe(7);
    expect(s.selectedId).toBe(7);
    expect(s.hierarchy).toEqual([]);
    expect(s.inspect).toBeNull();
  });

  it('a focus change also selects the body', () => {
    const store = loadedStore();
    store.getState().focus(3);
    expect(store.getState().focusId).toBe(3);
    expect(store.getState().selectedId).toBe(3);
  });

  it('select changes only the selection and drops the old inspection', () => {
    const store = loadedStore();
    store.getState().receiveInspect(data(2), () => true);
    store.getState().select(3);
    expect(store.getState().focusId).toBe(2);
    expect(store.getState().selectedId).toBe(3);
    expect(store.getState().inspect).toBeNull();
    store.getState().select(null);
    expect(store.getState().selectedId).toBeNull();
  });

  it('ignores inspect data for a body that is no longer selected', () => {
    const store = loadedStore();
    store.getState().receiveInspect(data(3), () => true);
    expect(store.getState().inspect).toBeNull();
    store.getState().receiveInspect(data(2), () => true);
    expect(store.getState().inspect).toEqual(data(2));
  });

  it('inspect null clears the selection only if the selected body is gone', () => {
    const store = loadedStore();
    store.getState().receiveInspect(data(2), () => true);
    // A stale null (from an earlier deselect) while Earth is still in the frames: ignored.
    store.getState().receiveInspect(null, () => true);
    expect(store.getState().selectedId).toBe(2);
    expect(store.getState().inspect).toEqual(data(2));
    store.getState().receiveInspect(null, (id) => id !== 2);
    expect(store.getState().selectedId).toBeNull();
    expect(store.getState().inspect).toBeNull();
  });

  it('bodyRemoved drops the body from the hierarchy and the selection', () => {
    const store = loadedStore();
    store.getState().receiveHierarchy([[1, null], [2, 1], [3, 2]]);
    store.getState().receiveInspect(data(2), () => true);
    store.getState().bodyRemoved(2);
    const s = store.getState();
    expect(s.hierarchy).toEqual([[1, null], [3, 2]]);
    expect(s.selectedId).toBeNull();
    expect(s.inspect).toBeNull();
    store.getState().focus(3);
    store.getState().bodyRemoved(1);
    expect(store.getState().selectedId).toBe(3);
  });

  it('keeps the first error', () => {
    const store = createSimStore();
    store.getState().setError('a');
    store.getState().setError('b');
    expect(store.getState().error).toBe('a');
  });
});
