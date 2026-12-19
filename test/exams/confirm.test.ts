// Nothing is sent to IS until the student confirms; one confirm sends the link once.
import { afterAll, describe, expect, it } from 'vitest';
import { openBundle } from '../lib/browser';
import terminy from './fixtures/terminy.html?raw';
import poPrihlaseni from './fixtures/terminy_po_prihlaseni.html?raw';

const b = await openBundle('test/exams/confirm-harness.tsx');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('ConfirmDialog in Chromium', () => {
  const run = (press: string) => (b as Exclude<typeof b, string>).call<any>('scenario', terminy, '1003', press);

  it('opens modal with focus inside and sends nothing on its own', async () => {
    expect(await run('none')).toMatchObject({ open: true, focusedInside: true, sent: [], closed: 0, refocused: true });
  });

  it('sends nothing when cancelled or closed with Esc', async () => {
    expect(await run('cancel')).toMatchObject({ closed: 1, sent: [] });
    expect(await run('escape')).toMatchObject({ closed: 1, sent: [] });
  });

  it('sends the link once on confirm, then only re-reads the list', async () => {
    const r = await run('confirm');
    expect(r.sent.filter((u: string) => /_ihned=1/.test(u))).toEqual(['https://is.mendelu.cz/auth/student/terminy_seznam.pl?termin=1003;studium=111111;obdobi=222;prihlasit_ihned=1;lang=cz']);
    // The check before sending, then the re-read.
    expect(r.sent.filter((u: string) => !/_ihned=1/.test(u))).toEqual(['https://is.mendelu.cz/auth/student/terminy_seznam.pl?lang=cz', 'https://is.mendelu.cz/auth/student/terminy_seznam.pl?lang=cz']);
    // The stub's re-read page is no term list: the result cannot be verified, and the dialog says so.
    expect(r.text).toMatch(/Nevím, jestli to prošlo/);
  });

  it('stays open through Esc pressed twice while IS answers', async () => {
    const bb = b as Exclude<typeof b, string>;
    try {
      expect(await bb.call<any>('confirmSlow', terminy, '1003')).toMatchObject({ open: true, text: expect.stringMatching(/Čekám na IS/) });
      // Chromium's close watcher closes a modal on the second Esc when the first cancel was prevented.
      await bb.press('Escape');
      await bb.press('Escape');
      expect(await bb.call<any>('busyState')).toMatchObject({ open: true, closed: 0, text: expect.stringMatching(/Čekám na IS/) });
    } finally {
      await bb.call('closeSlow');
    }
  });

  it('says the list changed, and what it shows now, when IS no longer matches the dialog', async () => {
    const r = await (b as Exclude<typeof b, string>).call<any>('scenario', terminy, '1003', 'confirm', poPrihlaseni);
    expect(r.sent.filter((u: string) => /_ihned=1/.test(u))).toEqual([]);
    expect(r.text).toMatch(/Seznam termínů se mezitím změnil/);
    expect(r.text).toMatch(/Na tento termín už jsi přihlášený\..*Nic se neodeslalo/);
  });

  it('arms “Přihlásit automaticky” without sending anything to IS', async () => {
    const bb = b as Exclude<typeof b, string>;
    const r = await bb.call<any>('armScenario', terminy, '1004');
    expect(r.asked).toMatch(/Přihlašování se otevírá zítra 8:00/);
    expect(r.asked).toMatch(/stránka zůstane otevřená a zařízení neusne/);
    expect(r).toMatchObject({ armed: 1, closed: 1, sent: [] });
    const refused = await bb.call<any>('armScenario', terminy, '1004', true);
    expect(refused).toMatchObject({ armed: 1, closed: 0, sent: [] });
    expect(refused.after).toMatch(/Automatické přihlášení se nezapnulo.*už automatické přihlášení čeká/);
  });
});
