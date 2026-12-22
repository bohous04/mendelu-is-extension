import { describe, expect, it } from 'vitest';
import {
  assessmentFacts,
  attendance,
  creditSummary,
  daysUntil,
  fmtDeadline,
  fmtTermDate,
  grantedState,
  isoDeadline,
  joinSubjects,
  prettyEvent,
  subjectStatus,
  subjectTerms,
  termKind,
  type Subject,
} from '../../src/features/subjects/data';
import type { EindexRow } from '../../src/features/subjects/parse';
import type { NotebookSubject } from '../../src/lib/notebook';
import type { Term, TermList, TermSection } from '../../src/lib/terms';

const row = (over: Partial<EindexRow> = {}): EindexRow => ({
  id: '1',
  code: 'TST-A',
  name: 'Test A',
  obligation: 'povinny',
  completionCode: 'zk',
  completion: 'zk',
  attempt: null,
  result: '',
  grade: null,
  resultDate: '',
  creditsObtained: null,
  ...over,
});
const subject = (over: Partial<EindexRow> = {}): Subject => joinSubjects([row(over)], [])[0];
type T = Term & { list: TermSection };
const term = (over: Partial<T>): T => ({
  id: '1',
  subjectId: '1',
  code: 'TST-A',
  subject: 'Test A',
  start: '2030-12-20T09:00',
  room: 'Q1',
  roomId: undefined,
  kind: 'zkouška',
  form: undefined,
  teacher: '',
  teacherId: undefined,
  taken: 1,
  capacity: 10,
  attempts: [],
  regFrom: undefined,
  regTo: undefined,
  unregTo: undefined,
  hasApp: true,
  canActNow: false,
  suitable: undefined,
  hasReason: false,
  list: 'available',
  ...over,
});
/** The parsed page: each term in its section. */
const L = (terms: T[]): TermList => ({
  registered: terms.filter((t) => t.list === 'registered'),
  available: terms.filter((t) => t.list === 'available'),
  blocked: terms.filter((t) => t.list === 'blocked'),
  studium: undefined,
  obdobi: undefined,
});
const NOW = '2030-12-15T10:00';

describe('joinSubjects', () => {
  it('keeps e-index order and adds notebook data by id', () => {
    const nb: NotebookSubject = { id: '2', code: 'B', name: 'B', events: [{ label: 'Cv', kind: 'Cvičení', occurrences: [] }], folderHref: '/f', assessmentHref: null, autoHref: null, testsHref: null };
    const out = joinSubjects([row({ id: '1' }), row({ id: '2' })], [nb]);
    expect(out.map((s) => [s.id, s.folderHref, s.events.length])).toEqual([
      ['1', null, 0],
      ['2', '/f', 1],
    ]);
  });
});

describe('subjectStatus', () => {
  it('passed result wins over any terms', () => {
    const s = subjectStatus(subject({ result: 'výborně (A)', grade: 'A', resultDate: '20.01.2031' }), L([term({ list: 'registered' })]), NOW);
    expect(s).toEqual({ kind: 'passed', result: 'výborně (A)', grade: 'A', date: '20.01.2031' });
  });
  it('a registered upcoming term comes next, even after a failed attempt', () => {
    const t = term({ list: 'registered', start: '2030-12-18T13:00' });
    const s = subjectStatus(subject({ result: 'nedostatečně (F)', grade: 'F', attempt: 1 }), L([t, term({ list: 'registered', start: '2030-12-22T13:00' })]), NOW);
    expect(s).toEqual({ kind: 'registered', term: t, more: 1, retry: true });
  });
  it('failed without a new term says so', () => {
    expect(subjectStatus(subject({ result: 'nedostatečně (F)', grade: 'F', attempt: 2 }), L([]), NOW)).toMatchObject({ kind: 'failed', attempt: 2 });
  });
  it('counts open upcoming terms and ignores past ones and other subjects', () => {
    const terms = [term({ start: '2030-12-14T09:00' }), term({ start: '2030-12-19T09:00' }), term({ start: '2030-12-17T09:00' }), term({ subjectId: '9' })];
    const s = subjectStatus(subject(), L(terms), NOW);
    expect(s).toMatchObject({ kind: 'open', count: 2, next: { start: '2030-12-17T09:00' } });
  });
  it('a credit-only subject whose credit sheet says "započteno" counts as granted', () => {
    const a = { sheets: [{ kind: 'result' as const, section: '', name: 'Zápočet', result: 'započteno', date: '11.12.2030' }], tests: null };
    expect(subjectStatus(subject({ completion: 'zap', completionCode: 'záp' }), L([]), NOW, a)).toEqual({ kind: 'granted' });
    // For an exam subject the credit is only a step, so it does not change the status.
    expect(subjectStatus(subject(), L([]), NOW, a)).toEqual({ kind: 'waiting' });
  });
  it('waits when nothing is listed (or terms are not loaded yet)', () => {
    expect(subjectStatus(subject(), L([]), NOW)).toEqual({ kind: 'waiting' });
    expect(subjectStatus(subject(), undefined, NOW)).toEqual({ kind: 'waiting' });
  });
});

describe('subjectTerms', () => {
  it('hides other dates of a test the student already has a term for, but keeps them as alternatives', () => {
    const mine = term({ list: 'registered', kind: 'průběžný test 1', start: '2030-12-22T18:00' });
    const sameTest = [16, 17, 18].map((d) => term({ kind: 'průběžný test 1', start: `2030-12-${d}T09:00` }));
    const exam = term({ kind: 'zkouška(písemná)', start: '2031-01-07T09:00' });
    const out = subjectTerms('1', L([exam, mine, ...sameTest, term({ list: 'blocked' }), term({ start: '2030-12-01T09:00' })]), NOW);
    expect(out.registered).toEqual([mine]);
    expect(out.open).toEqual([exam]);
    expect(out.alternatives.map((t) => t.start)).toEqual(['2030-12-16T09:00', '2030-12-17T09:00', '2030-12-18T09:00']);
    expect(out.closed).toHaveLength(1);
  });
  it('treats exam forms as one kind', () => {
    expect(termKind('zkouška(e-test)')).toBe('zkouška');
    expect(termKind('Zkouška (písemná)')).toBe('zkouška');
    expect(termKind('zápočet - průběžný')).toBe('zápočet - průběžný');
    const out = subjectTerms('1', L([term({ list: 'registered', kind: 'zkouška' }), term({ kind: 'zkouška(e-test)', start: '2030-12-21T09:00' })]), NOW);
    expect(out.open).toEqual([]);
    expect(out.alternatives).toHaveLength(1);
  });
});

describe('grantedState', () => {
  const zap = joinSubjects([row({ id: '7', completion: 'zap', completionCode: 'zap' })], [
    { id: '7', code: 'TST-A', name: 'Test A', events: [], folderHref: null, assessmentHref: '/a', autoHref: null, testsHref: null },
  ])[0];
  const sheet = (result: string) => ({ ok: { sheets: [{ kind: 'result' as const, section: '', name: 'Zápočet', result, date: '' }], tests: null } });
  it('is unknown while the assessments have not loaded or the subject failed to load', () => {
    expect(grantedState(zap, undefined)).toBeNull();
    expect(grantedState(zap, { '7': { error: 'IS neodpovídá' } })).toBeNull();
    expect(grantedState(zap, {})).toBeNull();
  });
  it('reads the credit sheet once it is known', () => {
    expect(grantedState(zap, { '7': sheet('započteno') })).toBe(true);
    expect(grantedState(zap, { '7': sheet('') })).toBe(false);
  });
  it('is false without waiting for subjects whose credit cannot be granted ahead of the e-index', () => {
    expect(grantedState(subject({ completion: 'zk' }), undefined)).toBe(false);
    expect(grantedState({ ...zap, result: 'započteno' }, undefined)).toBe(false);
    expect(grantedState({ ...zap, assessmentHref: null }, undefined)).toBe(false);
  });
});

describe('creditSummary', () => {
  const stats = { enrolled: 14, obtained: 0, average: null };
  it('does not count a granted credit as still to earn', () => {
    const out = creditSummary(
      [
        { subject: subject({ id: '1', name: 'A' }), credits: 6, granted: false },
        { subject: subject({ id: '2', name: 'B' }), credits: 5, granted: false },
        { subject: subject({ id: '3', name: 'K', completion: 'zap' }), credits: 2, granted: true },
        { subject: subject({ id: '4', name: 'S', completion: 'zak' }), credits: 1, granted: false },
        { subject: subject({ id: '5', name: 'Sport', completion: 'zak' }), credits: 0, granted: false },
      ],
      stats,
    );
    expect(out).toMatchObject({ granted: 2, grantedSubjects: ['K'], remaining: 12 });
    expect(out.byKind).toEqual([
      { kind: 'zk', credits: 11, subjects: 2 },
      { kind: 'zak', credits: 1, subjects: 1 },
    ]);
  });
  it('leaves passed subjects out (their credits are in "obtained")', () => {
    const out = creditSummary(
      [
        { subject: subject({ id: '1', result: 'výborně (A)', grade: 'A' }), credits: 6, granted: false },
        { subject: subject({ id: '2' }), credits: 8, granted: false },
      ],
      { enrolled: 14, obtained: 6, average: 1 },
    );
    expect(out).toMatchObject({ granted: 0, remaining: 8, byKind: [{ kind: 'zk', credits: 8, subjects: 1 }] });
  });
  it('does not count a granted subject with unknown credits as 0: granted and remaining become unknown', () => {
    const out = creditSummary(
      [
        { subject: subject({ id: '1', name: 'A' }), credits: 6, granted: false },
        { subject: subject({ id: '2', name: 'K', completion: 'zap' }), credits: null, granted: true },
      ],
      stats,
    );
    expect(out).toMatchObject({ granted: null, grantedSubjects: ['K'], remaining: null });
  });
  it('an unknown credit of a subject still to pass leaves remaining known', () => {
    const out = creditSummary(
      [
        { subject: subject({ id: '1', name: 'A' }), credits: null, granted: false },
        { subject: subject({ id: '2', name: 'K', completion: 'zap' }), credits: 2, granted: true },
      ],
      stats,
    );
    expect(out).toMatchObject({ granted: 2, remaining: 12, byKind: [] });
  });
  it('while a credit could be granted but it is not known yet, granted and remaining are unknown', () => {
    const out = creditSummary(
      [
        { subject: subject({ id: '1', name: 'A' }), credits: 6, granted: false },
        { subject: subject({ id: '2', name: 'K', completion: 'zap' }), credits: 2, granted: null },
      ],
      stats,
    );
    expect(out).toMatchObject({ granted: null, remaining: null, byKind: [] });
  });
  it('remaining is unknown without e-index totals', () => {
    expect(creditSummary([], { enrolled: null, obtained: 0, average: null }).remaining).toBeNull();
  });
});

describe('attendance', () => {
  it('summarises only events where the teacher records attendance', () => {
    const s = attendance({
      events: [
        { label: 'Př', kind: 'Přednáška', occurrences: [{ date: '2030-10-01', status: 'none' }] },
        {
          label: 'Cv',
          kind: 'Cvičení',
          occurrences: [
            { date: '2030-10-09', status: 'absent' },
            { date: '2030-10-02', status: 'present' },
            { date: '2030-10-16', status: 'late' },
            { date: '2030-10-23', status: 'excused' },
            { date: '2030-10-30', status: 'none' },
          ],
        },
      ],
    })!;
    expect(s).toMatchObject({ attended: 2, absent: 1, excused: 1, recorded: 4, total: 5 });
    expect(s.dots.map((d) => d.date)).toEqual(['2030-10-02', '2030-10-09', '2030-10-16', '2030-10-23', '2030-10-30']);
  });
  it('is null when nothing was ever recorded', () => {
    expect(attendance({ events: [{ label: 'Př', kind: 'Přednáška', occurrences: [{ date: '2030-10-01', status: 'none' }] }] })).toBeNull();
  });
});

describe('assessmentFacts', () => {
  it('lists point totals, credit results and summed e-tests', () => {
    expect(
      assessmentFacts({
        sheets: [
          { kind: 'points', section: 's', name: 'Body', items: [], total: 3.5 },
          { kind: 'result', section: 's', name: 'Zápočet', result: 'započteno', date: '' },
          { kind: 'empty', section: 's', name: 'Projekt' },
        ],
        tests: [
          { name: 'a', points: 4, max: 4, percent: 100, submitted: '' },
          { name: 'b', points: 0, max: 4, percent: 0, submitted: '' },
        ],
      }),
    ).toEqual([
      { label: 'Body', value: '3,5 b.' },
      { label: 'Zápočet', value: 'započteno' },
      { label: 'Testy (2)', value: '4 z 8 b.' },
    ]);
  });
  it('is empty when nothing is recorded', () => {
    expect(assessmentFacts({ sheets: [{ kind: 'empty', section: '', name: 'x' }], tests: [] })).toEqual([]);
  });
});

describe('formatting', () => {
  it('isoDeadline keeps a missing time missing', () => {
    expect(isoDeadline('08.11.2030 23:59')).toBe('2030-11-08T23:59');
    expect(isoDeadline('8.1.2031')).toBe('2031-01-08');
    expect(isoDeadline('18. 12. 2026 23:59')).toBe('2026-12-18T23:59');
  });
  it('fmtTermDate', () => expect(fmtTermDate('2030-12-18T09:00')).toBe('st 18. 12. 9:00'));
  it('fmtDeadline reads IS deadlines like term dates, with or without a time', () => {
    expect(fmtDeadline('08.11.2030 23:59')).toBe('pá 8. 11. 23:59');
    expect(fmtDeadline('8.1.2031')).toBe('st 8. 1.');
    expect(fmtDeadline('neuvedeno')).toBe('neuvedeno');
  });
  it('daysUntil counts calendar days', () => {
    expect(daysUntil('2030-12-15T23:00', NOW)).toBe(0);
    expect(daysUntil('2030-12-16T08:00', NOW)).toBe(1);
    expect(daysUntil('2031-01-05T08:00', NOW)).toBe(21);
  });
  it.each([
    ['Cv Čt 13.00-14.50 Q07 Každý týden', 'Cvičení · čt 13:00–14:50 · Q07 · každý týden'],
    ['Cv Po 13.00-14.50 Q08 L', 'Cvičení · po 13:00–14:50 · Q08 · lichý týden'],
    ['Cv Út 12.00-13.50 Mimo areál CSA (TAK) Každý týden', 'Cvičení · út 12:00–13:50 · Mimo areál CSA (TAK) · každý týden'],
  ])('prettyEvent(%s)', (label, out) => expect(prettyEvent(label)).toBe(out));
});
