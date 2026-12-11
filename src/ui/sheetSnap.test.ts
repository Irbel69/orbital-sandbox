import { describe, expect, it } from 'vitest';
import {
  FLICK_PX_PER_MS, HALF_FRACTION, OVERDRAG, dragHeight, heightOf, nextSnap, releaseVelocity, resolveSnap, settleSnap,
  snapHeights,
} from './sheetSnap';

describe('sheet snapping', () => {
  const all = snapHeights(['peek', 'half', 'full'], 700, 140);

  it('peek is measured, half a fraction of the room, full all of it, lowest first', () => {
    expect(all).toEqual([
      { snap: 'peek', px: 140 }, { snap: 'half', px: Math.round(700 * HALF_FRACTION) }, { snap: 'full', px: 700 },
    ]);
    expect(snapHeights(['half', 'full'], 700, 0).map((h) => h.snap)).toEqual(['half', 'full']);
    // Never taller than the room.
    expect(snapHeights(['peek', 'full'], 100, 140)).toEqual([{ snap: 'peek', px: 100 }]);
  });

  it('on a short screen a half no taller than peek is dropped and resolves to peek', () => {
    const short = snapHeights(['peek', 'half', 'full'], 300, 200);
    expect(short.map((h) => h.snap)).toEqual(['peek', 'full']);
    expect(resolveSnap(short, 'half')).toBe('peek');
    expect(heightOf(short, 'half')).toBe(200);
    expect(heightOf(short, 'full')).toBe(300);
    expect(resolveSnap(snapHeights(['half', 'full'], 700, 0), 'peek')).toBe('half');
  });

  it('dragging follows the finger, rubber-bands past the top and stops at 0', () => {
    expect(dragHeight(300, -50, 700)).toBe(350);
    expect(dragHeight(300, 100, 700)).toBe(200);
    expect(dragHeight(680, -120, 700)).toBe(700 + 100 * OVERDRAG);
    expect(dragHeight(100, 300, 700)).toBe(0);
  });

  it('a slow release goes to the nearest snap; well below the lowest it closes if it may', () => {
    expect(settleSnap(all, 200, 0, true)).toBe('peek');
    expect(settleSnap(all, 300, 0, true)).toBe('half');
    expect(settleSnap(all, 620, 0, true)).toBe('full');
    expect(settleSnap(all, 60, 0, true)).toBeNull();
    expect(settleSnap(all, 60, 0, false)).toBe('peek');
    // The projection counts: 330 px moving down at 0.4 px/ms lands near 282, nearer peek than half (385).
    expect(settleSnap(all, 330, -0.4, true)).toBe('half');
    expect(settleSnap(all, 280, -0.4, true)).toBe('peek');
  });

  it('a flick moves one snap in its direction, closes from the lowest, stays at the top', () => {
    const f = FLICK_PX_PER_MS;
    expect(settleSnap(all, 150, f, true)).toBe('half');
    expect(settleSnap(all, 400, f, true)).toBe('full');
    expect(settleSnap(all, 710, f, true)).toBe('full');
    expect(settleSnap(all, 690, -f, true)).toBe('half');
    expect(settleSnap(all, 380, -f, true)).toBe('peek');
    expect(settleSnap(all, 135, -f, true)).toBeNull();
    expect(settleSnap(all, 135, -f, false)).toBe('peek');
    expect(settleSnap([], 100, 0, true)).toBeNull();
  });

  it('a tap on the handle steps up, and wraps from the top', () => {
    expect(nextSnap(all, 'peek')).toBe('half');
    expect(nextSnap(all, 'half')).toBe('full');
    expect(nextSnap(all, 'full')).toBe('peek');
  });

  it('the release velocity is measured over the last 80 ms only', () => {
    expect(releaseVelocity([])).toBe(0);
    expect(releaseVelocity([{ t: 0, px: 100 }])).toBe(0);
    expect(releaseVelocity([{ t: 0, px: 100 }, { t: 50, px: 150 }])).toBe(1);
    // A pause before lifting: the old fast part is outside the window.
    expect(releaseVelocity([{ t: 0, px: 100 }, { t: 20, px: 300 }, { t: 200, px: 300 }, { t: 210, px: 300 }])).toBe(0);
  });
});
