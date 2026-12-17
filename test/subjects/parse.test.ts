import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseError, parseFixture, startParsers, stopParsers } from './browser';
import assessment from './fixtures/assessment.html?raw';
import eindexGraded from './fixtures/eindex-graded.html?raw';
import eindexPending from './fixtures/eindex-pending.html?raw';
import studium from './fixtures/studium.html?raw';
import submissions from './fixtures/submissions.html?raw';
import syllabus from './fixtures/syllabus.html?raw';
import testsEmpty from './fixtures/tests-empty.html?raw';
import tests from './fixtures/tests.html?raw';
import { completionFromCode, num, resultState } from '../../src/features/subjects/parse';

beforeAll(startParsers, 60_000);
afterAll(stopParsers);

describe('parseEindex', () => {
  it('reads enrolled subjects with no results yet', async () => {
    const e = await parseFixture('parseEindex', eindexPending);
    expect(e.period).toBe('ZS 2030/2031 - FAK');
    expect(e.study).toBe('FAK B-TEST prez [sem 1, roč 1]');
    expect(e.rows.map((r) => [r.id, r.code, r.completion, r.obligation])).toEqual([
      ['500001', 'TST-ALG', 'zk', 'povinny'],
      ['500002', 'TST-KOM', 'zap', 'povinny'],
      ['500003', 'SPT', 'zak', 'volitelny'],
    ]);
    expect(e.rows[1].name).toBe('Komunikace v testech');
    expect(e.rows.every((r) => r.result === '' && r.attempt === null && r.grade === null && r.creditsObtained === null)).toBe(true);
    expect(e.stats).toEqual({ enrolled: 13, obtained: 0, average: 0 });
  });

  it('reads graded rows: grade letter, attempt, date, credits', async () => {
    const e = await parseFixture('parseEindex', eindexGraded);
    const by = Object.fromEntries(e.rows.map((r) => [r.code, r]));
    expect(by['TST-ALG']).toMatchObject({ result: 'výborně (A)', grade: 'A', attempt: 1, resultDate: '20.01.2031', creditsObtained: 6 });
    expect(by['TST-MAT']).toMatchObject({ result: 'nedostatečně (F)', grade: 'F', attempt: 2, creditsObtained: null });
    expect(by['TST-KOM']).toMatchObject({ result: 'započteno', grade: null, obligation: 'povinne-volitelny', creditsObtained: 2 });
    expect(by['SPT']).toMatchObject({ result: 'nezapočteno', attempt: 1 });
    expect(e.stats).toEqual({ enrolled: 14, obtained: 8, average: 1 });
  });

  it('refuses a page without the subjects table', async () => {
    expect(await parseError('parseEindex', '<html><body><p>nic</p></body></html>')).toMatch(/nenalezena/);
  });
});

describe('resultState', () => {
  it.each([
    [{ result: '', grade: null }, 'pending'],
    [{ result: 'výborně (A)', grade: 'A' }, 'passed'],
    [{ result: 'dostatečně (E)', grade: 'E' }, 'passed'],
    [{ result: 'nedostatečně (F)', grade: 'F' }, 'failed'],
    [{ result: 'započteno', grade: null }, 'passed'],
    [{ result: 'nezapočteno', grade: null }, 'failed'],
    [{ result: 'omluven', grade: null }, 'other'],
  ] as const)('%o → %s', (row, state) => {
    expect(resultState(row)).toBe(state);
  });
});

describe('small helpers', () => {
  it('num reads Czech decimals', () => {
    expect(num('4,00 ')).toBe(4);
    expect(num('87,50 %')).toBe(87.5);
    expect(num('neuveden')).toBeNull();
  });
  it('completionFromCode', () => {
    expect(['zk', 'záp', 'zak', 'kz', 'xyz'].map(completionFromCode)).toEqual(['zk', 'zap', 'zak', 'kz', 'other']);
  });
});

describe('parseStudyInfo', () => {
  it('reads programme and credit totals only', async () => {
    const s = await parseFixture('parseStudyInfo', studium);
    expect(s).toEqual({ programme: 'Testovací informatika', requiredCredits: 180, enrolledTotal: 31, obtainedTotal: 0 });
  });
  it('reports a missing label as unknown, not as zero', async () => {
    const s = await parseFixture('parseStudyInfo', '<table><tr><td>Program:</td><td>X</td></tr></table>');
    expect(s).toEqual({ programme: 'X', requiredCredits: null, enrolledTotal: null, obtainedTotal: null });
  });
});

describe('parseSubmissions', () => {
  it('reads all three lists with their state', async () => {
    const s = await parseFixture('parseSubmissions', submissions);
    expect(s).toEqual([
      { subjectId: '500001', name: 'Semestrální projekt', forWhom: 'Čt 13.00-14.50 Q98 (cv.)', deadline: '10.01.2031 23:59', state: 'open', files: 0, points: '' },
      { subjectId: '500002', name: 'Esej', forWhom: 'Út 9.00-10.50 Q97 (cv., lichý)', deadline: '08.11.2030 23:59', state: 'submitted', files: 1, points: '8' },
    ]);
  });
});

describe('parseSyllabus', () => {
  it('reads credits, teachers with roles and completion requirements', async () => {
    const s = await parseFixture('parseSyllabus', syllabus);
    expect(s.credits).toBe(6);
    expect(s.completionText).toBe('zkouška');
    expect(s.type).toBe('povinný');
    expect(s.language).toBe('čeština');
    expect(s.hours.split('\n')[0]).toMatch(/^prezenční, 2\/2/);
    expect(s.guarantor).toEqual({ name: 'doc. Ing. Garant Testovací, Ph.D.', roles: [], personId: '11' });
    expect(s.teachers).toEqual([
      { name: 'Ing. Cvičící První', roles: ['cvičící', 'zkoušející'], personId: '12' },
      { name: 'doc. Přednášející Druhý', roles: ['přednášející'], personId: '13' },
      { name: 'doc. Ing. Garant Testovací, Ph.D.', roles: ['garant'], personId: '11' },
    ]);
    expect(s.requirements).toBe('Průběžný test za 30 bodů.\n\nZkouška je písemná za 70 bodů.');
    expect(s.distribution?.headers).toEqual(['Druh', 'Prezenční studium', 'Kombinované studium']);
    expect(s.distribution?.rows[0]).toEqual(['Absolvování průběžného testu (testů)', '30 %', '30 %']);
  });

  it('reads the text of the syllabus: goal, outline, workload and literature', async () => {
    const s = await parseFixture('parseSyllabus', syllabus);
    expect(s.prerequisites).toBe('ne Státní zkouška pro testy');
    expect(s.goal).toBe('Naučit se navrhovat algoritmy pro testy.\nUmět je zapsat v jazyce.');
    expect(s.content).toEqual({
      kind: 'outline',
      topics: [
        { title: 'Úvod do testování', note: '(dotace 4/0)', items: ['Co je test', 'Složitost a čas'] },
        { title: 'Datové struktury', note: '', items: [] },
      ],
    });
    expect(s.activities).toEqual({
      headers: ['Druh', 'Prezenční studium', 'Kombinované studium'],
      rows: [
        ['přednáška', '28 h', '0 h'],
        ['Celkem', '168 h', '168 h'],
      ],
    });
    expect(s.literature).toEqual([
      { group: 'Základní', items: ['TESTOVACÍ, Autor. 2030. Algoritmy (skriptum). Brno, 100 s.', 'DRUHÝ, Autor. 2029. Jazyk C. Praha, 200 s.'] },
      { group: 'Doporučená', items: ['Testy za 21 dní. 2031. Brno, 300 s.'] },
    ]);
  });

  it('keeps a content section without an outline as its text, and leaves out missing sections', async () => {
    const page = `<table><tbody>
<tr><td><b>Kód předmětu: </b></td><td>TST-X</td></tr>
<tr><td colspan="2"><b><span>Obsah předmětu: </span></b></td></tr>
<tr><td colspan="2"><i>V&nbsp;této jazykové variantě není obsah předmětu vložen.</i></td></tr>
</tbody></table>`;
    const s = await parseFixture('parseSyllabus', page);
    expect(s.content).toEqual({ kind: 'text', text: 'V této jazykové variantě není obsah předmětu vložen.' });
    expect(s.goal).toBe('');
    expect(s.prerequisites).toBe('');
    expect(s.activities).toBeNull();
    expect(s.literature).toEqual([]);
    expect(s.unreadable).toEqual([]);
  });

  it('names a text section it cannot read and still reads the rest of the syllabus', async () => {
    const page = `<table><tbody>
<tr><td><b>Kód předmětu: </b></td><td>TST-X</td></tr>
<tr><td><b>Způsob ukončení a počet kreditů: </b></td><td>zkouška (6 kreditů)</td></tr>
<tr><td colspan="2"><b><span>Obsah předmětu: </span></b></td></tr>
<tr><td colspan="2"><table><tbody><tr><td>a</td><td>neznámé rozložení</td></tr></tbody></table></td></tr>
</tbody></table>`;
    const s = await parseFixture('parseSyllabus', page);
    expect(s.credits).toBe(6);
    expect(s.content).toBeNull();
    expect(s.unreadable).toEqual(['Obsah předmětu']);
  });
});

describe('parseAssessment', () => {
  it('reads point sheets, credit sheets and empty sheets', async () => {
    const s = await parseFixture('parseAssessment', assessment);
    expect(s).toEqual([
      {
        kind: 'points',
        section: 'Archy ze cvičení - TST-ALG Cv Čt 13.00-14.50 Q98',
        name: 'Body cvičení',
        items: [
          { label: '1', value: '2' },
          { label: '2', value: '1,5' },
        ],
        total: 3.5,
      },
      { kind: 'result', section: 'Archy ze cvičení - všichni studenti', name: 'Zápočet', result: 'započteno', date: '11.12.2030' },
      { kind: 'empty', section: 'Archy ze cvičení - všichni studenti', name: 'Semestrální projekt' },
    ]);
  });
});

describe('parseTests', () => {
  it('reads e-test results', async () => {
    const t = await parseFixture('parseTests', tests);
    expect(t).toEqual([
      { name: 'Minitest 1', points: 3.5, max: 4, percent: 87.5, submitted: '20. 10. 2030 15:16' },
      { name: 'Minitest 2', points: 0, max: 4, percent: 0, submitted: '01. 12. 2030 15:13' },
    ]);
  });
  it('treats "no test written" as an empty list', async () => {
    expect(await parseFixture('parseTests', testsEmpty)).toEqual([]);
  });
});
