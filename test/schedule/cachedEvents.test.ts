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
const NOW = Date.UTC(2026, 11, 16, 9, 0);
const MIN = 60_000;
const entry = (data: unknown, ageMin = 5) => ({ data, fetchedAt: NOW - ageMin * MIN });

beforeEach(() => {
  fetched = false;
  store = {
    [lessonsKey(UID, year)]: entry([lesson('2026-12-15', '1'), lesson(today, '431'), lesson('2026-12-18', '2')]),
    [termsKey(UID)]: entry(terms),
  };
});

describe('cachedEvents', () => {
  it('returns the stored lessons and registered exams of the given days, without fetching', async () => {
    const events = await cachedEvents(UID, [today, '2026-12-17'], NOW);
    expect(events?.map((e) => e.roomId).sort()).toEqual(['431', '659']);
    expect(fetched).toBe(false);
  });

  it('returns nothing without the stored lessons', async () => {
    delete store[lessonsKey(UID, year)];
    expect(await cachedEvents(UID, [today], NOW)).toBeUndefined();
  });

  it('leaves exams out when the exam list is an hour old or missing (a deregistration in classic IS)', async () => {
    store[termsKey(UID)] = entry(terms, 59);
    expect((await cachedEvents(UID, [today, '2026-12-17'], NOW))?.map((e) => e.roomId).sort()).toEqual(['431', '659']);
    store[termsKey(UID)] = entry(terms, 60);
    expect((await cachedEvents(UID, [today, '2026-12-17'], NOW))?.map((e) => e.roomId)).toEqual(['431']);
    delete store[termsKey(UID)];
    expect((await cachedEvents(UID, [today, '2026-12-17'], NOW))?.map((e) => e.roomId)).toEqual(['431']);
  });

  it('uses stored lessons at any age', async () => {
    store[lessonsKey(UID, year)] = entry([lesson(today, '431')], 60 * 24 * 90);
    expect((await cachedEvents(UID, [today], NOW))?.map((e) => e.roomId)).toEqual(['431']);
  });

  it('reads only the signed-in student\'s entries', async () => {
    expect(await cachedEvents('222222', [today], NOW)).toBeUndefined();
  });
});
