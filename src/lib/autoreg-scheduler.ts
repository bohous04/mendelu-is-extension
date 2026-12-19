// Runs "Přihlásit automaticky" in an open dashboard: waits for the opening of each armed term's registration,
// then reads the term list until IS offers its one-click link and registers through changeRegistration, the
// same single path as the student's own click, with all its checks (fresh re-read, held kind, one at a time,
// verified by a re-read, never resent).
//
// Polling, modest on purpose (IS is shared by the whole university): from LEAD_MS before the opening, one read
// every FAST_MS for FAST_FOR_MS, then every SLOW_MS until GIVE_UP_MS after the opening, never two at once. With
// several dashboard tabs open, only the tab holding the lease (autoreg.ts) reads; a term is sent only by the
// tab whose claim moved it from 'armed' to 'firing'.
//
// Time: the client clock (Date.now()). The code has no server-time offset; LEAD_MS absorbs a few seconds of
// drift, and a term IS opens earlier than the clock says is registered as soon as a read shows it open. Every
// timer is recomputed from Date.now() when it fires, never counted, so throttled or sleeping tabs catch up.
import { isActive, readAutoreg, sendAutoregOp, autoregKey, type ArmedState, type ArmedTerm, type AutoregData, type AutoregOp, type AutoregResult } from './autoreg';
import { SessionExpiredError } from './is';
import { changeRegistration, storeTermList, TermListChangedError, type RegistrationOutcome } from './registration';
import { fetchTermList, type Term, type TermList } from './terms';
import { pragueEpoch, wallDate } from './time';

export const LEAD_MS = 5_000;
export const FAST_MS = 2_000;
export const FAST_FOR_MS = 2 * 60_000;
export const SLOW_MS = 10_000;
export const GIVE_UP_MS = 10 * 60_000;
/** A claim with no result after this long: the tab that took it was closed mid-way. */
export const STALE_FIRING_MS = 5 * 60_000;
const READ_TIMEOUT_MS = 15_000;
/** The longest single sleep: a timer delayed by sleep or throttling looks at the clock again soon after. */
const MAX_SLEEP_MS = 30_000;

export type SchedulerEnv = {
  now: () => number;
  read: (uid: string) => Promise<AutoregData>;
  send: (uid: string, op: AutoregOp, now: number) => Promise<AutoregResult>;
  fetchList: () => Promise<TermList>;
  register: (uid: string, term: Term) => Promise<RegistrationOutcome>;
  storeList: (uid: string, list: TermList) => Promise<void>;
  /** Calls `wake` when the stored list changes or the page becomes visible again; returns the unsubscribe. */
  subscribe: (uid: string, wake: () => void) => () => void;
};

export const defaultEnv = (): SchedulerEnv => ({
  now: () => Date.now(),
  read: readAutoreg,
  send: sendAutoregOp,
  // A hung read must not hold the lease past LEASE_MS (another page would then read at the same time).
  fetchList: () => fetchTermList(AbortSignal.timeout(READ_TIMEOUT_MS), { cache: 'no-store' }),
  register: (uid, term) => changeRegistration(uid, term, 'register'),
  storeList: storeTermList,
  subscribe: (uid, wake) => {
    const key = autoregKey(uid);
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && key in changes) wake();
    };
    const onVisible = () => document.visibilityState === 'visible' && wake();
    chrome.storage.onChanged.addListener(onChanged);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      chrome.storage.onChanged.removeListener(onChanged);
      document.removeEventListener('visibilitychange', onVisible);
    };
  },
});

export const openingOf = (t: Pick<ArmedTerm, 'regFrom'>) => pragueEpoch(t.regFrom);

const subjectOf = (t: Pick<Term, 'code' | 'subject'>) => t.code || t.subject;

const shortStart = (start: string) => {
  const d = wallDate(start);
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};

type Decision = { fire: Term } | { end: ArmedState; message: string } | 'wait';

/** What the list read now means for an armed term; `opened`: the opening time has passed. */
export function decide(list: TermList, a: Pick<ArmedTerm, 'termId'>, opened: boolean): Decision {
  const t = [...list.registered, ...list.available, ...list.blocked].find((x) => x.id === a.termId);
  if (!t) return { end: 'failed', message: 'Termín už v seznamu termínů v IS není.' };
  if (list.registered.includes(t)) return { end: 'done', message: 'Na termínu už jsi, podle seznamu termínů v IS.' };
  // The rule of holdsTerm (features/exams/overview.ts) and of registration.ts: any held term of the kind.
  const held = list.registered.find((r) => subjectOf(r) === subjectOf(t) && r.kind === t.kind);
  if (held) return { end: 'failed', message: `Máš jiný termín téhož druhu (${shortStart(held.start)}), na tenhle tě IS+ nepřihlásí.` };
  if (list.available.includes(t) && t.oneClick?.action === 'register') return { fire: t };
  if (opened && t.capacity !== undefined && t.taken !== undefined && t.taken >= t.capacity) return { end: 'failed', message: 'Termín je plný.' };
  return 'wait';
}

/** The notice for what changeRegistration reported; the link was sent, so the term never goes back to 'armed'. */
export function outcomeNotice(o: RegistrationOutcome): { to: ArmedState; message: string; isMessage?: string } {
  switch (o.kind) {
    case 'done':
      return { to: 'done', message: 'IS tě má na termínu, ověřeno v seznamu termínů.' };
    case 'failed':
      return { to: 'failed', message: o.answered ? 'V seznamu termínů v IS na něm nejsi.' : 'IS na požadavek neodpověděl a v seznamu termínů na něm nejsi.', isMessage: o.isMessage };
    case 'expired':
      return { to: 'failed', message: 'Přihlášení do IS vypršelo, IS nic nezměnil.' };
    case 'unverified':
      return { to: 'unknown', message: 'Nepodařilo se ověřit, jestli to prošlo.', isMessage: o.isMessage };
  }
}

/** Starts the scheduler for `uid` in this page; returns the function that stops it. */
export function startAutoreg(uid: string, env: SchedulerEnv = defaultEnv()): () => void {
  const owner = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let again = false;
  let lastPoll = -Infinity;
  // A term whose window ended before this page started was missed (no page was polling); otherwise this page gives up on it.
  const startedAt = env.now();
  /** Terms whose link this page may have sent: never sent again from here, whatever the storage says. */
  const sent = new Set<string>();

  const send = (op: AutoregOp) => env.send(uid, op, env.now());

  const wake = () => {
    if (stopped) return;
    clearTimeout(timer);
    timer = undefined;
    if (running) again = true;
    else void tick();
  };

  async function tick() {
    running = true;
    let next: number | undefined;
    try {
      next = await step();
    } catch (e) {
      console.warn('IS+: automatické přihlášení', e);
      next = env.now() + SLOW_MS;
    }
    running = false;
    if (stopped) return;
    if (again) {
      again = false;
      return wake();
    }
    if (next !== undefined) timer = setTimeout(wake, Math.min(Math.max(next - env.now(), 0), MAX_SLEEP_MS));
  }

  /** One look at the armed terms; returns when to look next (undefined: when the stored list changes). */
  async function step(): Promise<number | undefined> {
    const now = env.now();
    const active = (await env.read(uid)).terms.filter(isActive);
    if (!active.length) return undefined;
    let due = now + MAX_SLEEP_MS;

    for (const t of active.filter((x) => x.state === 'firing')) {
      const staleAt = (t.at ?? 0) + STALE_FIRING_MS;
      if (now < staleAt) due = Math.min(due, staleAt);
      else
        await send({
          op: 'set',
          termId: t.termId,
          from: ['firing'],
          to: 'unknown',
          firedBefore: now - STALE_FIRING_MS + 1,
          message: 'Přihlašování se nedokončilo, stránka se nejspíš zavřela.',
        });
    }

    const waiting: ArmedTerm[] = [];
    for (const t of active.filter((x) => x.state === 'armed')) {
      const open = openingOf(t);
      if (now >= open + GIVE_UP_MS) {
        const missed = startedAt >= open + GIVE_UP_MS;
        await send({
          op: 'set',
          termId: t.termId,
          from: ['armed'],
          to: missed ? 'missed' : 'failed',
          message: missed ? 'Když se přihlašování otevíralo, stránka s IS+ nebyla otevřená.' : 'Do 10 minut od otevření IS termín k přihlášení nenabídl.',
        });
      } else if (now >= open - LEAD_MS) waiting.push(t);
      else due = Math.min(due, open - LEAD_MS);
    }
    if (!waiting.length) return due;

    const interval = waiting.some((t) => now - openingOf(t) < FAST_FOR_MS) ? FAST_MS : SLOW_MS;
    if (now - lastPoll >= interval) {
      const lease = await send({ op: 'lease', owner });
      if (lease.ok) await poll(waiting);
      // Counted from the end of the read: a slow IS is read less often, never back to back.
      lastPoll = env.now();
    }
    // A page without the lease keeps the same pace, ready to take over when the holder stops renewing it.
    return Math.min(due, lastPoll + interval);
  }

  async function poll(waiting: ArmedTerm[]) {
    let list: TermList;
    try {
      list = await env.fetchList();
    } catch (e) {
      if (!(e instanceof SessionExpiredError)) {
        console.warn('IS+: automatické přihlášení: seznam termínů se nepodařilo načíst', e);
        return;
      }
      for (const t of waiting) await send({ op: 'set', termId: t.termId, from: ['armed'], to: 'failed', message: 'Přihlášení do IS vypršelo. Přihlas se znovu a zapni automatické přihlášení ještě jednou.' });
      return;
    }
    let changed = false;
    for (const t of waiting) {
      const d = decide(list, t, env.now() >= openingOf(t));
      if (d === 'wait') continue;
      if ('end' in d) {
        changed = true;
        await send({ op: 'set', termId: t.termId, from: ['armed'], to: d.end, message: d.message });
        continue;
      }
      if (sent.has(t.termId)) continue;
      if (!(await send({ op: 'claim', owner, termId: t.termId })).ok) continue;
      await fire(t, d.fire);
    }
    // A term that ended without a registration: the exams view shows the list this was decided on.
    if (changed) await env.storeList(uid, list);
  }

  async function fire(t: ArmedTerm, term: Term) {
    let outcome: RegistrationOutcome;
    try {
      outcome = await env.register(uid, term);
    } catch (e) {
      // changeRegistration throws only before it sends anything.
      if (e instanceof TermListChangedError) {
        const registered = e.list.registered.some((r) => r.id === t.termId);
        await send({ op: 'set', termId: t.termId, from: ['firing', 'unknown'], to: registered ? 'done' : 'failed', message: e.message, owner });
      } else {
        // Nothing left (the list read before sending failed, or another registration is running): the next read tries again.
        console.warn('IS+: automatické přihlášení: nic se neodeslalo', e);
        await send({ op: 'set', termId: t.termId, from: ['firing'], to: 'armed', owner });
      }
      return;
    }
    sent.add(t.termId);
    const n = outcomeNotice(outcome);
    await send({ op: 'set', termId: t.termId, from: ['firing', 'unknown'], to: n.to, message: n.message, isMessage: n.isMessage, owner });
  }

  const unsubscribe = env.subscribe(uid, wake);
  wake();
  return () => {
    stopped = true;
    clearTimeout(timer);
    unsubscribe();
  };
}
