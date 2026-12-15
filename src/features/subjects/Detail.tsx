import { useState } from 'preact/hooks';
import { useCached } from '../../lib/cache';
import type { Data } from './index';
import { attendance, daysUntil, fetchFolder, fmtNum, fmtTermDate, isoDeadline, MAX_AGE, prettyEvent, subjectStatus, syllabusHref, type Subject } from './data';
import { resultState, type FileEntry, type Sheet, type Syllabus, type Term, type TestResult } from './parse';
import { assessmentOf, creditsOf } from './List';
import {
  AttendanceDots,
  AttendanceLine,
  COMPLETION,
  IconBack,
  IconBook,
  IconCheck,
  IconChart,
  IconClock,
  IconExternal,
  IconFolder,
  IconInbox,
  initials,
  plural,
} from './ui';

const OBLIGATION_CHIP: Record<Subject['obligation'], string> = {
  povinny: 'Povinný',
  'povinne-volitelny': 'Povinně volitelný',
  volitelny: 'Volitelný',
  unknown: '',
};

export function SubjectDetail({ data, subject, id, back }: { data: Data; subject: Subject | undefined; id: string; back: () => void }) {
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
        <div class="sj-links" style="justify-content:flex-end;max-width:620px">
          {subject.folderHref && (
            <a class="sj-link" href={subject.folderHref} target="_blank">
              <IconFolder /> Soubory v IS
            </a>
          )}
          <a class="sj-link" href={syllabusHref(subject.id)} target="_blank">
            <IconBook /> Sylabus
          </a>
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
        </div>
      </header>
      <div class="sj-grid">
        <div class="sj-col">
          <ResultCard data={data} subject={subject} />
          <AssessmentCard data={data} subject={subject} />
          <FilesCard subject={subject} />
        </div>
        <div class="sj-col">
          <AttendanceCard data={data} subject={subject} />
          <SubmissionsCard data={data} subject={subject} />
          <TeachersCard syllabus={syllabus} loading={data.syllabi.loading} error={!!syl && 'error' in syl} />
          <RequirementsCard syllabus={syllabus} />
        </div>
      </div>
    </>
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
  zk: 'Předmět končí zkouškou. Známku uvidíš tady hned, jak ji vyučující zapíše do e-indexu.',
  zap: 'Předmět končí zápočtem. Jakmile ho vyučující zapíše do e-indexu, uvidíš ho tady.',
  kz: 'Předmět končí klasifikovaným zápočtem. Známku uvidíš tady po zápisu do e-indexu.',
  zak: 'Předmět končí zakončením kurzu: stačí ho absolvovat, známka se nedává.',
  other: 'Výsledek uvidíš tady po zápisu do e-indexu.',
};

function ResultCard({ data, subject }: { data: Data; subject: Subject }) {
  const state = resultState(subject);
  const status = subjectStatus(subject, data.terms.data, data.now, assessmentOf(data, subject));
  const terms = (data.terms.data ?? [])
    .filter((t) => t.subjectId === subject.id && t.start >= data.now)
    .sort((a, b) => a.start.localeCompare(b.start));
  const registered = terms.filter((t) => t.list === 'registered');
  const open = terms.filter((t) => t.list === 'open');
  const closed = terms.filter((t) => t.list === 'closed');
  const granted = status.kind === 'granted';
  const tone = state === 'passed' || granted ? 'ok' : state === 'failed' ? 'bad' : undefined;
  return (
    <section class="sj-card">
      <h2>Výsledek a termíny</h2>
      <div class="sj-hero">
        <div class="sj-grade" data-tone={tone}>
          {subject.grade ?? (state === 'passed' || granted ? <IconCheck /> : state === 'pending' ? <IconClock /> : '!')}
        </div>
        <div>
          {granted ? (
            <>
              <h3>Zápočet máš</h3>
              <p>Vyučující ho zapsal do hodnoticího archu. V e-indexu zatím není, předmět se započítá po zápisu.</p>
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
      <div class="sj-terms">
        {data.terms.error && !data.terms.data ? (
          <p class="sj-inline-err">Termíny se nepodařilo načíst.</p>
        ) : !data.terms.data ? (
          <span class="sj-skel" style="width:50%" />
        ) : !registered.length && (status.kind === 'passed' || !open.length) ? (
          <p class="sj-muted">
            {state === 'passed' ? 'Hotovo, žádné další termíny tě nečekají.' : 'K předmětu zatím nejsou vypsané žádné termíny.'}
          </p>
        ) : (
          <>
            {registered.length > 0 && <div class="sj-subh">Máš termín</div>}
            {registered.map((t) => (
              <TermRow t={t} now={data.now} />
            ))}
            {open.length > 0 && status.kind !== 'passed' && (
              <div class="sj-subh">
                Můžeš se přihlásit · {open.length} {plural(open.length, 'termín', 'termíny', 'termínů')}
              </div>
            )}
            {status.kind !== 'passed' && open.slice(0, OPEN_SHOWN).map((t) => <TermRow t={t} now={data.now} />)}
            {status.kind !== 'passed' && open.length > OPEN_SHOWN && (
              <p class="sj-small sj-muted">a {open.length - OPEN_SHOWN} {plural(open.length - OPEN_SHOWN, 'další', 'další', 'dalších')} v přihlašování na zkoušky</p>
            )}
            {closed.length > 0 && (
              <p class="sj-small sj-muted" style="margin-top:8px">
                {closed.length === 1
                  ? '1 další termín je vypsaný, ale teď se na něj přihlásit nejde.'
                  : `${closed.length} ${plural(closed.length, '', 'další termíny jsou vypsané', 'dalších termínů je vypsaných')}, ale teď se na ně přihlásit nejde.`}
              </p>
            )}
            <div class="sj-links" style="margin-top:14px">
              <a class="sj-link" href="/auth/student/terminy_seznam.pl?lang=cz">
                <IconExternal /> Přihlašování na zkoušky v IS
              </a>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

const OPEN_SHOWN = 3;

const TERM_TYPE: Record<string, string> = {
  'termin-radny': 'řádný',
  'termin-opravny-1': '1. opravný',
  'termin-opravny-2': '2. opravný',
  'termin-povinny': 'povinný',
};

function isFull(occupancy: string): boolean {
  const m = occupancy.match(/^(\d+)\/(\d+)$/);
  return !!m && Number(m[1]) >= Number(m[2]);
}

/** Registration deadline, highlighted when it ends today or tomorrow. */
function RegisterUntil({ until, now }: { until: string; now: string }) {
  const iso = isoDeadline(until);
  const d = daysUntil(iso, now);
  const time = iso.slice(11).replace(/^0/, '');
  const at = time ? ` do ${time}` : '';
  const text = d === 0 ? `přihlásit dnes${at}` : d === 1 ? `přihlásit zítra${at}` : `přihlásit do ${until}`;
  return <span style={d <= 1 ? 'color:var(--sj-warn);font-weight:600' : undefined}> · {text}</span>;
}

function TermRow({ t, now }: { t: Term; now: string }) {
  const d = daysUntil(t.start, now);
  return (
    <div class="sj-term">
      <div class="sj-when">
        <b>{fmtTermDate(t.start)}</b>
        <span>{d === 0 ? 'dnes' : d === 1 ? 'zítra' : `za ${d} ${plural(d, 'den', 'dny', 'dní')}`}</span>
      </div>
      <div>
        <div>
          {t.kind}
          {t.room ? <span class="sj-muted"> · {t.room}</span> : null}
        </div>
        <div class="sj-small sj-muted">
          {[
            t.termTypes.map((x) => TERM_TYPE[x]).filter(Boolean).join(' / '),
            t.occupancy ? `obsazeno ${t.occupancy}${isFull(t.occupancy) ? ' (plno)' : ''}` : '',
            t.list === 'registered' && t.unregisterUntil ? `odhlásit do ${t.unregisterUntil}` : '',
          ]
            .filter(Boolean)
            .join(' · ')}
          {t.list === 'open' && t.registerUntil && <RegisterUntil until={t.registerUntil} now={now} />}
        </div>
      </div>
      {t.infoHref && (
        <a class="sj-tag" href={t.infoHref} target="_blank" title="Podrobnosti o termínu v IS">
          Detail
        </a>
      )}
    </div>
  );
}

function AssessmentCard({ data, subject }: { data: Data; subject: Subject }) {
  if (!subject.assessmentHref && !subject.testsHref)
    return (
      <section class="sj-card">
        <h2>Průběžné hodnocení</h2>
        <p class="sj-empty">Vyučující k tomuto předmětu nevede hodnoticí archy ani testy v IS.</p>
      </section>
    );
  const entry = data.assessments.data?.[subject.id];
  const sheets = entry && 'ok' in entry ? entry.ok.sheets ?? [] : [];
  const tests = entry && 'ok' in entry ? entry.ok.tests ?? [] : [];
  const sections = [...new Set(sheets.map((s) => s.section))];
  return (
    <section class="sj-card">
      <h2>Průběžné hodnocení</h2>
      {!entry ? (
        data.assessments.loading ? <span class="sj-skel" style="width:60%" /> : <p class="sj-empty">Nenačteno.</p>
      ) : 'error' in entry ? (
        <p class="sj-inline-err">Hodnoticí archy se nepodařilo načíst ({entry.error}).</p>
      ) : !sheets.length && !tests.length ? (
        <p class="sj-empty">Zatím nemáš nic zapsáno.</p>
      ) : (
        <>
          {sections.map((sec) => (
            <>
              <div class="sj-subh" style="margin-top:0">{sec.replace(/^Archy ze cvičení - /, 'Cvičení: ')}</div>
              {sheets.filter((s) => s.section === sec).map((s) => <SheetView s={s} />)}
            </>
          ))}
          {tests.length > 0 && <TestsView tests={tests} />}
        </>
      )}
    </section>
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
      {(s.kind === 'points' || s.kind === 'table') && s.items.length > 0 && (
        <div class="sj-cells">
          {s.items.map((it) => (
            <span class="sj-cell">
              <span>{it.label}</span>
              <b>{it.value}</b>
            </span>
          ))}
        </div>
      )}
    </div>
  );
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

const FILES_SHOWN = 8;

/** "21.09.2026" → sortable "2026-09-21" */
const sortable = (d: string) => d.split('.').reverse().join('-');

function FilesCard({ subject }: { subject: Subject }) {
  if (!subject.folderHref)
    return (
      <section class="sj-card">
        <h2>Soubory</h2>
        <p class="sj-empty">Předmět nemá v IS složku s dokumenty.</p>
      </section>
    );
  return <Files folderHref={subject.folderHref} />;
}

function Files({ folderHref }: { folderHref: string }) {
  const folder = useCached(`subjects:folder:v1:${folderHref}`, fetchFolder(folderHref), MAX_AGE.folder);
  const [all, setAll] = useState(false);
  const files = [...(folder.data ?? [])].sort((a, b) => sortable(b.modified || b.date).localeCompare(sortable(a.modified || a.date)));
  return (
    <section class="sj-card">
      <h2>
        Soubory {files.length > 0 && <span class="sj-count">{files.length}, nejnovější nahoře</span>}
        <a class="sj-more" style="margin:0 0 0 auto" href={folderHref} target="_blank">
          Otevřít složku v IS
        </a>
      </h2>
      {folder.error && !folder.data ? (
        <p class="sj-inline-err">Složku se nepodařilo načíst ({folder.error.message}).</p>
      ) : !folder.data ? (
        <span class="sj-skel" style="width:70%" />
      ) : !files.length ? (
        <p class="sj-empty">Složka je zatím prázdná.</p>
      ) : (
        <>
          <ul class="sj-list sj-files">
            {(all ? files : files.slice(0, FILES_SHOWN)).map((f) => (
              <FileRow f={f} />
            ))}
          </ul>
          {files.length > FILES_SHOWN && (
            <button class="sj-more" onClick={() => setAll(!all)}>
              {all ? 'Zobrazit méně' : `Zobrazit všech ${files.length} souborů`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function FileRow({ f }: { f: FileEntry }) {
  return (
    <li>
      <span class="sj-file">
        <span class="sj-ftype" data-t={f.type}>
          {f.type || 'SOUBOR'}
        </span>
        <span style="min-width:0">
          {f.href ? (
            <a href={f.href} title={f.name} target="_blank">
              {f.name}
            </a>
          ) : (
            <span>{f.name}</span>
          )}
          {f.comment && <div class="sj-small sj-muted">{f.comment}</div>}
        </span>
      </span>
      <span class="sj-fmeta">
        {f.author} · {f.modified || f.date}
      </span>
    </li>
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
            <li>
              <span>
                {x.name}
                <div class="sj-small sj-muted">do {x.deadline}</div>
              </span>
              <span class="sj-small" style={`text-align:right;${x.state === 'submitted' ? 'color:var(--sj-ok)' : x.state === 'open' ? 'color:var(--sj-warn)' : 'color:var(--muted)'}`}>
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
        <details>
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
