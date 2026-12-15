// IS fetchers for the schedule. All go through src/lib/is.ts (same-origin, read-only allow-list).
import { fetchIsDocument, fetchIsText, SessionExpiredError } from '../../lib/is';
import type { TermList } from '../../lib/terms';
import type { ExamEvent, Folder, Lesson, TeachingWeek } from './model';
import { NO_LESSONS_TEXT, parseFolder, parseSubjectFolders, parseTeachingWeeks, parseTimetableJson, UnrecognisedPageError } from './parse';
import { toIsDate, type DateKey } from './time';

export async function fetchLessons(uid: string, from: DateKey, to: DateKey, signal?: AbortSignal): Promise<Lesson[]> {
  const text = await fetchIsText(
    `/auth/katalog/rozvrhy_view.pl?rozvrh_student=${uid};zobraz=1;format=json;typ_vypisu=konani;konani_od=${toIsDate(from)};konani_do=${toIsDate(to)};lang=cz`,
    signal,
  );
  if (text.trimStart().startsWith('{')) return parseTimetableJson(JSON.parse(text));
  if (/action="\/system\/login\.pl"|name="credential_1"/.test(text)) throw new SessionExpiredError();
  if (NO_LESSONS_TEXT.test(text)) return [];
  throw new UnrecognisedPageError('rozvrh: IS nevrátil JSON');
}

/** Without studium+obdobi IS answers "no period with teaching running" outside the teaching part. */
export async function fetchTeachingWeeks(studyId: string, periodId: string, signal?: AbortSignal): Promise<TeachingWeek[]> {
  return parseTeachingWeeks(await fetchIsDocument(`/auth/ca/prehled_tydnu.pl?studium=${studyId};obdobi=${periodId};lang=cz`, signal));
}

export async function fetchSubjectFolders(signal?: AbortSignal): Promise<Record<string, string>> {
  return parseSubjectFolders(await fetchIsDocument('/auth/student/list.pl?lang=cz', signal));
}

export async function fetchFolder(id: string, signal?: AbortSignal): Promise<Folder> {
  return parseFolder(await fetchIsDocument(`/auth/dok_server/slozka.pl?ds=1;id=${id};lang=cz`, signal));
}

/** The calendar's view of the shared term list: registered terms only, at their start (IS gives no end). */
export function examEvents(list: TermList): ExamEvent[] {
  return list.registered.map((t) => ({
    kind: 'exam',
    termId: t.id,
    date: t.start.slice(0, 10),
    start: Number(t.start.slice(11, 13)) * 60 + Number(t.start.slice(14, 16)),
    subjectId: t.subjectId,
    code: t.code,
    name: t.subject,
    type: t.kind,
    form: t.form,
    room: t.room,
    roomId: t.roomId,
    teacher: t.teacher ? { name: t.teacher, id: t.teacherId } : undefined,
    occupancy: t.capacity !== undefined ? `${t.taken}/${t.capacity}` : undefined,
    deregisterBy: t.unregTo,
  }));
}
