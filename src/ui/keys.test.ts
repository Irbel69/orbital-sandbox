import { describe, expect, it } from 'vitest';
import { keyAction } from './keys';

const key = (k: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; repeat: boolean }> = {}) =>
  keyAction({ key: k, ctrlKey: false, metaKey: false, altKey: false, repeat: false, ...mods });

describe('keyAction', () => {
  it('maps keys by e.key, case-insensitively', () => {
    expect(key(' ')).toBe('pause');
    expect(key(',')).toBe('slower');
    expect(key('<')).toBe('slower');
    expect(key('.')).toBe('faster');
    expect(key('>')).toBe('faster');
    for (const k of ['l', 'L']) expect(key(k)).toBe('labels');
    for (const k of ['t', 'T']) expect(key(k)).toBe('trails');
    for (const k of ['i', 'I']) expect(key(k)).toBe('scale');
    // R is the camera's up key now (CameraController), not a shortcut.
    expect(key('r')).toBeNull();
    for (const k of ['c', 'C']) expect(key(k)).toBe('land');
    expect(key('Escape')).toBe('cancel');
    for (const k of ['n', 'N']) expect(key(k)).toBe('newBody');
    expect(key('x')).toBeNull();
    expect(key('Enter')).toBeNull();
  });

  it('ignores every shortcut, Space included, when Ctrl, Meta or Alt is held', () => {
    for (const k of [' ', ',', '.', '<', '>', 'l', 't', 'i', 'c']) {
      expect(key(k, { ctrlKey: true })).toBeNull();
      expect(key(k, { metaKey: true })).toBeNull();
      expect(key(k, { altKey: true })).toBeNull();
    }
  });

  it('repeats warp steps but not toggles', () => {
    expect(key('.', { repeat: true })).toBe('faster');
    expect(key(',', { repeat: true })).toBe('slower');
    for (const k of [' ', 'l', 't', 'i', 'c']) expect(key(k, { repeat: true })).toBeNull();
  });
});
