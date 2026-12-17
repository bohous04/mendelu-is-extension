import { describe, expect, it } from 'vitest';
import { academicYear, addDays, lessonYear, czechHoliday, isoWeek, isValidKey, mondayOf, weekRangeLabel, weekRangeShort } from '../../src/features/schedule/time';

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

  it('validates keys', () => {
    expect(isValidKey('2026-12-14')).toBe(true);
    expect(isValidKey('2026-13-01')).toBe(false);
  });

  it('labels a week range in Czech', () => {
    expect(weekRangeLabel('2026-12-14', '2026-12-18')).toBe('14.–18. prosince 2026');
    expect(weekRangeLabel('2026-09-28', '2026-10-02')).toBe('28. září – 2. října 2026');
    // The phone header's form, short enough to share a line with the week buttons.
    expect(weekRangeShort('2026-12-14', '2026-12-18')).toBe('14.–18. 12. 2026');
    expect(weekRangeShort('2026-09-28', '2026-10-02')).toBe('28. 9.–2. 10. 2026');
    expect(weekRangeShort('2026-12-28', '2027-01-01')).toBe('28. 12. 2026–1. 1. 2027');
    // The current year goes without saying.
    expect(weekRangeShort('2026-12-14', '2026-12-18', 2026)).toBe('14.–18. 12.');
    expect(weekRangeShort('2026-09-28', '2026-10-02', 2026)).toBe('28. 9.–2. 10.');
    expect(weekRangeShort('2027-01-04', '2027-01-08', 2026)).toBe('4.–8. 1. 2027');
    expect(weekRangeShort('2026-12-28', '2027-01-01', 2026)).toBe('28. 12.–1. 1. 2027');
    expect(weekRangeShort('2026-12-28', '2027-01-01', 2027)).toBe('28. 12. 2026–1. 1.');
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

  it('loads the academic year of the viewed Monday, widened to whole weeks', () => {
    // 1 Sep 2026 is a Tuesday: its week starts Mon 31 Aug, which is still in 2025/26, so the
    // 2025/26 range runs to that Sunday and the week is loaded whole.
    expect(lessonYear('2026-08-31')).toEqual({ from: '2025-09-01', to: '2026-09-06' });
    expect(lessonYear('2026-09-07')).toEqual({ from: '2026-08-31', to: '2027-09-05' });
    expect(lessonYear('2026-12-14')).toEqual({ from: '2026-08-31', to: '2027-09-05' });
    // A week browsed into next year asks for that year, not the current one.
    expect(lessonYear('2027-09-06')).toEqual({ from: '2027-08-30', to: '2028-09-03' });
    for (const monday of ['2026-08-24', '2026-08-31', '2026-09-07', '2027-08-30', '2027-09-06']) {
      const y = lessonYear(monday);
      expect(monday >= y.from && addDays(monday, 6) <= y.to).toBe(true);
    }
  });
});
