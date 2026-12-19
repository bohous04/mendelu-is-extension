// Time as IS means it. IS, the timetable and the canteens state wall-clock times in Europe/Prague,
// while the browser may run in any zone (Erasmus, travel, a UTC system clock). "Now" is therefore
// always read as Prague wall time, never from the browser's local getters.
import { useEffect, useState } from 'preact/hooks';

/** Prague wall-clock time: date 'YYYY-MM-DD', minutes after midnight, and 'YYYY-MM-DDTHH:mm'. */
export type WallTime = { date: string; min: number; iso: string };

const PRAGUE = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Prague',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function pragueNow(at: Date = new Date()): WallTime {
  const p: Record<string, string> = {};
  for (const part of PRAGUE.formatToParts(at)) p[part.type] = part.value;
  const date = `${p.year}-${p.month}-${p.day}`;
  return { date, min: Number(p.hour) * 60 + Number(p.minute), iso: `${date}T${p.hour}:${p.minute}` };
}

/** Prague wall time, re-read every `everyMs`. */
export function useWallClock(everyMs: number): WallTime {
  const [now, setNow] = useState(() => pragueNow());
  useEffect(() => {
    const t = setInterval(() => setNow(pragueNow()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

/**
 * A wall time ('YYYY-MM-DD' or 'YYYY-MM-DDTHH:mm') as a Date whose local fields show that wall time.
 * Only for comparing and formatting wall times with Date methods; both sides of a comparison must come
 * from here (pass pragueNow().iso for "now"), never from new Date().
 */
export function wallDate(iso: string): Date {
  const [d, t = '00:00'] = iso.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  return new Date(y, mo - 1, da, h, mi);
}

/**
 * The real moment (epoch ms) of a Prague wall time 'YYYY-MM-DDTHH:mm', for timers that must fire at an IS
 * time whatever the browser's zone. A wall time that does not exist (the hour skipped in spring) comes out
 * an hour later, one that occurs twice (autumn) as its second occurrence.
 */
export function pragueEpoch(iso: string): number {
  const [d, t = '00:00'] = iso.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  const asUtc = Date.UTC(y, mo - 1, da, h, mi);
  // Prague's offset at a moment, from the wall time it shows then (offsets are whole minutes).
  const offset = (at: number) => {
    const w = pragueNow(new Date(at));
    const [wd, wt] = w.iso.split('T');
    const [wy, wmo, wda] = wd.split('-').map(Number);
    const [wh, wmi] = wt.split(':').map(Number);
    return Date.UTC(wy, wmo - 1, wda, wh, wmi) - (at - (((at % 60_000) + 60_000) % 60_000));
  };
  const guess = asUtc - offset(asUtc);
  return asUtc - offset(guess);
}

const pad = (s: string) => s.padStart(2, '0');

function validDate(y: string, m: string, d: string): string | undefined {
  const key = `${y}-${pad(m)}-${pad(d)}`;
  const t = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return t.toISOString().slice(0, 10) === key ? key : undefined;
}

/** IS date 'D.M.YYYY' or 'DD. MM. YYYY' (anywhere in the text) → 'YYYY-MM-DD'; undefined when absent or not a real date. */
export function parseIsDate(text: string): string | undefined {
  const m = /(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/.exec(text);
  return m ? validDate(m[3], m[2], m[1]) : undefined;
}

/** '16.12.2026 15:00 (st)' or '16. 12. 2026, 15:00' → '2026-12-16T15:00'; undefined when absent or invalid. */
export function parseIsDateTime(text: string): string | undefined {
  const m = /(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})[,\s]+(\d{1,2}):(\d{2})/.exec(text);
  if (!m) return undefined;
  const date = validDate(m[3], m[2], m[1]);
  if (!date || Number(m[4]) > 23 || Number(m[5]) > 59) return undefined;
  return `${date}T${pad(m[4])}:${m[5]}`;
}

/** An exam term starting within this time from now is imminent; Zkoušky and Předměty mark it the same way. */
export const IMMINENT_MS = 48 * 60 * 60_000;

/** True from now until IMMINENT_MS ahead. Both Dates must come from wallDate (Prague wall time). */
export function isImminent(start: Date, now: Date): boolean {
  const ms = start.getTime() - now.getTime();
  return ms >= 0 && ms <= IMMINENT_MS;
}
