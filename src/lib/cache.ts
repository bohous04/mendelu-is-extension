// Stale-while-revalidate cache in chrome.storage.local, so the dashboard shows the last known
// data instantly and refreshes in the background.
import { useEffect, useState } from 'preact/hooks';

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

/**
 * The storage key of anything read from IS about the signed-in student. Every such key goes through
 * here, so a second student signing in on the same browser never sees the first one's data.
 */
export function personalKey(uid: string, name: string): string {
  if (!/^\d+$/.test(uid)) throw new Error(`personalKey: neplatné id studenta „${uid}“`);
  return `isplus:${uid}:${name}`;
}

/** What useCached last stored under `key` and when it was fetched, without fetching; undefined when nothing is stored. */
export async function readCached<T>(key: string): Promise<Entry<T> | undefined> {
  return (await chrome.storage.local.get(key))[key] as Entry<T> | undefined;
}

type State<T> = { key: string; entry?: Entry<T>; error?: Error; loading: boolean };

const asError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));

/**
 * Returns cached data immediately and refetches when it is older than maxAgeMs (or on refresh()).
 * A failed refetch keeps the cached data visible and reports the error alongside it. State belongs to
 * one key: when the key changes, nothing of the previous key's data or error is shown.
 */
export function useCached<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>, maxAgeMs: number): Cached<T> {
  const [state, setState] = useState<State<T>>({ key, loading: true });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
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
      if (cached && tick === 0 && Date.now() - cached.fetchedAt < maxAgeMs) {
        update({ entry: cached, loading: false });
        return;
      }
      update({ entry: cached, loading: true });
      const startedAt = Date.now();
      let fresh: Entry<T>;
      try {
        fresh = { data: await fetcher(ctrl.signal), fetchedAt: Date.now() };
      } catch (e) {
        update({ error: asError(e), loading: false });
        return;
      }
      // Another writer may have stored a newer entry while this fetch ran (a registration re-reads the
      // term list): data fetched from before that must not replace it.
      let stored: Entry<T> | undefined;
      try {
        stored = (await chrome.storage.local.get(key))[key] as Entry<T> | undefined;
      } catch (e) {
        update({ entry: fresh, error: new StorageError(`Úložiště rozšíření nejde přečíst (${asError(e).message}). Obnov stránku.`), loading: false });
        return;
      }
      if (stored && stored.fetchedAt > startedAt) {
        update({ entry: stored, error: undefined, loading: false });
        return;
      }
      update({ entry: fresh, error: undefined, loading: false });
      try {
        await chrome.storage.local.set({ [key]: fresh });
      } catch (e) {
        // The fresh data is on screen already; only the next visit has to fetch it again.
        console.warn(`IS Mendelu+: data se nepodařilo uložit do úložiště rozšíření (${asError(e).message})`);
      }
    })();
    return () => ctrl.abort();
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
