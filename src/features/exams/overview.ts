// Pure helpers that shape the parsed term lists for the view: subject groups, the counts in the
// header and compact labels.
import type { ExamList, ExamTerm } from './parse';
import { registrationWindow, soonLabel, toDate } from './time';

export const isFull = (t: ExamTerm) => t.capacity !== undefined && t.taken !== undefined && t.taken >= t.capacity;

/** IS would let you register for this term right now (it may still ask you to confirm a swap). */
export const isOpenNow = (t: ExamTerm, now: Date) =>
  t.suitable !== false && !isFull(t) && registrationWindow(t.regFrom, t.regTo, now).state === 'open';

/** Open now and registration ends within 24 hours. */
export const closesSoon = (t: ExamTerm, now: Date) => isOpenNow(t, now) && !!t.regTo && !!soonLabel(toDate(t.regTo), now);

export type Group = { key: string; code: string; subject: string; terms: ExamTerm[] };

export const subjectKey = (t: Pick<ExamTerm, 'code' | 'subject'>) => t.code || t.subject;

/** Terms arrive sorted by date, so groups come out ordered by their earliest term. */
export function groupBySubject(terms: ExamTerm[]): Group[] {
  const map = new Map<string, Group>();
  for (const t of terms) {
    const key = subjectKey(t);
    if (!map.has(key)) map.set(key, { key, code: t.code, subject: t.subject, terms: [] });
    map.get(key)!.terms.push(t);
  }
  return [...map.values()];
}

/** 'EBC-ALG' → 'ALG'. The faculty prefix is the same for all of a student's subjects. */
export function shortCode(code: string): string {
  const m = code.match(/^[A-Z]{2,4}-(.+)$/);
  return m ? m[1] : code;
}

const ATTEMPT_SHORT: Record<string, string> = { '1. opravný': '1. opr.', '2. opravný': '2. opr.', '3. opravný': '3. opr.' };

/** ['řádný', '1. opravný', '2. opravný'] → 'řádný, 1. opr., 2. opr.'; a single attempt stays spelled out. */
export function attemptsLabel(attempts: string[]): string {
  if (attempts.length < 2) return attempts.join('');
  return attempts.map((a) => ATTEMPT_SHORT[a] ?? a).join(', ');
}

export type Summary = {
  registered: number;
  next: ExamTerm | undefined;
  openNow: number;
  closingSoon: number;
  /** Listed under "Kam se mohu přihlásit?" but not open for you now (full, unsuitable, outside the window). */
  notOpen: number;
  blocked: number;
};

export function summarize(list: ExamList, now: Date): Summary {
  const open = list.available.filter((t) => isOpenNow(t, now));
  return {
    registered: list.registered.length,
    next: list.registered.find((t) => toDate(t.start) > now),
    openNow: open.length,
    closingSoon: open.filter((t) => closesSoon(t, now)).length,
    notOpen: list.available.length - open.length,
    blocked: list.blocked.length,
  };
}
