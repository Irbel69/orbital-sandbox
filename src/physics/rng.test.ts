import { describe, expect, it } from 'vitest';
import { mulberry32 } from './rng';

describe('mulberry32', () => {
  it('is deterministic for a seed and returns values in [0, 1)', () => {
    const a = mulberry32(42), b = mulberry32(42);
    for (let k = 0; k < 1000; k++) {
      const v = a.next();
      expect(v).toBe(b.next());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('replays the same sequence after its state is restored', () => {
    const r = mulberry32(7);
    r.next();
    const saved = r.state;
    const first = [r.next(), r.next(), r.next()];
    r.state = saved;
    expect([r.next(), r.next(), r.next()]).toEqual(first);
  });
});
