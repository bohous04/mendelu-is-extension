// The signed-in student's IS person id, read from the live IS page header. Kept free of UI code so the
// small search.js content script can use it without Preact. Every personal cache key carries it (see
// personalKey), so a second student signing in on the same browser never sees the first one's data.
import { IsPageError } from './is';
import { claimStorageFor } from './personal';
import { readSameLogin, recordSession, sessionHash } from './session';

/** The student's IS person id, as shown in the IS page header (on the dashboard: the hidden IS markup under it). */
export function uidFromPage(doc: ParentNode = document): string | undefined {
  const href = doc.querySelector('.user-info a[href*="clovek.pl?id="]')?.getAttribute('href');
  return /[?;&]id=(\d+)/.exec(href ?? '')?.[1];
}

/** Resolves once the IS header has been parsed (it comes early in the HTML) or the document is complete. */
function waitForPageUid(): Promise<string | undefined> {
  return new Promise((resolve) => {
    const now = uidFromPage();
    if (now || document.readyState !== 'loading') return resolve(now);
    const obs = new MutationObserver(() => {
      const id = uidFromPage();
      if (id) done(id);
    });
    const done = (id: string | undefined) => {
      obs.disconnect();
      document.removeEventListener('DOMContentLoaded', onReady);
      resolve(id);
    };
    const onReady = () => done(uidFromPage());
    obs.observe(document, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', onReady);
  });
}

let pageHash: Promise<string | null> | undefined;

/**
 * The hash of the IS session cookie this page came with, read once, when the page first asks (at document start on
 * the dashboard): the header it confirms is paired with that cookie, not with one another tab has set since.
 */
function pageSessionHash(): Promise<string | null> {
  if (!pageHash) {
    pageHash = sessionHash();
    // Each user handles a failure itself; a page that never gets to recording must not report it as unhandled.
    pageHash.catch(() => undefined);
  }
  return pageHash;
}

let current: Promise<string> | undefined;

/**
 * The id of the student signed in on this page, read from the live IS header. Nothing personal is
 * read from the cache before it is known and the storage has been claimed for it, except under the same
 * IS login as the one it was last confirmed under (provisionalUid).
 */
export function currentUid(): Promise<string> {
  current ??= (async () => {
    const live = await waitForPageUid();
    if (!live) throw new IsPageError('V hlavičce IS chybí id přihlášeného studenta');
    await claimStorageFor(live);
    // Not awaited: the id is confirmed either way; without the record the next page just waits for the header.
    pageSessionHash()
      .then((hash) => recordSession(live, hash))
      .catch((e) => console.warn('IS+: přihlášení se nepodařilo zapamatovat, příště se počká na hlavičku IS.', e));
    return live;
  })();
  return current;
}

let provisional: Promise<string | undefined> | undefined;
let provisionalGiven = false;

/**
 * The stored student, when this page's IS session cookie is the one the header last confirmed them under
 * (src/lib/session.ts): their stored data may show before the header arrives. Undefined otherwise; a cookie or
 * storage read that fails is undefined too (logged), so the page waits for the header as it would without this.
 * currentUid still confirms it, and its answer wins.
 */
export function provisionalUid(): Promise<string | undefined> {
  provisional ??= readSameLogin(pageSessionHash()).then(
    (uid) => {
      if (uid) provisionalGiven = true;
      return uid;
    },
    (e) => {
      console.warn('IS+: nevím, zda jde o stejné přihlášení; čekám na hlavičku IS.', e);
      return undefined;
    },
  );
  return provisional;
}

/**
 * Resolves once a load of `owner`'s data may go to IS and into storage: at once, unless this page handed out a
 * provisional id; then once the header confirms that id (rejects when it shows someone else or nobody). So the
 * provisional id only shows what is stored, and every request and write waits for the header as before.
 */
export async function confirmedFor(owner: string): Promise<void> {
  if (!provisionalGiven) return;
  if ((await currentUid()) !== owner) throw new IsPageError('IS ukazuje jiné přihlášení než uložená data');
}
