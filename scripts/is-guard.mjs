// The read-only guard of every script that drives a browser with the real IS session (shot.mjs,
// campus-rooms.mjs). Some plain GET links in IS change state (exam registration, watchdogs, e-mail
// settings, logout), so besides every non-GET request to IS, every URL carrying a mutating parameter or
// script is aborted. One list for all scripts, so a pattern added here protects each of them. `email` covers
// email_on and IS's e-mail form links (email=1), as src/lib/is.ts FORBIDDEN_PARAMS does; `_tisk` the document
// prints of tisk_dokumentu.pl (each makes a document, see src/lib/documents.ts); `osnova=` and `provest` enter an
// e-osnova (.research/eosnovy.md).
export const MUTATING = /(prihlasit_ihned|odhlasit_ihned|aktivace|email|logout|_odeslat|terminy_prihlaseni\.pl|odevzdavarny_odevzdani\.pl|registrace\.pl|oblibeny_predmet_conf\.pl|zadani_zadosti\.pl|oznacit_|oznacene|_tisk|osnova=|provest)/i;

/**
 * Routes `ctx`'s requests to IS through the guard and returns the list it fills with what it blocked.
 * delayMs holds each allowed IS request back that long, so a crawl does not fire hundreds of pages at once.
 */
export async function guardIs(ctx, { delayMs = 0 } = {}) {
  const blocked = [];
  await ctx.route(/^https:\/\/is\.mendelu\.cz\//, async (route) => {
    const req = route.request();
    if (req.method() !== 'GET' || MUTATING.test(req.url())) {
      blocked.push(`${req.method()} ${req.url().replace(/[?;].*/, '')}`);
      return route.abort('blockedbyclient');
    }
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    return route.continue();
  });
  return blocked;
}
