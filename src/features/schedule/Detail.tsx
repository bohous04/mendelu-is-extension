// Side panel (bottom sheet on mobile) for one lesson or exam term.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { ViewProps } from '../registry';
import { FolderFiles } from '../../app/Files';
import { useNotebook } from '../../lib/notebook';
import { eventKey, type CalEvent, type Lesson } from './model';
import { isPast, kindLabel, personHref, syllabusHref, termInfoHref, timeLabel } from './labels';
import { dayMonth, durationLabel, fromKey, hm, weekday, weekdayShort } from './time';
import { NavIcon } from '../../app/icons';
import { CloseIcon, ExternalIcon } from './icons';
import { navParam } from '../map/nav/param';
import type { Now } from '.';
import { useScrollLock } from '../../app/scroll-lock';
import { useSheetDrag } from '../../app/sheet-drag';
import { PeopleList } from '../../app/PeopleList';
import { useQuery } from '../../lib/cache';
import { classmatesQuery, groupForLesson } from '../../lib/classmates';
import { fetchPeoplePage } from '../../lib/people';

type Props = {
  uid: string;
  event: CalEvent;
  events: CalEvent[];
  now: Now;
  onClose: () => void;
  onOpen: (e: CalEvent) => void;
  navigate: ViewProps['navigate'];
};

export function Detail({ uid, event: e, events, now, onClose, onOpen, navigate }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  useSheetDrag(sheetRef, onClose, backdropRef);
  useScrollLock();
  useEffect(() => {
    const before = (document.getElementById('isplus-root')?.shadowRoot?.activeElement as HTMLElement | null) ?? null;
    closeRef.current?.focus();
    const onKey = (k: KeyboardEvent) => k.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, []);

  const subjectId = e.subjectId;
  const later = events
    .filter((o) => o !== e && subjectId && o.subjectId === subjectId && !isPast(o, now.today, now.min))
    .sort((a, b) => (a.date === b.date ? a.start - b.start : a.date < b.date ? -1 : 1));
  const lessons = later.filter((o) => o.kind !== 'exam').slice(0, 4);
  const terms = later.filter((o) => o.kind === 'exam');

  return (
    <div class="dt-wrap">
      <div ref={backdropRef} class="dt-backdrop" onClick={onClose} />
      <div ref={sheetRef} class="dt" role="dialog" aria-modal="true" aria-labelledby="dt-title">
        <div class="sheet-handle" aria-hidden="true" />
        <header class="dt-head">
          <span class={`chip kind--${e.kind}`}>{kindLabel(e)}</span>
          <span class="dt-date">
            {weekday(e.date)} {dayMonth(e.date)}
          </span>
          <button ref={closeRef} class="btn btn-icon btn-ghost dt-close" onClick={onClose} aria-label="Zavřít (Esc)" title="Zavřít (Esc)">
            <CloseIcon />
          </button>
        </header>
        <h2 id="dt-title" class="dt-title">
          {e.name}
        </h2>
        {e.code && <p class="dt-code">{e.code}</p>}

        {e.kind !== 'exam' && (
          // Narrow screens: the facts on one line, so the files start above the fold.
          <p class="dt-line">
            {timeLabel(e)}
            {(e.roomId || e.room) && ' · '}
            {e.roomId ? <MapLink roomId={e.roomId} navigate={navigate}>{e.room}</MapLink> : e.room}
            {e.teachers.map((t) => (
              <span key={t.id ?? t.name}>
                {' · '}
                {t.id ? <IsLink href={personHref(t.id)}>{t.short ?? t.name}</IsLink> : (t.short ?? t.name)}
              </span>
            ))}
          </p>
        )}
        <dl class={`dt-facts${e.kind === 'exam' ? '' : ' dt-facts--lesson'}`}>
          {e.kind === 'exam' ? (
            <>
              <dt>Začátek</dt>
              <dd>
                {hm(e.start)} <span class="dt-note">IS konec termínu neuvádí</span>
              </dd>
              <dt>Místo</dt>
              <dd>{e.roomId ? <MapLink roomId={e.roomId} navigate={navigate}>{e.room}</MapLink> : e.room || '—'}</dd>
              <dt>Druh</dt>
              <dd>
                {e.type}
                {e.form && ` (${e.form})`}
              </dd>
              {e.occupancy && (
                <>
                  <dt>Přihlášeno</dt>
                  <dd>{e.occupancy}</dd>
                </>
              )}
              {e.deregisterBy && (
                <>
                  <dt>Odhlásit se lze do</dt>
                  <dd>
                    {dayMonth(e.deregisterBy.slice(0, 10))} {e.deregisterBy.slice(11)}
                  </dd>
                </>
              )}
              {e.teacher && (
                <>
                  <dt>Vypsal</dt>
                  <dd>{e.teacher.id ? <IsLink href={personHref(e.teacher.id)}>{e.teacher.name}</IsLink> : e.teacher.name}</dd>
                </>
              )}
            </>
          ) : (
            <>
              <dt>Čas</dt>
              <dd>
                {timeLabel(e)} <span class="dt-note">{durationLabel(e.end - e.start)}</span>
              </dd>
              <dt>Místnost</dt>
              <dd>
                {e.roomId ? <MapLink roomId={e.roomId} navigate={navigate}>{e.room}</MapLink> : e.room || '—'}
                {e.campus && <span class="dt-note">{e.campus}</span>}
              </dd>
              <dt>{e.teachers.length > 1 ? 'Vyučují' : 'Vyučuje'}</dt>
              <dd class="dt-people">
                {e.teachers.length
                  ? e.teachers.map((t) => <span key={t.id ?? t.name}>{t.id ? <IsLink href={personHref(t.id)}>{t.name}</IsLink> : t.name}</span>)
                  : '—'}
              </dd>
            </>
          )}
        </dl>

        <div class="dt-actions">
          {subjectId && (
            <button class="btn btn-primary" onClick={() => navigate('predmety', subjectId)}>
              Detail předmětu
            </button>
          )}
          {e.roomId && (
            <a
              class="btn"
              href={`#mapa:${navParam(e.roomId)}`}
              onClick={(ev) => {
                ev.preventDefault();
                navigate('mapa', navParam(e.roomId!));
              }}
            >
              <NavIcon /> Dovést do {e.room}
            </a>
          )}
          {subjectId && (
            <a class="btn" href={syllabusHref(subjectId)} target="_blank" rel="noopener">
              Sylabus <ExternalIcon />
            </a>
          )}
          {e.kind === 'exam' && e.termId && (
            <a class="btn" href={termInfoHref(e.termId)} target="_blank" rel="noopener">
              Termín v IS <ExternalIcon />
            </a>
          )}
        </div>

        {subjectId && <Materials uid={uid} subjectId={subjectId} code={e.code} />}

        {e.kind === 'exam' ? e.peopleHref && <TermClassmates href={e.peopleHref} others={e.others} /> : <LessonClassmates uid={uid} lesson={e} />}

        {(lessons.length > 0 || terms.length > 0) && (
          <section class="dt-sec">
            <h3>Co tě v předmětu čeká</h3>
            <ul class="dt-list">
              {[...terms.slice(0, 3), ...lessons]
                .sort((a, b) => (a.date === b.date ? a.start - b.start : a.date < b.date ? -1 : 1))
                .map((o) => (
                  <li key={eventKey(o)}>
                    <button class="dt-row" onClick={() => onOpen(o)}>
                      <span class="dt-row-date">
                        {weekdayShort(o.date)} {fromKey(o.date).getDate()}. {fromKey(o.date).getMonth() + 1}.
                      </span>
                      <span class="dt-row-time">{timeLabel(o)}</span>
                      <span class={`dt-row-kind kind--${o.kind}`}>{kindLabel(o)}</span>
                      <span class="dt-row-room">{o.room}</span>
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        )}

      </div>
    </div>
  );
}

function IsLink({ href, children }: { href: string; children: ComponentChildren }) {
  return (
    <a href={href} target="_blank" rel="noopener" class="dt-link">
      {children}
    </a>
  );
}

/** The room on the campus map (#mapa:<roomId>); the map's room card links on to the room in IS. */
function MapLink({ roomId, navigate, children }: { roomId: string; navigate: ViewProps['navigate']; children: ComponentChildren }) {
  return (
    <a
      href={`#mapa:${roomId}`}
      class="dt-link"
      title="Ukázat na mapě"
      onClick={(ev) => {
        ev.preventDefault();
        navigate('mapa', roomId);
      }}
    >
      {children}
    </a>
  );
}

function Materials({ uid, subjectId, code }: { uid: string; subjectId: string; code: string }) {
  const notebook = useNotebook(uid);
  const folderHref = notebook.data?.find((s) => s.id === subjectId)?.folderHref;
  return (
    <section class="dt-sec">
      {folderHref ? (
        <FolderFiles key={folderHref} uid={uid} href={folderHref} heading="h3" code={code} />
      ) : (
        <>
          <h3>Soubory</h3>
          {notebook.data ? (
            <p class="dt-muted">Předmět nemá v IS složku se soubory.</p>
          ) : notebook.error ? (
            <p class="dt-muted">Seznam souborů se nepodařilo načíst.</p>
          ) : (
            <SkeletonRows />
          )}
        </>
      )}
    </section>
  );
}

/**
 * Spolužáci of this lesson or term, collapsed like in the subject detail: the people on the exam term; for a
 * seminar the student's own group (matched by day, time and room) and the whole subject; for a lecture the
 * whole subject. Names load only when a list is opened; a lesson reads the student's own list links
 * (spoluzaci.pl, cached for a day) to know which lists exist.
 * Each list is keyed by its URL: "Co tě v předmětu čeká" swaps the event in place, and an unkeyed list would keep
 * the previous event's people (and finish a pending load into the new one).
 */
export function TermClassmates({ href, others }: { href: string; others?: number }) {
  return (
    <section class="dt-sec">
      <h3>Spolužáci</h3>
      <PeopleList key={href} title="Kdo jde na tento termín" count={others} load={(page, signal) => fetchPeoplePage(href, page, signal)} />
    </section>
  );
}

function LessonClassmates({ uid, lesson }: { uid: string; lesson: Lesson }) {
  const q = useQuery(classmatesQuery(uid));
  const links = q.data?.[lesson.subjectId];
  // IS has no list for this subject: nothing to offer, as in the subject detail's empty state.
  if (q.data && !links) return null;
  const group = links && lesson.kind === 'seminar' ? groupForLesson(links.groups, lesson) : undefined;
  return (
    <section class="dt-sec">
      <h3>Spolužáci</h3>
      {!links ? (
        q.error ? (
          <p class="fl-err">Seznamy spolužáků se nepodařilo načíst ({q.error.message}).</p>
        ) : (
          // One row of the final height, so the section does not push "Co tě v předmětu čeká" down when it loads.
          <div class="dt-skel" aria-busy="true">
            <div class="sk" />
          </div>
        )
      ) : (
        <>
          {group && <PeopleList key={group.href} title="Moje cvičení" load={(page, signal) => fetchPeoplePage(group.href, page, signal)} />}
          <PeopleList key={links.all} title="Celý předmět (přednášky)" load={(page, signal) => fetchPeoplePage(links.all, page, signal)} />
        </>
      )}
    </section>
  );
}

function SkeletonRows() {
  return (
    <div class="dt-skel" aria-busy="true">
      <div class="sk" />
      <div class="sk" />
      <div class="sk" />
    </div>
  );
}
