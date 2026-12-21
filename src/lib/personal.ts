// Which extension storage entries are about a student. Kept free of UI code because restyle.ts
// (on every IS page) clears them when IS shows its login form.

/**
 * The storage key of anything read from IS about the signed-in student. Every such key goes through
 * here, so a second student signing in on the same browser never sees the first one's data.
 */
export function personalKey(uid: string, name: string): string {
  if (!/^\d+$/.test(uid)) throw new Error(`personalKey: neplatné id studenta „${uid}“`);
  return `isplus:${uid}:${name}`;
}

/** Where the id of the student the stored data belongs to is kept. */
export const UID_KEY = 'isplus:uid';

// The menza menus and the map's campus list are public. Every other stored entry is about the
// signed-in student, including entries written by older versions under keys without the student id, and
// the map's per-room and per-building details (which rooms were looked up says something about a student).
const isPublicKey = (key: string) => key.startsWith('menza:') || key.startsWith('mapa:campus:');

/** Deletes everything stored about a student (all entries but the public menza menus and the campus list). */
export async function purgePersonalData(): Promise<void> {
  // A second pass catches an entry a slow writer put on disk between the listing and the removal.
  for (let pass = 0; pass < 2; pass++) {
    const keys = Object.keys(await chrome.storage.local.get(null)).filter((k) => !isPublicKey(k));
    if (!keys.length) return;
    await chrome.storage.local.remove(keys);
  }
}

/**
 * Stores entries about student `uid` only while the storage still belongs to them: a response that arrives
 * after a logout purge (another tab showed the IS login) or after another student claimed the storage would
 * otherwise put the first student's data back on disk. chrome.storage has no compare-and-set, so the
 * claim is checked again after the write and a write that lost the race is taken back. Resolves to
 * whether the entries stayed.
 */
export async function storeForStudent(uid: string, items: Record<string, unknown>): Promise<boolean> {
  const owned = async () => (await chrome.storage.local.get(UID_KEY))[UID_KEY] === uid;
  if (!(await owned())) return false;
  await chrome.storage.local.set(items);
  if (await owned()) return true;
  await chrome.storage.local.remove(Object.keys(items));
  return false;
}

/**
 * Makes the extension storage belong to `uid`: when it holds another student's data, or data of
 * nobody known, that data is deleted before anything reads it.
 */
export async function claimStorageFor(uid: string): Promise<void> {
  const stored = (await chrome.storage.local.get(UID_KEY))[UID_KEY];
  if (stored === uid) return;
  await purgePersonalData();
  await chrome.storage.local.set({ [UID_KEY]: uid });
}

/**
 * Calls `onLost` once (also when it had happened already) when the storage stops belonging to `uid`: a logout
 * purge or another student's claim in another tab. A page that stays open then still holds the first student's
 * data on its screen. Returns the function that stops watching.
 */
export function watchStorageOwner(uid: string, onLost: () => void): () => void {
  let done = false;
  const lost = () => {
    if (done) return;
    done = true;
    onLost();
  };
  const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && UID_KEY in changes && changes[UID_KEY].newValue !== uid) lost();
  };
  chrome.storage.onChanged.addListener(onChanged);
  // Before the listener could hear it.
  chrome.storage.local.get(UID_KEY).then((got) => got[UID_KEY] !== uid && lost(), (e) => console.error('IS+: úložiště nejde přečíst, hlídání přihlášení neběží.', e));
  return () => {
    done = true;
    chrome.storage.onChanged.removeListener(onChanged);
  };
}
