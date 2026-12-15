// Home view (#rozvrh): the student's real week from IS (dated occurrences) with registered exam terms.
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { ViewProps } from '../registry';
import { useCached } from '../../lib/cache';
import { SessionExpiredError } from '../../lib/is';
import { fetchExams, fetchLessons, fetchTeachingWeeks, resolveUid } from './data';
import { eventKey, type CalEvent, type Lesson } from './model';
import { academicYear, addDays, czechHoliday, dateKey, isoWeek, isValidKey, mondayOf, weekRangeLabel, type DateKey } from './time';
import { WeekGrid } from './WeekGrid';
import { Agenda } from './Agenda';
import { Detail } from './Detail';
import { NextUp } from './NextUp';
import { ChevronLeft, ChevronRight, RefreshIcon } from './icons';
import { isPast } from './labels';
import css from './schedule.css';

const MIN = 60_000;
const HOUR = 60 * MIN;

export type Now = { today: DateKey; min: number };

function useNow(): Now {
  const read = (): Now => {
    const d = new Date();
    return { today: dateKey(d), min: d.getHours() * 60 + d.getMinutes() };
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const t = setInterval(() => setNow(read()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function useMedia(query: string): boolean {
  const [match, setMatch] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const on = () => setMatch(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

export function ScheduleView(props: ViewProps) {
  const [uid, setUid] = useState<string>();
  const [uidError, setUidError] = useState<Error>();
  useEffect(() => {
    resolveUid(setUid).catch((e) => setUidError(e instanceof Error ? e : new Error(String(e))));
  }, []);
  return (
    <section class="sch">
      <style>{css}</style>
      {uid ? <Schedule key={uid} uid={uid} {...props} /> : uidError ? <Failure error={uidError} /> : <Skeleton />}
    </section>
  );
}

function Schedule({ uid, param, navigate }: ViewProps & { uid: string }) {
  const now = useNow();
  const mobile = useMedia('(max-width: 760px)');
  const thisMonday = mondayOf(now.today);
  const monday = isValidKey(param) ? mondayOf(param) : thisMonday;
  const year = academicYear(now.today);

  const [quick, setQuick] = useState<Lesson[]>();
  const yearKey = `rozvrh:v1:${uid}:${year.from}`;
  const lessons = useCached(
    yearKey,
    async (signal) => {
      if (!(await chrome.storage.local.get(yearKey))[yearKey]) {
        // Cold start: the current week alone answers in ~0.5 s, the whole year in ~1.5 s.
        // Its failure is not reported separately: the full fetch below fails the same way and shows it.
        fetchLessons(uid, thisMonday, addDays(thisMonday, 6), signal).then(setQuick, () => undefined);
      }
      return fetchLessons(uid, year.from, year.to, signal);
    },
    6 * HOUR,
  );
  const exams = useCached(`rozvrh:v1:${uid}:zkousky`, fetchExams, 20 * MIN);

  const all: Lesson[] | undefined = lessons.data ?? quick;
  const covers = (day: DateKey) =>
    lessons.data ? day >= year.from && day <= year.to : quick ? day >= thisMonday && day <= addDays(thisMonday, 6) : false;

  const events = useMemo<CalEvent[]>(() => [...(all ?? []), ...(exams.data ?? [])], [all, exams.data]);
  const weekEnd = addDays(monday, 6);
  const weekEvents = useMemo(() => events.filter((e) => e.date >= monday && e.date <= weekEnd), [events, monday, weekEnd]);
  const days = useMemo(() => {
    const list = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday, i));
    return list.filter((d, i) => i < 5 || weekEvents.some((e) => e.date === d));
  }, [monday, weekEvents]);

  const [selected, setSelected] = useState<string>();
  const selectedEvent = selected ? events.find((e) => eventKey(e) === selected) : undefined;

  // Mobile shows one day: today while something is still ahead, otherwise the next day with lessons.
  const [pickedDay, setDay] = useState<DateKey>();
  const defaultDay = useMemo(() => {
    const busy = (d: DateKey) => weekEvents.some((e) => e.date === d);
    if (days.includes(now.today)) {
      if (weekEvents.some((e) => e.date === now.today && !isPast(e, now.today, now.min))) return now.today;
      return days.find((d) => d > now.today && busy(d)) ?? now.today;
    }
    return days.find(busy) ?? days[0];
  }, [days, weekEvents, now.today]);
  const day = pickedDay && days.includes(pickedDay) ? pickedDay : defaultDay;

  const goWeek = (key: DateKey) => navigate('rozvrh', key === thisMonday ? undefined : key);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (selected || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.composedPath()[0] as HTMLElement | undefined;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.key === 'ArrowLeft') goWeek(addDays(monday, -7));
      if (e.key === 'ArrowRight') goWeek(addDays(monday, 7));
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const ready = !!all;
  useEffect(() => {
    // Light-DOM marker for load-time measurement: set once real schedule data is on screen.
    if (ready) document.getElementById('isplus-root')?.setAttribute('data-isplus-ready', 'schedule');
  }, [ready]);

  // The teaching-weeks page needs the study and period ids, which every lesson carries.
  const context = useMemo(() => {
    const until = (all ?? []).filter((l) => l.date <= weekEnd && l.studyId && l.periodId);
    return until.length ? until.reduce((a, b) => (b.date > a.date ? b : a)) : all?.find((l) => l.studyId && l.periodId);
  }, [all, weekEnd]);

  const loaded = covers(monday);
  const nextWithEvents = useMemo(() => {
    if (!loaded || weekEvents.length) return undefined;
    const later = events.filter((e) => e.date > weekEnd).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
    return later ? mondayOf(later.date) : undefined;
  }, [loaded, weekEvents, events, weekEnd]);

  if (!all && lessons.error) return <Failure error={lessons.error} retry={lessons.refresh} />;

  return (
    <>
      <header class="sch-head">
        <div class="sch-title">
          <h1>{weekRangeLabel(monday, addDays(monday, days.length > 5 ? 6 : 4))}</h1>
          <p class="sch-week">
            {context?.studyId && context.periodId && <TeachingWeek uid={uid} studyId={context.studyId} periodId={context.periodId} monday={monday} />}
            <span>{isoWeek(monday) % 2 ? 'lichý' : 'sudý'} týden</span>
          </p>
        </div>
        <div class="sch-tools">
          <div class="sch-nav" role="group" aria-label="Týden">
            <button class="btn btn-icon" onClick={() => goWeek(addDays(monday, -7))} aria-label="Předchozí týden" title="Předchozí týden (←)">
              <ChevronLeft />
            </button>
            <button class="btn" onClick={() => goWeek(thisMonday)} disabled={monday === thisMonday}>
              Dnes
            </button>
            <button class="btn btn-icon" onClick={() => goWeek(addDays(monday, 7))} aria-label="Další týden" title="Další týden (→)">
              <ChevronRight />
            </button>
          </div>
          <Freshness
            fetchedAt={lessons.fetchedAt}
            loading={lessons.loading || exams.loading}
            onRefresh={() => {
              lessons.refresh();
              exams.refresh();
            }}
          />
        </div>
        {monday === thisMonday && all && <NextUp events={events} now={now} onOpen={(e) => setSelected(eventKey(e))} />}
      </header>

      <Notices lessonsError={all ? lessons.error : undefined} examsError={exams.error} />

      {!loaded ? (
        all ? (
          <p class="sch-empty">Rozvrh pro tento týden se ještě načítá…</p>
        ) : (
          <Skeleton inline />
        )
      ) : !weekEvents.length ? (
        <div class="sch-empty">
          <p>
            <strong>
              {exams.data
                ? 'Tento týden nemáš žádnou výuku ani přihlášené termíny.'
                : exams.error
                  ? 'Tento týden nemáš žádnou výuku. Přihlášené termíny se nepodařilo načíst.'
                  : 'Tento týden nemáš žádnou výuku. Přihlášené termíny ještě načítám…'}
            </strong>
          </p>
          {days.some((d) => czechHoliday(d)) && <p>Svátky: {days.filter((d) => czechHoliday(d)).map((d) => czechHoliday(d)).join(', ')}.</p>}
          {nextWithEvents && (
            <button class="btn" onClick={() => goWeek(nextWithEvents)}>
              Přejít na týden {weekRangeLabel(nextWithEvents, addDays(nextWithEvents, 4))}
            </button>
          )}
        </div>
      ) : mobile ? (
        <Agenda days={days} day={day} setDay={setDay} events={weekEvents} now={now} onOpen={(e) => setSelected(eventKey(e))} />
      ) : (
        <WeekGrid days={days} events={weekEvents} now={now} onOpen={(e) => setSelected(eventKey(e))} />
      )}

      {selectedEvent && (
        <Detail
          uid={uid}
          event={selectedEvent}
          events={events}
          now={now}
          onClose={() => setSelected(undefined)}
          onOpen={(e) => setSelected(eventKey(e))}
          navigate={navigate}
        />
      )}
    </>
  );
}

function TeachingWeek({ uid, studyId, periodId, monday }: { uid: string; studyId: string; periodId: string; monday: DateKey }) {
  const weeks = useCached(`rozvrh:v1:${uid}:tydny:${studyId}:${periodId}`, (s) => fetchTeachingWeeks(studyId, periodId, s), 12 * HOUR);
  if (!weeks.data) return null;
  const w = weeks.data.find((t) => monday >= t.from && monday <= t.to);
  return <span>{w ? `${w.week}. výukový týden` : 'Mimo výukové týdny'}</span>;
}

function Freshness({ fetchedAt, loading, onRefresh }: { fetchedAt: number | undefined; loading: boolean; onRefresh: () => void }) {
  const ago = fetchedAt ? Math.max(0, Math.round((Date.now() - fetchedAt) / MIN)) : undefined;
  const label = loading ? 'Aktualizuji…' : ago === undefined ? '' : ago < 1 ? 'Aktuální' : ago < 60 ? `Před ${ago} min` : `Před ${Math.round(ago / 60)} h`;
  return (
    <button class="btn btn-ghost sch-fresh" onClick={onRefresh} disabled={loading} title="Načíst znovu z IS" data-loading={loading || undefined}>
      <RefreshIcon />
      <span>{label}</span>
    </button>
  );
}

function Notices({ lessonsError, examsError }: { lessonsError?: Error; examsError?: Error }) {
  const msgs: string[] = [];
  if (lessonsError instanceof SessionExpiredError || examsError instanceof SessionExpiredError) {
    return (
      <p class="sch-notice" role="status">
        Přihlášení do IS vypršelo, ukazuji uložený rozvrh. <a href="/auth/">Přihlásit se znovu</a>
      </p>
    );
  }
  if (lessonsError) msgs.push('Rozvrh se nepodařilo obnovit, ukazuji poslední uložený.');
  if (examsError) msgs.push('Přihlášené termíny zkoušek se nepodařilo načíst, v kalendáři teď chybí.');
  return msgs.length ? (
    <p class="sch-notice" role="status">
      {msgs.join(' ')}
    </p>
  ) : null;
}

function Failure({ error, retry }: { error: Error; retry?: () => void }) {
  if (error instanceof SessionExpiredError) {
    return (
      <div class="sch-empty">
        <p>
          <strong>Přihlášení do IS vypršelo.</strong>
        </p>
        <a class="btn btn-primary" href="/auth/">
          Přihlásit se
        </a>
      </div>
    );
  }
  return (
    <div class="sch-empty">
      <p>
        <strong>Rozvrh se nepodařilo načíst z IS.</strong>
      </p>
      <p class="sch-muted">{error.message}</p>
      {retry && (
        <button class="btn" onClick={retry}>
          Zkusit znovu
        </button>
      )}
    </div>
  );
}

function Skeleton({ inline }: { inline?: boolean }) {
  return (
    <div class="sch-skel" aria-busy="true" aria-label="Načítám rozvrh">
      {!inline && <div class="sk sk-title" />}
      <div class="sk-grid">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} class="sk-col">
            <div class="sk sk-block" style={{ marginTop: `${(i * 37) % 90}px`, height: `${80 + ((i * 23) % 50)}px` }} />
            <div class="sk sk-block" style={{ height: '90px' }} />
          </div>
        ))}
      </div>
    </div>
  );
}
