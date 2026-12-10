import { describe, expect, it } from 'vitest';
import { TEMPLATES, TEMPLATE_CATEGORIES, templateById, type TemplateId } from '../scenarios/templates';
import {
  CATALOG_TABS, CATEGORY_LABELS, DEFAULT_QUICK_BAR, QUICK_BAR_SIZE, friendlyMass, friendlyRadius, parseQuickBar,
  searchTemplates, togglePin,
} from './bodyCatalog';

const ids = (list: { id: string }[]) => list.map((t) => t.id);
const text = (q: { mantissa: string; exponent: number | null; unit: string }) =>
  `${q.mantissa}${q.exponent === null ? '' : `e${q.exponent}`} ${q.unit}`;

describe('searchTemplates', () => {
  it('lists a category in catalog order, and everything under "all"', () => {
    expect(searchTemplates('', 'all')).toEqual(TEMPLATES);
    for (const c of TEMPLATE_CATEGORIES) {
      expect(searchTemplates('', c)).toEqual(TEMPLATES.filter((t) => t.category === c));
    }
    expect(CATALOG_TABS).toEqual([...TEMPLATE_CATEGORIES, 'all']);
    for (const c of TEMPLATE_CATEGORIES) expect(CATEGORY_LABELS[c].length).toBeGreaterThan(0);
  });

  it('matches every word in the name, description or category, across all tabs', () => {
    expect(ids(searchTemplates('tesla', 'stars'))).toEqual(['tesla-roadster']);
    expect(ids(searchTemplates('BLACK hole', 'planets'))).toEqual(['black-hole', 'supermassive-black-hole']);
    expect(ids(searchTemplates('sirius', 'all'))).toEqual(['a-star', 'white-dwarf']);
    expect(ids(searchTemplates('jupiter hot', 'all'))).toEqual(['hot-jupiter']);
    expect(ids(searchTemplates('spacecraft', 'all'))).toEqual(ids(TEMPLATES.filter((t) => t.category === 'spacecraft')));
    expect(searchTemplates('zzz', 'all')).toEqual([]);
  });

  it('ignores case, accents and extra spaces, and treats symbols literally', () => {
    expect(ids(searchTemplates('  eridani ', 'all'))).toEqual(['orange-dwarf']);
    expect(ids(searchTemplates('ε', 'all'))).toEqual(['orange-dwarf']); // a Greek letter is kept…
    expect(ids(searchTemplates('A*', 'all'))).toEqual(['supermassive-black-hole']); // …and so is a regex character
  });
});

describe('friendlyMass and friendlyRadius', () => {
  it('pick a readable unit for each kind of body', () => {
    expect(text(friendlyMass(templateById('sun-like')!.mass))).toBe('1 M☉');
    expect(text(friendlyMass(templateById('supermassive-black-hole')!.mass))).toBe('4,297,000 M☉');
    expect(text(friendlyMass(templateById('jupiter')!.mass))).toBe('1 M♃');
    expect(text(friendlyMass(templateById('earth')!.mass))).toBe('1 M⊕');
    expect(text(friendlyMass(templateById('pluto')!.mass))).toBe('0.002182 M⊕');
    expect(text(friendlyMass(templateById('ceres')!.mass))).toBe('9.38e20 kg');
    expect(text(friendlyMass(templateById('iss')!.mass))).toBe('419.7 t');
    expect(text(friendlyMass(templateById('tesla-roadster')!.mass))).toBe('1.35 t');
    expect(text(friendlyMass(templateById('tool-bag')!.mass))).toBe('13.6 kg');
    expect(text(friendlyRadius(templateById('tool-bag')!.radius))).toBe('0.28 m');
    expect(text(friendlyRadius(templateById('black-hole')!.radius))).toBe('29.53 km');
    expect(text(friendlyRadius(templateById('earth')!.radius))).toBe('6,371 km');
    expect(text(friendlyRadius(templateById('red-supergiant')!.radius))).toBe('764 R☉');
  });
});

describe('quick bar', () => {
  it('defaults to eight templates, the original six first', () => {
    expect(DEFAULT_QUICK_BAR).toHaveLength(QUICK_BAR_SIZE);
    expect(DEFAULT_QUICK_BAR.slice(0, 6)).toEqual(['asteroid', 'moon', 'rocky-planet', 'gas-giant', 'red-dwarf', 'sun-like']);
    expect(new Set(DEFAULT_QUICK_BAR).size).toBe(QUICK_BAR_SIZE);
    for (const id of DEFAULT_QUICK_BAR) expect(templateById(id)).toBeDefined();
  });

  it('reads a saved bar, keeping only known ids once, at most eight', () => {
    expect(parseQuickBar(null)).toEqual(DEFAULT_QUICK_BAR);
    expect(parseQuickBar('not json')).toEqual(DEFAULT_QUICK_BAR);
    expect(parseQuickBar('{"a":1}')).toEqual(DEFAULT_QUICK_BAR);
    expect(parseQuickBar('[]')).toEqual([]);
    expect(parseQuickBar('["comet","nope",3,"comet","__proto__","iss"]')).toEqual(['comet', 'iss']);
    const many = JSON.stringify(TEMPLATES.map((t) => t.id));
    expect(parseQuickBar(many)).toEqual(TEMPLATES.slice(0, QUICK_BAR_SIZE).map((t) => t.id));
  });

  it('pins at the end, unpins in place, and leaves a full bar alone', () => {
    const bar: TemplateId[] = ['moon', 'comet'];
    expect(togglePin(bar, 'iss')).toEqual(['moon', 'comet', 'iss']);
    expect(togglePin(bar, 'moon')).toEqual(['comet']);
    expect(togglePin(DEFAULT_QUICK_BAR, 'iss')).toBe(DEFAULT_QUICK_BAR);
    expect(togglePin(DEFAULT_QUICK_BAR, 'comet')).toHaveLength(QUICK_BAR_SIZE - 1);
  });
});
