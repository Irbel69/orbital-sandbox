import { describe, expect, it } from 'vitest';
import {
  clampElevation, displayRadius, logLerp, MAX_ELEVATION, pinchDistance, smoothstep, sphericalToCartesian, worldPerPixel,
  zoomDistance,
} from './cameraMath';

describe('cameraMath', () => {
  it('converts z-up spherical coordinates', () => {
    const [x, y, z] = sphericalToCartesian(2, 0, 0);
    expect([x, y, z]).toEqual([2, 0, 0]);
    const [, , z2] = sphericalToCartesian(1, 0.3, Math.PI / 2);
    expect(z2).toBeCloseTo(1, 12);
    const [x3, y3] = sphericalToCartesian(1, Math.PI / 2, 0);
    expect(x3).toBeCloseTo(0, 12);
    expect(y3).toBeCloseTo(1, 12);
  });

  it('clamps elevation just short of the poles', () => {
    expect(clampElevation(10)).toBe(MAX_ELEVATION);
    expect(clampElevation(-10)).toBe(-MAX_ELEVATION);
    expect(clampElevation(0.2)).toBe(0.2);
  });

  it('interpolates distances logarithmically', () => {
    expect(logLerp(1, 100, 0)).toBe(1);
    expect(logLerp(1, 100, 0.5)).toBeCloseTo(10, 12);
    expect(logLerp(1, 100, 1)).toBeCloseTo(100, 10);
  });

  it('smoothstep is clamped and symmetric', () => {
    expect(smoothstep(-1)).toBe(0);
    expect(smoothstep(0.5)).toBe(0.5);
    expect(smoothstep(2)).toBe(1);
  });

  it('zooms exponentially within limits', () => {
    expect(zoomDistance(100, 0, 1, 1e3)).toBe(100);
    expect(zoomDistance(100, 1000, 1, 1e3)).toBeGreaterThan(100);
    expect(zoomDistance(100, -1e6, 1, 1e3)).toBe(1);
    expect(zoomDistance(100, 1e6, 1, 1e3)).toBe(1e3);
  });

  it('pinch: spreading the fingers to k times their start spread divides the start distance by k', () => {
    expect(pinchDistance(100, 50, 50, 1, 1e3)).toBe(100);
    expect(pinchDistance(100, 50, 100, 1, 1e3)).toBe(50); // fingers apart: zoom in
    expect(pinchDistance(100, 100, 50, 1, 1e3)).toBe(200); // pinch together: zoom out
    expect(pinchDistance(100, 10, 1e4, 1, 1e3)).toBe(1); // clamped
    expect(pinchDistance(100, 1e4, 10, 1, 1e3)).toBe(1e3);
  });

  it('pinch: a degenerate spread (fingers on one spot) keeps the start distance', () => {
    expect(pinchDistance(100, 0, 50, 1, 1e3)).toBe(100);
    expect(pinchDistance(100, 50, 0, 1, 1e3)).toBe(100);
  });

  it('keeps bodies at least minRadiusPx on screen', () => {
    // 90° vertical FOV, 2 px tall viewport, at distance 1: one pixel spans 1 world unit.
    expect(worldPerPixel(1, Math.PI / 2, 2)).toBeCloseTo(1, 12);
    expect(displayRadius(0.1, 1, Math.PI / 2, 2, 3)).toBeCloseTo(3, 12);
    expect(displayRadius(10, 1, Math.PI / 2, 2, 3)).toBe(10);
  });
});
