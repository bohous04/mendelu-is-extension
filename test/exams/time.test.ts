import { describe, expect, it } from 'vitest';
import { agoLabel, momentLabel, registrationWindow, soonLabel, toDate, untilLabel } from '../../src/features/exams/time';

const now = new Date(2030, 11, 15, 21, 0); // Sunday 15. 12. 2030 21:00 local

describe('untilLabel', () => {
  it.each([
    ['2030-12-15T22:00', 'dnes'],
    ['2030-12-16T08:00', 'zítra'],
    ['2030-12-18T08:00', 'za 3 dny'],
    ['2030-12-21T08:00', 'za 6 dní'],
    ['2031-01-12T08:00', 'za 4 týdny'],
    ['2030-12-15T20:00', 'proběhl'],
  ])('%s → %s', (at, want) => expect(untilLabel(toDate(at), now)).toBe(want));
});

describe('momentLabel and soonLabel', () => {
  it('names today and tomorrow, otherwise weekday and date', () => {
    expect(momentLabel(toDate('2030-12-15T23:00'), now)).toBe('dnes 23:00');
    expect(momentLabel(toDate('2030-12-16T09:05'), now)).toBe('zítra 9:05');
    expect(momentLabel(toDate('2030-12-19T12:00'), now)).toBe('čt 19. 12. 12:00');
  });
  it('only counts down within 24 hours', () => {
    expect(soonLabel(toDate('2030-12-15T21:40'), now)).toBe('za 40 min');
    expect(soonLabel(toDate('2030-12-16T12:00'), now)).toBe('za 15 h');
    expect(soonLabel(toDate('2030-12-17T12:00'), now)).toBeUndefined();
    expect(soonLabel(toDate('2030-12-15T20:00'), now)).toBeUndefined();
  });
  it('agoLabel', () => {
    expect(agoLabel(new Date(now.getTime() - 20_000), now)).toBe('právě teď');
    expect(agoLabel(new Date(now.getTime() - 5 * 60_000), now)).toBe('před 5 min');
    expect(agoLabel(new Date(now.getTime() - 3 * 3600_000), now)).toBe('před 3 h');
  });
});

describe('registrationWindow', () => {
  it('is open without a start, until the end', () => {
    expect(registrationWindow(undefined, '2030-12-16T12:00', now)).toEqual({ state: 'open', at: toDate('2030-12-16T12:00') });
  });
  it('is not open yet before the start', () => {
    expect(registrationWindow('2030-12-20T08:00', '2030-12-22T08:00', now).state).toBe('notYet');
  });
  it('is closed after the end', () => {
    expect(registrationWindow(undefined, '2030-12-15T12:00', now).state).toBe('closed');
  });
  it('has no end when IS gives none', () => {
    expect(registrationWindow(undefined, undefined, now)).toEqual({ state: 'open', at: undefined });
  });
});
