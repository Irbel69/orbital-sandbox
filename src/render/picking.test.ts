import { describe, expect, it } from 'vitest';
import { MIN_PICK_RADIUS_PX, pickBody, type PickCandidate } from './picking';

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
});
