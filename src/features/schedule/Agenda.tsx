// Mobile layout: one day at a time with a week strip on top, instead of a squeezed 5-column grid.
import type { ComponentChildren } from 'preact';
import type { CalEvent, Lesson } from './model';
import { eventKey } from './model';
import { dayContents, isPast, kindLabel } from './labels';
import { czechHoliday, dayMonth, dayNum, durationLabel, hm, weekday, weekdayShort, type DateKey } from './time';
import type { Now } from '.';

/** `nav`: the week arrows, beside the strip so the page header keeps its title and icons on one row. */
type Props = {
  days: DateKey[];
  day: DateKey;
  setDay: (d: DateKey) => void;
  events: CalEvent[];
  now: Now;
  /** The running and the next lesson, marked in the list (nowAndNext). */
  current?: Lesson;
  next?: CalEvent;
  onOpen: (e: CalEvent) => void;
  nav?: ComponentChildren;
};

export function Agenda({ days, day, setDay, events, now, current, next, onOpen, nav }: Props) {
  const list = events.filter((e) => e.date === day).sort((a, b) => a.start - b.start);
  const holiday = czechHoliday(day);
  return (
    <div class="ag">
      <div class="ag-row">
        <div class="ag-strip" role="tablist" aria-label="Den v týdnu">
          {days.map((d) => {
            const dayEvents = events.filter((e) => e.date === d).sort((a, b) => a.start - b.start);
            const n = dayEvents.length;
            const exams = dayEvents.filter((e) => e.kind === 'exam').length;
            return (
              <button
                key={d}
                role="tab"
                class="day-tile"
                aria-selected={d === day}
                data-today={d === now.today || undefined}
                data-past={d < now.today || undefined}
                onClick={() => setDay(d)}
                aria-label={`${weekday(d)} ${dayMonth(d)}, ${dayContents(n, exams)}`}
              >
                <span class="day-tile-name">{d === now.today ? 'Dnes' : weekdayShort(d)}</span>
                <span class="day-tile-main">{dayNum(d)}</span>
                <span class="ag-dots" aria-hidden="true">
                  {n > 6 ? (
                    // Too many to dot: the count, and still the exam marker.
                    <>
                      <small>{n}</small>
                      {exams > 0 && <i data-exam />}
                    </>
                  ) : (
                    dayEvents.map((e) => <i key={eventKey(e)} data-exam={e.kind === 'exam' || undefined} />)
                  )}
                </span>
              </button>
            );
          })}
        </div>
        {nav}
      </div>
      {holiday && <p class="ag-free">{holiday}: státní svátek</p>}
      {!list.length ? (
        <p class="ag-free">{holiday ? '' : 'Žádná výuka ani termín.'}</p>
      ) : (
        <ol class="ag-list">
          {list.map((ev, i) => {
            const prev = list[i - 1];
            const gap = prev && prev.kind !== 'exam' ? ev.start - prev.end : 0;
            return (
              <li key={eventKey(ev)}>
                {gap >= 20 && <div class="ag-gap">Volno {durationLabel(gap)}</div>}
                <button
                  class={`ag-item kind--${ev.kind}`}
                  data-event={eventKey(ev)}
                  data-past={isPast(ev, now.today, now.min) || undefined}
                  data-now={ev === current || undefined}
                  onClick={() => onOpen(ev)}
                >
                  <span class="ag-time">
                    {ev.kind === 'exam' ? (
                      <>
                        <b>{hm(ev.start)}</b>
                        <small>začátek</small>
                      </>
                    ) : (
                      <>
                        <b>{hm(ev.start)}</b>
                        <small>{hm(ev.end)}</small>
                      </>
                    )}
                  </span>
                  <span class="ag-body">
                    <span class="ev-kind">
                      {current && ev === current ? (
                        <b>Teď do {hm(current.end)}</b>
                      ) : (
                        // Within a day only: a lesson of another day says its hour, not how long it is until it.
                        ev === next && ev.date === now.today && <b>Další za {durationLabel(ev.start - now.min)}</b>
                      )}
                      <span>{kindLabel(ev)}</span>
                    </span>
                    <span class="ag-name">{ev.name}</span>
                    {ev.kind !== 'exam' && ev.room && ev.campus && <span class="ag-campus">{ev.campus}</span>}
                  </span>
                  {ev.room && <span class="ag-room">{ev.room}</span>}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
