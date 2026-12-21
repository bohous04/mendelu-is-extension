// The IS pages the student can search by name: every application of their own IS home menu, with the
// section it sits in ("Moje studium › Portál studenta"), plus the links of the hub pages listed in HUBS
// one level down. Built from the student's IS at runtime (their menu differs by role and faculty) and
// kept for a day under the student's own key; it is their own menu, nothing about other people.
import { assertOpenableIsPage, fetchIsDocument, IsPageError } from './is';
import { personalKey, storeForStudent } from './personal';

export type IsPage = { title: string; path: string[]; url: string };
export type PageIndex = { pages: IsPage[]; fetchedAt: number };

export const pagesKey = (uid: string) => personalKey(uid, 'ispages');
/** When the last rebuild failed: the background refresh waits RETRY_AFTER_MS before asking IS again. */
const failedKey = (uid: string) => personalKey(uid, 'ispages:failedAt');
/** Where versions before the per-student key kept the index; removed on the next rebuild. */
const LEGACY_KEY = 'isplus:ispages';

export const PAGES_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const RETRY_AFTER_MS = 60 * 60 * 1000;

/** Hub pages whose own links are indexed too. Each must be allow-listed in is.ts (display only). */
export const HUBS = ['/auth/student/moje_studium.pl'];

const BASE = 'https://is.mendelu.cz/auth/';

const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/**
 * The absolute URL to open for a link on an IS page, or null for a link that is not an IS page to open:
 * script links, links elsewhere, menu set-up links, people's pages, and anything assertOpenableIsPage
 * refuses (mutating parameters, logout, form scripts). A link it cannot even check (a malformed escape)
 * is left out too. The menu's tracking parameter _m and the language are dropped, so the same page from
 * two places is one entry.
 */
export function pageUrl(href: string | null, base: string): string | null {
  if (!href || /^\s*javascript:/i.test(href)) return null;
  let url: URL;
  try {
    url = new URL(href, base);
  } catch {
    return null;
  }
  if (url.origin !== 'https://is.mendelu.cz' || !url.pathname.startsWith('/auth/')) return null;
  if (url.pathname.startsWith('/auth/personalizace/menu_indiv.pl')) return null;
  // Opening it signs the student out: not a page to find.
  if (/\/logout\.pl$/.test(url.pathname)) return null;
  // A person's page: about someone else, not a page of the student's IS.
  if (url.pathname.startsWith('/auth/lide/')) return null;
  try {
    assertOpenableIsPage(url);
  } catch {
    // Refused or not checkable (URIError from a bad escape): this link stays out, the others are kept.
    return null;
  }
  // IS separates parameters with ; as often as with &.
  const params = url.search.replace(/^\?/, '').split(/[;&]/).filter((p) => p && !/^(_m|lang)=/.test(p));
  url.search = params.length ? `?${params.join(';')}` : '';
  url.hash = '';
  return url.href;
}

/** A stored page still allowed by today's rules (the rules may have tightened since it was stored). */
export const isOpenable = (page: IsPage) => pageUrl(page.url, BASE) === page.url;

/** The applications of the IS home menu (#menitko): one entry per link, under its section's title. */
export function parseHomeMenu(doc: Document, base = BASE): IsPage[] {
  const menu = doc.querySelector('#menitko');
  if (!menu) throw new IsPageError('IS na úvodní stránce nemá menu aplikací');
  const pages: IsPage[] = [];
  for (const section of menu.querySelectorAll('.polozky-obal')) {
    const name = text(section.querySelector('.sekce-nadpis b'));
    for (const a of section.querySelectorAll('li a')) {
      const url = pageUrl(a.getAttribute('href'), base);
      const title = text(a);
      if (url && title) pages.push({ title, path: name ? [name] : [], url });
    }
  }
  if (!pages.length) throw new IsPageError('V menu aplikací IS nejsou žádné stránky');
  return pages;
}

/**
 * The application links of a hub page: its menu table (table.portal_menu) and its icon tiles (a.app-ikona),
 * not the per-row icons of its tables or anything else on the page. Each is titled by its text or, for an
 * icon without text, by its icon's label.
 */
export function parseHubLinks(doc: Document, hub: IsPage): IsPage[] {
  const links = doc.querySelectorAll('table.portal_menu a[href], a.app-ikona[href]');
  if (!links.length) throw new IsPageError(`IS na stránce ${hub.title} nemá odkazy aplikací`);
  const pages: IsPage[] = [];
  for (const a of links) {
    const url = pageUrl(a.getAttribute('href'), hub.url);
    const icon = a.querySelector('[aria-label], [title]');
    const title = text(a) || a.getAttribute('title')?.trim() || icon?.getAttribute('aria-label')?.trim() || icon?.getAttribute('title')?.trim() || '';
    if (url && title && url !== hub.url) pages.push({ title, path: [...hub.path, hub.title], url });
  }
  return pages;
}

/** One entry per URL; the first wins (the home menu before the hubs, so the shorter path). */
export function dedupe(pages: IsPage[]): IsPage[] {
  const seen = new Set<string>();
  return pages.filter((p) => !seen.has(p.url) && seen.add(p.url));
}

const isHome = (path: string) => path === '/auth/' || path === '/auth/index.pl';

/** On the IS home (or the dashboard over it) the menu is already in the page: no request for it. */
function liveHome(): Document | undefined {
  if (typeof document === 'undefined' || document.readyState === 'loading' || !isHome(location.pathname)) return undefined;
  return document.querySelector('#menitko') ? document : undefined;
}

export async function buildIndex(): Promise<IsPage[]> {
  const home = parseHomeMenu(liveHome() ?? (await fetchIsDocument('/auth/?lang=cz')));
  const hubs = home.filter((p) => HUBS.includes(new URL(p.url).pathname));
  const sub = await Promise.all(
    hubs.map(async (hub) => parseHubLinks(await fetchIsDocument(`${new URL(hub.url).pathname}?lang=cz`), hub)),
  );
  return dedupe([...home, ...sub.flat()]);
}

/** The menu sections a student opens most, in this order; suggested before the rest of the menu. */
const STUDY_SECTIONS = ['Moje studium', 'eLearning'];
/** Pages in those sections an enrolled student rarely needs: still found by the search, never suggested. */
const NOT_SUGGESTED = ['Přihláška ke studiu', 'Přehled financování'];

/**
 * What the search suggests before anything is typed: the applications of the study sections (STUDY_SECTIONS),
 * then the links one level down in them (hub pages like Portál studenta), then the rest of the menu, in menu order.
 */
export function suggestedPages(pages: IsPage[], limit: number): IsPage[] {
  const rank = (p: IsPage) => {
    const section = STUDY_SECTIONS.indexOf(p.path[0]);
    if (section < 0) return STUDY_SECTIONS.length * 2;
    return (p.path.length > 1 ? STUDY_SECTIONS.length : 0) + section;
  };
  return pages
    .map((p, i) => ({ p, i, r: rank(p) }))
    .filter((x) => !NOT_SUGGESTED.includes(x.p.title))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.p);
}

/** Lower case without diacritics, so "zkouseni" finds "Testy a zkoušení". */
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * The pages matching every word of the query (each a prefix of a word in the title or the path), best first:
 * a title starting with the query, then titles where every word matches, then matches through the path.
 */
export function matchPages(query: string, pages: IsPage[], limit = 8): IsPage[] {
  const q = words(query);
  if (!q.length) return [];
  const whole = fold(query.trim());
  const scored: { page: IsPage; score: number }[] = [];
  for (const page of pages) {
    const title = words(page.title);
    const path = page.path.flatMap(words);
    if (!q.every((w) => title.some((t) => t.startsWith(w)) || path.some((t) => t.startsWith(w)))) continue;
    const inTitle = q.filter((w) => title.some((t) => t.startsWith(w))).length;
    const score = (fold(page.title).startsWith(whole) ? 100 : 0) + inTitle * 10 - page.title.length / 100;
    scored.push({ page, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.page);
}

/** The stored index of this student (only pages today's rules still allow), or undefined when none is stored yet. */
export async function readIndex(uid: string): Promise<PageIndex | undefined> {
  const stored = (await chrome.storage.local.get(pagesKey(uid)))[pagesKey(uid)] as PageIndex | undefined;
  return stored && { ...stored, pages: stored.pages.filter(isOpenable) };
}

type Refresh = Promise<PageIndex>;
// Shared through the page's global, not this module: on classic IS pages search.js and the lazily loaded
// sheet (search-sheet.js) each bundle their own copy of this module, but run in the same world.
const inFlight = globalThis as { __isplusPagesRefresh?: Map<string, Refresh> };

/**
 * Rebuilds and stores the index; calls while one rebuild runs share it (the background refresh and an
 * opened search). A failure is recorded, so the background refresh backs off (refreshIfDue), and rethrown.
 */
export function refreshIndex(uid: string): Refresh {
  const running = (inFlight.__isplusPagesRefresh ??= new Map());
  let r = running.get(uid);
  if (!r) {
    r = (async () => {
      try {
        const entry = { pages: await buildIndex(), fetchedAt: Date.now() };
        // Not once the storage belongs to someone else: the index is the first student's own menu.
        if (await storeForStudent(uid, { [pagesKey(uid)]: entry })) await chrome.storage.local.remove([failedKey(uid), LEGACY_KEY]);
        return entry;
      } catch (e) {
        await storeForStudent(uid, { [failedKey(uid)]: Date.now() });
        throw e;
      }
    })().finally(() => running.delete(uid));
    running.set(uid, r);
  }
  return r;
}

// An index stamped well ahead of now was stored while the clock was wrong; its age would count as negative for that long.
export const isStale = (index: PageIndex | undefined, now = Date.now()) => !index || now - index.fetchedAt >= PAGES_MAX_AGE_MS || index.fetchedAt - now > 60_000;

/** Whether the background refresh should ask IS now: the index is stale and the last failure is old enough. */
export const refreshDue = (index: PageIndex | undefined, failedAt: number | undefined, now = Date.now()) =>
  isStale(index, now) && (failedAt === undefined || now - failedAt >= RETRY_AFTER_MS);

/** The background refresh: rebuilds a stale index unless a rebuild failed within the last RETRY_AFTER_MS. */
export async function refreshIfDue(uid: string, now = Date.now()): Promise<void> {
  const stored = await chrome.storage.local.get([pagesKey(uid), failedKey(uid)]);
  if (refreshDue(stored[pagesKey(uid)] as PageIndex | undefined, stored[failedKey(uid)] as number | undefined, now)) await refreshIndex(uid);
}
