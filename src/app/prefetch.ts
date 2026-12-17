// Loads every tab's data in the background once the dashboard is open, so switching to a tab shows its
// data at once instead of starting the IS requests then. It loads exactly what the tab would (the same
// Query: key, fetcher, freshness) and skips whatever is still fresh, so it costs IS nothing extra on a
// visit soon after the last one. Background IS requests yield to the visible tab's (see lib/is.ts).
import { prefetchQuery } from '../lib/cache';
import { SessionExpiredError } from '../lib/is';
import { notebookQuery } from '../lib/notebook';
import { currentUid } from '../lib/uid';
import { pragueNow } from '../lib/time';
import { termsQuery } from '../lib/terms';
import { campusQuery } from '../features/map/data';
import { sklubQuery, skmQuery } from '../features/menza/data';
import type { FeatureId } from '../features/registry';
import { lessonsQuery } from '../features/schedule/data';
import { lessonYear, mondayOf } from '../features/schedule/time';
import { assessmentsQuery, coreQuery, joinSubjects, submissionsQuery, syllabiQuery } from '../features/subjects/data';
import { boardQuery } from './board';

type Job = (signal: AbortSignal) => Promise<unknown>;

/** The menus are public and come from outside IS: no student id needed and nothing to yield to. */
const menzaJob: Job = (signal) => Promise.all([prefetchQuery(skmQuery, signal), prefetchQuery(sklubQuery, signal)]);

/** What each tab needs, in the order it needs it; later loads depend on earlier ones. */
export function tabJobs(uid: string): Record<FeatureId, Job> {
  const terms = (signal: AbortSignal) => prefetchQuery(termsQuery(uid), signal);
  return {
    rozvrh: async (signal) => {
      await terms(signal);
      await prefetchQuery(lessonsQuery(uid, lessonYear(mondayOf(pragueNow().date))), signal);
      await prefetchQuery(boardQuery(uid), signal);
    },
    // The term list is all the tab needs to show. Its extras (each registered term's detail, each blocked
    // term's reason: some twenty IS pages) load when the tab is opened, not on every visit ahead of time.
    zkousky: terms,
    predmety: async (signal) => {
      const core = await prefetchQuery(coreQuery(uid), signal);
      const notebook = await prefetchQuery(notebookQuery(uid), signal);
      await prefetchQuery(submissionsQuery(uid), signal);
      if (!core || !notebook) return;
      const subjects = joinSubjects(core.rows, notebook);
      await prefetchQuery(syllabiQuery(uid, subjects), signal);
      await prefetchQuery(assessmentsQuery(uid, subjects), signal);
    },
    menza: menzaJob,
    mapa: (signal) => prefetchQuery(campusQuery, signal),
  };
}

/** The tabs in the order to prefetch them: the visible one first (its own loads join), then the rest in nav order. */
export function prefetchOrder(visible: FeatureId, tabs: FeatureId[]): FeatureId[] {
  return [visible, ...tabs.filter((t) => t !== visible)];
}

/**
 * Data Saver or a 2G link: prefetching would spend the student's data on tabs they may never open.
 * Browsers without navigator.connection (Safari, the iOS app) report nothing, and prefetch runs there.
 */
export function prefetchAllowed(nav: { connection?: { saveData?: boolean; effectiveType?: string } } = navigator as never): boolean {
  const c = nav.connection;
  return !(c?.saveData || /2g$/.test(c?.effectiveType ?? ''));
}

/**
 * Runs the tabs' jobs in `order`, `limit` tabs at a time. A failed job is logged and the tab reports
 * the error itself when opened (it fetches again); an expired session stops everything, since every
 * further IS request would fail the same way.
 */
export async function runJobs(jobs: Record<string, Job>, order: string[], signal: AbortSignal, limit = 2): Promise<void> {
  let next = 0;
  // Aborted by the caller or by an expired session (AbortSignal.any is too new for the iOS 16.4 WebView).
  const stop = new AbortController();
  const both = stop.signal;
  if (signal.aborted) stop.abort();
  signal.addEventListener('abort', () => stop.abort());
  const worker = async () => {
    while (next < order.length && !both.aborted) {
      const tab = order[next++];
      try {
        await jobs[tab](both);
      } catch (e) {
        if (both.aborted) return;
        if (e instanceof SessionExpiredError) return stop.abort();
        console.warn(`IS Mendelu+: data záložky ${tab} se nepodařilo načíst předem`, e);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, order.length) }, worker));
}

// The visible tab's own loads start after its first render and a storage read; this head start puts
// them in flight (and counted as foreground) before background requests line up behind them.
const HEAD_START_MS = 1000;

/** Starts the prefetch for a dashboard opened on `visible`; returns a function that stops it. */
export function startPrefetch(visible: FeatureId, tabs: FeatureId[]): () => void {
  const ctrl = new AbortController();
  if (!prefetchAllowed()) return () => undefined;
  menzaJob(ctrl.signal).catch((e) => ctrl.signal.aborted || console.warn('IS Mendelu+: menu menzy se nepodařilo načíst předem', e));
  (async () => {
    const uid = await currentUid();
    await new Promise((resolve) => setTimeout(resolve, HEAD_START_MS));
    if (ctrl.signal.aborted) return;
    await runJobs(tabJobs(uid), prefetchOrder(visible, tabs), ctrl.signal);
  })().catch((e) => {
    // currentUid failed: the visible tab shows that error itself.
    if (!ctrl.signal.aborted) console.warn('IS Mendelu+: předběžné načtení neproběhlo', e);
  });
  return () => ctrl.abort();
}
