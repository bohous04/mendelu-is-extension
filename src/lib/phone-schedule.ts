// How the timetable is laid out. Two per-viewer preferences like Vzhled (theme.ts), kept in the IS origin's
// localStorage for the same reasons: no IS data, and they survive the purge of personal data on logout.
// - "Rozvrh na telefonu" (PHONE_SCHEDULE_KEY): a phone shows one day (the default) or the whole week. A computer
//   ignores it.
// - The week's layout (WEEK_LAYOUT_KEY): days in columns (the default, time running down) or days in rows (time
//   running across, as IS's own timetable), on a computer and for the whole week on a phone.
// The toggle under the timetable and the row in Profil's Nastavení both read and write them only through
// readScheduleLayout / setScheduleLayout, so they always agree.
import { useEffect, useState } from 'preact/hooks';

export type PhoneSchedule = 'day' | 'week';

export const PHONE_SCHEDULE_KEY = 'isplus:rozvrh-telefon';
/** Fired on window when this page changes the setting; other pages hear it as a `storage` event. */
const CHANGE_EVENT = 'isplus:rozvrh-telefon';

export const WEEK_LAYOUT_KEY = 'isplus:rozvrh-dny';

export type WeekLayout = 'columns' | 'rows';
/** What the timetable shows: one day (phone only), or the week with days in columns or in rows. */
export type ScheduleLayout = 'day' | WeekLayout;

const CHOICES: { value: ScheduleLayout; label: string; short: string }[] = [
  { value: 'day', label: 'Jeden den', short: 'Den' },
  { value: 'columns', label: 'Dny ve sloupcích', short: 'Sloupce' },
  { value: 'rows', label: 'Dny v řádcích', short: 'Řádky' },
];

/** The layouts to offer: one day only on a phone. `short` is for the phone's toggle, where three long labels do not fit. */
export const scheduleLayoutChoices = (phone: boolean) => (phone ? CHOICES : CHOICES.filter((c) => c.value !== 'day'));

/** Unset, unknown or unreadable: days in columns, as before the setting existed. */
function readWeekLayout(w: Pick<Window, 'localStorage'>): WeekLayout {
  try {
    return w.localStorage.getItem(WEEK_LAYOUT_KEY) === 'rows' ? 'rows' : 'columns';
  } catch {
    return 'columns';
  }
}

export function readScheduleLayout(phone: boolean, w: Pick<Window, 'localStorage'> = window): ScheduleLayout {
  return phone && readPhoneSchedule(w) === 'day' ? 'day' : readWeekLayout(w);
}

/** Throws when the page cannot store it (blocked site data); the caller shows the setting unchanged. A week layout picked
 * on a phone also switches it to the whole week; on a computer the phone's setting is left as it is. */
export function setScheduleLayout(v: ScheduleLayout, phone: boolean, w: Pick<Window, 'localStorage' | 'dispatchEvent'> = window): void {
  if (v !== 'day') {
    if (v === 'columns') w.localStorage.removeItem(WEEK_LAYOUT_KEY);
    else w.localStorage.setItem(WEEK_LAYOUT_KEY, v);
  }
  if (phone) setPhoneSchedule(v === 'day' ? 'day' : 'week', w);
  else w.dispatchEvent(new Event(CHANGE_EVENT));
}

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

/** The phone layout's breakpoint in app.css. */
const PHONE = '(max-width: 760px)';

export function usePhone(): boolean {
  const [phone, setPhone] = useState(() => matchMedia(PHONE).matches);
  useEffect(() => {
    const mq = matchMedia(PHONE);
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    // At document start the iPhone app's page is still 980 px wide (IS's viewport meta comes later), and the change to
    // the phone's width falls between the first render and this effect.
    on();
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

/** The layout now, and again whenever this page or another one changes it, or the window crosses the phone width. */
export function useScheduleLayout(phone: boolean): ScheduleLayout {
  const [, redraw] = useState(0);
  useEffect(() => {
    const update = () => redraw((n) => n + 1);
    const onStorage = (e: StorageEvent) => (e.key === PHONE_SCHEDULE_KEY || e.key === WEEK_LAYOUT_KEY || e.key === null) && update();
    addEventListener(CHANGE_EVENT, update);
    addEventListener('storage', onStorage);
    return () => {
      removeEventListener(CHANGE_EVENT, update);
      removeEventListener('storage', onStorage);
    };
  }, []);
  return readScheduleLayout(phone);
}
