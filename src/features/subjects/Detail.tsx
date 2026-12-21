import { useId, useRef, useState } from 'preact/hooks';
import { FolderFiles } from '../../app/Files';
import type { Data } from './index';
import { termInfoUrl, type Term } from '../../lib/terms';
import { attendance, daysUntil, fmtDeadline, fmtNum, fmtTermDate, isoDeadline, prettyEvent, subjectStatus, subjectTerms, syllabusHref, type Subject } from './data';
import { COMPLETION, resultState, type Sheet, type Syllabus, type TestResult } from './parse';
import { assessmentOf, creditsOf } from './List';
import { PassRateCard } from './PassRate';
import { useMatrosLink } from '../../lib/matros';
import { ClassmatesCard } from './Classmates';
import { DETAIL_TABS, tabAfterKey, type DetailTab } from './tabs';
import { initials } from '../../lib/people';
import {
  AttendanceDots,
  AttendanceLine,
  IconBack,
  IconBook,
  IconCheck,
  IconChart,
  IconClock,
  IconExternal,
  IconFolder,
  IconInbox,
  IconOverview,
  IconPeople,
  plural,
} from './ui';

const OBLIGATION_CHIP: Record<Subject['obligation'], string> = {
  povinny: 'Povinný',
  'povinne-volitelny': 'Povinně volitelný',
  volitelny: 'Volitelný',
  unknown: '',
};

type DetailProps = { data: Data; subject: Subject | undefined; id: string; tab: DetailTab; setTab: (tab: DetailTab) => void; back: () => void };

export function SubjectDetail({ data, subject, id, tab, setTab, back }: DetailProps) {
  const ids = useId();
  if (!subject)
    return (
      <>
        <BackLink back={back} />
        <section class="sj-card">
          <h2>Předmět nenalezen</h2>
          <p class="sj-muted">
            Mezi předměty zapsanými v aktuálním období žádný s číslem {id} není. <a href={syllabusHref(id)}>Otevřít sylabus v IS</a>
          </p>
        </section>
      </>
    );
  const syl = data.syllabi.data?.[subject.id];
  const syllabus = syl && 'ok' in syl ? syl.ok : undefined;
  const credits = creditsOf(data, subject);
  const comp = COMPLETION[subject.completion];
  return (
    <>
      <BackLink back={back} />
      <header class="sj-dhead">
        <div>
          <span class="sj-code">{subject.code}</span>
          <h1>{subject.name}</h1>
          <div class="sj-chips">
            {OBLIGATION_CHIP[subject.obligation] && <span class="sj-chip">{OBLIGATION_CHIP[subject.obligation]}</span>}
            <span class="sj-chip">
              <b>{comp.label}</b>
              {comp.hint ? ` · ${comp.hint}` : ''}
            </span>
            <span class="sj-chip">
              <b>{credits ?? '–'}</b> {credits === null ? 'kr.' : plural(credits, 'kredit', 'kredity', 'kreditů')}
            </span>
            {syllabus?.language && <span class="sj-chip">{syllabus.language}</span>}
          </div>
        </div>
        <div class="sj-links">
          {subject.assessmentHref && (
            <a class="sj-link" href={subject.assessmentHref} target="_blank">
              <IconChart /> Hodnoticí archy
            </a>
          )}
          {subject.autoHref && (
            <a class="sj-link" href={subject.autoHref} target="_blank">
              <IconChart /> Celkové hodnocení
            </a>
          )}
          <MatrosLink uid={data.uid} subject={subject} />
        </div>
      </header>
      <DetailTabs ids={ids} tab={tab} setTab={setTab} />
      {/* Only the shown tab is rendered, so Soubory, Spolužáci and Úspěšnost ask IS for nothing until opened. */}
      <div class="sj-panel" role="tabpanel" id={`${ids}-panel`} aria-labelledby={`${ids}-${tab}`} tabIndex={0}>
        {tab === 'prehled' && (
          <div class="sj-grid">
            <div class="sj-col">
              <ResultCard data={data} subject={subject} />
              <TermsCard data={data} subject={subject} />
            </div>
            <div class="sj-col">
              <AttendanceCard data={data} subject={subject} />
              <SubmissionsCard data={data} subject={subject} />
            </div>
          </div>
        )}
        {tab === 'sylabus' && (
          <div class="sj-grid sj-syl-grid">
            <div class="sj-col">
              <RequirementsCard syllabus={syllabus} />
              <SyllabusCard subject={subject} syllabus={syllabus} loading={data.syllabi.loading} error={syl && 'error' in syl ? syl.error : undefined} />
            </div>
            <div class="sj-col">
              <TeachersCard syllabus={syllabus} loading={data.syllabi.loading} error={!!syl && 'error' in syl} />
            </div>
          </div>
        )}
        {tab === 'soubory' && <FilesCard uid={data.uid} subject={subject} />}
        {tab === 'spoluzaci' && (
          <div class="sj-col sj-narrow">
            <ClassmatesCard data={data} subject={subject} />
          </div>
        )}
        {tab === 'uspesnost' && (
          <div class="sj-narrow">
            <PassRateCard key={subject.id} uid={data.uid} subject={subject} />
          </div>
        )}
      </div>
    </>
  );
}

/** The subject's page on Matroš, or PEF's materials section when Matroš has no match (src/lib/matros.ts); the title says which. */
function MatrosLink({ uid, subject }: { uid: string; subject: Subject }) {
  const link = useMatrosLink(uid, subject.id, subject.code, subject.name);
  return link ? (
    <a class="sj-link" href={link.href} target="_blank" rel="noopener noreferrer" title={link.title}>
      <IconExternal /> {link.exact ? 'Materiály (Matroš)' : 'Materiály PEF (Matroš)'}
    </a>
  ) : null;
}

const TAB_ICONS: Record<DetailTab, () => preact.JSX.Element> = {
  prehled: IconOverview,
  sylabus: IconBook,
  soubory: IconFolder,
  spoluzaci: IconPeople,
  uspesnost: IconChart,
};

/** The detail's sub-tabs. Arrows, Home and End move the focus; Enter or Space opens the tab (manual activation: each
 * tab may load IS pages, which arrowing past it should not start). */
function DetailTabs({ ids, tab, setTab }: { ids: string; tab: DetailTab; setTab: (tab: DetailTab) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const focused = (e.target as HTMLElement).dataset.tab as DetailTab | undefined;
    const to = focused && tabAfterKey(focused, e.key);
    if (!to) return;
    e.preventDefault();
    const el = row.current?.querySelector<HTMLElement>(`[data-tab="${to}"]`);
    el?.focus();
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  return (
    <div class="sj-tabs" role="tablist" aria-label="Části předmětu" ref={row} onKeyDown={onKeyDown}>
      {DETAIL_TABS.map((t) => {
        const Icon = TAB_ICONS[t.id];
        const on = t.id === tab;
        return (
          <button
            type="button"
            role="tab"
            id={`${ids}-${t.id}`}
            data-tab={t.id}
            aria-selected={on}
            aria-controls={on ? `${ids}-panel` : undefined}
            tabIndex={on ? 0 : -1}
            onClick={() => setTab(t.id)}
          >
            <Icon />
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

function BackLink({ back }: { back: () => void }) {
  return (
    <a
      class="sj-back"
      href="#predmety"
      onClick={(e) => {
        e.preventDefault();
        back();
      }}
    >
      <span style="display:inline-grid;width:16px;height:16px">
        <IconBack />
      </span>
      Všechny předměty
    </a>
  );
}

const PENDING_TEXT: Record<Subject['completion'], string> = {
  zk: 'Předmět končí zkouškou. Známku uvidíš tady hned, jak ji vyučující zapíše do e‑indexu.',
  zap: 'Předmět končí zápočtem. Jakmile ho vyučující zapíše do e‑indexu, uvidíš ho tady.',
  kz: 'Předmět končí klasifikovaným zápočtem. Známku uvidíš tady po zápisu do e‑indexu.',
  zak: 'Předmět končí zakončením kurzu: stačí ho absolvovat, známka se nedává.',
  other: 'Výsledek uvidíš tady po zápisu do e‑indexu.',
};

function ResultCard({ data, subject }: { data: Data; subject: Subject }) {
  const state = resultState(subject);
  const granted = subjectStatus(subject, data.terms.data, data.now, assessmentOf(data, subject)).kind === 'granted';
  const tone = state === 'passed' || granted ? 'ok' : state === 'failed' ? 'bad' : undefined;
  return (
    <section class="sj-card">
      <h2>Výsledek a průběžné hodnocení</h2>
      <div class="sj-hero">
        <div class="sj-grade" data-tone={tone}>
          {subject.grade ?? (state === 'passed' || granted ? <IconCheck /> : state === 'pending' ? <IconClock /> : '!')}
        </div>
        <div>
          {granted ? (
            <>
              <h3>Zápočet máš</h3>
              <p>Vyučující ho zapsal do hodnoticího archu. V e‑indexu zatím není, předmět se započítá po zápisu.</p>
            </>
          ) : state === 'pending' ? (
            <>
              <h3>Zatím bez výsledku</h3>
              <p>{PENDING_TEXT[subject.completion]}</p>
            </>
          ) : (
            <>
              <h3>{subject.result}</h3>
              <p>
                {[
                  subject.attempt ? `${subject.attempt}. pokus` : '',
                  subject.resultDate ? `zapsáno ${subject.resultDate}` : '',
                  subject.creditsObtained ? `získáno ${subject.creditsObtained} kr.` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </>
          )}
        </div>
      </div>
      <Assessment data={data} subject={subject} />
    </section>
  );
}

function TermsCard({ data, subject }: { data: Data; subject: Subject }) {
  const [showAlt, setShowAlt] = useState(false);
  const [showAllOpen, setShowAllOpen] = useState(false);
  const passed = resultState(subject) === 'passed';
  const list = data.terms.data;
  const t = list ? subjectTerms(subject.id, list, data.now) : null;
  const open = passed || !t ? [] : t.open;
  const alternatives = passed || !t ? [] : t.alternatives;
  const altKinds = [...new Set(alternatives.map((x) => x.kind.replace(' - ', ' – ')))];
  return (
    <section class="sj-card">
      <h2>Termíny</h2>
      {data.terms.error && !t ? (
        <p class="sj-inline-err">Termíny se nepodařilo načíst.</p>
      ) : !t ? (
        <span class="sj-skel" style="width:50%" />
      ) : !t.registered.length && !open.length && !alternatives.length ? (
        <p class="sj-empty">{passed ? 'Hotovo, žádné další termíny tě nečekají.' : 'K předmětu zatím nejsou vypsané žádné termíny.'}</p>
      ) : (
        <>
          {t.registered.length > 0 && <div class="sj-subh" style="margin-top:0">Máš termín</div>}
          {t.registered.map((x) => (
            <TermRow t={x} section="registered" href={termInfoUrl(list!, x.id)} now={data.now} />
          ))}
          {alternatives.length > 0 && (
            <p class="sj-small sj-muted sj-alt">
              Termín už máš ({altKinds.join(', ')}).{' '}
              {plural(alternatives.length, 'Je ještě 1 jiný volný termín', `Jsou ještě ${alternatives.length} jiné volné termíny`, `Je ještě ${alternatives.length} jiných volných termínů`)}.{' '}
              <button class="sj-more" style="margin:0" onClick={() => setShowAlt(!showAlt)} aria-expanded={showAlt}>
                {showAlt ? 'Skrýt' : 'Ukázat'}
              </button>
            </p>
          )}
          {showAlt && alternatives.map((x) => <TermRow t={x} section="available" href={termInfoUrl(list!, x.id)} now={data.now} />)}
          {open.length > 0 && (
            <div class="sj-subh" style={t.registered.length ? undefined : 'margin-top:0'}>
              Můžeš se přihlásit · {open.length} {plural(open.length, 'termín', 'termíny', 'termínů')}
            </div>
          )}
          {(showAllOpen ? open : open.slice(0, OPEN_SHOWN)).map((x) => (
            <TermRow t={x} section="available" href={termInfoUrl(list!, x.id)} now={data.now} />
          ))}
          {open.length > OPEN_SHOWN && (
            <button class="sj-more" style="margin-top:4px" onClick={() => setShowAllOpen(!showAllOpen)} aria-expanded={showAllOpen}>
              {showAllOpen ? 'Zobrazit méně' : `Zobrazit další ${open.length - OPEN_SHOWN}`}
            </button>
          )}
          {t.closed.length > 0 && !passed && (
            <p class="sj-small sj-muted" style="margin-top:8px">
              {t.closed.length === 1
                ? '1 další termín je vypsaný, ale teď se na něj přihlásit nejde.'
                : `${t.closed.length} ${plural(t.closed.length, '', 'další termíny jsou vypsané', 'dalších termínů je vypsaných')}, ale teď se na ně přihlásit nejde.`}
            </p>
          )}
        </>
      )}
      <div class="sj-links" style="margin-top:14px">
        <a class="sj-link" href="/auth/student/terminy_seznam.pl?lang=cz">
          <IconExternal /> Přihlašování na zkoušky v IS
        </a>
      </div>
    </section>
  );
}

const OPEN_SHOWN = 3;

/** Registration deadline (Prague wall time), highlighted when it ends today or tomorrow. */
function RegisterUntil({ until, now }: { until: string; now: string }) {
  const d = daysUntil(until, now);
  const at = ` do ${until.slice(11).replace(/^0/, '')}`;
  const text = d === 0 ? `přihlásit dnes${at}` : d === 1 ? `přihlásit zítra${at}` : `přihlásit do ${fmtTermDate(until)}`;
  return <span style={d <= 1 ? 'color:var(--sj-warn);font-weight:600' : undefined}> · {text}</span>;
}

function TermRow({ t, section, href, now }: { t: Term; section: 'registered' | 'available'; href: string; now: string }) {
  const d = daysUntil(t.start, now);
  return (
    <div class="sj-term">
      <div class="sj-when">
        <b>{fmtTermDate(t.start)}</b>
        <span>{d === 0 ? 'dnes' : d === 1 ? 'zítra' : `za ${d} ${plural(d, 'den', 'dny', 'dní')}`}</span>
      </div>
      <div>
        <div>
          {t.form ? `${t.kind} (${t.form})` : t.kind}
          {t.room ? <span class="sj-muted"> · {t.room}</span> : null}
        </div>
        <div class="sj-small sj-muted">
          {[
            t.attempts.join(' / '),
            t.capacity !== undefined && t.taken !== undefined ? `obsazeno ${t.taken}/${t.capacity}${t.taken >= t.capacity ? ' (plno)' : ''}` : '',
            section === 'registered' && t.unregTo ? `odhlásit do ${fmtTermDate(t.unregTo)}` : '',
          ]
            .filter(Boolean)
            .join(' · ')}
          {section === 'available' && t.regTo && <RegisterUntil until={t.regTo} now={now} />}
        </div>
      </div>
      <a class="sj-tag" href={href} target="_blank" title="Podrobnosti o termínu v IS">
        Detail
      </a>
    </div>
  );
}

function Assessment({ data, subject }: { data: Data; subject: Subject }) {
  const entry = data.assessments.data?.[subject.id];
  const sheets = entry && 'ok' in entry ? entry.ok.sheets ?? [] : [];
  const tests = entry && 'ok' in entry ? entry.ok.tests ?? [] : [];
  const sections = [...new Set(sheets.map((s) => s.section))];
  return (
    <div class="sj-assess">
      {!subject.assessmentHref && !subject.testsHref ? (
        <p class="sj-empty">Vyučující k tomuto předmětu nevede v IS hodnoticí archy ani testy, body tu proto nebudou.</p>
      ) : !entry ? (
        data.assessments.loading ? <span class="sj-skel" style="width:60%" /> : <p class="sj-empty">Nenačteno.</p>
      ) : 'error' in entry ? (
        <p class="sj-inline-err">Hodnoticí archy se nepodařilo načíst ({entry.error}).</p>
      ) : !sheets.length && !tests.length ? (
        <p class="sj-empty">Vyučující ti zatím nic nezapsal.</p>
      ) : (
        <>
          {sections.map((sec) => (
            <>
              <div class="sj-subh">{sec.replace(/^Archy ze cvičení - /, 'Hodnoticí archy ze cvičení: ')}</div>
              {sheets.filter((s) => s.section === sec).map((s) => <SheetView s={s} />)}
            </>
          ))}
          {tests.length > 0 && <TestsView tests={tests} />}
        </>
      )}
    </div>
  );
}

function SheetView({ s }: { s: Sheet }) {
  return (
    <div class="sj-sheet">
      <div class="sj-sheet-head">
        <b>{s.name}</b>
        {s.kind === 'points' && <span>{s.total !== null ? <b>{fmtNum(s.total)} b.</b> : null}</span>}
        {s.kind === 'result' && (
          <span style={/^započteno/.test(s.result) ? 'color:var(--sj-ok);font-weight:600' : 'font-weight:600'}>
            {s.result}
            {s.date && <span class="sj-muted" style="font-weight:400"> · {s.date}</span>}
          </span>
        )}
        {s.kind === 'empty' && <span class="sj-muted sj-small">zatím nic zapsáno</span>}
      </div>
      {(s.kind === 'table' || (s.kind === 'points' && !onlyTotal(s))) && s.items.length > 0 && (
        <div class="sj-cells">
          {s.kind === 'points' && <span class="sj-small sj-muted">Rozpis bodů</span>}
          {s.items.map((it) => (
            <span class="sj-cell" title={`${it.label}: ${it.value}`}>
              <span>{it.label}</span>
              <b>{it.value}</b>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** A point sheet with one column says nothing beyond its total ("Bonusy 5 b." vs a lone "V / 5" box). */
function onlyTotal(s: Extract<Sheet, { kind: 'points' }>): boolean {
  return s.items.length === 1 && s.total !== null && Number(s.items[0].value.replace(',', '.')) === s.total;
}

function TestsView({ tests }: { tests: TestResult[] }) {
  return (
    <>
      <div class="sj-subh">E-testy</div>
      {tests.map((t) => (
        <div class="sj-sheet">
          <div class="sj-sheet-head">
            <b>{t.name}</b>
            <span>
              <b>
                {t.points !== null ? fmtNum(t.points) : '–'} z {t.max ?? '–'} b.
              </b>
              {t.percent !== null && <span class="sj-muted"> · {fmtNum(t.percent)} %</span>}
            </span>
          </div>
          {t.submitted && <div class="sj-small sj-muted">odevzdáno {t.submitted}</div>}
        </div>
      ))}
    </>
  );
}

function FilesCard({ uid, subject }: { uid: string; subject: Subject }) {
  return (
    <section class="sj-card">
      {subject.folderHref ? (
        <FolderFiles key={subject.folderHref} uid={uid} href={subject.folderHref} heading="h2" code={subject.code} />
      ) : (
        <>
          <h2>Soubory</h2>
          <p class="sj-empty">Předmět nemá v IS složku s dokumenty.</p>
        </>
      )}
    </section>
  );
}

function AttendanceCard({ data, subject }: { data: Data; subject: Subject }) {
  const tracked = subject.events.filter((e) => e.occurrences.some((o) => o.status !== 'none'));
  const total = attendance(subject);
  return (
    <section class="sj-card">
      <h2>
        Docházka
        {total && (
          <span class="sj-count">
            <AttendanceLine s={total} />
          </span>
        )}
      </h2>
      {!tracked.length ? (
        <p class="sj-empty">
          {subject.events.length
            ? 'Vyučující tu docházku zatím nezapisuje.'
            : 'Předmět nemá v rozvrhu žádné hodiny.'}
        </p>
      ) : (
        <>
          {tracked.map((e) => {
            const s = attendance({ events: [e] })!;
            return (
              <div class="sj-att-ev">
                <div class="sj-small">{prettyEvent(e.label)}</div>
                <AttendanceDots summary={s} now={data.now} />
              </div>
            );
          })}
          <div class="sj-att-legend">
            <span>
              <i class="sj-dot" data-s="present" /> účast
            </span>
            <span>
              <i class="sj-dot" data-s="absent" /> absence
            </span>
            <span>
              <i class="sj-dot" data-s="excused" /> omluveno
            </span>
            <span>
              <i class="sj-dot" data-s="late" /> pozdě / dřív
            </span>
            <span>
              <i class="sj-dot" data-s="past" /> nezapsáno
            </span>
          </div>
        </>
      )}
    </section>
  );
}

function SubmissionsCard({ data, subject }: { data: Data; subject: Subject }) {
  const subs = (data.submissions.data ?? []).filter((x) => x.subjectId === subject.id);
  if (!subs.length) return null;
  const label = { open: 'otevřeno', submitted: 'odevzdáno', closed: 'zavřeno bez odevzdání' } as const;
  return (
    <section class="sj-card">
      <h2>Odevzdávárny</h2>
      <ul class="sj-list">
        {subs
          .sort((a, b) => isoDeadline(a.deadline).localeCompare(isoDeadline(b.deadline)))
          .map((x) => (
            <li class="sj-sub">
              <span>
                {x.name}
                <div class="sj-small sj-muted">do {fmtDeadline(x.deadline)}</div>
              </span>
              <span class="sj-small sj-sub-st" style={`${x.state === 'submitted' ? 'color:var(--sj-ok)' : x.state === 'open' ? 'color:var(--sj-warn)' : 'color:var(--muted)'}`}>
                {label[x.state]}
                {x.points ? ` · ${x.points} b.` : ''}
              </span>
            </li>
          ))}
      </ul>
      <a class="sj-more" href="/auth/student/odevzdavarny.pl?lang=cz">
        <span style="display:inline-flex;gap:6px;align-items:center">
          <span style="display:inline-grid;width:14px;height:14px">
            <IconInbox />
          </span>
          Odevzdávárny v IS
        </span>
      </a>
    </section>
  );
}

function TeachersCard({ syllabus, loading, error }: { syllabus: Syllabus | undefined; loading: boolean; error: boolean }) {
  const g = syllabus?.guarantor;
  const isGuarantor = (t: { name: string; personId: string | null }) => !!g && (t.personId ? t.personId === g.personId : t.name === g.name);
  // The guarantor is usually listed among teachers too ("garant, přednášející"); show them once, first.
  const guarantorRoles = ['garant předmětu', ...(syllabus?.teachers.find(isGuarantor)?.roles.filter((r) => r !== 'garant') ?? [])];
  const people = syllabus ? syllabus.teachers.filter((t) => !isGuarantor(t)) : [];
  return (
    <section class="sj-card">
      <h2>Vyučující</h2>
      {!syllabus ? (
        error ? <p class="sj-inline-err">Sylabus se nepodařilo načíst.</p> : loading ? <span class="sj-skel" style="width:60%" /> : null
      ) : (
        <ul class="sj-people">
          {g && <Person name={g.name} personId={g.personId} roles={guarantorRoles} />}
          {people.map((t) => (
            <Person name={t.name} personId={t.personId} roles={t.roles} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Person({ name, personId, roles }: { name: string; personId: string | null; roles: string[] }) {
  return (
    <li>
      <span class="sj-ava" aria-hidden="true">
        {initials(name)}
      </span>
      <span>
        {personId ? (
          <a href={`/auth/lide/clovek.pl?id=${personId};lang=cz`} target="_blank">
            {name}
          </a>
        ) : (
          name
        )}
        <div class="sj-small sj-muted">{roles.join(', ')}</div>
      </span>
    </li>
  );
}

function RequirementsCard({ syllabus }: { syllabus: Syllabus | undefined }) {
  // A table with only the "Celkem" row (e.g. sport subjects, 0 %) says nothing.
  const dist = syllabus?.distribution?.rows.some((r) => r[0] !== 'Celkem') ? syllabus.distribution : null;
  if (!syllabus || (!dist && !syllabus.requirements)) return null;
  return (
    <section class="sj-card">
      <h2>Jak předmět ukončit</h2>
      {dist && (
        <table class="sj-dist">
          <thead>
            <tr>
              {dist.headers.map((h) => (
                <th>{h.replace(' studium', '')}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dist.rows.map((r) => (
              <tr>
                {r.map((c) => (
                  <td>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {syllabus.requirements && (
        <details open>
          <summary>Podmínky ze sylabu</summary>
          <p class="sj-pre">{syllabus.requirements}</p>
        </details>
      )}
      {syllabus.hours && (
        <details>
          <summary>Rozsah výuky</summary>
          <p class="sj-pre">{syllabus.hours}</p>
        </details>
      )}
    </section>
  );
}

/** The syllabus as readable text (reIS had it the same way), so nobody has to open the IS catalogue page. */
function SyllabusCard({ subject, syllabus, loading, error }: { subject: Subject; syllabus: Syllabus | undefined; loading: boolean; error: string | undefined }) {
  const link = (
    <a href={syllabusHref(subject.id)} target="_blank">
      Sylabus v IS
    </a>
  );
  if (!syllabus)
    return (
      <section class="sj-card sj-syl">
        <h2>Sylabus</h2>
        {error ? (
          <p class="sj-inline-err">
            Sylabus se nepodařilo načíst ({error}). {link}
          </p>
        ) : (
          <p class="sj-muted">{loading ? 'Načítám sylabus…' : <>Sylabus zatím není načtený. {link}</>}</p>
        )}
      </section>
    );
  const { goal, content, literature, activities, prerequisites, unreadable } = syllabus;
  const hasActivities = !!activities && activities.rows.length > 0;
  // Empty only when none of the parts below renders anything.
  const empty = !goal && !content && !literature.length && !hasActivities && !prerequisites && !unreadable.length;
  return (
    <section class="sj-card sj-syl">
      <h2>Sylabus</h2>
      {empty && <p class="sj-muted">Sylabus předmětu v IS neobsahuje žádný text. {link}</p>}
      {unreadable.length > 0 && (
        <p class="sj-inline-err">
          {unreadable.join(' a ')}: {unreadable.length > 1 ? 'tyhle části' : 'tuhle část'} sylabu neumím přečíst. {link}
        </p>
      )}
      {goal && (
        <>
          <h3>Cíl předmětu a studijní výstupy</h3>
          <p class="sj-pre">{goal}</p>
        </>
      )}
      {content && (
        <>
          <h3>Obsah předmětu</h3>
          {content.kind === 'text' ? (
            <p class="sj-pre">{content.text}</p>
          ) : (
            <ol class="sj-outline">
              {content.topics.map((t) => (
                <li>
                  <b>{t.title}</b>
                  {t.note && <span class="sj-muted"> {t.note}</span>}
                  {t.items.length > 0 && (
                    <ul>
                      {t.items.map((i) => (
                        <li>{i}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          )}
        </>
      )}
      {literature.length > 0 && (
        <details>
          <summary>Literatura</summary>
          {literature.map((g) => (
            <>
              {g.group && <h4>{g.group}</h4>}
              <ul class="sj-lit">
                {g.items.map((i) => (
                  <li>{i}</li>
                ))}
              </ul>
            </>
          ))}
        </details>
      )}
      {activities && activities.rows.length > 0 && (
        <details>
          <summary>Studijní zátěž</summary>
          <table class="sj-dist">
            <thead>
              <tr>
                {activities.headers.map((h) => (
                  <th>{h.replace(' studium', '')}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {activities.rows.map((r) => (
                <tr>
                  {r.map((c) => (
                    <td>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      {prerequisites && (
        <details>
          <summary>Prerekvizity</summary>
          <p class="sj-pre">{prerequisites}</p>
        </details>
      )}
    </section>
  );
}
