// Nothing is sent to IS until the student confirms; one confirm sends the link once.
import { afterAll, describe, expect, it } from 'vitest';
import { openBundle } from '../lib/browser';
import terminy from './fixtures/terminy.html?raw';
import poPrihlaseni from './fixtures/terminy_po_prihlaseni.html?raw';
import prehlaseni from './fixtures/terminy_prehlaseni.html?raw';
import { holding, keptBoth, lostBoth, swapped } from './swap-pages';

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

  describe('“Přehlásit”', () => {
    const swap = (press: string, form = prehlaseni, after = swapped, lost = false) =>
      (b as Exclude<typeof b, string>).call<any>('swapScenario', holding, '1003', '1002', form, press, after, lost);

    it('names both terms and what happens to the held seat, and sends nothing until confirmed', async () => {
      const r = await swap('cancel');
      expect(r.asked).toMatch(/Přehlásit se na tento termín\?/);
      expect(r.asked).toMatch(/Nový termín: út 17\. 12\. 9:00/);
      expect(r.asked).toMatch(/Původní termín: ne 5\. 1\. 9:30/);
      expect(r.asked).toMatch(/Z nového termínu se půjde odhlásit do po 16\. 12\. 23:00/);
      expect(r.asked).toMatch(/Místo na původním termínu se uvolní/);
      expect(r).toMatchObject({ closed: 1, sent: [], posted: [] });
    });

    it('sends IS’s swap form once on confirm and reports what the re-read list shows', async () => {
      const r = await swap('confirm');
      expect(r.posted).toEqual(['lang=cz&termin=1003&studium=111111&obdobi=222&odhlas_termin=1002&odhlasit_prihlasit=P%C5%99ihl%C3%A1sit+na+term%C3%ADn']);
      expect(r.after).toMatch(/Přehlášeno.*IS tě má na novém termínu a z původního tě odhlásil, ověřeno v seznamu termínů/);
    });

    it('says which of the two terms the list shows when the swap did not end as it should', async () => {
      expect((await swap('confirm', prehlaseni, holding)).after).toMatch(/Přehlášení se nepovedlo.*máš pořád původní termín/);
      expect((await swap('confirm', prehlaseni, lostBoth)).after).toMatch(/Nemáš zapsaný ani jeden z termínů.*není nový ani původní termín.*Otevřít termíny v IS/);
      expect((await swap('confirm', prehlaseni, keptBoth)).after).toMatch(/Přehlášeno, ale původní termín zůstal.*původní ti v seznamu zůstal/);
    });

    it('says the request most likely never left only when the list is as it was before', async () => {
      expect((await swap('confirm', prehlaseni, holding, true)).after).toMatch(/Požadavek se nejspíš neodeslal.*máš pořád původní termín/);
      for (const after of [lostBoth, keptBoth]) expect((await swap('confirm', prehlaseni, after, true)).after).not.toMatch(/neodeslal/);
      // The answer was lost, the swap went through: the list decides.
      expect((await swap('confirm', prehlaseni, swapped, true)).after).toMatch(/Přehlášeno.*ověřeno v seznamu termínů/);
    });

    it('sends nothing, and says so, when IS’s form is not the swap that was confirmed', async () => {
      const r = await swap('confirm', prehlaseni.replace('value="1002" name="odhlas_termin"', 'value="1001" name="odhlas_termin"'));
      expect(r.posted).toEqual([]);
      expect(r.after).toMatch(/Nic se neodeslalo.*Formulář přehlášení v IS se týká jiných termínů\./);
      expect(r.after).toMatch(/Otevřít termíny v IS/);
    });
  });
});
