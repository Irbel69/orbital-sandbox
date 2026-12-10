import {
  TEMPLATE_CATEGORIES, TEMPLATES, isTemplateId, type BodyTemplate, type TemplateCategory, type TemplateId,
} from '../scenarios/templates';
import { R_SUN } from '../physics/ephemeris';
import { compactNumber, type CompactNumber } from './format';
import { MASS_UNITS, type MassUnit } from './units';

/** Tab labels of the catalog's categories. */
export const CATEGORY_LABELS: Readonly<Record<TemplateCategory, string>> = {
  stars: 'Stars',
  planets: 'Planets',
  moons: 'Moons & dwarfs',
  small: 'Small bodies',
  spacecraft: 'Spacecraft',
};

/** The catalog's tabs: every category, then all of them. */
export type CatalogTab = TemplateCategory | 'all';
export const CATALOG_TABS: readonly CatalogTab[] = [...TEMPLATE_CATEGORIES, 'all'];

/**
 * The templates of `tab` whose name, description or category contain every word of `query` (case- and
 * accent-insensitive), in catalog order. A non-empty query searches every category, whatever the tab.
 */
export function searchTemplates(query: string, tab: CatalogTab, templates: readonly BodyTemplate[] = TEMPLATES): BodyTemplate[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return templates.filter((t) => tab === 'all' || t.category === tab);
  return templates.filter((t) => {
    const text = fold(`${t.name} ${t.description} ${CATEGORY_LABELS[t.category]}`);
    return words.every((w) => text.includes(w));
  });
}

/** Lower case without diacritics, so "eridani" finds "ε Eridani" and "a*" stays literal. */
function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();
}

/** A number and its unit, for display: the number may need a ×10ⁿ (see compactNumber). */
export interface FriendlyQuantity extends CompactNumber {
  unit: string;
}

/**
 * A mass in the unit that reads best: Sun masses from 0.08 M☉ (the lightest stars), Jupiter masses from
 * 0.1 M♃, Earth masses from 0.001 M⊕ (Pluto), else tonnes from 1 t, else kg.
 */
export function friendlyMass(kg: number): FriendlyQuantity {
  const pick = (unit: MassUnit) => ({ ...compactNumber(kg / MASS_UNITS[unit], 9), unit });
  if (kg >= 0.08 * MASS_UNITS['M☉']) return pick('M☉');
  if (kg >= 0.1 * MASS_UNITS['M♃']) return pick('M♃');
  if (kg >= 1e-3 * MASS_UNITS['M⊕']) return pick('M⊕');
  if (kg >= 1e3 && kg < 1e9) return { ...compactNumber(kg / 1e3, 9), unit: 't' };
  return { ...compactNumber(kg, 9), unit: 'kg' };
}

/** A radius in m below 1 km, km below 100,000 km, else Sun radii. */
export function friendlyRadius(m: number): FriendlyQuantity {
  if (m < 1e3) return { ...compactNumber(m), unit: 'm' };
  if (m < 1e8) return { ...compactNumber(m / 1e3), unit: 'km' };
  return { ...compactNumber(m / R_SUN), unit: 'R☉' };
}

/** The quick bar's size: hotkeys 1–8. */
export const QUICK_BAR_SIZE = 8;

/** The quick bar until the user pins something else: the original six templates, a black hole and a comet. */
export const DEFAULT_QUICK_BAR: readonly TemplateId[] = [
  'asteroid', 'moon', 'rocky-planet', 'gas-giant', 'red-dwarf', 'sun-like', 'black-hole', 'comet',
];

/** localStorage key of the pinned templates. */
export const QUICK_BAR_KEY = 'orbital-sandbox:quick-bar';

/**
 * The quick bar saved as `raw` (JSON text from storage, or null): its known ids, once each, at most
 * QUICK_BAR_SIZE; the default for nothing saved or anything unreadable. An empty saved bar stays empty.
 */
export function parseQuickBar(raw: string | null): TemplateId[] {
  if (raw === null) return [...DEFAULT_QUICK_BAR];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [...DEFAULT_QUICK_BAR];
  }
  if (!Array.isArray(value)) return [...DEFAULT_QUICK_BAR];
  const ids: TemplateId[] = [];
  for (const v of value) {
    if (isTemplateId(v) && !ids.includes(v) && ids.length < QUICK_BAR_SIZE) ids.push(v);
  }
  return ids;
}

/** Pins `id` at the end of the bar, or unpins it if it is there. A full bar is returned unchanged. */
export function togglePin(bar: readonly TemplateId[], id: TemplateId): readonly TemplateId[] {
  if (bar.includes(id)) return bar.filter((x) => x !== id);
  return bar.length >= QUICK_BAR_SIZE ? bar : [...bar, id];
}
