import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseError, parseFixture, startParsers, stopParsers } from './browser';
import assessment from './fixtures/assessment.html?raw';
import eindexGraded from './fixtures/eindex-graded.html?raw';
import eindexPending from './fixtures/eindex-pending.html?raw';
import folder from './fixtures/folder.html?raw';
import notebook from './fixtures/notebook.html?raw';
import studium from './fixtures/studium.html?raw';
import submissions from './fixtures/submissions.html?raw';
import syllabus from './fixtures/syllabus.html?raw';
import terms from './fixtures/terms.html?raw';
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

describe('parseNotebook', () => {
  it('groups timetable events and attendance per subject', async () => {
    const n = await parseFixture('parseNotebook', notebook);
    expect(n.map((s) => s.code)).toEqual(['TST-ALG', 'TST-KOM', 'SPT']);
    const [alg, kom, spt] = n;
    expect(alg).toMatchObject({
      id: '500001',
      name: 'Algoritmy pro testy',
      folderHref: '/auth/dok_server/slozka.pl?ds=1;id=700001;lang=cz',
      assessmentHref: '/auth/student/list.pl?studium=100001;obdobi=900;predmet=500001;prubezne=1;lang=cz',
      testsHref: '/auth/student/list.pl?studium=100001;obdobi=900;predmet=500001;test=1;lang=cz',
      autoHref: null,
    });
    expect(alg.events.map((e) => [e.kind, e.label])).toEqual([
      ['Přednáška', 'Př St 11.00-12.50 Q99 Každý týden'],
      ['Cvičení', 'Cv Čt 13.00-14.50 Q98 Každý týden'],
    ]);
    expect(alg.events[1].occurrences).toEqual([
      { date: '2030-10-03', status: 'present' },
      { date: '2030-10-10', status: 'absent' },
      { date: '2030-10-17', status: 'excused' },
      { date: '2030-10-24', status: 'none' },
    ]);
    // Cells without an occurrence id (odd/even weeks) are not occurrences.
    expect(kom.events[0].occurrences.map((o) => o.status)).toEqual(['present', 'late']);
    expect(kom.assessmentHref).toBeNull();
    // A subject without timetable events (e.g. a credit-only sport) and without a folder.
    expect(spt).toMatchObject({ events: [], folderHref: null });
  });

  it('never keeps the mutating e-mail toggle link', async () => {
    const n = await parseFixture('parseNotebook', notebook);
    expect(JSON.stringify(n)).not.toMatch(/email_on/);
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

describe('parseFolder', () => {
  it('reads files, download links and page count', async () => {
    const f = await parseFixture('parseFolder', folder);
    expect(f.pages).toBe(2);
    expect(f.files).toEqual([
      {
        name: 'Přednáška 1 -- Úvod',
        comment: 'slajdy',
        author: 'P. Druhý',
        date: '21.09.2030',
        modified: '22.09.2030',
        href: '/auth/dok_server/slozka.pl?download=800001;id=700001;z=1;lang=cz',
        type: 'PDF',
      },
      {
        name: 'Zadání projektu',
        comment: '',
        author: 'C. První',
        date: '05.10.2030',
        modified: '05.10.2030',
        href: '/auth/dok_server/slozka.pl?download=800002;id=700001;z=1;lang=cz',
        type: 'DOCX',
      },
    ]);
  });
});

describe('parseTerms', () => {
  it('reads registered and open terms and skips the empty table', async () => {
    const t = await parseFixture('parseTerms', terms);
    expect(t).toEqual([
      {
        subjectId: '500001',
        code: 'TST-ALG',
        start: '2031-01-21T09:00',
        room: 'Q99 (ČP)',
        kind: 'zkouška (písemná)',
        occupancy: '40/60',
        termTypes: ['termin-radny'],
        registerUntil: '20.01.2031 12:00',
        unregisterUntil: '20.01.2031 12:00',
        infoHref: '/auth/student/terminy_info.pl?termin=600001;studium=100001;obdobi=900;lang=cz',
        list: 'registered',
      },
      {
        subjectId: '500001',
        code: 'TST-ALG',
        start: '2031-01-28T13:00',
        room: 'Q98 (ČP)',
        kind: 'zkouška',
        occupancy: '10/60',
        termTypes: ['termin-radny', 'termin-opravny-1'],
        registerUntil: '27.01.2031 12:00',
        unregisterUntil: '27.01.2031 12:00',
        infoHref: '/auth/student/terminy_info.pl?termin=600002;studium=100001;obdobi=900;lang=cz',
        list: 'open',
      },
    ]);
  });

  it('never keeps register/unregister links', async () => {
    const t = await parseFixture('parseTerms', terms);
    expect(JSON.stringify(t)).not.toMatch(/prihlasit_ihned|odhlasit_ihned|terminy_prihlaseni/);
  });
});
