// Registering for and leaving an exam term: the only code in the extension that sends a request which
// changes something in IS. It follows IS's own one-click link of the term row (Term.oneClick, validated
// by oneClickLink when the list was parsed and again here), once, after the student confirmed it.
//
// The list the student confirmed on may be minutes old, so the list is first read fresh from IS: the
// link is sent only when the term still sits where it was with the same link and, for registering, no
// term of the same subject and kind is held, upcoming or already written (what IS's link does then is
// unknown: it might swap away a term the student already sat).
//
// Whether it worked is decided by the term list read again afterwards, never by IS's answer to the
// link: that answer is only searched for IS's message, to explain a failure. The fresh list goes into
// the shared terms cache, so Rozvrh and Předměty show the same state.
//
// Never retried (a lost answer may still have registered you), never prefetched, one at a time. It throws only
// before the link is sent; once it is sent, every path returns an outcome (autoreg-scheduler.ts relies on that).
import { SessionExpiredError } from './is';
import { fetchTermList, oneClickLink, termsKey, type OneClick, type Term, type TermList, type TermSection } from './terms';
import { wallDate } from './time';

export type RegistrationAction = OneClick['action'];

export type RegistrationOutcome =
  /** The re-read list confirms it. */
  | { kind: 'done'; list: TermList }
  /**
   * The re-read list shows it did not happen; isMessage is IS's own explanation when it gave one.
   * answered: false when no answer to the link came at all, so the request most likely never left.
   */
  | { kind: 'failed'; list: TermList; isMessage: string | undefined; answered: boolean }
  /** IS asked for a new sign-in: nothing changed. */
  | { kind: 'expired' }
  /**
   * The list could not be read again, so nobody knows yet whether it happened. signedOut: IS asked for a
   * new sign-in on that read, after it had taken the link normally (it may have registered the student).
   */
  | { kind: 'unverified'; isMessage: string | undefined; signedOut: boolean };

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

/** The list in IS no longer matches what the student confirmed, so nothing was sent. `list` is the list as IS shows it now. */
export class TermListChangedError extends Error {
  constructor(
    message: string,
    readonly list: TermList,
  ) {
    super(message);
  }
}

const SECTION: Record<RegistrationAction, TermSection> = { register: 'available', unregister: 'registered' };

const shortStart = (start: string) => {
  const d = wallDate(start);
  return `${d.getDate()}. ${d.getMonth() + 1}. ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** Why `link` must not be sent on the list as IS shows it now; undefined when the confirmed term still stands. */
function staleReason(now: TermList, term: Term, link: OneClick): string | undefined {
  const fresh = [...now.registered, ...now.available, ...now.blocked].find((t) => t.id === term.id);
  if (!fresh) return 'Termín už v seznamu termínů v IS není.';
  if (!now[SECTION[link.action]].includes(fresh)) {
    if (link.action === 'register') return now.registered.includes(fresh) ? 'Na tento termín už jsi přihlášený.' : 'Přihlásit se na tento termín teď v IS nejde.';
    return 'Z tohoto termínu už jsi odhlášený.';
  }
  if (!fresh.oneClick) return `IS u termínu teď ${link.action === 'register' ? 'přihlášení' : 'odhlášení'} jedním kliknutím nenabízí.`;
  if (fresh.oneClick.url !== link.url) return 'IS u termínu teď nabízí jiný odkaz než předtím.';
  if (link.action === 'register') {
    // The rule of holdsTerm in features/exams/overview.ts: any registered term of the kind, past or upcoming.
    const held = now.registered.find((r) => (r.code || r.subject) === (term.code || term.subject) && r.kind === term.kind);
    if (held) return `Máš zapsaný jiný termín téhož druhu (${shortStart(held.start)}). Na tento se přihlásíš jen v IS.`;
  }
  return undefined;
}

/** Puts a list just read from IS into the shared terms cache, so every tab shows it (also used by autoreg-scheduler.ts). */
export async function storeTermList(uid: string, list: TermList) {
  try {
    await chrome.storage.local.set({ [termsKey(uid)]: { data: list, fetchedAt: Date.now() } });
  } catch (e) {
    // What was found stands; the other tabs fetch the list themselves on their next visit.
    console.warn(`IS+: seznam termínů se nepodařilo uložit (${(e as Error).message})`);
  }
}

/**
 * Sends the term's one-click link once and reports what the term list says afterwards. Call it only
 * from the student's confirmed click (or, for a term they armed ahead of time, from autoreg-scheduler.ts
 * at the opening). Throws, always before sending anything, when the term has no valid link
 * for `action`, another call is still running, the fresh list cannot be read, or it no longer matches
 * (TermListChangedError, with that list, which is also stored for the view).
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
    let now: TermList;
    try {
      now = await fetchTermList(new AbortController().signal, { cache: 'no-store' });
    } catch (e) {
      if (e instanceof SessionExpiredError) return { kind: 'expired' };
      throw new Error(`Seznam termínů v IS se nepodařilo načíst, nic se neodeslalo (${(e as Error).message}).`);
    }
    const stale = staleReason(now, term, link);
    if (stale) {
      await storeTermList(uid, now);
      throw new TermListChangedError(stale, now);
    }

    let message: string | undefined;
    let answered = false;
    try {
      const res = await fetch(link.url, { credentials: 'include', cache: 'no-store' });
      answered = true;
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
      return { kind: 'unverified', isMessage: message, signedOut: e instanceof SessionExpiredError };
    }
    await storeTermList(uid, list);
    const registered = list.registered.some((t) => t.id === term.id);
    return registered === (action === 'register') ? { kind: 'done', list } : { kind: 'failed', list, isMessage: message, answered };
  } finally {
    inFlight = false;
  }
}
