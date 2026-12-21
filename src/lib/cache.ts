// Stale-while-revalidate cache in chrome.storage.local, so the dashboard shows the last known
// data instantly and refreshes in the background.
import { useEffect, useState } from 'preact/hooks';
import { markBackground, promoteToForeground } from './is';
import { storeForStudent } from './personal';
import { confirmedFor } from './uid';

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
  return asEntry<T>((await chrome.storage.local.get(key))[key]);
}

/**
 * The stored value as an entry, or undefined when it is not one (a half-written value, one an older version
 * stored in another shape): it is fetched again like a missing one, never shown.
 */
function asEntry<T>(v: unknown): Entry<T> | undefined {
  const e = v as Partial<Entry<T>> | null | undefined;
  return e && typeof e === 'object' && 'data' in e && typeof e.fetchedAt === 'number' && Number.isFinite(e.fetchedAt) ? (e as Entry<T>) : undefined;
}

type State<T> = { key: string; entry?: Entry<T>; error?: Error; loading: boolean };

const asError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));

/**
 * How long an entry counts as fresh: a maximum age in ms, or a test of when it was fetched and what it
 * holds (e.g. "today, and the menu covers today").
 */
export type Freshness = number | ((fetchedAt: number, now: number, data: any) => boolean);

/** An entry stamped later than this ahead of now was stored while the clock was wrong. */
const CLOCK_SKEW_MS = 60_000;

export const isFresh = <T,>(fresh: Freshness, entry: Entry<T>, now = Date.now()) =>
  // Never fresh until its time comes: the age of an entry stamped in the future would count as negative.
  entry.fetchedAt - now <= CLOCK_SKEW_MS && (typeof fresh === 'number' ? now - entry.fetchedAt < fresh : fresh(entry.fetchedAt, now, entry.data));

type Loaded<T> = { entry: Entry<T>; error?: StorageError };

/** The student a personal key (isplus:<uid>:<name>) belongs to; undefined for public keys. */
const keyOwner = (key: string) => /^isplus:(\d+):/.exec(key)?.[1];

/**
 * Fetches `key` and stores it, unless another writer stored a newer entry while the fetch ran (a
 * registration re-reads the term list): data fetched from before that must not replace it. Resolves to
 * the entry to show; a storage read failure comes along with the fresh data.
 *
 * A personal entry is stored only while the storage still belongs to its student: a response that arrives
 * after a logout purge (another tab showed the IS login) or after another student claimed the storage
 * would otherwise put the first student's data back on disk.
 */
async function fetchAndStore<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>, signal: AbortSignal): Promise<Loaded<T>> {
  const owner = keyOwner(key);
  // Under a provisional id (shown early, src/lib/uid.ts) the load goes to IS only once the header confirms it.
  if (owner !== undefined) await confirmedFor(owner);
  const startedAt = Date.now();
  const fresh: Entry<T> = { data: await fetcher(signal), fetchedAt: Date.now() };
  let stored: Entry<T> | undefined;
  try {
    stored = asEntry<T>((await chrome.storage.local.get(key))[key]);
  } catch (e) {
    return { entry: fresh, error: new StorageError(`Úložiště rozšíření nejde přečíst (${asError(e).message}). Obnov stránku.`) };
  }
  // An entry stamped in the future is not a newer write but one stored while the clock was wrong: it is replaced.
  if (stored && stored.fetchedAt > startedAt && stored.fetchedAt - Date.now() <= CLOCK_SKEW_MS) return { entry: stored };
  try {
    if (owner === undefined) await chrome.storage.local.set({ [key]: fresh });
    else if (!(await storeForStudent(owner, { [key]: fresh }))) console.warn('IS+: úložiště už patří jinému přihlášení, načtená data se neukládají');
  } catch (e) {
    // The fresh data is on screen already; only the next visit has to fetch it again.
    console.warn(`IS+: data se nepodařilo uložit do úložiště rozšíření (${asError(e).message})`);
  }
  return { entry: fresh };
}

type Flight = { promise: Promise<Loaded<unknown>>; ctrl: AbortController; fg: number; bg: number; background: boolean };

/**
 * Loads in progress, by key: a tab opened while its data is being prefetched waits for that load
 * instead of starting a second one. A load is aborted once nobody waits for it any more.
 */
const flights = new Map<string, Flight>();

/** Loads in progress, for tests: users and whether the load currently yields to the visible tab. */
export const flightsForTest = () => [...flights].map(([key, f]) => ({ key, fg: f.fg, bg: f.bg, background: f.background }));

function start<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>, background: boolean): Flight {
  const ctrl = new AbortController();
  if (background) markBackground(ctrl.signal);
  const flight: Flight = { promise: undefined as never, ctrl, fg: 0, bg: 0, background };
  flight.promise = fetchAndStore(key, fetcher, ctrl.signal).finally(() => {
    if (flights.get(key) === flight) flights.delete(key);
  });
  // A load nobody waits for any more is aborted; its rejection then has no listener.
  flight.promise.catch(() => undefined);
  flights.set(key, flight);
  return flight;
}

/**
 * Waits for the load of `key`, starting it unless one is in progress. `renew` (the tab's refresh button)
 * always starts a new load: a prefetch request already running may be the one that hangs. The older load
 * still finishes for whoever waits on it, and fetchAndStore keeps the newer entry.
 */
function join<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>, background: boolean, renew = false) {
  const existing = renew ? undefined : flights.get(key);
  const f = existing ?? start(key, fetcher, background);
  if (background) f.bg++;
  else f.fg++;
  if (!background && f.background) {
    f.background = false;
    promoteToForeground(f.ctrl.signal);
  }
  let released = false;
  return {
    promise: f.promise as Promise<Loaded<T>>,
    release: () => {
      if (released) return;
      released = true;
      if (background) f.bg--;
      else f.fg--;
      if (f.fg + f.bg === 0) {
        if (flights.get(key) === f) flights.delete(key);
        f.ctrl.abort();
      } else if (f.fg === 0 && !f.background) {
        // The visible tab closed but the prefetch still waits: the rest of the load yields again
        // (a request already running finishes as foreground).
        f.background = true;
        markBackground(f.ctrl.signal);
      }
    },
  };
}

/**
 * Brings `key` up to date in the background, as useCached would when the tab opens: nothing is fetched
 * when the stored entry is still fresh. Resolves to the data now stored (the fresh entry's, or the newly
 * fetched; undefined only when nothing was stored and the fetch produced undefined); a failed fetch
 * rejects, and the tab reports it when it is opened and fetches again.
 */
export function prefetch<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>, fresh: Freshness, signal: AbortSignal): Promise<T | undefined> {
  return load(key, fetcher, fresh, signal, true);
}

async function load<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>, fresh: Freshness, signal: AbortSignal, background: boolean): Promise<T | undefined> {
  const cached = asEntry<T>((await chrome.storage.local.get(key))[key]);
  if (cached && isFresh(fresh, cached)) return cached.data;
  if (signal.aborted) throw signal.reason;
  const flight = join(key, fetcher, background);
  const stop = () => flight.release();
  signal.addEventListener('abort', stop);
  try {
    return (await flight.promise).entry.data;
  } finally {
    signal.removeEventListener('abort', stop);
    flight.release();
  }
}

/**
 * What a tab loads through useCached: its key, fetcher and freshness, so the prefetch loads exactly the same.
 * staleInBackground: see UseOptions.
 */
export type Query<T> = { key: string; fetch: (signal: AbortSignal) => Promise<T>; fresh: Freshness; staleInBackground?: boolean };

/**
 * background: an extra on a view (a badge on many rows), loaded like a prefetch so it never holds up the view's own data.
 * staleInBackground: a stored entry that is no longer fresh is refreshed like a prefetch (the stored data stays on
 * screen meanwhile), for data kept fresh only briefly that would otherwise be fetched ahead of the view on almost
 * every visit. A first load with nothing stored, and the refresh button, stay the tab's own.
 */
export type UseOptions = { background?: boolean; staleInBackground?: boolean };

export const useQuery = <T,>(q: Query<T>, opts: UseOptions = {}): Cached<T> =>
  useCached(q.key, q.fetch, q.fresh, { staleInBackground: q.staleInBackground, ...opts });

export const prefetchQuery = <T,>(q: Query<T>, signal: AbortSignal): Promise<T | undefined> => prefetch(q.key, q.fetch, q.fresh, signal);

/**
 * The data of `q` for another query's fetch (one IS read shared by several queries): the stored entry while
 * fresh, else a load shared with whoever loads the same key, stored like a tab's. `background` as in prefetch.
 */
export const loadQuery = <T,>(q: Query<T>, signal: AbortSignal, background: boolean): Promise<T | undefined> =>
  load(q.key, q.fetch, q.fresh, signal, background);

/**
 * Returns cached data immediately and refetches when it is no longer fresh (or on refresh()).
 * A failed refetch keeps the cached data visible and reports the error alongside it. State belongs to
 * one key: when the key changes, nothing of the previous key's data or error is shown.
 */
export function useCached<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>, fresh: Freshness, opts: UseOptions = {}): Cached<T> {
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
        cached = asEntry<T>((await chrome.storage.local.get(key))[key]);
      } catch (e) {
        update({ error: new StorageError(`Úložiště rozšíření nejde přečíst (${asError(e).message}). Obnov stránku.`), loading: false });
        return;
      }
      try {
        if (cached && tick === 0 && isFresh(fresh, cached)) {
          update({ entry: cached, loading: false });
          return;
        }
      } catch (e) {
        // The freshness test could not read what is stored (an older layout of the data): reported, not an endless "loading".
        update({ error: asError(e), loading: false });
        return;
      }
      update({ entry: cached, loading: true });
      if (ctrl.signal.aborted) return;
      const background = !!opts.background || (!!opts.staleInBackground && cached !== undefined && tick === 0);
      const flight = join(key, fetcher, background, tick > 0);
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
      const next = asEntry<T>(changes[key]?.newValue);
      if (area !== 'local' || !next) return;
      setState((s) => (s.key === key && (!s.entry || next.fetchedAt > s.entry.fetchedAt) ? { ...s, entry: next, error: undefined } : s));
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, [key]);

  const s: State<T> = state.key === key ? state : { key, loading: true };
  return { data: s.entry?.data, fetchedAt: s.entry?.fetchedAt, loading: s.loading, error: s.error, refresh: () => setTick((t) => t + 1) };
}
