// IS fetchers for the schedule. All go through src/lib/is.ts (same-origin, read-only allow-list).
import { personalKey, readCached, type Query } from '../../lib/cache';
import { fetchIsDocument, fetchIsText, SessionExpiredError } from '../../lib/is';
import { othersOn, termPeopleUrl, termsKey, type TermList } from '../../lib/terms';
import type { CalEvent, ExamEvent, Lesson, TeachingWeek } from './model';
import { NO_LESSONS_TEXT, parseTeachingWeeks, parseTimetableJson, UnrecognisedPageError } from './parse';
import { lessonYear, mondayOf, toIsDate, type DateKey } from './time';

/** Where the schedule keeps the lessons of the academic year starting (on the Monday) `yearFrom`. */
export const lessonsKey = (uid: string, yearFrom: DateKey) => personalKey(uid, `rozvrh:lessons:v1:${yearFrom}`);

export const LESSONS_FRESH_MS = 6 * 60 * 60_000;

/** The lessons of the academic year `year` (see lessonYear), as the schedule loads them. */
export const lessonsQuery = (uid: string, year: { from: DateKey; to: DateKey }): Query<Lesson[]> => ({
  key: lessonsKey(uid, year.from),
  fetch: (signal) => fetchLessons(uid, year.from, year.to, signal),
  fresh: LESSONS_FRESH_MS,
});

// A lesson plan changes rarely, so stored lessons are used at any age. Exam registrations change all the
// time, also in classic IS behind our back: a term the student deregistered from there must not keep
// showing up, so the exam list counts only while it is this fresh.
export const TERMS_FRESH_MS = 60 * 60_000;

/**
 * The lessons and registered exams on `days` as the schedule and the exam list last stored them; never
 * fetches. undefined unless the lessons of every year those days fall in are stored; exams are included
 * only when the stored exam list is younger than TERMS_FRESH_MS.
 */
export async function cachedEvents(uid: string, days: DateKey[], nowMs = Date.now()): Promise<CalEvent[] | undefined> {
  const years = [...new Set(days.map((d) => lessonYear(mondayOf(d)).from))];
  const lessons = (await Promise.all(years.map((y) => readCached<Lesson[]>(lessonsKey(uid, y))))).map((e) => e?.data);
  if (!lessons.every((l): l is Lesson[] => !!l)) return undefined;
  const terms = await readCached<TermList>(termsKey(uid));
  const exams = terms && nowMs - terms.fetchedAt < TERMS_FRESH_MS ? examEvents(terms.data) : [];
  return [...lessons.flat(), ...exams].filter((e) => days.includes(e.date));
}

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

/**
 * The study and period ids the teaching-weeks page needs, which every lesson carries: those of the last
 * lesson up to `weekEnd`, or of any lesson when none is that early.
 */
export function weekContext(lessons: Lesson[] | undefined, weekEnd: DateKey): Lesson | undefined {
  const until = (lessons ?? []).filter((l) => l.date <= weekEnd && l.studyId && l.periodId);
  return until.length ? until.reduce((a, b) => (b.date > a.date ? b : a)) : lessons?.find((l) => l.studyId && l.periodId);
}

/** Which teaching week a date falls in, for the study period of `studyId`/`periodId`. */
export const teachingWeeksQuery = (uid: string, studyId: string, periodId: string): Query<TeachingWeek[]> => ({
  key: personalKey(uid, `rozvrh:weeks:v1:${studyId}:${periodId}`),
  fetch: (signal) => fetchTeachingWeeks(studyId, periodId, signal),
  fresh: 12 * 60 * 60_000,
});

/** Without studium+obdobi IS answers "no period with teaching running" outside the teaching part. */
async function fetchTeachingWeeks(studyId: string, periodId: string, signal?: AbortSignal): Promise<TeachingWeek[]> {
  return parseTeachingWeeks(await fetchIsDocument(`/auth/ca/prehled_tydnu.pl?studium=${studyId};obdobi=${periodId};lang=cz`, signal));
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
    peopleHref: termPeopleUrl(list, t.id),
    others: othersOn(t),
  }));
}
