/**
 * Pointer gesture tuning, by pointer type (`PointerEvent.pointerType`): a finger is less precise than a mouse
 * and a phone screen is small, so taps get more slop and a drag turns the view faster. Pure; used by
 * `CameraController`.
 */

/** Mouse (and pen): a press that moved less than this (px, |dx| + |dy| summed) is a click. */
export const CLICK_SLOP_PX = 4;
/** A finger wobbles a few px between touch and lift; still a tap below this. */
export const TOUCH_CLICK_SLOP_PX = 10;
/** Mouse: radians of orbit per px of drag. */
export const ROTATE_PER_PX = 0.005;
/** Mouse: a second click this close (px) and soon enough is a double click. */
export const DOUBLE_CLICK_PX = 8;
/** A second tap lands farther from the first than a second click does. */
export const DOUBLE_TAP_PX = 32;
/** A full drag across the short side of a touch screen turns the view by this much (rad): half a turn. */
export const TOUCH_SWEEP_RAD = Math.PI;

const isTouch = (pointerType: string | undefined) => pointerType === 'touch';

export function clickSlopPx(pointerType: string | undefined): number {
  return isTouch(pointerType) ? TOUCH_CLICK_SLOP_PX : CLICK_SLOP_PX;
}

export function doubleClickPx(pointerType: string | undefined): number {
  return isTouch(pointerType) ? DOUBLE_TAP_PX : DOUBLE_CLICK_PX;
}

/**
 * Radians per px of drag. A finger sweeps the short side of the screen (`shortSidePx`) for half a turn, so a
 * phone (390 px: 0.008 rad/px) turns as far per swipe as a desktop drag across most of a window; never slower
 * than the mouse (a tablet keeps the mouse's rate). Unknown sizes fall back to the mouse's rate.
 */
export function rotatePerPx(pointerType: string | undefined, shortSidePx: number): number {
  if (!isTouch(pointerType) || !(shortSidePx > 0)) return ROTATE_PER_PX;
  return Math.max(ROTATE_PER_PX, TOUCH_SWEEP_RAD / shortSidePx);
}

/**
 * The motion two fingers share (px): per axis, the smaller of the two moves when both go the same way, else 0.
 * A two-finger drag moves both fingers alike (the whole move is shared); a pinch moves them apart (nothing is
 * shared), so pinching does not turn the view.
 */
export function sharedMotion(a: readonly [number, number], b: readonly [number, number]): [number, number] {
  const axis = (p: number, q: number) => (p > 0 && q > 0 ? Math.min(p, q) : p < 0 && q < 0 ? Math.max(p, q) : 0);
  return [axis(a[0], b[0]), axis(a[1], b[1])];
}
