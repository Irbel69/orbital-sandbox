import { describe, expect, it } from 'vitest';
import { AU, DAY, G, YEAR } from '../physics/constants';
import { MAX_PREDICT_STEPS, PREDICT_WORK_BUDGET, orbitPeriod, PredictionThrottle, predictionSettings } from './prediction';

const GM_SUN = 1.32712440041279e20;

describe('orbitPeriod', () => {
  it('is the Kepler period of a bound relative orbit', () => {
    const v = Math.sqrt(GM_SUN / AU);
    expect(orbitPeriod(GM_SUN, [AU, 0, 0], [0, v, 0]) / (2 * Math.PI * Math.sqrt(AU ** 3 / GM_SUN))).toBeCloseTo(1, 12);
    // Eccentric: a = 1/(2/r − v²/μ).
    const a = 1 / (2 / AU - (0.8 * v) ** 2 / GM_SUN);
    expect(orbitPeriod(GM_SUN, [AU, 0, 0], [0, 0.8 * v, 0]) / (2 * Math.PI * Math.sqrt(a ** 3 / GM_SUN))).toBeCloseTo(1, 12);
  });

  it('is Infinity when unbound or degenerate', () => {
    const vesc = Math.sqrt((2 * GM_SUN) / AU);
    expect(orbitPeriod(GM_SUN, [AU, 0, 0], [0, 1.001 * vesc, 0])).toBe(Infinity);
    expect(orbitPeriod(GM_SUN, [AU, 0, 0], [0, 2 * vesc, 0])).toBe(Infinity);
    expect(orbitPeriod(GM_SUN, [0, 0, 0], [0, 1, 0])).toBe(Infinity);
    expect(orbitPeriod(0, [AU, 0, 0], [0, 1, 0])).toBe(Infinity);
  });
});

describe('predictionSettings', () => {
  it('covers two periods at the scenario dt with about 600 points', () => {
    // The Moon around Earth (27.3 d) at dt = 1 h, 11 massive bodies: 1311 steps, a point every 3.
    const T = 27.3 * DAY;
    const p = predictionSettings({ period: T, baseDt: 3600, massiveCount: 11 });
    expect(p.dt).toBe(3600);
    expect(p.steps).toBe(Math.ceil((2 * T) / 3600));
    expect(p.sampleEvery).toBe(Math.ceil(p.steps / 600));
    expect(p.steps / p.sampleEvery).toBeGreaterThan(400);
    expect(p.steps / p.sampleEvery).toBeLessThanOrEqual(600);
  });

  it('shrinks dt to period/200 for a tight orbit, so the prediction stays accurate', () => {
    const T = 90 * 60; // low Earth orbit
    const p = predictionSettings({ period: T, baseDt: 3600, massiveCount: 11 });
    expect(p.dt).toBe(T / 200);
    expect(p.steps).toBe(400);
    expect(p.sampleEvery).toBe(1);
  });

  it('caps the steps at 20,000, and by the work budget when there are many massive bodies', () => {
    expect(predictionSettings({ period: 10 * YEAR, baseDt: 3600, massiveCount: 2 }).steps).toBe(MAX_PREDICT_STEPS);
    expect(MAX_PREDICT_STEPS).toBe(20_000);
    expect(predictionSettings({ period: Infinity, baseDt: 3600, massiveCount: 2 }).steps).toBe(MAX_PREDICT_STEPS);
    const many = predictionSettings({ period: 10 * YEAR, baseDt: 3600, massiveCount: 50 });
    const pairsPerStep = 3 * ((51 * 50) / 2) + 51;
    expect(many.steps).toBeGreaterThan(100);
    expect(many.steps).toBe(Math.floor(PREDICT_WORK_BUDGET / pairsPerStep));
    // Never fewer than 100 steps, even for a huge system.
    expect(predictionSettings({ period: 10 * YEAR, baseDt: 3600, massiveCount: 5000 }).steps).toBe(100);
    expect(many.sampleEvery).toBe(Math.max(1, Math.ceil(many.steps / 600)));
  });

  it('uses the base dt without a bound orbit', () => {
    const p = predictionSettings({ period: Infinity, baseDt: 600, massiveCount: 1 });
    expect(p.dt).toBe(600);
  });

  it('keeps the Sun–Earth case within reach: G and AU give the expected year', () => {
    const T = orbitPeriod(GM_SUN + G * 5.97e24, [AU, 0, 0], [0, Math.sqrt(GM_SUN / AU), 0]);
    expect(Math.abs(T / YEAR - 1)).toBeLessThan(1e-3);
  });
});

describe('PredictionThrottle', () => {
  type Req = { requestId: number; tag: string };
  const setup = () => {
    const sent: Req[] = [];
    const t = new PredictionThrottle<Req>((r) => sent.push(r));
    return { sent, t };
  };

  it('sends at once when idle, then holds only the latest request while one is in flight', () => {
    const { sent, t } = setup();
    const a = t.request((requestId) => ({ requestId, tag: 'a' }));
    expect(sent.map((r) => r.tag)).toEqual(['a']);
    t.request((requestId) => ({ requestId, tag: 'b' }));
    const c = t.request((requestId) => ({ requestId, tag: 'c' }));
    expect(sent).toHaveLength(1);
    expect(t.receive(a)).toBe(true);
    expect(sent.map((r) => r.tag)).toEqual(['a', 'c']);
    expect(sent[1].requestId).toBe(c);
    expect(t.receive(c)).toBe(true);
    expect(sent).toHaveLength(2);
  });

  it('drops a response older than one already delivered or than a cancel', () => {
    const { sent, t } = setup();
    const a = t.request((requestId) => ({ requestId, tag: 'a' }));
    t.cancel();
    t.request((requestId) => ({ requestId, tag: 'b' }));
    // a is cancelled: dropped, and b (queued) goes out.
    expect(t.receive(a)).toBe(false);
    expect(sent.map((r) => r.tag)).toEqual(['a', 'b']);
    expect(t.receive(sent[1].requestId)).toBe(true);
    expect(t.receive(a)).toBe(false);
  });

  it('cancel discards the queued request', () => {
    const { sent, t } = setup();
    const a = t.request((requestId) => ({ requestId, tag: 'a' }));
    t.request((requestId) => ({ requestId, tag: 'b' }));
    t.cancel();
    expect(t.receive(a)).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it('reset forgets the request in flight, so the next one is sent at once', () => {
    const { sent, t } = setup();
    const a = t.request((requestId) => ({ requestId, tag: 'a' }));
    t.reset();
    t.request((requestId) => ({ requestId, tag: 'b' }));
    expect(sent.map((r) => r.tag)).toEqual(['a', 'b']);
    expect(t.receive(a)).toBe(false);
  });
});
