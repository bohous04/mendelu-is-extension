// People in IS: the name search and the lists of people (classmates of a subject or a group,
// people registered for an exam term). Other people's details are shown while the student looks
// at them and never stored.
import { fetchIsDocument, fetchIsText, IsPageError } from './is';
import { param } from './html';

export type Person = { id: string; name: string; info: string };

/** The same suggest endpoint IS's own "Vyhledávání osob" field asks as one types (GET answers like its POST). */
export const searchUrl = (query: string) => `/auth/system/uissuggest.pl?_suggestKey=${encodeURIComponent(query)}&_suggestHandler=lide&_suggestMaxItems=25&lang=cz`;

/** Up to two letters for a person's avatar: first and last word of the name, degrees ("Ing.") and anything after a comma left out. */
export function initials(name: string): string {
  const parts = name
    .replace(/,.*$/, '')
    .split(' ')
    .filter((p) => p && !p.endsWith('.'));
  return ((parts[0]?.[0] ?? '') + (parts[parts.length - 1]?.[0] ?? '')).toUpperCase();
}

/**
 * IS's own photo of a person, as clovek.pl shows it: only ever the src of an <img> (it is not in is.ts's list, so our
 * code cannot fetch it). A person without a photo gets an empty answer, which the <img> reports as an error.
 */
export function photoUrl(id: string): string {
  if (!/^\d+$/.test(id)) throw new Error(`neplatné id osoby: ${id}`);
  return `/auth/lide/foto.pl?id=${id};lang=cz`;
}

export const personUrl = (id: string) => `/auth/lide/clovek.pl?id=${id};lang=cz`;

/** IS answers fewer than 3 characters with nobody, as its own field does. */
export const MIN_QUERY = 3;

const unexpected = () => new IsPageError('IS odpověděl na hledání nečekaně');

/** {"data":[[name, id, "", info], …], "more":0|1}; more: IS has more matches than it sent. */
export function parseSuggest(text: string): { people: Person[]; more: boolean } {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    throw unexpected();
  }
  const data = (j as { data?: unknown })?.data;
  if (!Array.isArray(data)) throw unexpected();
  const people = data.map((row) => {
    if (!Array.isArray(row) || row.length < 4 || !row.slice(0, 4).every((x) => typeof x === 'string') || !/^\d+$/.test(row[1])) throw unexpected();
    return { id: row[1], name: row[0].trim(), info: row[3].trim() };
  });
  return { people, more: Boolean((j as { more?: unknown }).more) };
}

export async function searchPeople(query: string, signal?: AbortSignal): Promise<{ people: Person[]; more: boolean }> {
  return parseSuggest(await fetchIsText(searchUrl(query), signal, { cache: 'no-store' }));
}

const text = (el: Element | undefined | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/**
 * The people table of a classmates page (spoluzaci.pl) or an exam term (terminy_info.pl?spoluzaci=1):
 * the table whose header has a "Jméno" column; each row's name links to clovek.pl and the next cell is
 * the study (or workplace). pages: how many pages of 40 IS splits the list into (links with on=<page index>),
 * 1 when it is not split; total: the count IS states above a split list ("1 až 40 z 741"), else the rows.
 * Throws IsPageError when the page has no such table.
 */
export function parsePeopleList(doc: Document): { people: Person[]; pages: number; total: number } {
  const table = [...doc.querySelectorAll('table')].find((t) => [...t.querySelectorAll('th')].some((th) => /^Jméno\b/.test(text(th))));
  if (!table) throw new IsPageError('IS na stránce nemá seznam lidí');
  const people: Person[] = [];
  for (const row of table.querySelectorAll('tbody tr')) {
    const link = row.querySelector<HTMLAnchorElement>('a[href*="clovek.pl?id="]');
    const id = link?.getAttribute('href')?.match(/clovek\.pl\?id=(\d+)/)?.[1];
    if (!link || !id) continue;
    people.push({ id, name: text(link), info: text(link.closest('td')?.nextElementSibling) });
  }
  const indexes = [...doc.querySelectorAll('a[href*="spoluzaci"][href*=";on="]')].map((a) => Number(a.getAttribute('href')!.match(/;on=(\d+)/)?.[1] ?? 0));
  const stated = text(doc.body).match(/\d+ až \d+ z (\d+)/)?.[1];
  // IS counts people but no row has a name link: a changed page, not an empty class.
  if (!people.length && Number(stated) > 0) throw new IsPageError('IS na stránce nemá čitelné řádky se jmény lidí');
  return { people, pages: Math.max(0, ...indexes) + 1, total: stated ? Number(stated) : people.length };
}

/** Page `index` (from 0) of a list IS splits into pages of 40. */
export const pageUrl = (href: string, index: number) => (index ? `${href};on=${index}` : href);

export type PeoplePage = { people: Person[]; pages: number; total: number };

/** One page of a list of people; never kept in the HTTP cache, since it is other people's data. */
export const fetchPeoplePage = async (href: string, index: number, signal: AbortSignal): Promise<PeoplePage> =>
  parsePeopleList(await fetchIsDocument(pageUrl(href, index), signal, { cache: 'no-store' }));

export type ClassmateLinks = { all: string; groups: { label: string; href: string }[] };

/**
 * "Moji spolužáci" (spoluzaci.pl): per subject id, the list of everyone enrolled and of the student's own
 * seminar groups (the "ze cvičení" column; the teacher's own groups and the e-mail form are left out).
 */
export function parseClassmateLinks(doc: Document): Record<string, ClassmateLinks> {
  const out: Record<string, ClassmateLinks> = {};
  for (const row of doc.querySelectorAll('tr')) {
    const links = [...row.querySelectorAll<HTMLAnchorElement>('a[href*="spoluzaci.pl?predmet="]')].map((a) => a.getAttribute('href')!);
    if (!links.length) continue;
    const id = param(links[0], 'predmet');
    // The e-mail form (email=1) is not a list: is.ts would refuse to open it anyway.
    const all = links.find((h) => !/[;&]skupina=/.test(h) && !/[;&?]email=/.test(h));
    if (!id || !all) throw new IsPageError('IS změnil stránku Moji spolužáci');
    const entry = (out[id] ??= { all, groups: [] });
    const own = links.find((h) => /[;&]skupina=/.test(h) && !/[;&](vyucujici|email)=/.test(h));
    const label = text(row.cells[2]).replace(/^\S+\s+/, '').replace(/\s*\(.*\)\s*$/, '').replace(/\s+[LS]$/, '');
    if (own && !entry.groups.some((g) => g.href === own)) entry.groups.push({ label, href: own });
  }
  if (!Object.keys(out).length) throw new IsPageError('IS na stránce Moji spolužáci nemá žádný předmět');
  return out;
}
