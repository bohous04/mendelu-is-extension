// Date helpers for exam terms. IS times are Prague wall times kept as 'YYYY-MM-DDTHH:mm' strings.
// They become Dates through toDate, and "now" must come from the same wall clock (see src/lib/time.ts),
// so comparisons hold even when the browser runs in another zone.
import { wallDate } from '../../lib/time';

const DAY_MS = 86_400_000;
const WEEKDAYS = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so'];

export const toDate = wallDate;

const pad = (n: number) => String(n).padStart(2, '0');
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Whole calendar days from now to the date (0 = today, 1 = tomorrow, -1 = yesterday). */
export function dayDiff(date: Date, now: Date): number {
  return Math.round((startOfDay(date) - startOfDay(now)) / DAY_MS);
}

export const hm = (d: Date) => `${d.getHours()}:${pad(d.getMinutes())}`;
export const weekday = (d: Date) => WEEKDAYS[d.getDay()];
/** 'st 16. 12.' */
export const dayLabel = (d: Date) => `${weekday(d)} ${d.getDate()}. ${d.getMonth() + 1}.`;

export function plural(n: number, one: string, few: string, many: string): string {
  return n === 1 ? one : n >= 2 && n <= 4 ? few : many;
}

/** How far away a term is, in days: 'dnes', 'zítra', 'za 5 dní', 'proběhl'. */
export function untilLabel(date: Date, now: Date): string {
  if (date.getTime() < now.getTime()) return 'proběhl';
  const days = dayDiff(date, now);
  if (days === 0) return 'dnes';
  if (days === 1) return 'zítra';
  if (days < 14) return `za ${days} ${plural(days, 'den', 'dny', 'dní')}`;
  const weeks = Math.round(days / 7);
  return `za ${weeks} ${plural(weeks, 'týden', 'týdny', 'týdnů')}`;
}

/** A moment relative to now, compact: 'dnes 23:00', 'zítra 12:00', 'st 16. 12. 12:00'. */
export function momentLabel(date: Date, now: Date): string {
  const days = dayDiff(date, now);
  if (days === 0) return `dnes ${hm(date)}`;
  if (days === 1) return `zítra ${hm(date)}`;
  if (days === -1) return `včera ${hm(date)}`;
  return `${dayLabel(date)} ${hm(date)}`;
}

/** Remaining time when it is short enough to matter: 'za 40 min', 'za 5 h'; otherwise undefined. */
export function soonLabel(date: Date, now: Date): string | undefined {
  const ms = date.getTime() - now.getTime();
  if (ms <= 0 || ms > DAY_MS) return undefined;
  const min = Math.round(ms / 60_000);
  return min < 60 ? `za ${min} min` : `za ${Math.round(min / 60)} h`;
}

/** 'právě teď', 'před 5 min', 'před 2 h', 'včera 14:02', 'st 16. 12. 14:02'. */
export function agoLabel(date: Date, now: Date): string {
  const min = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (min < 1) return 'právě teď';
  if (min < 60) return `před ${min} min`;
  if (dayDiff(date, now) === 0) return `před ${Math.floor(min / 60)} h`;
  return momentLabel(date, now);
}

export type Window = { state: 'notYet' | 'open' | 'closed'; at: Date | undefined };

/** Registration window of a term relative to now. A missing "od" means open already; a missing "do" means no end given. */
export function registrationWindow(regFrom: string | undefined, regTo: string | undefined, now: Date): Window {
  if (regFrom && toDate(regFrom) > now) return { state: 'notYet', at: toDate(regFrom) };
  if (regTo && toDate(regTo) <= now) return { state: 'closed', at: toDate(regTo) };
  return { state: 'open', at: regTo ? toDate(regTo) : undefined };
}

/** A countdown to the second: 'za 2 dny 3 h', 'za 1 h 5 min', 'za 9 min 21 s', 'za 4 s'. */
export function countdownLabel(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `za ${d} ${plural(d, 'den', 'dny', 'dní')}${h ? ` ${h} h` : ''}`;
  if (h) return `za ${h} h ${m} min`;
  if (m) return `za ${m} min ${s % 60} s`;
  return `za ${s} s`;
}
