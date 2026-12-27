// The ISIC balance after the app's WebISKAM login (src/app/Isic.tsx).
import { afterAll, describe, expect, it } from 'vitest';
import { openBundle } from '../lib/browser';
import konta from '../lib/fixtures/webiskam-konta.html?raw';

const b = await openBundle('test/app/isic-harness.tsx');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('the balance after the app’s WebISKAM login', () => {
  const login = (after: unknown) => (b as Exclude<typeof b, string>).call<any>('login', after);
  const english = konta.replace('Hlavn&#237; konto</div>', 'Main account</div>').replace('1&nbsp;234,50 Kč', '1,234.50 Kč').replace('<html>', '<html lang="en">');

  it('shows the balance also when the phone gets WebISKAM in English', async () => {
    const seen = await login({ ok: true, redirected: false, text: english });
    expect(seen.before).toContain('Zůstatek uvidíš po přihlášení');
    expect(seen.after?.replace(/\s/g, ' ')).toContain('1 234,50 Kč');
  });

  it('says why the balance did not read, not that the login did not take', async () => {
    const seen = await login({ ok: true, redirected: false, text: konta.replace('1&nbsp;234,50 Kč', 'neznámo') });
    expect(seen.after).toContain('neznámá částka „neznámo“');
    expect(seen.after).not.toContain('nepodařilo dokončit');
    expect(seen.canRetry).toBe(true);
  });

  it('still says the login did not take when WebISKAM redirects', async () => {
    expect((await login({ ok: true, redirected: true })).after).toContain('nepodařilo dokončit');
  });
});
