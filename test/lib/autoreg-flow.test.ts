// "Přihlásit automaticky" end to end in Chromium against a fake IS: an armed term goes from not yet open to
// open, and exactly one register link reaches IS, after the opening, through the registration path's checks.
import { afterAll, describe, expect, it } from 'vitest';
import { openBundle } from './browser';
import terminy from '../exams/fixtures/terminy.html?raw';
import poPrihlaseni from '../exams/fixtures/terminy_po_prihlaseni.html?raw';

const IS = 'https://is.mendelu.cz/auth/student/terminy_seznam.pl';
// Before the opening IS shows term 1003 without its one-click link.
const notYet = terminy.replace(/&nbsp;<a href="terminy_seznam\.pl\?termin=1003;[^"]*prihlasit_ihned=1;lang=cz">.*?<\/a>/, '');

const b = await openBundle('test/lib/autoreg-harness.ts');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('autoreg from not yet open to open, in Chromium', () => {
  it('sends exactly one register link, after the opening, and verifies it by the list', async () => {
    expect(notYet).not.toBe(terminy);
    const r = await (b as Exclude<typeof b, string>).call<any>('fromNotYetToOpen', notYet, terminy, poPrihlaseni, '1003', 3_000, 15_000);
    const mutations = r.sent.filter((s: { url: string }) => /_ihned=1/.test(s.url));
    expect(r.armed).toBe(true);
    expect(mutations).toEqual([{ url: `${IS}?termin=1003;studium=111111;obdobi=222;prihlasit_ihned=1;lang=cz`, afterOpening: true }]);
    // Reads ahead of the opening (not yet open), then the read that saw it open, the check right before
    // sending, the link, and the re-read that confirmed it.
    expect(r.sent.filter((s: { afterOpening: boolean }) => !s.afterOpening).length).toBeGreaterThan(0);
    expect(r.sent.slice(-3).map((s: { url: string }) => s.url)).toEqual([`${IS}?lang=cz`, mutations[0].url, `${IS}?lang=cz`]);
    expect(r.state).toBe('done');
  }, 30_000);
});
