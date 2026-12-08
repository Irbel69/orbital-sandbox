import { describe, expect, it } from 'vitest';
import { DAY, YEAR } from '../physics/constants';
import { WARP_STEPS } from './format';
import {
  acceptSample, isLimited, SAMPLE_SETTLE_MS, SLIDER_MAX, SLIDER_MIN, sliderToWarp, smoothAchieved, snapWarp, WARP_MAX, WARP_MIN, warpToSlider,
} from './warp';

describe('warp slider', () => {
  it('spans 1 s/s to 10 Myr/s on a log10 scale', () => {
    expect(WARP_MIN).toBe(1);
    expect(WARP_MAX).toBe(1e7 * YEAR);
    expect(SLIDER_MIN).toBe(0);
    expect(SLIDER_MAX).toBeCloseTo(Math.log10(1e7 * YEAR), 12);
    expect(warpToSlider(1)).toBe(0);
    expect(warpToSlider(1000)).toBeCloseTo(3, 12);
  });

  it('clamps out-of-range warps and slider values', () => {
    expect(warpToSlider(0)).toBe(SLIDER_MIN);
    expect(warpToSlider(1e16)).toBe(SLIDER_MAX);
    expect(warpToSlider(NaN)).toBe(SLIDER_MIN);
    expect(sliderToWarp(-1)).toBe(WARP_MIN);
    expect(sliderToWarp(99)).toBe(WARP_MAX);
  });

  it('round-trips off-ladder warps', () => {
    for (const w of [2, 500, 2 * DAY, 3e7, 1e8]) expect(sliderToWarp(warpToSlider(w))).toBeCloseTo(w, 6);
  });

  it('snaps to a rung within ±3% and not beyond', () => {
    for (const rung of WARP_STEPS) {
      expect(snapWarp(rung * 1.029)).toBe(rung === WARP_MAX ? WARP_MAX : rung);
      expect(snapWarp(rung * 0.971)).toBe(rung === WARP_MIN ? WARP_MIN : rung);
      expect(sliderToWarp(warpToSlider(rung))).toBe(rung);
    }
    expect(snapWarp(DAY * 1.031)).toBeCloseTo(DAY * 1.031, 6);
    expect(snapWarp(DAY * 0.969)).toBeCloseTo(DAY * 0.969, 6);
    expect(sliderToWarp(Math.log10(DAY) + 0.01)).toBe(DAY); // 10^0.01 = 1.023
    expect(sliderToWarp(Math.log10(DAY) + 0.02)).not.toBe(DAY); // 10^0.02 = 1.047
  });
});

describe('achieved warp', () => {
  it('is an EMA with alpha 0.3, seeded by the first sample', () => {
    expect(smoothAchieved(null, 100)).toBe(100);
    expect(smoothAchieved(100, 200)).toBeCloseTo(130, 12);
    expect(smoothAchieved(100, 200, 0.5)).toBeCloseTo(150, 12);
    let ema: number | null = null;
    for (let k = 0; k < 40; k++) ema = smoothAchieved(ema, k % 2 ? 90 : 110);
    expect(ema!).toBeGreaterThan(90);
    expect(ema!).toBeLessThan(110);
  });

  it('is limited below 95% of the warp, never while paused or before a sample', () => {
    expect(isLimited(DAY, 0.94 * DAY, false)).toBe(true);
    expect(isLimited(DAY, 0.96 * DAY, false)).toBe(false);
    expect(isLimited(DAY, 0.5 * DAY, true)).toBe(false);
    expect(isLimited(DAY, null, false)).toBe(false);
  });
});

describe('acceptSample', () => {
  it('takes only frames received a settle time after the last warp or pause change', () => {
    expect(SAMPLE_SETTLE_MS).toBe(100);
    expect(acceptSample(1000, 1000, null)).toBe(false); // in flight when the change was sent
    expect(acceptSample(1099, 1000, null)).toBe(false);
    expect(acceptSample(1100, 1000, null)).toBe(true);
    expect(acceptSample(5000, -Infinity, null)).toBe(true);
  });

  it('does not count the same frame twice', () => {
    expect(acceptSample(2000, 1000, 2000)).toBe(false);
    expect(acceptSample(2016, 1000, 2000)).toBe(true);
  });
});
