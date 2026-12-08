import { describe, expect, it } from 'vitest';
import { LABEL_GAP_PX, labelOffsetPx } from './labels';

describe('labelOffsetPx', () => {
  it('puts the label corner just outside the drawn disc, on its upper-right diagonal', () => {
    // A point at distance d along both axes lies on the 45° diagonal at d·√2 from the centre.
    const r = 40;
    const d = labelOffsetPx(r, 1000);
    expect(d * Math.SQRT2).toBeCloseTo(r + LABEL_GAP_PX * Math.SQRT2, 9);
  });

  it('keeps a small gap for a dot', () => {
    expect(labelOffsetPx(0, 1000)).toBe(LABEL_GAP_PX);
  });

  it('is capped, so the label of a body filling the screen stays on screen', () => {
    expect(labelOffsetPx(5000, 300)).toBe(300);
  });

  it('treats a non-finite radius as the cap', () => {
    expect(labelOffsetPx(Infinity, 300)).toBe(300);
    expect(labelOffsetPx(NaN, 300)).toBe(300);
  });
});
