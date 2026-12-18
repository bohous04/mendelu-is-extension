import type { CalEvent, ExamEvent } from './model';
import { hm } from './time';

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function kindLabel(e: CalEvent): string {
  if (e.kind === 'exam') return cap(e.type.replace(/\s+-\s+/g, ' – '));
  return { lecture: 'Přednáška', seminar: 'Cvičení', consultation: 'Konzultace' }[e.kind];
}

/** "09:00–10:50", exams only "od 17:40": IS does not say when they end. */
export const timeLabel = (e: CalEvent) => (e.kind === 'exam' ? `od ${hm(e.start)}` : `${hm(e.start)}–${hm(e.end)}`);

export const IS = 'https://is.mendelu.cz';
export const syllabusHref = (subjectId: string) => `${IS}/auth/katalog/syllabus.pl?predmet=${subjectId};lang=cz`;
export const personHref = (id: string) => `${IS}/auth/lide/clovek.pl?id=${id};lang=cz`;
export const termInfoHref = (termId: string) => `${IS}/auth/student/terminy_info.pl?termin=${termId};lang=cz`;
export const folderHref = (folderId: string) => `${IS}/auth/dok_server/slozka.pl?ds=1;id=${folderId};lang=cz`;

export const isPast = (e: CalEvent, today: string, nowMin: number) =>
  e.date < today || (e.date === today && (e.kind === 'exam' ? e.start : e.end) <= nowMin);

/** Registered exam terms that have not started yet, soonest first. */
export const upcomingExams = (events: CalEvent[], now: { today: string; min: number }): ExamEvent[] =>
  events
    .filter((e): e is ExamEvent => e.kind === 'exam' && !isPast(e, now.today, now.min))
    .sort((a, b) => (a.date === b.date ? a.start - b.start : a.date < b.date ? -1 : 1));

const plural = (n: number, one: string, few: string, many: string) => `${n} ${n === 1 ? one : n < 5 ? few : many}`;

/** What a day of the week strip holds, for its accessible name: "2 události, z toho 1 termín zkoušky". */
export const dayContents = (events: number, exams: number) =>
  events
    ? `${plural(events, 'událost', 'události', 'událostí')}${exams ? `, z toho ${plural(exams, 'termín zkoušky', 'termíny zkoušek', 'termínů zkoušek')}` : ''}`
    : 'volno';

/** What a lesson too narrow for its name shows (lessons sharing a day in the phone's week view): the part of the
 * IS code after its prefix (EBC-ARP: "ARP"), else the code, else the name's first word. */
export function shortCode(e: CalEvent): string {
  const code = e.code.trim();
  if (code) return code.slice(code.lastIndexOf('-') + 1) || code;
  return e.name.trim().split(/\s+/)[0] ?? '';
}
