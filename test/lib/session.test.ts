// "The same IS login as last time" (src/lib/session.ts, src/lib/session-bg.ts): when the stored student's data may show
// before the IS header confirms them. Synthetic cookie values only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UID_KEY } from '../../src/lib/personal';
import { recordSession, sameLogin, SESSION_KEY, sessionHash } from '../../src/lib/session';
import { onSessionMessage, sessionHashForTab, sha256Hex } from '../../src/lib/session-bg';

// printf synthetic-session | sha256sum (the same vector as mobile/ios/ISPlusTests/SessionCookieTests.swift)
const H = 'c8462315c9a7e5a4901034b3643d119cc92c239f5b6b2ed3fb9bb45878b3f86d';
const OTHER = 'f'.repeat(64);

describe('sameLogin', () => {
  const rec = { uid: '111111', hash: H };
  it('gives the stored id when the cookie hash kept for that id is the current one', () => {
    expect(sameLogin('111111', rec, H, 200)).toBe('111111');
    // Where the browser does not report the status (Safari), the cookie alone decides.
    expect(sameLogin('111111', rec, H, undefined)).toBe('111111');
  });
  it('waits for the header on anything else', () => {
    expect(sameLogin('111111', rec, OTHER, 200)).toBeUndefined();
    expect(sameLogin('111111', rec, null, 200)).toBeUndefined();
    expect(sameLogin('111111', undefined, H, 200)).toBeUndefined();
    expect(sameLogin(undefined, rec, H, 200)).toBeUndefined();
    // The record belongs to another id than the one the storage is for (another tab claimed it since).
    expect(sameLogin('222222', rec, H, 200)).toBeUndefined();
    // The expired-session login form comes with 403.
    expect(sameLogin('111111', rec, H, 403)).toBeUndefined();
    expect(sameLogin('111111', { uid: '111111', hash: 'not-a-hash' }, 'not-a-hash', 200)).toBeUndefined();
    expect(sameLogin('abc', { uid: 'abc', hash: H }, H, 200)).toBeUndefined();
  });
});

describe('sha256Hex', () => {
  it('is the lowercase hex SHA-256 of the UTF-8 text', async () => {
    expect(await sha256Hex('synthetic-session')).toBe(H);
  });
});

type Cookie = { name: string; value: string };
function cookieApi(stores: { id: string; tabIds: number[]; cookies: Cookie[] }[]) {
  return {
    getAllCookieStores: async () => stores.map(({ id, tabIds }) => ({ id, tabIds })),
    getAll: async (q: { name: string; storeId: string; url: string }) => {
      expect(q.url).toBe('https://is.mendelu.cz/auth/');
      return stores.find((s) => s.id === q.storeId)!.cookies.filter((c) => c.name === q.name);
    },
  } as unknown as typeof chrome.cookies;
}

describe('sessionHashForTab', () => {
  const api = cookieApi([
    { id: '0', tabIds: [1], cookies: [{ name: 'UISAuth', value: 'synthetic-session' }, { name: 'other', value: 'x' }] },
    // An incognito window: its own login, though it shares the extension storage.
    { id: '1', tabIds: [2], cookies: [{ name: 'UISAuth', value: 'incognito-session' }] },
    { id: '2', tabIds: [3], cookies: [] },
    { id: '3', tabIds: [4], cookies: [{ name: 'UISAuth', value: 'a' }, { name: 'UISAuth', value: 'b' }] },
  ]);
  it('hashes the session cookie of the tab’s own cookie store', async () => {
    expect(await sessionHashForTab(1, api)).toBe(H);
    expect(await sessionHashForTab(2, api)).toBe(await sha256Hex('incognito-session'));
  });
  it('is null without a session cookie, an error with several or with no store for the tab', async () => {
    expect(await sessionHashForTab(3, api)).toBeNull();
    await expect(sessionHashForTab(4, api)).rejects.toThrow(/2 cookies UISAuth/);
    await expect(sessionHashForTab(9, api)).rejects.toThrow(/úložiště cookies/);
  });
});

describe('onSessionMessage', () => {
  beforeEach(() => vi.stubGlobal('chrome', { runtime: { id: 'self' } }));
  afterEach(() => vi.unstubAllGlobals());
  it('answers only our own content scripts in a tab, and ignores other messages', () => {
    const reply = vi.fn();
    expect(onSessionMessage({ type: 'fetchText' }, { id: 'self', tab: { id: 1 } as chrome.tabs.Tab }, reply)).toBe(false);
    expect(reply).not.toHaveBeenCalled();
    expect(onSessionMessage({ type: 'sessionHash' }, { id: 'other', tab: { id: 1 } as chrome.tabs.Tab }, reply)).toBe(false);
    expect(onSessionMessage({ type: 'sessionHash' }, { id: 'self' }, reply)).toBe(false);
    expect(reply.mock.calls).toEqual([[{ ok: false, error: 'neznámý odesílatel' }], [{ ok: false, error: 'neznámý odesílatel' }]]);
  });
});

describe('the page side', () => {
  let store: Record<string, unknown>;
  let reply: unknown;
  beforeEach(() => {
    store = {};
    vi.stubGlobal('chrome', {
      runtime: { sendMessage: async () => reply },
      storage: {
        local: {
          get: async (k: string | string[]) => Object.fromEntries((Array.isArray(k) ? k : [k]).filter((x) => x in store).map((x) => [x, store[x]])),
          set: async (o: Record<string, unknown>) => void Object.assign(store, o),
          remove: async (k: string | string[]) => (Array.isArray(k) ? k : [k]).forEach((x) => delete store[x]),
        },
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sessionHash never takes a failed or malformed answer for a hash', async () => {
    reply = { ok: true, hash: H };
    expect(await sessionHash()).toBe(H);
    reply = { ok: true, hash: null };
    expect(await sessionHash()).toBeNull();
    reply = { ok: false, error: 'boom' };
    await expect(sessionHash()).rejects.toThrow(/boom/);
    reply = undefined;
    await expect(sessionHash()).rejects.toThrow(/bez odpovědi/);
    reply = { ok: true, hash: 'synthetic-session' };
    await expect(sessionHash()).rejects.toThrow(/neplatný otisk/);
  });

  it('recordSession keeps the hash with the confirmed id, and drops it when there is no cookie', async () => {
    store[UID_KEY] = '111111';
    await recordSession('111111', H);
    expect(store[SESSION_KEY]).toEqual({ uid: '111111', hash: H });
    await recordSession('111111', null);
    expect(SESSION_KEY in store).toBe(false);
  });
});
