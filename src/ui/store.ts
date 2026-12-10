import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { DAY } from '../physics/constants';
import type { CameraMode } from '../render/CameraController';
import type { OrbitsMode } from '../render/overlayObjects';
import type { ScaleMode, TrailFrame } from '../render/SceneView';
import type { HierarchyEntry, InspectData } from '../sim/inspect';
import type { BodyInfo } from '../sim/protocol';
import type { RewindEntryInfo } from '../sim/rewind';
import { balancesByDefault, templateById, type TemplateId } from '../scenarios/templates';
import { parseQuickBar, QUICK_BAR_KEY, togglePin } from './bodyCatalog';
import type { ScenarioId } from '../scenarios/types';
import { nextWarp } from './format';
import { IDLE, placementStep, type AimForecast, type Commit, type Placement, type PlacementEvent } from './placement';
import { acceptSample, smoothAchieved, snapWarp } from './warp';

export const INITIAL_WARP = DAY;

export interface Display {
  labels: boolean;
  trails: TrailFrame;
  scale: ScaleMode;
  /** G: polar grid around the locked body. */
  grid: boolean;
  /** H: habitable zones. */
  habitable: boolean;
  /** O: osculating orbits of every body, of the selected one (plus its predicted path), or none. */
  orbits: OrbitsMode;
}

const INITIAL_DISPLAY: Display = {
  labels: true, trails: 'origin', scale: 'visual', grid: false, habitable: false, orbits: 'off',
};
const NEXT_ORBITS: Record<OrbitsMode, OrbitsMode> = { off: 'all', all: 'selected', selected: 'off' };
const NEXT_TRAILS: Record<TrailFrame, TrailFrame> = { origin: 'parent', parent: 'focus', focus: 'off', off: 'origin' };

/**
 * UI state. React components read it with `useSim`; `App` mirrors it into `SimClient` and `SceneView`
 * (subscribing to changes) and feeds it from them at no more than 4 Hz, so no React render runs per frame.
 */
export interface SimState {
  /** Requested simulated seconds per real second (snapped to a ladder rung within ±3%). */
  warp: number;
  paused: boolean;
  /** EMA of the achieved warp; null while paused and until the first sample after a warp or pause change. */
  achievedWarp: number | null;
  /** Simulated seconds since J2000. */
  time: number;
  /**
   * The body the camera locks on (follows). In free or landed camera mode, the last one locked: Esc flies
   * back to it, and new bodies are placed around it.
   */
  lockedId: number | null;
  /** Bumped by every user request to lock (`lock`), even on the body already locked: `App` flies there. */
  lockRequest: number;
  /** As the view reports it. */
  cameraMode: CameraMode;
  /** K: the locked camera rotates with the locked body's orbit (as the view reports it). */
  rotating: boolean;
  setRotating(on: boolean): void;
  /** Bumped by the K key and the HUD button: `App` toggles the view's rotating frame. */
  rotatingRequest: number;
  requestRotating(): void;
  /** The body in the inspector. A click selects without moving the camera; locking selects too. */
  selectedId: number | null;
  display: Display;
  /** Static data of every body of the loaded scenario (bodies removed later stay listed). */
  bodies: ReadonlyMap<number, BodyInfo>;
  /** Massive bodies and their parents, children ordered by distance (as the worker sends them). */
  hierarchy: readonly HierarchyEntry[];
  /** Live data for the selected body, or null until it arrives. */
  inspect: InspectData | null;
  error: string | null;
  /** Placing a new body (see placement.ts). */
  placement: Placement;
  /**
   * Balance momentum when the body being placed is added (the rest of the system takes the opposite
   * momentum, so nothing drifts). Set when a placement starts (on for stars and stellar remnants,
   * `balancesByDefault`); M toggles it.
   */
  balance: boolean;
  toggleBalance(): void;
  /** Why a placement ended without the user asking (e.g. its reference body was deleted); null if none. */
  placementNotice: string | null;
  /** What the latest prediction of the current aim says (orbit, escape, impact); null outside an aim. */
  aimForecast: AimForecast | null;
  setAimForecast(f: AimForecast | null): void;

  /** The loaded scenario, or the base scenario of a loaded scene; null before the first load. */
  scenario: ScenarioId | null;
  setScenario(id: ScenarioId): void;
  /** A shared link that could not be loaded (shown with a "load the default" button); null if none. */
  linkError: string | null;
  setLinkError(message: string | null): void;
  /** The worker's rewind snapshots, oldest first. */
  rewind: readonly RewindEntryInfo[];
  setRewind(entries: readonly RewindEntryInfo[]): void;
  setWarp(warp: number): void;
  stepWarp(dir: 1 | -1): void;
  togglePause(): void;
  setPaused(paused: boolean): void;
  /**
   * A 4 Hz sample of the latest frame, received at `receivedAt` (ms, the store's clock). The time is always
   * taken. The achieved warp counts only from a new frame received SAMPLE_SETTLE_MS after the last warp or
   * pause change (`acceptSample`), and only if > 0 (a paused or idle frame is not a sample).
   */
  setStats(time: number, achievedWarp: number, receivedAt: number): void;
  setDisplay(change: Partial<Display>): void;
  toggleLabels(): void;
  cycleTrails(): void;
  toggleScale(): void;
  /** Flips one of the boolean overlays (grid, habitable zones). */
  toggleOverlay(key: 'grid' | 'habitable'): void;
  /** O: orbits of every body → of the selected body only → none. */
  cycleOrbits(): void;
  /** A scenario loaded: new bodies, lock and selection on the initial body, no hierarchy or inspection yet. */
  loaded(bodies: readonly BodyInfo[], lockedId: number): void;
  /**
   * The user asks to lock the camera on a body (double click, tree row, inspector, a new body): selects it
   * and bumps `lockRequest`, so the view flies there even if it is the locked body (from free mode).
   */
  lock(id: number): void;
  /**
   * `SceneView` reports the locked body. A user lock also selects it. An automatic one (`auto`: the fallback
   * after the locked body vanished, or the survivor of a merge) selects it only if something is selected,
   * so it does not reopen an inspector the user closed.
   */
  locked(id: number, auto?: boolean): void;
  setCameraMode(mode: CameraMode): void;
  select(id: number | null): void;
  receiveHierarchy(entries: readonly HierarchyEntry[]): void;
  /**
   * An inspect message. Data for another body than the selected one is stale and ignored. Null means the
   * selected body is gone, unless `present(selectedId)` says it is still in the frames: then the null is
   * a stale reply to an earlier deselect, and is ignored.
   */
  receiveInspect(data: InspectData | null, present: (id: number) => boolean): void;
  bodyRemoved(id: number): void;
  /** A body created in the running simulation: listed with the others (the hierarchy follows from the worker). */
  bodyAdded(info: BodyInfo): void;
  /** Feeds the placement state machine; returns the body to create if the event commits one. */
  placementEvent(ev: PlacementEvent): Commit | null;
  setPlacementNotice(notice: string | null): void;
  /** Starts placing a body from `template`, relative to the locked body. */
  startPlacement(template: TemplateId): void;
  cancelPlacement(): void;
  /** A template hotkey (1–8) or palette button: start placing it, or cancel if it is the one being placed. */
  toggleTemplate(template: TemplateId): void;
  /** Tab: the whole UI (panels, palette, time bar) is hidden. */
  uiHidden: boolean;
  toggleUi(): void;
  /** Texture loads in flight (the loading indicator shows while there are any, or before the first load). */
  texturesPending: number;
  setTexturesPending(n: number): void;
  /** F1 or ?: the help overlay with every binding. */
  helpOpen: boolean;
  setHelp(open: boolean): void;
  /** N or the palette's Add button: the catalog of every template. */
  catalogOpen: boolean;
  setCatalog(open: boolean): void;
  /** The templates on the palette's quick bar, hotkeys 1–8 in order; saved in localStorage. */
  quickBar: readonly TemplateId[];
  /** Pins a template to the end of the quick bar or unpins it (a full bar takes no more). */
  togglePin(template: TemplateId): void;
  /** A short message at the bottom of the screen (deleted, undone, …); null for none. `seq` restarts its timer. */
  toast: { text: string; seq: number } | null;
  showToast(text: string | null): void;
  /**
   * After an undo, redo or rewind: `bodies` exist now. Their infos join the known ones; the selection is
   * kept if its body still exists, else cleared. With nothing selected, a selected body that a delete or an
   * earlier restore took away is selected again when it comes back (until the user selects another one).
   */
  restored(bodies: readonly BodyInfo[]): void;
  /** Keeps the first error: later ones are usually consequences. */
  setError(message: string): void;
}

type QuickBarStorage = Pick<Storage, 'getItem' | 'setItem'>;

interface StoreOptions {
  /** Clock for warp and pause changes, in the same ms as `setStats`'s receivedAt. */
  now?: () => number;
  /** Where the quick bar is kept: localStorage by default; null for none (the default bar, not saved). */
  storage?: QuickBarStorage | null;
}

/** localStorage, or null where it is missing or blocked (tests, private modes). */
function defaultStorage(): QuickBarStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function readQuickBar(storage: QuickBarStorage | null): TemplateId[] {
  try {
    return parseQuickBar(storage?.getItem(QUICK_BAR_KEY) ?? null);
  } catch {
    return parseQuickBar(null);
  }
}

export function createSimStore(opts: StoreOptions = {}): StoreApi<SimState> {
  const now = opts.now ?? (() => performance.now());
  const storage = opts.storage === undefined ? defaultStorage() : opts.storage;
  /** When the warp or pause last changed, and the receive time of the last frame sampled. */
  let changedAt = -Infinity;
  let sampledAt: number | null = null;
  /** The selected body that a delete or restore took away, to select again if an undo brings it back. */
  let lostSelection: number | null = null;
  return createStore<SimState>()((set, get) => ({
    warp: INITIAL_WARP,
    paused: false,
    achievedWarp: null,
    time: 0,
    lockedId: null,
    lockRequest: 0,
    cameraMode: 'locked',
    rotating: false,
    setRotating: (on) => set({ rotating: on }),
    rotatingRequest: 0,
    requestRotating: () => set((s) => ({ rotatingRequest: s.rotatingRequest + 1 })),
    selectedId: null,
    display: INITIAL_DISPLAY,
    bodies: new Map(),
    hierarchy: [],
    inspect: null,
    error: null,
    placement: IDLE,
    placementNotice: null,
    aimForecast: null,
    setAimForecast: (f) => set({ aimForecast: get().placement.mode === 'aiming' ? f : null }),
    balance: false,
    toggleBalance: () => set((s) => ({ balance: !s.balance })),
    toast: null,
    rewind: [],
    scenario: null,
    setScenario: (id) => set({ scenario: id }),
    linkError: null,
    setLinkError: (message) => set({ linkError: message }),

    setRewind: (entries) => set({ rewind: entries }),
    setWarp: (warp) => {
      const w = snapWarp(warp);
      if (w === get().warp) return;
      changedAt = now();
      set({ warp: w, achievedWarp: null });
    },
    stepWarp: (dir) => get().setWarp(nextWarp(get().warp, dir)),
    togglePause: () => {
      changedAt = now();
      set((s) => ({ paused: !s.paused, achievedWarp: null }));
    },
    setPaused: (paused) => {
      if (paused !== get().paused) get().togglePause();
    },
    setStats: (time, achieved, receivedAt) => {
      const s = get();
      const sample = !s.paused && achieved > 0 && acceptSample(receivedAt, changedAt, sampledAt);
      if (sample) sampledAt = receivedAt;
      set({ time, achievedWarp: sample ? smoothAchieved(s.achievedWarp, achieved) : s.achievedWarp });
    },
    setDisplay: (change) => set((s) => ({ display: { ...s.display, ...change } })),
    toggleLabels: () => get().setDisplay({ labels: !get().display.labels }),
    cycleTrails: () => get().setDisplay({ trails: NEXT_TRAILS[get().display.trails] }),
    toggleScale: () => get().setDisplay({ scale: get().display.scale === 'real' ? 'visual' : 'real' }),
    toggleOverlay: (key) => get().setDisplay({ [key]: !get().display[key] }),
    cycleOrbits: () => get().setDisplay({ orbits: NEXT_ORBITS[get().display.orbits] }),
    loaded: (bodies, lockedId) => {
      lostSelection = null;
      set({
        bodies: new Map(bodies.map((b) => [b.id, b])),
        lockedId,
        selectedId: lockedId,
        hierarchy: [],
        inspect: null,
        placement: IDLE,
      });
    },
    lock: (id) => {
      const s = get();
      lostSelection = null;
      set({
        lockedId: id, selectedId: id, lockRequest: s.lockRequest + 1,
        inspect: id === s.selectedId ? s.inspect : null,
      });
    },
    locked: (id, auto = false) => {
      const s = get();
      const selectedId = auto && s.selectedId === null ? null : id;
      if (id === s.lockedId && selectedId === s.selectedId) return;
      set({ lockedId: id, selectedId, inspect: selectedId === s.selectedId ? s.inspect : null });
    },
    setCameraMode: (mode) => set({ cameraMode: mode }),
    select: (id) => {
      if (id !== null) lostSelection = null;
      if (id !== get().selectedId) set({ selectedId: id, inspect: null });
    },
    receiveHierarchy: (entries) => set({ hierarchy: entries }),
    receiveInspect: (data, present) => {
      const sel = get().selectedId;
      if (data) {
        if (data.id === sel) set({ inspect: data });
      } else if (sel !== null && !present(sel)) {
        set({ selectedId: null, inspect: null });
      }
    },
    bodyRemoved: (id) =>
      set((s) => {
        if (s.selectedId === id) lostSelection = id;
        return {
          hierarchy: s.hierarchy.filter(([b]) => b !== id),
          ...(s.selectedId === id ? { selectedId: null, inspect: null } : {}),
        };
      }),
    placementEvent: (ev) => {
      const prev = get().placement;
      const { state, commit, notice } = placementStep(prev, ev);
      if (state !== prev) set({ placement: state });
      // A forecast belongs to one aim.
      if ((state.mode !== 'aiming' || prev.mode !== 'aiming') && get().aimForecast !== null) set({ aimForecast: null });
      if (ev.type === 'start') {
        const t = templateById(ev.template);
        set({ balance: t !== undefined && balancesByDefault(t) });
      }
      if (notice !== undefined) set({ placementNotice: notice });
      else if (ev.type === 'start' && get().placementNotice !== null) set({ placementNotice: null });
      return commit;
    },
    startPlacement: (template) => {
      get().placementEvent({ type: 'start', template, refId: get().lockedId });
    },
    setPlacementNotice: (notice) => set({ placementNotice: notice }),
    toggleTemplate: (template) => {
      const p = get().placement;
      if (p.mode !== 'idle' && p.template === template) get().cancelPlacement();
      else get().startPlacement(template);
    },
    uiHidden: false,
    toggleUi: () => set((s) => ({ uiHidden: !s.uiHidden })),
    texturesPending: 0,
    setTexturesPending: (n) => set({ texturesPending: n }),
    helpOpen: false,
    setHelp: (open) => set({ helpOpen: open }),
    catalogOpen: false,
    setCatalog: (open) => set({ catalogOpen: open }),
    quickBar: readQuickBar(storage),
    togglePin: (template) => {
      const quickBar = togglePin(get().quickBar, template);
      if (quickBar === get().quickBar) return;
      set({ quickBar });
      try {
        storage?.setItem(QUICK_BAR_KEY, JSON.stringify(quickBar));
      } catch {
        // Full or blocked storage: the bar still changes for this session.
      }
    },
    cancelPlacement: () => {
      get().placementEvent({ type: 'cancel' });
    },
    showToast: (text) => set((s) => ({ toast: text === null ? null : { text, seq: (s.toast?.seq ?? 0) + 1 } })),
    restored: (bodies) =>
      set((s) => {
        const known = new Map(s.bodies);
        for (const b of bodies) known.set(b.id, b);
        const exists = (id: number | null) => id !== null && bodies.some((b) => b.id === id);
        if (s.selectedId !== null) {
          if (exists(s.selectedId)) return { bodies: known };
          lostSelection = s.selectedId;
          return { bodies: known, selectedId: null, inspect: null };
        }
        if (exists(lostSelection)) {
          const selectedId = lostSelection;
          lostSelection = null;
          return { bodies: known, selectedId, inspect: null };
        }
        return { bodies: known };
      }),
    bodyAdded: (info) => set((s) => ({ bodies: new Map(s.bodies).set(info.id, info) })),
    setError: (message) => {
      if (get().error === null) set({ error: message });
    },
  }));
}

/** The app's store. */
export const simStore = createSimStore();

/** React hook: a slice of the app's store; the component re-renders when the slice changes. */
export function useSim<T>(selector: (s: SimState) => T): T {
  return useStore(simStore, selector);
}
