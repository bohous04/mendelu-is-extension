// The part of the extension API our code uses (chrome.storage.local, storage.onChanged and
// runtime.sendMessage for the menza fetch), implemented over the native bridge, plus file saving:
// a WebView has no download manager for blob: links or for links with a `download` attribute.
import { isAutoregMessage, runAutoregOp } from '../lib/autoreg';
import { nativeResult } from '../lib/eduroam';
import { assertIsUrlWithoutMutation } from '../lib/is';
import type { NativeWebiskamLogin, NativeWifi } from '../lib/platform';
import type { KontaReply } from '../lib/webiskam-bg';
import type { Call, Platform } from './bridge';

type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>;
type Listener = (changes: Changes, area: string) => void;

// Base64 over the bridge, in pieces small enough for one message on both platforms.
const CHUNK_BYTES = 512 * 1024;

export type FileAction = 'save' | 'open';

/** Hands `blob` to the phone: `save` offers to keep it (share sheet / Downloads), `open` shows it in the system viewer. */
export async function sendFile(call: Call, blob: Blob, name: string, action: FileAction): Promise<void> {
  const { id } = await call<{ id: string }>('file.begin', { name, mime: blob.type || 'application/octet-stream', size: blob.size, action });
  try {
    for (let at = 0; at < blob.size; at += CHUNK_BYTES) {
      await call('file.chunk', { id, data: await base64(blob.slice(at, at + CHUNK_BYTES)) });
    }
  } catch (e) {
    // The chunk's own error is the one to report; a failed abort only leaves a partial temp file natively.
    await call('file.abort', { id }).catch(() => {});
    throw e;
  }
  await call('file.end', { id });
}

async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  // fromCharCode takes arguments, so a big chunk goes in slices under the engines' argument limit.
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** The file name in a Content-Disposition header (RFC 6266 filename* wins over filename). */
export function dispositionName(header: string | null): string | undefined {
  if (!header) return undefined;
  const star = /filename\*\s*=\s*[^']*'[^']*'([^;]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      // A malformed filename* falls through to the plain filename below.
    }
  }
  const plain = /filename\s*=\s*("([^"]*)"|[^;]+)/i.exec(header);
  return plain ? (plain[2] ?? plain[1]).trim() : undefined;
}

/** Saves what a link with a `download` attribute points to: a blob of ours or an IS file. Other origins are left to the WebView. */
export async function saveLink(call: Call, a: HTMLAnchorElement): Promise<boolean> {
  const url = new URL(a.href, location.href);
  let blob: Blob;
  let name = a.getAttribute('download') || undefined;
  if (url.protocol === 'blob:') {
    blob = await (await fetch(url.href)).blob();
  } else if (url.origin === location.origin) {
    assertIsUrlWithoutMutation(url);
    const res = await fetch(url.href, { credentials: 'include' });
    if (!res.ok) throw new Error(`IS ${url.pathname}: HTTP ${res.status}`);
    name ??= dispositionName(res.headers.get('content-disposition'));
    blob = await res.blob();
  } else {
    return false;
  }
  await sendFile(call, blob, name ?? (url.pathname.split('/').pop() || 'soubor'), 'save');
  return true;
}

/**
 * The student's "Zobrazit zůstatek ISIC" in the app, kept as the extension keeps its optional host permission: nothing
 * goes to WebISKAM before it (mobile/BRIDGE.md, "WebISKAM").
 */
export const WEBISKAM_CONSENT_KEY = 'webiskam:consent';

/** background.ts's webiskam.* messages (src/lib/webiskam-bg.ts), answered the same way: the page is read natively. */
async function webiskamMessage(call: Call, type: string): Promise<unknown> {
  if (type === 'webiskam.granted') {
    const got = await call<Record<string, unknown>>('storage.get', { keys: [WEBISKAM_CONSENT_KEY] });
    return got[WEBISKAM_CONSENT_KEY] === true;
  }
  if (type === 'webiskam.ask') {
    await call('storage.set', { items: { [WEBISKAM_CONSENT_KEY]: true } });
    return true;
  }
  const granted = await webiskamMessage(call, 'webiskam.granted');
  if (!granted) return { ok: false, error: 'IS+ nemá povolený přístup k WebISKAM.', permission: true } satisfies KontaReply;
  const page = await call<{ redirected: boolean; text?: string }>('webiskam.konta');
  if (page.redirected) return { ok: true, redirected: true } satisfies KontaReply;
  if (typeof page.text !== 'string') throw new Error('aplikace neposlala stránku Konta');
  return { ok: true, redirected: false, text: page.text } satisfies KontaReply;
}

const WEBISKAM_TYPES = new Set(['webiskam.granted', 'webiskam.ask', 'webiskam.konta']);

export function installShim(call: Call, w: Window & typeof globalThis = window, platform?: Platform, demo = false): void {
  const listeners = new Set<Listener>();
  const fire = (changes: Changes) => listeners.forEach((l) => l(changes, 'local'));

  const local = {
    async get(keys?: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>> {
      const list = keys == null ? null : typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      const got = await call<Record<string, unknown>>('storage.get', { keys: list });
      // The object form gives defaults for missing keys, as in chrome.storage.
      return keys && typeof keys === 'object' && !Array.isArray(keys) ? { ...keys, ...got } : got;
    },
    async set(items: Record<string, unknown>): Promise<void> {
      // JSON in and out, so what is stored is exactly what a later get returns (chrome.storage drops undefined too).
      const json = JSON.parse(JSON.stringify(items)) as Record<string, unknown>;
      await call('storage.set', { items: json });
      fire(Object.fromEntries(Object.entries(json).map(([k, v]) => [k, { newValue: v }])));
    },
    async remove(keys: string | string[]): Promise<void> {
      const list = typeof keys === 'string' ? [keys] : keys;
      await call('storage.remove', { keys: list });
      fire(Object.fromEntries(list.map((k) => [k, {}])));
    },
  };

  const runtime = {
    // background.ts's messages: a text fetch from an allow-listed origin (the native side checks the list), the
    // "Přihlásit automaticky" list's changes, applied here in order: the app is the one page that has the list, the
    // WebISKAM balance's, and the IS session cookie's hash.
    async sendMessage(msg: { type?: string; url?: string }) {
      if (isAutoregMessage(msg)) return runAutoregOp(msg).catch((e: Error) => ({ error: e.message }));
      if (WEBISKAM_TYPES.has(msg?.type ?? '')) {
        return webiskamMessage(call, msg.type!).catch((e: Error) => (msg.type === 'webiskam.konta' ? { ok: false, error: e.message } : { error: e.message }));
      }
      // The hash of the IS session cookie, made natively: the cookie itself never reaches the page (src/lib/session.ts).
      if (msg?.type === 'sessionHash') {
        try {
          return { ok: true, hash: (await call<{ hash: string | null }>('session.hash')).hash };
        } catch (e) {
          return { ok: false, error: (e as Error).message };
        }
      }
      if (msg?.type !== 'fetchText') throw new Error(`unknown message: ${String(msg?.type)}`);
      try {
        return { ok: true, text: (await call<{ text: string }>('fetchText', { url: msg.url })).text };
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    },
    getURL(path: string): string {
      throw new Error(`chrome.runtime.getURL(${path}): v aplikaci nejsou soubory rozšíření`);
    },
  };

  (w as any).chrome = {
    storage: { local, onChanged: { addListener: (l: Listener) => listeners.add(l), removeListener: (l: Listener) => listeners.delete(l) } },
    runtime,
  };

  const save = (a: HTMLAnchorElement) => {
    saveLink(call, a).catch((e: Error) => {
      console.error('IS+: soubor se nepodařilo uložit', e);
      call('toast', { text: `Soubor se nepodařilo uložit: ${e.message}` }).catch(() => {});
    });
  };
  const downloadLink = (a: HTMLAnchorElement) => a.hasAttribute('download') && (a.href.startsWith('blob:') || new URL(a.href, location.href).origin === location.origin);

  // Bubble phase on window: a click our own UI already handled (preventDefault, e.g. a preview) stays handled.
  w.addEventListener('click', (ev) => {
    if (ev.defaultPrevented || ev.button !== 0) return;
    const a = ev.composedPath().find((n): n is HTMLAnchorElement => n instanceof w.HTMLAnchorElement);
    if (!a || !downloadLink(a)) return;
    ev.preventDefault();
    save(a);
  });
  // A detached <a download> clicked from code (Files' save(), the .ics export) never reaches window.
  const click = w.HTMLAnchorElement.prototype.click;
  w.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (!this.isConnected && downloadLink(this)) save(this);
    else click.call(this);
  };

  const eduroam: NativeWifi = {
    available: () => call<{ available: boolean }>('eduroam.available').then((v) => v.available === true),
    install: (args) => call('eduroam.install', args).then(nativeResult),
  };
  const webiskamLogin: NativeWebiskamLogin = () =>
    call<{ result: string }>('webiskam.login').then((v) => {
      if (v.result !== 'done' && v.result !== 'cancelled') throw new Error(`neznámý výsledek přihlášení: ${String(v.result)}`);
      return v.result;
    });
  (w as any).__isplusMobile = { platform, demo, openFile: (blob: Blob, name: string) => sendFile(call, blob, name, 'open'), eduroam, webiskamLogin };
}
