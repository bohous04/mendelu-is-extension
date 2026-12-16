// Registering for and leaving an exam term: the only code in the extension that sends a request which
// changes something in IS. It follows IS's own one-click link of the term row (Term.oneClick, validated
// by oneClickLink when the list was parsed and again here), once, after the student confirmed it.
//
// Whether it worked is decided by the term list read again afterwards, never by IS's answer to the
// link: that answer is only searched for IS's message, to explain a failure. The fresh list goes into
// the shared terms cache, so Rozvrh and Předměty show the same state.
//
// Never retried (a lost answer may still have registered you), never prefetched, one at a time.
import { SessionExpiredError } from './is';
import { fetchTermList, oneClickLink, termsKey, type OneClick, type Term, type TermList } from './terms';

export type RegistrationAction = OneClick['action'];

export type RegistrationOutcome =
  /** The re-read list confirms it. */
  | { kind: 'done'; list: TermList }
  /** The re-read list shows it did not happen; isMessage is IS's own explanation when it gave one. */
  | { kind: 'failed'; list: TermList; isMessage: string | undefined }
  /** IS asked for a new sign-in: nothing changed. */
  | { kind: 'expired' }
  /** The list could not be read again, so nobody knows yet whether it happened. */
  | { kind: 'unverified'; isMessage: string | undefined };

/** The one-click action IS offers for this term right now, if any. */
export const oneClickAction = (t: Term): RegistrationAction | undefined => t.oneClick?.action;

let inFlight = false;

export class RegistrationBusyError extends Error {
  constructor() {
    super('Jiné přihlášení nebo odhlášení ještě běží.');
  }
}

/** IS's message box on the page it answered with (div.uis_msg, a failure box first). */
function isMessage(html: string): string | undefined {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const box = doc.querySelector('div.uis_msg.ko') ?? doc.querySelector('div.uis_msg');
  const text = (box?.textContent ?? '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 300) : undefined;
}

const isLoginPage = (html: string) => /action="\/system\/login\.pl"|name="credential_1"/.test(html);

/**
 * Sends the term's one-click link once and reports what the term list says afterwards. Call it only
 * from the student's confirmed click. Throws (before sending anything) when the term has no valid link
 * for `action` or another call is still running.
 */
export async function changeRegistration(uid: string, term: Term, action: RegistrationAction): Promise<RegistrationOutcome> {
  const link = term.oneClick;
  const checked = link && oneClickLink(link.url, term.id);
  if (!link || link.action !== action || checked?.url !== link.url || checked.action !== action) {
    throw new Error(`Termín ${term.id} nemá platný odkaz pro tuto akci.`);
  }
  if (inFlight) throw new RegistrationBusyError();
  inFlight = true;
  try {
    let message: string | undefined;
    try {
      const res = await fetch(link.url, { credentials: 'include', cache: 'no-store' });
      // An expired session answers 403 with the login form: IS did nothing.
      if (res.status === 403) return { kind: 'expired' };
      const html = await res.text();
      if (isLoginPage(html)) return { kind: 'expired' };
      message = isMessage(html);
    } catch {
      // No answer (network, blocked): the request may still have reached IS, so the list decides.
    }

    let list: TermList;
    try {
      list = await fetchTermList(new AbortController().signal, { cache: 'no-store' });
    } catch (e) {
      return e instanceof SessionExpiredError ? { kind: 'expired' } : { kind: 'unverified', isMessage: message };
    }
    try {
      await chrome.storage.local.set({ [termsKey(uid)]: { data: list, fetchedAt: Date.now() } });
    } catch (e) {
      // The outcome stands; the other tabs fetch the list themselves on their next visit.
      console.warn(`IS Mendelu+: seznam termínů se nepodařilo uložit (${(e as Error).message})`);
    }
    const registered = list.registered.some((t) => t.id === term.id);
    return registered === (action === 'register') ? { kind: 'done', list } : { kind: 'failed', list, isMessage: message };
  } finally {
    inFlight = false;
  }
}
