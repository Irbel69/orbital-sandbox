import { describe, expect, it } from 'vitest';
import { Simulation } from '../physics/simulation';
import { Kind } from '../physics/state';
import { loadScenario } from '../scenarios';
import type { ScenarioId } from '../scenarios/types';
import type { BodyInfo } from './protocol';
import { decodeDoc, docFromState, encodeDoc, MAX_BODIES, MAX_ENCODED, validateDoc, type SceneDoc } from './sceneDoc';

/** A scenario loaded into a simulation, with the BodyInfo map the worker would keep. */
function loaded(id: ScenarioId) {
  const sc = loadScenario(id);
  const sim = new Simulation({ dt: sc.dt, softening: sc.softening, collisions: sc.collisions });
  const infos = new Map<number, BodyInfo>();
  for (const b of sc.bodies) {
    const bodyId = sim.state.add(b);
    infos.set(bodyId, { id: bodyId, name: b.name, color: b.color, radius: b.radius, star: b.star ?? false, point: b.point });
  }
  return { sc, sim, infos };
}

function solarDoc(): SceneDoc {
  const { sim, infos } = loaded('solar-system');
  sim.advance(10 * 86_400);
  return docFromState(sim.state, infos, 'solar-system', sim.time, { focus: 'Earth', distance: 3e10 });
}

describe('docFromState', () => {
  it('captures every massive body with its info and state, and the view', () => {
    const { sim, infos } = loaded('solar-system');
    sim.advance(86_400);
    const doc = docFromState(sim.state, infos, 'solar-system', sim.time, { focus: 'Sun', distance: 1e11 });
    expect(doc.v).toBe(1);
    expect(doc.scenario).toBe('solar-system');
    expect(doc.time).toBe(sim.time);
    expect(doc.view).toEqual({ focus: 'Sun', distance: 1e11 });
    const s = sim.state;
    expect(doc.bodies).toHaveLength(s.count);
    const earth = doc.bodies.find((b) => b.name === 'Earth')!;
    const i = s.indexOf([...infos.values()].find((b) => b.name === 'Earth')!.id);
    expect(earth).toEqual({
      name: 'Earth', color: infos.get(s.id[i])!.color, kind: 'massive', mass: s.mass[i], radius: s.radius[i],
      p: [s.x[i], s.y[i], s.z[i]], v: [s.vx[i], s.vy[i], s.vz[i]],
    });
    expect(doc.bodies.find((b) => b.name === 'Sun')!.star).toBe(true);
  });

  it('keeps style and point, and leaves out debris', () => {
    const { sim, infos } = loaded('earth-moon');
    const earthId = [...infos.values()].find((b) => b.name === 'Earth')!.id;
    infos.set(earthId, { ...infos.get(earthId)!, style: 'Earth', point: true });
    sim.state.add({ x: 1e9, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 0, radius: 1, kind: Kind.Test });
    const doc = docFromState(sim.state, infos, 'earth-moon', 0);
    expect(doc.bodies.map((b) => b.name)).toEqual(['Earth', 'Moon']);
    expect(doc.bodies[0]).toMatchObject({ style: 'Earth', point: true });
    expect('view' in doc).toBe(false);
  });

  it('keeps the position lock through a document', () => {
    const { sim, infos } = loaded('earth-moon');
    const earthId = [...infos.values()].find((b) => b.name === 'Earth')!.id;
    sim.state.setLocked(earthId, true);
    const doc = validateDoc(decodeDoc(encodeDoc(docFromState(sim.state, infos, 'earth-moon', 0))));
    expect(doc.bodies[0].locked).toBe(true);
    expect('locked' in doc.bodies[1]).toBe(false);
    expect(() => validateDoc({ ...doc, bodies: [{ ...doc.bodies[0], locked: 'yes' }] })).toThrow(/bodies\[0\]\.locked/);
  });

  it('throws for a massive body without info', () => {
    const { sim, infos } = loaded('earth-moon');
    sim.state.add({ x: 1e9, y: 0, z: 0, vx: 0, vy: 0, vz: 0, mass: 1, radius: 1 });
    expect(() => docFromState(sim.state, infos, 'earth-moon', 0)).toThrow(/no BodyInfo/);
  });

  it('writes −0 as 0, so the JSON round trip is exact', () => {
    const { sim, infos } = loaded('legacy-2022');
    sim.state.vz[0] = -0;
    const doc = docFromState(sim.state, infos, 'legacy-2022', -0);
    expect(Object.is(doc.bodies[0].v[2], 0)).toBe(true);
    expect(Object.is(doc.time, 0)).toBe(true);
  });
});

describe('encodeDoc / decodeDoc', () => {
  it('round-trips exactly (float64 survives JSON)', () => {
    const doc = solarDoc();
    expect(decodeDoc(encodeDoc(doc))).toEqual(doc);
    // Every number to the last bit.
    const back = decodeDoc(encodeDoc(doc));
    doc.bodies.forEach((b, k) => {
      for (let c = 0; c < 3; c++) {
        expect(Object.is(back.bodies[k].p[c], b.p[c])).toBe(true);
        expect(Object.is(back.bodies[k].v[c], b.v[c])).toBe(true);
      }
    });
  });

  it('round-trips every scenario', () => {
    for (const id of ['earth-moon', 'binary-star', 'rogue-planet', 'small-galaxy', 'legacy-2022'] as const) {
      const { sim, infos } = loaded(id);
      const doc = docFromState(sim.state, infos, id, sim.time);
      expect(decodeDoc(encodeDoc(doc))).toEqual(doc);
    }
  });

  it('is URL-safe, and the Solar System fits in 4 KB', () => {
    const str = encodeDoc(solarDoc());
    // lz-string's URI alphabet; none of it needs escaping in a URL fragment.
    expect(str).toMatch(/^[A-Za-z0-9+\-$]*$/);
    expect(str.length).toBeLessThan(MAX_SOLAR_BYTES);
  });

  it('rejects strings that are not a scene', () => {
    expect(() => decodeDoc('')).toThrow(/scene/);
    expect(() => decodeDoc('not-lz-at-all!')).toThrow(/scene/);
    expect(() => decodeDoc('x'.repeat(MAX_ENCODED + 1))).toThrow(/too long/);
  });

  it('validates what it decodes', () => {
    const doc = solarDoc();
    const bad = { ...doc, bodies: [{ ...doc.bodies[0], mass: -1 }] } as unknown as SceneDoc;
    expect(() => decodeDoc(encodeDoc(bad))).toThrow(/bodies\[0\]\.mass/);
  });
});

describe('validateDoc', () => {
  const good = () => JSON.parse(JSON.stringify(solarDoc())) as Record<string, unknown> & { bodies: Record<string, unknown>[] };

  it('accepts a valid document and returns a clean copy without unknown keys', () => {
    const raw = good();
    raw.extra = 1;
    raw.bodies[0].junk = 'x';
    const doc = validateDoc(raw);
    expect('extra' in doc).toBe(false);
    expect('junk' in doc.bodies[0]).toBe(false);
    expect(doc).toEqual(solarDoc());
  });

  const cases: [string, (d: ReturnType<typeof good>) => void, RegExp][] = [
    ['version', (d) => { d.v = 2; }, /version/],
    ['scenario', (d) => { d.scenario = 'mars-attacks'; }, /scenario/],
    ['time', (d) => { d.time = 'noon'; }, /time/],
    ['bodies (not an array)', (d) => { d.bodies = {} as never; }, /bodies/],
    ['bodies (empty)', (d) => { d.bodies = []; }, /bodies/],
    ['name', (d) => { d.bodies[1].name = ''; }, /bodies\[1\]\.name/],
    ['name (too long)', (d) => { d.bodies[1].name = 'x'.repeat(200); }, /bodies\[1\]\.name/],
    ['color', (d) => { d.bodies[2].color = 'red; background:url(x)'; }, /bodies\[2\]\.color/],
    ['style', (d) => { d.bodies[2].style = 7; }, /bodies\[2\]\.style/],
    ['star', (d) => { d.bodies[0].star = 'yes'; }, /bodies\[0\]\.star/],
    ['point', (d) => { d.bodies[0].point = 1; }, /bodies\[0\]\.point/],
    ['kind', (d) => { d.bodies[3].kind = 'test'; }, /bodies\[3\]\.kind/],
    ['mass (zero)', (d) => { d.bodies[3].mass = 0; }, /bodies\[3\]\.mass/],
    ['mass (string)', (d) => { d.bodies[3].mass = '5'; }, /bodies\[3\]\.mass/],
    ['radius', (d) => { d.bodies[4].radius = -1; }, /bodies\[4\]\.radius/],
    ['p (length)', (d) => { d.bodies[4].p = [1, 2]; }, /bodies\[4\]\.p/],
    ['p (null)', (d) => { d.bodies[4].p = [1, null, 3]; }, /bodies\[4\]\.p/],
    ['v', (d) => { d.bodies[5].v = 'fast'; }, /bodies\[5\]\.v/],
    ['body (not an object)', (d) => { d.bodies[6] = 3 as never; }, /bodies\[6\]/],
    ['view', (d) => { d.view = 'top'; }, /view/],
    ['view.focus', (d) => { d.view = { focus: 3 }; }, /view\.focus/],
    ['view.distance', (d) => { d.view = { distance: 0 }; }, /view\.distance/],
    ['mass (Infinity from JSON)', (d) => { d.bodies[3].mass = JSON.parse('1e999'); }, /bodies\[3\]\.mass/],
    ['mass (too large)', (d) => { d.bodies[3].mass = 1e43; }, /bodies\[3\]\.mass/],
    ['radius (too large)', (d) => { d.bodies[4].radius = 1e22; }, /bodies\[4\]\.radius/],
    ['p (too far)', (d) => { d.bodies[4].p = [1e300, 0, 0]; }, /bodies\[4\]\.p/],
    ['v (faster than light)', (d) => { d.bodies[5].v = [0, 4e8, 0]; }, /bodies\[5\]\.v/],
    ['time (too large)', (d) => { d.time = 1e300; }, /time/],
    ['view.distance (too large)', (d) => { d.view = { distance: 1e24 }; }, /view\.distance/],
    ['bodies (sparse)', (d) => { d.bodies = new Array(3) as never; }, /bodies\[0\]/],
  ];

  it.each(cases)('rejects an invalid %s, naming the field', (_, spoil, message) => {
    const d = good();
    spoil(d);
    expect(() => validateDoc(d)).toThrow(message);
  });

  it('rejects values that are not a document', () => {
    for (const v of [null, 3, 'doc', [], undefined]) expect(() => validateDoc(v)).toThrow(/scene document/);
  });

  it('rejects more than MAX_BODIES bodies', () => {
    expect(MAX_BODIES).toBe(5000);
    const d = good();
    d.bodies = Array.from({ length: MAX_BODIES + 1 }, () => d.bodies[1]);
    expect(() => validateDoc(d)).toThrow(/5000/);
    d.bodies.length = MAX_BODIES;
    expect(validateDoc(d).bodies).toHaveLength(MAX_BODIES);
  });

  it('accepts a document without a view, and a view with only one field', () => {
    const d = good();
    delete d.view;
    expect('view' in validateDoc(d)).toBe(false);
    d.view = { distance: 5e10 };
    expect(validateDoc(d).view).toEqual({ distance: 5e10 });
  });
});

// The plan's requirement (a link that fits comfortably in a URL). Measured 1854 characters (JSON 2366).
const MAX_SOLAR_BYTES = 4096;
