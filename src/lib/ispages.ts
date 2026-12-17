// The IS pages the student can search by name: every application of their own IS home menu, with the
// section it sits in ("Moje studium › Portál studenta"), plus the links of the hub pages listed in HUBS
// one level down. Built from the student's IS at runtime (their menu differs by role and faculty) and
// kept in storage for a day; it is their own menu, nothing about other people.
import { assertIsUrlWithoutMutation, fetchIsDocument, UnsafeIsUrlError } from './is';

export type IsPage = { title: string; path: string[]; url: string };
export type PageIndex = { pages: IsPage[]; fetchedAt: number };

/** Not about other people, but the menu is the signed-in student's: purgePersonalData removes it with the rest. */
export const PAGES_KEY = 'isplus:ispages';
export const PAGES_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Hub pages whose own links are indexed too. Each must be allow-listed in is.ts (display only). */
export const HUBS = ['/auth/student/moje_studium.pl'];

const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/**
 * The absolute URL to open for a link on an IS page, or null for a link that is not an IS page to open:
 * script links, links elsewhere, menu set-up links, and links with a mutating parameter (logout, …).
 * The menu's tracking parameter _m and the language are dropped, so the same page from two places is one entry.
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
  if (url.pathname.startsWith('/auth/personalizace/menu_indiv.pl') || /_menuexpand/.test(url.search)) return null;
  // Opening it signs the student out: not a page to find.
  if (/\/logout\.pl$/.test(url.pathname)) return null;
  try {
    assertIsUrlWithoutMutation(url);
  } catch (e) {
    if (e instanceof UnsafeIsUrlError) return null;
    throw e;
  }
  // IS separates parameters with ; as often as with &.
  const params = url.search.replace(/^\?/, '').split(/[;&]/).filter((p) => p && !/^(_m|lang)=/.test(p));
  url.search = params.length ? `?${params.join(';')}` : '';
  url.hash = '';
  return url.href;
}

/** The applications of the IS home menu (#menitko): one entry per link, under its section's title. */
export function parseHomeMenu(doc: Document, base = 'https://is.mendelu.cz/auth/'): IsPage[] {
  const menu = doc.querySelector('#menitko');
  if (!menu) throw new Error('IS na úvodní stránce nemá menu aplikací');
  const pages: IsPage[] = [];
  for (const section of menu.querySelectorAll('.polozky-obal')) {
    const name = text(section.querySelector('.sekce-nadpis b'));
    for (const a of section.querySelectorAll('li a')) {
      const url = pageUrl(a.getAttribute('href'), base);
      const title = text(a);
      if (url && title) pages.push({ title, path: name ? [name] : [], url });
    }
  }
  return pages;
}

/**
 * The links of a hub page's content (not IS's header, menu or footer), each titled by its text or, for an
 * icon tile without text, by its icon's label.
 */
export function parseHubLinks(doc: Document, hub: IsPage): IsPage[] {
  const main = doc.querySelector('main') ?? doc.querySelector('#stranka');
  if (!main) throw new Error('IS na stránce nemá obsah');
  const pages: IsPage[] = [];
  for (const a of main.querySelectorAll('a[href]')) {
    const url = pageUrl(a.getAttribute('href'), hub.url);
    const icon = a.querySelector('[aria-label], [title]');
    const title = text(a) || icon?.getAttribute('aria-label')?.trim() || icon?.getAttribute('title')?.trim() || '';
    if (url && title && url !== hub.url) pages.push({ title, path: [...hub.path, hub.title], url });
  }
  return pages;
}

/** One entry per URL; the first wins (the home menu before the hubs, so the shorter path). */
export function dedupe(pages: IsPage[]): IsPage[] {
  const seen = new Set<string>();
  return pages.filter((p) => !seen.has(p.url) && seen.add(p.url));
}

export async function buildIndex(): Promise<IsPage[]> {
  const home = parseHomeMenu(await fetchIsDocument('/auth/?lang=cz'));
  const hubs = home.filter((p) => HUBS.includes(new URL(p.url).pathname));
  const sub = await Promise.all(
    hubs.map(async (hub) => parseHubLinks(await fetchIsDocument(`${new URL(hub.url).pathname}?lang=cz`), hub)),
  );
  return dedupe([...home, ...sub.flat()]);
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

/** The stored index, or undefined when none is stored yet. */
export async function readIndex(): Promise<PageIndex | undefined> {
  return (await chrome.storage.local.get(PAGES_KEY))[PAGES_KEY] as PageIndex | undefined;
}

let refreshing: Promise<PageIndex> | undefined;

/** Rebuilds and stores the index; calls while one rebuild runs share it (the background refresh and an opened search). */
export function refreshIndex(): Promise<PageIndex> {
  refreshing ??= (async () => {
    const entry = { pages: await buildIndex(), fetchedAt: Date.now() };
    await chrome.storage.local.set({ [PAGES_KEY]: entry });
    return entry;
  })().finally(() => {
    refreshing = undefined;
  });
  return refreshing;
}

export const isStale = (index: PageIndex | undefined, now = Date.now()) => !index || now - index.fetchedAt >= PAGES_MAX_AGE_MS;
