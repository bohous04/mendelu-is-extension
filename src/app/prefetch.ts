// Loads every tab's first screen of data in the background once the dashboard is open, so switching to a
// tab shows its data at once instead of starting the IS requests then. It loads what the tab loads first
// (the same Query: key, fetcher, freshness) and skips whatever is still fresh, so it costs IS nothing extra
// on a visit soon after the last one. Per-subject and per-term pages (dozens of IS requests) are left to
// the tab itself. Background IS requests yield to the visible tab's (see lib/is.ts).
import { prefetchQuery, type Query } from '../lib/cache';
import { SessionExpiredError } from '../lib/is';
import { notebookQuery } from '../lib/notebook';
import { currentUid } from '../lib/uid';
import { pragueNow } from '../lib/time';
import { termsQuery } from '../lib/terms';
import { campusQuery } from '../features/map/data';
import { sklubQuery, skmQuery } from '../features/menza/data';
import type { FeatureId } from '../features/registry';
import { lessonsQuery, teachingWeeksQuery, weekContext } from '../features/schedule/data';
import { addDays, lessonYear, mondayOf } from '../features/schedule/time';
import { coreQuery, submissionsQuery } from '../features/subjects/data';
import { boardQuery } from './board';

type Job = (signal: AbortSignal) => Promise<unknown>;

/** The menus are public and come from outside IS: no student id needed and nothing to yield to. */
const menzaJob: Job = (signal) => Promise.all([prefetchQuery(skmQuery, signal), prefetchQuery(sklubQuery, signal)]);

/** `q` only when nothing is stored: the tab shows what is stored at once and refreshes it itself when it is opened. */
const onceStored = <T,>(q: Query<T>): Query<T> => ({ ...q, fresh: Infinity });

/** What each tab needs, in the order it needs it; later loads depend on earlier ones. */
export function tabJobs(uid: string): Record<FeatureId, Job> {
  const terms = (signal: AbortSignal) => prefetchQuery(termsQuery(uid), signal);
  return {
    rozvrh: async (signal) => {
      await terms(signal);
      const monday = mondayOf(pragueNow().date);
      const lessons = await prefetchQuery(lessonsQuery(uid, lessonYear(monday)), signal);
      const context = weekContext(lessons, addDays(monday, 6));
      if (context?.studyId && context.periodId) await prefetchQuery(teachingWeeksQuery(uid, context.studyId, context.periodId), signal);
      await prefetchQuery(boardQuery(uid), signal);
    },
    // The term list is all the tab needs to show. Its extras (each registered term's detail, each blocked
    // term's reason: some twenty IS pages) load when the tab is opened, not on every visit ahead of time.
    zkousky: terms,
    // The subject list. Syllabi and assessments (one or two IS pages per subject, the assessments stale
    // after 20 minutes) load when the tab is opened. What is stored is left alone however old: these four pages
    // go stale in 20 minutes, so refreshing them ahead was most of what every open of the dashboard asked IS for.
    predmety: async (signal) => {
      await prefetchQuery(onceStored(coreQuery(uid)), signal);
      await prefetchQuery(onceStored(notebookQuery(uid)), signal);
      await prefetchQuery(onceStored(submissionsQuery(uid)), signal);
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
        console.warn(`IS+: data záložky ${tab} se nepodařilo načíst předem`, e);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, order.length) }, worker));
}

// The visible tab's own loads start after its first render and a storage read; this head start puts
// them in flight (and counted as foreground) before background requests line up behind them.
const HEAD_START_MS = 1000;

type PrefetchEnv = {
  doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
  /** navigator.locks where the browser has it: one dashboard prefetches at a time across tabs. */
  locks?: Pick<LockManager, 'request'>;
  uid: () => Promise<string>;
  allowed: () => boolean;
  headStartMs: number;
};

const defaultEnv = (): PrefetchEnv => ({
  doc: document,
  // Not in Firefox: there the page's LockManager cannot read the promise our callback returns from the content
  // script's sandbox ("Permission denied to access property "then""), so request() rejects and the lock is let go
  // at once. Firefox therefore takes the no-locks path.
  locks: typeof navigator !== 'undefined' && !(typeof ISPLUS_FIREFOX !== 'undefined' && ISPLUS_FIREFOX) ? navigator.locks : undefined,
  uid: currentUid,
  allowed: () => prefetchAllowed(),
  headStartMs: HEAD_START_MS,
});

/** Resolves once the page is visible: a restored session's background tabs prefetch only when looked at. */
function whenVisible(doc: PrefetchEnv['doc'], signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (doc.visibilityState === 'visible' || signal.aborted) return resolve();
    const done = () => {
      if (doc.visibilityState !== 'visible' && !signal.aborted) return;
      doc.removeEventListener('visibilitychange', done);
      signal.removeEventListener('abort', done);
      resolve();
    };
    doc.addEventListener('visibilitychange', done);
    signal.addEventListener('abort', done);
  });
}

/**
 * Starts the prefetch for a dashboard opened on `visible`; returns a function that stops it. Only a
 * visible page prefetches, and only one dashboard at a time (several open IS tabs would each load
 * everything); without navigator.locks every visible dashboard prefetches on its own.
 */
export function startPrefetch(visible: FeatureId, tabs: FeatureId[], env: PrefetchEnv = defaultEnv()): () => void {
  const ctrl = new AbortController();
  if (!env.allowed()) return () => undefined;
  const signal = ctrl.signal;
  const run = async () => {
    await whenVisible(env.doc, signal);
    if (signal.aborted) return;
    menzaJob(signal).catch((e) => signal.aborted || console.warn('IS+: menu menzy se nepodařilo načíst předem', e));
    const uid = await env.uid();
    await new Promise((resolve) => setTimeout(resolve, env.headStartMs));
    if (signal.aborted) return;
    await runJobs(tabJobs(uid), prefetchOrder(visible, tabs), signal);
  };
  const locked = env.locks
    ? env.locks.request('isplus-prefetch', { ifAvailable: true }, (lock) => (lock ? run() : undefined))
    : run();
  Promise.resolve(locked).catch((e) => {
    // currentUid failed: the visible tab shows that error itself.
    if (!signal.aborted) console.warn('IS+: předběžné načtení neproběhlo', e);
  });
  return () => ctrl.abort();
}
