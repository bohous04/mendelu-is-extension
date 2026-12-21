// Personal data must never reach the disk after the storage stopped belonging to its student (a logout
// purge in another tab, another student's claim), including when that happens between a check and a write.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prefetch } from '../../src/lib/cache';
import { claimStorageFor, purgePersonalData, storeForStudent, UID_KEY } from '../../src/lib/personal';
import { storeTermList } from '../../src/lib/registration';
import type { TermList } from '../../src/lib/terms';

let store: Record<string, unknown>;
/** Runs just before / after the storage call number n of a kind ('get:isplus:1:x', 'set', 'remove'), to play another tab. */
let before: (op: string) => Promise<void> | void;
let after: (op: string) => Promise<void> | void;

(globalThis as any).chrome = {
  storage: {
    local: {
      get: async (k: string | string[] | null) => {
        await before('get');
        const keys = k === null ? Object.keys(store) : Array.isArray(k) ? k : [k];
        const out = Object.fromEntries(keys.filter((key) => key in store).map((key) => [key, store[key]]));
        await after('get');
        return out;
      },
      set: async (o: Record<string, unknown>) => {
        await before('set');
        Object.assign(store, o);
        await after('set');
      },
      remove: async (keys: string[]) => {
        await before('remove');
        keys.forEach((key) => delete store[key]);
        await after('remove');
      },
    },
  },
};

const entry = { data: 'x', fetchedAt: 1 };
const list: TermList = { registered: [], available: [], blocked: [], studium: '1', obdobi: '2' };
const once = (fn: () => Promise<void>) => {
  let done = false;
  return async () => {
    if (done) return;
    done = true;
    await fn();
  };
};

beforeEach(() => {
  store = { [UID_KEY]: '111' };
  before = () => undefined;
  after = () => undefined;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('storeForStudent', () => {
  it('stores while the storage belongs to the student', async () => {
    expect(await storeForStudent('111', { 'isplus:111:a': entry })).toBe(true);
    expect(store['isplus:111:a']).toEqual(entry);
  });

  it('stores nothing after another student claimed the storage or a logout purge emptied it', async () => {
    store[UID_KEY] = '222';
    expect(await storeForStudent('111', { 'isplus:111:a': entry })).toBe(false);
    delete store[UID_KEY];
    expect(await storeForStudent('111', { 'isplus:111:a': entry })).toBe(false);
    expect(Object.keys(store)).toEqual([]);
  });

  it('takes the data back when the storage changes hands between the check and the write', async () => {
    after = async (op) => {
      if (op === 'set') await once(() => claimStorageFor('222'))();
    };
    expect(await storeForStudent('111', { 'isplus:111:a': entry })).toBe(false);
    expect(Object.keys(store).sort()).toEqual([UID_KEY]);
    expect(store[UID_KEY]).toBe('222');
  });
});

describe('purgePersonalData', () => {
  it('also deletes an entry written after it listed the keys and before it removed them', async () => {
    store['isplus:111:old'] = entry;
    let gets = 0;
    after = async (op) => {
      if (op === 'get' && ++gets === 1) store['isplus:111:late'] = entry;
    };
    await purgePersonalData();
    expect(Object.keys(store)).toEqual([]);
  });
});

describe('a load that finishes after the storage changed hands', () => {
  it('does not leave the first student’s data on disk when the claim lands between its check and its write', async () => {
    const key = 'isplus:111:terms:v1';
    after = async (op) => {
      // The claim of the second student lands right after the write of the first one's entry.
      if (op === 'set' && key in store) await once(() => claimStorageFor('222'))();
    };
    await prefetch(key, async () => 'secret of 111', 60_000, new AbortController().signal);
    expect(key in store).toBe(false);
  });
});

describe('storeTermList', () => {
  it('does not put a term list back after the storage was purged or claimed', async () => {
    delete store[UID_KEY];
    await storeTermList('111', list);
    store[UID_KEY] = '222';
    await storeTermList('111', list);
    expect(Object.keys(store)).toEqual([UID_KEY]);
  });

  it('stores it for the student the storage belongs to', async () => {
    await storeTermList('111', list);
    expect((store['isplus:111:terms:v1'] as { data: TermList }).data).toEqual(list);
  });
});
