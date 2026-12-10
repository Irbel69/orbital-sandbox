import { describe, expect, it } from 'vitest';
import { AU, DAY, G, YEAR } from '../physics/constants';
import { MAX_PREDICT_STEPS, PATH_WORK_BUDGET, PREDICT_WORK_BUDGET, orbitPeriod, PredictionThrottle, predictionSettings } from './prediction';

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
  it('steps a bound orbit at period/200 with periodDt, even when coarser than the scenario dt', () => {
    const p = predictionSettings({ period: 1.9 * YEAR, baseDt: 3600, massiveCount: 11, budget: PATH_WORK_BUDGET, periodDt: true });
    expect(p.dt).toBeCloseTo((1.9 * YEAR) / 200, 6);
    expect(p.steps).toBe(400);
    expect(predictionSettings({ period: Infinity, baseDt: 3600, massiveCount: 1, periodDt: true }).dt).toBe(3600);
  });

  it('spends at most the given budget', () => {
    const m = 12;
    const pairs = 3 * ((m * (m - 1)) / 2) + m;
    const p = predictionSettings({ period: 10 * YEAR, baseDt: 3600, massiveCount: m - 1, budget: PATH_WORK_BUDGET });
    expect(p.steps).toBe(Math.floor(PATH_WORK_BUDGET / pairs));
    expect(p.steps * pairs).toBeLessThanOrEqual(PATH_WORK_BUDGET);
  });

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
    // The budget wins over any minimum: 100 massive bodies get fewer than 100 steps.
    const hundred = predictionSettings({ period: 10 * YEAR, baseDt: 3600, massiveCount: 100 });
    expect(hundred.steps).toBe(Math.floor(PREDICT_WORK_BUDGET / (3 * ((101 * 100) / 2) + 101)));
    expect(hundred.steps).toBeLessThan(100);
    expect(hundred.tooExpensive).toBe(false);
    expect(many.tooExpensive).toBe(false);
    expect(many.sampleEvery).toBe(Math.max(1, Math.ceil(many.steps / 600)));
  });

  it('declines (tooExpensive, 0 steps) when the budget allows fewer than 10 steps', () => {
    // 2000 massive bodies: ~6e6 pair evaluations per step, so not even one step fits in 1e6.
    const p = predictionSettings({ period: YEAR, baseDt: 3600, massiveCount: 2000 });
    expect(p).toMatchObject({ steps: 0, tooExpensive: true });
    // The threshold: 10 steps fit, 9 do not.
    const fits = (m: number) => Math.floor(PREDICT_WORK_BUDGET / (3 * ((m * (m - 1)) / 2) + m));
    let m = 2;
    while (fits(m + 1) >= 10) m++;
    expect(predictionSettings({ period: YEAR, baseDt: 3600, massiveCount: m - 1 }).tooExpensive).toBe(false);
    expect(predictionSettings({ period: YEAR, baseDt: 3600, massiveCount: m }).tooExpensive).toBe(true);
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
  /** A throttle on a fake clock: `advance(ms)` moves time and runs the timers that are due. */
  const setup = () => {
    const sent: Req[] = [];
    let now = 1000;
    let timers: { at: number; fn: () => void }[] = [];
    const t = new PredictionThrottle<Req>((r) => sent.push(r), {
      now: () => now,
      setTimer: (fn, ms) => timers.push({ at: now + ms, fn }),
    });
    const advance = (ms: number) => {
      now += ms;
      const due = timers.filter((x) => x.at <= now);
      timers = timers.filter((x) => x.at > now);
      for (const x of due) x.fn();
    };
    const req = (tag: string) => t.request((requestId) => ({ requestId, tag }));
    return { sent, t, advance, req, pending: () => timers.length };
  };

  it('sends at once when idle, then holds only the latest request while one is in flight', () => {
    const { sent, t, advance, req } = setup();
    const a = req('a');
    expect(sent.map((r) => r.tag)).toEqual(['a']);
    req('b');
    const c = req('c');
    expect(sent).toHaveLength(1);
    advance(150);
    expect(sent).toHaveLength(1);
    expect(t.receive(a)).toBe(true);
    expect(sent.map((r) => r.tag)).toEqual(['a', 'c']);
    expect(sent[1].requestId).toBe(c);
    expect(t.receive(c)).toBe(true);
    expect(sent).toHaveLength(2);
  });

  it('sends at most one request per 100 ms, even when answers come back faster', () => {
    const { sent, t, advance, req } = setup();
    const a = req('a');
    advance(10);
    expect(t.receive(a)).toBe(true);
    // Idle, but only 10 ms since the last send: held until 100 ms have passed.
    req('b');
    expect(sent.map((r) => r.tag)).toEqual(['a']);
    advance(89);
    expect(sent.map((r) => r.tag)).toEqual(['a']);
    advance(1);
    expect(sent.map((r) => r.tag)).toEqual(['a', 'b']);
    // An answer after 30 ms with a request held: the held one also waits for the interval.
    req('c');
    advance(30);
    expect(t.receive(sent[1].requestId)).toBe(true);
    expect(sent).toHaveLength(2);
    advance(70);
    expect(sent.map((r) => r.tag)).toEqual(['a', 'b', 'c']);
    // Idle for longer than the interval: sent at once.
    expect(t.receive(sent[2].requestId)).toBe(true);
    advance(500);
    req('d');
    expect(sent.map((r) => r.tag)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('schedules one timer at a time however many requests are held', () => {
    const { t, advance, req, pending, sent } = setup();
    const a = req('a');
    t.receive(a);
    req('b');
    req('c');
    req('d');
    expect(pending()).toBe(1);
    advance(100);
    expect(sent.map((r) => r.tag)).toEqual(['a', 'd']);
  });

  it('drops a response older than one already delivered or than a cancel', () => {
    const { sent, t, advance, req } = setup();
    const a = req('a');
    t.cancel();
    req('b');
    // a is cancelled: dropped, and b (held) goes out once the interval has passed.
    expect(t.receive(a)).toBe(false);
    advance(100);
    expect(sent.map((r) => r.tag)).toEqual(['a', 'b']);
    expect(t.receive(sent[1].requestId)).toBe(true);
    expect(t.receive(a)).toBe(false);
  });

  it('cancel discards the held request, also one waiting for the interval timer', () => {
    const { sent, t, advance, req } = setup();
    const a = req('a');
    req('b');
    t.cancel();
    expect(t.receive(a)).toBe(false);
    req('c');
    t.cancel();
    advance(200);
    expect(sent).toHaveLength(1);
  });

  it('reset forgets the request in flight, so the next one goes out after the interval', () => {
    const { sent, t, advance, req } = setup();
    const a = req('a');
    t.reset();
    req('b');
    advance(100);
    expect(sent.map((r) => r.tag)).toEqual(['a', 'b']);
    expect(t.receive(a)).toBe(false);
  });
});
