import { describe, expect, it } from 'vitest';
import { dayWeight, laneCount, layoutDay, roomBelow, visibleHours } from '../../src/features/schedule/layout';
import type { CalEvent, ExamEvent, Lesson } from '../../src/features/schedule/model';

const lesson = (id: string, start: number, end: number): Lesson => ({
  kind: 'lecture', id, date: '2026-12-15', start, end, subjectId: id, code: id, name: id, room: '', teachers: [],
});
const exam = (start: number): ExamEvent => ({ kind: 'exam', termId: 't1', date: '2026-12-15', start, code: 'X', name: 'X', type: 'zkouška', room: '' });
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

describe('laneCount and dayWeight', () => {
  it('widens days with side-by-side events and narrows free days', () => {
    expect(laneCount(layoutDay([]))).toBe(0);
    expect(laneCount(layoutDay([lesson('a', 540, 650), lesson('b', 660, 770)]))).toBe(1);
    expect(laneCount(layoutDay([lesson('a', 660, 770), lesson('b', 720, 830)]))).toBe(2);
    expect(dayWeight(0)).toBeLessThan(dayWeight(1));
    expect(dayWeight(2)).toBeGreaterThan(dayWeight(1));
    expect(dayWeight(9)).toBe(2.4);
  });
});

describe('roomBelow', () => {
  it('stops an exam card at the next event in its band', () => {
    const placed = layoutDay([exam(900), lesson('b', 1020, 1130)]);
    const p = placed.find((q) => q.ev.kind === 'exam')!;
    expect(roomBelow(placed, p, 1140)).toBe(120);
  });

  it('ignores events in another lane', () => {
    const placed = layoutDay([lesson('a', 900, 1010), exam(900)]);
    const p = placed.find((q) => q.ev.kind === 'exam')!;
    expect(roomBelow(placed, p, 1140)).toBe(240);
  });

  it('runs to the end of the day when nothing follows', () => {
    const placed = layoutDay([exam(1060)]);
    expect(roomBelow(placed, placed[0], 1140)).toBe(80);
  });
});

describe('visibleHours', () => {
  it('covers the lessons with whole hours and no empty rows', () => {
    expect(visibleHours([lesson('a', 540, 650), lesson('b', 1020, 1130)])).toEqual({ from: 9, to: 19 });
  });

  it('adds half an hour below a late exam so its text fits', () => {
    expect(visibleHours([lesson('a', 540, 650), lesson('b', 1020, 1130), exam(1060)])).toEqual({ from: 9, to: 19.5 });
    expect(visibleHours([lesson('a', 540, 650), lesson('b', 1020, 1130), exam(900)])).toEqual({ from: 9, to: 19 });
  });

  it('keeps a minimum span for a nearly empty week', () => {
    expect(visibleHours([lesson('a', 600, 650)])).toEqual({ from: 7, to: 13 });
  });
});
