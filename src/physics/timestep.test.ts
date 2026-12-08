import { describe, expect, it } from 'vitest';
import { AU, DAY, YEAR } from './constants';
import { BodyState } from './state';
import { M_EARTH, M_MOON, M_SUN } from './testUtils';
import { maxStableDt } from './timestep';

const at = (x: number, mass: number) => ({ x, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass, radius: 1 });

describe('maxStableDt', () => {
  it('is infinite for a single body', () => {
    const s = new BodyState();
    s.add(at(0, M_SUN));
    expect(maxStableDt(s)).toBe(Infinity);
  });

  it('is about a year / 200 for Sun–Earth', () => {
    const s = new BodyState();
    s.add(at(0, M_SUN));
    s.add(at(AU, M_EARTH));
    expect(maxStableDt(s) / (YEAR / 200)).toBeCloseTo(1, 2);
  });

  it('is limited by the tightest pair (the Moon, about 27.3 d / 200)', () => {
    const s = new BodyState();
    s.add(at(0, M_SUN));
    s.add(at(AU, M_EARTH));
    s.add(at(AU + 3.844e8, M_MOON));
    expect(Math.abs(maxStableDt(s) / ((27.3 * DAY) / 200) - 1)).toBeLessThan(0.01);
  });
});
