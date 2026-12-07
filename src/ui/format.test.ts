import { describe, expect, it } from 'vitest';
import { DAY, YEAR } from '../physics/constants';
import { formatDate, formatDuration, formatWarp, nextWarp, WARP_STEPS } from './format';

describe('format', () => {
  it('formats durations with the largest fitting unit', () => {
    expect(formatDuration(1)).toBe('1.0 s');
    expect(formatDuration(30)).toBe('30 s');
    expect(formatDuration(90)).toBe('1.5 min');
    expect(formatDuration(DAY)).toBe('1.0 d');
    expect(formatDuration(7 * DAY)).toBe('7.0 d');
    expect(formatDuration(YEAR)).toBe('1.0 yr');
    expect(formatDuration(0.5)).toBe('0.5 s');
  });

  it('formats warp, with 0 as paused', () => {
    expect(formatWarp(DAY)).toBe('1.0 d/s');
    expect(formatWarp(0)).toBe('paused');
  });

  it('steps through the warp ladder and clamps at the ends', () => {
    expect(nextWarp(DAY, 1)).toBe(7 * DAY);
    expect(nextWarp(DAY, -1)).toBe(6 * 3600);
    expect(nextWarp(1, -1)).toBe(1);
    expect(nextWarp(WARP_STEPS[WARP_STEPS.length - 1], 1)).toBe(WARP_STEPS[WARP_STEPS.length - 1]);
    expect(nextWarp(5000, 1)).toBe(6 * 3600);
  });

  it('formats the simulated date from J2000', () => {
    expect(formatDate(0)).toBe('2000-01-01 12:00 UTC');
    expect(formatDate(DAY)).toBe('2000-01-02 12:00 UTC');
  });
});
