// Menus live outside IS, so they are fetched through the background service worker (CORS) and
// cached parsed, stale-while-revalidate.
import { useQuery, type Query } from '../../lib/cache';
import { pragueNow, wallDate } from '../../lib/time';
import { SKLUB_MENU_URL, SKM_MENU_URL } from './outlets';
import { parseSklub } from './parse-sklub';
import { parseSkm } from './parse-skm';
import type { SklubMenu, SkmMenu } from './types';

type FetchTextResponse = { ok: true; text: string } | { ok: false; error: string };

async function fetchText(url: string): Promise<string> {
  const res = (await chrome.runtime.sendMessage({ type: 'fetchText', url })) as FetchTextResponse | undefined;
  if (!res) throw new Error('rozšíření neodpovědělo');
  if (!res.ok) throw new Error(res.error);
  return res.text;
}

const HOUR = 60 * 60 * 1000;

/**
 * A week's menus are published once and corrected rarely, so a stored menu shows at once and is fetched
 * again in the background only when the Prague day has changed (a new day, a new week on Monday) or it
 * is four hours old (a same-day correction).
 */
export const menuFresh = (fetchedAt: number, now: number) =>
  now - fetchedAt < 4 * HOUR && pragueNow(new Date(fetchedAt)).date === pragueNow(new Date(now)).date;

// Public data: plain "menza:" keys, kept across students (see lib/personal.ts).
export const skmQuery: Query<SkmMenu> = { key: 'menza:skm:v1', fetch: async () => parseSkm(await fetchText(SKM_MENU_URL)), fresh: menuFresh };

export const sklubQuery: Query<SklubMenu | null> = {
  key: 'menza:sklub:v1',
  fetch: async () => parseSklub(await fetchText(SKLUB_MENU_URL), wallDate(pragueNow().iso)),
  fresh: menuFresh,
};

export const useSkmMenu = () => useQuery(skmQuery);

export const useSklubMenu = () => useQuery(sklubQuery);
