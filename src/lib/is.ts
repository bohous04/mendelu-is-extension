// Same-origin fetch of IS pages from the content script: the browser sends the IS session
// cookie itself, so no credentials ever pass through the extension.
//
// In IS some plain GET links change state (register/unregister an exam, watchdogs, e-mail
// settings, logout). Every fetch therefore goes through assertSafeIsUrl: an allow-list of
// read-only scripts plus a deny-list of mutating parameters. Builders may append read-only
// scripts to ALLOWED_SCRIPTS (verify first that the page only displays data); never relax the deny-list.

export class SessionExpiredError extends Error {
  constructor() {
    super('IS session expired');
  }
}

export class UnsafeIsUrlError extends Error {}

/** IS answered with an error status (other than the 403 of an expired session). */
export class IsHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** IS did not answer in time (it accepted the connection and then said nothing, as an overloaded server does). */
export class IsTimeoutError extends Error {}

/** How long a page may take, from the request to its last byte; a download gets DOWNLOAD_TIMEOUT_MS. */
export const IS_TIMEOUT_MS = 60_000;
const DOWNLOAD_TIMEOUT_MS = 5 * IS_TIMEOUT_MS;

/** An IS page is not what the parser expects (IS changed its layout): shown as an error, never as empty data. */
export class IsPageError extends Error {}

const ALLOWED_SCRIPTS = new Set([
  // The IS home: its application menu (#menitko) for the IS page search.
  '/auth/',
  '/auth/katalog/rozvrhy_view.pl',
  '/auth/katalog/syllabus.pl',
  '/auth/ca/prehled_tydnu.pl',
  '/auth/student/moje_studium.pl',
  '/auth/student/studium.pl',
  '/auth/student/terminy_seznam.pl',
  '/auth/student/terminy_info.pl',
  '/auth/student/pruchod_studiem.pl',
  '/auth/student/list.pl',
  '/auth/student/odevzdavarny.pl',
  '/auth/student/hodnoceni.pl',
  // "Moji spolužáci" and its lists of people: display pages; its e-mail form (email=1) is refused below.
  '/auth/student/spoluzaci.pl',
  '/auth/dok_server/slozka.pl',
  // The notice board's list of new posts. A plain GET only lists them; the same script also marks posts read
  // through its form (oznacene + oznacit_jako_prectene / oznacit_vse_jako_prectene), which FORBIDDEN_PARAMS refuses.
  // Evidence: .research/vyveska-form.md.
  '/auth/vyveska/nove_prispevky.pl',
  // Public room catalogue (campuses, buildings, floors, rooms): display pages only.
  '/auth/mistnosti/index.pl',
  // The suggest list of IS's people search (handler=lide): names, study or workplace, nothing else.
  '/auth/system/uissuggest.pl',
  // A person's public page: the profile reads the student's own (login, programme). Display only.
  '/auth/lide/clovek.pl',
  // The list of study documents to print: display only. Its print links (potvrzeni_tisk_el=1, ...) create a
  // document and are refused here (FORBIDDEN_PARAMS `_tisk`); only fetchStudyPdf sends one, from a click.
  '/auth/student/tisk_dokumentu.pl',
  // The eduroam certificate page and its downloads of the existing certificate (CERT_PARAMS). A new
  // certificate is made by the page's POST form, which this code never sends.
  '/auth/wifi/certifikat.pl',
  // The student's e-osnovy: their list, an outline's details (zobrazit=) and its statistics (statistiky=), all display
  // pages (.research/eosnovy.md). Its "Vstup" link (osnova=) redirects to provest=1, which opens the outline itself:
  // EOSNOVY_PARAMS admits nothing but the display parameters, and FORBIDDEN_PARAMS refuses osnova/provest everywhere.
  '/auth/elis/student/seznam_osnov.pl',
  // "Kontrola plánu": the study plan by semesters with what is fulfilled. Display only (.research/study-plan.md);
  // STUDY_PLAN_PARAMS admits its display parameters and nothing else.
  '/auth/studijni/studijni_povinnosti.pl',
]);

// email: spoluzaci.pl's form for mailing a whole group (and IS's email_on).
// _menuexpand / _menuexpandall: links that change the student's IS menu layout (which sections are open).
// _tisk: tisk_dokumentu.pl's print links (potvrzeni_tisk_el, prehled_tisk, reg_arch_tisk, v7_tisk): each creates a
// document (a sealed one also lands in the student's Úložiště dokumentů). Only fetchStudyPdf sends one.
// osnova / provest: seznam_osnov.pl's entry into an e-osnova (osnova=<id>, which IS redirects to provest=1): opening it
// is the student's own step in IS, never a fetch of ours (stat_provest, its statistics form's submit, is caught too).
const FORBIDDEN_PARAMS = ['prihlasit_ihned', 'odhlasit_ihned', 'aktivace', 'email', 'logout', '_odeslat', 'odeslat', 'smazat', 'zrusit', 'oznacit', 'oznacene', '_menuexpand', '_tisk', 'osnova', 'provest'];

/** certifikat.pl only shows its page or hands out the existing certificate (`get=`): nothing else is sent to it. */
const CERT_PARAMS = /^\?(?:(?:get=(?:root-der|root-pem|user-p12)|lang=cz)(?:;|$))+$/;

/** seznam_osnov.pl: only the list (studium, obdobi), an outline's details (zobrazit=) or statistics (statistiky=), numeric ids. */
const EOSNOVY_PARAMS = /^\?(?:(?:(?:studium|obdobi|zobrazit|statistiky)=\d+|lang=cz)(?:;|$))+$/;

/** studijni_povinnosti.pl: the plan of one study (studium, obdobi, numeric ids), ordered by period. */
const STUDY_PLAN_PARAMS = /^\?(?:(?:(?:studium|obdobi)=\d+|razeni=obdobi|lang=cz)(?:;|$))+$/;

/**
 * IS scripts whose forms change state (.research/is-live.md §7; scripts/is-guard.mjs MUTATING has them too).
 * A plain GET of one only shows its form, but none is a page to open from a list without the student
 * seeing where it leads: assertOpenableIsPage refuses them.
 */
const FORM_SCRIPTS = /\/(terminy_prihlaseni|odevzdavarny_odevzdani|registrace|oblibeny_predmet_conf|zadani_zadosti)\.pl$/;

// IS separates query params with ';' as well as '&'.
function paramNames(search: string): string[] {
  return search
    .replace(/^\?/, '')
    .split(/[;&]/)
    .filter(Boolean)
    .map((kv) => decodeURIComponent(kv.split('=')[0]).toLowerCase());
}

export function assertSafeIsUrl(url: URL): void {
  if (!ALLOWED_SCRIPTS.has(url.pathname)) throw new UnsafeIsUrlError(`script not allow-listed: ${url.pathname}`);
  // The suggest script serves many lists; only the people one (names, study or workplace) is read.
  if (url.pathname === '/auth/system/uissuggest.pl' && !/(?:^\?|[;&])_suggestHandler=lide(?:[;&]|$)/.test(url.search))
    throw new UnsafeIsUrlError('suggest handler not allow-listed');
  if (url.pathname === '/auth/wifi/certifikat.pl' && !CERT_PARAMS.test(url.search)) throw new UnsafeIsUrlError('certificate page: only its page and get= downloads');
  if (url.pathname === '/auth/elis/student/seznam_osnov.pl' && !EOSNOVY_PARAMS.test(url.search)) throw new UnsafeIsUrlError('e-osnovy: only the list, zobrazit= and statistiky=');
  if (url.pathname === '/auth/studijni/studijni_povinnosti.pl' && !STUDY_PLAN_PARAMS.test(url.search)) throw new UnsafeIsUrlError('study plan: only studium, obdobi, razeni=obdobi and lang=cz');
  assertIsUrlWithoutMutation(url);
}

/** An IS url without a mutating parameter: for links the user opens, whose script need not be fetchable. */
export function assertIsUrlWithoutMutation(url: URL): void {
  if (url.origin !== 'https://is.mendelu.cz') throw new UnsafeIsUrlError(`not an IS url: ${url.origin}`);
  const bad = paramNames(url.search).find((p) => FORBIDDEN_PARAMS.some((f) => p.includes(f)));
  if (bad) throw new UnsafeIsUrlError(`mutating parameter: ${bad}`);
}

/** An IS page a list may open (the IS page search): no mutating parameter, no state-changing form script, no export. */
export function assertOpenableIsPage(url: URL): void {
  assertIsUrlWithoutMutation(url);
  if (FORM_SCRIPTS.test(url.pathname) || /export_do_xls/i.test(url.pathname + url.search)) throw new UnsafeIsUrlError(`form page: ${url.pathname}`);
}

/** `cache: 'no-store'` for a read that must show IS as it is now, past the HTTP cache. */
export type IsFetchOptions = { cache?: RequestCache };

/**
 * Runs `run` with a signal that aborts when `signal` does or after `ms`; a timeout rejects with IsTimeoutError even
 * when `run` ignores its signal. Without it a hung request never ends: the tab loads forever with its refresh
 * button disabled, and holds a request slot that the prefetch waits for.
 */
async function withTimeout<T>(ms: number, signal: AbortSignal | undefined, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  signal?.throwIfAborted();
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort(signal!.reason);
  signal?.addEventListener('abort', onAbort);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new IsTimeoutError('IS neodpovídá'));
      ctrl.abort();
    }, ms);
  });
  try {
    return await Promise.race([run(ctrl.signal), timeout]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function fetchIs(pathAndQuery: string, signal?: AbortSignal, opts: IsFetchOptions = {}): Promise<Response> {
  const url = new URL(pathAndQuery, 'https://is.mendelu.cz/');
  assertSafeIsUrl(url);
  // seznam_osnov.pl redirects its outline entry (osnova=) to provest=1: a redirect from it is never followed.
  const noRedirect = url.pathname === '/auth/elis/student/seznam_osnov.pl' && { redirect: 'error' as const };
  const res = await fetch(url.href, { credentials: 'include', signal, ...(opts.cache && { cache: opts.cache }), ...noRedirect });
  // An expired session answers 403 with the login form (no redirect).
  if (res.status === 403) throw new SessionExpiredError();
  if (!res.ok) throw new IsHttpError(`IS ${url.pathname}: HTTP ${res.status}`, res.status);
  return res;
}

// IS speaks HTTP/1.1: the browser opens at most 6 connections to it, and the visible tab's requests must
// not queue behind data fetched ahead for other tabs. A request whose signal is marked as background
// waits while any foreground request is running, and at most BACKGROUND_LIMIT of them run at once.
const BACKGROUND_LIMIT = 2;
const background = new WeakSet<AbortSignal>();
const running = { foreground: 0, background: 0 };
const waiting = new Set<() => void>();
const wake = () => waiting.forEach((w) => w());

/** Requests made with `signal` from now on are background requests (see BACKGROUND_LIMIT). */
export function markBackground(signal: AbortSignal) {
  background.add(signal);
}

/** The visible tab now waits for this load: its requests stop yielding to others. */
export function promoteToForeground(signal: AbortSignal) {
  background.delete(signal);
  wake();
}

/** Counts of running IS requests, for tests. */
export const runningIsRequests = () => ({ ...running });

/** Whether requests made with `signal` are background requests (markBackground). */
export const isBackground = (signal?: AbortSignal) => !!signal && background.has(signal);

async function inSlot<T>(signal: AbortSignal | undefined, fn: () => Promise<T>): Promise<T> {
  while (isBackground(signal) && (running.foreground > 0 || running.background >= BACKGROUND_LIMIT)) {
    signal!.throwIfAborted();
    await new Promise<void>((resolve) => {
      const done = () => {
        waiting.delete(done);
        signal!.removeEventListener('abort', done);
        resolve();
      };
      waiting.add(done);
      signal!.addEventListener('abort', done);
    });
  }
  // A promoted load counts as foreground from its next request on; one already running finishes as background.
  const kind = isBackground(signal) ? 'background' : 'foreground';
  running[kind]++;
  try {
    return await fn();
  } finally {
    running[kind]--;
    wake();
  }
}

export async function fetchIsText(pathAndQuery: string, signal?: AbortSignal, opts?: IsFetchOptions): Promise<string> {
  return inSlot(signal, () => withTimeout(IS_TIMEOUT_MS, signal, async (s) => (await fetchIs(pathAndQuery, s, opts)).text()));
}

/** A file IS serves for download (dok_server/slozka.pl?download=), e.g. a PDF to preview. */
export async function fetchIsBlob(pathAndQuery: string, signal?: AbortSignal, opts?: IsFetchOptions): Promise<Blob> {
  return inSlot(signal, () =>
    withTimeout(DOWNLOAD_TIMEOUT_MS, signal, async (s) => {
      const res = await fetchIs(pathAndQuery, s, opts);
      // IS answers a missing or forbidden file with an HTML page. An uploaded HTML file is text/html too, but IS
      // sends every real file with `Content-Disposition: attachment`, and its own pages never.
      const page = res.headers.get('content-type')?.startsWith('text/html') && !/^\s*attachment/i.test(res.headers.get('content-disposition') ?? '');
      if (page) throw new IsPageError('IS místo souboru vrátil stránku');
      return res.blob();
    }),
  );
}

/**
 * A study document IS makes on request (tisk_dokumentu.pl's print link, e.g. potvrzení o studiu): only from the
 * student's click, once, never prefetched or retried (each request makes a document; a sealed one is also
 * filed in their Úložiště dokumentů). `url` is IS's own link from the documents page, checked to be exactly
 * one confirmation print: potvrzeni_tisk_el (sealed) or potvrzeni_tisk, optional jazyk=eng, studium, lang.
 * Anything but a PDF is an error.
 */
export async function fetchStudyPdf(url: URL, signal?: AbortSignal): Promise<Blob> {
  const print = /^\?potvrzeni_tisk(?:_el)?=1;(?:jazyk=eng;)?studium=\d+;lang=cz$/;
  if (url.origin !== 'https://is.mendelu.cz' || url.pathname !== '/auth/student/tisk_dokumentu.pl' || !print.test(url.search))
    throw new UnsafeIsUrlError(`not a confirmation print: ${url.pathname}${url.search}`);
  const res = await fetch(url.href, { credentials: 'include', cache: 'no-store', signal });
  if (res.status === 403) throw new SessionExpiredError();
  if (!res.ok) throw new IsHttpError(`IS ${url.pathname}: HTTP ${res.status}`, res.status);
  if (res.headers.get('content-type')?.startsWith('application/pdf')) return res.blob();
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  if (doc.querySelector('form[action="/system/login.pl"], input[name="credential_1"]')) throw new SessionExpiredError();
  const msg = (doc.querySelector('div.uis_msg.ko, div.uis_msg')?.textContent ?? '').replace(/\s+/g, ' ').trim();
  throw new IsPageError(msg ? `IS místo PDF odpověděl: ${msg.slice(0, 200)}` : 'IS místo PDF vrátil stránku');
}

export async function fetchIsDocument(pathAndQuery: string, signal?: AbortSignal, opts?: IsFetchOptions): Promise<Document> {
  const doc = new DOMParser().parseFromString(await fetchIsText(pathAndQuery, signal, opts), 'text/html');
  if (doc.querySelector('form[action="/system/login.pl"], input[name="credential_1"]')) throw new SessionExpiredError();
  return doc;
}
