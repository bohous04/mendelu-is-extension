// Pass rates ("úspěšnost") of a subject, from IS's own statistics "Hodnocení úspěšnosti předmětů"
// (/auth/student/hodnoceni.pl): how the students of the subject's last finished run in the same kind of
// semester did, per attempt and grade. reIS read these from its own CDN, which is gone (.research/reis-data.md §7).
//
// IS keys the statistics by faculty, period and the subject's id in that period, so one lookup is: the
// subject's syllabus (faculty, ZS/LS) → the faculty's periods → that period's subjects (code → id) → the
// statistics. The two middle pages are the same for every subject of a faculty and are shared in memory.
import { personalKey, type Query } from './cache';
import { fetchIsDocument, IsPageError } from './is';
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

export type PassRate = { kind: 'ok'; period: string; href: string; rates: PassSummary[] } | { kind: 'none'; why: string };

export const facultyUrl = (faculty: string) => `${BASE}?fakulta=${faculty};lang=cz`;
export const periodUrl = (faculty: string, period: string) => `${BASE}?fakulta=${faculty};obdobi=${period};lang=cz`;
export const statsUrl = (faculty: string, period: string, subject: string) =>
  `${BASE}?fakulta=${faculty};obdobi=${period};odkud=;program=0;predmet=${subject};pismeno=;lang=cz`;

const changed = (what: string) => new IsPageError(`IS změnil stránku se statistikou úspěšnosti (${what})`);

/** The faculty (its workplace id, which hodnoceni.pl calls fakulta) and the semester type of a syllabus. */
export function parseSubjectFacts(doc: Document): { faculty: string; semester: Semester } {
  const cell = (label: string) =>
    [...doc.querySelectorAll('tr')].find((tr) => tr.cells.length === 2 && norm(tr.cells[0].textContent) === label)?.cells[1];
  const faculty = param(cell('Fakulta:')?.querySelector('a[href*="pracoviste.pl"]')?.getAttribute('href'), 'id');
  const semester = /^(ZS|LS)\b/.exec(norm(cell('Semestr:')?.textContent))?.[1] as Semester | undefined;
  if (!faculty || !semester) throw new IsPageError('IS v sylabu neuvádí fakultu nebo semestr předmětu');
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
  return periods.filter((p) => p.type === type && p.end < today).sort((a, b) => b.end.localeCompare(a.end))[0];
}

type Load = (path: string) => Promise<Document>;

// A faculty's periods and a period's subjects are the same for all subjects; kept for the page's life.
const shared = new Map<string, Promise<unknown>>();
function once<T>(key: string, make: () => Promise<T>): Promise<T> {
  let p = shared.get(key) as Promise<T> | undefined;
  if (!p) {
    p = make();
    shared.set(key, p);
    p.catch(() => shared.delete(key));
  }
  return p;
}

/**
 * The pass rate of the subject `id` (its current IS id) with code `code`. `load` reads an IS page; the
 * shared faculty and period pages are read without the caller's abort signal, since other subjects wait for them.
 */
export async function passRate(id: string, code: string, today: string, load: Load, loadShared: Load = load): Promise<PassRate> {
  const { faculty, semester } = parseSubjectFacts(await load(`/auth/katalog/syllabus.pl?predmet=${id};lang=cz`));
  const periods = await once(facultyUrl(faculty), () => loadShared(facultyUrl(faculty)).then(parsePeriods));
  const period = lastFinished(periods, semester, today);
  if (!period) return { kind: 'none', why: `IS zatím nemá statistiku z žádného ukončeného ${semester === 'ZS' ? 'zimního' : 'letního'} semestru.` };
  const subjects = await once(periodUrl(faculty, period.id), () =>
    loadShared(periodUrl(faculty, period.id)).then(parsePeriodSubjects),
  );
  const then = subjects[code];
  if (!then) return { kind: 'none', why: `V ${period.label} se předmět nevyučoval.` };
  const href = statsUrl(faculty, period.id, then);
  const rates = parseStats(await load(href)).map(summarize).filter((s): s is PassSummary => s !== null);
  if (!rates.length) return { kind: 'none', why: `Z ${period.label} IS k předmětu nemá žádné výsledky.` };
  return { kind: 'ok', period: period.label, href: IS + href, rates };
}

/** passRate against live IS. */
export const fetchPassRate = (id: string, code: string, today: string, signal: AbortSignal) =>
  passRate(id, code, today, (path) => fetchIsDocument(path, signal), (path) => fetchIsDocument(path));

/** Last year's results do not change; a week keeps the lookup rare and picks up a newly finished period soon enough. */
export const passRateQuery = (uid: string, id: string, code: string): Query<PassRate> => ({
  key: personalKey(uid, `passrate:v1:${id}`),
  fetch: (signal) => fetchPassRate(id, code, pragueNow().date, signal),
  fresh: 7 * 24 * 60 * 60_000,
});

/** Whether a term kind ('zkouška', 'zápočet - průběžný', 'zkouška (e-test)') is what a summary's ending counts. */
export const endsWith = (kind: string, s: Pick<PassSummary, 'ending'>) => kind.split(/\s+-\s+|\s*\(/)[0].trim().toLowerCase() === s.ending.toLowerCase();

export const percent = (part: number, whole: number) => Math.round((100 * part) / whole);
