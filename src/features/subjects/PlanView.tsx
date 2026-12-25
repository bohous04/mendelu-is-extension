// Předměty → Studijní plán (#predmety:plan…): one semester of the plan at a time, the next one first, as what the
// student can enrol in. The plan says what it offers; what IS lets them enrol in is known only to IS.
import type { ComponentChildren } from 'preact';
import { SourcesFreshness } from '../../app/Freshness';
import { PageHeader } from '../../app/PageHeader';
import { useQuery } from '../../lib/cache';
import { submissionsQuery, syllabusHref } from './data';
import { COMPLETION, type EindexRow } from './parse';
import { allPeriodsQuery, enrolHref, groupProgress, offerOf, planParam, position, semestersOf, studyPlanQuery, wholePlanOf, type OfferGroup, type PlanTarget, type Semester } from './plan';
import type { Amount, PlanGroup, PlanSubject, StudyPlan } from './plan-parse';
import { ElectivesSection } from './ElectivesSection';
import css from './plan.css';
import { SubjectsSwitch } from './Switch';
import { ErrorNote, IconExternal, plural } from './ui';

export function PlanView({ uid, target }: { uid: string; target: PlanTarget }) {
  const plan = useQuery(studyPlanQuery(uid));
  const boxes = useQuery(submissionsQuery(uid));
  return (
    <div class="stp">
      <style>{css}</style>
      <PageHeader title="Předměty" sub="Semestry tvého studijního plánu" middle={<SubjectsSwitch boxes={boxes.data} current="plan" />} freshness={<SourcesFreshness sources={[plan]} />} />
      {plan.error && !plan.loading && <ErrorNote error={plan.error} onRetry={plan.refresh} />}
      {plan.data ? <Loaded uid={uid} plan={plan.data} target={target} /> : plan.loading && <Skeleton />}
    </div>
  );
}

function Skeleton() {
  return (
    <div class="stp-skel" aria-busy="true" aria-label="Načítám studijní plán z IS">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <span key={i} class="sj-skel" />
      ))}
    </div>
  );
}

function Loaded({ uid, plan, target }: { uid: string; plan: StudyPlan; target: PlanTarget }) {
  const semesters = semestersOf(plan);
  const { current, next } = position(plan);
  const shown = target ?? next ?? current ?? semesters[0].number;
  const semester = semesters.find((s) => s.number === shown);
  return (
    <>
      <nav class="stp-pick" aria-label="Semestr studia">
        <span class="stp-pick-label" aria-hidden="true">
          Semestr
        </span>
        {semesters.map(({ number }) => {
          const when = number === current ? 'teď' : number === next ? 'příští' : '';
          return (
            <a key={number} href={`#predmety:${planParam(number)}`} aria-current={number === shown ? 'page' : undefined} aria-label={`${number}. semestr${when && `, ${when}`}`}>
              {number}
              {when && <small>{when}</small>}
            </a>
          );
        })}
        {wholePlanOf(plan).length > 0 && (
          <a href={`#predmety:${planParam('cely')}`} aria-current={shown === 'cely' ? 'page' : undefined}>
            Bez semestru
          </a>
        )}
      </nav>
      {target === undefined && next === undefined && (
        <p class="stp-lead">
          {current === undefined
            ? `Aktuální období ${plan.period || 'z e-indexu'} v plánu není, takže nejde poznat, který semestr je příští.`
            : 'Plán nemá žádný další semestr, tohle je poslední.'}
        </p>
      )}
      {shown === 'cely' ? (
        <WholePlan plan={plan} />
      ) : !semester ? (
        <p class="stp-lead">Plán {String(shown)}. semestr nemá.</p>
      ) : shown === next ? (
        <NextSemester uid={uid} plan={plan} semester={semester} />
      ) : current !== undefined && semester.number < current ? (
        <PastSemester uid={uid} plan={plan} semester={semester} />
      ) : (
        <PlainSemester plan={plan} semester={semester} />
      )}
    </>
  );
}

// ---------------------------------------------------------------- wording

const UNITS: Record<Amount['unit'], [string, string, string]> = { subjects: ['předmět', 'předměty', 'předmětů'], credits: ['kredit', 'kredity', 'kreditů'] };
const amountText = ({ count, unit }: Amount) => `${count} ${plural(count, ...UNITS[unit])}`;

function ruleText(g: PlanGroup): string {
  if (g.obligation === 'povinny') return 'Musíš splnit všechny.';
  if (!g.min) return '';
  if (g.min.count === 0) return 'Nic z nich není povinné.';
  return g.min.unit === 'subjects' ? `Vyber aspoň ${amountText(g.min)}.` : `Vyber předměty aspoň za ${amountText(g.min)}.`;
}

/** How much of the group is done, in the words of what the student still has to do. */
function progressText(g: PlanGroup): string {
  if (g.fulfilled) return g.min?.count === 0 ? '' : 'Splněno.';
  const p = groupProgress(g);
  // Without a minimum (required subjects) or in another unit: IS's own count of what is missing.
  if (!p) return g.missing ? `Ke splnění chybí ${amountText(g.missing)}.` : '';
  const have = [p.passed && `splněno ${p.passed}`, p.enrolled && `zapsáno ${p.enrolled}`].filter(Boolean).join(', ');
  if (!p.left) return `Na minimum stačí, co už máš (${have}).`;
  return `${have ? `Máš ${have}, zbývá` : 'Zbývá'} vybrat ${p.min.unit === 'credits' ? amountText({ count: p.left, unit: 'credits' }) : p.left}.`;
}

const GROUP_TITLE: Record<PlanGroup['obligation'], string> = { povinny: 'Povinné', 'povinne-volitelny': 'Povinně volitelné', volitelny: 'Volitelné' };

function semesterTitle(s: Semester): string {
  const m = /^(ZS|LS) (\d{4}\/\d{4})/.exec(s.period);
  return `${s.number}. semestr${m ? ` · ${m[1] === 'ZS' ? 'zimní' : 'letní'} ${m[2]}` : ''}`;
}

/** Shown only where one semester mixes several plan or specialisation blocks. */
const planNames = (groups: PlanGroup[]) => new Set(groups.map((g) => g.plan)).size > 1;

// ---------------------------------------------------------------- the views of one semester

function NextSemester({ uid, plan, semester }: { uid: string; plan: StudyPlan; semester: Semester }) {
  const offer = offerOf(plan, semester);
  const named = planNames(semester.groups);
  const nothing = !offer.required.length && !offer.choose.length;
  return (
    <>
      <section class="stp-enrol" aria-label="Zápis předmětů">
        <div>
          <h2>{semesterTitle(semester)}</h2>
          <p>
            Tohle nabízí tvůj studijní plán. Jestli se předmět v semestru učí, má volná místa a splňuješ jeho podmínky, rozhoduje IS. Stejně tak kdy se zápis otevře.
          </p>
        </div>
        <a class="btn btn-primary stp-enrol-link" href={enrolHref(plan.ids.studium)} target="_blank" rel="noopener">
          Zapsat předměty v IS
          <IconExternal />
        </a>
      </section>
      {nothing && <p class="stp-lead">{offer.taken.length ? 'Z tohohle semestru už máš všechno potřebné zapsané nebo splněné.' : 'Plán pro tenhle semestr nemá žádné předměty.'}</p>}
      {offer.required.length > 0 && (
        <Group
          title="Povinné, zbývá zapsat"
          note={
            offer.requiredCredits === null
              ? 'Součet kreditů chybí: u některého předmětu je IS neuvádí.'
              : `${amountText({ count: offer.required.length, unit: 'subjects' })}, dohromady ${amountText({ count: offer.requiredCredits, unit: 'credits' })}.`
          }
          subjects={offer.required}
          plan={plan}
          offer
        />
      )}
      {offer.choose.map((o) => (
        <Offered key={o.group.subjects[0].id} o={o} plan={plan} named={named} />
      ))}
      {offer.whole.length > 0 && (
        <>
          <h2 class="stp-h2">Kdykoliv během studia</h2>
          <p class="stp-lead">Tyhle skupiny plán neváže na semestr. Jestli některý z předmětů příští semestr běží, uvidíš v IS.</p>
          {offer.whole.map((o) => (
            <Offered key={o.group.subjects[0].id} o={o} plan={plan} named={false} />
          ))}
        </>
      )}
      {offer.taken.length > 0 && <Group title="Už zapsané nebo splněné" subjects={offer.taken} plan={plan} />}
      <ElectivesSection uid={uid} plan={plan} semester={semester} />
    </>
  );
}

const Offered = ({ o, plan, named }: { o: OfferGroup; plan: StudyPlan; named: boolean }) => (
  <Group title={GROUP_TITLE[o.group.obligation]} from={named ? o.group.plan : ''} note={`${ruleText(o.group)} ${progressText(o.group)}`} subjects={o.subjects} plan={plan} offer />
);

function PlainSemester({ plan, semester, results }: { plan: StudyPlan; semester: Semester; results?: Map<string, EindexRow> }) {
  return (
    <>
      <h2 class="stp-h2">{semesterTitle(semester)}</h2>
      {!semester.period && <p class="stp-lead">IS tomuhle semestru zatím nepřiřadil období, takže k předmětům ještě neodkazuje sylaby.</p>}
      {semester.groups.length ? <Groups groups={semester.groups} plan={plan} results={results} /> : <p class="stp-lead">Plán pro tenhle semestr nemá žádné předměty.</p>}
    </>
  );
}

function PastSemester({ uid, plan, semester }: { uid: string; plan: StudyPlan; semester: Semester }) {
  const all = useQuery(allPeriodsQuery(uid, plan.ids));
  const rows = all.data?.find((p) => p.period === semester.period)?.rows;
  const planned = new Set(semester.groups.flatMap((g) => g.subjects.map((s) => s.id)));
  const extra = rows?.filter((r) => !planned.has(r.id)) ?? [];
  return (
    <>
      <PlainSemester plan={plan} semester={semester} results={new Map(rows?.map((r) => [r.id, r]))} />
      {all.error && !all.loading && <p class="sj-inline-err">Výsledky z e‑indexu se nepodařilo načíst ({all.error.message}).</p>}
      {all.data && !rows && <p class="stp-lead">E‑index k tomuhle semestru výsledky nemá.</p>}
      {extra.length > 0 && (
        <section class="stp-group">
          <h3>Další zapsané předměty z e‑indexu</h3>
          <ul class="stp-list">
            {extra.map((r) => (
              <li key={r.id}>
                <Name id={r.id} name={r.name} code={r.code} inApp={plan.enrolledNow.includes(r.id)} syllabus />
                <span class="stp-cr">{r.creditsObtained !== null && `${r.creditsObtained} kr.`}</span>
                <span class="stp-end">{COMPLETION[r.completion].label}</span>
                <span class="stp-state">{r.result || 'bez výsledku'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function WholePlan({ plan }: { plan: StudyPlan }) {
  return (
    <>
      {wholePlanOf(plan).map((s) => (
        <div key={s.kind === 'whole' ? s.title : s.number}>
          <h2 class="stp-h2">{s.kind === 'whole' && s.title}</h2>
          <Groups groups={s.groups} plan={plan} />
        </div>
      ))}
    </>
  );
}

function Groups({ groups, plan, results }: { groups: PlanGroup[]; plan: StudyPlan; results?: Map<string, EindexRow> }) {
  const named = planNames(groups);
  return (
    <>
      {groups.map((g) => (
        <Group key={g.subjects[0].id} title={GROUP_TITLE[g.obligation]} from={named ? g.plan : ''} note={`${ruleText(g)} ${progressText(g)}`} subjects={g.subjects} plan={plan} results={results} />
      ))}
    </>
  );
}

// ---------------------------------------------------------------- one group and its subjects

type GroupProps = { title: string; from?: string; note?: string; subjects: PlanSubject[]; plan: StudyPlan; results?: Map<string, EindexRow>; /** Subjects still to enrol: their state goes without saying. */ offer?: boolean };

function Group({ title, from, note, subjects, plan, results, offer }: GroupProps) {
  return (
    <section class="stp-group">
      <h3>
        {title}
        {from && <small>{from}</small>}
      </h3>
      {note?.trim() && <p>{note}</p>}
      <ul class="stp-list">
        {subjects.map((s) => (
          <li key={s.id}>
            <Name id={s.id} name={s.name} code={s.code} inApp={plan.enrolledNow.includes(s.id)} syllabus={s.syllabus} />
            <span class="stp-cr">{s.credits === null ? <span title="IS u předmětu kredity neuvádí">– kr.</span> : `${s.credits} kr.`}</span>
            <span class="stp-end">{COMPLETION[s.completion].label === 'Jiné ukončení' ? s.completionCode : COMPLETION[s.completion].label}</span>
            <State s={s} result={results?.get(s.id)?.result} offer={offer} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Enrolled now: its detail in IS+. Otherwise the syllabus in IS, when IS has one. */
function Name({ id, name, code, inApp, syllabus }: { id: string; name: string; code: string; inApp: boolean; syllabus: boolean }) {
  const body: ComponentChildren = (
    <>
      <span class="stp-name">
        {name}
        {!inApp && syllabus && <IconExternal />}
      </span>
      <span class="sj-code">{code}</span>
    </>
  );
  if (inApp) return <a class="stp-subj" href={`#predmety:${id}`}>{body}</a>;
  if (syllabus)
    return (
      <a class="stp-subj" href={syllabusHref(id)} target="_blank" rel="noopener" title="Sylabus v IS">
        {body}
      </a>
    );
  return <span class="stp-subj">{body}</span>;
}

function State({ s, result, offer }: { s: PlanSubject; result?: string; offer?: boolean }) {
  // IS's legend says NEZAPSÁNO is a subject not studied yet, so an earlier enrolment is worth saying as it stands.
  const before = s.state === 'free' && s.timesEnrolled > 0 ? `zapsáno už ${s.timesEnrolled}×` : '';
  const text = {
    passed: `Splněno${s.stateDate ? ` ${s.stateDate.replace(/(^|\.)0?(\d)/g, (_, dot: string, d: string) => `${dot && '. '}${d}`)}` : ''}`,
    enrolled: 'Zapsáno',
    free: before || (offer ? '' : 'Nezapsáno'),
    other: s.stateText || 'IS stav neuvádí',
  }[s.state];
  return (
    <span class="stp-state" data-state={s.state}>
      {result && <b>{result}</b>}
      {text}
    </span>
  );
}
