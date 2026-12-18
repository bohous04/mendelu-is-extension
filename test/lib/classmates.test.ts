// Which of the student's seminar groups a timetable lesson is (src/lib/classmates.ts).
import { describe, expect, it } from 'vitest';
import { groupForLesson } from '../../src/lib/classmates';

const g = (label: string) => ({ label, href: `/auth/student/spoluzaci.pl?predmet=1;skupina=${label.length}` });

describe('groupForLesson', () => {
  // 2026-12-14 is a Monday, 2026-12-17 a Thursday.
  it("finds the group by the lesson's weekday and start", () => {
    const groups = [g('Cv Po 15.00-16.50 Q05'), g('Cv Čt 13.00-14.50 Q07')];
    expect(groupForLesson(groups, { date: '2026-12-17', start: 13 * 60, room: 'Q07' })).toBe(groups[1]);
    expect(groupForLesson(groups, { date: '2026-12-14', start: 15 * 60, room: 'Q05' })).toBe(groups[0]);
  });

  it('lets the room decide between two groups at the same time', () => {
    const groups = [g('Cv Po 9.00-10.50 Q01'), g('Cv Po 9.00-10.50 Q02')];
    expect(groupForLesson(groups, { date: '2026-12-14', start: 9 * 60, room: 'Q02' })).toBe(groups[1]);
  });

  it('finds none rather than guessing when nothing or several match', () => {
    expect(groupForLesson([g('Cv Po 15.00-16.50 Q05')], { date: '2026-12-15', start: 15 * 60, room: 'Q05' })).toBeUndefined();
    const twins = [g('Cv Po 9.00-10.50 Q01'), g('Cv Po 9.00-10.50 Q01 L')];
    expect(groupForLesson(twins, { date: '2026-12-14', start: 9 * 60, room: 'Q01' })).toBeUndefined();
    expect(groupForLesson([g('nějaký jiný popis')], { date: '2026-12-14', start: 9 * 60, room: 'Q01' })).toBeUndefined();
  });
});
