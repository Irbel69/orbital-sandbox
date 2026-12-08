import { describe, expect, it } from 'vitest';
import {
  commitDraft, MAX_RADIUS_KM, MAX_SPEED_KMS, formatDensity, formatEccentricity, formatInputKm, formatInputKms, parseRadiusKm, parseSpeedKms,
} from './inspectorInput';
import { parseMass } from './units';

describe('inspector input', () => {
  it('parses a radius in km to m, accepting 0 and rejecting negatives and junk', () => {
    expect(parseRadiusKm('6371')).toBe(6_371_000);
    expect(parseRadiusKm(' 1.5e3 ')).toBe(1_500_000);
    expect(parseRadiusKm('0')).toBe(0);
    for (const bad of ['', ' ', '-1', 'abc', '1,000', 'Infinity', '0x10', '1 km', '1e400']) {
      expect(parseRadiusKm(bad)).toBeNull();
    }
  });

  it('parses a speed in km/s to m/s, accepting 0', () => {
    expect(parseSpeedKms('29.78')).toBeCloseTo(29_780, 9);
    expect(parseSpeedKms('0')).toBe(0);
    expect(parseSpeedKms('.5')).toBe(500);
    for (const bad of ['', '-0.1', 'fast', 'NaN', '1e999']) expect(parseSpeedKms(bad)).toBeNull();
  });

  it('caps the radius at 1e9 km and the speed below the speed of light', () => {
    expect(MAX_RADIUS_KM).toBe(1e9);
    expect(MAX_SPEED_KMS).toBe(299_792.458);
    expect(parseRadiusKm('1e9')).toBe(1e12);
    expect(parseRadiusKm('1.0000001e9')).toBeNull();
    expect(parseSpeedKms('299792.457')).toBeCloseTo(299_792_457, 3);
    expect(parseSpeedKms('299792.458')).toBeNull();
    expect(parseSpeedKms('1e6')).toBeNull();
  });

  it('formats input values as plain numbers with 6 significant figures that parse back', () => {
    expect(formatInputKm(6_371_000)).toBe('6371');
    expect(formatInputKm(1_737_400)).toBe('1737.4');
    expect(formatInputKm(0)).toBe('0');
    expect(formatInputKm(NaN)).toBe('');
    expect(formatInputKms(29_784.69)).toBe('29.7847');
    expect(formatInputKms(1.2345678e-4)).toBe('1.23457e-7');
    for (const m of [6.371e6, 1.234567e9, 7e8, 2.5e-3]) {
      expect(parseRadiusKm(formatInputKm(m))!).toBeCloseTo(m, -Math.floor(Math.log10(m)) + 5);
    }
    expect(parseSpeedKms(formatInputKms(1.2345678e-4))).toBeCloseTo(1.23457e-4, 12);
  });

  it('commits nothing for unchanged text, flags invalid text and returns parsed values', () => {
    const parse = (t: string) => parseMass(t, 'M⊕');
    expect(commitDraft('1.000', '1.000', parse)).toEqual({ kind: 'unchanged' });
    expect(commitDraft(' 1.000 ', '1.000', parse)).toEqual({ kind: 'unchanged' });
    expect(commitDraft('0', '1.000', parse)).toEqual({ kind: 'invalid' });
    expect(commitDraft('', '1.000', parse)).toEqual({ kind: 'invalid' });
    expect(commitDraft('2', '1.000', parse)).toEqual({ kind: 'value', value: 2 * 5.9722e24 });
  });

  it('formats density and eccentricity', () => {
    expect(formatDensity(5513.6)).toBe('5,514 kg/m³');
    expect(formatDensity(0.687)).toBe('0.687 kg/m³');
    expect(formatDensity(NaN)).toBe('—');
    expect(formatEccentricity(0.0167086)).toBe('0.01671');
    expect(formatEccentricity(0)).toBe('0');
    expect(formatEccentricity(3.2e-7)).toBe('3.200e-7');
    expect(formatEccentricity(1.5)).toBe('1.500');
    expect(formatEccentricity(NaN)).toBe('—');
  });
});
