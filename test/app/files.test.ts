// The files toolbar in Chromium: retry of failed files, where focus goes, and a single selected file.
import { afterAll, describe, expect, it } from 'vitest';
import { openBundle } from '../lib/browser';

const b = await openBundle('test/app/files-harness.tsx');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('files toolbar in Chromium', () => {
  const call = (fn: string) => (b as Exclude<typeof b, string>).call<any>(fn);

  it('lists a failed file in plain words, retries only it, and saves one complete ZIP', async () => {
    const r = await call('retryFlow');
    expect(r.error).toBeUndefined();
    expect(r.reason).toEqual({ text: 'B: IS ho teď nevydal (chyba serveru)', title: 'IS /auth/dok_server/slozka.pl: HTTP 500' });
    expect(r.toolbarLocked).toBe(true);
    expect(r.focusAtAsk).toBe('Zkusit znovu');
    expect(r.zipName).toBe('TST soubory.zip');
    expect(r.entries).toEqual(['A.pdf', 'B.pdf', 'C.pdf']);
    expect(r.fetchedB).toBe(2);
    // Three files, then only B again.
    expect(r.fetched).toBe(4);
    expect(r.strip).toContain('Staženo: TST soubory.zip');
    expect(r.focusAtEnd).toBe('Zavřít zprávu');
    expect(r.focusAfterClose).toBe('Stáhnout vše (3)');
  });

  it('does not pull focus back when the user has moved on', async () => {
    expect(await call('noFocusTheft')).toEqual({ focusWhileRunning: 'Zrušit stahování', stayedOutside: true });
  });

  it('downloads one selected file straight from IS without claiming it is done', async () => {
    const r = await call('singleFile');
    expect(r.text).toBe('Stáhnout vybrané (1)');
    expect(r.saved).toEqual([{ name: '', href: 'https://is.mendelu.cz/auth/dok_server/slozka.pl?download=2;id=1;z=1;lang=cz' }]);
    expect(r.strip).toBe(false);
    expect(r.fetched).toBe(0);
  });

  it('moves focus to "Vybrat vše" when picking starts and back to "Vybrat" when it ends', async () => {
    expect(await call('pickFocus')).toEqual({ entered: 'Vybrat vše', left: 'Vybrat' });
  });

  it('a row tap only previews, never downloads; while picking it toggles the file instead', async () => {
    expect(await call('rowTap')).toEqual({
      plain: { previews: 1, saved: 0, fetched: 0 },
      picking: { previews: 0, toggles: [[['/auth/dok_server/slozka.pl?download=1;id=1;z=1;lang=cz'], true]], saved: 0, fetched: 0 },
    });
  });
});
