// Pure parsers for the IS pages the schedule reads. Tables are located by heading or header
// text, columns are mapped by header text, never by position or volatile ids.
// Each parser throws when the page is not what it expects, so a changed IS layout shows up as
// an error instead of an empty calendar.
import type { Lesson, TeachingWeek } from './model';
import { parseIsDate } from '../../lib/time';
import { parseHm, type DateKey } from './time';

export class UnrecognisedPageError extends Error {}

const norm = (s: string | null | undefined) => (s ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

// ---------- timetable (rozvrhy_view.pl, format=json, typ_vypisu=konani) ----------

type RawLesson = Record<string, unknown> & {
  id?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  courseId?: string;
  courseCode?: string;
  courseName?: string;
  room?: string;
  roomStructured?: { id?: string; name?: string };
  teachers?: { fullName?: string; shortName?: string; id?: string }[];
  campus?: string;
  isDefaultCampus?: string;
  isSeminar?: string;
  isConsultation?: string;
  studyId?: string;
  periodId?: string;
};

const ymd = (s: string | undefined): DateKey | undefined => {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(s ?? '');
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
};

/** IS answers an empty range with an HTML page instead of JSON. */
export const NO_LESSONS_TEXT = /nevyhovuje žádná rozvrhová akce|No class match/i;

export function parseTimetableJson(json: unknown): Lesson[] {
  const blocks = (json as { blockLessons?: unknown })?.blockLessons;
  if (!Array.isArray(blocks)) throw new UnrecognisedPageError('rozvrh: chybí blockLessons');
  return blocks.map((raw: RawLesson): Lesson => {
    const date = ymd(raw.date);
    const start = parseHm(raw.startTime ?? '');
    const end = parseHm(raw.endTime ?? '');
    if (!date || start === undefined || end === undefined || !raw.courseId) {
      throw new UnrecognisedPageError(`rozvrh: nečitelná akce ${raw.id ?? '?'}`);
    }
    const kind = raw.isConsultation === 'true' ? 'consultation' : raw.isSeminar === 'true' ? 'seminar' : 'lecture';
    return {
      kind,
      id: String(raw.id ?? `${raw.courseId}-${raw.date}-${raw.startTime}`),
      date,
      start,
      end,
      subjectId: String(raw.courseId),
      code: raw.courseCode ?? '',
      name: raw.courseName ?? raw.courseCode ?? '',
      room: raw.roomStructured?.name || raw.room || '',
      roomId: raw.roomStructured?.id || undefined,
      campus: raw.isDefaultCampus === 'false' && raw.campus ? raw.campus : undefined,
      teachers: (raw.teachers ?? []).map((t) => ({ name: t.fullName || t.shortName || '', short: t.shortName || undefined, id: t.id })),
      studyId: raw.studyId || undefined,
      periodId: raw.periodId || undefined,
    };
  });
}

// ---------- shared table helpers ----------

type Table = { headers: string[]; rows: HTMLTableCellElement[][] };

function readTable(table: HTMLTableElement): Table {
  // table.rows / row.cells are the table's own rows and cells, never those of nested tables.
  const trs = [...table.rows];
  const isHead = (tr: HTMLTableRowElement) => [...tr.cells].some((c) => c.tagName === 'TH');
  const headRow = trs.find(isHead);
  const headers = headRow ? [...headRow.cells].map((c) => norm(c.textContent)) : [];
  const rows = trs
    .filter((tr) => !isHead(tr))
    .map((tr) => [...tr.cells] as HTMLTableCellElement[])
    .filter((cells) => cells.length === headers.length);
  return { headers, rows };
}

function tableWithHeaders(doc: Document, required: string[]): HTMLTableElement | undefined {
  return [...doc.querySelectorAll('table')].find((t) => {
    const { headers } = readTable(t);
    return required.every((r) => headers.some((h) => h.startsWith(r)));
  });
}

function column(t: Table, name: string): number {
  const i = t.headers.findIndex((h) => h.startsWith(name));
  if (i < 0) throw new UnrecognisedPageError(`chybí sloupec „${name}“`);
  return i;
}

// ---------- teaching weeks (ca/prehled_tydnu.pl) ----------

export function parseTeachingWeeks(doc: Document): TeachingWeek[] {
  const table = tableWithHeaders(doc, ['Číslo týdne', 'Od', 'Do']);
  if (!table) throw new UnrecognisedPageError('týdny: chybí tabulka');
  const t = readTable(table);
  const c = { week: column(t, 'Číslo týdne'), from: column(t, 'Od'), to: column(t, 'Do') };
  const weeks = t.rows.flatMap((cells) => {
    const week = parseInt(norm(cells[c.week].textContent), 10);
    const from = parseIsDate(norm(cells[c.from].textContent));
    const to = parseIsDate(norm(cells[c.to].textContent));
    return Number.isFinite(week) && from && to ? [{ week, from, to }] : [];
  });
  // Rows IS shows but we cannot read (another date format, a column more) must not look like a term without weeks.
  if (!weeks.length && [...table.rows].some((tr) => tr.querySelector('td'))) throw new UnrecognisedPageError('týdny: řádky se nepodařilo přečíst');
  return weeks;
}
