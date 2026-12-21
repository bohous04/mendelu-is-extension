// What the dashboard takes from the IS home page (synthetic IS pages) and its root error boundary.
import { afterAll, describe, expect, it } from 'vitest';
import { openBundle } from '../lib/browser';
import home from './fixtures/home.html?raw';
import login from './fixtures/login.html?raw';

const b = await openBundle('test/app/harness.tsx');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('IS home in Chromium', () => {
  const bundle = () => b as Exclude<typeof b, string>;

  it('takes the dashboard away once the storage no longer belongs to its student', async () => {
    expect(await bundle().call('signInGate')).toMatchObject({
      signedIn: 'osobní data',
      afterSignOut: expect.stringMatching(/Přihlášení do IS se změnilo/),
      hasReload: true,
      log: ['mounted', 'stopped'],
    });
  });

  it('recognises only the normal home of a signed-in student', async () => {
    expect(await bundle().parse('isNormalHome', home)).toBe(true);
    expect(await bundle().parse('isNormalHome', login)).toBe(false);
    // Signed in, but not the home (e.g. a notice page IS serves at /auth/ instead).
    expect(await bundle().parse('isNormalHome', home.replace('id="menitko"', 'id="jine"'))).toBe(false);
    expect(await bundle().parse('isNormalHome', home.replace('clovek.pl?id=123456', 'clovek.pl'))).toBe(false);
  });

  it('reads critical and warning notices with their links, not the noticeboard', async () => {
    expect(await bundle().parse('notices', home)).toEqual([
      {
        level: 'crit',
        parts: [{ text: 'Testovací kritické oznámení', href: 'https://is.mendelu.cz/auth/system/info_test.pl?lang=cz' }],
        opensInIs: false,
      },
      {
        level: 'crit',
        parts: [{ text: 'Plánovaná odstávka v sobotu, viz ' }, { text: 'podrobnosti', href: 'https://example.org/odstavka' }, { text: '.' }],
        opensInIs: false,
      },
      { level: 'warning', parts: [{ text: 'Testovací upozornění s dialogem' }], opensInIs: true },
    ]);
  });

  it('has no notices on a home without them', async () => {
    expect(await bundle().parse('notices', home.replace(/zasadky-(crit|warning)/g, 'zasadky-info'))).toEqual([]);
  });

});

describe.skipIf(typeof b === 'string')('root error boundary in Chromium', () => {
  it('reports a render failure and renders nothing', async () => {
    expect(await (b as Exclude<typeof b, string>).call('boundaryCatches')).toEqual({ errors: ['URIError: URI malformed'], html: '' });
  });
});

describe.skipIf(typeof b === 'string')('IS notice card in Chromium', () => {
  it('shows one notice at a time, opens it on a tap, pages through, remembers dismissals, keeps room for itself and hands focus back', async () => {
    const r: any = await (b as Exclude<typeof b, string>).call('noticesCard');
    expect(r.error).toBeUndefined();
    expect(r.first.text).toContain('1 z 2');
    expect(r.first.text).toContain('První');
    expect(r.first.toastH).toMatch(/^\d+px$/);
    expect(r.opened).toEqual(['https://is.mendelu.cz/a']);
    expect(r.paged).toContain('2 z 2');
    expect(r.paged).toContain('Druhé');
    expect(r.wrapped).toContain('1 z 2');
    expect(r.second.text).toContain('Druhé');
    expect(r.second.text).not.toContain('1 z');
    expect(r.second.stored).toEqual(['crit:První<https://is.mendelu.cz/a>']);
    expect(r.last).toEqual({ text: null, toastH: '', focus: 'main', stored: ['crit:První<https://is.mendelu.cz/a>', 'warning:Druhé'] });
    expect(r.remount).toBeNull();
  });
});

describe.skipIf(typeof b === 'string')('page header in Chromium', () => {
  it('has exactly one search link, however many refresh controls it holds', async () => {
    expect(await (b as Exclude<typeof b, string>).call('headerSearchLinks')).toBe(1);
  });
});
