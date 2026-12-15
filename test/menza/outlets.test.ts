import { describe, expect, it } from 'vitest';
import { OUTLETS, openState } from '../../src/features/menza/outlets';
import { mondayOf, rangeLabel } from '../../src/features/menza/dates';

const x = OUTLETS.find((o) => o.id === 'x')!.hours;
// 2026-03-02 is a Monday.
const at = (day: number, h: number, m = 0) => new Date(2026, 2, day, h, m);

describe('openState', () => {
  it('is open within the hours', () => {
    expect(openState(x, at(2, 12))).toEqual({ state: 'open', text: 'Otevřeno do 15:00' });
  });
  it('warns an hour before opening', () => {
    expect(openState(x, at(2, 10, 15))).toEqual({ state: 'soon', text: 'Otevírá dnes v 11:00' });
    expect(openState(x, at(2, 8))).toEqual({ state: 'closed', text: 'Otevírá dnes v 11:00' });
  });
  it('points to the next opening day', () => {
    expect(openState(x, at(2, 16))).toEqual({ state: 'closed', text: 'Zavřeno, otevírá zítra v 11:00' });
    expect(openState(x, at(6, 14))).toEqual({ state: 'closed', text: 'Zavřeno, otevírá v pondělí v 11:00' });
    expect(openState(x, at(7, 10))).toEqual({ state: 'closed', text: 'Zavřeno, otevírá v pondělí v 11:00' });
  });
});

describe('dates', () => {
  it('finds the Monday of a week', () => {
    expect(mondayOf('2026-03-08')).toBe('2026-03-02');
    expect(mondayOf('2026-03-02')).toBe('2026-03-02');
  });
  it('labels ranges', () => {
    expect(rangeLabel('2026-12-07', '2026-12-11')).toBe('7.\u2060–\u206011.\u00a012.');
    expect(rangeLabel('2026-12-29', '2027-01-02')).toBe('29.\u00a012.\u2060–\u20602.\u00a01.');
  });
});
