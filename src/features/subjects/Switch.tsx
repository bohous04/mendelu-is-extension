// Tento semestr | Studijní plán | Odevzdávárny, in the page header of the three Předměty views.
import type { Submission } from './parse';
import { PLAN_PARAM, SUBMISSIONS_PARAM } from './plan';
import css from './switch.css';

export type SubjectsViewId = 'list' | 'plan' | 'submissions';

const HREF: Record<SubjectsViewId, string> = { list: '#predmety', plan: `#predmety:${PLAN_PARAM}`, submissions: `#predmety:${SUBMISSIONS_PARAM}` };

/**
 * `boxes`: the submission boxes for the count, undefined while they load or when that failed (no count then). The
 * view loads them, not the switch: it is remounted when the skeleton gives way to the list, which aborted a load of
 * its own and sent it again.
 */
export function SubjectsSwitch({ boxes, current }: { boxes: Submission[] | undefined; current: SubjectsViewId }) {
  const open = boxes?.filter((s) => s.state === 'open').length;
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
