import { useSyncExternalStore } from 'react';

/**
 * The phone layout (`PhoneHud`: a slim top bar, a time strip and tab bar at the bottom, bottom sheets) replaces
 * the desktop HUD on narrow screens (portrait phones) and on short touch screens (landscape phones). Tablets
 * and desktops keep the desktop HUD. 719.98, not 719, so fractional widths are covered; keep in sync with the
 * comment at the top of styles/phone.css.
 */
export const PHONE_MAX_WIDTH_PX = 719.98;
export const PHONE_MAX_HEIGHT_PX = 499.98;
export const PHONE_QUERY = `(max-width: ${PHONE_MAX_WIDTH_PX}px), (pointer: coarse) and (max-height: ${PHONE_MAX_HEIGHT_PX}px)`;

function query(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(PHONE_QUERY) : null;
}

/** Whether the phone layout applies now (false without a window: tests, SSR). */
export function isPhoneLayout(): boolean {
  return query()?.matches ?? false;
}

function subscribe(onChange: () => void): () => void {
  const q = query();
  q?.addEventListener('change', onChange);
  return () => q?.removeEventListener('change', onChange);
}

/** The phone layout, kept current as the window is resized or the phone rotated. */
export function usePhoneLayout(): boolean {
  return useSyncExternalStore(subscribe, isPhoneLayout, () => false);
}

/** A touch screen without a mouse: toasts name the on-screen Undo instead of Ctrl+Z. */
export function isTouchOnly(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
}

/** The phone layout's modal sheets (one at a time); the inspector is a sheet of its own, not modal. */
export type PhoneSheet = 'bodies' | 'add' | 'view' | 'menu' | 'time';

/**
 * Which sheets show: the open modal sheet ('add' is the store's `catalogOpen`, so N and Esc keep working; it
 * wins over a tab's sheet), and the inspector's sheet, only for a selection with no modal sheet open and no
 * placement under way (its pill takes the bottom then).
 */
export function phoneSheets(s: {
  tab: PhoneSheet | null; catalogOpen: boolean; selected: boolean; placing: boolean;
}): { modal: PhoneSheet | null; inspector: boolean } {
  const modal = s.catalogOpen ? 'add' : s.tab === 'add' ? null : s.tab;
  return { modal, inspector: s.selected && !s.placing && modal === null };
}

/** The toast after a delete, undo, redo or rewind: names Ctrl+Z, or the top bar's buttons on a touch screen. */
export function editToast(action: 'delete' | 'undo' | 'redo' | 'rewind', touch: boolean, name = 'body'): string {
  const undo = touch ? 'tap Undo to undo' : 'Ctrl+Z to undo';
  switch (action) {
    case 'delete': return `Deleted ${name} · ${undo}`;
    case 'undo': return `Undone · ${touch ? 'tap Redo to redo' : 'Ctrl+Shift+Z to redo'}`;
    case 'redo': return `Redone · ${undo}`;
    case 'rewind': return `Rewound · ${undo}`;
  }
}
