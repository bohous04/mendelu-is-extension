// What a sideways swipe on the phone's timetable goes to: the next or previous day in the one-day view
// (stepDay), the "Rozvrh na telefonu" setting that chooses between that view and the whole week, and the
// timetable's layout built on it (one day, days in columns, days in rows).
import { describe, expect, it } from 'vitest';
import { stepDay } from '../../src/features/schedule/time';
import { PHONE_SCHEDULE_KEY, readPhoneSchedule, readScheduleLayout, scheduleLayoutChoices, setPhoneSchedule, setScheduleLayout, WEEK_LAYOUT_KEY } from '../../src/lib/phone-schedule';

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

describe('Rozvrh layout (the toggle under the timetable and Nastavení)', () => {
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

  it('defaults to one day on a phone and days in columns on a computer', () => {
    expect(readScheduleLayout(true, fake().w)).toBe('day');
    expect(readScheduleLayout(false, fake().w)).toBe('columns');
  });

  it('keeps the existing phone setting: the whole week is days in columns unless rows were chosen', () => {
    expect(readScheduleLayout(true, fake({ [PHONE_SCHEDULE_KEY]: 'week' }).w)).toBe('columns');
    expect(readScheduleLayout(true, fake({ [PHONE_SCHEDULE_KEY]: 'week', [WEEK_LAYOUT_KEY]: 'rows' }).w)).toBe('rows');
    // One day wins on a phone; a computer has no one-day view and shows the chosen week layout.
    expect(readScheduleLayout(true, fake({ [WEEK_LAYOUT_KEY]: 'rows' }).w)).toBe('day');
    expect(readScheduleLayout(false, fake({ [WEEK_LAYOUT_KEY]: 'rows' }).w)).toBe('rows');
    expect(readScheduleLayout(false, fake({ [WEEK_LAYOUT_KEY]: 'diagonal' }).w)).toBe('columns');
  });

  it('reads blocked site data as the defaults', () => {
    const blocked = {
      get localStorage(): Storage {
        throw new DOMException('blocked', 'SecurityError');
      },
    } as unknown as Window;
    expect(readScheduleLayout(true, blocked)).toBe('day');
    expect(readScheduleLayout(false, blocked)).toBe('columns');
  });

  it('on a phone stores both the week and its layout, so the choice reads back as made', () => {
    const f = fake();
    setScheduleLayout('rows', true, f.w);
    expect(f.store).toEqual({ [PHONE_SCHEDULE_KEY]: 'week', [WEEK_LAYOUT_KEY]: 'rows' });
    expect(readScheduleLayout(true, f.w)).toBe('rows');
    setScheduleLayout('columns', true, f.w);
    expect(f.store).toEqual({ [PHONE_SCHEDULE_KEY]: 'week' });
    setScheduleLayout('day', true, f.w);
    expect(f.store).toEqual({});
    expect(f.events.every((e) => e === PHONE_SCHEDULE_KEY)).toBe(true);
  });

  it('on a computer leaves the phone setting alone', () => {
    const f = fake();
    setScheduleLayout('rows', false, f.w);
    expect(f.store).toEqual({ [WEEK_LAYOUT_KEY]: 'rows' });
    setScheduleLayout('columns', false, f.w);
    expect(f.store).toEqual({});
    expect(readScheduleLayout(true, f.w)).toBe('day');
  });

  it('offers one day only on a phone', () => {
    expect(scheduleLayoutChoices(true).map((c) => c.value)).toEqual(['day', 'columns', 'rows']);
    expect(scheduleLayoutChoices(false).map((c) => c.value)).toEqual(['columns', 'rows']);
  });
});
