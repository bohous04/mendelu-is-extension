// A search or panel closed twice before its history step has happened must step back once, not twice: a second
// history.back() would leave the dashboard (on Android that is the app's own exit).
import { afterAll, describe, expect, it } from 'vitest';
import { openBundle } from '../../test/lib/browser';

const b = await openBundle('tests/chaos/close-nav-harness.tsx', 'https://test.invalid/auth/');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('closing twice in one task', () => {
  const call = <T,>(fn: string) => (b as Exclude<typeof b, string>).call<T>(fn);

  it('the search steps back over its entry once', async () => {
    expect(await call('searchTwice')).toEqual({ opened: '#hledat', closed: '#base' });
  });

  it('a panel steps back over its entry once', async () => {
    expect(await call('panelTwice')).toEqual({ opened: '#profil', closed: '#base' });
  });
});
