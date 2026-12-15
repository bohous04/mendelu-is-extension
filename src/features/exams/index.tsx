// Exams view (#zkousky): my terms, terms I can register for (grouped by subject) and terms IS blocks,
// with the reason. Registering and unregistering always happens in IS itself: the extension only links
// to the IS registration app, where the student confirms.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Freshness, SourcesFreshness } from '../../app/Freshness';
import { PageHeader } from '../../app/PageHeader';
import { personalKey, StorageError, useCached, type Cached } from '../../lib/cache';
import { IsPageError, SessionExpiredError } from '../../lib/is';
import { useStudentUid } from '../../lib/student';
import { termInfoUrl, TERMS_PAGE, useTerms, type Term, type TermList } from '../../lib/terms';
import { isImminent, useWallClock } from '../../lib/time';
import css from './exams.css';
import { appUrl, extrasBasis, fetchExtras, type Extras } from './data';
import { addMinutes, buildIcs } from './ics';
import { attemptsLabel, closesSoon, groupBySubject, isFull, isOpenNow, shortCode, subjectKey, summarize, type Group, type Summary } from './overview';
import type { TermDetail } from './parse';
import { reasonItems } from './reasons';
import { dayLabel, hm, momentLabel, plural, registrationWindow, soonLabel, toDate, untilLabel, weekday } from './time';

const EXTRAS_MAX_AGE = 60 * 60_000;
const COLLAPSED_KEY = 'isplus:exams:collapsed';

/** Prague wall time as a Date, comparable with toDate(IS time). */
function useNow(everyMs: number): Date {
  return toDate(useWallClock(everyMs).iso);
}

/** Which subject groups the student folded away. Per-browser convenience; storage may be unavailable. */
function useCollapsed(): [Set<string>, (id: string, collapsed: boolean) => void] {
  const [set, setSet] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const update = (id: string, collapsed: boolean) =>
    setSet((prev) => {
      if (prev.has(id) === collapsed) return prev;
      const next = new Set(prev);
      if (collapsed) next.add(id);
      else next.delete(id);
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
      } catch {
        // Not remembered across visits; the fold still works for this one.
      }
      return next;
    });
  return [set, update];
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
};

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

/** 'failed' = no extras for the current terms and none are loading. */
type ExtrasStatus = 'ready' | 'pending' | 'failed';

type Mode = 'available' | 'blocked';
const groupId = (mode: Mode, key: string) => `${mode}:${key}`;

function ExamsBody(props: { uid: string; list: TermList; listState: Cached<TermList>; now: Date }) {
  const { list, now } = props;
  const basis = extrasBasis(list);
  const extras = useCached<Extras>(personalKey(props.uid, 'exams:extras:v1'), (signal) => fetchExtras(list, signal), EXTRAS_MAX_AGE);
  const root = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useCollapsed();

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
  };

  const ex = extras.data?.basis === basis ? extras.data : undefined;
  const extrasStatus: ExtrasStatus = ex ? 'ready' : extras.loading ? 'pending' : 'failed';

  const groups = groupBySubject(list.available);
  const blockedGroups = groupBySubject(list.blocked);
  const sum = summarize(list, now);

  /** Scrolls to a section or subject group (unfolding it), inside our shadow root. */
  const jump = (target: string, unfold?: string) => {
    if (unfold) setCollapsed(unfold, false);
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => root.current?.querySelector(`[data-jump="${target}"]`)?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' }));
  };
  const firstClosing = groups.find((g) => g.terms.some((t) => closesSoon(t, now)));

  const downloadIcs = () => {
    const blob = new Blob([buildIcs(list.registered, ex?.details ?? {}, new Date())], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'zkousky.ics';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const renderGroup = (g: Group, mode: Mode) => {
    const id = groupId(mode, g.key);
    return (
      <SubjectGroup
        key={id}
        group={g}
        list={list}
        now={now}
        reasons={ex?.reasons}
        status={extrasStatus}
        mode={mode}
        collapsed={collapsed.has(id)}
        onToggle={(c) => setCollapsed(id, c)}
      />
    );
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
        closingSubjects={groups.filter((g) => g.terms.some((t) => closesSoon(t, now))).map((g) => shortCode(g.code) || g.subject)}
        now={now}
        onJump={(where) =>
          where === 'available' ? jump('available') : where === 'blocked' ? jump('blocked') : firstClosing && jump(groupId('available', firstClosing.key), groupId('available', firstClosing.key))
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

        <div class="ex-right">
          <section aria-labelledby="ex-avail-h" data-jump="available">
            <div class="ex-bar">
              <h2 id="ex-avail-h">
                Kam se můžu přihlásit <span class="ex-count">{list.available.length}</span>
              </h2>
              {groups.length + blockedGroups.length > 1 && (
                <nav class="ex-jump" aria-label="Přejít na předmět">
                  {groups.map((g) => {
                    const urgent = g.terms.some((t) => closesSoon(t, now));
                    const open = g.terms.filter((t) => isOpenNow(t, now)).length;
                    return (
                      <button
                        key={g.key}
                        class="ex-chip"
                        title={`${g.subject}: ${terms(g.terms.length)}, volných ${open}${urgent ? ', u některých přihlašování končí do 24 hodin' : ''}`}
                        onClick={() => jump(groupId('available', g.key), groupId('available', g.key))}
                      >
                        {urgent && <span class="ex-chip-dot" aria-hidden="true" />}
                        {shortCode(g.code) || g.subject}
                        <span class="ex-chip-n">{g.terms.length}</span>
                      </button>
                    );
                  })}
                  {blockedGroups.length > 0 && (
                    <button class="ex-chip ex-chip-blocked" onClick={() => jump('blocked')}>
                      Nejde se přihlásit
                      <span class="ex-chip-n">{list.blocked.length}</span>
                    </button>
                  )}
                </nav>
              )}
            </div>
            <p class="ex-sec-note ex-avail-note">
              Všechny termíny, které IS nabízí.
              {list.available.length > 0 && list.available.every((t) => !t.regFrom) && ' Začátek přihlašování IS neuvádí, jen konec.'} Přihlášení potvrdíš v IS, odkaz otevře
              jeho stránku.
            </p>
            {groups.length ? groups.map((g) => renderGroup(g, 'available')) : <p class="ex-empty">IS teď nenabízí žádný termín, na který by ses mohl přihlásit.</p>}
          </section>

          {list.blocked.length > 0 && (
            <section aria-labelledby="ex-blocked-h" class="ex-blocked" data-jump="blocked">
              <div class="ex-sec-head">
                <h2 id="ex-blocked-h">
                  Kam se přihlásit nemůžu <span class="ex-count">{list.blocked.length}</span>
                </h2>
                <p class="ex-sec-note">Termíny tvých předmětů, které ti IS nepovolí. U každého je důvod podle IS.</p>
              </div>
              {blockedGroups.map((g) => renderGroup(g, 'blocked'))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

const shortDate = (d: Date) => `${d.getDate()}. ${d.getMonth() + 1}.`;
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

function SubjectGroup(props: {
  group: Group;
  list: TermList;
  now: Date;
  reasons: Record<string, string[] | null> | undefined;
  status: ExtrasStatus;
  mode: Mode;
  collapsed: boolean;
  onToggle: (collapsed: boolean) => void;
}) {
  const { group, list, now, mode } = props;
  const mine = list.registered.filter((t) => subjectKey(t) === group.key);
  const mineKinds = new Set(mine.map((t) => t.kind));
  const open = mode === 'available' ? group.terms.filter((t) => isOpenNow(t, now)).length : 0;
  const bodyId = `ex-g-${mode}-${group.key.replace(/[^\w-]/g, '_')}`;
  return (
    <article class={`ex-group ex-group-${mode}${props.collapsed ? ' is-collapsed' : ''}`} data-jump={groupId(mode, group.key)}>
      <header class="ex-group-head">
        <h3>
          <button class="ex-group-toggle" aria-expanded={!props.collapsed} aria-controls={bodyId} onClick={() => props.onToggle(!props.collapsed)}>
            {Icon.chevron}
            <span class="ex-group-name">{group.subject}</span>
            <span class="ex-code">{group.code}</span>
            <span class="ex-group-count">
              {terms(group.terms.length)}
              {mode === 'available' && `, volných ${open}`}
            </span>
          </button>
        </h3>
        {mine.length > 0 && (
          <span class="ex-has">
            Zapsáno: {mine.map((t) => `${kindLabel(t).toLowerCase()} ${shortDate(toDate(t.start))}`).join(', ')}
          </span>
        )}
      </header>
      {!props.collapsed && (
        <ul class="ex-rows" id={bodyId}>
          {group.terms.map((t) => (
            <TermRow key={t.id} t={t} list={list} now={now} reason={props.reasons?.[t.id]} status={props.status} mode={mode} swap={mineKinds.has(t.kind)} />
          ))}
        </ul>
      )}
    </article>
  );
}

function TermRow(props: { t: Term; list: TermList; now: Date; reason: string[] | null | undefined; status: ExtrasStatus; mode: Mode; swap: boolean }) {
  const { t, now, list } = props;
  const start = toDate(t.start);
  const full = isFull(t);
  const win = registrationWindow(t.regFrom, t.regTo, now);
  const canRegister = props.mode === 'available' && t.hasApp && isOpenNow(t, now);
  const soon = win.state === 'open' && win.at ? soonLabel(win.at, now) : undefined;
  const pct = t.capacity ? Math.min(100, Math.round(((t.taken ?? 0) / t.capacity) * 100)) : 0;
  const free = t.capacity !== undefined ? t.capacity - (t.taken ?? 0) : undefined;
  const cls = ['ex-row', canRegister && 'is-open', full && 'is-full', props.mode === 'blocked' && 'is-blocked'].filter(Boolean).join(' ');
  const what = `${t.subject}, ${dayLabel(start)} ${hm(start)}`;
  const sub = [t.room, t.teacher, attemptsLabel(t.attempts)].filter(Boolean);

  return (
    <li class={cls}>
      <div class="c-when">
        <span class="ex-when-d">{dayLabel(start)}</span>
        <span class="ex-when-t">{hm(start)}</span>
      </div>
      <div class="c-what">
        <span class="ex-kind">{kindLabel(t)}</span>
        <span class="ex-sub" title={t.attempts.length > 1 ? `Pokusy: ${t.attempts.join(', ')}` : undefined}>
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
      <div class="c-win">
        {win.state === 'notYet' && (
          <>
            <span class="ex-win-l">přihlašování začne</span>
            <span class="ex-win-v">{momentLabel(win.at!, now)}</span>
            {t.regTo && <span class="ex-win-l">do {momentLabel(toDate(t.regTo), now)}</span>}
          </>
        )}
        {win.state === 'open' && props.mode === 'blocked' && (
          <>
            <span class="ex-win-l">přihlašování do</span>
            <span class="ex-win-v">{win.at ? momentLabel(win.at, now) : 'neuvedeno'}</span>
          </>
        )}
        {win.state === 'open' && props.mode === 'available' && (
          <>
            <span class={`ex-win-l${soon ? ' ex-warn-text' : ''}`}>
              {soon ? `končí ${soon}` : t.regFrom ? `od ${momentLabel(toDate(t.regFrom), now)}` : 'přihlašování běží'}
            </span>
            <span class={`ex-win-v${soon ? ' ex-warn-text' : ''}`}>{win.at ? `do ${momentLabel(win.at, now)}` : 'bez konce'}</span>
          </>
        )}
        {win.state === 'closed' && (
          <>
            <span class="ex-win-l">přihlašování skončilo</span>
            <span class="ex-win-v">{momentLabel(win.at!, now)}</span>
          </>
        )}
      </div>
      <div class="c-act">
        {canRegister ? (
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
