// "Příští hodina" on the map: the student's next lesson or exam with a room, today or tomorrow.
import type { CalEvent } from '../schedule/model';
import { addDays, type DateKey } from '../schedule/time';

// A student running late still wants the way to a lesson that has just begun.
const LATE_MIN = 15;

/**
 * The earliest event with a room that starts later today (Prague wall time) or tomorrow, or a lesson
 * that began less than LATE_MIN minutes ago (running). IS gives exams no end, so a started exam is over
 * for this purpose. undefined when none.
 */
export function nextClass(events: CalEvent[], now: { today: DateKey; min: number }): { event: CalEvent; running: boolean } | undefined {
  const tomorrow = addDays(now.today, 1);
  const upcoming = (e: CalEvent) =>
    e.date === tomorrow || (e.date === now.today && (e.start > now.min || (e.kind !== 'exam' && now.min - e.start < LATE_MIN)));
  const event = events
    .filter((e) => e.roomId && upcoming(e))
    .sort((a, b) => (a.date === b.date ? a.start - b.start : a.date < b.date ? -1 : 1))[0];
  return event && { event, running: event.date === now.today && event.start <= now.min };
}

// A lesson the student left this long ago is no longer where they are.
const LEFT_MIN = 3 * 60;

/**
 * Where the student probably is now: the room of today's latest event with a room that has begun (or ended within
 * LEFT_MIN), as a start for the navigation. undefined when none.
 */
export function previousClass(events: CalEvent[], now: { today: DateKey; min: number }): CalEvent | undefined {
  return events
    .filter((e) => e.roomId && e.date === now.today && e.start <= now.min && now.min - (e.kind === 'exam' ? e.start : e.end) <= LEFT_MIN)
    .sort((a, b) => b.start - a.start)[0];
}
