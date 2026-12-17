// The background refresh of the IS page index (src/lib/ispages.ts), shared by the dashboard and the small
// search.js on classic IS pages; free of UI code so search.js stays small.
import { refreshIfDue } from '../lib/ispages';
import { currentUid } from '../lib/uid';

/** The refresh waits until the page itself has loaded what it needs. */
export const BACKGROUND_REFRESH_MS = 4000;

/** Rebuilds the index when it is older than a day; after a failure it waits an hour (refreshIfDue). */
export function refreshPagesInBackground(): void {
  currentUid()
    .then((uid) => refreshIfDue(uid))
    .catch((e) => console.warn('IS Mendelu+: seznam stránek IS se nepodařilo obnovit', e));
}
