// Order and wording of the submission boxes' view.
import { daysUntil, isoDeadline } from './data';
import type { Submission } from './parse';
import { plural } from './ui';

/** The deadline as Prague wall time; a bare date runs to the end of its day. undefined when IS's text is no date. */
export function deadlineAt(deadline: string): string | undefined {
  const iso = isoDeadline(deadline);
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return `${iso}T23:59`;
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(iso) ? iso : undefined;
}

export type TimeLeft = { text: string; urgency: 'now' | 'later' | 'past' };

/** Time from `now` (Prague 'YYYY-MM-DDTHH:MM') to the deadline; past only once the deadline's own minute is over. */
export function timeLeft(deadline: string, now: string): TimeLeft | undefined {
  const at = deadlineAt(deadline);
  if (!at) return undefined;
  const minutes = Math.round((Date.parse(`${at}Z`) - Date.parse(`${now.slice(0, 16)}Z`)) / 60_000);
  if (minutes < 0) return { text: 'termín už minul', urgency: 'past' };
  if (minutes < 60) return { text: minutes === 0 ? 'končí teď' : `zbývá ${minutes} min`, urgency: 'now' };
  if (minutes < 24 * 60) return { text: `zbývá ${Math.floor(minutes / 60)} h`, urgency: 'now' };
  const days = daysUntil(at, now);
  return { text: days === 1 ? 'zítra' : `za ${days} ${plural(days, 'den', 'dny', 'dní')}`, urgency: minutes <= 48 * 60 ? 'now' : 'later' };
}

export type SubmissionGroups = { open: Submission[]; submitted: Submission[]; closed: Submission[] };

/** As IS sorts the boxes into its three tables; open ones by the nearest deadline, the others by the latest. A box without a readable deadline goes last. */
export function groupSubmissions(list: Submission[]): SubmissionGroups {
  const of = (state: Submission['state'], dir: 1 | -1) =>
    list
      .filter((s) => s.state === state)
      .map((s) => ({ s, at: deadlineAt(s.deadline) }))
      .sort((a, b) => (a.at && b.at ? dir * a.at.localeCompare(b.at) : Number(!a.at) - Number(!b.at)))
      .map(({ s }) => s);
  return { open: of('open', 1), submitted: of('submitted', -1), closed: of('closed', -1) };
}
