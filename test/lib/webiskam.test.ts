// The WebISKAM balance (src/lib/webiskam.ts, src/lib/webiskam-bg.ts): the Konta parser on a synthetic page, what each
// answer of the background means, the permission gate, the one GET it may send, and the once-a-minute refresh.
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { prefetch } from '../../src/lib/cache';
import { fetchKontaPage, KONTA_URL, onWebiskamMessage, WEBISKAM_ORIGIN } from '../../src/lib/webiskam-bg';
import { formatKc, KONTA_FRESH_MS, claimKontaRefresh, kontaFromReply, kontaQuery, KontaParseError, parseAmount, WebiskamPermissionError } from '../../src/lib/webiskam';
import manifest from '../../src/static/manifest.json';
import { openBundle } from './browser';
import konta from './fixtures/webiskam-konta.html?raw';
import prihlaseni from './fixtures/webiskam-prihlaseni.html?raw';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('amounts', () => {
  it('reads spaces or NBSP as thousands and a comma as decimals, in haléře', () => {
    expect(parseAmount('1 234,50 Kč')).toBe(123450);
    expect(parseAmount('1 234,50 Kč')).toBe(123450);
    expect(parseAmount(' 98 765 432,01 Kč ')).toBe(9876543201);
    expect(parseAmount('2 000 Kč')).toBe(200000);
    expect(parseAmount('0 Kč')).toBe(0);
    expect(parseAmount('12,5 Kč')).toBe(1250);
    expect(parseAmount('-7,25 Kč')).toBe(-725);
  });
  it('reads the English form on an English page only (WebISKAM follows the language of the device)', () => {
    expect(parseAmount('1,234.50 Kč', true)).toBe(123450);
    expect(parseAmount('12.50 Kč', true)).toBe(1250);
    expect(parseAmount('CZK 1,234,567.8', true)).toBe(123456780);
    expect(parseAmount('-7.25 CZK', true)).toBe(-725);
    expect(parseAmount('2,000 Kč', true)).toBe(200000);
    expect(parseAmount('1 234,50 Kč', true)).toBe(123450);
  });
  it('refuses anything else instead of guessing (never a 0)', () => {
    for (const bad of ['', 'Kč', '12.50 Kč', '1,234.50 Kč', 'CZK 12', '1 23,00 Kč', '12,505 Kč', '12 EUR', 'neznámo']) expect(() => parseAmount(bad), bad).toThrow(KontaParseError);
  });
  it('formats as Czech crowns', () => {
    expect(formatKc(31250)).toBe('312,50 Kč');
    expect(formatKc(123400)).toBe('1 234 Kč');
  });
});

describe('the background’s answer', () => {
  const never = () => {
    throw new Error('not parsed');
  };
  it('a redirect (to /Prihlaseni or Shibboleth.sso) means signed out of WebISKAM', () => {
    expect(kontaFromReply({ ok: true, redirected: true }, never)).toEqual({ state: 'signedOut' });
  });
  it('a missing permission and other failures are errors, not an empty balance', () => {
    expect(() => kontaFromReply({ ok: false, error: 'x', permission: true }, never)).toThrow(WebiskamPermissionError);
    expect(() => kontaFromReply({ ok: false, error: 'WebISKAM: HTTP 500' }, never)).toThrow('HTTP 500');
    expect(() => kontaFromReply(undefined, never)).toThrow();
  });
});

/** chrome.permissions and fetch for webiskam-bg.ts; every fetch is recorded. */
function stubBackground(granted: boolean, answer: () => Response | Partial<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal('chrome', {
    permissions: { contains: vi.fn(async (p: { origins: string[] }) => granted && p.origins.every((o) => o === WEBISKAM_ORIGIN)) },
    tabs: { create: vi.fn(async () => ({})) },
    runtime: { getURL: (p: string) => `chrome-extension://id/${p}` },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return answer();
    }),
  );
  return calls;
}

describe('background: the permission and the one request', () => {
  it('fetches nothing before the permission is granted', async () => {
    const calls = stubBackground(false, () => new Response('x'));
    expect(await fetchKontaPage()).toMatchObject({ ok: false, permission: true });
    expect(calls).toEqual([]);
  });

  it('sends only a GET of /Konta with the cookies, never following a redirect', async () => {
    const calls = stubBackground(true, () => new Response(konta, { status: 200 }));
    expect(await fetchKontaPage()).toEqual({ ok: true, redirected: false, text: konta });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(KONTA_URL);
    expect(calls[0].init).toMatchObject({ method: 'GET', credentials: 'include', redirect: 'manual' });
    expect(calls[0].init?.signal).toBeInstanceOf(AbortSignal);
    expect(calls[0].init?.body).toBeUndefined();
  });

  it('reads a redirect as signed out, an HTTP error as an error', async () => {
    stubBackground(true, () => ({ type: 'opaqueredirect', status: 0, ok: false }));
    expect(await fetchKontaPage()).toEqual({ ok: true, redirected: true });
    stubBackground(true, () => ({ type: 'basic', status: 302, ok: false }));
    expect(await fetchKontaPage()).toEqual({ ok: true, redirected: true });
    stubBackground(true, () => new Response('', { status: 503 }));
    expect(await fetchKontaPage()).toEqual({ ok: false, error: 'WebISKAM: HTTP 503' });
  });

  it('answers only its own messages; none of them carries a URL to fetch', async () => {
    const calls = stubBackground(true, () => new Response(konta));
    const reply = vi.fn();
    expect(onWebiskamMessage({ type: 'fetchText' }, {}, reply)).toBe(false);
    expect(onWebiskamMessage({ type: 'webiskam.konta', url: 'https://webiskam.mendelu.cz/Konta/ZadostOVraceni' } as never, {}, reply)).toBe(true);
    await vi.waitFor(() => expect(reply).toHaveBeenCalled());
    expect(calls.map((c) => c.url)).toEqual([KONTA_URL]);
  });

  it('asks for the permission on an extension page next to the IS tab', async () => {
    stubBackground(false, () => new Response(''));
    const reply = vi.fn();
    onWebiskamMessage({ type: 'webiskam.ask' }, { tab: { id: 7, index: 2 } as chrome.tabs.Tab }, reply);
    await vi.waitFor(() => expect(reply).toHaveBeenCalledWith(true));
    expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'chrome-extension://id/webiskam.html', openerTabId: 7, index: 3 });
  });

  it('is an optional host permission, so an update does not disable the installed extension', () => {
    expect(manifest.optional_host_permissions).toEqual([WEBISKAM_ORIGIN]);
    expect(manifest.host_permissions).not.toContain(WEBISKAM_ORIGIN);
  });
});

describe('refresh at most once a minute', () => {
  it('coming back into view reads again only a minute after the last read, once for all views', () => {
    const t = 1e12;
    expect(claimKontaRefresh(undefined, t)).toBe(false); // the first load is still on its way
    expect(claimKontaRefresh(t, t + KONTA_FRESH_MS - 1)).toBe(false);
    expect(claimKontaRefresh(t, t + KONTA_FRESH_MS)).toBe(true);
    // Menza and Profil open together: the second view finds the slot taken, also with an older stored balance.
    expect(claimKontaRefresh(t, t + KONTA_FRESH_MS)).toBe(false);
    expect(claimKontaRefresh(t, t + 2 * KONTA_FRESH_MS - 1)).toBe(false);
    expect(claimKontaRefresh(t, t + 2 * KONTA_FRESH_MS)).toBe(true);
  });

  it('a stored balance under a minute old is shown without a request', async () => {
    const store: Record<string, unknown> = { 'isplus:uid': '123456' };
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: async (k: string | string[]) => Object.fromEntries((Array.isArray(k) ? k : [k]).filter((x) => x in store).map((x) => [x, store[x]])),
          set: async (o: Record<string, unknown>) => void Object.assign(store, o),
        },
      },
    });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_000_000_000_000);
    const q = kontaQuery('123456');
    expect(q.key).toBe('isplus:123456:webiskam:konta');
    let n = 0;
    const fetcher = async () => ({ state: 'ok' as const, accounts: [{ name: 'Hlavní konto', halere: ++n, topUp: true }] });
    const load = () => prefetch(q.key, fetcher, q.fresh, new AbortController().signal);
    await load();
    vi.setSystemTime(1_000_000_000_000 + 59_000);
    await load();
    expect(n).toBe(1);
    vi.setSystemTime(1_000_000_000_000 + 60_000);
    await load();
    expect(n).toBe(2);
  });
});

const b = await openBundle('src/lib/webiskam.ts');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('the Konta page in Chromium', () => {
  const parse = (html: string) => (b as Exclude<typeof b, string>).parse<any>('parseKonta', html);

  it('reads every account, its amount and whether it can be topped up', async () => {
    expect(await parse(konta)).toEqual({
      state: 'ok',
      accounts: [
        { name: 'Hlavní konto', halere: 123450, topUp: true },
        { name: 'Ubytovací kauce', halere: 200000, topUp: false },
        { name: 'Rezervační kauce', halere: 0, topUp: true },
      ],
    });
  });

  it('knows the main account by its top-up link when WebISKAM is in another language', async () => {
    const english = konta.replace('Hlavn&#237; konto</div>', 'Main account</div>').replace('1&nbsp;234,50 Kč', '1,234.50 Kč').replace('<html>', '<html lang="en">');
    expect((await parse(english)).accounts[0]).toEqual({ name: 'Hlavní konto', halere: 123450, topUp: true });
  });

  it('a page without account rows is WebISKAM’s login: signed out', async () => {
    expect(await parse(prihlaseni)).toEqual({ state: 'signedOut' });
  });

  it('a signed-in page (logout form) without account rows has changed: a parse error, not signed out', async () => {
    expect(await parse(konta.replace(/vyskaRiadkuKonto/g, 'riadokKonta'))).toMatchObject({ name: 'KontaParseError' });
  });

  it('rows that do not read are a parse error, never a balance of 0', async () => {
    expect(await parse(konta.replace('1&nbsp;234,50 Kč', 'neznámo'))).toMatchObject({ name: 'KontaParseError' });
    expect(await parse(konta.replace(/ text-right/g, ''))).toMatchObject({ name: 'KontaParseError' });
    expect(await parse(konta.replace('Hlavn&#237; konto</div>', 'Jiné konto</div>').replace('/Platby/NabitiKonta/0', '/Platby/NabitiKonta/9'))).toMatchObject({ name: 'KontaParseError' });
  });
});
