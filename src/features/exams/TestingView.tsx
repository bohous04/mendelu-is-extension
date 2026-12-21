// "Testy a zkoušení" (#zkousky:testy), the Zkoušky tab's second view: every exam, credit and test term, submission
// deadline, written e-test and e-osnova test in one list by date (src/features/exams/testing.ts). It reads the sources
// the other views load (terms, e-index, notebook, submission boxes, e-test results) plus the e-osnovy; term durations
// come only from details the Termíny view has stored, so this view never reads a term's page itself.
import { createContext, type ComponentChildren } from 'preact';
import { useContext, useEffect, useMemo, useState } from 'preact/hooks';
import { Freshness, SourcesFreshness } from '../../app/Freshness';
import { PageHeader } from '../../app/PageHeader';
import type { ViewProps } from '../registry';
import { StorageError, useQuery, type Cached } from '../../lib/cache';
import { IsPageError, SessionExpiredError } from '../../lib/is';
import { useNotebook, type NotebookSubject } from '../../lib/notebook';
import { TERMS_PAGE, useTerms, type TermList } from '../../lib/terms';
import { useWallClock } from '../../lib/time';
import { assessmentsQuery, coreQuery, joinSubjects, submissionsQuery, type Core } from '../subjects/data';
import { extrasQuery, termDetailQuery, type Extras } from './data';
import { eosnovyQuery } from './eosnovy';
import examsCss from './exams.css';
import type { TermDetail } from './parse';
import switchCss from './switch.css';
import css from './testing.css';
import { buildOverview, whenParts, type Item, type OverviewSources } from './testing';

/** The route param of this view: #zkousky:testy. */
export const TESTING_PARAM = 'testy';

/** The tab's navigate, for the switch between its two views. */
export const ExamsNav = createContext<ViewProps['navigate'] | undefined>(undefined);

/** Termíny | Testy a zkoušení, in the page header of both views. Switching replaces the history entry, as tabs do. */
export function ExamsSwitch({ current }: { current: 'terminy' | 'testy' }) {
  const navigate = useContext(ExamsNav);
  if (!navigate) return null;
  const item = (id: 'terminy' | 'testy', label: string) => (
    <button type="button" aria-pressed={current === id} onClick={() => current !== id && navigate('zkousky', id === 'testy' ? TESTING_PARAM : undefined)}>
      {label}
    </button>
  );
  return (
    <div class="tz-switch" role="group" aria-label="Zobrazení">
      <style>{switchCss}</style>
      {item('terminy', 'Termíny')}
      {item('testy', 'Testy a zkoušení')}
    </div>
  );
}

const ExternalIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <path d="M6 3.5H3.5v9h9V10M9 3.5h3.5V7M12.5 3.5 7 9" />
  </svg>
);

function errorText(e: Error): string {
  if (e instanceof SessionExpiredError) return 'Přihlášení do IS vypršelo. Přihlas se znovu a obnov stránku.';
  if (e instanceof IsPageError) return `${e.message} IS možná změnil vzhled stránky.`;
  if (e instanceof StorageError) return e.message;
  return 'IS teď neodpovídá.';
}

export function TestingView({ uid, error }: { uid: string | undefined; error: Error | undefined }) {
  return (
    <section class="ex tz">
      <style>{examsCss + css}</style>
      {uid ? (
        <Testing key={uid} uid={uid} />
      ) : (
        <>
          <Header freshness={<Freshness loading={!error} error={error} />} />
          {error ? <Failed error={error} /> : <Skeleton />}
        </>
      )}
    </section>
  );
}

function Header({ freshness }: { freshness: ComponentChildren }) {
  return (
    <PageHeader title="Zkoušky" middle={<ExamsSwitch current="testy" />} freshness={freshness} />
  );
}

function Failed({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <div class="ex-state ex-state-error" role="alert">
      <p>{errorText(error)}</p>
      <div class="ex-state-actions">
        {retry && (
          <button class="btn" onClick={retry}>
            Zkusit znovu
          </button>
        )}
        <a class="ex-link" href={TERMS_PAGE} target="_blank" rel="noopener">
          Otevřít zkoušky v IS
          <ExternalIcon />
        </a>
      </div>
    </div>
  );
}

function Skeleton() {
  return (
    <div class="ex-skel-list" aria-busy="true" aria-label="Načítám testy a zkoušení z IS">
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} class="ex-skel ex-skel-row" />
      ))}
    </div>
  );
}

function Testing({ uid }: { uid: string }) {
  const terms = useTerms(uid);
  const core = useQuery(coreQuery(uid));
  const notebook = useNotebook(uid);
  const submissions = useQuery(submissionsQuery(uid));
  const eosnovy = useQuery(eosnovyQuery(uid));
  const base = { uid, terms, core, notebook, submissions, eosnovy };
  if (!terms.data) {
    const all = [terms, core, notebook, submissions, eosnovy];
    return (
      <>
        <Header freshness={<SourcesFreshness sources={all} primary={[terms]} />} />
        {terms.error && !terms.loading ? <Failed error={terms.error} retry={terms.refresh} /> : <Skeleton />}
      </>
    );
  }
  // The e-test results need the subjects joined with the notebook (the query Předměty loads too).
  return core.data && notebook.data ? <WithTests {...base} list={terms.data} coreData={core.data} notebookData={notebook.data} /> : <Body {...base} list={terms.data} />;
}

type Sources = {
  uid: string;
  terms: Cached<TermList>;
  core: Cached<Core>;
  notebook: Cached<NotebookSubject[]>;
  submissions: Cached<OverviewSources['submissions']>;
  eosnovy: Cached<OverviewSources['eosnovy']>;
};

function WithTests(props: Sources & { list: TermList; coreData: Core; notebookData: NotebookSubject[] }) {
  const subjects = useMemo(() => joinSubjects(props.coreData.rows, props.notebookData), [props.coreData, props.notebookData]);
  const assessments = useQuery(assessmentsQuery(props.uid, subjects));
  const tests: OverviewSources['tests'] = [];
  const failed: string[] = [];
  for (const s of subjects) {
    const a = assessments.data?.[s.id];
    if (!a || !s.testsHref) continue;
    if ('error' in a) failed.push(`E-testy ${s.name}: ${a.error}`);
    else if (a.ok.tests) tests.push({ subjectId: s.id, href: s.testsHref, results: a.ok.tests });
  }
  return <Body {...props} tests={assessments.data && tests} testsState={assessments} testProblems={failed} />;
}

/** Durations from term details already stored by the Termíny view; nothing is fetched for them here. */
function useStoredDetails(uid: string, list: TermList): Record<string, TermDetail | null | undefined> {
  const [details, setDetails] = useState<Record<string, TermDetail | null | undefined>>({});
  const ids = [...list.registered, ...list.available].map((t) => t.id);
  useEffect(() => {
    let live = true;
    const extrasKey = extrasQuery(uid, list).key;
    const keys = ids.map((id) => termDetailQuery(uid, list, id).key);
    chrome.storage.local.get([extrasKey, ...keys]).then(
      (got) => {
        const out: Record<string, TermDetail | null | undefined> = {};
        ids.forEach((id, i) => (out[id] = (got[keys[i]] as { data: TermDetail } | undefined)?.data));
        Object.assign(out, (got[extrasKey] as { data: Extras } | undefined)?.data.details);
        if (live) setDetails(out);
      },
      // Only the durations are missing then; the rows show without them.
      (e) => console.warn('IS+: uložené podrobnosti termínů nejde přečíst', e),
    );
    return () => {
      live = false;
    };
  }, [uid, ids.join(',')]);
  return details;
}

const SOURCE_NAMES: [keyof Sources, string][] = [
  ['core', 'předměty z e-indexu'],
  ['notebook', 'záznamník učitele'],
  ['submissions', 'odevzdávárny'],
  ['eosnovy', 'e-osnovy'],
];

function Body(props: Sources & { list: TermList; tests?: OverviewSources['tests']; testsState?: Cached<unknown>; testProblems?: string[] }) {
  const nowIso = useWallClock(60_000).iso;
  const details = useStoredDetails(props.uid, props.list);
  const o = buildOverview(
    { terms: props.list, details, subjects: props.core.data?.rows, submissions: props.submissions.data, tests: props.tests, eosnovy: props.eosnovy.data },
    nowIso,
  );
  const named: [Cached<unknown>, string][] = [...SOURCE_NAMES.map(([k, name]) => [props[k] as Cached<unknown>, name] as [Cached<unknown>, string])];
  if (props.testsState) named.push([props.testsState, 'výsledky e-testů']);
  const sources = [props.terms, ...named.map(([c]) => c)];
  const loading = named.filter(([c]) => c.loading && c.data === undefined).map(([, n]) => n);
  const failed = named.filter(([c]) => c.error && !c.loading);
  const problems = [
    ...failed.map(([c, n]) => `${n.charAt(0).toUpperCase() + n.slice(1)}: ${errorText(c.error!)}${c.data !== undefined ? ' Ukazuji data z dřívějška.' : ''}`), ...(props.testProblems ?? []), ...o.problems];

  return (
    <>
      <Header freshness={<SourcesFreshness sources={sources} primary={[props.terms]} />} />
      {problems.length > 0 && (
        <div class="tz-problems" role="status">
          <p>Něco se nenačetlo:</p>
          <ul>
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          {failed.length > 0 && (
            <button class="btn btn-sm" onClick={() => failed.forEach(([c]) => c.refresh())}>
              Zkusit znovu
            </button>
          )}
        </div>
      )}
      {loading.length > 0 && <p class="tz-loading">Načítám ještě {loading.join(', ')}…</p>}
      <Group id="tz-up" title="Nadcházející" items={o.upcoming} nowIso={nowIso} empty="Nic tě nečeká: žádný zapsaný termín, otevřená odevzdávárna ani test." />
      <Group id="tz-past" title="Proběhlé" items={o.past} nowIso={nowIso} empty="Zatím nic neproběhlo." />
    </>
  );
}

function Group(props: { id: string; title: string; items: Item[]; nowIso: string; empty: string }) {
  return (
    <section class="tz-group" aria-labelledby={props.id}>
      <h2 id={props.id}>
        {props.title} <span class="ex-count">{props.items.length}</span>
      </h2>
      {props.items.length ? (
        <ul class="tz-list">
          {props.items.map((i) => (
            <Row key={i.key} item={i} nowIso={props.nowIso} />
          ))}
        </ul>
      ) : (
        <p class="ex-empty">{props.empty}</p>
      )}
    </section>
  );
}

function Row({ item: i, nowIso }: { item: Item; nowIso: string }) {
  const w = i.when && whenParts(i.when, nowIso);
  const duration = i.durationMin ? `${i.durationMin} min` : undefined;
  const inApp = i.href.startsWith('#');
  return (
    <li class={`tz-row tz-k-${i.kind}${i.past ? ' is-past' : ''}`}>
      <div class="tz-when">
        {w ? (
          <>
            <span class="tz-day">
              {w.prefix && <span class="tz-pre">{w.prefix} </span>}
              {w.day}
            </span>
            {w.time && <span class="tz-time">{w.time}</span>}
            {w.sub && <span class="tz-sub">{w.sub}</span>}
          </>
        ) : (
          <span class="tz-sub">bez data</span>
        )}
      </div>
      <div class="tz-main">
        <span class="tz-type">
          <span class="tz-mark" aria-hidden="true" />
          {i.label}
          {i.title && <span class="tz-title"> · {i.title}</span>}
        </span>
        <span class="tz-subj">{i.subject || <span class="ex-muted">Předmět neuveden</span>}</span>
        {(i.place || duration) && (
          <span class="tz-meta">
            {i.roomId ? (
              <a class="ex-room" href={`#mapa:${i.roomId}`} title="Ukázat na mapě">
                {i.place}
              </a>
            ) : (
              i.place
            )}
            {i.place && duration && ' · '}
            {duration}
          </span>
        )}
        {i.note && <span class="tz-note">{i.note}</span>}
      </div>
      <div class="tz-state">
        <span class={`tz-status is-${i.status.tone}`}>{i.status.text}</span>
        {i.result && <span class="tz-result">{i.result}</span>}
        {inApp ? (
          <a class="ex-link tz-go" href={i.href}>
            Vybrat termín
          </a>
        ) : (
          <a class="ex-link tz-go" href={i.href} target="_blank" rel="noopener" aria-label={`Otevřít v IS: ${[i.label, i.title, i.subject].filter(Boolean).join(', ')}`}>
            V IS
            <ExternalIcon />
          </a>
        )}
      </div>
    </li>
  );
}
