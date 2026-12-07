import { DAY, YEAR } from '../physics/constants';

const UNITS: readonly (readonly [number, string])[] = [
  [YEAR, 'yr'],
  [DAY, 'd'],
  [3600, 'h'],
  [60, 'min'],
  [1, 's'],
];

const fixed = (v: number) => (v < 9.95 ? v.toFixed(1) : v.toFixed(0));

/**
 * "1.5 min", "7.0 d", "30 s": the largest unit not exceeding the value, moved up when rounding reaches
 * the next unit (59.97 s is "1.0 min", not "60 s"). Non-finite values are "—".
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return '—';
  let i = UNITS.findIndex(([s]) => seconds >= s);
  if (i < 0) i = UNITS.length - 1;
  while (i > 0 && Number(fixed(seconds / UNITS[i][0])) * UNITS[i][0] >= UNITS[i - 1][0]) i--;
  const [size, unit] = UNITS[i];
  return `${fixed(seconds / size)} ${unit}`;
}

/** Simulated seconds per real second. */
export function formatWarp(warp: number): string {
  if (!Number.isFinite(warp)) return '—';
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

/** The largest |ms| from the Unix epoch that a JavaScript Date can hold. */
const MAX_DATE_MS = 8.64e15;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/**
 * Simulated time (s since J2000) as a calendar date, "YYYY-MM-DD hh:mm UTC". Years past 9999 get more
 * digits and years before 0 a minus sign. Times outside the Date range, or non-finite, are "—".
 * The ~64 s TDB−UTC offset is ignored.
 */
export function formatDate(t: number): string {
  const ms = J2000_MS + t * 1000;
  if (!(Math.abs(ms) <= MAX_DATE_MS)) return '—';
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const year = y < 0 ? `-${pad(-y, 4)}` : pad(y, 4);
  return `${year}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}
