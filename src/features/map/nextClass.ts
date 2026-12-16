// "Příští hodina" on the map: the student's next lesson or exam with a room, today or tomorrow.
import type { CalEvent } from '../schedule/model';
import { addDays, type DateKey } from '../schedule/time';

/** The earliest event with a room that starts later today (Prague wall time) or tomorrow; undefined when none. */
export function nextClass(events: CalEvent[], now: { today: DateKey; min: number }): CalEvent | undefined {
  const tomorrow = addDays(now.today, 1);
  return events
    .filter((e) => e.roomId && ((e.date === now.today && e.start > now.min) || e.date === tomorrow))
    .sort((a, b) => (a.date === b.date ? a.start - b.start : a.date < b.date ? -1 : 1))[0];
}
