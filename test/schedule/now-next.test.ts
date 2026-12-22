// What Rozvrh leads with: the running lesson and what comes after it.
import { describe, expect, it } from 'vitest';
import type { CalEvent, ExamEvent, Lesson } from '../../src/features/schedule/model';
import { nowAndNext } from '../../src/features/schedule/NextUp';

const lesson = (id: string, date: string, start: number, end: number): Lesson => ({ kind: 'lecture', id, date, start, end, subjectId: 's', code: 'X', name: id, room: 'Q03', teachers: [] });
const exam: ExamEvent = { kind: 'exam', termId: 'e', date: '2026-12-08', start: 600, code: 'X', name: 'exam', type: 'zkouška', room: 'Q01' };
const names = (events: CalEvent[], min: number) => {
  const { current, next } = nowAndNext(events, { today: '2026-12-08', min });
  return [current?.name, next?.name];
};

describe('nowAndNext', () => {
  const day = [lesson('late', '2026-12-08', 660, 770), lesson('early', '2026-12-08', 540, 650), lesson('tomorrow', '2026-12-09', 420, 530)];

  it('finds the running lesson and the soonest one after it', () => expect(names(day, 615)).toEqual(['early', 'late']));
  it('has nothing running in a break, and a lesson is over at its end', () => expect(names(day, 650)).toEqual([undefined, 'late']));
  it('goes on to the next day', () => expect(names(day, 700)).toEqual(['late', 'tomorrow']));
  it('never calls an exam running: its end is not known', () => expect(names([exam], 615)).toEqual([undefined, undefined]));
});
