// The appearance setting: follow the system, or always light / always dark.
import { describe, expect, it } from 'vitest';
import { BG_KEY, PALETTE_KEY, readBackground, readPalette, readThemePref, resolveScheme, setThemePref, THEME_KEY, watchScheme, type ThemeWindow } from '../../src/lib/theme';

/** A window with a settable system scheme, an in-memory localStorage and real event dispatch. */
function fakeWindow(systemDark = false, stored: Record<string, string> = {}) {
  const mqListeners = new Set<() => void>();
  const listeners = new Map<string, Set<(e: unknown) => void>>();
  const mq = { matches: systemDark, addEventListener: (_: 'change', f: () => void) => mqListeners.add(f), removeEventListener: (_: 'change', f: () => void) => mqListeners.delete(f) };
  const store = { ...stored };
  const w = {
    matchMedia: () => mq,
    localStorage: {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => void (store[k] = v),
      removeItem: (k: string) => void delete store[k],
    },
    addEventListener: (t: string, f: (e: unknown) => void) => (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(f),
    removeEventListener: (t: string, f: (e: unknown) => void) => listeners.get(t)?.delete(f),
    dispatchEvent: (e: { type: string }) => (listeners.get(e.type)?.forEach((f) => f(e)), true),
  };
  return {
    w: w as unknown as ThemeWindow,
    store,
    setSystem(dark: boolean) {
      mq.matches = dark;
      mqListeners.forEach((f) => f());
    },
    /** Another tab wrote `key` (null: cleared the whole store). */
    storageEvent(key: string | null = THEME_KEY) {
      listeners.get('storage')?.forEach((f) => f({ type: 'storage', key }));
    },
    /** The page came back: from the back-forward cache when persisted. */
    pageshow(persisted: boolean) {
      listeners.get('pageshow')?.forEach((f) => f({ type: 'pageshow', persisted }));
    },
  };
}

describe('theme preference', () => {
  it('resolves the scheme from the preference and the system', () => {
    expect(resolveScheme('system', true)).toBe('dark');
    expect(resolveScheme('system', false)).toBe('light');
    expect(resolveScheme('light', true)).toBe('light');
    expect(resolveScheme('dark', false)).toBe('dark');
  });

  it('follows the system when nothing or something unknown is stored', () => {
    expect(readThemePref(fakeWindow().w)).toBe('system');
    expect(readThemePref(fakeWindow(false, { [THEME_KEY]: 'sepia' }).w)).toBe('system');
    expect(readThemePref(fakeWindow(false, { [THEME_KEY]: 'dark' }).w)).toBe('dark');
  });

  it('follows the system when the page has no localStorage (blocked site data)', () => {
    const w = { localStorage: undefined } as unknown as ThemeWindow;
    Object.defineProperty(w, 'localStorage', {
      get() {
        throw new DOMException('denied', 'SecurityError');
      },
    });
    expect(readThemePref(w)).toBe('system');
  });

  it('applies at once, then on a system change, a change here and a change in another tab', () => {
    const f = fakeWindow(true);
    const seen: string[] = [];
    const stop = watchScheme((s) => seen.push(s), f.w);
    expect(seen).toEqual(['dark']);
    f.setSystem(false);
    expect(seen).toEqual(['dark', 'light']);
    setThemePref('dark', f.w);
    expect(f.store[THEME_KEY]).toBe('dark');
    expect(seen).toEqual(['dark', 'light', 'dark']);
    f.setSystem(true);
    f.setSystem(false); // the explicit choice wins over the system
    expect(seen.slice(3)).toEqual(['dark', 'dark']);
    f.store[THEME_KEY] = 'light';
    f.storageEvent();
    expect(seen.at(-1)).toBe('light');
    stop();
    f.setSystem(true);
    expect(seen.at(-1)).toBe('light');
  });

  it('ignores other keys written by other tabs, and catches up after the back-forward cache', () => {
    const f = fakeWindow(false);
    const seen: string[] = [];
    watchScheme((s) => seen.push(s), f.w);
    f.store[THEME_KEY] = 'dark';
    f.storageEvent('isplus:tab');
    expect(seen).toEqual(['light']);
    f.pageshow(false);
    expect(seen).toEqual(['light']);
    f.pageshow(true);
    expect(seen).toEqual(['light', 'dark']);
    delete f.store[THEME_KEY];
    f.storageEvent(null);
    expect(seen).toEqual(['light', 'dark', 'light']);
  });

  it('stores "follow the system" as no entry at all', () => {
    const f = fakeWindow(false, { [THEME_KEY]: 'dark' });
    setThemePref('system', f.w);
    expect(THEME_KEY in f.store).toBe(false);
  });
});

describe('palette exploration', () => {
  it('uses a known stored palette, and the current one when none, an unknown one or no storage', () => {
    expect(readPalette(fakeWindow(false, { [PALETTE_KEY]: 'inkoust' }).w)).toBe('inkoust');
    expect(readPalette(fakeWindow().w)).toBeUndefined();
    expect(readPalette(fakeWindow(false, { [PALETTE_KEY]: 'neon' }).w)).toBeUndefined();
    const w = {} as ThemeWindow;
    Object.defineProperty(w, 'localStorage', {
      get() {
        throw new DOMException('denied', 'SecurityError');
      },
    });
    expect(readPalette(w)).toBeUndefined();
    expect(readBackground(w)).toBeUndefined();
    expect(readBackground(fakeWindow(false, { [BG_KEY]: 'oled' }).w)).toBe('oled');
    expect(readBackground(fakeWindow(false, { [BG_KEY]: 'svestka' }).w)).toBeUndefined();
  });
});
