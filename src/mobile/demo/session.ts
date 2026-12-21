// The apps' demo mode, inside the demo document (mobile/BRIDGE.md, "Demo mode"): the dashboard runs as for a signed-in
// student, but every answer it gets is invented (fixtures.ts). Installed at document start, before any content script:
//
// - IS: fetch, XMLHttpRequest and sendBeacon to is.mendelu.cz never reach the network; fetch gets the fixture page or
//   fails. The native shell blocks IS requests in demo mode as well.
// - Storage: chrome.storage (the bridge's storage.*), localStorage and sessionStorage live in this document's memory
//   only, so the student's real cache and settings are neither read nor written, and everything is gone on exit.
// - Menza pages come from the fixtures too; the Vzhled setting is not sent to the native side (on Android a change
//   of scheme recreates the activity, which would end the demo).
// - Links into IS are not followed (a toast says why); a banner says the data are invented and ends the demo.
import buildings from '../../features/map/buildings.json';
import rooms from '../../features/map/rooms.json';
import { assertIsUrlWithoutMutation } from '../../lib/is';
import type { Call, Reply, Transport } from '../bridge';
import { demoFixtures, type Fixtures } from './fixtures';

/** What fetch gives for an IS page the demo has no fixture for: a plain message, shown as it is. */
const NOT_IN_DEMO = 'Tohle v ukázce není.';

export function fixturesNow(now = new Date()): Fixtures {
  return demoFixtures(now, { buildings, rooms }, { oneClick: true });
}

/**
 * Sets the demo up in this document, before any content script runs: the transport to build the shim's call on, and
 * `start` for the rest once that call exists. The fixtures' calendar is built around this moment.
 */
export function openDemo(native: Transport, w: Window & typeof globalThis = window) {
  const fixtures = fixturesNow();
  installDemoNetwork(w, fixtures);
  installDemoStorage(w);
  return {
    transport: demoTransport(native, fixtures),
    start(call: Call) {
      guardIsLinks(w, call);
      const banner = () => showBanner(w.document, call);
      if (w.document.readyState === 'loading') w.document.addEventListener('DOMContentLoaded', banner, { once: true });
      else banner();
    },
  };
}

/** Native ops the demo answers itself; everything else (files, toasts, demo.stop) still goes to the native side. */
function demoTransport(native: Transport, fixtures: Fixtures): Transport {
  const store = new Map<string, unknown>();
  const ok = (value?: unknown): Reply => ({ ok: true, value });
  return async (op, args) => {
    switch (op) {
      case 'storage.get': {
        const keys = args.keys as string[] | null;
        return ok(Object.fromEntries([...store].filter(([k]) => !keys || keys.includes(k))));
      }
      case 'storage.set':
        for (const [k, v] of Object.entries(args.items as Record<string, unknown>)) store.set(k, v);
        return ok();
      case 'storage.remove':
        for (const k of args.keys as string[]) store.delete(k);
        return ok();
      case 'fetchText': {
        const text = fixtures.menzaPage(String(args.url));
        return text === undefined ? { ok: false, error: NOT_IN_DEMO } : ok({ text });
      }
      case 'theme.set':
        return ok();
      // No IS login in the demo: the dashboard waits for the demo document's header, as without a stored one.
      case 'session.hash':
        return ok({ hash: null });
      // The balance is hidden in the demo (src/app/Isic.tsx); should anything still ask, WebISKAM is not the demo's.
      case 'webiskam.konta':
      case 'webiskam.login':
        return { ok: false, error: NOT_IN_DEMO };
      default:
        return native(op, args);
    }
  };
}

const isIs = (url: string | URL, base: string) => {
  try {
    return new URL(url, base).hostname === 'is.mendelu.cz';
  } catch {
    return false;
  }
};

const mutates = (url: URL) => {
  try {
    assertIsUrlWithoutMutation(url);
    return false;
  } catch {
    return true;
  }
};

/** fetch, XHR and sendBeacon to IS answered from the fixtures (fetch) or refused; other origins are left alone. */
function installDemoNetwork(w: Window & typeof globalThis, fixtures: Fixtures): void {
  const base = () => w.location.href;
  const fetch0 = w.fetch.bind(w);
  w.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof w.Request ? input.url : String(input);
    if (!isIs(url, base())) return fetch0(input, init);
    const method = (init?.method ?? (input instanceof w.Request ? input.method : 'GET')).toUpperCase();
    const target = new URL(url, base());
    // A mutating link (one-click registration, a print) must fail as it would without the demo, not get a page back.
    const body = method === 'GET' && !mutates(target) ? fixtures.isPage(target.href) : undefined;
    if (body === undefined) {
      console.warn('IS+ (ukázka): na tohle ukázka neodpovídá', method, target.pathname);
      throw new Error(NOT_IN_DEMO);
    }
    const type = body.startsWith('{') ? 'application/json' : 'text/html; charset=utf-8';
    return new w.Response(body, { status: 200, headers: { 'content-type': type } });
  };
  const open0 = w.XMLHttpRequest.prototype.open;
  w.XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: unknown[]) {
    if (isIs(args[1] as string, base())) throw new w.DOMException(NOT_IN_DEMO, 'NetworkError');
    return (open0 as (...a: unknown[]) => void).apply(this, args);
  } as typeof open0;
  const beacon0 = w.navigator.sendBeacon?.bind(w.navigator);
  if (beacon0) w.navigator.sendBeacon = (url, data) => !isIs(url, base()) && beacon0(url, data);
}

/** localStorage and sessionStorage of this document in memory: the real ones are not read or written. */
function installDemoStorage(w: Window & typeof globalThis): void {
  const memory = new Map<Storage, Map<string, string>>();
  const real = [w.localStorage, w.sessionStorage];
  const mem = (s: Storage) => {
    if (!real.includes(s)) return undefined;
    let m = memory.get(s);
    if (!m) memory.set(s, (m = new Map()));
    return m;
  };
  const p = w.Storage.prototype;
  const { getItem, setItem, removeItem, clear, key } = p;
  p.getItem = function (k) {
    const m = mem(this);
    return m ? (m.get(String(k)) ?? null) : getItem.call(this, k);
  };
  p.setItem = function (k, v) {
    const m = mem(this);
    if (m) m.set(String(k), String(v));
    else setItem.call(this, k, v);
  };
  p.removeItem = function (k) {
    const m = mem(this);
    if (m) m.delete(String(k));
    else removeItem.call(this, k);
  };
  p.clear = function () {
    const m = mem(this);
    if (m) m.clear();
    else clear.call(this);
  };
  p.key = function (i) {
    const m = mem(this);
    return m ? ([...m.keys()][i] ?? null) : key.call(this, i);
  };
  // On the prototype: older WebViews (Chrome 133) refuse an accessor defined on a Storage instance itself.
  const length = Object.getOwnPropertyDescriptor(p, 'length')!.get!;
  Object.defineProperty(p, 'length', {
    configurable: true,
    get(this: Storage) {
      const m = mem(this);
      return m ? m.size : length.call(this);
    },
  });
}

/** A tap on a link into IS (other than this page's own #routes) does nothing but say why. */
function guardIsLinks(w: Window & typeof globalThis, call: Call): void {
  const here = () => w.location.origin + w.location.pathname + w.location.search;
  w.addEventListener(
    'click',
    (ev) => {
      const a = ev.composedPath().find((n): n is HTMLAnchorElement => n instanceof w.HTMLAnchorElement && !!n.getAttribute('href'));
      if (!a || !isIs(a.href, w.location.href)) return;
      const url = new URL(a.href);
      if (url.origin + url.pathname + url.search === here() && !a.hasAttribute('download')) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      call('toast', { text: 'V ukázce se stránky IS neotevírají.' }).catch(() => {});
    },
    true,
  );
  w.addEventListener('submit', (ev) => ev.preventDefault(), true);
}

// A strip in the page's flow at the very top, sticky, so it never covers the dashboard's own header.
const BANNER_CSS = `:host{all:initial;display:block;position:sticky;top:0;z-index:2147483646}
div{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:4px 6px 4px 20px;background:#1f2a12;color:#fff;
font:600 14px/1.25 ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
button{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;min-height:44px;padding:0 18px;border-radius:12px;background:#79be15;color:#0f1a06;font-weight:600}
button:focus-visible{outline:2px solid #fff;outline-offset:2px}`;

/** The always visible "Ukázka s vymyšlenými daty · Ukončit" strip; Ukončit hands over to the native side (demo.stop). */
function showBanner(doc: Document, call: Call): HTMLElement {
  const host = doc.createElement('div');
  host.id = 'isplus-demo-banner';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>${BANNER_CSS}</style><div role="status"><span>Ukázka s vymyšlenými daty</span><button type="button">Ukončit</button></div>`;
  shadow.querySelector('button')!.addEventListener('click', () => {
    call('demo.stop').catch((e: Error) => call('toast', { text: `Ukázku se nepodařilo ukončit: ${e.message}` }).catch(() => {}));
  });
  const root = doc.getElementById('isplus-root');
  if (root) root.before(host);
  else doc.documentElement.prepend(host);
  return host;
}
