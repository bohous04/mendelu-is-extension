import { afterAll, describe, expect, it } from 'vitest';
import { personalKey } from '../../src/lib/cache';
import { openBundle } from './browser';

describe('personalKey', () => {
  it('scopes a key to the student', () => {
    expect(personalKey('123456', 'terms:v1')).toBe('isplus:123456:terms:v1');
  });
  it('refuses a missing or malformed student id instead of sharing one key', () => {
    expect(() => personalKey('', 'terms:v1')).toThrow(/id studenta/);
    expect(() => personalKey('undefined', 'terms:v1')).toThrow(/id studenta/);
  });
});

const b = await openBundle('test/lib/cache-harness.tsx');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('useCached in Chromium', () => {
  const call = (fn: string) => (b as Exclude<typeof b, string>).call<any>(fn);

  it('never shows the previous key’s data after the key changes', async () => {
    const r = await call('keyChange');
    expect(r.onA).toMatchObject({ data: 'a', loading: false });
    expect(r.rightAfter).toMatchObject({ data: undefined, loading: true });
    expect(r.settled).toMatchObject({ data: undefined, loading: true });
  });

  it('reports the new key’s error without the old key’s data', async () => {
    expect(await call('keyChangeThenError')).toMatchObject({ data: undefined, loading: false, error: { message: 'IS down' } });
  });

  it('surfaces a storage read failure as an error instead of loading forever', async () => {
    expect(await call('readFails')).toMatchObject({ loading: false, data: undefined, fetched: false, error: { name: 'StorageError' } });
  });

  it('shows a newer entry another writer stored under the key, and ignores an older one', async () => {
    expect(await call('externalWrite')).toMatchObject({ newer: { data: 'f-newer', loading: false }, older: { data: 'f-newer' }, fetches: 0 });
  });

  it('never lets a fetch that started earlier overwrite a newer stored entry', async () => {
    expect(await call('staleFetchLoses')).toEqual({
      stale: { data: 'g-registered', loading: false, stored: 'g-registered' },
      later: { data: 'g-later', stored: 'g-later' },
    });
  });

  it('keeps freshly fetched data when storing it fails', async () => {
    expect(await call('writeFails')).toMatchObject({ data: 'e-fresh', loading: false, error: undefined, stored: false });
  });

  it('lets a tab opened during a prefetch wait for that load instead of fetching again', async () => {
    expect(await call('joinsPrefetch')).toMatchObject({
      fetches: 1,
      during: { data: undefined, loading: true },
      after: { data: 'p-fresh', loading: false },
      prefetched: 'p-fresh',
      stored: 'p-fresh',
    });
  });

  it('prefetches only what is no longer fresh, by age or by a freshness test', async () => {
    expect(await call('prefetchSkipsFresh')).toEqual({ fresh: 'q-stored', stale: 'q1', byTest: 'q2', fetches: 2 });
  });

  it('aborts a stopped prefetch nobody else waits for, but not one a tab joined', async () => {
    expect(await call('stopPrefetch')).toMatchObject({
      loneAborted: true,
      loneResult: 'rejected: AbortError',
      sharedAborted: false,
      fetches: 2,
      tab: { data: 's-late', loading: false },
    });
  });

  it('lets a load yield again once the visible tab leaves and only the prefetch waits', async () => {
    expect(await call('foregroundLeaves')).toEqual({
      joined: { key: 'U', fg: 1, bg: 1, background: false },
      after: { key: 'U', fg: 0, bg: 1, background: true },
      gone: true,
    });
  });

  it('refreshes a stale entry of a staleInBackground query in the background, a first load and refresh() in the foreground', async () => {
    const r = await call('staleInBackground');
    expect(r.stale).toEqual({ data: 'w-stale', loading: true, flight: { key: 'W', fg: 0, bg: 1, background: true } });
    // The refresh button starts the tab's own load; the background one it replaced is released.
    expect(r.refreshed).toEqual([{ key: 'W', fg: 1, bg: 0, background: false }]);
    expect(r.empty).toEqual({ key: 'W-empty', fg: 1, bg: 0, background: false });
  });

  it('starts a new load on refresh instead of joining one in flight', async () => {
    expect(await call('refreshRenews')).toMatchObject({
      joined: { data: 'v-old', loading: true },
      refreshed: { data: 'v2', loading: false },
      fetches: 2,
      stored: 'v2',
    });
  });

  it('gives a tab that joined a prefetch the load’s error', async () => {
    expect(await call('errorReachesJoiner')).toMatchObject({ tab: { loading: false, error: { message: 'IS down' } }, pre: 'rejected: IS down' });
  });

  it('fetches again an entry stamped in the future (the clock was wrong when it was stored)', async () => {
    expect(await call('futureEntry')).toMatchObject({ data: 'h-fresh', loading: false, fetches: 1 });
  });

  it('fetches again a stored value that is not an entry instead of showing it', async () => {
    const fresh = { data: 'i-fresh', loading: false, fetches: 1 };
    expect(await call('corruptEntries')).toMatchObject({ text: fresh, nothing: fresh, noTime: fresh, badTime: fresh, noData: fresh });
  });

  it('shows an error when the freshness test cannot read the stored data, instead of loading forever', async () => {
    expect(await call('freshnessThrows')).toMatchObject({ loading: false, error: { message: expect.stringMatching(/reading 'days'/) } });
  });

  it('stores a student’s data only while the storage still belongs to that student', async () => {
    expect(await call('uidGuard')).toEqual({
      same: { shown: 'x-111', stored: true },
      other: { shown: 'x-222', stored: false },
      purged: { shown: 'x-undefined', stored: false },
    });
  });
});
