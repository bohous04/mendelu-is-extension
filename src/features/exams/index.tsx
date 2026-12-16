// Exams view (#zkousky): my terms, and one list of my subjects that unfolds into every term IS lists
// for the subject (registered, open and blocked with the reason). Registering and unregistering always happens in IS itself: the extension only links
// to the IS registration app, where the student confirms.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Freshness, SourcesFreshness } from '../../app/Freshness';
import { PageHeader } from '../../app/PageHeader';
import { personalKey, StorageError, useCached, type Cached } from '../../lib/cache';
import { IsPageError, SessionExpiredError } from '../../lib/is';
import { useStudentUid } from '../../lib/student';
import { termInfoUrl, TERMS_PAGE, useTerms, type Term, type TermList } from '../../lib/terms';
import { coreKey, fetchCore, MAX_AGE as SUBJECTS_MAX_AGE, type Core } from '../subjects/data';
import { isImminent, useWallClock } from '../../lib/time';
import css from './exams.css';
import { appUrl, extrasBasis, fetchExtras, type Extras } from './data';
import { addMinutes, buildIcs } from './ics';
import { attemptIcon, closesSoon, firstMatch, isFull, isOpenNow, shortCode, subjectClosesSoon, subjectEnding, subjectsWithTerms, summarize, type AttemptIcon, type SubjectEntry, type SubjectTerms, type Summary } from './overview';
import type { TermDetail } from './parse';
import { reasonItems } from './reasons';
import { dayLabel, hm, momentLabel, plural, registrationWindow, soonLabel, toDate, untilLabel, weekday } from './time';

const EXTRAS_MAX_AGE = 60 * 60_000;

/** Prague wall time as a Date, comparable with toDate(IS time). */
function useNow(everyMs: number): Date {
  return toDate(useWallClock(everyMs).iso);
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
  chevron: (
    <svg viewBox="0 0 16 16" aria-hidden="true" class="ex-chev">
      <path d="m4.5 6 3.5 3.5L11.5 6" />
    </svg>
  ),
  check: (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="m3.5 8.5 3 3 6-6.5" />
    </svg>
  ),
};

/** A round badge with the retake's number; each retake is one step darker. */
const retake = (n: string) => (
  <svg viewBox="0 0 16 16" aria-hidden="true" class="ex-att-svg">
    <circle cx="8" cy="8" r="7" class="ex-att-badge" />
    <text x="8" y="11.6" text-anchor="middle">
      {n}
    </text>
  </svg>
);

const ATTEMPT: Record<AttemptIcon, { label: string; svg: preact.JSX.Element }> = {
  radny: {
    label: 'řádný termín',
    svg: (
      <svg viewBox="0 0 16 16" aria-hidden="true" class="ex-att-svg">
        <circle cx="8" cy="8" r="6.2" />
        <circle cx="8" cy="8" r="2.2" class="ex-att-fill" />
      </svg>
    ),
  },
  opravny1: { label: '1. opravný termín', svg: retake('1') },
  opravny2: { label: '2. opravný termín', svg: retake('2') },
};

/** The attempts a term is for: icons for řádný / 1. / 2. opravný, any other attempt IS names as text. */
function Attempts({ attempts }: { attempts: string[] }) {
  if (!attempts.length) return null;
  return (
    <span class="ex-atts">
      {attempts.map((a) => {
        const icon = attemptIcon(a);
        return icon ? (
          <span key={a} class={`ex-att ex-att-${icon}`} role="img" aria-label={ATTEMPT[icon].label} title={ATTEMPT[icon].label}>
            {ATTEMPT[icon].svg}
          </span>
        ) : (
          <span key={a} class="ex-att-text">
            {a}
          </span>
        );
      })}
    </span>
  );
}

function AttemptLegend() {
  return (
    <p class="ex-legend">
      <span class="ex-sr">Ikony u termínů: </span>
      {(Object.keys(ATTEMPT) as AttemptIcon[]).map((k) => (
        <span key={k} class={`ex-legend-item ex-att-${k}`}>
          {ATTEMPT[k].svg}
          {ATTEMPT[k].label.replace(' termín', '')}
        </span>
      ))}
    </p>
  );
}

/** 'zápočet - průběžný' + 'písemná' → 'Zápočet – průběžný, písemná' */
function kindLabel(t: Term): string {
  const k = t.kind.replace(/\s+-\s+/g, ' – ');
  const cap = k.charAt(0).toUpperCase() + k.slice(1);
  return t.form ? `${cap}, ${t.form}` : cap;
}

function errorText(e: Error): string {
  if (e instanceof SessionExpiredError) return 'Přihlášení do IS vypršelo. Přihlas se znovu a obnov stránku.';
  if (e instanceof IsPageError) return `${e.message} IS možná změnil vzhled stránky.`;
  if (e instanceof StorageError) return e.message;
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
  const { uid, error } = useStudentUid();
  return (
    <section class="ex">
      <style>{css}</style>
      {uid ? (
        <Exams key={uid} uid={uid} />
      ) : (
        <>
          <ExamsHeader freshness={<Freshness loading={!error} error={error} />} />
          {error ? <LoadFailed error={error} /> : <Loading />}
        </>
      )}
    </section>
  );
}

function Exams({ uid }: { uid: string }) {
  const list = useTerms(uid);
  const now = useNow(30_000);
  if (list.data) return <ExamsBody uid={uid} list={list.data} listState={list} now={now} />;
  return (
    <>
      <ExamsHeader freshness={<SourcesFreshness sources={[list]} />} />
      {list.error && !list.loading ? <LoadFailed error={list.error} retry={list.refresh} /> : <Loading />}
    </>
  );
}

/** The same header in every state; the calendar download needs the loaded terms. */
function ExamsHeader(props: { freshness: ComponentChildren; onCalendar?: () => void }) {
  return (
    <PageHeader
      title="Zkoušky"
      sub="Přihlášení i odhlášení potvrzuješ v IS"
      actions={
        <>
          {props.onCalendar && (
            <button class="btn" onClick={props.onCalendar} title="Stáhne zapsané termíny jako .ics pro Google, Outlook nebo Apple kalendář">
              {Icon.calendar}
              Do kalendáře
            </button>
          )}
          <ExternalLink class="btn" href={TERMS_PAGE}>
            Zkoušky v IS
          </ExternalLink>
        </>
      }
      freshness={props.freshness}
    />
  );
}

function LoadFailed({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <div class="ex-state ex-state-error" role="alert">
      <p>{errorText(error)}</p>
      <div class="ex-state-actions">
        {retry && (
          <button class="btn" onClick={retry}>
            Zkusit znovu
          </button>
        )}
        <ExternalLink class="ex-link" href={TERMS_PAGE}>
          Otevřít zkoušky v IS
        </ExternalLink>
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div aria-busy="true" aria-label="Načítám termíny z IS">
      <div class="ex-stats">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} class="ex-skel ex-skel-stat" />
        ))}
      </div>
      <div class="ex-cols">
        <div class="ex-skel-list">
          {[0, 1, 2].map((i) => (
            <span key={i} class="ex-skel ex-skel-card" />
          ))}
        </div>
        <div class="ex-skel-list">
          {[0, 1].map((i) => (
            <span key={i} class="ex-skel ex-skel-group" />
          ))}
        </div>
      </div>
    </div>
  );
}

/** The room on the campus map (the Mapa tab follows the hash); plain text when IS gives no room id. */
function RoomLink({ t }: { t: Term }) {
  if (!t.roomId) return <>{t.room}</>;
  return (
    <a class="ex-room" href={`#mapa:${t.roomId}`} title="Ukázat na mapě">
      {t.room}
    </a>
  );
}

/** 'failed' = no extras for the current terms and none are loading. */
type ExtrasStatus = 'ready' | 'pending' | 'failed';

const subjectId = (key: string) => `ex-s-${key.replace(/[^\w-]/g, '_')}`;
const rowId = (e: SubjectEntry) => `ex-t-${e.section}-${e.t.id.replace(/[^\w-]/g, '_')}`;

function ExamsBody(props: { uid: string; list: TermList; listState: Cached<TermList>; now: Date }) {
  const { list, now } = props;
  const basis = extrasBasis(list);
  const extras = useCached<Extras>(personalKey(props.uid, 'exams:extras:v1'), (signal) => fetchExtras(list, signal), EXTRAS_MAX_AGE);
  // Only for how each subject ends ("Uk." in the e-index); the term list does not carry it. A secondary
  // source: it stays out of the header's freshness, and while it is missing the types are just not shown.
  const core = useCached<Core>(coreKey(props.uid), fetchCore, SUBJECTS_MAX_AGE.core);
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [flash, setFlash] = useState<string>();
  const flashTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(flashTimer.current), []);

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
    props.listState.refresh();
    core.refresh();
  };

  const ex = extras.data?.basis === basis ? extras.data : undefined;
  const extrasStatus: ExtrasStatus = ex ? 'ready' : extras.loading ? 'pending' : 'failed';

  const subjects = subjectsWithTerms(list);
  const closing = subjects.filter((s) => subjectClosesSoon(s, now));
  const sum = summarize(list, now);

  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  /** Unfolds the subject of the earliest matching term, scrolls to that term and marks it for a moment. */
  const reveal = (match: (e: SubjectEntry) => boolean) => {
    const hit = firstMatch(subjects, match);
    if (!hit) return;
    const id = rowId(hit.e);
    setOpen((prev) => new Set([...prev, hit.s.key]));
    setFlash(id);
    clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(undefined), 2600);
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => root.current?.querySelector(`#${id}`)?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' }));
  };

  const downloadIcs = () => {
    const blob = new Blob([buildIcs(list.registered, ex?.details ?? {}, new Date())], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'zkousky.ics';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div ref={root}>
      <ExamsHeader
        freshness={<SourcesFreshness sources={[props.listState, extras]} onRefresh={refresh} />}
        onCalendar={list.registered.length > 0 ? downloadIcs : undefined}
      />

      <Stats
        sum={sum}
        available={list.available.length}
        closingSubjects={closing.map((s) => shortCode(s.code) || s.subject)}
        now={now}
        onJump={(where) =>
          reveal((e) =>
            where === 'blocked' ? e.section === 'blocked' : e.section === 'available' && (where === 'closing' ? closesSoon(e.t, now) : isOpenNow(e.t, now)),
          )
        }
      />

      <div class="ex-cols">
        <section class="ex-mine" aria-labelledby="ex-mine-h">
          <div class="ex-sec-head">
            <h2 id="ex-mine-h">
              Moje termíny <span class="ex-count">{list.registered.length}</span>
            </h2>
          </div>
          {list.registered.length ? (
            <ol class="ex-agenda">
              {list.registered.map((t) => (
                <MyTerm key={t.id} t={t} list={list} now={now} detail={ex?.details[t.id]} isNext={t === sum.next} />
              ))}
            </ol>
          ) : (
            <p class="ex-empty">Na žádný termín nejsi přihlášený. Vybrat si můžeš vpravo.</p>
          )}
        </section>

        <section class="ex-subjects" id="ex-subjects" aria-labelledby="ex-subj-h">
          <div class="ex-sec-head">
            <h2 id="ex-subj-h">
              Předměty <span class="ex-count">{subjects.length}</span>
            </h2>
            {subjects.length > 0 && <AttemptLegend />}
          </div>
          {subjects.length ? (
            <ul class="ex-slist">
              {subjects.map((s) => (
                <SubjectItem
                  key={s.key}
                  s={s}
                  ending={subjectEnding(s.subjectId, core.data?.rows)}
                  list={list}
                  now={now}
                  reasons={ex?.reasons}
                  status={extrasStatus}
                  open={open.has(s.key)}
                  flash={flash}
                  onToggle={() => toggle(s.key)}
                />
              ))}
            </ul>
          ) : (
            <p class="ex-empty">IS teď u tvých předmětů nevypisuje žádné termíny.</p>
          )}
        </section>
      </div>
    </div>
  );
}

const terms = (n: number) => `${n} ${plural(n, 'termín', 'termíny', 'termínů')}`;

function Stats(props: { sum: Summary; available: number; closingSubjects: string[]; now: Date; onJump: (where: 'available' | 'closing' | 'blocked') => void }) {
  const { sum, now } = props;
  return (
    <div class="ex-stats">
      <div class="ex-stat">
        <span class="ex-stat-l">Zapsané termíny</span>
        <span class="ex-stat-n">{sum.registered}</span>
        <StatNote text={sum.next ? `nejbližší ${momentLabel(toDate(sum.next.start), now)}, ${sum.next.subject}` : 'žádný další termín'} />
      </div>
      <button
        class="ex-stat"
        onClick={() => props.onJump('available')}
        title={sum.notOpen > 0 ? `Zbylých ${sum.notOpen} je plných, mimo přihlašování nebo pro jiný pokus.` : undefined}
      >
        <span class="ex-stat-l">Můžeš se přihlásit teď</span>
        <span class="ex-stat-n">{sum.openNow}</span>
        <StatNote text={`z ${terms(props.available)} v nabídce`} />
      </button>
      <button class={`ex-stat${sum.closingSoon ? ' is-warn' : ''}`} onClick={() => props.onJump('closing')} disabled={!sum.closingSoon}>
        <span class="ex-stat-l">Přihlašování končí do 24 h</span>
        <span class="ex-stat-n">{sum.closingSoon}</span>
        <StatNote text={sum.closingSoon ? props.closingSubjects.join(', ') : 'v nejbližších 24 hodinách nic nekončí'} />
      </button>
      <button class="ex-stat" onClick={() => props.onJump('blocked')} disabled={!sum.blocked}>
        <span class="ex-stat-l">Nejde se přihlásit</span>
        <span class="ex-stat-n">{sum.blocked}</span>
        <StatNote text={sum.blocked ? 'důvod podle IS je u každého termínu' : 'IS ti neblokuje žádný termín'} />
      </button>
    </div>
  );
}

/** Two lines at most; the whole text stays in the tooltip. */
function StatNote({ text }: { text: string }) {
  return (
    <span class="ex-stat-s" title={text}>
      {text}
    </span>
  );
}

function MyTerm(props: { t: Term; list: TermList; now: Date; detail: TermDetail | null | undefined; isNext: boolean }) {
  const { t, now, detail } = props;
  const start = toDate(t.start);
  const past = start < now;
  const end = detail?.durationMin ? toDate(addMinutes(t.start, detail.durationMin)) : undefined;
  const unreg = t.unregTo ? toDate(t.unregTo) : undefined;
  const canUnregister = t.hasApp && (!unreg || unreg > now);
  const cls = ['ex-card', props.isNext && 'is-next', past && 'is-past', isImminent(start, now) && 'is-soon'].filter(Boolean).join(' ');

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
          <RoomLink t={t} />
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
        {detail?.note && <p class="ex-note">{detail.note}</p>}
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
              <ExternalLink class="btn btn-sm" href={appUrl(props.list, t.id)} label={`Odhlásit se v IS: ${t.subject}, ${dayLabel(start)} ${hm(start)}`}>
                Odhlásit
              </ExternalLink>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

function SubjectItem(props: {
  s: SubjectTerms;
  ending: string | undefined;
  list: TermList;
  now: Date;
  reasons: Record<string, string[] | null> | undefined;
  status: ExtrasStatus;
  open: boolean;
  flash: string | undefined;
  onToggle: () => void;
}) {
  const { s, now } = props;
  const id = subjectId(s.key);
  const mineKinds = new Set(s.entries.filter((e) => e.section === 'registered').map((e) => e.t.kind));
  const urgent = subjectClosesSoon(s, now);
  return (
    <li class={`ex-s${props.open ? ' is-open' : ''}`} id={id}>
      <h3>
        <button class="ex-s-toggle" aria-expanded={props.open} aria-controls={props.open ? `${id}-terms` : undefined} onClick={props.onToggle} title={s.code ? `${s.subject} (${s.code})` : undefined}>
          {Icon.chevron}
          <span class="ex-s-name">
            {s.subject}
            {urgent && (
              <span class="ex-s-dot" title="U některého termínu končí přihlašování do 24 hodin">
                <span class="ex-sr">, přihlašování končí do 24 hodin</span>
              </span>
            )}
          </span>
          <span class="ex-s-type">{props.ending}</span>
        </button>
      </h3>
      {props.open && (
        <ul class="ex-rows" id={`${id}-terms`}>
          {s.entries.map((e) => (
            <TermRow
              key={rowId(e)}
              e={e}
              list={props.list}
              now={now}
              reason={props.reasons?.[e.t.id]}
              status={props.status}
              swap={mineKinds.has(e.t.kind)}
              flash={props.flash === rowId(e)}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function TermRow(props: { e: SubjectEntry; list: TermList; now: Date; reason: string[] | null | undefined; status: ExtrasStatus; swap: boolean; flash: boolean }) {
  const { now, list } = props;
  const { t, section } = props.e;
  const start = toDate(t.start);
  const mine = section === 'registered';
  const past = start < now;
  const full = isFull(t);
  const win = registrationWindow(t.regFrom, t.regTo, now);
  const canRegister = section === 'available' && t.hasApp && isOpenNow(t, now);
  const soon = canRegister && win.at ? soonLabel(win.at, now) : undefined;
  const unreg = t.unregTo ? toDate(t.unregTo) : undefined;
  const canUnregister = mine && !past && t.hasApp && (!unreg || unreg > now);
  const pct = t.capacity ? Math.min(100, Math.round(((t.taken ?? 0) / t.capacity) * 100)) : 0;
  const free = t.capacity !== undefined ? t.capacity - (t.taken ?? 0) : undefined;
  const cls = ['ex-row', `is-${section}`, canRegister && 'is-ready', full && !mine && 'is-full', past && 'is-past', props.flash && 'is-flash'].filter(Boolean).join(' ');
  const what = `${t.subject}, ${dayLabel(start)} ${hm(start)}`;
  const sub = [t.room && <RoomLink t={t} />, t.teacher].filter(Boolean);

  return (
    <li class={cls} id={rowId(props.e)}>
      <div class="c-when">
        <span class="ex-when-d">{dayLabel(start)}</span>
        <span class="ex-when-t">{hm(start)}</span>
      </div>
      <div class="c-what">
        <span class="ex-kind">
          <Attempts attempts={t.attempts} />
          <span>{kindLabel(t)}</span>
        </span>
        <span class="ex-sub">
          {mine && (
            <span class="ex-mine-badge">
              {Icon.check}
              Zapsáno
            </span>
          )}
          {sub.flatMap((part, i) => [
            i > 0 ? ' · ' : '',
            <span key={i} class="ex-nw">
              {part}
            </span>,
          ])}
        </span>
      </div>
      <div class="c-cap" title={t.capacity !== undefined ? `Přihlášeno ${t.taken} z ${t.capacity}` : undefined}>
        {free !== undefined ? (
          <>
            <span class="ex-cap-text">
              {full ? (
                <>
                  <b>Plno</b> · {t.capacity} míst
                </>
              ) : (
                <>
                  <b>{free}</b> {plural(free, 'volné', 'volná', 'volných')} z {t.capacity}
                </>
              )}
            </span>
            <span class="ex-meter" style={`--p:${pct}%`} aria-hidden="true" />
          </>
        ) : (
          <span class="ex-cap-text ex-muted">kapacita neuvedena</span>
        )}
      </div>
      <div class="c-win">{mine ? <UnregWindow past={past} unreg={unreg} hasApp={t.hasApp} now={now} /> : <RegWindow t={t} now={now} canRegister={canRegister} soon={soon} />}</div>
      <div class="c-act">
        {canUnregister ? (
          <ExternalLink class="btn btn-sm" href={appUrl(list, t.id)} label={`Odhlásit se v IS: ${what}`}>
            Odhlásit
          </ExternalLink>
        ) : canRegister ? (
          <ExternalLink
            class={`btn btn-sm${soon ? ' btn-primary' : ''}`}
            href={appUrl(list, t.id)}
            label={props.swap ? `Přehlásit se v IS na ${what} (už máš termín stejného druhu)` : `Přihlásit se v IS: ${what}`}
          >
            {props.swap ? 'Přehlásit' : 'Přihlásit'}
          </ExternalLink>
        ) : (
          <ExternalLink class="btn btn-sm btn-ghost" href={t.hasApp ? appUrl(list, t.id) : termInfoUrl(list, t.id)} label={`Otevřít v IS: ${what}`}>
            {t.hasApp ? 'V IS' : 'Detail'}
          </ExternalLink>
        )}
      </div>
      {t.hasReason && <Reason reason={props.reason} status={props.status} />}
    </li>
  );
}

function RegWindow({ t, now, canRegister, soon }: { t: Term; now: Date; canRegister: boolean; soon: string | undefined }) {
  const win = registrationWindow(t.regFrom, t.regTo, now);
  if (win.state === 'notYet')
    return (
      <>
        <span class="ex-win-l">přihlašování začne</span>
        <span class="ex-win-v">{momentLabel(win.at!, now)}</span>
      </>
    );
  if (win.state === 'closed')
    return (
      <>
        <span class="ex-win-l">přihlašování skončilo</span>
        <span class="ex-win-v">{momentLabel(win.at!, now)}</span>
      </>
    );
  if (!canRegister)
    return (
      <>
        <span class="ex-win-l">přihlašování do</span>
        <span class="ex-win-v">{win.at ? momentLabel(win.at, now) : 'neuvedeno'}</span>
      </>
    );
  return (
    <>
      <span class={`ex-win-l${soon ? ' ex-warn-text' : ''}`}>{soon ? `končí ${soon}` : t.regFrom ? `od ${momentLabel(toDate(t.regFrom), now)}` : 'přihlašování běží'}</span>
      <span class={`ex-win-v${soon ? ' ex-warn-text' : ''}`}>{win.at ? `do ${momentLabel(win.at, now)}` : 'bez konce'}</span>
    </>
  );
}

function UnregWindow({ past, unreg, hasApp, now }: { past: boolean; unreg: Date | undefined; hasApp: boolean; now: Date }) {
  if (past) return <span class="ex-win-l">proběhl</span>;
  if (!unreg) return <span class="ex-win-l">{hasApp ? 'odhlášení bez uvedeného konce' : 'odhlásit se nejde'}</span>;
  return (
    <>
      <span class="ex-win-l">{unreg > now ? 'odhlásit do' : 'odhlášení skončilo'}</span>
      <span class="ex-win-v">{momentLabel(unreg, now)}</span>
    </>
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
