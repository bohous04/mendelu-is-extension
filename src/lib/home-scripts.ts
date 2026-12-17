// The IS home page that the dashboard replaces has ~13 parser-blocking scripts in its <head> (jQuery,
// menus, help, the notice-board widget) plus analytics, all from an HTTP/1.1 server. The student's id,
// which every personal cache key needs, sits in the page header after them, so the parser, and with it
// the dashboard, waited for each of them to download and run (0.8-2.6 s measured on 2026-12-17). None of
// it is needed: the IS markup stays hidden under the dashboard, which reads only static HTML from it
// (header, menu, notices). Silencing them only stops that wait: Chrome's preload scanner still downloads
// every <script src> in the head, so those downloads keep competing for the six connections to IS.

const BLOCKED_TYPE = 'text/x-isplus-blocked';

// Set right before the dashboard reloads a silenced page it steps aside from (unsilencedReload), so
// that one load keeps IS's scripts; read and cleared by the next silenceHomeScripts, so it never loops.
const UNSILENCED_FLAG = 'isplus-unsilenced';

/** The HTTP status of this document's navigation, or undefined where the browser does not report it (Safari). */
function navigationStatus(): number | undefined {
  const nav = performance.getEntriesByType('navigation')[0] as (PerformanceNavigationTiming & { responseStatus?: number }) | undefined;
  return nav?.responseStatus || undefined;
}

/** Whether the page asked for one load with IS's scripts, clearing the request. Throws if sessionStorage does. */
function takeUnsilencedFlag(w: Window): boolean {
  const set = w.sessionStorage.getItem(UNSILENCED_FLAG) !== null;
  if (set) w.sessionStorage.removeItem(UNSILENCED_FLAG);
  return set;
}

export type SilenceOptions = {
  /** The iOS app: WebKit's parser and observer timing are untested, so nothing is silenced there (mobile/BRIDGE.md). */
  ios?: boolean;
};

/**
 * From document start: keeps the page's own scripts from running, by giving each one a non-script type
 * before the parser prepares it (a mutation observer runs at the microtask checkpoint the parser performs
 * before every </script>), so the parser no longer waits for them. Only for a 200 answer: the login form
 * IS serves at /auth/ for an expired session comes with 403 and keeps its scripts. Nothing is silenced
 * where the status is unknown, after the document has finished parsing, in the iOS app, on the one load
 * that unsilencedReload asked for, or when sessionStorage is unavailable (without it that reload could not
 * be told apart and would loop). Returns whether scripts are silenced: a page the dashboard then leaves
 * to IS has to be loaded again with them (unsilencedReload).
 */
export function silenceHomeScripts(doc: Document, opts: SilenceOptions = {}, w: Window = window): boolean {
  if (opts.ios || doc.readyState !== 'loading' || navigationStatus() !== 200) return false;
  try {
    if (takeUnsilencedFlag(w)) return false;
  } catch (e) {
    console.warn('IS Mendelu+: sessionStorage není dostupné, skripty IS na úvodní stránce nechávám běžet.', e);
    return false;
  }
  const observer = new MutationObserver((records) => {
    for (const r of records) for (const node of r.addedNodes) if (node.nodeName === 'SCRIPT') (node as HTMLScriptElement).type = BLOCKED_TYPE;
  });
  observer.observe(doc, { childList: true, subtree: true });
  // The parser inserts no scripts after this, and none of IS's ran to insert any.
  doc.addEventListener('DOMContentLoaded', () => observer.disconnect(), { once: true });
  return true;
}

/**
 * Loads this same URL again, with IS's scripts this time: for a silenced page the dashboard steps aside
 * from. Keeps the URL and its query (IS separates parameters with `;`, which URLSearchParams does not
 * split, so appending a parameter is not safe). silenceHomeScripts only runs when sessionStorage worked,
 * so setting the flag here does not throw in practice; if it did, the error surfaces to the caller.
 */
export function unsilencedReload(w: Window = window): void {
  w.sessionStorage.setItem(UNSILENCED_FLAG, '1');
  w.location.replace(w.location.href);
}
