/**
 * Below 720 px the HUD panels start collapsed and the time bar wraps. Keep in sync with the
 * `@media (max-width: 719.98px)` block in styles.css (719.98, not 719, so fractional widths are covered).
 */
export const NARROW_MAX_PX = 719.98;
export const NARROW_QUERY = `(max-width: ${NARROW_MAX_PX}px)`;

/** Whether the screen is narrow now; read once, for the panels' initial state. */
export function isNarrowScreen(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(NARROW_QUERY).matches;
}
