// Pure parsers for the IS pages the schedule reads. Tables are located by heading or header
// text, columns are mapped by header text, never by position or volatile ids.
// Each parser throws when the page is not what it expects, so a changed IS layout shows up as
// an error instead of an empty calendar.
import type { ExamTerm, Folder, FolderDoc, Lesson, Person, TeachingWeek } from './model';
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

/** The first table after the heading whose text matches `heading`, in document order. */
function tableAfterHeading(doc: Document, heading: RegExp): HTMLTableElement | undefined {
  let seen = false;
  for (const el of doc.querySelectorAll('b, strong, h1, h2, h3, h4, table')) {
    if (el.tagName === 'TABLE') {
      if (seen) return el as HTMLTableElement;
    } else if (heading.test(norm(el.textContent))) seen = true;
  }
  return undefined;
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

const param = (href: string | null | undefined, name: string) => new RegExp(`[?;&]${name}=(\\d+)`).exec(href ?? '')?.[1];

function person(cell: Element | undefined): Person | undefined {
  if (!cell) return undefined;
  const a = cell.querySelector('a[href*="clovek.pl?id="]');
  const name = norm((a ?? cell).textContent);
  return name ? { name, id: param(a?.getAttribute('href'), 'id') } : undefined;
}

// ---------- registered exam terms (student/terminy_seznam.pl) ----------

/** "16.12.2026 15:00 (st)" */
export function parseTermDate(s: string): { date: DateKey; start: number } | undefined {
  const date = parseIsDate(s);
  const time = /(\d{1,2}):(\d{2})/.exec(s.replace(/^\S+/, ''));
  if (!date || !time) return undefined;
  return { date, start: Number(time[1]) * 60 + Number(time[2]) };
}

/** "zkouška(písemná)", "zápočet - průběžný" -> type + form */
export function splitKind(s: string): { type: string; form?: string } {
  const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(norm(s));
  return m ? { type: m[1], form: m[2] || undefined } : { type: norm(s) };
}

export function parseRegisteredExams(doc: Document): ExamTerm[] {
  const table = tableAfterHeading(doc, /^Kde jsem přihlášen/);
  if (!table) throw new UnrecognisedPageError('termíny: chybí tabulka „Kde jsem přihlášen?“');
  const t = readTable(table);
  const c = {
    code: column(t, 'Kód'),
    subject: column(t, 'Předmět'),
    date: column(t, 'Datum termínu'),
    room: column(t, 'Kde'),
    kind: column(t, 'Druh'),
    teacher: column(t, 'Vypsal'),
    occupancy: column(t, 'Přihlášeno'),
    deadlines: column(t, 'Přihlašování od'),
  };
  const out: ExamTerm[] = [];
  for (const cells of t.rows) {
    const when = parseTermDate(norm(cells[c.date].textContent));
    if (!when) throw new UnrecognisedPageError(`termíny: nečitelné datum „${norm(cells[c.date].textContent)}“`);
    const subjectLink = cells[c.subject].querySelector('a[href*="syllabus.pl?predmet="]');
    const roomLink = cells[c.room].querySelector('a[href*="zobrazit_mistnost="]');
    const info = cells.flatMap((td) => [...td.querySelectorAll('a[href*="terminy_info.pl?termin="]')])[0];
    const deadlines = cells[c.deadlines].innerHTML.split(/<br\s*\/?>/i).map((p) => norm(p.replace(/<[^>]*>/g, '')));
    const deregister = deadlines[2];
    out.push({
      kind: 'exam',
      termId: param(info?.getAttribute('href'), 'termin'),
      ...when,
      subjectId: param(subjectLink?.getAttribute('href'), 'predmet'),
      code: norm(cells[c.code].textContent),
      name: norm((subjectLink ?? cells[c.subject]).textContent),
      ...splitKind(cells[c.kind].textContent ?? ''),
      room: norm(cells[c.room].textContent),
      roomId: param(roomLink?.getAttribute('href'), 'zobrazit_mistnost'),
      teacher: person(cells[c.teacher]),
      occupancy: norm(cells[c.occupancy].textContent) || undefined,
      deregisterBy: deregister && deregister !== '--' ? deregister : undefined,
    });
  }
  return out;
}

// ---------- teaching weeks (ca/prehled_tydnu.pl) ----------

export function parseTeachingWeeks(doc: Document): TeachingWeek[] {
  const table = tableWithHeaders(doc, ['Číslo týdne', 'Od', 'Do']);
  if (!table) throw new UnrecognisedPageError('týdny: chybí tabulka');
  const t = readTable(table);
  const c = { week: column(t, 'Číslo týdne'), from: column(t, 'Od'), to: column(t, 'Do') };
  return t.rows.flatMap((cells) => {
    const week = parseInt(norm(cells[c.week].textContent), 10);
    const from = parseIsDate(norm(cells[c.from].textContent));
    const to = parseIsDate(norm(cells[c.to].textContent));
    return Number.isFinite(week) && from && to ? [{ week, from, to }] : [];
  });
}

// ---------- subject -> document folder (student/list.pl) ----------

export function parseSubjectFolders(doc: Document): Record<string, string> {
  const out: Record<string, string> = {};
  for (const tr of doc.querySelectorAll('tr')) {
    const subject = param(tr.querySelector('a[href*="syllabus.pl?predmet="]')?.getAttribute('href'), 'predmet');
    const folder = param(tr.querySelector('a[href*="dok_server/slozka.pl"]')?.getAttribute('href'), 'id');
    if (subject && folder) out[subject] = folder;
  }
  return out;
}

// ---------- one document folder (dok_server/slozka.pl) ----------

export function parseFolder(doc: Document): Folder {
  const docsTable = tableWithHeaders(doc, ['Název', 'Vložil', 'Datum dokumentu']);
  if (!docsTable) throw new UnrecognisedPageError('složka: chybí tabulka dokumentů');
  const t = readTable(docsTable);
  const c = { name: column(t, 'Název'), comment: column(t, 'Komentář'), author: column(t, 'Vložil'), date: column(t, 'Datum dokumentu') };
  const docs = t.rows.map((cells): FolderDoc => {
    const file = cells.flatMap((td) => [...td.querySelectorAll('a[href*="download="]')])[0];
    const icon = file?.querySelector('[data-mime]');
    return {
      name: norm(cells[c.name].textContent),
      comment: norm(cells[c.comment].textContent) || undefined,
      author: norm(cells[c.author].textContent) || undefined,
      date: parseIsDate(norm(cells[c.date].textContent)),
      href: file ? new URL(file.getAttribute('href')!, 'https://is.mendelu.cz/auth/dok_server/').href : undefined,
      mime: icon?.getAttribute('data-mime') || undefined,
    };
  });
  const total = /dokumenty \(\d+ - \d+ z (\d+)\)/.exec(norm(doc.body?.textContent))?.[1];
  const subTable = tableWithHeaders(doc, ['Název', 'Vstup do složky']);
  const sub = subTable ? readTable(subTable) : undefined;
  const subfolders = sub
    ? sub.rows.flatMap((cells) => {
        const id = param(cells.flatMap((td) => [...td.querySelectorAll('a[href*="slozka.pl"]')])[0]?.getAttribute('href'), 'id');
        const name = norm(cells[column(sub, 'Název')].textContent);
        return id && name ? [{ id, name }] : [];
      })
    : [];
  return { docs, total: total ? Number(total) : docs.length, subfolders };
}
