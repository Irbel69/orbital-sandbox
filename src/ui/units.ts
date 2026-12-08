import { AU } from '../physics/constants';
import { formatDuration } from './format';

/** Mass units in kg: Earth, Jupiter and Sun masses (IAU 2015 nominal GM / CODATA 2018 G). */
export const MASS_UNITS = { kg: 1, 'M⊕': 5.9722e24, 'M♃': 1.89813e27, 'M☉': 1.98847e30 } as const;
export type MassUnit = keyof typeof MASS_UNITS;

const DASH = '—';
const SIG = 4;

/**
 * 4 significant figures. Values that round into [1e-3, 1e6) are written without an exponent
 * ("1.000", "0.001235", "123500"); everything else as "5.972e+24". Non-finite values are "—".
 */
export function formatSig(v: number): string {
  if (!Number.isFinite(v)) return DASH;
  if (v === 0) return '0';
  const rounded = Number(v.toPrecision(SIG));
  const abs = Math.abs(rounded);
  if (abs < 1e-3 || abs >= 1e6) return v.toExponential(SIG - 1);
  const text = v.toPrecision(SIG);
  // toPrecision itself switches to an exponent from 1e4 (more integer digits than significant ones).
  return text.includes('e') ? String(rounded) : text;
}

/** Mass in `unit` with 4 significant figures, for example `formatMass(5.9722e24, 'M⊕') === '1.000'`. */
export function formatMass(kg: number, unit: MassUnit): string {
  return formatSig(kg / MASS_UNITS[unit]);
}

/** A plain decimal number with an optional exponent: no hex, no "Infinity", no separators or units. */
const DECIMAL = /^\+?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** A plain, non-negative decimal (see DECIMAL; surrounding spaces allowed), or null. Can be Infinity ("1e999"). */
export function parseDecimal(text: string): number | null {
  const t = text.trim();
  return DECIMAL.test(t) ? Number(t) : null;
}

/** Mass in kg from text in `unit`, or null unless it is a finite number > 0 (also after conversion). */
export function parseMass(text: string, unit: MassUnit): number | null {
  const v = parseDecimal(text);
  if (v === null) return null;
  const kg = v * MASS_UNITS[unit];
  return Number.isFinite(kg) && kg > 0 ? kg : null;
}

const KM = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** Below 1e9 m in whole km with thousands separators ("384,400 km"), from there in AU with 4 significant figures. */
export function formatDistance(m: number): string {
  if (!Number.isFinite(m)) return DASH;
  return Math.abs(m) < 1e9 ? `${KM.format(m / 1000)} km` : `${formatSig(m / AU)} AU`;
}

/** km/s with 3 decimals. */
export function formatSpeed(mps: number): string {
  return Number.isFinite(mps) ? `${(mps / 1000).toFixed(3)} km/s` : DASH;
}

/** An orbital period as a duration; unbound orbits (Infinity) are "—". */
export function formatPeriod(s: number): string {
  return formatDuration(s);
}

/** Radians as degrees with 2 decimals; NaN (an undefined angle) is "—". */
export function formatAngleDeg(rad: number): string {
  return Number.isFinite(rad) ? `${((rad * 180) / Math.PI).toFixed(2)}°` : DASH;
}
