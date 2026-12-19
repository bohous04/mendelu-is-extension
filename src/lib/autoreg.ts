// "Přihlásit automaticky": the terms a student armed ahead of time, to be registered for the moment IS opens
// registration (the sending itself is src/lib/autoreg-scheduler.ts → src/lib/registration.ts).
//
// The list is stored per student (personalKey, so a logout or another student purges it) and every change goes
// through applyOp, one at a time, in ONE place for all dashboard tabs: the extension's background script (in the
// apps, the single page itself). Each op reads the stored list, checks it, writes it back before the next op starts,
// so two tabs can never both win the same claim. A tab may fire a term only after its claim moved the term from
// 'armed' to 'firing'; nothing ever moves it back to 'armed' except the tab that holds that claim, and only when
// nothing was sent.
import { personalKey, UID_KEY } from './personal';

/** armed: waiting for the opening. firing: one tab claimed it and is registering. The rest are final notices. */
export type ArmedState = 'armed' | 'firing' | 'done' | 'failed' | 'unknown' | 'missed';

export type ArmedTerm = {
  termId: string;
  /** subject|kind: IS allows one term per subject and kind, so only one can be armed per group. */
  group: string;
  /** 'Algoritmizace · Zkouška' */
  what: string;
  /** 'čt 17. 12. 13:00, Q07' */
  when: string;
  /** Prague wall time 'YYYY-MM-DDTHH:mm' when IS opens registration (Term.regFrom at arming). */
  regFrom: string;
  /** The term in IS, for a failure or an unknown result. */
  isHref: string;
  state: ArmedState;
  /** firing: when it was claimed; final states: when it ended. */
  at?: number;
  /** The page that claimed it (firing), which alone may record what happened or hand it back. */
  owner?: string;
  /** What happened, in a sentence (final states). */
  message?: string;
  /** IS's own words, when it gave any. */
  isMessage?: string;
};

/** Which tab polls IS right now: one at a time across tabs, taken over when the holder stops renewing it. */
export type Lease = { owner: string; until: number };

export type AutoregData = { terms: ArmedTerm[]; lease?: Lease };

export type AutoregOp =
  | { op: 'arm'; term: Pick<ArmedTerm, 'termId' | 'group' | 'what' | 'when' | 'regFrom' | 'isHref'> }
  | { op: 'disarm'; termId: string }
  /** Take or renew the poll lease. */
  | { op: 'lease'; owner: string }
  /** armed → firing, only for the lease holder. */
  | { op: 'claim'; owner: string; termId: string }
  /**
   * Compare-and-set: moves the term to `to` only from one of `from`; with `owner`, a firing term only for the page that
   * claimed it; with `firedBefore`, only a claim older than that (one whose page went away).
   */
  | { op: 'set'; termId: string; from: ArmedState[]; to: ArmedState; message?: string; isMessage?: string; owner?: string; firedBefore?: number }
  /** Removes a final notice the student closed. */
  | { op: 'dismiss'; termId: string };

export type AutoregResult = { ok: true; data: AutoregData } | { ok: false; error: string; data: AutoregData };

export const AUTOREG_MESSAGE = 'autoreg';
export type AutoregMessage = { type: typeof AUTOREG_MESSAGE; uid: string; op: AutoregOp; now: number };

export const autoregKey = (uid: string) => personalKey(uid, 'autoreg:v1');

/** How long a poll lease lasts without renewal: a closed or frozen tab's lease passes to another tab after this. */
export const LEASE_MS = 30_000;
/** Final notices the student never closed are dropped after this. */
const KEEP_FINAL_MS = 7 * 86_400_000;

export const isActive = (t: Pick<ArmedTerm, 'state'>) => t.state === 'armed' || t.state === 'firing';

const fail = (data: AutoregData, error: string): AutoregResult => ({ ok: false, error, data });

/** The list after `op` at `now`; never throws. Pure, so it can be tested and run in the background script. */
export function applyOp(before: AutoregData | undefined, op: AutoregOp, now: number): AutoregResult {
  const terms = (before?.terms ?? []).filter((t) => isActive(t) || now - (t.at ?? 0) < KEEP_FINAL_MS);
  const data: AutoregData = { terms, lease: before?.lease };
  const id = op.op === 'arm' ? op.term.termId : 'termId' in op ? op.termId : undefined;
  const i = terms.findIndex((t) => t.termId === id);
  const term = i >= 0 ? terms[i] : undefined;
  const put = (next: ArmedTerm): AutoregResult => ({ ok: true, data: { ...data, terms: terms.map((t, j) => (j === i ? next : t)) } });

  switch (op.op) {
    case 'arm': {
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(op.term.regFrom)) return fail(data, `Neplatný čas otevření „${op.term.regFrom}“.`);
      if (term && isActive(term)) return { ok: true, data };
      const other = terms.find((t) => isActive(t) && t.group === op.term.group);
      if (other) return fail(data, `Na tento předmět a druh už automatické přihlášení čeká (${other.when}).`);
      const armed: ArmedTerm = { ...op.term, state: 'armed' };
      return { ok: true, data: { ...data, terms: [...terms.filter((t) => t.termId !== op.term.termId), armed] } };
    }
    case 'disarm':
      if (!term) return { ok: true, data };
      if (term.state === 'firing') return fail(data, 'Přihlašování už běží, zrušit ho teď nejde.');
      return { ok: true, data: { ...data, terms: terms.filter((_, j) => j !== i) } };
    case 'lease':
      if (data.lease && data.lease.owner !== op.owner && data.lease.until > now) return fail(data, 'lease held');
      return { ok: true, data: { ...data, lease: { owner: op.owner, until: now + LEASE_MS } } };
    case 'claim':
      if (!data.lease || data.lease.owner !== op.owner || data.lease.until <= now) return fail(data, 'no lease');
      if (term?.state !== 'armed') return fail(data, 'not armed');
      return put({ ...term, state: 'firing', at: now, owner: op.owner });
    case 'set':
      if (!term || !op.from.includes(term.state)) return fail(data, 'state changed');
      if (op.owner !== undefined && term.state === 'firing' && term.owner !== op.owner) return fail(data, 'claimed by another page');
      if (op.firedBefore !== undefined && !(term.state === 'firing' && (term.at ?? 0) < op.firedBefore)) return fail(data, 'claim is recent');
      return put({ ...term, state: op.to, at: now, message: op.message, isMessage: op.isMessage });
    case 'dismiss':
      if (!term || isActive(term)) return { ok: true, data };
      return { ok: true, data: { ...data, terms: terms.filter((_, j) => j !== i) } };
  }
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Runs one op against chrome.storage, after every op sent before it has finished. Call it only from the one
 * place that serialises the ops for all tabs (the background script; the page itself in the apps). Nothing is
 * written once the storage belongs to another student or none (a logout purge): the op fails instead.
 */
export function runAutoregOp(msg: AutoregMessage): Promise<AutoregResult> {
  const run = async (): Promise<AutoregResult> => {
    const key = autoregKey(msg.uid);
    const got = await chrome.storage.local.get([key, UID_KEY]);
    const result = applyOp(got[key] as AutoregData | undefined, msg.op, msg.now);
    if (got[UID_KEY] !== msg.uid) return fail(result.data, 'Úložiště patří jinému přihlášení.');
    if (result.ok) {
      await chrome.storage.local.set({ [key]: result.data });
      // A logout purge that ran between the read and the write must not get the list back.
      if ((await chrome.storage.local.get(UID_KEY))[UID_KEY] !== msg.uid) await chrome.storage.local.remove(key);
    }
    return result;
  };
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}

export const isAutoregMessage = (m: unknown): m is AutoregMessage =>
  !!m && typeof m === 'object' && (m as AutoregMessage).type === AUTOREG_MESSAGE && typeof (m as AutoregMessage).uid === 'string' && !!(m as AutoregMessage).op;

/** Sends `op` to the one place that applies the ops (see runAutoregOp). Rejects when it cannot be reached. */
export async function sendAutoregOp(uid: string, op: AutoregOp, now = Date.now()): Promise<AutoregResult> {
  const msg: AutoregMessage = { type: AUTOREG_MESSAGE, uid, op, now };
  const r = (await chrome.runtime.sendMessage(msg)) as AutoregResult | { error: string } | undefined;
  if (!r || !('ok' in r)) throw new Error(`Automatické přihlášení: ${r && 'error' in r ? r.error : 'žádná odpověď'}`);
  return r;
}

export async function readAutoreg(uid: string): Promise<AutoregData> {
  const key = autoregKey(uid);
  return ((await chrome.storage.local.get(key))[key] as AutoregData | undefined) ?? { terms: [] };
}
