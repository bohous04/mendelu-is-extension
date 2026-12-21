// Cross-origin fetches (outside is.mendelu.cz) go through the service worker,
// which has host_permissions; content scripts would be blocked by CORS.
// It also applies the "Přihlásit automaticky" list's changes, one at a time for all tabs (src/lib/autoreg.ts),
// and hashes the IS session cookie for "the same login as last time" (src/lib/session.ts).
import { isAutoregMessage, runAutoregOp } from './lib/autoreg';
import { onSessionMessage } from './lib/session-bg';
import { onWebiskamMessage } from './lib/webiskam-bg';

const ALLOWED_ORIGINS = new Set(['https://sklubpixie.cz', 'https://skm.mendelu.cz']);

const FETCH_TIMEOUT_MS = 20_000;

type FetchTextRequest = { type: 'fetchText'; url: string };
type FetchTextResponse = { ok: true; text: string } | { ok: false; error: string };

chrome.runtime.onMessage.addListener((msg: unknown, sender, sendResponse: (r: unknown) => void) => {
  // Only our own content scripts (a web page cannot message an extension without externally_connectable).
  if (!isAutoregMessage(msg) || sender.id !== chrome.runtime.id) return false;
  runAutoregOp(msg).then(sendResponse, (e: Error) => sendResponse({ error: e.message }));
  return true;
});

chrome.runtime.onMessage.addListener((msg: FetchTextRequest, _sender, sendResponse: (r: FetchTextResponse) => void) => {
  if (msg?.type !== 'fetchText') return false;
  let url: URL;
  try {
    url = new URL(msg.url);
  } catch {
    sendResponse({ ok: false, error: 'invalid url' });
    return false;
  }
  if (!ALLOWED_ORIGINS.has(url.origin)) {
    sendResponse({ ok: false, error: `origin not allowed: ${url.origin}` });
    return false;
  }
  // A site that accepts the connection and never answers would keep the menu loading until the worker is killed.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  fetch(url.href, { signal: ctrl.signal })
    .then(async (r) => (r.ok ? sendResponse({ ok: true, text: await r.text() }) : sendResponse({ ok: false, error: `HTTP ${r.status}` })))
    .catch((e) => sendResponse({ ok: false, error: ctrl.signal.aborted ? 'server menzy neodpovídá' : String(e) }))
    .finally(() => clearTimeout(timer));
  return true; // async response
});

// The WebISKAM balance: its own messages, a fixed GET of /Konta only (src/lib/webiskam-bg.ts).
chrome.runtime.onMessage.addListener(onWebiskamMessage);

// The hash of the tab's IS session cookie, never the cookie (src/lib/session-bg.ts).
chrome.runtime.onMessage.addListener(onSessionMessage);
