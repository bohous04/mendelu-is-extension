// Fetchers (IS → parsed data) and pure derivations used by the subjects views.
import { fetchIsDocument, SessionExpiredError } from '../../lib/is';
import {
  EVENT_KIND,
  parseAssessment,
  parseEindex,
  parseFolder,
  parseNotebook,
  parseStudyInfo,
  parseSubmissions,
  parseSyllabus,
  parseTerms,
  parseTests,
  resultState,
  type AttendanceStatus,
  type EindexRow,
  type FileEntry,
  type NotebookSubject,
  type Sheet,
  type StudyInfo,
  type Submission,
  type Term,
  type TestResult,
} from './parse';

export type Subject = EindexRow & Omit<NotebookSubject, 'id' | 'code' | 'name'>;
export type Core = { period: string; study: string; info: StudyInfo; stats: ReturnType<typeof parseEindex>['stats']; subjects: Subject[] };

const MIN = 60_000;
export const MAX_AGE = { core: 20 * MIN, terms: 10 * MIN, submissions: 20 * MIN, syllabi: 3 * 24 * 60 * MIN, assessment: 20 * MIN, folder: 60 * MIN };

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

export async function fetchCore(signal: AbortSignal): Promise<Core> {
  const [eindex, notebook, info] = await Promise.all([
    fetchIsDocument('/auth/student/pruchod_studiem.pl?lang=cz', signal).then(parseEindex),
    fetchIsDocument('/auth/student/list.pl?lang=cz', signal).then(parseNotebook),
    fetchIsDocument('/auth/student/studium.pl?lang=cz', signal).then(parseStudyInfo),
  ]);
  return { period: eindex.period, study: eindex.study, info, stats: eindex.stats, subjects: joinSubjects(eindex.rows, notebook) };
}

export const fetchTerms = (signal: AbortSignal): Promise<Term[]> =>
  fetchIsDocument('/auth/student/terminy_seznam.pl?lang=cz', signal).then(parseTerms);

export const fetchSubmissions = (signal: AbortSignal): Promise<Submission[]> =>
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
export const fetchSyllabi = (ids: string[], first?: string) => (signal: AbortSignal) => {
  const order = first && ids.includes(first) ? [first, ...ids.filter((id) => id !== first)] : ids;
  return perSubject(order, (id) => fetchIsDocument(`/auth/katalog/syllabus.pl?predmet=${id};lang=cz`, signal).then(parseSyllabus), signal);
};

export type Assessment = { sheets: Sheet[] | null; tests: TestResult[] | null };

export const fetchAssessments = (subjects: Subject[]) => (signal: AbortSignal) => {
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

/** All pages of a document folder (IS shows 10 files per page). */
export const fetchFolder = (folderHref: string) => async (signal: AbortSignal): Promise<FileEntry[]> => {
  const id = folderHref.match(/[?;&]id=(\d+)/)?.[1];
  if (!id) throw new Error('Neznámá složka');
  const first = parseFolder(await fetchIsDocument(`/auth/dok_server/slozka.pl?id=${id};typ=mod;on=0;lang=cz`, signal));
  const pages = Math.min(first.pages, 6);
  const rest = await mapLimit(
    Array.from({ length: pages - 1 }, (_, i) => i + 1),
    3,
    async (on) => parseFolder(await fetchIsDocument(`/auth/dok_server/slozka.pl?id=${id};typ=mod;on=${on};lang=cz`, signal)).files,
  );
  return [...first.files, ...rest.flat()];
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

/** The one thing the student should know about a subject right now. `now` is local "YYYY-MM-DDTHH:MM". */
export function subjectStatus(subject: Subject, terms: Term[] | undefined, now: string, assessment?: Assessment): Status {
  const state = resultState(subject);
  if (state === 'passed') return { kind: 'passed', result: subject.result, grade: subject.grade, date: subject.resultDate };
  const upcoming = (terms ?? []).filter((t) => t.subjectId === subject.id && t.start >= now).sort((a, b) => a.start.localeCompare(b.start));
  const registered = upcoming.filter((t) => t.list === 'registered');
  if (registered.length) return { kind: 'registered', term: registered[0], more: registered.length - 1, retry: state === 'failed' };
  if (state === 'failed') return { kind: 'failed', result: subject.result, grade: subject.grade, attempt: subject.attempt, date: subject.resultDate };
  if (state === 'other') return { kind: 'result', result: subject.result };
  if (grantedBeforeEindex(subject, assessment)) return { kind: 'granted' };
  const open = upcoming.filter((t) => t.list === 'open');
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

/** Upcoming terms of one subject, sorted, split by what the student can do with them. */
export function subjectTerms(subjectId: string, terms: Term[], now: string): SubjectTerms {
  const upcoming = terms.filter((t) => t.subjectId === subjectId && t.start >= now).sort((a, b) => a.start.localeCompare(b.start));
  const registered = upcoming.filter((t) => t.list === 'registered');
  const have = new Set(registered.map((t) => termKind(t.kind)));
  const open = upcoming.filter((t) => t.list === 'open');
  return {
    registered,
    open: open.filter((t) => !have.has(termKind(t.kind))),
    alternatives: open.filter((t) => have.has(termKind(t.kind))),
    closed: upcoming.filter((t) => t.list === 'closed'),
  };
}

/** How loudly a date should be shown: today to 2 days → now, within a week → soon, else later. */
export function urgency(days: number): 'now' | 'soon' | 'later' {
  return days <= 2 ? 'now' : days <= 7 ? 'soon' : 'later';
}

export type CreditSummary = {
  enrolled: number | null;
  obtained: number | null;
  /** Credits of credit-only subjects the teacher already marked "započteno", not yet in the e-index. */
  granted: number;
  grantedSubjects: string[];
  /** Still to earn: enrolled − obtained − granted. */
  remaining: number | null;
  /** Remaining credits by completion type, with how many subjects carry them (0-credit subjects left out). */
  byKind: { kind: Subject['completion']; credits: number; subjects: number }[];
};

/**
 * Semester credits as the student experiences them mid-semester. `credits` is per subject from the
 * syllabus (null while unknown); `granted` says whether the subject's credit is already given.
 */
export function creditSummary(
  items: { subject: Subject; credits: number | null; granted: boolean }[],
  stats: Core['stats'],
): CreditSummary {
  const open = items.filter((i) => resultState(i.subject) !== 'passed');
  const grantedItems = open.filter((i) => i.granted);
  const granted = grantedItems.reduce((a, i) => a + (i.credits ?? 0), 0);
  const left = open.filter((i) => !i.granted && (i.credits ?? 0) > 0);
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
    remaining: enrolled !== null && obtained !== null ? Math.max(0, enrolled - obtained - granted) : null,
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

/** Local wall-clock time as "YYYY-MM-DDTHH:MM", comparable with Term.start. */
export function localNow(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

const WEEKDAYS = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so'];

/** "2026-12-16T09:00" → "st 16. 12. 9:00" */
export function fmtTermDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return iso;
  const day = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay();
  return `${WEEKDAYS[day]} ${Number(m[3])}. ${Number(m[2])}. ${Number(m[4])}:${m[5]}`;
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
  const m = s.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!m) return s;
  const date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return m[4] ? `${date}T${m[4].padStart(2, '0')}:${m[5]}` : date;
}

export function syllabusHref(id: string) {
  return `/auth/katalog/syllabus.pl?predmet=${id};lang=cz`;
}
