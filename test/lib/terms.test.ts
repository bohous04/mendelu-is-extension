// The one parser of terminy_seznam.pl, against synthetic IS pages (exams, subjects and schedule fixtures).
import { afterAll, describe, expect, it } from 'vitest';
import { termInfoUrl, termsQuery, type TermList } from '../../src/lib/terms';
import { assertSafeIsUrl } from '../../src/lib/is';
import { openBundle } from './browser';
import duvod from '../exams/fixtures/duvod.html?raw';
import terminy from '../exams/fixtures/terminy.html?raw';
import terminyPrazdne from '../exams/fixtures/terminy_prazdne.html?raw';
import terminyZmenene from '../exams/fixtures/terminy_zmenene.html?raw';
import subjectTerms from '../subjects/fixtures/terms.html?raw';
import rozvrhTerms from './fixtures/terminy-rozvrh.html?raw';

describe('termInfoUrl', () => {
  const list = { studium: '111111', obdobi: '222' };
  it('is an allow-listed read-only page with the study ids IS uses', () => {
    expect(termInfoUrl(list, '5')).toBe('https://is.mendelu.cz/auth/student/terminy_info.pl?termin=5;studium=111111;obdobi=222;lang=cz');
    expect(() => assertSafeIsUrl(new URL(termInfoUrl(list, '5')))).not.toThrow();
  });
  it('leaves out unknown study ids instead of guessing', () => {
    expect(termInfoUrl({ studium: undefined, obdobi: undefined }, '5')).toBe('https://is.mendelu.cz/auth/student/terminy_info.pl?termin=5;lang=cz');
  });
});

const b = await openBundle('src/lib/terms.ts');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('parseTermList in Chromium', () => {
  const parse = (html: string) => (b as Exclude<typeof b, string>).parse<TermList>('parseTermList', html);
  const list = async (html: string) => {
    const r = await parse(html);
    if ('error' in r) throw new Error(r.error);
    return r;
  };

  it('reports a section whose table it cannot read, instead of an empty list of terms', async () => {
    const renamed = terminy.replace(/Datum termínu/g, 'Termín dne');
    expect(renamed).not.toBe(terminy);
    expect(await parse(renamed)).toMatchObject({ name: 'IsPageError', error: expect.stringMatching(/sekc/) });
    // One section changed, the others fine: still an error, the whole list is not trusted.
    const one = terminy.replace(/Datum termínu/, 'Termín dne');
    expect(await parse(one)).toMatchObject({ name: 'IsPageError' });
  });

  it('still reads an empty section: IS’s own message, a bare heading, or a table of other columns with no rows', async () => {
    const l = await list(terminyPrazdne);
    expect([l.registered.length, l.available.length, l.blocked.length]).toEqual([0, 0, 0]);
    // The shape of the app's demo list, whose last section has a heading and nothing else.
    const bare = await list(terminy.replace(/(<b>Kam se přihlásit nemohu\?<\/b>)[\s\S]*?<\/table>/, '$1'));
    expect([bare.registered.length, bare.available.length, bare.blocked.length]).toEqual([2, 2, 0]);
  });

  it('splits the three sections and reads every column by header', async () => {
    const l = await list(terminy);
    expect(l.registered.map((t) => t.id)).toEqual(['1001', '1002']);
    expect(l.available.map((t) => t.id)).toEqual(['1003', '1004']); // sorted by date, not page order
    expect(l.blocked.map((t) => t.id)).toEqual(['1005']);
    expect(l.studium).toBe('111111');
    expect(l.obdobi).toBe('222');
    expect(l.registered[1]).toMatchObject({
      id: '1002',
      code: 'XYZ-BBB',
      subject: 'Testovací předmět B',
      start: '2031-01-05T09:30',
      room: 'Místnost 2 (XX)',
      kind: 'zkouška',
      form: 'písemná',
      teacher: 'P. Svobodová',
      taken: 12,
      capacity: 25,
      attempts: ['řádný', '1. opravný', '2. opravný'],
      regFrom: '2030-12-01T08:00',
      regTo: '2031-01-04T12:00',
      unregTo: '2031-01-03T23:59',
      hasApp: true,
      canActNow: true,
      suitable: undefined,
      hasReason: false,
    });
  });

  it('marks rows without an IS action and with "--" dates', async () => {
    const l = await list(terminy);
    expect(l.registered[0]).toMatchObject({ hasApp: false, canActNow: false, regFrom: undefined, unregTo: '2030-12-15T12:00', kind: 'zápočet - průběžný', form: undefined });
    expect(l.blocked[0]).toMatchObject({ hasApp: false, hasReason: true, unregTo: undefined, attempts: ['1. opravný'] });
  });

  it('reads the suitability and waiting-room state of available terms', async () => {
    const [open, full] = (await list(terminy)).available;
    expect(open).toMatchObject({ suitable: true, hasApp: true, canActNow: true, hasReason: false, taken: 18, capacity: 30 });
    expect(full).toMatchObject({ suitable: false, hasApp: true, canActNow: false, hasReason: true, taken: 30, capacity: 30 });
  });

  it('reads the subject, room and teacher ids the other tabs link to', async () => {
    const l = await list(rozvrhTerms);
    expect(l.registered).toEqual([
      expect.objectContaining({ id: '800001', subjectId: '900001', subject: 'Testovací předmět', roomId: '501', teacher: 'J. Novák', teacherId: '700001', start: '2026-12-16T15:00', unregTo: '2026-12-15T12:00' }),
      expect.objectContaining({ id: '800002', subjectId: '900002', start: '2027-01-06T09:05', kind: 'zkouška', form: 'písemná', roomId: undefined, regTo: '2027-01-05T13:00' }),
    ]);
    expect(l.available.map((t) => t.id)).toEqual(['800003']);
    const s = await list(subjectTerms);
    expect(s.registered.map((t) => [t.subjectId, t.start, t.attempts])).toEqual([['500001', '2031-01-21T09:00', ['řádný']]]);
    expect(s.available.map((t) => [t.subjectId, t.start, t.attempts])).toEqual([['500001', '2031-01-28T13:00', ['řádný', '1. opravný']]]);
    expect(s.blocked).toEqual([]);
  });

  it('keeps only IS’s validated one-click links, never other mutating links', async () => {
    for (const html of [terminy, subjectTerms, rozvrhTerms]) {
      const l = await list(html);
      const withoutOneClick = [...l.registered, ...l.available, ...l.blocked].map(({ oneClick, ...t }) => t);
      expect(JSON.stringify(withoutOneClick)).not.toMatch(/ihned|aktivace|terminy_prihlaseni|href/);
      expect(JSON.stringify(l)).not.toMatch(/aktivace|terminy_prihlaseni|zobraz_duvod/);
    }
    const l = await list(terminy);
    expect(l.registered.map((t) => t.oneClick?.action)).toEqual([undefined, 'unregister']);
    expect(l.available.map((t) => t.oneClick?.action)).toEqual(['register', undefined]);
    expect(l.blocked.map((t) => t.oneClick)).toEqual([undefined]);
    expect(l.available[0].oneClick?.url).toBe('https://is.mendelu.cz/auth/student/terminy_seznam.pl?termin=1003;studium=111111;obdobi=222;prihlasit_ihned=1;lang=cz');
  });

  it('drops a one-click link for the wrong action of its section', async () => {
    const swapped = terminy.replace('termin=1003;studium=111111;obdobi=222;prihlasit_ihned=1', 'termin=1003;studium=111111;obdobi=222;odhlasit_ihned=1');
    expect(swapped).not.toBe(terminy);
    const l = await list(swapped);
    expect(l.available[0]).toMatchObject({ id: '1003', canActNow: true, oneClick: undefined });
  });

  it('treats a section without a table as empty', async () => {
    expect(await list(terminyPrazdne)).toMatchObject({ registered: [], available: [], blocked: [] });
  });

  it('fails loudly when the page is not the exams page or rows are not understood', async () => {
    expect(await parse(duvod)).toMatchObject({ name: 'IsPageError' });
    expect(await parse(terminyZmenene)).toMatchObject({ name: 'IsPageError' });
  });

  it('fails on one unreadable term date instead of dropping that term', async () => {
    const broken = terminy.replace('5.1.2031 9:30 (ne)', 'pátek dopoledne');
    expect(broken).not.toBe(terminy);
    expect(await parse(broken)).toMatchObject({ name: 'IsPageError', error: expect.stringMatching(/pátek dopoledne/) });
  });

  it('fails on an unreadable registration deadline instead of treating it as "no deadline"', async () => {
    const broken = rozvrhTerms.replace('05.01.2027 13:00', 'brzy');
    expect(broken).not.toBe(rozvrhTerms);
    expect(await parse(broken)).toMatchObject({ name: 'IsPageError', error: expect.stringMatching(/brzy/) });
  });
});

describe('termsQuery', () => {
  it('stays fresh for 5 minutes and refreshes a stale list in the background, never ahead of the visible tab', () => {
    const q = termsQuery('111111');
    expect(q.fresh).toBe(5 * 60_000);
    expect(q.staleInBackground).toBe(true);
  });
});
