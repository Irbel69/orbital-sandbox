import { describe, expect, it } from 'vitest';
import { encodeDoc, type SceneDoc } from '../sim/sceneDoc';
import {
  MAX_IMPORT_BYTES, REWIND_PENDING_MS, SAVES_KEY, SHARE_LIMIT, SaveSlots, checkImportSize, parseSceneFile,
  previousRewindEntry, rewindFrom, sceneFromHash, shareUrl,
} from './sceneIO';

const doc = (time = 0, name = 'Sun'): SceneDoc => ({
  v: 1, scenario: 'solar-system', time,
  bodies: [{ name, color: '#ffcc00', kind: 'massive', mass: 2e30, radius: 7e8, p: [0, 0, 0], v: [0, 0, 0] }],
});

/** An in-memory Storage. */
function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe('scene links', () => {
  it('builds #scene=<encoded> on the page URL, replacing any hash', () => {
    expect(shareUrl('https://x.org/app/?a=1#old', 'ABC')).toBe('https://x.org/app/?a=1#scene=ABC');
    expect(shareUrl('https://x.org/', 'ABC')).toBe('https://x.org/#scene=ABC');
  });

  it('reads a scene from a hash: none, a document, or an error', () => {
    expect(sceneFromHash('')).toBeNull();
    expect(sceneFromHash('#other=1')).toBeNull();
    expect(sceneFromHash(`#scene=${encodeDoc(doc(5))}`)).toEqual({ doc: doc(5) });
    expect(sceneFromHash('#scene=garbage')).toEqual({ error: expect.stringMatching(/does not contain a scene/) });
    expect(sceneFromHash('#scene=')).toEqual({ error: expect.stringMatching(/scene/) });
  });

  it('reads a percent-encoded link (as some apps rewrite it), and rejects a malformed escape', () => {
    const encoded = encodeDoc(doc(5));
    expect(sceneFromHash(`#scene=${encodeURIComponent(encoded)}`)).toEqual({ doc: doc(5) });
    expect(sceneFromHash(`#scene=${encoded.slice(0, 10)}%E0%A4%A`)).toEqual({
      error: expect.stringMatching(/damaged/),
    });
  });

  it('shares up to 60 KB', () => {
    expect(SHARE_LIMIT).toBe(60_000);
  });
});

describe('parseSceneFile', () => {
  it('accepts a valid JSON document and names the problem otherwise', () => {
    expect(parseSceneFile(JSON.stringify(doc(3)))).toEqual(doc(3));
    expect(() => parseSceneFile('{')).toThrow(/not a JSON file/);
    expect(() => parseSceneFile(JSON.stringify({ ...doc(), bodies: [] }))).toThrow(/bodies/);
  });
});

describe('checkImportSize', () => {
  it('accepts files up to 8 MB and rejects larger ones with their size', () => {
    expect(MAX_IMPORT_BYTES).toBe(8 * 1024 * 1024);
    expect(() => checkImportSize(0)).not.toThrow();
    expect(() => checkImportSize(MAX_IMPORT_BYTES)).not.toThrow();
    expect(() => checkImportSize(MAX_IMPORT_BYTES + 1)).toThrow(/too large.*8\.0 MB.*at most 8 MB/);
    expect(() => checkImportSize(50 * 1024 * 1024)).toThrow(/50\.0 MB/);
  });
});

describe('SaveSlots', () => {
  it('saves, lists (newest first), loads and deletes named slots', () => {
    const storage = memory();
    let now = 1000;
    const slots = new SaveSlots(storage, () => now);
    expect(slots.list()).toEqual([]);
    expect(slots.save('first', doc(1))).toBe('saved');
    now = 2000;
    expect(slots.save('second', doc(2))).toBe('saved');
    expect(slots.list()).toEqual([{ name: 'second', savedAt: 2000, time: 2 }, { name: 'first', savedAt: 1000, time: 1 }]);
    expect(slots.load('first')).toEqual(doc(1));
    expect(JSON.parse(storage.data.get(SAVES_KEY)!).v).toBe(1);
    slots.delete('first');
    expect(slots.list().map((s) => s.name)).toEqual(['second']);
    expect(() => slots.load('first')).toThrow(/no save named "first"/);
  });

  it('asks before overwriting a slot, and overwrites when told to', () => {
    const slots = new SaveSlots(memory(), () => 1);
    slots.save('a', doc(1));
    expect(slots.save('a', doc(2))).toBe('exists');
    expect(slots.load('a')).toEqual(doc(1));
    expect(slots.save('a', doc(2), true)).toBe('saved');
    expect(slots.load('a')).toEqual(doc(2));
  });

  it('trims names and rejects empty or overlong ones', () => {
    const slots = new SaveSlots(memory(), () => 1);
    slots.save('  padded  ', doc());
    expect(slots.list()[0].name).toBe('padded');
    expect(() => slots.save('   ', doc())).toThrow(/name/);
    expect(() => slots.save('x'.repeat(61), doc())).toThrow(/name/);
  });

  it('treats unreadable storage as empty, skips invalid slots and reports a failed write', () => {
    expect(new SaveSlots(memory({ [SAVES_KEY]: '{oops' })).list()).toEqual([]);
    const mixed = memory({
      [SAVES_KEY]: JSON.stringify({ v: 1, slots: [{ name: 'ok', savedAt: 5, doc: doc(7) }, { name: 'bad', savedAt: 6, doc: {} }, 3] }),
    });
    const slots = new SaveSlots(mixed);
    expect(slots.list().map((s) => s.name)).toEqual(['ok']);
    const full = { ...memory(), setItem: () => { throw new Error('QuotaExceededError'); } };
    expect(() => new SaveSlots(full).save('a', doc())).toThrow(/could not be saved.*QuotaExceededError/);
    const locked = { ...memory(), setItem: () => { throw new Error('SecurityError'); } };
    expect(() => new SaveSlots(locked).delete('a')).toThrow(/could not be deleted.*SecurityError/);
  });
});

describe('previousRewindEntry', () => {
  const entries = [{ index: 1, time: 0 }, { index: 2, time: 10 }, { index: 3, time: 20 }];
  it('is the newest entry before the current time', () => {
    expect(previousRewindEntry(entries, 25)).toEqual(entries[2]);
    expect(previousRewindEntry(entries, 20)).toEqual(entries[1]);
    expect(previousRewindEntry(entries, 10.5)).toEqual(entries[1]);
    expect(previousRewindEntry(entries, 0)).toBeNull();
    expect(previousRewindEntry([], 5)).toBeNull();
  });
});

describe('rewindFrom', () => {
  it('is the frame time without a rewind in flight', () => {
    expect(rewindFrom(30, null, 1000)).toBe(30);
  });

  it('is the time of a rewind just sent that no frame shows yet, so a second B steps further back', () => {
    const pending = { time: 20, sentAt: 1000 };
    expect(rewindFrom(30, pending, 1010)).toBe(20);
    const entries = [{ index: 1, time: 0 }, { index: 2, time: 10 }, { index: 3, time: 20 }];
    expect(previousRewindEntry(entries, rewindFrom(30, pending, 1010))).toEqual(entries[1]);
    // The frame already shows it.
    expect(rewindFrom(20, pending, 1010)).toBe(20);
  });

  it('forgets a rewind after REWIND_PENDING_MS (one the worker ignored, or time ran on since)', () => {
    const pending = { time: 20, sentAt: 1000 };
    expect(rewindFrom(30, pending, 1000 + REWIND_PENDING_MS - 1)).toBe(20);
    expect(rewindFrom(30, pending, 1000 + REWIND_PENDING_MS)).toBe(30);
  });
});
