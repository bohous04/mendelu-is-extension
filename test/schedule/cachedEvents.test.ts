// The map's "next class" reads the schedule only from what the Rozvrh and Zkoušky tabs stored.
import { beforeEach, describe, expect, it } from 'vitest';
import { cachedEvents, lessonsKey } from '../../src/features/schedule/data';
import { lessonYear, mondayOf } from '../../src/features/schedule/time';
import { termsKey } from '../../src/lib/terms';

let store: Record<string, unknown>;
let fetched = false;
(globalThis as any).chrome = { storage: { local: { get: async (k: string) => ({ [k]: store[k] }) } } };
(globalThis as any).fetch = async () => {
  fetched = true;
  throw new Error('no fetch expected');
};

const UID = '111111';
const today = '2026-12-16';
const year = lessonYear(mondayOf(today)).from;
const lesson = (date: string, roomId: string) => ({ kind: 'lecture', id: date, date, start: 600, end: 710, subjectId: '1', code: 'ALG', name: 'Algoritmizace', room: 'Q02', roomId, teachers: [] });
const terms = {
  studium: '1',
  obdobi: '2',
  available: [],
  blocked: [],
  registered: [{ id: '9', start: '2026-12-17T17:40', code: 'TZI', subject: 'Teoretické základy informatiky', kind: 'zkouška', room: 'Q01', roomId: '659', attempts: [] }],
};
const entry = (data: unknown) => ({ data, fetchedAt: 1 });

beforeEach(() => {
  fetched = false;
  store = {
    [lessonsKey(UID, year)]: entry([lesson('2026-12-15', '1'), lesson(today, '431'), lesson('2026-12-18', '2')]),
    [termsKey(UID)]: entry(terms),
  };
});

describe('cachedEvents', () => {
  it('returns the stored lessons and registered exams of the given days, without fetching', async () => {
    const events = await cachedEvents(UID, [today, '2026-12-17']);
    expect(events?.map((e) => e.roomId).sort()).toEqual(['431', '659']);
    expect(fetched).toBe(false);
  });

  it('returns nothing unless both the lessons and the exam list are stored', async () => {
    delete store[termsKey(UID)];
    expect(await cachedEvents(UID, [today])).toBeUndefined();
    store[termsKey(UID)] = entry(terms);
    delete store[lessonsKey(UID, year)];
    expect(await cachedEvents(UID, [today])).toBeUndefined();
  });

  it('reads only the signed-in student\'s entries', async () => {
    expect(await cachedEvents('222222', [today])).toBeUndefined();
  });
});
