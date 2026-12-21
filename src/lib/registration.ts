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
//
// Moving from a held term to another of the same kind (swapRegistration) is the one request here that is
// not a row's link: IS's own form on terminy_prihlaseni.pl, which unregisters the held term and registers
// the new one in one step. The form is read fresh and sent as IS gave it, under the same rules.
import { SessionExpiredError } from './is';
import { storeForStudent } from './personal';
import { confirmedFor } from './uid';
import { fetchTermList, oneClickLink, termQuery, termsKey, type OneClick, type Term, type TermList, type TermSection } from './terms';
import { pragueNow, wallDate } from './time';

/**
 * How long a request to IS may take before it is given up on (tests shorten it). Without it a request IS never
 * answers keeps `inFlight` set, and every later change is refused until the page is reloaded.
 */
export const TIMEOUTS = { sendMs: 30_000 };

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
    super('Jiné přihlášení, odhlášení nebo přehlášení ještě běží.');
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
    // Not after a logout purge or another student's claim: the list would put the first student's data back.
    await storeForStudent(uid, { [termsKey(uid)]: { data: list, fetchedAt: Date.now() } });
  } catch (e) {
    // What was found stands; the other tabs fetch the list themselves on their next visit.
    console.warn(`IS+: seznam termínů se nepodařilo uložit (${(e as Error).message})`);
  }
}

/** The term list fresh from IS, before anything is sent; undefined when IS asks for a new sign-in. */
async function listBeforeSending(): Promise<TermList | undefined> {
  try {
    return await fetchTermList(new AbortController().signal, { cache: 'no-store' });
  } catch (e) {
    if (e instanceof SessionExpiredError) return undefined;
    throw new Error(`Seznam termínů v IS se nepodařilo načíst, nic se neodeslalo (${(e as Error).message}).`);
  }
}

type Sent = { isMessage: string | undefined; answered: boolean };

/** Sends the one request that changes IS. 'expired': IS asked for a new sign-in and did nothing. */
async function sendOnce(url: string, init?: RequestInit): Promise<Sent | 'expired'> {
  let answered = false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUTS.sendMs);
  try {
    const res = await fetch(url, { ...init, credentials: 'include', cache: 'no-store', signal: ctrl.signal });
    answered = true;
    // An expired session answers 403 with the login form: IS did nothing.
    if (res.status === 403) return 'expired';
    const html = await res.text();
    if (isLoginPage(html)) return 'expired';
    return { isMessage: isMessage(html), answered };
  } catch {
    // No answer (network, blocked, too slow): the request may still have reached IS, so the list decides.
    return { isMessage: undefined, answered };
  } finally {
    clearTimeout(timer);
  }
}

/** Reads the term list again, stores it for the view and lets it decide whether the change `happened`. */
async function judge(uid: string, sent: Sent, happened: (list: TermList) => boolean): Promise<RegistrationOutcome> {
  let list: TermList;
  try {
    list = await fetchTermList(new AbortController().signal, { cache: 'no-store' });
  } catch (e) {
    return { kind: 'unverified', isMessage: sent.isMessage, signedOut: e instanceof SessionExpiredError };
  }
  await storeTermList(uid, list);
  return happened(list) ? { kind: 'done', list } : { kind: 'failed', list, isMessage: sent.isMessage, answered: sent.answered };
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
    // A view shown early under the same login (src/lib/uid.ts): nothing is sent before the header confirms the student.
    await confirmedFor(uid);
    const now = await listBeforeSending();
    if (!now) return { kind: 'expired' };
    const stale = staleReason(now, term, link);
    if (stale) {
      await storeTermList(uid, now);
      throw new TermListChangedError(stale, now);
    }
    const sent = await sendOnce(link.url);
    if (sent === 'expired') return { kind: 'expired' };
    return await judge(uid, sent, (list) => list.registered.some((t) => t.id === term.id) === (action === 'register'));
  } finally {
    inFlight = false;
  }
}

const SWAP_APP = 'https://is.mendelu.cz/auth/student/terminy_prihlaseni.pl';
const SWAP_SUBMIT = 'odhlasit_prihlasit';
const SWAP_FIELDS = ['lang', 'termin', 'studium', 'obdobi', 'odhlas_termin', SWAP_SUBMIT];
const SWAP_ENCODING = 'application/x-www-form-urlencoded';

/** Why the swap confirmed on an older list must not be sent on the list as IS shows it now. */
function swapStaleReason(now: TermList, term: Term, held: Term): string | undefined {
  const fresh = [...now.registered, ...now.available, ...now.blocked].find((t) => t.id === term.id);
  if (!fresh) return 'Termín už v seznamu termínů v IS není.';
  if (now.registered.includes(fresh)) return 'Na tento termín už jsi přihlášený.';
  if (!now.available.includes(fresh)) return 'Přihlásit se na tento termín teď v IS nejde.';
  if (!fresh.hasApp) return 'IS u termínu teď přehlášení nenabízí.';
  if (fresh.start !== term.start) return `IS termín mezitím přesunul na ${shortStart(fresh.start)}.`;
  const mine = now.registered.filter((r) => (r.code || r.subject) === (term.code || term.subject) && r.kind === term.kind);
  if (!mine.length) return 'Původní termín už zapsaný nemáš.';
  if (mine.length > 1 || mine[0].id !== held.id) return 'Zapsané termíny tohoto druhu se v IS změnily.';
  // The rule of swapSource in features/exams/overview.ts, on the fresh list and at this moment: a term the
  // student already sat must never be swapped away, and one that cannot be left is not IS+'s to try.
  const at = wallDate(pragueNow().iso);
  if (wallDate(mine[0].start) <= at) return `Původní termín (${shortStart(mine[0].start)}) už proběhl.`;
  if (!mine[0].hasApp || (mine[0].unregTo && wallDate(mine[0].unregTo) <= at)) return 'Z původního termínu se už v IS odhlásit nejde.';
  return undefined;
}

/**
 * The body of IS's swap form on the page of `term`, when the form is exactly the swap the student
 * confirmed: what a browser would send on its button is nothing but the known fields with the new term,
 * the held one to leave and the study of the list, to IS's own script. Anything else is a `problem`, and
 * nothing is sent.
 */
export function swapFormBody(doc: Document, now: Pick<TermList, 'studium' | 'obdobi'>, term: Term, held: Term): { body: string } | { problem: string } {
  const forms = [...doc.querySelectorAll('form')].filter((f) => f.querySelector('[name="odhlas_termin"]'));
  if (forms.length !== 1) return { problem: 'IS na stránce termínu přehlášení nenabízí.' };
  const form = forms[0];
  let action: URL | undefined;
  try {
    action = new URL(form.getAttribute('action') ?? '', SWAP_APP);
  } catch {
    // An action that is no URL is not IS's form.
  }
  const urlencoded = (form.getAttribute('enctype') ?? SWAP_ENCODING).toLowerCase() === SWAP_ENCODING && !form.hasAttribute('accept-charset');
  if (action?.href !== SWAP_APP || (form.getAttribute('method') ?? '').toLowerCase() !== 'post' || !urlencoded) return { problem: 'Formulář přehlášení v IS vede jinam, než má.' };

  const unknown = { problem: 'Formulář přehlášení v IS vypadá jinak, než ho IS+ zná.' };
  // form.elements is what the browser counts to the form: also a control outside it that names it (form=),
  // and not one inside that names another.
  const controls = [...form.elements];
  const buttons = controls.filter((c) => c.getAttribute('name') === SWAP_SUBMIT);
  const hidden = controls.filter((c) => !buttons.includes(c));
  const plain = (c: Element, type: string) => c.tagName === 'INPUT' && c.getAttribute('type') === type && !c.matches(':disabled');
  if (buttons.length !== 1 || !plain(buttons[0], 'submit') || !hidden.every((c) => plain(c, 'hidden'))) return unknown;
  if (['formaction', 'formmethod', 'formenctype'].some((a) => buttons[0].hasAttribute(a))) return unknown;
  const fields = controls.map((c) => [c.getAttribute('name') ?? '', c.getAttribute('value') ?? ''] as [string, string]);
  const value = (name: string) => fields.find(([n]) => n === name)?.[1];
  if (fields.length !== SWAP_FIELDS.length || !SWAP_FIELDS.every((name) => fields.filter(([n]) => n === name).length === 1)) return unknown;

  if (value('termin') !== term.id || value('odhlas_termin') !== held.id) return { problem: 'Formulář přehlášení v IS se týká jiných termínů.' };
  // Without the list's own study ids there is nothing to hold the form's against.
  if (!now.studium || !now.obdobi || value('studium') !== now.studium || value('obdobi') !== now.obdobi) return { problem: 'Formulář přehlášení v IS se týká jiného studia nebo období.' };
  if (value('lang') !== 'cz' || value(SWAP_SUBMIT) !== 'Přihlásit na termín') return unknown;
  return { body: new URLSearchParams(fields).toString() };
}

/**
 * Moves the student from `held` to `term` (same subject and kind) with IS's own swap form, sent once, and
 * reports what the term list says afterwards: done only when it shows the new term and no longer the held
 * one. Call it only from the student's confirmed click. Throws, always before the form is sent, when
 * another call is still running, the fresh list no longer matches (TermListChangedError), or the form IS
 * shows for the term cannot be read or is not exactly the swap that was confirmed.
 */
export async function swapRegistration(uid: string, term: Term, held: Term): Promise<RegistrationOutcome> {
  if (!/^\d+$/.test(term.id) || !/^\d+$/.test(held.id)) throw new Error('Termín nemá platné číslo.');
  if (inFlight) throw new RegistrationBusyError();
  inFlight = true;
  try {
    await confirmedFor(uid);
    const now = await listBeforeSending();
    if (!now) return { kind: 'expired' };
    const stale = swapStaleReason(now, term, held);
    if (stale) {
      await storeTermList(uid, now);
      throw new TermListChangedError(stale, now);
    }

    let html: string;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUTS.sendMs);
    try {
      // IS's own link of the row to its registration page; a GET of it only shows the form.
      const res = await fetch(`${SWAP_APP}?${termQuery(now, term.id)}`, { credentials: 'include', cache: 'no-store', signal: ctrl.signal });
      if (res.status === 403) return { kind: 'expired' };
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      html = await res.text();
    } catch (e) {
      throw new Error(`Stránku přehlášení v IS se nepodařilo načíst (${ctrl.signal.aborted ? 'IS neodpovídá' : (e as Error).message}).`);
    } finally {
      clearTimeout(timer);
    }
    if (isLoginPage(html)) return { kind: 'expired' };
    const form = swapFormBody(new DOMParser().parseFromString(html, 'text/html'), now, term, held);
    if ('problem' in form) throw new Error(form.problem);

    const sent = await sendOnce(SWAP_APP, { method: 'POST', headers: { 'Content-Type': SWAP_ENCODING }, body: form.body });
    if (sent === 'expired') return { kind: 'expired' };
    const has = (list: TermList, id: string) => list.registered.some((t) => t.id === id);
    return await judge(uid, sent, (list) => has(list, term.id) && !has(list, held.id));
  } finally {
    inFlight = false;
  }
}
