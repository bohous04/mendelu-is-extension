import { describe, expect, it } from 'vitest';
import { parseTimetableJson } from '../../src/features/schedule/parse';
import { examEvents } from '../../src/features/schedule/data';
import type { Term } from '../../src/lib/terms';
import rozvrh from './fixtures/rozvrh.json';

describe('parseTimetableJson', () => {
  it('turns IS dated lessons into calendar lessons', () => {
    const lessons = parseTimetableJson(rozvrh);
    expect(lessons).toHaveLength(3);
    expect(lessons[0]).toEqual({
      kind: 'lecture',
      id: '1000001',
      date: '2026-12-14',
      start: 660,
      end: 770,
      subjectId: '900001',
      code: 'EBC-TST',
      name: 'Testovací předmět',
      room: 'Q01',
      roomId: '501',
      campus: undefined,
      teachers: [{ name: 'Ing. Jan Novák, Ph.D.', short: 'J. Novák', id: '700001' }],
      studyId: '123456',
      periodId: '999',
    });
    expect(lessons[1].kind).toBe('seminar');
  });

  it('names the campus only for lessons away from the home campus', () => {
    const [, home, away] = parseTimetableJson(rozvrh);
    expect(home.campus).toBeUndefined();
    expect(away.campus).toBe('Brno - Jana Babáka');
    expect(away.teachers.map((t) => t.name)).toEqual(['Mgr. Petr Svoboda', 'K. Dvořák']);
  });

  it('rejects an unexpected shape instead of returning an empty week', () => {
    expect(() => parseTimetableJson({})).toThrow(/blockLessons/);
    expect(() => parseTimetableJson({ blockLessons: [{ id: '1', date: '2026-12-14' }] })).toThrow(/nečitelná/);
  });
});

const term = (over: Partial<Term>): Term => ({
  id: '800001',
  subjectId: '900001',
  code: 'EBC-TST',
  subject: 'Testovací předmět',
  start: '2026-12-16T15:00',
  room: 'Učebna X1 (ČP)',
  roomId: '501',
  kind: 'zápočet - průběžný',
  form: undefined,
  teacher: 'J. Novák',
  teacherId: '700001',
  taken: 75,
  capacity: 75,
  attempts: ['řádný'],
  regFrom: undefined,
  regTo: '2026-12-15T12:00',
  unregTo: '2026-12-15T12:00',
  hasApp: false,
  canActNow: false,
  suitable: undefined,
  hasReason: false,
  ...over,
});

describe('examEvents', () => {
  it('puts only registered terms into the calendar, at their start', () => {
    const list = { registered: [term({})], available: [term({ id: '2' })], blocked: [term({ id: '3' })], studium: undefined, obdobi: undefined };
    expect(examEvents(list)).toEqual([
      {
        kind: 'exam',
        termId: '800001',
        date: '2026-12-16',
        start: 15 * 60,
        subjectId: '900001',
        code: 'EBC-TST',
        name: 'Testovací předmět',
        type: 'zápočet - průběžný',
        form: undefined,
        room: 'Učebna X1 (ČP)',
        roomId: '501',
        teacher: { name: 'J. Novák', id: '700001' },
        occupancy: '75/75',
        deregisterBy: '2026-12-15T12:00',
        peopleHref: '/auth/student/terminy_info.pl?termin=800001;lang=cz;spoluzaci=1',
        others: 74,
      },
    ]);
  });

  it('leaves out what IS does not state', () => {
    const [e] = examEvents({ registered: [term({ start: '2027-01-06T09:05', teacher: '', teacherId: undefined, taken: undefined, capacity: undefined, unregTo: undefined })], available: [], blocked: [], studium: undefined, obdobi: undefined });
    expect(e).toMatchObject({ date: '2027-01-06', start: 9 * 60 + 5, teacher: undefined, occupancy: undefined, deregisterBy: undefined });
  });
});
