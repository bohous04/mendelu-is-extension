// Předměty: enrolled subjects of the current period (#predmety) and one subject (#predmety:<id>).
// Data hooks live here so switching between list and detail never refetches.
import type { ViewProps } from '../registry';
import { personalKey, useCached, type Cached } from '../../lib/cache';
import { useStudentUid } from '../../lib/student';
import { useTerms, type TermList } from '../../lib/terms';
import { useWallClock } from '../../lib/time';
import css from './subjects.css';
import { fetchAssessments, fetchCore, fetchSubmissions, fetchSyllabi, MAX_AGE, type Assessment, type Core, type PerSubject } from './data';
import type { Submission, Syllabus } from './parse';
import { ErrorNote } from './ui';
import { SubjectList, ListSkeleton } from './List';
import { SubjectDetail } from './Detail';

export type Data = {
  uid: string;
  core: Core;
  coreState: Cached<Core>;
  terms: Cached<TermList>;
  submissions: Cached<Submission[]>;
  syllabi: Cached<PerSubject<Syllabus>>;
  assessments: Cached<PerSubject<Assessment>>;
  now: string;
  refreshAll: () => void;
};

export function SubjectsView(props: ViewProps) {
  const { uid, error } = useStudentUid();
  return (
    <div class="sj">
      <style>{css}</style>
      {uid ? <Subjects key={uid} uid={uid} {...props} /> : error ? <ErrorNote error={error} /> : <ListSkeleton />}
    </div>
  );
}

function Subjects({ uid, param, navigate }: ViewProps & { uid: string }) {
  const core = useCached(personalKey(uid, 'subjects:core:v1'), fetchCore, MAX_AGE.core);
  const terms = useTerms(uid);
  const submissions = useCached(personalKey(uid, 'subjects:submissions:v1'), fetchSubmissions, MAX_AGE.submissions);
  if (core.data) return <Loaded uid={uid} core={core.data} coreState={core} terms={terms} submissions={submissions} param={param} navigate={navigate} />;
  if (core.error) return <ErrorNote error={core.error} onRetry={core.refresh} />;
  return <ListSkeleton />;
}

function Loaded(props: { uid: string; core: Core; coreState: Cached<Core>; terms: Cached<TermList>; submissions: Cached<Submission[]> } & ViewProps) {
  const ids = props.core.subjects.map((s) => s.id);
  // Keys carry the subject ids, so a new period (other subjects) never shows stale per-subject data.
  const syllabi = useCached(personalKey(props.uid, `subjects:syllabi:v1:${ids.join(',')}`), fetchSyllabi(ids, props.param), MAX_AGE.syllabi);
  const assessments = useCached(personalKey(props.uid, `subjects:assessment:v1:${ids.join(',')}`), fetchAssessments(props.core.subjects), MAX_AGE.assessment);
  const now = useNow();
  const data: Data = {
    uid: props.uid,
    core: props.core,
    coreState: props.coreState,
    terms: props.terms,
    submissions: props.submissions,
    syllabi,
    assessments,
    now,
    refreshAll: () => [props.coreState, props.terms, props.submissions, assessments].forEach((c) => c.refresh()),
  };
  const subject = props.param ? props.core.subjects.find((s) => s.id === props.param) : undefined;
  if (props.param)
    return <SubjectDetail data={data} subject={subject} id={props.param} back={() => props.navigate('predmety')} />;
  return <SubjectList data={data} open={(id) => props.navigate('predmety', id)} />;
}

/** Prague wall time, refreshed each minute so "dnes/zítra" and freshness labels stay right. */
function useNow(): string {
  return useWallClock(60_000).iso;
}
