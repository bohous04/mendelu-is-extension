import type { CalEvent } from './model';
import { eventKey } from './model';
import { layoutDay, layoutEnd, visibleHours } from './layout';
import { isPast, kindLabel, timeLabel } from './labels';
import { czechHoliday, dayNum, weekday, type DateKey } from './time';
import type { Now } from '.';

type Props = { days: DateKey[]; events: CalEvent[]; now: Now; onOpen: (e: CalEvent) => void };

export function WeekGrid({ days, events, now, onOpen }: Props) {
  const { from, to } = visibleHours(events);
  const span = (to - from) * 60;
  const pct = (min: number) => `${((min - from * 60) / span) * 100}%`;
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return (
    <div class="wk" style={{ '--days': days.length, '--hours': to - from }}>
      <div class="wk-head">
        <div class="wk-corner" />
        {days.map((d) => {
          const holiday = czechHoliday(d);
          return (
            <div key={d} class="wk-dayhead" data-today={d === now.today || undefined}>
              <span class="wk-dow">{weekday(d)}</span>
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
        {days.map((d) => {
          const placed = layoutDay(events.filter((e) => e.date === d));
          const isToday = d === now.today;
          const holiday = czechHoliday(d);
          return (
            <div key={d} class="wk-day" data-today={isToday || undefined} data-holiday={holiday ? '' : undefined}>
              {!placed.length && <span class="wk-free">{holiday ? 'Svátek' : 'Bez výuky'}</span>}
              {placed.map(({ ev, col, cols }) => (
                <EventCard
                  key={eventKey(ev)}
                  ev={ev}
                  past={isPast(ev, now.today, now.min)}
                  style={{
                    top: pct(ev.start),
                    height: `calc(${pct(layoutEnd(ev))} - ${pct(ev.start)})`,
                    left: `calc(${(col / cols) * 100}% + 3px)`,
                    width: `calc(${100 / cols}% - 6px)`,
                  }}
                  narrow={cols > 1}
                  onOpen={onOpen}
                />
              ))}
              {isToday && now.min >= from * 60 && now.min <= to * 60 && <div class="wk-now" style={{ top: pct(now.min) }} aria-hidden="true" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function EventCard({ ev, past, style, narrow, onOpen }: { ev: CalEvent; past: boolean; style: Record<string, string>; narrow: boolean; onOpen: (e: CalEvent) => void }) {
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
      <span class="ev-meta">
        <span class="ev-time">{timeLabel(ev)}</span>
        {ev.room && <span class="ev-room">{ev.room}</span>}
      </span>
    </button>
  );
}
