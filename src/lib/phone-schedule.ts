// The "Rozvrh na telefonu" setting: the timetable on a phone shows one day (the default) or the whole week as
// on a computer. A per-viewer preference like Vzhled (theme.ts), kept in the IS origin's localStorage for the
// same reasons: no IS data, and it survives the purge of personal data on logout. Desktop ignores it.
import { useEffect, useState } from 'preact/hooks';

export type PhoneSchedule = 'day' | 'week';

export const PHONE_SCHEDULE_KEY = 'isplus:rozvrh-telefon';
/** Fired on window when this page changes the setting; other pages hear it as a `storage` event. */
const CHANGE_EVENT = 'isplus:rozvrh-telefon';

export const PHONE_SCHEDULE_PREFS: { value: PhoneSchedule; label: string }[] = [
  { value: 'day', label: 'Den' },
  { value: 'week', label: 'Celý týden' },
];

/** Unset, unknown or unreadable (blocked site data): one day, as before the setting existed. */
export function readPhoneSchedule(w: Pick<Window, 'localStorage'> = window): PhoneSchedule {
  try {
    return w.localStorage.getItem(PHONE_SCHEDULE_KEY) === 'week' ? 'week' : 'day';
  } catch {
    return 'day';
  }
}

/** Throws when the page cannot store it (blocked site data); the caller shows the setting unchanged. */
export function setPhoneSchedule(v: PhoneSchedule, w: Pick<Window, 'localStorage' | 'dispatchEvent'> = window): void {
  if (v === 'day') w.localStorage.removeItem(PHONE_SCHEDULE_KEY);
  else w.localStorage.setItem(PHONE_SCHEDULE_KEY, v);
  w.dispatchEvent(new Event(CHANGE_EVENT));
}

/** The setting now, and again whenever this page or another one changes it. */
export function usePhoneSchedule(): PhoneSchedule {
  const [v, setV] = useState(() => readPhoneSchedule());
  useEffect(() => {
    const update = () => setV(readPhoneSchedule());
    const onStorage = (e: StorageEvent) => (e.key === PHONE_SCHEDULE_KEY || e.key === null) && update();
    addEventListener(CHANGE_EVENT, update);
    addEventListener('storage', onStorage);
    return () => {
      removeEventListener(CHANGE_EVENT, update);
      removeEventListener('storage', onStorage);
    };
  }, []);
  return v;
}
