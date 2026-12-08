import { useCallback, useEffect, useRef, useState } from 'react';
import { SceneView } from './render/SceneView';
import { SimClient } from './sim/client';
import type { FrameSnapshot } from './sim/protocol';
import { BodyTree } from './ui/BodyTree';
import { Hud } from './ui/Hud';
import { Inspector, type BodyEdit } from './ui/Inspector';
import { Palette } from './ui/Palette';
import { Help } from './ui/Help';
import { editAction, keyAction, templateHotkey, type KeyAction } from './ui/keys';
import { templateForHotkey } from './ui/placement';
import { attachPlacement, type PlacementInput } from './ui/placementInput';
import { simStore, useSim, type Display, type SimState } from './ui/store';
import { TimeBar } from './ui/TimeBar';
import { Toast } from './ui/Toast';

const HUD_REFRESH_MS = 250;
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
const wantsOrbits = (d: Display) => d.orbits || d.habitable;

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

const KEY_HANDLERS: Record<Exclude<KeyAction, 'land' | 'cancel' | 'delete' | 'hideUi' | 'screenshot'>, (s: SimState) => void> = {
  pause: (s) => s.togglePause(),
  slower: (s) => s.stepWarp(-1),
  faster: (s) => s.stepWarp(1),
  labels: (s) => s.toggleLabels(),
  trails: (s) => s.cycleTrails(),
  scale: (s) => s.toggleScale(),
  grid: (s) => s.toggleOverlay('grid'),
  habitable: (s) => s.toggleOverlay('habitable'),
  orbits: (s) => s.toggleOverlay('orbits'),
  help: (s) => s.setHelp(!s.helpOpen),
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
  const uiHidden = useSim((s) => s.uiHidden);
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
    const client = new SimClient();
    clientRef.current = client;
    viewRef.current = view;
    view.onFocusChange = (id, auto) => {
      if (!disposed) store.getState().locked(id, auto);
    };
    // A click selects (the inspector) without moving the camera; a double click locks the camera on it.
    view.onBodyClick = (id, double) => {
      if (disposed) return;
      if (double) store.getState().lock(id);
      else store.getState().select(id);
    };
    // A click on empty space deselects.
    view.onEmptyClick = () => {
      if (!disposed) store.getState().select(null);
    };
    view.onCameraModeChange = (mode) => {
      if (!disposed) store.getState().setCameraMode(mode);
    };
    client.onLoaded = (msg) => {
      if (disposed) return;
      view.setBodies(msg.bodies);
      // setView reports the lock to the store before `loaded`; `loaded` sets the lock without a lock request,
      // so no flight starts.
      view.setView(msg.initialFocusId, msg.initialDistance);
      store.getState().loaded(msg.bodies, msg.initialFocusId);
      // `load` cleared the worker's selection, and a select sent before it got no reply.
      client.send({ type: 'select', id: store.getState().selectedId });
    };
    client.onError = (message) => {
      if (!disposed) store.getState().setError(`Simulation error: ${message}`);
    };
    client.onHierarchy = (entries) => {
      if (!disposed) store.getState().receiveHierarchy(entries);
    };
    client.onInspect = (data) => {
      if (!disposed) store.getState().receiveInspect(data, (id) => frameHas(client.latest, id));
    };
    const placement = attachPlacement(canvas, view, client, store);
    placementRef.current = placement;
    client.onBodyRemoved = (id) => {
      if (disposed) return;
      const name = store.getState().bodies.get(id)?.name ?? 'body';
      store.getState().bodyRemoved(id);
      placement.onBodyRemoved(id);
      // Only the user deletes bodies (removeBody).
      store.getState().showToast(`Deleted ${name} · Ctrl+Z to undo`);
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
      s.showToast(
        action === 'undo' ? 'Undone · Ctrl+Shift+Z to redo'
          : action === 'redo' ? 'Redone · Ctrl+Z to undo'
            : 'Rewound · Ctrl+Z to undo',
      );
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
      // Only the placement creates bodies: select the new one and fly to it.
      store.getState().lock(info.id);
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
      if (s.selectedId !== prev.selectedId) client.send({ type: 'select', id: s.selectedId });
      if (s.lockRequest !== prev.lockRequest && s.lockedId !== null) view.focusOn(s.lockedId);
    });

    const initial = store.getState();
    client.send({ type: 'load', scenario: 'solar-system' });
    client.send({ type: 'setWarp', warp: initial.warp });
    client.send({ type: 'setPaused', paused: initial.paused });
    client.send({ type: 'setHidden', hidden: document.hidden });
    client.send({ type: 'watchOrbits', on: wantsOrbits(initial.display) });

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
      if (s.selectedId !== null && !frameHas(latest, s.selectedId)) s.select(null);
    }, HUD_REFRESH_MS);

    // A hidden tab stops the simulation (rAF stops too, so nothing would be drawn) without changing Pause.
    const onVisibility = () => client.send({ type: 'setHidden', hidden: document.hidden });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      unsubscribe();
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibility);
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
    const onKey = (e: KeyboardEvent) => {
      // A focused form field handles its own keys (the warp slider included).
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const edit = editAction(e);
      if (edit) {
        e.preventDefault();
        clientRef.current?.send({ type: edit });
        return;
      }
      const s0 = simStore.getState();
      const hotkey = templateHotkey(e);
      const template = hotkey === null ? null : templateForHotkey(hotkey);
      if (template) {
        if (!s0.helpOpen) s0.toggleTemplate(template);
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
      if (action === 'screenshot') {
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
        // Esc: close the help, else cancel a placement, else deselect, else leave free or landed mode.
        if (s.helpOpen) s.setHelp(false);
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

  return (
    <>
      {/* tabIndex -1: focus can be moved here (inspector closed, body deleted) without a Tab stop. */}
      <canvas ref={canvasRef} className="viewport" tabIndex={-1} />
      <div className="hud" hidden={uiHidden}>
        <Hud />
        <BodyTree />
        <Inspector onEdit={onEdit} onDelete={onDelete} />
        <Palette />
        <TimeBar />
        <Toast />
      </div>
      <Help />
      {error && (
        <div className="error-overlay" role="alert">
          {error}
        </div>
      )}
    </>
  );
}
