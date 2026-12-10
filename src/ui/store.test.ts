import { describe, expect, it } from 'vitest';
import { DAY, YEAR } from '../physics/constants';
import type { InspectData } from '../sim/inspect';
import type { BodyInfo } from '../sim/protocol';
import { createSimStore, INITIAL_WARP } from './store';
import { DEFAULT_QUICK_BAR, QUICK_BAR_KEY } from './bodyCatalog';

const info = (id: number, name: string): BodyInfo => ({ id, name, color: '#fff', radius: 1, star: id === 1 });
const data = (id: number): InspectData => ({
  id, parentId: 1, mass: 1, radius: 1, locked: false, density: 1, distanceToParent: 1, speedRelParent: 1, elements: null,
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
    expect(s.display).toEqual({
      labels: true, trails: 'origin', scale: 'visual', grid: false, habitable: false, orbits: 'all',
    });
    expect(s.lockedId).toBeNull();
    expect(s.selectedId).toBeNull();
  });

  it('snaps and clamps the warp, and steps the ladder', () => {
    const store = createSimStore();
    store.getState().setWarp(DAY * 1.02);
    expect(store.getState().warp).toBe(DAY);
    store.getState().setWarp(1e16);
    expect(store.getState().warp).toBe(1e7 * YEAR);
    store.getState().stepWarp(-1);
    expect(store.getState().warp).toBe(1e6 * YEAR);
  });

  it('smooths the achieved warp and restarts it on warp, pause and idle samples', () => {
    let now = 0;
    const store = createSimStore({ now: () => now });
    const st = () => store.getState();
    st().setStats(10, 100, 1000);
    expect(st().time).toBe(10);
    expect(st().achievedWarp).toBe(100);
    st().setStats(20, 200, 1250);
    expect(st().achievedWarp).toBeCloseTo(130, 12);
    st().setStats(30, 0, 1500); // a paused or idle frame: no sample
    expect(st().achievedWarp).toBeCloseTo(130, 12);
    now = 2000;
    st().setWarp(YEAR);
    expect(st().achievedWarp).toBeNull();
    now = 2300;
    st().togglePause();
    expect(st().paused).toBe(true);
    expect(st().achievedWarp).toBeNull();
    st().setStats(50, 500, 2500);
    expect(st().achievedWarp).toBeNull();
  });

  it('ignores achieved samples from frames received before or just after a warp change, and repeated frames', () => {
    let now = 0;
    const store = createSimStore({ now: () => now });
    const st = () => store.getState();
    st().setStats(1, DAY, 500);
    now = 1000;
    st().setWarp(YEAR); // the worker still sends frames at 1 d/s for a moment
    st().setStats(2, DAY, 900); // received before the change
    st().setStats(3, DAY, 1050); // produced before the worker applied it
    expect(st().achievedWarp).toBeNull();
    expect(st().time).toBe(3);
    st().setStats(4, YEAR, 1200);
    expect(st().achievedWarp).toBe(YEAR);
    st().setStats(4, 0.5 * YEAR, 1200); // the same frame again (no new frame in 250 ms)
    expect(st().achievedWarp).toBe(YEAR);
  });

  it('toggles and cycles the display', () => {
    const store = createSimStore();
    const st = () => store.getState();
    st().toggleLabels();
    expect(st().display.labels).toBe(false);
    st().cycleTrails();
    expect(st().display.trails).toBe('parent');
    st().cycleTrails();
    expect(st().display.trails).toBe('focus');
    st().cycleTrails();
    expect(st().display.trails).toBe('off');
    st().cycleTrails();
    expect(st().display.trails).toBe('origin');
    st().toggleScale();
    expect(st().display.scale).toBe('real');
    st().cycleOrbits();
    expect(st().display.orbits).toBe('selected');
    st().cycleOrbits();
    expect(st().display.orbits).toBe('off');
    st().cycleOrbits();
    expect(st().display.orbits).toBe('all');
    for (const k of ['grid', 'habitable'] as const) {
      st().toggleOverlay(k);
      expect(st().display[k]).toBe(true);
      st().toggleOverlay(k);
      expect(st().display[k]).toBe(false);
    }
  });

  it('loads bodies, locking and selecting the initial body and clearing old data', () => {
    const store = loadedStore();
    store.getState().receiveHierarchy([[1, null], [2, 1]]);
    store.getState().loaded([info(7, 'A')], 7);
    const s = store.getState();
    expect([...s.bodies.keys()]).toEqual([7]);
    expect(s.lockedId).toBe(7);
    expect(s.selectedId).toBe(7);
    expect(s.hierarchy).toEqual([]);
    expect(s.inspect).toBeNull();
  });

  it('a lock request locks and selects, and is counted even for the locked body', () => {
    const store = loadedStore();
    const r0 = store.getState().lockRequest;
    store.getState().lock(3);
    expect(store.getState().lockedId).toBe(3);
    expect(store.getState().selectedId).toBe(3);
    expect(store.getState().lockRequest).toBe(r0 + 1);
    store.getState().lock(3); // again (the camera may be free now): the view must fly back
    expect(store.getState().lockRequest).toBe(r0 + 2);
  });

  it('the view reports a lock: it selects the body too, without a new request', () => {
    const store = loadedStore();
    const r0 = store.getState().lockRequest;
    store.getState().locked(3);
    expect(store.getState().lockedId).toBe(3);
    expect(store.getState().selectedId).toBe(3);
    expect(store.getState().lockRequest).toBe(r0);
  });

  it('a fallback lock re-selects only if something was selected', () => {
    const store = loadedStore();
    store.getState().select(null); // the inspector was closed
    store.getState().locked(3, true);
    expect(store.getState().lockedId).toBe(3);
    expect(store.getState().selectedId).toBeNull();
    store.getState().select(2);
    store.getState().locked(1, true);
    expect(store.getState().lockedId).toBe(1);
    expect(store.getState().selectedId).toBe(1);
    store.getState().select(null);
    store.getState().lock(2); // a user lock (double click) opens it again
    expect(store.getState().selectedId).toBe(2);
  });

  it('tracks the camera mode the view reports', () => {
    const store = loadedStore();
    expect(store.getState().cameraMode).toBe('locked');
    store.getState().setCameraMode('free');
    expect(store.getState().cameraMode).toBe('free');
  });

  it('select changes only the selection and drops the old inspection', () => {
    const store = loadedStore();
    store.getState().receiveInspect(data(2), () => true);
    store.getState().select(3);
    expect(store.getState().lockedId).toBe(2); // a click selects without moving the camera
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
    store.getState().lock(3);
    store.getState().bodyRemoved(1);
    expect(store.getState().selectedId).toBe(3);
  });

  it('bodyAdded lists the new body, keeping the others and the selection', () => {
    const store = loadedStore();
    const before = store.getState().bodies;
    store.getState().bodyAdded(info(9, 'Rocky planet 1'));
    const s = store.getState();
    expect(s.bodies).not.toBe(before);
    expect(s.bodies.get(9)?.name).toBe('Rocky planet 1');
    expect(s.bodies.size).toBe(4);
    expect(s.selectedId).toBe(2);
    expect(s.lockedId).toBe(2);
  });

  it('places a body relative to the locked body: start, aim, commit; a reload cancels', () => {
    const store = loadedStore();
    expect(store.getState().placement).toEqual({ mode: 'idle' });
    store.getState().startPlacement('rocky-planet');
    expect(store.getState().placement).toEqual({ mode: 'placing', template: 'rocky-planet', refId: 2, ghost: null, missed: false });
    store.getState().placementEvent({ type: 'move', point: [1, 2, 0], screen: [0, 0] });
    expect(store.getState().placementEvent({ type: 'circular' })).toEqual({
      template: 'rocky-planet', refId: 2, position: [1, 2, 0], velocity: 'circular',
    });
    expect(store.getState().placement.mode).toBe('idle');

    store.getState().startPlacement('moon');
    store.getState().cancelPlacement();
    expect(store.getState().placement.mode).toBe('idle');
    store.getState().startPlacement('moon');
    store.getState().loaded([info(1, 'Sun')], 1);
    expect(store.getState().placement.mode).toBe('idle');
  });

  it('keeps the aim forecast only while aiming, for that aim', () => {
    const store = loadedStore();
    const f = { centerId: 2, bound: true, impactId: null };
    store.getState().setAimForecast(f);
    expect(store.getState().aimForecast).toBeNull();
    store.getState().startPlacement('moon');
    store.getState().placementEvent({ type: 'down', point: [1, 2, 0], screen: [0, 0] });
    store.getState().setAimForecast(f);
    expect(store.getState().aimForecast).toEqual(f);
    store.getState().placementEvent({ type: 'move', point: [1, 9, 0], screen: [0, 50] });
    expect(store.getState().aimForecast).toEqual(f);
    store.getState().cancelPlacement();
    expect(store.getState().aimForecast).toBeNull();
  });

  it('balances momentum by default for stars and stellar remnants, and M toggles it', () => {
    const remnants = loadedStore();
    for (const id of ['black-hole', 'neutron-star', 'white-dwarf'] as const) {
      remnants.getState().startPlacement(id);
      expect(remnants.getState().balance, id).toBe(true);
    }
    remnants.getState().startPlacement('tesla-roadster');
    expect(remnants.getState().balance).toBe(false);

    const store = loadedStore();
    store.getState().startPlacement('sun-like');
    expect(store.getState().balance).toBe(true);
    store.getState().toggleBalance();
    expect(store.getState().balance).toBe(false);
    store.getState().startPlacement('rocky-planet');
    expect(store.getState().balance).toBe(false);
    store.getState().startPlacement('red-dwarf');
    expect(store.getState().balance).toBe(true);
  });

  it('a template hotkey starts placing it, or cancels when it is the one being placed', () => {
    const store = loadedStore();
    store.getState().toggleTemplate('moon');
    expect(store.getState().placement).toMatchObject({ mode: 'placing', template: 'moon', refId: 2 });
    store.getState().toggleTemplate('asteroid');
    expect(store.getState().placement).toMatchObject({ mode: 'placing', template: 'asteroid' });
    store.getState().toggleTemplate('asteroid');
    expect(store.getState().placement.mode).toBe('idle');
  });

  it('toggles the hidden UI and the help overlay', () => {
    const store = createSimStore();
    expect(store.getState().uiHidden).toBe(false);
    store.getState().toggleUi();
    expect(store.getState().uiHidden).toBe(true);
    store.getState().setHelp(true);
    expect(store.getState().helpOpen).toBe(true);
  });

  it('shows a notice when the placement is cancelled for the user, and clears it on the next start', () => {
    const store = loadedStore();
    store.getState().startPlacement('moon');
    store.getState().placementEvent({ type: 'refGone', id: 2, survivorId: null });
    expect(store.getState().placement.mode).toBe('idle');
    expect(store.getState().placementNotice).toMatch(/gone/);
    store.getState().startPlacement('moon');
    expect(store.getState().placementNotice).toBeNull();
    store.getState().setPlacementNotice('x');
    expect(store.getState().placementNotice).toBe('x');
    store.getState().setPlacementNotice(null);
    expect(store.getState().placementNotice).toBeNull();
  });

  it('keeps the first error', () => {
    const store = createSimStore();
    store.getState().setError('a');
    store.getState().setError('b');
    expect(store.getState().error).toBe('a');
  });

  it('after an undo or redo, learns the bodies that came back and keeps the selection only if it exists', () => {
    const store = loadedStore();
    const st = () => store.getState();
    st().select(2);
    st().restored([info(1, 'Sun'), info(2, 'B'), info(9, 'New')]);
    expect(st().selectedId).toBe(2);
    expect(st().bodies.get(9)?.name).toBe('New');
    st().restored([info(1, 'Sun')]);
    expect(st().selectedId).toBeNull();
    expect(st().bodies.has(9)).toBe(true); // known bodies stay listed, like removed ones
  });

  it('an undo that brings back the selected body that was removed selects it again', () => {
    const store = loadedStore();
    const st = () => store.getState();
    st().select(3);
    st().bodyRemoved(3);
    expect(st().selectedId).toBeNull();
    st().restored([info(1, 'Sun'), info(2, 'Earth')]); // another undo: the Moon is still gone
    expect(st().selectedId).toBeNull();
    st().restored([info(1, 'Sun'), info(2, 'Earth'), info(3, 'Moon')]);
    expect(st().selectedId).toBe(3);
    // A selection lost to an undo (the body did not exist yet) comes back with the redo.
    st().restored([info(1, 'Sun'), info(2, 'Earth')]);
    expect(st().selectedId).toBeNull();
    st().restored([info(1, 'Sun'), info(2, 'Earth'), info(3, 'Moon')]);
    expect(st().selectedId).toBe(3);
    // Selecting something else forgets it.
    st().bodyRemoved(3);
    st().select(1);
    st().restored([info(1, 'Sun'), info(2, 'Earth'), info(3, 'Moon')]);
    expect(st().selectedId).toBe(1);
    st().bodyRemoved(1);
    st().loaded([info(1, 'Sun'), info(2, 'Earth')], 2);
    st().select(null);
    st().restored([info(1, 'Sun'), info(2, 'Earth')]);
    expect(st().selectedId).toBeNull();
  });

  it('sets the pause directly and keeps the rewind entries', () => {
    const store = createSimStore();
    store.getState().setPaused(true);
    expect(store.getState().paused).toBe(true);
    store.getState().setPaused(true);
    expect(store.getState().paused).toBe(true);
    store.getState().setPaused(false);
    expect(store.getState().paused).toBe(false);
    expect(store.getState().rewind).toEqual([]);
    expect(store.getState().scenario).toBeNull();
    store.getState().setScenario('small-galaxy');
    expect(store.getState().scenario).toBe('small-galaxy');
    store.getState().setLinkError('bad link');
    expect(store.getState().linkError).toBe('bad link');
    store.getState().setLinkError(null);
    expect(store.getState().linkError).toBeNull();
    store.getState().setRewind([{ index: 1, time: 0 }, { index: 2, time: 5 }]);
    expect(store.getState().rewind).toEqual([{ index: 1, time: 0 }, { index: 2, time: 5 }]);
  });

  it('shows toasts with a fresh sequence number each time, and clears them', () => {
    const store = createSimStore();
    store.getState().showToast('a');
    const first = store.getState().toast!;
    store.getState().showToast('a');
    expect(store.getState().toast!.seq).toBe(first.seq + 1);
    store.getState().showToast(null);
    expect(store.getState().toast).toBeNull();
  });
});

describe('quick bar and catalog', () => {
  const memory = () => {
    const items = new Map<string, string>();
    return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), items };
  };

  it('starts with the default bar, pins and unpins, and saves each change', () => {
    const storage = memory();
    const store = createSimStore({ storage });
    expect(store.getState().quickBar).toEqual(DEFAULT_QUICK_BAR);
    store.getState().togglePin('comet');
    expect(store.getState().quickBar).not.toContain('comet');
    store.getState().togglePin('tesla-roadster');
    expect(store.getState().quickBar.at(-1)).toBe('tesla-roadster');
    expect(JSON.parse(storage.items.get(QUICK_BAR_KEY)!)).toEqual(store.getState().quickBar);
    // A new session reads it back.
    expect(createSimStore({ storage }).getState().quickBar).toEqual(store.getState().quickBar);
  });

  it('works without storage, and survives storage that throws', () => {
    expect(createSimStore({ storage: null }).getState().quickBar).toEqual(DEFAULT_QUICK_BAR);
    const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } };
    const store = createSimStore({ storage: broken });
    expect(store.getState().quickBar).toEqual(DEFAULT_QUICK_BAR);
    store.getState().togglePin('comet');
    expect(store.getState().quickBar).not.toContain('comet');
  });

  it('opens and closes the catalog', () => {
    const store = createSimStore({ storage: null });
    expect(store.getState().catalogOpen).toBe(false);
    store.getState().setCatalog(true);
    expect(store.getState().catalogOpen).toBe(true);
  });
});
