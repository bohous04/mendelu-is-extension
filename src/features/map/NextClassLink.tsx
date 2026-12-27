// The next class over the map: today's and tomorrow's stored events, and the shortcut to the lesson's room.
import { useEffect, useState } from 'preact/hooks';
import { useStudentUid } from '../../lib/student';
import type { WallTime } from '../../lib/time';
import { cachedEvents } from '../schedule/data';
import type { CalEvent } from '../schedule/model';
import { addDays, hm, type DateKey } from '../schedule/time';

/**
 * Today's and tomorrow's lessons and exams as the schedule and the exam list last stored them (the map never fetches
 * the schedule; exams only from a fresh list, see cachedEvents), for the next class and the navigation's start.
 * undefined until that is known: the student identified and the store read; null when there is none.
 */
export function useTodayEvents(now: WallTime): CalEvent[] | null | undefined {
  const { uid, error } = useStudentUid();
  const [events, setEvents] = useState<CalEvent[] | null>();
  // Re-read every minute (now.iso): the exam list ages out, and the other tabs may have stored fresher data.
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    cachedEvents(uid, [now.date, addDays(now.date, 1)]).then(
      (e) => alive && setEvents(e ?? null),
      (e: unknown) => {
        // The shortcut is optional; the Rozvrh tab reports storage problems where they matter.
        console.warn('IS+: rozvrh z úložiště nejde přečíst', e);
        if (alive) setEvents(null);
      },
    );
    return () => {
      alive = false;
    };
  }, [uid, now.iso]);
  // Without a known student there is no schedule to read.
  if (error) return null;
  return events;
}

/**
 * "Příští hodina · Algoritmizace · Q01 · dnes 15:00" ("Právě probíhá" for a lesson that has just begun),
 * opening the room like #mapa:<id>: the label above, the event below, where only the subject is ever
 * shortened. Exported for the layout test with a long subject.
 */
export function NextClassLink(props: { event: CalEvent; running: boolean; today: DateKey; active: boolean; onOpen: (roomId: string) => void }) {
  const { event: e } = props;
  const roomId = e.roomId!;
  return (
    <a
      class="mp-next"
      href={`#mapa:${roomId}`}
      aria-current={props.active ? 'location' : undefined}
      onClick={(ev) => {
        ev.preventDefault();
        props.onOpen(roomId);
      }}
    >
      {/* The colour its building has on the map. */}
      <span class="mp-next-key" aria-hidden="true" />
      <span class="mp-next-body">
        <span class="mp-next-label">{props.running ? 'Právě probíhá' : 'Příští hodina'}</span>
        <span class="mp-next-line">
          <span class="mp-next-subj">{e.name}</span>
          <span class="mp-next-rest">
            {' '}
            · {e.room} · {e.date === props.today ? 'dnes' : 'zítra'} {hm(e.start)}
          </span>
        </span>
      </span>
      <svg class="mp-next-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M9.5 6l6 6-6 6" />
      </svg>
    </a>
  );
}
