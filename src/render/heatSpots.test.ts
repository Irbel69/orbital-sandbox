import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { bodyQuaternion } from './bodyVisual';
import {
  COOL_SPAN, HEAT_MAX_RADIUS, HEAT_MIN_PEAK, HEAT_MIN_RADIUS, HEAT_RAMP, HEAT_RAMP_GLSL, HEAT_SPOTS_MAX, HeatSpotSet,
  LIFETIME_MAX_S, LIFETIME_MIN_S, coolCurve, coolStep, coolingTau, heatColor, heatPeak, heatRadius, minLifetimeS,
  rampIn, toBodyFixed,
} from './heatSpots';
import { bodyAxes } from './orientation';

type Vec3 = [number, number, number];
const DEG = Math.PI / 180;
const R_EARTH = 6371e3;
/** Mars into Earth at about 11 km/s: ½ m v². */
const E_MARS = 0.5 * 6.42e23 * 11e3 ** 2;
/** A Vesta-class asteroid at 20 km/s. */
const E_VESTA = 0.5 * 2.6e20 * 20e3 ** 2;

/** Frames of `frameMs` wall ms at `warp` simulated s per wall s until the set is cold; returns the wall seconds. */
function lifetime(set: HeatSpotSet, warp: number, frameMs = 16): number {
  let ms = 0;
  while (set.active > 0 && ms < 600_000) {
    set.advance((warp * frameMs) / 1000, frameMs);
    ms += frameMs;
  }
  return ms / 1000;
}

describe('heatRadius', () => {
  it('scales the impactor\'s angular size from the survivor\'s centre by 1.5', () => {
    expect(heatRadius(3390e3, R_EARTH) / DEG).toBeCloseTo(1.5 * Math.asin(3390 / 6371) / DEG, 9); // ≈ 48°
    expect(heatRadius(1737e3, R_EARTH) / DEG).toBeCloseTo(23.7, 1); // the Moon
  });
  it('clamps to 3°–80° and survives bad input', () => {
    expect(heatRadius(250, R_EARTH)).toBe(HEAT_MIN_RADIUS); // a Bennu-sized rock
    expect(heatRadius(262e3, R_EARTH) / DEG).toBeCloseTo(3.5, 1); // Vesta: just above the floor
    expect(heatRadius(1, R_EARTH)).toBe(HEAT_MIN_RADIUS);
    expect(heatRadius(R_EARTH, R_EARTH)).toBe(HEAT_MAX_RADIUS);
    expect(heatRadius(10 * R_EARTH, R_EARTH)).toBe(HEAT_MAX_RADIUS);
    expect(heatRadius(0, R_EARTH)).toBe(HEAT_MIN_RADIUS);
    expect(heatRadius(1e3, 0)).toBe(HEAT_MIN_RADIUS);
    expect(HEAT_MIN_RADIUS / DEG).toBeCloseTo(3, 12);
    expect(HEAT_MAX_RADIUS / DEG).toBeCloseTo(80, 12);
  });
  it('grows with the impactor', () => {
    let last = 0;
    for (const r of [1e5, 5e5, 1e6, 2e6, 4e6, 6e6]) {
      const a = heatRadius(r, R_EARTH);
      expect(a).toBeGreaterThanOrEqual(last);
      last = a;
    }
  });
});

describe('heatPeak and coolingTau', () => {
  it('maps energy to a peak heat from orange to white', () => {
    expect(heatPeak(1e10)).toBe(HEAT_MIN_PEAK);
    expect(heatPeak(E_MARS)).toBeGreaterThan(0.95);
    expect(heatPeak(1e33)).toBe(1);
    expect(heatPeak(E_VESTA)).toBeGreaterThan(HEAT_MIN_PEAK);
    expect(heatPeak(E_VESTA)).toBeLessThan(1);
    expect(heatPeak(Number.NaN)).toBe(HEAT_MIN_PEAK);
    expect(heatPeak(0)).toBe(HEAT_MIN_PEAK);
  });
  it('cools a planet-scale impact over days and a small one over hours or less', () => {
    const mars = coolingTau(E_MARS);
    expect(mars / 3600).toBeGreaterThan(24);
    expect(mars / 86400).toBeLessThan(5);
    expect(coolingTau(1e28) / 3600).toBeCloseTo(2, 9);
    expect(coolingTau(1e15)).toBe(300);
    expect(coolingTau(1e45)).toBe(30 * 86400);
    expect(coolingTau(Number.NaN)).toBe(300);
  });
  it('gives big impacts a longer shortest lifetime', () => {
    expect(minLifetimeS(1e10)).toBe(LIFETIME_MIN_S);
    expect(minLifetimeS(E_MARS)).toBeGreaterThan(11);
    expect(minLifetimeS(1e40)).toBe(12);
  });
});

describe('coolCurve', () => {
  it('is 1 at the start, monotonic, and exactly 0 from COOL_SPAN on', () => {
    expect(coolCurve(0)).toBe(1);
    expect(coolCurve(-1)).toBe(1);
    expect(coolCurve(COOL_SPAN)).toBe(0);
    expect(coolCurve(COOL_SPAN + 5)).toBe(0);
    let last = 1;
    for (let p = 0.01; p < COOL_SPAN; p += 0.01) {
      const c = coolCurve(p);
      expect(c).toBeLessThan(last);
      expect(c).toBeGreaterThan(0);
      last = c;
    }
  });
  it('is close to e^-p early on', () => {
    expect(coolCurve(1)).toBeCloseTo(Math.exp(-1), 1);
  });
});

describe('coolStep', () => {
  const tau = 3600;
  it('follows simulated time between the wall-clock bounds', () => {
    // 1 wall s at a warp of one τ per 10 s: 0.1 τ, between 4/60 and 4/4.
    expect(coolStep(360, 1, tau, 4, 60)).toBeCloseTo(0.1, 12);
  });
  it('never takes longer than the longest lifetime (slow warp)', () => {
    expect(coolStep(1, 1, tau, 4, 60)).toBeCloseTo(COOL_SPAN / 60, 12);
  });
  it('never ends faster than the shortest lifetime (extreme warp)', () => {
    expect(coolStep(1e9, 1, tau, 4, 60)).toBeCloseTo(COOL_SPAN / 4, 12);
  });
  it('freezes without wall time (paused)', () => {
    expect(coolStep(0, 0, tau, 4, 60)).toBe(0);
    expect(coolStep(1e6, 0, tau, 4, 60)).toBe(0);
  });
});

describe('rampIn', () => {
  it('fades in over the ramp', () => {
    expect(rampIn(0, 1000)).toBe(0);
    expect(rampIn(500, 1000)).toBeCloseTo(0.5, 12);
    expect(rampIn(1000, 1000)).toBe(1);
    expect(rampIn(5000, 1000)).toBe(1);
    expect(rampIn(0, 0)).toBe(1);
  });
});

describe('heatColor', () => {
  const lum = (c: Vec3) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  it('runs from black through red and orange to white-yellow', () => {
    const c: Vec3 = [0, 0, 0];
    expect(heatColor(0, c)).toEqual([0, 0, 0]);
    expect(heatColor(-1, c)).toEqual([0, 0, 0]);
    heatColor(1, c);
    expect(c).toEqual([2.5, 1.75, 0.95]);
    // Red dominates at low heat; the hue gets warmer-to-whiter as it rises.
    heatColor(0.3, c);
    expect(c[0]).toBeGreaterThan(5 * c[1]);
    heatColor(0.6, c);
    expect(c[1] / c[0]).toBeGreaterThan(0.2);
    expect(c[1] / c[0]).toBeLessThan(0.4);
  });
  it('blooms (luminance > 1) only in the hottest phase, and brightens monotonically', () => {
    const c: Vec3 = [0, 0, 0];
    expect(lum(heatColor(0.6, c))).toBeLessThan(1);
    expect(lum(heatColor(0.8, c))).toBeGreaterThan(1);
    let last = -1;
    for (let t = 0; t <= 1.0001; t += 0.01) {
      const l = lum(heatColor(t, c));
      expect(l).toBeGreaterThanOrEqual(last);
      last = l;
    }
  });
  it('is the table the shader interpolates', () => {
    for (const stop of HEAT_RAMP) {
      expect(HEAT_RAMP_GLSL).toContain(`${stop[1] === Math.trunc(stop[1]) ? stop[1].toFixed(1) : stop[1]}`);
    }
    expect(HEAT_RAMP_GLSL.startsWith('vec3 heatRamp(float t) {')).toBe(true);
  });
});

describe('toBodyFixed', () => {
  it('inverts the sphere\'s orientation (bodyQuaternion)', () => {
    const { pole, primeMeridian } = bodyAxes(286.13, 63.87, 1.234);
    const q = bodyQuaternion(pole, primeMeridian, new THREE.Quaternion());
    const local = new THREE.Vector3(0.3, -0.5, 0.81).normalize();
    const world = local.clone().applyQuaternion(q);
    const out = toBodyFixed([world.x, world.y, world.z], pole, primeMeridian, [0, 0, 0]);
    expect(out[0]).toBeCloseTo(local.x, 12);
    expect(out[1]).toBeCloseTo(local.y, 12);
    expect(out[2]).toBeCloseTo(local.z, 12);
  });
  it('maps the pole to +Y and the prime meridian to +X', () => {
    const { pole, primeMeridian } = bodyAxes(0, 90, 0.7);
    const p = toBodyFixed(pole, pole, primeMeridian, [0, 0, 0]);
    expect(p[1]).toBeCloseTo(1, 12);
    const m = toBodyFixed(primeMeridian, pole, primeMeridian, [0, 0, 0]);
    expect(m[0]).toBeCloseTo(1, 12);
  });
  it('normalises, and falls back to the pole for a zero vector', () => {
    const { pole, primeMeridian } = bodyAxes(0, 90, 0);
    const out = toBodyFixed([5, 0, 0], pole, primeMeridian, [0, 0, 0]);
    expect(Math.hypot(...out)).toBeCloseTo(1, 12);
    expect(toBodyFixed([0, 0, 0], pole, primeMeridian, [0, 0, 0])).toEqual([0, 1, 0]);
  });
});

describe('HeatSpotSet', () => {
  it('packs a spot for the shader and fades it in over the ramp', () => {
    const set = new HeatSpotSet();
    expect(set.dirs[3]).toBe(2); // empty slots: cos radius 2, inside nowhere
    const slot = set.add([0, 0, 1], 30 * DEG, E_MARS, 1000);
    expect(slot).toBe(0);
    expect(set.active).toBe(1);
    expect([...set.dirs.slice(0, 4)]).toEqual([0, 0, 1, Math.fround(Math.cos(30 * DEG))]);
    expect(set.heat(0)).toBe(0);
    set.advance(1, 500);
    const mid = set.heat(0);
    expect(mid).toBeGreaterThan(0.3);
    expect(mid).toBeLessThan(0.7);
    set.advance(1, 500);
    expect(set.heat(0)).toBeGreaterThan(0.9);
  });
  it('cools monotonically to zero after the ramp, then frees the slot', () => {
    const set = new HeatSpotSet();
    set.add([1, 0, 0], 10 * DEG, E_VESTA, 0);
    set.advance(0, 400); // through the default ramp
    let last = set.heat(0);
    while (set.active > 0) {
      set.advance(600, 16);
      expect(set.heat(0)).toBeLessThanOrEqual(last);
      last = set.heat(0);
    }
    expect(set.heat(0)).toBe(0);
    expect(set.dirs[3]).toBe(2);
  });
  it('lasts between the wall-clock bounds at any warp', () => {
    for (const warp of [1, 3600, 86400, 3.15e7, 3.15e13]) {
      for (const energy of [1e20, E_VESTA, E_MARS]) {
        const set = new HeatSpotSet();
        set.add([1, 0, 0], 0.1, energy);
        const s = lifetime(set, warp);
        expect(s).toBeGreaterThanOrEqual(minLifetimeS(energy) - 0.05);
        expect(s).toBeLessThanOrEqual(LIFETIME_MAX_S + 0.05);
      }
    }
  });
  it('follows simulated time in between: Mars into Earth at 3 hours per second lasts ~4τ of sim time', () => {
    const set = new HeatSpotSet();
    set.add([1, 0, 0], 0.5, E_MARS);
    const s = lifetime(set, 10800);
    expect(s).toBeCloseTo((COOL_SPAN * coolingTau(E_MARS)) / 10800, 0);
  });
  it('freezes while paused', () => {
    const set = new HeatSpotSet();
    set.add([1, 0, 0], 0.5, E_MARS, 0);
    set.advance(100, 1000);
    const h = set.heat(0);
    for (let k = 0; k < 100; k++) set.advance(0, 0);
    expect(set.heat(0)).toBe(h);
    expect(set.active).toBe(1);
  });
  it('replaces a free slot first, then the oldest', () => {
    const set = new HeatSpotSet();
    for (let k = 0; k < HEAT_SPOTS_MAX; k++) expect(set.add([1, 0, 0], 0.1, 1e25)).toBe(k);
    expect(set.active).toBe(HEAT_SPOTS_MAX);
    expect(set.add([0, 1, 0], 0.1, 1e25)).toBe(0); // the oldest
    expect(set.add([0, 1, 0], 0.1, 1e25)).toBe(1);
    expect(set.active).toBe(HEAT_SPOTS_MAX);
    set.clear();
    expect(set.active).toBe(0);
    expect(set.add([0, 0, 1], 0.1, 1e25)).toBe(0);
  });
  it('gives each spot its own noise seed', () => {
    const set = new HeatSpotSet();
    set.add([1, 0, 0], 0.1, 1e25);
    set.add([1, 0, 0], 0.1, 1e25);
    expect(set.params[1]).not.toBe(set.params[5]);
  });
});
