import { describe, expect, it } from 'vitest';
import { AU, G } from './constants';
import { angularMomentum, centerOfMass, linearMomentum, totalEnergy } from './diagnostics';
import { BodyState, Kind } from './state';
import { M_EARTH, M_SUN, twoBody } from './testUtils';

describe('diagnostics', () => {
  it('two-body energy is -GMm/2a', () => {
    const { state } = twoBody(M_SUN, M_EARTH, AU, 0.3);
    const expected = (-G * M_SUN * M_EARTH) / (2 * AU);
    expect(totalEnergy(state) / expected).toBeCloseTo(1, 10);
  });

  it('centre-of-mass frame has zero momentum and COM at the origin', () => {
    const { state } = twoBody(M_SUN, M_EARTH, AU, 0.3);
    const p = linearMomentum(state);
    const pScale = M_EARTH * 3e4;
    expect(Math.hypot(...p) / pScale).toBeLessThan(1e-12);
    const com = centerOfMass(state);
    expect(Math.hypot(com.x, com.y, com.z) / AU).toBeLessThan(1e-12);
    expect(com.mass).toBe(M_SUN + M_EARTH);
  });

  it('angular momentum is μ·sqrt(GM a (1-e²)) along +z', () => {
    const e = 0.3;
    const { state, mu } = twoBody(M_SUN, M_EARTH, AU, e);
    const reduced = (M_SUN * M_EARTH) / (M_SUN + M_EARTH);
    const [lx, ly, lz] = angularMomentum(state);
    expect(lz / (reduced * Math.sqrt(mu * AU * (1 - e * e)))).toBeCloseTo(1, 10);
    expect(Math.abs(lx) + Math.abs(ly)).toBe(0);
  });

  it('ignores test particles', () => {
    const { state } = twoBody(M_SUN, M_EARTH, AU, 0);
    const e0 = totalEnergy(state);
    state.add({ x: 2 * AU, y: 0, z: 0, vx: 0, vy: 1e4, vz: 0, mass: 0, radius: 1, kind: Kind.Test });
    expect(totalEnergy(state)).toBe(e0);
  });

  it('centre of mass of a massless system is all zeros, not NaN', () => {
    const s = new BodyState();
    s.add({ x: 5, y: 6, z: 7, vx: 1, vy: 2, vz: 3, mass: 0, radius: 1, kind: Kind.Test });
    expect(centerOfMass(s)).toEqual({ mass: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
  });
});
