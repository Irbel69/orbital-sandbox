import { formatSig, parseDecimal } from './units';

/**
 * Sanity caps on edits. A radius up to 1e9 km (about 6.7 AU, past the largest known stars) and a speed
 * below the speed of light: the simulation is Newtonian, and larger values are typos, not experiments.
 */
export const MAX_RADIUS_KM = 1e9;
export const MAX_SPEED_KMS = 299_792.458;

/** Radius in m from text in km: in [0, MAX_RADIUS_KM], else null. */
export function parseRadiusKm(text: string): number | null {
  const v = parseDecimal(text);
  return v !== null && v <= MAX_RADIUS_KM ? v * 1000 : null;
}

/** Speed in m/s from text in km/s: in [0, MAX_SPEED_KMS), else null. */
export function parseSpeedKms(text: string): number | null {
  const v = parseDecimal(text);
  return v !== null && v < MAX_SPEED_KMS ? v * 1000 : null;
}

/** A plain number with 6 significant figures for an input field ("1737.4", "1.23457e-7"); "" if not finite. */
function inputNumber(v: number): string {
  return Number.isFinite(v) ? String(Number(v.toPrecision(6))) : '';
}

/** Metres as km for the radius input. */
export function formatInputKm(m: number): string {
  return inputNumber(m / 1000);
}

/** m/s as km/s for the speed input. */
export function formatInputKms(mps: number): string {
  return inputNumber(mps / 1000);
}

export type DraftResult = { kind: 'unchanged' } | { kind: 'invalid' } | { kind: 'value'; value: number };

/**
 * What to do with an edited field: nothing if the text is what it showed when editing started (so a
 * focus and blur never resends a rounded value), an inline error if it does not parse, else the value.
 */
export function commitDraft(draft: string, initial: string, parse: (text: string) => number | null): DraftResult {
  if (draft.trim() === initial.trim()) return { kind: 'unchanged' };
  const value = parse(draft);
  return value === null ? { kind: 'invalid' } : { kind: 'value', value };
}

const DENSITY = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 });

/** kg/m³ with 4 significant figures and separators; "—" for NaN (radius 0). */
export function formatDensity(kgm3: number): string {
  return Number.isFinite(kgm3) ? `${DENSITY.format(kgm3)} kg/m³` : '—';
}

/** Eccentricity with 4 significant figures. */
export function formatEccentricity(e: number): string {
  return formatSig(e);
}
