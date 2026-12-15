import { describe, expect, it } from 'vitest';
import { addMinutes, buildIcs } from '../../src/features/exams/ics';
import type { Term } from '../../src/lib/terms';

const term: Term = {
  id: '1002',
  subjectId: undefined,
  code: 'XYZ-BBB',
  subject: 'Testovací předmět B',
  start: '2031-01-05T09:30',
  room: 'Místnost 2 (XX)',
  roomId: undefined,
  kind: 'zkouška',
  form: 'písemná',
  teacher: 'P. Svobodová',
  teacherId: undefined,
  taken: 12,
  capacity: 25,
  attempts: ['řádný'],
  regFrom: undefined,
  regTo: undefined,
  unregTo: undefined,
  hasApp: true,
  canActNow: true,
  suitable: undefined,
  hasReason: false,
};

describe('addMinutes', () => {
  it('rolls over days and months', () => expect(addMinutes('2030-12-31T23:30', 45)).toBe('2031-01-01T00:15'));
});

describe('buildIcs', () => {
  const stamp = new Date(Date.UTC(2030, 11, 15, 20, 0, 0));

  it('writes the end only when IS states the duration', () => {
    const withEnd = buildIcs([term], { '1002': { durationMin: 90, teacher: 'Ing. Petra Svobodová, Ph.D.', note: 'Kalkulačka; tužka' } }, stamp);
    expect(withEnd).toContain('DTSTART:20310105T093000\r\n');
    expect(withEnd).toContain('DTEND:20310105T110000\r\n');
    expect(withEnd).toContain('UID:termin-1002@is.mendelu.cz\r\n');
    expect(withEnd).toContain('DTSTAMP:20301215T200000Z\r\n');
    expect(withEnd).toContain('LOCATION:Místnost 2 (XX)\r\n');
    // Unfold continuation lines before looking at the text.
    expect(withEnd.replace(/\r\n /g, '')).toContain('Poznámka: Kalkulačka\\; tužka');

    const noEnd = buildIcs([term], { '1002': null }, stamp);
    expect(noEnd).not.toContain('DTEND');
    expect(noEnd).toContain('Vypsal: P. Svobodová');
  });

  it('folds long lines to at most 75 octets', () => {
    const ics = buildIcs([{ ...term, subject: 'Velmi dlouhý název předmětu, který se nevejde na jeden řádek kalendáře' }], {}, stamp);
    for (const line of ics.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(ics.split('\r\n').some((l) => l.startsWith(' '))).toBe(true);
  });
});
