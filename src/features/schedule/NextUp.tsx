// The top of Rozvrh: what is on now and what comes next, big, with the room to go to.
import type { CalEvent } from './model';
import { kindLabel } from './labels';
import { addDays, dayMonth, durationLabel, hm, weekday } from './time';
import type { Now } from '.';

type Props = { events: CalEvent[]; now: Now; onOpen: (e: CalEvent) => void };

export function NextUp({ events, now, onOpen }: Props) {
  const upcoming = events
    .filter((e) => e.date > now.today || (e.date === now.today && e.start > now.min))
    .sort((a, b) => (a.date === b.date ? a.start - b.start : a.date < b.date ? -1 : 1));
  const current = events.find((e) => e.kind !== 'exam' && e.date === now.today && e.start <= now.min && e.end > now.min);
  const next = upcoming[0];
  if (!current && !next) return null;

  const when = (e: CalEvent) => {
    if (e.date === now.today) {
      const inMin = e.start - now.min;
      return `v ${hm(e.start)}${inMin <= 180 ? ` (za ${durationLabel(inMin)})` : ''}`;
    }
    if (e.date === addDays(now.today, 1)) return `zítra v ${hm(e.start)}`;
    return `${weekday(e.date)} ${dayMonth(e.date)} v ${hm(e.start)}`;
  };

  return (
    <div class="nu" role="status">
      {current && current.kind !== 'exam' && (
        <button class="nu-item nu-now" data-kind={current.kind} onClick={() => onOpen(current)}>
          <span class="nu-label">
            Teď <span class="nu-when">do {hm(current.end)}</span>
          </span>
          <span class="nu-name">{current.name}</span>
          <span class="nu-meta">{kindLabel(current)}</span>
          {current.room && <span class="nu-room">{current.room}</span>}
        </button>
      )}
      {next && (
        <button class="nu-item" data-kind={next.kind} onClick={() => onOpen(next)}>
          <span class="nu-label">
            Další <span class="nu-when">{when(next)}</span>
          </span>
          <span class="nu-name">{next.name}</span>
          <span class="nu-meta">{kindLabel(next)}</span>
          {next.room && <span class="nu-room">{next.room}</span>}
        </button>
      )}
    </div>
  );
}
