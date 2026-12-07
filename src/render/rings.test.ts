import { describe, expect, it } from 'vitest';
import { ringRadialUvs } from './rings';

describe('ringRadialUvs', () => {
  it('maps the radius linearly onto u, from the inner edge (0) to the outer edge (1)', () => {
    // x, y, z per vertex, in the ring plane (z = 0), as RingGeometry builds them.
    const positions = [1.24, 0, 0, 0, 2.27, 0, -1.755, 0, 0, 0, -1.5, 0];
    const uv = ringRadialUvs(positions, 1.24, 2.27);
    expect(uv).toHaveLength(8);
    expect(uv[0]).toBeCloseTo(0, 6);
    expect(uv[2]).toBeCloseTo(1, 6);
    expect(uv[4]).toBeCloseTo(0.5, 6);
    expect(uv[6]).toBeCloseTo((1.5 - 1.24) / (2.27 - 1.24), 6);
  });

  it('samples the middle of the strip in v and does not depend on the angle', () => {
    const r = 2;
    const positions: number[] = [];
    for (let k = 0; k < 8; k++) positions.push(r * Math.cos(k), r * Math.sin(k), 0);
    const uv = ringRadialUvs(positions, 1, 3);
    for (let k = 0; k < 8; k++) {
      expect(uv[2 * k]).toBeCloseTo(0.5, 12);
      expect(uv[2 * k + 1]).toBe(0.5);
    }
  });

  it('clamps rounding at the edges into [0, 1]', () => {
    const uv = ringRadialUvs([1 - 1e-9, 0, 0, 3 + 1e-9, 0, 0], 1, 3);
    expect(uv[0]).toBe(0);
    expect(uv[2]).toBe(1);
  });
});
