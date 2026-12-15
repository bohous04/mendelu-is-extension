// The signed-in student's IS person id. Every personal cache key carries it (see personalKey), so a
// second student signing in on the same browser never sees the first one's data.
import { useEffect, useState } from 'preact/hooks';
import { fetchIsText, IsPageError } from './is';

const UID_KEY = 'rozvrh:uid';

/** The student's IS person id, as shown in the IS page header that our dashboard replaces. */
function uidFromPage(): string | undefined {
  const href = document.querySelector('.user-info a[href*="clovek.pl?id="]')?.getAttribute('href');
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

async function uidFromPortal(): Promise<string> {
  const text = await fetchIsText('/auth/student/moje_studium.pl?lang=cz');
  const id = /rozvrh_student=(\d+)/.exec(text)?.[1];
  if (!id) throw new IsPageError('Moje studium: chybí odkaz na osobní rozvrh');
  return id;
}

/**
 * Calls `onUid` with the stored id right away (when there is one), then again only if the live
 * page says it is someone else (another student signed in on this browser).
 */
export async function resolveUid(onUid: (uid: string) => void): Promise<void> {
  const stored = (await chrome.storage.local.get(UID_KEY))[UID_KEY] as string | undefined;
  if (stored) onUid(stored);
  // The page header is the fastest source; the portal page is the same fact from another IS page,
  // needed only when the header could not be read and nothing is stored yet.
  const live = (await waitForPageUid()) ?? stored ?? (await uidFromPortal());
  if (live !== stored) {
    await chrome.storage.local.set({ [UID_KEY]: live });
    onUid(live);
  }
}

export function useStudentUid(): { uid: string | undefined; error: Error | undefined } {
  const [uid, setUid] = useState<string>();
  const [error, setError] = useState<Error>();
  useEffect(() => {
    resolveUid(setUid).catch((e) => setError(e instanceof Error ? e : new Error(String(e))));
  }, []);
  return { uid, error };
}
