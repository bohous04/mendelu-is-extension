// Pure helpers that shape the parsed term lists for the view: terms per subject, the counts in the
// header and compact labels.
import type { Term, TermList, TermSection } from '../../lib/terms';
import type { EindexRow } from '../subjects/parse';
import { COMPLETION } from '../subjects/parse';
import { reasonItems } from './reasons';
import { hm, registrationWindow, soonLabel, toDate } from './time';

export const isFull = (t: Term) => t.capacity !== undefined && t.taken !== undefined && t.taken >= t.capacity;

/** IS would let you register for this term right now (it may still ask you to confirm a swap). */
export const isOpenNow = (t: Term, now: Date) =>
  t.suitable !== false && !isFull(t) && registrationWindow(t.regFrom, t.regTo, now).state === 'open';

/** Open now and registration ends within 24 hours. */
export const closesSoon = (t: Term, now: Date) => isOpenNow(t, now) && !!t.regTo && !!soonLabel(toDate(t.regTo), now);

export const subjectKey = (t: Pick<Term, 'code' | 'subject'>) => t.code || t.subject;

/** 'zápočet - průběžný' → 'Zápočet – průběžný' */
export function kindText(kind: string): string {
  const k = kind.replace(/\s+-\s+/g, ' – ');
  return k.charAt(0).toUpperCase() + k.slice(1);
}

/** 'Zkouška, písemná'; a part IS does not state is left out. */
export const kindLabel = (t: Pick<Term, 'kind' | 'form'>) => kindText([t.kind, t.form].filter(Boolean).join(', '));

/** 'Algoritmizace · Průběžný test 1', or the subject alone when IS gives no kind. */
export const termTitle = (t: Pick<Term, 'subject' | 'kind'>) => [t.subject, kindText(t.kind)].filter(Boolean).join(' · ');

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

/** One row of the view: a subject and one kind of term (zkouška, zápočet, průběžný test 1, ...). */
export type ExamGroup = {
  key: string;
  code: string;
  subject: string;
  /** 'zkouška', 'průběžný test 1', ... as IS names it. */
  kind: string;
  /** The form when every term of the group states the same one. */
  form: string | undefined;
  entries: SubjectEntry[];
};

/**
 * One row per subject and kind of term, with every term IS lists for it (registered, available and
 * blocked together) sorted by start. Kinds the student holds no term of while some are still free come
 * first; within each part rows are ordered by subject, then kind.
 */
export function examGroups(list: TermList, now: Date): ExamGroup[] {
  const map = new Map<string, ExamGroup>();
  for (const section of ['registered', 'available', 'blocked'] as const) {
    for (const t of list[section]) {
      const key = `${subjectKey(t)}|${t.kind}`;
      let g = map.get(key);
      if (!g) map.set(key, (g = { key, code: t.code, subject: t.subject, kind: t.kind, form: t.form, entries: [] }));
      else if (g.form !== t.form) g.form = undefined;
      g.entries.push({ t, section });
    }
  }
  const out = [...map.values()];
  for (const g of out) g.entries.sort((a, b) => a.t.start.localeCompare(b.t.start));
  const need = new Map(out.map((g) => [g, needsTerm(g, now)]));
  return out.sort((a, b) => Number(need.get(b)) - Number(need.get(a)) || a.subject.localeCompare(b.subject, 'cs') || a.kind.localeCompare(b.kind, 'cs'));
}

/**
 * The student is registered for a term of this kind, upcoming or already written: what IS's one-click
 * link does next to a written (maybe not yet graded) term is unknown, so either one keeps it in IS.
 */
export const holdsTerm = (g: ExamGroup) => g.entries.some((e) => e.section === 'registered');

/**
 * The held term a free term of the row can be swapped for from IS+ (src/lib/registration.ts): the row's only
 * registered term, still ahead and still open for leaving (IS links its registration page for it and the
 * unregistration deadline, if any, has not passed). With more than one, a written one or one that cannot be
 * left, the swap stays in IS.
 */
export function swapSource(g: ExamGroup, now: Date): Term | undefined {
  const mine = g.entries.filter((e) => e.section === 'registered');
  if (mine.length !== 1) return undefined;
  const t = mine[0].t;
  return t.hasApp && toDate(t.start) > now && (!t.unregTo || toDate(t.unregTo) > now) ? t : undefined;
}

/** The student holds no term of this kind and some are still free to register. */
export const needsTerm = (g: ExamGroup, now: Date) => !holdsTerm(g) && g.entries.some((e) => e.section === 'available' && isOpenNow(e.t, now) && wallStart(e) > now);

const wallStart = (e: SubjectEntry) => toDate(e.t.start);

const NOT_YET = 'Přihlašování ještě nezačalo';

/**
 * "Přihlásit automaticky" makes sense for this term: it is not the student's, its registration has not opened yet,
 * it is not full, and the student holds no term of the kind. When IS gives a reason the term is closed, that
 * reason must be the not-yet-open one only (no credit or a retake-only term would stay closed at the opening).
 */
export function canArm(e: SubjectEntry, g: ExamGroup, now: Date, reason: string[] | null | undefined): boolean {
  if (e.section === 'registered' || holdsTerm(g) || isFull(e.t) || wallStart(e) <= now) return false;
  if (registrationWindow(e.t.regFrom, e.t.regTo, now).state !== 'notYet') return false;
  return !reason || reasonItems(reason).every((r) => r.label === NOT_YET);
}

/**
 * The line said once for a held kind: the upcoming terms the student has, or, when all of them are
 * over, that they were written, and what the link to IS is for. While a held term is still ahead, the
 * free terms each offer a swap (Přehlásit), and a retake cannot be registered for yet: IS opens opravný
 * terms only once the řádný one has its result.
 */
export function heldLine(g: ExamGroup, now: Date): { text: string; link?: string; retake?: string } {
  const mine = g.entries.filter((e) => e.section === 'registered').map(wallStart);
  const upcoming = mine.filter((d) => d > now);
  if (upcoming.length) {
    const line = { text: `Máš ${upcoming.map((d) => `${d.getDate()}. ${d.getMonth() + 1}. ${hm(d)}`).join(', ')} · jinam se přesuneš tlačítkem Přehlásit` };
    const retakes = upcoming.length === mine.length && g.entries.some((e) => e.section !== 'registered' && e.t.attempts.some(isRetake));
    return retakes ? { ...line, retake: 'Opravný si zapíšeš až po výsledku řádného.' } : line;
  }
  const days = mine.map((d) => `${d.getDate()}. ${d.getMonth() + 1}.`).join(', ');
  return { text: mine.length > 1 ? `Zapsané termíny ${days} už proběhly` : `Zapsaný termín ${days} už proběhl`, link: 'na další se přihlásíš v IS' };
}

const isRetake = (attempt: string) => /opravný/.test(attempt);

/**
 * zapsáno / volno / plno / nelze as each term card shows it, and 'held': free, but the student holds
 * another term of the kind, so moving there is a swap.
 */
export type TermState = 'registered' | 'open' | 'held' | 'full' | 'closed';

export function termState(e: SubjectEntry, now: Date, holds: boolean): TermState {
  if (e.section === 'registered') return 'registered';
  if (isFull(e.t)) return 'full';
  if (e.section !== 'available' || !isOpenNow(e.t, now)) return 'closed';
  return holds ? 'held' : 'open';
}

const SHORT_ATTEMPT: Record<string, string> = { 'řádný': 'řádný', '1. opravný': '1. opr.', '2. opravný': '2. opr.', '3. opravný': '3. opr.' };

/** 'řádný + 1. opr.' */
export const attemptLabel = (attempts: string[]) => (attempts.length ? attempts.map((a) => SHORT_ATTEMPT[a] ?? a).join(' + ') : 'bez určení');

export type ChipRows = {
  /** The chips shown in the collapsed row, by attempt; the label is left out when there is one group. */
  groups: { label: string | undefined; chips: SubjectEntry[] }[];
  /** Past, full and closed terms, shown only as "+N dalších". */
  more: number;
};

export function chipRows(g: ExamGroup, now: Date): ChipRows {
  const holds = holdsTerm(g);
  const byAttempt = new Map<string, SubjectEntry[]>();
  let more = 0;
  for (const e of g.entries) {
    const state = termState(e, now, holds);
    if (wallStart(e) <= now || state === 'full' || state === 'closed') {
      more++;
      continue;
    }
    const label = attemptLabel(e.t.attempts);
    byAttempt.set(label, [...(byAttempt.get(label) ?? []), e]);
  }
  const groups = [...byAttempt].map(([label, chips]) => ({ label: byAttempt.size > 1 ? label : undefined, chips }));
  return { groups, more };
}

/**
 * A row's terms as its strip of cards shows them: those still ahead by date (what the student acts on comes into
 * view first), then those that are over, latest first.
 */
export function termStrip(g: ExamGroup, now: Date): { ahead: SubjectEntry[]; over: SubjectEntry[] } {
  const ahead = g.entries.filter((e) => wallStart(e) > now);
  const over = g.entries.filter((e) => wallStart(e) <= now).reverse();
  return { ahead, over };
}

/** Registration for a term of the row ends within 24 hours, and the student holds no term of it yet. */
export const groupClosesSoon = (g: ExamGroup, now: Date) =>
  !g.entries.some((e) => e.section === 'registered') && g.entries.some((e) => e.section === 'available' && closesSoon(e.t, now));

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
