// What a sideways swipe on the phone's timetable goes to: the next or previous day in the one-day view
// (stepDay), and the "Rozvrh na telefonu" setting that chooses between that view and the whole week.
import { describe, expect, it } from 'vitest';
import { stepDay } from '../../src/features/schedule/time';
import { PHONE_SCHEDULE_KEY, readPhoneSchedule, setPhoneSchedule } from '../../src/lib/phone-schedule';

const none = () => false;

describe('stepDay', () => {
  it('goes to the next and previous day within the week', () => {
    expect(stepDay('2026-12-15', 1, none)).toBe('2026-12-16');
    expect(stepDay('2026-12-15', -1, none)).toBe('2026-12-14');
  });

  it('crosses into the next week from Friday and into the previous one from Monday, over an empty weekend', () => {
    expect(stepDay('2026-12-18', 1, none)).toBe('2026-12-21');
    expect(stepDay('2026-12-14', -1, none)).toBe('2026-12-11');
  });

  it('stops on a Saturday or Sunday that has something on it, as the week then shows it', () => {
    const sunday = (d: string) => d === '2026-12-20';
    expect(stepDay('2026-12-18', 1, sunday)).toBe('2026-12-20');
    expect(stepDay('2026-12-20', 1, sunday)).toBe('2026-12-21');
    expect(stepDay('2026-12-21', -1, sunday)).toBe('2026-12-20');
    expect(stepDay('2026-12-20', -1, sunday)).toBe('2026-12-18');
  });
});

describe('Rozvrh na telefonu', () => {
  const fake = (stored: Record<string, string> = {}) => {
    const store = { ...stored };
    const events: string[] = [];
    const w = {
      localStorage: {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => void (store[k] = v),
        removeItem: (k: string) => void delete store[k],
      },
      dispatchEvent: (e: Event) => (events.push(e.type), true),
    } as unknown as Window;
    return { w, store, events };
  };

  it('is one day unless the whole week was chosen; unknown or unreadable values are one day', () => {
    expect(readPhoneSchedule(fake().w)).toBe('day');
    expect(readPhoneSchedule(fake({ [PHONE_SCHEDULE_KEY]: 'week' }).w)).toBe('week');
    expect(readPhoneSchedule(fake({ [PHONE_SCHEDULE_KEY]: 'month' }).w)).toBe('day');
    const blocked = {
      get localStorage(): Storage {
        throw new DOMException('blocked', 'SecurityError');
      },
    } as unknown as Window;
    expect(readPhoneSchedule(blocked)).toBe('day');
  });

  it('stores the week, clears the key for the default, and tells the page', () => {
    const f = fake();
    setPhoneSchedule('week', f.w);
    expect(f.store).toEqual({ [PHONE_SCHEDULE_KEY]: 'week' });
    setPhoneSchedule('day', f.w);
    expect(f.store).toEqual({});
    expect(f.events).toEqual([PHONE_SCHEDULE_KEY, PHONE_SCHEDULE_KEY]);
  });
});
