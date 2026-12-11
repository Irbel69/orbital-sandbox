import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { formatDate, formatWarp } from './format';
import { FasterIcon, PauseIcon, PlayIcon, RewindIcon, SlowerIcon } from './icons';
import { simStore, useSim } from './store';
import { isLimited, SLIDER_MAX, SLIDER_MIN, sliderToWarp, warpToSlider } from './warp';

const { setWarp, stepWarp, togglePause } = simStore.getState();

/** Whole decades of warp (log10 of s/s) inside the slider's range: its ruler's ticks (1 s/s, 10, 100, …). */
const DECADES = Array.from({ length: Math.floor(SLIDER_MAX) - Math.ceil(SLIDER_MIN) + 1 }, (_, i) => Math.ceil(SLIDER_MIN) + i);

/** Arrow and Page keys on the slider step whole rungs; the 0.001 slider step would barely move. */
const SLIDER_KEYS: Readonly<Record<string, 1 | -1>> = {
  ArrowRight: 1, ArrowUp: 1, PageUp: 1, ArrowLeft: -1, ArrowDown: -1, PageDown: -1,
};

function onSliderKey(e: KeyboardEvent<HTMLInputElement>) {
  const dir = SLIDER_KEYS[e.key];
  if (dir === undefined) return;
  e.preventDefault();
  stepWarp(dir);
}

/**
 * The rewind scrubber over the worker's snapshots: dragging (or arrow keys) only picks one and shows its
 * date; releasing sends `onRewind` with the entry's id. At rest it sits at the newest snapshot.
 */
export function RewindScrubber({ onRewind, onPreview }: {
  onRewind: (index: number) => void;
  /** The picked entry's time while dragging (shown in place of the date, so nothing moves), else null. */
  onPreview: (time: number | null) => void;
}) {
  const entries = useSim((s) => s.rewind);
  /** The entry picked while dragging (its stable id), or null at rest. */
  const [picked, setPicked] = useState<number | null>(null);
  const at = picked === null ? -1 : entries.findIndex((e) => e.index === picked);
  const pos = at < 0 ? entries.length - 1 : at;
  const disabled = entries.length < 2;
  // The native `change` event fires on release (and per key step), unlike React's onChange (every `input`).
  // The handler reads refs: the pick is set in the input handler, before `change` fires.
  const ref = useRef<HTMLInputElement>(null);
  const pickedRef = useRef<number | null>(null);
  const latest = useRef({ entries, onRewind });
  useLayoutEffect(() => {
    latest.current = { entries, onRewind };
  });
  useEffect(() => onPreview(picked !== null && at >= 0 ? entries[at].time : null), [picked, at, entries, onPreview]);
  useEffect(() => {
    const input = ref.current;
    /** A pointer drag is under way: its release gives the focus back to the page. */
    let dragging = false;
    const onDown = () => {
      dragging = true;
    };
    const onCommit = () => {
      const { entries: list, onRewind: rewind } = latest.current;
      const id = pickedRef.current;
      const k = list.findIndex((e) => e.index === id);
      if (id !== null && k >= 0 && k < list.length - 1) rewind(id);
      pickedRef.current = null;
      setPicked(null);
      // Dropped after a drag (not after a key step), so Space, B and the camera keys reach the scene again.
      if (dragging) input?.blur();
      dragging = false;
    };
    input?.addEventListener('pointerdown', onDown);
    input?.addEventListener('change', onCommit);
    return () => {
      input?.removeEventListener('pointerdown', onDown);
      input?.removeEventListener('change', onCommit);
    };
  }, []);
  const pick = (id: number | null) => {
    pickedRef.current = id;
    setPicked(id);
  };
  const label = disabled ? 'Rewind: no earlier snapshot yet' : `Rewind to ${formatDate(entries[pos].time)}`;
  return (
    <span className="timebar-rewind-wrap">
      <span className="timebar-rewind-icon" aria-hidden="true"><RewindIcon /></span>
      <input
        ref={ref} type="range" className="timebar-rewind" min={0} max={Math.max(0, entries.length - 1)} step={1} value={Math.max(0, pos)}
        disabled={disabled} aria-label="Rewind" aria-valuetext={label}
        title={disabled ? label : 'Drag back and release to rewind (B: one step back)'}
        onChange={(e) => pick(entries[Number(e.target.value)]?.index ?? null)}
        onBlur={() => pick(null)}
      />
    </span>
  );
}

/** The log warp slider on its decade ruler. */
export function WarpTrack() {
  const warp = useSim((s) => s.warp);
  const paused = useSim((s) => s.paused);
  const warpText = formatWarp(warp);
  return (
    <span className="timebar-track">
      <span className="timebar-ticks" aria-hidden="true">
        {DECADES.map((d) => (
          <i
            key={d} className={d % 5 === 0 ? 'is-major' : undefined}
            style={{ left: `${(100 * (d - SLIDER_MIN)) / (SLIDER_MAX - SLIDER_MIN)}%` }}
          />
        ))}
      </span>
      <input
        type="range" className="timebar-slider" min={SLIDER_MIN} max={SLIDER_MAX} step={0.001}
        value={warpToSlider(warp)} onChange={(e) => setWarp(sliderToWarp(Number(e.target.value)))}
        onKeyDown={onSliderKey} aria-label="Time warp" aria-valuetext={`${warpText}${paused ? ', paused' : ''}`}
        title="Time warp: simulated time per real second"
      />
    </span>
  );
}

/** Play/pause, the log warp slider with rung stepping, the warp and achieved readout, rewind, the date and focus. */
export function TimeBar({ onRewind }: { onRewind: (index: number) => void }) {
  const warp = useSim((s) => s.warp);
  const paused = useSim((s) => s.paused);
  const achieved = useSim((s) => s.achievedWarp);
  const time = useSim((s) => s.time);
  const [preview, setPreview] = useState<number | null>(null);
  const focusName = useSim((s) => (s.lockedId === null ? '' : (s.bodies.get(s.lockedId)?.name ?? '')));
  const limited = isLimited(warp, achieved, paused);
  const warpText = formatWarp(warp);
  return (
    <div className="panel timebar" role="group" aria-label="Time">
      <div className="timebar-transport">
        <button
          type="button" className="timebar-play" onClick={togglePause} aria-pressed={paused} aria-label="Pause"
          title={paused ? 'Resume (space)' : 'Pause (space)'}
        >
          {paused ? <PlayIcon /> : <PauseIcon />}
        </button>
        <button type="button" onClick={() => stepWarp(-1)} aria-label="Slower" title="Slower (<)"><SlowerIcon /></button>
        <WarpTrack />
        <button type="button" onClick={() => stepWarp(1)} aria-label="Faster" title="Faster (>)"><FasterIcon /></button>
      </div>
      <span className={`timebar-warp${paused ? ' is-paused' : ''}`}>
        <span className="micro" aria-hidden="true">Warp</span>
        <span className="num">{warpText}</span>
      </span>
      {limited && (
        <span className="hud-warn" title="The simulation cannot keep up with the requested warp">
          achieved {formatWarp(achieved ?? 0)}
        </span>
      )}
      <span className="timebar-sep" aria-hidden="true" />
      <RewindScrubber onRewind={onRewind} onPreview={setPreview} />
      <span className="timebar-sep" aria-hidden="true" />
      <span className={`timebar-date num${preview === null ? '' : ' is-preview'}`}>{formatDate(preview ?? time)}</span>
      {focusName && (
        <span className="timebar-focus" title={`Camera focus: ${focusName}`}>
          <span className="micro">Focus</span>{focusName}
        </span>
      )}
    </div>
  );
}
