// Home view (#rozvrh): the student's real week from IS (dated occurrences) with registered exam terms.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ViewProps } from '../registry';
import { SourcesFreshness } from '../../app/Freshness';
import { PageHeader } from '../../app/PageHeader';
import { useQuery } from '../../lib/cache';
import { SessionExpiredError } from '../../lib/is';
import { useStudentUid } from '../../lib/student';
import { useTerms } from '../../lib/terms';
import { useWallClock } from '../../lib/time';
import { examEvents, fetchLessons, lessonsKey, lessonsQuery, teachingWeeksQuery, weekContext } from './data';
import { eventKey, type CalEvent, type Lesson } from './model';
import { addDays, lessonYear, czechHoliday, isoWeek, isValidKey, mondayOf, stepDay, weekRangeLabel, weekRangeShort, type DateKey } from './time';
import { WeekGrid } from './WeekGrid';
import { Agenda } from './Agenda';
import { Detail } from './Detail';
import { NextUp, nowAndNext } from './NextUp';
import { ChevronLeft, ChevronRight } from './icons';
import { isPast, upcomingExams } from './labels';
import { UpcomingExams } from './UpcomingExams';
import css from './schedule.css';
import { useTimetableSwipe } from './timetable-swipe';
import { usePhone, useScheduleLayout } from '../../lib/phone-schedule';
import { WeekRows } from './WeekRows';
import { LayoutToggle } from './LayoutToggle';


export type Now = { today: DateKey; min: number };

function useNow(): Now {
  const wall = useWallClock(30_000);
  return { today: wall.date, min: wall.min };
}

export function ScheduleView(props: ViewProps) {
  const { uid, error: uidError } = useStudentUid();
  return (
    <section class="sch">
      <style>{css}</style>
      {uid ? <Schedule key={uid} uid={uid} {...props} /> : uidError ? <Failure error={uidError} /> : <Skeleton />}
    </section>
  );
}

function Schedule({ uid, param, navigate }: ViewProps & { uid: string }) {
  const now = useNow();
  const mobile = usePhone();
  // One day (a phone's default), or the week with days in columns or rows (the toggle under the timetable).
  const layout = useScheduleLayout(mobile);
  const oneDay = layout === 'day';
  const thisMonday = mondayOf(now.today);
  const monday = isValidKey(param) ? mondayOf(param) : thisMonday;
  // Lessons are loaded per academic year, the one of the week on screen: navigating into another
  // year loads that year.
  const year = lessonYear(monday);

  const [quick, setQuick] = useState<{ key: string; monday: DateKey; lessons: Lesson[] }>();
  const yearKey = lessonsKey(uid, year.from);
  const lessons = useQuery(useMemo(() => lessonsQuery(uid, year), [uid, year.from, year.to]));
  useEffect(() => {
    // Cold start: the week on screen alone answers in ~0.5 s, the whole year in ~1.5 s. Started here, not
    // in the year's fetcher, because the year may already be loading for the prefetch.
    // Its failure is not reported separately: the year's fetch fails the same way and shows it.
    const ctrl = new AbortController();
    chrome.storage.local.get(yearKey).then((got) => {
      if (got[yearKey] || ctrl.signal.aborted) return;
      fetchLessons(uid, monday, addDays(monday, 6), ctrl.signal).then((l) => setQuick({ key: yearKey, monday, lessons: l }), () => undefined);
    }, () => undefined);
    return () => ctrl.abort();
  }, [yearKey, monday]);
  const terms = useTerms(uid);
  const exams = useMemo(() => (terms.data ? examEvents(terms.data) : undefined), [terms.data]);

  // The year's lessons cover every day of this week (see lessonYear); the quick fetch covers only its own week.
  const all: Lesson[] | undefined = lessons.data ?? (quick?.key === yearKey && quick.monday === monday ? quick.lessons : undefined);
  const loaded = !!all;

  const events = useMemo<CalEvent[]>(() => [...(all ?? []), ...(exams ?? [])], [all, exams]);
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

  // A phone's list of today marks the running and the next lesson itself, so the row above it would say it twice.
  const { current, next } = useMemo(() => nowAndNext(events, now), [events, now.today, now.min]);
  const inList = oneDay && day === now.today && !!(current ?? (next?.date === now.today));

  const goWeek = (key: DateKey) => navigate('rozvrh', key === thisMonday ? undefined : key);
  // A sideways swipe on the timetable: the next or previous day in the one-day view, as the day strip and,
  // past the week's end, the arrows would; the week in the week grid, as the arrows do.
  const body = useRef<HTMLDivElement>(null);
  const swipe = (step: 1 | -1) => {
    if (!oneDay) return goWeek(addDays(monday, 7 * step));
    const next = stepDay(day, step, (d) => events.some((e) => e.date === d));
    setDay(next);
    if (mondayOf(next) !== monday) goWeek(mondayOf(next));
  };
  useTimetableSwipe(body, swipe, oneDay ? day : monday);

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
  const context = useMemo(() => weekContext(all, weekEnd), [all, weekEnd]);

  const upcoming = useMemo(() => upcomingExams(exams ?? [], now), [exams, now.today, now.min]);

  const nextWithEvents = useMemo(() => {
    if (!loaded || weekEvents.length) return undefined;
    const later = events.filter((e) => e.date > weekEnd).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
    return later ? mondayOf(later.date) : undefined;
  }, [loaded, weekEvents, events, weekEnd]);

  const strip = oneDay && loaded && weekEvents.length > 0;
  const weekNav = (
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
  );

  return (
    <>
      <PageHeader
        title={
          <>
            <span class="sch-range-long">{weekRangeLabel(monday, addDays(monday, days.length > 5 ? 6 : 4))}</span>
            <span class="sch-range-short">{weekRangeShort(monday, addDays(monday, days.length > 5 ? 6 : 4), Number(now.today.slice(0, 4)))}</span>
          </>
        }
        sub={
          <span class="sch-week">
            {context?.studyId && context.periodId && <TeachingWeek uid={uid} studyId={context.studyId} periodId={context.periodId} monday={monday} />}
            <span>{isoWeek(monday) % 2 ? 'lichý' : 'sudý'} týden</span>
          </span>
        }
        // On a phone's one-day view the same buttons stand beside the day strip (Agenda), never in both places.
        actions={strip ? undefined : weekNav}
        freshness={<SourcesFreshness sources={[lessons, terms]} />}
      />

      {monday === thisMonday && all && !inList && <NextUp events={events} now={now} compact={mobile} onOpen={(e) => setSelected(eventKey(e))} />}

      <Notices lessonsError={all ? lessons.error : undefined} examsError={terms.error} />

      <div ref={body} class="sch-body">
        {!loaded ? (
          lessons.error ? (
            <Failure error={lessons.error} retry={lessons.refresh} />
          ) : (
            <Skeleton inline />
          )
        ) : !weekEvents.length ? (
          <div class="sch-empty">
            <p>
              <strong>
                {exams
                  ? 'Tento týden nemáš žádnou výuku ani přihlášené termíny.'
                  : terms.error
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
        ) : oneDay ? (
          <Agenda days={days} day={day} setDay={setDay} events={weekEvents} now={now} current={current} next={next} onOpen={(e) => setSelected(eventKey(e))} nav={weekNav} />
        ) : layout === 'rows' ? (
          <WeekRows days={days} events={weekEvents} now={now} onOpen={(e) => setSelected(eventKey(e))} />
        ) : (
          <WeekGrid days={days} events={weekEvents} now={now} onOpen={(e) => setSelected(eventKey(e))} />
        )}
      </div>

      {loaded && <LayoutToggle value={layout} phone={mobile} />}

      {loaded && (
        <UpcomingExams
          exams={upcoming}
          today={now.today}
          onGo={(e) => {
            // Its week and day behind, and the exam's own detail on top: the detail takes focus and gives it back on close.
            setDay(e.date);
            goWeek(mondayOf(e.date));
            setSelected(eventKey(e));
          }}
        />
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
  const weeks = useQuery(useMemo(() => teachingWeeksQuery(uid, studyId, periodId), [uid, studyId, periodId]));
  if (!weeks.data) return null;
  const w = weeks.data.find((t) => monday >= t.from && monday <= t.to);
  return <span>{w ? `${w.week}. výukový týden` : 'Mimo výukové týdny'}</span>;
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
