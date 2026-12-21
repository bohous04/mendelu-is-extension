// The timetable's layout as a row under Vzhled in Profil's Nastavení: the same choice as the toggle under the
// timetable (src/features/schedule/LayoutToggle.tsx), read and written through the same functions. Same native
// <select> row as ThemeSwitch; one day is offered only on a phone.
import { readScheduleLayout, scheduleLayoutChoices, setScheduleLayout, usePhone, useScheduleLayout, type ScheduleLayout } from '../lib/phone-schedule';
import { NAV_ICONS } from './icons';

export function ScheduleLayoutSwitch() {
  const phone = usePhone();
  const value = useScheduleLayout(phone);
  const Icon = NAV_ICONS.rozvrh;
  return (
    <label class="theme-switch">
      <Icon />
      <span class="theme-switch-label">Rozvrh</span>
      <select
        aria-label="Rozvrh"
        value={value}
        onChange={(e) => {
          const select = e.currentTarget;
          try {
            setScheduleLayout(select.value as ScheduleLayout, phone);
          } catch (err) {
            console.error('IS+: nastavení rozvrhu se nepodařilo uložit.', err);
            select.value = readScheduleLayout(phone);
          }
        }}
      >
        {scheduleLayoutChoices(phone).map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
}
