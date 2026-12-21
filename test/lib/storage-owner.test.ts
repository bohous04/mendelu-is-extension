// A dashboard left open must stop showing a student's data once the storage is no longer theirs (they signed
// out, or somebody else signed in, in another tab): the next person at the computer sees the screen as it was.
import { beforeEach, describe, expect, it } from 'vitest';
import { claimStorageFor, purgePersonalData, UID_KEY, watchStorageOwner } from '../../src/lib/personal';

let store: Record<string, unknown>;
type Listener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;
let listeners: Set<Listener>;
const emit = (changes: Record<string, { newValue?: unknown }>) => listeners.forEach((l) => l(changes, 'local'));

(globalThis as any).chrome = {
  storage: {
    onChanged: { addListener: (l: Listener) => listeners.add(l), removeListener: (l: Listener) => listeners.delete(l) },
    local: {
      get: async (k: string | string[] | null) => {
        const keys = k === null ? Object.keys(store) : Array.isArray(k) ? k : [k];
        return Object.fromEntries(keys.filter((key) => key in store).map((key) => [key, store[key]]));
      },
      set: async (o: Record<string, unknown>) => {
        Object.assign(store, o);
        emit(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { newValue: v }])));
      },
      remove: async (keys: string[]) => {
        keys.forEach((k) => delete store[k]);
        emit(Object.fromEntries(keys.map((k) => [k, {}])));
      },
    },
  },
};

const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  store = { [UID_KEY]: '111' };
  listeners = new Set();
});

describe('watchStorageOwner', () => {
  it('stays quiet while the storage belongs to the student, also when they claim it again', async () => {
    let lost = 0;
    const stop = watchStorageOwner('111', () => lost++);
    await claimStorageFor('111');
    await settle();
    expect(lost).toBe(0);
    stop();
  });

  it('reports a logout purge in another tab', async () => {
    let lost = 0;
    watchStorageOwner('111', () => lost++);
    await purgePersonalData();
    await settle();
    expect(lost).toBe(1);
  });

  it('reports another student claiming the storage, once', async () => {
    let lost = 0;
    watchStorageOwner('111', () => lost++);
    await claimStorageFor('222');
    await settle();
    await claimStorageFor('333');
    await settle();
    expect(lost).toBe(1);
  });

  it('reports a change that happened before it started watching', async () => {
    store[UID_KEY] = '222';
    let lost = 0;
    watchStorageOwner('111', () => lost++);
    await settle();
    expect(lost).toBe(1);
  });

  it('stops listening when stopped', async () => {
    let lost = 0;
    const stop = watchStorageOwner('111', () => lost++);
    stop();
    expect(listeners.size).toBe(0);
    await purgePersonalData();
    await settle();
    expect(lost).toBe(0);
  });
});
