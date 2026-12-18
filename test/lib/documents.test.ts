// "Potvrzení o studiu": every print link refused by the IS guard, and the one sent only as IS's own link
// from the documents page, once (in Chromium against a fetch stub, documents-harness.ts).
import { afterAll, describe, expect, it } from 'vitest';
import { assertIsUrlWithoutMutation, assertSafeIsUrl } from '../../src/lib/is';
import { openBundle } from './browser';
import tisk from './fixtures/tisk-dokumentu.html?raw';
import type { Reply } from './documents-harness';

const u = (s: string) => new URL(s, 'https://is.mendelu.cz/');

it('reads the documents list but refuses every print link in it', () => {
  expect(() => assertSafeIsUrl(u('/auth/student/tisk_dokumentu.pl?studium=1;lang=cz'))).not.toThrow();
  for (const p of ['potvrzeni_tisk_el=1', 'potvrzeni_tisk=1;jazyk=eng', 'prehled_tisk_el=1', 'reg_arch_tisk=1']) {
    expect(() => assertSafeIsUrl(u(`/auth/student/tisk_dokumentu.pl?${p};studium=1;lang=cz`))).toThrow(/mutating/);
    expect(() => assertIsUrlWithoutMutation(u(`/auth/student/tisk_dokumentu.pl?${p};studium=1;lang=cz`))).toThrow(/mutating/);
  }
});

const b = await openBundle('test/lib/documents-harness.ts', 'https://is.mendelu.cz/auth/');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('confirmation of study in Chromium', () => {
  const bundle = () => b as Exclude<typeof b, string>;

  it('finds IS’s own confirmation links by language and seal', async () => {
    const base = 'https://is.mendelu.cz/auth/student/tisk_dokumentu.pl';
    expect(await bundle().call('link', tisk, 'cz', true)).toBe(`${base}?potvrzeni_tisk_el=1;studium=111111;lang=cz`);
    expect(await bundle().call('link', tisk, 'en', true)).toBe(`${base}?potvrzeni_tisk_el=1;jazyk=eng;studium=111111;lang=cz`);
    expect(await bundle().call('link', tisk, 'en', false)).toBe(`${base}?potvrzeni_tisk=1;jazyk=eng;studium=111111;lang=cz`);
  });

  type Outcome = { sent: { url: string; cache: string }[]; ok?: { size: number }; error?: { name: string; message: string } };
  const run = (page: Reply, print: Reply, lang: string, sealed: boolean) => bundle().call('confirmation', page, print, lang, sealed) as Promise<Outcome>;

  it('reads the documents page, then follows its print link once and returns the PDF', async () => {
    const r = await run({ body: tisk }, { body: '%PDF-1.7 x', type: 'application/pdf' }, 'en', true);
    expect(r.ok).toEqual({ size: 10 });
    expect(r.sent).toEqual([
      { url: 'https://is.mendelu.cz/auth/student/tisk_dokumentu.pl?studium=111111;lang=cz', cache: 'no-store' },
      { url: 'https://is.mendelu.cz/auth/student/tisk_dokumentu.pl?potvrzeni_tisk_el=1;jazyk=eng;studium=111111;lang=cz', cache: 'no-store' },
    ]);
  });

  it('reports IS’s message when the print answers with a page, and never tries again', async () => {
    const page = '<div id="stranka"><div class="uis_msg ko"><div class="text">Elektronická pečeť není dostupná.</div></div></div>';
    const r = await run({ body: tisk }, { body: page }, 'cz', true);
    expect(r.error).toEqual({ name: 'IsPageError', message: 'IS místo PDF odpověděl: Elektronická pečeť není dostupná.' });
    expect(r.sent.filter((s) => /_tisk/.test(s.url))).toHaveLength(1);
  });

  it('sends no print when the documents page has none', async () => {
    const r = await run({ body: '<div id="stranka">Zadané studium neexistuje.</div>' }, { body: '%PDF', type: 'application/pdf' }, 'cz', true);
    expect(r.error?.name).toBe('IsPageError');
    expect(r.sent).toHaveLength(1);
  });

  it('takes an expired session as such', async () => {
    const r = await run({ body: tisk }, { status: 403 }, 'cz', false);
    expect(r.error?.name).toBe('SessionExpiredError');
  });
});
