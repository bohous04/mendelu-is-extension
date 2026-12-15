// Exams view (#zkousky): my terms, terms I can register for (grouped by subject) and terms IS blocks,
// with the reason. Registering and unregistering always happens in IS itself: the extension only links
// to the IS registration app, where the student confirms.
import { useEffect, useRef, useState } from 'preact/hooks';
import { useCached } from '../../lib/cache';
import { SessionExpiredError } from '../../lib/is';
import css from './exams.css';
import { appUrl, detailUrl, EXAMS_PAGE, extrasBasis, fetchExamList, fetchExtras, type Extras } from './data';
import { addMinutes, buildIcs } from './ics';
import { ExamsPageError, type ExamList, type ExamTerm, type TermDetail } from './parse';
import { reasonItems } from './reasons';
import { agoLabel, dayDiff, dayLabel, hm, momentLabel, plural, registrationWindow, soonLabel, toDate, untilLabel, weekday } from './time';

const LIST_MAX_AGE = 5 * 60_000;
const EXTRAS_MAX_AGE = 60 * 60_000;

function useNow(everyMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

const Icon = {
  refresh: (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" />
    </svg>
  ),
  external: (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M6 3.5H3.5v9h9V10M9 3.5h3.5V7M12.5 3.5 7 9" />
    </svg>
  ),
  calendar: (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 4.5h10v8.5H3zM3 7.5h10M5.5 3v3M10.5 3v3" />
    </svg>
  ),
};

/** 'zápočet - průběžný' + 'písemná' → 'Zápočet – průběžný, písemná' */
function kindLabel(t: ExamTerm): string {
  const k = t.kind.replace(/\s+-\s+/g, ' – ');
  const cap = k.charAt(0).toUpperCase() + k.slice(1);
  return t.form ? `${cap}, ${t.form}` : cap;
}

const isFull = (t: ExamTerm) => t.capacity !== undefined && t.taken !== undefined && t.taken >= t.capacity;

function errorText(e: Error): string {
  if (e instanceof SessionExpiredError) return 'Přihlášení do IS vypršelo. Přihlas se znovu a obnov stránku.';
  if (e instanceof ExamsPageError) return `${e.message} IS možná změnil vzhled stránky.`;
  return 'IS teď neodpovídá.';
}

function ExternalLink(props: { href: string; class?: string; label?: string; children: preact.ComponentChildren }) {
  return (
    <a class={props.class} href={props.href} target="_blank" rel="noopener" aria-label={props.label}>
      {props.children}
      {Icon.external}
    </a>
  );
}

export function ExamsView() {
  const list = useCached('isplus:exams:list', fetchExamList, LIST_MAX_AGE);
  const now = useNow(30_000);

  let body;
  if (list.data) body = <ExamsBody list={list.data} listState={list} onRefresh={list.refresh} now={now} />;
  else if (list.error)
    body = (
      <div class="ex-state ex-state-error" role="alert">
        <p>{errorText(list.error)}</p>
        <div class="ex-state-actions">
          <button class="ex-btn" onClick={list.refresh}>
            Zkusit znovu
          </button>
          <ExternalLink class="ex-link" href={EXAMS_PAGE}>
            Otevřít zkoušky v IS
          </ExternalLink>
        </div>
      </div>
    );
  else
    body = (
      <div class="ex-state" aria-busy="true">
        <span class="ex-spin" aria-hidden="true" />
        Načítám termíny z IS…
      </div>
    );

  return (
    <section class="ex">
      <style>{css}</style>
      {body}
    </section>
  );
}

/** 'failed' = no extras for the current terms and none are loading. */
type ExtrasStatus = 'ready' | 'pending' | 'failed';

type ListState = { fetchedAt: number | undefined; loading: boolean; error: Error | undefined };

function ExamsBody(props: { list: ExamList; listState: ListState; onRefresh: () => void; now: Date }) {
  const { list, now } = props;
  const basis = extrasBasis(list);
  const extras = useCached<Extras>('isplus:exams:extras', (signal) => fetchExtras(list, signal), EXTRAS_MAX_AGE);

  // Extras belong to a set of term ids; when IS lists different terms, fetch them again.
  useEffect(() => {
    if (extras.data && !extras.loading && !extras.error && extras.data.basis !== basis) extras.refresh();
  }, [basis, extras.data, extras.loading, extras.error]);

  // A manual refresh reloads the extras once the new list is in.
  const manual = useRef(false);
  useEffect(() => {
    if (manual.current && !props.listState.loading) {
      manual.current = false;
      extras.refresh();
    }
  }, [props.listState.loading]);
  const refresh = () => {
    manual.current = true;
    props.onRefresh();
  };

  const ex = extras.data?.basis === basis ? extras.data : undefined;
  const extrasStatus: ExtrasStatus = ex ? 'ready' : extras.loading ? 'pending' : 'failed';

  const groups = groupBySubject(list.available);
  const blockedGroups = groupBySubject(list.blocked);
  const openNow = list.available.filter((t) => t.suitable !== false && !isFull(t) && registrationWindow(t.regFrom, t.regTo, now).state === 'open');
  const closingSoon = openNow.filter((t) => t.regTo && soonLabel(toDate(t.regTo), now));

  const downloadIcs = () => {
    const blob = new Blob([buildIcs(list.registered, ex?.details ?? {}, new Date())], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'zkousky.ics';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <>
      <header class="ex-head">
        <div class="ex-title">
          <h1>Zkoušky</h1>
          <Summary list={list} openNow={openNow.length} closingSoon={closingSoon.length} now={now} />
        </div>
        <div class="ex-tools">
          <Freshness state={props.listState} now={now} extrasPending={extrasStatus === 'pending'} />
          <button class="ex-btn ex-btn-icon" onClick={refresh} disabled={props.listState.loading} aria-label="Načíst znovu z IS" title="Načíst znovu z IS">
            {Icon.refresh}
          </button>
          {list.registered.length > 0 && (
            <button class="ex-btn" onClick={downloadIcs} title="Stáhne zapsané termíny jako .ics pro Google, Outlook nebo Apple kalendář">
              {Icon.calendar}
              Do kalendáře
            </button>
          )}
          <ExternalLink class="ex-btn" href={EXAMS_PAGE}>
            Zkoušky v IS
          </ExternalLink>
        </div>
      </header>

      <div class="ex-cols">
        <section class="ex-mine" aria-labelledby="ex-mine-h">
          <h2 id="ex-mine-h">
            Moje termíny <span class="ex-count">{list.registered.length}</span>
          </h2>
          {list.registered.length ? (
            <ol class="ex-agenda">
              {list.registered.map((t, i) => (
                <MyTerm key={t.id} t={t} list={list} now={now} detail={ex?.details[t.id]} isNext={i === firstFuture(list.registered, now)} />
              ))}
            </ol>
          ) : (
            <p class="ex-empty">Na žádný termín nejsi přihlášený. Vybrat si můžeš vpravo.</p>
          )}
        </section>

        <div class="ex-right">
          <section aria-labelledby="ex-avail-h">
            <div class="ex-sec-head">
              <h2 id="ex-avail-h">
                Kam se můžu přihlásit <span class="ex-count">{list.available.length}</span>
              </h2>
              <p class="ex-sec-note">Všechny termíny, které IS nabízí. Přihlášení potvrzuješ v IS, odkaz otevře jeho stránku.</p>
            </div>
            {groups.length ? (
              groups.map((g) => <SubjectGroup key={g.code} group={g} list={list} now={now} reasons={ex?.reasons} status={extrasStatus} mode="available" />)
            ) : (
              <p class="ex-empty">IS teď nenabízí žádný termín, na který by ses mohl přihlásit.</p>
            )}
          </section>

          {list.blocked.length > 0 && (
            <section aria-labelledby="ex-blocked-h" class="ex-blocked">
              <div class="ex-sec-head">
                <h2 id="ex-blocked-h">
                  Kam se přihlásit nemůžu <span class="ex-count">{list.blocked.length}</span>
                </h2>
                <p class="ex-sec-note">Termíny vypsané pro tvoje předměty, které ti IS nepovolí. U každého je důvod podle IS.</p>
              </div>
              {blockedGroups.map((g) => (
                <SubjectGroup key={g.code} group={g} list={list} now={now} reasons={ex?.reasons} status={extrasStatus} mode="blocked" />
              ))}
            </section>
          )}
        </div>
      </div>
    </>
  );
}

const terms = (n: number) => `${n} ${plural(n, 'termín', 'termíny', 'termínů')}`;

function Summary(props: { list: ExamList; openNow: number; closingSoon: number; now: Date }) {
  const { list, now } = props;
  const n = list.registered.length;
  const next = list.registered.find((t) => toDate(t.start) > now);
  return (
    <p class="ex-sum">
      {n ? `Máš ${n} ${plural(n, 'zapsaný termín', 'zapsané termíny', 'zapsaných termínů')}` : 'Zatím nemáš zapsaný žádný termín'}
      {next ? `, nejbližší ${momentLabel(toDate(next.start), now)} (${next.subject}). ` : '. '}
      {props.openNow ? `Přihlásit se teď můžeš na ${terms(props.openNow)}` : 'Teď není volný žádný termín, na který by ses mohl přihlásit'}
      {props.closingSoon ? (
        <>
          , <strong class="ex-warn-text">u {props.closingSoon} přihlašování končí do 24 hodin</strong>.
        </>
      ) : (
        '.'
      )}
    </p>
  );
}

function firstFuture(terms: ExamTerm[], now: Date): number {
  return terms.findIndex((t) => toDate(t.start) > now);
}

function Freshness(props: { state: ListState; now: Date; extrasPending: boolean }) {
  const { fetchedAt, loading, error } = props.state;
  const age = fetchedAt ? agoLabel(new Date(fetchedAt), props.now) : '';
  const failed = error && !loading;
  return (
    <span class={`ex-fresh${failed ? ' ex-fresh-error' : ''}`} role="status" title={failed ? error.message : undefined}>
      {(loading || props.extrasPending) && <span class="ex-spin" aria-hidden="true" />}
      {failed ? `${errorText(error)} Zobrazená data: ${age}.` : `Aktualizováno ${age}${loading ? ' · obnovuji…' : ''}`}
    </span>
  );
}

function MyTerm(props: { t: ExamTerm; list: ExamList; now: Date; detail: TermDetail | null | undefined; isNext: boolean }) {
  const { t, now, detail } = props;
  const start = toDate(t.start);
  const past = start < now;
  const end = detail?.durationMin ? toDate(addMinutes(t.start, detail.durationMin)) : undefined;
  const unreg = t.unregTo ? toDate(t.unregTo) : undefined;
  const canUnregister = t.hasApp && (!unreg || unreg > now);
  const cls = ['ex-card', props.isNext && 'is-next', past && 'is-past', !past && dayDiff(start, now) <= 2 && 'is-soon'].filter(Boolean).join(' ');

  return (
    <li class={cls}>
      <div class="ex-date">
        <span class="ex-date-w">{weekday(start)}</span>
        <span class="ex-date-d">
          {start.getDate()}. {start.getMonth() + 1}.
        </span>
      </div>
      <div class="ex-card-body">
        <div class="ex-card-top">
          <h3 class="ex-subj" title={`${t.subject} (${t.code})`}>
            {t.subject}
          </h3>
          <span class="ex-until">{untilLabel(start, now)}</span>
        </div>
        <p class="ex-line">
          <strong class="ex-time">
            {hm(start)}
            {end && `–${hm(end)}`}
          </strong>
          <span class="ex-dot">·</span>
          {t.room}
        </p>
        <p class="ex-line ex-muted" title={[detail?.teacher ?? t.teacher, t.attempts.join(', ')].filter(Boolean).join(' · ')}>
          <span class="ex-kind-mine">{kindLabel(t)}</span>
          <span class="ex-dot">·</span>
          {t.teacher}
          {t.capacity !== undefined && (
            <>
              <span class="ex-dot">·</span>
              {t.taken}/{t.capacity}
            </>
          )}
        </p>
        {detail?.note && (
          <p class="ex-note" title={detail.note}>
            {detail.note}
          </p>
        )}
        {!past && (
          <div class="ex-foot">
            {unreg ? (
              unreg > now ? (
                <span>
                  Odhlásit do {momentLabel(unreg, now)}
                  {soonLabel(unreg, now) && <strong class="ex-warn-text"> · {soonLabel(unreg, now)}</strong>}
                </span>
              ) : (
                <span class="ex-muted">Odhlášení skončilo {momentLabel(unreg, now)}</span>
              )
            ) : (
              <span class="ex-muted">{t.hasApp ? 'IS neuvádí, dokdy se odhlásit' : 'Z tohoto termínu se odhlásit nejde'}</span>
            )}
            {canUnregister && (
              <ExternalLink class="ex-act ex-act-quiet ex-act-sm" href={appUrl(props.list, t.id)} label={`Odhlásit se v IS: ${t.subject}, ${dayLabel(start)} ${hm(start)}`}>
                Odhlásit
              </ExternalLink>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

type Group = { code: string; subject: string; terms: ExamTerm[] };

function groupBySubject(terms: ExamTerm[]): Group[] {
  const map = new Map<string, Group>();
  for (const t of terms) {
    const key = t.code || t.subject;
    if (!map.has(key)) map.set(key, { code: t.code, subject: t.subject, terms: [] });
    map.get(key)!.terms.push(t);
  }
  // Terms arrive sorted by date, so groups end up ordered by their earliest term.
  return [...map.values()];
}

function SubjectGroup(props: {
  group: Group;
  list: ExamList;
  now: Date;
  reasons: Record<string, string[] | null> | undefined;
  status: ExtrasStatus;
  mode: 'available' | 'blocked';
}) {
  const { group, list, now } = props;
  const mine = list.registered.filter((t) => (t.code || t.subject) === (group.code || group.subject));
  const mineKinds = new Set(mine.map((t) => t.kind));
  return (
    <article class={`ex-group ex-group-${props.mode}`}>
      <header class="ex-group-head">
        <h3>{group.subject}</h3>
        <span class="ex-code">{group.code}</span>
        <span class="ex-group-count">
          {terms(group.terms.length)}
        </span>
        {mine.length > 0 && (
          <span class="ex-has">
            Zapsáno: {mine.map((t) => `${kindLabel(t).toLowerCase()} ${dayLabel(toDate(t.start))}`).join(', ')}
          </span>
        )}
      </header>
      <ul class="ex-rows">
        {group.terms.map((t) => (
          <TermRow
            key={t.id}
            t={t}
            list={list}
            now={now}
            reason={props.reasons?.[t.id]}
            status={props.status}
            mode={props.mode}
            swap={mineKinds.has(t.kind)}
          />
        ))}
      </ul>
    </article>
  );
}

function TermRow(props: { t: ExamTerm; list: ExamList; now: Date; reason: string[] | null | undefined; status: ExtrasStatus; mode: 'available' | 'blocked'; swap: boolean }) {
  const { t, now, list } = props;
  const start = toDate(t.start);
  const full = isFull(t);
  const win = registrationWindow(t.regFrom, t.regTo, now);
  const canRegister = props.mode === 'available' && t.hasApp && t.suitable !== false && !full && win.state === 'open';
  const soon = win.state === 'open' && win.at ? soonLabel(win.at, now) : undefined;
  const pct = t.capacity ? Math.min(100, Math.round(((t.taken ?? 0) / t.capacity) * 100)) : 0;
  const cls = ['ex-row', canRegister && 'is-open', full && 'is-full', props.mode === 'blocked' && 'is-blocked'].filter(Boolean).join(' ');
  const what = `${t.subject}, ${dayLabel(start)} ${hm(start)}`;

  return (
    <li class={cls}>
      <div class="c-when">
        <span class="ex-when-d">{dayLabel(start)}</span>
        <span class="ex-when-t">{hm(start)}</span>
      </div>
      <div class="c-what">
        <span class="ex-kind">{kindLabel(t)}</span>
        <span class="ex-sub" title={[t.room, t.teacher, t.attempts.join(', ')].filter(Boolean).join(' · ')}>
          {[t.room, t.teacher, t.attempts.join(', ')].filter(Boolean).join(' · ')}
        </span>
      </div>
      <div class="c-cap" title={t.capacity !== undefined ? `Přihlášeno ${t.taken} z ${t.capacity}` : 'IS neuvádí kapacitu'}>
        {t.capacity !== undefined ? (
          <>
            <span class="ex-meter" style={`--p:${pct}%`} aria-hidden="true" />
            <span class="ex-cap-text">{full ? 'Plno' : `${t.capacity - (t.taken ?? 0)} ${plural(t.capacity - (t.taken ?? 0), 'volné', 'volná', 'volných')}`}</span>
            <span class="ex-cap-sub">
              {t.taken}/{t.capacity}
            </span>
          </>
        ) : (
          <span class="ex-cap-text ex-muted">kapacita neuvedena</span>
        )}
      </div>
      <div class="c-win">
        {win.state === 'notYet' && (
          <>
            <span class="ex-win-l">přihlašování od</span>
            <span>{momentLabel(win.at!, now)}</span>
          </>
        )}
        {win.state === 'open' && (
          <>
            <span class="ex-win-l">přihlásit do</span>
            <span class={soon ? 'ex-warn-text' : undefined}>{win.at ? (soon ? `${momentLabel(win.at, now)} (${soon})` : momentLabel(win.at, now)) : 'bez omezení'}</span>
          </>
        )}
        {win.state === 'closed' && (
          <>
            <span class="ex-win-l">přihlašování skončilo</span>
            <span>{momentLabel(win.at!, now)}</span>
          </>
        )}
      </div>
      <div class="c-act">
        {canRegister ? (
          <ExternalLink
            class="ex-act"
            href={appUrl(list, t.id)}
            label={props.swap ? `Přehlásit se v IS na ${what} (už máš termín stejného druhu)` : `Přihlásit se v IS: ${what}`}
          >
            {props.swap ? 'Přehlásit' : 'Přihlásit'}
          </ExternalLink>
        ) : (
          <ExternalLink class="ex-act ex-act-quiet" href={t.hasApp ? appUrl(list, t.id) : detailUrl(list, t.id)} label={`Otevřít v IS: ${what}`}>
            {t.hasApp ? 'V IS' : 'Detail'}
          </ExternalLink>
        )}
      </div>
      {t.hasReason && <Reason reason={props.reason} status={props.status} />}
    </li>
  );
}

function Reason(props: { reason: string[] | null | undefined; status: ExtrasStatus }) {
  if (!props.reason) {
    const text = props.reason === undefined && props.status === 'pending' ? 'Načítám důvod z IS…' : 'Důvod se nepodařilo načíst, najdeš ho v IS.';
    return <p class="c-reason ex-muted">{text}</p>;
  }
  return (
    <p class="c-reason">
      <span class="ex-sr">Proč se nejde přihlásit: </span>
      {reasonItems(props.reason).map((r) => (
        <span class="ex-reason" title={r.text}>
          {r.label}
        </span>
      ))}
    </p>
  );
}
