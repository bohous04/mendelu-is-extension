// Exams view (#zkousky): my registered terms as a compact strip on top, then one row per subject and
// kind of term (Algoritmizace · Průběžný test 1) with a chip for each of its terms. A row unfolds into
// one calm line per term. Where IS offers a one-click link, registering and unregistering happen here
// after a confirm step (src/lib/registration.ts); a term whose registration has not opened yet can be armed
// to be registered at the opening ("Přihlásit automaticky", src/lib/autoreg.ts); everything else links to IS.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Freshness, SourcesFreshness } from '../../app/Freshness';
import { PageHeader } from '../../app/PageHeader';
import { NavIcon } from '../../app/icons';
import { PeopleList } from '../../app/PeopleList';
import { useAutoreg } from '../../app/AutoRegister';
import { isActive, sendAutoregOp, type ArmedTerm } from '../../lib/autoreg';
import { openingOf } from '../../lib/autoreg-scheduler';
import { isDemo } from '../../lib/platform';
import { useMatrosLink } from '../../lib/matros';
import { StorageError, useQuery, type Cached } from '../../lib/cache';
import { endsWith, passRateQuery, percent } from '../../lib/passrate';
import { IsPageError, SessionExpiredError } from '../../lib/is';
import { oneClickAction } from '../../lib/registration';
import { useStudentUid } from '../../lib/student';
import { othersOn, termInfoUrl, termPeopleUrl, TERMS_PAGE, useTerms, type Term, type TermList } from '../../lib/terms';
import { fetchPeoplePage } from '../../lib/people';
import { isImminent, useWallClock } from '../../lib/time';
import css from './exams.css';
import { ConfirmDialog, type ConfirmRequest } from './Confirm';
import { appUrl, extrasBasis, extrasQuery, termDetailQuery } from './data';
import { addMinutes, buildIcs } from './ics';
import { attemptIcon, canArm, chipRows, closesSoon, examGroups, heldLine, holdsTerm, isFull, isOpenNow, kindLabel, kindText, needsTerm, swapSource, termState, termTitle, type AttemptIcon, type ExamGroup, type SubjectEntry, type TermState } from './overview';
import type { TermDetail } from './parse';
import { OTHER_ATTEMPT, reasonItems } from './reasons';
import { navParam } from '../map/nav/param';
import { countdownLabel, dayLabel, hm, momentLabel, plural, registrationWindow, soonLabel, toDate, untilLabel } from './time';
import { ExamsNav, ExamsSwitch, TESTING_PARAM, TestingView } from './TestingView';
import type { ViewProps } from '../registry';


/** What a term's button asks the confirm dialog for. */
type Action = 'register' | 'unregister' | 'arm' | 'swap';

const disarm = (uid: string, termId: string) =>
  sendAutoregOp(uid, { op: 'disarm', termId }).then(
    (r) => r.ok || console.warn(`IS+: automatické přihlášení nejde zrušit (${r.error})`),
    (e) => console.warn('IS+: automatické přihlášení nejde zrušit', e),
  );

/** Prague wall time as a Date, comparable with toDate(IS time). */
function useNow(everyMs: number): Date {
  return toDate(useWallClock(everyMs).iso);
}

const Icon = {
  external: (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M6 3.5H3.5v9h9V10M9 3.5h3.5V7M12.5 3.5 7 9" />
    </svg>
  ),
  // stroke-width: for the page header only (app.css leaves it to the icon); .ex svg sets it everywhere else.
  calendar: (
    <svg viewBox="0 0 16 16" stroke-width="1.3" aria-hidden="true">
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
  close: (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="m4 4 8 8M12 4l-8 8" />
    </svg>
  ),
  swap: (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 5.5h9.5M10 3l2.5 2.5L10 8M13 10.5H3.5M6 8l-2.5 2.5L6 13" />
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
      {attempts.map((a, i) => {
        const icon = attemptIcon(a);
        // The list never reorders, so the position is a stable key, unique even if a name repeats.
        return icon ? (
          <span key={i} class={`ex-att ex-att-${icon}`} title={ATTEMPT[icon].label}>
            {ATTEMPT[icon].svg}
          </span>
        ) : (
          <span key={i} class="ex-att-text">
            {a}
          </span>
        );
      })}
    </span>
  );
}

const STATE: Record<TermState, string> = { registered: 'zapsáno', open: 'volno', held: 'volno, máš jiný', full: 'plno', closed: 'nelze' };

/** What the chips and icons mean; on phones it opens from a small "?" button. */
function Legend() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button class="ex-legend-toggle" aria-expanded={open} aria-controls="ex-legend" onClick={() => setOpen(!open)} aria-label="Vysvětlivky" title="Vysvětlivky">
        ?
      </button>
      <p class={`ex-legend${open ? ' is-open' : ''}`} id="ex-legend">
        <span class="ex-sr">Vysvětlivky: </span>
        {(['registered', 'open', 'held', 'full', 'closed'] as TermState[]).map((k) => (
          <span key={k} class={`ex-chip is-${k} ex-legend-chip`}>
            {k === 'registered' && Icon.check}
            {k === 'held' && Icon.swap}
            {STATE[k]}
          </span>
        ))}
        <span class="ex-legend-sep" aria-hidden="true" />
        {(Object.keys(ATTEMPT) as AttemptIcon[]).map((k) => (
          <span key={k} class={`ex-legend-item ex-att-${k}`}>
            {ATTEMPT[k].svg}
            {ATTEMPT[k].label.replace(' termín', '')}
          </span>
        ))}
      </p>
    </>
  );
}

function errorText(e: Error): string {
  if (e instanceof SessionExpiredError) return 'Přihlášení do IS vypršelo. Přihlas se znovu a obnov stránku.';
  if (e instanceof IsPageError) return `${e.message} IS možná změnil vzhled stránky.`;
  if (e instanceof StorageError) return e.message;
  return 'IS teď neodpovídá.';
}

function ExternalLink(props: { href: string; class?: string; label?: string; children: ComponentChildren }) {
  return (
    <a class={props.class} href={props.href} target="_blank" rel="noopener" aria-label={props.label}>
      {props.children}
      {Icon.external}
    </a>
  );
}

export function ExamsView({ param, navigate }: ViewProps) {
  const { uid, error } = useStudentUid();
  return <ExamsNav.Provider value={navigate}>{param === TESTING_PARAM ? <TestingView uid={uid} error={error} /> : <TermsView uid={uid} error={error} />}</ExamsNav.Provider>;
}

function TermsView({ uid, error }: { uid: string | undefined; error: Error | undefined }) {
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
      middle={<ExamsSwitch current="terminy" />}
      actions={
        <>
          {props.onCalendar && (
            <button
              class="btn"
              onClick={props.onCalendar}
              aria-label="Do kalendáře"
              title="Stáhne zapsané termíny jako .ics pro Google, Outlook nebo Apple kalendář"
            >
              {Icon.calendar}
              <span class="btn-label">Do kalendáře</span>
            </button>
          )}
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
      <div class="ex-strip">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} class="ex-skel ex-skel-card" />
        ))}
      </div>
      <div class="ex-skel-list">
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} class="ex-skel ex-skel-row" />
        ))}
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

const domId = (prefix: string, key: string) => `${prefix}-${key.replace(/[^\w-]/g, '_')}`;

/** 'Algoritmizace · Průběžný test 1', the words the confirm dialog and the labels use. */
const termWhen = (t: Term) => {
  const d = toDate(t.start);
  return `${dayLabel(d)} ${hm(d)}${t.room ? `, ${t.room}` : ''}`;
};

function ExamsBody(props: { uid: string; list: TermList; listState: Cached<TermList>; now: Date }) {
  const { list, now } = props;
  const basis = extrasBasis(list);
  const extras = useQuery(extrasQuery(props.uid, list));
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<string>();
  const [confirm, setConfirm] = useState<ConfirmRequest & { groupKey: string }>();
  const armed = useAutoreg(props.uid)?.filter(isActive) ?? [];
  const root = useRef<HTMLDivElement>(null);
  const focusId = (id: string) => root.current?.querySelector<HTMLElement>(`#${id}`)?.focus();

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
  const groups = examGroups(list, now);
  const groupOf = (t: Term) => groups.find((g) => g.entries.some((e) => e.t === t))!;
  const chosen = list.registered.find((t) => t.id === selected);

  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const ask = (t: Term, action: Action) => {
    const g = groupOf(t);
    const from = action === 'swap' ? swapSource(g, now) : undefined;
    if (action === 'swap' && !from) return;
    setConfirm({
      term: t,
      action,
      what: termTitle(t),
      when: termWhen(t),
      attempt: t.attempts.join(', ') || undefined,
      unregUntil: t.unregTo ? momentLabel(toDate(t.unregTo), now) : undefined,
      // After a swap both terms matter, and IS's list shows them and leads to its own registration page.
      isHref: action === 'swap' ? TERMS_PAGE : termInfoUrl(list, t.id),
      opens: t.regFrom ? momentLabel(toDate(t.regFrom), now) : undefined,
      from: from && { term: from, when: termWhen(from) },
      groupKey: g.key,
    });
  };

  const arm = (t: Term) => async () => {
    const r = await sendAutoregOp(props.uid, {
      op: 'arm',
      term: { termId: t.id, group: groupOf(t).key, what: termTitle(t), when: termWhen(t), regFrom: t.regFrom!, isHref: termInfoUrl(list, t.id) },
    });
    if (!r.ok) throw new Error(r.error);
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
        freshness={<SourcesFreshness sources={[props.listState, extras]} primary={[props.listState]} onRefresh={refresh} />}
        onCalendar={list.registered.length > 0 ? downloadIcs : undefined}
      />

      <section class="ex-mine" aria-labelledby="ex-mine-h">
        <h2 id="ex-mine-h">
          Moje termíny <span class="ex-count">{list.registered.length}</span>
        </h2>
        {list.registered.length ? (
          <>
            <ul class="ex-strip">
              {list.registered.map((t) => (
                <MyCard key={t.id} t={t} now={now} detail={ex?.details[t.id]} selected={t.id === selected} onSelect={() => setSelected(t.id === selected ? undefined : t.id)} />
              ))}
            </ul>
            {chosen && (
              <MyDetail
                uid={props.uid}
                t={chosen}
                list={list}
                now={now}
                detail={ex?.details[chosen.id]}
                onClose={() => {
                  setSelected(undefined);
                  focusId(domId('ex-card', chosen.id));
                }}
                onUnregister={() => ask(chosen, 'unregister')}
              />
            )}
          </>
        ) : (
          <p class="ex-empty">Zatím nemáš zapsaný žádný termín.</p>
        )}
      </section>

      <section class="ex-subjects" aria-labelledby="ex-subj-h">
        <div class="ex-sec-head">
          <h2 id="ex-subj-h">
            Termíny podle předmětu <span class="ex-count">{groups.length}</span>
          </h2>
          {groups.length > 0 && <Legend />}
        </div>
        {groups.length ? (
          <ul class="ex-glist">
            {groups.map((g) => (
              <GroupRow
                key={g.key}
                uid={props.uid}
                g={g}
                list={list}
                now={now}
                reasons={ex?.reasons}
                details={ex?.details}
                status={extrasStatus}
                armed={armed.find((a) => a.group === g.key)}
                open={open.has(g.key)}
                onToggle={() => toggle(g.key)}
                onAct={ask}
              />
            ))}
          </ul>
        ) : (
          <p class="ex-empty">IS teď u tvých předmětů nevypisuje žádné termíny.</p>
        )}
      </section>

      {confirm && (
        <ConfirmDialog
          key={`${confirm.term.id}:${confirm.action}`}
          uid={props.uid}
          req={confirm}
          arm={confirm.action === 'arm' ? arm(confirm.term) : undefined}
          onClose={() => setConfirm(undefined)}
          // The button that opened the dialog is gone when the term moved (Přihlásit became Odhlásit).
          refocus={() => focusId(domId('ex-g', confirm.groupKey))}
        />
      )}
    </div>
  );
}

/** One registered term in the strip, all cards one height; it opens its details below the strip. */
function MyCard(props: { t: Term; now: Date; detail: TermDetail | null | undefined; selected: boolean; onSelect: () => void }) {
  const { t, now } = props;
  const start = toDate(t.start);
  const past = start < now;
  const unreg = t.unregTo ? toDate(t.unregTo) : undefined;
  const unregSoon = !past && unreg ? soonLabel(unreg, now) : undefined;
  const meta = [kindText(t.kind), t.room, durationText(props.detail)].filter(Boolean).join(' · ');
  const cls = ['ex-card', props.selected && 'is-selected', past && 'is-past', isImminent(start, now) && 'is-soon', unregSoon && 'is-unreg-soon'].filter(Boolean).join(' ');
  return (
    <li class="ex-card-li">
      <button id={domId('ex-card', t.id)} class={cls} aria-expanded={props.selected} aria-controls={props.selected ? 'ex-detail' : undefined} onClick={props.onSelect}>
        <span class="ex-card-top">
          <span class="ex-card-when">
            {dayLabel(start)} <b>{hm(start)}</b>
          </span>
          <span class="ex-until">{unregSoon ? `odhlásit ${unregSoon}` : untilLabel(start, now)}</span>
        </span>
        <span class="ex-card-subj" title={t.subject}>
          {t.subject}
        </span>
        <span class="ex-card-meta" title={meta}>
          {meta}
        </span>
      </button>
    </li>
  );
}

function MyDetail(props: { uid: string; t: Term; list: TermList; now: Date; detail: TermDetail | null | undefined; onClose: () => void; onUnregister: () => void }) {
  const { t, now, detail } = props;
  const start = toDate(t.start);
  const past = start < now;
  const end = detail?.durationMin ? toDate(addMinutes(t.start, detail.durationMin)) : undefined;
  const duration = durationText(detail);
  const unreg = t.unregTo ? toDate(t.unregTo) : undefined;
  const canLeave = !past && (!unreg || unreg > now);
  const oneClick = canLeave && oneClickAction(t) === 'unregister';
  return (
    <div class="ex-detail" id="ex-detail" role="region" aria-labelledby="ex-detail-h">
      <div class="ex-detail-head">
        <h3 id="ex-detail-h">
          {t.subject} {kindLabel(t) && <span class="ex-detail-kind">· {kindLabel(t)}</span>}
        </h3>
        <button class="btn btn-icon btn-sm btn-ghost" onClick={props.onClose} aria-label="Zavřít podrobnosti" title="Zavřít">
          {Icon.close}
        </button>
      </div>
      <dl class="ex-facts">
        <div>
          <dt>Kdy</dt>
          <dd>
            {dayLabel(start)} {hm(start)}
            {end && `–${hm(end)}`} <span class="ex-muted">({untilLabel(start, now)})</span>
          </dd>
        </div>
        {duration && (
          <div>
            <dt>Délka</dt>
            <dd>{duration}</dd>
          </div>
        )}
        <div>
          <dt>Kde</dt>
          <dd>
            <RoomLink t={t} />
            {t.roomId && (
              <a class="btn btn-sm ex-nav" href={`#mapa:${navParam(t.roomId)}`}>
                <NavIcon /> Dovést do {t.room}
              </a>
            )}
          </dd>
        </div>
        <div>
          <dt>Vypsal</dt>
          <dd>{detail?.teacher ?? t.teacher}</dd>
        </div>
        {t.capacity !== undefined && (
          <div>
            <dt>Přihlášeno</dt>
            <dd>
              {t.taken} z {t.capacity}
            </dd>
          </div>
        )}
        {t.attempts.length > 0 && (
          <div>
            <dt>Pokus</dt>
            <dd class="ex-dd-atts">
              <Attempts attempts={t.attempts} />
              {t.attempts.join(', ')}
            </dd>
          </div>
        )}
      </dl>
      {detail?.note && <p class="ex-note">{detail.note}</p>}
      <PeopleList key={t.id} title="Kdo jde se mnou" count={othersOn(t)} load={(page, signal) => fetchPeoplePage(termPeopleUrl(props.list, t.id), page, signal)} />
      <div class="ex-detail-foot">
        <span>
          {past ? (
            'Termín proběhl'
          ) : unreg ? (
            unreg > now ? (
              <>
                Odhlásit do {momentLabel(unreg, now)}
                {soonLabel(unreg, now) && <strong class="ex-warn-text"> · končí {soonLabel(unreg, now)}</strong>}
              </>
            ) : (
              <span class="ex-muted">Odhlášení skončilo {momentLabel(unreg, now)}</span>
            )
          ) : (
            <span class="ex-muted">{t.hasApp ? 'IS neuvádí, dokdy se odhlásit' : 'Z tohoto termínu se odhlásit nejde'}</span>
          )}
        </span>
        <span class="ex-detail-acts">
          <ExternalLink class="ex-link" href={termInfoUrl(props.list, t.id)}>
            Detail v IS
          </ExternalLink>
          {t.subjectId && <MatrosLink uid={props.uid} id={t.subjectId} t={t} />}
          {oneClick ? (
            <button class="btn btn-sm" onClick={props.onUnregister}>
              Odhlásit
            </button>
          ) : (
            canLeave &&
            t.hasApp && (
              <ExternalLink class="btn btn-sm" href={appUrl(props.list, t.id)} label={`Odhlásit se v IS: ${termTitle(t)}`}>
                Odhlásit v IS
              </ExternalLink>
            )
          )}
        </span>
      </div>
    </div>
  );
}

/** The subject's page on Matroš, or PEF's materials section when Matroš has no match (src/lib/matros.ts). */
function MatrosLink({ uid, id, t }: { uid: string; id: string; t: Term }) {
  const link = useMatrosLink(uid, id, t.code, t.subject);
  return link ? (
    <a class="ex-link" href={link.href} target="_blank" rel="noopener noreferrer" title={link.title}>
      {link.exact ? 'Materiály (Matroš)' : 'Materiály PEF (Matroš)'}
      {Icon.external}
    </a>
  ) : null;
}

function Chip({ e, state, now }: { e: SubjectEntry; state: TermState; now: Date }) {
  const d = toDate(e.t.start);
  return (
    <span class={`ex-chip is-${state}${d < now ? ' is-past' : ''}`}>
      {state === 'registered' && Icon.check}
      {state === 'held' && Icon.swap}
      {d.getDate()}. {d.getMonth() + 1}. {hm(d)}
      <span class="ex-sr">, {STATE[state]};</span>
    </span>
  );
}

function GroupRow(props: {
  uid: string;
  g: ExamGroup;
  list: TermList;
  now: Date;
  reasons: Record<string, string[] | null> | undefined;
  details: Record<string, TermDetail | null> | undefined;
  status: ExtrasStatus;
  /** The group's armed term ("Přihlásit automaticky"), if any: one per subject and kind. */
  armed: ArmedTerm | undefined;
  open: boolean;
  onToggle: () => void;
  onAct: (t: Term, action: Action) => void;
}) {
  const { g, now } = props;
  const id = domId('ex-g', g.key);
  const holds = holdsTerm(g);
  const swappable = !!swapSource(g, now);
  const need = needsTerm(g, now);
  const soonest = firstSoon(g, now);
  const chips = chipRows(g, now);
  return (
    <li class={`ex-g${props.open ? ' is-open' : ''}`}>
      <button id={id} class="ex-g-toggle" aria-expanded={props.open} aria-controls={props.open ? `${id}-terms` : undefined} onClick={props.onToggle}>
        {Icon.chevron}
        <span class="ex-g-title">
          <span class="ex-g-subj">{g.subject}</span>
          <span class="ex-g-kind">
            {kindLabel(g)}
            <PassBadge uid={props.uid} g={g} />
            {props.armed ? (
              <span class="ex-pill ex-pill-auto">přihlásím automaticky</span>
            ) : (
              need && <span class="ex-pill">{soonest ? `nemáš zapsáno · končí ${soonest}` : 'nemáš zapsáno'}</span>
            )}
          </span>
        </span>
        {!props.open && (
          <span class="ex-chips">
            <span class="ex-sr">Termíny: </span>
            {chips.groups.map((cg) => (
              <span key={cg.label ?? ''} class="ex-chip-group">
                {cg.label && <span class="ex-chip-label">{cg.label}</span>}
                {cg.chips.map((e) => (
                  <Chip key={`${e.section}-${e.t.id}`} e={e} state={termState(e, now, holds)} now={now} />
                ))}
              </span>
            ))}
            {chips.more > 0 && <span class="ex-chip is-more">+{chips.more} {plural(chips.more, 'další', 'další', 'dalších')}</span>}
          </span>
        )}
      </button>
      {props.open && (
        <div class="ex-g-body" id={`${id}-terms`}>
          {holds && <HeldLine g={g} now={now} soonest={soonest} />}
          <ul class="ex-lines">
            {g.entries.map((e) => (
              <TermLine
                key={`${e.section}-${e.t.id}`}
                uid={props.uid}
                e={e}
                state={termState(e, now, holds)}
                holds={holds}
                swappable={swappable}
                mixedForms={!g.form && g.entries.some((x) => x.t.form)}
                list={props.list}
                now={now}
                reason={props.reasons?.[e.t.id]}
                detail={props.details?.[e.t.id]}
                status={props.status}
                armed={props.armed?.termId === e.t.id ? props.armed : undefined}
                groupArmed={!!props.armed}
                // One armed term per subject and kind, as IS allows one registered term per kind.
                armable={!props.armed && !isDemo() && canArm(e, g, now, props.reasons?.[e.t.id])}
                onAct={props.onAct}
              />
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

/**
 * Last year's pass rate of the kind of term the row is for (exam or credit), when IS has one. It is an extra
 * on a row about dates: while it loads, or when it failed, the row just goes without it; the subject's
 * page says why.
 */
function PassBadge({ uid, g }: { uid: string; g: ExamGroup }) {
  const id = g.entries[0]?.t.subjectId;
  return id ? <PassBadgeOf uid={uid} id={id} g={g} /> : null;
}

function PassBadgeOf({ uid, id, g }: { uid: string; id: string; g: ExamGroup }) {
  // One load per subject on the first open: background, so the badges never hold up the term list itself.
  const r = useQuery(passRateQuery(uid, id, g.code), { background: true }).data;
  const s = r?.kind === 'ok' ? r.rates.find((x) => endsWith(g.kind, x)) : undefined;
  if (!s || r?.kind !== 'ok') return null;
  return (
    <span class="ex-rate" title={`${r.period}: ${s.passed} z ${s.students} studentů`}>
      úspěšnost {percent(s.passed, s.students)} %
    </span>
  );
}

/** 'za 4 h' when registration for a free term of the row ends within 24 hours. */
function firstSoon(g: ExamGroup, now: Date): string | undefined {
  const ends = g.entries.filter((e) => e.section === 'available' && isOpenNow(e.t, now) && e.t.regTo).map((e) => toDate(e.t.regTo!));
  const first = ends.sort((a, b) => a.getTime() - b.getTime())[0];
  return first && soonLabel(first, now);
}

/** Said once for a kind the student already holds, instead of on every term. */
function HeldLine({ g, now, soonest }: { g: ExamGroup; now: Date; soonest: string | undefined }) {
  const line = heldLine(g, now);
  return (
    <p class="ex-held">
      {line.text}
      {line.link && g.entries.some((e) => e.section === 'available' && isOpenNow(e.t, now)) && (
        <>
          {' · '}
          <ExternalLink class="ex-link" href={TERMS_PAGE}>
            {line.link}
          </ExternalLink>
        </>
      )}
      {soonest && <span class="ex-warn-text"> · přihlašování končí {soonest}</span>}
      {line.retake && (
        <>
          <br />
          {line.retake}
        </>
      )}
    </p>
  );
}

/** Free seats as one signal: 'zapsáno', '12 volných', 'poslední 2', 'plno'. */
function Seats({ e, state }: { e: SubjectEntry; state: TermState }) {
  const t = e.t;
  if (state === 'closed') return <span class="ex-seats" />;
  if (state === 'registered')
    return (
      <span class="ex-seats is-mine">
        {Icon.check}
        Zapsáno
      </span>
    );
  if (t.capacity === undefined) return <span class="ex-seats ex-muted">bez limitu</span>;
  const free = Math.max(0, t.capacity - (t.taken ?? 0));
  const title = `Přihlášeno ${t.taken} z ${t.capacity}`;
  if (free === 0)
    return (
      <span class="ex-seats is-full" title={title}>
        Plno
      </span>
    );
  if (free <= 3 && e.section === 'available')
    return (
      <span class="ex-seats is-few" title={title}>
        {free === 1 ? 'Poslední místo' : `Poslední ${free}`}
      </span>
    );
  return (
    <span class="ex-seats" title={title}>
      {free} {plural(free, 'volné', 'volná', 'volných')}
    </span>
  );
}

function TermLine(props: {
  uid: string;
  e: SubjectEntry;
  state: TermState;
  holds: boolean;
  /** The row's held term can be swapped for a free one from IS+ (swapSource). */
  swappable: boolean;
  mixedForms: boolean;
  list: TermList;
  now: Date;
  reason: string[] | null | undefined;
  /** The extras' detail of a registered term; the line reads any other term's detail itself. */
  detail: TermDetail | null | undefined;
  status: ExtrasStatus;
  armed: ArmedTerm | undefined;
  /** A term of the row is armed: no one-click register for the others meanwhile, which could race the automatic one. */
  groupArmed: boolean;
  armable: boolean;
  onAct: (t: Term, action: Action) => void;
}) {
  const { e, now, list, state } = props;
  const { t, section } = e;
  const start = toDate(t.start);
  const past = start < now;
  const one = oneClickAction(t);
  const unreg = t.unregTo ? toDate(t.unregTo) : undefined;
  const canLeave = section === 'registered' && !past && (!unreg || unreg > now);
  const canJoin = section === 'available' && !past && isOpenNow(t, now);
  const what = `${termTitle(t)}, ${dayLabel(start)} ${hm(start)}`;

  let action: ComponentChildren;
  if (props.armed)
    action = props.armed.state === 'armed' && (
      <button class="btn btn-sm btn-ghost" onClick={() => disarm(props.uid, t.id)} aria-label={`Zrušit automatické přihlášení: ${what}`}>
        Zrušit
      </button>
    );
  else if (props.armable)
    action = (
      <button class="btn btn-sm" onClick={() => props.onAct(t, 'arm')} aria-label={`Přihlásit automaticky, až se otevře přihlašování: ${what}`}>
        Přihlásit automaticky
      </button>
    );
  else if (canLeave && one === 'unregister')
    action = (
      <button class="btn btn-sm" onClick={() => props.onAct(t, 'unregister')} aria-label={`Odhlásit se: ${what}`}>
        Odhlásit
      </button>
    );
  // IS also offers its one-click link while you hold another term of the row; what it then does with the
  // held term is unknown, so that case (a swap) goes through IS's own swap form below.
  else if (canJoin && one === 'register' && !props.holds && !props.groupArmed)
    action = (
      <button class={`btn btn-sm${closesSoon(t, now) ? ' btn-primary' : ''}`} onClick={() => props.onAct(t, 'register')} aria-label={`Přihlásit se: ${what}`}>
        Přihlásit
      </button>
    );
  else if (canJoin && props.swappable && t.hasApp && !props.groupArmed)
    action = (
      <button class="btn btn-sm" onClick={() => props.onAct(t, 'swap')} aria-label={`Přehlásit se: ${what}`}>
        Přehlásit
      </button>
    );
  // Any other swap stays in IS: its registration page for this term says which held term it replaces, and
  // the student confirms there.
  else if (canJoin && props.holds)
    action = (
      <ExternalLink class="btn btn-sm btn-ghost" href={t.hasApp ? appUrl(list, t.id) : termInfoUrl(list, t.id)} label={`Přehlásit se v IS: ${what}`}>
        Přehlásit
      </ExternalLink>
    );
  else if (!past && !(props.holds && section !== 'registered'))
    action = (
      <ExternalLink class="btn btn-sm btn-ghost" href={(canJoin || canLeave) && t.hasApp ? appUrl(list, t.id) : termInfoUrl(list, t.id)} label={`Otevřít v IS: ${what}`}>
        V IS
      </ExternalLink>
    );

  const cls = ['ex-line', `is-${state}`, past && 'is-past', props.armed && 'is-armed'].filter(Boolean).join(' ');
  return (
    <li class={cls}>
      <span class="ex-line-att">
        <Attempts attempts={t.attempts} />
      </span>
      <span class="ex-line-when">
        <b>{dayLabel(start)}</b> {hm(start)}
        {section === 'registered' ? <Duration detail={props.detail} /> : !past && <FetchedDuration uid={props.uid} list={list} id={t.id} />}
      </span>
      <span class="ex-line-where">
        <RoomLink t={t} />
        {props.mixedForms && t.form && <span class="ex-muted"> · {t.form}</span>}
      </span>
      <Seats e={e} state={state} />
      <span class="ex-line-act">{action}</span>
      {props.armed ? <ArmedNote armed={props.armed} /> : <LineNote {...props} past={past} canJoin={canJoin} unreg={unreg} />}
    </li>
  );
}

/** '90 min', when IS states how long the term lasts; nothing while its detail loads, failed or IS does not say. */
const durationText = (d: TermDetail | null | undefined) => (d?.durationMin ? `${d.durationMin} min` : undefined);

function Duration({ detail }: { detail: TermDetail | null | undefined }) {
  const text = durationText(detail);
  return text ? <span class="ex-dur"> · {text}</span> : null;
}

/** A free or closed term's duration: its detail is read in the background once its row is open. */
function FetchedDuration({ uid, list, id }: { uid: string; list: TermList; id: string }) {
  return <Duration detail={useQuery(termDetailQuery(uid, list, id), { background: true }).data} />;
}

/** An armed term's line: the live countdown to the opening, then what the dashboard is doing. */
function ArmedNote({ armed }: { armed: ArmedTerm }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // The client clock, as the scheduler uses (src/lib/autoreg-scheduler.ts).
  const left = openingOf(armed) - now;
  const text =
    armed.state === 'firing' ? 'Přihlašuji…' : left > 0 ? `Přihlásím automaticky · otevírá se ${countdownLabel(left)}` : 'Přihlásím automaticky · čekám, až IS termín otevře';
  return <span class="ex-line-note ex-armed-note">{text}</span>;
}

/** The one quiet line under a term: why it is closed, when registration opens or ends, or until when to leave. */
function LineNote(props: {
  e: SubjectEntry;
  holds: boolean;
  now: Date;
  reason: string[] | null | undefined;
  status: ExtrasStatus;
  past: boolean;
  canJoin: boolean;
  unreg: Date | undefined;
}) {
  const { e, now } = props;
  const t = e.t;
  let text: string | undefined;
  let warn = false;
  if (props.past) text = e.section === 'registered' ? 'proběhl' : undefined;
  else if (e.section === 'registered') {
    if (props.unreg) {
      const soon = props.unreg > now && soonLabel(props.unreg, now);
      warn = !!soon;
      text = props.unreg > now ? `odhlásit do ${momentLabel(props.unreg, now)}${soon ? `, končí ${soon}` : ''}` : 'odhlášení skončilo';
    } else if (!t.hasApp) text = 'odhlásit se nejde';
  } else if (props.canJoin) {
    // A held kind says the swap and the deadline once, above the terms.
    const soon = !props.holds && t.regTo ? soonLabel(toDate(t.regTo), now) : undefined;
    warn = !!soon;
    text = soon && `přihlašování končí ${soon}`;
  } else if (t.hasReason) {
    if (props.reason)
      text = reasonItems(props.reason)
        // A term only for retakes says which, and when it opens to the student.
        .map((r) => (r.label === OTHER_ATTEMPT && t.attempts.length && !t.attempts.includes('řádný') ? `jen pro ${t.attempts.join(', ')}, po výsledku řádného` : r.label))
        // "Plno" is the seats column, the other held term the line above the terms.
        .filter((l) => !(l === 'Plno' && isFull(t)) && !(props.holds && l.startsWith('Máš jiný termín')))
        .join(' · ');
    else text = props.reason === undefined && props.status === 'pending' ? 'načítám důvod z IS…' : 'důvod se nepodařilo načíst, je v IS';
  } else {
    const win = registrationWindow(t.regFrom, t.regTo, now);
    if (win.state === 'notYet') text = `přihlašování začne ${momentLabel(win.at!, now)}`;
    else if (win.state === 'closed') text = 'přihlašování skončilo';
    else if (t.suitable === false) text = 'IS ho pro tebe označuje jako nevhodný';
  }
  if (!text) return null;
  return (
    <span class={`ex-line-note${warn ? ' ex-warn-text' : ''}`} title={props.reason?.join(' ')}>
      {text.charAt(0).toUpperCase() + text.slice(1)}
    </span>
  );
}
