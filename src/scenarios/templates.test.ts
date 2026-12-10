import { describe, expect, it } from 'vitest';
import { G } from '../physics/constants';
import { BODY_STYLES } from '../render/bodyStyles';
import { LIMITS } from '../sim/sceneDoc';
import {
  balancesByDefault, isTemplateId, nextName, TEMPLATE_CATEGORIES, TEMPLATE_IDS, TEMPLATES, templateById,
} from './templates';

const density = (t: { mass: number; radius: number }) => t.mass / ((4 / 3) * Math.PI * t.radius ** 3);
const t = (id: string) => templateById(id)!;

describe('body templates', () => {
  it('lists every id once, in catalog order, with unique names', () => {
    expect(TEMPLATES.map((x) => x.id)).toEqual([...TEMPLATE_IDS]);
    expect(new Set(TEMPLATE_IDS).size).toBe(TEMPLATE_IDS.length);
    expect(new Set(TEMPLATES.map((x) => x.name)).size).toBe(TEMPLATES.length);
    for (const x of TEMPLATES) expect(templateById(x.id)).toBe(x);
    expect(templateById('nope')).toBeUndefined();
    expect(templateById('constructor')).toBeUndefined();
    expect(isTemplateId('comet')).toBe(true);
    expect(isTemplateId('__proto__')).toBe(false);
    expect(isTemplateId(3)).toBe(false);
  });

  it('keeps each category together, in category order', () => {
    const order = TEMPLATES.map((x) => TEMPLATE_CATEGORIES.indexOf(x.category));
    expect(order.every((c) => c >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const c of TEMPLATE_CATEGORIES) expect(TEMPLATES.some((x) => x.category === c)).toBe(true);
  });

  it('has valid data a scene document accepts', () => {
    for (const x of TEMPLATES) {
      expect(x.color, x.id).toMatch(/^#[0-9a-f]{6}$/i);
      expect(Number.isFinite(x.mass) && x.mass > 0 && x.mass <= LIMITS.mass, x.id).toBe(true);
      expect(Number.isFinite(x.radius) && x.radius > 0 && x.radius <= LIMITS.radius, x.id).toBe(true);
      expect(x.description.length, x.id).toBeGreaterThan(0);
      expect(x.description.length, x.id).toBeLessThanOrEqual(60);
      if (x.style !== undefined) expect(Object.hasOwn(BODY_STYLES, x.style), `${x.id}: ${x.style}`).toBe(true);
    }
  });

  it('has a plausible density for each kind of body', () => {
    // Rock and ice 1–8 g/cm³ (Ceres 2.16, Moon 3.34, Earth 5.51); gas and ice giants 0.5–2 (Jupiter 1.33,
    // Saturn 0.69); a comet nucleus ~0.4–0.6; spacecraft are mostly empty space; main-sequence stars 0.01–40
    // (the Sun 1.41, an M dwarf of 0.2 M☉ and 0.2 R☉ ~35); giants far below; white dwarfs ~10⁹ kg/m³ (Sirius B
    // 2.6 × 10⁹), neutron stars ~4 × 10¹⁷.
    const ranges: Partial<Record<string, [number, number]>> = {
      asteroid: [1000, 8000], ceres: [1000, 8000], moon: [1000, 8000], 'rocky-planet': [1000, 8000],
      'super-earth': [4000, 12000], 'ocean-world': [2000, 4500], earth: [5000, 6000], mars: [3500, 4500],
      'gas-giant': [500, 2000], 'hot-jupiter': [300, 2000], saturn: [500, 800], 'ice-giant': [1000, 2000],
      'small-asteroid': [800, 1500], comet: [200, 800],
      'sun-like': [1000, 2000], 'red-dwarf': [1e4, 1e5], 'orange-dwarf': [1000, 5000], 'a-star': [500, 1000],
      'red-giant': [1e-3, 1e-1], 'red-supergiant': [1e-6, 1e-4], 'white-dwarf': [1e9, 5e9], 'neutron-star': [1e17, 1e18],
      'tesla-roadster': [1, 100], iss: [0.1, 10],
    };
    for (const [id, [lo, hi]] of Object.entries(ranges) as [string, [number, number]][]) {
      expect(density(t(id)), id).toBeGreaterThan(lo);
      expect(density(t(id)), id).toBeLessThan(hi);
    }
  });

  it('draws black holes at their Schwarzschild radius, and not as stars', () => {
    const c = 299_792_458;
    for (const id of ['black-hole', 'supermassive-black-hole']) {
      const bh = t(id);
      expect(bh.radius).toBeCloseTo((2 * G * bh.mass) / c ** 2, 6);
      expect(bh.star).toBeUndefined();
      expect(BODY_STYLES[bh.style!].look).toBe('black-hole');
    }
    // 10 M☉ → 29.5 km; Sgr A* → 0.085 AU.
    expect(t('black-hole').radius / 1e3).toBeCloseTo(29.5, 0);
    expect(t('supermassive-black-hole').radius).toBeCloseTo(1.269e10, -8);
  });

  it('marks the stars as stars and colours them by temperature', () => {
    const stars = TEMPLATES.filter((x) => x.star);
    expect(stars.every((x) => x.category === 'stars')).toBe(true);
    expect(stars.map((x) => x.id)).toContain('neutron-star');
    // Bluer as the spectral class gets hotter: the blue channel grows from M to B.
    const blue = (id: string) => parseInt(t(id).color.slice(5, 7), 16);
    const seq = ['red-dwarf', 'orange-dwarf', 'sun-like', 'f-star', 'a-star', 'b-star'];
    for (let i = 1; i < seq.length; i++) expect(blue(seq[i]), seq[i]).toBeGreaterThanOrEqual(blue(seq[i - 1]));
  });

  it('gives spacecraft their own look, and no texture', () => {
    for (const x of TEMPLATES.filter((y) => y.category === 'spacecraft')) {
      const style = BODY_STYLES[x.style!];
      expect(style.look, x.id).toBe('artificial');
      expect(style.map, x.id).toBeUndefined();
    }
    expect(t('tesla-roadster').mass).toBe(1350);
  });

  it('balances momentum by default for stars and stellar remnants only', () => {
    const on = TEMPLATES.filter(balancesByDefault).map((x) => x.id);
    for (const id of ['red-dwarf', 'sun-like', 'white-dwarf', 'neutron-star', 'black-hole', 'supermassive-black-hole']) {
      expect(on).toContain(id);
    }
    for (const id of ['jupiter', 'moon', 'comet', 'iss']) expect(on).not.toContain(id);
  });

  it('does not give the generic planets Earth’s texture (a second Earth would be confusing)', () => {
    for (const id of ['rocky-planet', 'super-earth', 'ocean-world']) expect(t(id).style).not.toBe('Earth');
    expect(t('earth').style).toBe('Earth');
  });
});

describe('nextName', () => {
  it('numbers from 1', () => {
    expect(nextName('Rocky planet', [])).toBe('Rocky planet 1');
    expect(nextName('Rocky planet', ['Earth', 'Moon'])).toBe('Rocky planet 1');
    expect(nextName('Earth', ['Earth', 'Moon'])).toBe('Earth 1');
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
