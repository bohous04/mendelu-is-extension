// The one fetcher, parser and cache of the student's exam terms (student/terminy_seznam.pl,
// "Přihlašování na zkoušky"). Rozvrh, Zkoušky and Předměty all derive their views from this model
// under one cache key, so a refresh in one of them is what the others show next.
//
// Sections are found by the heading in front of their tables and columns by header text, never by
// position or table id. A data row that cannot be read fails the whole page (IsPageError): a term
// that silently disappears would read as "no term" to the student.
//
// Mutating links: the URLs of aktivace (watchdog) and terminy_prihlaseni.pl (swap app) are never stored.
// IS's own one-click link of a row (prihlasit_ihned / odhlasit_ihned) is kept in Term.oneClick only after
// oneClickLink accepted its exact shape, and only src/lib/registration.ts may read that field and send it.
import { personalKey, useQuery, type Query } from './cache';
import { cellLines, norm, param, readTable, type IsTable } from './html';
import { fetchIsDocument, IsPageError, type IsFetchOptions } from './is';
import { parseIsDateTime } from './time';

export type TermSection = 'registered' | 'available' | 'blocked';

/** IS's one-click (un)registration link of a term row (see oneClickLink). */
export type OneClick = { action: 'register' | 'unregister'; url: string };

export type Term = {
  id: string;
  subjectId: string | undefined;
  code: string;
  subject: string;
  /** Prague wall time 'YYYY-MM-DDTHH:mm'. IS gives the start only, never an end. */
  start: string;
  room: string;
  roomId: string | undefined;
  /** 'zkouška', 'zápočet - průběžný', 'průběžný test 1', ... */
  kind: string;
  /** 'písemná', 'e-test', ... when IS states it. */
  form: string | undefined;
  teacher: string;
  teacherId: string | undefined;
  taken: number | undefined;
  capacity: number | undefined;
  /** Which attempts the term is for: 'řádný', '1. opravný', ... */
  attempts: string[];
  regFrom: string | undefined;
  regTo: string | undefined;
  unregTo: string | undefined;
  /** IS links the registration app (terminy_prihlaseni.pl) for this row. */
  hasApp: boolean;
  /** IS offers a one-click register/unregister link right now. */
  canActNow: boolean;
  /** That one-click link, validated (absent in lists cached before it existed). Read only by src/lib/registration.ts. */
  oneClick?: OneClick;
  /** "Stav" in the available table: false = IS marks the term as not suitable for you right now. */
  suitable: boolean | undefined;
  /** IS offers "Zobrazit důvod" (why you cannot register). */
  hasReason: boolean;
};

/** Each section sorted by start. studium/obdobi are the ids IS puts in its own term links. */
export type TermList = Record<TermSection, Term[]> & { studium: string | undefined; obdobi: string | undefined };

const IS = 'https://is.mendelu.cz';
export const TERMS_PAGE = `${IS}/auth/student/terminy_seznam.pl?lang=cz`;

/** termin + the study ids IS uses in its own links; unknown ids are left out, never guessed. */
export function termQuery(list: Pick<TermList, 'studium' | 'obdobi'>, termId: string): string {
  return [`termin=${termId}`, list.studium && `studium=${list.studium}`, list.obdobi && `obdobi=${list.obdobi}`, 'lang=cz'].filter(Boolean).join(';');
}

export const termInfoUrl = (list: Pick<TermList, 'studium' | 'obdobi'>, id: string) => `${IS}/auth/student/terminy_info.pl?${termQuery(list, id)}`;

/**
 * How many others are on a term the student is registered for: IS's list of a term's people leaves the
 * student out (checked on live terms: "obsazeno 60" lists 59), so that is the count the list will show.
 */
export const othersOn = (t: Pick<Term, 'taken'>) => (t.taken === undefined ? undefined : Math.max(0, t.taken - 1));

/** The term's info page with the people registered for it (src/lib/people.ts reads it). */
export const termPeopleUrl = (list: Pick<TermList, 'studium' | 'obdobi'>, id: string) => `/auth/student/terminy_info.pl?${termQuery(list, id)};spoluzaci=1`;

const ONE_CLICK_PATH = '/auth/student/terminy_seznam.pl';
const ONE_CLICK_PARAMS = new Set(['termin', 'studium', 'obdobi', 'lang', 'prihlasit_ihned', 'odhlasit_ihned']);

/**
 * IS's own one-click link of a term row, accepted only in the exact shape IS writes it: the term list
 * script on IS, this row's term id, exactly one of prihlasit_ihned=1 / odhlasit_ihned=1, and nothing
 * else but the study ids and the language, each once. Anything else comes back as the problem found.
 */
export function checkOneClick(href: string | null | undefined, termId: string): OneClick | { problem: string } {
  if (!href) return { problem: 'žádný odkaz' };
  if (!/^\d+$/.test(termId)) return { problem: `nečíselné id termínu „${termId}“` };
  let url: URL;
  try {
    url = new URL(href, `${IS}${ONE_CLICK_PATH}`);
  } catch {
    return { problem: 'neplatná adresa' };
  }
  if (url.origin !== IS) return { problem: `jiný původ ${url.origin}` };
  if (url.pathname !== ONE_CLICK_PATH) return { problem: `jiný skript ${url.pathname}` };
  if (url.hash || url.username || url.password) return { problem: 'kotva nebo přihlašovací údaje v adrese' };
  const params = new Map<string, string>();
  for (const pair of url.search.replace(/^\?/, '').split(/[;&]/).filter(Boolean)) {
    const [name, value = '', ...rest] = pair.split('=');
    if (rest.length) return { problem: `nečitelný parametr ${pair}` };
    if (!ONE_CLICK_PARAMS.has(name)) return { problem: `neznámý parametr ${name}` };
    if (params.has(name)) return { problem: `opakovaný parametr ${name}` };
    params.set(name, value);
  }
  if (params.get('termin') !== termId) return { problem: `termin=${params.get('termin') ?? '(chybí)'} místo ${termId}` };
  for (const name of ['studium', 'obdobi']) if (params.has(name) && !/^\d+$/.test(params.get(name)!)) return { problem: `nečíselné ${name}` };
  if (params.has('lang') && !/^(cz|en)$/.test(params.get('lang')!)) return { problem: `neznámý jazyk ${params.get('lang')}` };
  const register = params.get('prihlasit_ihned');
  const unregister = params.get('odhlasit_ihned');
  if ((register === undefined) === (unregister === undefined)) return { problem: 'není právě jedna akce' };
  if ((register ?? unregister) !== '1') return { problem: `akce s hodnotou ${register ?? unregister}` };
  return { action: register ? 'register' : 'unregister', url: url.href };
}

/** The accepted link, or undefined (see checkOneClick for why). */
export function oneClickLink(href: string | null | undefined, termId: string): OneClick | undefined {
  const r = checkOneClick(href, termId);
  return 'problem' in r ? undefined : r;
}

/**
 * A one-click link IS put in the row but that is not used: the row keeps its IS link as the action,
 * and the warning makes an IS layout change visible instead of silently losing one-click actions.
 */
function warnOneClick(termId: string, problem: string): void {
  console.warn(`IS+: odkaz pro přihlášení/odhlášení u termínu ${termId} nepoužit (${problem}); zůstává odkaz do IS.`);
}

const HEADINGS: Record<string, TermSection> = {
  'Kde jsem přihlášen?': 'registered',
  'Kam se mohu přihlásit?': 'available',
  'Kam se přihlásit nemohu?': 'blocked',
};

const ATTEMPT_BY_SYSID: Record<string, string> = {
  'termin-radny': 'řádný',
  'termin-opravny-1': '1. opravný',
  'termin-opravny-2': '2. opravný',
  'termin-opravny-3': '3. opravný',
  'termin-povinny': 'povinný',
};

/** A date IS may leave out ('--' or empty); anything else must parse. */
function optionalDateTime(text: string | undefined): string | undefined {
  if (!text || text === '--') return undefined;
  const iso = parseIsDateTime(text);
  if (!iso) throw new IsPageError(`Termíny: nečitelné datum „${text}“.`);
  return iso;
}

function rowOneClick(hrefs: string[], termId: string): OneClick | undefined {
  if (hrefs.length === 0) return undefined;
  if (hrefs.length > 1) {
    warnOneClick(termId, `${hrefs.length} odkazy v jednom řádku`);
    return undefined;
  }
  const r = checkOneClick(hrefs[0], termId);
  if ('problem' in r) {
    warnOneClick(termId, r.problem);
    return undefined;
  }
  return r;
}

function parseRow(row: HTMLTableRowElement, table: IsTable): Term {
  if (row.cells.length !== table.headers.length) throw new IsPageError('Termíny: řádek tabulky neodpovídá záhlaví.');
  const cell = (name: string): HTMLTableCellElement | undefined => {
    const i = table.col(name);
    return i < 0 ? undefined : row.cells[i];
  };
  const id = param(row.querySelector('a[href*="terminy_info.pl"]')?.getAttribute('href'), 'termin');
  const dateText = norm(cell('Datum termínu')?.textContent);
  const start = parseIsDateTime(dateText);
  if (!id || !start) throw new IsPageError(`Termín se nepodařilo přečíst (datum „${dateText}“).`);

  // 'zkouška<br>(písemná)': the form, when given, is in parentheses.
  const druh = cell('Druh') ? cellLines(cell('Druh')!).join(' ') : '';
  const [, kind, form] = druh.match(/^(.*?)\s*\((.*)\)$/) ?? [druh, druh, undefined];
  // Three lines: "Přihlašování od / Přihlašování do / Odhlašování do".
  const reg = cell('Přihlašování od') ? cellLines(cell('Přihlašování od')!) : [];
  const attempts = [...(cell('Typ termínu')?.querySelectorAll('[data-sysid]') ?? [])].map((el) => {
    const sysid = el.getAttribute('data-sysid') ?? '';
    return ATTEMPT_BY_SYSID[sysid] ?? (norm(el.getAttribute('aria-label')) || sysid);
  });
  const stav = cell('Stav')?.querySelector('[data-sysid]')?.getAttribute('data-sysid');
  const hrefs = [...row.querySelectorAll('a[href]')].map((a) => a.getAttribute('href') ?? '');
  // The subject cell also holds the favourite-star icon; only the syllabus link is the subject.
  const subjectLink = cell('Předmět')?.querySelector('a[href*="syllabus.pl"]');
  const capacity = /(\d+)\s*\/\s*(\d+)/.exec(norm(cell('Přihlášeno')?.textContent));
  const oneClickHrefs = hrefs.filter((h) => /prihlasit_ihned|odhlasit_ihned/.test(h));

  return {
    id,
    subjectId: param(subjectLink?.getAttribute('href'), 'predmet'),
    code: norm(cell('Kód')?.textContent),
    subject: norm((subjectLink ?? cell('Předmět'))?.textContent),
    start,
    room: norm(cell('Kde')?.textContent),
    roomId: param(cell('Kde')?.querySelector('a[href*="zobrazit_mistnost="]')?.getAttribute('href'), 'zobrazit_mistnost'),
    kind,
    form: form || undefined,
    teacher: norm(cell('Vypsal')?.textContent),
    teacherId: param(cell('Vypsal')?.querySelector('a[href*="clovek.pl"]')?.getAttribute('href'), 'id'),
    taken: capacity ? Number(capacity[1]) : undefined,
    capacity: capacity ? Number(capacity[2]) : undefined,
    attempts,
    regFrom: optionalDateTime(reg[0]),
    regTo: optionalDateTime(reg[1]),
    unregTo: optionalDateTime(reg[2]),
    hasApp: hrefs.some((h) => h.includes('terminy_prihlaseni.pl')),
    canActNow: oneClickHrefs.length > 0,
    oneClick: rowOneClick(oneClickHrefs, id),
    suitable: stav === 'termin-vhodny' ? true : stav === 'termin-nevhodny' ? false : undefined,
    hasReason: hrefs.some((h) => h.includes('zobraz_duvod')),
  };
}

/** Parses terminy_seznam.pl (tab "Aktuální termíny"). Throws IsPageError when the page is not understood. */
export function parseTermList(doc: Document): TermList {
  const out: TermList = { registered: [], available: [], blocked: [], studium: undefined, obdobi: undefined };
  const seen = new Set<TermSection>();
  // A section is understood when its term table was read, or IS said in a message that it has no terms.
  const understood = new Set<TermSection>();
  let current: TermSection | undefined;

  // Document order: each heading <b> claims the term tables that follow it until the next heading.
  for (const el of doc.querySelectorAll('b, table, .uis_msg')) {
    if (el.tagName === 'B') {
      const section = HEADINGS[norm(el.textContent)];
      if (section) {
        current = section;
        seen.add(section);
      }
      continue;
    }
    if (el.tagName !== 'TABLE') {
      if (current) understood.add(current);
      continue;
    }
    const table = current && readTable(el as HTMLTableElement);
    if (!current || !table) continue;
    if (table.col('Datum termínu') < 0 || table.col('Předmět') < 0) {
      // A table of other columns with no rows has nothing to lose; with rows it is the terms in a layout we do not know.
      if (!table.rows.length) understood.add(current);
      continue;
    }
    understood.add(current);
    for (const row of table.rows) {
      const t = parseRow(row, table);
      // A registered term can only be left, any other only joined: a link for the other action is not used.
      const expected = current === 'registered' ? 'unregister' : 'register';
      if (t.oneClick && t.oneClick.action !== expected) {
        warnOneClick(t.id, `akce ${t.oneClick.action} v sekci, kde patří ${expected}`);
        t.oneClick = undefined;
      }
      out[current].push(t);
    }
  }
  if (seen.size === 0) throw new IsPageError('Stránka se zkouškami nemá očekávané sekce.');
  // A heading with neither a table we know nor IS's "no terms" message: IS changed the table, and showing
  // the section as empty would hide the student's exams.
  const unread = [...seen].find((s) => !understood.has(s));
  if (unread) throw new IsPageError(`Termíny: sekci „${Object.keys(HEADINGS).find((h) => HEADINGS[h] === unread)}“ se nepodařilo přečíst.`);

  const info = doc.querySelector('a[href*="terminy_info.pl"]')?.getAttribute('href');
  out.studium = param(info, 'studium');
  out.obdobi = param(info, 'obdobi');
  for (const list of [out.registered, out.available, out.blocked]) list.sort((a, b) => a.start.localeCompare(b.start));
  return out;
}

export const fetchTermList = (signal: AbortSignal, opts?: IsFetchOptions): Promise<TermList> => fetchIsDocument(TERMS_PAGE, signal, opts).then(parseTermList);

// Short: a registration made in IS should show up in all three tabs on the next visit.
const MAX_AGE = 5 * 60_000;

export const termsKey = (uid: string) => personalKey(uid, 'terms:v1');
export const termsQuery = (uid: string): Query<TermList> => ({ key: termsKey(uid), fetch: fetchTermList, fresh: MAX_AGE });
export const useTerms = (uid: string) => useQuery(termsQuery(uid));
