// Stale-while-revalidate cache in chrome.storage.local, so the dashboard shows the last known
// data instantly and refreshes in the background.
import { useEffect, useState } from 'preact/hooks';
import { markBackground, promoteToForeground } from './is';

type Entry<T> = { data: T; fetchedAt: number };

export type Cached<T> = {
  data: T | undefined;
  fetchedAt: number | undefined;
  loading: boolean;
  error: Error | undefined;
  refresh: () => void;
};

/** chrome.storage could not be read, typically because the extension was updated while this tab stayed open. */
export class StorageError extends Error {}

// personalKey lives in personal.ts (no UI code, for the small search.js); re-exported for the features.
export { personalKey } from './personal';

/** What useCached last stored under `key` and when it was fetched, without fetching; undefined when nothing is stored. */
export async function readCached<T>(key: string): Promise<Entry<T> | undefined> {
  return (await chrome.storage.local.get(key))[key] as Entry<T> | undefined;
}

type State<T> = { key: string; entry?: Entry<T>; error?: Error; loading: boolean };

const asError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));

/** How long an entry counts as fresh: a maximum age in ms, or a test of when it was fetched (e.g. "today"). */
export type Freshness = number | ((fetchedAt: number, now: number) => boolean);

export const isFresh = (fresh: Freshness, fetchedAt: number, now = Date.now()) =>
  typeof fresh === 'number' ? now - fetchedAt < fresh : fresh(fetchedAt, now);

type Loaded<T> = { entry: Entry<T>; error?: StorageError };

/**
 * Fetches `key` and stores it, unless another writer stored a newer entry while the fetch ran (a
 * registration re-reads the term list): data fetched from before that must not replace it. Resolves to
 * the entry to show; a storage read failure comes along with the fresh data.
 */
async function fetchAndStore<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>, signal: AbortSignal): Promise<Loaded<T>> {
  const startedAt = Date.now();
  const fresh: Entry<T> = { data: await fetcher(signal), fetchedAt: Date.now() };
  let stored: Entry<T> | undefined;
  try {
    stored = (await chrome.storage.local.get(key))[key] as Entry<T> | undefined;
  } catch (e) {
    return { entry: fresh, error: new StorageError(`Úložiště rozšíření nejde přečíst (${asError(e).message}). Obnov stránku.`) };
  }
  if (stored && stored.fetchedAt > startedAt) return { entry: stored };
  try {
    await chrome.storage.local.set({ [key]: fresh });
  } catch (e) {
    // The fresh data is on screen already; only the next visit has to fetch it again.
    console.warn(`IS Mendelu+: data se nepodařilo uložit do úložiště rozšíření (${asError(e).message})`);
  }
  return { entry: fresh };
}

type Flight = { promise: Promise<Loaded<unknown>>; ctrl: AbortController; users: number; background: boolean };

/**
 * Loads in progress, by key: a tab opened while its data is being prefetched waits for that load
 * instead of starting a second one. A load is aborted once nobody waits for it any more.
 */
const flights = new Map<string, Flight>();

function join<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>, background: boolean) {
  let flight = flights.get(key);
  if (!flight) {
    const ctrl = new AbortController();
    if (background) markBackground(ctrl.signal);
    const promise = fetchAndStore(key, fetcher, ctrl.signal).finally(() => {
      if (flights.get(key) === flight) flights.delete(key);
    });
    // A load nobody waits for any more is aborted; its rejection then has no listener.
    promise.catch(() => undefined);
    flight = { promise, ctrl, users: 0, background };
    flights.set(key, flight);
  } else if (flight.background && !background) {
    flight.background = false;
    promoteToForeground(flight.ctrl.signal);
  }
  const f = flight;
  f.users++;
  let released = false;
  return {
    promise: f.promise as Promise<Loaded<T>>,
    release: () => {
      if (released) return;
      released = true;
      if (--f.users === 0 && flights.get(key) === f) {
        flights.delete(key);
        f.ctrl.abort();
      }
    },
  };
}

/**
 * Brings `key` up to date in the background, as useCached would when the tab opens: nothing happens
 * when the stored entry is still fresh. Resolves to the stored data (undefined when skipped as fresh);
 * a failed fetch rejects, and the tab reports it when it is opened and fetches again.
 */
export async function prefetch<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>, fresh: Freshness, signal: AbortSignal): Promise<T | undefined> {
  const cached = (await chrome.storage.local.get(key))[key] as Entry<T> | undefined;
  if (cached && isFresh(fresh, cached.fetchedAt)) return cached.data;
  if (signal.aborted) throw signal.reason;
  const flight = join(key, fetcher, true);
  const stop = () => flight.release();
  signal.addEventListener('abort', stop);
  try {
    return (await flight.promise).entry.data;
  } finally {
    signal.removeEventListener('abort', stop);
    flight.release();
  }
}

/** What a tab loads through useCached: its key, fetcher and freshness, so the prefetch loads exactly the same. */
export type Query<T> = { key: string; fetch: (signal: AbortSignal) => Promise<T>; fresh: Freshness };

export const useQuery = <T,>(q: Query<T>): Cached<T> => useCached(q.key, q.fetch, q.fresh);

export const prefetchQuery = <T,>(q: Query<T>, signal: AbortSignal): Promise<T | undefined> => prefetch(q.key, q.fetch, q.fresh, signal);

/**
 * Returns cached data immediately and refetches when it is no longer fresh (or on refresh()).
 * A failed refetch keeps the cached data visible and reports the error alongside it. State belongs to
 * one key: when the key changes, nothing of the previous key's data or error is shown.
 */
export function useCached<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>, fresh: Freshness): Cached<T> {
  const [state, setState] = useState<State<T>>({ key, loading: true });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    let release: (() => void) | undefined;
    const update = (patch: Partial<State<T>>) => {
      if (ctrl.signal.aborted) return;
      setState((s) => ({ ...(s.key === key ? s : { key, loading: true }), ...patch }));
    };
    (async () => {
      let cached: Entry<T> | undefined;
      try {
        cached = (await chrome.storage.local.get(key))[key] as Entry<T> | undefined;
      } catch (e) {
        update({ error: new StorageError(`Úložiště rozšíření nejde přečíst (${asError(e).message}). Obnov stránku.`), loading: false });
        return;
      }
      if (cached && tick === 0 && isFresh(fresh, cached.fetchedAt)) {
        update({ entry: cached, loading: false });
        return;
      }
      update({ entry: cached, loading: true });
      if (ctrl.signal.aborted) return;
      const flight = join(key, fetcher, false);
      release = flight.release;
      let loaded: Loaded<T>;
      try {
        loaded = await flight.promise;
      } catch (e) {
        update({ error: asError(e), loading: false });
        return;
      }
      update({ entry: loaded.entry, error: loaded.error, loading: false });
    })();
    return () => {
      ctrl.abort();
      release?.();
    };
  }, [key, tick]);

  // A newer entry stored by someone else (a confirmed registration re-reads the term list) shows at once.
  useEffect(() => {
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      const next = changes[key]?.newValue as Entry<T> | undefined;
      if (area !== 'local' || !next) return;
      setState((s) => (s.key === key && (!s.entry || next.fetchedAt > s.entry.fetchedAt) ? { ...s, entry: next, error: undefined } : s));
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, [key]);

  const s: State<T> = state.key === key ? state : { key, loading: true };
  return { data: s.entry?.data, fetchedAt: s.entry?.fetchedAt, loading: s.loading, error: s.error, refresh: () => setTick((t) => t + 1) };
}
