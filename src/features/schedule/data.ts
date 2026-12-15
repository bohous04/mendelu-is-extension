// IS fetchers for the schedule. All go through src/lib/is.ts (same-origin, read-only allow-list).
import { fetchIsDocument, fetchIsText, SessionExpiredError } from '../../lib/is';
import type { ExamTerm, Folder, Lesson, TeachingWeek } from './model';
import { NO_LESSONS_TEXT, parseFolder, parseRegisteredExams, parseSubjectFolders, parseTeachingWeeks, parseTimetableJson, UnrecognisedPageError } from './parse';
import { toIsDate, type DateKey } from './time';

export async function fetchLessons(uid: string, from: DateKey, to: DateKey, signal?: AbortSignal): Promise<Lesson[]> {
  const text = await fetchIsText(
    `/auth/katalog/rozvrhy_view.pl?rozvrh_student=${uid};zobraz=1;format=json;typ_vypisu=konani;konani_od=${toIsDate(from)};konani_do=${toIsDate(to)};lang=cz`,
    signal,
  );
  if (text.trimStart().startsWith('{')) return parseTimetableJson(JSON.parse(text));
  if (/action="\/system\/login\.pl"|name="credential_1"/.test(text)) throw new SessionExpiredError();
  if (NO_LESSONS_TEXT.test(text)) return [];
  throw new UnrecognisedPageError('rozvrh: IS nevrátil JSON');
}

export async function fetchExams(signal?: AbortSignal): Promise<ExamTerm[]> {
  return parseRegisteredExams(await fetchIsDocument('/auth/student/terminy_seznam.pl?lang=cz', signal));
}

/** Without studium+obdobi IS answers "no period with teaching running" outside the teaching part. */
export async function fetchTeachingWeeks(studyId: string, periodId: string, signal?: AbortSignal): Promise<TeachingWeek[]> {
  return parseTeachingWeeks(await fetchIsDocument(`/auth/ca/prehled_tydnu.pl?studium=${studyId};obdobi=${periodId};lang=cz`, signal));
}

export async function fetchSubjectFolders(signal?: AbortSignal): Promise<Record<string, string>> {
  return parseSubjectFolders(await fetchIsDocument('/auth/student/list.pl?lang=cz', signal));
}

export async function fetchFolder(id: string, signal?: AbortSignal): Promise<Folder> {
  return parseFolder(await fetchIsDocument(`/auth/dok_server/slozka.pl?ds=1;id=${id};lang=cz`, signal));
}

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
  if (!id) throw new UnrecognisedPageError('Moje studium: chybí odkaz na osobní rozvrh');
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
