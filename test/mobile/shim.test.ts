// The mobile app's stand-in for the extension API and its bridge to native code.
import { describe, expect, it, vi } from 'vitest';
import manifest from '../../src/static/manifest.json';
import { findTransport, makeCall, transportPlatform, BridgeError, type Reply } from '../../src/mobile/bridge';
import { matchPattern, scriptsFor } from '../../src/mobile/match';
import { dispositionName, installShim, sendFile, WEBISKAM_CONSENT_KEY } from '../../src/mobile/shim';

const at = (u: string) => new URL(u);
const files = (u: string) => scriptsFor(at(u), manifest.content_scripts).flatMap((s) => [...(s.css ?? []), ...(s.js ?? [])]);

describe('content scripts by URL, as the manifest says', () => {
  it('runs the restyle everywhere on IS, the search on signed-in pages and the dashboard only on the home', () => {
    expect(files('https://is.mendelu.cz/auth/')).toEqual(['restyle.css', 'restyle.js', 'app.js', 'search.js']);
    expect(files('https://is.mendelu.cz/auth/?klasicky=1')).toEqual(['restyle.css', 'restyle.js', 'app.js', 'search.js']);
    expect(files('https://is.mendelu.cz/auth/index.pl')).toEqual(['restyle.css', 'restyle.js', 'app.js', 'search.js']);
    expect(files('https://is.mendelu.cz/auth/student/terminy_seznam.pl?studium=1;lang=cz')).toEqual(['restyle.css', 'restyle.js', 'search.js']);
    expect(files('https://is.mendelu.cz/system/login.pl')).toEqual(['restyle.css', 'restyle.js']);
  });

  it('leaves out the excluded e-learning tests and other hosts', () => {
    expect(files('https://is.mendelu.cz/auth/elis/ot/psani_testu.pl?x=1')).toEqual([]);
    expect(files('https://skm.mendelu.cz/')).toEqual([]);
    expect(files('http://is.mendelu.cz/auth/')).toEqual([]);
  });

  it('treats ? and . in a pattern literally and ignores the hash', () => {
    expect(matchPattern('https://is.mendelu.cz/auth/?*', at('https://is.mendelu.cz/auth/?a=1#x'))).toBe(true);
    expect(matchPattern('https://is.mendelu.cz/auth/?*', at('https://is.mendelu.cz/authX'))).toBe(false);
    expect(matchPattern('https://is.mendelu.cz/auth/index.pl*', at('https://is.mendelu.cz/auth/indexXpl'))).toBe(false);
  });

  it('refuses a pattern it cannot match faithfully', () => {
    expect(() => matchPattern('https://*.mendelu.cz/*', at('https://is.mendelu.cz/'))).toThrow(/unsupported/);
  });
});

/** A native side over an in-memory store, recording every call. */
function fakeNative() {
  const store: Record<string, unknown> = {};
  const calls: { op: string; args: any }[] = [];
  const konta: Reply[] = [];
  const transport = async (op: string, args: any): Promise<Reply> => {
    calls.push({ op, args });
    switch (op) {
      case 'storage.get':
        return { ok: true, value: Object.fromEntries(Object.entries(store).filter(([k]) => !args.keys || args.keys.includes(k))) };
      case 'storage.set':
        Object.assign(store, args.items);
        return { ok: true };
      case 'storage.remove':
        for (const k of args.keys) delete store[k];
        return { ok: true };
      case 'fetchText':
        return args.url.startsWith('https://skm.mendelu.cz/') ? { ok: true, value: { text: 'menu' } } : { ok: false, error: `origin not allowed: ${args.url}` };
      case 'file.begin':
        return { ok: true, value: { id: 'f1' } };
      case 'eduroam.available':
        return { ok: true, value: { available: true } };
      case 'eduroam.install':
        return { ok: true, value: { result: 'saved' } };
      case 'webiskam.konta':
        return konta.shift() ?? { ok: false, error: 'no answer queued' };
      case 'webiskam.login':
        return { ok: true, value: { result: 'done' } };
      default:
        return { ok: true };
    }
  };
  return { store, calls, konta, call: makeCall(transport) };
}

function fakeWindow() {
  class A {
    click() {}
  }
  return { addEventListener() {}, HTMLAnchorElement: A } as any;
}

describe('chrome.* shim', () => {
  it('stores, reads and removes through the bridge and tells onChanged listeners', async () => {
    const n = fakeNative();
    const w = fakeWindow();
    installShim(n.call, w);
    const seen: unknown[] = [];
    w.chrome.storage.onChanged.addListener((c: unknown, area: string) => seen.push([area, c]));
    await w.chrome.storage.local.set({ a: { data: [1], fetchedAt: 5, gone: undefined } });
    expect(n.store).toEqual({ a: { data: [1], fetchedAt: 5 } });
    expect(await w.chrome.storage.local.get('a')).toEqual({ a: { data: [1], fetchedAt: 5 } });
    expect(await w.chrome.storage.local.get(null)).toEqual({ a: { data: [1], fetchedAt: 5 } });
    expect(await w.chrome.storage.local.get({ b: 7 })).toEqual({ b: 7 });
    await w.chrome.storage.local.remove('a');
    expect(n.store).toEqual({});
    expect(seen).toEqual([
      ['local', { a: { newValue: { data: [1], fetchedAt: 5 } } }],
      ['local', { a: {} }],
    ]);
  });

  it('answers the menza fetch message like the extension background did', async () => {
    const n = fakeNative();
    const w = fakeWindow();
    installShim(n.call, w);
    expect(await w.chrome.runtime.sendMessage({ type: 'fetchText', url: 'https://skm.mendelu.cz/x' })).toEqual({ ok: true, text: 'menu' });
    expect(await w.chrome.runtime.sendMessage({ type: 'fetchText', url: 'https://evil.example/' })).toEqual({ ok: false, error: 'origin not allowed: https://evil.example/' });
  });

  it('says plainly that extension files do not exist in the app', () => {
    const w = fakeWindow();
    installShim(fakeNative().call, w);
    expect(() => w.chrome.runtime.getURL('map.js')).toThrow(/v aplikaci/);
  });
});

describe('eduroam to native', () => {
  it('asks the phone whether it can save the network and hands it the credentials', async () => {
    const n = fakeNative();
    const w = fakeWindow();
    installShim(n.call, w, 'android');
    const args = { ssid: 'eduroam', p12: 'AA==', password: 'x', ca: 'AQ==', identity: 'a@mendelu.cz', serverName: 'aleph.mendelu.cz', domain: 'mendelu.cz' };
    expect(await w.__isplusMobile.eduroam.available()).toBe(true);
    expect(await w.__isplusMobile.eduroam.install(args)).toBe('saved');
    expect(n.calls.slice(-2)).toEqual([
      { op: 'eduroam.available', args: {} },
      { op: 'eduroam.install', args },
    ]);
  });
});

describe('WebISKAM to native', () => {
  it('asks nothing of WebISKAM before the student allows it, then keeps the consent and reads /Konta natively', async () => {
    const n = fakeNative();
    const w = fakeWindow();
    installShim(n.call, w, 'ios');
    const send = (type: string) => w.chrome.runtime.sendMessage({ type });
    expect(await send('webiskam.granted')).toBe(false);
    expect(await send('webiskam.konta')).toEqual({ ok: false, error: 'IS+ nemá povolený přístup k WebISKAM.', permission: true });
    expect(n.calls.some((c) => c.op.startsWith('webiskam.'))).toBe(false);

    expect(await send('webiskam.ask')).toBe(true);
    expect(n.store).toEqual({ [WEBISKAM_CONSENT_KEY]: true });
    expect(await send('webiskam.granted')).toBe(true);
    n.konta.push({ ok: true, value: { redirected: false, text: '<div class="row vyskaRiadkuKonto"></div>' } }, { ok: true, value: { redirected: true } });
    expect(await send('webiskam.konta')).toEqual({ ok: true, redirected: false, text: '<div class="row vyskaRiadkuKonto"></div>' });
    expect(await send('webiskam.konta')).toEqual({ ok: true, redirected: true });
    n.konta.push({ ok: false, error: 'WebISKAM: HTTP 500' }, { ok: true, value: { redirected: false } });
    expect(await send('webiskam.konta')).toEqual({ ok: false, error: 'WebISKAM: HTTP 500' });
    // A page that did not come is an error, never an empty page (which would read as signed out).
    expect(await send('webiskam.konta')).toEqual({ ok: false, error: 'aplikace neposlala stránku Konta' });
  });

  it('opens the native login window and reports how it ended', async () => {
    const n = fakeNative();
    const w = fakeWindow();
    installShim(n.call, w, 'android');
    expect(await w.__isplusMobile.webiskamLogin()).toBe('done');
    expect(n.calls.at(-1)).toEqual({ op: 'webiskam.login', args: {} });
  });
});

describe('files to native', () => {
  it('sends a file in base64 chunks between begin and end', async () => {
    const n = fakeNative();
    const bytes = new Uint8Array(600 * 1024).map((_, i) => i % 251);
    await sendFile(n.call, new Blob([bytes], { type: 'application/pdf' }), 'a.pdf', 'open');
    expect(n.calls.map((c) => c.op)).toEqual(['file.begin', 'file.chunk', 'file.chunk', 'file.end']);
    expect(n.calls[0].args).toEqual({ name: 'a.pdf', mime: 'application/pdf', size: bytes.length, action: 'open' });
    const back = n.calls.filter((c) => c.op === 'file.chunk').flatMap((c) => [...atob(c.args.data)].map((ch) => ch.charCodeAt(0)));
    expect(new Uint8Array(back)).toEqual(bytes);
  });

  it('aborts a half-sent file and reports the original error', async () => {
    const calls: string[] = [];
    const call = makeCall(async (op) => {
      calls.push(op);
      if (op === 'file.begin') return { ok: true, value: { id: 'f' } };
      if (op === 'file.chunk') return { ok: false, error: 'disk full' };
      return { ok: true };
    });
    await expect(sendFile(call, new Blob(['x']), 'x.txt', 'save')).rejects.toThrow(BridgeError);
    expect(calls).toEqual(['file.begin', 'file.chunk', 'file.abort']);
  });

  it('reads the file name IS sends', () => {
    expect(dispositionName(`attachment; filename="Prednaska 1.pdf"`)).toBe('Prednaska 1.pdf');
    expect(dispositionName(`attachment; filename=plain.pdf`)).toBe('plain.pdf');
    expect(dispositionName(`attachment; filename="x.pdf"; filename*=UTF-8''P%C5%99edn%C3%A1%C5%A1ka.pdf`)).toBe('Přednáška.pdf');
    expect(dispositionName(null)).toBeUndefined();
  });
});

describe('transport', () => {
  it('pairs Android replies with requests by id, in any order', async () => {
    const sent: any[] = [];
    const port: any = { postMessage: (s: string) => sent.push(JSON.parse(s)), onmessage: null };
    const call = makeCall(findTransport({ isplusAndroid: port })!);
    const a = call('storage.get', { keys: ['a'] });
    const b = call('storage.get', { keys: ['b'] });
    port.onmessage({ data: JSON.stringify({ id: sent[1].id, ok: true, value: 'B' }) });
    port.onmessage({ data: JSON.stringify({ id: sent[0].id, ok: false, error: 'nope' }) });
    expect(await b).toBe('B');
    await expect(a).rejects.toThrow('nope');
  });

  it('uses the iOS handler when present and nothing outside the app', async () => {
    const ios = { postMessage: async (m: any) => ({ ok: true, value: m.op }) };
    expect(await makeCall(findTransport({ webkit: { messageHandlers: { isplus: ios } } })!)('ping')).toBe('ping');
    expect(findTransport({})).toBeUndefined();
  });

  it('names the platform by its bridge, which gates iOS-only behaviour', () => {
    expect(transportPlatform({ webkit: { messageHandlers: { isplus: {} } } })).toBe('ios');
    expect(transportPlatform({ isplusAndroid: {} })).toBe('android');
    expect(transportPlatform({})).toBeUndefined();
  });
});

describe('a native side that never answers', () => {
  it('fails a storage request after a while instead of leaving every tab loading forever', async () => {
    vi.useFakeTimers();
    try {
      const call = makeCall(() => new Promise<Reply>(() => {}));
      const got = call('storage.get', { keys: null });
      const failed = expect(got).rejects.toThrow(BridgeError);
      await vi.advanceTimersByTimeAsync(30_000);
      await failed;
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps waiting for what is slow on purpose (a share sheet, a login window)', async () => {
    vi.useFakeTimers();
    try {
      let settled = false;
      const call = makeCall(() => new Promise<Reply>(() => {}));
      call('webiskam.login').then(() => (settled = true), () => (settled = true));
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(settled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
