import { describe, expect, it } from 'vitest';
import { academicYear, addDays, czechHoliday, isoWeek, isValidKey, mondayOf, parseCzDate, weekRangeLabel } from '../../src/features/schedule/time';

describe('calendar helpers', () => {
  it('finds the Monday of a week', () => {
    expect(mondayOf('2026-12-15')).toBe('2026-12-14');
    expect(mondayOf('2026-12-20')).toBe('2026-12-14');
    expect(mondayOf('2026-12-14')).toBe('2026-12-14');
  });

  it('adds days across a DST change', () => {
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
    expect(addDays('2027-03-27', 1)).toBe('2027-03-28');
  });

  it('computes ISO weeks (IS odd/even weeks follow them)', () => {
    expect(isoWeek('2026-09-21')).toBe(39); // IS: 1. týden, lichý
    expect(isoWeek('2026-12-14')).toBe(51); // IS: 13. týden, lichý
    expect(isoWeek('2027-01-01')).toBe(53);
    expect(isoWeek('2027-01-04')).toBe(1);
  });

  it('parses IS dates and validates keys', () => {
    expect(parseCzDate('21.09.2026')).toBe('2026-09-21');
    expect(parseCzDate('1. 2. 2027')).toBe('2027-02-01');
    expect(parseCzDate('31.02.2027')).toBeUndefined();
    expect(isValidKey('2026-12-14')).toBe(true);
    expect(isValidKey('2026-13-01')).toBe(false);
  });

  it('labels a week range in Czech', () => {
    expect(weekRangeLabel('2026-12-14', '2026-12-18')).toBe('14.–18. prosince 2026');
    expect(weekRangeLabel('2026-09-28', '2026-10-02')).toBe('28. září – 2. října 2026');
    expect(weekRangeLabel('2026-12-28', '2027-01-03')).toBe('28. prosince 2026 – 3. ledna 2027');
  });

  it('knows Czech public holidays incl. Easter', () => {
    expect(czechHoliday('2026-11-17')).toBe('Den boje za svobodu');
    expect(czechHoliday('2027-03-26')).toBe('Velký pátek');
    expect(czechHoliday('2027-03-29')).toBe('Velikonoční pondělí');
    expect(czechHoliday('2026-12-15')).toBeUndefined();
  });

  it('covers the academic year', () => {
    expect(academicYear('2026-12-15')).toEqual({ from: '2026-09-01', to: '2027-08-31' });
    expect(academicYear('2027-03-01')).toEqual({ from: '2026-09-01', to: '2027-08-31' });
    expect(academicYear('2027-09-01')).toEqual({ from: '2027-09-01', to: '2028-08-31' });
  });
});
