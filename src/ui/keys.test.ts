import { describe, expect, it } from 'vitest';
import { editAction, fieldOwnsKey, keyAction, templateHotkey } from './keys';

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
    for (const k of ['g', 'G']) expect(key(k)).toBe('grid');
    for (const k of ['h', 'H']) expect(key(k)).toBe('habitable');
    for (const k of ['o', 'O']) expect(key(k)).toBe('orbits');
    for (const k of ['m', 'M']) expect(key(k)).toBe('balance');
    for (const k of ['k', 'K']) expect(key(k)).toBe('rotating');
    // R is the camera's up key now (CameraController), not a shortcut.
    expect(key('r')).toBeNull();
    for (const k of ['c', 'C']) expect(key(k)).toBe('land');
    expect(key('Escape')).toBe('cancel');
    expect(key('n')).toBeNull(); // N moved to the 1–8 template hotkeys
    expect(key('Tab')).toBe('hideUi');
    expect(key('F10')).toBe('screenshot');
    expect(key('F1')).toBe('help');
    expect(key('?')).toBe('help');
    expect(key('b')).toBe('rewind');
    expect(key('B')).toBe('rewind');
    expect(key('x')).toBeNull();
    expect(key('Enter')).toBeNull();
    expect(key('Backspace')).toBe('delete');
    expect(key('Delete')).toBe('delete');
    expect(key('Delete', { repeat: true })).toBeNull();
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
    for (const k of [' ', 'l', 't', 'i', 'c', 'g', 'h', 'o']) expect(key(k, { repeat: true })).toBeNull();
  });
});

describe('editAction', () => {
  const ed = (k: string, mods: Partial<KeyboardEvent> = {}) =>
    editAction({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false, ...mods });
  it('maps Ctrl/Cmd+Z to undo, Ctrl+Shift+Z and Ctrl+Y to redo', () => {
    expect(ed('z', { ctrlKey: true })).toBe('undo');
    expect(ed('z', { metaKey: true })).toBe('undo');
    expect(ed('Z', { ctrlKey: true, shiftKey: true })).toBe('redo');
    expect(ed('y', { ctrlKey: true })).toBe('redo');
  });
  it('ignores plain letters, Alt, other letters and auto-repeat', () => {
    expect(ed('z')).toBeNull();
    expect(ed('z', { ctrlKey: true, altKey: true })).toBeNull();
    expect(ed('x', { ctrlKey: true })).toBeNull();
    expect(ed('z', { ctrlKey: true, repeat: true })).toBeNull();
  });
});

describe('templateHotkey', () => {
  const hk = (code: string, mods: Partial<KeyboardEvent> = {}) =>
    templateHotkey({ code, ctrlKey: false, metaKey: false, altKey: false, repeat: false, ...mods });
  it('reads 1–8 from the digit row or the keypad, by code', () => {
    expect(hk('Digit1')).toBe(1);
    expect(hk('Digit8')).toBe(8);
    expect(hk('Numpad3')).toBe(3);
    expect(hk('Digit9')).toBeNull();
    expect(hk('Digit0')).toBeNull();
    expect(hk('KeyA')).toBeNull();
  });
  it('ignores modifiers and auto-repeat', () => {
    expect(hk('Digit1', { ctrlKey: true })).toBeNull();
    expect(hk('Digit1', { altKey: true })).toBeNull();
    expect(hk('Digit1', { repeat: true })).toBeNull();
  });
});

describe('fieldOwnsKey', () => {
  /** A fake event target inside a field that matches `fieldSelector` (or inside none). */
  const inside = (field: string | null) => ({
    closest: (sel: string) => (field !== null && sel.includes('input')
      ? { matches: (s: string) => s === field }
      : null),
  });
  const range = inside('input[type="range"]');
  const text = inside('text');

  it('gives a text field, select or editable every key', () => {
    for (const k of [' ', 'b', 'ArrowLeft', 'Delete', '1', 'Escape']) expect(fieldOwnsKey(text, k)).toBe(true);
  });

  it('gives a range slider only its own keys: arrows, Home, End, PageUp, PageDown', () => {
    for (const k of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']) {
      expect(fieldOwnsKey(range, k)).toBe(true);
    }
    for (const k of [' ', 'b', 'w', 'Escape', 'Tab', 'F1', ',', '.']) expect(fieldOwnsKey(range, k)).toBe(false);
  });

  it('owns nothing outside a form field', () => {
    expect(fieldOwnsKey(inside(null), ' ')).toBe(false);
    expect(fieldOwnsKey(null, 'ArrowLeft')).toBe(false);
  });
});
