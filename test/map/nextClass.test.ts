import { describe, expect, it } from 'vitest';
import { nextClass, previousClass } from '../../src/features/map/nextClass';
import type { CalEvent, ExamEvent, Lesson } from '../../src/features/schedule/model';

const lesson = (date: string, start: number, roomId: string | undefined, name = 'Algoritmizace'): Lesson => ({
  kind: 'lecture',
  id: `${date}-${start}`,
  date,
  start,
  end: start + 110,
  subjectId: '1',
  code: 'ALG',
  name,
  room: roomId ? `Q${roomId}` : '',
  roomId,
  teachers: [],
});
const exam = (date: string, start: number, roomId: string): ExamEvent => ({
  kind: 'exam',
  termId: `${date}-${start}`,
  date,
  start,
  code: 'TZI',
  name: 'Teoretické základy informatiky',
  type: 'zkouška',
  room: 'Q01',
  roomId,
});

// Wednesday 16 December 2026, 12:00 Prague time.
const now = { today: '2026-12-16', min: 12 * 60 };
const pick = (events: CalEvent[]) => nextClass(events, now)?.event;

describe('nextClass', () => {
  it('picks the earliest event with a room that starts later today', () => {
    const later = lesson('2026-12-16', 15 * 60, '431');
    const soon = exam('2026-12-16', 13 * 60, '659');
    expect(pick([later, soon])).toBe(soon);
  });

  it('skips events without a room, lessons that started over 15 minutes ago and exams that started', () => {
    const longRunning = lesson('2026-12-16', 11 * 60 + 45, '431');
    const noRoom = lesson('2026-12-16', 13 * 60, undefined);
    const next = lesson('2026-12-16', 17 * 60, '432');
    expect(pick([longRunning, noRoom, next])).toBe(next);
    expect(pick([exam('2026-12-16', 12 * 60, '659')])).toBeUndefined();
  });

  it('keeps a lesson for 15 minutes after its start, marked as running', () => {
    const justStarted = lesson('2026-12-16', 11 * 60 + 46, '431');
    expect(nextClass([justStarted, lesson('2026-12-16', 13 * 60, '432')], now)).toEqual({ event: justStarted, running: true });
    const atStart = lesson('2026-12-16', 12 * 60, '431');
    expect(nextClass([atStart], now)).toEqual({ event: atStart, running: true });
    const later = lesson('2026-12-16', 12 * 60 + 1, '431');
    expect(nextClass([later], now)).toEqual({ event: later, running: false });
  });

  it('looks into tomorrow, but no further and never into the past', () => {
    const tomorrow = lesson('2026-12-17', 9 * 60, '431');
    expect(pick([lesson('2026-12-18', 9 * 60, '432'), tomorrow, lesson('2026-12-15', 18 * 60, '433')])).toBe(tomorrow);
    expect(pick([lesson('2026-12-18', 9 * 60, '432')])).toBeUndefined();
  });

  it('crosses the month and year boundary for tomorrow', () => {
    const newYear = lesson('2027-01-01', 8 * 60, '431');
    expect(nextClass([newYear], { today: '2026-12-31', min: 20 * 60 })).toEqual({ event: newYear, running: false });
  });

  it('returns nothing for no events', () => {
    expect(pick([])).toBeUndefined();
  });
});

describe('previousClass (a start for the navigation)', () => {
  const now = { today: '2026-12-16' as const, min: 12 * 60 };
  it('is the room of the latest event today that has begun, ended at most 3 hours ago', () => {
    const events = [lesson('2026-12-16', 7 * 60 + 30, '7'), lesson('2026-12-16', 9 * 60 + 15, '9'), lesson('2026-12-16', 13 * 60, '13')];
    expect(previousClass(events, now)?.roomId).toBe('9');
  });
  it('counts a running lesson, and an exam by its start', () => {
    expect(previousClass([lesson('2026-12-16', 11 * 60, '11')], now)?.roomId).toBe('11');
    expect(previousClass([exam('2026-12-16', 10 * 60, '5')], now)?.roomId).toBe('5');
  });
  it('is undefined for yesterday, for long ago and for events without a room', () => {
    expect(previousClass([lesson('2026-12-15', 11 * 60, '1')], now)).toBeUndefined();
    expect(previousClass([lesson('2026-12-16', 7 * 60, '1')], { today: '2026-12-16', min: 17 * 60 })).toBeUndefined();
    expect(previousClass([lesson('2026-12-16', 11 * 60, undefined)], now)).toBeUndefined();
  });
});
