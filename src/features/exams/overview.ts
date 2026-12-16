// Pure helpers that shape the parsed term lists for the view: terms per subject, the counts in the
// header and compact labels.
import type { Term, TermList, TermSection } from '../../lib/terms';
import type { EindexRow } from '../subjects/parse';
import { COMPLETION } from '../subjects/parse';
import { registrationWindow, soonLabel, toDate } from './time';

export const isFull = (t: Term) => t.capacity !== undefined && t.taken !== undefined && t.taken >= t.capacity;

/** IS would let you register for this term right now (it may still ask you to confirm a swap). */
export const isOpenNow = (t: Term, now: Date) =>
  t.suitable !== false && !isFull(t) && registrationWindow(t.regFrom, t.regTo, now).state === 'open';

/** Open now and registration ends within 24 hours. */
export const closesSoon = (t: Term, now: Date) => isOpenNow(t, now) && !!t.regTo && !!soonLabel(toDate(t.regTo), now);

export const subjectKey = (t: Pick<Term, 'code' | 'subject'>) => t.code || t.subject;

export type SubjectEntry = { t: Term; section: TermSection };
export type SubjectTerms = { key: string; code: string; subject: string; subjectId: string | undefined; entries: SubjectEntry[] };

/**
 * One item per subject with every term IS lists for it (registered, available and blocked together),
 * sorted by start. Subjects are ordered by name, so the list does not reshuffle as terms come and go.
 */
export function subjectsWithTerms(list: TermList): SubjectTerms[] {
  const map = new Map<string, SubjectTerms>();
  for (const section of ['registered', 'available', 'blocked'] as const) {
    for (const t of list[section]) {
      const key = subjectKey(t);
      let s = map.get(key);
      if (!s) map.set(key, (s = { key, code: t.code, subject: t.subject, subjectId: undefined, entries: [] }));
      s.subjectId ??= t.subjectId;
      s.entries.push({ t, section });
    }
  }
  const out = [...map.values()];
  for (const s of out) s.entries.sort((a, b) => a.t.start.localeCompare(b.t.start));
  return out.sort((a, b) => a.subject.localeCompare(b.subject, 'cs'));
}

/** A term of the subject the student could register for now, with registration ending within 24 hours. */
export const subjectClosesSoon = (s: SubjectTerms, now: Date) => s.entries.some((e) => e.section === 'available' && closesSoon(e.t, now));

/** The earliest term (by start) that matches, with its subject. */
export function firstMatch(subjects: SubjectTerms[], match: (e: SubjectEntry) => boolean): { s: SubjectTerms; e: SubjectEntry } | undefined {
  let best: { s: SubjectTerms; e: SubjectEntry } | undefined;
  for (const s of subjects) {
    const e = s.entries.find(match);
    if (e && (!best || e.t.start < best.e.t.start)) best = { s, e };
  }
  return best;
}

/** 'EBC-ALG' → 'ALG'. The faculty prefix is the same for all of a student's subjects. */
export function shortCode(code: string): string {
  const m = code.match(/^[A-Z]{2,4}-(.+)$/);
  return m ? m[1] : code;
}

export type AttemptIcon = 'radny' | 'opravny1' | 'opravny2';
const ATTEMPT_ICON: Record<string, AttemptIcon> = { 'řádný': 'radny', '1. opravný': 'opravny1', '2. opravný': 'opravny2' };

/** The attempts that have an icon; any other attempt IS names (3. opravný, povinný, ...) is shown as text. */
export const attemptIcon = (attempt: string): AttemptIcon | undefined => ATTEMPT_ICON[attempt];

export type Summary = {
  registered: number;
  next: Term | undefined;
  openNow: number;
  closingSoon: number;
  /** Listed under "Kam se mohu přihlásit?" but not open for you now (full, unsuitable, outside the window). */
  notOpen: number;
  blocked: number;
};

export function summarize(list: TermList, now: Date): Summary {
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

/**
 * How the subject ends, from the e-index row (column "Uk.") with the subject's IS id. The term list does
 * not say it; without a matching row there is no type to show.
 */
export function subjectEnding(subjectId: string | undefined, rows: Pick<EindexRow, 'id' | 'completion' | 'completionCode'>[] | undefined): string | undefined {
  const row = subjectId ? rows?.find((r) => r.id === subjectId) : undefined;
  if (!row) return undefined;
  return row.completion === 'other' ? row.completionCode || undefined : COMPLETION[row.completion].label;
}
