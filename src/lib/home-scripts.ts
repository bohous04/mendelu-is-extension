// The IS home page that the dashboard replaces has ~13 parser-blocking scripts in its <head> (jQuery,
// menus, help, the notice-board widget) plus analytics, all from an HTTP/1.1 server. The student's id,
// which every personal cache key needs, sits in the page header after them, so the dashboard waited
// for all of them (0.8-2.6 s measured on 2026-12-17), and they held the browser's six connections to IS
// that the dashboard's own requests queue for. None of it is needed: the IS markup stays hidden under
// the dashboard, which reads only static HTML from it (header, menu, notices).

const BLOCKED_TYPE = 'text/x-isplus-blocked';

/** The HTTP status of this document's navigation, or undefined where the browser does not report it (Safari). */
function navigationStatus(): number | undefined {
  const nav = performance.getEntriesByType('navigation')[0] as (PerformanceNavigationTiming & { responseStatus?: number }) | undefined;
  return nav?.responseStatus || undefined;
}

/**
 * From document start: stops the parser from fetching and running the page's own scripts, by giving each
 * one a non-script type before the parser prepares it (a mutation observer runs at the microtask
 * checkpoint the parser performs before every </script>). Only for a 200 answer: the login form IS
 * serves at /auth/ for an expired session comes with 403 and keeps its scripts. Where the status is
 * unknown nothing is silenced. Returns whether scripts are silenced: a page the dashboard then leaves to
 * IS has to be loaded again with them (classicHomeUrl).
 */
export function silenceHomeScripts(doc: Document): boolean {
  if (navigationStatus() !== 200) return false;
  const observer = new MutationObserver((records) => {
    for (const r of records) for (const node of r.addedNodes) if (node.nodeName === 'SCRIPT') (node as HTMLScriptElement).type = BLOCKED_TYPE;
  });
  observer.observe(doc, { childList: true, subtree: true });
  // The parser inserts no scripts after this, and none of IS's ran to insert any.
  doc.addEventListener('DOMContentLoaded', () => observer.disconnect(), { once: true });
  return true;
}

/** The untouched IS home (content/app.tsx leaves it alone), for when the dashboard steps aside from a silenced page. */
export const classicHomeUrl = '/auth/?klasicky=1';
