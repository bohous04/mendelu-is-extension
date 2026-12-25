// Pass rates ("úspěšnost") of a subject, from IS's own statistics "Hodnocení úspěšnosti předmětů"
// (/auth/student/hodnoceni.pl): how the students of the subject's last finished run in the same kind of
// semester did, per attempt and grade. reIS read these from its own CDN, which is gone (.research/reis-data.md §7).
//
// IS keys the statistics by faculty, period and the subject's id in that period, so one lookup is: the
// subject's syllabus (faculty, ZS/LS) → the faculty's periods → that period's subjects (code → id) → the
// statistics. The two middle pages are the same for every subject of a faculty and are shared in memory.
import { parseSyllabus, type Syllabus } from '../features/subjects/parse';
import { loadQuery, personalKey, type Query } from './cache';
import { fetchIsDocument, isBackground, IsPageError, markBackground } from './is';
import { norm, param, readTable } from './html';
import { parseIsDate, pragueNow } from './time';

const IS = 'https://is.mendelu.cz';
const BASE = '/auth/student/hodnoceni.pl';

export type Semester = 'ZS' | 'LS';
/** label: 'ZS 2025/2026' (IS adds the faculty, ' - PEF', which is left out); start/end: 'YYYY-MM-DD'. */
export type Period = { id: string; label: string; type: Semester; start: string; end: string };

export type Outcome = 'pass' | 'fail' | 'absent';
/** One "Ukončení: …" table: results per attempt (row) and result (column). */
export type PassBlock = { ending: string; columns: { label: string; outcome: Outcome }[]; rows: { attempt: number; counts: number[] }[] };

export type PassSummary = {
  ending: string;
  /** Who sat the first attempt, no-shows included: everyone IS counts. */
  students: number;
  /** Who passed on any attempt. */
  passed: number;
  attempts: { label: string; took: number; passed: number }[];
  /** Passing results over all attempts ('A'…'E', or 'zap'). */
  grades: { label: string; count: number }[];
};

/** none: IS has no statistics for the subject (why says what); failed: IS's pages did not read as expected (why has the error). */
/** A finished period the student can pick in the Úspěšnost card. */
export type PeriodChoice = { id: string; label: string };
/**
 * periodId/choices: the period shown and the finished periods of the same semester type, newest first, so the
 * card can offer an earlier year; 'none' carries them too when the chosen period has no statistics.
 */
export type PassRate =
  | { kind: 'ok'; period: string; periodId: string; choices: PeriodChoice[]; href: string; rates: PassSummary[] }
  | { kind: 'none'; why: string; periodId?: string; choices?: PeriodChoice[] }
  | { kind: 'failed'; why: string };

export const facultyUrl = (faculty: string) => `${BASE}?fakulta=${faculty};lang=cz`;
// pismeno=all: the list of every subject, not of one initial letter (on 2026-12-18 IS listed all of them by default too).
export const periodUrl = (faculty: string, period: string) => `${BASE}?fakulta=${faculty};obdobi=${period};pismeno=all;lang=cz`;
export const statsUrl = (faculty: string, period: string, subject: string) =>
  `${BASE}?fakulta=${faculty};obdobi=${period};odkud=;program=0;predmet=${subject};pismeno=;lang=cz`;

const changed = (what: string) => new IsPageError(`IS změnil stránku se statistikou úspěšnosti (${what})`);

const NO_FACTS = 'IS v sylabu neuvádí fakultu nebo semestr předmětu';

/** The faculty (its workplace id, which hodnoceni.pl calls fakulta) and the semester type of a syllabus. */
export function parseSubjectFacts(doc: Document): { faculty: string; semester: Semester } {
  const cell = (label: string) =>
    [...doc.querySelectorAll('tr')].find((tr) => tr.cells.length === 2 && norm(tr.cells[0].textContent) === label)?.cells[1];
  const faculty = param(cell('Fakulta:')?.querySelector('a[href*="pracoviste.pl"]')?.getAttribute('href'), 'id');
  const semester = /^(ZS|LS)\b/.exec(norm(cell('Semestr:')?.textContent))?.[1] as Semester | undefined;
  if (!faculty || !semester) throw new IsPageError(NO_FACTS);
  return { faculty, semester };
}

/** The table whose header starts with the given column names; IS's lists here all have id tmtab_*. */
function table(doc: Document, first: string) {
  for (const el of doc.querySelectorAll<HTMLTableElement>('table')) {
    const t = readTable(el);
    if (t?.headers[0] === first) return t;
  }
  return undefined;
}

export function parsePeriods(doc: Document): Period[] {
  const t = table(doc, 'Název období');
  if (!t) throw changed('seznam období');
  return t.rows.map((tr) => {
    const label = norm(tr.cells[0].textContent).replace(/\s+-\s+\S+$/, '');
    const id = param(tr.querySelector('a[href*="obdobi="]')?.getAttribute('href'), 'obdobi');
    const type = /^(ZS|LS)\b/.exec(label)?.[1] as Semester | undefined;
    const start = parseIsDate(norm(tr.cells[1]?.textContent));
    const end = parseIsDate(norm(tr.cells[2]?.textContent));
    if (!id || !type || !start || !end) throw changed('období');
    return { id, label, type, start, end };
  });
}

/** Subject code → the subject's id in that period. */
export function parsePeriodSubjects(doc: Document): Record<string, string> {
  const t = table(doc, 'Kód');
  if (!t) throw changed('seznam předmětů');
  const out: Record<string, string> = {};
  for (const tr of t.rows) {
    const id = param(tr.querySelector('a[href*="hodnoceni.pl"][href*="predmet="]')?.getAttribute('href'), 'predmet');
    if (!id) throw changed('předmět bez odkazu');
    out[norm(tr.cells[0].textContent)] = id;
  }
  return out;
}

function outcome(label: string): Outcome {
  if (/^[A-E]$/.test(label) || label === 'zap') return 'pass';
  if (label === 'F' || label === 'nezap') return 'fail';
  if (/-nedost$/.test(label)) return 'absent';
  // An unknown result must not be guessed into a pass or a fail.
  throw changed(`neznámý výsledek „${label}“`);
}

/** Each "Ukončení: …" heading with the table after it. */
export function parseStats(doc: Document): PassBlock[] {
  const blocks: PassBlock[] = [];
  for (const b of doc.querySelectorAll('b')) {
    const ending = /^Ukončení:\s*(.+)$/.exec(norm(b.textContent))?.[1];
    if (!ending) continue;
    let el = b.nextElementSibling;
    while (el && el.tagName !== 'TABLE' && el.tagName !== 'B') el = el.nextElementSibling;
    const t = el?.tagName === 'TABLE' ? readTable(el as HTMLTableElement) : undefined;
    if (!t || t.headers[0] !== 'Termín') throw changed('tabulka výsledků');
    const columns = t.headers.slice(1).map((label) => ({ label, outcome: outcome(label) }));
    const rows = t.rows.map((tr) => {
      const attempt = Number(/^termín (\d+)$/.exec(norm(tr.cells[0].textContent))?.[1]);
      const counts = [...tr.cells].slice(1).map((c) => Number(norm(c.textContent)));
      if (!attempt || counts.length !== columns.length || counts.some((n) => !Number.isInteger(n) || n < 0)) throw changed('řádek výsledků');
      return { attempt, counts };
    });
    blocks.push({ ending, columns, rows });
  }
  if (!blocks.length) throw changed('žádné ukončení');
  return blocks;
}

const attemptLabel = (n: number) => (n === 1 ? 'řádný termín' : `${n - 1}. opravný`);

/** null when nobody sat the first attempt (a block without results). */
export function summarize(block: PassBlock): PassSummary | null {
  const sum = (counts: number[], of: Outcome | 'any') => counts.reduce((a, n, i) => (of === 'any' || block.columns[i].outcome === of ? a + n : a), 0);
  const first = block.rows.find((r) => r.attempt === 1);
  const students = first ? sum(first.counts, 'any') : 0;
  if (!students) return null;
  const attempts = block.rows.map((r) => ({ label: attemptLabel(r.attempt), took: sum(r.counts, 'any'), passed: sum(r.counts, 'pass') }));
  const grades = block.columns
    .map((c, i) => ({ label: c.label, count: block.rows.reduce((a, r) => a + r.counts[i], 0), outcome: c.outcome }))
    .filter((g) => g.outcome === 'pass')
    .map(({ label, count }) => ({ label, count }));
  return { ending: block.ending, students, passed: attempts.reduce((a, x) => a + x.passed, 0), attempts, grades };
}

/** The newest period of `type` that ended before `today` ('YYYY-MM-DD'): the running one has no full results yet. */
export function lastFinished(periods: Period[], type: Semester, today: string): Period | undefined {
  return finishedOf(periods, type, today)[0];
}

/** How many earlier years the card offers: older runs say little about the subject as it is taught now. */
export const CHOICES = 8;

/** The finished periods of `type`, newest first. */
export function finishedOf(periods: Period[], type: Semester, today: string): Period[] {
  return periods.filter((p) => p.type === type && p.end < today).sort((a, b) => b.end.localeCompare(a.end));
}

type Load = (path: string) => Promise<Document>;

// A faculty's periods and a period's subjects are the same for all subjects; kept for the page's life.
const shared = new Map<string, Promise<unknown>>();
/** Forgets the shared pages, so a test can count the reads. */
export const clearSharedForTest = () => shared.clear();
function once<T>(key: string, make: () => Promise<T>): Promise<T> {
  let p = shared.get(key) as Promise<T> | undefined;
  if (!p) {
    p = make();
    shared.set(key, p);
    p.catch(() => shared.delete(key));
  }
  return p;
}

type Facts = ReturnType<typeof parseSubjectFacts>;

/** What the syllabus page of a subject says, null for a part that did not read; both null is an error instead. */
type SyllabusPage = { facts: Facts | null; syllabus: Syllabus | null };

function parseSyllabusPage(doc: Document): SyllabusPage {
  const errors: unknown[] = [];
  const read = <T,>(parse: (doc: Document) => T): T | null => {
    try {
      return parse(doc);
    } catch (e) {
      errors.push(e);
      return null;
    }
  };
  const page = { facts: read(parseSubjectFacts), syllabus: read(parseSyllabus) };
  if (errors.length === 2) throw errors[0];
  return page;
}

/**
 * One read of a subject's syllabus page for everything taken from it: the faculty and semester (subjectFactsQuery)
 * and the syllabus itself (Předměty), whichever asks first.
 */
export const syllabusPageQuery = (uid: string, id: string): Query<SyllabusPage> => ({
  key: personalKey(uid, `subject:syllabus-page:v1:${id}`),
  fetch: (signal) => fetchIsDocument(`/auth/katalog/syllabus.pl?predmet=${id};lang=cz`, signal).then(parseSyllabusPage),
  fresh: 24 * 60 * 60_000,
});

/** A subject's faculty and semester (from its syllabus); they do not change within a period. */
export const subjectFactsQuery = (uid: string, id: string): Query<Facts> => ({
  key: personalKey(uid, `subject:facts:v1:${id}`),
  fetch: async (signal) => {
    const facts = (await loadQuery(syllabusPageQuery(uid, id), signal, isBackground(signal)))?.facts;
    if (!facts) throw new IsPageError(NO_FACTS);
    return facts;
  },
  fresh: 30 * 24 * 60 * 60_000,
});

/**
 * The pass rate of the subject with code `code`, whose faculty and semester `facts` gives. `load` reads an IS
 * page; the shared faculty and period pages are read without the caller's abort signal, since other subjects
 * wait for them.
 */
export async function passRate(
  facts: () => Promise<Facts>,
  code: string,
  today: string,
  load: Load,
  loadShared: Load = load,
  periodId?: string,
): Promise<PassRate> {
  const { faculty, semester } = await facts();
  const periods = await once(facultyUrl(faculty), () => loadShared(facultyUrl(faculty)).then(parsePeriods));
  const finished = finishedOf(periods, semester, today).slice(0, CHOICES);
  const choices = finished.map(({ id, label }) => ({ id, label }));
  const period = periodId ? finished.find((p) => p.id === periodId) : finished[0];
  if (!period)
    return periodId
      ? { kind: 'none', why: 'Toto období IS mezi ukončenými už nenabízí.', choices }
      : { kind: 'none', why: `IS zatím nemá statistiku z žádného ukončeného ${semester === 'ZS' ? 'zimního' : 'letního'} semestru.` };
  const at = { periodId: period.id, choices };
  const subjects = await once(periodUrl(faculty, period.id), () =>
    loadShared(periodUrl(faculty, period.id)).then(parsePeriodSubjects),
  );
  const then = subjects[code];
  if (!then) return { kind: 'none', why: `IS nemá statistiku pod kódem ${code} (${period.label}).`, ...at };
  const href = statsUrl(faculty, period.id, then);
  const rates = parseStats(await load(href)).map(summarize).filter((s): s is PassSummary => s !== null);
  if (!rates.length) return { kind: 'none', why: `Z ${period.label} IS k předmětu nemá žádné výsledky.`, ...at };
  return { kind: 'ok', period: period.label, href: IS + href, rates, ...at };
}

/**
 * passRate against live IS. The syllabus is read through subjectFactsQuery, so the Matroš link and every
 * pass rate of the subject share one read. The shared pages go as background requests when this load does.
 */
export async function fetchPassRate(uid: string, id: string, code: string, today: string, signal: AbortSignal, periodId?: string): Promise<PassRate> {
  const background = isBackground(signal);
  const facts = async () => {
    const f = await loadQuery(subjectFactsQuery(uid, id), signal, background);
    if (!f) throw new IsPageError('IS v sylabu neuvádí fakultu nebo semestr předmětu');
    return f;
  };
  const shared = new AbortController();
  if (background) markBackground(shared.signal);
  try {
    return await passRate(facts, code, today, (path) => fetchIsDocument(path, signal), (path) => fetchIsDocument(path, shared.signal), periodId);
  } catch (e) {
    // A page that no longer reads as expected is stored as such (FAILED_FRESH), so a broken IS page is not
    // read again for every subject on every open of Zkoušky; the card shows the error. Network and login
    // errors are not stored.
    if (e instanceof IsPageError) return { kind: 'failed', why: e.message };
    throw e;
  }
}

const OK_FRESH = 7 * 24 * 60 * 60_000;
const FAILED_FRESH = 60 * 60_000;

/**
 * Last year's results do not change; a week keeps the lookup rare and picks up a newly finished period soon
 * enough. Without `periodId` it is the newest finished period (the Zkoušky badges); with one, the year the
 * student picked in the card, cached apart.
 */
export const passRateQuery = (uid: string, id: string, code: string, periodId?: string): Query<PassRate> => ({
  key: personalKey(uid, periodId ? `passrate:v3:${id}:${periodId}` : `passrate:v3:${id}`),
  fetch: (signal) => fetchPassRate(uid, id, code, pragueNow().date, signal, periodId),
  fresh: (fetchedAt, now, data: PassRate) => now - fetchedAt < (data?.kind === 'failed' ? FAILED_FRESH : OK_FRESH),
});

/** Whether a term kind ('zkouška', 'zápočet - průběžný', 'zkouška (e-test)') is what a summary's ending counts. */
export const endsWith = (kind: string, s: Pick<PassSummary, 'ending'>) => kind.split(/\s+-\s+|\s*\(/)[0].trim().toLowerCase() === s.ending.toLowerCase();

export const percent = (part: number, whole: number) => Math.round((100 * part) / whole);
