// Calendar helpers. Dates are plain 'YYYY-MM-DD' keys in local time; times are minutes after midnight.

export type DateKey = string;

const pad = (n: number) => String(n).padStart(2, '0');

export function dateKey(d: Date): DateKey {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Noon avoids DST edge cases when adding days. */
export function fromKey(key: DateKey): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

export function addDays(key: DateKey, days: number): DateKey {
  const d = fromKey(key);
  d.setDate(d.getDate() + days);
  return dateKey(d);
}

export function mondayOf(key: DateKey): DateKey {
  const dow = (fromKey(key).getDay() + 6) % 7; // Mon = 0
  return addDays(key, -dow);
}

export function isValidKey(s: string | undefined): s is DateKey {
  return !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && dateKey(fromKey(s)) === s;
}

/** ISO 8601 week number; IS week parity ("lichý/sudý dle kalendáře") follows it. */
export function isoWeek(key: DateKey): number {
  const [y, m, day] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1, day));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); // Thursday of this week decides the year
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.ceil(((d.getTime() - yearStart) / 864e5 + 1) / 7);
}

export function hm(min: number): string {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}

export function parseHm(s: string): number | undefined {
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(s.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}

export function toIsDate(key: DateKey): string {
  const [y, m, d] = key.split('-').map(Number);
  return `${d}.${m}.${y}`;
}

/** The academic year containing `key`: 1 Sep - 31 Aug. */
export function academicYear(key: DateKey): { from: DateKey; to: DateKey } {
  const [y, m] = key.split('-').map(Number);
  const start = m >= 9 ? y : y - 1;
  return { from: `${start}-09-01`, to: `${start + 1}-08-31` };
}

/**
 * The lessons to load for the week starting `monday`: the academic year containing that Monday,
 * widened to whole weeks. Every week therefore lies entirely inside the range of its own Monday,
 * including the week of 1 September.
 */
export function lessonYear(monday: DateKey): { from: DateKey; to: DateKey } {
  const year = academicYear(monday);
  return { from: mondayOf(year.from), to: addDays(mondayOf(year.to), 6) };
}

const WEEKDAYS = ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota'];
const WEEKDAYS_SHORT = ['Ne', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So'];
const MONTHS_GEN = ['ledna', 'února', 'března', 'dubna', 'května', 'června', 'července', 'srpna', 'září', 'října', 'listopadu', 'prosince'];

export const weekday = (key: DateKey) => WEEKDAYS[fromKey(key).getDay()];
export const weekdayShort = (key: DateKey) => WEEKDAYS_SHORT[fromKey(key).getDay()];
export const dayNum = (key: DateKey) => fromKey(key).getDate();

/** "15. prosince" */
export function dayMonth(key: DateKey): string {
  const d = fromKey(key);
  return `${d.getDate()}. ${MONTHS_GEN[d.getMonth()]}`;
}

/** "14.–20. prosince 2026", across months "28. září – 4. října 2026". */
export function weekRangeLabel(monday: DateKey, lastDay: DateKey): string {
  const a = fromKey(monday);
  const b = fromKey(lastDay);
  if (a.getFullYear() !== b.getFullYear()) return `${dayMonth(monday)} ${a.getFullYear()} – ${dayMonth(lastDay)} ${b.getFullYear()}`;
  if (a.getMonth() !== b.getMonth()) return `${dayMonth(monday)} – ${dayMonth(lastDay)} ${b.getFullYear()}`;
  return `${a.getDate()}.–${dayMonth(lastDay)} ${b.getFullYear()}`;
}

/** "14.–18. 12. 2026", across months "28. 9.–2. 10. 2026": the phone header's form of weekRangeLabel. */
export function weekRangeShort(monday: DateKey, lastDay: DateKey, thisYear?: number): string {
  const a = fromKey(monday);
  const b = fromKey(lastDay);
  const dm = (d: Date) => `${d.getDate()}. ${d.getMonth() + 1}.`;
  // The current year goes without saying, and leaving it out keeps the week buttons on the title's line.
  const year = (d: Date) => (d.getFullYear() === thisYear ? '' : ` ${d.getFullYear()}`);
  if (a.getFullYear() !== b.getFullYear()) return `${dm(a)}${year(a)}–${dm(b)}${year(b)}`;
  if (a.getMonth() !== b.getMonth()) return `${dm(a)}–${dm(b)}${year(b)}`;
  return `${a.getDate()}.–${dm(b)}${year(b)}`;
}

/** "za 25 min", "za 2 h 10 min" */
export function durationLabel(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

function easterSunday(year: number): DateKey {
  // Anonymous Gregorian algorithm.
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Czech public holidays (zákon 245/2000 Sb.); IS drops teaching on them, so the calendar labels the empty day. */
export function czechHoliday(key: DateKey): string | undefined {
  const year = Number(key.slice(0, 4));
  const fixed: Record<string, string> = {
    '01-01': 'Nový rok',
    '05-01': 'Svátek práce',
    '05-08': 'Den vítězství',
    '07-05': 'Cyril a Metoděj',
    '07-06': 'Jan Hus',
    '09-28': 'Den české státnosti',
    '10-28': 'Vznik Československa',
    '11-17': 'Den boje za svobodu',
    '12-24': 'Štědrý den',
    '12-25': '1. svátek vánoční',
    '12-26': '2. svátek vánoční',
  };
  const f = fixed[key.slice(5)];
  if (f) return f;
  const easter = easterSunday(year);
  if (key === addDays(easter, -2)) return 'Velký pátek';
  if (key === addDays(easter, 1)) return 'Velikonoční pondělí';
  return undefined;
}

/** The day a swipe on the one-day timetable goes to from `day`: the next or previous day, into the next or
 * previous week past the week's end, skipping a Saturday or Sunday with nothing on it (`busy` false), as
 * the week shows those only when they have something. */
export function stepDay(day: DateKey, step: 1 | -1, busy: (d: DateKey) => boolean): DateKey {
  let d = addDays(day, step);
  while (fromKey(d).getDay() % 6 === 0 && !busy(d)) d = addDays(d, step);
  return d;
}
