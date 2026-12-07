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

  it('picks the unit after rounding, so a value never shows as 60 s or 10.0 s', () => {
    expect(formatDuration(59.97)).toBe('1.0 min');
    expect(formatDuration(3599.9)).toBe('1.0 h');
    expect(formatDuration(9.97)).toBe('10 s');
    expect(formatDuration(57)).toBe('57 s');
    expect(formatDuration(NaN)).toBe('—');
    expect(formatWarp(Infinity)).toBe('—');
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

  it('moves an off-ladder warp to the nearest rung in the direction, treating ±3% as on the rung', () => {
    expect(nextWarp(5000, -1)).toBe(3600); // was 60: it stepped down from the rung below
    expect(nextWarp(2 * DAY, 1)).toBe(7 * DAY);
    expect(nextWarp(2 * DAY, -1)).toBe(DAY);
    expect(nextWarp(DAY * 1.02, 1)).toBe(7 * DAY);
    expect(nextWarp(DAY * 0.98, -1)).toBe(6 * 3600);
    expect(nextWarp(DAY * 0.98, 1)).toBe(7 * DAY);
    expect(nextWarp(DAY * 1.05, -1)).toBe(DAY);
    expect(nextWarp(0.5, -1)).toBe(1);
    expect(nextWarp(1e12, 1)).toBe(10 * YEAR);
    expect(nextWarp(1e12, -1)).toBe(10 * YEAR);
  });

  it('formats the simulated date from J2000', () => {
    expect(formatDate(0)).toBe('2000-01-01 12:00 UTC');
    expect(formatDate(DAY)).toBe('2000-01-02 12:00 UTC');
  });

  it('formats years past 9999 and before year 0, and gives up outside the Date range', () => {
    const J2000_MS = Date.UTC(2000, 0, 1, 12);
    const at = (ms: number) => (ms - J2000_MS) / 1000;
    expect(formatDate(at(Date.UTC(12000, 2, 1, 12, 5)))).toBe('12000-03-01 12:05 UTC');
    expect(formatDate(at(Date.UTC(-500, 0, 1, 12)))).toBe('-0500-01-01 12:00 UTC');
    expect(formatDate(NaN)).toBe('—');
    expect(formatDate(Infinity)).toBe('—');
    expect(formatDate(1e15)).toBe('—'); // ~3e7 years: beyond the ±8.64e15 ms that Date supports
  });
});
