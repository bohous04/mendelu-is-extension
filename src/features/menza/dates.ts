// Local calendar days as YYYY-MM-DD strings; the canteens and the student are both in Brno.

const pad = (n: number) => String(n).padStart(2, '0');

export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function makeIso(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function addDays(iso: string, n: number): string {
  const d = fromIso(iso);
  d.setDate(d.getDate() + n);
  return isoDate(d);
}

/** 1 = Monday … 7 = Sunday. */
export function weekday(iso: string): number {
  return ((fromIso(iso).getDay() + 6) % 7) + 1;
}

export function mondayOf(iso: string): string {
  return addDays(iso, 1 - weekday(iso));
}

export const DAY_NAMES = ['Pondělí', 'Úterý', 'Středa', 'Čtvrtek', 'Pátek', 'Sobota', 'Neděle'];
export const DAY_SHORT = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
// "v pondělí", "ve středu" …
const DAY_ON = ['v pondělí', 'v úterý', 've středu', 've čtvrtek', 'v pátek', 'v sobotu', 'v neděli'];
const MONTHS_GEN = ['ledna', 'února', 'března', 'dubna', 'května', 'června', 'července', 'srpna', 'září', 'října', 'listopadu', 'prosince'];

export function dayName(iso: string): string {
  return DAY_NAMES[weekday(iso) - 1];
}

export function dayShort(iso: string): string {
  return DAY_SHORT[weekday(iso) - 1];
}

export function dayOn(iso: string): string {
  return DAY_ON[weekday(iso) - 1];
}

/** "15. prosince" */
export function longDate(iso: string): string {
  const d = fromIso(iso);
  return `${d.getDate()}. ${MONTHS_GEN[d.getMonth()]}`;
}

/** "15. 12." */
export function shortDate(iso: string): string {
  const d = fromIso(iso);
  return `${d.getDate()}. ${d.getMonth() + 1}.`;
}

/** "7.–11. 12." or "29. 12.–2. 1.", glued with non-breaking characters so it never wraps mid-range. */
export function rangeLabel(from: string, to: string): string {
  const a = fromIso(from);
  const b = fromIso(to);
  const label = a.getMonth() === b.getMonth() ? `${a.getDate()}.–${b.getDate()}. ${b.getMonth() + 1}.` : `${shortDate(from)}–${shortDate(to)}`;
  // Word joiners around the dash keep "7.–11." together too.
  return label.replace(/ /g, '\u00a0').replace('–', '\u2060–\u2060');
}
