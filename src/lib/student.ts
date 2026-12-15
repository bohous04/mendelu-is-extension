// The signed-in student's IS person id. Every personal cache key carries it (see personalKey), so a
// second student signing in on the same browser never sees the first one's data.
import { useEffect, useState } from 'preact/hooks';
import { IsPageError } from './is';
import { claimStorageFor } from './personal';

/** The student's IS person id, as shown in the IS page header that our dashboard replaces. */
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

let current: Promise<string> | undefined;

/**
 * The id of the student signed in on this page, read from the live IS header. Nothing personal is
 * read from the cache before it is known and the storage has been claimed for it.
 */
function currentUid(): Promise<string> {
  current ??= (async () => {
    const live = await waitForPageUid();
    if (!live) throw new IsPageError('V hlavičce IS chybí id přihlášeného studenta');
    await claimStorageFor(live);
    return live;
  })();
  return current;
}

export function useStudentUid(): { uid: string | undefined; error: Error | undefined } {
  const [uid, setUid] = useState<string>();
  const [error, setError] = useState<Error>();
  useEffect(() => {
    currentUid().then(setUid, (e) => setError(e instanceof Error ? e : new Error(String(e))));
  }, []);
  return { uid, error };
}
