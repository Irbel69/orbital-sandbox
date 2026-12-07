import { afterEach, describe, expect, it, vi } from 'vitest';
import { isNarrowScreen, NARROW_MAX_PX, NARROW_QUERY } from './layout';

describe('layout', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('the query matches below 720 px, like the @media rule in styles.css', () => {
    expect(NARROW_MAX_PX).toBe(719.98);
    expect(NARROW_QUERY).toBe('(max-width: 719.98px)');
  });

  it('asks matchMedia, and is false without a window (tests, SSR)', () => {
    expect(isNarrowScreen()).toBe(false);
    const matchMedia = vi.fn((q: string) => ({ matches: q === NARROW_QUERY }));
    vi.stubGlobal('window', { matchMedia });
    expect(isNarrowScreen()).toBe(true);
    expect(matchMedia).toHaveBeenCalledWith(NARROW_QUERY);
  });
});
