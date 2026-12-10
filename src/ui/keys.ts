/** What a keyboard shortcut does. */
export type KeyAction =
  | 'pause' | 'slower' | 'faster' | 'labels' | 'trails' | 'scale' | 'grid' | 'habitable' | 'orbits' | 'land' | 'cancel'
  | 'delete' | 'hideUi' | 'screenshot' | 'help' | 'rewind' | 'balance' | 'rotating' | 'catalog';

/**
 * Discrete shortcuts. The camera's held keys (W/A/S/D, R/F, Q/E, arrows) are read by `CameraController`.
 */
const ACTIONS: Readonly<Record<string, KeyAction>> = {
  ' ': 'pause', ',': 'slower', '<': 'slower', '.': 'faster', '>': 'faster', l: 'labels', t: 'trails',
  // I: icons, i.e. the minimum-size markers of visual scale versus real scale.
  i: 'scale',
  g: 'grid', h: 'habitable', o: 'orbits',
  // M: while placing a body, balance its momentum against the rest of the system (or not).
  m: 'balance',
  // K: the locked camera rotates with the locked body's orbit, so its parent stays put on screen.
  k: 'rotating',
  // C: land on the selected body or take off again; while placing a body, commit a circular orbit instead.
  c: 'land',
  // Esc: cancel a placement, else deselect, else leave free or landed camera mode.
  Escape: 'cancel',
  // Tab hides or shows the whole UI (the caller only takes it when the focus is not in a panel).
  Tab: 'hideUi',
  F10: 'screenshot',
  F1: 'help', '?': 'help',
  // N: the catalog of new bodies (every template; pin up to 8 to the quick bar).
  n: 'catalog',
  // B: back to the previous rewind snapshot (one per second of play); Ctrl+Z undoes it.
  b: 'rewind',
  // Remove the selected body at once (Ctrl+Z brings it back).
  Backspace: 'delete', Delete: 'delete',
};
/** Held down, these step again; the toggles would flicker. */
const REPEATS: ReadonlySet<KeyAction> = new Set(['slower', 'faster']);

/**
 * The shortcut for a key event, matched by `e.key` (case-insensitive) so a non-QWERTY layout follows the
 * printed letter. Nothing with Ctrl, Meta or Alt held (browser and OS shortcuts, Ctrl+Space included).
 * Shift is allowed: it types "<", ">" and capitals. The caller skips events aimed at form fields.
 */
export function keyAction(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'repeat'>,
): KeyAction | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const action = ACTIONS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (!action || (e.repeat && !REPEATS.has(action))) return null;
  return action;
}

export type EditAction = 'undo' | 'redo';

/**
 * Undo and redo: Ctrl+Z (Cmd+Z), Ctrl+Shift+Z and Ctrl+Y, by the printed letter. Not with Alt, and not
 * on auto-repeat. The caller skips events aimed at form fields, which undo their own text.
 */
export function editAction(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'repeat'>,
): EditAction | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.repeat) return null;
  const k = e.key.toLowerCase();
  if (k === 'z') return e.shiftKey ? 'redo' : 'undo';
  if (k === 'y' && !e.shiftKey) return 'redo';
  return null;
}

/**
 * The template hotkey (1–8) of a key event, by `e.code` (the digit row or the keypad), so it works on
 * layouts where the digits need Shift (AZERTY). Not with Ctrl, Meta or Alt, nor on auto-repeat.
 */
export function templateHotkey(
  e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'repeat'>,
): number | null {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return null;
  const m = /^(?:Digit|Numpad)([1-8])$/.exec(e.code);
  return m ? Number(m[1]) : null;
}

/** Elements that handle their own keys. */
export const FORM_FIELDS = 'input, textarea, select, [contenteditable="true"]';
/** The only keys a focused range slider uses; every other shortcut still works while it has the focus. */
const RANGE_KEYS: ReadonlySet<string> = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown',
]);

/** The part of an event target that `fieldOwnsKey` reads (an `Element`, or a fake in tests). */
export interface KeyTarget {
  closest(selector: string): { matches(selector: string): boolean } | null;
}

/**
 * True if a key aimed at `target` belongs to a form field rather than to the shortcuts: any key in a text
 * field, select or editable element, but only the arrows, Home, End and Page keys on a range slider (which
 * keeps the focus after a drag, and must not swallow Space, B or the camera's keys).
 */
export function fieldOwnsKey(target: KeyTarget | null, key: string): boolean {
  const field = target?.closest(FORM_FIELDS);
  if (!field) return false;
  return field.matches('input[type="range"]') ? RANGE_KEYS.has(key) : true;
}
