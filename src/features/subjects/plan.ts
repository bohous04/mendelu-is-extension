// The study plan's queries, its routes and what follows from it (which semester is next, what the plan offers there).
import { personalKey, type Query } from '../../lib/cache';
import { fetchIsDocument } from '../../lib/is';
import { parseAllPeriods, parseStudyPlan, readEindexForPlan, type Amount, type PeriodResults, type PlanGroup, type PlanIds, type PlanSection, type PlanSubject, type StudyPlan } from './plan-parse';

// Enrolling happens in IS in another tab, so the plan is not kept long; it loads only when its view is opened.
const FRESH = 60 * 60_000;

async function fetchStudyPlan(signal: AbortSignal): Promise<StudyPlan> {
  const eindex = await fetchIsDocument('/auth/student/pruchod_studiem.pl?lang=cz', signal).then(readEindexForPlan);
  const { studium, obdobi } = eindex.ids;
  const doc = await fetchIsDocument(`/auth/studijni/studijni_povinnosti.pl?studium=${studium};obdobi=${obdobi};lang=cz`, signal);
  return { ...eindex, sections: parseStudyPlan(doc) };
}

export const studyPlanQuery = (uid: string): Query<StudyPlan> => ({ key: personalKey(uid, 'subjects:plan:v1'), fetch: fetchStudyPlan, fresh: FRESH });

/** Results of every period, for the plan's past semesters only. */
export const allPeriodsQuery = (uid: string, { studium, obdobi }: PlanIds): Query<PeriodResults[]> => ({
  key: personalKey(uid, 'subjects:eindex-all:v1'),
  fetch: (signal) => fetchIsDocument(`/auth/student/pruchod_studiem.pl?vyber=podrobne_vsechna_obdobi;studium=${studium};obdobi=${obdobi};lang=cz`, signal).then(parseAllPeriods),
  fresh: FRESH,
});

/**
 * IS's enrolment application. Only a link the student clicks: this address is never fetched (is.ts does not allow it)
 * and it is built here, not taken from an IS page.
 */
export const enrolHref = (studium: string) => `/auth/student/registrace.pl?studium=${encodeURIComponent(studium)};lang=cz`;

export type Semester = Extract<PlanSection, { kind: 'semester' }>;

export const semestersOf = (plan: StudyPlan) => plan.sections.filter((s): s is Semester => s.kind === 'semester');
export const wholePlanOf = (plan: StudyPlan) => plan.sections.filter((s) => s.kind === 'whole' && s.groups.length);

/** Numbers of the plan's current semester (the e-index's period) and the one after it; undefined when there is none. */
export function position(plan: StudyPlan): { current: number | undefined; next: number | undefined } {
  const semesters = semestersOf(plan);
  const current = semesters.find((s) => s.period && s.period === plan.period)?.number;
  const next = current === undefined ? undefined : semesters.find((s) => s.number === current + 1)?.number;
  return { current, next };
}

// ---------------------------------------------------------------- routes: #predmety:plan, -<semester>, -cely; #predmety:odevzdavarny

export const SUBMISSIONS_PARAM = 'odevzdavarny';
export const PLAN_PARAM = 'plan';

/** undefined = the plan opens on the semester that comes next. */
export type PlanTarget = number | 'cely' | undefined;
export type SubjectsRoute = { view: 'plan'; target: PlanTarget } | { view: 'submissions' };

/** The two views beside the subject list, or undefined for the list and a subject's detail (whose ids are digits). */
export function parseSubjectsRoute(param: string | undefined): SubjectsRoute | undefined {
  if (param === SUBMISSIONS_PARAM) return { view: 'submissions' };
  const m = /^plan(?:-(\d{1,2}|cely))?$/.exec(param ?? '');
  if (!m) return undefined;
  return { view: 'plan', target: m[1] === undefined ? undefined : m[1] === 'cely' ? 'cely' : Number(m[1]) };
}

export const planParam = (target: PlanTarget) => (target === undefined ? PLAN_PARAM : `${PLAN_PARAM}-${target}`);

// ---------------------------------------------------------------- what the plan offers in the next semester

/** How far a group is: `passed` counts to its minimum already, `enrolled` will once passed, `left` is still to choose. */
export type Progress = { min: Amount; passed: number; enrolled: number; left: number };

/** undefined when IS gives no minimum, or counts the missing part in another unit. */
export function groupProgress(g: PlanGroup): Progress | undefined {
  if (!g.min) return undefined;
  const { count, unit } = g.min;
  if (g.fulfilled) return { min: g.min, passed: count, enrolled: 0, left: 0 };
  if (!g.missing || g.missing.unit !== unit) return undefined;
  const enrolledSubjects = g.subjects.filter((s) => s.state === 'enrolled');
  if (unit === 'credits' && enrolledSubjects.some((s) => s.credits === null)) return undefined;
  const enrolled = unit === 'subjects' ? enrolledSubjects.length : enrolledSubjects.reduce((n, s) => n + s.credits!, 0);
  return { min: g.min, passed: Math.max(0, count - g.missing.count), enrolled, left: Math.max(0, g.missing.count - enrolled) };
}

/** Neither fulfilled nor enrolled; a state IS+ does not know stays in, shown in IS's words. */
const isOpen = (s: PlanSubject) => s.state === 'free' || s.state === 'other';

export type OfferGroup = { group: PlanGroup; subjects: PlanSubject[] };
export type Offer = {
  required: PlanSubject[];
  /** null when a required subject states no credits: a sum without it would be wrong. */
  requiredCredits: number | null;
  choose: OfferGroup[];
  /** Unfulfilled groups of the whole plan: IS ties them to no semester. */
  whole: OfferGroup[];
  /** The semester's subjects already enrolled or fulfilled. */
  taken: PlanSubject[];
};

/** What the plan offers in `semester`: what IS really lets the student enrol in is not on this page. */
export function offerOf(plan: StudyPlan, semester: Semester): Offer {
  const offers = (groups: PlanGroup[]): OfferGroup[] =>
    groups.filter((g) => !g.fulfilled).map((group) => ({ group, subjects: group.subjects.filter(isOpen) })).filter((o) => o.subjects.length);
  const required = semester.groups.filter((g) => g.obligation === 'povinny').flatMap((g) => g.subjects.filter(isOpen));
  return {
    required,
    requiredCredits: required.some((s) => s.credits === null) ? null : required.reduce((n, s) => n + s.credits!, 0),
    choose: offers(semester.groups.filter((g) => g.obligation !== 'povinny')),
    whole: offers(wholePlanOf(plan).flatMap((s) => s.groups)),
    taken: semester.groups.flatMap((g) => g.subjects.filter((s) => !isOpen(s))),
  };
}
