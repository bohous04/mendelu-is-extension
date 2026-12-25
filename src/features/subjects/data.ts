// Fetchers (IS → parsed data) and pure derivations used by the subjects views.
import { loadQuery, personalKey, type Query } from '../../lib/cache';
import { fetchIsDocument, isBackground, SessionExpiredError } from '../../lib/is';
import type { Term, TermList } from '../../lib/terms';
import { syllabusPageQuery } from '../../lib/passrate';
import { EVENT_KIND, type AttendanceStatus, type NotebookSubject } from '../../lib/notebook';
import {
  parseAssessment,
  parseEindex,
  parseStudyInfo,
  parseSubmissions,
  parseTests,
  resultState,
  type EindexRow,
  type Sheet,
  type StudyInfo,
  type Submission,
  type TestResult,
} from './parse';

export type Subject = EindexRow & Omit<NotebookSubject, 'id' | 'code' | 'name'>;
/** What IS says about the current period: e-index rows and totals, study info. */
export type Core = { period: string; study: string; info: StudyInfo; stats: ReturnType<typeof parseEindex>['stats']; rows: EindexRow[] };
/** Core with the teacher's notebook joined in. */
export type Semester = Omit<Core, 'rows'> & { subjects: Subject[] };

const MIN = 60_000;
/** Cache key of the e-index core, shared by Předměty and Zkoušky. */
const coreKey = (uid: string) => personalKey(uid, 'subjects:core:v2');

const MAX_AGE = { core: 20 * MIN, submissions: 20 * MIN, syllabi: 3 * 24 * 60 * MIN, assessment: 20 * MIN };

export const coreQuery = (uid: string): Query<Core> => ({ key: coreKey(uid), fetch: fetchCore, fresh: MAX_AGE.core });

/** Where the student's classmate lists are (links only, no names): they change with the timetable, rarely. */
export const submissionsQuery = (uid: string): Query<Submission[]> => ({
  key: personalKey(uid, 'subjects:submissions:v2'),
  fetch: fetchSubmissions,
  fresh: MAX_AGE.submissions,
});

// Keys carry the subject ids, so a new period (other subjects) never shows stale per-subject data.
export const syllabiQuery = (uid: string, subjects: Pick<Subject, 'id'>[], first?: string) => {
  const ids = subjects.map((s) => s.id);
  return { key: personalKey(uid, `subjects:syllabi:v2:${ids.join(',')}`), fetch: fetchSyllabi(uid, ids, first), fresh: MAX_AGE.syllabi } satisfies Query<unknown>;
};

export const assessmentsQuery = (uid: string, subjects: Subject[]) => ({
  key: personalKey(uid, `subjects:assessment:v1:${subjects.map((s) => s.id).join(',')}`),
  fetch: fetchAssessments(subjects),
  fresh: MAX_AGE.assessment,
}) satisfies Query<unknown>;

/** E-index is the enrolment record; the teacher's notebook adds timetable events, attendance and links. */
export function joinSubjects(rows: EindexRow[], notebook: NotebookSubject[]): Subject[] {
  const byId = new Map(notebook.map((n) => [n.id, n]));
  return rows.map((row) => {
    const n = byId.get(row.id);
    return {
      ...row,
      events: n?.events ?? [],
      folderHref: n?.folderHref ?? null,
      assessmentHref: n?.assessmentHref ?? null,
      autoHref: n?.autoHref ?? null,
      testsHref: n?.testsHref ?? null,
    };
  });
}

async function fetchCore(signal: AbortSignal): Promise<Core> {
  const [eindex, info] = await Promise.all([
    fetchIsDocument('/auth/student/pruchod_studiem.pl?lang=cz', signal).then(parseEindex),
    fetchIsDocument('/auth/student/studium.pl?lang=cz', signal).then(parseStudyInfo),
  ]);
  return { period: eindex.period, study: eindex.study, info, stats: eindex.stats, rows: eindex.rows };
}

const fetchSubmissions = (signal: AbortSignal): Promise<Submission[]> =>
  fetchIsDocument('/auth/student/odevzdavarny.pl?lang=cz', signal).then(parseSubmissions);

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** One failed subject must not hide the others, so errors are kept per subject and shown next to it. */
export type PerSubject<T> = Record<string, { ok: T } | { error: string }>;

async function perSubject<T>(ids: string[], fn: (id: string) => Promise<T>, signal: AbortSignal): Promise<PerSubject<T>> {
  const results = await mapLimit(ids, 4, async (id) => {
    try {
      return [id, { ok: await fn(id) }] as const;
    } catch (e) {
      if (signal.aborted || e instanceof SessionExpiredError) throw e;
      return [id, { error: (e as Error).message }] as const;
    }
  });
  return Object.fromEntries(results);
}

/** `first` (the subject open in the detail view) is fetched before the others. */
const fetchSyllabi = (uid: string, ids: string[], first?: string) => (signal: AbortSignal) => {
  const order = first && ids.includes(first) ? [first, ...ids.filter((id) => id !== first)] : ids;
  return perSubject(
    order,
    async (id) => {
      const syllabus = (await loadQuery(syllabusPageQuery(uid, id), signal, isBackground(signal)))?.syllabus;
      if (!syllabus) throw new Error('Sylabus: stránka nerozpoznána');
      return syllabus;
    },
    signal,
  );
};

export type Assessment = { sheets: Sheet[] | null; tests: TestResult[] | null };

const fetchAssessments = (subjects: Subject[]) => (signal: AbortSignal) => {
  const byId = new Map(subjects.map((s) => [s.id, s]));
  const ids = subjects.filter((s) => s.assessmentHref || s.testsHref).map((s) => s.id);
  return perSubject<Assessment>(
    ids,
    async (id) => {
      const s = byId.get(id)!;
      const [sheets, tests] = await Promise.all([
        s.assessmentHref ? fetchIsDocument(s.assessmentHref, signal).then(parseAssessment) : null,
        s.testsHref ? fetchIsDocument(s.testsHref, signal).then(parseTests) : null,
      ]);
      return { sheets, tests };
    },
    signal,
  );
};

// ---------------------------------------------------------------- derivations (pure)

export type Status =
  | { kind: 'passed'; result: string; grade: string | null; date: string }
  | { kind: 'failed'; result: string; grade: string | null; attempt: number | null; date: string }
  | { kind: 'granted' }
  | { kind: 'result'; result: string }
  | { kind: 'registered'; term: Term; more: number; retry: boolean }
  | { kind: 'open'; next: Term; count: number }
  | { kind: 'waiting' };

/** True when the teacher's credit sheet ("Zápočet") already says "započteno". */
export function creditGranted(a: Assessment | undefined): boolean {
  return !!a?.sheets?.some((s) => s.kind === 'result' && /zápočet/i.test(s.name) && /^započteno/i.test(s.result));
}

/** A credit-only subject is effectively done once the sheet says so, even before the e-index entry. */
export function grantedBeforeEindex(subject: Subject, a: Assessment | undefined): boolean {
  return subject.completion === 'zap' && resultState(subject) === 'pending' && creditGranted(a);
}

/**
 * grantedBeforeEindex for the credit summary: null while the credit sheet of a subject whose credit could
 * already be granted is not known (still loading, or it failed), so it is never guessed as "not granted".
 */
export function grantedState(subject: Subject, assessments: PerSubject<Assessment> | undefined): boolean | null {
  if (subject.completion !== 'zap' || resultState(subject) !== 'pending' || !subject.assessmentHref) return false;
  const entry = assessments?.[subject.id];
  if (!entry || 'error' in entry) return null;
  return creditGranted(entry.ok);
}

/** The one thing the student should know about a subject right now. `now` is Prague wall time "YYYY-MM-DDTHH:MM". */
export function subjectStatus(subject: Subject, terms: TermList | undefined, now: string, assessment?: Assessment): Status {
  const state = resultState(subject);
  if (state === 'passed') return { kind: 'passed', result: subject.result, grade: subject.grade, date: subject.resultDate };
  const registered = terms ? upcoming(terms.registered, subject.id, now) : [];
  if (registered.length) return { kind: 'registered', term: registered[0], more: registered.length - 1, retry: state === 'failed' };
  if (state === 'failed') return { kind: 'failed', result: subject.result, grade: subject.grade, attempt: subject.attempt, date: subject.resultDate };
  if (state === 'other') return { kind: 'result', result: subject.result };
  if (grantedBeforeEindex(subject, assessment)) return { kind: 'granted' };
  const open = terms ? upcoming(terms.available, subject.id, now) : [];
  if (open.length) return { kind: 'open', next: open[0], count: open.length };
  return { kind: 'waiting' };
}

/** "zkouška(písemná)", "zkouška (e-test)" → "zkouška": the kind of a term without its form. */
export const termKind = (kind: string) => kind.replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase();

export type SubjectTerms = {
  registered: Term[];
  /** Open terms of kinds the student is not registered for yet. */
  open: Term[];
  /** Open terms of a kind the student already has a term for (other dates of the same test). */
  alternatives: Term[];
  closed: Term[];
};

/** Terms of one subject that have not started yet, soonest first. */
const upcoming = (terms: Term[], subjectId: string, now: string) =>
  terms.filter((t) => t.subjectId === subjectId && t.start >= now).sort((a, b) => a.start.localeCompare(b.start));

/** Upcoming terms of one subject, sorted, split by what the student can do with them. */
export function subjectTerms(subjectId: string, terms: TermList, now: string): SubjectTerms {
  const registered = upcoming(terms.registered, subjectId, now);
  const have = new Set(registered.map((t) => termKind(t.kind)));
  const open = upcoming(terms.available, subjectId, now);
  return {
    registered,
    open: open.filter((t) => !have.has(termKind(t.kind))),
    alternatives: open.filter((t) => have.has(termKind(t.kind))),
    closed: upcoming(terms.blocked, subjectId, now),
  };
}

export type CreditSummary = {
  enrolled: number | null;
  obtained: number | null;
  /**
   * Credits of credit-only subjects the teacher already marked "započteno", not yet in the e-index.
   * null when one of those subjects has unknown credits (its syllabus did not load) or when it is not
   * known yet whether a subject's credit is granted: never counted as 0.
   */
  granted: number | null;
  grantedSubjects: string[];
  /** Still to earn: enrolled − obtained − granted; null while any of them is unknown. */
  remaining: number | null;
  /** Remaining credits by completion type, with how many subjects carry them (0-credit subjects left out); empty while granted is unknown. */
  byKind: { kind: Subject['completion']; credits: number; subjects: number }[];
};

/**
 * Semester credits as the student experiences them mid-semester. `credits` is per subject from the
 * syllabus (null while unknown); `granted` says whether the subject's credit is already given (null while unknown).
 */
export function creditSummary(
  items: { subject: Subject; credits: number | null; granted: boolean | null }[],
  stats: Core['stats'],
): CreditSummary {
  const open = items.filter((i) => resultState(i.subject) !== 'passed');
  const grantedItems = open.filter((i) => i.granted);
  const unknown = open.some((i) => i.granted === null) || grantedItems.some((i) => i.credits === null);
  const granted = unknown ? null : grantedItems.reduce((a, i) => a + i.credits!, 0);
  const left = unknown ? [] : open.filter((i) => !i.granted && i.credits !== null && i.credits > 0);
  const byKind = (['zk', 'kz', 'zap', 'zak', 'other'] as const)
    .map((kind) => {
      const of = left.filter((i) => i.subject.completion === kind);
      return { kind, credits: of.reduce((a, i) => a + i.credits!, 0), subjects: of.length };
    })
    .filter((k) => k.credits > 0);
  const { enrolled, obtained } = stats;
  return {
    enrolled,
    obtained,
    granted,
    grantedSubjects: grantedItems.map((i) => i.subject.name),
    remaining: enrolled !== null && obtained !== null && granted !== null ? Math.max(0, enrolled - obtained - granted) : null,
    byKind,
  };
}

export type AttendanceSummary ={ attended: number; absent: number; excused: number; recorded: number; total: number; dots: { date: string; status: AttendanceStatus; event: string }[] };

const ATTENDED: AttendanceStatus[] = ['present', 'late', 'early', 'elsewhere'];

/** Attendance over the events the teacher actually records (lectures usually have none). */
export function attendance(subject: Pick<Subject, 'events'>): AttendanceSummary | null {
  const tracked = subject.events.filter((e) => e.occurrences.some((o) => o.status !== 'none'));
  if (!tracked.length) return null;
  const dots = tracked
    .flatMap((e) => e.occurrences.map((o) => ({ ...o, event: e.label })))
    .sort((a, b) => a.date.localeCompare(b.date));
  const count = (pred: (s: AttendanceStatus) => boolean) => dots.filter((d) => pred(d.status)).length;
  return {
    attended: count((s) => ATTENDED.includes(s)),
    absent: count((s) => s === 'absent' || s === 'excluded'),
    excused: count((s) => s === 'excused'),
    recorded: count((s) => s !== 'none'),
    total: dots.length,
    dots,
  };
}

/** Compact facts from the continuous-assessment sheets and e-tests, for the list. */
export function assessmentFacts(a: Assessment | undefined): { label: string; value: string }[] {
  if (!a) return [];
  const facts: { label: string; value: string }[] = [];
  for (const s of a.sheets ?? []) {
    if (s.kind === 'points' && s.total !== null) facts.push({ label: s.name, value: `${fmtNum(s.total)} b.` });
    if (s.kind === 'result' && s.result) facts.push({ label: s.name, value: s.result });
  }
  const tests = (a.tests ?? []).filter((t) => t.points !== null && t.max !== null);
  if (tests.length) {
    const got = tests.reduce((sum, t) => sum + t.points!, 0);
    const max = tests.reduce((sum, t) => sum + t.max!, 0);
    facts.push({ label: tests.length === 1 ? 'Test' : `Testy (${tests.length})`, value: `${fmtNum(got)} z ${fmtNum(max)} b.` });
  }
  return facts;
}

export const fmtNum = (n: number) => n.toLocaleString('cs-CZ', { maximumFractionDigits: 2 });

const WEEKDAYS = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so'];

/** "2026-12-16T09:00" → "st 16. 12. 9:00" */
export function fmtTermDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return iso;
  const day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay();
  return `${WEEKDAYS[day]} ${Number(m[3])}. ${Number(m[2])}. ${Number(m[4])}:${m[5]}`;
}

/** An IS deadline ("08.11.2026 23:59" or a bare date) as fmtTermDate writes dates; unrecognised text as it is. */
export function fmtDeadline(s: string): string {
  const iso = isoDeadline(s);
  if (iso.includes('T')) return fmtTermDate(iso);
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return s;
  const day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay();
  return `${WEEKDAYS[day]} ${Number(m[3])}. ${Number(m[2])}.`;
}

/** Days from `now` to the start of `iso` (calendar days, local). */
export function daysUntil(iso: string, now: string): number {
  const d = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((d(iso) - d(now)) / 86_400_000);
}

/** "Cv Čt 13.00-14.50 Q07 Každý týden" → "Cvičení · čt 13:00–14:50 · Q07 · každý týden" */
export function prettyEvent(label: string): string {
  const m = label.match(/^(\S+)\s+(\S+)\s+(\d{1,2})\.(\d{2})-(\d{1,2})\.(\d{2})\s+(.*?)\s*(Každý týden|L|S)?$/);
  if (!m) return label;
  const freq = m[8] === 'L' ? 'lichý týden' : m[8] === 'S' ? 'sudý týden' : m[8] ? 'každý týden' : '';
  return [EVENT_KIND[m[1]] ?? m[1], `${m[2].toLowerCase()} ${m[3]}:${m[4]}–${m[5]}:${m[6]}`, m[7], freq].filter(Boolean).join(' · ');
}

/** "08.11.2026 23:59" → "2026-11-08T23:59"; a deadline without a time stays a bare date. */
export function isoDeadline(s: string): string {
  const m = s.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!m) return s;
  const date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return m[4] ? `${date}T${m[4].padStart(2, '0')}:${m[5]}` : date;
}

export function syllabusHref(id: string) {
  // The id of an unknown subject comes from the address bar (#predmety:<id>), so it must not add IS parameters.
  return `/auth/katalog/syllabus.pl?predmet=${encodeURIComponent(id)};lang=cz`;
}
