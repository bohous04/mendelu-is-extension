// The one fetcher, parser and cache of the teacher's notebook (student/list.pl, "Záznamník učitele"):
// per enrolled subject its timetable events with attendance, and the links to its document folder,
// assessment sheets and test results. Předměty shows it; Rozvrh takes a subject's folder from it.
import { personalKey, useQuery, type Query } from './cache';
import { isPath, norm, param } from './html';
import { fetchIsDocument, IsPageError } from './is';
import { parseIsDate } from './time';

export type AttendanceStatus = 'present' | 'absent' | 'excused' | 'late' | 'early' | 'excluded' | 'elsewhere' | 'none';

const ATTENDANCE: Record<string, AttendanceStatus> = {
  'doch-pritomen': 'present',
  'doch-neomluven': 'absent',
  'doch-omluven': 'excused',
  'doch-pozde': 'late',
  'doch-drivejsi-odchod': 'early',
  'doch-vyloucen': 'excluded',
  'doch-pritomen-jinde': 'elsewhere',
};

export type Occurrence = { date: string; status: AttendanceStatus };
export type TimetableEvent = { label: string; kind: string; occurrences: Occurrence[] };
export type NotebookSubject = {
  id: string;
  code: string;
  name: string;
  events: TimetableEvent[];
  folderHref: string | null;
  assessmentHref: string | null;
  autoHref: string | null;
  testsHref: string | null;
};

export const EVENT_KIND: Record<string, string> = { Př: 'Přednáška', Cv: 'Cvičení', Se: 'Seminář' };

function linkIn(cell: Element | undefined, sel: string): string | null {
  return isPath(cell?.querySelector<HTMLAnchorElement>(sel)?.getAttribute('href'), '/auth/student/list.pl');
}

export function parseNotebook(doc: Document): NotebookSubject[] {
  const table = [...doc.querySelectorAll('table')].find((t) => {
    const first = t.querySelector('tr.zahlavi');
    const texts = first ? [...first.querySelectorAll('td, th')].map((c) => norm(c.textContent)) : [];
    return texts.includes('Předmět') && texts.includes('Rozvrhová akce');
  });
  if (!table) throw new IsPageError('Záznamník: tabulka nenalezena');

  const subjects: NotebookSubject[] = [];
  let current: NotebookSubject | undefined;
  for (const tr of table.querySelectorAll('tr')) {
    if (tr.classList.contains('zahlavi')) continue;
    const cells = [...tr.querySelectorAll<HTMLTableCellElement>(':scope > td')];
    if (!cells.length) continue;
    const link = cells[0].querySelector<HTMLAnchorElement>('a[href*="syllabus.pl"]');
    let rest = cells;
    if (link) {
      const text = norm(link.textContent);
      const sp = text.indexOf(' ');
      const byTitle = (prefix: string) => cells.find((c) => (c.getAttribute('title') ?? '').startsWith(prefix));
      current = {
        id: param(link.getAttribute('href'), 'predmet') ?? '',
        code: sp > 0 ? text.slice(0, sp) : text,
        name: sp > 0 ? text.slice(sp + 1) : text,
        events: [],
        folderHref: linkIn(byTitle('Složka'), 'a[href*="slozka.pl"]'),
        assessmentHref: linkIn(byTitle('Průběžné hodnocení'), 'a[href*="prubezne=1"]'),
        autoHref: linkIn(byTitle('Automatické hodnocení'), 'a[href*="automaticke=1"]'),
        testsHref: linkIn(byTitle('Výsledky testů'), 'a[href*="test=1"]'),
      };
      subjects.push(current);
      rest = cells.slice(1);
    }
    if (!current || !rest.length) continue;
    const label = norm(rest[0].textContent);
    if (!label || label === '-') continue;
    const short = label.startsWith(current.code + ' ') ? label.slice(current.code.length + 1) : label;
    const occurrences: Occurrence[] = rest
      .filter((c) => /^\d+_\d+$/.test(c.id))
      .map((c) => {
        // "23. 9. 2026, 11.00-12.50, Q02 - Účast"
        const title = c.getAttribute('title') ?? '';
        const date = parseIsDate(title);
        if (!date) throw new IsPageError(`Záznamník: nečitelné datum hodiny „${title}“`);
        const sysid = c.querySelector('[data-sysid^="doch-"]')?.getAttribute('data-sysid') ?? '';
        return { date, status: ATTENDANCE[sysid] ?? 'none' };
      });
    current.events.push({ label: short, kind: EVENT_KIND[short.split(' ')[0]] ?? short.split(' ')[0], occurrences });
  }
  return subjects.filter((s) => s.id);
}

export const fetchNotebook = (signal: AbortSignal): Promise<NotebookSubject[]> =>
  fetchIsDocument('/auth/student/list.pl?lang=cz', signal).then(parseNotebook);

export const notebookQuery = (uid: string): Query<NotebookSubject[]> => ({ key: personalKey(uid, 'notebook:v1'), fetch: fetchNotebook, fresh: 20 * 60_000 });
export const useNotebook = (uid: string) => useQuery(notebookQuery(uid));
