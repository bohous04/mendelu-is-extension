// The background prefetch: which tabs, in what order, how many at once, and when it does not run at all.
import { describe, expect, it, vi } from 'vitest';
import { prefetchAllowed, prefetchOrder, runJobs } from '../../src/app/prefetch';
import { menuFresh } from '../../src/features/menza/data';
import { SessionExpiredError } from '../../src/lib/is';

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
  const at = (hhmm: string, day = '2026-12-17') => Date.parse(`${day}T${hhmm}:00+01:00`);

  it('for the rest of the day, up to four hours', () => {
    expect(menuFresh(at('07:00'), at('10:59'))).toBe(true);
    expect(menuFresh(at('07:00'), at('11:00'))).toBe(false);
  });

  it('never past Prague midnight, so a new day (and on Monday a new week) is fetched', () => {
    expect(menuFresh(at('23:30'), at('00:10', '2026-12-18'))).toBe(false);
  });
});
