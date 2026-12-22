// Tento semestr | Studijní plán | Odevzdávárny, in the page header of the three Předměty views.
import { useQuery } from '../../lib/cache';
import { submissionsQuery } from './data';
import { PLAN_PARAM, SUBMISSIONS_PARAM } from './plan';
import css from './switch.css';

export type SubjectsViewId = 'list' | 'plan' | 'submissions';

const HREF: Record<SubjectsViewId, string> = { list: '#predmety', plan: `#predmety:${PLAN_PARAM}`, submissions: `#predmety:${SUBMISSIONS_PARAM}` };

export function SubjectsSwitch({ uid, current }: { uid: string; current: SubjectsViewId }) {
  // The list loads the same query, so the count costs nothing there; a failed load just shows no count.
  const open = useQuery(submissionsQuery(uid)).data?.filter((s) => s.state === 'open').length;
  const item = (id: SubjectsViewId, label: string, count?: number) => (
    <a href={HREF[id]} aria-current={current === id ? 'page' : undefined}>
      {label}
      {!!count && <span class="sv-count" aria-label={`, k odevzdání ${count}`}>{count}</span>}
    </a>
  );
  return (
    <nav class="sv-switch" aria-label="Zobrazení předmětů">
      <style>{css}</style>
      {item('list', 'Tento semestr')}
      {item('plan', 'Studijní plán')}
      {item('submissions', 'Odevzdávárny', open)}
    </nav>
  );
}
