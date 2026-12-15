import { describe, expect, it } from 'vitest';
import { layoutDay, visibleHours } from '../../src/features/schedule/layout';
import type { CalEvent, ExamTerm, Lesson } from '../../src/features/schedule/model';

const lesson = (id: string, start: number, end: number): Lesson => ({
  kind: 'lecture', id, date: '2026-12-15', start, end, subjectId: id, code: id, name: id, room: '', teachers: [],
});
const exam = (start: number): ExamTerm => ({ kind: 'exam', date: '2026-12-15', start, code: 'X', name: 'X', type: 'zkouška', room: '' });
const cols = (evs: CalEvent[]) => Object.fromEntries(layoutDay(evs).map((p) => [p.ev.kind === 'exam' ? 'exam' : p.ev.id, [p.col, p.cols]]));

describe('layoutDay', () => {
  it('keeps back-to-back lessons full width', () => {
    expect(cols([lesson('a', 540, 650), lesson('b', 660, 770)])).toEqual({ a: [0, 1], b: [0, 1] });
  });

  it('splits overlapping lessons into lanes', () => {
    expect(cols([lesson('a', 660, 770), lesson('b', 720, 830), lesson('c', 900, 1010)])).toEqual({ a: [0, 2], b: [1, 2], c: [0, 1] });
  });

  it('reuses a free lane inside one overlap cluster', () => {
    expect(cols([lesson('a', 600, 900), lesson('b', 600, 660), lesson('c', 700, 760)])).toEqual({ a: [0, 2], b: [1, 2], c: [1, 2] });
  });

  it('gives an exam (start only) room beside an overlapping lesson', () => {
    expect(cols([lesson('a', 900, 1010), exam(900)])).toEqual({ a: [0, 2], exam: [1, 2] });
  });
});

describe('visibleHours', () => {
  it('covers the lessons with whole hours and no empty rows', () => {
    expect(visibleHours([lesson('a', 540, 650), lesson('b', 1020, 1130)])).toEqual({ from: 9, to: 19 });
  });

  it('keeps a minimum span for a nearly empty week', () => {
    expect(visibleHours([lesson('a', 600, 650)])).toEqual({ from: 7, to: 13 });
  });
});
