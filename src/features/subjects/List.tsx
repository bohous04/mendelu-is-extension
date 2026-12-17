import type { ComponentChildren } from 'preact';
import { SourcesFreshness } from '../../app/Freshness';
import { PageHeader } from '../../app/PageHeader';
import type { Data } from './index';
import { assessmentFacts, attendance, creditSummary, daysUntil, fmtDeadline, grantedState, isoDeadline, subjectStatus, syllabusHref, type Subject } from './data';
import { COMPLETION, type Obligation, type Submission } from './parse';
import {
  AttendanceDots,
  AttendanceLine,
  ErrorNote,
  IconBook,
  IconFolder,
  OBLIGATION,
  plural,
  StatusPill,
} from './ui';

const GROUP_ORDER: Obligation[] = ['povinny', 'povinne-volitelny', 'volitelny', 'unknown'];

function periodTitle(period: string): string {
  const m = period.match(/^(ZS|LS)\s+(\d{4}\/\d{4})/);
  return m ? `${m[1] === 'ZS' ? 'Zimní' : 'Letní'} semestr ${m[2]}` : period;
}

function semesterOf(study: string): string {
  const m = study.match(/sem\s+(\d+)/);
  return m ? `${m[1]}. semestr studia` : '';
}

export function assessmentOf(data: Data, s: Subject) {
  const entry = data.assessments.data?.[s.id];
  return entry && 'ok' in entry ? entry.ok : undefined;
}

export function creditsOf(data: Data, s: Subject): number | null {
  const entry = data.syllabi.data?.[s.id];
  return entry && 'ok' in entry ? entry.ok.credits : null;
}

/** Why a subject's credits show as "–": the title of the dash. */
function missingCredits(data: Data, s: Subject): string {
  const entry = data.syllabi.data?.[s.id];
  if (entry && 'error' in entry) return `Kredity se ze sylabu nepodařilo zjistit (${entry.error}).`;
  if (entry) return 'Sylabus předmětu kredity neuvádí.';
  return data.syllabi.error ? `Sylaby se nepodařilo načíst (${data.syllabi.error.message}).` : 'Sylabus předmětu zatím není načtený.';
}

export function SubjectList({ data, open }: { data: Data; open: (id: string) => void }) {
  const { core } = data;
  const groups = GROUP_ORDER.map((o) => ({ o, subjects: core.subjects.filter((s) => s.obligation === o) })).filter((g) => g.subjects.length);
  const loadError = data.coreState.error ?? data.notebookState.error;
  return (
    <>
      <ListHeader
        sub={<ListSub parts={[periodTitle(core.period), core.info.programme, semesterOf(core.study)]} />}
        freshness={<SourcesFreshness sources={data.sources} primary={[data.coreState, data.notebookState]} />}
      />
      {loadError && <ErrorNote error={loadError} onRetry={data.refreshAll} />}
      <Credits data={data} />
      <section class="sj-card sj-tcard" aria-label="Zapsané předměty">
        <table class="sj-table">
          <thead>
            <tr>
              <th>Předmět</th>
              <th>Kr.</th>
              <th>Ukončení</th>
              <th class="sj-hide-md">Průběžné hodnocení</th>
              <th class="sj-hide-sm">Docházka na cvičení</th>
              <th>Co teď</th>
              <th class="sj-hide-sm">V IS</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => [
              <tr class="sj-group" key={g.o}>
                <td colSpan={7}>
                  <b>{OBLIGATION[g.o]}</b> · {g.subjects.length} {plural(g.subjects.length, 'předmět', 'předměty', 'předmětů')}
                  <GroupCredits data={data} subjects={g.subjects} />
                </td>
              </tr>,
              ...g.subjects.map((s) => <Row key={s.id} data={data} s={s} open={open} />),
            ])}
          </tbody>
        </table>
      </section>
      {data.terms.error && <p class="sj-inline-err" style="margin-top:8px">Termíny zkoušek se nepodařilo načíst, sloupec „Co teď“ proto nemusí být úplný.</p>}
      <div class="sj-below">
        <Submissions data={data} />
      </div>
    </>
  );
}

function GroupCredits({ data, subjects }: { data: Data; subjects: Subject[] }) {
  const credits = subjects.map((s) => creditsOf(data, s));
  if (credits.some((c) => c === null)) return null;
  const sum = credits.reduce((a, b) => a! + b!, 0)!;
  return <> · {sum} kr.</>;
}

/** period · programme · semester; a phone leaves the programme out (.sj-sub-long), so the line fits beside the age. */
function ListSub({ parts: [period, programme, semester] }: { parts: string[] }) {
  return (
    <>
      {period}
      {programme && <span class="sj-sub-long">{period && ' · '}{programme}</span>}
      {semester && `${period || programme ? ' · ' : ''}${semester}`}
    </>
  );
}

export function ListHeader({ sub, freshness }: { sub?: ComponentChildren; freshness: ComponentChildren }) {
  return <PageHeader title="Předměty" sub={sub} freshness={freshness} />;
}

function Credits({ data }: { data: Data }) {
  const { core } = data;
  const items = core.subjects.map((s) => ({ subject: s, credits: creditsOf(data, s), granted: grantedState(s, data.assessments.data) }));
  const known = items.every((i) => i.credits !== null);
  const grantedUnknown = items.some((i) => i.granted === null);
  const sum = creditSummary(items, core.stats);
  const { enrolled, obtained, granted, remaining } = sum;
  // Never a "Zbývá" from partial data: while what it depends on still loads, the legend is a skeleton.
  const pending = remaining === null && (data.assessments.loading || data.syllabi.loading);
  const pct = (n: number) => (enrolled ? `${Math.min(100, (n / enrolled) * 100)}%` : '0%');
  const hasGranted = sum.grantedSubjects.length > 0;
  const required = core.info.requiredCredits;
  const totalObtained = core.info.obtainedTotal;
  return (
    <section class="sj-card sj-credits" aria-label="Kredity">
      <div class="sj-cr-sem">
        <div class="sj-big">
          <span class="sj-label">Kredity za semestr</span>
          <strong>
            {obtained ?? '–'}
            <span> / {enrolled ?? '–'}</span>
          </strong>
          <span>získáno</span>
        </div>
        <div class="sj-cr-detail">
          <div
            class="sj-meter"
            role="img"
            aria-label={`Získáno ${obtained ?? '?'} z ${enrolled ?? '?'} kreditů${hasGranted ? `, ${granted ?? '?'} uznané a čekají na zápis` : ''}`}
          >
            {obtained !== null && <i data-k="obtained" style={`width:${pct(obtained)}`} />}
            {granted !== null && <i data-k="granted" style={`width:${pct(granted)}`} />}
          </div>
          <div class="sj-legend" aria-busy={pending || undefined}>
            {pending ? (
              // Words, not skeleton bars: next to bars the real "0 / 31" above read as placeholder data.
              <div class="sj-muted">Počítám, kolik kreditů zbývá…</div>
            ) : remaining === 0 && granted === 0 ? (
              <div>Všechny zapsané kredity máš získané.</div>
            ) : (
              <>
                {hasGranted && (granted === null || granted > 0) && (
                  <div title={sum.grantedSubjects.join(', ')}>
                    <i class="sj-key" data-k="granted" />
                    <b>{granted ?? '–'} kr. máš jisté:</b>{' '}
                    {sum.grantedSubjects.length === 1 ? `zápočet z předmětu ${sum.grantedSubjects[0]} je uznaný` : 'zápočty jsou uznané'}, jen ještě
                    {sum.grantedSubjects.length === 1 ? ' není' : ' nejsou'} v e-indexu
                  </div>
                )}
                <div>
                  <i class="sj-key" />
                  <b>Zbývá {remaining ?? '–'} kr.</b>
                  {known &&
                    sum.byKind.length > 0 &&
                    ': ' +
                      sum.byKind
                        .map((k) => `${k.credits} kr. za ${k.subjects > 1 ? `${k.subjects} ` : ''}${plural(k.subjects, ...KIND_WORDS[k.kind])}`)
                        .join(', ')}
                  {grantedUnknown && <span class="sj-inline-err"> Uznané zápočty se nepodařilo načíst, proto nevím, kolik zbývá.</span>}
                  {!known && !data.syllabi.loading && <span class="sj-inline-err"> Kredity některých předmětů se ze sylabu nepodařilo zjistit.</span>}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <div class="sj-cr-all">
        <div class="sj-big">
          <span class="sj-label">Celé studium</span>
          <strong>
            {totalObtained ?? '–'}
            <span> / {required ?? '–'}</span>
          </strong>
        </div>
        {required && totalObtained !== null ? (
          <div class="sj-meter sj-meter-thin">
            <i data-k="obtained" style={`width:${Math.min(100, (totalObtained / required) * 100)}%`} />
          </div>
        ) : null}
        <div class="sj-small sj-muted">
          {core.stats.average ? `Průměr za semestr ${core.stats.average.toLocaleString('cs-CZ')}` : 'Průměr se spočítá po první známce.'}
        </div>
      </div>
    </section>
  );
}

const KIND_WORDS: Record<Subject['completion'], [string, string, string]> = {
  zk: ['zkoušku', 'zkoušky', 'zkoušek'],
  zap: ['zápočet', 'zápočty', 'zápočtů'],
  kz: ['klasifikovaný zápočet', 'klasifikované zápočty', 'klasifikovaných zápočtů'],
  zak: ['zakončení kurzu', 'zakončení kurzu', 'zakončení kurzu'],
  other: ['jiné ukončení', 'jiná ukončení', 'jiných ukončení'],
};

function Row({ data, s, open }: { data: Data; s: Subject; open: (id: string) => void }) {
  const credits = creditsOf(data, s);
  const status = subjectStatus(s, data.terms.data, data.now, assessmentOf(data, s));
  const att = attendance(s);
  const comp = COMPLETION[s.completion];
  return (
    <tr
      class="sj-row"
      onClick={(e) => {
        if (!(e.target as Element).closest('a, button')) open(s.id);
      }}
    >
      <td class="c-name">
        <a class="sj-name" href={`#predmety:${s.id}`} title={s.name}>
          {s.name}
        </a>
        <span class="sj-code">{s.code}</span>
      </td>
      <td class="c-cr">
        <span class="sj-cr">
          {credits ?? (!data.syllabi.data && data.syllabi.loading ? <span class="sj-skel" style="width:22px" /> : <span class="sj-muted" title={missingCredits(data, s)}>–</span>)}
          {credits !== null && <small>kr.</small>}
        </span>
      </td>
      <td class="c-comp">
        <div>{comp.label}</div>
        <div class="sj-small sj-muted">{comp.label === 'Jiné ukončení' ? s.completionCode : comp.hint}</div>
      </td>
      <td class="sj-hide-md">
        <AssessmentCell data={data} s={s} />
      </td>
      <td class="sj-hide-sm">
        {att ? (
          <>
            <AttendanceDots summary={att} now={data.now} />
            <div class="sj-att">
              <AttendanceLine s={att} />
            </div>
          </>
        ) : (
          <span class="sj-muted" title="Vyučující u tohoto předmětu docházku nezapisuje">
            –
          </span>
        )}
      </td>
      <td class="c-status">
        <StatusPill status={status} now={data.now} termsLoading={!data.terms.data && data.terms.loading} />
      </td>
      <td class="sj-hide-sm">
        <div class="sj-rlinks">
          {s.folderHref ? (
            <a href={s.folderHref} target="_blank" title={`Složka s dokumenty předmětu ${s.name} v IS`}>
              <IconFolder /> Soubory
            </a>
          ) : (
            <span class="sj-muted" title="Předmět nemá v IS složku s dokumenty">
              <IconFolder /> –
            </span>
          )}
          <a href={syllabusHref(s.id)} target="_blank" title={`Sylabus předmětu ${s.name} v katalogu IS`}>
            <IconBook /> Sylabus
          </a>
        </div>
      </td>
    </tr>
  );
}

function AssessmentCell({ data, s }: { data: Data; s: Subject }) {
  if (!s.assessmentHref && !s.testsHref) return <span class="sj-muted" title="K předmětu nejsou vedené hodnoticí archy ani testy">–</span>;
  const entry = data.assessments.data?.[s.id];
  if (!entry) return !data.assessments.data && data.assessments.loading ? <span class="sj-skel" style="width:110px" /> : <span class="sj-muted">–</span>;
  if ('error' in entry) return <span class="sj-inline-err">Nenačteno</span>;
  const facts = assessmentFacts(entry.ok);
  if (!facts.length) return <span class="sj-muted sj-small">Zatím nic zapsáno</span>;
  return (
    <div>
      {facts.slice(0, 2).map((f, i) => (
        <div class="sj-fact">
          <span title={f.label}>{f.label}</span>
          <b>{f.value}</b>
          {i === 1 && facts.length > 2 && (
            <span class="sj-muted" title={facts.slice(2).map((x) => `${x.label}: ${x.value}`).join('\n')}>
              +{facts.length - 2}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

function Submissions({ data }: { data: Data }) {
  const subs = data.submissions.data;
  const name = (id: string) => data.core.subjects.find((s) => s.id === id)?.name ?? '';
  const by = (st: Submission['state']) => (subs ?? []).filter((x) => x.state === st);
  const open = by('open').sort((a, b) => isoDeadline(a.deadline).localeCompare(isoDeadline(b.deadline)));
  const done = by('submitted');
  const missed = by('closed');
  return (
    <section class="sj-card">
      <h2>
        Odevzdávárny {subs && <span class="sj-count">{open.length ? `${open.length} otevřené` : 'nic otevřeného'}</span>}
      </h2>
      {data.submissions.error && !subs ? (
        <p class="sj-inline-err">Odevzdávárny se nepodařilo načíst.</p>
      ) : !subs ? (
        <span class="sj-skel" style="width:60%" />
      ) : (
        <ul class="sj-list">
          {open.map((x) => (
            <li class="sj-sub">
              <span>
                <a href={`#predmety:${x.subjectId}`}>{x.name}</a>
                <div class="sj-small sj-muted">{name(x.subjectId)}</div>
              </span>
              <span class="sj-small sj-sub-st">
                do {fmtDeadline(x.deadline)}
                <div class="sj-muted">{deadlineIn(x.deadline, data.now)}</div>
              </span>
            </li>
          ))}
          {done.map((x) => (
            <li class="sj-sub">
              <span>
                <a href={`#predmety:${x.subjectId}`}>{x.name}</a>
                <div class="sj-small sj-muted">{name(x.subjectId)}</div>
              </span>
              <span class="sj-small sj-sub-st" style="color:var(--sj-ok)">
                Odevzdáno{x.points ? ` · ${x.points} b.` : ''}
              </span>
            </li>
          ))}
          {missed.map((x) => (
            <li class="sj-sub">
              <span>
                <a href={`#predmety:${x.subjectId}`}>{x.name}</a>
                <div class="sj-small sj-muted">{name(x.subjectId)}</div>
              </span>
              <span class="sj-small sj-muted sj-sub-st">
                Zavřeno {fmtDeadline(x.deadline.split(' ')[0])}
                <div>bez odevzdání</div>
              </span>
            </li>
          ))}
          {!subs.length && <li class="sj-empty">Žádná odevzdávárna tě letos nečeká.</li>}
        </ul>
      )}
    </section>
  );
}

function deadlineIn(deadline: string, now: string): string {
  const d = daysUntil(isoDeadline(deadline), now);
  return d < 0 ? 'po termínu' : d === 0 ? 'dnes' : d === 1 ? 'zítra' : `za ${d} ${plural(d, 'den', 'dny', 'dní')}`;
}

export function ListSkeleton({ freshness }: { freshness: ComponentChildren }) {
  return (
    <div aria-busy="true" aria-label="Načítám předměty">
      <ListHeader sub="Načítám zapsané předměty z IS…" freshness={freshness} />
      <section class="sj-card" style="margin-bottom:16px;height:140px">
        <span class="sj-skel" style="width:30%;height:28px;margin-bottom:16px" />
        <span class="sj-skel" style="height:14px" />
      </section>
      <section class="sj-card">
        {Array.from({ length: 7 }, () => (
          <div style="display:grid;grid-template-columns:2fr 1fr 1fr 2fr;gap:24px;padding:14px 4px;border-top:1px solid var(--border)">
            <span class="sj-skel" />
            <span class="sj-skel" style="width:40%" />
            <span class="sj-skel" style="width:70%" />
            <span class="sj-skel" style="width:60%" />
          </div>
        ))}
      </section>
    </div>
  );
}
