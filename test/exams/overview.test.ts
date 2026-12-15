import { describe, expect, it } from 'vitest';
import { attemptsLabel, groupBySubject, shortCode, summarize } from '../../src/features/exams/overview';
import type { Term, TermList } from '../../src/lib/terms';

const now = new Date(2030, 11, 15, 21, 0); // 15. 12. 2030 21:00 local

const term = (over: Partial<Term>): Term => ({
  id: '1',
  subjectId: undefined,
  code: 'EBC-AAA',
  subject: 'Předmět A',
  start: '2030-12-20T09:00',
  room: 'Q01',
  roomId: undefined,
  kind: 'zkouška',
  form: undefined,
  teacher: 'X. Učitel',
  teacherId: undefined,
  taken: 1,
  capacity: 10,
  attempts: ['řádný'],
  regFrom: undefined,
  regTo: '2030-12-19T12:00',
  unregTo: undefined,
  hasApp: true,
  canActNow: true,
  suitable: true,
  hasReason: false,
  ...over,
});

describe('summarize', () => {
  const list: TermList = {
    registered: [term({ id: 'r1', start: '2030-12-14T09:00' }), term({ id: 'r2', start: '2030-12-17T09:00' })],
    available: [
      term({ id: 'a1' }),
      term({ id: 'a2', regTo: '2030-12-16T08:00' }), // closes in 11 h
      term({ id: 'a3', taken: 10 }), // full
      term({ id: 'a4', suitable: false }),
      term({ id: 'a5', regFrom: '2030-12-17T08:00' }), // not open yet
      term({ id: 'a6', regTo: '2030-12-15T12:00' }), // closed
    ],
    blocked: [term({ id: 'b1' }), term({ id: 'b2' })],
    studium: undefined,
    obdobi: undefined,
  };

  it('counts what the student can act on now', () => {
    const s = summarize(list, now);
    expect(s).toMatchObject({ registered: 2, openNow: 2, closingSoon: 1, notOpen: 4, blocked: 2 });
    expect(s.next?.id).toBe('r2');
  });

  it('has no next term when all are past', () => {
    expect(summarize({ ...list, registered: [list.registered[0]] }, now).next).toBeUndefined();
  });
});

describe('groupBySubject', () => {
  it('keeps the order of first appearance and falls back to the name when IS gives no code', () => {
    const groups = groupBySubject([
      term({ id: '1', code: 'EBC-BBB' }),
      term({ id: '2', code: 'EBC-AAA' }),
      term({ id: '3', code: 'EBC-BBB' }),
      term({ id: '4', code: '', subject: 'Bez kódu' }),
    ]);
    expect(groups.map((g) => [g.key, g.terms.map((t) => t.id)])).toEqual([
      ['EBC-BBB', ['1', '3']],
      ['EBC-AAA', ['2']],
      ['Bez kódu', ['4']],
    ]);
  });
});

describe('labels', () => {
  it('shortCode drops the faculty prefix only', () => {
    expect(shortCode('EBC-ALG')).toBe('ALG');
    expect(shortCode('ALG')).toBe('ALG');
    expect(shortCode('')).toBe('');
  });
  it('attemptsLabel abbreviates only lists', () => {
    expect(attemptsLabel(['1. opravný'])).toBe('1. opravný');
    expect(attemptsLabel(['řádný', '1. opravný', '2. opravný'])).toBe('řádný, 1. opr., 2. opr.');
    expect(attemptsLabel([])).toBe('');
  });
});
