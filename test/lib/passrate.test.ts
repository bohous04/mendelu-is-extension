// Pass rates from IS's "Hodnocení úspěšnosti předmětů" (hodnoceni.pl): the parsers against synthetic
// pages, the choice of period and the summary, and the whole lookup against stubbed IS answers.
import { afterAll, describe, expect, it } from 'vitest';
import { assertSafeIsUrl } from '../../src/lib/is';
import { endsWith, lastFinished, summarize, statsUrl, type PassBlock, type Period } from '../../src/lib/passrate';
import { openBundle } from './browser';
import faculty from './fixtures/hodnoceni-fakulta.html?raw';
import period from './fixtures/hodnoceni-obdobi.html?raw';
import exam from './fixtures/hodnoceni-zkouska.html?raw';
import credit from './fixtures/hodnoceni-zapocet.html?raw';
import empty from './fixtures/hodnoceni-prazdne.html?raw';
import unknownColumn from './fixtures/hodnoceni-neznamy-sloupec.html?raw';
import syllabus from './fixtures/sylabus-hlavicka.html?raw';

const P = (id: string, label: string, start: string, end: string): Period => ({ id, label, type: label.slice(0, 2) as Period['type'], start, end });
const PERIODS = [
  P('830', 'ZS 2026/2027', '2026-09-01', '2027-02-08'),
  P('812', 'LS 2025/2026', '2026-02-09', '2026-09-01'),
  P('801', 'ZS 2025/2026', '2025-09-01', '2026-02-09'),
  P('754', 'ZS 2024/2025', '2024-09-01', '2025-02-17'),
];

describe('lastFinished', () => {
  it('takes the newest finished period of the same semester type, never the running one', () => {
    expect(lastFinished(PERIODS, 'ZS', '2026-12-18')?.id).toBe('801');
    expect(lastFinished(PERIODS, 'LS', '2026-12-18')?.id).toBe('812');
  });

  it('counts a period as finished only after its last day', () => {
    expect(lastFinished(PERIODS, 'LS', '2026-09-01')?.id).toBe(undefined);
    expect(lastFinished(PERIODS, 'LS', '2026-09-02')?.id).toBe('812');
  });

  it('finds nothing when the faculty has no finished period of that type', () => {
    expect(lastFinished(PERIODS.slice(0, 2), 'ZS', '2026-12-18')).toBeUndefined();
  });
});

const EXAM: PassBlock = {
  ending: 'zkouška',
  columns: [
    ...['A', 'B', 'C', 'D', 'E'].map((label) => ({ label, outcome: 'pass' as const })),
    { label: 'F', outcome: 'fail' },
    { label: 'zk-nedost', outcome: 'absent' },
  ],
  rows: [
    { attempt: 1, counts: [6, 7, 10, 11, 18, 160, 28] },
    { attempt: 2, counts: [1, 0, 3, 5, 21, 88, 0] },
    { attempt: 3, counts: [1, 1, 1, 2, 15, 55, 0] },
  ],
};

describe('summarize', () => {
  it('counts everyone who sat the first attempt, no-shows included, and everyone who passed on any attempt', () => {
    expect(summarize(EXAM)).toEqual({
      ending: 'zkouška',
      students: 240,
      passed: 102,
      attempts: [
        { label: 'řádný termín', took: 240, passed: 52 },
        { label: '1. opravný', took: 118, passed: 30 },
        { label: '2. opravný', took: 75, passed: 20 },
      ],
      grades: [
        { label: 'A', count: 8 },
        { label: 'B', count: 8 },
        { label: 'C', count: 14 },
        { label: 'D', count: 18 },
        { label: 'E', count: 54 },
      ],
    });
  });

  it('has no summary for a block without results', () => {
    expect(summarize({ ...EXAM, rows: [] })).toBeNull();
    expect(summarize({ ...EXAM, rows: [{ attempt: 1, counts: [0, 0, 0, 0, 0, 0, 0] }] })).toBeNull();
  });
});

describe('endsWith', () => {
  it('matches a term kind to the ending the statistics count, whatever its form', () => {
    expect(endsWith('zkouška', { ending: 'zkouška' })).toBe(true);
    expect(endsWith('zkouška (e-test)', { ending: 'zkouška' })).toBe(true);
    expect(endsWith('zápočet - průběžný', { ending: 'zápočet' })).toBe(true);
    expect(endsWith('průběžný test 1', { ending: 'zkouška' })).toBe(false);
    expect(endsWith('klasifikovaný zápočet', { ending: 'zápočet' })).toBe(false);
  });
});

describe('urls', () => {
  it('reads only allow-listed pages without a mutating parameter', () => {
    const u = new URL(statsUrl('7', '801', '500101'), 'https://is.mendelu.cz/');
    expect(() => assertSafeIsUrl(u)).not.toThrow();
    expect(u.pathname).toBe('/auth/student/hodnoceni.pl');
  });
});

const b = await openBundle('test/lib/passrate-harness.ts');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));
const bundle = b as Exclude<typeof b, string>;

describe.skipIf(typeof b === 'string')('parsers in Chromium', () => {
  const parse = <T,>(fn: string, html: string) => bundle.parse<T>(fn, html);

  it('reads the faculty and the semester from a syllabus', async () => {
    expect(await parse('parseSubjectFacts', syllabus)).toEqual({ faculty: '7', semester: 'ZS' });
  });

  it('lists the periods of a faculty with their dates', async () => {
    expect(await parse('parsePeriods', faculty)).toEqual(PERIODS);
  });

  it('maps subject codes of a period to the ids the statistics use', async () => {
    expect(await parse('parsePeriodSubjects', period)).toEqual({ 'TST-ALG': '500101', 'TST-AJ1': '500102' });
  });

  it('reads the results of an exam by attempt and grade', async () => {
    expect(await parse('parseStats', exam)).toEqual([EXAM]);
  });

  it('reads the results of a credit', async () => {
    expect(await parse('parseStats', credit)).toEqual([
      {
        ending: 'zápočet',
        columns: [
          { label: 'zap', outcome: 'pass' },
          { label: 'nezap', outcome: 'fail' },
          { label: 'zap-nedost', outcome: 'absent' },
        ],
        rows: [
          { attempt: 1, counts: [200, 50, 0] },
          { attempt: 2, counts: [14, 12, 0] },
        ],
      },
    ]);
  });

  it('keeps a block without results empty instead of failing', async () => {
    expect(await parse('parseStats', empty)).toMatchObject([{ ending: 'zkouška', rows: [] }]);
  });

  it('says the page changed when a result column is unknown, instead of guessing whether it passed', async () => {
    expect(await parse('parseStats', unknownColumn)).toMatchObject({ name: 'IsPageError' });
  });

  it('says the page changed when a page has no statistics at all', async () => {
    expect(await parse('parseStats', syllabus)).toMatchObject({ name: 'IsPageError' });
    expect(await parse('parsePeriods', syllabus)).toMatchObject({ name: 'IsPageError' });
  });
});

const CHOICES = [
  { id: '801', label: 'ZS 2025/2026' },
  { id: '754', label: 'ZS 2024/2025' },
];

describe.skipIf(typeof b === 'string')('passRate against stubbed IS', () => {
  const pages: Record<string, string> = {
    '/auth/katalog/syllabus.pl?predmet=600001;lang=cz': syllabus,
    '/auth/student/hodnoceni.pl?fakulta=7;lang=cz': faculty,
    '/auth/student/hodnoceni.pl?fakulta=7;obdobi=801;pismeno=all;lang=cz': period,
    '/auth/student/hodnoceni.pl?fakulta=7;obdobi=801;odkud=;program=0;predmet=500101;pismeno=;lang=cz': exam,
  };

  it('finds last year’s run of the subject by its code and summarizes it', async () => {
    const got = await bundle.call<unknown>('passRateWith', pages, '600001', 'TST-ALG', '2026-12-18');
    expect(got).toMatchObject({
      kind: 'ok',
      period: 'ZS 2025/2026',
      href: 'https://is.mendelu.cz/auth/student/hodnoceni.pl?fakulta=7;obdobi=801;odkud=;program=0;predmet=500101;pismeno=;lang=cz',
      rates: [{ ending: 'zkouška', students: 240, passed: 102 }],
    });
  });

  it('says so when the subject did not run in that period', async () => {
    expect(await bundle.call<unknown>('passRateWith', pages, '600001', 'TST-NEW', '2026-12-18')).toEqual({
      kind: 'none',
      why: 'IS nemá statistiku pod kódem TST-NEW (ZS 2025/2026).',
      periodId: '801',
      choices: CHOICES,
    });
  });

  it('offers the finished periods of the same semester type, newest first, and loads the one picked', async () => {
    const older = {
      ...pages,
      '/auth/student/hodnoceni.pl?fakulta=7;obdobi=754;pismeno=all;lang=cz': period,
      '/auth/student/hodnoceni.pl?fakulta=7;obdobi=754;odkud=;program=0;predmet=500101;pismeno=;lang=cz': exam,
    };
    expect(await bundle.call<unknown>('passRateWith', pages, '600001', 'TST-ALG', '2026-12-18')).toMatchObject({ periodId: '801', choices: CHOICES });
    expect(await bundle.call<unknown>('passRateWith', older, '600001', 'TST-ALG', '2026-12-18', '754')).toMatchObject({
      kind: 'ok',
      period: 'ZS 2024/2025',
      periodId: '754',
      choices: CHOICES,
    });
  });

  it('says so when the picked period is no longer offered, and still offers the others', async () => {
    expect(await bundle.call<unknown>('passRateWith', pages, '600001', 'TST-ALG', '2026-12-18', '999')).toEqual({
      kind: 'none',
      why: 'Toto období IS mezi ukončenými už nenabízí.',
      choices: CHOICES,
    });
  });

  it('reads the faculty and period pages once for all subjects of the faculty', async () => {
    const reads = (await bundle.call<string[]>('readsFor', { ...pages, '/auth/katalog/syllabus.pl?predmet=600002;lang=cz': syllabus }, [['600001', 'TST-ALG'], ['600002', 'TST-NEW']], '2026-12-18')) as string[];
    const count = (path: string) => reads.filter((r) => r === path).length;
    expect(count('/auth/student/hodnoceni.pl?fakulta=7;lang=cz')).toBe(1);
    expect(count('/auth/student/hodnoceni.pl?fakulta=7;obdobi=801;pismeno=all;lang=cz')).toBe(1);
    expect(reads.filter((r) => r.startsWith('/auth/katalog/syllabus.pl'))).toHaveLength(2);
    expect(reads).toHaveLength(5);
  });
});
