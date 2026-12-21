// The timetable's layout, under the timetable: one day (phone only), days in columns, days in rows. The same
// setting as the Rozvrh row in Profil's Nastavení (src/lib/phone-schedule.ts holds both).
import { scheduleLayoutChoices, setScheduleLayout, type ScheduleLayout } from '../../lib/phone-schedule';

const Svg = ({ d }: { d: string }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

const ICON: Record<ScheduleLayout, string> = {
  day: 'M3 3.5h10M3 8h10M3 12.5h6',
  columns: 'M2.5 3h11v10h-11zM6.2 3v10M9.8 3v10',
  rows: 'M2.5 3h11v10h-11zM2.5 6.3h11M2.5 9.7h11',
};

export function LayoutToggle({ value, phone }: { value: ScheduleLayout; phone: boolean }) {
  return (
    <div class="sch-layout" role="group" aria-label="Zobrazení rozvrhu">
      {scheduleLayoutChoices(phone).map((c) => (
        <button
          key={c.value}
          type="button"
          aria-pressed={c.value === value}
          title={c.label}
          onClick={() => {
            try {
              setScheduleLayout(c.value, phone);
            } catch (err) {
              console.error('IS+: nastavení rozvrhu se nepodařilo uložit.', err);
            }
          }}
        >
          <Svg d={ICON[c.value]} />
          {phone ? c.short : c.label}
        </button>
      ))}
    </div>
  );
}
