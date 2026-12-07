import { useCallback, useEffect, useRef, useState } from 'react';
import { SceneView, type ScaleMode, type TrailFrame } from './render/SceneView';
import { SimClient } from './sim/client';
import { nextWarp } from './ui/format';
import { Hud, type HudState } from './ui/Hud';

const INITIAL_WARP = 86_400; // 1 day per second
const HUD_REFRESH_MS = 250;
const NO_WEBGL = 'WebGL is not available in this browser.';
const INITIAL_DISPLAY: Display = { labels: true, trails: 'star', scale: 'visual' };
const NEXT_TRAILS: Record<TrailFrame, TrailFrame> = { off: 'star', star: 'focus', focus: 'off' };

interface Display {
  labels: boolean;
  trails: TrailFrame;
  scale: ScaleMode;
}

/** three.js needs WebGL 2. Probed once, on a throwaway canvas, before the scene is built. */
function hasWebGL2(): boolean {
  try {
    return document.createElement('canvas').getContext('webgl2') !== null;
  } catch {
    return false;
  }
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const clientRef = useRef<SimClient | null>(null);
  const viewRef = useRef<SceneView | null>(null);
  const controlRef = useRef({ warp: INITIAL_WARP, paused: false });
  const displayRef = useRef<Display>({ ...INITIAL_DISPLAY });
  const [hud, setHud] = useState<HudState>({
    time: 0, warp: INITIAL_WARP, achievedWarp: 0, paused: false, focusName: '', ...INITIAL_DISPLAY,
  });
  const [webgl] = useState(hasWebGL2);
  const [error, setError] = useState<string | null>(webgl ? null : NO_WEBGL);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !webgl) return;
    let view: SceneView;
    try {
      view = new SceneView(canvas);
    } catch (err) {
      // The probe passed but the renderer still failed (for example a blocklisted GPU). Reported from a
      // microtask: react-hooks/set-state-in-effect forbids a synchronous setState in the effect body.
      console.error(err);
      queueMicrotask(() => setError(NO_WEBGL));
      return;
    }
    const display = displayRef.current;
    view.showLabels = display.labels;
    view.trailFrame = display.trails;
    view.scaleMode = display.scale;
    viewRef.current = view;
    // Set by the cleanup. A terminated worker can still have a message in flight, and StrictMode runs this
    // effect twice, so nothing below may touch the view after it was disposed.
    let disposed = false;
    const client = new SimClient();
    clientRef.current = client;
    client.onLoaded = (msg) => {
      if (disposed) return;
      view.setBodies(msg.bodies);
      view.setView(msg.initialFocusId, msg.initialDistance);
    };
    client.onError = (message) => {
      if (!disposed) setError(`Simulation error: ${message}`);
    };
    client.send({ type: 'load', scenario: 'solar-system' });
    client.send({ type: 'setWarp', warp: controlRef.current.warp });
    client.send({ type: 'setPaused', paused: controlRef.current.paused });
    client.send({ type: 'setHidden', hidden: document.hidden });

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
      setHud({
        time: latest?.time ?? 0,
        achievedWarp: latest?.achievedWarp ?? 0,
        warp: controlRef.current.warp,
        paused: controlRef.current.paused,
        focusName: view.focusName(),
        ...displayRef.current,
      });
    }, HUD_REFRESH_MS);

    const onResize = () => view.resize();
    window.addEventListener('resize', onResize);
    // A hidden tab stops the simulation (rAF stops too, so nothing would be drawn) without changing Pause.
    const onVisibility = () => client.send({ type: 'setHidden', hidden: document.hidden });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(hudTimer);
      window.removeEventListener('resize', onResize);
      client.dispose();
      view.dispose();
      viewRef.current = null;
      clientRef.current = null;
    };
  }, [webgl]);

  const changeWarp = useCallback((dir: 1 | -1) => {
    const c = controlRef.current;
    c.warp = nextWarp(c.warp, dir);
    clientRef.current?.send({ type: 'setWarp', warp: c.warp });
    setHud((h) => ({ ...h, warp: c.warp }));
  }, []);

  const togglePause = useCallback(() => {
    const c = controlRef.current;
    c.paused = !c.paused;
    clientRef.current?.send({ type: 'setPaused', paused: c.paused });
    setHud((h) => ({ ...h, paused: c.paused }));
  }, []);

  /** Applies a display change to the view (if any) and the HUD. */
  const setDisplay = useCallback((change: Partial<Display>) => {
    const d = Object.assign(displayRef.current, change);
    const view = viewRef.current;
    if (view) {
      view.showLabels = d.labels;
      view.trailFrame = d.trails;
      view.scaleMode = d.scale;
    }
    setHud((h) => ({ ...h, ...d }));
  }, []);
  const toggleLabels = useCallback(() => setDisplay({ labels: !displayRef.current.labels }), [setDisplay]);
  const cycleTrails = useCallback(() => setDisplay({ trails: NEXT_TRAILS[displayRef.current.trails] }), [setDisplay]);
  const toggleScale = useCallback(
    () => setDisplay({ scale: displayRef.current.scale === 'real' ? 'visual' : 'real' }), [setDisplay],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A focused control handles its own keys. Space on a HUD button (focused after a click) activates that
      // button natively, so toggling pause here too would fire twice, or pause when "Faster" was meant.
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (e.code === 'Space' && target?.closest('button')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        togglePause();
      } else if (e.ctrlKey || e.metaKey || e.altKey) {
        // Browser shortcuts (Ctrl+R reloads) are not ours.
      } else if (e.key === ',' || e.key === '<') changeWarp(-1);
      else if (e.key === '.' || e.key === '>') changeWarp(1);
      else if (e.repeat) {
        // A held toggle key would flicker.
      } else if (e.code === 'KeyL') toggleLabels();
      else if (e.code === 'KeyT') cycleTrails();
      else if (e.code === 'KeyR') toggleScale();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [changeWarp, togglePause, toggleLabels, cycleTrails, toggleScale]);

  return (
    <>
      <canvas ref={canvasRef} className="viewport" />
      <Hud
        state={hud} onSlower={() => changeWarp(-1)} onFaster={() => changeWarp(1)} onTogglePause={togglePause}
        onToggleLabels={toggleLabels} onCycleTrails={cycleTrails} onToggleScale={toggleScale}
      />
      {error && (
        <div className="error-overlay" role="alert">
          {error}
        </div>
      )}
    </>
  );
}
