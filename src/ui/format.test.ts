import { describe, expect, it } from 'vitest';
import { DAY, YEAR } from '../physics/constants';
import { compactNumber, formatDate, formatDuration, formatWarp, nextWarp, WARP_STEPS } from './format';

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

  it('extends the ladder to 100 yr, 1 kyr, 1 Myr and 10 Myr per second for the galaxy', () => {
    expect(WARP_STEPS.slice(-5)).toEqual([10 * YEAR, 100 * YEAR, 1e3 * YEAR, 1e6 * YEAR, 1e7 * YEAR]);
    expect(nextWarp(10 * YEAR, 1)).toBe(100 * YEAR);
    expect(nextWarp(1e3 * YEAR, 1)).toBe(1e6 * YEAR);
    expect(nextWarp(1e7 * YEAR, 1)).toBe(1e7 * YEAR);
  });

  it('formats kiloyears and megayears', () => {
    expect(formatDuration(100 * YEAR)).toBe('100 yr');
    expect(formatDuration(1e3 * YEAR)).toBe('1.0 kyr');
    expect(formatDuration(999.97 * YEAR)).toBe('1.0 kyr');
    expect(formatDuration(25e3 * YEAR)).toBe('25 kyr');
    expect(formatDuration(1e6 * YEAR)).toBe('1.0 Myr');
    expect(formatDuration(1e7 * YEAR)).toBe('10 Myr');
    expect(formatDuration(3.5e9 * YEAR)).toBe('3500 Myr');
    expect(formatWarp(1e7 * YEAR)).toBe('10 Myr/s');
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
    expect(nextWarp(1e12, 1)).toBe(1e6 * YEAR); // 1e12 s is ~32 kyr
    expect(nextWarp(1e12, -1)).toBe(1e3 * YEAR);
    expect(nextWarp(1e20, -1)).toBe(1e7 * YEAR);
  });

  it('compactNumber: 4 significant figures with separators while short, else a mantissa × 10ⁿ', () => {
    expect(compactNumber(5513.6)).toEqual({ mantissa: '5,514', exponent: null });
    expect(compactNumber(0.687)).toEqual({ mantissa: '0.687', exponent: null });
    expect(compactNumber(1_234_567)).toEqual({ mantissa: '1,235,000', exponent: null }); // 9 characters: fits
    // A neutron star's density: 5.64e17 would be 23 characters.
    expect(compactNumber(5.6431e17)).toEqual({ mantissa: '5.64', exponent: 17 });
    expect(compactNumber(5.64e12)).toEqual({ mantissa: '5.64', exponent: 12 });
    expect(compactNumber(9.996e12)).toEqual({ mantissa: '1.00', exponent: 13 }); // rounding moves the exponent
    expect(compactNumber(1.2e-5)).toEqual({ mantissa: '1.20', exponent: -5 });
    expect(compactNumber(-3.5e14)).toEqual({ mantissa: '−3.50', exponent: 14 });
    expect(compactNumber(0)).toEqual({ mantissa: '0', exponent: null });
    expect(compactNumber(NaN)).toEqual({ mantissa: '—', exponent: null });
    // A narrower width switches sooner.
    expect(compactNumber(123_456, 5)).toEqual({ mantissa: '1.23', exponent: 5 });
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
    // Beyond the ±8.64e15 ms that Date supports (~270 kyr): the time since J2000.
    expect(formatDate(1e15)).toBe('J2000 + 32 Myr');
    expect(formatDate(-2e13)).toBe('J2000 − 634 kyr');
  });
});
