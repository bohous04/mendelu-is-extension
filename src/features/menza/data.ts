// Menus live outside IS, so they are fetched through the background service worker (CORS) and
// cached parsed, stale-while-revalidate.
import { useCached } from '../../lib/cache';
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

// Menus change once a day at most; 30 minutes keeps a same-day correction visible.
const MAX_AGE = 30 * 60 * 1000;

export const useSkmMenu = () => useCached<SkmMenu>('menza:skm:v1', async () => parseSkm(await fetchText(SKM_MENU_URL)), MAX_AGE);

export const useSklubMenu = () =>
  useCached<SklubMenu | null>('menza:sklub:v1', async () => parseSklub(await fetchText(SKLUB_MENU_URL), wallDate(pragueNow().iso)), MAX_AGE);
