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
  const keys = Object.keys(await chrome.storage.local.get(null)).filter((k) => !isPublicKey(k));
  if (keys.length) await chrome.storage.local.remove(keys);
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
