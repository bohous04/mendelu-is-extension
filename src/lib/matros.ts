// Matroš (mendelu.matros.cz): a student-run site with study materials, behind its own login.
//
// What a link can point to (checked 2026-12-18, public pages only):
// - Only PEF has a section: /pef/ (the site root redirects there); /af/, /ldf/, /zf/, /frrms/ and /icv/ answer 404.
// - Materials are ?t=freema, one subject per ?tp=<id>. That id is Matroš's own numbering, not IS's subject id
//   or code, and every list that maps subjects to it is behind the login (as is all of ?t=freema).
// So a per-subject link cannot be built from what IS gives us. The link goes to the PEF materials section,
// and only for subjects IS places under PEF (its workplace id 2, the "Fakulta:" row of the syllabus).
import { personalKey, useQuery, type Query } from './cache';
import { fetchIsDocument } from './is';
import { parseSubjectFacts } from './passrate';

const SECTIONS: Record<string, string> = { '2': 'https://mendelu.matros.cz/pef/?t=freema' };

/** The Matroš materials section for a subject of IS faculty `faculty`; undefined where Matroš has none. */
export const matrosUrl = (faculty: string | undefined) => (faculty ? SECTIONS[faculty] : undefined);

/** A subject's faculty and semester (from its syllabus); they do not change within a period. */
const factsQuery = (uid: string, id: string): Query<ReturnType<typeof parseSubjectFacts>> => ({
  key: personalKey(uid, `subject:facts:v1:${id}`),
  fetch: (signal) => fetchIsDocument(`/auth/katalog/syllabus.pl?predmet=${id};lang=cz`, signal).then(parseSubjectFacts),
  fresh: 30 * 24 * 60 * 60_000,
});

/** The Matroš link for the subject with IS id `id`; undefined while unknown or where Matroš has no section. */
export const useMatrosUrl = (uid: string, id: string) => matrosUrl(useQuery(factsQuery(uid, id)).data?.faculty);
