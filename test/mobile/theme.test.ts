// The app's native chrome follows the Vzhled setting through the bridge.
import { describe, expect, it, vi } from 'vitest';
import { makeCall } from '../../src/mobile/bridge';
import { followTheme } from '../../src/mobile/theme';
import { setThemePref, THEME_KEY, type ThemeWindow } from '../../src/lib/theme';

function fakeWindow() {
  const mq = { matches: false, l: new Set<() => void>(), addEventListener(_: string, f: () => void) { this.l.add(f); }, removeEventListener(_: string, f: () => void) { this.l.delete(f); } };
  const listeners = new Map<string, Set<(e: unknown) => void>>();
  const store: Record<string, string> = {};
  const w = {
    matchMedia: () => mq,
    localStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v), removeItem: (k: string) => void delete store[k] },
    addEventListener: (t: string, f: (e: unknown) => void) => (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(f),
    removeEventListener: (t: string, f: (e: unknown) => void) => listeners.get(t)?.delete(f),
    dispatchEvent: (e: { type: string }) => (listeners.get(e.type)?.forEach((f) => f(e)), true),
  } as unknown as ThemeWindow;
  return { w, mq, store };
}

describe('theme.set', () => {
  it('reports the setting once per change, null for the system, not on system scheme changes', async () => {
    const f = fakeWindow();
    const sent: unknown[] = [];
    followTheme(makeCall(async (op, args) => (sent.push([op, args]), { ok: true })), f.w);
    setThemePref('dark', f.w);
    f.mq.matches = true;
    f.mq.l.forEach((g) => g());
    setThemePref('system', f.w);
    expect(THEME_KEY in f.store).toBe(false);
    expect(sent).toEqual([
      ['theme.set', { scheme: null }],
      ['theme.set', { scheme: 'dark' }],
      ['theme.set', { scheme: null }],
    ]);
  });

  it('logs a refused theme.set and still reports the next change', async () => {
    const f = fakeWindow();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const sent: unknown[] = [];
    followTheme(makeCall(async (op, args) => (sent.push(args), sent.length === 1 ? { ok: false, error: 'Aplikace nezná požadavek theme.set' } : { ok: true })), f.w);
    await new Promise((r) => setTimeout(r, 0));
    expect(err).toHaveBeenCalledTimes(1);
    setThemePref('light', f.w);
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toEqual([{ scheme: null }, { scheme: 'light' }]);
    expect(err).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });
});
