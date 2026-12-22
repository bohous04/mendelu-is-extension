// "Volitelné navíc": what the student's faculty taught in its last finished semester of the type that comes next, from
// the list behind IS's pass rates (hodnoceni.pl). The plan names no free electives and the catalogue search answers
// only a POST form (.research/study-plan.md), so this is the nearest thing IS shows on a plain page: a look back.
import { loadQuery, personalKey, type Query } from '../../lib/cache';
import { norm, param, readTable } from '../../lib/html';
import { fetchIsDocument, IsPageError } from '../../lib/is';
import { fold } from '../../lib/ispages';
import { facultyUrl, lastFinished, parsePeriods, periodUrl, subjectFactsQuery, type Semester as SemesterType } from '../../lib/passrate';
import { pragueNow } from '../../lib/time';
import type { Semester } from './plan';
import type { StudyPlan } from './plan-parse';

/** id: the subject in the listed semester (its syllabus then); students: how many IS counted, null when it says nothing. */
export type Elective = { id: string; code: string; name: string; students: number | null };
export type Electives = { /** 'LS 2025/2026' */ period: string; faculty: string; subjects: Elective[] };

const changed = (what: string) => new IsPageError(`Seznam předmětů fakulty: ${what}, IS asi změnil stránku`);

/** Every subject a faculty taught in one period (`fakulta=…;obdobi=…;pismeno=all`). */
export function parseFacultySubjects(doc: Document): Elective[] {
  const t = [...doc.querySelectorAll('table')].map((el) => readTable(el)).find((x) => x && x.headers[0] === 'Kód' && x.col('Název předmětu') > 0);
  if (!t) throw changed('tabulka nenalezena');
  return t.rows.map((tr) => {
    const name = tr.cells[t.col('Název předmětu')];
    const id = param(name?.querySelector('a[href*="syllabus.pl"]')?.getAttribute('href'), 'predmet');
    const code = norm(tr.cells[0].textContent);
    if (!id || !code) throw changed('předmět bez odkazu na sylabus');
    const students = norm(tr.cells[t.col('Studentů')]?.textContent);
    return { id, code, name: norm(name.textContent), students: /^\d+$/.test(students) ? Number(students) : null };
  });
}

/** The type of the plan's next semester: its own period's, or the other one than now while IS has given it none. */
export function semesterType(next: Pick<Semester, 'period'>, currentPeriod: string): SemesterType {
  const own = /^(ZS|LS) /.exec(next.period)?.[1];
  const now = /^(ZS|LS) /.exec(currentPeriod)?.[1];
  if (!own && !now) throw new IsPageError('Nejde poznat, jestli je příští semestr zimní, nebo letní');
  return (own ?? (now === 'ZS' ? 'LS' : 'ZS')) as SemesterType;
}

/** 'ZS 2026/2027 - PEF' → 'PEF' */
const facultyCode = (period: string) => / - (\S+)$/.exec(period)?.[1];

/** Required subjects to read the faculty's id from (IS states it in syllabi only); a subject may belong to another faculty, so a few. */
const FACULTY_TRIES = 3;
function facultyCandidates(plan: StudyPlan): string[] {
  const required = plan.sections.flatMap((s) => (s.kind === 'semester' ? s.groups : [])).filter((g) => g.obligation === 'povinny');
  return required.flatMap((g) => g.subjects.filter((s) => s.syllabus).map((s) => s.id)).slice(0, FACULTY_TRIES);
}

export type Load = { doc: (path: string) => Promise<Document>; /** The faculty's id from a subject's syllabus. */ facultyOf: (id: string) => Promise<string> };

/**
 * The faculty is the one whose periods carry the student's own faculty code; when none of the tried subjects leads to
 * it, that is an error, never another faculty's list.
 */
export async function loadElectives(load: Load, plan: StudyPlan, type: SemesterType, today: string): Promise<Electives> {
  const code = facultyCode(plan.period);
  const seen = new Set<string>();
  for (const id of code ? facultyCandidates(plan) : []) {
    const faculty = await load.facultyOf(id);
    if (seen.has(faculty)) continue;
    seen.add(faculty);
    const doc = await load.doc(facultyUrl(faculty));
    const periods = parsePeriods(doc);
    if (![...doc.querySelectorAll('td')].some((td) => facultyCode(norm(td.textContent)) === code)) continue;
    const period = lastFinished(periods, type, today);
    if (!period) throw new IsPageError(`IS u fakulty ${code} nemá žádný ukončený ${type === 'ZS' ? 'zimní' : 'letní'} semestr`);
    return { period: period.label, faculty: code!, subjects: parseFacultySubjects(await load.doc(periodUrl(faculty, period.id))) };
  }
  throw new IsPageError('Nepodařilo se zjistit tvoji fakultu');
}

const MONTH = 30 * 24 * 60 * 60_000;

/** A closed semester does not change; the key carries the current period, so the next one looks again. */
export const electivesQuery = (uid: string, plan: StudyPlan, type: SemesterType): Query<Electives> => ({
  key: personalKey(uid, `subjects:electives:v1:${type}:${plan.period}`),
  fetch: (signal) => {
    const facultyOf = async (id: string) => {
      const facts = await loadQuery(subjectFactsQuery(uid, id), signal, false);
      if (!facts) throw new IsPageError('Nepodařilo se zjistit tvoji fakultu');
      return facts.faculty;
    };
    return loadElectives({ doc: (path) => fetchIsDocument(path, signal), facultyOf }, plan, type, pragueNow().date);
  },
  fresh: MONTH,
});

/** Without the subjects of the plan (any semester) and the enrolled ones, by the exact code. */
export function extraSubjects(list: Elective[], plan: StudyPlan): Elective[] {
  const known = new Set([...plan.enrolledCodes, ...plan.sections.flatMap((s) => s.groups.flatMap((g) => g.subjects.map((x) => x.code)))]);
  return list.filter((s) => !known.has(s.code));
}

/** By a part of the name or the start of the code, accents and case aside. */
export function searchSubjects(list: Elective[], text: string): Elective[] {
  const q = fold(text.trim());
  return q ? list.filter((s) => fold(s.name).includes(q) || fold(s.code).startsWith(q)) : list;
}
