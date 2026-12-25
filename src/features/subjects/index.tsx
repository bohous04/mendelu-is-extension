// Předměty: enrolled subjects of the current period (#predmety), one subject (#predmety:<id>), the study plan
// (#predmety:plan…) and the submission boxes (#predmety:odevzdavarny); the last two load only their own pages.
// Data hooks live here so switching between list and detail never refetches.
import { useMemo } from 'preact/hooks';
import type { ViewProps } from '../registry';
import { Freshness, SourcesFreshness } from '../../app/Freshness';
import { useQuery, type Cached } from '../../lib/cache';
import { useNotebook, type NotebookSubject } from '../../lib/notebook';
import { useStudentUid } from '../../lib/student';
import { useTerms, type TermList } from '../../lib/terms';
import { useWallClock } from '../../lib/time';
import css from './subjects.css';
import { assessmentsQuery, coreQuery, joinSubjects, submissionsQuery, syllabiQuery, type Assessment, type Core, type PerSubject, type Semester } from './data';
import type { Submission, Syllabus } from './parse';
import { ErrorNote } from './ui';
import { ListHeader, ListSkeleton, SubjectList } from './List';
import { SubjectDetail } from './Detail';
import { SubjectsSwitch } from './Switch';
import { parseSubjectsRoute } from './plan';
import { PlanView } from './PlanView';
import { SubmissionsView } from './SubmissionsView';
import { detailParam, parseDetailParam } from './tabs';

export type Data = {
  uid: string;
  core: Semester;
  coreState: Cached<Core>;
  notebookState: Cached<NotebookSubject[]>;
  terms: Cached<TermList>;
  submissions: Cached<Submission[]>;
  syllabi: Cached<PerSubject<Syllabus>>;
  assessments: Cached<PerSubject<Assessment>>;
  now: string;
  /** What "Obnovit" reloads; the freshness line reports on these. */
  sources: Cached<unknown>[];
  refreshAll: () => void;
};

export function SubjectsView(props: ViewProps) {
  const { uid, error } = useStudentUid();
  const route = parseSubjectsRoute(props.param);
  return (
    <div class="sj">
      <style>{css}</style>
      {uid && route?.view === 'plan' ? (
        <PlanView key={uid} uid={uid} target={route.target} />
      ) : uid && route ? (
        <SubmissionsView key={uid} uid={uid} />
      ) : uid ? (
        <Subjects key={uid} uid={uid} {...props} />
      ) : error ? (
        <>
          <ListHeader freshness={<Freshness loading={false} error={error} />} />
          <ErrorNote error={error} />
        </>
      ) : (
        <ListSkeleton freshness={<Freshness loading />} />
      )}
    </div>
  );
}

function Subjects({ uid, param, navigate }: ViewProps & { uid: string }) {
  const core = useQuery(coreQuery(uid));
  const notebook = useNotebook(uid);
  const terms = useTerms(uid);
  const submissions = useQuery(submissionsQuery(uid));
  if (core.data && notebook.data)
    return <Loaded uid={uid} coreState={core} notebookState={notebook} terms={terms} submissions={submissions} param={param} navigate={navigate} />;
  const error = core.data ? notebook.error : core.error;
  const freshness = <SourcesFreshness sources={[core, notebook]} />;
  if (error && !core.loading && !notebook.loading)
    return (
      <>
        <ListHeader middle={<SubjectsSwitch boxes={submissions.data} current="list" />} freshness={freshness} />
        <ErrorNote
          error={error}
          onRetry={() => {
            core.refresh();
            notebook.refresh();
          }}
        />
      </>
    );
  return <ListSkeleton middle={<SubjectsSwitch boxes={submissions.data} current="list" />} freshness={freshness} />;
}

type LoadedProps = { uid: string; coreState: Cached<Core>; notebookState: Cached<NotebookSubject[]>; terms: Cached<TermList>; submissions: Cached<Submission[]> } & ViewProps;

function Loaded(props: LoadedProps) {
  const { rows, ...rest } = props.coreState.data!;
  const notebook = props.notebookState.data!;
  const core = useMemo<Semester>(() => ({ ...rest, subjects: joinSubjects(rows, notebook) }), [props.coreState.data, notebook]);
  const route = props.param ? parseDetailParam(props.param) : undefined;
  const syllabi = useQuery(syllabiQuery(props.uid, core.subjects, route?.id));
  const assessments = useQuery(assessmentsQuery(props.uid, core.subjects));
  const now = useNow();
  const sources: Cached<unknown>[] = [props.coreState, props.notebookState, props.terms, props.submissions, assessments];
  const data: Data = {
    uid: props.uid,
    core,
    coreState: props.coreState,
    notebookState: props.notebookState,
    terms: props.terms,
    submissions: props.submissions,
    syllabi,
    assessments,
    now,
    sources,
    refreshAll: () => sources.forEach((c) => c.refresh()),
  };
  if (route)
    return (
      <SubjectDetail
        data={data}
        subject={core.subjects.find((s) => s.id === route.id)}
        id={route.id}
        tab={route.tab}
        setTab={(tab) => props.navigate('predmety', detailParam(route.id, tab))}
        back={() => props.navigate('predmety')}
      />
    );
  return <SubjectList data={data} open={(id) => props.navigate('predmety', id)} />;
}

/** Prague wall time, refreshed each minute so "dnes/zítra" and freshness labels stay right. */
function useNow(): string {
  return useWallClock(60_000).iso;
}
