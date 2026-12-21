// The background script's side of "the same IS login as last time" (src/lib/session.ts): the IS session cookie is
// HttpOnly, so only chrome.cookies can read it. Only its SHA-256 leaves this file; the cookie itself never reaches a
// content script, storage or a log. Kept free of UI code (it is in background.js).

export const SESSION_COOKIE = 'UISAuth';
const IS_URL = 'https://is.mendelu.cz/auth/';

export type SessionHashMessage = { type: 'sessionHash' };
export type SessionHashReply = { ok: true; hash: string | null } | { ok: false; error: string };

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The hash of the IS session cookie the tab `tabId` sends, null when it has none. Read from that tab's own cookie
 * store: an incognito window (or a Firefox container) has another login than the regular one, though both share
 * chrome.storage.local.
 */
export async function sessionHashForTab(tabId: number, cookies: typeof chrome.cookies = chrome.cookies): Promise<string | null> {
  const store = (await cookies.getAllCookieStores()).find((s) => s.tabIds.includes(tabId));
  if (!store) throw new Error('úložiště cookies karty nenalezeno');
  const found = await cookies.getAll({ url: IS_URL, name: SESSION_COOKIE, storeId: store.id });
  if (found.length > 1) throw new Error(`IS má ${found.length} cookies ${SESSION_COOKIE}`);
  return found.length ? sha256Hex(found[0].value) : null;
}

export function onSessionMessage(msg: unknown, sender: chrome.runtime.MessageSender, sendResponse: (r: SessionHashReply) => void): boolean {
  if ((msg as SessionHashMessage)?.type !== 'sessionHash') return false;
  // Only our own content scripts, and only for the tab they run in.
  const tabId = sender.tab?.id;
  if (sender.id !== chrome.runtime.id || tabId === undefined) {
    sendResponse({ ok: false, error: 'neznámý odesílatel' });
    return false;
  }
  sessionHashForTab(tabId).then(
    (hash) => sendResponse({ ok: true, hash }),
    (e) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }),
  );
  return true;
}
