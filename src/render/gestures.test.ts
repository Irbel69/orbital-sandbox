import { describe, expect, it } from 'vitest';
import {
  CLICK_SLOP_PX, DOUBLE_CLICK_PX, DOUBLE_TAP_PX, ROTATE_PER_PX, TOUCH_CLICK_SLOP_PX, clickSlopPx, doubleClickPx,
  rotatePerPx, sharedMotion,
} from './gestures';

describe('gesture tuning', () => {
  it('a finger gets more tap slop and double-tap distance than a mouse', () => {
    expect(clickSlopPx('touch')).toBe(TOUCH_CLICK_SLOP_PX);
    expect(clickSlopPx('mouse')).toBe(CLICK_SLOP_PX);
    expect(clickSlopPx('pen')).toBe(CLICK_SLOP_PX);
    expect(clickSlopPx(undefined)).toBe(CLICK_SLOP_PX);
    expect(TOUCH_CLICK_SLOP_PX).toBeGreaterThan(CLICK_SLOP_PX);
    expect(doubleClickPx('touch')).toBe(DOUBLE_TAP_PX);
    expect(doubleClickPx('mouse')).toBe(DOUBLE_CLICK_PX);
  });

  it('on a phone, a swipe across the short side turns the view half a turn', () => {
    expect(rotatePerPx('touch', 390) * 390).toBeCloseTo(Math.PI, 12);
    expect(rotatePerPx('touch', 360) * 360).toBeCloseTo(Math.PI, 12);
    // A tablet is never slower than the mouse; the mouse never changes; an unknown size falls back.
    expect(rotatePerPx('touch', 1024)).toBe(ROTATE_PER_PX);
    expect(rotatePerPx('mouse', 390)).toBe(ROTATE_PER_PX);
    expect(rotatePerPx('touch', 0)).toBe(ROTATE_PER_PX);
    expect(rotatePerPx('touch', Number.NaN)).toBe(ROTATE_PER_PX);
  });

  it('shared motion: a two-finger drag is shared, a pinch is not', () => {
    expect(sharedMotion([10, -4], [10, -4])).toEqual([10, -4]);
    expect(sharedMotion([10, -6], [4, -2])).toEqual([4, -2]);
    // Pinch apart along x: opposite moves share nothing; one finger still shares nothing.
    expect(sharedMotion([-10, 0], [10, 0])).toEqual([0, 0]);
    expect(sharedMotion([0, 0], [50, 0])).toEqual([0, 0]);
    expect(sharedMotion([5, 3], [-5, 3])).toEqual([0, 3]);
  });
});
