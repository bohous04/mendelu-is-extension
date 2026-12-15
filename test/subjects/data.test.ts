import { describe, expect, it } from 'vitest';
import { assessmentFacts, attendance, daysUntil, fmtTermDate, isoDeadline, joinSubjects, prettyEvent, subjectStatus, type Subject } from '../../src/features/subjects/data';
import type { EindexRow, NotebookSubject, Term } from '../../src/features/subjects/parse';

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
const term = (over: Partial<Term>): Term => ({
  subjectId: '1',
  code: 'TST-A',
  start: '2030-12-20T09:00',
  room: 'Q1',
  kind: 'zkouška',
  occupancy: '1/10',
  termTypes: [],
  registerUntil: '',
  unregisterUntil: '',
  infoHref: null,
  list: 'open',
  ...over,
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
    const s = subjectStatus(subject({ result: 'výborně (A)', grade: 'A', resultDate: '20.01.2031' }), [term({ list: 'registered' })], NOW);
    expect(s).toEqual({ kind: 'passed', result: 'výborně (A)', grade: 'A', date: '20.01.2031' });
  });
  it('a registered upcoming term comes next, even after a failed attempt', () => {
    const t = term({ list: 'registered', start: '2030-12-18T13:00' });
    const s = subjectStatus(subject({ result: 'nedostatečně (F)', grade: 'F', attempt: 1 }), [t, term({ list: 'registered', start: '2030-12-22T13:00' })], NOW);
    expect(s).toEqual({ kind: 'registered', term: t, more: 1, retry: true });
  });
  it('failed without a new term says so', () => {
    expect(subjectStatus(subject({ result: 'nedostatečně (F)', grade: 'F', attempt: 2 }), [], NOW)).toMatchObject({ kind: 'failed', attempt: 2 });
  });
  it('counts open upcoming terms and ignores past ones and other subjects', () => {
    const terms = [term({ start: '2030-12-14T09:00' }), term({ start: '2030-12-19T09:00' }), term({ start: '2030-12-17T09:00' }), term({ subjectId: '9' })];
    const s = subjectStatus(subject(), terms, NOW);
    expect(s).toMatchObject({ kind: 'open', count: 2, next: { start: '2030-12-17T09:00' } });
  });
  it('a credit-only subject whose credit sheet says "započteno" counts as granted', () => {
    const a = { sheets: [{ kind: 'result' as const, section: '', name: 'Zápočet', result: 'započteno', date: '11.12.2030' }], tests: null };
    expect(subjectStatus(subject({ completion: 'zap', completionCode: 'záp' }), [], NOW, a)).toEqual({ kind: 'granted' });
    // For an exam subject the credit is only a step, so it does not change the status.
    expect(subjectStatus(subject(), [], NOW, a)).toEqual({ kind: 'waiting' });
  });
  it('waits when nothing is listed (or terms are not loaded yet)', () => {
    expect(subjectStatus(subject(), [], NOW)).toEqual({ kind: 'waiting' });
    expect(subjectStatus(subject(), undefined, NOW)).toEqual({ kind: 'waiting' });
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
  });
  it('fmtTermDate', () => expect(fmtTermDate('2030-12-18T09:00')).toBe('st 18. 12. 9:00'));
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
