import { useCallback, useEffect, useRef, useState } from 'react';
import { SceneView } from './render/SceneView';
import { SimClient } from './sim/client';
import { nextWarp } from './ui/format';
import { Hud, type HudState } from './ui/Hud';

const INITIAL_WARP = 86_400; // 1 day per second
const HUD_REFRESH_MS = 250;

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const clientRef = useRef<SimClient | null>(null);
  const controlRef = useRef({ warp: INITIAL_WARP, paused: false });
  const [hud, setHud] = useState<HudState>({
    time: 0, warp: INITIAL_WARP, achievedWarp: 0, paused: false, focusName: '',
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const view = new SceneView(canvas);
    const client = new SimClient();
    clientRef.current = client;
    client.onLoaded = (msg) => {
      view.setBodies(msg.bodies);
      view.setView(msg.initialFocusId, msg.initialDistance);
    };
    client.send({ type: 'load', scenario: 'solar-system' });
    client.send({ type: 'setWarp', warp: controlRef.current.warp });
    client.send({ type: 'setPaused', paused: controlRef.current.paused });

    let raf = 0;
    const loop = () => {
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
      });
    }, HUD_REFRESH_MS);

    const onResize = () => view.resize();
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(hudTimer);
      window.removeEventListener('resize', onResize);
      client.dispose();
      view.dispose();
      clientRef.current = null;
    };
  }, []);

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
      } else if (e.key === ',') changeWarp(-1);
      else if (e.key === '.') changeWarp(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [changeWarp, togglePause]);

  return (
    <>
      <canvas ref={canvasRef} className="viewport" />
      <Hud state={hud} onSlower={() => changeWarp(-1)} onFaster={() => changeWarp(1)} onTogglePause={togglePause} />
    </>
  );
}
