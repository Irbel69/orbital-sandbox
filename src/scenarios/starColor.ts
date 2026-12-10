/** The fit's range: below 1,000 K a body hardly glows; above 40,000 K a black body's colour barely changes. */
const MIN_K = 1000;
const MAX_K = 40_000;

const clamp255 = (v: number) => Math.round(Math.min(255, Math.max(0, v)));
const hex2 = (v: number) => clamp255(v).toString(16).padStart(2, '0');

/**
 * The sRGB colour (`#rrggbb`) of a black body at `kelvin`, white-balanced so that ~6,600 K is white:
 * Tanner Helland's fit (2012) to Mitchell Charity's black-body table ("What color is a star?",
 * vendian.org). Temperatures are clamped to 1,000–40,000 K, so a neutron star (~10⁶ K) gets the
 * blue-white limit.
 */
export function blackbodyColor(kelvin: number): string {
  const t = Math.min(MAX_K, Math.max(MIN_K, kelvin)) / 100;
  const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592;
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
}
