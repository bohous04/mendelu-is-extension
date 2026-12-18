// The "Rozvrh na telefonu" setting, a row under Vzhled in Profil's Nastavení on a phone (.phone-only: the
// setting means nothing on a computer, where that row is hidden). Same native <select> row as ThemeSwitch.
import { PHONE_SCHEDULE_PREFS, readPhoneSchedule, setPhoneSchedule, usePhoneSchedule, type PhoneSchedule } from '../lib/phone-schedule';
import { NAV_ICONS } from './icons';

export function PhoneScheduleSwitch() {
  const value = usePhoneSchedule();
  const Icon = NAV_ICONS.rozvrh;
  return (
    <label class="theme-switch phone-only">
      <Icon />
      <span class="theme-switch-label">Rozvrh na telefonu</span>
      <select
        aria-label="Rozvrh na telefonu"
        value={value}
        onChange={(e) => {
          const select = e.currentTarget;
          try {
            setPhoneSchedule(select.value as PhoneSchedule);
          } catch (err) {
            console.error('IS Mendelu+: nastavení rozvrhu se nepodařilo uložit.', err);
            select.value = readPhoneSchedule();
          }
        }}
      >
        {PHONE_SCHEDULE_PREFS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>
    </label>
  );
}
