// Every registered term still ahead, under the timetable of any week, so the student always sees when the exams are.
import type { ExamEvent } from './model';
import { eventKey } from './model';
import { kindLabel } from './labels';
import { dayMonth, dayNum, fromKey, hm, weekday, weekdayShort, type DateKey } from './time';
import { PinIcon } from './icons';

const MONTHS_SHORT = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'];

type Props = { exams: ExamEvent[]; today: DateKey; onGo: (e: ExamEvent) => void };

export function UpcomingExams({ exams, today, onGo }: Props) {
  if (!exams.length) return null;
  return (
    <section class="up" aria-labelledby="up-title">
      <h2 class="up-title" id="up-title">
        Přihlášené termíny
      </h2>
      <ol class="up-list">
        {exams.map((e) => (
          <li key={eventKey(e)}>
            <button class="up-item" onClick={() => onGo(e)} aria-label={`${kindLabel(e)} ${e.name}, ${weekday(e.date)} ${dayMonth(e.date)} od ${hm(e.start)}${e.room ? `, ${e.room}` : ''}`}>
              <span class="up-date" data-today={e.date === today || undefined}>
                <small>{weekdayShort(e.date)}</small>
                <b>{dayNum(e.date)}</b>
                <small>{MONTHS_SHORT[fromKey(e.date).getMonth()]}</small>
              </span>
              <span class="up-body">
                <span class="up-meta">
                  {kindLabel(e)} · od {hm(e.start)}
                </span>
                <span class="up-name">{e.name}</span>
                {e.room && (
                  <span class="up-room">
                    <PinIcon />
                    {e.room}
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
