// Who the stored data belongs to, against an in-memory chrome.storage.local.
import { beforeEach, describe, expect, it } from 'vitest';
import { claimStorageFor, purgePersonalData, UID_KEY } from '../../src/lib/personal';
import { SESSION_KEY } from '../../src/lib/session';

let store: Record<string, unknown>;
(globalThis as any).chrome = {
  storage: {
    local: {
      get: async (k: string | null) => (k === null ? { ...store } : { [k]: store[k] }),
      set: async (o: Record<string, unknown>) => void Object.assign(store, o),
      remove: async (keys: string[]) => keys.forEach((k) => delete store[k]),
    },
  },
};

const entry = { data: 'x', fetchedAt: 1 };

beforeEach(() => {
  store = {
    [UID_KEY]: '111111',
    // The hash of the IS session cookie the student was confirmed under (src/lib/session.ts).
    [SESSION_KEY]: { uid: '111111', hash: 'a'.repeat(64) },
    'isplus:111111:terms:v1': entry,
    'isplus:111111:subjects:core:v2': entry,
    // Written by older versions without the student id.
    'subjects:core:v1': entry,
    'isplus:exams:list': entry,
    'rozvrh:uid': '111111',
    'menza:skm:v1': entry,
    'menza:sklub:v1': entry,
    'mapa:campus:v1:1': entry,
    // Which rooms a student looked up on the map is about that student.
    'mapa:room:v1:431': entry,
    // The room index older versions cached; the map now ships its rooms, so nothing reads it any more.
    'mapa:rooms:v1:1': entry,
  };
});

describe('purgePersonalData', () => {
  it('deletes everything but the public menza menus and campus lists of the map', async () => {
    await purgePersonalData();
    expect(Object.keys(store).sort()).toEqual(['mapa:campus:v1:1', 'menza:sklub:v1', 'menza:skm:v1']);
  });
});

describe('claimStorageFor', () => {
  it('keeps the data of the same student', async () => {
    const before = { ...store };
    await claimStorageFor('111111');
    expect(store).toEqual(before);
  });

  it('deletes another student’s data before the new student is recorded', async () => {
    await claimStorageFor('222222');
    expect(store).toEqual({ [UID_KEY]: '222222', 'menza:skm:v1': entry, 'menza:sklub:v1': entry, 'mapa:campus:v1:1': entry });
  });

  it('deletes data of nobody known (nothing says whose it is)', async () => {
    delete store[UID_KEY];
    await claimStorageFor('111111');
    expect(store).toEqual({ [UID_KEY]: '111111', 'menza:skm:v1': entry, 'menza:sklub:v1': entry, 'mapa:campus:v1:1': entry });
  });
});
