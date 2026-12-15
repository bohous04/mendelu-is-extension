// Scenarios for useCached, run in Chromium with an in-memory chrome.storage (see cache.test.ts).
import { render } from 'preact';
import { useCached, type Cached } from '../../src/lib/cache';

const store: Record<string, unknown> = {};
const fail = { get: false, set: false };
(globalThis as any).chrome = {
  storage: {
    local: {
      get: async (k: string) => {
        if (fail.get) throw new Error('Extension context invalidated.');
        return { [k]: store[k] };
      },
      set: async (o: Record<string, unknown>) => {
        if (fail.set) throw new Error('QUOTA_BYTES quota exceeded');
        Object.assign(store, o);
      },
    },
  },
};

let last: Cached<string>;
function Probe({ k, fetcher }: { k: string; fetcher: () => Promise<string> }) {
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
