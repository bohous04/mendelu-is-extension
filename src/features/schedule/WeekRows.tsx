// The week with days in rows and time running across, as IS's own timetable draws it: the other layout of the
// toggle under the timetable (LayoutToggle.tsx). Lessons that overlap share their day's row in stacked lanes.
import type { CalEvent } from './model';
import { eventKey } from './model';
import { EXAM_SLOT_MIN, laneCount, layoutDay, layoutEnd, roomBelow, visibleHours } from './layout';
import { isPast } from './labels';
import { czechHoliday, dayNum, weekday, weekdayShort, type DateKey } from './time';
import { EventCard } from './WeekGrid';
import type { Now } from '.';

type Props = { days: DateKey[]; events: CalEvent[]; now: Now; onOpen: (e: CalEvent) => void };

export function WeekRows({ days, events, now, onOpen }: Props) {
  const { from, to } = visibleHours(events);
  const span = (to - from) * 60;
  const pct = (min: number) => `${((min - from * 60) / span) * 100}%`;
  const len = (min: number) => `${(min / span) * 100}%`;
  const hours = Array.from({ length: Math.floor(to) - from + 1 }, (_, i) => from + i);
  return (
    <div class="wr" lang="cs" style={{ '--hours': to - from }}>
      <div class="wr-head" aria-hidden="true">
        <div class="wr-axis">
          {hours.map((h) => (
            <span key={h} class="wr-hour" style={{ left: pct(h * 60) }}>
              {h}
              <span class="wr-min">:00</span>
            </span>
          ))}
        </div>
      </div>
      {days.map((d) => {
        const placed = layoutDay(events.filter((e) => e.date === d));
        const isToday = d === now.today;
        const holiday = czechHoliday(d);
        return (
          <div key={d} class="wr-row" data-today={isToday || undefined} data-holiday={holiday ? '' : undefined}>
            <div class="wr-day">
              <span class="wk-dow">{weekday(d)}</span>
              <span class="wk-dow-short" aria-hidden="true">
                {weekdayShort(d)}
              </span>
              <span class="wk-date">{dayNum(d)}.</span>
              {isToday && <span class="wk-badge">Dnes</span>}
              {holiday && <span class="wk-holiday">{holiday}</span>}
            </div>
            <div class="wr-track" style={{ '--lanes': Math.max(1, laneCount(placed)) }}>
              {!placed.length && <span class="wr-free">{holiday ? 'Svátek' : 'Bez výuky'}</span>}
              {placed.map((p) => {
                const { ev, col, cols } = p;
                const box: Record<string, string> = {
                  left: pct(ev.start),
                  top: `calc(${(col / cols) * 100}% + 3px)`,
                  height: `calc(${100 / cols}% - 6px)`,
                };
                if (ev.kind === 'exam') {
                  // Start only: the card is as wide as its text needs, from the slot size up to the next card on its right.
                  box.minWidth = `calc(${len(EXAM_SLOT_MIN)} - 3px)`;
                  box.maxWidth = `calc(${len(roomBelow(placed, p, to * 60))} - 3px)`;
                } else {
                  box.width = `calc(${len(layoutEnd(ev) - ev.start)} - 3px)`;
                }
                return <EventCard key={eventKey(ev)} ev={ev} past={isPast(ev, now.today, now.min)} style={box} narrow={cols > 1} onOpen={onOpen} />;
              })}
              {isToday && now.min >= from * 60 && now.min <= to * 60 && <div class="wr-now" style={{ left: pct(now.min) }} aria-hidden="true" />}
            </div>
          </div>
        );
      })}
    </div>
  );
}
