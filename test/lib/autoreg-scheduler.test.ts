// The "Přihlásit automaticky" scheduler with fake timers and a fake IS: when it reads the term list, that it
// registers exactly once and only through the registration path, and every way it ends.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyOp, type AutoregData, type AutoregOp } from '../../src/lib/autoreg';
import { FAST_FOR_MS, FAST_MS, GIVE_UP_MS, LEAD_MS, SLOW_MS, STALE_FIRING_MS, startAutoreg, type SchedulerEnv } from '../../src/lib/autoreg-scheduler';
import { SessionExpiredError } from '../../src/lib/is';
import { TermListChangedError, type RegistrationOutcome } from '../../src/lib/registration';
import type { Term, TermList } from '../../src/lib/terms';
import { pragueEpoch } from '../../src/lib/time';

const UID = '123';
const REG_FROM = '2030-12-01T08:00';
const OPEN = pragueEpoch(REG_FROM);
const LINK = 'https://is.mendelu.cz/auth/student/terminy_seznam.pl?termin=1003;studium=1;obdobi=2;prihlasit_ihned=1;lang=cz';

const term = (over: Partial<Term> = {}): Term => ({
  id: '1003',
  subjectId: '903',
  code: 'XYZ-CCC',
  subject: 'Předmět C',
  start: '2030-12-17T09:00',
  room: 'Q01',
  roomId: undefined,
  kind: 'zkouška',
  form: undefined,
  teacher: 'K. Dvořák',
  teacherId: undefined,
  taken: 0,
  capacity: 30,
  attempts: ['řádný'],
  regFrom: REG_FROM,
  regTo: '2030-12-15T23:00',
  unregTo: undefined,
  hasApp: true,
  canActNow: false,
  suitable: undefined,
  hasReason: true,
  oneClick: undefined,
  ...over,
});

const list = (over: Partial<TermList>): TermList => ({ registered: [], available: [], blocked: [], studium: '1', obdobi: '2', ...over });
/** Before the opening IS lists the term as closed, after it as open with its one-click link. */
const NOT_YET = list({ blocked: [term()] });
const OPEN_NOW = list({ available: [term({ canActNow: true, hasReason: false, oneClick: { action: 'register', url: LINK } })] });
const REGISTERED = list({ registered: [term()] });

const armOp: AutoregOp = { op: 'arm', term: { termId: '1003', group: 'XYZ-CCC|zkouška', what: 'Předmět C · Zkouška', when: 'út 17. 12. 9:00', regFrom: REG_FROM, isHref: 'https://is.mendelu.cz/' } };

/** One shared store (the background script) and the pages that use it. */
function world(opts: { page?: (now: number) => TermList | Error; outcome?: RegistrationOutcome | Error } = {}) {
  const store: { data: AutoregData | undefined } = { data: undefined };
  const wakes = new Set<() => void>();
  const reads: number[] = [];
  const registers: { at: number; term: Term }[] = [];
  const page = opts.page ?? ((now) => (now < OPEN ? NOT_YET : OPEN_NOW));
  const env = (): SchedulerEnv => ({
    now: () => Date.now(),
    read: async () => structuredClone(store.data ?? { terms: [] }),
    send: async (_uid, op, now) => {
      const r = applyOp(store.data, op, now);
      if (r.ok) {
        store.data = r.data;
        for (const w of wakes) queueMicrotask(w);
      }
      return r;
    },
    fetchList: async () => {
      reads.push(Date.now());
      const p = page(Date.now());
      if (p instanceof Error) throw p;
      return p;
    },
    register: async (_uid, t) => {
      registers.push({ at: Date.now(), term: t });
      const o = opts.outcome ?? { kind: 'done', list: REGISTERED };
      if (o instanceof Error) throw o;
      return o;
    },
    storeList: async () => undefined,
    subscribe: (_uid, wake) => {
      wakes.add(wake);
      return () => wakes.delete(wake);
    },
  });
  const state = () => store.data?.terms.find((t) => t.termId === '1003');
  const arm = () => env().send(UID, armOp, Date.now());
  return { store, env, reads, registers, state, arm };
}

const stops: (() => void)[] = [];
const start = (env: SchedulerEnv) => stops.push(startAutoreg(UID, env));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(OPEN - 60_000);
});
afterEach(() => {
  stops.splice(0).forEach((s) => s());
  vi.useRealTimers();
});

const at = (ms: number) => vi.advanceTimersByTimeAsync(ms - Date.now());
const gaps = (xs: number[]) => xs.slice(1).map((x, i) => x - xs[i]);

describe('autoreg scheduler', () => {
  it('reads nothing until LEAD_MS before the opening, then every 2 s, then every 10 s, and gives up after 10 minutes', async () => {
    const w = world({ page: () => NOT_YET });
    await w.arm();
    start(w.env());
    await at(OPEN - LEAD_MS - 1);
    expect(w.reads).toEqual([]);
    await at(OPEN + GIVE_UP_MS + 60_000);
    expect(w.reads[0]).toBe(OPEN - LEAD_MS);
    const fast = w.reads.filter((t) => t < OPEN + FAST_FOR_MS);
    const slow = w.reads.filter((t) => t >= OPEN + FAST_FOR_MS);
    expect(gaps(fast).every((g) => g === FAST_MS)).toBe(true);
    expect(gaps(slow).every((g) => g === SLOW_MS)).toBe(true);
    expect(Math.max(...w.reads)).toBeLessThan(OPEN + GIVE_UP_MS);
    expect(w.registers).toEqual([]);
    expect(w.state()).toMatchObject({ state: 'failed', message: expect.stringMatching(/10 minut/) });
    // Given up: no more reads.
    const n = w.reads.length;
    await at(OPEN + GIVE_UP_MS + 10 * 60_000);
    expect(w.reads).toHaveLength(n);
  });

  it('registers exactly once, through the registration path, as soon as a read shows the term open', async () => {
    const w = world({ page: (now) => (now < OPEN + 3_000 ? NOT_YET : now < OPEN + 9_000 ? OPEN_NOW : REGISTERED) });
    await w.arm();
    start(w.env());
    await at(OPEN + 60_000);
    expect(w.registers).toHaveLength(1);
    expect(w.registers[0].at).toBe(OPEN + 3_000);
    expect(w.registers[0].term.oneClick).toEqual({ action: 'register', url: LINK });
    expect(w.state()).toMatchObject({ state: 'done' });
    // Done: the list is not read again.
    expect(Math.max(...w.reads)).toBe(OPEN + 3_000);
  });

  it('never registers while a term of the same kind is held, and says why', async () => {
    const held = term({ id: '1009', start: '2030-12-16T09:00' });
    const w = world({ page: () => ({ ...OPEN_NOW, registered: [held] }) });
    await w.arm();
    start(w.env());
    await at(OPEN + 60_000);
    expect(w.registers).toEqual([]);
    expect(w.state()).toMatchObject({ state: 'failed', message: expect.stringMatching(/jiný termín téhož druhu \(16\. 12\. 9:00\)/) });
  });

  it('ends as done without sending when the student got on the term another way', async () => {
    const w = world({ page: (now) => (now < OPEN ? NOT_YET : REGISTERED) });
    await w.arm();
    start(w.env());
    await at(OPEN + 30_000);
    expect(w.registers).toEqual([]);
    expect(w.state()).toMatchObject({ state: 'done' });
  });

  it('gives up on a full term and on a term that is gone, without sending', async () => {
    const full = world({ page: (now) => (now < OPEN ? NOT_YET : list({ blocked: [term({ taken: 30 })] })) });
    await full.arm();
    start(full.env());
    await at(OPEN + 10_000);
    expect(full.state()).toMatchObject({ state: 'failed', message: 'Termín je plný.' });
    stops.splice(0).forEach((s) => s());
    const gone = world({ page: () => list({}) });
    await gone.arm();
    start(gone.env());
    await at(OPEN + 20_000);
    expect(gone.state()).toMatchObject({ state: 'failed', message: expect.stringMatching(/není/) });
    expect([...full.registers, ...gone.registers]).toEqual([]);
  });

  it('keeps an armed term across a reload of the page', async () => {
    const w = world();
    await w.arm();
    start(w.env());
    await at(OPEN - 30_000);
    stops.splice(0).forEach((s) => s()); // the page closes
    start(w.env()); // and opens again, reading the stored list
    await at(OPEN + 10_000);
    expect(w.registers).toHaveLength(1);
    expect(w.state()).toMatchObject({ state: 'done' });
  });

  it('marks a term missed when no page was open while its registration opened', async () => {
    const w = world();
    await w.arm();
    vi.setSystemTime(OPEN + GIVE_UP_MS + 5_000);
    start(w.env());
    await vi.advanceTimersByTimeAsync(1_000);
    expect(w.reads).toEqual([]);
    expect(w.state()).toMatchObject({ state: 'missed' });
  });

  it('sends nothing for a disarmed term', async () => {
    const w = world();
    await w.arm();
    start(w.env());
    await at(OPEN - 20_000);
    await w.env().send(UID, { op: 'disarm', termId: '1003' }, Date.now());
    await at(OPEN + 60_000);
    expect(w.reads).toEqual([]);
    expect(w.registers).toEqual([]);
  });

  it('never sends twice after the link may have gone out, even when the result is unknown', async () => {
    const w = world({ outcome: { kind: 'unverified', isMessage: undefined, signedOut: false } });
    await w.arm();
    start(w.env());
    await at(OPEN + GIVE_UP_MS + 60_000);
    expect(w.registers).toHaveLength(1);
    expect(w.state()).toMatchObject({ state: 'unknown' });
  });

  it('tries again on the next read when nothing was sent, and stops when the list changed under it', async () => {
    let n = 0;
    const w = world();
    w.env = ((make) => () => ({ ...make(), register: async (_u: string, t: Term) => {
      w.registers.push({ at: Date.now(), term: t });
      if (++n === 1) throw new Error('Seznam termínů v IS se nepodařilo načíst, nic se neodeslalo.');
      return { kind: 'done', list: REGISTERED } as RegistrationOutcome;
    } }))(w.env);
    await w.arm();
    start(w.env());
    await at(OPEN + 30_000);
    // Reads run on the 2 s beat started LEAD_MS ahead: the first after the opening is at +1 s.
    expect(w.registers.map((r) => r.at)).toEqual([OPEN + 1_000, OPEN + 1_000 + FAST_MS]);
    expect(w.state()).toMatchObject({ state: 'done' });

    stops.splice(0).forEach((s) => s());
    const changed = world({ outcome: new TermListChangedError('Přihlásit se na tento termín teď v IS nejde.', NOT_YET) });
    await changed.arm();
    start(changed.env());
    await at(OPEN + 60_000);
    expect(changed.registers).toHaveLength(1);
    expect(changed.state()).toMatchObject({ state: 'failed', message: 'Přihlásit se na tento termín teď v IS nejde.' });
  });

  it('with two pages open, only one reads IS and the term is sent once', async () => {
    const w = world({ page: (now) => (now < OPEN + 5_000 ? NOT_YET : OPEN_NOW) });
    await w.arm();
    start(w.env());
    start(w.env());
    await at(OPEN + 60_000);
    expect(w.registers).toHaveLength(1);
    expect(gaps(w.reads).every((g) => g >= FAST_MS)).toBe(true);
  });

  it('reads a slow IS less often, never back to back', async () => {
    const w = world({ page: () => NOT_YET });
    const ends: number[] = [];
    w.env = ((make) => () => {
      const e = make();
      return { ...e, fetchList: async () => {
        const l = await e.fetchList();
        await new Promise((r) => setTimeout(r, 3_000)); // IS takes 3 s to answer
        ends.push(Date.now());
        return l;
      } };
    })(w.env);
    await w.arm();
    start(w.env());
    await at(OPEN + 60_000);
    // Each read starts at least FAST_MS after the previous one ended.
    expect(w.reads.slice(1).every((t, i) => t - ends[i] >= FAST_MS)).toBe(true);
    expect(w.reads.length).toBeGreaterThan(5);
  });

  it('reports an expired session instead of reading on', async () => {
    const w = world({ page: () => new SessionExpiredError() });
    await w.arm();
    start(w.env());
    await at(OPEN + 60_000);
    expect(w.reads).toHaveLength(1);
    expect(w.state()).toMatchObject({ state: 'failed', message: expect.stringMatching(/vypršelo/) });
  });

  it('keeps reading through a failed read', async () => {
    let first = true;
    const w = world({ page: (now) => (now < OPEN ? NOT_YET : first ? ((first = false), new Error('IS teď neodpovídá')) : OPEN_NOW) });
    await w.arm();
    start(w.env());
    await at(OPEN + 30_000);
    expect(w.registers).toHaveLength(1);
  });

  it('turns a claim nobody finished into an unknown result after a while', async () => {
    const w = world();
    await w.arm();
    // Another page claimed the term and was closed before it recorded what happened.
    await w.env().send(UID, { op: 'lease', owner: 'gone' }, Date.now());
    await w.env().send(UID, { op: 'claim', owner: 'gone', termId: '1003' }, Date.now());
    start(w.env());
    await at(Date.now() + STALE_FIRING_MS - 1_000);
    expect(w.state()).toMatchObject({ state: 'firing' });
    await at(Date.now() + 31_000);
    expect(w.state()).toMatchObject({ state: 'unknown' });
    expect(w.registers).toEqual([]);
  });
});
