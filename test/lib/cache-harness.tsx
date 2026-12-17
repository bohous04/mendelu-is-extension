// Scenarios for useCached, run in Chromium with an in-memory chrome.storage (see cache.test.ts).
import { render } from 'preact';
import { prefetch, useCached, type Cached } from '../../src/lib/cache';

const store: Record<string, unknown> = {};
const fail = { get: false, set: false };
type Listener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;
const listeners = new Set<Listener>();
(globalThis as any).chrome = {
  storage: {
    onChanged: { addListener: (l: Listener) => listeners.add(l), removeListener: (l: Listener) => listeners.delete(l) },
    local: {
      get: async (k: string) => {
        if (fail.get) throw new Error('Extension context invalidated.');
        return { [k]: store[k] };
      },
      set: async (o: Record<string, unknown>) => {
        if (fail.set) throw new Error('QUOTA_BYTES quota exceeded');
        Object.assign(store, o);
        const changes = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { newValue: v }]));
        for (const l of listeners) l(changes, 'local');
      },
    },
  },
};

let last: Cached<string>;
function Probe({ k, fetcher }: { k: string; fetcher: (signal: AbortSignal) => Promise<string> }) {
  last = useCached(k, fetcher, 60_000);
  return null;
}
const settle = () => new Promise((r) => setTimeout(r, 50));
const snap = () => ({ data: last.data, loading: last.loading, error: last.error && { name: last.error.constructor.name, message: last.error.message } });

/** Key A has cached data; switching to key B (nothing cached, fetch still running) must not show A's data. */
export async function keyChange() {
  store.A = { data: 'a', fetchedAt: Date.now() };
  const root = document.createElement('div');
  render(<Probe k="A" fetcher={async () => 'a-fresh'} />, root);
  await settle();
  const onA = snap();
  render(<Probe k="B" fetcher={() => new Promise<string>(() => undefined)} />, root);
  const rightAfter = snap();
  await settle();
  return { onA, rightAfter, settled: snap() };
}

/** Key C's fetch fails after key A had data: no data and the error of C. */
export async function keyChangeThenError() {
  store.A = { data: 'a', fetchedAt: Date.now() };
  const root = document.createElement('div');
  render(<Probe k="A" fetcher={async () => 'a-fresh'} />, root);
  await settle();
  render(<Probe k="C" fetcher={async () => Promise.reject(new Error('IS down'))} />, root);
  await settle();
  return snap();
}

export async function readFails() {
  fail.get = true;
  let fetched = false;
  const root = document.createElement('div');
  render(
    <Probe
      k="D"
      fetcher={async () => {
        fetched = true;
        return 'd';
      }}
    />,
    root,
  );
  await settle();
  fail.get = false;
  return { ...snap(), fetched };
}

export async function writeFails() {
  fail.set = true;
  const root = document.createElement('div');
  render(<Probe k="E" fetcher={async () => 'e-fresh'} />, root);
  await settle();
  fail.set = false;
  return { ...snap(), stored: 'E' in store };
}

/** Another writer stores a newer entry under the key: it shows without a fetch; an older one does not. */
export async function externalWrite() {
  store.F = { data: 'f', fetchedAt: Date.now() };
  const root = document.createElement('div');
  let fetches = 0;
  const fetcher = async () => {
    fetches++;
    return 'f-fetched';
  };
  render(<Probe k="F" fetcher={fetcher} />, root);
  await settle();
  await chrome.storage.local.set({ F: { data: 'f-newer', fetchedAt: Date.now() + 1000 } });
  await settle();
  const newer = snap();
  await chrome.storage.local.set({ F: { data: 'f-older', fetchedAt: 1 } });
  await settle();
  return { newer, older: snap(), fetches };
}

/**
 * A fetch that started before another writer stored a newer entry (a registration's re-read list)
 * must not replace it, on screen or in storage; a fetch started afterwards does.
 */
export async function staleFetchLoses() {
  let resolve!: (v: string) => void;
  let next = () => new Promise<string>((r) => (resolve = r));
  let last: Cached<string>;
  function P() {
    last = useCached('G', () => next(), 60_000);
    return null;
  }
  const root = document.createElement('div');
  render(<P />, root);
  await settle();
  await chrome.storage.local.set({ G: { data: 'g-registered', fetchedAt: Date.now() } });
  await settle();
  resolve('g-stale');
  await settle();
  const stale = { data: last!.data, loading: last!.loading, stored: (store.G as { data: string }).data };
  next = async () => 'g-later';
  last!.refresh();
  await settle();
  return { stale, later: { data: last!.data, stored: (store.G as { data: string }).data } };
}

/** A tab opened while its data is being prefetched waits for that load: one fetch, the tab shows its data. */
export async function joinsPrefetch() {
  let fetches = 0;
  let resolve!: (v: string) => void;
  const fetcher = () => {
    fetches++;
    return new Promise<string>((r) => (resolve = r));
  };
  const pre = prefetch('P', fetcher, 60_000, new AbortController().signal);
  await settle();
  const root = document.createElement('div');
  render(<Probe k="P" fetcher={fetcher} />, root);
  await settle();
  const during = snap();
  resolve('p-fresh');
  await settle();
  return { fetches, during, after: snap(), prefetched: await pre, stored: (store.P as { data: string }).data };
}

/** A fresh stored entry is not fetched again; a stale one is. */
export async function prefetchSkipsFresh() {
  let fetches = 0;
  const fetcher = async () => `q${++fetches}`;
  store.Q = { data: 'q-stored', fetchedAt: Date.now() };
  const fresh = await prefetch('Q', fetcher, 60_000, new AbortController().signal);
  store.R = { data: 'r-stored', fetchedAt: Date.now() - 120_000 };
  const stale = await prefetch('R', fetcher, 60_000, new AbortController().signal);
  const byTest = await prefetch('Q', fetcher, () => false, new AbortController().signal);
  return { fresh, stale, byTest, fetches };
}

/** Stopping the prefetch aborts its load when no tab waits for it, and leaves it running when one does. */
export async function stopPrefetch() {
  const signals: AbortSignal[] = [];
  const fetcher = (signal: AbortSignal) => {
    signals.push(signal);
    return new Promise<string>((resolve, reject) => {
      setTimeout(() => resolve('s-late'), 100);
      signal.addEventListener('abort', () => reject(signal.reason));
    });
  };
  const alone = new AbortController();
  const lone = prefetch('S', fetcher, 60_000, alone.signal).catch((e) => `rejected: ${e.name}`);
  await settle();
  alone.abort();
  const loneResult = await lone;

  const shared = new AbortController();
  const pre = prefetch('T', fetcher, 60_000, shared.signal).catch((e) => `rejected: ${e.name}`);
  await settle();
  const root = document.createElement('div');
  render(<Probe k="T" fetcher={fetcher} />, root);
  await settle();
  shared.abort();
  await new Promise((r) => setTimeout(r, 150));
  return { loneAborted: signals[0].aborted, loneResult, sharedAborted: signals[1].aborted, fetches: signals.length, tab: snap(), pre: await pre };
}
