import type { CalEvent } from './model';
import { eventKey } from './model';
import { dayWeight, EXAM_SLOT_MIN, laneCount, layoutDay, layoutEnd, roomBelow, visibleHours } from './layout';
import { isPast, kindLabel, shortCode, timeLabel } from './labels';
import { czechHoliday, dayNum, weekday, weekdayShort, type DateKey } from './time';
import type { Now } from '.';

type Props = { days: DateKey[]; events: CalEvent[]; now: Now; onOpen: (e: CalEvent) => void };

export function WeekGrid({ days, events, now, onOpen }: Props) {
  const { from, to } = visibleHours(events);
  const span = (to - from) * 60;
  const pct = (min: number) => `${((min - from * 60) / span) * 100}%`;
  const len = (min: number) => `${(min / span) * 100}%`;
  const hours = Array.from({ length: Math.floor(to) - from + 1 }, (_, i) => from + i);
  const placedByDay = days.map((d) => layoutDay(events.filter((e) => e.date === d)));
  const columns = `var(--gutter) ${placedByDay.map((p) => `minmax(0, ${dayWeight(laneCount(p))}fr)`).join(' ')}`;
  return (
    // lang: subject names are Czech, so a narrow column (the whole week on a phone) hyphenates them properly.
    <div class="wk" lang="cs" style={{ '--cols': columns, '--days': days.length, '--hours': to - from }}>
      <div class="wk-head">
        <div class="wk-corner" />
        {days.map((d) => {
          const holiday = czechHoliday(d);
          return (
            <div key={d} class="wk-dayhead" data-today={d === now.today || undefined}>
              <span class="wk-dow">{weekday(d)}</span>
              <span class="wk-dow-short" aria-hidden="true">
                {weekdayShort(d)}
              </span>
              <span class="wk-date">{dayNum(d)}.</span>
              {d === now.today && <span class="wk-badge">Dnes</span>}
              {holiday && <span class="wk-holiday">{holiday}</span>}
            </div>
          );
        })}
      </div>
      <div class="wk-body">
        <div class="wk-gutter" aria-hidden="true">
          {hours.map((h) => (
            <span key={h} class="wk-hour" style={{ top: pct(h * 60) }}>
              {h}:00
            </span>
          ))}
        </div>
        {days.map((d, i) => {
          const placed = placedByDay[i];
          const isToday = d === now.today;
          const holiday = czechHoliday(d);
          return (
            <div key={d} class="wk-day" data-today={isToday || undefined} data-holiday={holiday ? '' : undefined}>
              {!placed.length && <span class="wk-free">{holiday ? 'Svátek' : 'Bez výuky'}</span>}
              {placed.map((p) => {
                const { ev, col, cols } = p;
                const box: Record<string, string> = {
                  top: pct(ev.start),
                  left: `calc(${(col / cols) * 100}% + 3px)`,
                  width: `calc(${100 / cols}% - 6px)`,
                };
                if (ev.kind === 'exam') {
                  // Start only: the card is as tall as its text needs, from the slot size up to the next card below.
                  box.minHeight = `calc(${len(EXAM_SLOT_MIN)} - 3px)`;
                  box.maxHeight = `calc(${len(roomBelow(placed, p, to * 60))} - 3px)`;
                } else {
                  box.height = `calc(${len(layoutEnd(ev) - ev.start)} - 3px)`;
                }
                return <EventCard key={eventKey(ev)} ev={ev} past={isPast(ev, now.today, now.min)} style={box} narrow={cols > 1} onOpen={onOpen} />;
              })}
              {isToday && now.min >= from * 60 && now.min <= to * 60 && <div class="wk-now" style={{ top: pct(now.min) }} aria-hidden="true" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function teacherLine(ev: CalEvent): string | undefined {
  if (ev.kind === 'exam' || !ev.teachers.length) return undefined;
  const [first, ...rest] = ev.teachers;
  return `${first.short ?? first.name}${rest.length ? ` +${rest.length}` : ''}`;
}

/** One lesson or exam term, in the week's columns (WeekGrid) or rows (WeekRows); `style` places it. */
export function EventCard({ ev, past, style, narrow, onOpen }: { ev: CalEvent; past: boolean; style: Record<string, string>; narrow: boolean; onOpen: (e: CalEvent) => void }) {
  const teacher = teacherLine(ev);
  return (
    <button
      class={`ev kind--${ev.kind}`}
      data-past={past || undefined}
      data-narrow={narrow || undefined}
      data-event={eventKey(ev)}
      style={style}
      onClick={() => onOpen(ev)}
      aria-label={`${kindLabel(ev)}: ${ev.name}, ${timeLabel(ev)}${ev.room ? `, ${ev.room}` : ''}`}
    >
      <span class="ev-kind">{kindLabel(ev)}</span>
      <span class="ev-name">{ev.name}</span>
      {/* Shown instead of the name where that does not fit (schedule.css). */}
      <span class="ev-code" aria-hidden="true">
        {shortCode(ev)}
      </span>
      {teacher && <span class="ev-teacher">{teacher}</span>}
      <span class="ev-meta">
        <span class="ev-time">{timeLabel(ev)}</span>
        {ev.room && <span class="ev-room">{ev.room}</span>}
      </span>
    </button>
  );
}
