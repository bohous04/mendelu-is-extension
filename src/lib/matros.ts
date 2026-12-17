// Matroš (mendelu.matros.cz): a student-run site with study materials, behind its own login.
//
// What a link can point to (checked 2026-12-18):
// - Only PEF has a section: /pef/ (the site root redirects there); /af/, /ldf/, /zf/, /frrms/ and /icv/ answer 404.
// - Materials are ?t=freema, one subject per ?tp=<id>, Matroš's own numbering. Its subject list is behind the
//   login, so matros-subjects.json ([tp, abbreviation, name]) was taken once from a copy a student saved while
//   logged in (the materials links only, nothing about the account). It goes stale as Matroš adds subjects.
// - A subject links to its own page only when the abbreviation is the IS code (or its part after the prefix,
//   EBC-ALG → ALG) and the names agree too (see matchMatros); otherwise a PEF subject links to the PEF materials
//   section, and subjects of other faculties (by the "Fakulta:" row of the syllabus, PEF = workplace id 2) to nothing.
import { personalKey, useQuery, type Query } from './cache';
import { fetchIsDocument } from './is';
import { parseSubjectFacts } from './passrate';
import subjects from './matros-subjects.json';

export type MatrosEntry = [tp: number, abbr: string, name: string];

const PEF = '2';
const SECTION = 'https://mendelu.matros.cz/pef/?t=freema';

const codeKey = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const ROMAN: Record<string, string> = { i: '1', ii: '2', iii: '3', iv: '4' };
/** Names compared without case, accents, punctuation, and with I–IV as digits ("Marketing I" = "Marketing 1"). */
const nameKey = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\b(iv|iii|ii|i)\b/g, (r) => ROMAN[r])
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * The Matroš id of IS subject `code` named `name`, or undefined. The abbreviation must be the IS code or its part
 * after the prefix, and the name must agree: an abbreviation shared by another subject ("EKM" for Ekonometrie 1
 * and 2) or a name alone is no match. When several entries pass (an old and a new one), the one whose
 * abbreviation is written exactly as the code wins; if that does not decide, there is no link.
 */
export function matchMatros(code: string, name: string, table: MatrosEntry[]): number | undefined {
  const suffix = code.includes('-') ? code.slice(code.indexOf('-') + 1) : code;
  const keys = [codeKey(code), codeKey(suffix)];
  const named = table.filter(([, abbr, n]) => keys.includes(codeKey(abbr)) && nameKey(n) === nameKey(name));
  if (named.length === 1) return named[0][0];
  const exact = named.filter(([, abbr]) => [code, suffix].some((c) => abbr.trim().toUpperCase() === c.toUpperCase()));
  return exact.length === 1 ? exact[0][0] : undefined;
}

export type MatrosLink = { href: string; exact: boolean; title: string };

/** The Matroš link for a subject of IS faculty `faculty`; undefined where Matroš has nothing for it. */
export function matrosLink(faculty: string | undefined, code: string, name: string): MatrosLink | undefined {
  if (faculty !== PEF) return undefined;
  const tp = matchMatros(code, name, subjects as MatrosEntry[]);
  return tp === undefined
    ? { href: SECTION, exact: false, title: 'Studentské materiály PEF na mendelu.matros.cz; předmět tam Matroš nemá pod stejnou zkratkou, najdi si ho (po přihlášení)' }
    : { href: `${SECTION}&tp=${tp}`, exact: true, title: 'Studentské materiály k předmětu na mendelu.matros.cz (po přihlášení)' };
}

/** A subject's faculty and semester (from its syllabus); they do not change within a period. */
const factsQuery = (uid: string, id: string): Query<ReturnType<typeof parseSubjectFacts>> => ({
  key: personalKey(uid, `subject:facts:v1:${id}`),
  fetch: (signal) => fetchIsDocument(`/auth/katalog/syllabus.pl?predmet=${id};lang=cz`, signal).then(parseSubjectFacts),
  fresh: 30 * 24 * 60 * 60_000,
});

/** The Matroš link for the IS subject `id`; undefined while its faculty is unknown or where Matroš has nothing. */
export const useMatrosLink = (uid: string, id: string, code: string, name: string) => matrosLink(useQuery(factsQuery(uid, id)).data?.faculty, code, name);
