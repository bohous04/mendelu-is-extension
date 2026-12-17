// The Vzhled setting reaches the page before its first paint, and no stylesheet keys on the system alone.
import { afterAll, describe, expect, it } from 'vitest';
import { openBundle } from './browser';

const b = await openBundle('test/lib/theme-harness.ts');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('restyle.ts in Chromium', () => {
  it('sets data-isp-theme on <html> while the module runs', async () => {
    const bundle = b as Exclude<typeof b, string>;
    expect(await bundle.call('themeOnImport', 'dark')).toBe('dark');
  });
});

describe('stylesheets', () => {
  const files = import.meta.glob('../../src/**/*.css', { query: '?raw', import: 'default', eager: true });

  it('take dark colours from the setting (data-theme / data-isp-theme), never from prefers-color-scheme', () => {
    expect(Object.keys(files).length).toBeGreaterThan(3);
    expect(Object.keys(files).filter((f) => /prefers-color-scheme/.test(files[f]))).toEqual([]);
  });
});
