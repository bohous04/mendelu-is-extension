// The registered terms listed under the timetable: every exam still ahead, soonest first.
import { describe, expect, it } from 'vitest';
import type { CalEvent, ExamEvent, Lesson } from '../../src/features/schedule/model';
import { dayContents, upcomingExams } from '../../src/features/schedule/labels';

const exam = (termId: string, date: string, start: number): ExamEvent => ({ kind: 'exam', termId, date, start, code: 'X', name: 'Předmět', type: 'zkouška', room: 'Q01' });
const lesson: Lesson = { kind: 'lecture', id: '1', date: '2026-12-17', start: 540, end: 650, subjectId: 's', code: 'X', name: 'Komunikace', room: 'Q03', teachers: [] };

describe('upcoming exams', () => {
  it('keeps exams still ahead, soonest first, and no lessons', () => {
    const events: CalEvent[] = [exam('b', '2027-01-12', 540), lesson, exam('a', '2026-12-21', 900), exam('c', '2026-12-21', 600)];
    expect(upcomingExams(events, { today: '2026-12-17', min: 600 }).map((e) => e.termId)).toEqual(['c', 'a', 'b']);
  });

  it('drops an exam once it has started, also later the same day', () => {
    const events = [exam('past', '2026-12-10', 540), exam('started', '2026-12-17', 600), exam('later', '2026-12-17', 840)];
    expect(upcomingExams(events, { today: '2026-12-17', min: 600 }).map((e) => e.termId)).toEqual(['later']);
  });

  it('keeps weekend exams and orders across the year boundary', () => {
    const events = [exam('jan', '2027-01-02', 480), exam('sat', '2026-12-19', 540), exam('soon', '2026-12-17', 601)];
    expect(upcomingExams(events, { today: '2026-12-17', min: 600 }).map((e) => e.termId)).toEqual(['soon', 'sat', 'jan']);
  });
});

describe('week strip day label', () => {
  it('counts events and exams in Czech plural forms', () => {
    expect(dayContents(0, 0)).toBe('volno');
    expect(dayContents(1, 0)).toBe('1 událost');
    expect(dayContents(3, 1)).toBe('3 události, z toho 1 termín zkoušky');
    expect(dayContents(5, 2)).toBe('5 událostí, z toho 2 termíny zkoušek');
    expect(dayContents(7, 5)).toBe('7 událostí, z toho 5 termínů zkoušek');
  });
});
