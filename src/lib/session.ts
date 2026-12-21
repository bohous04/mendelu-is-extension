// "Still the same IS login": lets the dashboard show the stored data at document start instead of waiting ~1.3 s for
// the IS header to confirm the student (src/lib/uid.ts). Whenever the header confirms a student, the SHA-256 of the IS
// session cookie of that moment is kept next to their id (never the cookie: the hash is computed by the background
// script, src/lib/session-bg.ts, or natively in the apps, bridge op session.hash). On the next page, the same cookie
// means the same IS login, so the same student: their stored data may show at once, while the header still confirms
// it as before. Anything else (no hash kept, another cookie, none, a read that fails, an answer other than 200) waits
// for the header as before. The record is personal data: purgePersonalData deletes it with the rest.
import { navigationStatus } from './home-scripts';
import { UID_KEY } from './personal';
import type { SessionHashReply } from './session-bg';

/** Where the hash of the IS session cookie the stored student was last confirmed under is kept. */
export const SESSION_KEY = 'isplus:session';

export type SessionRecord = { uid: string; hash: string };

const isHash = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);

/** The hash of this page's IS session cookie, null when there is none. Rejects when it cannot be read. */
export async function sessionHash(): Promise<string | null> {
  const r = (await chrome.runtime.sendMessage({ type: 'sessionHash' })) as SessionHashReply | undefined;
  if (!r || r.ok !== true) throw new Error(`cookie přihlášení nejde přečíst: ${r?.error ?? 'bez odpovědi'}`);
  if (r.hash !== null && !isHash(r.hash)) throw new Error('cookie přihlášení: neplatný otisk');
  return r.hash;
}

/**
 * The student whose stored data this page may show before the header confirms them: the stored id, when the cookie
 * hash kept for that very id equals the current one and the page came with 200 (`status`; undefined where the browser
 * does not report it). Anything else is undefined: wait for the header.
 */
export function sameLogin(storedUid: unknown, record: unknown, current: string | null, status: number | undefined): string | undefined {
  if (status !== undefined && status !== 200) return undefined;
  if (current === null || typeof storedUid !== 'string' || !/^\d+$/.test(storedUid)) return undefined;
  const r = record as Partial<SessionRecord> | undefined;
  return r?.uid === storedUid && isHash(r.hash) && r.hash === current ? storedUid : undefined;
}

/** sameLogin for this page, whose cookie hash is `hash` (sessionHash). Rejects when the storage or the cookie cannot be read. */
export async function readSameLogin(hash: Promise<string | null>): Promise<string | undefined> {
  const status = navigationStatus();
  if (status !== undefined && status !== 200) return undefined;
  const [stored, current] = await Promise.all([chrome.storage.local.get([UID_KEY, SESSION_KEY]), hash]);
  return sameLogin(stored[UID_KEY], stored[SESSION_KEY], current, status);
}

/** Keeps `hash`, this page's IS session cookie hash, for `uid`, which the page's live header has just confirmed. */
export async function recordSession(uid: string, hash: string | null): Promise<void> {
  const kept = (await chrome.storage.local.get(SESSION_KEY))[SESSION_KEY] as Partial<SessionRecord> | undefined;
  if (hash === null) {
    if (kept) await chrome.storage.local.remove(SESSION_KEY);
    return;
  }
  if (kept?.uid === uid && kept.hash === hash) return;
  await chrome.storage.local.set({ [SESSION_KEY]: { uid, hash } satisfies SessionRecord });
}
