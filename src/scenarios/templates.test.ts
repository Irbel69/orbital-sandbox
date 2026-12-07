import { describe, expect, it } from 'vitest';
import { BODY_STYLES } from '../render/bodyStyles';
import { nextName, TEMPLATES, templateById } from './templates';

const density = (t: { mass: number; radius: number }) => t.mass / ((4 / 3) * Math.PI * t.radius ** 3);

describe('body templates', () => {
  it('has the six templates in palette order, with unique ids and names', () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual(['asteroid', 'moon', 'rocky-planet', 'gas-giant', 'red-dwarf', 'sun-like']);
    expect(new Set(TEMPLATES.map((t) => t.name)).size).toBe(TEMPLATES.length);
    for (const t of TEMPLATES) {
      expect(t.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(t.mass).toBeGreaterThan(0);
      expect(t.radius).toBeGreaterThan(0);
      if (t.style !== undefined) expect(BODY_STYLES[t.style]).toBeDefined();
      expect(templateById(t.id)).toBe(t);
    }
    expect(templateById('nope')).toBeUndefined();
  });

  it('has a plausible density for each kind of body', () => {
    // Rock and ice 1–8 g/cm³ (Ceres 2.16, Moon 3.34, Earth 5.51); gas giants 0.5–2 (Jupiter 1.33);
    // the Sun 1.41; an M dwarf of 0.2 M☉ and 0.2 R☉ is 25× denser, ~35 g/cm³.
    const ranges: Record<string, [number, number]> = {
      asteroid: [1000, 8000], moon: [1000, 8000], 'rocky-planet': [1000, 8000],
      'gas-giant': [500, 2000], 'sun-like': [1000, 2000], 'red-dwarf': [1e4, 1e5],
    };
    for (const t of TEMPLATES) {
      const [lo, hi] = ranges[t.id];
      expect(density(t)).toBeGreaterThan(lo);
      expect(density(t)).toBeLessThan(hi);
    }
  });

  it('marks only the stars as stars', () => {
    expect(TEMPLATES.filter((t) => t.star).map((t) => t.id)).toEqual(['red-dwarf', 'sun-like']);
  });

  it('does not give the rocky planet Earth’s texture (a second Earth would be confusing)', () => {
    expect(templateById('rocky-planet')!.style).not.toBe('Earth');
  });
});

describe('nextName', () => {
  it('numbers from 1', () => {
    expect(nextName('Rocky planet', [])).toBe('Rocky planet 1');
    expect(nextName('Rocky planet', ['Earth', 'Moon'])).toBe('Rocky planet 1');
  });

  it('continues after the highest number in use (gaps are not filled)', () => {
    expect(nextName('Rocky planet', ['Rocky planet 1'])).toBe('Rocky planet 2');
    expect(nextName('Rocky planet', ['Rocky planet 3', 'Rocky planet 1'])).toBe('Rocky planet 4');
  });

  it('only counts exact "<base> <n>" names', () => {
    expect(nextName('Moon', ['Moon', 'Moon 2b', 'Moonlet 5', 'Moon 0x9', 'Gas giant 7'])).toBe('Moon 1');
    expect(nextName('Moon', ['Moon 2', 'Moon 10'])).toBe('Moon 11');
  });

  it('treats regex characters in the base literally', () => {
    expect(nextName('Sun-like star', ['Sun-like star 1', 'SunXlike star 4'])).toBe('Sun-like star 2');
    expect(nextName('a.b', ['axb 3'])).toBe('a.b 1');
  });
});
