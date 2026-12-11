import { useCallback, useEffect, useRef, useState } from 'react';
import { SceneView } from './render/SceneView';
import { catalogEntry } from './scenarios/catalog';
import type { ScenarioId } from './scenarios/types';
import { SimClient } from './sim/client';
import { PATH_INTERVAL_MS } from './sim/prediction';
import type { FrameSnapshot } from './sim/protocol';
import type { SceneDoc } from './sim/sceneDoc';
import { BodyTree } from './ui/BodyTree';
import { Hud, KeyHint, ShowUiButton } from './ui/Hud';
import { Inspector, type BodyEdit } from './ui/Inspector';
import { Catalog } from './ui/Catalog';
import { Palette } from './ui/Palette';
import { ScenarioMenu } from './ui/ScenarioMenu';
import { SceneMenu, type SceneActions } from './ui/SceneMenu';
import { previousRewindEntry, rewindFrom, sceneFromHash, type PendingRewind } from './ui/sceneIO';
import { Help } from './ui/Help';
import { Loading } from './ui/Loading';
import { editAction, fieldOwnsKey, keyAction, templateHotkey, type KeyAction } from './ui/keys';
import { templateForHotkey } from './ui/placement';
import { attachPlacement, type PlacementInput } from './ui/placementInput';
import { simStore, useSim, type Display, type SimState } from './ui/store';
import { TimeBar } from './ui/TimeBar';
import { Toast } from './ui/Toast';
import { editToast, isTouchOnly, usePhoneLayout } from './ui/layout';
import { PhoneHud } from './ui/PhoneHud';

const HUD_REFRESH_MS = 250;
/** How long a just-added, selected body may be missing from the frames before the selection is dropped. */
const NEW_BODY_GRACE_MS = 1000;

/**
 * The scene of the page's `#scene=` link, if any. The hash is then cleared, so the address bar does not keep
 * showing a scene that is no longer the one on screen (and pasting the same link again is a change).
 */
function takeLink(): ReturnType<typeof sceneFromHash> {
  const link = sceneFromHash(window.location.hash);
  if (link) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return link;
}
/** The link the app started with, read once (not in an effect, which StrictMode runs twice). */
const START_LINK = takeLink();
const NO_WEBGL = 'WebGL is not available in this browser.';

/** three.js needs WebGL 2. Probed once, on a throwaway canvas, before the scene is built. */
function hasWebGL2(): boolean {
  try {
    return document.createElement('canvas').getContext('webgl2') !== null;
  } catch {
    return false;
  }
}

function applyDisplay(view: SceneView, d: Display): void {
  view.showLabels = d.labels;
  view.trailFrame = d.trails;
  view.scaleMode = d.scale;
  view.showGrid = d.grid;
  view.showHabitable = d.habitable;
  view.showOrbits = d.orbits;
}

/** The orbits stream feeds the orbit paths and the stars' masses for the habitable zones. */
const wantsOrbits = (d: Display) => d.orbits !== 'off' || d.habitable;

/** True if the frame contains body `id` (O(n), called at most a few times per second). */
/** Saves a data URL as a file. */
function download(dataUrl: string, name: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = name;
  a.click();
}

/** "orbital-sandbox-2026-12-08-14-03-27.png", in local time. */
function screenshotName(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `orbital-sandbox-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}.png`;
}

function frameHas(frame: FrameSnapshot | null, id: number): boolean {
  return frame !== null && frame.ids.includes(id);
}

const KEY_HANDLERS: Record<
  Exclude<KeyAction, 'land' | 'cancel' | 'delete' | 'hideUi' | 'screenshot' | 'rewind'>, (s: SimState) => void
> = {
  pause: (s) => s.togglePause(),
  slower: (s) => s.stepWarp(-1),
  faster: (s) => s.stepWarp(1),
  labels: (s) => s.toggleLabels(),
  trails: (s) => s.cycleTrails(),
  scale: (s) => s.toggleScale(),
  grid: (s) => s.toggleOverlay('grid'),
  habitable: (s) => s.toggleOverlay('habitable'),
  orbits: (s) => s.cycleOrbits(),
  help: (s) => s.setHelp(!s.helpOpen),
  catalog: (s) => s.setCatalog(!s.catalogOpen),
  rotating: (s) => s.requestRotating(),
  balance: (s) => {
    if (s.placement.mode !== 'idle') s.toggleBalance();
  },
};

/**
 * Bridges the store with the simulation worker (`SimClient`) and the 3D view (`SceneView`): store changes
 * become worker commands and view setters; worker messages, view focus changes and a 4 Hz frame sample go
 * into the store. The render loop runs outside React.
 */
export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const clientRef = useRef<SimClient | null>(null);
  const placementRef = useRef<PlacementInput | null>(null);
  const viewRef = useRef<SceneView | null>(null);
  const [webgl] = useState(hasWebGL2);
  const storeError = useSim((s) => s.error);
  const linkError = useSim((s) => s.linkError);
  const uiHidden = useSim((s) => s.uiHidden);
  const phone = usePhoneLayout();
  const error = webgl ? storeError : NO_WEBGL;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !webgl) return;
    const store = simStore;
    let view: SceneView;
    try {
      view = new SceneView(canvas);
    } catch (err) {
      // The probe passed but the renderer still failed (for example a blocklisted GPU).
      console.error(err);
      store.getState().setError(NO_WEBGL);
      return;
    }
    applyDisplay(view, store.getState().display);
    // Set by the cleanup. A terminated worker can still have a message in flight, and StrictMode runs this
    // effect twice, so nothing below may touch the view after it was disposed.
    let disposed = false;
    let justAdded: { id: number; at: number } | null = null;
    // A body announced by `bodyAdded` that may not be in the frames yet.
    const isJustAdded = (id: number) =>
      justAdded !== null && justAdded.id === id && performance.now() - justAdded.at < NEW_BODY_GRACE_MS;
    const client = new SimClient();
    clientRef.current = client;
    viewRef.current = view;
    view.onFocusChange = (id, auto) => {
      if (!disposed) store.getState().locked(id, auto);
    };
    // A click selects (the inspector) without moving the camera; a click on the selected body, or a double
    // click, flies there and locks the camera on it (as Universe Sandbox).
    view.onBodyClick = (id, double) => {
      if (disposed) return;
      const s = store.getState();
      if (double || id === s.selectedId) s.lock(id);
      else s.select(id);
    };
    // A click on empty space deselects.
    view.onEmptyClick = () => {
      if (!disposed) store.getState().select(null);
    };
    view.onCameraModeChange = (mode) => {
      if (!disposed) store.getState().setCameraMode(mode);
    };
    view.onRotatingChange = (on) => {
      if (!disposed) store.getState().setRotating(on);
    };
    view.onTrailConfig = (mode, focusId, epoch) => {
      if (!disposed) client.send({ type: 'setTrails', mode, focusId, epoch });
    };
    client.onTrail = (records, epoch) => {
      if (!disposed) view.addTrailRecords(records, epoch);
    };
    view.onTexturesPending = (n) => {
      if (!disposed) store.getState().setTexturesPending(n);
    };
    store.getState().setTexturesPending(view.texturesPending);
    client.onLoaded = (msg) => {
      if (disposed) return;
      view.setBodies(msg.bodies);
      // setView reports the lock to the store before `loaded`; `loaded` sets the lock without a lock request,
      // so no flight starts.
      view.setView(msg.initialFocusId, msg.initialDistance);
      store.getState().loaded(msg.bodies, msg.initialFocusId);
      store.getState().setScenario(msg.scenario);
      // Whatever loaded the scene (the overlay's button, the scenario menu, a slot, a file, another link),
      // a bad link's overlay is over.
      store.getState().setLinkError(null);
      // `load` cleared the worker's selection, and a select sent before it got no reply.
      client.send({ type: 'select', id: store.getState().selectedId });
    };
    client.onError = (message) => {
      if (!disposed) store.getState().setError(`Simulation error: ${message}`);
    };
    client.onHierarchy = (entries) => {
      if (disposed) return;
      view.setParents(entries);
      store.getState().receiveHierarchy(entries);
    };
    client.onInspect = (data) => {
      if (disposed) return;
      store.getState().receiveInspect(data, (id) => frameHas(client.latest, id) || isJustAdded(id));
      path.changed = true;
    };
    // The selected body's predicted path while O is on (all or selected): refreshed at most every
    // PATH_INTERVAL_MS, when time moved or the body was edited (an inspect message), at once for a new selection.
    const path = { id: null as number | null, at: -Infinity, time: NaN, changed: false };
    const wantsPath = (s: SimState) => (s.display.orbits !== 'off' ? s.selectedId : null);
    const updatePath = (now: number) => {
      const s = store.getState();
      const id = wantsPath(s);
      if (id !== path.id) {
        view.setPath(null);
        path.id = id;
        path.at = -Infinity;
      }
      const time = client.latest?.time ?? NaN;
      if (id === null || now - path.at < PATH_INTERVAL_MS || (time === path.time && !path.changed)) return;
      client.predictPath(id);
      path.at = now;
      path.time = time;
      path.changed = false;
    };
    client.onPath = (msg) => {
      if (disposed || msg.id !== wantsPath(store.getState())) return;
      view.setPath({ points: msg.points, refId: msg.parentId, impact: msg.impactId !== null });
    };
    const placement = attachPlacement(canvas, view, client, store);
    placementRef.current = placement;
    client.onBodyRemoved = (id) => {
      if (disposed) return;
      const name = store.getState().bodies.get(id)?.name ?? 'body';
      store.getState().bodyRemoved(id);
      placement.onBodyRemoved(id);
      // Only the user deletes bodies (removeBody).
      store.getState().showToast(editToast('delete', isTouchOnly(), name));
    };
    client.onRestored = (action, bodies) => {
      if (disposed) return;
      const s = store.getState();
      if (!bodies) {
        s.showToast(action === 'undo' ? 'Nothing to undo' : 'Nothing to redo');
        return;
      }
      // The worker paused itself after a rewind.
      if (action === 'rewind') s.setPaused(true);
      // Bodies that the undo or redo took away: a placement around one of them ends.
      const now = new Set(bodies.map((b) => b.id));
      for (const id of s.bodies.keys()) if (!now.has(id) && frameHas(client.latest, id)) placement.onBodyRemoved(id);
      view.syncBodies(bodies);
      s.restored(bodies);
      s.showToast(editToast(action, isTouchOnly()));
    };
    client.onRewindList = (entries) => {
      if (!disposed) store.getState().setRewind(entries);
    };
    client.onPrediction = (msg) => {
      if (!disposed) placement.onPrediction(msg);
    };
    client.onBodyAdded = (info) => {
      if (disposed) return;
      view.addBody(info);
      store.getState().bodyAdded(info);
      // Only the placement creates bodies: select the new one, but keep the camera on the body it was
      // locked on (a fly-to the new body swung the view around); with no lock, lock the new body.
      const st = store.getState();
      if (st.lockedId === null) st.lock(info.id);
      else st.select(info.id);
      // `bodyAdded` can arrive before the first frame that has the body: the safety net below waits for it.
      justAdded = { id: info.id, at: performance.now() };
    };
    client.onOrbits = (orbits) => {
      if (!disposed) view.setOrbits(orbits);
    };
    client.onCollisions = (events) => {
      if (disposed) return;
      view.addCollisions(events, performance.now());
      placement.onCollisions(events);
    };
    // Dev only: a handle for browser checks from the console (`__orbital.client.send({ type: 'addBody', … })`).
    if (import.meta.env.DEV) (window as unknown as { __orbital?: object }).__orbital = { client, view, store };

    const unsubscribe = store.subscribe((s, prev) => {
      if (disposed) return;
      if (s.warp !== prev.warp) client.send({ type: 'setWarp', warp: s.warp });
      if (s.paused !== prev.paused) client.send({ type: 'setPaused', paused: s.paused });
      if (s.display !== prev.display) applyDisplay(view, s.display);
      if (wantsOrbits(s.display) !== wantsOrbits(prev.display)) client.send({ type: 'watchOrbits', on: wantsOrbits(s.display) });
      if (s.selectedId !== prev.selectedId) {
        client.send({ type: 'select', id: s.selectedId });
        view.selectedId = s.selectedId;
      }
      if (wantsPath(s) !== wantsPath(prev)) updatePath(performance.now());
      if (s.lockRequest !== prev.lockRequest && s.lockedId !== null) view.focusOn(s.lockedId);
      if (s.rotatingRequest !== prev.rotatingRequest) {
        view.rotatingFrame = !view.rotatingFrame;
        if (!view.rotatingFrame && s.cameraMode !== 'locked') s.showToast('Rotating frame: lock the camera on a body first');
      }
    });

    /** Loads a link's scene, or shows why it cannot (the scene on screen, if any, stays). */
    const openLink = (link: NonNullable<ReturnType<typeof sceneFromHash>>) => {
      if ('doc' in link) {
        store.getState().setWarp(catalogEntry(link.doc.scenario).defaultWarp);
        client.send({ type: 'loadDoc', doc: link.doc });
      } else {
        store.getState().setLinkError(link.error);
      }
    };
    // At startup a bad link loads nothing until the user chooses the default scenario on the error overlay.
    if (START_LINK) openLink(START_LINK);
    else client.send({ type: 'load', scenario: 'solar-system' });
    // Another #scene= link pasted into this tab's address bar.
    const onHashChange = () => {
      const link = takeLink();
      if (link) openLink(link);
    };
    window.addEventListener('hashchange', onHashChange);
    const initial = store.getState();
    client.send({ type: 'setWarp', warp: initial.warp });
    client.send({ type: 'setPaused', paused: initial.paused });
    client.send({ type: 'setHidden', hidden: document.hidden });
    client.send({ type: 'watchOrbits', on: wantsOrbits(initial.display) });
    view.restartTrails(); // tells the worker the trail frame

    let raf = 0;
    const loop = () => {
      if (disposed) return;
      const now = performance.now();
      const frame = client.sample(now);
      if (frame) view.render(frame, now);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const hudTimer = setInterval(() => {
      const latest = client.latest;
      if (!latest) return;
      const s = store.getState();
      s.setStats(latest.time, latest.achievedWarp, client.latestReceivedAt);
      // A safety net: a selected body missing from the frames is gone (merged or deleted).
      if (s.selectedId !== null && !isJustAdded(s.selectedId) && !frameHas(latest, s.selectedId)) s.select(null);
      updatePath(performance.now());
    }, HUD_REFRESH_MS);

    // A hidden tab stops the simulation (rAF stops too, so nothing would be drawn) without changing Pause.
    const onVisibility = () => client.send({ type: 'setHidden', hidden: document.hidden });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      unsubscribe();
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('hashchange', onHashChange);
      clearInterval(hudTimer);
      placement.dispose();
      placementRef.current = null;
      client.dispose();
      view.dispose();
      viewRef.current = null;
      clientRef.current = null;
      if (import.meta.env.DEV) delete (window as unknown as { __orbital?: object }).__orbital;
    };
  }, [webgl]);

  useEffect(() => {
    let pendingRewind: PendingRewind | null = null;
    const onKey = (e: KeyboardEvent) => {
      // A focused form field handles its own keys; a slider (warp, rewind) only its arrows, Home, End and Page.
      const target = e.target instanceof Element ? e.target : null;
      if (fieldOwnsKey(target, e.key)) return;
      const edit = editAction(e);
      if (edit) {
        e.preventDefault();
        clientRef.current?.send({ type: edit });
        return;
      }
      const s0 = simStore.getState();
      const hotkey = templateHotkey(e);
      const template = hotkey === null ? null : templateForHotkey(hotkey, s0.quickBar);
      if (template) {
        if (!s0.helpOpen) {
          s0.setCatalog(false);
          s0.toggleTemplate(template);
        }
        return;
      }
      const action = keyAction(e);
      if (!action) return;
      // The help dialog takes only Esc and its own toggles.
      if (s0.helpOpen && action !== 'cancel' && action !== 'help') return;
      if (action === 'pause') {
        // Space on a focused button or summary (focused after a click) activates it natively; pausing here
        // too would fire twice, or pause when "Faster" was meant.
        if (target?.closest('button, summary, a')) return;
        e.preventDefault();
      }
      const s = simStore.getState();
      if (action === 'hideUi') {
        // Tab inside the panels moves the focus as usual; on the scene (or with nothing focused) it hides or
        // shows the UI. Shift+Tab is always focus navigation.
        const onScene = !target || target === document.body || target === canvasRef.current;
        if (!onScene || e.shiftKey) return;
        e.preventDefault();
        s.toggleUi();
        return;
      }
      if (action === 'help' || action === 'screenshot') e.preventDefault(); // the browser's help, its menu bar
      // N focuses the catalog's search field at once: without this, the "n" would be typed into it.
      if (action === 'catalog') e.preventDefault();
      if (action === 'rewind') {
        // B: back to the newest snapshot before the current time (and pause); Ctrl+Z undoes it. The time is the
        // latest frame's (the store's is a 4 Hz sample), or that of a rewind sent a moment ago that no frame
        // shows yet, so B pressed twice quickly goes back two snapshots.
        const now = performance.now();
        const frameTime = clientRef.current?.latest?.time ?? s.time;
        const entry = previousRewindEntry(s.rewind, rewindFrom(frameTime, pendingRewind, now));
        if (entry) {
          clientRef.current?.send({ type: 'rewindTo', index: entry.index });
          pendingRewind = { time: entry.time, sentAt: now };
        } else {
          s.showToast('Nothing to rewind to yet');
        }
      } else if (action === 'screenshot') {
        viewRef.current?.requestScreenshot((url) => download(url, screenshotName()));
      } else if (action === 'land') {
        // While placing, C commits a circular orbit; otherwise it lands on (or takes off from) the selection.
        if (s.placement.mode !== 'idle') placementRef.current?.circular();
        else viewRef.current?.toggleLanding(s.selectedId ?? s.lockedId);
      } else if (action === 'delete') {
        // Backspace or Delete removes the selected body at once; Ctrl+Z brings it back.
        if (s.selectedId !== null && s.placement.mode === 'idle') {
          e.preventDefault();
          clientRef.current?.send({ type: 'removeBody', id: s.selectedId });
        }
      } else if (action === 'cancel') {
        // Esc: close the help, else the catalog, else cancel a placement, else deselect, else leave free or
        // landed mode.
        if (s.helpOpen) s.setHelp(false);
        else if (s.catalogOpen) s.setCatalog(false);
        else if (s.placement.mode !== 'idle') s.cancelPlacement();
        else if (s.selectedId !== null) s.select(null);
        else viewRef.current?.returnToLocked();
      } else {
        KEY_HANDLERS[action](s);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The inspector validates every value before it calls these (the worker stops on an invalid one).
  const onEdit = useCallback((id: number, edit: BodyEdit) => clientRef.current?.send({ type: 'setBody', id, ...edit }), []);
  const onDelete = useCallback((id: number) => clientRef.current?.send({ type: 'removeBody', id }), []);
  const onRewind = useCallback((index: number) => clientRef.current?.send({ type: 'rewindTo', index }), []);
  // On-screen twins of keyboard shortcuts (touch screens have none): Ctrl+Z, Ctrl+Shift+Z, C.
  const onUndo = useCallback(() => clientRef.current?.send({ type: 'undo' }), []);
  const onRedo = useCallback(() => clientRef.current?.send({ type: 'redo' }), []);
  const onLand = useCallback((id: number) => viewRef.current?.toggleLanding(id), []);
  const onCircular = useCallback(() => placementRef.current?.circular(), []);
  /** Loads a scenario with its default warp. */
  const onLoadScenario = useCallback((id: ScenarioId) => {
    simStore.getState().setWarp(catalogEntry(id).defaultWarp);
    clientRef.current?.send({ type: 'load', scenario: id });
  }, []);
  const [sceneActions] = useState<SceneActions>(() => ({
    current: () => {
      const client = clientRef.current;
      const view = viewRef.current;
      if (!client || !view) return Promise.reject(new Error('The simulation is not running.'));
      const s = simStore.getState();
      const focus = s.lockedId === null ? undefined : s.bodies.get(s.lockedId)?.name;
      return client.requestDoc({ ...(focus ? { focus } : {}), distance: view.viewDistance });
    },
    load: (doc: SceneDoc) => {
      simStore.getState().setWarp(catalogEntry(doc.scenario).defaultWarp);
      clientRef.current?.send({ type: 'loadDoc', doc });
    },
  }));

  return (
    <>
      {/* tabIndex -1: focus can be moved here (inspector closed, body deleted) without a Tab stop. */}
      <canvas ref={canvasRef} className="viewport" tabIndex={-1} />
      {phone ? (
        <div className="hud m-hud" hidden={uiHidden}>
          <PhoneHud
            onUndo={onUndo} onRedo={onRedo} onRewind={onRewind} onCircular={onCircular} onLoadScenario={onLoadScenario}
            sceneActions={sceneActions} onEdit={onEdit} onDelete={onDelete} onLand={onLand}
          />
        </div>
      ) : (
        <div className="hud" hidden={uiHidden}>
          <Hud
            menus={<><ScenarioMenu onLoad={onLoadScenario} /><SceneMenu actions={sceneActions} /></>}
            onUndo={onUndo} onRedo={onRedo}
          />
          <BodyTree />
          <Inspector onEdit={onEdit} onDelete={onDelete} onLand={onLand} />
          {/* Bottom to top: time bar, palette, then the hints (and the toast above them). */}
          <div className="hud-bottom">
            <Toast />
            <KeyHint />
            <Catalog />
            <Palette onCircular={onCircular} />
            <TimeBar onRewind={onRewind} />
          </div>
        </div>
      )}
      <ShowUiButton />
      {!error && !linkError && <Loading />}
      <Help />
      {error && (
        <div className="error-overlay" role="alert">
          <div className="dialog-head"><span className="dialog-title">{error === NO_WEBGL ? 'WebGL unavailable' : 'Simulation stopped'}</span></div>
          <div className="error-body">
            <p>{error}</p>
            <p className="error-detail">
              {error === NO_WEBGL
                ? 'Orbital Sandbox needs WebGL 2: try another browser, or turn on hardware acceleration.'
                : 'Reload the page to start again.'}
            </p>
          </div>
        </div>
      )}
      {!error && linkError && (
        <div className="error-overlay" role="alert">
          <div className="dialog-head"><span className="dialog-title">Link not loaded</span></div>
          <div className="error-body">
            <p>This link does not hold a scene that can be loaded.</p>
            <p className="error-detail">{linkError}</p>
            <button type="button" onClick={() => onLoadScenario('solar-system')}>Load the Solar System</button>
          </div>
        </div>
      )}
    </>
  );
}
