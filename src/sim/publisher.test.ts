import { describe, expect, it } from 'vitest';
import { AU } from '../physics/constants';
import { BodyState } from '../physics/state';
import type { FromWorker } from './protocol';
import { LivePublisher } from './publisher';

const M_SUN = 1.989e30;
const M_EARTH = 5.972e24;

function setup() {
  const s = new BodyState();
  const sun = s.add({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: M_SUN, radius: 7e8 });
  const earth = s.add({ x: AU, y: 0, z: 0, vx: 0, vy: 3e4, vz: 0, mass: M_EARTH, radius: 6.4e6 });
  const moon = s.add({ x: AU + 3.844e8, y: 0, z: 0, vx: 0, vy: 3.1e4, vz: 0, mass: 7.3e22, radius: 1.7e6 });
  return { s, sun, earth, moon, pub: new LivePublisher() };
}

const types = (msgs: FromWorker[]) => msgs.map((m) => m.type);
const inspectOf = (msgs: FromWorker[]) => {
  const m = msgs.find((x) => x.type === 'inspect');
  return m?.type === 'inspect' ? m : undefined;
};

describe('LivePublisher', () => {
  it('posts the hierarchy at once, then at most every 500 ms and only when it changed', () => {
    const { s, sun, earth, moon, pub } = setup();
    const first = pub.publish(s, 0, 1000);
    expect(first).toEqual([{ type: 'hierarchy', entries: [[sun, null], [earth, sun], [moon, earth]] }]);
    expect(pub.publish(s, 0, 1499)).toEqual([]);
    // Due, but unchanged.
    expect(pub.publish(s, 0, 1500)).toEqual([]);
    // Moved the Moon out of Earth's Hill sphere: changed, but not due yet.
    s.x[s.indexOf(moon)] = 2 * AU;
    expect(pub.publish(s, 0, 1999)).toEqual([]);
    expect(pub.publish(s, 0, 2000)).toEqual([{ type: 'hierarchy', entries: [[sun, null], [earth, sun], [moon, sun]] }]);
  });

  it('invalidate recomputes the hierarchy on the next publish, without waiting', () => {
    const { s, sun, earth, pub } = setup();
    pub.publish(s, 0, 1000);
    s.removeById(earth);
    pub.invalidate();
    expect(pub.publish(s, 0, 1001)).toEqual([{ type: 'hierarchy', entries: [[sun, null], [expect.any(Number), sun]] }]);
  });

  it('posts inspect for the selection at once, then every 250 ms while the time moves', () => {
    const { s, moon, earth, pub } = setup();
    pub.publish(s, 0, 1000);
    pub.select(moon);
    const now = inspectOf(pub.publish(s, 0, 1001));
    expect(now?.data?.id).toBe(moon);
    expect(now?.data?.parentId).toBe(earth);
    expect(pub.publish(s, 10, 1250)).toEqual([]);
    expect(inspectOf(pub.publish(s, 10, 1251))?.data?.id).toBe(moon);
    // Paused: the time did not move, so the same data is not posted again.
    expect(pub.publish(s, 10, 1600)).toEqual([]);
    expect(inspectOf(pub.publish(s, 20, 1601))?.data?.id).toBe(moon);
  });

  it('invalidate also posts inspect at once, even while paused', () => {
    const { s, moon, pub } = setup();
    pub.select(moon);
    pub.publish(s, 0, 1000);
    s.setRadius(moon, 1);
    pub.invalidate();
    expect(inspectOf(pub.publish(s, 0, 1001))?.data?.radius).toBe(1);
  });

  it('posts inspect null once and clears the selection when the body is gone', () => {
    const { s, moon, pub } = setup();
    pub.select(moon);
    pub.publish(s, 0, 1000);
    s.removeById(moon);
    pub.invalidate();
    const msgs = pub.publish(s, 0, 1001);
    expect(inspectOf(msgs)).toEqual({ type: 'inspect', data: null });
    expect(pub.selectedId).toBeNull();
    expect(types(pub.publish(s, 10, 2000))).not.toContain('inspect');
  });

  it('select(null) posts inspect null once; an unknown id behaves like a removed body', () => {
    const { s, moon, pub } = setup();
    pub.select(moon);
    pub.publish(s, 0, 1000);
    pub.select(null);
    expect(inspectOf(pub.publish(s, 0, 1001))).toEqual({ type: 'inspect', data: null });
    expect(types(pub.publish(s, 10, 2000))).not.toContain('inspect');
    pub.select(9999);
    expect(inspectOf(pub.publish(s, 10, 2001))).toEqual({ type: 'inspect', data: null });
    expect(pub.selectedId).toBeNull();
  });

  it('reset clears the selection and posts the hierarchy again even if it is the same', () => {
    const { s, moon, pub } = setup();
    pub.select(moon);
    pub.publish(s, 0, 1000);
    pub.reset();
    expect(pub.selectedId).toBeNull();
    expect(types(pub.publish(s, 0, 1001))).toEqual(['hierarchy']);
  });

  it('exposes the latest parents for edits', () => {
    const { s, moon, earth, pub } = setup();
    pub.publish(s, 0, 1000);
    expect(pub.parents.get(moon)).toBe(earth);
  });
});
