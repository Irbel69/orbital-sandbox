/** What a keyboard shortcut does. */
export type KeyAction = 'pause' | 'slower' | 'faster' | 'labels' | 'trails' | 'scale' | 'circular' | 'cancel' | 'newBody';

const ACTIONS: Readonly<Record<string, KeyAction>> = {
  ' ': 'pause', ',': 'slower', '<': 'slower', '.': 'faster', '>': 'faster', l: 'labels', t: 'trails', r: 'scale',
  // While placing a body: commit a circular orbit, or cancel.
  c: 'circular', Escape: 'cancel',
  // Start placing a body, or switch to the next template.
  n: 'newBody',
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
