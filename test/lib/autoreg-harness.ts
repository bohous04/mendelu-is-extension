// "Přihlásit automaticky" end to end in Chromium (see autoreg-flow.test.ts): the real scheduler, the real
// registration path and the real op queue, against a fake IS (a recording fetch stub) and an in-memory
// chrome.storage. Nothing here can reach IS.
import { readAutoreg, runAutoregOp, sendAutoregOp, type AutoregMessage } from '../../src/lib/autoreg';
import { defaultEnv, openingOf, startAutoreg } from '../../src/lib/autoreg-scheduler';
import { UID_KEY } from '../../src/lib/personal';

type Listener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;
const store: Record<string, unknown> = {};
const listeners = new Set<Listener>();
(globalThis as any).chrome = {
  storage: {
    local: {
      get: async (k: string | string[]) => Object.fromEntries((Array.isArray(k) ? k : [k]).map((x) => [x, structuredClone(store[x])])),
      remove: async (k: string) => void delete store[k],
      set: async (o: Record<string, unknown>) => {
        Object.assign(store, structuredClone(o));
        listeners.forEach((l) => l(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { newValue: v }])), 'local'));
      },
    },
    onChanged: { addListener: (l: Listener) => listeners.add(l), removeListener: (l: Listener) => listeners.delete(l) },
  },
  // The background script's part, in this page.
  runtime: { sendMessage: (m: AutoregMessage) => runAutoregOp(m) },
};

const UID = '123';
const REG_FROM = '2030-12-01T08:00';

/**
 * Arms term `id`, whose registration opens `leadMs` from the (shifted) clock's now, and runs the dashboard's
 * scheduler. IS lists `notYet` until the opening, `open` after it, and `after` once a register link came in.
 * Resolves when the term ended (or after `timeoutMs`) with every request IS saw and the stored state.
 */
export async function fromNotYetToOpen(notYet: string, open: string, after: string, id: string, leadMs: number, timeoutMs: number) {
  for (const k of Object.keys(store)) delete store[k];
  store[UID_KEY] = UID;
  const shift = openingOf({ regFrom: REG_FROM }) - leadMs - Date.now();
  const now = () => Date.now() + shift;
  const opening = openingOf({ regFrom: REG_FROM });
  const sent: { url: string; afterOpening: boolean }[] = [];
  let registered = false;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    sent.push({ url, afterOpening: now() >= opening });
    if (/_ihned=1/.test(url)) {
      registered = true;
      return new Response('<html><body>ok</body></html>');
    }
    return new Response(registered ? after : now() < opening ? notYet : open);
  }) as typeof fetch;

  const armed = await sendAutoregOp(UID, { op: 'arm', term: { termId: id, group: 'g', what: 'Předmět · Zkouška', when: 'út 17. 12.', regFrom: REG_FROM, isHref: 'https://is.mendelu.cz/' } }, now());
  const stop = startAutoreg(UID, { ...defaultEnv(), now });
  const until = Date.now() + timeoutMs;
  let state = 'armed';
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 100));
    state = (await readAutoreg(UID)).terms.find((t) => t.termId === id)?.state ?? 'gone';
    if (state !== 'armed' && state !== 'firing') break;
  }
  stop();
  return { armed: armed.ok, state, sent };
}
