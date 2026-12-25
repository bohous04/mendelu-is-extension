// The background prefetch: which tabs, in what order, how many at once, and when it does not run at all.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prefetchAllowed, prefetchOrder, runJobs, startPrefetch, tabJobs } from '../../src/app/prefetch';
import { boardQuery } from '../../src/app/board';
import { campusQuery } from '../../src/features/map/data';
import { menuFresh, sklubQuery, skmQuery } from '../../src/features/menza/data';
import { lessonsQuery, teachingWeeksQuery } from '../../src/features/schedule/data';
import { lessonYear, mondayOf } from '../../src/features/schedule/time';
import { coreQuery, submissionsQuery } from '../../src/features/subjects/data';
import { SessionExpiredError } from '../../src/lib/is';
import { notebookQuery } from '../../src/lib/notebook';
import { termsQuery } from '../../src/lib/terms';
import { pragueNow } from '../../src/lib/time';

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('prefetch order and conditions', () => {
  it('starts with the visible tab, then the rest in nav order', () => {
    expect(prefetchOrder('menza', ['rozvrh', 'zkousky', 'predmety', 'menza', 'mapa'])).toEqual(['menza', 'rozvrh', 'zkousky', 'predmety', 'mapa']);
  });

  it('does not run on Data Saver or a 2G link, and runs where the browser says nothing', () => {
    expect(prefetchAllowed({ connection: { saveData: true, effectiveType: '4g' } })).toBe(false);
    expect(prefetchAllowed({ connection: { effectiveType: 'slow-2g' } })).toBe(false);
    expect(prefetchAllowed({ connection: { effectiveType: '2g' } })).toBe(false);
    expect(prefetchAllowed({ connection: { saveData: false, effectiveType: '3g' } })).toBe(true);
    expect(prefetchAllowed({})).toBe(true);
  });
});

describe('runJobs', () => {
  /** Jobs that wait until released, recording when each started. */
  function gatedJobs(names: string[]) {
    const started: string[] = [];
    const release: Record<string, () => void> = {};
    const jobs = Object.fromEntries(
      names.map((n) => [
        n,
        () =>
          new Promise<void>((resolve) => {
            started.push(n);
            release[n] = resolve;
          }),
      ]),
    );
    return { started, release, jobs };
  }

  it('runs the tabs in order, two at a time', async () => {
    const { started, release, jobs } = gatedJobs(['a', 'b', 'c', 'd']);
    const done = runJobs(jobs, ['a', 'b', 'c', 'd'], new AbortController().signal);
    await tick();
    expect(started).toEqual(['a', 'b']);
    release.b();
    await tick();
    expect(started).toEqual(['a', 'b', 'c']);
    release.a();
    release.c();
    await tick();
    release.d();
    await done;
    expect(started).toEqual(['a', 'b', 'c', 'd']);
  });

  it('goes on after a failed tab and logs it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const ran: string[] = [];
    await runJobs(
      {
        a: async () => {
          throw new Error('IS down');
        },
        b: async () => void ran.push('b'),
        c: async () => void ran.push('c'),
      },
      ['a', 'b', 'c'],
      new AbortController().signal,
      1,
    );
    expect(ran).toEqual(['b', 'c']);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('stops everything once the session has expired', async () => {
    const ran: string[] = [];
    let seen: AbortSignal | undefined;
    await runJobs(
      {
        a: async (s) => {
          seen = s;
          throw new SessionExpiredError();
        },
        b: async () => void ran.push('b'),
      },
      ['a', 'b'],
      new AbortController().signal,
      1,
    );
    expect(ran).toEqual([]);
    expect(seen?.aborted).toBe(true);
  });

  it('starts nothing more after the caller stops it', async () => {
    const ctrl = new AbortController();
    const { started, release, jobs } = gatedJobs(['a', 'b']);
    const done = runJobs(jobs, ['a', 'b'], ctrl.signal, 1);
    await tick();
    ctrl.abort();
    release.a();
    await done;
    expect(started).toEqual(['a']);
  });
});

describe('menza menus stay fresh', () => {
  // 17. 12. 2026 in Prague (UTC+1).
  const at = (hhmm: string, day = '2026-12-17', offset = '+01:00') => Date.parse(`${day}T${hhmm}:00${offset}`);

  it('for the rest of the day, up to four hours, when the menu covers today', () => {
    expect(menuFresh(at('07:00'), at('10:59'), true)).toBe(true);
    expect(menuFresh(at('07:00'), at('11:00'), true)).toBe(false);
  });

  it('for half an hour when the menu does not cover today (the new week not out yet, a weekend)', () => {
    expect(menuFresh(at('07:00'), at('07:29'), false)).toBe(true);
    expect(menuFresh(at('07:00'), at('07:30'), false)).toBe(false);
  });

  it('never past Prague midnight, so a new day (and on Monday a new week) is fetched', () => {
    expect(menuFresh(at('23:30'), at('00:10', '2026-12-18'), true)).toBe(false);
  });

  it('across a DST change: the Prague day decides, not 24 hours', () => {
    // 29. 3. 2026: 02:00 CET becomes 03:00 CEST. 01:30 → 03:30 is one real hour, the same Prague day.
    expect(menuFresh(at('01:30', '2026-03-29'), at('03:30', '2026-03-29', '+02:00'), true)).toBe(true);
    // 25. 10. 2026: 03:00 CEST becomes 02:00 CET. 23:50 → 00:20 CET is the next Prague day.
    expect(menuFresh(at('23:50', '2026-10-24', '+02:00'), at('00:20', '2026-10-25', '+02:00'), true)).toBe(false);
  });

  it('knows whether a stored menu covers today', () => {
    const now = at('09:00');
    const skm = { outlets: { jak: [{ date: '2026-12-17', dishes: [] }] }, allergenNames: {} };
    expect(skmQuery.fresh instanceof Function && skmQuery.fresh(now - 60 * 60_000, now, skm)).toBe(true);
    expect(skmQuery.fresh instanceof Function && skmQuery.fresh(now - 60 * 60_000, now, { outlets: { jak: [{ date: '2026-12-11', dishes: [] }] }, allergenNames: {} })).toBe(false);
    expect(sklubQuery.fresh instanceof Function && sklubQuery.fresh(now - 60 * 60_000, now, { from: '2026-12-14', to: '2026-12-18', days: [] })).toBe(true);
    expect(sklubQuery.fresh instanceof Function && sklubQuery.fresh(now - 60 * 60_000, now, null)).toBe(false);
  });
});

/**
 * chrome.storage with a fresh entry under every key, recording which keys were read: the prefetch then
 * fetches nothing and the read keys show what it would have loaded.
 */
function freshStorage(over: (key: string) => unknown = () => undefined, fetchedAt = () => Date.now()) {
  const data = (key: string) => over(key) ?? (key === skmQuery.key ? { outlets: {}, allergenNames: {} } : key === sklubQuery.key ? null : 'stored');
  const read: string[] = [];
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: async (k: string | string[]) => {
          const keys = Array.isArray(k) ? k : [k];
          read.push(...keys);
          return Object.fromEntries(keys.map((key) => [key, { data: data(key), fetchedAt: fetchedAt() }]));
        },
      },
    },
  });
  return read;
}

describe('tabJobs load what the tabs load', () => {
  afterEach(() => vi.unstubAllGlobals());
  const uid = '123';

  it('every tab, with the same keys as the tabs’ own queries', async () => {
    const monday = mondayOf(pragueNow().date);
    const lessons = lessonsQuery(uid, lessonYear(monday));
    const read = freshStorage((key) => (key === lessons.key ? [{ date: monday, studyId: '7', periodId: '9' }] : undefined));
    const jobs = tabJobs(uid);
    const keysOf = async (tab: keyof typeof jobs) => {
      read.length = 0;
      await jobs[tab](new AbortController().signal);
      return [...read];
    };
    expect(await keysOf('rozvrh')).toEqual([termsQuery(uid).key, lessons.key, teachingWeeksQuery(uid, '7', '9').key, boardQuery(uid).key]);
    expect(await keysOf('zkousky')).toEqual([termsQuery(uid).key]);
    expect(await keysOf('predmety')).toEqual([coreQuery(uid).key, notebookQuery(uid).key, submissionsQuery(uid).key]);
    expect(await keysOf('menza')).toEqual([skmQuery.key, sklubQuery.key]);
    expect(await keysOf('mapa')).toEqual([campusQuery.key]);
  });
});

describe('Předměty ahead of time', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads nothing from IS once it is stored, however old', async () => {
    const fetched = vi.fn(async (..._args: unknown[]) => Promise.reject(new Error('IS asked')));
    freshStorage(undefined, () => Date.now() - 5 * 24 * 60 * 60_000);
    vi.stubGlobal('fetch', fetched);
    const jobs = tabJobs('123');
    await jobs.predmety(new AbortController().signal);
    expect(fetched).not.toHaveBeenCalled();
  });

  it('loads what is not stored yet', async () => {
    vi.stubGlobal('chrome', { storage: { local: { get: async () => ({}) } } });
    // Not stored: the load starts (and fails here, with no student's page to confirm the id).
    await expect(tabJobs('123').predmety(new AbortController().signal)).rejects.toThrow();
  });
});

describe('startPrefetch', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  type Doc = { visibilityState: string; listeners: Set<() => void>; addEventListener: (t: string, f: () => void) => void; removeEventListener: (t: string, f: () => void) => void };
  const doc = (visibilityState = 'visible'): Doc => {
    const listeners = new Set<() => void>();
    return { visibilityState, listeners, addEventListener: (_t, f) => listeners.add(f), removeEventListener: (_t, f) => listeners.delete(f) };
  };
  const env = (over: Partial<Parameters<typeof startPrefetch>[2]> = {}) => ({
    doc: doc() as never,
    locks: undefined,
    uid: async () => '123',
    allowed: () => true,
    headStartMs: 1000,
    ...over,
  });
  const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };

  it('loads the menus at once and the tabs only after the head start', async () => {
    vi.useFakeTimers();
    const read = freshStorage();
    const stop = startPrefetch('rozvrh', ['rozvrh', 'zkousky'], env());
    await flush();
    expect(read).toEqual([skmQuery.key, sklubQuery.key]);
    await vi.advanceTimersByTimeAsync(999);
    expect(read).not.toContain(termsQuery('123').key);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(read).toContain(termsQuery('123').key);
    stop();
  });

  it('does nothing on Data Saver', async () => {
    const read = freshStorage();
    startPrefetch('rozvrh', ['rozvrh'], env({ allowed: () => false }));
    await flush();
    expect(read).toEqual([]);
  });

  it('loads no tab when the student id cannot be read, and says so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const read = freshStorage();
    startPrefetch('rozvrh', ['rozvrh'], env({ uid: async () => Promise.reject(new Error('no header')) }));
    await flush();
    await new Promise((r) => setTimeout(r, 0));
    expect(read).toEqual([skmQuery.key, sklubQuery.key]);
    expect(warn).toHaveBeenCalledWith('IS+: předběžné načtení neproběhlo', expect.any(Error));
    warn.mockRestore();
  });

  it('waits until a hidden page is shown', async () => {
    const read = freshStorage();
    const d = doc('hidden');
    const stop = startPrefetch('rozvrh', ['rozvrh'], env({ doc: d as never, headStartMs: 0 }));
    await flush();
    expect(read).toEqual([]);
    d.visibilityState = 'visible';
    d.listeners.forEach((f) => f());
    await flush();
    expect(read).toEqual([skmQuery.key, sklubQuery.key]);
    stop();
  });

  it('leaves the prefetch to another tab that holds the lock', async () => {
    const read = freshStorage();
    const locks = { request: async (_n: string, _o: unknown, cb: (lock: unknown) => unknown) => cb(null) };
    startPrefetch('rozvrh', ['rozvrh'], env({ locks: locks as never, headStartMs: 0 }));
    await flush();
    expect(read).toEqual([]);
  });
});
