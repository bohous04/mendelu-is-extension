// E-osnovy (elis/student/seznam_osnov.pl) against synthetic pages: the list, an outline's window and its activities with
// their icons read through the page's own legend, and the whole load, which must never ask IS for an outline itself.
import { afterAll, describe, expect, it } from 'vitest';
import type { Activity, Eosnovy, OutlineRow } from '../../src/features/exams/eosnovy';
import { assertSafeIsUrl } from '../../src/lib/is';
import { openBundle } from '../lib/browser';
import list from './fixtures/eosnovy-seznam.html?raw';
import empty from './fixtures/eosnovy-prazdne.html?raw';
import details from './fixtures/eosnova-podrobnosti.html?raw';
import detailsNoWindow from './fixtures/eosnova-podrobnosti-bez-dostupnosti.html?raw';
import detailsBadWindow from './fixtures/eosnova-podrobnosti-necitelna.html?raw';
import stats from './fixtures/eosnova-statistiky.html?raw';
import statsUnknownIcon from './fixtures/eosnova-statistiky-neznama-ikona.html?raw';
import statsNoLegend from './fixtures/eosnova-statistiky-bez-legendy.html?raw';

const b = await openBundle('test/exams/eosnovy-harness.ts');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));
type Err = { error: string; name: string };

describe.skipIf(typeof b === 'string')('e-osnovy parsers in Chromium', () => {
  const B = b as Exclude<typeof b, string>;

  it('reads the study and period from the page’s own link to the list', async () => {
    expect(await B.parse('parsePeriodIds', empty)).toEqual({ studium: '100001', obdobi: '900' });
    expect(await B.parse<Err>('parsePeriodIds', stats.replace(/seznam_osnov\.pl\?studium=/g, 'seznam_osnov.pl?x='))).toMatchObject({ name: 'IsPageError' });
  });

  it('lists the outlines with subject, name and the state the legend gives the icon', async () => {
    expect(await B.parse<OutlineRow[]>('parseOutlineList', list)).toEqual([
      { id: '20001', subject: 'Algoritmy pro testy', subjectId: '500001', name: 'E-test', state: 'přístupná osnova' },
      { id: '20002', subject: 'Komunikace v testech', subjectId: '500002', name: 'Cvičné testy', state: 'nepřístupná osnova' },
    ]);
  });

  it('keeps no link into an outline (osnova=)', async () => {
    expect(JSON.stringify(await B.parse('parseOutlineList', list))).not.toMatch(/osnova=|provest/);
  });

  it('reads IS’s empty table as no outlines, and a page without the table as an error', async () => {
    expect(await B.parse('parseOutlineList', empty)).toEqual([]);
    expect(await B.parse<Err>('parseOutlineList', details)).toMatchObject({ name: 'IsPageError' });
  });

  it('reads the availability window, none when the page states none, and an unreadable one as an error', async () => {
    expect(await B.parse('parseOutlineWindow', details)).toEqual({ from: '2030-09-01T00:00', to: '2031-02-05T23:59' });
    expect(await B.parse('parseOutlineWindow', detailsNoWindow)).toBeNull();
    expect(await B.parse<Err>('parseOutlineWindow', detailsBadWindow)).toMatchObject({ name: 'IsPageError', error: expect.stringContaining('od září do února') });
    expect(await B.parse<Err>('parseOutlineWindow', list)).toMatchObject({ name: 'IsPageError' });
  });

  it('reads each activity: type and state through the legend (by sysid or the same glyphs), module, accesses, last access', async () => {
    expect(await B.parse<Activity[]>('parseOutlineStats', stats)).toEqual([
      { name: 'Průběžný test 1', type: 'cvičný test', test: true, state: 'ended', stateLabel: 'ukončené', module: 'Modul s průběžným testem', accesses: 2, lastAccess: '2030-11-30T19:50' },
      { name: 'Opakovací test', type: 'cvičný test', test: true, state: 'active', stateLabel: 'aktivní', module: 'Modul s opakováním', accesses: 0, lastAccess: undefined },
      // Its type icon has two glyphs, as the legend's "textový popis"; "studijní text - e-opora" shares only one of them.
      { name: 'Úvodní text', type: 'textový popis', test: false, state: 'active', stateLabel: 'aktivní', module: 'Modul s opakováním', accesses: 3, lastAccess: '2030-10-02T08:05' },
      { name: 'Závěrečný test', type: 'cvičný test', test: true, state: 'notYet', stateLabel: 'neproběhlé', module: 'Modul se závěrečným testem', accesses: 0, lastAccess: undefined },
    ]);
  });

  it('fails on an icon the legend does not explain, and on a page without a legend', async () => {
    expect(await B.parse<Err>('parseOutlineStats', statsUnknownIcon)).toMatchObject({ name: 'IsPageError', error: expect.stringContaining('Něco nového') });
    expect(await B.parse<Err>('parseOutlineStats', statsNoLegend)).toMatchObject({ name: 'IsPageError', error: expect.stringContaining('legend') });
  });

  const S = '/auth/elis/student/seznam_osnov.pl';
  const ids = 'studium=100001;obdobi=900;';
  const pages = (over: Record<string, string | 403> = {}) => ({
    [`${S}?lang=cz`]: empty,
    [`${S}?${ids}lang=cz`]: list,
    [`${S}?${ids}zobrazit=20001;lang=cz`]: details,
    [`${S}?${ids}statistiky=20001;lang=cz`]: stats,
    [`${S}?${ids}zobrazit=20002;lang=cz`]: detailsNoWindow,
    [`${S}?${ids}statistiky=20002;lang=cz`]: statsUnknownIcon,
    ...over,
  });

  it('loads the list for the period IS names, then each outline’s details and statistics, all allow-listed, never an outline', async () => {
    const r = (await B.call('loadWith', pages())) as { ok: Eosnovy; reads: string[] };
    expect(r.reads).toEqual([`${S}?lang=cz`, `${S}?${ids}lang=cz`, `${S}?${ids}zobrazit=20001;lang=cz`, `${S}?${ids}statistiky=20001;lang=cz`, `${S}?${ids}zobrazit=20002;lang=cz`, `${S}?${ids}statistiky=20002;lang=cz`]);
    for (const path of r.reads) {
      expect(() => assertSafeIsUrl(new URL(path, 'https://is.mendelu.cz'))).not.toThrow();
      expect(path).not.toMatch(/osnova=|provest/);
    }
    expect(r.ok.studium).toBe('100001');
    expect(r.ok.outlines[0].detail).toMatchObject({ ok: { window: { from: '2030-09-01T00:00', to: '2031-02-05T23:59' } } });
    // One outline's page failing stays with that outline.
    expect(r.ok.outlines[1]).toMatchObject({ name: 'Cvičné testy', detail: { error: expect.stringContaining('není v legendě') } });
  });

  it('fails the whole load on an expired session or an unreadable list', async () => {
    expect(await B.call('loadWith', pages({ [`${S}?${ids}statistiky=20002;lang=cz`]: 403 }))).toMatchObject({ name: 'SessionExpiredError' });
    expect(await B.call('loadWith', pages({ [`${S}?${ids}lang=cz`]: details }))).toMatchObject({ name: 'IsPageError' });
  });
});
