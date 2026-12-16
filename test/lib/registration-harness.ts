// Scenarios for src/lib/registration.ts, run in Chromium (see registration.test.ts) with a recording
// fetch stub and an in-memory chrome.storage: nothing here can reach IS.
import { changeRegistration, RegistrationBusyError, TermListChangedError, type RegistrationAction, type RegistrationOutcome } from '../../src/lib/registration';
import { parseTermList, termsKey, type Term } from '../../src/lib/terms';

const store: Record<string, unknown> = {};
(globalThis as any).chrome = {
  storage: {
    local: {
      get: async (k: string) => ({ [k]: store[k] }),
      set: async (o: Record<string, unknown>) => void Object.assign(store, o),
    },
  },
};

/** What the stub answers: a page, an HTTP status, or no answer at all (network error, blocked). */
export type Reply = { status?: number; body?: string; throws?: boolean; wait?: number };

let sent: string[] = [];
/** The cache mode of each request, in the order of `sent`. */
let caches: string[] = [];
/** IS answers the list reads in turn with `lists` (the check before sending, then the re-read); the last one repeats. */
function stub(mutation: Reply, ...lists: Reply[]) {
  sent = [];
  caches = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    sent.push(url);
    caches.push(init?.cache ?? 'default');
    const r = /_ihned=1/.test(url) ? mutation : lists.length > 1 ? lists.shift()! : lists[0];
    if (r.wait) await new Promise((ok) => setTimeout(ok, r.wait));
    if (r.throws) throw new TypeError('Failed to fetch');
    return new Response(r.body ?? '', { status: r.status ?? 200 });
  }) as typeof fetch;
}

const termIn = (html: string, id: string): Term => {
  const l = parseTermList(new DOMParser().parseFromString(html, 'text/html'));
  return [...l.registered, ...l.available, ...l.blocked].find((t) => t.id === id)!;
};

const UID = '123';
type Result = { outcome: Record<string, unknown>; sent: string[]; caches: string[]; stored: string[] | undefined };

function summary(o: RegistrationOutcome | { thrown: string; busy: boolean; changed: boolean }): Record<string, unknown> {
  if ('thrown' in o) return o;
  return {
    kind: o.kind,
    isMessage: 'isMessage' in o ? o.isMessage : undefined,
    registered: 'list' in o ? o.list.registered.map((t) => t.id) : undefined,
    signedOut: 'signedOut' in o ? o.signedOut : undefined,
    answered: 'answered' in o ? o.answered : undefined,
  };
}

async function attempt(term: Term, action: RegistrationAction) {
  try {
    return summary(await changeRegistration(UID, term, action));
  } catch (e) {
    return summary({ thrown: (e as Error).message, busy: e instanceof RegistrationBusyError, changed: e instanceof TermListChangedError });
  }
}

const result = async (outcome: Record<string, unknown>): Promise<Result> => ({
  outcome,
  sent: [...sent],
  caches: [...caches],
  stored: (store[termsKey(UID)] as { data: { registered: Term[] } } | undefined)?.data.registered.map((t) => t.id),
});

/**
 * One confirmed change of the term `id` from the page `before` (what the student saw). IS answers the
 * check before sending with `now` (by default the same page), the link with `mutation`, the re-read with `after`.
 */
export async function run(before: string, id: string, action: RegistrationAction, mutation: Reply, after: Reply, now: Reply = { body: before }): Promise<Result> {
  delete store[termsKey(UID)];
  stub(mutation, now, after);
  return result(await attempt(termIn(before, id), action));
}

/** The stored link was changed after parsing (here: a watchdog parameter added). */
export async function tampered(before: string, id: string, action: RegistrationAction): Promise<Result> {
  stub({}, {});
  const t = termIn(before, id);
  return result(await attempt({ ...t, oneClick: t.oneClick && { ...t.oneClick, url: `${t.oneClick.url};aktivace=1` } }, action));
}

/** A second click while the first change is still waiting for IS. */
export async function twice(before: string, id: string, after: string): Promise<{ first: Record<string, unknown>; second: Record<string, unknown>; sent: string[] }> {
  stub({ body: '', wait: 100 }, { body: before }, { body: after });
  const t = termIn(before, id);
  const first = attempt(t, 'register');
  const second = await attempt(t, 'register');
  return { first: await first, second, sent: [...sent] };
}
