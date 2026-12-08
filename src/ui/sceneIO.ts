import type { RewindEntryInfo } from '../sim/rewind';
import { decodeDoc, validateDoc, type SceneDoc } from '../sim/sceneDoc';

/** Longest encoded scene a share link carries (characters); a larger one is offered as an export instead. */
export const SHARE_LIMIT = 60_000;
/** localStorage key of the save slots. */
export const SAVES_KEY = 'orbital-sandbox:saves';
const MAX_SLOT_NAME = 60;
const HASH_PREFIX = '#scene=';

/** The page URL with its hash replaced by `#scene=<encoded>`. */
export function shareUrl(pageUrl: string, encoded: string): string {
  const i = pageUrl.indexOf('#');
  return `${i < 0 ? pageUrl : pageUrl.slice(0, i)}${HASH_PREFIX}${encoded}`;
}

/**
 * The scene in a URL hash: null without `#scene=`, else the validated document or the reason it is not one.
 * The value is percent-decoded first (a mail or chat app may escape the `$` and `+` of the encoding).
 */
export function sceneFromHash(hash: string): { doc: SceneDoc } | { error: string } | null {
  if (!hash.startsWith(HASH_PREFIX)) return null;
  let encoded: string;
  try {
    encoded = decodeURIComponent(hash.slice(HASH_PREFIX.length));
  } catch {
    return { error: 'The link is damaged (it has a broken %-escape).' };
  }
  try {
    return { doc: decodeDoc(encoded) };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

/** Largest scene file that Import reads (bytes). The largest scenario exports to well under 1 MB. */
export const MAX_IMPORT_BYTES = 8 * 1024 * 1024;

/** Throws if a file of `bytes` is too large to import (checked before reading it). */
export function checkImportSize(bytes: number): void {
  if (bytes > MAX_IMPORT_BYTES) {
    const mb = (n: number) => (n / (1024 * 1024)).toFixed(1);
    throw new Error(`The file is too large (${mb(bytes)} MB); a scene file is at most ${MAX_IMPORT_BYTES / (1024 * 1024)} MB.`);
  }
}

/** A scene file's text as a validated document; throws an Error that says what is wrong. */
export function parseSceneFile(text: string): SceneDoc {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This is not a JSON file.');
  }
  return validateDoc(raw);
}

/** The newest rewind entry strictly before `time`, or null (B steps back one snapshot at a time). */
export function previousRewindEntry(entries: readonly RewindEntryInfo[], time: number): RewindEntryInfo | null {
  for (let k = entries.length - 1; k >= 0; k--) if (entries[k].time < time) return entries[k];
  return null;
}

/** A rewind sent by B, with its entry's time and the wall time (performance.now, ms) it was sent. */
export interface PendingRewind {
  time: number;
  sentAt: number;
}
/** How long a sent rewind counts while no frame shows it yet (ms); the worker answers within a tick. */
export const REWIND_PENDING_MS = 1000;

/**
 * The time B steps back from: the latest frame's, or the time of a rewind sent less than REWIND_PENDING_MS
 * ago if earlier (no frame shows it yet, so a quick second B steps further back instead of repeating it).
 */
export function rewindFrom(frameTime: number, pending: PendingRewind | null, now: number): number {
  if (!pending || now - pending.sentAt >= REWIND_PENDING_MS) return frameTime;
  return Math.min(frameTime, pending.time);
}

/** The part of `Storage` the slots use (injectable for tests). */
export type SlotStorage = Pick<Storage, 'getItem' | 'setItem'>;

export interface SlotInfo {
  name: string;
  /** Wall-clock ms (Date.now) of the save. */
  savedAt: number;
  /** The scene's simulated time (s since J2000). */
  time: number;
}

interface Slot {
  name: string;
  savedAt: number;
  doc: SceneDoc;
}

/**
 * Named saves in one localStorage entry, `{ v: 1, slots: [{ name, savedAt, doc }] }`. Unreadable storage
 * counts as empty and a slot whose document does not validate is skipped, so one bad entry (or another
 * version) never blocks the others.
 *
 * Each call reads, changes and writes the whole entry, with no locking: two tabs saving or deleting at
 * the same moment can lose one tab's change (the last write wins). Acceptable for a per-browser save list.
 */
export class SaveSlots {
  constructor(private readonly storage: SlotStorage, private readonly now: () => number = Date.now) {}

  /** Newest first. */
  list(): SlotInfo[] {
    return this.read()
      .map((s) => ({ name: s.name, savedAt: s.savedAt, time: s.doc.time }))
      .sort((a, b) => b.savedAt - a.savedAt);
  }

  /**
   * Saves `doc` as `name` (trimmed, 1–60 characters). Returns 'exists' (and saves nothing) if the name is
   * taken and `overwrite` is not set. Throws if the name is invalid or the storage refuses the write.
   */
  save(name: string, doc: SceneDoc, overwrite = false): 'saved' | 'exists' {
    const n = name.trim();
    if (n.length === 0 || n.length > MAX_SLOT_NAME) throw new Error(`A save name needs 1 to ${MAX_SLOT_NAME} characters.`);
    const slots = this.read();
    const at = slots.findIndex((s) => s.name === n);
    if (at >= 0 && !overwrite) return 'exists';
    const slot: Slot = { name: n, savedAt: this.now(), doc };
    if (at >= 0) slots[at] = slot;
    else slots.push(slot);
    this.write(slots);
    return 'saved';
  }

  /** The document saved as `name`; throws if there is none. */
  load(name: string): SceneDoc {
    const slot = this.read().find((s) => s.name === name);
    if (!slot) throw new Error(`There is no save named "${name}".`);
    return slot.doc;
  }

  /** Throws if the storage refuses the write. */
  delete(name: string): void {
    this.write(this.read().filter((s) => s.name !== name), 'deleted');
  }

  private read(): Slot[] {
    let raw: unknown;
    try {
      raw = JSON.parse(this.storage.getItem(SAVES_KEY) ?? 'null');
    } catch {
      return [];
    }
    const slots = (raw as { slots?: unknown } | null)?.slots;
    if (!Array.isArray(slots)) return [];
    const out: Slot[] = [];
    for (const s of slots as unknown[]) {
      const { name, savedAt, doc } = (s ?? {}) as Record<string, unknown>;
      if (typeof name !== 'string' || typeof savedAt !== 'number') continue;
      try {
        out.push({ name, savedAt, doc: validateDoc(doc) });
      } catch {
        // Skip a damaged slot.
      }
    }
    return out;
  }

  private write(slots: Slot[], done: 'saved' | 'deleted' = 'saved'): void {
    try {
      this.storage.setItem(SAVES_KEY, JSON.stringify({ v: 1, slots }));
    } catch (err) {
      throw new Error(`The scene could not be ${done}: ${(err as Error).message}`, { cause: err });
    }
  }
}
