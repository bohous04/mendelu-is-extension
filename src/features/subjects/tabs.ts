// The subject detail's sub-tabs and their place in the route: #predmety:<id> is Přehled, #predmety:<id>-<tab> the
// others. Subject ids are digits, so the first '-' always ends the id.

export const DETAIL_TABS = [
  { id: 'prehled', label: 'Přehled' },
  { id: 'sylabus', label: 'Sylabus' },
  { id: 'soubory', label: 'Soubory' },
  { id: 'spoluzaci', label: 'Spolužáci' },
  { id: 'uspesnost', label: 'Úspěšnost' },
] as const;

export type DetailTab = (typeof DETAIL_TABS)[number]['id'];

const DEFAULT: DetailTab = 'prehled';
const isTab = (s: string): s is DetailTab => DETAIL_TABS.some((t) => t.id === s);

/** "610001-sylabus" → { id: '610001', tab: 'sylabus' }; an unknown tab name opens Přehled. */
export function parseDetailParam(param: string): { id: string; tab: DetailTab } {
  const at = param.indexOf('-');
  if (at < 0) return { id: param, tab: DEFAULT };
  const tab = param.slice(at + 1);
  return { id: param.slice(0, at), tab: isTab(tab) ? tab : DEFAULT };
}

/** The route param of a subject's tab; Přehled keeps the plain id, so existing links stay as they were. */
export const detailParam = (id: string, tab: DetailTab) => (tab === DEFAULT ? id : `${id}-${tab}`);

/** The tab a key press in the tab row moves focus to (arrows wrap around, Home and End jump), or undefined for other keys. */
export function tabAfterKey(current: DetailTab, key: string): DetailTab | undefined {
  const i = DETAIL_TABS.findIndex((t) => t.id === current);
  const n = DETAIL_TABS.length;
  const to = key === 'ArrowRight' ? (i + 1) % n : key === 'ArrowLeft' ? (i - 1 + n) % n : key === 'Home' ? 0 : key === 'End' ? n - 1 : -1;
  return to < 0 ? undefined : DETAIL_TABS[to].id;
}
