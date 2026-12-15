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

async function read<T>(key: string): Promise<Entry<T> | undefined> {
  const got = await chrome.storage.local.get(key);
  return got[key] as Entry<T> | undefined;
}

async function write<T>(key: string, data: T): Promise<Entry<T>> {
  const entry = { data, fetchedAt: Date.now() };
  await chrome.storage.local.set({ [key]: entry });
  return entry;
}

/**
 * Returns cached data immediately and refetches when it is older than maxAgeMs (or on refresh()).
 * A failed refetch keeps the cached data visible and reports the error alongside it.
 */
export function useCached<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>, maxAgeMs: number): Cached<T> {
  const [entry, setEntry] = useState<Entry<T> | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | undefined>();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    (async () => {
      const cached = await read<T>(key);
      if (ctrl.signal.aborted) return;
      if (cached) setEntry(cached);
      if (cached && tick === 0 && Date.now() - cached.fetchedAt < maxAgeMs) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const fresh = await write(key, await fetcher(ctrl.signal));
        if (!ctrl.signal.aborted) {
          setEntry(fresh);
          setError(undefined);
        }
      } catch (e) {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e : new Error(String(e)));
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    })();
    return () => ctrl.abort();
  }, [key, tick]);

  return { data: entry?.data, fetchedAt: entry?.fetchedAt, loading, error, refresh: () => setTick((t) => t + 1) };
}
