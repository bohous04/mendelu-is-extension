import { describe, expect, it } from 'vitest';
import type { Submission } from '../../src/features/subjects/parse';
import { groupSubmissions, timeLeft } from '../../src/features/subjects/submissions';

const box = (name: string, state: Submission['state'], deadline: string): Submission => ({ subjectId: '1', name, forWhom: '', deadline, state, files: 0, points: '', subject: '', topic: '', instructions: '', detailHref: null });
const names = (l: Submission[]) => l.map((s) => s.name);

describe('timeLeft', () => {
  const now = '2030-12-07T10:00';
  it.each([
    ['07.12.2030 10:00', 'končí teď', 'now'],
    ['07.12.2030 10:35', 'zbývá 35 min', 'now'],
    ['07.12.2030 23:59', 'zbývá 13 h', 'now'],
    ['08.12.2030 23:59', 'zítra', 'now'],
    ['10.12.2030 08:00', 'za 3 dny', 'later'],
    ['07.01.2031 23:59', 'za 31 dní', 'later'],
    ['07.12.2030 09:59', 'termín už minul', 'past'],
  ])('%s reads as "%s"', (deadline, text, urgency) => expect(timeLeft(deadline, now)).toEqual({ text, urgency }));

  it('never calls a future deadline overdue, minute by minute and over the change to summer time', () => {
    for (const day of ['2030-12-31', '2031-03-29', '2031-03-30']) {
      for (let m = 0; m < 24 * 60; m++) {
        const at = `${day}T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        const left = timeLeft('31.03.2031 23:59', at)!;
        expect(left.urgency, at).not.toBe('past');
      }
    }
  });

  it('lets a bare date run to the end of its day, and says nothing about a text that is no date', () => {
    expect(timeLeft('07.12.2030', now)?.text).toBe('zbývá 13 h');
    expect(timeLeft('neomezeno', now)).toBeUndefined();
  });
});

describe('groupSubmissions', () => {
  it('groups by IS’s tables: open by the nearest deadline, the others by the latest, undated last', () => {
    const g = groupSubmissions([
      box('undated', 'open', 'neomezeno'),
      box('late', 'open', '02.01.2031 23:59'),
      box('soon', 'open', '18.12.2030 23:59'),
      box('old', 'submitted', '01.10.2030 12:00'),
      box('new', 'submitted', '01.11.2030 12:00'),
      box('shut', 'closed', '01.11.2030 12:00'),
    ]);
    expect([names(g.open), names(g.submitted), names(g.closed)]).toEqual([['soon', 'late', 'undated'], ['new', 'old'], ['shut']]);
  });
});
