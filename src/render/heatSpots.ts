/**
 * Molten impact sites (pure math, no Three.js). After a merge the survivor gets a "heat spot" around the
 * impact point: an emissive patch, white-yellow at its hottest, cooling through orange and deep red to
 * nothing. Purely visual: the simulation has no temperature.
 *
 * Each spot lives in the survivor's body-fixed frame (the textured sphere's local frame), so it turns with the
 * planet's spin. Its size comes from the impactor's size relative to the survivor, its peak heat and cooling
 * time from the impact energy. Cooling runs on simulated time with wall-clock bounds, so it can be watched at
 * any warp; paused, it freezes.
 */

type Vec3 = [number, number, number];

/** Spots per body; a new one replaces a cold one, else the oldest. Mirrored by the shader's array size. */
export const HEAT_SPOTS_MAX = 4;
/** Angular radius = this × the impactor's angular size seen from the survivor's centre, asin(r / R). */
const RADIUS_GAIN = 1.5;
export const HEAT_MIN_RADIUS = (3 * Math.PI) / 180;
export const HEAT_MAX_RADIUS = (80 * Math.PI) / 180;
/** Peak heat (the colour ramp's position, 0..1) runs from HEAT_MIN_PEAK to 1 over this decade range (J). */
const ENERGY_LOG10_LOW = 20; // a ~100 m asteroid
const ENERGY_LOG10_HIGH = 32; // Mars into Earth
export const HEAT_MIN_PEAK = 0.5;
/**
 * Cooling time constant in simulated seconds: TAU_REF at 1e28 J (a Vesta-class strike), ×10^TAU_SLOPE per
 * decade of energy, clamped. Mars into Earth (~4e31 J at 11 km/s) cools with τ ≈ 1.5 d.
 */
const TAU_REF_S = 2 * 3600;
const TAU_SLOPE = 0.35;
const TAU_MIN_S = 300;
const TAU_MAX_S = 30 * 86400;
/** The spot is gone after this many time constants (the curve is shifted to reach exactly zero there). */
export const COOL_SPAN = 4;
/** Visible lifetime in wall seconds (merge clock): at least MIN (more for bigger hits), at most MAX. */
export const LIFETIME_MIN_S = 4;
const LIFETIME_MIN_BIG_S = 12;
export const LIFETIME_MAX_S = 60;
/** Ramp-up (wall ms) when there is no sink-in to match. */
export const RAMP_DEFAULT_MS = 400;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Where `energy` sits on the [1e20, 1e32] J log scale, 0..1. */
export function energyFraction(energy: number): number {
  if (!(energy > 0) || !Number.isFinite(energy)) return energy === Infinity ? 1 : 0;
  return clamp01((Math.log10(energy) - ENERGY_LOG10_LOW) / (ENERGY_LOG10_HIGH - ENERGY_LOG10_LOW));
}

/**
 * Angular radius (rad) of the molten region for an impactor of radius `absorbed` hitting a survivor of radius
 * `survivor`: 1.5 × asin(min(1, r/R)), clamped to 3°–80°. Mars into Earth ≈ 47°, the Moon ≈ 23°.
 */
export function heatRadius(absorbed: number, survivor: number): number {
  if (!(survivor > 0) || !(absorbed > 0)) return HEAT_MIN_RADIUS;
  const a = RADIUS_GAIN * Math.asin(Math.min(1, absorbed / survivor));
  return Math.min(HEAT_MAX_RADIUS, Math.max(HEAT_MIN_RADIUS, a));
}

/** Peak heat (0..1 on the colour ramp) for an impact of `energy` J: 0.5 (orange) for a small rock, 1 (white). */
export function heatPeak(energy: number): number {
  return HEAT_MIN_PEAK + (1 - HEAT_MIN_PEAK) * energyFraction(energy);
}

/** Cooling time constant (simulated s) for `energy` J: 2 h at 1e28 J, ×10^0.35 per decade, 5 min to 30 d. */
export function coolingTau(energy: number): number {
  const decades = energy > 0 && Number.isFinite(energy) ? Math.log10(energy) - 28 : energy === Infinity ? 99 : -99;
  return Math.min(TAU_MAX_S, Math.max(TAU_MIN_S, TAU_REF_S * 10 ** (TAU_SLOPE * decades)));
}

/** Shortest visible lifetime (wall s) for `energy`: 4 s for a pebble, up to 12 s for a planet merger. */
export function minLifetimeS(energy: number): number {
  return LIFETIME_MIN_S + (LIFETIME_MIN_BIG_S - LIFETIME_MIN_S) * energyFraction(energy);
}

/**
 * Remaining heat (1 → 0) after cooling `p` time constants: an exponential shifted to reach exactly 0 at
 * COOL_SPAN (then it stays 0). Monotonic.
 */
export function coolCurve(p: number): number {
  if (!(p > 0)) return 1;
  if (p >= COOL_SPAN) return 0;
  const end = Math.exp(-COOL_SPAN);
  return (Math.exp(-p) - end) / (1 - end);
}

/**
 * Cooling progress (in time constants) gained over one frame: `dSimS` simulated seconds / τ, held between the
 * rates that end the spot in `maxLifeS` and `minLifeS` of wall time (`dWallS`). No wall time (paused): none.
 */
export function coolStep(dSimS: number, dWallS: number, tau: number, minLifeS: number, maxLifeS: number): number {
  if (!(dWallS > 0)) return 0;
  const sim = dSimS > 0 && tau > 0 ? dSimS / tau : 0;
  const slowest = (COOL_SPAN * dWallS) / maxLifeS;
  const fastest = (COOL_SPAN * dWallS) / minLifeS;
  return Math.min(fastest, Math.max(slowest, sim));
}

/** Fade-in (0 → 1, smoothstep) over the ramp, which matches the impactor's sink-in. */
export function rampIn(elapsedMs: number, rampMs: number): number {
  if (!(rampMs > 0)) return 1;
  const t = clamp01(elapsedMs / rampMs);
  return t * t * (3 - 2 * t);
}

/**
 * The emission ramp (linear RGB) against heat 0..1: off → deep red → red → orange → yellow → white-yellow.
 * The upper stops exceed 1 (luminance > 1 from 0.8 up), so only the hottest phase reaches the bloom pass
 * (threshold 1). The shader interpolates the same stops (`HEAT_RAMP_GLSL`).
 */
export const HEAT_RAMP: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 0, 0],
  [0.15, 0.22, 0.012, 0.002],
  [0.35, 0.85, 0.07, 0.01],
  [0.6, 1.3, 0.34, 0.04],
  [0.8, 2.0, 0.9, 0.2],
  [1, 2.5, 1.75, 0.95],
];

/** The ramp's colour at heat `t`, written into `out` (piecewise linear between the stops). */
export function heatColor(t: number, out: Vec3): Vec3 {
  const c = clamp01(t);
  for (let k = 1; k < HEAT_RAMP.length; k++) {
    const b = HEAT_RAMP[k];
    if (c <= b[0] || k === HEAT_RAMP.length - 1) {
      const a = HEAT_RAMP[k - 1];
      const f = (c - a[0]) / (b[0] - a[0]);
      out[0] = a[1] + (b[1] - a[1]) * f;
      out[1] = a[2] + (b[2] - a[2]) * f;
      out[2] = a[3] + (b[3] - a[3]) * f;
      return out;
    }
  }
  return out;
}

const glsl = (x: number) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

/** GLSL `vec3 heatRamp(float t)` built from HEAT_RAMP, so the shader and the tests share one table. */
export const HEAT_RAMP_GLSL = (() => {
  const lines = ['vec3 heatRamp(float t) {', '  t = clamp(t, 0.0, 1.0);'];
  for (let k = 1; k < HEAT_RAMP.length; k++) {
    const a = HEAT_RAMP[k - 1];
    const b = HEAT_RAMP[k];
    const va = `vec3(${glsl(a[1])}, ${glsl(a[2])}, ${glsl(a[3])})`;
    const vb = `vec3(${glsl(b[1])}, ${glsl(b[2])}, ${glsl(b[3])})`;
    const mix = `mix(${va}, ${vb}, (t - ${glsl(a[0])}) / ${glsl(b[0] - a[0])})`;
    lines.push(k === HEAT_RAMP.length - 1 ? `  return ${mix};` : `  if (t <= ${glsl(b[0])}) return ${mix};`);
  }
  lines.push('}');
  return lines.join('\n');
})();

/**
 * A world-frame direction in the body-fixed frame of a sphere oriented by `bodyQuaternion` (+X = prime
 * meridian M, +Y = pole P, +Z = M × P), written into `out`: the components along those axes.
 */
export function toBodyFixed(dir: readonly number[], pole: readonly number[], primeMeridian: readonly number[], out: Vec3): Vec3 {
  const [px, py, pz] = pole;
  const [mx, my, mz] = primeMeridian;
  // E = M × P
  const ex = my * pz - mz * py;
  const ey = mz * px - mx * pz;
  const ez = mx * py - my * px;
  out[0] = dir[0] * mx + dir[1] * my + dir[2] * mz;
  out[1] = dir[0] * px + dir[1] * py + dir[2] * pz;
  out[2] = dir[0] * ex + dir[1] * ey + dir[2] * ez;
  const n = Math.hypot(out[0], out[1], out[2]);
  if (n > 0) {
    out[0] /= n;
    out[1] /= n;
    out[2] /= n;
  } else {
    out[0] = 0;
    out[1] = 1;
    out[2] = 0;
  }
  return out;
}

/**
 * Up to HEAT_SPOTS_MAX spots of one body, packed for the shader: `dirs` is vec4 per spot (body-fixed unit
 * direction, cos of the angular radius) and `params` vec4 per spot (current heat 0..1, noise seed, 0, 0).
 * Pass both arrays as uniform values once; `advance` rewrites them in place (no allocation per frame).
 */
export class HeatSpotSet {
  readonly dirs = new Float32Array(4 * HEAT_SPOTS_MAX);
  readonly params = new Float32Array(4 * HEAT_SPOTS_MAX);
  private readonly peak = new Float64Array(HEAT_SPOTS_MAX);
  private readonly tau = new Float64Array(HEAT_SPOTS_MAX);
  private readonly minLife = new Float64Array(HEAT_SPOTS_MAX);
  private readonly progress = new Float64Array(HEAT_SPOTS_MAX);
  private readonly elapsedMs = new Float64Array(HEAT_SPOTS_MAX);
  private readonly rampMs = new Float64Array(HEAT_SPOTS_MAX);
  /** Insertion order (0 = empty slot): the oldest live spot is replaced first. */
  private readonly order = new Float64Array(HEAT_SPOTS_MAX);
  private counter = 0;
  /** Live spots (heat not yet run out). */
  active = 0;

  /**
   * Adds a spot at body-fixed unit direction `dir` with angular radius `radius` (rad) for an impact of
   * `energy` J; it fades in over `rampMs` of wall time. Returns the slot used.
   */
  add(dir: readonly number[], radius: number, energy: number, rampMs = RAMP_DEFAULT_MS): number {
    let slot = 0;
    for (let k = 0; k < HEAT_SPOTS_MAX; k++) {
      if (this.order[k] === 0) {
        slot = k;
        break;
      }
      if (this.order[k] < this.order[slot]) slot = k;
    }
    if (this.order[slot] === 0) this.active++;
    this.order[slot] = ++this.counter;
    this.dirs[4 * slot] = dir[0];
    this.dirs[4 * slot + 1] = dir[1];
    this.dirs[4 * slot + 2] = dir[2];
    this.dirs[4 * slot + 3] = Math.cos(radius);
    this.peak[slot] = heatPeak(energy);
    this.tau[slot] = coolingTau(energy);
    this.minLife[slot] = minLifetimeS(energy);
    this.progress[slot] = 0;
    this.elapsedMs[slot] = 0;
    this.rampMs[slot] = Math.max(RAMP_DEFAULT_MS, rampMs);
    this.params[4 * slot] = 0;
    // A per-spot noise offset, so two spots never share a pattern (golden-ratio sequence, deterministic).
    this.params[4 * slot + 1] = ((this.counter * 0.6180339887) % 1) * 97;
    return slot;
  }

  /** One frame: `dSimS` simulated seconds and `dWallMs` merge-clock ms passed (both 0 while paused). */
  advance(dSimS: number, dWallMs: number): void {
    if (this.active === 0) return;
    const dWallS = dWallMs / 1000;
    for (let k = 0; k < HEAT_SPOTS_MAX; k++) {
      if (this.order[k] === 0) continue;
      this.elapsedMs[k] += Math.max(0, dWallMs);
      this.progress[k] += coolStep(dSimS, dWallS, this.tau[k], this.minLife[k], LIFETIME_MAX_S);
      const heat = this.peak[k] * coolCurve(this.progress[k]) * rampIn(this.elapsedMs[k], this.rampMs[k]);
      this.params[4 * k] = heat;
      if (this.progress[k] >= COOL_SPAN) this.remove(k);
    }
  }

  /** The current heat of slot `k` (0 when empty). */
  heat(k: number): number {
    return this.params[4 * k];
  }

  /** Drops every spot (load, undo, rewind, the body gone). */
  clear(): void {
    if (this.active === 0) return;
    for (let k = 0; k < HEAT_SPOTS_MAX; k++) this.remove(k);
  }

  private remove(k: number): void {
    if (this.order[k] !== 0) this.active--;
    this.order[k] = 0;
    this.params[4 * k] = 0;
    // cos radius 2: no fragment is ever inside an empty slot.
    this.dirs[4 * k + 3] = 2;
  }

  constructor() {
    for (let k = 0; k < HEAT_SPOTS_MAX; k++) this.dirs[4 * k + 3] = 2;
  }
}
