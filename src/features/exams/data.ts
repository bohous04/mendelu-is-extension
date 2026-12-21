// Fetching exam data from IS. Read-only: the list page, term details and the "why can't I register"
// page. Links that the student clicks (registration app) are built here too, but never fetched.
import { personalKey, type Query } from '../../lib/cache';
import { fetchIsDocument, SessionExpiredError } from '../../lib/is';
import { termInfoUrl, termQuery, type TermList } from '../../lib/terms';
import { parseBlockReason, parseTermDetail, type TermDetail } from './parse';

const IS = 'https://is.mendelu.cz';

/** IS registration app for one term: the student reviews and confirms the (un)registration there. */
export const appUrl = (list: TermList, id: string) => `${IS}/auth/student/terminy_prihlaseni.pl?${termQuery(list, id)}`;
export const reasonUrl = (list: TermList, id: string) => `${IS}/auth/student/terminy_seznam.pl?${termQuery(list, id)};zobraz_duvod=1`;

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

export function extrasBasis(list: TermList): string {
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

/** Term details and block reasons of `list`; they belong to its terms (see extrasBasis). */
export const extrasQuery = (uid: string, list: TermList): Query<Extras> => ({
  key: personalKey(uid, 'exams:extras:v1'),
  fetch: (signal) => fetchExtras(list, signal),
  fresh: 60 * 60_000,
});

/**
 * One term's detail, for a term the student does not hold (registered terms come with the extras): read only
 * once its card has come into view (Zkoušky's TermCard), one request per term, so a full term list never costs a
 * request for every term at once.
 */
export const termDetailQuery = (uid: string, list: TermList, id: string): Query<TermDetail> => ({
  key: personalKey(uid, `exams:term:v1:${id}`),
  fetch: (signal) => fetchIsDocument(termInfoUrl(list, id), signal).then(parseTermDetail),
  fresh: 60 * 60_000,
});

async function fetchExtras(list: TermList, signal: AbortSignal): Promise<Extras> {
  const out: Extras = { basis: extrasBasis(list), details: {}, reasons: {} };
  const jobs = [
    ...list.registered.map((t) => async () => {
      out.details[t.id] = await attempt(() => fetchIsDocument(termInfoUrl(list, t.id), signal).then(parseTermDetail));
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
