import type { CalEvent } from './model';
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
export const roomHref = (roomId: string) => `${IS}/auth/mistnosti/index.pl?zobrazit_mistnost=${roomId};lang=cz`;
export const personHref = (id: string) => `${IS}/auth/lide/clovek.pl?id=${id};lang=cz`;
export const termInfoHref = (termId: string) => `${IS}/auth/student/terminy_info.pl?termin=${termId};lang=cz`;
export const folderHref = (folderId: string) => `${IS}/auth/dok_server/slozka.pl?ds=1;id=${folderId};lang=cz`;

export const isPast = (e: CalEvent, today: string, nowMin: number) =>
  e.date < today || (e.date === today && (e.kind === 'exam' ? e.start : e.end) <= nowMin);
