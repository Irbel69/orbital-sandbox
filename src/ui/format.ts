import { DAY, YEAR } from '../physics/constants';

const UNITS: readonly (readonly [number, string])[] = [
  [YEAR, 'yr'],
  [DAY, 'd'],
  [3600, 'h'],
  [60, 'min'],
  [1, 's'],
];

/** "1.5 min", "7.0 d", "30 s": the largest unit not exceeding the value. */
export function formatDuration(seconds: number): string {
  const [size, unit] = UNITS.find(([s]) => seconds >= s) ?? UNITS[UNITS.length - 1];
  const v = seconds / size;
  return `${v < 10 ? v.toFixed(1) : v.toFixed(0)} ${unit}`;
}

/** Simulated seconds per real second. */
export function formatWarp(warp: number): string {
  return warp <= 0 ? 'paused' : `${formatDuration(warp)}/s`;
}

export const WARP_STEPS: readonly number[] = [1, 60, 3600, 6 * 3600, DAY, 7 * DAY, 30 * DAY, YEAR, 10 * YEAR];

/** The next rung of the warp ladder in direction `dir`, from the highest rung not above `current`. */
export function nextWarp(current: number, dir: 1 | -1): number {
  let i = 0;
  for (let k = 0; k < WARP_STEPS.length; k++) if (WARP_STEPS[k] <= current) i = k;
  return WARP_STEPS[Math.min(WARP_STEPS.length - 1, Math.max(0, i + dir))];
}

const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);

/** Simulated time (s since J2000) as a calendar date. The ~64 s TDB−UTC offset is ignored. */
export function formatDate(t: number): string {
  return `${new Date(J2000_MS + t * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}
