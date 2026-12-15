import { describe, expect, it } from 'vitest';
import { isImminent, parseIsDate, parseIsDateTime, pragueNow, wallDate } from '../../src/lib/time';
import { registrationWindow } from '../../src/features/exams/time';

describe('pragueNow', () => {
  it('reads Prague wall time whatever the zone of the machine', () => {
    expect(pragueNow(new Date('2026-12-15T11:30:00Z'))).toEqual({ date: '2026-12-15', min: 12 * 60 + 30, iso: '2026-12-15T12:30' });
    // Summer time (UTC+2) and a date that is still "yesterday" in UTC.
    expect(pragueNow(new Date('2026-07-01T22:15:00Z'))).toEqual({ date: '2026-07-02', min: 15, iso: '2026-07-02T00:15' });
  });

  it('keeps an IS registration window closed for a student whose clock is on UTC', () => {
    // IS closes registration at 12:00 Prague = 11:00 UTC; at 11:30 UTC it is closed.
    const now = wallDate(pragueNow(new Date('2026-12-15T11:30:00Z')).iso);
    expect(registrationWindow('2026-12-01T08:00', '2026-12-15T12:00', now).state).toBe('closed');
  });
});

describe('IS date parsing', () => {
  it.each([
    ['21.09.2026', '2026-09-21'],
    ['1. 2. 2027', '2027-02-01'],
    ['23. 9. 2026, 11.00-12.50, Q02 - Účast', '2026-09-23'],
    ['31.02.2027', undefined],
    ['--', undefined],
  ])('parseIsDate(%s)', (text, want) => expect(parseIsDate(text)).toBe(want));

  it.each([
    ['16.12.2030 15:00 (po)', '2030-12-16T15:00'],
    ['5.1.2031 9:30 (ne)', '2031-01-05T09:30'],
    ['5. 1. 2031, 9:30 (ne)', '2031-01-05T09:30'],
    ['30.2.2031 9:30', undefined],
    ['5.1.2031 25:00', undefined],
    ['--', undefined],
    ['', undefined],
  ])('parseIsDateTime(%s)', (text, want) => expect(parseIsDateTime(text)).toBe(want));
});

describe('isImminent', () => {
  const now = wallDate('2026-12-15T10:00');
  it.each([
    ['2026-12-15T10:00', true],
    ['2026-12-16T09:00', true],
    ['2026-12-17T10:00', true],
    ['2026-12-17T10:01', false],
    ['2026-12-17T08:00', true],
    ['2026-12-15T09:59', false],
  ] as const)('%s → %s', (start, out) => expect(isImminent(wallDate(start), now)).toBe(out));
});
