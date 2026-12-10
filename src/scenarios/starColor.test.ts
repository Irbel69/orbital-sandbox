import { describe, expect, it } from 'vitest';
import { blackbodyColor } from './starColor';

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

describe('blackbodyColor', () => {
  it('matches Charity’s table at a few temperatures (within 4/255 per channel)', () => {
    // vendian.org "What color is a star?" (CIE 1964 10°, D65 white point), blackbody colours in sRGB.
    const table: [number, [number, number, number]][] = [
      [3000, [255, 180, 107]],
      [4000, [255, 206, 166]],
      [10000, [204, 219, 255]],
    ];
    for (const [k, expected] of table) {
      rgb(blackbodyColor(k)).forEach((c, i) => expect(Math.abs(c - expected[i])).toBeLessThanOrEqual(4));
    }
  });

  it('is white near 6,600 K, redder below and bluer above', () => {
    expect(rgb(blackbodyColor(6600)).every((c) => c >= 250)).toBe(true);
    const [r3, , b3] = rgb(blackbodyColor(3000));
    const [r20, , b20] = rgb(blackbodyColor(20000));
    expect(r3).toBeGreaterThan(b3);
    expect(b20).toBeGreaterThan(r20);
  });

  it('clamps outside 1,000–40,000 K and always gives #rrggbb', () => {
    expect(blackbodyColor(1e6)).toBe(blackbodyColor(40000));
    expect(blackbodyColor(10)).toBe(blackbodyColor(1000));
    for (const k of [500, 1000, 2500, 5772, 6600, 6700, 9940, 25000, 1e6]) expect(blackbodyColor(k)).toMatch(/^#[0-9a-f]{6}$/);
  });
});
