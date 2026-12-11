import { afterEach, describe, expect, it, vi } from 'vitest';
import { editToast, isPhoneLayout, isTouchOnly, PHONE_QUERY, phoneSheets } from './layout';

describe('layout', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('the phone query: narrow screens, or short touch screens (landscape phones)', () => {
    expect(PHONE_QUERY).toBe('(max-width: 719.98px), (pointer: coarse) and (max-height: 499.98px)');
  });

  it('asks matchMedia, and is false without a window (tests, SSR)', () => {
    expect(isPhoneLayout()).toBe(false);
    expect(isTouchOnly()).toBe(false);
    const matchMedia = vi.fn((q: string) => ({ matches: q === PHONE_QUERY }));
    vi.stubGlobal('window', { matchMedia });
    expect(isPhoneLayout()).toBe(true);
    expect(isTouchOnly()).toBe(false);
    expect(matchMedia).toHaveBeenCalledWith(PHONE_QUERY);
  });

  it('one modal sheet at a time; the catalog (N) wins; the inspector only alone and not while placing', () => {
    const base = { tab: null, catalogOpen: false, selected: false, placing: false } as const;
    expect(phoneSheets(base)).toEqual({ modal: null, inspector: false });
    expect(phoneSheets({ ...base, selected: true })).toEqual({ modal: null, inspector: true });
    expect(phoneSheets({ ...base, selected: true, tab: 'view' })).toEqual({ modal: 'view', inspector: false });
    expect(phoneSheets({ ...base, tab: 'bodies', catalogOpen: true })).toEqual({ modal: 'add', inspector: false });
    // 'add' as a tab without the catalog open (closed by Esc or a pick) is no sheet.
    expect(phoneSheets({ ...base, tab: 'add' })).toEqual({ modal: null, inspector: false });
    expect(phoneSheets({ ...base, selected: true, placing: true })).toEqual({ modal: null, inspector: false });
  });

  it('edit toasts name the keys, or the on-screen buttons on a touch screen', () => {
    expect(editToast('delete', false, 'Jupiter')).toBe('Deleted Jupiter · Ctrl+Z to undo');
    expect(editToast('delete', true, 'Jupiter')).toBe('Deleted Jupiter · tap Undo to undo');
    expect(editToast('undo', false)).toBe('Undone · Ctrl+Shift+Z to redo');
    expect(editToast('undo', true)).toBe('Undone · tap Redo to redo');
    expect(editToast('redo', false)).toBe('Redone · Ctrl+Z to undo');
    expect(editToast('rewind', true)).toBe('Rewound · tap Undo to undo');
  });
});
