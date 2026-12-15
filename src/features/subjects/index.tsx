// Předměty: enrolled subjects of the current period (#predmety) and one subject (#predmety:<id>).
// Data hooks live here so switching between list and detail never refetches.
import { useEffect, useState } from 'preact/hooks';
import type { ViewProps } from '../registry';
import { useCached, type Cached } from '../../lib/cache';
import css from './subjects.css';
import {
  fetchAssessments,
  fetchCore,
  fetchSubmissions,
  fetchSyllabi,
  fetchTerms,
  localNow,
  MAX_AGE,
  type Assessment,
  type Core,
  type PerSubject,
} from './data';
import type { Submission, Syllabus, Term } from './parse';
import { ErrorNote } from './ui';
import { SubjectList, ListSkeleton } from './List';
import { SubjectDetail } from './Detail';

export type Data = {
  core: Core;
  coreState: Cached<Core>;
  terms: Cached<Term[]>;
  submissions: Cached<Submission[]>;
  syllabi: Cached<PerSubject<Syllabus>>;
  assessments: Cached<PerSubject<Assessment>>;
  now: string;
  refreshAll: () => void;
};

export function SubjectsView({ param, navigate }: ViewProps) {
  const core = useCached('subjects:core:v1', fetchCore, MAX_AGE.core);
  const terms = useCached('subjects:terms:v1', fetchTerms, MAX_AGE.terms);
  const submissions = useCached('subjects:submissions:v1', fetchSubmissions, MAX_AGE.submissions);
  return (
    <div class="sj">
      <style>{css}</style>
      {core.data ? (
        <Loaded core={core.data} coreState={core} terms={terms} submissions={submissions} param={param} navigate={navigate} />
      ) : core.error ? (
        <ErrorNote error={core.error} onRetry={core.refresh} />
      ) : (
        <ListSkeleton />
      )}
    </div>
  );
}

function Loaded(props: { core: Core; coreState: Cached<Core>; terms: Cached<Term[]>; submissions: Cached<Submission[]> } & ViewProps) {
  const ids = props.core.subjects.map((s) => s.id);
  // Keys carry the subject ids, so a new period (other subjects) never shows stale per-subject data.
  const syllabi = useCached(`subjects:syllabi:v1:${ids.join(',')}`, fetchSyllabi(ids, props.param), MAX_AGE.syllabi);
  const assessments = useCached(`subjects:assessment:v1:${ids.join(',')}`, fetchAssessments(props.core.subjects), MAX_AGE.assessment);
  const now = useNow();
  const data: Data = {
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

/** Local time, refreshed each minute so "dnes/zítra" and freshness labels stay right. */
function useNow(): string {
  const [now, setNow] = useState(localNow());
  useEffect(() => {
    const t = setInterval(() => setNow(localNow()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}
