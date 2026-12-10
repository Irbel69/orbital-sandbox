import { describe, expect, it } from 'vitest';
import { BodyState, Kind } from '../physics/state';
import { frameTransferables, packFrame } from './protocol';

describe('packFrame', () => {
  it('packs exactly `count` bodies into independent, transferable arrays', () => {
    const s = new BodyState(16);
    const a = s.add({ x: 1, y: 2, z: 3, vx: 0, vy: 0, vz: 0, mass: 1, radius: 10 });
    const b = s.add({ x: 4, y: 5, z: 6, vx: 0, vy: 0, vz: 0, mass: 0, radius: 1, kind: Kind.Test });
    const c = s.add({ x: 7, y: 8, z: 9, vx: 0, vy: 0, vz: 0, mass: 2, radius: 20 });
    s.removeById(a);
    const f = packFrame(s, 123, 456);
    expect(f.count).toBe(2);
    expect(f.time).toBe(123);
    expect(f.achievedWarp).toBe(456);
    expect([...f.ids].sort()).toEqual([b, c].sort());
    const ic = [...f.ids].indexOf(c);
    expect([...f.positions.subarray(3 * ic, 3 * ic + 3)]).toEqual([7, 8, 9]);
    expect(f.radii[ic]).toBe(20);
    expect(f.kinds[[...f.ids].indexOf(b)]).toBe(Kind.Test);
    expect(f.positions.length).toBe(6);
    expect(f.ids.buffer.byteLength).toBe(2 * 4);

    s.x[s.indexOf(c)] = 99;
    expect(f.positions[3 * ic]).toBe(7);

    const buffers = frameTransferables(f);
    expect(buffers).toHaveLength(5); // ids, kinds, radii, positions and the trail points
    expect(new Set(buffers).size).toBe(5);
  });
});
