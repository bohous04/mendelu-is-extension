import { describe, expect, it } from 'vitest';
import { parseTermDate, parseTimetableJson, splitKind } from '../../src/features/schedule/parse';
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

describe('exam cell formats', () => {
  it('parses the term date and start time only', () => {
    expect(parseTermDate('16.12.2026 15:00 (st)')).toEqual({ date: '2026-12-16', start: 900 });
    expect(parseTermDate('6.1.2027 9:05 (st)')).toEqual({ date: '2027-01-06', start: 545 });
    expect(parseTermDate('16.12.2026')).toBeUndefined();
  });

  it('splits kind and form', () => {
    expect(splitKind('zkouška(písemná)')).toEqual({ type: 'zkouška', form: 'písemná' });
    expect(splitKind('zkouška (e-test)')).toEqual({ type: 'zkouška', form: 'e-test' });
    expect(splitKind('zápočet - průběžný')).toEqual({ type: 'zápočet - průběžný' });
  });
});
