import { WARP_SNAP, WARP_STEPS } from './format';

/** Slowest and fastest warp of the slider: 1 s/s and 10 yr/s, the ends of the ladder. */
export const WARP_MIN = WARP_STEPS[0];
export const WARP_MAX = WARP_STEPS[WARP_STEPS.length - 1];
/** The slider runs over log10(warp). */
export const SLIDER_MIN = Math.log10(WARP_MIN);
export const SLIDER_MAX = Math.log10(WARP_MAX);

/** Smoothing of the achieved-warp readout (sampled at 4 Hz). */
export const ACHIEVED_ALPHA = 0.3;
/** Below this fraction of the requested warp the readout shows the achieved one. */
const LIMITED_BELOW = 0.95;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The warp clamped to the slider's range, replaced by a ladder rung within ±3% of it. NaN is WARP_MIN. */
export function snapWarp(warp: number): number {
  const w = Number.isNaN(warp) ? WARP_MIN : clamp(warp, WARP_MIN, WARP_MAX);
  return WARP_STEPS.find((r) => Math.abs(w / r - 1) <= WARP_SNAP) ?? w;
}

/** Slider position (log10) for a warp. */
export function warpToSlider(warp: number): number {
  return Number.isNaN(warp) || warp <= 0 ? SLIDER_MIN : clamp(Math.log10(warp), SLIDER_MIN, SLIDER_MAX);
}

/** Warp for a slider position, snapped to a rung within ±3%. */
export function sliderToWarp(value: number): number {
  return snapWarp(10 ** clamp(value, SLIDER_MIN, SLIDER_MAX));
}

/** Exponential moving average of the achieved warp; the first sample (prev null) seeds it. */
export function smoothAchieved(prev: number | null, sample: number, alpha = ACHIEVED_ALPHA): number {
  return prev === null ? sample : prev + alpha * (sample - prev);
}

/** The simulation falls short of the requested warp (not while paused, and not before a sample). */
export function isLimited(warp: number, achieved: number | null, paused: boolean): boolean {
  return !paused && achieved !== null && achieved < warp * LIMITED_BELOW;
}

/**
 * Frames received this soon (ms) after a warp or pause change may still have been produced at the old
 * setting: the command and the frame cross in flight, and the worker applies it on its next tick (~17 ms).
 */
export const SAMPLE_SETTLE_MS = 100;

/**
 * Whether a frame received at `receivedAt` (ms) is an achieved-warp sample: received at least
 * SAMPLE_SETTLE_MS after the last change (`changedAt`), and not the frame already sampled (`lastAt`).
 */
export function acceptSample(receivedAt: number, changedAt: number, lastAt: number | null): boolean {
  return receivedAt !== lastAt && receivedAt - changedAt >= SAMPLE_SETTLE_MS;
}
