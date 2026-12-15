// Fetching exam data from IS. Read-only: the list page, term details and the "why can't I register"
// page. Links that the student clicks (registration app) are built here too, but never fetched.
import { fetchIsDocument, SessionExpiredError } from '../../lib/is';
import { parseBlockReason, parseExamList, parseTermDetail, type ExamList, type TermDetail } from './parse';

const IS = 'https://is.mendelu.cz';
export const EXAMS_PAGE = `${IS}/auth/student/terminy_seznam.pl?lang=cz`;

function q(list: Pick<ExamList, 'studium' | 'obdobi'>, termId: string): string {
  return [`termin=${termId}`, list.studium && `studium=${list.studium}`, list.obdobi && `obdobi=${list.obdobi}`, 'lang=cz']
    .filter(Boolean)
    .join(';');
}

/** IS registration app for one term: the student reviews and confirms the (un)registration there. */
export const appUrl = (list: ExamList, id: string) => `${IS}/auth/student/terminy_prihlaseni.pl?${q(list, id)}`;
export const detailUrl = (list: ExamList, id: string) => `${IS}/auth/student/terminy_info.pl?${q(list, id)}`;
export const reasonUrl = (list: ExamList, id: string) => `${IS}/auth/student/terminy_seznam.pl?${q(list, id)};zobraz_duvod=1`;

export function fetchExamList(signal: AbortSignal): Promise<ExamList> {
  return fetchIsDocument(EXAMS_PAGE, signal).then(parseExamList);
}

/**
 * Per-term additions that need one request each: duration, full teacher name and note for registered
 * terms, the blocking reason for terms IS explains. A failed item is stored as null so the UI can say
 * so; an expired session or an abort fails the whole run.
 */
export type Extras = {
  /** Which term ids these extras were fetched for. */
  basis: string;
  details: Record<string, TermDetail | null>;
  reasons: Record<string, string[] | null>;
};

export function extrasBasis(list: ExamList): string {
  const reasons = [...list.available, ...list.blocked].filter((t) => t.hasReason).map((t) => t.id);
  return `d:${list.registered.map((t) => t.id).join(',')}|r:${reasons.join(',')}`;
}

async function pool<T>(items: T[], limit: number, run: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await run(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

export async function fetchExtras(list: ExamList, signal: AbortSignal): Promise<Extras> {
  const out: Extras = { basis: extrasBasis(list), details: {}, reasons: {} };
  const jobs = [
    ...list.registered.map((t) => async () => {
      out.details[t.id] = await attempt(() => fetchIsDocument(detailUrl(list, t.id), signal).then(parseTermDetail));
    }),
    ...[...list.available, ...list.blocked]
      .filter((t) => t.hasReason)
      .map((t) => async () => {
        out.reasons[t.id] = await attempt(() => fetchIsDocument(reasonUrl(list, t.id), signal).then(parseBlockReason));
      }),
  ];
  // IS is slow under load; three parallel requests keep a full run at a few seconds without hammering it.
  await pool(jobs, 3, (job) => job());
  return out;
}

async function attempt<T>(f: () => Promise<T>): Promise<T | null> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof SessionExpiredError || (e instanceof DOMException && e.name === 'AbortError')) throw e;
    return null;
  }
}
