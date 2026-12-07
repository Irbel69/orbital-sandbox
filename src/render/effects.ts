import { Kind } from '../physics/state';

/** Impact flashes fade out over this much wall time (ms). */
export const FLASH_MS = 1500;
/** At most this many flashes at once; a new one replaces the oldest. */
export const FLASH_MAX = 16;
const FLASH_MIN_PX = 16;
const FLASH_MAX_PX = 200;
/** Pixels per decade of impact energy, and the energy (J) at which the size starts to grow. */
const FLASH_PX_PER_DECADE = 12;
const FLASH_LOG10_ZERO = 24;
/** The prediction line is split into about this many dash + gap pairs. */
const DASHES = 100;

/**
 * Size (diameter, CSS px) of an impact flash for `energy` joules: log-scaled, so an asteroid strike
 * (~1e28 J, 48 px) and a planet merger (~1e33 J, 108 px) both read as flashes. Bounded to [16, 200] px.
 */
export function flashSizePx(energy: number): number {
  if (!(energy > 0) || !Number.isFinite(energy)) return FLASH_MIN_PX;
  const px = FLASH_PX_PER_DECADE * (Math.log10(energy) - FLASH_LOG10_ZERO);
  return Math.min(FLASH_MAX_PX, Math.max(FLASH_MIN_PX, px));
}

/** Opacity of a flash `ageMs` after the impact: 1, easing out to 0 at FLASH_MS. */
export function flashAlpha(ageMs: number): number {
  const t = Math.min(1, Math.max(0, ageMs / FLASH_MS));
  return (1 - t) * (1 - t);
}

/** Size factor of a flash `ageMs` after the impact: it expands from half to full size. */
export function flashGrowth(ageMs: number): number {
  const t = Math.min(1, Math.max(0, ageMs / FLASH_MS));
  return 0.5 + 0.5 * (1 - (1 - t) ** 3);
}

/** Appends `item`; while the list is longer than `max`, removes the oldest. Returns the removed items. */
export function addCapped<T>(list: T[], item: T, max: number): T[] {
  list.push(item);
  return list.length > max ? list.splice(0, list.length - max) : [];
}

/**
 * Writes the positions of the frame's test particles (debris) into `buffer` as float32, relative to
 * `origin` (the float64 subtraction happens here, so only small offsets reach the GPU). Returns the
 * buffer (a larger one, with room to spare, if it was too small) and the number of particles.
 */
export function packDebris(
  frame: { count: number; kinds: ArrayLike<number>; positions: ArrayLike<number> },
  origin: readonly number[],
  buffer: Float32Array<ArrayBuffer>,
): { buffer: Float32Array<ArrayBuffer>; count: number } {
  let n = 0;
  for (let i = 0; i < frame.count; i++) if (frame.kinds[i] === Kind.Test) n++;
  let out = buffer;
  if (out.length < 3 * n) out = new Float32Array(Math.max(3 * n, 2 * out.length));
  const p = frame.positions;
  let k = 0;
  for (let i = 0; i < frame.count; i++) {
    if (frame.kinds[i] !== Kind.Test) continue;
    out[k++] = p[3 * i] - origin[0];
    out[k++] = p[3 * i + 1] - origin[1];
    out[k++] = p[3 * i + 2] - origin[2];
  }
  return { buffer: out, count: n };
}

/** Dash (and gap) length for a dashed line of `totalLength` world units: about DASHES dashes. */
export function dashLength(totalLength: number): number {
  return totalLength > 0 && Number.isFinite(totalLength) ? totalLength / DASHES : 1;
}
