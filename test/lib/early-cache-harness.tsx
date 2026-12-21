// One page load of the dashboard's data path, in Chromium with an in-memory chrome.storage and a stubbed cookie hash
// (see early-cache.test.ts): the document is still loading and the IS header arrives HEADER_MS later, as IS's ~1.3 s
// answer would. Records when the stored data shows, when IS is asked, and what is left in storage.
import { render } from 'preact';
import { useCached } from '../../src/lib/cache';
import { personalKey, UID_KEY } from '../../src/lib/personal';
import { SESSION_KEY } from '../../src/lib/session';
import { useStudentUid } from '../../src/lib/student';

const HEADER_MS = 300;
// printf synthetic-session | sha256sum
const H = 'c8462315c9a7e5a4901034b3643d119cc92c239f5b6b2ed3fb9bb45878b3f86d';

type Scenario = {
  /** What the background answers for this page's session cookie. */
  reply: unknown;
  /** The id in the IS header when it arrives; undefined: a page without one (the login form). */
  header: string | undefined;
};

export async function run({ reply, header }: Scenario) {
  const store: Record<string, unknown> = {
    [UID_KEY]: '111111',
    [SESSION_KEY]: { uid: '111111', hash: H },
    // Stale, so the view also refreshes it.
    [personalKey('111111', 'x')]: { data: 'cached-111111', fetchedAt: 1 },
    'menza:skm:v1': { data: 'menu', fetchedAt: 1 },
  };
  (globalThis as any).chrome = {
    runtime: { sendMessage: async () => reply },
    storage: {
      onChanged: { addListener: () => undefined, removeListener: () => undefined },
      local: {
        get: async (k: string | string[] | null) =>
          k === null ? { ...store } : Object.fromEntries((Array.isArray(k) ? k : [k]).filter((x) => x in store).map((x) => [x, store[x]])),
        set: async (o: Record<string, unknown>) => void Object.assign(store, o),
        remove: async (k: string | string[]) => (Array.isArray(k) ? k : [k]).forEach((x) => delete store[x]),
      },
    },
  };
  // The IS document is still arriving: no header yet.
  let ready: DocumentReadyState = 'loading';
  Object.defineProperty(document, 'readyState', { configurable: true, get: () => ready });

  const t0 = performance.now();
  const at = () => Math.round(performance.now() - t0);
  const shown: { at: number; uid?: string; data?: string; error?: string }[] = [];
  const fetches: { uid: string; at: number }[] = [];

  function Data({ uid }: { uid: string }) {
    const c = useCached(
      personalKey(uid, 'x'),
      async () => {
        fetches.push({ uid, at: at() });
        return `fresh-${uid}`;
      },
      60_000,
    );
    const last = shown[shown.length - 1];
    if (last?.uid !== uid || last?.data !== c.data) shown.push({ at: at(), uid, data: c.data });
    return null;
  }
  function View() {
    const { uid, error } = useStudentUid();
    if (error) shown.push({ at: at(), error: error.message });
    return uid ? <Data key={uid} uid={uid} /> : null;
  }
  render(<View />, document.createElement('div'));

  await new Promise((r) => setTimeout(r, HEADER_MS));
  const headerAt = at();
  if (header) {
    const info = document.createElement('div');
    info.className = 'user-info';
    info.innerHTML = `<a href="/auth/lide/clovek.pl?id=${header}">Student</a>`;
    document.body.append(info);
  }
  ready = 'interactive';
  document.dispatchEvent(new Event('DOMContentLoaded'));
  await new Promise((r) => setTimeout(r, 200));

  const cachedAt = shown.find((s) => s.data === 'cached-111111')?.at;
  return { headerAt, cachedAt, shown, fetches, storeKeys: Object.keys(store).sort(), session: store[SESSION_KEY] };
}
