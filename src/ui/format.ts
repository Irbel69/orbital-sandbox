import { DAY, YEAR } from '../physics/constants';

const UNITS: readonly (readonly [number, string])[] = [
  [1e6 * YEAR, 'Myr'],
  [1e3 * YEAR, 'kyr'],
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

/** The warp ladder; 100 yr to 10 Myr per second are for the galaxy. */
export const WARP_STEPS: readonly number[] = [
  1, 60, 3600, 6 * 3600, DAY, 7 * DAY, 30 * DAY, YEAR, 10 * YEAR, 100 * YEAR, 1e3 * YEAR, 1e6 * YEAR, 1e7 * YEAR,
];

/** A warp within this relative distance of a rung counts as that rung (slider snapping and stepping). */
export const WARP_SNAP = 0.03;

/**
 * The next rung of the warp ladder in direction `dir`. A warp within ±WARP_SNAP of a rung steps from that
 * rung; any other (off-ladder, from the slider) moves to the nearest rung in the direction, so "slower"
 * from 2 d/s is 1 d/s. Clamped at both ends.
 */
export function nextWarp(current: number, dir: 1 | -1): number {
  const last = WARP_STEPS.length - 1;
  const on = WARP_STEPS.findIndex((r) => Math.abs(current / r - 1) <= WARP_SNAP);
  if (on >= 0) return WARP_STEPS[Math.min(last, Math.max(0, on + dir))];
  if (dir > 0) return WARP_STEPS.find((r) => r > current) ?? WARP_STEPS[last];
  for (let k = last; k >= 0; k--) if (WARP_STEPS[k] < current) return WARP_STEPS[k];
  return WARP_STEPS[0];
}

const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);

/** The largest |ms| from the Unix epoch that a JavaScript Date can hold. */
const MAX_DATE_MS = 8.64e15;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/**
 * Simulated time (s since J2000) as a calendar date, "YYYY-MM-DD hh:mm UTC". Years past 9999 get more
 * digits and years before 0 a minus sign. Times outside the Date range (~270 kyr) are the time since
 * J2000, "J2000 + 32 Myr"; non-finite ones are "—". The ~64 s TDB−UTC offset is ignored.
 */
export function formatDate(t: number): string {
  if (!Number.isFinite(t)) return '—';
  const ms = J2000_MS + t * 1000;
  if (!(Math.abs(ms) <= MAX_DATE_MS)) return `J2000 ${t < 0 ? '−' : '+'} ${formatDuration(Math.abs(t))}`;
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const year = y < 0 ? `-${pad(-y, 4)}` : pad(y, 4);
  return `${year}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/** A number for a narrow column: `mantissa` alone, or `mantissa` × 10^`exponent` when `exponent` is set. */
export interface CompactNumber {
  mantissa: string;
  exponent: number | null;
}

const PLAIN = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 });

/**
 * `v` with 4 significant figures and thousands separators ("5,514", "0.687") while that takes at most
 * `maxChars` characters and |v| ≥ 0.001; otherwise 3 significant figures × 10ⁿ ("5.64" and 17), which the
 * caller sets with a superscript exponent. Negative values use a true minus sign; non-finite ones are "—".
 */
export function compactNumber(v: number, maxChars = 9): CompactNumber {
  if (!Number.isFinite(v)) return { mantissa: '—', exponent: null };
  if (v === 0) return { mantissa: '0', exponent: null };
  const plain = PLAIN.format(v).replace('-', '−');
  if (Math.abs(v) >= 1e-3 && plain.length <= maxChars) return { mantissa: plain, exponent: null };
  const [m, e] = v.toExponential(2).split('e');
  return { mantissa: m.replace('-', '−'), exponent: Number(e) };
}
