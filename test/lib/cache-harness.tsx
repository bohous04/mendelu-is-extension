// Scenarios for useCached, run in Chromium with an in-memory chrome.storage (see cache.test.ts).
import { render } from 'preact';
import { flightsForTest, prefetch, useCached, useQuery, type Cached } from '../../src/lib/cache';

const store: Record<string, unknown> = {};
const fail = { get: false, set: false };
type Listener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;
const listeners = new Set<Listener>();
(globalThis as any).chrome = {
  storage: {
    onChanged: { addListener: (l: Listener) => listeners.add(l), removeListener: (l: Listener) => listeners.delete(l) },
    local: {
      get: async (k: string | string[]) => {
        if (fail.get) throw new Error('Extension context invalidated.');
        return Object.fromEntries((Array.isArray(k) ? k : [k]).filter((key) => key in store).map((key) => [key, store[key]]));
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

/**
 * The visible tab leaves while the prefetch still waits on the load it started: the rest of the load
 * yields to the newly visible tab again.
 */
export async function foregroundLeaves() {
  const fetcher = () => new Promise<string>(() => undefined);
  const root = document.createElement('div');
  render(<Probe k="U" fetcher={fetcher} />, root);
  await settle();
  const pre = new AbortController();
  void prefetch('U', fetcher, 60_000, pre.signal).catch(() => undefined);
  await settle();
  const joined = flightsForTest().find((f) => f.key === 'U');
  render(null, root);
  await settle();
  const after = flightsForTest().find((f) => f.key === 'U');
  pre.abort();
  await settle();
  return { joined, after, gone: !flightsForTest().some((f) => f.key === 'U') };
}

/** Refresh never waits for a load already in flight (a hung prefetch request): it starts a new one. */
export async function refreshRenews() {
  let fetches = 0;
  const fetcher = () => (++fetches === 1 ? new Promise<string>(() => undefined) : Promise.resolve(`v${fetches}`));
  store.V = { data: 'v-old', fetchedAt: 0 };
  const pre = new AbortController();
  void prefetch('V', fetcher, 60_000, pre.signal).catch(() => undefined);
  await settle();
  const root = document.createElement('div');
  render(<Probe k="V" fetcher={fetcher} />, root);
  await settle();
  const joined = snap();
  last.refresh();
  await settle();
  const refreshed = snap();
  pre.abort();
  render(null, root);
  return { joined, refreshed, fetches, stored: (store.V as { data: string }).data };
}

/** A prefetch load that fails gives the joined tab the same error. */
export async function errorReachesJoiner() {
  let reject!: (e: Error) => void;
  const fetcher = () => new Promise<string>((_, r) => (reject = r));
  const pre = prefetch('W', fetcher, 60_000, new AbortController().signal).catch((e) => `rejected: ${e.message}`);
  await settle();
  const root = document.createElement('div');
  render(<Probe k="W" fetcher={fetcher} />, root);
  await settle();
  reject(new Error('IS down'));
  await settle();
  const tab = snap();
  render(null, root);
  return { tab, pre: await pre };
}

/**
 * A personal entry is stored only while the storage still belongs to its student: not after a logout
 * purge (no owner) or once another student claimed it.
 */
export async function uidGuard() {
  const warn = console.warn;
  console.warn = () => undefined;
  const key = 'isplus:111:x';
  const run = async (owner: string | undefined) => {
    delete store[key];
    if (owner) store['isplus:uid'] = owner;
    else delete store['isplus:uid'];
    const shown = await prefetch(key, async () => `x-${owner}`, 60_000, new AbortController().signal);
    return { shown, stored: key in store };
  };
  const result = { same: await run('111'), other: await run('222'), purged: await run(undefined) };
  console.warn = warn;
  return result;
}

/**
 * A query whose stale entry is refreshed in the background (the exam terms): the stored data shows while the refresh
 * yields to the visible tab's requests; with nothing stored, or on the refresh button, the load is the tab's own.
 */
export async function staleInBackground() {
  const hang = () => new Promise<string>(() => undefined);
  const root = document.createElement('div');
  let probe!: Cached<string>;
  function Q({ k }: { k: string }) {
    probe = useQuery({ key: k, fetch: hang, fresh: 60_000, staleInBackground: true });
    return null;
  }
  store.W = { data: 'w-stale', fetchedAt: 0 };
  render(<Q k="W" />, root);
  await settle();
  const stale = { data: probe.data, loading: probe.loading, flight: flightsForTest().find((f) => f.key === 'W') };
  probe.refresh();
  await settle();
  const refreshed = flightsForTest().filter((f) => f.key === 'W');
  render(<Q k="W-empty" />, root);
  await settle();
  const empty = flightsForTest().find((f) => f.key === 'W-empty');
  render(null, root);
  await settle();
  return { stale, refreshed, empty };
}

function Custom({ k, fetcher, fresh }: { k: string; fetcher: (signal: AbortSignal) => Promise<string>; fresh: Parameters<typeof useCached>[2] }) {
  last = useCached(k, fetcher, fresh);
  return null;
}

/** An entry stored while the clock was wrong (fetched "a year from now") must not count as fresh until then. */
export async function futureEntry() {
  store.H = { data: 'h-skewed', fetchedAt: Date.now() + 365 * 86_400_000 };
  let fetches = 0;
  render(<Custom k="H" fetcher={async () => (++fetches, 'h-fresh')} fresh={60_000} />, document.createElement('div'));
  await settle();
  return { ...snap(), fetches };
}

/** Stored values that are not entries (an older version, a half-written value) are fetched again, not shown as data. */
export async function corruptEntries() {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries({ text: 'garbage', nothing: null, noTime: { data: 'x' }, badTime: { data: 'x', fetchedAt: 'yesterday' }, noData: { fetchedAt: Date.now() } })) {
    store.I = value;
    let fetches = 0;
    const root = document.createElement('div');
    render(<Custom k="I" fetcher={async () => (++fetches, 'i-fresh')} fresh={60_000} />, root);
    await settle();
    out[name] = { ...snap(), fetches };
    render(null, root);
  }
  return out;
}

/** A freshness test that cannot read the stored data (an older layout) is an error on screen, not an endless "loading". */
export async function freshnessThrows() {
  store.J = { data: 'j-old', fetchedAt: Date.now() };
  render(
    <Custom
      k="J"
      fetcher={async () => 'j-fresh'}
      fresh={() => {
        throw new TypeError("Cannot read properties of undefined (reading 'days')");
      }}
    />,
    document.createElement('div'),
  );
  await settle();
  return snap();
}
