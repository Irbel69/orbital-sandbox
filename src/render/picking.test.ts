import { describe, expect, it } from 'vitest';
import {
  HOVER_RING_FADE_END, HOVER_RING_FADE_START, HOVER_RING_GAP_PX, HOVER_RING_MIN_PX, MIN_PICK_RADIUS_PX, hoverRing, pickBody,
  type PickCandidate,
} from './picking';

const c = (id: number, sx: number, sy: number, radiusPx = 3, depth = 1): PickCandidate => ({ id, sx, sy, radiusPx, depth });

describe('pickBody', () => {
  it('returns null when nothing is there', () => {
    expect(pickBody([], 10, 10)).toBeNull();
    expect(pickBody([c(1, 100, 100)], 10, 10)).toBeNull();
  });

  it('hits a tiny body within the minimum pick radius', () => {
    expect(pickBody([c(1, 100, 100, 3)], 100 + MIN_PICK_RADIUS_PX, 100)).toBe(1);
    expect(pickBody([c(1, 100, 100, 3)], 100 + MIN_PICK_RADIUS_PX + 0.5, 100)).toBeNull();
  });

  it('uses the on-screen radius when it is larger than the minimum', () => {
    expect(pickBody([c(1, 100, 100, 200)], 250, 100)).toBe(1);
    expect(pickBody([c(1, 100, 100, 200)], 301, 100)).toBeNull();
  });

  it('takes the nearest centre in pixels', () => {
    expect(pickBody([c(1, 100, 100), c(2, 108, 100)], 105, 100)).toBe(2);
    expect(pickBody([c(1, 100, 100), c(2, 108, 100)], 103, 100)).toBe(1);
  });

  it('prefers the nearer body to the camera on a pixel-distance tie', () => {
    expect(pickBody([c(1, 100, 100, 3, 0.9), c(2, 100, 100, 3, 0.5)], 100, 100)).toBe(2);
    expect(pickBody([c(2, 100, 100, 3, 0.5), c(1, 100, 100, 3, 0.9)], 100, 100)).toBe(2);
  });

  it('accepts a custom minimum radius', () => {
    expect(pickBody([c(1, 100, 100, 3)], 105, 100, 4)).toBeNull();
  });

  describe('inside a drawn disc', () => {
    const planet = c(1, 100, 100, 100, 0.5);

    it('prefers the disc in front over a nearer centre behind it', () => {
      const moonBehind = c(2, 150, 100, 3, 0.7);
      expect(pickBody([planet, moonBehind], 148, 100)).toBe(1);
      expect(pickBody([moonBehind, planet], 148, 100)).toBe(1);
    });

    it('still takes a small body drawn in front of the disc, within the pick radius', () => {
      const moonFront = c(2, 150, 100, 3, 0.3);
      expect(pickBody([planet, moonFront], 148, 100)).toBe(2);
      expect(pickBody([planet, moonFront], 140, 100)).toBe(2); // 10 px from the moon, 40 px from the planet
    });

    it('takes the front disc when two discs overlap, even if the click is nearer the centre behind', () => {
      const bigMoonFront = c(2, 160, 100, 40, 0.3);
      expect(pickBody([planet, bigMoonFront], 128, 100)).toBe(2); // 28 px from the planet, 32 from the moon
    });

    it('lets the disc win over a small body in front whose centre is further away', () => {
      const moonFront = c(2, 110, 100, 3, 0.3);
      expect(pickBody([planet, moonFront], 101, 100)).toBe(1);
    });
  });
});

describe('hoverRing', () => {
  it('sits just outside the disc, with a minimum size', () => {
    expect(hoverRing(3, 800).radius).toBe(HOVER_RING_MIN_PX);
    expect(hoverRing(50, 800)).toEqual({ radius: 50 + HOVER_RING_GAP_PX, opacity: 1 });
  });

  it('fades out when the body fills the view', () => {
    expect(hoverRing(HOVER_RING_FADE_START * 800, 800).opacity).toBe(1);
    expect(hoverRing(((HOVER_RING_FADE_START + HOVER_RING_FADE_END) / 2) * 800, 800).opacity).toBeCloseTo(0.5, 12);
    expect(hoverRing(HOVER_RING_FADE_END * 800, 800).opacity).toBe(0);
    expect(hoverRing(2000, 800).opacity).toBe(0);
  });
});
