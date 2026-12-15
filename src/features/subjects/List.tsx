import { useEffect, useState } from 'preact/hooks';
import type { Data } from './index';
import { assessmentFacts, attendance, daysUntil, isoDeadline, subjectStatus, syllabusHref, type Subject } from './data';
import { resultState, type Obligation, type Submission } from './parse';
import {
  ago,
  AttendanceDots,
  AttendanceLine,
  COMPLETION,
  ErrorNote,
  IconBook,
  IconChart,
  IconChevron,
  IconExternal,
  IconFolder,
  IconInbox,
  IconRefresh,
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

export function SubjectList({ data, open }: { data: Data; open: (id: string) => void }) {
  const { core } = data;
  const groups = GROUP_ORDER.map((o) => ({ o, subjects: core.subjects.filter((s) => s.obligation === o) })).filter((g) => g.subjects.length);
  const busy = data.coreState.loading || data.terms.loading || data.assessments.loading;
  return (
    <>
      <header class="sj-head">
        <div>
          <h1>Předměty</h1>
          <p class="sj-sub">{[periodTitle(core.period), core.info.programme, semesterOf(core.study)].filter(Boolean).join(' · ')}</p>
        </div>
        <Freshness data={data} busy={busy} />
      </header>
      {data.coreState.error && <ErrorNote error={data.coreState.error} onRetry={data.coreState.refresh} />}
      <Credits data={data} />
      <section class="sj-card" style="padding: 14px 8px 6px" aria-label="Zapsané předměty">
        <table class="sj-table">
          <thead>
            <tr>
              <th>Předmět</th>
              <th>Kredity</th>
              <th>Ukončení</th>
              <th class="sj-hide-md">Průběžné hodnocení</th>
              <th class="sj-hide-sm">Docházka na cvičení</th>
              <th>Co teď</th>
              <th class="sj-hide-sm" aria-label="Odkazy" />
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
        <section class="sj-card">
          <h2>V IS</h2>
          <div class="sj-links">
            <a class="sj-link" href="/auth/student/pruchod_studiem.pl?lang=cz">
              <IconChart /> E-index
            </a>
            <a class="sj-link" href="/auth/student/list.pl?lang=cz">
              <IconBook /> Záznamník učitele
            </a>
            <a class="sj-link" href="/auth/student/terminy_seznam.pl?lang=cz">
              <IconExternal /> Přihlašování na zkoušky
            </a>
            <a class="sj-link" href="/auth/student/odevzdavarny.pl?lang=cz">
              <IconInbox /> Odevzdávárny
            </a>
            <a class="sj-link" href="/auth/student/hodnoceni.pl?lang=cz">
              <IconChart /> Úspěšnost předmětů
            </a>
          </div>
        </section>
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

function Freshness({ data, busy }: { data: Data; busy: boolean }) {
  const [nowMs, setNowMs] = useState(Date.now());
  useEffect(() => setNowMs(Date.now()), [data.now, data.coreState.fetchedAt]);
  return (
    <div class="sj-fresh">
      <span>{busy ? 'Načítám z IS…' : `Aktualizováno ${ago(data.coreState.fetchedAt, nowMs)}`}</span>
      <button class="sj-btn" onClick={data.refreshAll} disabled={busy} aria-label="Obnovit data z IS">
        <span class={busy ? 'sj-spin' : ''} style="display:inline-grid;width:15px;height:15px">
          <IconRefresh />
        </span>
        Obnovit
      </button>
    </div>
  );
}

function Credits({ data }: { data: Data }) {
  const { core } = data;
  const enrolled = core.stats.enrolled;
  const obtained = core.stats.obtained;
  const perSubject = core.subjects.map((s) => ({ s, credits: creditsOf(data, s), state: resultState(s) }));
  const known = perSubject.every((p) => p.credits !== null);
  const pendingBy = (kind: Subject['completion']) =>
    perSubject.filter((p) => p.s.completion === kind && p.state !== 'passed').reduce((a, p) => a + (p.credits ?? 0), 0);
  const kinds = (['zk', 'zap', 'kz', 'zak', 'other'] as const).map((k) => ({ k, credits: pendingBy(k) })).filter((x) => x.credits > 0);
  const remaining = enrolled !== null && obtained !== null ? enrolled - obtained : null;
  const required = core.info.requiredCredits;
  const totalObtained = core.info.obtainedTotal;
  return (
    <section class="sj-card sj-credits" aria-label="Kredity">
      <div>
        <div class="sj-label">Kredity za tento semestr</div>
        <div class="sj-big">
          <strong>{obtained ?? '–'}</strong>
          <span>z {enrolled ?? '–'} kr. získáno</span>
        </div>
        {known ? (
          <div class="sj-bar" role="img" aria-label={`Získáno ${obtained} z ${enrolled} kreditů`}>
            {perSubject
              .filter((p) => p.credits! > 0)
              .map((p) => (
                <span class="sj-seg" style={`--w:${p.credits}`} title={`${p.s.name}: ${p.credits} kr. · ${p.state === 'passed' ? 'splněno' : 'zatím nesplněno'}`}>
                  <i data-state={p.state} />
                  <small>{p.credits! >= 2 ? p.s.code.replace(/^.*-/, '') : ''}</small>
                </span>
              ))}
          </div>
        ) : (
          <div class="sj-bar">
            <span class="sj-seg" style="--w:1">
              <i />
            </span>
          </div>
        )}
        <div class="sj-legend">
          {remaining === 0 ? (
            <span>Všechny zapsané kredity máš získané.</span>
          ) : known ? (
            <>
              <span>Zbývá {remaining ?? '–'} kr.:</span>
              {kinds.map((x) => (
                <span>
                  <b>{x.credits} kr.</b> {LEFT_BY[x.k]}
                </span>
              ))}
            </>
          ) : data.syllabi.error ? (
            <span class="sj-inline-err">Kredity jednotlivých předmětů se nepodařilo načíst.</span>
          ) : (
            <span>Zbývá {remaining ?? '–'} kr.</span>
          )}
        </div>
      </div>
      <div>
        <div class="sj-label">Celé studium</div>
        <div class="sj-big">
          <strong>{totalObtained ?? '–'}</strong>
          <span>z {required ?? '–'} kr.</span>
        </div>
        {required && totalObtained !== null ? (
          <div class="sj-total-bar">
            <i style={`width:${Math.min(100, (totalObtained / required) * 100)}%`} />
          </div>
        ) : null}
        <div class="sj-small sj-muted">
          {totalObtained === 0 ? 'Zatím žádné získané kredity. ' : ''}
          {core.stats.average ? `Průměr za semestr ${core.stats.average.toLocaleString('cs-CZ')}` : 'Průměr se počítá po první známce.'}
        </div>
      </div>
    </section>
  );
}

const LEFT_BY: Record<Subject['completion'], string> = {
  zk: 'za zkoušky',
  zap: 'za zápočty',
  kz: 'za klasifikované zápočty',
  zak: 'za zakončení kurzu',
  other: 'za jiné ukončení',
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
      <td>
        <a class="sj-name" href={`#predmety:${s.id}`}>
          {s.name}
        </a>
        <span class="sj-code">{s.code}</span>
      </td>
      <td>
        <span class="sj-cr">
          {credits ?? (data.syllabi.loading ? <span class="sj-skel" style="width:22px" /> : '–')}
          {credits !== null && <small>kr.</small>}
        </span>
      </td>
      <td>
        <div style="white-space:nowrap">{comp.label}</div>
        <div class="sj-small sj-muted" style="white-space:nowrap">{comp.label === 'Jiné ukončení' ? s.completionCode : comp.hint}</div>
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
      <td>
        <StatusPill status={status} now={data.now} termsLoading={!data.terms.data && data.terms.loading} />
      </td>
      <td class="sj-hide-sm">
        <div class="sj-icons">
          {s.folderHref && (
            <a class="sj-icon" href={s.folderHref} target="_blank" title="Soubory předmětu v IS" aria-label={`Soubory: ${s.name}`}>
              <IconFolder />
            </a>
          )}
          <a class="sj-icon" href={syllabusHref(s.id)} target="_blank" title="Sylabus" aria-label={`Sylabus: ${s.name}`}>
            <IconBook />
          </a>
          <span class="sj-icon sj-chev" aria-hidden="true">
            <IconChevron />
          </span>
        </div>
      </td>
    </tr>
  );
}

function AssessmentCell({ data, s }: { data: Data; s: Subject }) {
  if (!s.assessmentHref && !s.testsHref) return <span class="sj-muted" title="K předmětu nejsou vedené hodnoticí archy ani testy">–</span>;
  const entry = data.assessments.data?.[s.id];
  if (!entry) return data.assessments.loading ? <span class="sj-skel" style="width:110px" /> : <span class="sj-muted">–</span>;
  if ('error' in entry) return <span class="sj-inline-err">Nenačteno</span>;
  const facts = assessmentFacts(entry.ok);
  if (!facts.length) return <span class="sj-muted sj-small">Zatím nic zapsáno</span>;
  return (
    <div>
      {facts.slice(0, 2).map((f) => (
        <div class="sj-fact">
          <span title={f.label}>{f.label}</span>
          <b>{f.value}</b>
        </div>
      ))}
      {facts.length > 2 && <div class="sj-small sj-muted">a další {facts.length - 2}</div>}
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
            <li>
              <span>
                <a href={`#predmety:${x.subjectId}`}>{x.name}</a>
                <div class="sj-small sj-muted">{name(x.subjectId)}</div>
              </span>
              <span class="sj-small" style="text-align:right">
                do {x.deadline}
                <div class="sj-muted">{deadlineIn(x.deadline, data.now)}</div>
              </span>
            </li>
          ))}
          {done.map((x) => (
            <li>
              <span>
                <a href={`#predmety:${x.subjectId}`}>{x.name}</a>
                <div class="sj-small sj-muted">{name(x.subjectId)}</div>
              </span>
              <span class="sj-small" style="text-align:right;color:var(--sj-ok)">
                Odevzdáno{x.points ? ` · ${x.points} b.` : ''}
              </span>
            </li>
          ))}
          {missed.map((x) => (
            <li>
              <span>
                <a href={`#predmety:${x.subjectId}`}>{x.name}</a>
                <div class="sj-small sj-muted">{name(x.subjectId)}</div>
              </span>
              <span class="sj-small sj-muted" style="text-align:right">
                Zavřeno {x.deadline.split(' ')[0]}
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

export function ListSkeleton() {
  return (
    <div aria-busy="true" aria-label="Načítám předměty">
      <header class="sj-head">
        <div>
          <h1>Předměty</h1>
          <p class="sj-sub">Načítám zapsané předměty z IS…</p>
        </div>
      </header>
      <section class="sj-card" style="margin-bottom:20px;height:132px">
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
